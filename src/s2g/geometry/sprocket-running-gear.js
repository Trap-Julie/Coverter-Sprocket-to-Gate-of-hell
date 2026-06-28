'use strict';

const fs = require('fs');
const path = require('path');
const { calculateBounds } = require('../sprocket/geometry');
const { encodeEply } = require('../goh/eply');
const { loadCatalog } = require('../sprocket/addressables-catalog');
const { loadPartRegistry, requirePart, sprocketDataDirectory } = require('../sprocket/part-registry');
const { extractAddressableMesh } = require('../sprocket/assetstudio-extractor');
const { parseObjFile, normalize, ensureGemWinding } = require('./obj-mesh');
const { automaticWheelInstances } = require('../goh/vanilla-running-gear');

function trackMaterial() {
  return `{material bump
  {diffuse "$/_vehicle/m24_chaffee"}
  {bump "$/_vehicle/m24_chaffee_bp"}
  {specular "$/_vehicle/m24_chaffee_sp"}
  {color "100 105 95 255"}
}
`;
}

function wheelMaterial() {
  return `{material bump
  {diffuse "$/_vehicle/m24_chaffee"}
  {bump "$/_vehicle/m24_chaffee_bp"}
  {specular "$/_vehicle/m24_chaffee_sp"}
  {color "150 160 115 255"}
}
`;
}

function supportTrackPath(circles, sampleCount = 1440) {
  if (!Array.isArray(circles) || circles.length < 2) {
    throw new Error('Sprocket track path requires at least two wheels.');
  }
  const points = [];
  for (let index = 0; index < sampleCount; index += 1) {
    const angle = (index / sampleCount) * Math.PI * 2;
    const normal = [Math.cos(angle), Math.sin(angle)];
    let selected = circles[0];
    let support = -Infinity;
    for (const circle of circles) {
      const value = circle.center[0] * normal[0] + circle.center[1] * normal[1] + circle.radius;
      if (value > support) {
        selected = circle;
        support = value;
      }
    }
    const point = [
      selected.center[0] + selected.radius * normal[0],
      selected.center[1] + selected.radius * normal[1]
    ];
    const previous = points[points.length - 1];
    if (!previous || Math.hypot(point[0] - previous[0], point[1] - previous[1]) > 1e-7) points.push(point);
  }
  if (points.length < 3) throw new Error('Sprocket track path is degenerate.');
  return points;
}

function closedPolylineMetrics(points) {
  const segments = [];
  let perimeter = 0;
  for (let index = 0; index < points.length; index += 1) {
    const start = points[index];
    const end = points[(index + 1) % points.length];
    const length = Math.hypot(end[0] - start[0], end[1] - start[1]);
    if (length <= 1e-9) continue;
    segments.push({ start, end, length, offset: perimeter });
    perimeter += length;
  }
  return { segments, perimeter };
}

function sampleClosedPolyline(metrics, distance) {
  const normalizedDistance = ((distance % metrics.perimeter) + metrics.perimeter) % metrics.perimeter;
  const segment = metrics.segments.find((candidate) => normalizedDistance <= candidate.offset + candidate.length) ||
    metrics.segments[metrics.segments.length - 1];
  const fraction = Math.max(0, Math.min(1, (normalizedDistance - segment.offset) / segment.length));
  const tangent = normalize([
    segment.end[0] - segment.start[0],
    segment.end[1] - segment.start[1]
  ]);
  return {
    point: [
      segment.start[0] + (segment.end[0] - segment.start[0]) * fraction,
      segment.start[1] + (segment.end[1] - segment.start[1]) * fraction
    ],
    tangent,
    outward: [tangent[1], -tangent[0]]
  };
}

function wheelMeshFromObj(source, wheel, partInfo, gemScale, material) {
  const bounds = calculateBounds(source.vertices.map((vertex) => vertex.position));
  const widthCenter = (bounds.min[2] + bounds.max[2]) / 2;
  const radialScale = Number(wheel.diameterM) / (Number(partInfo.diameter) / 1000);
  const widthScale = Number(wheel.widthM) / (Number(partInfo.width) / 1000);
  if (![radialScale, widthScale].every((value) => Number.isFinite(value) && value > 0)) {
    throw new Error(`Invalid Sprocket wheel scaling for ${wheel.kind}.`);
  }
  const mesh = {
    material,
    vertices: source.vertices.map((vertex) => ({
      position: [
        vertex.position[0] * radialScale * gemScale,
        (vertex.position[2] - widthCenter) * widthScale * gemScale,
        vertex.position[1] * radialScale * gemScale
      ],
      normal: normalize([
        vertex.normal[0] / radialScale,
        vertex.normal[2] / widthScale,
        vertex.normal[1] / radialScale
      ]),
      uv: [...vertex.uv]
    })),
    indices: [...source.indices]
  };
  ensureGemWinding(mesh);
  return { mesh, radialScale, widthScale, sourceBounds: bounds };
}

