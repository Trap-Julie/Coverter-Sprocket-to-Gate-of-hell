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
  const absoluteSource = path.resolve(source);
  const ir = analyzeBlueprint(absoluteSource);
  const modRoot = path.resolve(options.modRoot || path.join('out', 'mods', 'sprocket_to_goh'));
  const reference = loadOrBuildReferenceIndex(
    options.gohInstall,
    path.resolve(options.referenceCachePath || path.join('out', 'cache', 'goh-reference-index.json'))
  );
  const audit = auditVehicle(absoluteSource, reference.index);
  if (audit.status === 'blocked') {
    const error = new Error(`Automatic conversion is blocked: ${audit.issues.map((item) => item.code).join(', ')}.`);
    error.code = 'S2G_CONVERSION_BLOCKED';
    error.audit = audit;
    throw error;
  }
  const matches = matchVehicleGuns(ir, reference.index, options.matchLimit || 5);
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
      sprocketRunningGear: true
    },
    stages: [],
    appearance: { editablePaint: false, decalCount: 0, uniqueEmblemCount: 0 },
    output: { modRoot: paths.root, visualEntityId: null, playableEntityId: null }
  };
  writeConversionState(paths, manifest);

  try {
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

    const playable = generatePlayableVehicle(ir, paths.root, {
      gohInstall: options.gohInstall,
      referenceIndex: reference.index
    });
    const playableValidation = validatePlayableVehicle(paths.root);
    manifest.stages.push({ name: 'playable', valid: playableValidation.valid, errors: playableValidation.errors });
    manifest.output.playableEntityId = playableValidation.manifest && playableValidation.manifest.entityId || null;
    manifest.status = manifest.stages.every((stage) => stage.valid) ? 'ready' : 'invalid';
    writeConversionState(paths, manifest);
    if (manifest.status !== 'ready') {
      const error = new Error('Generated native mod failed static validation.');
      error.code = 'S2G_CONVERSION_INVALID';
      throw error;
    }
    return { ir, audit, matches, manifest, paths, visual, playable };
  } catch (error) {
    manifest.status = 'failed';
    manifest.failure = { code: error.code || 'UNEXPECTED', message: error.message };
    writeConversionState(paths, manifest);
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
  const target = path.resolve(modsDirectory, requireModFolderName(source));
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
  if (!options.dryRun) {
    fs.mkdirSync(modsDirectory, { recursive: true });
    fs.cpSync(source, target, { recursive: true, force: true, errorOnExist: false });
  }
  return { source, target, dryRun: Boolean(options.dryRun), validation };
}

module.exports = {
  CONVERSION_SCHEMA_VERSION,
  conversionPaths,
  initializeNativeMod,
  renderConversionReport,
  convertVehicle,
  validateConvertedMod,
  installConvertedMod
};
