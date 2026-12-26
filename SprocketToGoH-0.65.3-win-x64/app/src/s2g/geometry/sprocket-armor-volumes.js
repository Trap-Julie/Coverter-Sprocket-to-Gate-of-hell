'use strict';

const fs = require('fs');
const path = require('path');
const { encodeVolume } = require('../goh/volume');
const { applyWorldTransform, applyWorldTransformWithNormalizedAxes } = require('./coordinate-system');
const { sprocketToGem, polygonNormal } = require('./gem-mesh');
const { mirrorTurretLocalPoint } = require('./sprocket-rig');

function subtract(left, right) {
  return left.map((value, axis) => Number(value) - Number(right[axis]));
}

function dot(left, right) {
  return left.reduce((sum, value, axis) => sum + Number(value) * Number(right[axis]), 0);
}

function mean(points) {
  if (!points.length) return [0, 0, 0];
  return [0, 1, 2].map((axis) =>
    points.reduce((sum, point) => sum + Number(point[axis]), 0) / points.length
  );
}

function toBasis(vector, axes) {
  return axes.map((axis) => dot(vector, axis));
}

function armorRole(structureRole) {
  if (structureRole === 'gun_mount') return { id: 'mantlet', bone: 'gun_rot' };
  if (structureRole === 'turret') return { id: 'turret', bone: 'turret' };
  return { id: 'hull', bone: 'body' };
}

function roleLocalPoint(point, role, rig, hullLiftGem = 0) {
  if (role.id === 'turret' && rig) return mirrorTurretLocalPoint(subtract(point, rig.turretPivotGem));
  if (role.id === 'mantlet' && rig) return toBasis(subtract(point, rig.gunPivotGem), rig.gunLocalAxes);
  if (role.id === 'hull') return [point[0], point[1], Number(point[2]) + Number(hullLiftGem || 0)];
  return [...point];
}

function roleLocalNormal(normal, role, rig) {
  if (role.id === 'turret' && rig) return mirrorTurretLocalPoint(normal);
  if (role.id === 'mantlet' && rig) return toBasis(normal, rig.gunLocalAxes);
  return [...normal];
}

function buildFacePrism(points, normal, depthGem) {
  const count = points.length;
  const inner = points.map((point) => point.map((value, axis) =>
    Number(value) - Number(normal[axis]) * Number(depthGem)
  ));
  const vertices = [
    ...points.map((position) => ({ position: [...position], normal: [...normal] })),
    ...inner.map((position) => ({ position, normal: normal.map((value) => -value) }))
  ];
  const indices = [];
  for (let index = 1; index + 1 < count; index += 1) {
    indices.push(0, index, index + 1);
    indices.push(count, count + index + 1, count + index);
  }
  for (let index = 0; index < count; index += 1) {
    const next = (index + 1) % count;
    indices.push(index, count + index, count + next);
    indices.push(index, count + next, next);
  }
  return { vertices, indices };
}

function thicknessMean(face) {
  const values = (face.thicknessMm || []).map(Number).filter(Number.isFinite);
  return values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : 10;
}

function thicknessLabel(value) {
  return Number(value).toFixed(3).replace('.', 'p');
}

function armorVolumePrefix(role) {
  if (role === 'hull') return 'body';
  if (role === 'mantlet') return 'mantlet';
  return role;
}

function armorVolumeRole(role) {
  if (role === 'hull') return 'armor_hull';
  if (role === 'turret') return 'armor_turret';
  if (role === 'mantlet') return 'armor_mantlet';
  return `armor_${role}`;
}

function mergePlateMeshes(plates) {
  const vertices = [];
  const indices = [];
  for (const plate of plates) {
    const offset = vertices.length;
    vertices.push(...plate.mesh.vertices.map((vertex) => ({
      position: [...vertex.position],
      normal: [...vertex.normal]
    })));
    indices.push(...plate.mesh.indices.map((index) => index + offset));
  }
  return { vertices, indices };
}

function meshBounds(mesh) {
  const points = mesh.vertices.map((vertex) => vertex.position);
  const min = [0, 1, 2].map((axis) => Math.min(...points.map((point) => Number(point[axis]))));
  const max = [0, 1, 2].map((axis) => Math.max(...points.map((point) => Number(point[axis]))));
  return {
    min,
    max,
    size: max.map((value, axis) => Math.max(0.05, value - min[axis]))
  };
}

