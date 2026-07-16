'use strict';

const fs = require('fs');
const path = require('path');
const { analyzeBlueprint } = require('../src/s2g/sprocket');
const { installedManagedConversions } = require('../src/s2g/conversion-pipeline');
const { loadOrBuildReferenceIndex } = require('../src/s2g/goh/reference-index');
const { generatePlayableVehicle } = require('../src/s2g/goh/playable-vehicle');

function usage() {
  process.stderr.write('Usage: node tools/refresh-installed-playables.js <goh-install> [mod-name...]\n');
  process.exit(2);
}

function sameVehicleIdentity(ir, expectedName) {
  return String(ir.identity && ir.identity.name || '').trim() === String(expectedName || '').trim();
}

function loadInstalledIr(installed) {
  let source = path.resolve(installed.conversion.source.path);
  let ir = analyzeBlueprint(source);
  const expectedName = installed.conversion.vehicle && installed.conversion.vehicle.name;
  if (expectedName && !sameVehicleIdentity(ir, expectedName)) {
    const namedBlueprint = path.join(path.dirname(source), `${expectedName}.blueprint`);
    if (!fs.existsSync(namedBlueprint)) {
      throw new Error(
        `Installed source now contains ${ir.identity.name}, expected ${expectedName}, ` +
        `and no exact named blueprint exists beside it.`
      );
    }
    source = namedBlueprint;
    ir = analyzeBlueprint(source);
    if (!sameVehicleIdentity(ir, expectedName)) {
      throw new Error(`Named blueprint identity differs for ${installed.name}: ${ir.identity.name}.`);
    }
  }
  return { source, ir };
}

function refreshInstalledPlayables(gohInstall, modNames = []) {
  const absoluteGoh = path.resolve(gohInstall);
  const selectedNames = new Set(modNames.filter(Boolean));
  const selected = installedManagedConversions(absoluteGoh)
    .filter((entry) => !selectedNames.size || selectedNames.has(entry.name));
  if (selectedNames.size && selected.length !== selectedNames.size) {
    const found = new Set(selected.map((entry) => entry.name));
    const missing = [...selectedNames].filter((name) => !found.has(name));
    throw new Error(`Managed installed mod not found: ${missing.join(', ')}`);
  }
  const reference = selected.length
    ? loadOrBuildReferenceIndex(absoluteGoh, path.join('out', 'cache', 'goh-reference-index.json')).index
    : null;
  const results = [];
  for (const installed of selected) {
    const { source, ir } = loadInstalledIr(installed);
    const conversionOptions = installed.conversion.options || {};
    const validation = generatePlayableVehicle(ir, installed.root, {
      gohInstall: absoluteGoh,
      referenceIndex: reference,
      vehicleType: installed.playable && installed.playable.vehicle && installed.playable.vehicle.classification ||
        conversionOptions.vehicleType ||
        installed.conversion.vehicle && installed.conversion.vehicle.classification,
      vehicleFolder: installed.playable && installed.playable.paths && installed.playable.paths.vehicleFolder ||
        conversionOptions.vehicleFolder,
      loadoutOverrides: conversionOptions.loadout || null
    });
    const manifest = validation.manifest || {};
    const icon = manifest.unitIcon || {};
    results.push({
      mod: installed.name,
      vehicle: ir.identity.name,
      source,
      entityId: manifest.entityId,
      iconFound: Boolean(icon.found),
      iconSource: icon.source && icon.source.sourcePath || null,
      iconFiles: icon.generated && icon.generated.length || 0
    });
  }
  return results;
}

if (require.main === module) {
  const [, , gohInstall, ...modNames] = process.argv;
  if (!gohInstall) usage();
  const results = refreshInstalledPlayables(gohInstall, modNames);
  for (const result of results) {
    process.stdout.write(
      `${result.mod}: ${result.vehicle} -> ${result.iconFound ? `${result.iconFiles} icon files` : 'no Sprocket profile icon found'}\n`
    );
  }
}

module.exports = { refreshInstalledPlayables };
