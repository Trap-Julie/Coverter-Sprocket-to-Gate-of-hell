'use strict';

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { loadSprocketCatalog } = require('./sprocket/addressables-catalog');
const { sprocketDataDirectory } = require('./sprocket/part-registry');
const { analyzeBlueprint } = require('./sprocket');
const { loadOrBuildReferenceIndex } = require('./goh/reference-index');
const { matchVehicleGuns } = require('./balance/gun-matcher');
const { auditVehicle } = require('./audit/library-audit');
const {
  requireModFolderName,
  installedTemplateVersions,
  modInfo
} = require('./goh/proxy-generator');
const { generateVehicleVisual, validateVehicleVisual, visualPaths } = require('./goh/vehicle-visual');
const {
  generatePlayableVehicle,
  validatePlayableVehicle,
  playablePaths,
  playableExtension
} = require('./goh/playable-vehicle');
const { normalizeSdlNumbers } = require('./goh/sdl-parser');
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

function developmentEntityRoot(modRoot) {
  return path.join(path.resolve(modRoot), 'resource', 'entity', '-vehicle', 's2g', 'development');
}

function stripDevelopmentVisuals(modRoot) {
  const root = developmentEntityRoot(modRoot);
  if (!fs.existsSync(root)) return { removed: false, path: root };
  fs.rmSync(root, { recursive: true, force: true });
  return { removed: true, path: root };
}

function isPathInside(root, candidate) {
  const relative = path.relative(path.resolve(root), path.resolve(candidate));
  return relative === '' || (!relative.startsWith('..') && !path.isAbsolute(relative));
}

function assertLocalModsOutput(gohInstall, modRoot) {
  const modsDirectory = path.resolve(path.resolve(gohInstall), 'mods');
  const target = path.resolve(modRoot);
  if (!isPathInside(modsDirectory, target) || path.dirname(target).toLowerCase() !== modsDirectory.toLowerCase()) {
    const error = new Error(`Local mod merge target must be a direct folder under Gates of Hell/mods: ${target}`);
    error.code = 'GOH_LOCAL_MOD_TARGET_INVALID';
    throw error;
  }
  if (target.toLowerCase().includes(`${path.sep}workshop${path.sep}`)) {
    const error = new Error(`Workshop mods are not valid local merge targets: ${target}`);
    error.code = 'GOH_WORKSHOP_MOD_TARGET_REJECTED';
    throw error;
  }
  return target;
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

function removeIfExists(targetPath) {
  if (!fs.existsSync(targetPath)) return false;
  fs.rmSync(targetPath, { recursive: true, force: true });
  return true;
}

function removeGeneratedEntityDirectories(entityRoot) {
  if (!fs.existsSync(entityRoot)) return [];
  const removed = [];
  const visit = (directory) => {
    for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue;
      const fullPath = path.join(directory, entry.name);
      if (entry.name === 's2g' || /^s2g_/i.test(entry.name)) {
        fs.rmSync(fullPath, { recursive: true, force: true });
        removed.push(fullPath);
        continue;
      }
      visit(fullPath);
      if (entry.name === 'x' && fs.existsSync(fullPath) && fs.readdirSync(fullPath).length === 0) {
        fs.rmSync(fullPath, { recursive: true, force: true });
        removed.push(fullPath);
      }
    }
  };
  visit(entityRoot);
  return removed;
}

