'use strict';

const fs = require('fs');
const path = require('path');
const { applyWorldTransform, applyWorldTransformWithNormalizedAxes } = require('./coordinate-system');
const { sprocketToGem, polygonNormal } = require('./gem-mesh');
const { encodeVolume } = require('../goh/volume');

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
  return { id: 'hull', bone: 's2g_hull_visual' };
}

function roleLocalPoint(point, role, rig) {
  if (role.id === 'turret' && rig) return subtract(point, rig.turretPivotGem);
  if (role.id === 'mantlet' && rig) return toBasis(subtract(point, rig.gunPivotGem), rig.gunLocalAxes);
  return [...point];
}

function roleLocalNormal(normal, role, rig) {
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

function appendMesh(target, source) {
  const offset = target.vertices.length;
  target.vertices.push(...source.vertices);
  target.indices.push(...source.indices.map((index) => index + offset));
}

function thicknessMean(face) {
  const values = (face.thicknessMm || []).map(Number).filter(Number.isFinite);
  return values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : 10;
}

function thicknessLabel(value) {
  return Number(value).toFixed(3).replace('.', 'p');
}

function buildSprocketArmorVolumes(ir, entityDirectory, options) {
  const gemScale = Number(options.gemScale);
  const rig = options.rig || null;
  const nodesById = new Map(ir.scene.nodes.map((node) => [node.objectVuid, node]));
  const groups = new Map();
  let skippedFaceCount = 0;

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
      const key = `${role.id}:${thicknessMm.toFixed(3)}`;
      if (!groups.has(key)) groups.set(key, {
        role: role.id,
        bone: role.bone,
        thicknessMm,
        sourceFaces: [],
        mesh: { vertices: [], indices: [] }
      });
      const group = groups.get(key);
      const localPoints = points.map((point) => roleLocalPoint(point, role, rig));
      const localNormal = roleLocalNormal(normal, role, rig);
      appendMesh(group.mesh, buildFacePrism(
        localPoints,
        localNormal,
        Math.max(0.05, thicknessMm / 1000 * gemScale)
      ));
      group.sourceFaces.push({
        structureObjectVuid: structure.objectVuid,
        sourceVertexCount: sourceIndices.length
      });
    }
  }

  fs.mkdirSync(entityDirectory, { recursive: true });
  const volumes = [...groups.values()].sort((left, right) =>
    left.role.localeCompare(right.role) || left.thicknessMm - right.thicknessMm
  ).map((group) => {
    const label = thicknessLabel(group.thicknessMm);
    const name = `s2g_armor_${group.role}_${label}`;
    const fileName = `${name}.vol`;
    fs.writeFileSync(path.join(entityDirectory, fileName), encodeVolume(group.mesh));
    return {
      name,
      fileName,
      bone: group.bone,
      role: `armor_${group.role}`,
      shape: 'polyhedron',
      thicknessMm: group.thicknessMm,
      faceCount: group.sourceFaces.length,
      vertexCount: group.mesh.vertices.length,
      triangleCount: group.mesh.indices.length / 3,
      sourceStructureObjectVuids: [...new Set(group.sourceFaces.map((face) => face.structureObjectVuid))]
    };
  });
  return {
    method: 'closed inward-extruded Sprocket plates grouped by role and mean face thickness',
    volumeCount: volumes.length,
    sourceFaceCount: volumes.reduce((sum, volume) => sum + volume.faceCount, 0),
    skippedFaceCount,
    volumes,
    references: volumes.map((volume) => volume.fileName)
  };
}

module.exports = {
  armorRole,
  buildFacePrism,
  buildSprocketArmorVolumes
};
