'use strict';

const fs = require('fs');
const path = require('path');
const {
  convertVehicle,
  validateConvertedMod
} = require('../src/s2g/conversion-pipeline');

function usage() {
  process.stderr.write([
    'Usage:',
    '  node tools/reexport-installed-mods.js --sprocket <path> --goh <path> [mod-name...]',
    '',
    'Reexports every Gates of Hell local mod containing s2g-conversion-manifest.json.',
    'If one or more mod names are provided, only those managed mods are reexported.',
    'Crew visibility policy is intentionally hard-coded for this batch:',
    '  visible: av_five_gustave, four_seven_m',
    '  hidden: every other managed S2G mod',
    ''
  ].join('\n'));
}

function parseArguments(argv) {
  const options = { modNames: [] };
  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index];
    if (argument === '--sprocket') {
      options.sprocket = argv[++index];
    } else if (argument === '--goh') {
      options.goh = argv[++index];
    } else if (argument === '--help' || argument === '-h') {
      options.help = true;
    } else if (!argument.startsWith('-')) {
      options.modNames.push(argument);
    } else {
      throw new Error(`Unknown argument: ${argument}`);
    }
  }
  return options;
}

function isManagedMod(modRoot) {
  return fs.existsSync(path.join(modRoot, 's2g-conversion-manifest.json'));
}

function cloneJson(value) {
  if (!value || typeof value !== 'object') return null;
  return JSON.parse(JSON.stringify(value));
}

function conversionOptionsFromManifest(manifest, baseOptions) {
  const options = {
    gohInstall: baseOptions.goh,
    sprocketInstall: baseOptions.sprocket,
    modRoot: baseOptions.modRoot,
    mergeLocalMod: true,
    loadoutOverrides: baseOptions.loadoutOverrides
  };
  const saved = manifest.options || {};
  if (saved.scale !== null && saved.scale !== undefined && Number.isFinite(Number(saved.scale))) {
    options.scale = Number(saved.scale);
  }
  if (saved.targetHullHeightM !== null &&
      saved.targetHullHeightM !== undefined &&
      Number.isFinite(Number(saved.targetHullHeightM)) &&
      Number(saved.targetHullHeightM) > 0) {
    options.targetHullHeightM = Number(saved.targetHullHeightM);
  }
  if (saved.vehicleType) {
    options.vehicleType = saved.vehicleType;
  }
  if (saved.vehicleFolder) {
    options.vehicleFolder = saved.vehicleFolder;
  }
  return options;
}

function loadoutWithCrewPolicy(manifest, visible) {
  const loadout = cloneJson(manifest.options && manifest.options.loadout) || {};
  delete loadout.crew;
  delete loadout.crewVisibility;
  if (!visible) {
    loadout.crewVisibility = [
      'driver',
      'gunner',
      'charger',
      'commander',
      'gunner3',
      'charger2',
      'charger3'
    ].map((place) => ({ place, visible: false }));
  }
  return Object.keys(loadout).length ? loadout : null;
}

function main() {
  const options = parseArguments(process.argv.slice(2));
  if (options.help) {
    usage();
    return;
  }
  if (!options.sprocket || !options.goh) {
    usage();
    process.exitCode = 2;
    return;
  }
  const goh = path.resolve(options.goh);
  const sprocket = path.resolve(options.sprocket);
  const modsRoot = path.join(goh, 'mods');
  const visibleCrewMods = new Set(['av_five_gustave', 'four_seven_m']);
  const managedModNames = fs.readdirSync(modsRoot, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort((left, right) => left.localeCompare(right))
    .filter((name) => isManagedMod(path.join(modsRoot, name)));
  const requested = new Set(options.modNames || []);
  const missing = [...requested].filter((name) => !managedModNames.includes(name));
  if (missing.length) {
    throw new Error(`Managed installed mod not found: ${missing.join(', ')}`);
  }
  const modNames = requested.size
    ? managedModNames.filter((name) => requested.has(name))
    : managedModNames;

  const results = [];
  for (const modName of modNames) {
    const modRoot = path.join(modsRoot, modName);
    const manifestPath = path.join(modRoot, 's2g-conversion-manifest.json');
    const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
    const source = manifest.source && manifest.source.path;
    if (!source || !fs.existsSync(source)) {
      throw new Error(`Blueprint introuvable pour ${modName}: ${source || '<missing>'}`);
    }
    const crewVisible = visibleCrewMods.has(modName);
    const loadoutOverrides = loadoutWithCrewPolicy(manifest, crewVisible);
    const conversionOptions = conversionOptionsFromManifest(manifest, {
      goh,
      sprocket,
      modRoot,
      loadoutOverrides
    });
    process.stdout.write(`EXPORT ${modName} crew=${crewVisible ? 'visible' : 'hidden'}\n`);
    const converted = convertVehicle(source, conversionOptions);
    const validation = validateConvertedMod(modRoot);
    if (!validation.valid) {
      throw new Error(`Validation invalide pour ${modName}: ${validation.errors.join(' | ')}`);
    }
    results.push({
      modName,
      vehicle: converted.manifest.vehicle.name,
      crew: crewVisible ? 'visible' : 'hidden',
      playableEntityId: converted.manifest.output.playableEntityId,
      vehicleFolder: converted.manifest.output.playableVehicleFolder
    });
    process.stdout.write(`OK ${modName} -> ${converted.manifest.output.playableEntityId}\n`);
  }
  process.stdout.write(`SUMMARY ${JSON.stringify(results, null, 2)}\n`);
}

try {
  main();
} catch (error) {
  process.stderr.write(`${error.stack || error.message}\n`);
  process.exitCode = 1;
}
