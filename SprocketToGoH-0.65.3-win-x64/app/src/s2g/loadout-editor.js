'use strict';

const path = require('path');
const { analyzeBlueprint } = require('./sprocket');
const { loadOrBuildReferenceIndex } = require('./goh/reference-index');
const { matchVehicleGuns } = require('./balance/gun-matcher');
const { auditVehicle } = require('./audit/library-audit');
const { loadPartRegistry } = require('./sprocket/part-registry');
const { applyWorldTransform } = require('./geometry/coordinate-system');
const {
  SECONDARY_WEAPON_PARTS,
  accessoryRigRole,
  secondaryWeaponPartProfile,
  secondaryWeaponProfileByKind
} = require('./geometry/sprocket-accessories');
const {
  resolvePlayableGuns,
  playableGunProfileFromMatch,
  sprocketMainAmmunitionProfile,
  shareEmptyCannonAmmunition,
  sprocketCrewProfile,
  classificationProfile,
  normalizeVehicleType,
  engineSoundCatalog,
  engineSoundProfile
} = require('./goh/playable-vehicle');

const MACHINE_GUN_LABELS = Object.freeze({
  browning_30_port: 'Browning .30 (USA)',
  mg34_port: 'MG 34 (Allemagne)',
  browning_50_roof: 'Browning M2 .50 (USA)',
  dshkm_roof: 'DShK 12,7 mm (URSS)',
  besa_turret: 'Besa 7,92 mm',
  mg42_tank_port: 'MG 42 tank (Allemagne)',
  dt_tank: 'DT 7,62 mm (URSS)',
  sg43_tank: 'SG-43 7,62 mm (URSS)',
  vickers_tank: 'Vickers tank 7,7 mm (UK)',
  berezin_roof: 'Berezin UB 12,7 mm (URSS)',
  maxim_1910_turret: 'Maxim 1910/30 7,62 mm',
  maxim_m09_31_turret: 'Maxim M09/31 7,62 mm',
  maxim_m32_turret: 'Maxim M/32 7,62 mm',
  vehicle_flamethrower: 'Lance-flammes véhicule'
});

function machineGunCatalog() {
  const byKind = new Map();
  for (const profile of Object.values(SECONDARY_WEAPON_PARTS)) {
    if (byKind.has(profile.kind)) continue;
    const movementLimitsByRigRole = {};
    for (const role of ['body', 'turret', 'gun']) {
      const resolved = secondaryWeaponProfileByKind(profile.kind, role);
      if (!resolved) continue;
      movementLimitsByRigRole[role] = secondaryMovementLimits(resolved);
    }
    byKind.set(profile.kind, {
      kind: profile.kind,
      label: MACHINE_GUN_LABELS[profile.kind] || profile.kind,
      caliberMm: profile.caliberMm,
      gohWeaponId: profile.gohWeaponId,
      mounting: profile.mounting,
      beltRounds: profile.beltRounds,
      reserveRounds: profile.reserveRounds,
      ammoInventoryItem: profile.ammoInventoryItem,
      movementLimitsByRigRole
    });
  }
  return [...byKind.values()];
}

function secondaryMovementLimits(profile) {
  const yaw = Array.isArray(profile && profile.yawLimitsDeg) ? profile.yawLimitsDeg : [-10, 10];
  const pitch = Array.isArray(profile && profile.pitchLimitsDeg) ? profile.pitchLimitsDeg : [-8, 12];
  return {
    leftDeg: Math.max(0, -Number(yaw[0]) || 0),
    rightDeg: Math.max(0, Number(yaw[1]) || 0),
    upDeg: Math.max(0, Number(pitch[1]) || 0),
    downDeg: Math.max(0, -Number(pitch[0]) || 0)
  };
}