function clearManagedGeneratedOutput(modRoot) {
  const root = path.resolve(modRoot);
  const removed = [];
  for (const removedPath of removeGeneratedEntityDirectories(path.join(root, 'resource', 'entity', '-vehicle'))) {
    removed.push(path.relative(root, removedPath).replace(/\\/g, '/'));
  }
  for (const target of [
    path.join(root, 'resource', 'entity', '-vehicle.pak'),
    path.join(root, 'resource', 'interface', 'scene.pak'),
    path.join(root, 'resource', 'interface', 's2g_vehicle_view.pak'),
    path.join(root, 'resource', 'set', 'damage_report.set'),
    path.join(root, 'resource', 'set', 'interaction_entity', 's2g'),
    path.join(root, 'localizations', 'default.pak'),
    path.join(root, 'localizations', 'fr.pak'),
    path.join(root, 'localizations', 'default', 'interface', 'text', 'desc', 's2g_playable.po'),
    path.join(root, 'localizations', 'default', 'interface', 'text', 'desc', 's2g_playable.pot'),
    path.join(root, 'localizations', 'default', 'interface', 'text', 'desc', 'desc_vehicles_s2g.po'),
    path.join(root, 'localizations', 'default', 'interface', 'text', 'desc', 'desc_vehicles_s2g.pot'),
    path.join(root, 'localizations', 'default', 'interface', 'text', 's2g_playable.pot')
  ]) {
    if (removeIfExists(target)) removed.push(path.relative(root, target).replace(/\\/g, '/'));
  }
  const localizationRoot = path.join(root, 'localizations');
  if (fs.existsSync(localizationRoot)) {
    for (const language of fs.readdirSync(localizationRoot, { withFileTypes: true })) {
      if (!language.isDirectory()) continue;
      for (const target of [
        path.join(localizationRoot, language.name, 'interface', 'text', 'desc', 's2g_playable.po'),
        path.join(localizationRoot, language.name, 'interface', 'text', 'desc', 's2g_playable.pot'),
        path.join(localizationRoot, language.name, 'interface', 'text', 'desc', 'desc_vehicles_s2g.po'),
        path.join(localizationRoot, language.name, 'interface', 'text', 'desc', 'desc_vehicles_s2g.pot'),
        path.join(localizationRoot, language.name, 'interface', 'text', 's2g_playable.po'),
        path.join(localizationRoot, language.name, 'interface', 'text', 's2g_playable.pot')
      ]) {
        if (removeIfExists(target)) removed.push(path.relative(root, target).replace(/\\/g, '/'));
      }
    }
  }
  return removed;
}

