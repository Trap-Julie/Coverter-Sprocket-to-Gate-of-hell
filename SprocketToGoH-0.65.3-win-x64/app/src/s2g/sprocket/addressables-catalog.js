'use strict';

const fs = require('fs');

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

function loadCatalog(catalogPath) {
  return decodeCatalog(JSON.parse(fs.readFileSync(catalogPath, 'utf8')));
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
  resolveMeshGuid
};
