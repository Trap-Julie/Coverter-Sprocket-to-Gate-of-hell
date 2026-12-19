#!/usr/bin/env node
'use strict';

const fs = require('fs');
const path = require('path');
const { analyzeBlueprint } = require('./sprocket');
const { summarizeDiagnostics } = require('./domain/diagnostics');
const { serializeVehicleIR } = require('./reports/json-report');
const { renderMarkdownReport } = require('./reports/markdown-report');
const { renderGunMatchReport } = require('./reports/gun-match-report');
const { loadOrBuildReferenceIndex } = require('./goh/reference-index');
const { matchVehicleGuns } = require('./balance/gun-matcher');
const { writeGltf } = require('./geometry/gltf-exporter');
const { calibrateHumanScale } = require('./geometry/human-scale');
const { resolveWeaponRigPlan } = require('./geometry/sprocket-rig');
const { generateMeshSpike, validateMeshSpike } = require('./goh/mesh-spike');
const { generateVehicleVisual, validateVehicleVisual } = require('./goh/vehicle-visual');
const { generatePlayableVehicle, validatePlayableVehicle } = require('./goh/playable-vehicle');
const { auditLibrary, markdownAudit } = require('./audit/library-audit');
const { discoverGamePaths } = require('./path-discovery');
const { clearManagedCache } = require('./cache-management');
const {
  convertVehicle,
  validateConvertedMod,
  installConvertedMod,
  uninstallConvertedMod,
  restoreLatestConvertedMod,
  refreshInstalledVisuals
} = require('./conversion-pipeline');
const {
  generateProxyMod,
  validateProxyModDirectory,
  installProxyMod
} = require('./goh/proxy-generator');

function printUsage() {
  process.stdout.write([
    'Sprocket to Gates of Hell Converter — jalon 7 (conversion native généralisée)',
    '',
    'Usage:',
    '  node src/s2g/cli.js inspect <vehicle.blueprint> [--output <directory>]',
    '  node src/s2g/cli.js validate-source <vehicle.blueprint> [--json]',
    '  node src/s2g/cli.js audit-library <factions-directory> [--goh <goh-install>] [--output <directory>]',
    '  node src/s2g/cli.js detect-paths [--output <config.json>]',
    '  node src/s2g/cli.js clear-cache [--output <cache-directory>] [--dry-run]',
    '  node src/s2g/cli.js plan-rigs <vehicle.blueprint> [--output <directory>] [--scale <factor>]',
    '  node src/s2g/cli.js convert <vehicle.blueprint> --sprocket <sprocket-install> --goh <goh-install> [--output <mod-directory>] [--merge-local-mod] [--scale <factor> | --hull-height <metres>] [--vehicle-type <type>] [--vehicle-folder <folder>] [--loadout <config.json>] [--log <file>] [--cancel-file <file>] [--progress-json] [--running-gear-comparison-report]',
    '  node src/s2g/cli.js refresh-installed-visuals --sprocket <sprocket-install> --goh <goh-install> --output <staging-directory> [--mod-name <installed-mod>]... [--dry-run]',
    '  node src/s2g/cli.js validate-conversion <mod-directory>',
    '  node src/s2g/cli.js install-mod <mod-directory> --goh <goh-install> [--dry-run]',
    '  node src/s2g/cli.js uninstall-mod <mod-name> --goh <goh-install> [--dry-run]',
    '  node src/s2g/cli.js restore-mod <mod-name> --goh <goh-install> [--dry-run]',
    '  node src/s2g/cli.js index-goh <goh-install> [--output <index.json>]',
    '  node src/s2g/cli.js match-gun <vehicle.blueprint> --goh <goh-install> [--output <directory>] [--limit <n>]',
    '  node src/s2g/cli.js export-gltf <vehicle.blueprint> [--output <directory>]',
    '  node src/s2g/cli.js calibrate-scale <sprocket-install> --goh <goh-install>',
    '  node src/s2g/cli.js generate-mesh-spike <mod-directory>',
    '  node src/s2g/cli.js validate-mesh-spike <mod-directory>',
    '  node src/s2g/cli.js generate-vehicle-visual <vehicle.blueprint> [--output <mod-directory>] [--scale <factor> | --hull-height <metres>] [--sprocket-running-gear --sprocket <sprocket-install>] [--vanilla-running-gear <profile>] [--goh <goh-install>] [--running-gear-comparison-report]',
    '  node src/s2g/cli.js validate-vehicle-visual <mod-directory>',
    '  node src/s2g/cli.js generate-playable <vehicle.blueprint> [--output <mod-directory>] [--goh <goh-install>] [--vehicle-type <type>] [--vehicle-folder <folder>]',
    '  node src/s2g/cli.js validate-playable <mod-directory>',
    '  node src/s2g/cli.js generate-proxy <vehicle.blueprint> --goh <goh-install> [--output <mod-directory>]',
    '  node src/s2g/cli.js validate-proxy <mod-directory> --goh <goh-install>',
    '  node src/s2g/cli.js install-proxy <mod-directory> --goh <goh-install> [--dry-run]',
    '',
    'Commands:',
    '  inspect          Generate vehicle.json and analysis.md.',
    '  validate-source  Validate and summarize a Sprocket blueprint.',
    '  audit-library    Audit every vehicle blueprint before automatic conversion.',
    '  detect-paths     Detect Steam libraries, Sprocket, Factions and Gates of Hell.',
    '  clear-cache      Remove only converter-managed GoH-index and Sprocket-asset caches.',
    '  plan-rigs        Build the independent turret/gun hierarchy required by the native rig.',
    '  convert          Run the complete native conversion pipeline in staging.',
    '  validate-conversion  Validate visual, playable entity and conversion manifest.',
    '  install-mod      Explicitly install a validated native conversion into GoH/mods.',
    '  uninstall-mod    Safely move a converter-managed installed mod into backup storage.',
    '  restore-mod      Restore the latest converter-managed backup transactionally.',
    '  index-goh        Index installed GoH gun and shell definitions.',
    '  match-gun        Compare Sprocket guns with installed GoH references.',
    '  export-gltf      Export plate structures and pivot hierarchy as glTF 2.0.',
    '  calibrate-scale  Measure the Sprocket crewman / GoH soldier scale ratio.',
    '  generate-mesh-spike  Add a minimal direct-EPLY test entity to a managed proxy mod.',
    '  validate-mesh-spike  Validate the generated EPLY test entity.',
    '  generate-vehicle-visual  Generate a static native-GEM visual from Sprocket geometry.',
    '  validate-vehicle-visual  Validate the static Sprocket visual entity.',
    '  generate-playable  Link the native rig to a minimal playable GoH tank definition.',
    '  validate-playable  Validate the native playable bridge and its runtime prerequisites.',
    '  generate-proxy   Generate a non-installed GoH proxy mod in staging.',
    '  validate-proxy   Run static validation on a generated proxy mod.',
    '  install-proxy    Explicitly copy a validated proxy into GoH/mods.',
    ''
  ].join('\n'));
}

