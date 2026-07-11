'use strict';

const { calculateBounds } = require('../sprocket/geometry');
const { applyWorldTransform } = require('./coordinate-system');
const { sprocketToGem } = require('./gem-mesh');

const GUN_LOCAL_AXES = [
  [1, 0, 0],
  [0, 0, 1],
  [0, 1, 0]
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

function mirrorTurretLocalPoint(point) {
  const y = -Number(point[1]);
  return [Number(point[0]), y || 0, Number(point[2])];
}

function reverseTriangleWinding(indices) {
  const result = [...indices];
  for (let index = 0; index + 2 < result.length; index += 3) {
    [result[index + 1], result[index + 2]] = [result[index + 2], result[index + 1]];
  }
  return result;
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

function isDescendantOf(nodesById, objectVuid, ancestorVuid) {
  let node = nodesById.get(objectVuid);
  const visited = new Set();
  while (node && !visited.has(node.objectVuid)) {
    if (Number(node.objectVuid) === Number(ancestorVuid)) return true;
    visited.add(node.objectVuid);
    node = nodesById.get(node.parentVuid);
  }
  return false;
}

function resolveWeaponRigPlan(ir, gemScale = 1) {
  const nodesById = new Map((ir && ir.scene && ir.scene.nodes || []).map((node) => [node.objectVuid, node]));
  const groups = new Map();
  const fixed = [];
  for (const weapon of ir && ir.weapons || []) {
    const ringVuid = weapon.turretTraverseDeg && Number(weapon.turretTraverseDeg.ringObjectVuid);
    if (!Number.isInteger(ringVuid)) {
      fixed.push({ weaponObjectVuid: weapon.objectVuid, mountProfile: weapon.mountProfile });
      continue;
    }
    if (!groups.has(ringVuid)) groups.set(ringVuid, []);
    groups.get(ringVuid).push(weapon);
  }
  let globalGunIndex = 0;
  const turrets = [...groups.entries()].map(([ringObjectVuid, weapons], turretIndex) => {
    const ring = nodesById.get(ringObjectVuid);
    const pivotGem = ring
      ? sprocketToGem(applyWorldTransform([0, 0, 0], ringObjectVuid, nodesById), gemScale)
      : null;
    const structureVuids = (ir.structures || [])
      .filter((structure) => isDescendantOf(nodesById, structure.objectVuid, ringObjectVuid))
      .map((structure) => structure.objectVuid);
    const guns = weapons.map((weapon, gunIndex) => {
      globalGunIndex += 1;
      const trunnions = ancestorWithTag(nodesById, weapon.objectVuid, 'trunnions') || nodesById.get(weapon.objectVuid);
      const pivot = trunnions
        ? sprocketToGem(applyWorldTransform([0, 0, 0], trunnions.objectVuid, nodesById), gemScale)
        : null;
      return {
        index: gunIndex + 1,
        globalIndex: globalGunIndex,
        bone: globalGunIndex === 1 ? 'gun_rot' : `gun_rot${globalGunIndex - 1}`,
        modelBone: globalGunIndex === 1 ? 'gun' : `gun${globalGunIndex - 1}`,
        foresightBone: `foresight${globalGunIndex}`,
        place: globalGunIndex === 1 ? 'gun' : `gun${globalGunIndex - 1}`,
        weaponObjectVuid: weapon.objectVuid,
        name: weapon.name,
        caliberMm: weapon.caliberMm,
        mountProfile: weapon.mountProfile,
        trunnionsObjectVuid: trunnions && trunnions.objectVuid || null,
        pivotGem: pivot,
        pivotInTurretGem: pivot && pivotGem ? mirrorTurretLocalPoint(subtract(pivot, pivotGem)) : null,
        gunMountStructureVuids: (ir.structures || [])
          .filter((structure) => trunnions && isDescendantOf(nodesById, structure.objectVuid, trunnions.objectVuid))
          .map((structure) => structure.objectVuid),
        elevationDeg: weapon.layingDrive && weapon.layingDrive.elevationDeg || { min: -10, max: 20 }
      };
    });
    return {
      index: turretIndex + 1,
      bone: turretIndex === 0 ? 'turret' : `aux_turret${turretIndex}`,
      ringObjectVuid,
      pivotGem,
      traverseDeg: weapons[0].turretTraverseDeg,
      structureVuids,
      guns
    };
  });
  return {
    profile: turrets.length > 1 ? 'MULTI_TURRET' : turrets.length === 1 ? 'SINGLE_TURRET' : 'FIXED_GUNS',
    turretCount: turrets.length,
    turretGunCount: turrets.reduce((sum, turret) => sum + turret.guns.length, 0),
    fixedGunCount: fixed.length,
    turrets,
    fixed,
    requiresIndependentTurretBones: turrets.length > 1,
    requiresIndependentGunBones: turrets.some((turret) => turret.guns.length > 1)
  };
}

function splitMeshForWeaponRigPlan(mesh, plan) {
  if (!plan || !Array.isArray(plan.turrets) || !plan.turrets.length) return null;
  const assigned = new Set();
  const parts = [];
  const gunStructureIds = new Set(plan.turrets.flatMap((turret) =>
    turret.guns.flatMap((gun) => gun.gunMountStructureVuids || [])
  ).map(Number));
  const turretStructureIds = new Set(plan.turrets.flatMap((turret) =>
    turret.structureVuids || []
  ).map(Number));
  const hullStructures = mesh.structures.filter((structure) =>
    !turretStructureIds.has(Number(structure.objectVuid)) &&
    !gunStructureIds.has(Number(structure.objectVuid))
  );
  parts.push({
    id: 'hull',
    fileName: 'body.ply',
    bone: 'body',
    mesh: extractStructures(mesh, hullStructures)
  });
  for (const turret of plan.turrets) {
    const shellIds = new Set((turret.structureVuids || []).map(Number)
      .filter((objectVuid) => !gunStructureIds.has(objectVuid)));
    const structures = mesh.structures.filter((structure) => shellIds.has(Number(structure.objectVuid)));
    for (const structure of structures) assigned.add(Number(structure.objectVuid));
    const turretId = `turret_${turret.index}`;
    parts.push({
      id: turretId,
      fileName: `${turretId}.ply`,
      bone: turret.bone,
      turretIndex: turret.index,
      mesh: extractStructures(mesh, structures, { originGem: turret.pivotGem, mirrorLocalY: true })
    });
    for (const gun of turret.guns) {
      const ids = new Set((gun.gunMountStructureVuids || []).map(Number));
      const gunStructures = mesh.structures.filter((structure) => ids.has(Number(structure.objectVuid)));
      for (const structure of gunStructures) assigned.add(Number(structure.objectVuid));
      const gunId = `gun_mount_${gun.globalIndex}`;
      parts.push({
        id: gunId,
        fileName: `${gunId}.ply`,
        bone: gun.bone,
        turretIndex: turret.index,
        gunIndex: gun.globalIndex,
        mesh: extractStructures(mesh, gunStructures, {
          originGem: gun.pivotGem,
          axes: GUN_LOCAL_AXES
        })
      });
    }
  }
  const filtered = parts.filter((part) => part.mesh);
  const includedObjects = new Set(hullStructures.map((structure) => Number(structure.objectVuid)));
  for (const objectVuid of assigned) includedObjects.add(objectVuid);
  const missing = mesh.structures.filter((structure) => !includedObjects.has(Number(structure.objectVuid)));
  if (missing.length) {
    throw new Error(`Multi-turret rig left ${missing.length} Sprocket structures unassigned.`);
  }
  const vertexCount = filtered.reduce((sum, part) => sum + part.mesh.vertices.length, 0);
  const triangleCount = filtered.reduce((sum, part) => sum + part.mesh.indices.length / 3, 0);
  if (vertexCount !== mesh.vertices.length || triangleCount !== mesh.indices.length / 3) {
    throw new Error('Multi-turret rig split changed the source plate topology.');
  }
  return { parts: filtered, vertexCount, triangleCount, plan };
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
    gunPositionInTurretGem: casemate
      ? subtract(gunPivotGem, turretPivotGem)
      : mirrorTurretLocalPoint(subtract(gunPivotGem, turretPivotGem)),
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
    vertices.push(...sourceVertices.map((vertex) => {
      const transformed = transformVertex(vertex, originGem, axes);
      if (options.mirrorLocalY) {
        transformed.position = mirrorTurretLocalPoint(transformed.position);
        transformed.normal = mirrorTurretLocalPoint(transformed.normal);
      }
      return transformed;
    }));
    const sourceIndices = mesh.indices.slice(
      structure.triangleStart * 3,
      (structure.triangleStart + structure.triangleCount) * 3
    );
    const remapped = sourceIndices.map((index) => targetStart + index - sourceStart);
    indices.push(...(options.mirrorLocalY ? reverseTriangleWinding(remapped) : remapped));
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
      mesh: rig.casemate
        ? extractStructures(mesh, turretStructures, { originGem: rig.turretPivotGem })
        : extractStructures(mesh, turretStructures, { originGem: rig.turretPivotGem, mirrorLocalY: true })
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
  resolveWeaponRigPlan,
  isDescendantOf,
  mirrorTurretLocalPoint,
  splitMeshForPrimaryRig,
  splitMeshForWeaponRigPlan,
  bodyMeshToGunLocal,
  bodyPointToGunLocal
};
