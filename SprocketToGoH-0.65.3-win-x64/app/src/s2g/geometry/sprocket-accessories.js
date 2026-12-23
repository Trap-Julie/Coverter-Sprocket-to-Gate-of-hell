'use strict';

const fs = require('fs');
const path = require('path');
const { calculateBounds } = require('../sprocket/geometry');
const { loadSprocketCatalog } = require('../sprocket/addressables-catalog');
const { loadPartRegistry, requirePart, sprocketDataDirectory } = require('../sprocket/part-registry');
const { extractAddressableMesh } = require('../sprocket/assetstudio-extractor');
const { parseObjFile, normalize, ensureGemWinding } = require('./obj-mesh');
const {
  applyLocalTransform,
  applyLocalTransformUnityEuler,
  applyWorldTransform,
  applyWorldTransformUnityEuler,
  eulerDegreesToUnityQuaternion,
  rotateVectorByQuaternion
} = require('./coordinate-system');
const { sprocketToGem } = require('./gem-mesh');
const { automaticWheelInstances } = require('../goh/vanilla-running-gear');
const {
  collectPartModels,
  applyChain,
  transformDirection,
  mergePartModelMeshes
} = require('./sprocket-part-models');
const { addMeshTangents } = require('./mesh-tangents');
const { inspectSprocketPartMaterial, exportSprocketPartMaterial } = require('./sprocket-materials');
const { encodeEply } = require('../goh/eply');
const { GUN_LOCAL_AXES, mirrorTurretLocalPoint } = require('./sprocket-rig');

const ALREADY_CONVERTED_COMPONENT_KEYS = new Set([
  'plateStructure',
  'powertrain',
  'engine',
  'transmission',
  'crewSeat',
  'ammoRack',
  'track',
  'wheelMount',
  'wheelMountArray'
]);

function hideCustomTrunnion(node, nodesById) {
  // Sprocket trunnionsPart and blankMantletPart.
  return node.guid === 'e11ce433-c0b3-4e52-899f-898bfe6d3fd3' &&
    nodesById.get(node.parentVuid)?.guid === '222f379f-f58c-4e09-9d8b-e81de7acab48';
}

const INTERNAL_COMPONENT_KEYS = new Set([
  'powertrainSteering',
  'fuelTank',
  'turretRing',
  'layingDrive',
  'trunnions',
  'cannon'
]);

const EXCLUDED_COMPONENT_KEYS = new Set([
  ...ALREADY_CONVERTED_COMPONENT_KEYS,
  ...INTERNAL_COMPONENT_KEYS
]);

const SECONDARY_WEAPON_PARTS = Object.freeze({
  'c1dcc582-bb84-4c2e-ac0e-996ae0656855': {
    kind: 'browning_30_port', caliberMm: 7.62, gohWeaponId: 'browning_m19a4_tank', mounting: 'port',
    initialFilling: 'ammo mgun_usa belt', beltRounds: 250,
    ammoInventoryItem: 'ammo mgun_usa belt', reserveRounds: 1500
  },
  'e0dadac7-3974-4638-bcb0-39a5d59619e3': {
    kind: 'mg34_port', caliberMm: 7.92, gohWeaponId: 'mg34_tank', mounting: 'port',
    initialFilling: 'ammo mgun_ger belt ap', beltRounds: 150,
    ammoInventoryItem: 'ammo mgun_ger belt ap', reserveRounds: 900
  },
  '845303c3-4da2-42d9-9b05-d8d277c20265': {
    kind: 'browning_50_roof', caliberMm: 12.7, gohWeaponId: 'browning_m2', mounting: 'roof',
    initialFilling: null, beltRounds: 100,
    ammoInventoryItem: 'ammo hmgun_usa', reserveRounds: 600
  },
  '01c4af63-95ac-4c94-a300-f09d68d18c07': {
    kind: 'dshkm_roof', caliberMm: 12.7, gohWeaponId: 'dshk', mounting: 'roof',
    initialFilling: 'hmgun_rus api', beltRounds: 50,
    ammoInventoryItem: 'ammo hmgun_rus api', reserveRounds: 750
  },
  '495b387b-c687-48ed-97fd-c701f976ac30': {
    kind: 'besa_turret', caliberMm: 7.92, gohWeaponId: 'besa', mounting: 'turret',
    initialFilling: 'ammo mgun_ger belt mk2', beltRounds: 225,
    ammoInventoryItem: 'ammo mgun_ger belt mk2', reserveRounds: 1350
  },
  'catalog:mg42_tank_port': {
    kind: 'mg42_tank_port', caliberMm: 7.92, gohWeaponId: 'mg42_tank', mounting: 'port',
    initialFilling: 'ammo mgun_ger belt ap', beltRounds: 150,
    ammoInventoryItem: 'ammo mgun_ger belt ap', reserveRounds: 1200
  },
  'catalog:dt_tank': {
    kind: 'dt_tank', caliberMm: 7.62, gohWeaponId: 'dt', mounting: 'turret',
    initialFilling: 'ammo mgun_rus dt', beltRounds: 63,
    ammoInventoryItem: 'ammo mgun_rus dt', reserveRounds: 756
  },
  'catalog:sg43_tank': {
    kind: 'sg43_tank', caliberMm: 7.62, gohWeaponId: 'sg43', mounting: 'turret',
    initialFilling: 'ammo mgun_rus belt ap', beltRounds: 250,
    ammoInventoryItem: 'ammo mgun_rus belt ap', reserveRounds: 1500
  },
  'catalog:vickers_tank': {
    kind: 'vickers_tank', caliberMm: 7.7, gohWeaponId: 'vickers_tank', mounting: 'turret',
    initialFilling: 'ammo mgun_eng belt', beltRounds: 250,
    ammoInventoryItem: 'ammo mgun_eng belt', reserveRounds: 1500
  },
  'catalog:berezin_roof': {
    kind: 'berezin_roof', caliberMm: 12.7, gohWeaponId: 'berezin', mounting: 'roof',
    initialFilling: 'ammo hmgun_rus api', beltRounds: 100,
    ammoInventoryItem: 'ammo hmgun_rus api', reserveRounds: 600
  },
  'catalog:maxim_1910_turret': {
    kind: 'maxim_1910_turret', caliberMm: 7.62, gohWeaponId: 'maxim_1910_30', mounting: 'turret',
    initialFilling: 'ammo mgun_rus belt ap', beltRounds: 250,
    ammoInventoryItem: 'ammo mgun_rus belt ap', reserveRounds: 1500
  },
  'catalog:maxim_m09_31_turret': {
    kind: 'maxim_m09_31_turret', caliberMm: 7.62, gohWeaponId: 'maxim_m09_31', mounting: 'turret',
    initialFilling: 'ammo mgun_rus belt ap', beltRounds: 250,
    ammoInventoryItem: 'ammo mgun_rus belt ap', reserveRounds: 1500
  },
  'catalog:maxim_m32_turret': {
    kind: 'maxim_m32_turret', caliberMm: 7.62, gohWeaponId: 'maxim_m32', mounting: 'turret',
    initialFilling: 'ammo mgun_rus belt ap', beltRounds: 250,
    ammoInventoryItem: 'ammo mgun_rus belt ap', reserveRounds: 1500
  },
  'catalog:vehicle_flamethrower': {
    kind: 'vehicle_flamethrower', caliberMm: 0, gohWeaponId: 'e4_5_flame_thrower',
    gohSetCategory: 'flame', mounting: 'turret', weaponType: 'secondary_flamer',
    initialFilling: null, beltRounds: 0,
    ammoInventoryItem: 'ammo flame_thrower', reserveRounds: 300
  }
});

const MAX_EPLY_VERTICES = 64000;

const NATIVE_DECORATION_TEXTURE_NAMES = new Set([
  'sandbag1',
  'sandbag2',
  'sandbag3',
  'woodenblock',
  'tarp',
  'shovelandaxe',
  'log',
  'fireextinguisherandcutters',
  'bedrolls',
  'woodentrimvane',
  'usjerrycan',
  'woodencrate'
]);

const NATIVE_DECORATION_TEXTURE_GUIDS = new Set([
  'e003986a-95c7-47ea-9fa5-fb346796043b',
  '0498f201-cd4b-43ff-9356-2c10daf226ad',
  '812e4632-ea57-464e-8b73-2eb9cc1761f2',
  '47e83e22-9b97-4dc1-a9d3-12ca2d043453',
  '7d9815e2-29ff-4bec-8761-0246203bb460',
  '2f657c6e-8ef0-4340-a177-4db561ba97bf',
  '5ab6e921-8670-49d4-b31a-7bcb33a8855f',
  'e8fb9555-27cf-48e6-bac2-30c2cd5b139c',
  'a89dc3f5-3c13-4705-beec-76df9d096d39',
  '80fc743a-3525-467e-ae14-58b62d6b08cf',
  '381303cf-dbb9-435f-8ce0-2bf73549deaf',
  'ee365e3e-2234-4f8a-bb64-63f1c74ca4d7'
]);

const SPARE_TRACKS_GUID = '3c589b94-9a52-43a6-9efa-8994fa4c2c3b';
const SPARE_WHEEL_GUID = '293e9b84-7aa7-4d9b-9159-5e7a38cc5c89';

const SPARE_ARMOR_FALLBACK_THICKNESS_MM = Object.freeze({
  spare_tracks: 20,
  spare_wheel: 20,
  track_panel: 12,
  fender: 5
});