function parseArguments(argv) {
  const positional = [];
  const options = {};
  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index];
    if (argument === '--output') {
      if (index + 1 >= argv.length) throw new Error('--output requires a directory.');
      options.output = argv[index + 1];
      index += 1;
    } else if (argument === '--goh') {
      if (index + 1 >= argv.length) throw new Error('--goh requires the Gates of Hell install path.');
      options.goh = argv[index + 1];
      index += 1;
    } else if (argument === '--sprocket') {
      if (index + 1 >= argv.length) throw new Error('--sprocket requires the Sprocket install path.');
      options.sprocket = argv[index + 1];
      index += 1;
    } else if (argument === '--log') {
      if (index + 1 >= argv.length) throw new Error('--log requires a file path.');
      options.log = argv[index + 1];
      index += 1;
    } else if (argument === '--cancel-file') {
      if (index + 1 >= argv.length) throw new Error('--cancel-file requires a file path.');
      options.cancelFile = argv[index + 1];
      index += 1;
    } else if (argument === '--loadout') {
      if (index + 1 >= argv.length) throw new Error('--loadout requires a JSON file path.');
      options.loadout = argv[index + 1];
      index += 1;
    } else if (argument === '--vehicle-type') {
      if (index + 1 >= argv.length) throw new Error('--vehicle-type requires a Gates of Hell vehicle type.');
      options.vehicleType = argv[index + 1];
      index += 1;
    } else if (argument === '--vehicle-folder') {
      if (index + 1 >= argv.length) throw new Error('--vehicle-folder requires a relative folder under resource/entity/-vehicle.');
      options.vehicleFolder = argv[index + 1];
      index += 1;
    } else if (argument === '--mod-name') {
      if (index + 1 >= argv.length) throw new Error('--mod-name requires an installed converter-managed mod folder name.');
      if (!options.modNames) options.modNames = [];
      options.modNames.push(argv[index + 1]);
      index += 1;
    } else if (argument === '--limit') {
      if (index + 1 >= argv.length) throw new Error('--limit requires a number.');
      const limit = Number(argv[index + 1]);
      if (!Number.isInteger(limit) || limit < 1 || limit > 20) {
        throw new Error('--limit must be an integer between 1 and 20.');
      }
      options.limit = limit;
      index += 1;
    } else if (argument === '--hull-height') {
      if (index + 1 >= argv.length) throw new Error('--hull-height requires a value in metres.');
      const hullHeight = Number(argv[index + 1]);
      if (!Number.isFinite(hullHeight) || hullHeight < 0.5 || hullHeight > 10) {
        throw new Error('--hull-height must be between 0.5 and 10 metres.');
      }
      options.hullHeight = hullHeight;
      index += 1;
    } else if (argument === '--scale') {
      if (index + 1 >= argv.length) throw new Error('--scale requires a GEM scale factor.');
      const scale = Number(argv[index + 1]);
      if (!Number.isFinite(scale) || scale < 5 || scale > 100) {
        throw new Error('--scale must be between 5 and 100.');
      }
      options.scale = scale;
      index += 1;
    } else if (argument === '--vanilla-running-gear') {
      if (index + 1 >= argv.length) throw new Error('--vanilla-running-gear requires a profile name.');
      options.vanillaRunningGear = argv[index + 1];
      index += 1;
    } else if (argument === '--json') {
      options.json = true;
    } else if (argument === '--experimental-procedural-parts') {
      options.experimentalProceduralParts = true;
    } else if (argument === '--sprocket-running-gear') {
      options.sprocketRunningGear = true;
    } else if (argument === '--running-gear-comparison-report') {
      options.runningGearComparisonReport = true;
    } else if (argument === '--merge-local-mod') {
      options.mergeLocalMod = true;
    } else if (argument === '--dry-run') {
      options.dryRun = true;
    } else if (argument === '--progress-json') {
      options.progressJson = true;
    } else if (argument === '--help' || argument === '-h') {
      options.help = true;
    } else if (argument.startsWith('--')) {
      throw new Error(`Unknown option: ${argument}`);
    } else {
      positional.push(argument);
    }
  }
  return { positional, options };
}

