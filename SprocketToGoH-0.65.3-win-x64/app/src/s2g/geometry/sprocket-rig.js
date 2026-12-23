'use strict';

const { ADDON_GUID } = require('./structure-transform');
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

function firstDescendantWithTag(nodesById, ancestorVuid, tag) {
  return [...nodesById.values()]
    .filter((node) => nodeHasTag(node, tag) && isDescendantOf(nodesById, node.objectVuid, ancestorVuid))
    .sort((left, right) => Number(left.objectVuid) - Number(right.objectVuid))[0] || null;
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

function weaponUsesIndependentTurretRing(weapon) {
  return Boolean(weapon &&
    ['TURRET_MAIN', 'SECONDARY_TURRET'].includes(weapon.mountProfile) &&
    weapon.turretTraverseDeg &&
    Number.isInteger(Number(weapon.turretTraverseDeg.ringObjectVuid)));
}

function weaponUsesFixedMount(weapon) {
  return Boolean(weapon &&
    ['CASEMATE_MAIN', 'FIXED_HULL_GUN'].includes(weapon.mountProfile));
}

function nodeHasTag(node, tag) {
  return Boolean(node && Array.isArray(node.tags) && node.tags.includes(tag));
}

function structuresDescendantOf(ir, nodesById, ancestorVuid, role = null) {
  return (ir.structures || [])
    .filter((structure) =>
      (!role || structure.role === role) &&
      isDescendantOf(nodesById, structure.objectVuid, ancestorVuid)
    )
    .map((structure) => structure.objectVuid);
}

function layingDriveElevationForTrunnions(nodesById, trunnionsObjectVuid) {
  const trunnions = nodesById.get(Number(trunnionsObjectVuid));
  const mantlet = ancestorWithTag(nodesById, Number(trunnionsObjectVuid), 'mantlet') || trunnions;
  const layingDrive = mantlet
    ? firstDescendantWithTag(nodesById, mantlet.objectVuid, 'layingDrive')
    : null;
  const data = layingDrive && layingDrive.componentData || {};
  const blueprint = data.layingDrive && data.layingDrive.blueprint ||
    data.layingDriveBlueprintVuid && data.layingDriveBlueprintVuid.blueprint ||
    null;
  const elevation = blueprint && blueprint.elevation || {};
  return {
    min: Number.isFinite(Number(elevation.min)) ? Number(elevation.min) : -10,
    max: Number.isFinite(Number(elevation.max)) ? Number(elevation.max) : 25
  };
}

function virtualMantletMountsForTurret(ir, nodesById, ringObjectVuid, turretPivotGem, usedTrunnions, allocateIndex, gemScale) {
  return [...nodesById.values()]
    .filter((node) =>
      nodeHasTag(node, 'trunnions') &&
      ancestorWithTag(nodesById, node.objectVuid, 'turretRing')?.objectVuid === ringObjectVuid &&
      !usedTrunnions.has(Number(node.objectVuid))
    )
    .sort((left, right) => Number(left.objectVuid) - Number(right.objectVuid))
    .map((trunnions, mountIndex) => {
      const globalIndex = allocateIndex();
      const pivot = sprocketToGem(applyWorldTransform([0, 0, 0], trunnions.objectVuid, nodesById), gemScale);
      return {
        index: mountIndex + 1,
        globalIndex,
        bone: globalIndex === 1 ? 'gun_rot' : `gun_rot${globalIndex - 1}`,
        modelBone: globalIndex === 1 ? 'mantlet' : `mantlet${globalIndex - 1}`,
        virtual: true,
        trunnionsObjectVuid: trunnions.objectVuid,
        mantletObjectVuid: (ancestorWithTag(nodesById, trunnions.objectVuid, 'mantlet') || {}).objectVuid || null,
        pivotGem: pivot,
        pivotInTurretGem: pivot && turretPivotGem ? mirrorTurretLocalPoint(subtract(pivot, turretPivotGem)) : null,
        gunMountStructureVuids: structuresDescendantOf(ir, nodesById, trunnions.objectVuid, 'gun_mount'),
        elevationDeg: layingDriveElevationForTrunnions(nodesById, trunnions.objectVuid)
      };
    });
}

// Use a private scene for the multi-gun visual pass. Every consumer
// (plates, weapons, attachment models and pivots) reads the same transforms.
function withWeaponFrames(ir) {
  if ((ir.weapons || []).length < 2 || ir.scene.weaponFrames) return ir;
  const nodes = new Map(ir.scene.nodes.map(n => [n.objectVuid,n]));
  const ancestors = new Set();
  for (const weapon of ir.weapons) {
    for (let n=nodes.get(weapon.objectVuid); n && !ancestors.has(n.objectVuid); n=nodes.get(n.parentVuid))
      ancestors.add(n.objectVuid);
  }
  const prepared = ir.scene.nodes.map(n => {
    if (!ancestors.has(n.objectVuid) || !n.transform) return n;
    const transform = {...n.transform,unityEuler:true};
    if (nodeHasTag(n,'mantlet')) transform.childScale = (transform.scale || [1,1,1]).map(s=>s<0?-1:1);
    return {...n, transform};
  });
  return {...ir,scene:{...ir.scene,nodes:prepared,weaponFrames:true}};
}

function frameForward(node, nodes) {
  const at = p => sprocketToGem(applyWorldTransform(p,node.objectVuid,nodes),1);
  const delta = subtract(at([0,0,1]),at([0,0,0]));
  const length = Math.hypot(...delta);
  return length > 1e-8 ? delta.map(v => v/length) : [1,0,0];
}

function yawFrame(forward) {
  const length = Math.hypot(forward[0],forward[1]);
  const x = length > 1e-8 ? forward[0]/length : 1;
  const y = length > 1e-8 ? forward[1]/length : 0;
  return [[x,y,0],[-y,x,0],[0,0,1]];
}

function bindWeaponFrames(turret, nodes) {
  const root = nodes.get(turret.ringObjectVuid) || nodes.get(turret.guns[0]?.trunnionsObjectVuid);
  if (!root || !turret.pivotGem) return;
  const frame = yawFrame(frameForward(root,nodes));
  turret.localAxes = frame;
  for (const gun of [...turret.guns,...turret.mounts]) {
    const node = nodes.get(gun.weaponObjectVuid) || nodes.get(gun.trunnionsObjectVuid);
    if (!node || !gun.pivotGem) continue;
    const forward = frameForward(node,nodes);
    const [horizontal,left] = yawFrame(forward);
    const up = [-horizontal[0]*forward[2],-horizontal[1]*forward[2],Math.hypot(forward[0],forward[1])];
    // GEM matrix34 rows are child axes expressed in the parent's basis.
    gun.localAxes = [forward,up,left.map(v => -v)];
    gun.axesInTurret = gun.localAxes.map(axis=>toBasis(axis,frame));
    gun.pivotInTurretGem = toBasis(subtract(gun.pivotGem,turret.pivotGem), frame);
  }
}

function resolveWeaponRigPlan(ir, gemScale = 1) {
  if (ir) ir = withWeaponFrames(ir);
  const nodesById = new Map((ir && ir.scene && ir.scene.nodes || []).map((node) => [node.objectVuid, node]));
  const groups = new Map();
  const fixed = [];
  const multiple = (ir.weapons || []).length > 1;
  const hullPivots = new Map();
  for (const weapon of ir && ir.weapons || []) {
    // A limited traverse ring is still a real pivot. Hull guns without
    // a ring get their own azimuth axis at the trunnions.
    let ringVuid = weaponUsesIndependentTurretRing(weapon) ||
      (multiple && Number.isInteger(weapon.turretTraverseDeg?.ringObjectVuid))
      ? Number(weapon.turretTraverseDeg.ringObjectVuid)
      : null;
    if (multiple && !Number.isInteger(ringVuid) && nodesById.has(weapon.objectVuid)) {
      const pivot = ancestorWithTag(nodesById,weapon.objectVuid,'trunnions') || nodesById.get(weapon.objectVuid);
      ringVuid = -1 - Number(pivot.objectVuid);
      hullPivots.set(ringVuid,pivot);
    }
    if (!Number.isInteger(ringVuid)) {
      fixed.push({ weaponObjectVuid: weapon.objectVuid, mountProfile: weapon.mountProfile });
      continue;
    }
    if (!groups.has(ringVuid)) groups.set(ringVuid, []);
    groups.get(ringVuid).push(weapon);
  }
  const fixedWeaponRingIds = new Set();
  for (const weapon of ir && ir.weapons || []) {
    if (!weaponUsesFixedMount(weapon) || !weapon.turretTraverseDeg) continue;
    const ringVuid = Number(weapon.turretTraverseDeg.ringObjectVuid);
    if (Number.isInteger(ringVuid)) fixedWeaponRingIds.add(ringVuid);
  }
  for (const ring of nodesById.values()) {
    const ringObjectVuid = Number(ring && ring.objectVuid);
    if (!Number.isInteger(ringObjectVuid) || !nodeHasTag(ring, 'turretRing')) continue;
    if (groups.has(ringObjectVuid) || fixedWeaponRingIds.has(ringObjectVuid)) continue;
    const structureVuids = structuresDescendantOf(ir, nodesById, ringObjectVuid, 'turret');
    if (!structureVuids.length) continue;
    groups.set(ringObjectVuid, []);
  }
  let globalGunIndex = 0;
  const allocateGlobalGunIndex = () => {
    globalGunIndex += 1;
    return globalGunIndex;
  };
  const turrets = [...groups.entries()].map(([ringObjectVuid, weapons], turretIndex) => {
    const hullMount = hullPivots.has(ringObjectVuid);
    const ring = hullPivots.get(ringObjectVuid) || nodesById.get(ringObjectVuid);
    const pivotGem = ring
      ? sprocketToGem(applyWorldTransform([0, 0, 0], ring.objectVuid, nodesById), gemScale)
      : null;
    const structureVuids = structuresDescendantOf(ir, nodesById, ringObjectVuid, 'turret')
      .filter(id => !multiple || ancestorWithTag(nodesById, id, 'turretRing')?.objectVuid === ringObjectVuid);
    const usedTrunnions = new Set();
    const guns = weapons.map((weapon, gunIndex) => {
      const globalIndex = allocateGlobalGunIndex();
      const trunnions = ancestorWithTag(nodesById, weapon.objectVuid, 'trunnions') || nodesById.get(weapon.objectVuid);
      if (trunnions) usedTrunnions.add(Number(trunnions.objectVuid));
      const pivot = trunnions
        ? sprocketToGem(applyWorldTransform([0, 0, 0], trunnions.objectVuid, nodesById), gemScale)
        : null;
      return {
        index: gunIndex + 1,
        globalIndex,
        bone: globalIndex === 1 ? 'gun_rot' : `gun_rot${globalIndex - 1}`,
        modelBone: globalIndex === 1 ? 'gun' : `gun${globalIndex - 1}`,
        foresightBone: `foresight${globalIndex}`,
        place: globalIndex === 1 ? 'gun' : `gun${globalIndex - 1}`,
        weaponObjectVuid: weapon.objectVuid,
        name: weapon.name,
        caliberMm: weapon.caliberMm,
        barrelLengthMm: weapon.barrelLengthMm,
        barrelLengthM: Number(weapon.barrelLengthMm) > 0 ? Number(weapon.barrelLengthMm) / 1000 : null,
        mountProfile: weapon.mountProfile,
        trunnionsObjectVuid: trunnions && trunnions.objectVuid || null,
        pivotGem: pivot,
        pivotInTurretGem: pivot && pivotGem ? mirrorTurretLocalPoint(subtract(pivot, pivotGem)) : null,
        gunMountStructureVuids: trunnions
          ? structuresDescendantOf(ir, nodesById, trunnions.objectVuid, 'gun_mount')
          : [],
        elevationDeg: weapon.layingDrive && weapon.layingDrive.elevationDeg || { min: -10, max: 20 }
      };
    });
    const mounts = hullMount ? [] : virtualMantletMountsForTurret(
      ir,
      nodesById,
      ringObjectVuid,
      pivotGem,
      usedTrunnions,
      allocateGlobalGunIndex,
      gemScale
    );
    const firstWeapon = weapons[0];
    return {
      index: turretIndex + 1,
      bone: turretIndex === 0 ? 'turret' : `aux_turret${turretIndex}`,
      ringObjectVuid,
      pivotGem,
      hullMount,
      traverseDeg: hullMount ? (firstWeapon.layingDrive?.azimuthDeg || {min:-3,max:3})
        : firstWeapon && firstWeapon.turretTraverseDeg || { min: -180, max: 180 },
      structureVuids,
      guns,
      mounts
    };
  });
  const auxiliaryTurretCount = turrets.filter((turret) => turret.guns.length === 0).length;
  const armedTurretCount = turrets.length - auxiliaryTurretCount;
  const profile = armedTurretCount > 1 || (multiple && !fixed.length)
    ? 'MULTI_TURRET'
    : auxiliaryTurretCount > 0 && fixed.length > 0
      ? 'HYBRID_FIXED_AUX_TURRET'
      : armedTurretCount === 1 && auxiliaryTurretCount === 0
        ? 'SINGLE_TURRET'
        : auxiliaryTurretCount > 0
          ? 'AUXILIARY_TURRETS'
          : 'FIXED_GUNS';
  if (profile === 'MULTI_TURRET') turrets.forEach(t=>bindWeaponFrames(t,nodesById));
  if (profile === 'HYBRID_FIXED_AUX_TURRET') {
    turrets.forEach((turret, index) => {
      turret.bone = `aux_turret${index + 1}`;
    });
  }
  return {
    profile,
    turretCount: turrets.length,
    turretGunCount: turrets.reduce((sum, turret) => sum + turret.guns.length, 0),
    fixedGunCount: fixed.length,
    auxiliaryTurretCount,
    turrets,
    fixed,
    requiresIndependentTurretBones: turrets.length > 1 || auxiliaryTurretCount > 0,
    requiresIndependentGunBones: turrets.some((turret) =>
      turret.guns.length > 1 || (turret.guns.length + (turret.mounts || []).length) > 1
    )
  };
}

function splitMeshForWeaponRigPlan(mesh, plan) {
  if (!plan || !Array.isArray(plan.turrets) || !plan.turrets.length) return null;
  const assigned = new Set();
  const parts = [];
  const gunStructureIds = new Set(plan.turrets.flatMap((turret) => [
    ...turret.guns.flatMap((gun) => gun.gunMountStructureVuids || []),
    ...(turret.mounts || []).flatMap((mount) => mount.gunMountStructureVuids || [])
  ]).map(Number));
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
      mesh: extractStructures(mesh, structures, { originGem: turret.pivotGem, axes:turret.localAxes, mirrorLocalY: !turret.localAxes })
    });
    for (const gun of turret.guns) {
      const ids = new Set((gun.gunMountStructureVuids || []).map(Number));
      const gunStructures = mesh.structures.filter((structure) => ids.has(Number(structure.objectVuid)) && !assigned.has(Number(structure.objectVuid)));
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
          axes: gun.localAxes || GUN_LOCAL_AXES
        })
      });
    }
    for (const mount of turret.mounts || []) {
      const ids = new Set((mount.gunMountStructureVuids || []).map(Number));
      const mountStructures = mesh.structures.filter((structure) => ids.has(Number(structure.objectVuid)) &&
        !assigned.has(Number(structure.objectVuid)));
      for (const structure of mountStructures) assigned.add(Number(structure.objectVuid));
      const mountId = `gun_mount_${mount.globalIndex}`;
      parts.push({
        id: mountId,
        fileName: `${mountId}.ply`,
        bone: mount.bone,
        turretIndex: turret.index,
        gunIndex: mount.globalIndex,
        virtualMount: true,
        mesh: extractStructures(mesh, mountStructures, {
          originGem: mount.pivotGem,
          axes: mount.localAxes || GUN_LOCAL_AXES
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
  const casemateRingVuid = casemate && weapon.turretTraverseDeg &&
    Number.isInteger(Number(weapon.turretTraverseDeg.ringObjectVuid))
    ? Number(weapon.turretTraverseDeg.ringObjectVuid)
    : null;
  const turretStructureVuids = casemate
    ? casemateRingVuid !== null
      ? structuresDescendantOf(ir, nodesById, casemateRingVuid, 'turret')
      : (ir.structures || []).filter((structure) => structure.role === 'turret').map((structure) => structure.objectVuid)
    : structuresDescendantOf(ir, nodesById, ring.objectVuid, 'turret');
  const gunMountStructureVuids = trunnions
    ? structuresDescendantOf(ir, nodesById, trunnions.objectVuid, 'gun_mount')
    : (ir.structures || []).filter((structure) => structure.role === 'gun_mount').map((structure) => structure.objectVuid);
  return {
    profile: weapon.mountProfile,
    casemate,
    fallbackLayingLimits: casemate && !weapon.layingDrive,
    weaponObjectVuid: weapon.objectVuid,
    ringObjectVuid: ring ? ring.objectVuid : null,
    casemateRingObjectVuid: casemateRingVuid,
    trunnionsObjectVuid: trunnions.objectVuid,
    turretStructureVuids,
    gunMountStructureVuids,
    pivotSource: trunnions.objectVuid === weapon.objectVuid ? 'fixed cannon origin fallback' : 'trunnions',
    barrelLengthMm: weapon.barrelLengthMm,
    barrelLengthM: Number(weapon.barrelLengthMm) > 0 ? Number(weapon.barrelLengthMm) / 1000 : null,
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

// The single-turret exporter emits only one gun_rot. Its coaxial weapons
// and mantlet armour already ride on that bone. Unclaimed virtual mounts
// would otherwise be included in body.ply, leaving them behind in traverse.
function bindSingleTurretAddons(rig, plan, structures) {
  if (!rig || rig.casemate || !plan || plan.profile !== 'SINGLE_TURRET') return rig;
  const turret = plan.turrets.find(t => t.ringObjectVuid === rig.ringObjectVuid);
  if (!turret || turret.guns.length !== 1) return rig;
  const addons = new Set(structures.filter(s => s.guid === ADDON_GUID && s.role === 'gun_mount')
    .map(s => s.objectVuid));
  const extra = (turret.mounts || []).filter(m => m.virtual)
    .flatMap(m => m.gunMountStructureVuids || []).filter(id => addons.has(id));
  if (!extra.length) return rig;
  return { ...rig, gunMountStructureVuids: [...new Set([...rig.gunMountStructureVuids, ...extra])] };
}

function splitMeshForPrimaryRig(mesh, rig, auxiliaryRigPlan = null) {
  if (!rig) return null;
  const auxiliaryTurrets = auxiliaryRigPlan && Array.isArray(auxiliaryRigPlan.turrets)
    ? auxiliaryRigPlan.turrets.filter((turret) => turret && Array.isArray(turret.guns) && turret.guns.length === 0)
    : [];
  const auxiliaryTurretStructureIds = new Set(auxiliaryTurrets.flatMap((turret) =>
    (turret.structureVuids || []).map(Number)
  ));
  const explicitTurretIds = Array.isArray(rig.turretStructureVuids) && rig.turretStructureVuids.length
    ? new Set(rig.turretStructureVuids.map(Number))
    : null;
  const explicitGunMountIds = Array.isArray(rig.gunMountStructureVuids) && rig.gunMountStructureVuids.length
    ? new Set(rig.gunMountStructureVuids.map(Number))
    : null;
  const turretStructures = mesh.structures.filter((structure) =>
    explicitTurretIds
      ? explicitTurretIds.has(Number(structure.objectVuid))
      : structure.role === 'turret' && !auxiliaryTurretStructureIds.has(Number(structure.objectVuid))
  );
  const gunMountStructures = mesh.structures.filter((structure) =>
    explicitGunMountIds
      ? explicitGunMountIds.has(Number(structure.objectVuid))
      : structure.role === 'gun_mount'
  );
  const primaryTurretIds = new Set(turretStructures.map((structure) => Number(structure.objectVuid)));
  const primaryGunMountIds = new Set(gunMountStructures.map((structure) => Number(structure.objectVuid)));
  const hullStructures = mesh.structures.filter((structure) =>
    !primaryTurretIds.has(Number(structure.objectVuid)) &&
    !primaryGunMountIds.has(Number(structure.objectVuid)) &&
    !auxiliaryTurretStructureIds.has(Number(structure.objectVuid))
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
  for (const turret of auxiliaryTurrets) {
    const ids = new Set((turret.structureVuids || []).map(Number));
    const structures = mesh.structures.filter((structure) => ids.has(Number(structure.objectVuid)));
    const turretId = `turret_${turret.index}`;
    const meshPart = extractStructures(mesh, structures, { originGem: turret.pivotGem, mirrorLocalY: true });
    if (meshPart) {
      parts.push({
        id: turretId,
        fileName: `${turretId}.ply`,
        bone: turret.bone,
        turretIndex: turret.index,
        mesh: meshPart
      });
    }
  }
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
  withWeaponFrames, GUN_LOCAL_AXES,
  resolvePrimaryTurretRig,
  resolveWeaponRigPlan,
  isDescendantOf,
  mirrorTurretLocalPoint,
  bindSingleTurretAddons,
  splitMeshForPrimaryRig,
  splitMeshForWeaponRigPlan,
  bodyMeshToGunLocal,
  bodyPointToGunLocal
};
