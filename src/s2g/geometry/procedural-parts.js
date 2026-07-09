'use strict';

const { calculateBounds } = require('../sprocket/geometry');
const { applyWorldTransform } = require('./coordinate-system');
const { sprocketToGem } = require('./gem-mesh');

function subtract(a, b) {
  return [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
}

function cross(a, b) {
  return [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0]
  ];
}

function dot(a, b) {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

function normalize(vector) {
  const length = Math.hypot(...vector);
  return length > 1e-9 ? vector.map((value) => value / length) : null;
}

function mean(points) {
  const sum = points.reduce((result, point) => [
    result[0] + point[0],
    result[1] + point[1],
    result[2] + point[2]
  ], [0, 0, 0]);
  return sum.map((value) => value / points.length);
}

function faceNormal(points) {
  const origin = points[0];
  for (let index = 1; index + 1 < points.length; index += 1) {
    const normal = normalize(cross(
      subtract(points[index], origin),
      subtract(points[index + 1], origin)
    ));
    if (normal) return normal;
  }
  return null;
}

function planarUv(point, normal) {
  const absolute = normal.map(Math.abs);
  const axis = absolute.indexOf(Math.max(...absolute));
  const scale = 1 / 20;
  if (axis === 0) return [point[1] * scale, point[2] * scale];
  if (axis === 1) return [point[0] * scale, point[2] * scale];
  return [point[0] * scale, point[1] * scale];
}

function appendFace(mesh, sourcePoints, solidCenter) {
  let points = sourcePoints;
  let normal = faceNormal(points);
  if (!normal) return 0;
  if (dot(normal, subtract(mean(points), solidCenter)) < 0) {
    points = [...points].reverse();
    normal = faceNormal(points);
  }
  const offset = mesh.vertices.length;
  for (const position of points) {
    mesh.vertices.push({ position: [...position], normal, uv: planarUv(position, normal) });
  }
  for (let index = 1; index + 1 < points.length; index += 1) {
    mesh.indices.push(offset + index + 1, offset + index, offset);
  }
  return points.length - 2;
}

function appendSolid(mesh, faces) {
  const center = mean(faces.flat());
  return faces.reduce((count, face) => count + appendFace(mesh, face, center), 0);
}

function appendTrackRun(mesh, sourceToGem, centerX, width, start, end, thickness) {
  const dy = end[0] - start[0];
  const dz = end[1] - start[1];
  const length = Math.hypot(dy, dz);
  if (length < 1e-9) return 0;
  const offsetY = (-dz / length) * (thickness / 2);
  const offsetZ = (dy / length) * (thickness / 2);
  const x0 = centerX - width / 2;
  const x1 = centerX + width / 2;
  const corners = [
    [x0, start[0] + offsetY, start[1] + offsetZ],
    [x1, start[0] + offsetY, start[1] + offsetZ],
    [x0, start[0] - offsetY, start[1] - offsetZ],
    [x1, start[0] - offsetY, start[1] - offsetZ],
    [x0, end[0] + offsetY, end[1] + offsetZ],
    [x1, end[0] + offsetY, end[1] + offsetZ],
    [x0, end[0] - offsetY, end[1] - offsetZ],
    [x1, end[0] - offsetY, end[1] - offsetZ]
  ].map(sourceToGem);
  return appendSolid(mesh, [
    [corners[0], corners[4], corners[5], corners[1]],
    [corners[2], corners[3], corners[7], corners[6]],
    [corners[0], corners[2], corners[6], corners[4]],
    [corners[1], corners[5], corners[7], corners[3]],
    [corners[0], corners[1], corners[3], corners[2]],
    [corners[4], corners[6], corners[7], corners[5]]
  ]);
}

function appendWidthCylinder(mesh, sourceToGem, center, radius, width, sides = 12) {
  const rings = [-width / 2, width / 2].map((axisOffset) =>
    Array.from({ length: sides }, (_, index) => {
      const angle = (index / sides) * Math.PI * 2;
      return sourceToGem([
        center[0] + axisOffset,
        center[1] + Math.cos(angle) * radius,
        center[2] + Math.sin(angle) * radius
      ]);
    })
  );
  const faces = [];
  for (let index = 0; index < sides; index += 1) {
    const next = (index + 1) % sides;
    faces.push([rings[0][index], rings[0][next], rings[1][next], rings[1][index]]);
  }
  faces.push([...rings[0]].reverse(), [...rings[1]]);
  return appendSolid(mesh, faces);
}

function appendLocalFrustum(mesh, localToGem, startZ, endZ, startRadius, endRadius, sides = 12) {
  const rings = [
    { z: startZ, radius: startRadius },
    { z: endZ, radius: endRadius }
  ].map(({ z, radius }) => Array.from({ length: sides }, (_, index) => {
    const angle = (index / sides) * Math.PI * 2;
    return localToGem([Math.cos(angle) * radius, Math.sin(angle) * radius, z]);
  }));
  const faces = [];
  for (let index = 0; index < sides; index += 1) {
    const next = (index + 1) % sides;
    faces.push([rings[0][index], rings[0][next], rings[1][next], rings[1][index]]);
  }
  faces.push([...rings[0]].reverse(), [...rings[1]]);
  return appendSolid(mesh, faces);
}

function uniformRoadwheelGroupPositions(entry, count, start, end) {
  const array = entry && entry.array || {};
  const spacingMode = Number(array.spacingMode);
  const perGroup = Math.max(1, Math.round(Number(array.perGroup) || 1));
  if (
    entry.kind !== 'roadwheel' ||
    entry.suspensionKind !== 'vvss' ||
    spacingMode !== 0 ||
    perGroup <= 1 ||
    count <= 1
  ) return null;

  const diameterM = Math.max(0, Number(entry.diameterM) || 0);
  const spacingM = Math.max(0, Number(array.spacingM) || 0);
  if (!Number.isFinite(diameterM) || diameterM <= 0 || !Number.isFinite(spacingM)) return null;

  // VVSS-specific mapping: Sprocket's "Uniform" wheel-array spacing is the
  // visible gap; centre-to-centre pitch is wheel diameter plus that gap.
  // The array transform/Forward value is the
  // leading start of the sequence, not the centre of the whole generated
  // block. The old converter spread group centres over the full length
  // envelope, so the spacing looked right only after losing the Forward
  // placement.
  const axleStepM = diameterM + spacingM;
  const groupStepM = perGroup * axleStepM;
  if (!Number.isFinite(groupStepM) || groupStepM <= 0) return null;

  const direction = Math.sign(end - start) || 1;
  const firstWheelCenter = start + direction * (diameterM / 2);
  const firstGroupCenter = firstWheelCenter + direction * ((perGroup - 1) * axleStepM / 2);
  return Array.from({ length: count }, (_unused, group) =>
    firstGroupCenter + direction * group * groupStepM
  );
}

function expandedArrayPositions(entry, contactLengthM) {
  if (!entry || !entry.array) return [];
  const count = Math.max(1, Math.round(Number(entry.array.count) || 1));
  const start = Number(entry.transform.positionM[2]);
  const offset = Number(entry.array.xOffsetM);
  const arrayLength = Number(entry.array.lengthM) || Number(contactLengthM);
  const end = Number.isFinite(offset) && Number.isFinite(arrayLength)
    ? (arrayLength / 2) - offset
    : -start;
  const uniformRoadwheelGroups = uniformRoadwheelGroupPositions(entry, count, start, end);
  if (uniformRoadwheelGroups) return uniformRoadwheelGroups;
  const groupStep = count > 1 ? (end - start) / (count - 1) : 0;
  const positions = [];
  for (let group = 0; group < count; group += 1) {
    positions.push(start + group * groupStep);
  }
  return positions;
}

function appendRunningGear(mesh, ir, scale) {
  const gear = ir.mobility && ir.mobility.runningGear;
  const track = ir.mobility && ir.mobility.tracks && ir.mobility.tracks[0];
  const belt = ir.mobility && ir.mobility.trackBelts && ir.mobility.trackBelts[0];
  if (!gear || !track || !belt || !gear.trackSides.length) {
    return { trackRuns: 0, wheels: 0, triangles: 0 };
  }
  const sourceToGem = (point) => sprocketToGem(point, scale);
  const beforeTriangles = mesh.indices.length / 3;
  const sideCenters = gear.trackSides.map((side) => Number(side.transform.positionM[0]));
  const referenceSide = sideCenters.find((value) => value > 0) || Math.abs(sideCenters[0]);
  const reference = {
    sprocket: gear.sprockets[0] || null,
    idler: gear.idlers[0] || null,
    roller: gear.rollers[0] || null,
    roadwheel: gear.roadwheels[0] || null
  };
  const rearZ = reference.sprocket ? Number(reference.sprocket.transform.positionM[2]) : -track.contactLengthM / 2;
  const frontZ = reference.idler ? Number(reference.idler.transform.positionM[2]) : track.contactLengthM / 2;
  const rearY = reference.sprocket ? Number(reference.sprocket.transform.positionM[1]) : 0.4;
  const frontY = reference.idler ? Number(reference.idler.transform.positionM[1]) : 0.4;
  const rearRadius = reference.sprocket ? reference.sprocket.diameterM / 2 : 0.4;
  const frontRadius = reference.idler ? reference.idler.diameterM / 2 : 0.3;
  let trackRuns = 0;
  let wheels = 0;
  for (const sideCenter of sideCenters) {
    const sideSign = sideCenter < 0 ? -1 : 1;
    const mirroredX = (entry) => sideCenter + sideSign * Math.abs(Number(entry.transform.positionM[0]) || 0);
    const runs = [
      [[rearY - rearRadius, rearZ], [frontY - frontRadius, frontZ]],
      [[rearY + rearRadius, rearZ], [frontY + frontRadius, frontZ]],
      [[rearY - rearRadius, rearZ], [rearY + rearRadius, rearZ]],
      [[frontY - frontRadius, frontZ], [frontY + frontRadius, frontZ]]
    ];
    for (const [start, end] of runs) {
      appendTrackRun(mesh, sourceToGem, sideCenter, belt.widthM, start, end, belt.heightM);
      trackRuns += 1;
    }
    for (const entry of [reference.sprocket, reference.idler]) {
      if (!entry) continue;
      appendWidthCylinder(mesh, sourceToGem, [
        mirroredX(entry),
        Number(entry.transform.positionM[1]),
        Number(entry.transform.positionM[2])
      ], entry.diameterM / 2, entry.widthM);
      wheels += 1;
    }
    for (const entry of [reference.roller, reference.roadwheel]) {
      if (!entry) continue;
      for (const z of expandedArrayPositions(entry, track.contactLengthM)) {
        appendWidthCylinder(mesh, sourceToGem, [
          sideCenter + sideSign * Math.abs(Number(entry.transform.positionM[0]) || 0),
          Number(entry.transform.positionM[1]),
          z
        ], entry.diameterM / 2, entry.widthM);
        wheels += 1;
      }
    }
  }
  return {
    trackRuns,
    wheels,
    triangles: (mesh.indices.length / 3) - beforeTriangles,
    referenceSide
  };
}

function appendCannons(mesh, ir, scale, options = {}) {
  const nodesById = new Map(ir.scene.nodes.map((node) => [node.objectVuid, node]));
  const beforeTriangles = mesh.indices.length / 3;
  let cannons = 0;
  let segments = 0;
  const muzzles = [];
  for (const weapon of ir.weapons || []) {
    if (!Number.isInteger(weapon.objectVuid)) continue;
    const definitions = Array.isArray(weapon.barrelSegments) && weapon.barrelSegments.length
      ? weapon.barrelSegments
      : [{ lengthMm: weapon.barrelLengthMm, wallStartMm: null, wallEndMm: null }];
    const origin = applyWorldTransform([0, 0, 0], weapon.objectVuid, nodesById);
    const axes = [
      applyWorldTransform([1, 0, 0], weapon.objectVuid, nodesById),
      applyWorldTransform([0, 1, 0], weapon.objectVuid, nodesById),
      applyWorldTransform([0, 0, 1], weapon.objectVuid, nodesById)
    ].map((point, axis) => normalize(point.map((value, index) => value - origin[index])) ||
      [0, 1, 2].map((index) => index === axis ? 1 : 0));
    const localToWorldWithoutScale = (point) => origin.map((value, axis) =>
      value + axes[0][axis] * point[0] + axes[1][axis] * point[1] + axes[2][axis] * point[2]
    );
    const localToGem = (point) => sprocketToGem(
      options.ignoreHierarchyScale
        ? localToWorldWithoutScale(point)
        : applyWorldTransform(point, weapon.objectVuid, nodesById),
      scale
    );
    let startZ = 0;
    for (const segment of definitions) {
      const lengthM = Number(segment.lengthMm) / 1000;
      if (!Number.isFinite(lengthM) || lengthM <= 0) continue;
      const caliberRadiusM = Number(weapon.caliberMm) / 2000;
      const fallbackRadius = Number.isFinite(caliberRadiusM) ? caliberRadiusM * 1.35 : 0.05;
      const startWallM = Number(segment.wallStartMm) / 1000;
      const endWallM = Number(segment.wallEndMm) / 1000;
      const startRadius = Number.isFinite(startWallM) && Number.isFinite(caliberRadiusM)
        ? caliberRadiusM + startWallM
        : fallbackRadius;
      const endRadius = Number.isFinite(endWallM) && Number.isFinite(caliberRadiusM)
        ? caliberRadiusM + endWallM
        : fallbackRadius;
      appendLocalFrustum(mesh, localToGem, startZ, startZ + lengthM, startRadius, endRadius);
      startZ += lengthM;
      segments += 1;
    }
    if (startZ > 0) {
      muzzles.push({
        objectVuid: weapon.objectVuid,
        positionGem: localToGem([0, 0, startZ])
      });
    }
    cannons += 1;
  }
  return {
    cannons,
    segments,
    triangles: (mesh.indices.length / 3) - beforeTriangles,
    muzzles
  };
}

function appendProceduralParts(mesh, ir) {
  const runningGear = appendRunningGear(mesh, ir, mesh.statistics.scale);
  const cannons = appendCannons(mesh, ir, mesh.statistics.scale);
  if (mesh.vertices.length > 65535) {
    throw new Error(`Vehicle procedural mesh has ${mesh.vertices.length} vertices; mesh splitting is required.`);
  }
  const unalignedBounds = calculateBounds(mesh.vertices.map((vertex) => vertex.position));
  const groundOffsetGem = -unalignedBounds.min[2];
  if (Math.abs(groundOffsetGem) > 1e-9) {
    for (const vertex of mesh.vertices) vertex.position[2] += groundOffsetGem;
  }
  mesh.statistics.vertexCount = mesh.vertices.length;
  mesh.statistics.triangleCount = mesh.indices.length / 3;
  mesh.statistics.bounds = calculateBounds(mesh.vertices.map((vertex) => vertex.position));
  mesh.statistics.procedural = { runningGear, cannons, groundOffsetGem };
  return mesh.statistics.procedural;
}

module.exports = {
  expandedArrayPositions,
  appendTrackRun,
  appendWidthCylinder,
  appendLocalFrustum,
  appendRunningGear,
  appendCannons,
  appendProceduralParts
};
