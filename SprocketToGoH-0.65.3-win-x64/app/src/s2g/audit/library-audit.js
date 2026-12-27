'use strict';

const fs = require('fs');
const path = require('path');
const { analyzeBlueprint } = require('../sprocket');
const { matchVehicleGuns } = require('../balance/gun-matcher');
const { selectProxyProfile } = require('../goh/proxy-profiles');
const { resolveWeaponRigPlan } = require('../geometry/sprocket-rig');

function vehicleBlueprintFiles(root) {
  const absoluteRoot = path.resolve(root);
  const result = [];
  const visit = (directory) => {
    for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
      const fullPath = path.join(directory, entry.name);
      if (entry.isDirectory()) visit(fullPath);
      else if (entry.isFile() && entry.name.toLowerCase().endsWith('.blueprint') &&
        /[\\/]blueprints[\\/]vehicles[\\/]/i.test(fullPath)) result.push(fullPath);
    }
  };
  visit(absoluteRoot);
  return result.sort((left, right) => left.localeCompare(right));
}

function issue(code, severity, message) {
  return { code, severity, message };
}

function multiCannonLayout(ir) {
  const weapons = ir.weapons || [];
  if (weapons.length <= 1) return 'single';
  const primary = weapons[0];
  const ring = primary.turretTraverseDeg && primary.turretTraverseDeg.ringObjectVuid;
  const sharedPrimaryTurret = primary.mountProfile === 'TURRET_MAIN' && Number.isInteger(ring) &&
    weapons.every((weapon) =>
      Number(weapon.turretTraverseDeg && weapon.turretTraverseDeg.ringObjectVuid) === Number(ring)
    );
  return sharedPrimaryTurret ? 'shared_primary_turret' : 'independent_mounts';
}

function auditVehicle(filePath, referenceIndex = null) {
  try {
    const ir = analyzeBlueprint(filePath);
    const issues = [];
    if ((ir.diagnostics || []).some((entry) => entry.severity === 'error')) {
      issues.push(issue('SOURCE_ERRORS', 'blocked', 'Le blueprint contient des erreurs de structure.'));
    }
    if (!ir.structures.length) issues.push(issue('NO_ARMOR_STRUCTURE', 'blocked', 'Aucune structure blindée exportable.'));
    const hasMainCannon = ir.weapons.length > 0;
    if (!hasMainCannon) issues.push(issue('NO_CANNON', 'partial', 'Aucun canon principal.'));
    const cannonLayout = multiCannonLayout(ir);
    const rigPlan = resolveWeaponRigPlan(ir, 1);
    if (ir.weapons.length > 1) {
      const supportedMultiTurret = rigPlan.profile === 'MULTI_TURRET' && rigPlan.fixedGunCount === 0 &&
        rigPlan.turretGunCount === ir.weapons.length &&
        rigPlan.turrets.every(t=>t.pivotGem && t.guns.every(g=>g.pivotGem)) &&
        new Set(ir.weapons.map(w=>w.objectVuid)).size === ir.weapons.length;
      if (!supportedMultiTurret) {
        issues.push(issue(
          'MULTIPLE_CANNONS',
          'blocked',
          `${ir.weapons.length} canons sur ${rigPlan.turretCount} tourelle(s) et ${rigPlan.fixedGunCount} montage(s) fixe(s) : architecture non prise en charge.`
        ));
      }
    }
    if (!(ir.crew && ir.crew.occupiedSeatCount > 0)) issues.push(issue('NO_CREW', 'blocked', 'Aucun siège occupé.'));
    const gear = ir.mobility && ir.mobility.runningGear;
    if (!gear || !Array.isArray(gear.trackSides) || gear.trackSides.length < 2) {
      issues.push(issue('INCOMPLETE_RUNNING_GEAR', 'blocked', 'Train de roulement gauche/droit incomplet.'));
    }
    if (hasMainCannon && ir.weapons.length === 1 && !(ir.weapons[0].caliberMm <= 12.7) && !(ir.ammunition && ir.ammunition.totalRoundCapacity > 0)) {
      issues.push(issue('NO_MAIN_AMMUNITION', 'blocked', 'Aucun rack de munitions principal calculable.'));
    }
    if (!(ir.mobility && ir.mobility.fuelTanks && ir.mobility.fuelTanks.length)) {
      issues.push(issue('NO_FUEL_TANK', 'partial', 'Capacité carburant de repli nécessaire.'));
    }
    if (ir.weapons.some((weapon) => !weapon.layingDrive)) {
      issues.push(issue('NO_LAYING_DRIVE', 'partial', 'Limites de pointage de repli nécessaires.'));
    }

    let gunMatch = null;
    let gunMatches = [];
    if (referenceIndex && ir.weapons.length) {
      const report = matchVehicleGuns(ir, referenceIndex, 1);
      gunMatches = report.weapons.map((weaponReport, index) => {
        const match = weaponReport.matches[0];
        if (!match) return null;
        const proxy = selectProxyProfile(ir.classification.type, match.gunId);
        return {
          index: index + 1,
          gunId: match.gunId,
          score: match.score,
          caliberDeltaMm: match.caliberDeltaMm,
          lengthDeltaCalibers: match.lengthDeltaCalibers,
          proxyProfileId: proxy && proxy.id || null
        };
      });
      const match = report.weapons[0] && report.weapons[0].matches[0] || null;
      if (match) {
        gunMatch = gunMatches[0];
        const weak = gunMatches.find((candidate) => !candidate || candidate.score < 0.65);
        if (weak) issues.push(issue('LOW_GUN_MATCH', 'blocked', `Correspondance canon ${weak && weak.index || '?'} faible ou absente.`));
      } else {
        issues.push(issue('NO_GOH_GUN_MATCH', 'blocked', 'Aucun canon GoH correspondant.'));
      }
    }

    const status = issues.some((entry) => entry.severity === 'blocked')
      ? 'blocked'
      : issues.some((entry) => entry.severity === 'partial') ? 'partial' : 'ready';
    return {
      path: path.resolve(filePath),
      name: ir.identity.name,
      status,
      classification: ir.classification.type,
      confidence: ir.confidence.overall,
      massKg: ir.physical.massKg,
      cannonCount: ir.weapons.length,
      cannonLayout,
      rigPlan,
      primaryCaliberMm: ir.weapons[0] && ir.weapons[0].caliberMm || null,
      crewCount: ir.crew.occupiedSeatCount,
      rackCount: ir.ammunition.totalRackCount,
      roundCapacity: ir.ammunition.totalRoundCapacity || 0,
      gunMatch,
      gunMatches,
      issues
    };
  } catch (error) {
    return {
      path: path.resolve(filePath),
      name: path.basename(filePath, path.extname(filePath)),
      status: 'blocked',
      classification: null,
      confidence: 0,
      massKg: null,
      cannonCount: 0,
      cannonLayout: 'unavailable',
      primaryCaliberMm: null,
      crewCount: 0,
      rackCount: 0,
      roundCapacity: 0,
      gunMatch: null,
      gunMatches: [],
      issues: [issue(error.code || 'BLUEPRINT_READ_FAILED', 'blocked', error.message)]
    };
  }
}

