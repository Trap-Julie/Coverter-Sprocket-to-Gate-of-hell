'use strict';

const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const { sprocketDataDirectory } = require('./part-registry');
const { loadCatalog, resolveMeshGuid } = require('./addressables-catalog');

function filesRecursive(directory, extension) {
  if (!fs.existsSync(directory)) return [];
  const result = [];
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    const fullPath = path.join(directory, entry.name);
    if (entry.isDirectory()) result.push(...filesRecursive(fullPath, extension));
    else if (entry.isFile() && entry.name.toLowerCase().endsWith(extension)) result.push(fullPath);
  }
  return result;
}

function defaultAssetStudioPath() {
  return path.resolve(__dirname, '..', '..', '..', 'tools', 'assetstudio', 'bin', 'AssetStudio.CLI.exe');
}

function chooseLod0Obj(directory) {
  const objects = filesRecursive(directory, '.obj');
  const lod0 = objects.filter((filePath) => /lod0/i.test(path.basename(filePath)));
  const candidates = lod0.length ? lod0 : objects.filter((filePath) => !/collider|shadow/i.test(path.basename(filePath)));
  if (!candidates.length) throw new Error(`AssetStudio exported no usable OBJ mesh in ${directory}`);
  return candidates.sort((left, right) => fs.statSync(right).size - fs.statSync(left).size)[0];
}

function extractAddressableTextures(sprocketInstall, assetGuid, cacheDirectory, options = {}) {
  const dataDirectory = sprocketDataDirectory(sprocketInstall);
  const catalogPath = path.join(dataDirectory, 'StreamingAssets', 'aa', 'catalog.json');
  const catalog = options.catalog || loadCatalog(catalogPath);
  const resolved = resolveMeshGuid(catalog, assetGuid);
  const bundlePath = path.join(
    dataDirectory,
    'StreamingAssets',
    'aa',
    'StandaloneWindows64',
    resolved.bundleName
  );
  if (!fs.existsSync(bundlePath)) throw new Error(`Sprocket Addressables bundle is missing: ${bundlePath}`);
  const outputDirectory = path.resolve(cacheDirectory, 'textures', String(assetGuid));
  let textures = filesRecursive(outputDirectory, '.png');
  if (!textures.length) {
    const executable = path.resolve(options.assetStudioPath || process.env.S2G_ASSETSTUDIO || defaultAssetStudioPath());
    if (!fs.existsSync(executable)) throw new Error(`AssetStudio CLI is required to extract Sprocket textures: ${executable}`);
    fs.mkdirSync(outputDirectory, { recursive: true });
    const result = spawnSync(executable, [
      bundlePath,
      outputDirectory,
      '--game', 'Normal',
      '--types', 'Texture2D',
      '--group_assets', 'None',
      '--image_format', 'Png'
    ], { encoding: 'utf8', windowsHide: true });
    if (result.status !== 0) {
      throw new Error(`AssetStudio failed for texture asset ${assetGuid}: ${(result.stderr || result.stdout || '').trim()}`);
    }
    textures = filesRecursive(outputDirectory, '.png');
  }
  if (!textures.length) throw new Error(`Sprocket material ${assetGuid} exported no Texture2D assets.`);
  return { ...resolved, assetGuid: String(assetGuid), bundlePath, outputDirectory, textures };
}

function extractAddressableMesh(sprocketInstall, meshGuid, cacheDirectory, options = {}) {
  const dataDirectory = sprocketDataDirectory(sprocketInstall);
  const catalogPath = path.join(dataDirectory, 'StreamingAssets', 'aa', 'catalog.json');
  const catalog = options.catalog || loadCatalog(catalogPath);
  const resolved = resolveMeshGuid(catalog, meshGuid);
  const bundlePath = path.join(
    dataDirectory,
    'StreamingAssets',
    'aa',
    'StandaloneWindows64',
    resolved.bundleName
  );
  if (!fs.existsSync(bundlePath)) throw new Error(`Sprocket Addressables bundle is missing: ${bundlePath}`);
  const outputDirectory = path.resolve(cacheDirectory, String(meshGuid));
  const existing = filesRecursive(outputDirectory, '.obj');
  if (!existing.length) {
    const executable = path.resolve(options.assetStudioPath || process.env.S2G_ASSETSTUDIO || defaultAssetStudioPath());
    if (!fs.existsSync(executable)) {
      throw new Error(`AssetStudio CLI is required to extract Sprocket meshes: ${executable}`);
    }
    fs.mkdirSync(outputDirectory, { recursive: true });
    const result = spawnSync(executable, [
      bundlePath,
      outputDirectory,
      '--game', 'Normal',
      '--types', 'Mesh',
      '--group_assets', 'None'
    ], { encoding: 'utf8', windowsHide: true });
    if (result.status !== 0) {
      throw new Error(`AssetStudio failed for ${meshGuid}: ${(result.stderr || result.stdout || '').trim()}`);
    }
  }
  return {
    ...resolved,
    bundlePath,
    outputDirectory,
    objPath: chooseLod0Obj(outputDirectory)
  };
}

module.exports = {
  defaultAssetStudioPath,
  chooseLod0Obj,
  extractAddressableMesh,
  extractAddressableTextures
};