function slugify(value) {
  const normalized = String(value)
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .toLowerCase();
  return normalized || 'vehicle';
}

function inspect(source, options) {
  const ir = analyzeBlueprint(source);
  const outputDirectory = path.resolve(options.output || path.join('out', slugify(ir.identity.name)));
  fs.mkdirSync(outputDirectory, { recursive: true });
  const jsonPath = path.join(outputDirectory, 'vehicle.json');
  const markdownPath = path.join(outputDirectory, 'analysis.md');
  fs.writeFileSync(jsonPath, serializeVehicleIR(ir), 'utf8');
  fs.writeFileSync(markdownPath, renderMarkdownReport(ir), 'utf8');

  const summary = summarizeDiagnostics(ir.diagnostics);
  process.stdout.write([
    `Véhicule : ${ir.identity.name}`,
    `Classe estimée : ${ir.classification.type}`,
    `Confiance : ${(ir.confidence.overall * 100).toFixed(1)} %`,
    `Diagnostics : ${summary.error} erreur(s), ${summary.warning} avertissement(s), ${summary.info} information(s)`,
    `JSON : ${jsonPath}`,
    `Rapport : ${markdownPath}`,
    ''
  ].join('\n'));
  if (summary.error > 0) process.exitCode = 2;
  return ir;
}

function validateSource(source, options) {
  const ir = analyzeBlueprint(source);
  const summary = summarizeDiagnostics(ir.diagnostics);
  if (options.json) {
    process.stdout.write(`${JSON.stringify({
      source: ir.source,
      summary,
      diagnostics: ir.diagnostics
    }, null, 2)}\n`);
  } else {
    process.stdout.write(`${ir.identity.name}: ${summary.error} erreur(s), ${summary.warning} avertissement(s), ${summary.info} information(s)\n`);
    for (const item of ir.diagnostics) {
      process.stdout.write(`[${item.severity.toUpperCase()}] ${item.code}: ${item.message}\n`);
    }
  }
  if (summary.error > 0) process.exitCode = 2;
  return ir;
}

function auditLibraryCommand(root, options) {
  const reference = options.goh
    ? loadOrBuildReferenceIndex(options.goh, path.resolve(path.join('out', 'cache', 'goh-reference-index.json'))).index
    : null;
  const report = auditLibrary(root, reference);
  const outputDirectory = path.resolve(options.output || path.join('out', 'library-audit'));
  fs.mkdirSync(outputDirectory, { recursive: true });
  const jsonPath = path.join(outputDirectory, 'audit.json');
  const markdownPath = path.join(outputDirectory, 'audit.md');
  fs.writeFileSync(jsonPath, `${JSON.stringify(report, null, 2)}\n`, 'utf8');
  fs.writeFileSync(markdownPath, markdownAudit(report), 'utf8');
  process.stdout.write([
    `Véhicules audités : ${report.statistics.vehicleCount}`,
    `Prêts : ${report.statistics.byStatus.ready}`,
    `Partiels : ${report.statistics.byStatus.partial}`,
    `Bloqués : ${report.statistics.byStatus.blocked}`,
    `JSON : ${jsonPath}`,
    `Rapport : ${markdownPath}`,
    ''
  ].join('\n'));
  return report;
}

