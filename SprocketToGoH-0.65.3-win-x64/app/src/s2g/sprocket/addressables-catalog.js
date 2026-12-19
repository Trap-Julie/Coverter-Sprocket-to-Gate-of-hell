'use strict';

const fs = require('fs');
const crypto = require('crypto');
const path = require('path');

function readInt32(buffer, offset) {
  if (offset < 0 || offset + 4 > buffer.length) throw new Error('Truncated Addressables catalog integer.');
  return buffer.readInt32LE(offset);
}

function readCatalogObject(buffer, offset) {
  if (offset < 0 || offset >= buffer.length) throw new Error('Invalid Addressables key offset.');
  const type = buffer[offset];
  const dataOffset = offset + 1;
  if (type === 0 || type === 1) {
    const length = readInt32(buffer, dataOffset);
    const start = dataOffset + 4;
    const end = start + length;
    if (end > buffer.length) throw new Error('Truncated Addressables catalog string.');
    return buffer.toString(type === 0 ? 'ascii' : 'utf16le', start, end);
  }
  if (type === 2) return buffer.readUInt16LE(dataOffset);
  if (type === 3) return buffer.readUInt32LE(dataOffset);
  if (type === 4) return readInt32(buffer, dataOffset);
  if (type === 5 || type === 6) {
    const length = buffer[dataOffset];
    return buffer.toString('ascii', dataOffset + 1, dataOffset + 1 + length);
  }
  throw new Error(`Unsupported Addressables key type ${type}.`);
}

function decodeCatalog(document) {
  const bucketData = Buffer.from(document.m_BucketDataString, 'base64');
  const keyData = Buffer.from(document.m_KeyDataString, 'base64');
  const entryData = Buffer.from(document.m_EntryDataString, 'base64');
  const bucketCount = readInt32(bucketData, 0);
  const buckets = [];
  let bucketOffset = 4;
  for (let index = 0; index < bucketCount; index += 1) {
    const keyOffset = readInt32(bucketData, bucketOffset);
    const entryCount = readInt32(bucketData, bucketOffset + 4);
    bucketOffset += 8;
    const entryIndices = [];
    for (let entryIndex = 0; entryIndex < entryCount; entryIndex += 1) {
      entryIndices.push(readInt32(bucketData, bucketOffset));
      bucketOffset += 4;
    }
    buckets.push({ key: readCatalogObject(keyData, keyOffset), entryIndices });
  }

  const entryCount = readInt32(entryData, 0);
  const entries = [];
  for (let index = 0; index < entryCount; index += 1) {
    const offset = 4 + index * 28;
    const values = Array.from({ length: 7 }, (_unused, field) => readInt32(entryData, offset + field * 4));
    entries.push({
      internalId: document.m_InternalIds[values[0]],
      providerIndex: values[1],
      dependencyKeyIndex: values[2],
      dependencyHash: values[3],
      dataIndex: values[4],
      primaryKeyIndex: values[5],
      resourceTypeIndex: values[6]
    });
  }
  return {
    buckets,
    entries,
    byKey: new Map(buckets.map((bucket) => [String(bucket.key), bucket]))
  };
}

// Unity Addressables binary catalog, layout version 2. Offsets are byte
// offsets (not necessarily aligned). Arrays have a byte count at offset - 4.
function decodeBinaryCatalog(buffer) {
  const absent = 0xffffffff;
  function check(offset, size) {
    if (offset < 0 || size > buffer.length - offset) {
      throw new Error('Invalid Addressables range at ' + offset + ' (size ' + size + ').');
    }
  }
  function word(offset) {
    check(offset, 4);
    return buffer.readUInt32LE(offset);
  }
  function bytes(offset, stride) {
    const length = word(offset - 4);
    check(offset, length);
    if (length % stride) throw new Error('Invalid Addressables array length at ' + offset);
    return length;
  }
  function plain(id) {
    const offset = id & 0x3fffffff;
    const wide = !!(id & 0x80000000);
    return buffer.toString(wide ? 'utf16le' : 'utf8', offset, offset + bytes(offset, wide ? 2 : 1));
  }
  // Shared path segments are stored as a linked list, leaf first.
  function string(id, separator) {
    if (id === absent) throw new Error('Missing Addressables string.');
    if (!(id & 0x40000000)) return plain(id);
    const parts = [];
    let cursor = id & 0x3fffffff;
    while (cursor !== absent) {
      if (parts.length >= 256) throw new Error('Invalid Addressables string chain.');
      parts.push(plain(word(cursor)));
      cursor = word(cursor + 4);
    }
    return parts.reverse().join(separator);
  }
  if (word(0) !== 0x0de38942) throw new Error('Invalid Unity Addressables signature.');
  const version = word(4);
  if (version !== 2) throw new Error('Unsupported Addressables binary version ' + version + ' (expected 2).');
  const keys = word(8);
  const end = keys + bytes(keys, 8);
  const byKey = new Map();
  const buckets = [];
  const entries = [];
  const locations = new Map();
  function bucket(key, entryIndices) {
    const item = { key, entryIndices };
    buckets.push(item);
    byKey.set(key, item);
    return buckets.length - 1;
  }
  function location(offset) {
    if (locations.has(offset)) return locations.get(offset);
    check(offset, 28);
    const internalId = string(word(offset + 4), '/');
    const dependencies = word(offset + 12);
    let dependencyKeyIndex = -1;
    if (dependencies !== absent && bytes(dependencies, 4)) {
      // The first location is the owning bundle. Later entries may be
      // shared dependencies (e.g. MonoScripts), not the requested asset.
      const owner = word(dependencies);
      check(owner, 28);
      const bundleId = string(word(owner + 4), '/');
      const name = path.basename(bundleId);
      if (!/^[^\\/:]+\.bundle$/i.test(name) || name !== string(word(owner), '/')) {
        throw new Error('Invalid bundle for ' + internalId + ': ' + bundleId);
      }
      const index = entries.push({ internalId: bundleId, dependencyKeyIndex: -1 }) - 1;
      dependencyKeyIndex = bucket(name, [index]);
    }
    const index = entries.push({ internalId, dependencyKeyIndex }) - 1;
    locations.set(offset, index);
    return index;
  }
  for (let cursor = keys; cursor < end; cursor += 8) {
    const descriptor = word(word(cursor) + 4);
    const key = string(word(descriptor), String.fromCharCode(word(descriptor + 4)));
    // Only GUIDs are passed by the part registry. Display names can be ambiguous.
    if (!/^[a-f0-9]{32}$/i.test(key)) continue;
    const values = word(cursor + 4);
    if (bytes(values, 4) !== 4 || byKey.has(key)) throw new Error('Ambiguous Addressables GUID: ' + key);
    bucket(key, [location(word(values))]);
  }
  if (!locations.size) throw new Error('No Sprocket GUIDs in Addressables catalog.');
  return { buckets, entries, byKey, version, assetCount: locations.size };
}

