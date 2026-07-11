'use strict';

const fs = require('fs');
const path = require('path');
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

function buildSprocketArmorVolumes(ir, entityDirectory, options) {
  const gemScale = Number(options.gemScale);
  const rig = options.rig || null;
  const hullLiftGem = Number(options.hullLiftGem) || 0;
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
        normal = polygonNormal(points);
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
  const roleGroups = new Map();
  for (const plate of plates.sort((left, right) =>
    left.role.localeCompare(right.role) || left.sourceOrder - right.sourceOrder
  )) {
    if (!roleGroups.has(plate.role)) roleGroups.set(plate.role, []);
    roleGroups.get(plate.role).push(plate);
  }
  const volumes = [...roleGroups.entries()].map(([role, rolePlates]) => {
    const prefix = role === 'hull' ? 'body' : role;
    const name = `${prefix}_s2g`;
    const mesh = mergePlateMeshes(rolePlates);
    const bounds = meshBounds(mesh);
    const meanThicknessMm = rolePlates.reduce((sum, plate) => sum + plate.thicknessMm, 0) / rolePlates.length;
    return {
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
  });
  return {
    method: 'one native convex bounds volume per Sprocket body, turret and mantlet damage component',
    optimization: 'component_bounds',
    sourcePlatePrismCount: plates.length,
    runtimeFileCount: volumes.length,
    volumeCount: volumes.length,
    sourceFaceCount: volumes.reduce((sum, volume) => sum + volume.faceCount, 0),
    skippedFaceCount,
    volumes,
    references: []
  };
}

module.exports = {
  armorRole,
  buildFacePrism,
  mergePlateMeshes,
  meshBounds,
  buildSprocketArmorVolumes
};