function detectPathsCommand(options) {
  const result = discoverGamePaths();
  if (options.output) {
    const output = path.resolve(options.output);
    fs.mkdirSync(path.dirname(output), { recursive: true });
    fs.writeFileSync(output, `${JSON.stringify(result, null, 2)}\n`, 'utf8');
  }
  process.stdout.write([
    `Sprocket : ${result.sprocket || 'non detecte'}`,
    `Factions : ${result.factions || 'non detecte'}`,
    `Gates of Hell : ${result.goh || 'non detecte'}`,
    `Detection : ${result.complete ? 'complete' : `incomplete (${result.missing.join(', ')})`}`,
    options.output ? `Configuration : ${path.resolve(options.output)}` : '',
    ''
  ].filter(Boolean).join('\n'));
  if (!result.complete) process.exitCode = 2;
  return result;
}

function clearCacheCommand(options) {
  const result = clearManagedCache(options.output || path.join('out', 'cache'), { dryRun: options.dryRun });
  process.stdout.write([
    `${result.dryRun ? 'Simulation du nettoyage' : 'Cache gere nettoye'}.`,
    `Racine : ${result.root}`,
    ...result.removed.map((entry) => `${result.dryRun ? 'A supprimer' : 'Supprime'} : ${entry}`),
    result.removed.length ? '' : 'Aucun cache gere present.',
    ''
  ].filter(Boolean).join('\n'));
  return result;
}

function planRigsCommand(source, options) {
  const ir = analyzeBlueprint(source);
  const plan = resolveWeaponRigPlan(ir, options.scale || 20);
  const outputDirectory = path.resolve(options.output || path.join('out', slugify(ir.identity.name)));
  const outputPath = path.join(outputDirectory, 'rig-plan.json');
  fs.mkdirSync(outputDirectory, { recursive: true });
  fs.writeFileSync(outputPath, `${JSON.stringify(plan, null, 2)}\n`, 'utf8');
  process.stdout.write([
    `Vehicule : ${ir.identity.name}`,
    `Profil : ${plan.profile}`,
    `Tourelles : ${plan.turretCount}`,
    `Canons en tourelle : ${plan.turretGunCount}`,
    `Canons fixes : ${plan.fixedGunCount}`,
    `Plan : ${outputPath}`,
    ''
  ].join('\n'));
  return plan;
}

function convertCommand(source, options) {
  requireGohOption(options, 'convert');
  if (!options.sprocket) {
    const error = new Error('convert requires --sprocket <sprocket-install>.');
    error.code = 'SPROCKET_INSTALL_REQUIRED';
    throw error;
  }
  const logPath = path.resolve(options.log || path.join(
    'out', 'logs', `conversion-${new Date().toISOString().replace(/[:.]/g, '-')}.jsonl`
  ));
  let loadoutOverrides = null;
  if (options.loadout) {
    const loadoutPath = path.resolve(options.loadout);
    loadoutOverrides = JSON.parse(fs.readFileSync(loadoutPath, 'utf8'));
  }
  const result = convertVehicle(source, {
    gohInstall: options.goh,
    sprocketInstall: options.sprocket,
    modRoot: options.output,
    scale: options.scale,
    targetHullHeightM: options.hullHeight,
    vehicleType: options.vehicleType,
    vehicleFolder: options.vehicleFolder,
    mergeLocalMod: options.mergeLocalMod,
    runningGearComparisonReport: options.runningGearComparisonReport,
    loadoutOverrides,
    operation: {
      logPath,
      cancelFile: options.cancelFile,
      onProgress: options.progressJson
        ? (event) => process.stdout.write(`${JSON.stringify(event)}\n`)
        : null
    }
  });
  process.stdout.write([
    `Conversion : ${result.manifest.status}`,
    `Vehicule : ${result.manifest.vehicle.name}`,
    `Entite visuelle : ${result.manifest.output.visualEntityId}`,
    `Entite jouable : ${result.manifest.output.playableEntityId}`,
    `Textures runtime : ${result.manifest.appearance.runtimeTextures ? 'oui' : 'non'}`,
    `Emblemes : ${result.manifest.appearance.decalCount}`,
    `Emblemes ignores : ${result.manifest.appearance.skippedDecalCount || 0}`,
    `Mod : ${result.paths.root}`,
    `Rapport : ${result.paths.reportPath}`,
    `Journal : ${logPath}`,
    ''
  ].join('\n'));
  return result;
}