function machineGunPositions(ir, sprocketInstall) {
  const registry = loadPartRegistry(sprocketInstall);
  const nodes = ir.scene && ir.scene.nodes || [];
  const nodesById = new Map(nodes.map((node) => [node.objectVuid, node]));
  const positions = [];
  for (const node of nodes) {
    const role = accessoryRigRole(node, nodesById);
    const part = registry.byGuid.get(String(node.guid)) || { guid: node.guid, name: node.guid };
    const profile = secondaryWeaponPartProfile(part, role);
    if (!profile) continue;
    positions.push({
      sourceObjectVuid: node.objectVuid,
      partGuid: node.guid,
      partName: part.name || profile.kind,
      rigRole: role,
      mount: profile.mount,
      positionM: applyWorldTransform([0, 0, 0], node.objectVuid, nodesById),
      defaultKind: profile.kind,
      defaultGohWeaponId: profile.gohWeaponId,
      defaultReserveRounds: profile.reserveRounds,
      movementLimitsDeg: secondaryMovementLimits(profile)
    });
  }
  return positions.sort((left, right) => Number(left.sourceObjectVuid) - Number(right.sourceObjectVuid));
}

function ammunitionRows(profile) {
  const totals = new Map();
  if (profile.fallbackMagazine && profile.totalRounds > 0) {
    for (const entry of profile.loadout) totals.set(entry.ammoType, entry.rounds);
  }
  if (profile.totalRounds > 0) {
    for (const rack of profile.racks || []) {
      if (!rack.ammoType || !(Number(rack.rounds) > 0)) continue;
      totals.set(rack.ammoType, (totals.get(rack.ammoType) || 0) + Number(rack.rounds));
    }
  }
  return (profile.availableTypes || []).map((type) => ({
    type,
    rounds: totals.get(type) || 0
  }));
}

function customShellDefaults(referenceIndex, match, ammunitionTypes, caliberMm) {
  const reference = match && match.reference || {};
  return (ammunitionTypes || []).map((type) => {
    const normalizedType = String(type).toLowerCase();
    const velocityFallbackType = normalizedType.startsWith('heat')
      ? 'heat'
      : normalizedType.startsWith('he') || normalizedType === 'sm' || normalizedType === 'wp'
        ? 'he'
        : normalizedType.startsWith('ap') ? 'ap' : normalizedType;
    const penetration = (reference.penetrations || []).find((entry) =>
      String(entry.shell || '').toLowerCase() === String(type).toLowerCase()
    );
    const shell = (referenceIndex.shells || []).find((entry) =>
      reference.filling && String(entry.id).startsWith(reference.filling) &&
      String(entry.id).toLowerCase().endsWith(`.${String(type).toLowerCase()}`)
    );
    const basePenetration = Math.max(1, Number(caliberMm) * 1.2);
    return {
      type,
      velocityMps: Number(reference.velocitiesMps && reference.velocitiesMps[type]) > 10
        ? Number(reference.velocitiesMps[type])
        : Number(reference.velocitiesMps && reference.velocitiesMps[velocityFallbackType]) > 10
          ? Number(reference.velocitiesMps[velocityFallbackType]) : 600,
      massKg: Number(shell && shell.massKg) > 0 ? Number(shell.massKg) : Math.max(0.1, Number(caliberMm) / 15),
      fillerKg: Number(shell && shell.effect && shell.effect.filler) || 0,
      penetrationMm: penetration
        ? ['a', 'b', 'c', 'd', 'e'].map((name) => Math.max(0, Number(penetration[name]) || 0))
        : normalizedType.startsWith('he') && !normalizedType.startsWith('heat') || ['sm', 'wp'].includes(normalizedType)
          ? [0, 0, 0, 0, 0]
          : [1, 0.85, 0.65, 0.45, 0.3].map((factor) => Math.round(basePenetration * factor))
    };
  });
}

function gunChoiceRow(ir, referenceIndex, match, weaponIndex, rank) {
  const gun = playableGunProfileFromMatch(match, referenceIndex, rank);
  const profile = sprocketMainAmmunitionProfile(ir, gun, weaponIndex);
  const ammunition = ammunitionRows(profile);
  const reference = match.reference || {};
  return {
    rank, capacity:profile.totalRounds, fallbackMagazine:profile.fallbackMagazine,
    gunId: match.gunId,
    name: reference.id || match.gunId,
    caliberMm: reference.caliberMm,
    barrelLengthInCalibers: reference.barrelLengthInCalibers,
    role: reference.role || 'gun',
    beltRounds: reference.machineGun?.beltRounds,
    reserveRounds: reference.machineGun?.reserveRounds,
    score: match.score,
    scorePercent: Math.round(Number(match.score || 0) * 1000) / 10,
    caliberDeltaMm: match.caliberDeltaMm,
    lengthDeltaCalibers: match.lengthDeltaCalibers,
    ammunitionTypes: reference.ammunitionTypes || [],
    filling: reference.filling,
    reasons: match.reasons || [],
    differences: (match.reasons || []).slice(0, 3),
    ammunition,
    customDefaults: customShellDefaults(
      referenceIndex,
      match,
      ammunition.map((entry) => entry.type),
      ir.weapons[weaponIndex] && ir.weapons[weaponIndex].caliberMm
    )
  };
}

