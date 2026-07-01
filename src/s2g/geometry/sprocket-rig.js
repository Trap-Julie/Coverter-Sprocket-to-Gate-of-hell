'use strict';

const { calculateBounds } = require('../sprocket/geometry');
const { applyWorldTransform } = require('./coordinate-system');
const { sprocketToGem } = require('./gem-mesh');

const GUN_LOCAL_AXES = [
  [1, 0, 0],
  [0, 0, 1],
  [0, -1, 0]
];

function subtract(a, b) {
  return a.map((value, axis) => Number(value) - Number(b[axis]));
}

function dot(a, b) {
  return a.reduce((sum, value, axis) => sum + Number(value) * Number(b[axis]), 0);
}

function toBasis(vector, axes) {
  return axes.map((axis) => dot(vector, axis));
}

function ancestorWithTag(nodesById, objectVuid, tag) {
  let node = nodesById.get(objectVuid);
  const visited = new Set();
  while (node && !visited.has(node.objectVuid)) {
    visited.add(node.objectVuid);
    if (Array.isArray(node.tags) && node.tags.includes(tag)) return node;
    node = nodesById.get(node.parentVuid);
  }
  return null;
}

function resolvePrimaryTurretRig(ir, gemScale) {
  if (!ir || !ir.scene || !Array.isArray(ir.scene.nodes)) return null;
  let weapon = (ir.weapons || []).find((candidate) =>
    candidate &&
    ['TURRET_MAIN', 'SECONDARY_TURRET'].includes(candidate.mountProfile) &&
    candidate.turretTraverseDeg &&
    Number.isInteger(candidate.turretTraverseDeg.ringObjectVuid)
  );
  const casemate = !weapon;
  if (!weapon) weapon = (ir.weapons || []).find((candidate) =>
    candidate && ['CASEMATE_MAIN', 'FIXED_HULL_GUN'].includes(candidate.mountProfile)
  );
  if (!weapon) return null;
  const nodesById = new Map(ir.scene.nodes.map((node) => [node.objectVuid, node]));
  const ringVuid = casemate ? null : weapon.turretTraverseDeg.ringObjectVuid;
  const ring = casemate ? null : nodesById.get(ringVuid);
  const trunnions = ancestorWithTag(nodesById, weapon.objectVuid, 'trunnions') ||
    (casemate ? nodesById.get(weapon.objectVuid) : null);
  if ((!casemate && !ring) || !trunnions) return null;

  const gunPivotGem = sprocketToGem(
    applyWorldTransform([0, 0, 0], trunnions.objectVuid, nodesById),
    gemScale
  );
  const turretPivotGem = casemate ? [...gunPivotGem] : sprocketToGem(
    applyWorldTransform([0, 0, 0], ring.objectVuid, nodesById),
    gemScale
  );
  const elevation = weapon.layingDrive && weapon.layingDrive.elevationDeg || {};
  const layingAzimuth = weapon.layingDrive && weapon.layingDrive.azimuthDeg || {};
  const traverse = weapon.turretTraverseDeg || layingAzimuth;
  return {
    profile: weapon.mountProfile,
    casemate,
    fallbackLayingLimits: casemate && !weapon.layingDrive,
    weaponObjectVuid: weapon.objectVuid,
    ringObjectVuid: ring ? ring.objectVuid : null,
    trunnionsObjectVuid: trunnions.objectVuid,
    pivotSource: trunnions.objectVuid === weapon.objectVuid ? 'fixed cannon origin fallback' : 'trunnions',
    turretPivotGem,
    gunPivotGem,
    gunPositionInTurretGem: subtract(gunPivotGem, turretPivotGem),
    gunLocalAxes: GUN_LOCAL_AXES.map((axis) => [...axis]),
    traverseDeg: {
      min: Number.isFinite(Number(traverse.min)) ? Number(traverse.min) : casemate ? -3 : -180,
      max: Number.isFinite(Number(traverse.max)) ? Number(traverse.max) : casemate ? 3 : 180
    },
    elevationDeg: {
      min: Number.isFinite(Number(elevation.min)) ? Number(elevation.min) : casemate ? -5 : -10,
      max: Number.isFinite(Number(elevation.max)) ? Number(elevation.max) : casemate ? 15 : 25
    }
  };
}