function validateConversionCommand(modRoot) {
  const result = validateConvertedMod(modRoot);
  process.stdout.write([
    `Validation conversion : ${result.valid ? 'valide' : 'invalide'}`,
    ...result.errors.map((message) => `ERREUR : ${message}`),
    ...result.warnings.map((message) => `AVERTISSEMENT : ${message}`),
    ''
  ].join('\n'));
  if (!result.valid) process.exitCode = 2;
  return result;
}

function refreshInstalledVisualsCommand(options) {
  requireGohOption(options, 'refresh-installed-visuals');
  if (!options.sprocket || !options.output) {
    throw new Error('refresh-installed-visuals requires --sprocket and --output.');
  }
  const results = refreshInstalledVisuals({
    gohInstall: options.goh,
    sprocketInstall: options.sprocket,
    stagingRoot: options.output,
    modNames: options.modNames,
    dryRun: options.dryRun
  });
  process.stdout.write([
    `${options.dryRun ? 'Simulation' : 'Rafraichissement visuel'} : ${results.length} vehicule(s)`,
    ...results.flatMap((result) => [
      `- ${result.mod}: ${result.entityId} (${result.valid ? 'valide' : 'invalide'})`,
      `  copies jouables: ${(result.playableTargets || []).length} dossier(s), fichiers remplaces: ${result.gameplayFilesModified}`,
      `  blindage spare: ${result.playableExtensionRefresh && result.playableExtensionRefresh.externalSpareArmorCount || 0}`
    ]),
    ''
  ].join('\n'));
  return results;
}

function installModCommand(modRoot, options) {
  requireGohOption(options, 'install-mod');
  const result = installConvertedMod(modRoot, options.goh, { dryRun: options.dryRun });
  process.stdout.write([
    `${result.dryRun ? 'Simulation' : 'Installation'} de la conversion validee.`,
    `Source : ${result.source}`,
    `Cible : ${result.target}`,
    result.backup ? `Sauvegarde : ${result.backup}` : 'Sauvegarde : aucune version precedente',
    ''
  ].join('\n'));
  return result;
}

function uninstallModCommand(modName, options) {
  requireGohOption(options, 'uninstall-mod');
  const result = uninstallConvertedMod(modName, options.goh, { dryRun: options.dryRun });
  process.stdout.write([
    `${result.dryRun ? 'Simulation de desinstallation' : 'Desinstallation securisee'}.`,
    `Cible : ${result.target}`,
    `Sauvegarde : ${result.backup}`,
    ''
  ].join('\n'));
  return result;
}

function restoreModCommand(modName, options) {
  requireGohOption(options, 'restore-mod');
  const result = restoreLatestConvertedMod(modName, options.goh, { dryRun: options.dryRun });
  process.stdout.write([
    `${result.dryRun ? 'Simulation de restauration' : 'Restauration transactionnelle'}.`,
    `Source : ${result.source}`,
    `Cible : ${result.target}`,
    result.backup ? `Version remplacee sauvegardee : ${result.backup}` : 'Aucune version installee remplacee.',
    ''
  ].join('\n'));
  return result;
}

function indexGoh(gohInstall, options) {
  const indexPath = path.resolve(options.output || path.join('out', 'cache', 'goh-reference-index.json'));
  const result = loadOrBuildReferenceIndex(gohInstall, indexPath);
  process.stdout.write([
    `Index GoH : ${result.index.statistics.gunCount} canon(s), ${result.index.statistics.shellCount} obus.`,
    `Échecs de parsing : ${result.index.statistics.parseFailureCount}`,
    `Cache : ${result.cacheHit ? 'réutilisé' : 'reconstruit'}`,
    `Fichier : ${result.cachePath}`,
    ''
  ].join('\n'));
  if (result.index.statistics.parseFailureCount > 0) process.exitCode = 2;
  return result;
}

function matchGunCommand(source, options) {
  if (!options.goh) {
    const error = new Error('match-gun requires --goh <goh-install>.');
    error.code = 'GOH_INSTALL_REQUIRED';
    throw error;
  }
  const ir = analyzeBlueprint(source);
  const outputDirectory = path.resolve(options.output || path.join('out', slugify(ir.identity.name)));
  const cachePath = path.resolve(path.join('out', 'cache', 'goh-reference-index.json'));
  const reference = loadOrBuildReferenceIndex(options.goh, cachePath);
  const report = matchVehicleGuns(ir, reference.index, options.limit || 5);
  fs.mkdirSync(outputDirectory, { recursive: true });
  const jsonPath = path.join(outputDirectory, 'gun-matches.json');
  const markdownPath = path.join(outputDirectory, 'gun-matches.md');
  fs.writeFileSync(jsonPath, `${JSON.stringify(report, null, 2)}\n`, 'utf8');
  fs.writeFileSync(markdownPath, renderGunMatchReport(report), 'utf8');

  process.stdout.write(`Véhicule : ${ir.identity.name}\n`);
  for (const weapon of report.weapons) {
    const best = weapon.matches[0];
    process.stdout.write(best
      ? `${weapon.weapon.name} -> ${best.gunId} (${(best.score * 100).toFixed(1)} %)\n`
      : `${weapon.weapon.name} -> aucune référence\n`);
  }
  process.stdout.write(`Index : ${reference.cacheHit ? 'cache réutilisé' : 'cache reconstruit'}\n`);
  process.stdout.write(`JSON : ${jsonPath}\nRapport : ${markdownPath}\n`);
  return report;
}

