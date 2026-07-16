'use strict';

const fs = require('fs');
const path = require('path');
const { installedManagedConversions } = require('../src/s2g/conversion-pipeline');

function usage() {
  process.stderr.write(
    'Usage: node tools/restore-installed-internal-views.js <goh-install> <staging-root> <mod-name...>\n'
  );
  process.exit(2);
}

function resourcePathFromVfs(modRoot, vfs) {
  const clean = String(vfs || '').replace(/^\/+/, '').replace(/\\/g, '/');
  if (!clean.startsWith('entity/')) {
    throw new Error(`Unsupported visual VFS path: ${vfs}`);
  }
  return path.join(modRoot, 'resource', ...clean.split('/'));
}

function visualDirectoryFromInstalled(installed) {
  const playable = installed.playable || {};
  const visual = playable.visual || {};
  if (!visual.modelVfs || !playable.paths || !playable.paths.entityDirectoryVfs) {
    throw new Error(`Installed playable lacks visual paths: ${installed.name}`);
  }
  return resourcePathFromVfs(installed.root, playable.paths.entityDirectoryVfs);
}

function stageVisualDirectory(stagingRoot, modName) {
  const visualManifestPath = path.join(stagingRoot, `${modName}_visual_refresh`, 's2g-vehicle-visual.json');
  if (!fs.existsSync(visualManifestPath)) {
    throw new Error(`Missing staged visual manifest: ${visualManifestPath}`);
  }
  const manifest = JSON.parse(fs.readFileSync(visualManifestPath, 'utf8'));
  if (!manifest.entityId) throw new Error(`Staged visual manifest lacks entityId: ${visualManifestPath}`);
  const directory = path.join(
    stagingRoot,
    `${modName}_visual_refresh`,
    'resource',
    'entity',
    '-vehicle',
    's2g',
    'development',
    manifest.entityId
  );
  if (!fs.existsSync(directory)) throw new Error(`Missing staged visual directory: ${directory}`);
  return { directory, entityId: manifest.entityId };
}

function insertBodyInternalView(modelSource) {
  if (modelSource.includes('{VolumeView "s2g_internal_body.ply"}')) return { source: modelSource, changed: false };
  const accessoriesPattern = /((?:\s*\{VolumeView "s2g_accessories_body[^"]*\.ply"\}\r?\n)+)(\s*\{bone ")/;
  if (accessoriesPattern.test(modelSource)) {
    return {
      source: modelSource.replace(accessoriesPattern, `$1      {VolumeView "s2g_internal_body.ply"}\n$2`),
      changed: true
    };
  }
  const bodyPattern = /(\s*\{VolumeView "body\.ply"\}\r?\n)(\s*\{bone ")/;
  if (bodyPattern.test(modelSource)) {
    return {
      source: modelSource.replace(bodyPattern, `$1      {VolumeView "s2g_internal_body.ply"}\n$2`),
      changed: true
    };
  }
  return { source: modelSource, changed: false };
}

function insertGunInternalView(modelSource) {
  if (modelSource.includes('{VolumeView "s2g_internal_gun.ply"}')) return { source: modelSource, changed: false };
  const gunMountPattern = /(\s*\{VolumeView "gun_mount\.ply"\}\r?\n)(\s*\{bone "gun")/;
  if (!gunMountPattern.test(modelSource)) return { source: modelSource, changed: false };
  return {
    source: modelSource.replace(gunMountPattern, `$1        {VolumeView "s2g_internal_gun.ply"}\n$2`),
    changed: true
  };
}

function restoreInternalViews(gohInstall, stagingRoot, modNames) {
  const installed = installedManagedConversions(path.resolve(gohInstall));
  const installedByName = new Map(installed.map((entry) => [entry.name, entry]));
  const results = [];
  for (const modName of modNames) {
    const entry = installedByName.get(modName);
    if (!entry) throw new Error(`Managed installed mod not found: ${modName}`);
    const targetDirectory = visualDirectoryFromInstalled(entry);
    const modelFileName = entry.playable.visual.modelVfs;
    const targetModel = path.join(targetDirectory, modelFileName);
    if (!fs.existsSync(targetModel)) throw new Error(`Missing installed visual model: ${targetModel}`);
    const stage = stageVisualDirectory(path.resolve(stagingRoot), modName);
    const copied = [];
    for (const fileName of fs.readdirSync(stage.directory).filter((name) => /^s2g_internal_.*\.ply$/i.test(name))) {
      const source = path.join(stage.directory, fileName);
      const target = path.join(targetDirectory, fileName);
      fs.copyFileSync(source, target);
      copied.push(fileName);
    }
    let source = fs.readFileSync(targetModel, 'utf8');
    let body = insertBodyInternalView(source);
    source = body.source;
    let gun = insertGunInternalView(source);
    source = gun.source;
    const changed = body.changed || gun.changed;
    if (changed) fs.writeFileSync(targetModel, source, 'utf8');
    results.push({
      mod: modName,
      targetModel,
      copied,
      bodyViewRestored: body.changed,
      gunViewRestored: gun.changed
    });
  }
  return results;
}

if (require.main === module) {
  const [, , gohInstall, stagingRoot, ...modNames] = process.argv;
  if (!gohInstall || !stagingRoot || !modNames.length) usage();
  const results = restoreInternalViews(gohInstall, stagingRoot, modNames);
  for (const result of results) {
    process.stdout.write(
      `${result.mod}: copied ${result.copied.length} internal mesh(es), ` +
      `body=${result.bodyViewRestored ? 'restored' : 'already/unchanged'}, ` +
      `gun=${result.gunViewRestored ? 'restored' : 'already/unchanged'}\n`
    );
  }
}

module.exports = { restoreInternalViews };
