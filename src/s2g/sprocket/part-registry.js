'use strict';

const fs = require('fs');
const path = require('path');

function sprocketDataDirectory(sprocketInstall) {
  const root = path.resolve(sprocketInstall);
  return root.toLowerCase().endsWith('_data') ? root : path.join(root, 'Sprocket_Data');
}

function jsonFiles(directory) {
  const result = [];
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    const fullPath = path.join(directory, entry.name);
    if (entry.isDirectory()) result.push(...jsonFiles(fullPath));
    else if (entry.isFile() && entry.name.toLowerCase().endsWith('.json')) result.push(fullPath);
  }
  return result;
}

function loadPartRegistry(sprocketInstall) {
  const dataDirectory = sprocketDataDirectory(sprocketInstall);
  const partsDirectory = path.join(dataDirectory, 'StreamingAssets', 'Parts');
  const byGuid = new Map();
  for (const filePath of jsonFiles(partsDirectory)) {
    let document;
    try {
      document = JSON.parse(fs.readFileSync(filePath, 'utf8'));
    } catch (_error) {
      continue;
    }
    if (!document || !document.guid) continue;
    byGuid.set(String(document.guid), { ...document, sourcePath: filePath });
  }
  return { dataDirectory, partsDirectory, byGuid };
}

function partComponent(part, type) {
  const component = (part && part.components || []).find((candidate) => candidate && candidate.type === type);
  if (!component || !component.info) {
    throw new Error(`Sprocket part ${part ? part.guid : 'unknown'} has no ${type} component.`);
  }
  return component.info;
}

function requirePart(registry, guid, type) {
  const part = registry.byGuid.get(String(guid));
  if (!part) throw new Error(`Sprocket part GUID is missing from StreamingAssets/Parts: ${guid}`);
  return { part, info: partComponent(part, type) };
}

module.exports = {
  sprocketDataDirectory,
  loadPartRegistry,
  partComponent,
  requirePart
};