function exportGltfCommand(source, options) {
  const ir = analyzeBlueprint(source);
  const outputDirectory = path.resolve(options.output || path.join('out', slugify(ir.identity.name), 'geometry'));
  const outputPath = path.join(outputDirectory, `${slugify(ir.identity.name)}.gltf`);
  const result = writeGltf(ir, outputPath);
  const validation = result.report.validation;
  process.stdout.write([
    `Véhicule : ${ir.identity.name}`,
    `glTF : ${result.outputPath}`,
    `Rapport : ${result.reportPath}`,
    `Géométrie : ${validation.statistics.vertexCount} sommets, ${validation.statistics.triangleCount} triangles`,
    `Validation : ${validation.valid ? 'valide' : 'invalide'}`,
    ...validation.warnings.map((message) => `AVERTISSEMENT : ${message}`),
    ''
  ].join('\n'));
  if (!validation.valid) process.exitCode = 2;
  return result;
}

function calibrateScaleCommand(sprocketInstall, options) {
  requireGohOption(options, 'calibrate-scale');
  const result = calibrateHumanScale(sprocketInstall, options.goh);
  process.stdout.write([
    `Crewman Sprocket : ${result.sprocket.mesh}, ${result.sprocket.height.toFixed(6)} unite(s)`,
    `Soldat GoH : ${result.goh.height.toFixed(6)} unite(s)`,
    `Rapport brut : ${result.rawScale.toFixed(6)}`,
    `Echelle GEM appliquee : ${result.appliedScale}`,
    `Ecart d'arrondi : ${result.differenceFromAppliedPercent.toFixed(4)} %`,
    ''
  ].join('\n'));
  return result;
}

function generateMeshSpikeCommand(modRoot) {
  const result = generateMeshSpike(modRoot);
  process.stdout.write([
    `Spike EPLY : ${result.paths.entityDirectory}`,
    `Entité : ${result.entityId}`,
    `Géométrie : ${result.mesh.vertexCount} sommets, ${result.mesh.triangleCount} triangles`,
    `Bounds GEM : ${result.mesh.bounds.min.join(', ')} -> ${result.mesh.bounds.max.join(', ')}`,
    `Validation : ${result.valid ? 'valide' : 'invalide'}`,
    ...result.errors.map((message) => `ERREUR : ${message}`),
    ''
  ].join('\n'));
  if (!result.valid) process.exitCode = 2;
  return result;
}

function validateMeshSpikeCommand(modRoot) {
  const result = validateMeshSpike(modRoot);
  process.stdout.write([
    `Entité : ${result.entityId}`,
    `Validation EPLY : ${result.valid ? 'valide' : 'invalide'}`,
    ...result.errors.map((message) => `ERREUR : ${message}`),
    ''
  ].join('\n'));
  if (!result.valid) process.exitCode = 2;
  return result;
}

function generateVehicleVisualCommand(source, options) {
  const ir = analyzeBlueprint(source);
  const modRoot = path.resolve(options.output || path.join('out', 'mods', 'sprocket_to_goh'));
  const result = generateVehicleVisual(ir, modRoot, {
    targetHullHeightM: options.hullHeight,
    scale: options.scale,
    includeProceduralParts: options.experimentalProceduralParts,
    includeSprocketRunningGear: options.sprocketRunningGear,
    sprocketInstall: options.sprocket,
    vanillaRunningGearProfile: options.vanillaRunningGear,
    runningGearComparisonReport: options.runningGearComparisonReport,
    gohInstall: options.goh
  });
  process.stdout.write([
    `Visuel GEM : ${result.paths.entityDirectory}`,
    `Entité : ${result.entityId}`,
    `Géométrie : ${result.geometry.vertexCount} sommets, ${result.geometry.triangleCount} triangles`,
    `Structures : ${result.geometry.structureCount}/${result.geometry.sourceStructureCount}`,
    `Echelle GEM : ${result.geometry.scale.toFixed(6)}`,
    `Hauteur de caisse : ${result.geometry.resultingHullHeightM.toFixed(3)} m`,
    `Faces ignorées : ${result.geometry.skippedFaces}`,
    `Bounds GEM : ${result.geometry.bounds.min.join(', ')} -> ${result.geometry.bounds.max.join(', ')}`,
    `Validation : ${result.valid ? 'valide' : 'invalide'}`,
    ...result.errors.map((message) => `ERREUR : ${message}`),
    ''
  ].join('\n'));
  if (!result.valid) process.exitCode = 2;
  return result;
}