function transformVertex(vertex, originGem, axes) {
  const relative = subtract(vertex.position, originGem);
  return {
    position: toBasis(relative, axes),
    normal: toBasis(vertex.normal, axes),
    uv: [...vertex.uv]
  };
}

function extractStructures(mesh, selectedStructures, options = {}) {
  if (!selectedStructures.length) return null;
  const originGem = options.originGem || [0, 0, 0];
  const axes = options.axes || [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
  const vertices = [];
  const indices = [];
  for (const structure of selectedStructures) {
    const targetStart = vertices.length;
    const sourceStart = structure.vertexStart;
    const sourceVertices = mesh.vertices.slice(sourceStart, sourceStart + structure.vertexCount);
    vertices.push(...sourceVertices.map((vertex) => transformVertex(vertex, originGem, axes)));
    const sourceIndices = mesh.indices.slice(
      structure.triangleStart * 3,
      (structure.triangleStart + structure.triangleCount) * 3
    );
    indices.push(...sourceIndices.map((index) => targetStart + index - sourceStart));
  }
  return {
    vertices,
    indices,
    material: mesh.material,
    statistics: {
      vertexCount: vertices.length,
      triangleCount: indices.length / 3,
      bounds: calculateBounds(vertices.map((vertex) => vertex.position)),
      objectVuids: selectedStructures.map((structure) => structure.objectVuid),
      roles: [...new Set(selectedStructures.map((structure) => structure.role))]
    }
  };
}

function splitMeshForPrimaryRig(mesh, rig) {
  if (!rig) return null;
  const turretStructures = mesh.structures.filter((structure) => structure.role === 'turret');
  const gunMountStructures = mesh.structures.filter((structure) => structure.role === 'gun_mount');
  const hullStructures = mesh.structures.filter((structure) =>
    structure.role !== 'turret' && structure.role !== 'gun_mount'
  );
  const parts = [
    {
      id: 'hull',
      fileName: 'body.ply',
      bone: 'body',
      mesh: extractStructures(mesh, hullStructures)
    },
    {
      id: 'turret',
      fileName: 'turret.ply',
      bone: 'turret',
      mesh: extractStructures(mesh, turretStructures, { originGem: rig.turretPivotGem })
    },
    {
      id: 'gun_mount',
      fileName: 'gun_mount.ply',
      bone: 'gun_rot',
      mesh: extractStructures(mesh, gunMountStructures, {
        originGem: rig.gunPivotGem,
        axes: rig.gunLocalAxes
      })
    }
  ].filter((part) => part.mesh);
  const vertexCount = parts.reduce((sum, part) => sum + part.mesh.vertices.length, 0);
  const triangleCount = parts.reduce((sum, part) => sum + part.mesh.indices.length / 3, 0);
  if (vertexCount !== mesh.vertices.length || triangleCount !== mesh.indices.length / 3) {
    throw new Error('Rigged mesh split changed the source plate topology.');
  }
  return { parts, vertexCount, triangleCount };
}

function bodyMeshToGunLocal(mesh, rig) {
  if (!rig) return mesh;
  for (const vertex of mesh.vertices) {
    vertex.position = toBasis(subtract(vertex.position, rig.gunPivotGem), rig.gunLocalAxes);
    vertex.normal = toBasis(vertex.normal, rig.gunLocalAxes);
  }
  return mesh;
}

function bodyPointToGunLocal(point, rig) {
  if (!rig) return [...point];
  return toBasis(subtract(point, rig.gunPivotGem), rig.gunLocalAxes);
}

module.exports = {
  GUN_LOCAL_AXES,
  resolvePrimaryTurretRig,
  splitMeshForPrimaryRig,
  bodyMeshToGunLocal,
  bodyPointToGunLocal
};
