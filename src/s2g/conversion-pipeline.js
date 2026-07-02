'use strict';

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { analyzeBlueprint } = require('./sprocket');
const { loadOrBuildReferenceIndex } = require('./goh/reference-index');
const { matchVehicleGuns } = require('./balance/gun-matcher');
const { auditVehicle } = require('./audit/library-audit');
const {
  requireModFolderName,
  installedTemplateVersions,
  modInfo
} = require('./goh/proxy-generator');
const { generateVehicleVisual, validateVehicleVisual } = require('./goh/vehicle-visual');
const { generatePlayableVehicle, validatePlayableVehicle } = require('./goh/playable-vehicle');
const { createOperationReporter } = require('./operation');
const { version: CONVERTER_VERSION } = require('../../package.json');

const CONVERSION_SCHEMA_VERSION = '0.1.0';

function sha256File(filePath) {
  return crypto.createHash('sha256').update(fs.readFileSync(filePath)).digest('hex');
}

function conversionPaths(modRoot) {
  const root = path.resolve(modRoot);
  return {
    root,
    manifestPath: path.join(root, 's2g-conversion-manifest.json'),
    reportPath: path.join(root, 'conversion-report.md')
  };
}

function assertManagedOutput(paths) {
  const modInfoPath = path.join(paths.root, 'mod.info');
  if (!fs.existsSync(modInfoPath)) return;
  const managed = [
    paths.manifestPath,
    path.join(paths.root, 's2g-proxy-manifest.json')
  ].some((candidate) => fs.existsSync(candidate));
  if (!managed) {
    const error = new Error(`Refusing to overwrite a mod not managed by this converter: ${paths.root}`);
    error.code = 'GOH_MOD_OUTPUT_NOT_MANAGED';
    throw error;
  }
}

function initializeNativeMod(ir, gohInstall, modRoot) {
  const paths = conversionPaths(modRoot);
  const modName = requireModFolderName(paths.root);
  assertManagedOutput(paths);
  fs.mkdirSync(paths.root, { recursive: true });
  fs.writeFileSync(
    path.join(paths.root, 'mod.info'),
    modInfo(modName, ir.identity.name, installedTemplateVersions(path.resolve(gohInstall))),
    'utf8'
  );
  return { ...paths, modName };
}

function gunMatchSummary(report) {
  return report.weapons.map((entry, index) => {
    const best = entry.matches[0] || null;
    return {
      index: index + 1,
      sourceName: entry.weapon.name,
      caliberMm: entry.weapon.caliberMm,
      gunId: best && best.gunId || null,
      score: best && best.score || 0,
      caliberDeltaMm: best ? best.caliberDeltaMm : null,
      lengthDeltaCalibers: best ? best.lengthDeltaCalibers : null
    };
  });
}

function renderConversionReport(manifest) {
  const lines = [
    '# Conversion Sprocket vers Gates of Hell', '',
    `- Vehicule : ${manifest.vehicle.name}`,
    `- Statut : ${manifest.status}`,
    `- Blueprint : \`${manifest.source.path}\``,
    `- SHA-256 blueprint : \`${manifest.source.sha256}\``,
    `- Dossier du mod : \`${manifest.output.modRoot}\``,
    `- Compatibilite : ${manifest.audit.status}`, '',
    '## Armement', '',
    '| Source | Calibre | Reference GoH | Confiance |',
    '|---|---:|---|---:|'
  ];
  for (const gun of manifest.gunMatches) {
    lines.push(`| ${gun.sourceName || `Canon ${gun.index}`} | ${gun.caliberMm || '-'} mm | ${gun.gunId || '-'} | ${(gun.score * 100).toFixed(1)} % |`);
  }
  lines.push('', '## Sorties', '');
  lines.push(`- Entite visuelle : \`${manifest.output.visualEntityId || '-'}\``);
  lines.push(`- Entite jouable : \`${manifest.output.playableEntityId || '-'}\``);
  lines.push(`- Peinture editable : ${manifest.appearance.editablePaint ? 'oui' : 'non'}`);
  lines.push(`- Emblemes : ${manifest.appearance.decalCount} instance(s), ${manifest.appearance.uniqueEmblemCount} image(s)`);
  lines.push('', '## Validation', '');
  for (const stage of manifest.stages) {
    lines.push(`- ${stage.name} : ${stage.valid ? 'valide' : 'invalide'}`);
  }
  lines.push('', '> Le spawn, les animations, les degats et le rendu final doivent encore etre verifies dans GEM Editor.', '');
  return lines.join('\n');
}