function validateVehicleVisualCommand(modRoot) {
  const result = validateVehicleVisual(modRoot);
  process.stdout.write([
    `Entité : ${result.entityId || 'inconnue'}`,
    `Validation visuelle : ${result.valid ? 'valide' : 'invalide'}`,
    ...result.errors.map((message) => `ERREUR : ${message}`),
    ''
  ].join('\n'));
  if (!result.valid) process.exitCode = 2;
  return result;
}

function generatePlayableCommand(source, options) {
  const ir = analyzeBlueprint(source);
  const modRoot = path.resolve(options.output || path.join('out', 'mods', 'sprocket_to_goh'));
  const referenceIndex = options.goh
    ? loadOrBuildReferenceIndex(options.goh, path.resolve(path.join('out', 'cache', 'goh-reference-index.json'))).index
    : null;
  const result = generatePlayableVehicle(ir, modRoot, {
    gohInstall: options.goh,
    referenceIndex,
    vehicleType: options.vehicleType,
    vehicleFolder: options.vehicleFolder
  });
  process.stdout.write([
    `Entité jouable : ${result.manifest.entityId}`,
    `Modèle natif : ${result.manifest.visual.entityId}`,
    `Canon GoH : ${result.manifest.weapon.gunId}`,
    `Équipage : ${result.manifest.crew.count}`,
    `Validation : ${result.valid ? 'valide' : 'invalide'}`,
    ...result.errors.map((message) => `ERREUR : ${message}`),
    ...result.warnings.map((message) => `AVERTISSEMENT : ${message}`),
    ''
  ].join('\n'));
  if (!result.valid) process.exitCode = 2;
  return result;
}

function validatePlayableCommand(modRoot) {
  const result = validatePlayableVehicle(modRoot);
  process.stdout.write([
    `Entité jouable : ${result.manifest ? result.manifest.entityId : 'inconnue'}`,
    `Validation jouable : ${result.valid ? 'valide' : 'invalide'}`,
    ...result.errors.map((message) => `ERREUR : ${message}`),
    ...result.warnings.map((message) => `AVERTISSEMENT : ${message}`),
    ''
  ].join('\n'));
  if (!result.valid) process.exitCode = 2;
  return result;
}

function requireGohOption(options, command) {
  if (!options.goh) {
    const error = new Error(`${command} requires --goh <goh-install>.`);
    error.code = 'GOH_INSTALL_REQUIRED';
    throw error;
  }
}

function generateProxyCommand(source, options) {
  requireGohOption(options, 'generate-proxy');
  const ir = analyzeBlueprint(source);
  const cachePath = path.resolve(path.join('out', 'cache', 'goh-reference-index.json'));
  const reference = loadOrBuildReferenceIndex(options.goh, cachePath);
  const matches = matchVehicleGuns(ir, reference.index, options.limit || 5);
  const modRoot = path.resolve(options.output || path.join('out', 'mods', 'sprocket_to_goh'));
  const result = generateProxyMod(ir, matches, reference.index, options.goh, modRoot);
  process.stdout.write([
    `Mod proxy : ${result.modRoot}`,
    `Entité : ${result.manifest.entityId}`,
    `Profil : ${result.manifest.proxy.profileId}`,
    `Canon : ${result.manifest.proxy.matchedGunId}`,
    `Validation statique : ${result.validation.valid ? 'valide' : 'invalide'}`,
    ...result.validation.errors.map((message) => `ERREUR : ${message}`),
    ...result.validation.warnings.map((message) => `AVERTISSEMENT : ${message}`),
    ''
  ].join('\n'));
  if (!result.validation.valid) process.exitCode = 2;
  return result;
}

function validateProxyCommand(modRoot, options) {
  requireGohOption(options, 'validate-proxy');
  const cachePath = path.resolve(path.join('out', 'cache', 'goh-reference-index.json'));
  const reference = loadOrBuildReferenceIndex(options.goh, cachePath);
  const validation = validateProxyModDirectory(modRoot, options.goh, reference.index);
  process.stdout.write([
    `Validation statique : ${validation.valid ? 'valide' : 'invalide'}`,
    ...validation.errors.map((message) => `ERREUR : ${message}`),
    ...validation.warnings.map((message) => `AVERTISSEMENT : ${message}`),
    ''
  ].join('\n'));
  if (!validation.valid) process.exitCode = 2;
  return validation;
}

