'use strict';

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { withPakArchive } = require('./pak-reader');
const {
  parseSdl,
  groups,
  groupName,
  namedArguments,
  positionalValues
} = require('./sdl-parser');

const INDEX_SCHEMA_VERSION = '0.2.1';

function directGroups(node) {
  return groups(node);
}

function firstDirectGroup(node, name) {
  return directGroups(node).find((group) => groupName(group) === name) || null;
}

function firstPosition(node, fallback = null) {
  const values = positionalValues(node);
  return values.length ? values[0] : fallback;
}

function inferBarrelLengthInCalibers(raw, id, filling) {
  const commentMatch = raw.match(/\bL\s*[\/-]\s*(\d+(?:\.\d+)?)/i);
  if (commentMatch) return Number(commentMatch[1]);
  for (const value of [filling, id]) {
    const match = String(value || '').match(/_l(\d+(?:\.\d+)?)(?:_|$)/i);
    if (match) return Number(match[1]);
  }
  return null;
}

function inferRole(id, raw) {
  const haystack = `${id} ${raw}`.toLowerCase();
  if (/mortar|minewerfer|krh/.test(haystack)) return 'mortar';
  if (/howitzer|lefh|sfh|\bhow\b/.test(haystack)) return 'howitzer';
  if (/kwk|stuk|tank gun/.test(haystack)) return 'tank_gun';
  if (/anti.?tank|\bat gun\b|\bpak\d|pstk|zis2/.test(haystack)) return 'anti_tank';
  if (/flak|itk|anti.?air|zenite/.test(haystack)) return 'anti_air';
  return 'gun';
}

function parseGunDefinition(entryName, raw) {
  const ast = parseSdl(raw);
  const root = directGroups(ast).find((group) => groupName(group) === 'from');
  if (!root) throw new Error('Root {from ...} group is missing.');
  const id = path.posix.basename(entryName);
  const pattern = firstPosition(root);
  const caliberGroup = firstDirectGroup(root, 'calibre');
  const fillingGroup = firstDirectGroup(root, 'filling');
  const reloadGroup = firstDirectGroup(root, 'reload time');
  const velocityGroup = firstDirectGroup(root, 'velocity m/s');
  const accuracyGroup = firstDirectGroup(root, 'accuracy_direct');
  const rangeGroup = directGroups(root).find((group) => /^range_\d+$/.test(String(groupName(group)))) || null;
  const filling = fillingGroup ? firstPosition(fillingGroup) : null;
  const penetrations = directGroups(root)
    .filter((group) => String(groupName(group)).startsWith('penetration_'))
    .map((group) => ({
      curve: groupName(group),
      ...namedArguments(group)
    }));
  const velocities = velocityGroup ? namedArguments(velocityGroup) : {};
  const ammunitionTypes = new Set([
    ...Object.entries(velocities)
      .filter(([, value]) => Number(value) > 10)
      .map(([name]) => name),
    ...penetrations.map((penetration) => penetration.shell).filter(Boolean)
  ]);

  return {
    id,
    sourcePath: entryName,
    pattern: typeof pattern === 'string' ? pattern : null,
    caliberMm: caliberGroup ? Number(firstPosition(caliberGroup)) : null,
    barrelLengthInCalibers: inferBarrelLengthInCalibers(raw, id, filling),
    role: inferRole(id, raw),
    magazineRounds: Math.max(1, Math.floor(Number(fillingGroup && positionalValues(fillingGroup)[1]) || 1)),
    filling: typeof filling === 'string' ? filling : null,
    reloadSeconds: reloadGroup ? Number(namedArguments(reloadGroup).seconds) : null,
    rangeProfile: rangeGroup ? groupName(rangeGroup) : null,
    velocitiesMps: velocities,
    penetrations,
    accuracy: accuracyGroup ? namedArguments(accuracyGroup) : {},
    ammunitionTypes: [...ammunitionTypes].sort()
  };
}

function parseShellDefinition(entryName, raw) {
  const ast = parseSdl(raw);
  const root = directGroups(ast).find((group) => groupName(group) === 'from');
  if (!root) throw new Error('Root {from ...} group is missing.');
  const id = path.posix.basename(entryName, '.ammo');
  const tagGroup = firstDirectGroup(root, 'tag');
  const entityGroup = firstDirectGroup(root, 'entity');
  const massGroup = firstDirectGroup(root, 'mass');
  const effect = directGroups(root).find((group) =>
    group.kind === 'paren' && /^(he_level_|ap_blast)/.test(String(groupName(group)))
  ) || null;
  return {
    id,
    sourcePath: entryName,
    pattern: firstPosition(root),
    tag: tagGroup ? firstPosition(tagGroup) : null,
    entity: entityGroup ? firstPosition(entityGroup) : null,
    massKg: massGroup ? Number(firstPosition(massGroup)) : null,
    effect: effect ? { name: groupName(effect), ...namedArguments(effect) } : null
  };
}