function writeConversionState(paths, manifest) {
  fs.writeFileSync(paths.manifestPath, `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');
  fs.writeFileSync(paths.reportPath, renderConversionReport(manifest), 'utf8');
}

function convertVehicle(source, options = {}) {
  if (!options.gohInstall) throw new Error('Native conversion requires a Gates of Hell install path.');
  if (!options.sprocketInstall) throw new Error('Native conversion requires a Sprocket install path.');
  const operation = options.operationReporter || createOperationReporter(options.operation || {});
  operation.checkpoint('source', 2, 'Lecture du blueprint Sprocket');
  const absoluteSource = path.resolve(source);
  const ir = analyzeBlueprint(absoluteSource);
  operation.emit('source', 'completed', 10, `Blueprint analyse : ${ir.identity.name}`);
  const modRoot = path.resolve(options.modRoot || path.join('out', 'mods', 'sprocket_to_goh'));
  operation.checkpoint('reference-index', 12, 'Chargement de l index Gates of Hell');
  const reference = loadOrBuildReferenceIndex(
    options.gohInstall,
    path.resolve(options.referenceCachePath || path.join('out', 'cache', 'goh-reference-index.json'))
  );
  operation.emit('reference-index', 'completed', 25, reference.cacheHit ? 'Index GoH reutilise' : 'Index GoH reconstruit');
  operation.checkpoint('audit', 28, 'Audit de compatibilite automatique');
  const audit = auditVehicle(absoluteSource, reference.index);
  if (audit.status === 'blocked') {
    const error = new Error(`Automatic conversion is blocked: ${audit.issues.map((item) => item.code).join(', ')}.`);
    error.code = 'S2G_CONVERSION_BLOCKED';
    error.audit = audit;
    operation.emit('audit', 'failed', 35, error.message, { code: error.code });
    throw error;
  }
  operation.emit('audit', 'completed', 35, `Audit : ${audit.status}`);
  operation.checkpoint('weapon-matching', 38, 'Association des canons et munitions');
  const matches = matchVehicleGuns(ir, reference.index, options.matchLimit || 5);
  operation.emit('weapon-matching', 'completed', 45, `${matches.weapons.length} canon(s) associe(s)`);
  operation.checkpoint('staging', 47, 'Initialisation du mod en staging');
  const paths = initializeNativeMod(ir, options.gohInstall, modRoot);
  const manifest = {
    schemaVersion: CONVERSION_SCHEMA_VERSION,
    converterVersion: CONVERTER_VERSION,
    generatedAt: new Date().toISOString(),
    status: 'generating',
    source: {
      path: absoluteSource,
      sha256: sha256File(absoluteSource),
      formatVersion: ir.source.formatVersion,
      gameVersion: ir.source.gameVersion
    },
    reference: {
      gohInstall: path.resolve(options.gohInstall),
      gamelogicPak: reference.index.source,
      cacheHit: reference.cacheHit
    },
    vehicle: {
      name: ir.identity.name,
      classification: ir.classification.type,
      massKg: ir.physical.massKg,
      crewCount: ir.crew.occupiedSeatCount,
      cannonCount: ir.weapons.length
    },
    audit,
    gunMatches: gunMatchSummary(matches),
    options: {
      scale: options.scale === undefined ? null : Number(options.scale),
      targetHullHeightM: options.targetHullHeightM === undefined ? null : Number(options.targetHullHeightM),
      sprocketRunningGear: true,
      loadout: options.loadoutOverrides || null
    },
    stages: [],
    appearance: { editablePaint: false, decalCount: 0, uniqueEmblemCount: 0 },
    output: { modRoot: paths.root, visualEntityId: null, playableEntityId: null }
  };
  writeConversionState(paths, manifest);
  operation.emit('staging', 'completed', 50, `Staging initialise : ${paths.root}`);

  try {
    operation.checkpoint('visual', 52, 'Generation de la geometrie, des textures et du rig');
    const visual = generateVehicleVisual(ir, paths.root, {
      scale: options.scale,
      targetHullHeightM: options.targetHullHeightM,
      includeSprocketRunningGear: true,
      sprocketInstall: options.sprocketInstall,
      gohInstall: options.gohInstall
    });
    const visualValidation = validateVehicleVisual(paths.root);
    manifest.stages.push({ name: 'visual', valid: visualValidation.valid, errors: visualValidation.errors });
    manifest.output.visualEntityId = visual.entityId;
    const textures = visual.manifest.sprocketTextures || {};
    manifest.appearance = {
      editablePaint: (textures.references || []).some((entry) => entry.includes('/editable/')),
      decalCount: textures.decalCount || 0,
      uniqueEmblemCount: textures.uniqueEmblemCount || 0,
      unresolved: textures.unresolved || []
    };
    operation.emit('visual', 'completed', 72, `Visuel valide : ${visual.entityId}`);

    operation.checkpoint('playable', 75, 'Generation du gameplay, de l equipage et des degats');
    const playable = generatePlayableVehicle(ir, paths.root, {
      gohInstall: options.gohInstall,
      referenceIndex: reference.index,
      loadoutOverrides: options.loadoutOverrides
    });
    const playableValidation = validatePlayableVehicle(paths.root);
    manifest.stages.push({ name: 'playable', valid: playableValidation.valid, errors: playableValidation.errors });
    manifest.output.playableEntityId = playableValidation.manifest && playableValidation.manifest.entityId || null;
    operation.emit('playable', 'completed', 95, `Entite jouable valide : ${manifest.output.playableEntityId}`);
    manifest.status = manifest.stages.every((stage) => stage.valid) ? 'ready' : 'invalid';
    writeConversionState(paths, manifest);
    if (manifest.status !== 'ready') {
      const error = new Error('Generated native mod failed static validation.');
      error.code = 'S2G_CONVERSION_INVALID';
      throw error;
    }
    operation.emit('complete', 'completed', 100, 'Conversion prete a installer');
    return { ir, audit, matches, manifest, paths, visual, playable, operation };
  } catch (error) {
    manifest.status = error.code === 'S2G_CONVERSION_CANCELLED' ? 'cancelled' : 'failed';
    manifest.failure = { code: error.code || 'UNEXPECTED', message: error.message };
    writeConversionState(paths, manifest);
    operation.emit(
      error.stage || 'conversion',
      manifest.status,
      operation.events.length ? operation.events[operation.events.length - 1].percent : 0,
      error.message,
      { code: manifest.failure.code }
    );
    throw error;
  }
}

function validateConvertedMod(modRoot) {
  const paths = conversionPaths(modRoot);
  const errors = [];
  let manifest = null;
  if (!fs.existsSync(paths.manifestPath)) errors.push(`Missing conversion manifest: ${paths.manifestPath}`);
  else {
    try { manifest = JSON.parse(fs.readFileSync(paths.manifestPath, 'utf8')); }
    catch (error) { errors.push(`Invalid conversion manifest: ${error.message}`); }
  }
  const visual = validateVehicleVisual(paths.root);
  const playable = validatePlayableVehicle(paths.root);
  errors.push(...visual.errors, ...playable.errors);
  if (manifest && manifest.status !== 'ready') errors.push(`Conversion status is ${manifest.status}, expected ready.`);
  return { valid: errors.length === 0, errors, warnings: playable.warnings || [], manifest, visual, playable, paths };
}

function installConvertedMod(modRoot, gohInstall, options = {}) {
  const validation = validateConvertedMod(modRoot);
  if (!validation.valid) {
    const error = new Error(`Conversion validation failed: ${validation.errors.join(' ')}`);
    error.code = 'S2G_CONVERSION_VALIDATION_FAILED';
    throw error;
  }
  const source = path.resolve(modRoot);
  const modsDirectory = path.join(path.resolve(gohInstall), 'mods');
  const modName = options.targetName || requireModFolderName(source);
  if (!/^[a-zA-Z0-9_-]+$/.test(modName)) throw new Error(`Invalid target mod name: ${modName}`);
  const target = path.resolve(modsDirectory, modName);
  if (path.dirname(target).toLowerCase() !== path.resolve(modsDirectory).toLowerCase()) {
    throw new Error('Resolved mod target escapes the GoH mods directory.');
  }
  if (fs.existsSync(target)) {
    const managed = ['s2g-conversion-manifest.json', 's2g-proxy-manifest.json']
      .some((name) => fs.existsSync(path.join(target, name)));
    if (!managed) {
      const error = new Error(`Refusing to overwrite an unmanaged installed mod: ${target}`);
      error.code = 'GOH_INSTALLED_MOD_NOT_MANAGED';
      throw error;
    }
  }
  const stamp = String(options.timestamp || new Date().toISOString()).replace(/[:.]/g, '-');
  const backupRoot = path.resolve(path.resolve(gohInstall), 's2g_backups', modName);
  const backup = fs.existsSync(target) ? path.join(backupRoot, stamp) : null;
  if (!options.dryRun) {
    fs.mkdirSync(modsDirectory, { recursive: true });
    const temporary = path.join(modsDirectory, `.${modName}.s2g-install-${process.pid}-${Date.now()}`);
    let previousMoved = false;
    try {
      if (fs.existsSync(temporary)) fs.rmSync(temporary, { recursive: true, force: true });
      fs.cpSync(source, temporary, { recursive: true, force: true, errorOnExist: false });
      fs.writeFileSync(path.join(temporary, 's2g-installation.json'), `${JSON.stringify({
        schemaVersion: '1.0.0',
        installedAt: new Date().toISOString(),
        source,
        target,
        backup
      }, null, 2)}\n`, 'utf8');
      if (backup) {
        fs.mkdirSync(backupRoot, { recursive: true });
        fs.renameSync(target, backup);
        previousMoved = true;
      }
      fs.renameSync(temporary, target);
    } catch (error) {
      if (fs.existsSync(temporary)) fs.rmSync(temporary, { recursive: true, force: true });
      if (previousMoved && backup && fs.existsSync(backup) && !fs.existsSync(target)) {
        fs.renameSync(backup, target);
      }
      throw error;
    }
  }
  return {
    source,
    target,
    backup,
    transactional: true,
    staleFilesRemoved: true,
    dryRun: Boolean(options.dryRun),
    validation
  };
}

function installedModTarget(gohInstall, modName) {
  if (!/^[a-zA-Z0-9_-]+$/.test(String(modName || ''))) {
    const error = new Error(`Invalid mod name: ${modName}`);
    error.code = 'GOH_MOD_NAME_INVALID';
    throw error;
  }
  const modsDirectory = path.resolve(path.resolve(gohInstall), 'mods');
  const target = path.resolve(modsDirectory, modName);
  if (path.dirname(target).toLowerCase() !== modsDirectory.toLowerCase()) {
    throw new Error('Resolved mod target escapes the GoH mods directory.');
  }
  return target;
}

function requireManagedInstalledMod(target) {
  if (!fs.existsSync(target)) {
    const error = new Error(`Installed mod does not exist: ${target}`);
    error.code = 'GOH_INSTALLED_MOD_MISSING';
    throw error;
  }
  const managed = ['s2g-conversion-manifest.json', 's2g-proxy-manifest.json']
    .some((name) => fs.existsSync(path.join(target, name)));
  if (!managed) {
    const error = new Error(`Refusing to modify an unmanaged installed mod: ${target}`);
    error.code = 'GOH_INSTALLED_MOD_NOT_MANAGED';
    throw error;
  }
}

function uninstallConvertedMod(modName, gohInstall, options = {}) {
  const target = installedModTarget(gohInstall, modName);
  requireManagedInstalledMod(target);
  const stamp = String(options.timestamp || new Date().toISOString()).replace(/[:.]/g, '-');
  const backup = path.resolve(path.resolve(gohInstall), 's2g_backups', modName, `uninstalled-${stamp}`);
  if (!options.dryRun) {
    fs.mkdirSync(path.dirname(backup), { recursive: true });
    fs.renameSync(target, backup);
  }
  return { target, backup, dryRun: Boolean(options.dryRun), removedFromGame: true };
}

function restoreLatestConvertedMod(modName, gohInstall, options = {}) {
  const backupRoot = path.resolve(path.resolve(gohInstall), 's2g_backups', modName);
  const candidates = fs.existsSync(backupRoot)
    ? fs.readdirSync(backupRoot, { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => path.join(backupRoot, entry.name))
      .filter((candidate) => ['s2g-conversion-manifest.json', 's2g-proxy-manifest.json']
        .some((name) => fs.existsSync(path.join(candidate, name))))
      .sort((left, right) => right.localeCompare(left))
    : [];
  if (!candidates.length) {
    const error = new Error(`No converter-managed backup found for ${modName}.`);
    error.code = 'S2G_BACKUP_NOT_FOUND';
    throw error;
  }
  return installConvertedMod(candidates[0], gohInstall, {
    ...options,
    targetName: modName
  });
}

module.exports = {
  CONVERSION_SCHEMA_VERSION,
  conversionPaths,
  initializeNativeMod,
  renderConversionReport,
  convertVehicle,
  validateConvertedMod,
  installConvertedMod,
  installedModTarget,
  requireManagedInstalledMod,
  uninstallConvertedMod,
  restoreLatestConvertedMod
};