function auditLibrary(root, referenceIndex = null) {
  const files = vehicleBlueprintFiles(root);
  const vehicles = files.map((filePath) => auditVehicle(filePath, referenceIndex));
  const byStatus = { ready: 0, partial: 0, blocked: 0 };
  const issueCounts = {};
  for (const vehicle of vehicles) {
    byStatus[vehicle.status] += 1;
    for (const entry of vehicle.issues) issueCounts[entry.code] = (issueCounts[entry.code] || 0) + 1;
  }
  return {
    schemaVersion: '0.2.0',
    generatedAt: new Date().toISOString(),
    root: path.resolve(root),
    statistics: { vehicleCount: vehicles.length, byStatus, issueCounts },
    vehicles
  };
}

function markdownAudit(report) {
  const lines = [
    '# Audit de compatibilité Sprocket → Gates of Hell', '',
    `- Véhicules : ${report.statistics.vehicleCount}`,
    `- Prêts : ${report.statistics.byStatus.ready}`,
    `- Partiels : ${report.statistics.byStatus.partial}`,
    `- Bloqués : ${report.statistics.byStatus.blocked}`, '',
    '| État | Véhicule | Classe | Canon | Match GoH | Équipage | Obus | Raisons |',
    '|---|---|---|---:|---|---:|---:|---|'
  ];
  for (const vehicle of report.vehicles) {
    const match = vehicle.gunMatches && vehicle.gunMatches.length
      ? vehicle.gunMatches.filter(Boolean).map((entry) => `${entry.gunId} (${(entry.score * 100).toFixed(0)} %)`).join(' + ')
      : '—';
    const reasons = vehicle.issues.map((entry) => entry.code).join(', ') || '—';
    lines.push(`| ${vehicle.status} | ${String(vehicle.name).replace(/\|/g, '\\|')} | ${vehicle.classification || '—'} | ${vehicle.primaryCaliberMm || '—'} | ${match} | ${vehicle.crewCount} | ${vehicle.roundCapacity} | ${reasons} |`);
  }
  lines.push('');
  return lines.join('\n');
}

module.exports = { vehicleBlueprintFiles, multiCannonLayout, auditVehicle, auditLibrary, markdownAudit };