function boundsFromPoints(points) {
  if (!Array.isArray(points) || !points.length) return null;
  const min = [0, 1, 2].map((axis) => Math.min(...points.map((point) => Number(point[axis]))));
  const max = [0, 1, 2].map((axis) => Math.max(...points.map((point) => Number(point[axis]))));
  return {
    min,
    max,
    size: max.map((value, axis) => Math.max(0.05, value - min[axis]))
  };
}

function intersectBounds(left, right) {
  if (!left || !right) return null;
  const min = [0, 1, 2].map((axis) => Math.max(Number(left.min[axis]), Number(right.min[axis])));
  const max = [0, 1, 2].map((axis) => Math.min(Number(left.max[axis]), Number(right.max[axis])));
  if (max.some((value, axis) => value <= min[axis])) return null;
  return {
    min,
    max,
    size: max.map((value, axis) => value - min[axis])
  };
}

function sizedBounds(min, max) {
  return {
    min: [...min],
    max: [...max],
    size: max.map((value, axis) => Math.max(0.05, Number(value) - Number(min[axis])))
  };
}

function validBounds(bounds, minimumSize = 0.05) {
  return bounds && bounds.max.every((value, axis) =>
    Number(value) - Number(bounds.min[axis]) >= minimumSize
  );
}

function splitBoundsAroundOpenCutout(bounds, cutout) {
  const intersection = intersectBounds(bounds, cutout);
  if (!intersection) return [{ suffix: 'full', bounds }];
  const result = [];
  const add = (suffix, min, max) => {
    const next = sizedBounds(min, max);
    if (validBounds(next)) result.push({ suffix, bounds: next });
  };
  add('left', bounds.min, [bounds.max[0], intersection.min[1], bounds.max[2]]);
  add('right', [bounds.min[0], intersection.max[1], bounds.min[2]], bounds.max);
  add('rear', [bounds.min[0], intersection.min[1], bounds.min[2]], [intersection.min[0], intersection.max[1], bounds.max[2]]);
  add('front', [intersection.max[0], intersection.min[1], bounds.min[2]], [bounds.max[0], intersection.max[1], bounds.max[2]]);
  add('floor', [intersection.min[0], intersection.min[1], bounds.min[2]], [intersection.max[0], intersection.max[1], intersection.min[2]]);
  return result.length ? result : [];
}

function seatSourcePosition(seat) {
  return seat && (seat.worldPositionM || seat.transform && seat.transform.positionM) || null;
}

function crewCutoutPointsByRole(ir, options) {
  const objectVuids = new Set((options.crewCutoutObjectVuids || [])
    .map(Number)
    .filter(Number.isFinite));
  if (!objectVuids.size) return new Map();
  const gemScale = Number(options.gemScale);
  const rig = options.rig || null;
  const hullLiftGem = Number(options.hullLiftGem) || 0;
  const result = new Map();
  for (const seat of ir.crew && ir.crew.seats || []) {
    if (!objectVuids.has(Number(seat.objectVuid))) continue;
    const source = seatSourcePosition(seat);
    if (!Array.isArray(source)) continue;
    const role = seat.inTurret === true ? { id: 'turret', bone: 'turret' } : { id: 'hull', bone: 'body' };
    const point = roleLocalPoint(sprocketToGem(source, gemScale), role, rig, hullLiftGem);
    if (!result.has(role.id)) result.set(role.id, []);
    result.get(role.id).push(point);
  }
  return result;
}

function crewCutoutForBounds(points, bounds, gemScale) {
  const pointBounds = boundsFromPoints(points);
  if (!pointBounds) return null;
  const margin = [
    0.9 * gemScale,
    0.65 * gemScale,
    0.05 * gemScale
  ];
  const cutout = {
    min: [
      pointBounds.min[0] - margin[0],
      pointBounds.min[1] - margin[1],
      pointBounds.min[2] - margin[2]
    ],
    max: [
      pointBounds.max[0] + margin[0],
      pointBounds.max[1] + margin[1],
      Number(bounds.max[2]) + 0.25 * gemScale
    ]
  };
  cutout.min = cutout.min.map((value, axis) => Math.max(Number(bounds.min[axis]), value));
  cutout.max = cutout.max.map((value, axis) => Math.min(Number(bounds.max[axis]), value));
  cutout.size = cutout.max.map((value, axis) => Math.max(0.05, value - cutout.min[axis]));
  return validBounds(cutout) ? cutout : null;
}