const SPARE_ARMOR_THICKNESS_KEYS = new Set([
  'thickness',
  'thicknessmm',
  'armorthickness',
  'armorthicknessmm',
  'armourthickness',
  'armourthicknessmm',
  'armor',
  'armormm',
  'armour',
  'armourmm',
  'platethickness',
  'platethicknessmm',
  'materialthickness',
  'materialthicknessmm'
]);

function normalizedPartToken(value) {
  return String(value || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '');
}

function normalizedPartName(part) {
  return normalizedPartToken(part && part.name);
}

function normalizedPartTags(part) {
  return Array.isArray(part && part.tags)
    ? part.tags.map(normalizedPartToken)
    : [];
}

function accessoryUsesNativeDecorationTexture(part) {
  if (!part) return false;
  const guid = String(part.guid || '').toLowerCase();
  return NATIVE_DECORATION_TEXTURE_GUIDS.has(guid) ||
    NATIVE_DECORATION_TEXTURE_NAMES.has(normalizedPartName(part));
}

function spareArmorKind(part) {
  if (!part) return null;
  const guid = String(part.guid || '').toLowerCase();
  const name = normalizedPartName(part);
  const tags = normalizedPartTags(part);
  if (guid === SPARE_TRACKS_GUID || name === 'sparetracks') return 'spare_tracks';
  if (guid === SPARE_WHEEL_GUID || name === 'sparewheel') return 'spare_wheel';
  if (tags.includes('trackpanel') || name.includes('trackpanel')) return 'track_panel';
  if (tags.includes('fender') || name.includes('fender')) return 'fender';
  return null;
}

function isSpareArmorPart(part) {
  return Boolean(spareArmorKind(part));
}

function normalizeSourceThicknessMm(value) {
  if (Array.isArray(value)) {
    return value
      .map(normalizeSourceThicknessMm)
      .filter((candidate) => candidate !== null)
      .sort((left, right) => right - left)[0] || null;
  }
  const number = Number(value);
  if (!Number.isFinite(number) || number <= 0) return null;
  // Sprocket part metadata is mixed across systems. Small decimal values are
  // treated as metres; whole values are already millimetres.
  const millimeters = number <= 1 ? number * 1000 : number;
  return Number.isFinite(millimeters) && millimeters > 0 && millimeters <= 1000
    ? millimeters
    : null;
}

function collectSourceThicknessCandidates(value, result = [], depth = 0) {
  if (!value || typeof value !== 'object' || depth > 6) return result;
  if (Array.isArray(value)) {
    for (const entry of value) collectSourceThicknessCandidates(entry, result, depth + 1);
    return result;
  }
  for (const [key, child] of Object.entries(value)) {
    const normalizedKey = normalizedPartToken(key);
    if (SPARE_ARMOR_THICKNESS_KEYS.has(normalizedKey)) {
      const thickness = normalizeSourceThicknessMm(child);
      if (thickness !== null) result.push(thickness);
      continue;
    }
    if (child && typeof child === 'object') {
      collectSourceThicknessCandidates(child, result, depth + 1);
    }
  }
  return result;
}

function spareArmorThicknessProfile(part, kind) {
  const candidates = collectSourceThicknessCandidates(part)
    .filter((value) => Number.isFinite(value) && value > 0);
  if (candidates.length) {
    return {
      thicknessMm: Math.max(...candidates),
      source: 'sprocket_part_metadata',
      candidatesMm: candidates
    };
  }
  return {
    thicknessMm: SPARE_ARMOR_FALLBACK_THICKNESS_MM[kind] || 20,
    source: 'fallback_by_spare_armor_kind'
  };
}

function subtract(a, b) {
  return a.map((value, axis) => Number(value) - Number(b[axis]));
}

function dot(a, b) {
  return a.reduce((sum, value, axis) => sum + Number(value) * Number(b[axis]), 0);
}

function toBasis(vector, axes) {
  return axes.map((axis) => dot(vector, axis));
}

function cross(left, right) {
  return [
    left[1] * right[2] - left[2] * right[1],
    left[2] * right[0] - left[0] * right[2],
    left[0] * right[1] - left[1] * right[0]
  ];
}

function ancestry(node, nodesById) {
  const result = [];
  const visited = new Set();
  let current = node;
  while (current && !visited.has(current.objectVuid)) {
    visited.add(current.objectVuid);
    result.push(current);
    current = nodesById.get(current.parentVuid);
  }
  return result;
}

function accessoryRigRole(node, nodesById) {
  const chain = ancestry(node, nodesById);
  if (chain.some((entry) => (entry.tags || []).some((tag) =>
    ['trunnions', 'mantlet', 'layingDrive', 'cannon'].includes(tag)
  ))) return 'gun';
  if (chain.some((entry) => (entry.tags || []).includes('turretRing'))) return 'turret';
  return 'body';
}

function accessoryRigBinding(node, nodesById, rig, rigPlan = null) {
  if (!rig && !rigPlan) {
    return { role: 'body', rig: null };
  }
  if (rigPlan && Array.isArray(rigPlan.turrets) && rigPlan.turrets.length) {
    const ancestors = new Set(ancestry(node, nodesById).map((entry) => Number(entry.objectVuid)));
    for (const turret of rigPlan.turrets) {
      // The mixed primary + auxiliary exporter names its main groups gun and turret.
      const primary = rig && rigPlan.profile === 'AUXILIARY_TURRETS' &&
        Number(turret.ringObjectVuid) === Number(rig.ringObjectVuid);
      for (const gun of turret.guns) {
        if (ancestors.has(Number(gun.trunnionsObjectVuid)) || ancestors.has(Number(gun.weaponObjectVuid))) {
          return {
            role: primary ? "gun" : `gun_${gun.globalIndex}`,
            rig: {
              gunPivotGem: gun.pivotGem,
              gunLocalAxes: gun.localAxes || GUN_LOCAL_AXES, useWorldFrame: !!gun.localAxes,
              weaponObjectVuid: gun.weaponObjectVuid,
              trunnionsObjectVuid: gun.trunnionsObjectVuid,
              barrelLengthM: gun.barrelLengthM || (Number(gun.barrelLengthMm) > 0 ? Number(gun.barrelLengthMm) / 1000 : null)
            }
          };
        }
      }
      for (const mount of turret.mounts || []) {
        const trunnionsObjectVuid = Number(mount.trunnionsObjectVuid);
        const mantletObjectVuid = Number(mount.mantletObjectVuid);
        if (
          (Number.isInteger(trunnionsObjectVuid) && ancestors.has(trunnionsObjectVuid)) ||
          (Number.isInteger(mantletObjectVuid) && ancestors.has(mantletObjectVuid))
        ) {
          return {
            role: primary ? "gun" : `gun_${mount.globalIndex}`,
            rig: {
              gunPivotGem: mount.pivotGem,
              gunLocalAxes: mount.localAxes || GUN_LOCAL_AXES, useWorldFrame: !!mount.localAxes,
              trunnionsObjectVuid: mount.trunnionsObjectVuid,
              mantletObjectVuid: mount.mantletObjectVuid,
              virtualMantlet: true
            }
          };
        }
      }
      if (ancestors.has(Number(turret.ringObjectVuid))) {
        return {
          role: primary ? "turret" : `turret_${turret.index}`,
          rig: { turretPivotGem: turret.pivotGem, turretAxes:turret.localAxes }
        };
      }
    }
    return { role: 'body', rig };
  }
  return { role: accessoryRigRole(node, nodesById), rig };
}

function isExternalAccessoryNode(node) {
  return !(node.componentKeys || []).some((key) => EXCLUDED_COMPONENT_KEYS.has(key));
}

function accessoryExportCategory(node) {
  const keys = node.componentKeys || [];
  if (keys.some((key) => ALREADY_CONVERTED_COMPONENT_KEYS.has(key))) return 'already_converted_or_unrendered';
  if (keys.some((key) => INTERNAL_COMPONENT_KEYS.has(key))) return 'internal';
  return 'external';
}

function hasImplicitMirroredSibling(node, nodesById) {
  const flags = Number(node && node.sourceFlags);
  const guid = String(node && node.guid || '').toLowerCase();
  if (!guid || !Number.isFinite(flags) || (flags & 1) !== 0) return false;
  for (const sibling of nodesById.values()) {
    if (!sibling || sibling.objectVuid === node.objectVuid) continue;
    if (sibling.parentVuid !== node.parentVuid) continue;
    if (String(sibling.guid || '').toLowerCase() !== guid) continue;
    const siblingFlags = Number(sibling.sourceFlags);
    if (!Number.isFinite(siblingFlags) || (siblingFlags & 1) !== 1) continue;
    if ((siblingFlags & ~1) !== (flags & ~1)) continue;
    return true;
  }
  return false;
}

function roleTransform(position, normal, role, rig) {
  if (role === 'turret' || role.startsWith('turret_')) {
    if (rig.turretAxes) return {
      position: toBasis(subtract(position,rig.turretPivotGem),rig.turretAxes),
      normal: toBasis(normal,rig.turretAxes)
    };
    return {
      position: mirrorTurretLocalPoint(subtract(position, rig.turretPivotGem)),
      normal: mirrorTurretLocalPoint(normal)
    };
  }
  if (role === 'gun' || role.startsWith('gun_')) {
    return {
      position: toBasis(subtract(position, rig.gunPivotGem), rig.gunLocalAxes),
      normal: normalize(toBasis(normal, rig.gunLocalAxes))
    };
  }
  return { position, normal };
}