function crewVisibilityRows(ir) {
  const profile = sprocketCrewProfile(ir);
  const byObjectVuid = new Map(profile.assignments.map((assignment) => [Number(assignment.objectVuid), assignment]));
  return (ir.crew && ir.crew.seats || [])
    .filter((seat) => seat.occupied)
    .map((seat) => {
      const assignment = byObjectVuid.get(Number(seat.objectVuid)) || {};
      const position = seat.worldPositionM || seat.transform && seat.transform.positionM || [0, 0, 0];
      return {
        objectVuid: seat.objectVuid,
        sourceRole: seat.role,
        roleSource: seat.roleSource,
        gohPlace: assignment.gohPlace || null,
        inTurret: Boolean(seat.inTurret),
        positionM: position.map((value) => Number(value) || 0),
        defaultRequired: true,
        defaultVisible: false
      };
    })
    .sort((left, right) => Number(left.objectVuid) - Number(right.objectVuid));
}

function buildLoadoutAnalysis(source, options = {}) {
  const absoluteSource = path.resolve(source);
  const ir = analyzeBlueprint(absoluteSource);
  const reference = loadOrBuildReferenceIndex(
    options.gohInstall,
    path.resolve(options.referenceCachePath || path.join('out', 'cache', 'goh-reference-index.json'))
  );
  const matchReport = matchVehicleGuns(ir, reference.index, options.matchLimit || 5);
  const guns = resolvePlayableGuns(ir, {}, reference.index);
  const ammunition = shareEmptyCannonAmmunition(ir, guns.map((gun, index) =>
    sprocketMainAmmunitionProfile(ir, gun, index)
  ));
  const vehicleType = normalizeVehicleType(options.vehicleType || ir.classification.type);
  const defaultEngineSound = engineSoundProfile(null, classificationProfile(vehicleType));
  return {
    source: absoluteSource,
    vehicle: {
      name: ir.identity.name,
      classification: vehicleType,
      crewCount: ir.crew.occupiedSeatCount,
      cannonCount: ir.weapons.length,
      rackCapacity: ir.ammunition.totalRoundCapacity
    },
    audit: auditVehicle(absoluteSource, reference.index),
    crew: crewVisibilityRows(ir),
    cannons: ir.weapons.map((weapon, index) => {
      const matches = matchReport.weapons[index] && matchReport.weapons[index].matches || [];
      const choices = matches.map((match, choiceIndex) =>
        gunChoiceRow(ir, reference.index, match, index, choiceIndex + 1)
      );
      const ammunitionTypes = ammunitionRows(ammunition[index]);
      return {
        weaponIndex: index,
        name: weapon.name || `Canon ${index + 1}`,
        caliberMm: weapon.caliberMm,
        barrelLengthInCalibers: weapon.barrelLengthInCalibers,
        mountProfile: weapon.mountProfile,
        selectedGunId: guns[index].matchedGunId,
        matchScore: guns[index].gunMatchScore,
        capacity: ammunition[index].totalRounds,
        sharedPoolWeaponIndex: ammunition[index].sharedPoolWeaponIndex,
        ammunition: ammunitionTypes,
        customDefaults: customShellDefaults(reference.index, matches[0], ammunitionTypes.map((entry) => entry.type), weapon.caliberMm),
        choices
      };
    }),
    machineGuns: machineGunPositions(ir, options.sprocketInstall),
    machineGunCatalog: machineGunCatalog(),
    engineSound: {
      defaultMacro: defaultEngineSound.macro,
      defaultLabel: defaultEngineSound.label,
      options: engineSoundCatalog(vehicleType)
    }
  };
}

module.exports = {
  MACHINE_GUN_LABELS,
  machineGunCatalog,
  engineSoundCatalog,
  machineGunPositions,
  ammunitionRows,
  customShellDefaults,
  crewVisibilityRows,
  buildLoadoutAnalysis
};