function archiveFingerprint(filePath) {
  const stat = fs.statSync(filePath);
  const sha256 = crypto.createHash('sha256').update(fs.readFileSync(filePath)).digest('hex');
  return {
    path: path.resolve(filePath),
    size: stat.size,
    mtimeMs: stat.mtimeMs,
    sha256
  };
}

function buildReferenceIndex(gohInstall) {
  const install = path.resolve(gohInstall);
  const gamelogicPak = path.join(install, 'resource', 'gamelogic.pak');
  if (!fs.existsSync(gamelogicPak)) {
    const error = new Error(`gamelogic.pak not found below ${install}.`);
    error.code = 'GOH_GAMELOGIC_PAK_MISSING';
    throw error;
  }

  const parseFailures = [];
  const result = withPakArchive(gamelogicPak, (archive) => {
    const guns = [];
    const shells = [];
    const gunEntries = archive.list('set/stuff/gun/').filter((entry) =>
      !entry.isDirectory &&
      !path.posix.basename(entry.name).startsWith('.') &&
      !['dummy', 'gun.pattern'].includes(path.posix.basename(entry.name))
    );
    const shellEntries = archive.list('set/stuff/shell/').filter((entry) =>
      !entry.isDirectory && entry.name.endsWith('.ammo')
    );

    for (const entry of gunEntries) {
      try {
        guns.push(parseGunDefinition(entry.name, archive.readText(entry.name)));
      } catch (error) {
        parseFailures.push({ sourcePath: entry.name, message: error.message });
      }
    }
    for (const entry of shellEntries) {
      try {
        shells.push(parseShellDefinition(entry.name, archive.readText(entry.name)));
      } catch (error) {
        parseFailures.push({ sourcePath: entry.name, message: error.message });
      }
    }

    const shellsByPrefix = new Map();
    for (const shell of shells) {
      const prefix = shell.id.includes('.') ? shell.id.slice(0, shell.id.lastIndexOf('.')) : shell.id;
      if (!shellsByPrefix.has(prefix)) shellsByPrefix.set(prefix, []);
      shellsByPrefix.get(prefix).push(shell.id);
    }
    for (const gun of guns) {
      gun.shellIds = gun.filling && shellsByPrefix.has(gun.filling)
        ? shellsByPrefix.get(gun.filling).sort()
        : [];
      for (const shellId of gun.shellIds) {
        const suffix = shellId.slice(gun.filling.length + 1);
        if (suffix) gun.ammunitionTypes.push(suffix);
      }
      gun.ammunitionTypes = [...new Set(gun.ammunitionTypes)].sort();
    }

    guns.sort((a, b) => a.caliberMm - b.caliberMm || a.id.localeCompare(b.id));
    shells.sort((a, b) => a.id.localeCompare(b.id));
    return { guns, shells };
  });

  return {
    schemaVersion: INDEX_SCHEMA_VERSION,
    generatedAt: new Date().toISOString(),
    source: archiveFingerprint(gamelogicPak),
    statistics: {
      gunCount: result.guns.length,
      shellCount: result.shells.length,
      parseFailureCount: parseFailures.length
    },
    guns: result.guns,
    shells: result.shells,
    parseFailures
  };
}

function defaultPakPath(gohInstall) {
  return path.join(path.resolve(gohInstall), 'resource', 'gamelogic.pak');
}

function isReferenceIndexCurrent(index, gohInstall) {
  if (!index || index.schemaVersion !== INDEX_SCHEMA_VERSION || !index.source) return false;
  const pakPath = defaultPakPath(gohInstall);
  if (!fs.existsSync(pakPath) || path.resolve(index.source.path) !== path.resolve(pakPath)) return false;
  const stat = fs.statSync(pakPath);
  return index.source.size === stat.size && Math.abs(index.source.mtimeMs - stat.mtimeMs) < 1;
}

function loadOrBuildReferenceIndex(gohInstall, cachePath) {
  const absoluteCache = path.resolve(cachePath);
  if (fs.existsSync(absoluteCache)) {
    try {
      const cached = JSON.parse(fs.readFileSync(absoluteCache, 'utf8'));
      if (isReferenceIndexCurrent(cached, gohInstall)) {
        return { index: cached, cacheHit: true, cachePath: absoluteCache };
      }
    } catch (_) {
      // An invalid cache is replaced below.
    }
  }
  const index = buildReferenceIndex(gohInstall);
  fs.mkdirSync(path.dirname(absoluteCache), { recursive: true });
  fs.writeFileSync(absoluteCache, `${JSON.stringify(index, null, 2)}\n`, 'utf8');
  return { index, cacheHit: false, cachePath: absoluteCache };
}

module.exports = {
  INDEX_SCHEMA_VERSION,
  parseGunDefinition,
  parseShellDefinition,
  buildReferenceIndex,
  inferBarrelLengthInCalibers,
  isReferenceIndexCurrent,
  loadOrBuildReferenceIndex
};