function installProxyCommand(modRoot, options) {
  requireGohOption(options, 'install-proxy');
  const cachePath = path.resolve(path.join('out', 'cache', 'goh-reference-index.json'));
  const reference = loadOrBuildReferenceIndex(options.goh, cachePath);
  const result = installProxyMod(modRoot, options.goh, reference.index, { dryRun: options.dryRun });
  process.stdout.write([
    `${result.dryRun ? 'Simulation' : 'Installation'} du proxy validée.`,
    `Source : ${result.source}`,
    `Cible : ${result.target}`,
    ''
  ].join('\n'));
  return result;
}

function main(argv = process.argv.slice(2)) {
  let parsed;
  try {
    parsed = parseArguments(argv);
  } catch (error) {
    process.stderr.write(`Erreur : ${error.message}\n`);
    printUsage();
    process.exitCode = 1;
    return;
  }

  const [command, source, ...extra] = parsed.positional;
  if (parsed.options.help || !command) {
    printUsage();
    return;
  }
  const sourceOptional = command === 'detect-paths' || command === 'clear-cache' ||
    command === 'refresh-installed-visuals';
  if ((!sourceOptional && !source) || (sourceOptional && source) || extra.length > 0) {
    process.stderr.write('Erreur : un seul fichier blueprint est requis.\n');
    printUsage();
    process.exitCode = 1;
    return;
  }

  try {
    if (command === 'inspect') inspect(source, parsed.options);
    else if (command === 'detect-paths') detectPathsCommand(parsed.options);
    else if (command === 'clear-cache') clearCacheCommand(parsed.options);
    else if (command === 'validate-source') validateSource(source, parsed.options);
    else if (command === 'audit-library') auditLibraryCommand(source, parsed.options);
    else if (command === 'plan-rigs') planRigsCommand(source, parsed.options);
    else if (command === 'convert') convertCommand(source, parsed.options);
    else if (command === 'refresh-installed-visuals') refreshInstalledVisualsCommand(parsed.options);
    else if (command === 'validate-conversion') validateConversionCommand(source);
    else if (command === 'install-mod') installModCommand(source, parsed.options);
    else if (command === 'uninstall-mod') uninstallModCommand(source, parsed.options);
    else if (command === 'restore-mod') restoreModCommand(source, parsed.options);
    else if (command === 'index-goh') indexGoh(source, parsed.options);
    else if (command === 'match-gun') matchGunCommand(source, parsed.options);
    else if (command === 'export-gltf') exportGltfCommand(source, parsed.options);
    else if (command === 'calibrate-scale') calibrateScaleCommand(source, parsed.options);
    else if (command === 'generate-mesh-spike') generateMeshSpikeCommand(source);
    else if (command === 'validate-mesh-spike') validateMeshSpikeCommand(source);
    else if (command === 'generate-vehicle-visual') generateVehicleVisualCommand(source, parsed.options);
    else if (command === 'validate-vehicle-visual') validateVehicleVisualCommand(source);
    else if (command === 'generate-playable') generatePlayableCommand(source, parsed.options);
    else if (command === 'validate-playable') validatePlayableCommand(source);
    else if (command === 'generate-proxy') generateProxyCommand(source, parsed.options);
    else if (command === 'validate-proxy') validateProxyCommand(source, parsed.options);
    else if (command === 'install-proxy') installProxyCommand(source, parsed.options);
    else {
      process.stderr.write(`Erreur : commande inconnue ${command}.\n`);
      printUsage();
      process.exitCode = 1;
    }
  } catch (error) {
    process.stderr.write(`Erreur ${error.code || 'UNEXPECTED'} : ${error.message}\n`);
    if (process.env.S2G_DEBUG) process.stderr.write(`${error.stack}\n`);
    process.exitCode = 1;
  }
}

if (require.main === module) main();

module.exports = {
  inspect,
  validateSource,
  auditLibraryCommand,
  detectPathsCommand,
  clearCacheCommand,
  planRigsCommand,
  convertCommand,
  refreshInstalledVisualsCommand,
  validateConversionCommand,
  installModCommand,
  uninstallModCommand,
  restoreModCommand,
  indexGoh,
  matchGunCommand,
  exportGltfCommand,
  calibrateScaleCommand,
  generateMeshSpikeCommand,
  validateMeshSpikeCommand,
  generateVehicleVisualCommand,
  validateVehicleVisualCommand,
  generatePlayableCommand,
  validatePlayableCommand,
  generateProxyCommand,
  validateProxyCommand,
  installProxyCommand,
  main,
  parseArguments,
  slugify
};