function transformedTrackLink(source, placement, scales, gemScale, material) {
  const { tangent, outward, point } = placement;
  const mesh = {
    material,
    vertices: source.vertices.map((vertex) => {
      const width = vertex.position[0] * scales.width;
      const outwardDistance = vertex.position[1] * scales.thickness;
      const length = vertex.position[2] * scales.length;
      return {
        position: [
          (point[0] + tangent[0] * length + outward[0] * outwardDistance) * gemScale,
          width * gemScale,
          (point[1] + tangent[1] * length + outward[1] * outwardDistance) * gemScale
        ],
        normal: normalize([
          tangent[0] * (vertex.normal[2] / scales.length) +
            outward[0] * (vertex.normal[1] / scales.thickness),
          vertex.normal[0] / scales.width,
          tangent[1] * (vertex.normal[2] / scales.length) +
            outward[1] * (vertex.normal[1] / scales.thickness)
        ]),
        uv: [...vertex.uv]
      };
    }),
    indices: [...source.indices]
  };
  ensureGemWinding(mesh);
  return mesh;
}

function mergeMeshes(meshes, material, zOffset = 0) {
  const vertices = [];
  const indices = [];
  for (const mesh of meshes) {
    const base = vertices.length;
    for (const vertex of mesh.vertices) vertices.push({
      position: [vertex.position[0], vertex.position[1], vertex.position[2] + zOffset],
      normal: [...vertex.normal],
      uv: [...vertex.uv]
    });
    for (const index of mesh.indices) indices.push(base + index);
  }
  return { vertices, indices, material };
}

function trackMeshesFromObj(source, belt, partInfo, circles, gemScale, material) {
  const scales = {
    width: Number(belt.widthM) / (Number(partInfo.width) / 1000),
    thickness: Number(belt.heightM) / (Number(partInfo.thickness) / 1000),
    length: Number(belt.depthM) / (Number(partInfo.length) / 1000)
  };
  const pathPoints = supportTrackPath(circles);
  const metrics = closedPolylineMetrics(pathPoints);
  const requestedPitchM = Number(belt.pitchM);
  const linkCount = Math.max(8, Math.round(metrics.perimeter / requestedPitchM));
  const appliedPitchM = metrics.perimeter / linkCount;
  const links = Array.from({ length: linkCount }, (_unused, index) =>
    transformedTrackLink(source, sampleClosedPolyline(metrics, index * appliedPitchM), scales, gemScale, material)
  );
  const minimumZ = Math.min(...links.flatMap((mesh) => mesh.vertices.map((vertex) => vertex.position[2])));
  const groundOffsetGem = -minimumZ;
  const maxLinksPerMesh = Math.max(1, Math.floor(65000 / source.vertices.length));
  const chunks = [];
  for (let start = 0; start < links.length; start += maxLinksPerMesh) {
    chunks.push(mergeMeshes(links.slice(start, start + maxLinksPerMesh), material, groundOffsetGem));
  }
  return {
    chunks,
    groundOffsetGem,
    linkCount,
    requestedPitchM,
    appliedPitchM,
    perimeterM: metrics.perimeter,
    scales,
    circles,
    pathPointCount: pathPoints.length
  };
}

function circlesFromWheelInstances(instances) {
  return instances.map((wheel) => ({
    kind: wheel.kind,
    index: wheel.index,
    center: [wheel.sourcePosition[2], wheel.sourcePosition[1]],
    radius: wheel.diameterM / 2
  }));
}