function isGunRole(role) {
  return role === 'gun' || String(role || '').startsWith('gun_');
}

function transformPointToAncestorLocal(point, objectVuid, ancestorVuid, nodesById, unityEuler = true) {
  if (!Number.isInteger(Number(objectVuid)) || !Number.isInteger(Number(ancestorVuid))) return null;
  let result = [...point].map(Number);
  let node = nodesById.get(Number(objectVuid));
  const visited = new Set();
  const localTransform = unityEuler ? applyLocalTransformUnityEuler : applyLocalTransform;
  while (node && !visited.has(node.objectVuid)) {
    if (Number(node.objectVuid) === Number(ancestorVuid)) return result;
    visited.add(node.objectVuid);
    result = localTransform(result, node.transform);
    node = nodesById.get(node.parentVuid);
  }
  return null;
}

function vectorToAncestorLocal(vector, objectVuid, ancestorVuid, nodesById, unityEuler = true) {
  const origin = transformPointToAncestorLocal([0, 0, 0], objectVuid, ancestorVuid, nodesById, unityEuler);
  const endpoint = transformPointToAncestorLocal(vector, objectVuid, ancestorVuid, nodesById, unityEuler);
  if (!origin || !endpoint) return null;
  return subtract(endpoint, origin);
}

function barrelForwardMapping(localZ, rig, weaponNode) {
  const sourceZ = Number(localZ);
  const barrelLengthM = Number(rig && rig.barrelLengthM);
  const scale = Array.isArray(weaponNode && weaponNode.transform && weaponNode.transform.scale)
    ? weaponNode.transform.scale.map((value) => Number(value))
    : [];
  const scaleZ = Number(scale[2]);
  const hasRealBarrelLength = Number.isFinite(barrelLengthM) && barrelLengthM > 0;
  const scaleAlreadyLooksLikeLength = hasRealBarrelLength &&
    Number.isFinite(scaleZ) &&
    scaleZ > 0 &&
    Math.abs(scaleZ - barrelLengthM) / barrelLengthM < 0.15;
  if (hasRealBarrelLength && Number.isFinite(sourceZ) && Math.abs(sourceZ) <= 1.25 && !scaleAlreadyLooksLikeLength) {
    return {
      forwardM: sourceZ * barrelLengthM,
      method: 'weapon_local_z_fraction_to_barrel_length',
      barrelLengthM,
      weaponScale: scale
    };
  }
  return {
    forwardM: Number.isFinite(sourceZ) ? sourceZ : 0,
    method: 'weapon_local_z_meters',
    barrelLengthM: hasRealBarrelLength ? barrelLengthM : null,
    weaponScale: scale
  };
}

function weaponLocalPointToGeneratedGunLocal(point, rig, gemScale, weaponNode) {
  const mapping = barrelForwardMapping(point[2], rig, weaponNode);
  return {
    position: [
      mapping.forwardM * gemScale,
      Number(point[1]) * gemScale,
      -Number(point[0]) * gemScale
    ],
    mapping
  };
}

function weaponLocalVectorToGeneratedGunLocal(vector) {
  return normalize([
    Number(vector[2]),
    Number(vector[1]),
    -Number(vector[0])
  ]);
}

function gunLocalPointFromNodeLocal(point, node, nodesById, rig, gemScale, unityEuler = true) {
  if (!node || !rig || rig.useWorldFrame || !Number.isInteger(Number(rig.weaponObjectVuid))) return null;
  const weaponVuid = Number(rig.weaponObjectVuid);
  const weaponLocal = transformPointToAncestorLocal(point, node.objectVuid, weaponVuid, nodesById, unityEuler);
  if (!weaponLocal) return null;
  const weaponNode = nodesById.get(weaponVuid);
  const converted = weaponLocalPointToGeneratedGunLocal(weaponLocal, rig, gemScale, weaponNode);
  return {
    position: converted.position,
    weaponLocalPositionM: weaponLocal.map(Number),
    mapping: converted.mapping
  };
}

function gunLocalNormalFromNodeLocal(localNormal, node, nodesById, rig, unityEuler = true) {
  if (!node || !rig || rig.useWorldFrame || !Number.isInteger(Number(rig.weaponObjectVuid))) return null;
  const vector = vectorToAncestorLocal(localNormal, node.objectVuid, Number(rig.weaponObjectVuid), nodesById, unityEuler);
  return vector ? weaponLocalVectorToGeneratedGunLocal(vector) : null;
}

function gunAttachmentDebug(node, nodesById, rig, gemScale, unityEuler = true) {
  const origin = gunLocalPointFromNodeLocal([0, 0, 0], node, nodesById, rig, gemScale, unityEuler);
  if (!origin) return null;
  return {
    method: 'weapon-local attachment transformed into generated cannon local space',
    objectVuid: node.objectVuid,
    parentVuid: node.parentVuid,
    weaponObjectVuid: rig.weaponObjectVuid,
    trunnionsObjectVuid: rig.trunnionsObjectVuid || null,
    sourceLocalPositionM: origin.weaponLocalPositionM,
    finalPositionGem: origin.position,
    longitudinalPlacement: {
      method: origin.mapping.method,
      barrelLengthM: origin.mapping.barrelLengthM,
      weaponScale: origin.mapping.weaponScale,
      finalForwardGem: origin.position[0]
    }
  };
}

function secondaryWeaponPartProfile(part, role) {
  const profile = part && SECONDARY_WEAPON_PARTS[String(part.guid)];
  if (!profile) return null;
  const mount = profile.mounting === 'roof'
    ? 'roof'
    : role === 'body' ? 'hull' : role === 'gun' || role.startsWith('gun_') ? 'coaxial' : 'turret';
  return {
    ...profile,
    rigRole: role,
    mount,
    yawLimitsDeg: mount === 'roof' ? [-45, 45] : mount === 'coaxial' ? [-2, 2] : [-10, 10],
    pitchLimitsDeg: mount === 'roof' ? [-10, 40] : mount === 'coaxial' ? [-2, 2] : [-8, 12]
  };
}

function secondaryWeaponProfileByKind(kind, role) {
  const profile = Object.values(SECONDARY_WEAPON_PARTS).find((entry) => entry.kind === kind);
  if (!profile) return null;
  const mount = profile.mounting === 'roof'
    ? 'roof'
    : role === 'body' ? 'hull' : role === 'gun' || role.startsWith('gun_') ? 'coaxial' : 'turret';
  return {
    ...profile,
    rigRole: role,
    mount,
    yawLimitsDeg: mount === 'roof' ? [-45, 45] : mount === 'coaxial' ? [-2, 2] : [-10, 10],
    pitchLimitsDeg: mount === 'roof' ? [-10, 40] : mount === 'coaxial' ? [-2, 2] : [-8, 12]
  };
}

function placedPartAnchor(node, nodesById, role, rig, gemScale, unityEuler = false) {
  if (isGunRole(role)) {
    const gunOrigin = gunLocalPointFromNodeLocal([0, 0, 0], node, nodesById, rig, gemScale, unityEuler);
    const gunForward = gunLocalPointFromNodeLocal([0, 0, 1], node, nodesById, rig, gemScale, unityEuler);
    if (gunOrigin && gunForward) {
      const worldTransformForDebug = unityEuler ? applyWorldTransformUnityEuler : applyWorldTransform;
      const originForDebug = worldTransformForDebug([0, 0, 0], node.objectVuid, nodesById);
      return {
        worldPositionM: originForDebug,
        positionGem: gunOrigin.position,
        forwardGem: normalize(subtract(gunForward.position, gunOrigin.position)),
        cannonAttachment: gunAttachmentDebug(node, nodesById, rig, gemScale, unityEuler)
      };
    }
  }
  const worldTransform = unityEuler ? applyWorldTransformUnityEuler : applyWorldTransform;
  const origin = worldTransform([0, 0, 0], node.objectVuid, nodesById);
  const forwardPoint = worldTransform([0, 0, 1], node.objectVuid, nodesById);
  const worldForward = normalize(subtract(forwardPoint, origin));
  const bodyPosition = sprocketToGem(origin, gemScale);
  const bodyForward = normalize([worldForward[2], -worldForward[0], worldForward[1]]);
  const transformed = roleTransform(bodyPosition, bodyForward, role, rig);
  return {
    worldPositionM: origin,
    positionGem: transformed.position,
    forwardGem: transformed.normal
  };
}

function exhaustComponentProfile(part) {
  const component = part && (part.components || []).find((entry) => entry.type === 'exhaust');
  const info = component && component.info || {};
  if (!Array.isArray(info.outputPosition) || info.outputPosition.length < 3) return null;
  return {
    outputPositionM: info.outputPosition.slice(0, 3).map(Number),
    outputRotationDeg: Array.isArray(info.outputRotation)
      ? info.outputRotation.slice(0, 3).map(Number)
      : [0, 0, 0],
    modelFileID: info.modelFileID || null
  };
}

