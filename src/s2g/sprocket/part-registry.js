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

function removeTrailingJsonCommas(source) {
  const text = String(source);
  let result = '';
  let inString = false;
  let escaped = false;
  for (let index = 0; index < text.length; index += 1) {
    const character = text[index];
    if (inString) {
      result += character;
      if (escaped) escaped = false;
      else if (character === '\\') escaped = true;
      else if (character === '"') inString = false;
      continue;
    }
    if (character === '"') {
      inString = true;
      result += character;
      continue;
    }
    if (character === ',') {
      let lookahead = index + 1;
      while (lookahead < text.length && /\s/.test(text[lookahead])) lookahead += 1;
      if (text[lookahead] === '}' || text[lookahead] === ']') continue;
    }
    result += character;
  }
  return result;
}

function parsePartJson(source) {
  return JSON.parse(removeTrailingJsonCommas(source));
}

function loadPartRegistry(sprocketInstall) {
  const dataDirectory = sprocketDataDirectory(sprocketInstall);
  const partsDirectory = path.join(dataDirectory, 'StreamingAssets', 'Parts');
  const byGuid = new Map();
  for (const filePath of jsonFiles(partsDirectory)) {
    let document;
    try {
      document = parsePartJson(fs.readFileSync(filePath, 'utf8'));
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
  removeTrailingJsonCommas,
  parsePartJson,
  loadPartRegistry,
  partComponent,
  requirePart
};
