'use strict';

const fs = require('fs');
const path = require('path');

const MANAGED_CACHE_ENTRIES = Object.freeze([
  'goh-reference-index.json',
  'sprocket-addressables'
]);

function clearManagedCache(cacheRoot = path.join('out', 'cache'), options = {}) {
  const root = path.resolve(cacheRoot);
  const removed = [];
  for (const name of MANAGED_CACHE_ENTRIES) {
    const target = path.resolve(root, name);
    if (path.dirname(target).toLowerCase() !== root.toLowerCase()) {
      throw new Error(`Managed cache target escapes cache root: ${target}`);
    }
    if (!fs.existsSync(target)) continue;
    removed.push(target);
    if (!options.dryRun) fs.rmSync(target, { recursive: true, force: true });
  }
  return { root, removed, dryRun: Boolean(options.dryRun) };
}

module.exports = { MANAGED_CACHE_ENTRIES, clearManagedCache };