function placedExhaustOutlet(node, nodesById, role, rig, gemScale, exhaust, unityEuler = true) {
  if (!exhaust) return null;
  const worldTransform = unityEuler ? applyWorldTransformUnityEuler : applyWorldTransform;
  const worldPosition = worldTransform(exhaust.outputPositionM, node.objectVuid, nodesById);
  const localForward = normalize(rotateVectorByQuaternion(
    [0, 0, 1],
    eulerDegreesToUnityQuaternion(exhaust.outputRotationDeg)
  ));
  const worldForwardPoint = worldTransform(
    exhaust.outputPositionM.map((value, axis) => value + localForward[axis] * 0.2),
    node.objectVuid,
    nodesById
  );
  const worldForward = normalize(subtract(worldForwardPoint, worldPosition));
  const bodyPosition = sprocketToGem(worldPosition, gemScale);
  const bodyForward = normalize([worldForward[2], -worldForward[0], worldForward[1]]);
  const transformed = roleTransform(bodyPosition, bodyForward, role, rig);
  return {
    outputPositionM: exhaust.outputPositionM,
    outputRotationDeg: exhaust.outputRotationDeg,
    worldPositionM: worldPosition,
    positionGem: transformed.position,
    forwardGem: transformed.normal
  };
}

function meshInWeaponBasis(mesh, anchor) {
  const forward = normalize(anchor.forwardGem);
  const referenceUp = Math.abs(forward[2]) > 0.95 ? [0, 1, 0] : [0, 0, 1];
  const right = normalize(cross(referenceUp, forward));
  const up = normalize(cross(forward, right));
  const axes = [forward, right, up];
  const result = {
    material: mesh.material,
    vertices: mesh.vertices.map((vertex) => ({
      position: toBasis(subtract(vertex.position, anchor.positionGem), axes),
      normal: normalize(toBasis(vertex.normal, axes)),
      uv: [...vertex.uv]
    })),
    indices: [...mesh.indices]
  };
  ensureGemWinding(result);
  return { mesh: result, axes };
}

function clampFinite(value, minimum, maximum) {
  const number = Number(value);
  if (!Number.isFinite(number)) return minimum;
  return Math.max(minimum, Math.min(maximum, number));
}

function dynamicPartTargetSize(node, part, gemScale) {
  const dynamic = node && node.dynamicGeometry || {};
  const ring = dynamic.turretRing;
  if (ring && Number(ring.diameterM) > 0 && Number(ring.heightM) > 0) {
    return {
      kind: 'turret_ring',
      modelFileId: 'ringModel',
      sizeGem: [
        Number(ring.diameterM) * gemScale,
        Number(ring.diameterM) * gemScale,
        Number(ring.heightM) * gemScale
      ],
      source: { ...ring }
    };
  }
  const breech = dynamic.cannonBreech;
  const breechComponent = part && (part.components || []).find((component) => component.type === 'cannonBreech');
  const dimensions = breechComponent && breechComponent.info && breechComponent.info.dimensions;
  if (breech && Number(breech.breechLengthM) > 0 && Array.isArray(dimensions) && dimensions.length === 3) {
    const length = Number(breech.breechLengthM);
    const caliber = Number(breech.caliberM) > 0 ? Number(breech.caliberM) : 0.075;
    const source = dimensions.map((value) => Math.abs(Number(value)) || 0);
    const sourceForward = source[2] > 1e-6 ? source[2] : Math.max(...source, 1);
    // Sprocket's cannonBreech dimensions are model proportions, while the
    // authored breechLength is the actual breech length.  Scaling every axis
    // directly by breechLength makes long casemate breeches grow vertically and
    // laterally until they can clip nearby roof plates.  Keep the source
    // proportions but anchor forward length to breechLength and bound the cross
    // section by caliber-derived limits.
    const forwardM = Math.max(length, caliber * 3);
    const lateralRawM = forwardM * (source[0] || sourceForward) / sourceForward;
    const verticalRawM = forwardM * (source[1] || sourceForward) / sourceForward;
    const lateralM = clampFinite(
      lateralRawM,
      caliber * 2.5,
      Math.max(caliber * 4, Math.min(forwardM * 0.85, caliber * 9))
    );
    const verticalM = clampFinite(
      verticalRawM,
      caliber * 1.8,
      Math.max(caliber * 3, Math.min(forwardM * 0.65, caliber * 7))
    );
    return {
      kind: 'cannon_breech',
      modelFileId: 'breechModel',
      // GEM gun-local axes are forward(Z), lateral(X), vertical(Y).
      sizeGem: [
        forwardM * gemScale,
        lateralM * gemScale,
        verticalM * gemScale
      ],
      source: {
        ...breech,
        partDimensions: source,
        sourceForwardDimension: sourceForward,
        targetDimensionsM: {
          forward: forwardM,
          lateral: lateralM,
          vertical: verticalM
        },
        rawCrossSectionM: {
          lateral: lateralRawM,
          vertical: verticalRawM
        }
      }
    };
  }
  const fuelTank = (part && part.components || []).find((component) => component.type === 'fuelTank');
  const fuelInfo = fuelTank && fuelTank.info || null;
  const tankDimensions = dynamic.fuelTank && Array.isArray(dynamic.fuelTank.dimensionsM)
    ? dynamic.fuelTank.dimensionsM.map(Number)
    : Array.isArray(node && node.transform && node.transform.scale)
      ? node.transform.scale.map((value) => Math.abs(Number(value)))
      : [];
  if (fuelInfo && Number(fuelInfo.shape) === 1 &&
      tankDimensions.length === 3 &&
      tankDimensions.every((value) => Number.isFinite(value) && value > 0)) {
    return {
      kind: 'fuel_tank',
      modelFileId: fuelInfo.modelFileID || 'model',
      sizeGem: tankDimensions.map((value) => value * gemScale),
      targetDimensionsM: tankDimensions,
      source: {
        shape: Number(fuelInfo.shape),
        axis: Number(fuelInfo.axis),
        modelFileID: fuelInfo.modelFileID || 'model',
        partDimensionsM: Array.isArray(fuelInfo.dimensions)
          ? fuelInfo.dimensions.map(Number)
          : null,
        blueprintDimensionsM: tankDimensions
      }
    };
  }
  return null;
}

function resizeMeshAroundAnchor(mesh, anchor, targetSize) {
  const bounds = calculateBounds(mesh.vertices.map((vertex) => vertex.position));
  const scale = targetSize.map((value, axis) => {
    const current = Number(bounds.size[axis]);
    return current > 1e-9 ? Number(value) / current : 1;
  });
  const result = {
    ...mesh,
    vertices: mesh.vertices.map((vertex) => ({
      ...vertex,
      position: vertex.position.map((value, axis) =>
        Number(anchor[axis]) + (Number(value) - Number(anchor[axis])) * scale[axis]
      ),
      normal: normalize(vertex.normal.map((value, axis) => Number(value) / scale[axis]))
    })),
    indices: [...mesh.indices]
  };
  ensureGemWinding(result);
  return { mesh: result, scale, originalBounds: bounds };
}

function makeMeshDoubleSided(mesh) {
  const baseVertexCount = mesh.vertices.length;
  const originalIndices = [...mesh.indices];
  for (let index = 0; index < baseVertexCount; index += 1) {
    const vertex = mesh.vertices[index];
    mesh.vertices.push({
      ...vertex,
      position: [...vertex.position],
      normal: vertex.normal.map((value) => -Number(value)),
      uv: [...vertex.uv]
    });
  }
  for (let index = 0; index < originalIndices.length; index += 3) {
    mesh.indices.push(
      baseVertexCount + originalIndices[index + 2],
      baseVertexCount + originalIndices[index + 1],
      baseVertexCount + originalIndices[index]
    );
  }
  mesh.doubleSided = true;
  return mesh;
}

function meshGroupsByVertexLimit(meshes, maximumVertices = MAX_EPLY_VERTICES) {
  const groups = [];
  let current = [];
  let vertexCount = 0;
  for (const mesh of meshes) {
    if (current.length && vertexCount + mesh.vertices.length > maximumVertices) {
      groups.push(current);
      current = [];
      vertexCount = 0;
    }
    current.push(mesh);
    vertexCount += mesh.vertices.length;
  }
  if (current.length) groups.push(current);
  return groups;
}

function safeAssetId(value, fallback = 'accessory') {
  const cleaned = String(value || '')
    .toLowerCase()
    .replace(/[^a-z0-9_]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 48);
  return cleaned || fallback;
}

function modelMaterialGuid(model) {
  if (!model || !Array.isArray(model.materialGuids)) return null;
  const guid = model.materialGuids.find((entry) => String(entry || '').trim().length > 0);
  return guid ? String(guid) : null;
}