function buildSprocketArmorVolumes(ir, entityDirectory, options) {
  const gemScale = Number(options.gemScale);
  const rig = options.rig || null;
  const hullLiftGem = Number(options.hullLiftGem) || 0;
  const mode = String(options.mode || options.optimization || 'component_bounds');
  const exactPlatePrisms = mode === 'exact_plate_prisms' || mode === 'per_plate';
  const crewCutoutBounds = mode === 'crew_cutout_bounds';
  const nodesById = new Map(ir.scene.nodes.map((node) => [node.objectVuid, node]));
  const plates = [];
  let skippedFaceCount = 0;
  let sourceOrder = 0;

  for (const structure of ir.structures || []) {
    const sourceVertices = structure.mesh && structure.mesh.vertices || [];
    const normalizeDimensions = structure.role === 'gun_mount';
    const bodyPoints = sourceVertices.map((point) => sprocketToGem(
      normalizeDimensions
        ? applyWorldTransformWithNormalizedAxes(point, structure.objectVuid, nodesById)
        : applyWorldTransform(point, structure.objectVuid, nodesById),
      gemScale
    ));
    const structureCenter = mean(bodyPoints);
    const role = armorRole(structure.role);
    for (const face of structure.mesh && structure.mesh.faces || []) {
      const sourceIndices = Array.isArray(face.indices) ? face.indices : [];
      if (sourceIndices.length < 3 || sourceIndices.some((index) =>
        !Number.isInteger(index) || index < 0 || index >= bodyPoints.length
      )) {
        skippedFaceCount += 1;
        continue;
      }
      let points = sourceIndices.map((index) => bodyPoints[index]);
      let normal = polygonNormal(points);
      if (!normal) {
        skippedFaceCount += 1;
        continue;
      }
      if (dot(normal, subtract(mean(points), structureCenter)) < -1e-6) {
        points = [...points].reverse();
        normal = polygonNormal(points) || normal.map(x => -x);
      }
      const thicknessMm = thicknessMean(face);
      const localPoints = points.map((point) => roleLocalPoint(point, role, rig, hullLiftGem));
      const localNormal = roleLocalNormal(normal, role, rig);
      const localFacePoints = role.id === 'turret' && rig ? [...localPoints].reverse() : localPoints;
      plates.push({
        role: role.id,
        bone: role.bone,
        thicknessMm,
        sourceOrder: sourceOrder++,
        sourceFaces: [{
          structureObjectVuid: structure.objectVuid,
          sourceVertexCount: sourceIndices.length
        }],
        mesh: buildFacePrism(
          localFacePoints,
          localNormal,
          Math.max(0.05, thicknessMm / 1000 * gemScale)
        )
      });
    }
  }

  fs.mkdirSync(entityDirectory, { recursive: true });
  for (const fileName of fs.readdirSync(entityDirectory)) {
    if (/^(?:body|turret|mantlet)_s2g(?:_\d{3}_[0-9p]+)?\.vol$/i.test(fileName)) {
      fs.unlinkSync(path.join(entityDirectory, fileName));
    }
  }
  if (exactPlatePrisms) {
    const volumes = [];
    for (const plate of plates.sort((left, right) =>
      left.role.localeCompare(right.role) || left.sourceOrder - right.sourceOrder
    )) {
      const prefix = armorVolumePrefix(plate.role);
      const fileName = `${prefix}_s2g_${String(plate.sourceOrder).padStart(3, '0')}_${thicknessLabel(plate.thicknessMm)}.vol`;
      const volumeName = path.basename(fileName, '.vol');
      fs.writeFileSync(path.join(entityDirectory, fileName), encodeVolume(plate.mesh));
      volumes.push({
        name: volumeName,
        bone: plate.bone,
        role: armorVolumeRole(plate.role),
        shape: 'polyhedron',
        fileName,
        vertexCount: plate.mesh.vertices.length,
        triangleCount: plate.mesh.indices.length / 3,
        connectedComponentCount: 1,
        thicknessMm: plate.thicknessMm,
        faceCount: 1,
        sourceStructureObjectVuids: [...new Set(plate.sourceFaces.map((face) => face.structureObjectVuid))],
        sourceFaces: plate.sourceFaces
      });
    }
    return {
      method: 'one closed convex ballistic prism per Sprocket armor face; no global closed hull/turret envelope',
      optimization: 'exact_plate_prisms',
      sourcePlatePrismCount: plates.length,
      runtimeFileCount: volumes.length,
      volumeCount: volumes.length,
      sourceFaceCount: volumes.reduce((sum, volume) => sum + Number(volume.faceCount || 0), 0),
      skippedFaceCount,
      volumes,
      references: volumes.map((volume) => volume.fileName),
      openGapsPreserved: true,
      globalClosedEnvelope: false
    };
  }
  const crewCutoutPoints = crewCutoutBounds ? crewCutoutPointsByRole(ir, {
    ...options,
    gemScale,
    hullLiftGem
  }) : new Map();
  const roleGroups = new Map();
  for (const plate of plates.sort((left, right) =>
    left.role.localeCompare(right.role) || left.sourceOrder - right.sourceOrder
  )) {
    if (!roleGroups.has(plate.role)) roleGroups.set(plate.role, []);
    roleGroups.get(plate.role).push(plate);
  }
  const volumes = [];
  const cutouts = [];
  for (const [role, rolePlates] of roleGroups.entries()) {
    const prefix = role === 'hull' ? 'body' : role;
    const name = `${prefix}_s2g`;
    const mesh = mergePlateMeshes(rolePlates);
    const bounds = meshBounds(mesh);
    const meanThicknessMm = rolePlates.reduce((sum, plate) => sum + plate.thicknessMm, 0) / rolePlates.length;
    const base = {
      name,
      bone: rolePlates[0].bone,
      role: `armor_${role}`,
      shape: 'box',
      bounds,
      optimization: 'component_bounds',
      meanThicknessMm,
      minThicknessMm: Math.min(...rolePlates.map((plate) => plate.thicknessMm)),
      maxThicknessMm: Math.max(...rolePlates.map((plate) => plate.thicknessMm)),
      faceCount: rolePlates.length,
      sourceStructureObjectVuids: [...new Set(rolePlates.map((plate) => plate.sourceFaces[0].structureObjectVuid))]
    };
    const cutout = crewCutoutForBounds(crewCutoutPoints.get(role), bounds, gemScale);
    if (!crewCutoutBounds || !cutout) {
      volumes.push(base);
      continue;
    }
    cutouts.push({ role, bounds: cutout, seatCount: (crewCutoutPoints.get(role) || []).length });
    for (const [index, segment] of splitBoundsAroundOpenCutout(bounds, cutout).entries()) {
      volumes.push({
        ...base,
        name: `${name}_open_${segment.suffix}_${index + 1}`,
        bounds: segment.bounds,
        optimization: 'crew_cutout_bounds',
        cutoutRole: role
      });
    }
  }
  return {
    method: crewCutoutBounds
      ? 'optimized native bounds split around visible crew/open-top voids'
      : 'one native convex bounds volume per Sprocket body, turret and mantlet damage component',
    optimization: crewCutoutBounds ? 'crew_cutout_bounds' : 'component_bounds',
    sourcePlatePrismCount: plates.length,
    runtimeFileCount: volumes.length,
    volumeCount: volumes.length,
    sourceFaceCount: volumes.reduce((sum, volume) => sum + volume.faceCount, 0),
    skippedFaceCount,
    volumes,
    references: [],
    openGapsPreserved: crewCutoutBounds,
    globalClosedEnvelope: !crewCutoutBounds,
    crewCutouts: cutouts
  };
}

module.exports = {
  armorRole,
  buildFacePrism,
  mergePlateMeshes,
  meshBounds,
  buildSprocketArmorVolumes
};
