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
  secondaryWeaponPartProfile
} = require('./geometry/sprocket-accessories');
const {
  resolvePlayableGuns,
  sprocketMainAmmunitionProfile,
  shareEmptyCannonAmmunition
} = require('./goh/playable-vehicle');

const MACHINE_GUN_LABELS = Object.freeze({
  browning_30_port: 'Browning .30 (USA)',
  mg34_port: 'MG 34 (Allemagne)',
  browning_50_roof: 'Browning M2 .50 (USA)',
  dshkm_roof: 'DShK 12,7 mm (URSS)',
  besa_turret: 'Besa 7,92 mm'
});

function machineGunCatalog() {
  const byKind = new Map();
  for (const profile of Object.values(SECONDARY_WEAPON_PARTS)) {
    if (byKind.has(profile.kind)) continue;
    byKind.set(profile.kind, {
      kind: profile.kind,
      label: MACHINE_GUN_LABELS[profile.kind] || profile.kind,
      caliberMm: profile.caliberMm,
      gohWeaponId: profile.gohWeaponId,
      mounting: profile.mounting,
      beltRounds: profile.beltRounds,
      reserveRounds: profile.reserveRounds,
      ammoInventoryItem: profile.ammoInventoryItem
    });
  }
  return [...byKind.values()];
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
      defaultReserveRounds: profile.reserveRounds
    });
  }
  return positions.sort((left, right) => Number(left.sourceObjectVuid) - Number(right.sourceObjectVuid));
}

function ammunitionRows(profile) {
  const totals = new Map();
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
  return {
    source: absoluteSource,
    vehicle: {
      name: ir.identity.name,
      classification: ir.classification.type,
      crewCount: ir.crew.occupiedSeatCount,
      cannonCount: ir.weapons.length,
      rackCapacity: ir.ammunition.totalRoundCapacity
    },
    audit: auditVehicle(absoluteSource, reference.index),
    cannons: ir.weapons.map((weapon, index) => ({
      weaponIndex: index,
      name: weapon.name || `Canon ${index + 1}`,
      caliberMm: weapon.caliberMm,
      barrelLengthInCalibers: weapon.barrelLengthInCalibers,
      mountProfile: weapon.mountProfile,
      selectedGunId: guns[index].matchedGunId,
      matchScore: guns[index].gunMatchScore,
      capacity: ammunition[index].totalRounds,
      sharedPoolWeaponIndex: ammunition[index].sharedPoolWeaponIndex,
      ammunition: ammunitionRows(ammunition[index]),
      choices: (matchReport.weapons[index] && matchReport.weapons[index].matches || []).map((match) => ({
        gunId: match.gunId,
        score: match.score,
        caliberDeltaMm: match.caliberDeltaMm,
        lengthDeltaCalibers: match.lengthDeltaCalibers,
        ammunitionTypes: match.reference.ammunitionTypes || [],
        filling: match.reference.filling
      }))
    })),
    machineGuns: machineGunPositions(ir, options.sprocketInstall),
    machineGunCatalog: machineGunCatalog()
  };
}

module.exports = {
  MACHINE_GUN_LABELS,
  machineGunCatalog,
  machineGunPositions,
  ammunitionRows,
  buildLoadoutAnalysis
};