function transformPlacedPartModelMesh(source, model, node, nodesById, options) {
  const gemScale = Number(options.gemScale);
  const role = options.role;
  const rig = options.rig;
  // Sprocket runs in Unity: placed parts use Quaternion.Euler's Z-X-Y order.
  // Applying the legacy XYZ order only happened to work on flat surfaces and
  // rotates decorations incorrectly when two or more Euler axes are non-zero.
  const worldTransform = options.unityEuler === false
    ? applyWorldTransform
    : applyWorldTransformUnityEuler;
  const objectOrigin = worldTransform([0, 0, 0], node.objectVuid, nodesById);
  const sourceAxisScale = Array.isArray(options.sourceAxisScale) && options.sourceAxisScale.length >= 3
    ? options.sourceAxisScale.slice(0, 3).map((value) => {
        const number = Number(value);
        return Number.isFinite(number) && Math.abs(number) > 1e-9 ? number : 1;
      })
    : [1, 1, 1];
  const sourceScalePivot = Array.isArray(options.sourceScalePivot) && options.sourceScalePivot.length >= 3
    ? options.sourceScalePivot.slice(0, 3).map((value) => Number(value))
    : [0, 0, 0];
  const scaleSourcePoint = (point) => point.map((value, axis) =>
    sourceScalePivot[axis] + (Number(value) - sourceScalePivot[axis]) * sourceAxisScale[axis]
  );
  const scaleSourceNormal = (normal) => normalize(normal.map((value, axis) =>
    Number(value) / sourceAxisScale[axis]
  ));
  const mirrorVuid = Number(node.transform && node.transform.mirrorVuid);
  const flipPlacedModelX = Boolean(
    model.flipping &&
    (Number(node.sourceFlags) & 1) === 0 &&
    (
      mirrorVuid >= 0 ||
      hasImplicitMirroredSibling(node, nodesById)
    )
  );
  const mesh = {
    material: options.material,
    vertices: source.vertices.map((vertex) => {
      // AssetStudio's placed-part OBJ axes already match Unity/Sprocket local
      // X/Y/Z. Unlike wheel assets, they must not swap X and Z here.
      const sourcePosition = [...vertex.position];
      const sourceNormal = [...vertex.normal];
      if (flipPlacedModelX) {
        sourcePosition[0] *= -1;
        sourceNormal[0] *= -1;
      }
      const localPosition = applyChain(scaleSourcePoint(sourcePosition), model.transformChain);
      const localNormal = normalize(transformDirection(
        scaleSourceNormal(sourceNormal),
        model.transformChain,
        false
      ));
      if (isGunRole(role)) {
        const gunPosition = gunLocalPointFromNodeLocal(localPosition, node, nodesById, rig, gemScale, options.unityEuler !== false);
        const gunNormal = gunLocalNormalFromNodeLocal(localNormal, node, nodesById, rig, options.unityEuler !== false);
        if (gunPosition && gunNormal) {
          return {
            position: gunPosition.position,
            normal: gunNormal,
            uv: [...vertex.uv]
          };
        }
      }
      const worldPosition = worldTransform(localPosition, node.objectVuid, nodesById);
      const normalEndpoint = worldTransform(localNormal, node.objectVuid, nodesById);
      const worldNormal = normalize(subtract(normalEndpoint, objectOrigin));
      const bodyPosition = sprocketToGem(worldPosition, gemScale);
      const bodyNormal = normalize([worldNormal[2], -worldNormal[0], worldNormal[1]]);
      const transformed = roleTransform(bodyPosition, bodyNormal, role, rig);
      return {
        position: transformed.position,
        normal: transformed.normal,
        uv: [...vertex.uv]
      };
    }),
    indices: [...source.indices]
  };
  ensureGemWinding(mesh);
  if (options.doubleSided !== false) {
    if (mesh.vertices.length * 2 <= MAX_EPLY_VERTICES) {
      makeMeshDoubleSided(mesh);
    } else {
      mesh.doubleSided = false;
      mesh.doubleSidedSkipped = 'vertex_limit';
    }
  }
  return mesh;
}

function transformPlacedUnityLocalMesh(source, node, nodesById, options) {
  const gemScale = Number(options.gemScale);
  const role = options.role;
  const rig = options.rig;
  const worldTransform = options.unityEuler === false
    ? applyWorldTransform
    : applyWorldTransformUnityEuler;
  const objectOrigin = worldTransform([0, 0, 0], node.objectVuid, nodesById);
  const mesh = {
    material: options.material || source.material,
    vertices: source.vertices.map((vertex) => {
      if (isGunRole(role)) {
        const gunPosition = gunLocalPointFromNodeLocal(vertex.position, node, nodesById, rig, gemScale, options.unityEuler !== false);
        const gunNormal = gunLocalNormalFromNodeLocal(vertex.normal, node, nodesById, rig, options.unityEuler !== false);
        if (gunPosition && gunNormal) {
          return {
            position: gunPosition.position,
            normal: gunNormal,
            uv: [...vertex.uv]
          };
        }
      }
      const worldPosition = worldTransform(vertex.position, node.objectVuid, nodesById);
      const normalEndpoint = worldTransform(vertex.normal, node.objectVuid, nodesById);
      const worldNormal = normalize(subtract(normalEndpoint, objectOrigin));
      const bodyPosition = sprocketToGem(worldPosition, gemScale);
      const bodyNormal = normalize([worldNormal[2], -worldNormal[0], worldNormal[1]]);
      const transformed = roleTransform(bodyPosition, bodyNormal, role, rig);
      return {
        position: transformed.position,
        normal: transformed.normal,
        uv: [...vertex.uv]
      };
    }),
    indices: [...source.indices]
  };
  ensureGemWinding(mesh);
  addMeshTangents(mesh);
  return mesh;
}

function localSpareWheelMesh(source, wheel, partInfo, material) {
  const bounds = calculateBounds(source.vertices.map((vertex) => vertex.position));
  const widthCenter = (Number(bounds.min[2]) + Number(bounds.max[2])) / 2;
  const radialScale = Number(wheel.diameterM) / (Number(partInfo.diameter) / 1000);
  const widthScale = Number(wheel.widthM) / (Number(partInfo.width) / 1000);
  if (![radialScale, widthScale].every((value) => Number.isFinite(value) && value > 0)) {
    throw new Error('Invalid Sprocket spare-wheel scaling.');
  }
  return {
    material,
    vertices: source.vertices.map((vertex) => ({
      position: [
        Number(vertex.position[0]) * radialScale,
        Number(vertex.position[1]) * radialScale,
        (Number(vertex.position[2]) - widthCenter) * widthScale
      ],
      normal: normalize([
        Number(vertex.normal[0]) / radialScale,
        Number(vertex.normal[1]) / radialScale,
        Number(vertex.normal[2]) / widthScale
      ]),
      uv: [...vertex.uv]
    })),
    indices: [...source.indices]
  };
}

