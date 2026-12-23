'use strict';

function finite(value) {
  if (value === null || value === undefined || value === '') return null;
  return Number.isFinite(Number(value)) ? Number(value) : null;
}

function sourceAmmoTypes(weapon) {
  const functions = new Set();
  const projectiles = weapon && weapon.shell && Array.isArray(weapon.shell.projectiles)
    ? weapon.shell.projectiles
    : [];
  for (const projectile of projectiles) {
    for (const name of projectile.functions || []) functions.add(String(name).toLowerCase());
  }
  const types = [];
  if (functions.has('ap')) types.push('ap');
  if (functions.has('he')) types.push('he');
  if (functions.has('heat')) types.push('heat');
  return types;
}

function ammunitionRecommendation(weapon) {
  const source = sourceAmmoTypes(weapon);
  const required = [...source];
  const optional = [];
  const caliber = finite(weapon.caliberMm);
  const ratio = finite(weapon.barrelLengthInCalibers);
  if (!required.length) required.push(ratio !== null && ratio < 28 ? 'he' : 'ap');
  if (caliber !== null && caliber >= 20 && !required.includes('he')) required.push('he');
  if (caliber !== null && caliber >= 45) optional.push('smoke');
  if (ratio !== null && ratio >= 35) optional.push('apcr');
  if (ratio !== null && ratio < 28) optional.push('heat');
  return {
    source,
    required: [...new Set(required)],
    optional: [...new Set(optional.filter((type) => !required.includes(type)))]
  };
}

function gunAvailableTypes(gun) {
  return new Set((gun.ammunitionTypes || []).map((value) => String(value).toLowerCase()));
}

function hasAmmunitionType(availableTypes, requested) {
  const available = [...availableTypes];
  if (requested === 'ap') return available.some((type) => type.startsWith('ap') || type === 'hvap');
  if (requested === 'he') return available.some((type) => type === 'he' || type.startsWith('he_'));
  if (requested === 'heat') return available.some((type) => type.startsWith('heat'));
  if (requested === 'smoke') return available.some((type) => ['sm', 'smoke', 'wp'].includes(type));
  if (requested === 'apcr') return available.some((type) => ['apcr', 'hvap', 'apds'].includes(type));
  return available.includes(requested);
}

function targetRole(weapon) {
  const ratio = finite(weapon.barrelLengthInCalibers);
  if (ratio !== null && ratio < 28) return 'howitzer';
  if (weapon.mountProfile === 'CASEMATE_MAIN' || weapon.mountProfile === 'FIXED_HULL_GUN') {
    return 'anti_tank';
  }
  return 'tank_gun';
}

function rolePenalty(expected, actual) {
  if (expected === actual) return 0;
  const compatible = {
    tank_gun: new Set(['anti_tank', 'gun']),
    anti_tank: new Set(['tank_gun', 'gun']),
    howitzer: new Set(['mortar', 'gun'])
  };
  return compatible[expected] && compatible[expected].has(actual) ? 0.025 : 0.1;
}