function initializeNativeMod(ir, gohInstall, modRoot, options = {}) {
  const paths = conversionPaths(modRoot);
  const modName = requireModFolderName(paths.root);
  if (options.mergeLocalMod) assertLocalModsOutput(gohInstall, paths.root);
  else assertManagedOutput(paths);
  fs.mkdirSync(paths.root, { recursive: true });
  const modInfoPath = path.join(paths.root, 'mod.info');
  const preservedModInfo = Boolean(options.mergeLocalMod && fs.existsSync(modInfoPath));
  if (!preservedModInfo) {
    fs.writeFileSync(
      modInfoPath,
      modInfo(modName, ir.identity.name, installedTemplateVersions(path.resolve(gohInstall))),
      'utf8'
    );
  }
  const cleaned = options.clearExistingGeneratedOutput === true
    ? clearManagedGeneratedOutput(paths.root)
    : [];
  return { ...paths, modName, mergeLocalMod: Boolean(options.mergeLocalMod), preservedModInfo, cleaned };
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
    `- Type GoH : ${manifest.vehicle.classification || '-'}`,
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
  lines.push(`- Dossier -vehicle : \`${manifest.output.playableVehicleFolder || manifest.options && manifest.options.vehicleFolder || 's2g/auto'}\``);
  lines.push(`- Textures runtime : ${manifest.appearance.runtimeTextures ? 'oui' : 'non'}`);
  lines.push(`- Emblemes : ${manifest.appearance.decalCount} instance(s), ${manifest.appearance.uniqueEmblemCount} image(s)`);
  if (manifest.appearance.skippedDecalCount) {
    lines.push(`- Emblemes ignores pour stabilite GEM : ${manifest.appearance.skippedDecalCount}`);
  }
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
  // Check the installed Unity catalog before writing into an existing local mod.
  operation.checkpoint('catalog', 46, 'Lecture du catalogue Sprocket');
  let catalog;
  try {
    catalog = loadSprocketCatalog(sprocketDataDirectory(options.sprocketInstall));
  } catch (error) {
    error.code = error.code || 'S2G_CATALOG_INVALID';
    operation.emit('catalog', 'failed', 46, error.message, { code: error.code });
    throw error;
  }
  const format = catalog.version ? 'binaire v' + catalog.version : 'JSON';
  operation.emit('catalog', 'completed', 47,
    `Catalogue ${format} : ${catalog.sourcePath} (${catalog.assetCount || catalog.byKey.size} ${catalog.assetCount ? 'GUID' : 'cles'})`);
  operation.checkpoint('staging', 48, 'Initialisation du mod en staging');
  const paths = initializeNativeMod(ir, options.gohInstall, modRoot, {
    mergeLocalMod: options.mergeLocalMod
  });
  const manifest = {
    schemaVersion: CONVERSION_SCHEMA_VERSION,
    converterVersion: CONVERTER_VERSION,
    generatedAt: new Date().toISOString(),
    status: 'generating',
    source: {
      catalogPath: catalog.sourcePath,
      catalogFormat: format,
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
      classification: options.vehicleType || ir.classification.type,
      sourceClassification: ir.classification.type,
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
      loadout: options.loadoutOverrides || null,
      vehicleType: options.vehicleType || null,
      vehicleFolder: options.vehicleFolder || null,
      runningGearComparisonReport: options.runningGearComparisonReport === true,
      mergeLocalMod: Boolean(options.mergeLocalMod)
    },
    stages: [],
    appearance: { editablePaint: false, runtimeTextures: false, decalCount: 0, uniqueEmblemCount: 0 },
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
      sprocketCacheDirectory: path.resolve('out', 'cache', 'sprocket-addressables', catalog.cacheKey),
      gohInstall: options.gohInstall,
      runningGearComparisonReport: options.runningGearComparisonReport === true,
      loadoutOverrides: options.loadoutOverrides
    });
    const visualValidation = validateVehicleVisual(paths.root);
    manifest.stages.push({ name: 'visual', valid: visualValidation.valid, errors: visualValidation.errors, warnings: visualValidation.warnings || [] });
    for (const warning of visualValidation.warnings || []) operation.emit('visual', 'warning', 72, warning);
    manifest.output.visualEntityId = visual.entityId;
    const suspension = visual.manifest.sprocketRunningGear?.suspension?.mechanics;
    if (suspension) {
      const {level, family, mode, reason} = suspension;
      manifest.suspension = {level, family, mode, reason};
      operation.emit('visual','running',72,'Suspension ' + family + ' - niveau ' + level +
        ' (' + mode + ')' + (reason ? ' - ' + reason : ''));
    }
    const textures = visual.manifest.sprocketTextures || {};
    manifest.appearance = {
      editablePaint: false,
      runtimeTextures: Boolean(textures.vehicleDiffuse),
      decalCount: textures.decalCount || 0,
      uniqueEmblemCount: textures.uniqueEmblemCount || 0,
      sourceDecalCount: textures.sourceDecalCount || 0,
      skippedDecalCount: textures.skippedDecalCount || 0,
      decalsEnabled: textures.decalsEnabled === true,
      unresolved: textures.unresolved || []
    };
    operation.emit('visual', 'completed', 72, `Visuel valide : ${visual.entityId}`);

    operation.checkpoint('playable', 75, 'Generation du gameplay, de l equipage et des degats');
    const playable = generatePlayableVehicle(ir, paths.root, {
      gohInstall: options.gohInstall,
      referenceIndex: reference.index,
      loadoutOverrides: options.loadoutOverrides,
      vehicleType: options.vehicleType,
      vehicleFolder: options.vehicleFolder
    });
    const playableValidation = validatePlayableVehicle(paths.root);
    manifest.stages.push({ name: 'playable', valid: playableValidation.valid, errors: playableValidation.errors, warnings: playableValidation.warnings || [] });
    for (const warning of playableValidation.warnings || []) operation.emit('playable', 'warning', 95, warning);
    manifest.output.playableEntityId = playableValidation.manifest && playableValidation.manifest.entityId || null;
    if (playableValidation.manifest) {
      manifest.vehicle.classification = playableValidation.manifest.vehicle.classification;
      manifest.output.playableVehicleFolder = playableValidation.manifest.paths &&
        playableValidation.manifest.paths.vehicleFolder || null;
    }
    stripDevelopmentVisuals(paths.root);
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
    const lastEvent = operation.events[operation.events.length - 1];
    const stage = error.stage || (lastEvent && lastEvent.stage) || 'conversion';
    manifest.failure = { stage, code: error.code || 'UNEXPECTED', message: error.message };
    writeConversionState(paths, manifest);
    operation.emit(
      stage,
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
  return { valid: errors.length === 0, errors, warnings: [...(visual.warnings || []), ...(playable.warnings || [])], manifest, visual, playable, paths };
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
      stripDevelopmentVisuals(temporary);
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

function installedManagedConversions(gohInstall) {
  const modsRoot = path.join(path.resolve(gohInstall), 'mods');
  if (!fs.existsSync(modsRoot)) return [];
  const result = [];
  for (const entry of fs.readdirSync(modsRoot, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const root = path.join(modsRoot, entry.name);
    const conversionPath = path.join(root, 's2g-conversion-manifest.json');
    const visualPath = path.join(root, 's2g-vehicle-visual.json');
    const playablePath = path.join(root, 's2g-playable-manifest.json');
    if (!fs.existsSync(conversionPath) || !fs.existsSync(visualPath)) continue;
    try {
      const conversion = JSON.parse(fs.readFileSync(conversionPath, 'utf8'));
      const visual = JSON.parse(fs.readFileSync(visualPath, 'utf8'));
      const playable = fs.existsSync(playablePath)
        ? JSON.parse(fs.readFileSync(playablePath, 'utf8'))
        : null;
      if (!conversion.source || !fs.existsSync(conversion.source.path) || !visual.entityId) continue;
      result.push({ name: entry.name, root, conversion, visual, playable });
    } catch (_error) {
      // Invalid/unmanaged candidates are left untouched and reported by the
      // normal conversion validators rather than guessed here.
    }
  }
  return result.sort((left, right) => left.name.localeCompare(right.name));
}

function samePath(left, right) {
  return path.resolve(left).toLowerCase() === path.resolve(right).toLowerCase();
}

function collectPlayableVisualCopyTargets(modRoot, visualEntityId, visualEntityDirectory) {
  const vehicleRoot = path.join(path.resolve(modRoot), 'resource', 'entity', '-vehicle');
  if (!fs.existsSync(vehicleRoot)) return [];
  const modelName = `${visualEntityId}.mdl`;
  const targets = new Set();
  const walk = (directory) => {
    if (samePath(directory, visualEntityDirectory)) return;
    for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
      const fullPath = path.join(directory, entry.name);
      if (entry.isDirectory()) {
        walk(fullPath);
      } else if (entry.isFile() && entry.name === modelName) {
        targets.add(directory);
      }
    }
  };
  walk(vehicleRoot);
  return [...targets].sort((left, right) => left.localeCompare(right));
}

function copyVisualAssetsIntoPlayable(sourceDirectory, targetDirectory) {
  let copiedFiles = 0;
  const staleFireAnimation = path.join(targetDirectory, 'fire.anm');
  const sourceFireAnimation = path.join(sourceDirectory, 'fire.anm');
  if (!fs.existsSync(sourceFireAnimation) && fs.existsSync(staleFireAnimation)) {
    fs.unlinkSync(staleFireAnimation);
  }
  const copyTree = (sourcePath, targetPath) => {
    const stat = fs.statSync(sourcePath);
    if (!stat.isDirectory()) {
      if (!sourcePath.toLowerCase().endsWith('.def')) {
        fs.copyFileSync(sourcePath, targetPath);
        copiedFiles += 1;
      }
      return;
    }
    fs.mkdirSync(targetPath, { recursive: true });
    for (const child of fs.readdirSync(sourcePath)) {
      copyTree(path.join(sourcePath, child), path.join(targetPath, child));
    }
  };
  for (const entry of fs.readdirSync(sourceDirectory)) {
    copyTree(path.join(sourceDirectory, entry), path.join(targetDirectory, entry));
  }
  return copiedFiles;
}

function refreshPlayableVisualCopies(modRoot, visualEntityId, visualEntityDirectory, options = {}) {
  const targets = collectPlayableVisualCopyTargets(modRoot, visualEntityId, visualEntityDirectory);
  let copiedFiles = 0;
  if (!options.dryRun) {
    for (const target of targets) {
      copiedFiles += copyVisualAssetsIntoPlayable(visualEntityDirectory, target);
    }
  }
  return { targets, copiedFiles };
}

function refreshPlayableExtension(ir, modRoot, visual, options = {}) {
  const existingManifestPath = path.join(path.resolve(modRoot), 's2g-playable-manifest.json');
  const existingManifest = fs.existsSync(existingManifestPath)
    ? JSON.parse(fs.readFileSync(existingManifestPath, 'utf8'))
    : null;
  const paths = playablePaths(
    modRoot,
    ir.identity.name,
    options.vehicleType || existingManifest && existingManifest.vehicle && existingManifest.vehicle.classification || ir.classification.type,
    {
      vehicleFolder: options.vehicleFolder || existingManifest && existingManifest.paths && existingManifest.paths.vehicleFolder
    }
  );
  if (!fs.existsSync(paths.extPath)) {
    return { updated: false, manifestUpdated: false, extPath: paths.extPath };
  }
  const extension = playableExtension(ir, paths.profile, visual);
  let manifestUpdated = false;
  if (!options.dryRun) {
    fs.writeFileSync(paths.extPath, normalizeSdlNumbers(extension.text), 'utf8');
    if (fs.existsSync(paths.manifestPath)) {
      const manifest = JSON.parse(fs.readFileSync(paths.manifestPath, 'utf8'));
      manifest.armor = extension.armor;
      fs.writeFileSync(paths.manifestPath, `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');
      manifestUpdated = true;
    }
    const validation = validatePlayableVehicle(modRoot);
    if (!validation.valid) throw new Error(`Refreshed playable extension is invalid: ${validation.errors.join(' ')}`);
  }
  return {
    updated: true,
    manifestUpdated,
    extPath: paths.extPath,
    externalSpareArmorCount: extension.armor &&
      extension.armor.externalSpareArmor &&
      extension.armor.externalSpareArmor.count || 0
  };
}

function refreshPlayableBridge(ir, modRoot, options = {}) {
  const validation = generatePlayableVehicle(ir, modRoot, {
    gohInstall: options.gohInstall,
    referenceIndex: options.referenceIndex,
    vehicleType: options.vehicleType,
    vehicleFolder: options.vehicleFolder,
    loadoutOverrides: options.loadoutOverrides
  });
  const manifest = validation.manifest || {};
  const stagedAssets = manifest.visual && manifest.visual.stagedAssets || [];
  const armor = manifest.armor || {};
  return {
    updated: true,
    manifestUpdated: true,
    definitionUpdated: true,
    copiedFiles: stagedAssets.length,
    targets: [validation.paths.entityDirectory],
    externalSpareArmorCount: armor.externalSpareArmor && armor.externalSpareArmor.count || 0,
    fuelRangeKm: manifest.mobility && manifest.mobility.fuel && manifest.mobility.fuel.rangeKm || null,
    fuelConsumptionLitersPerKm: manifest.mobility && manifest.mobility.fuel &&
      manifest.mobility.fuel.consumptionLitersPerKm || null
  };
}

function refreshInstalledVisuals(options = {}) {
  if (!options.gohInstall || !options.sprocketInstall || !options.stagingRoot) {
    throw new Error('Visual refresh requires gohInstall, sprocketInstall and stagingRoot.');
  }
  const gohInstall = path.resolve(options.gohInstall);
  const stagingRoot = path.resolve(options.stagingRoot);
  fs.mkdirSync(stagingRoot, { recursive: true });
  const selected = installedManagedConversions(gohInstall)
    .filter((entry) => !options.modNames || options.modNames.includes(entry.name));
  const reference = !options.dryRun && selected.length
    ? loadOrBuildReferenceIndex(
      gohInstall,
      path.resolve(options.referenceCachePath || path.join('out', 'cache', 'goh-reference-index.json'))
    )
    : null;
  const results = [];
  for (const installed of selected) {
    let source = path.resolve(installed.conversion.source.path);
    let ir = analyzeBlueprint(source);
    const installedVehicleName = String(installed.conversion.vehicle && installed.conversion.vehicle.name || '').trim();
    if (installedVehicleName && String(ir.identity.name || '').trim() !== installedVehicleName) {
      const namedBlueprint = path.join(path.dirname(source), `${installedVehicleName}.blueprint`);
      if (!fs.existsSync(namedBlueprint)) {
        throw new Error(
          `Installed source now contains ${ir.identity.name}, expected ${installedVehicleName}, ` +
          `and no exact named blueprint exists beside it.`
        );
      }
      source = namedBlueprint;
      ir = analyzeBlueprint(source);
      if (String(ir.identity.name || '').trim() !== installedVehicleName) {
        throw new Error(`Named blueprint identity differs for ${installed.name}: ${ir.identity.name}.`);
      }
    }
    const scale = Number(installed.visual.geometry && installed.visual.geometry.scale);
    if (!Number.isFinite(scale) || scale <= 0) {
      throw new Error(`Installed visual lacks a valid scale: ${installed.name}.`);
    }
    const conversionOptions = installed.conversion.options || {};
    const explicitScale = conversionOptions.scale === null || conversionOptions.scale === undefined
      ? null
      : Number(conversionOptions.scale);
    const targetHullHeightM = conversionOptions.targetHullHeightM === null || conversionOptions.targetHullHeightM === undefined
      ? null
      : Number(conversionOptions.targetHullHeightM);
    if (explicitScale !== null && (!Number.isFinite(explicitScale) || explicitScale <= 0)) {
      throw new Error(`Installed conversion has an invalid explicit scale: ${installed.name}.`);
    }
    if (targetHullHeightM !== null && (!Number.isFinite(targetHullHeightM) || targetHullHeightM <= 0)) {
      throw new Error(`Installed conversion has an invalid target hull height: ${installed.name}.`);
    }
    const stage = path.resolve(stagingRoot, `${installed.name}_visual_refresh`);
    if (path.dirname(stage).toLowerCase() !== stagingRoot.toLowerCase()) {
      throw new Error(`Visual refresh staging path escapes its root: ${stage}.`);
    }
    if (fs.existsSync(stage)) fs.rmSync(stage, { recursive: true, force: true });
    initializeNativeMod(ir, gohInstall, stage);
    fs.writeFileSync(path.join(stage, 's2g-conversion-manifest.json'), `${JSON.stringify({
      schemaVersion: CONVERSION_SCHEMA_VERSION,
      converterVersion: CONVERTER_VERSION,
      status: 'visual_refresh_staging',
      source: { path: source, sha256: sha256File(source) },
      vehicle: { name: ir.identity.name },
      output: { modRoot: stage, visualEntityId: installed.visual.entityId }
    }, null, 2)}\n`, 'utf8');
    const visualOptions = {
      includeSprocketRunningGear: true,
      sprocketInstall: options.sprocketInstall,
      gohInstall,
      runningGearComparisonReport: conversionOptions.runningGearComparisonReport === true,
      loadoutOverrides: conversionOptions.loadout || null
    };
    if (explicitScale !== null) visualOptions.scale = explicitScale;
    else if (targetHullHeightM !== null) visualOptions.targetHullHeightM = targetHullHeightM;
    const generated = generateVehicleVisual(ir, stage, visualOptions);
    const stagedValidation = validateVehicleVisual(stage);
    if (!stagedValidation.valid) {
      throw new Error(`Staged visual is invalid for ${installed.name}: ${stagedValidation.errors.join(' ')}`);
    }
    const visualEntityChanged = generated.entityId !== installed.visual.entityId;
    const targetEntityDirectory = visualPaths(installed.root, generated.entityId).entityDirectory;
    const stagedEntityDirectory = stagedValidation.paths.entityDirectory;
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const backupRoot = path.join(gohInstall, 's2g_backups', installed.name, stamp, 'visual-refresh');
    const backupEntity = path.join(backupRoot, 'entity');
    let playableRefresh = { targets: [], copiedFiles: 0 };
    let playableExtensionRefresh = {
      updated: false,
      manifestUpdated: false,
      definitionUpdated: false,
      externalSpareArmorCount: 0
    };
    if (!options.dryRun) {
      fs.mkdirSync(backupRoot, { recursive: true });
      const temporary = `${targetEntityDirectory}.s2g-visual-refresh-${process.pid}`;
      if (fs.existsSync(temporary)) fs.rmSync(temporary, { recursive: true, force: true });
      fs.cpSync(stagedEntityDirectory, temporary, { recursive: true, force: true });
      for (const name of ['s2g-vehicle-visual.json', 's2g-visual-validation-report.json']) {
        const current = path.join(installed.root, name);
        if (fs.existsSync(current)) fs.copyFileSync(current, path.join(backupRoot, name));
      }
      let previousMoved = false;
      try {
        if (fs.existsSync(targetEntityDirectory)) {
          fs.mkdirSync(path.dirname(backupEntity), { recursive: true });
          fs.renameSync(targetEntityDirectory, backupEntity);
          previousMoved = true;
        }
        fs.renameSync(temporary, targetEntityDirectory);
        fs.copyFileSync(path.join(stage, 's2g-vehicle-visual.json'), path.join(installed.root, 's2g-vehicle-visual.json'));
        fs.copyFileSync(path.join(stage, 's2g-visual-validation-report.json'), path.join(installed.root, 's2g-visual-validation-report.json'));
        const finalValidation = validateVehicleVisual(installed.root);
        if (!finalValidation.valid) throw new Error(finalValidation.errors.join(' '));
        playableExtensionRefresh = refreshPlayableBridge(
          ir,
          installed.root,
          {
            gohInstall,
            referenceIndex: reference && reference.index,
            vehicleType: installed.playable && installed.playable.vehicle && installed.playable.vehicle.classification ||
              installed.conversion.options && installed.conversion.options.vehicleType ||
              installed.conversion.vehicle && installed.conversion.vehicle.classification,
            vehicleFolder: installed.playable && installed.playable.paths && installed.playable.paths.vehicleFolder ||
              installed.conversion.options && installed.conversion.options.vehicleFolder,
            loadoutOverrides: installed.conversion.options && installed.conversion.options.loadout || null
          }
        );
        playableRefresh = {
          targets: playableExtensionRefresh.targets,
          copiedFiles: playableExtensionRefresh.copiedFiles
        };
        stripDevelopmentVisuals(installed.root);
      } catch (error) {
        if (fs.existsSync(temporary)) fs.rmSync(temporary, { recursive: true, force: true });
        if (fs.existsSync(targetEntityDirectory)) fs.rmSync(targetEntityDirectory, { recursive: true, force: true });
        if (previousMoved && fs.existsSync(backupEntity)) fs.renameSync(backupEntity, targetEntityDirectory);
        for (const name of ['s2g-vehicle-visual.json', 's2g-visual-validation-report.json']) {
          const backup = path.join(backupRoot, name);
          if (fs.existsSync(backup)) fs.copyFileSync(backup, path.join(installed.root, name));
        }
        throw error;
      }
    } else {
      playableRefresh = refreshPlayableVisualCopies(
        installed.root,
        generated.entityId,
        targetEntityDirectory,
        { dryRun: true }
      );
      playableExtensionRefresh = refreshPlayableExtension(
        ir,
        installed.root,
        stagedValidation.manifest,
        {
          dryRun: true,
          vehicleType: installed.playable && installed.playable.vehicle && installed.playable.vehicle.classification ||
            installed.conversion.options && installed.conversion.options.vehicleType ||
            installed.conversion.vehicle && installed.conversion.vehicle.classification,
          vehicleFolder: installed.playable && installed.playable.paths && installed.playable.paths.vehicleFolder ||
            installed.conversion.options && installed.conversion.options.vehicleFolder
        }
      );
    }
    results.push({
      mod: installed.name,
      vehicle: installed.conversion.vehicle && installed.conversion.vehicle.name,
      source,
      entityId: generated.entityId,
      previousEntityId: visualEntityChanged ? installed.visual.entityId : null,
      scale,
      staging: stage,
      target: targetEntityDirectory,
      playableTargets: playableRefresh.targets,
      playableExtensionRefresh,
      backup: options.dryRun ? null : backupRoot,
      valid: true,
      warnings: stagedValidation.warnings || [],
      gameplayFilesModified: playableRefresh.copiedFiles +
        (playableExtensionRefresh.updated ? 1 : 0) +
        (playableExtensionRefresh.definitionUpdated ? 1 : 0) +
        (playableExtensionRefresh.manifestUpdated ? 1 : 0),
      dryRun: Boolean(options.dryRun)
    });
  }
  return results;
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
  restoreLatestConvertedMod,
  installedManagedConversions,
  refreshInstalledVisuals
};