function loadCatalog(catalogPath) {
  try {
    const binary = path.extname(catalogPath).toLowerCase() === '.bin';
    const data = fs.readFileSync(catalogPath);
    const catalog = binary ? decodeBinaryCatalog(data) : decodeCatalog(JSON.parse(data.toString('utf8').replace(/^\uFEFF/, '')));
    // A GUID can survive an update while its mesh or texture changes.
    catalog.cacheKey = crypto.createHash('sha256').update(data).digest('hex').slice(0, 16);
    catalog.sourcePath = catalogPath;
    return catalog;
  } catch (error) {
    error.message = 'Catalogue Sprocket ' + catalogPath + ' : ' + error.message;
    error.code = error.code || 'S2G_CATALOG_INVALID';
    throw error;
  }
}

function loadSprocketCatalog(dataDirectory) {
  const root = path.join(dataDirectory, 'StreamingAssets', 'aa');
  const settingsPath = path.join(root, 'settings.json');
  let file;
  if (fs.existsSync(settingsPath)) {
    let settings;
    try {
      settings = JSON.parse(fs.readFileSync(settingsPath, 'utf8').replace(/^\uFEFF/, ''));
    } catch (error) {
      throw new Error('Invalid Sprocket settings ' + settingsPath + ': ' + error.message);
    }
    const locations = settings.m_CatalogLocations || [];
    const main = locations.find(item => (item.m_Keys || []).includes('AddressablesMainContentCatalog')) || locations[0];
    if (main && main.m_InternalId) {
      file = path.basename(main.m_InternalId);
      if (!/^[\w.-]+\.(bin|json)$/i.test(file)) throw new Error('Unsupported catalog in ' + settingsPath + ': ' + main.m_InternalId);
    }
  }
  if (!file) file = ['catalog.bin', 'catalog.json'].find(name => fs.existsSync(path.join(root, name)));
  if (!file) throw new Error('Catalogue Sprocket introuvable (catalog.bin ou catalog.json) dans ' + root);
  return loadCatalog(path.join(root, file));
}

function resolveMeshGuid(catalog, meshGuid) {
  const bucket = catalog.byKey.get(String(meshGuid));
  if (!bucket || !bucket.entryIndices.length) {
    throw new Error(`Sprocket mesh GUID is absent from the Addressables catalog: ${meshGuid}`);
  }
  const assetEntry = bucket.entryIndices.map((index) => catalog.entries[index]).find(Boolean);
  if (!assetEntry) throw new Error(`Sprocket mesh catalog entry is invalid: ${meshGuid}`);
  const dependencyBucket = assetEntry.dependencyKeyIndex >= 0
    ? catalog.buckets[assetEntry.dependencyKeyIndex]
    : null;
  if (!dependencyBucket || !dependencyBucket.entryIndices.length) {
    throw new Error(`Sprocket mesh has no Addressables bundle dependency: ${meshGuid}`);
  }
  const bundleEntry = dependencyBucket.entryIndices
    .map((index) => catalog.entries[index])
    .find((entry) => entry && typeof entry.internalId === 'string' && entry.internalId.includes('.bundle'));
  if (!bundleEntry) throw new Error(`Sprocket mesh bundle cannot be resolved: ${meshGuid}`);
  const bundleName = String(dependencyBucket.key);
  return {
    meshGuid: String(meshGuid),
    assetPath: assetEntry.internalId,
    bundleName,
    bundleInternalId: bundleEntry.internalId
  };
}

module.exports = {
  readCatalogObject,
  decodeCatalog,
  loadCatalog,
  loadSprocketCatalog,
  decodeBinaryCatalog,
  resolveMeshGuid
};