function parseMaybeJsonObject(value) {
  if (!value) return null;
  if (typeof value === 'object') return value;
  if (typeof value !== 'string') return null;
  try {
    const parsed = JSON.parse(value);
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch (_) {
    return null;
  }
}

function spareTrackSegmentCount(node) {
  const componentData = node && node.componentData || {};
  const candidates = [
    componentData.spareBeltSegmentArray && componentData.spareBeltSegmentArray.blueprint,
    componentData.blueprintID && componentData.blueprintID.blueprint,
    componentData.SpareTracks && (componentData.SpareTracks.blueprint || componentData.SpareTracks.data),
    componentData.spareTracks && (componentData.spareTracks.blueprint || componentData.spareTracks.data)
  ];
  for (const candidate of candidates) {
    const data = parseMaybeJsonObject(candidate);
    if (!data) continue;
    const count = Number(data.count ?? data.segments ?? data.Segments);
    if (Number.isFinite(count) && count > 0) {
      return Math.max(1, Math.min(64, Math.round(count)));
    }
  }
  return null;
}

function spareTrackSegmentPitchM(belt, partInfo) {
  const pitchM = Number(belt && belt.pitchM);
  if (Number.isFinite(pitchM) && pitchM > 0) return pitchM;
  const depthM = Number(belt && belt.depthM);
  if (Number.isFinite(depthM) && depthM > 0) return depthM;
  const partLengthM = Number(partInfo && partInfo.length) / 1000;
  if (Number.isFinite(partLengthM) && partLengthM > 0) return partLengthM;
  return 0.1;
}

function localSpareTrackMesh(source, belt, partInfo, node, material) {
  const scales = {
    width: Number(belt.widthM) / (Number(partInfo.width) / 1000),
    thickness: Number(belt.heightM) / (Number(partInfo.thickness) / 1000),
    length: Number(belt.depthM) / (Number(partInfo.length) / 1000)
  };
  if (!Object.values(scales).every((value) => Number.isFinite(value) && value > 0)) {
    throw new Error('Invalid Sprocket spare-track scaling.');
  }
  const nodeScale = Array.isArray(node.transform && node.transform.scale)
    ? node.transform.scale.map((value) => Math.abs(Number(value)) || 1)
    : [1, 1, 1];
  const requestedCount = Math.round(4 + Math.max(...nodeScale) * 2);
  const exactCount = spareTrackSegmentCount(node);
  const count = exactCount === null
    ? Math.max(3, Math.min(10, requestedCount))
    : exactCount;
  const pitchM = spareTrackSegmentPitchM(belt, partInfo);
  const vertices = [];
  const indices = [];
  for (let linkIndex = 0; linkIndex < count; linkIndex += 1) {
    const base = vertices.length;
    const lengthOffsetM = (linkIndex - (count - 1) / 2) * pitchM;
    for (const vertex of source.vertices) {
      vertices.push({
        position: [
          -Number(vertex.position[0]) * scales.width,
          Number(vertex.position[1]) * scales.thickness,
          Number(vertex.position[2]) * scales.length + lengthOffsetM
        ],
        normal: normalize([
          -Number(vertex.normal[0]) / scales.width,
          Number(vertex.normal[1]) / scales.thickness,
          Number(vertex.normal[2]) / scales.length
        ]),
        uv: [...vertex.uv]
      });
    }
    for (const index of source.indices) indices.push(base + index);
  }
  return {
    material,
    vertices,
    indices,
    linkCount: count,
    pitchM,
    scales,
    segmentCountSource: exactCount === null
      ? 'fallback node scale estimate'
      : 'Sprocket spareBeltSegmentArray.count'
  };
}

function selectSpareWheelSource(ir) {
  const wheels = automaticWheelInstances(ir);
  return wheels.find((wheel) => wheel.kind === 'roadwheel' && wheel.side === 'left') ||
    wheels.find((wheel) => wheel.kind === 'roadwheel') ||
    wheels.find((wheel) => wheel.kind === 'idler') ||
    wheels.find((wheel) => wheel.kind === 'sprocket') ||
    wheels[0] ||
    null;
}

function spareArmorBoneFragment(module) {
  return [
    `{bone "${module.bone}"`,
    `  {parameters "id=${module.component};"}`,
    `  {VolumeView "${module.fileName}"}`,
    '}'
  ].join('\n');
}

function buildSprocketAccessoryAssets(ir, entityDirectory, options) {
  const sprocketInstall = options.sprocketInstall;
  const gemScale = Number(options.gemScale);
  const dataDirectory = sprocketDataDirectory(sprocketInstall);
  const catalog = loadSprocketCatalog(dataDirectory);
  const registry = loadPartRegistry(sprocketInstall);
  const cacheDirectory = path.resolve(options.cacheDirectory || path.join('out', 'cache', 'sprocket-addressables'));
  const material = options.material || 's2g_vehicle.mtl';
  const powertrainPaint = (ir.appearance && ir.appearance.paintJobs || []).find((paint) =>
    String(paint.name || '').toLowerCase() === 'powertrain'
  ) || (ir.appearance && ir.appearance.paintJobs || [])[1] || null;
  const nodesById = new Map(ir.scene.nodes.map((node) => [node.objectVuid, node]));
  const weaponIndexByObject = new Map(ir.scene.nodes
    .filter((node) => {
      const part = node.guid ? registry.byGuid.get(String(node.guid)) : null;
      return Boolean(secondaryWeaponPartProfile(part, accessoryRigRole(node, nodesById)));
    })
    .sort((left, right) => Number(left.objectVuid) - Number(right.objectVuid))
    .map((node, index) => [node.objectVuid, index + 1]));
  const meshesByRole = { body: [] };
  const internalMeshesByRole = { body: [] };
  const instances = [];
  const internalInstances = [];
  const skipped = [];
  const secondaryWeaponAssets = [];
  const extractionCache = new Map();
  const materialInspectionsByGuid = new Map();
  const materialAssetsByGuid = new Map();
  const materialFailuresByGuid = new Map();
  const spareMaterialAssetsByKey = new Map();
  const spareArmorAssets = [];
  const requireSpareMaterial = (materialGuid, id) => {
    const key = `${id}:${String(materialGuid || '')}`;
    if (!materialGuid) throw new Error(`Sprocket spare material GUID is missing for ${id}.`);
    if (!spareMaterialAssetsByKey.has(key)) {
      spareMaterialAssetsByKey.set(key, exportSprocketPartMaterial({
        id,
        materialGuid,
        paintJob: powertrainPaint,
        sprocketInstall,
        entityDirectory,
        cacheDirectory,
        catalog
      }));
    }
    return spareMaterialAssetsByKey.get(key);
  };
  const resolveModelMaterial = (model, part, node) => {
    // Resolve the part's material before falling back to the tile.
    const materialGuid = modelMaterialGuid(model);
    if (!materialGuid) return material;
    if (materialFailuresByGuid.has(materialGuid)) return material;
    if (!materialInspectionsByGuid.has(materialGuid)) {
      try {
        materialInspectionsByGuid.set(materialGuid, inspectSprocketPartMaterial({
          materialGuid,
          sprocketInstall,
          cacheDirectory,
          catalog
        }));
      } catch (error) {
        materialFailuresByGuid.set(materialGuid, error.message);
        skipped.push({
          objectVuid: node.objectVuid,
          partGuid: part && part.guid,
          partName: part && part.name,
          materialGuid,
          reason: `material_inspection_failed: ${error.message}`
        });
        return material;
      }
    }
    const inspection = materialInspectionsByGuid.get(materialGuid);
    // A paint mask preserves the underlying metal, wood and rubber.
    if (!materialAssetsByGuid.has(materialGuid)) {
      const materialIndex = materialAssetsByGuid.size + 1;
      const materialId = `s2g_accessory_${materialIndex}_${safeAssetId(part && part.name, 'part')}`;
      try {
        materialAssetsByGuid.set(materialGuid, exportSprocketPartMaterial({
          id: materialId,
          materialGuid,
          inspection,
          paintJob: inspection.hasPaintMask ? ir.appearance?.paintJobs?.[0] : null,
          nativeDecorationTexture: !inspection.hasPaintMask,
          sprocketInstall,
          entityDirectory,
          cacheDirectory,
          catalog
        }));
      } catch (error) {
        materialFailuresByGuid.set(materialGuid, error.message);
        skipped.push({
          objectVuid: node.objectVuid,
          partGuid: part && part.guid,
          partName: part && part.name,
          materialGuid,
          reason: `material_export_failed: ${error.message}`
        });
        return material;
      }
    }
    return materialAssetsByGuid.get(materialGuid).materialName;
  };

  for (const node of ir.scene.nodes) {
    const part = node.guid ? registry.byGuid.get(String(node.guid)) : null;
    if (!part) continue;
    const spareKind = spareArmorKind(part);
    if (spareKind) {
      const category = accessoryExportCategory(node);
      if (category !== 'external') {
        skipped.push({
          objectVuid: node.objectVuid,
          partGuid: part.guid,
          partName: part.name,
          reason: 'spare_armor_not_external'
        });
        continue;
      }
      const binding = accessoryRigBinding(node, nodesById, options.rig, options.rigPlan);
      const role = binding.role;
      const unityEuler = true;
      const surfaceAnchor = placedPartAnchor(
        node,
        nodesById,
        role,
        binding.rig,
        gemScale,
        unityEuler
      );
      try {
        let mesh;
        let sourceProfile;
        const thicknessProfile = spareArmorThicknessProfile(part, spareKind);
        if (spareKind === 'spare_wheel') {
          const wheel = selectSpareWheelSource(ir);
          if (!wheel) throw new Error('vehicle has no equipped wheel to clone');
          const { part: wheelPart, info } = requirePart(registry, wheel.partGuid, 'trackWheel');
          const materialAsset = requireSpareMaterial(info.materialGuid, 's2g_spare_wheel');
          const extracted = extractAddressableMesh(sprocketInstall, info.meshGuid, cacheDirectory, { catalog });
          const source = parseObjFile(extracted.objPath, materialAsset.materialName);
          const localMesh = localSpareWheelMesh(source, wheel, info, materialAsset.materialName);
          mesh = transformPlacedUnityLocalMesh(localMesh, node, nodesById, {
            gemScale,
            role,
            rig: binding.rig,
            material: materialAsset.materialName,
            unityEuler
          });
          sourceProfile = {
            kind: wheel.kind,
            partGuid: wheelPart.guid,
            partName: wheelPart.name,
            meshGuid: info.meshGuid,
            materialGuid: info.materialGuid,
            diameterM: wheel.diameterM,
            widthM: wheel.widthM
          };
        } else if (spareKind === 'spare_tracks') {
          const belt = ir.mobility && ir.mobility.trackBelts && ir.mobility.trackBelts[0];
          if (!belt) throw new Error('vehicle has no equipped track belt to clone');
          const { part: beltPart, info } = requirePart(registry, belt.segmentPartGuid, 'trackBeltSegment');
          const materialAsset = requireSpareMaterial(info.materialGuid, 's2g_spare_track');
          const extracted = extractAddressableMesh(sprocketInstall, info.meshGuid, cacheDirectory, { catalog });
          const source = parseObjFile(extracted.objPath, materialAsset.materialName);
          const localMesh = localSpareTrackMesh(source, belt, info, node, materialAsset.materialName);
          mesh = transformPlacedUnityLocalMesh(localMesh, node, nodesById, {
            gemScale,
            role,
            rig: binding.rig,
            material: materialAsset.materialName,
            unityEuler
          });
          sourceProfile = {
            kind: 'track_belt_segment_array',
            partGuid: beltPart.guid,
            partName: beltPart.name,
            meshGuid: info.meshGuid,
            materialGuid: info.materialGuid,
            widthM: belt.widthM,
            heightM: belt.heightM,
            depthM: belt.depthM,
            pitchM: belt.pitchM,
            linkCount: localMesh.linkCount,
            segmentCountSource: localMesh.segmentCountSource
          };
        } else {
          const models = collectPartModels(part);
          if (!models.length) throw new Error(`${spareKind} has no renderable Sprocket model`);
          const convertedMeshes = [];
          const convertedModels = [];
          for (const model of models) {
            let extracted = extractionCache.get(model.meshGuid);
            if (!extracted) {
              extracted = extractAddressableMesh(sprocketInstall, model.meshGuid, cacheDirectory, { catalog });
              extractionCache.set(model.meshGuid, extracted);
            }
            const meshMaterial = resolveModelMaterial(model, part, node);
            const source = parseObjFile(extracted.objPath, meshMaterial);
            const converted = transformPlacedPartModelMesh(source, model, node, nodesById, {
              gemScale,
              role,
              rig: binding.rig,
              material: meshMaterial,
              unityEuler
            });
            convertedMeshes.push(converted);
            convertedModels.push({
              fileId: model.fileId,
              objectFileId: model.objectFileId,
              meshGuid: model.meshGuid,
              materialGuid: modelMaterialGuid(model),
              bundleName: extracted.bundleName,
              rotationConvention: 'Unity Z-X-Y',
              bounds: calculateBounds(converted.vertices.map((vertex) => vertex.position)),
              cannonAttachment: surfaceAnchor.cannonAttachment || null
            });
          }
          if (!convertedMeshes.length) throw new Error(`${spareKind} exported no renderable mesh`);
          const meshMaterial = convertedMeshes[0].material || material;
          mesh = mergePartModelMeshes(convertedMeshes, meshMaterial);
          addMeshTangents(mesh);
          sourceProfile = {
            kind: 'placed_part_mesh',
            partGuid: part.guid,
            partName: part.name,
            partTags: Array.isArray(part.tags) ? [...part.tags] : [],
            modelCount: convertedModels.length,
            models: convertedModels,
            material: meshMaterial,
            armorThickness: thicknessProfile
          };
        }
        const component = `shield${spareArmorAssets.length + 1}`;
        const fileName = `${component}.ply`;
        const bounds = calculateBounds(mesh.vertices.map((vertex) => vertex.position));
        const module = {
          component,
          bone: component,
          volumeName: component,
          fileName,
          role,
          kind: spareKind,
          partGuid: part.guid,
          partName: part.name,
          thicknessMm: thicknessProfile.thicknessMm,
          sourceProfile,
          bounds,
          surfaceAttachment: {
            method: spareKind === 'spare_tracks' || spareKind === 'spare_wheel'
              ? 'exact Sprocket placed spare object transform using equipped running-gear mesh'
              : 'exact Sprocket placed armor/fender mesh transform as detachable shield component',
            rotationConvention: 'Unity Quaternion.Euler Z-X-Y',
            parentVuid: node.parentVuid,
            worldPositionM: surfaceAnchor.worldPositionM,
            positionGem: surfaceAnchor.positionGem,
            surfaceNormalGem: surfaceAnchor.forwardGem,
            cannonAttachment: surfaceAnchor.cannonAttachment || null
          }
        };
        spareArmorAssets.push({
          module,
          mesh,
          fragment: spareArmorBoneFragment(module)
        });
        const exportedModels = Array.isArray(sourceProfile && sourceProfile.models)
          ? sourceProfile.models
          : [{
            generatedFrom: sourceProfile,
            bounds
          }];
        instances.push({
          objectVuid: node.objectVuid,
          parentVuid: node.parentVuid,
          partGuid: part.guid,
          partName: part.name,
          partTags: Array.isArray(part.tags) ? [...part.tags] : [],
          category,
          role,
          spareArmor: module,
          surfaceAttachment: module.surfaceAttachment,
          secondaryWeapon: null,
          fuelTank: null,
          modelCount: exportedModels.length,
          models: exportedModels
        });
      } catch (error) {
        skipped.push({
          objectVuid: node.objectVuid,
          partGuid: part.guid,
          partName: part.name,
          reason: `spare_armor_export_failed: ${error.message}`
        });
      }
      continue;
    }
    const models = collectPartModels(part);
    if (!models.length) continue;
    const category = accessoryExportCategory(node);
    // Skip only the exposed shaft, keeping the pivot and its children.
    if (hideCustomTrunnion(node, nodesById)) {
      skipped.push({objectVuid:node.objectVuid, partGuid:part.guid, partName:part.name,
        reason:'custom_mantlet_hidden_trunnion'});
      continue;
    }
    if (category === 'already_converted_or_unrendered') {
      skipped.push({
        objectVuid: node.objectVuid,
        partGuid: part.guid,
        partName: part.name,
        reason: category
      });
      continue;
    }
    const binding = accessoryRigBinding(node, nodesById, options.rig, options.rigPlan);
    const role = binding.role;
    const fuelTank = (part.components || []).find((component) => component.type === 'fuelTank');
    const exhaust = exhaustComponentProfile(part);
    const secondaryWeapon = secondaryWeaponPartProfile(part, role);
    const unityEuler = true;
    const targetMeshes = category === 'internal' ? internalMeshesByRole : meshesByRole;
    if (!targetMeshes[role]) targetMeshes[role] = [];
    const convertedModels = [];
    const convertedMeshes = [];
    const dynamicTarget = dynamicPartTargetSize(node, part, gemScale);
    const surfaceAnchor = placedPartAnchor(
      node,
      nodesById,
      role,
      binding.rig,
      gemScale,
      unityEuler
    );
    const dynamicAnchor = dynamicTarget
      ? placedPartAnchor(node, nodesById, role, binding.rig, gemScale, unityEuler)
      : null;
    const exhaustOutlet = exhaust
      ? placedExhaustOutlet(node, nodesById, role, binding.rig, gemScale, exhaust, unityEuler)
      : null;
    for (const model of models) {
      try {
        let extracted = extractionCache.get(model.meshGuid);
        if (!extracted) {
          extracted = extractAddressableMesh(sprocketInstall, model.meshGuid, cacheDirectory, { catalog });
          extractionCache.set(model.meshGuid, extracted);
        }
        const meshMaterial = resolveModelMaterial(model, part, node);
        const source = parseObjFile(extracted.objPath, meshMaterial);
        const modelDynamicTarget = dynamicTarget && String(model.fileId || '') === String(dynamicTarget.modelFileId || '')
          ? dynamicTarget
          : null;
        let dynamicScale = null;
        const transformOptions = {
          gemScale,
          role,
          rig: binding.rig,
          material: meshMaterial,
          unityEuler
        };
        if (modelDynamicTarget && modelDynamicTarget.kind === 'fuel_tank') {
          const sourceBounds = calculateBounds(source.vertices.map((vertex) => vertex.position));
          const nodeScale = Array.isArray(node.transform && node.transform.scale)
            ? node.transform.scale.slice(0, 3).map((value) => Math.abs(Number(value)) || 1)
            : [1, 1, 1];
          const targetBeforeNodeScaleM = modelDynamicTarget.targetDimensionsM.map((value, axis) =>
            Number(value) / nodeScale[axis]
          );
          const sourceAxisScale = targetBeforeNodeScaleM.map((value, axis) => {
            const current = Number(sourceBounds.size[axis]);
            return current > 1e-9 ? Number(value) / current : 1;
          });
          transformOptions.sourceAxisScale = sourceAxisScale;
          transformOptions.sourceScalePivot = [0, 0, 0];
          dynamicScale = {
            kind: modelDynamicTarget.kind,
            targetSizeGem: modelDynamicTarget.sizeGem,
            targetDimensionsM: modelDynamicTarget.targetDimensionsM,
            targetBeforeNodeScaleM,
            appliedScale: sourceAxisScale,
            originalBounds: sourceBounds,
            scaleSpace: 'source mesh local axes before node transform',
            source: modelDynamicTarget.source
          };
        }
        let mesh = transformPlacedPartModelMesh(source, model, node, nodesById, transformOptions);
        if (modelDynamicTarget && modelDynamicTarget.kind !== 'fuel_tank') {
          const resized = resizeMeshAroundAnchor(mesh, dynamicAnchor.positionGem, dynamicTarget.sizeGem);
          mesh = resized.mesh;
          dynamicScale = {
            kind: modelDynamicTarget.kind,
            targetSizeGem: modelDynamicTarget.sizeGem,
            appliedScale: resized.scale,
            originalBounds: resized.originalBounds,
            anchorGem: dynamicAnchor.positionGem,
            source: modelDynamicTarget.source
          };
        }
        if (!secondaryWeapon) targetMeshes[role].push(mesh);
        convertedMeshes.push(mesh);
        convertedModels.push({
          fileId: model.fileId,
          objectFileId: model.objectFileId,
          meshGuid: model.meshGuid,
          bundleName: extracted.bundleName,
          rotationConvention: unityEuler ? 'Unity Z-X-Y' : 'legacy validated XYZ',
          dynamicScale,
          bounds: calculateBounds(mesh.vertices.map((vertex) => vertex.position)),
          cannonAttachment: surfaceAnchor.cannonAttachment || null
        });
      } catch (error) {
        skipped.push({
          objectVuid: node.objectVuid,
          partGuid: part.guid,
          partName: part.name,
          meshGuid: model.meshGuid,
          reason: `mesh_export_failed: ${error.message}`
        });
      }
    }
    // Fuel metadata remains useful for gameplay even when its decorative mesh
    // cannot be extracted from the Sprocket asset bundle.
    const weaponAnchor = secondaryWeapon
      ? placedPartAnchor(node, nodesById, role, binding.rig, gemScale, unityEuler)
      : null;
    if (weaponAnchor && convertedMeshes.length) {
      const positions = convertedMeshes.flatMap((mesh) => mesh.vertices.map((vertex) => vertex.position));
      weaponAnchor.muzzlePositionGem = positions.reduce((best, position) =>
        dot(position, weaponAnchor.forwardGem) > dot(best, weaponAnchor.forwardGem) ? position : best,
      positions[0]);
    }
    if (secondaryWeapon && weaponAnchor && convertedMeshes.length) {
      const weaponIndex = weaponIndexByObject.get(node.objectVuid);
      const weaponMaterial = convertedMeshes[0].material || material;
      const merged = mergePartModelMeshes(convertedMeshes, weaponMaterial);
      const local = meshInWeaponBasis(merged, weaponAnchor);
      addMeshTangents(local.mesh);
      secondaryWeapon.index = weaponIndex;
      secondaryWeapon.place = `s2g_mgun${weaponIndex}`;
      secondaryWeapon.foresightBone = `foresight_s2g_mgun${weaponIndex}`;
      secondaryWeapon.yawBone = `s2g_mgun${weaponIndex}_yaw`;
      secondaryWeapon.pitchBone = `s2g_mgun${weaponIndex}_pitch`;
      secondaryWeapon.assetFileName = `s2g_mgun${weaponIndex}.ply`;
      secondaryWeapon.basis = local.axes;
      secondaryWeapon.muzzlePositionLocalGem = toBasis(
        subtract(weaponAnchor.muzzlePositionGem, weaponAnchor.positionGem),
        local.axes
      );
      const localX = local.mesh.vertices
        .map((vertex) => Number(vertex.position && vertex.position[0]))
        .filter((value) => Number.isFinite(value));
      if (localX.length) {
        secondaryWeapon.modelRearExtentGem = Math.min(...localX);
        secondaryWeapon.modelForwardExtentGem = Math.max(...localX);
      }
      secondaryWeaponAssets.push({
        fileName: secondaryWeapon.assetFileName,
        mesh: local.mesh
      });
    }
    if (convertedModels.length || fuelTank || exhaustOutlet) (category === 'internal' ? internalInstances : instances).push({
      objectVuid: node.objectVuid,
      parentVuid: node.parentVuid,
      partGuid: part.guid,
      partName: part.name,
      partTags: Array.isArray(part.tags) ? [...part.tags] : [],
      category,
      role,
      surfaceAttachment: {
        method: 'exact Sprocket Unity world transform and local surface frame',
        rotationConvention: 'Unity Quaternion.Euler Z-X-Y',
        parentVuid: node.parentVuid,
        worldPositionM: surfaceAnchor.worldPositionM,
        positionGem: surfaceAnchor.positionGem,
        surfaceNormalGem: surfaceAnchor.forwardGem,
        cannonAttachment: surfaceAnchor.cannonAttachment || null
      },
      secondaryWeapon: secondaryWeapon ? { ...secondaryWeapon, ...weaponAnchor } : null,
      exhaust: exhaustOutlet,
      fuelTank: fuelTank ? {
        shape: Number(fuelTank.info && fuelTank.info.shape),
        axis: Number(fuelTank.info && fuelTank.info.axis),
        baseDimensionsM: Array.isArray(fuelTank.info && fuelTank.info.dimensions)
          ? fuelTank.info.dimensions.map(Number)
          : null
      } : null,
      modelCount: convertedModels.length,
      models: convertedModels
    });
  }

  const assets = {};
  const internalAssets = {};
  const references = [];
  for (const [kind, meshes, output] of [
    ['accessories', meshesByRole, assets],
    ['internal', internalMeshesByRole, internalAssets]
  ]) {
    for (const role of Object.keys(meshes).sort()) {
      if (!meshes[role].length) continue;
      const files = [];
      const meshesByMaterial = new Map();
      for (const mesh of meshes[role]) {
        const meshMaterial = mesh.material || material;
        if (!meshesByMaterial.has(meshMaterial)) meshesByMaterial.set(meshMaterial, []);
        meshesByMaterial.get(meshMaterial).push(mesh);
      }
      let fileIndex = 0;
      const materialGroups = [...meshesByMaterial.entries()].sort(([left], [right]) => left.localeCompare(right));
      for (const [meshMaterial, materialMeshes] of materialGroups) {
        const groups = meshGroupsByVertexLimit(materialMeshes);
        for (const [chunkIndex, group] of groups.entries()) {
          const mesh = mergePartModelMeshes(group, meshMaterial);
          addMeshTangents(mesh);
          fileIndex += 1;
          const fileName = materialGroups.length === 1 && groups.length === 1
            ? `s2g_${kind}_${role}.ply`
            : `s2g_${kind}_${role}_${fileIndex}.ply`;
          fs.writeFileSync(path.join(entityDirectory, fileName), encodeEply(mesh));
          references.push(fileName);
          files.push({
            fileName,
            material: meshMaterial,
            modelCount: group.length,
            vertexCount: mesh.vertices.length,
            triangleCount: mesh.indices.length / 3,
            bounds: calculateBounds(mesh.vertices.map((vertex) => vertex.position))
          });
        }
      }
      const allPositions = meshes[role].flatMap((mesh) => mesh.vertices.map((vertex) => vertex.position));
      output[role] = {
        fileName: files[0].fileName,
        files,
        modelCount: meshes[role].length,
        chunkCount: files.length,
        vertexCount: files.reduce((sum, file) => sum + file.vertexCount, 0),
        triangleCount: files.reduce((sum, file) => sum + file.triangleCount, 0),
        bounds: calculateBounds(allPositions)
      };
    }
  }
  for (const asset of secondaryWeaponAssets) {
    fs.writeFileSync(path.join(entityDirectory, asset.fileName), encodeEply(asset.mesh));
    references.push(asset.fileName);
  }
  for (const asset of spareArmorAssets) {
    fs.writeFileSync(path.join(entityDirectory, asset.module.fileName), encodeEply(asset.mesh));
    references.push(asset.module.fileName);
  }
  for (const materialAsset of materialAssetsByGuid.values()) {
    references.push(...materialAsset.references);
  }
  for (const materialAsset of spareMaterialAssetsByKey.values()) {
    references.push(...materialAsset.references);
  }
  const spareArmorFragmentsByRole = {};
  for (const asset of spareArmorAssets) {
    const role = asset.module.role || 'body';
    if (!spareArmorFragmentsByRole[role]) spareArmorFragmentsByRole[role] = [];
    spareArmorFragmentsByRole[role].push(asset.fragment);
  }
  const spareArmor = {
    source: 'Sprocket spareTracks/spareWheel/trackPanel/fender exported as detachable shield armor components',
    count: spareArmorAssets.length,
    modules: spareArmorAssets.map((asset) => asset.module),
    fragmentsByRole: spareArmorFragmentsByRole
  };
  return {
    references,
    assets,
    internalAssets,
    spareArmor,
    profile: {
      source: 'Sprocket placed part GUIDs and Addressables LOD0 meshes',
      visibleGeometry: 'external and renderable internal parts attached to matching rig bones',
      instanceCount: instances.length,
      modelCount: instances.reduce((sum, instance) => sum + instance.modelCount, 0),
      uniquePartCount: new Set(instances.map((instance) => instance.partGuid)).size,
      instances,
      secondaryWeaponAssetCount: secondaryWeaponAssets.length,
      spareArmorCount: spareArmor.count,
      spareArmor,
      accessoryMaterialCount: materialAssetsByGuid.size,
      accessoryMaterials: [...materialAssetsByGuid.values()].map((asset) => ({
        id: asset.id,
        materialName: asset.materialName,
        materialGuid: asset.materialGuid,
        sourceBundle: asset.sourceBundle,
        nativeDecorationTexture: asset.nativeDecorationTexture,
        paintEffectsApplied: asset.paintEffectsApplied,
        diffuseVfs: asset.diffuseVfs,
        bumpVfs: asset.bumpVfs,
        specularVfs: asset.specularVfs
      })),
      spareArmorMaterials: [...spareMaterialAssetsByKey.values()].map((asset) => ({
        id: asset.id,
        materialName: asset.materialName,
        materialGuid: asset.materialGuid,
        sourceBundle: asset.sourceBundle,
        diffuseVfs: asset.diffuseVfs,
        bumpVfs: asset.bumpVfs,
        specularVfs: asset.specularVfs
      })),
      internal: {
        visibility: 'attached to the default visual skeleton and naturally occluded by armor',
        intendedUse: 'open-top detail, future damage modules and optional cutaway/debug view',
        instanceCount: internalInstances.length,
        modelCount: internalInstances.reduce((sum, instance) => sum + instance.modelCount, 0),
        uniquePartCount: new Set(internalInstances.map((instance) => instance.partGuid)).size,
        instances: internalInstances
      },
      coverage: {
        renderableSceneNodeCount: instances.length + internalInstances.length + skipped.length,
        directlyExportedNodeCount: instances.length + internalInstances.length,
        delegatedOrUnrenderedNodeCount: skipped.filter((entry) =>
          entry.reason === 'already_converted_or_unrendered' || entry.reason === 'custom_mantlet_hidden_trunnion'
        ).length,
        failedModelCount: skipped.filter((entry) => entry.reason.startsWith('mesh_export_failed:')).length
      },
      skipped
    }
  };
}

module.exports = {
  hideCustomTrunnion,
  SECONDARY_WEAPON_PARTS,
  EXCLUDED_COMPONENT_KEYS,
  ALREADY_CONVERTED_COMPONENT_KEYS,
  INTERNAL_COMPONENT_KEYS,
  NATIVE_DECORATION_TEXTURE_NAMES,
  NATIVE_DECORATION_TEXTURE_GUIDS,
  SPARE_TRACKS_GUID,
  SPARE_WHEEL_GUID,
  ancestry,
  accessoryRigRole,
  accessoryRigBinding,
  accessoryExportCategory,
  secondaryWeaponPartProfile,
  secondaryWeaponProfileByKind,
  placedPartAnchor,
  exhaustComponentProfile,
  placedExhaustOutlet,
  meshInWeaponBasis,
  dynamicPartTargetSize,
  makeMeshDoubleSided,
  meshGroupsByVertexLimit,
  resizeMeshAroundAnchor,
  isExternalAccessoryNode,
  hasImplicitMirroredSibling,
  accessoryUsesNativeDecorationTexture,
  spareArmorKind,
  isSpareArmorPart,
  spareTrackSegmentCount,
  spareTrackSegmentPitchM,
  transformPlacedUnityLocalMesh,
  transformPlacedPartModelMesh,
  buildSprocketAccessoryAssets
};