function scoreCandidate(weapon, gun) {
  const targetCaliber = finite(weapon.caliberMm);
  const candidateCaliber = finite(gun.caliberMm);
  if (targetCaliber === null || candidateCaliber === null) return null;
  const targetLength = finite(weapon.barrelLengthInCalibers);
  const candidateLength = finite(gun.barrelLengthInCalibers);
  const caliberDelta = Math.abs(candidateCaliber - targetCaliber);
  const caliberPenalty = Math.min(1, caliberDelta / Math.max(20, targetCaliber)) * 0.55;
  const lengthDelta = targetLength !== null && candidateLength !== null
    ? Math.abs(candidateLength - targetLength)
    : null;
  const lengthPenalty = lengthDelta === null
    ? 0.12
    : Math.min(1, lengthDelta / Math.max(10, targetLength)) * 0.3;
  const recommendation = ammunitionRecommendation(weapon);
  const requestedTypes = recommendation.required;
  const availableTypes = gunAvailableTypes(gun);
  const missingTypes = requestedTypes.filter((type) =>
    !hasAmmunitionType(availableTypes, type)
  );
  const availableOptionalTypes = recommendation.optional.filter((type) =>
    hasAmmunitionType(availableTypes, type)
  );
  const ammunitionPenalty = (missingTypes.length / requestedTypes.length) * 0.15;
  const expectedRole = targetRole(weapon);
  const candidateRole = gun.role || 'gun';
  const candidateRolePenalty = rolePenalty(expectedRole, candidateRole);
  const penalty = caliberPenalty + lengthPenalty + ammunitionPenalty + candidateRolePenalty;
  const reasons = [
    `Écart de calibre : ${caliberDelta.toFixed(1)} mm.`,
    lengthDelta === null
      ? 'Longueur du canon GoH non déterminée : pénalité de confiance appliquée.'
      : `Écart de longueur : L/${lengthDelta.toFixed(1)}.`,
    missingTypes.length
      ? `Types requis absents : ${missingTypes.join(', ')}.`
      : `Types requis disponibles : ${requestedTypes.join(', ')}.`,
    recommendation.optional.length
      ? `Options disponibles : ${availableOptionalTypes.join(', ') || 'aucune'}.`
      : 'Aucun type optionnel demandé.',
    candidateRolePenalty
      ? `Rôle ${candidateRole} différent du rôle attendu ${expectedRole}.`
      : `Rôle compatible : ${candidateRole}.`
  ];
  return {
    gunId: gun.id,
    score: Math.max(0, 1 - penalty),
    caliberDeltaMm: caliberDelta,
    lengthDeltaCalibers: lengthDelta,
    requestedAmmunitionTypes: requestedTypes,
    optionalAmmunitionTypes: recommendation.optional,
    availableOptionalAmmunitionTypes: availableOptionalTypes,
    missingAmmunitionTypes: missingTypes,
    expectedRole,
    rolePenalty: candidateRolePenalty,
    reasons,
    reference: gun
  };
}

// Reuse the native mounted weapon profiles (including their belt IDs).
function machineGunMatches(weapon) {
  const { SECONDARY_WEAPON_PARTS } = require('../geometry/sprocket-accessories');
  const seen = new Set(), result = [];
  for (const mg of Object.values(SECONDARY_WEAPON_PARTS)) {
    if (!(mg.caliberMm > 0) || !mg.beltRounds || !mg.ammoInventoryItem || seen.has(mg.gohWeaponId)) continue;
    seen.add(mg.gohWeaponId);
    const delta = Math.abs(mg.caliberMm - Number(weapon.caliberMm));
    result.push({
      gunId: mg.gohWeaponId, score: Math.max(0, 1 - delta / mg.caliberMm),
      caliberDeltaMm: delta, reasons: [], missingAmmunitionTypes: [],
      reference: {id: mg.gohWeaponId, caliberMm: mg.caliberMm, role:'machine_gun',
        machineGun:mg, ammunitionTypes:[], shellIds:[], filling:mg.ammoInventoryItem}
    });
  }
  return result.sort((a,b) => a.caliberDeltaMm - b.caliberDeltaMm);
}

function matchGun(weapon, referenceIndex, limit = 5) {
  const matches = [];
  for (const gun of referenceIndex.guns || []) {
    const result = scoreCandidate(weapon, gun);
    if (result) matches.push(result);
  }
  matches.sort((a, b) =>
    b.score - a.score ||
    a.caliberDeltaMm - b.caliberDeltaMm ||
    a.gunId.localeCompare(b.gunId)
  );
  const small = Number(weapon.caliberMm) > 0 && Number(weapon.caliberMm) <= 12.7;
  const mg = small || limit > 1 ? machineGunMatches(weapon) : [];
  const top = matches.slice(0, limit);
  const choices = small ? mg.concat(top) : top.concat(mg);
  return {
    weapon: {
      name: weapon.name,
      caliberMm: weapon.caliberMm,
      barrelLengthInCalibers: weapon.barrelLengthInCalibers,
      mountProfile: weapon.mountProfile,
      sourceAmmunitionTypes: sourceAmmoTypes(weapon),
      recommendedAmmunitionTypes: ammunitionRecommendation(weapon)
    },
    matches: limit <= 1 ? choices.slice(0,limit) : choices
  };
}

function matchVehicleGuns(vehicleIr, referenceIndex, limit = 5) {
  return {
    schemaVersion: '0.1.0',
    vehicle: {
      name: vehicleIr.identity.name,
      sourcePath: vehicleIr.source.path
    },
    referenceSource: referenceIndex.source,
    weapons: (vehicleIr.weapons || []).map((weapon) => matchGun(weapon, referenceIndex, limit))
  };
}

module.exports = {
  sourceAmmoTypes,
  ammunitionRecommendation,
  hasAmmunitionType,
  scoreCandidate,
  matchGun,
  matchVehicleGuns
};