function buildSprocketRunningGearAssets(ir, entityDirectory, options) {
  const sprocketInstall = options.sprocketInstall;
  const gemScale = Number(options.gemScale);
  const dataDirectory = sprocketDataDirectory(sprocketInstall);
  const catalog = loadCatalog(path.join(dataDirectory, 'StreamingAssets', 'aa', 'catalog.json'));
  const registry = loadPartRegistry(sprocketInstall);
  const cacheDirectory = path.resolve(options.cacheDirectory || path.join('out', 'cache', 'sprocket-addressables'));
  const wheelMaterialName = 's2g_sprocket_wheel.mtl';
  const trackMaterialName = 's2g_sprocket_track.mtl';
  const instances = automaticWheelInstances(ir);
  if (!instances.length) throw new Error('Sprocket blueprint has no convertible running gear.');
  const leftInstances = instances.filter((wheel) => wheel.side === 'left');
  const circles = circlesFromWheelInstances(leftInstances);
  const wheelAssets = {};
  const extraction = [];
  fs.mkdirSync(entityDirectory, { recursive: true });

  for (const kind of [...new Set(instances.map((wheel) => wheel.kind))]) {
    const wheel = instances.find((candidate) => candidate.kind === kind);
    const { part, info } = requirePart(registry, wheel.partGuid, 'trackWheel');
    const extracted = extractAddressableMesh(sprocketInstall, info.meshGuid, cacheDirectory, { catalog });
    const source = parseObjFile(extracted.objPath, wheelMaterialName);
    const converted = wheelMeshFromObj(source, wheel, info, gemScale, wheelMaterialName);
    const fileName = `s2g_${kind}.ply`;
    fs.writeFileSync(path.join(entityDirectory, fileName), encodeEply(converted.mesh));
    wheelAssets[kind] = { fileName, partGuid: part.guid, partName: part.name, meshGuid: info.meshGuid, ...converted };
    extraction.push({ kind, partGuid: part.guid, meshGuid: info.meshGuid, bundleName: extracted.bundleName, objPath: extracted.objPath });
  }

  const belt = ir.mobility.trackBelts[0];
  const { part: beltPart, info: beltInfo } = requirePart(registry, belt.segmentPartGuid, 'trackBeltSegment');
  const extractedBelt = extractAddressableMesh(sprocketInstall, beltInfo.meshGuid, cacheDirectory, { catalog });
  const beltSource = parseObjFile(extractedBelt.objPath, trackMaterialName);
  const tracks = trackMeshesFromObj(beltSource, belt, beltInfo, circles, gemScale, trackMaterialName);
  const trackFiles = tracks.chunks.map((mesh, index) => {
    const fileName = `s2g_track_${index}.ply`;
    fs.writeFileSync(path.join(entityDirectory, fileName), encodeEply(mesh));
    return fileName;
  });
  fs.writeFileSync(path.join(entityDirectory, wheelMaterialName), wheelMaterial(), 'utf8');
  fs.writeFileSync(path.join(entityDirectory, trackMaterialName), trackMaterial(), 'utf8');

  const blocks = [];
  for (const side of ir.mobility.runningGear.trackSides) {
    const sideName = Number(side.transform.positionM[0]) < 0 ? 'left' : 'right';
    const lateral = Number(side.transform.positionM[0]) * gemScale;
    trackFiles.forEach((fileName, index) => blocks.push([
      `{bone "s2g_track_${sideName}_${index}"`,
      `  {Position 0 ${lateral} 0}`,
      `  {VolumeView "${fileName}"}`,
      '}'
    ].join('\n')));
  }
  for (const wheel of instances) {
    const position = [
      wheel.sourcePosition[2] * gemScale,
      wheel.sourcePosition[0] * gemScale,
      wheel.sourcePosition[1] * gemScale + tracks.groundOffsetGem
    ];
    blocks.push([
      `{bone "s2g_${wheel.kind}_${wheel.side}_${wheel.index}"`,
      `  {Position ${position.join(' ')}}`,
      `  {VolumeView "${wheelAssets[wheel.kind].fileName}"}`,
      '}'
    ].join('\n'));
  }
  extraction.push({
    kind: 'track',
    partGuid: beltPart.guid,
    meshGuid: beltInfo.meshGuid,
    bundleName: extractedBelt.bundleName,
    objPath: extractedBelt.objPath
  });
  const hullLiftGem = Number(ir.physical.dimensionsM.groundClearance || 0) * gemScale;
  return {
    fragment: ['{bone "s2g_sprocket_running_gear"', ...blocks.map((block) =>
      block.split(/\r?\n/).map((line) => `  ${line}`).join('\n')
    ), '}'].join('\n'),
    hullLiftGem,
    references: [...trackFiles, ...Object.values(wheelAssets).map((asset) => asset.fileName), wheelMaterialName, trackMaterialName],
    profile: {
      id: 'sprocketnative',
      automaticPlacement: true,
      sourceGeometry: 'Sprocket Addressables LOD0',
      gemScale,
      groundClearanceM: Number(ir.physical.dimensionsM.groundClearance || 0),
      hullLiftGem,
      groundOffsetGem: tracks.groundOffsetGem,
      wheelCount: instances.length,
      rollersEnabled: Boolean(ir.mobility.tracks[0].rollersEnabled),
      track: {
        segmentPartGuid: beltPart.guid,
        segmentPartName: beltPart.name,
        linkCountPerSide: tracks.linkCount,
        perimeterM: tracks.perimeterM,
        requestedPitchM: tracks.requestedPitchM,
        appliedPitchM: tracks.appliedPitchM,
        chunkCount: trackFiles.length,
        scales: tracks.scales
      },
      extraction
    }
  };
}

module.exports = {
  supportTrackPath,
  closedPolylineMetrics,
  sampleClosedPolyline,
  circlesFromWheelInstances,
  wheelMeshFromObj,
  trackMeshesFromObj,
  buildSprocketRunningGearAssets
};
