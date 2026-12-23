'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { parseSdl, normalizeSdlNumbers, unsafeSdlNumbers } = require('./sdl-parser');
const { entitySlug } = require('./proxy-generator');
const { PakArchive } = require('./pak-reader');
const { writeStoredZip } = require('./zip-writer');
const { parseEply, encodeEply } = require('./eply');
const { matchVehicleGuns } = require('../balance/gun-matcher');
const { secondaryWeaponProfileByKind } = require('../geometry/sprocket-accessories');
const { generateCustomAmmunition } = require('./custom-ammunition');
const { decodePng, encodePng, encodeUnitIconTga } = require('../geometry/raster');

// Extracted from Sprocket 0.2.30 IL2CPP metadata:
// Sprocket.Vehicles.Powertrains.FuelConsumptionRules.FuelPerKilogramPerMetre.
const SPROCKET_FUEL_LITERS_PER_KG_METRE = 7.211538388673944e-8;
const GOH_FUEL_CONSUMPTION_MULTIPLIER = 4;
const NEWTON_METRE_RPM_PER_MECHANICAL_HP = 7120.909;
const MAX_PLAYABLE_ENTITY_ID_LENGTH = 36;
const GEM_UNSAFE_SDL_VFS_PATH_LENGTH = 127;
const GEM_SAFE_SDL_VFS_PATH_LENGTH = GEM_UNSAFE_SDL_VFS_PATH_LENGTH - 1;
const DEFAULT_VEHICLE_EXPLOSIVE_CHARGE_ITEM = 'satchel_charge_usa';
const UNIT_ICON_WIDTH = 144;
const UNIT_ICON_HEIGHT = 72;
const UNIT_ICON_SMALL_WIDTH = 112;
const UNIT_ICON_SMALL_HEIGHT = 48;
const SQUAD_PORTRAIT_WIDTH = 112;
const SQUAD_PORTRAIT_HEIGHT = 140;
const VEHICLE_VIEW_WIDTH = 164;
const VEHICLE_VIEW_HEIGHT = 312;
const S2G_INTERACTION_INCLUDE = '(include "s2g/generated.inc")';
const DEFAULT_INTERACTION_ENTITY_SET = `{entities
\t(include "debug.inc")
\t(include "generic.inc")
\t(include "dummy.inc")
\t(include "explosive.inc")
\t(include "grenade.inc")
\t(include "flora.inc")
\t(include "fauna.inc")
\t(include "human.inc")
\t(include "weapons-defines.inc")
\t(include "icon.inc")
\t(include "vehicle/animation-defines.inc")
\t(include "tank/sound-defines.inc")
\t(include "vehicle/vehicle-main.inc")
\t(include "vehicle/car-main.inc")
\t(include "vehicle/moto.inc")
\t(include "tank/tank-main.inc")
\t(include "tank/tank-specifics.inc")
\t(include "cannon.inc")
\t(include "airborne.inc")
\t(include "marine.inc")
\t(include "railway.inc")
\t(include "dogs.inc")
\t(include "skirmish.inc")
\t(include "stuff.inc")
\t(include "multiplayer.inc")
\t(include "muzzle.inc")
\t(include "shell.inc")
\t(include "construction/post.inc")
\t(include "construction/fence.inc")
\t(include "construction/target.inc")
\t(include "construction/shed.inc")
\t(include "construction/dummy.inc")
\t(include "construction/generic.inc")
\t(include "construction/windows.inc")
\t(include "construction/parts.inc")
\t(include "construction/foxhole.inc")
\t(include "construction/sandbag.inc")
\t(include "construction/staged.inc")
\t(include "construction/special.inc")
\t(include "construction/building.inc")
\t(include "construction/burning.inc")
\t(include "construction/bridge.inc")
\t(include "construction/placement.inc")
}
`;

const VEHICLE_TYPE_ALIASES = Object.freeze({
  light: 'light_tank',
  light_tank: 'light_tank',
  tank_light: 'light_tank',
  'light tank': 'light_tank',
  medium: 'medium_tank',
  medium_tank: 'medium_tank',
  tank_medium: 'medium_tank',
  'medium tank': 'medium_tank',
  heavy: 'heavy_tank',
  heavy_tank: 'heavy_tank',
  tank_heavy: 'heavy_tank',
  'heavy tank': 'heavy_tank',
  super_heavy: 'super_heavy',
  superheavy: 'super_heavy',
  'super heavy': 'super_heavy',
  tank_destroyer: 'tank_destroyer',
  tankdestroyer: 'tank_destroyer',
  tank_destroyer_tank: 'tank_destroyer',
  td: 'tank_destroyer',
  'tank destroyer': 'tank_destroyer',
  btr: 'btr',
  apc: 'btr',
  carrier: 'btr',
  armored_car: 'btr',
  armoredcar: 'btr',
  'armored car': 'btr',
  armoured_car: 'btr',
  armouredcar: 'btr',
  'armoured car': 'btr',
  assault_gun: 'assault_gun',
  assaultgun: 'assault_gun',
  'assault gun': 'assault_gun',
  spg: 'assault_gun',
  'self propelled gun': 'assault_gun',
  self_propelled_gun: 'assault_gun'
});

const ENGINE_SOUND_OPTIONS = Object.freeze([
  { macro: 'pz1_sound', label: 'Panzer I', recommendedFor: ['light_tank'] },
  { macro: 'pz2_sound', label: 'Panzer II', recommendedFor: ['light_tank'] },
  { macro: 'pz38_sound', label: 'Panzer 38(t)', recommendedFor: ['light_tank', 'medium_tank'] },
  { macro: 't26_sound', label: 'T-26', recommendedFor: ['light_tank'] },
  { macro: 'bt_sound', label: 'BT / char rapide', recommendedFor: ['light_tank'] },
  { macro: 't70_sound', label: 'T-70', recommendedFor: ['light_tank'] },
  { macro: 'm3_stuart_sound', label: 'M3 Stuart', recommendedFor: ['light_tank'] },
  { macro: 'm5a1_stuart_sound', label: 'M5A1 Stuart', recommendedFor: ['light_tank'] },
  { macro: 'm22_locust_sound', label: 'M22 Locust', recommendedFor: ['light_tank'] },
  { macro: 'm24_chaffee_sound', label: 'M24 Chaffee', recommendedFor: ['light_tank'] },
  { macro: 'light_mk_sound', label: 'Light Mk', recommendedFor: ['light_tank'] },
  { macro: 'tetrarch_sound', label: 'Tetrarch', recommendedFor: ['light_tank'] },
  { macro: 'pz3_sound', label: 'Panzer III', recommendedFor: ['medium_tank'] },
  { macro: 'pz4_sound', label: 'Panzer IV / essence moyen', recommendedFor: ['medium_tank', 'tank_destroyer', 'assault_gun'] },
  { macro: 't34_sound', label: 'T-34 / diesel moyen', recommendedFor: ['medium_tank', 'tank_destroyer', 'assault_gun'] },
  { macro: 't34_85_45_sound', label: 'T-34-85', recommendedFor: ['medium_tank'] },
  { macro: 'su85_sound', label: 'SU-85', recommendedFor: ['tank_destroyer', 'assault_gun', 'medium_tank'] },
  { macro: 'crusader_sound', label: 'Crusader', recommendedFor: ['medium_tank'] },
  { macro: 'cromwell_sound', label: 'Cromwell', recommendedFor: ['medium_tank'] },
  { macro: 'valentine_sound', label: 'Valentine', recommendedFor: ['medium_tank'] },
  { macro: 'm3_lee_sound', label: 'M3 Lee', recommendedFor: ['medium_tank'] },
  { macro: 'm4_sherman_sound', label: 'M4 Sherman', recommendedFor: ['medium_tank'] },
  { macro: 'm4a2_sherman_sound', label: 'M4A2 Sherman', recommendedFor: ['medium_tank'] },
  { macro: 'm4a3_sherman_sound', label: 'M4A3 Sherman', recommendedFor: ['medium_tank'] },
  { macro: 'm4a4_sherman_sound', label: 'M4A4 Sherman', recommendedFor: ['medium_tank'] },
  { macro: 'm4_radial_sound', label: 'M4 radial', recommendedFor: ['medium_tank'] },
  { macro: 'm4_ford_v8_sound', label: 'M4 Ford V8', recommendedFor: ['medium_tank'] },
  { macro: 'm10_gmc_sound', label: 'M10 GMC', recommendedFor: ['tank_destroyer', 'medium_tank'] },
  { macro: 'char_b1_sound', label: 'Char B1', recommendedFor: ['heavy_tank', 'medium_tank'] },
  { macro: 'pzb2_sound', label: 'Pz B2', recommendedFor: ['heavy_tank'] },
  { macro: 'matilda_mk2_sound', label: 'Matilda Mk II', recommendedFor: ['heavy_tank', 'medium_tank'] },
  { macro: 'churchill_sound', label: 'Churchill', recommendedFor: ['heavy_tank'] },
  { macro: 'kv_sound', label: 'KV', recommendedFor: ['heavy_tank', 'super_heavy'] },
  { macro: 'is_sound', label: 'IS', recommendedFor: ['heavy_tank', 'super_heavy'] },
  { macro: 'pz5_sound', label: 'Panther', recommendedFor: ['medium_tank', 'heavy_tank'] },
  { macro: 'pz6_sound', label: 'Tiger I', recommendedFor: ['heavy_tank'] },
  { macro: 'pz6b_sound', label: 'Tiger II', recommendedFor: ['heavy_tank', 'super_heavy'] },
  { macro: 'ferdinand_sound', label: 'Ferdinand', recommendedFor: ['tank_destroyer', 'heavy_tank'] },
  { macro: 'm26_pershing_sound', label: 'M26 Pershing', recommendedFor: ['heavy_tank', 'medium_tank'] }
].map((entry) => Object.freeze({
  ...entry,
  engineBase: entry.macro.replace(/_sound$/i, ''),
  recommendedFor: Object.freeze(entry.recommendedFor || [])
})));

const ENGINE_SOUND_BY_MACRO = new Map(ENGINE_SOUND_OPTIONS.map((entry) => [entry.macro, entry]));

function playableEntityIdWithinLimit(vehicleName, maxLength = MAX_PLAYABLE_ENTITY_ID_LENGTH) {
  const limit = Math.max(1, Math.floor(Number(maxLength) || MAX_PLAYABLE_ENTITY_ID_LENGTH));
  const full = `${entitySlug(vehicleName)}_native_playable`;
  if (full.length <= limit) return full;
  const baseSlug = entitySlug(vehicleName).replace(/^s2g_/, '');
  const hash = crypto.createHash('sha256').update(full).digest('hex').slice(0, 8);
  const prefix = 's2g_';
  const suffix = '_playable';
  const readableBudget = limit - prefix.length - 1 - 6 - suffix.length;
  if (readableBudget > 0) {
    const readable = baseSlug
      .slice(0, readableBudget)
      .replace(/_+$/, '') || 'v';
    return `${prefix}${readable}_${hash.slice(0, 6)}${suffix}`;
  }
  const compactSuffix = '_p';
  const compactReadableBudget = limit - prefix.length - 1 - 6 - compactSuffix.length;
  if (compactReadableBudget > 0) {
    const readable = baseSlug
      .slice(0, compactReadableBudget)
      .replace(/_+$/, '') || 'v';
    return `${prefix}${readable}_${hash.slice(0, 6)}${compactSuffix}`;
  }
  const hashBudget = limit - prefix.length;
  if (hashBudget >= 4) return `${prefix}${hash.slice(0, hashBudget)}`;
  throw new Error(`Vehicle folder path is too long for a safe GEM entity id budget (${limit} characters).`);
}

function playableEntityId(vehicleName) {
  return playableEntityIdWithinLimit(vehicleName, MAX_PLAYABLE_ENTITY_ID_LENGTH);
}

function playableEntityIdForFolder(vehicleName, folderSegments) {
  const vehicleFolder = (folderSegments || []).join('/');
  const folderLength = vehicleFolder.length;
  // Primary path:
  // /entity/-vehicle/<folder>/<id>/<id>.def
  const primaryBudget = Math.floor((GEM_SAFE_SDL_VFS_PATH_LENGTH - 23 - folderLength) / 2);
  // Destroyed variant path, suffix "_xx" is the longest:
  // /entity/-vehicle/<folder>/x/<id>_xx/<id>_xx.def
  const destroyedVariantBudget = Math.floor((GEM_SAFE_SDL_VFS_PATH_LENGTH - 31 - folderLength) / 2);
  const budget = Math.min(MAX_PLAYABLE_ENTITY_ID_LENGTH, primaryBudget, destroyedVariantBudget);
  return playableEntityIdWithinLimit(vehicleName, budget);
}

function playableVfsPathLength(vehicleFolder, entityId, variantSuffix = null) {
  const folder = String(vehicleFolder || '');
  if (variantSuffix) {
    const variantId = `${entityId}_${variantSuffix}`;
    return `/entity/-vehicle/${folder}/x/${variantId}/${variantId}.def`.length;
  }
  return `/entity/-vehicle/${folder}/${entityId}/${entityId}.def`.length;
}

function assertSafePlayableVfsBudget(vehicleFolder, entityId) {
  const lengths = [
    playableVfsPathLength(vehicleFolder, entityId),
    playableVfsPathLength(vehicleFolder, entityId, 'x'),
    playableVfsPathLength(vehicleFolder, entityId, 'xx')
  ];
  const longest = Math.max(...lengths);
  if (longest >= GEM_UNSAFE_SDL_VFS_PATH_LENGTH) {
    throw new Error(`Playable entity VFS path still exceeds GEM's safe SDL limit after shortening: ${longest} characters.`);
  }
}

function normalizeVehicleType(type) {
  const raw = String(type || '').trim();
  if (!raw) return 'medium_tank';
  const key = raw
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[-/]+/g, '_')
    .replace(/\s+/g, ' ')
    .toLowerCase();
  const compact = key.replace(/\s+/g, '_');
  return VEHICLE_TYPE_ALIASES[key] || VEHICLE_TYPE_ALIASES[compact] || compact;
}

function classificationProfile(type) {
  const tankInclude = '/properties/tank.ext';
  const assaultGunInclude = '/properties/tank_assaultgun.ext';
  const profiles = {
    light_tank: { directory: 'tank_light', target: 'tank_light', collider: 'tank.light', tier: 'tank_light_tier2', props: 'light', propertyInclude: tankInclude },
    heavy_tank: { directory: 'tank_heavy', target: 'tank_heavy', collider: 'tank.heavy', tier: 'tank_heavy_tier2', props: 'heavy', propertyInclude: tankInclude },
    super_heavy: { directory: 'tank_heavy', target: 'tank_heavy', collider: 'tank.heavy', tier: 'tank_heavy_tier3', props: 'heavy', propertyInclude: tankInclude },
    tank_destroyer: { directory: 'tank_destroyer', target: 'tank_medium', collider: 'tank.medium', tier: 'tank_medium_tier2', props: 'medium', propertyInclude: assaultGunInclude, extraProps: ['td', '-turret', 'mantlet'] },
    assault_gun: { directory: 'tank_destroyer', target: 'tank_medium', collider: 'tank.medium', tier: 'tank_medium_tier2', props: 'medium', propertyInclude: assaultGunInclude, extraProps: ['td', '-turret', 'mantlet'] },
    btr: { directory: 'btr', target: 'armoredcar', targetSelector: 'tank_light', collider: 'armored', tier: 'tank_light_tier2', props: 'armored_car', propertyInclude: tankInclude, extraProps: ['detect_tank_light'] },
    medium_tank: { directory: 'tank_medium', target: 'tank_medium', collider: 'tank.medium', tier: 'tank_medium_tier2', props: 'medium', propertyInclude: tankInclude }
  };
  return profiles[normalizeVehicleType(type)] || profiles.medium_tank;
}

function vehicleFolderSegments(value, profile) {
  if (value === undefined || value === null || String(value).trim() === '') {
    return ['s2g', profile.directory];
  }
  const rawSegments = String(value).replace(/\\/g, '/').split('/').filter((segment) => segment.trim() !== '');
  if (!rawSegments.length) return ['s2g', profile.directory];
  const segments = rawSegments.map((segment) => {
    const normalized = segment
      .normalize('NFKD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-zA-Z0-9_-]+/g, '_')
      .replace(/^_+|_+$/g, '')
      .toLowerCase();
    if (!normalized || normalized === '.' || normalized === '..') {
      throw new Error(`Invalid vehicle folder segment: ${segment}`);
    }
    return normalized;
  });
  return segments;
}

function playablePaths(modRoot, vehicleName, classification, options = {}) {
  const root = path.resolve(modRoot);
  const vehicleType = normalizeVehicleType(classification);
  const profile = classificationProfile(vehicleType);
  const folderSegments = vehicleFolderSegments(options.vehicleFolder, profile);
  const entityId = playableEntityIdForFolder(vehicleName, folderSegments);
  const vehicleFolder = folderSegments.join('/');
  assertSafePlayableVfsBudget(vehicleFolder, entityId);
  const vehicleRoot = path.join(root, 'resource', 'entity', '-vehicle', ...folderSegments);
  const entityDirectory = path.join(vehicleRoot, entityId);
  const destroyedRoot = path.join(vehicleRoot, 'x');
  const destroyedVariants = ['x', 'xx'].map((suffix) => {
    const variantEntityId = `${entityId}_${suffix}`;
    const variantDirectory = path.join(destroyedRoot, variantEntityId);
    return {
      suffix,
      entityId: variantEntityId,
      entityDirectory: variantDirectory,
      defPath: path.join(variantDirectory, `${variantEntityId}.def`),
      extPath: path.join(variantDirectory, `${variantEntityId}.ext`)
    };
  });
  return {
    root,
    entityId,
    vehicleType,
    profile,
    vehicleFolder,
    vehicleFolderSegments: folderSegments,
    vehicleRoot,
    entityDirectory,
    defPath: path.join(entityDirectory, `${entityId}.def`),
    extPath: path.join(entityDirectory, `${entityId}.ext`),
    destroyedVariants,
    localizationPath: path.join(root, 'localizations', 'default', 'interface', 'text', 'desc', `desc_vehicles_${entityId}.pot`),
    damageReportPath: path.join(root, 'resource', 'set', 'damage_report.set'),
    interactionEntitySetPath: path.join(root, 'resource', 'set', 'interaction_entity', 'entity.set'),
    interactionGeneratedPath: path.join(root, 'resource', 'set', 'interaction_entity', 's2g', 'generated.inc'),
    unitIconDirectory: path.join(root, 'resource', 'interface', 'scene', 'unit_icon'),
    unitIconSmallDirectory: path.join(root, 'resource', 'interface', 'scene', 'unit_icon_small'),
    squadPortraitDirectory: path.join(root, 'resource', 'interface', 'scene', 'portrait_squad'),
    manifestPath: path.join(root, 's2g-playable-manifest.json'),
    visualManifestPath: path.join(root, 's2g-vehicle-visual.json'),
    proxyManifestPath: path.join(root, 's2g-proxy-manifest.json')
  };
}

function uniqueNormalized(values) {
  const seen = new Set();
  const result = [];
  for (const value of values || []) {
    const text = String(value || '').trim();
    if (!text) continue;
    const key = text.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(text);
  }
  return result;
}

function uniqueProfileNames(values) {
  const seen = new Set();
  const result = [];
  for (const value of values || []) {
    const raw = String(value || '');
    for (const candidate of [raw, raw.trim()]) {
      if (!candidate.trim()) continue;
      const key = candidate.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      result.push(candidate);
    }
  }
  return result;
}

function sprocketProfileDirectories(sourcePath) {
  if (!sourcePath) return [];
  const result = [];
  const seen = new Set();
  let current = path.dirname(path.resolve(sourcePath));
  for (let depth = 0; depth < 8 && current && current !== path.dirname(current); depth += 1) {
    for (const candidate of [
      path.join(current, 'Profiles'),
      path.join(current, 'Blueprints', 'Vehicles', 'Profiles')
    ]) {
      const key = path.resolve(candidate).toLowerCase();
      if (!seen.has(key)) {
        seen.add(key);
        result.push(candidate);
      }
    }
    current = path.dirname(current);
  }
  return result;
}

function findCaseInsensitiveProfileFile(directory, names) {
  if (!fs.existsSync(directory)) return null;
  const baseNames = uniqueProfileNames(names);
  const extensions = ['.png'];
  for (const baseName of baseNames) {
    for (const extension of extensions) {
      const exact = path.join(directory, `${baseName}${extension}`);
      if (fs.existsSync(exact)) return exact;
    }
  }
  let entries;
  try {
    entries = fs.readdirSync(directory, { withFileTypes: true });
  } catch (_error) {
    return null;
  }
  const wanted = new Set(baseNames.flatMap((baseName) =>
    extensions.map((extension) => `${baseName}${extension}`.toLowerCase())
  ));
  for (const entry of entries) {
    if (!entry.isFile()) continue;
    if (wanted.has(entry.name.toLowerCase())) return path.join(directory, entry.name);
  }
  return null;
}

function findSprocketProfileIcon(ir) {
  const sourcePath = ir && ir.source && ir.source.path;
  const vehicleName = ir && ir.identity && ir.identity.name;
  if (!sourcePath) return null;
  const sourceBase = path.basename(sourcePath, path.extname(sourcePath));
  const names = [vehicleName, sourceBase];
  for (const directory of sprocketProfileDirectories(sourcePath)) {
    const file = findCaseInsensitiveProfileFile(directory, names);
    if (file) {
      return {
        sourcePath: file,
        sourceDirectory: directory,
        sourceName: path.basename(file),
        method: 'Sprocket faction vehicle profile PNG'
      };
    }
  }
  return null;
}

function resizeImageFit(image, targetWidth = UNIT_ICON_WIDTH, targetHeight = UNIT_ICON_HEIGHT) {
  const sourceWidth = Math.max(1, Number(image.width) || 1);
  const sourceHeight = Math.max(1, Number(image.height) || 1);
  const scale = Math.min(targetWidth / sourceWidth, targetHeight / sourceHeight);
  const drawWidth = Math.max(1, Math.round(sourceWidth * scale));
  const drawHeight = Math.max(1, Math.round(sourceHeight * scale));
  const offsetX = Math.floor((targetWidth - drawWidth) / 2);
  const offsetY = Math.floor((targetHeight - drawHeight) / 2);
  const rgba = Buffer.alloc(targetWidth * targetHeight * 4);
  for (let y = 0; y < drawHeight; y += 1) {
    const sourceY = Math.min(sourceHeight - 1, Math.max(0, Math.round((y + 0.5) / scale - 0.5)));
    for (let x = 0; x < drawWidth; x += 1) {
      const sourceX = Math.min(sourceWidth - 1, Math.max(0, Math.round((x + 0.5) / scale - 0.5)));
      const source = (sourceY * sourceWidth + sourceX) * 4;
      const target = ((offsetY + y) * targetWidth + offsetX + x) * 4;
      rgba[target] = image.rgba[source];
      rgba[target + 1] = image.rgba[source + 1];
      rgba[target + 2] = image.rgba[source + 2];
      rgba[target + 3] = image.rgba[source + 3];
    }
  }
  return {
    width: targetWidth,
    height: targetHeight,
    rgba,
    fit: { sourceWidth, sourceHeight, drawWidth, drawHeight, offsetX, offsetY, scale }
  };
}

function mergeInterfaceScenePakEntries(modRoot, entries, removeNames = []) {
  const cleanEntries = (entries || []).filter((entry) => entry && entry.name && entry.data);
  const cleanRemoveNames = [...new Set((removeNames || [])
    .filter(Boolean)
    .map((name) => String(name).replace(/\\/g, '/').replace(/^\/+/, '')))];
  if (!cleanEntries.length && !cleanRemoveNames.length) return null;
  const interfaceArchivePath = path.join(path.resolve(modRoot), 'resource', 'interface', 'scene.pak');
  const byName = new Map();
  if (fs.existsSync(interfaceArchivePath)) {
    const archive = new PakArchive(interfaceArchivePath);
    try {
      for (const entry of archive.list('').filter((candidate) => !candidate.isDirectory)) {
        byName.set(entry.name, archive.read(entry.name));
      }
    } finally {
      archive.close();
    }
  }
  for (const name of cleanRemoveNames) byName.delete(name);
  for (const entry of cleanEntries) {
    byName.set(String(entry.name).replace(/\\/g, '/').replace(/^\/+/, ''), Buffer.from(entry.data));
  }
  const packed = writeStoredZip(
    interfaceArchivePath,
    [...byName.entries()].map(([name, data]) => ({ name, data }))
  );
  return {
    archiveFile: path.relative(path.resolve(modRoot), interfaceArchivePath).replace(/\\/g, '/'),
    archiveEntries: packed.entries
  };
}

function mergeStoredZipEntries(archivePath, entries, removeNames = []) {
  const cleanEntries = (entries || []).filter((entry) => entry && entry.name && entry.data);
  const cleanRemoveNames = [...new Set((removeNames || [])
    .filter(Boolean)
    .map((name) => String(name).replace(/\\/g, '/').replace(/^\/+/, '')))];
  if (!cleanEntries.length && !cleanRemoveNames.length) return null;
  const byName = new Map();
  if (fs.existsSync(archivePath)) {
    const archive = new PakArchive(archivePath);
    try {
      for (const entry of archive.list('').filter((candidate) => !candidate.isDirectory)) {
        byName.set(entry.name, archive.read(entry.name));
      }
    } finally {
      archive.close();
    }
  }
  for (const name of cleanRemoveNames) byName.delete(name);
  for (const entry of cleanEntries) {
    byName.set(String(entry.name).replace(/\\/g, '/').replace(/^\/+/, ''), Buffer.from(entry.data));
  }
  return writeStoredZip(
    archivePath,
    [...byName.entries()].map(([name, data]) => ({ name, data }))
  );
}

function stagePlayableUnitIcons(paths, ir, aliases = []) {
  const profile = findSprocketProfileIcon(ir);
  if (!profile) {
    return {
      found: false,
      source: null,
      generated: [],
      aliases: []
    };
  }
  const source = decodePng(fs.readFileSync(profile.sourcePath));
  const icon = resizeImageFit(source, UNIT_ICON_WIDTH, UNIT_ICON_HEIGHT);
  const smallIcon = resizeImageFit(source, UNIT_ICON_SMALL_WIDTH, UNIT_ICON_SMALL_HEIGHT);
  const portrait = resizeImageFit(source, SQUAD_PORTRAIT_WIDTH, SQUAD_PORTRAIT_HEIGHT);
  const encoded = encodeUnitIconTga(icon);
  const encodedSmall = encodeUnitIconTga(smallIcon);
  const encodedPortrait = encodePng(portrait);
  const iconAliases = uniqueNormalized([
    paths && paths.entityId,
    ir && ir.identity && entitySlug(ir.identity.name),
    ...aliases
  ]);
  fs.mkdirSync(paths.unitIconDirectory, { recursive: true });
  fs.mkdirSync(paths.unitIconSmallDirectory, { recursive: true });
  fs.mkdirSync(paths.squadPortraitDirectory, { recursive: true });
  const generated = [];
  const packedEntries = [];
  const removePackedEntries = [];
  const written = new Set();
  for (const alias of iconAliases) {
    for (const suffix of ['00', '01', '02', '03']) {
      const baseName = `${alias}_${suffix}`;
      const resources = [
        {
          kind: 'unit_icon',
          directory: paths.unitIconDirectory,
          scenePath: 'scene/unit_icon',
          vfsRoot: '/interface/scene/unit_icon',
          fileName: `${baseName}.tga`,
          data: encoded,
          width: icon.width,
          height: icon.height
        },
        {
          kind: 'unit_icon_small',
          directory: paths.unitIconSmallDirectory,
          scenePath: 'scene/unit_icon_small',
          vfsRoot: '/interface/scene/unit_icon_small',
          fileName: `${baseName}.tga`,
          data: encodedSmall,
          width: smallIcon.width,
          height: smallIcon.height
        },
        {
          kind: 'portrait_squad',
          directory: paths.squadPortraitDirectory,
          scenePath: 'scene/portrait_squad',
          vfsRoot: '/interface/scene/portrait_squad',
          fileName: `${baseName}.png`,
          data: encodedPortrait,
          width: portrait.width,
          height: portrait.height
        }
      ];
      const stalePortraitTga = path.join(paths.squadPortraitDirectory, `${baseName}.tga`);
      if (fs.existsSync(stalePortraitTga)) fs.unlinkSync(stalePortraitTga);
      removePackedEntries.push(`scene/portrait_squad/${baseName}.tga`);
      for (const resource of resources) {
        const target = path.join(resource.directory, resource.fileName);
        const key = path.resolve(target).toLowerCase();
        if (written.has(key)) continue;
        fs.writeFileSync(target, resource.data);
        written.add(key);
        packedEntries.push({
          name: `${resource.scenePath}/${resource.fileName}`,
          data: resource.data
        });
        generated.push({
          kind: resource.kind,
          alias,
          suffix,
          fileName: resource.fileName,
          width: resource.width,
          height: resource.height,
          vfs: `${resource.vfsRoot}/${alias}_${suffix}`,
          path: target
        });
      }
    }
  }
  const packed = mergeInterfaceScenePakEntries(paths.root, packedEntries, removePackedEntries);
  return {
    found: true,
    source: profile,
    image: {
      sourceWidth: source.width,
      sourceHeight: source.height,
      width: icon.width,
      height: icon.height,
      fit: icon.fit,
      smallWidth: smallIcon.width,
      smallHeight: smallIcon.height,
      smallFit: smallIcon.fit,
      portraitWidth: portrait.width,
      portraitHeight: portrait.height,
      portraitFit: portrait.fit
    },
    aliases: iconAliases,
    generated,
    packed
  };
}

function stagePlayableVisualAssets(paths, visual) {
  const sourceDirectory = path.join(
    paths.root,
    'resource',
    'entity',
    '-vehicle',
    's2g',
    'development',
    visual.entityId
  );
  const modelFileName = `${visual.entityId}.mdl`;
  const sourceModel = path.join(sourceDirectory, modelFileName);
  if (!fs.existsSync(sourceModel)) {
    const installedModel = path.join(paths.entityDirectory, modelFileName);
    if (fs.existsSync(installedModel)) {
      const destroyedModelFileNames = createDestroyedVisualModels(paths.entityDirectory, modelFileName);
      return {
        modelFileName,
        destroyedModelFileNames,
        sourceDirectory: paths.entityDirectory,
        copied: []
      };
    }
    throw new Error(`Playable generation requires the visual model ${sourceModel}.`);
  }
  fs.rmSync(paths.entityDirectory, { recursive: true, force: true });
  fs.mkdirSync(paths.entityDirectory, { recursive: true });
  const copyTree = (sourcePath, targetPath) => {
    const stat = fs.statSync(sourcePath);
    if (!stat.isDirectory()) {
      fs.copyFileSync(sourcePath, targetPath);
      return;
    }
    fs.mkdirSync(targetPath, { recursive: true });
    for (const child of fs.readdirSync(sourcePath)) {
      copyTree(path.join(sourcePath, child), path.join(targetPath, child));
    }
  };
  const copied = [];
  for (const entry of fs.readdirSync(sourceDirectory, { withFileTypes: true })) {
    if (entry.isFile() && entry.name.toLowerCase().endsWith('.def')) continue;
    const sourcePath = path.join(sourceDirectory, entry.name);
    const targetPath = path.join(paths.entityDirectory, entry.name);
    copyTree(sourcePath, targetPath);
    copied.push(entry.name);
  }
  const destroyedModelFileNames = createDestroyedVisualModels(paths.entityDirectory, modelFileName);
  return { modelFileName, destroyedModelFileNames, sourceDirectory, copied };
}

function createDestroyedVisualModels(entityDirectory, modelFileName) {
  const modelPath = path.join(entityDirectory, modelFileName);
  if (!fs.existsSync(modelPath)) return {};
  const modelSource = fs.readFileSync(modelPath, 'utf8');
  const variants = {};
  for (const suffix of ['x', 'xx']) {
    const materialName = `s2g_vehicle_${suffix}.mtl`;
    if (!fs.existsSync(path.join(entityDirectory, materialName))) continue;
    const replacements = new Map();
    const variantModel = modelSource.replace(/"([^"]+\.ply)"/g, (match, fileName) => {
      if (replacements.has(fileName)) return `"${replacements.get(fileName)}"`;
      const sourcePath = path.join(entityDirectory, fileName);
      if (!fs.existsSync(sourcePath)) return match;
      let parsed;
      try {
        parsed = parseEply(fs.readFileSync(sourcePath));
      } catch (_) {
        return match;
      }
      const material = parsed.materials && parsed.materials[0] && parsed.materials[0].name;
      if (!['s2g_vehicle.mtl','s2g_coat.mtl','s2g_barrel.mtl'].includes(material)) return match;
      const mesh = {
        material: material === 's2g_vehicle.mtl' ? materialName : material.slice(0,-4) + '_' + suffix + '.mtl',
        skin: parsed.skin,
        vertices: parsed.vertices.map((vertex) => {
          const result = {
            position: [...vertex.position],
            normal: [...vertex.normal],
            uv: [...vertex.uv]
          };
          if (vertex.tangent) result.tangent = [...vertex.tangent];
          if (parsed.skin) {
            result.skinWeight = vertex.skinWeight;
            result.boneIndices = [...vertex.boneIndices];
          }
          return result;
        }),
        indices: [...parsed.indices]
      };
      const parsedPath = path.parse(fileName);
      const variantFileName = `${parsedPath.name}_${suffix}${parsedPath.ext}`;
      fs.writeFileSync(path.join(entityDirectory, variantFileName), encodeEply(mesh));
      replacements.set(fileName, variantFileName);
      return `"${variantFileName}"`;
    });
    const parsedModel = path.parse(modelFileName);
    const variantModelName = `${parsedModel.name}_${suffix}${parsedModel.ext}`;
    fs.writeFileSync(path.join(entityDirectory, variantModelName), normalizeSdlNumbers(variantModel), 'utf8');
    variants[suffix] = variantModelName;
  }
  return variants;
}

function playableGunProfileFromMatch(match, referenceIndex = null, rank = 1, fallbackMethod = 'direct native gun match without a vanilla vehicle proxy') {
  if (!match || !match.reference) return null;
  const filling = match.reference.filling;
  const indexedShellIds = referenceIndex
    ? (referenceIndex.shells || [])
      .map((shell) => shell.id)
      .filter((id) => filling && String(id).startsWith(`${filling}.`))
    : [];
  const shellIds = match.reference.shellIds && match.reference.shellIds.length
    ? match.reference.shellIds
    : indexedShellIds;
  const ammunitionTypes = shellIds.length
    ? [...new Set(shellIds.map((id) => String(id).split('.').pop()))]
    : match.reference.ammunitionTypes;
  return {
    matchedGunId: match.gunId,
    matchedGun: {
      id: match.reference.id,
      machineGun: match.reference.machineGun,
      magazineRounds: match.reference.magazineRounds || 1,
      filling,
      ammunitionTypes,
      shellIds
    },
    gunMatchScore: match.score,
    gunMatchRank: rank,
    fallbackMethod
  };
}

function selectedGunOverride(overrides, weaponIndex) {
  const entries = overrides && Array.isArray(overrides.cannons) ? overrides.cannons : [];
  const entry = entries.find((candidate) => Number(candidate.weaponIndex) === Number(weaponIndex));
  if (!entry) return null;
  const selected = entry.selectedGunId || entry.gunId || entry.matchedGunId;
  return selected ? String(selected) : null;
}

function selectPlayableGunMatch(weaponReport, weaponIndex, selectedGunId = null) {
  const matches = weaponReport && Array.isArray(weaponReport.matches) ? weaponReport.matches : [];
  if (!matches.length) throw new Error(`No GoH gun match for Sprocket cannon ${weaponIndex + 1}.`);
  if (!selectedGunId) return { match: matches[0], rank: 1 };
  const rank = matches.findIndex((match) => String(match.gunId) === String(selectedGunId));
  if (rank >= 0) return { match: matches[rank], rank: rank + 1 };
  const error = new Error(
    `Selected GoH gun ${selectedGunId} is not in the current top ${matches.length} matches for Sprocket cannon ${weaponIndex + 1}.`
  );
  error.code = 'S2G_GUN_SELECTION_INVALID';
  error.availableGunIds = matches.map((match) => match.gunId);
  throw error;
}

function resolvePlayableGun(ir, proxy = {}, referenceIndex = null, override = null) {
  if (referenceIndex) {
    const selectedGunId = override && (override.selectedGunId || override.gunId || override.matchedGunId) || null;
    const report = matchVehicleGuns(ir, referenceIndex, selectedGunId ? 5 : 1);
    const selected = selectPlayableGunMatch(report.weapons[0], 0, selectedGunId);
    return {
      ...proxy,
      ...playableGunProfileFromMatch(
        selected.match,
        referenceIndex,
        selected.rank,
        proxy.fallbackMethod || 'direct native gun match without a vanilla vehicle proxy'
      )
    };
  }
  if (proxy.matchedGunId && proxy.matchedGun) return proxy;
  throw new Error('Playable generation requires a matched GoH gun reference or a current GoH reference index.');
}

function resolvePlayableGuns(ir, proxy = {}, referenceIndex = null, overrides = {}) {
  if (!(ir.weapons || []).length) return [];
  if (!referenceIndex) return [resolvePlayableGun(ir, proxy, null)];
  const report = matchVehicleGuns(ir, referenceIndex, 5);
  return report.weapons.map((weaponReport, index) => {
    const selected = selectPlayableGunMatch(weaponReport, index, selectedGunOverride(overrides, index));
    return playableGunProfileFromMatch(selected.match, referenceIndex, selected.rank);
  });
}

function sharedMountCannonProfile(ir, visual) {
  const weapons = ir.weapons || [];
  const rig = visual && visual.riggedVisual && visual.riggedVisual.primaryRig;
  const rigPlan = visual && visual.riggedVisual && visual.riggedVisual.weaponRigPlan;
  const muzzles = visual && visual.sprocketWeapons && visual.sprocketWeapons.muzzles || [];
  if (!weapons.length) return { supported: true, reason: 'source vehicle has no cannon', weapons: [] };
  if (!rig) return { supported: false, reason: 'primary rig unavailable', weapons: [] };
  if (rigPlan && rigPlan.profile === 'MULTI_TURRET') {
    const plannedByObject = new Map(rigPlan.turrets.flatMap((turret) =>
      turret.guns.map((gun) => [Number(gun.weaponObjectVuid), { turret, gun }])
    ));
    const profiles = weapons.map((weapon, index) => {
      const planned = plannedByObject.get(Number(weapon.objectVuid));
      const muzzle = muzzles.find((entry) => Number(entry.objectVuid) === Number(weapon.objectVuid));
      return {
        index: index + 1,
        objectVuid: weapon.objectVuid,
        place: planned && planned.gun.place || (index === 0 ? 'gun' : `gun${index + 1}`),
        foresightBone: planned && planned.gun.foresightBone || muzzle && muzzle.foresightBone || `foresight${index + 1}`,
        mountProfile: weapon.mountProfile,
        independentRig: true,
        turretIndex: planned && planned.turret.index || null,
        turretBone: planned && planned.turret.bone || null,
        traverseDeg: planned && planned.turret.traverseDeg || null,
        gunBone: planned && planned.gun.bone || null,
        modelBone: planned && planned.gun.modelBone || null,
        elevationDeg: planned && planned.gun.elevationDeg || null
      };
    });
    return {
      supported: profiles.every((profile) => plannedByObject.has(Number(profile.objectVuid)) &&
        muzzles.some((entry) => Number(entry.objectVuid) === Number(profile.objectVuid))),
      reason: `${rigPlan.turretCount} independent turret rigs with ${profiles.length} cannon places`,
      ringObjectVuid: null,
      independentTurrets: true,
      turretCount: rigPlan.turretCount,
      weapons: profiles
    };
  }
  const primary = weapons.find((weapon) => Number(weapon.objectVuid) === Number(rig.weaponObjectVuid));
  if (!primary) return { supported: false, reason: 'primary cannon differs from the visual rig', weapons: [] };
  const primaryRing = primary.turretTraverseDeg && primary.turretTraverseDeg.ringObjectVuid;
  const sameMount = weapons.length === 1 || weapons.every((weapon) =>
    Number(weapon.turretTraverseDeg && weapon.turretTraverseDeg.ringObjectVuid) === Number(primaryRing)
  );
  if (!sameMount) return { supported: false, reason: 'independent cannon mounts require separate rigs', weapons: [] };
  const profiles = weapons.map((weapon, index) => {
    const muzzle = muzzles.find((entry) => Number(entry.objectVuid) === Number(weapon.objectVuid));
    return {
      index: index + 1,
      objectVuid: weapon.objectVuid,
      place: index === 0 ? 'gun' : `gun${index}`,
      foresightBone: muzzle && muzzle.foresightBone || `foresight${index + 1}`,
      mountProfile: weapon.mountProfile
    };
  });
  return {
    supported: profiles.every((profile) => muzzles.some((entry) => entry.foresightBone === profile.foresightBone)),
    reason: profiles.length > 1 ? 'all cannons share the primary turret ring and gun bone' : 'single cannon',
    ringObjectVuid: primaryRing,
    weapons: profiles
  };
}

function clamp(value, min = 5, max = 300) {
  return Math.max(min, Math.min(max, Number(value)));
}

function sprocketFuelProfile(ir, visual) {
  const sourceTanks = ir.mobility && ir.mobility.fuelTanks || [];
  const partInstances = visual && visual.sprocketAccessories &&
    visual.sprocketAccessories.internal &&
    visual.sprocketAccessories.internal.instances || [];
  const partsByObject = new Map(partInstances
    .filter((instance) => instance.fuelTank)
    .map((instance) => [Number(instance.objectVuid), instance.fuelTank]));
  const tanks = sourceTanks.map((tank) => {
    const part = partsByObject.get(Number(tank.objectVuid)) || null;
    const base = part && Array.isArray(part.baseDimensionsM)
      ? part.baseDimensionsM.map(Number)
      : [1, 1, 1];
    const scale = Array.isArray(tank.transformScale)
      ? tank.transformScale.map(Number)
      : Array.isArray(tank.blueprintScale) ? tank.blueprintScale.map(Number) : [1, 1, 1];
    const dimensionsM = base.map((value, axis) => Math.abs(value * Number(scale[axis] || 0)));
    const shape = part && Number(part.shape) === 1 ? 'cylinder' : 'box';
    const shapeFactor = shape === 'cylinder' ? Math.PI / 4 : 1;
    const capacityLiters = dimensionsM.reduce((product, value) => product * value, 1) * 1000 * shapeFactor;
    return {
      objectVuid: tank.objectVuid,
      blueprintId: tank.blueprintId,
      partGuid: tank.partGuid,
      shape,
      shapeResolvedFromPart: Boolean(part),
      baseDimensionsM: base,
      transformScale: scale,
      dimensionsM,
      capacityLiters
    };
  }).filter((tank) => Number.isFinite(tank.capacityLiters) && tank.capacityLiters > 0);
  if (!tanks.length) {
    const sourceConsumptionLitersPerKm = 400 / 180;
    const consumptionLitersPerKm = sourceConsumptionLitersPerKm * GOH_FUEL_CONSUMPTION_MULTIPLIER;
    return {
      method: 'legacy fallback because the blueprint contains no resolvable fuel tank',
      capacityLiters: 400,
      sourceConsumptionLitersPerKm,
      gameplayConsumptionMultiplier: GOH_FUEL_CONSUMPTION_MULTIPLIER,
      consumptionLitersPerKm,
      rangeKm: 400 / consumptionLitersPerKm,
      gohRate: 10 * consumptionLitersPerKm,
      fuelType: 'diesel',
      tanks: []
    };
  }
  const capacityLiters = tanks.reduce((sum, tank) => sum + tank.capacityLiters, 0);
  const massKg = Number(ir.physical.massKg);
  const massResolved = Number.isFinite(massKg) && massKg > 0;
  const consumptionLitersPerKm = massResolved
    ? massKg * SPROCKET_FUEL_LITERS_PER_KG_METRE * 1000
    : capacityLiters / 180;
  const gameplayConsumptionLitersPerKm = consumptionLitersPerKm * GOH_FUEL_CONSUMPTION_MULTIPLIER;
  const rangeKm = capacityLiters / gameplayConsumptionLitersPerKm;
  return {
    method: massResolved
      ? 'Sprocket tank geometry and FuelConsumptionRules.FuelPerKilogramPerMetre, scaled for GoH gameplay visibility'
      : 'Sprocket tank geometry with 180 km fallback, scaled for GoH gameplay visibility because mass is unavailable',
    sourceConstantLitersPerKgMetre: SPROCKET_FUEL_LITERS_PER_KG_METRE,
    capacityLiters,
    sourceConsumptionLitersPerKm: consumptionLitersPerKm,
    gameplayConsumptionMultiplier: GOH_FUEL_CONSUMPTION_MULTIPLIER,
    consumptionLitersPerKm: gameplayConsumptionLitersPerKm,
    rangeKm,
    gohRate: gameplayConsumptionLitersPerKm * 10,
    fuelType: 'diesel',
    tanks
  };
}

function lowestPositive(values) {
  const resolved = (Array.isArray(values) ? values : [])
    .map(Number)
    .filter((value) => Number.isFinite(value) && value > 0);
  return resolved.length ? Math.min(...resolved) : null;
}

function gearedSpeedKph(rpm, gearRatio, finalDriveRatio, sprocketDiameterM) {
  if (![rpm, gearRatio, finalDriveRatio, sprocketDiameterM]
    .every((value) => Number.isFinite(Number(value)) && Number(value) > 0)) return null;
  const wheelRpm = Number(rpm) / (Number(gearRatio) * Number(finalDriveRatio));
  return wheelRpm * Math.PI * Number(sprocketDiameterM) * 60 / 1000;
}

function sprocketMobilityProfile(ir, proxy = {}) {
  const engine = ir.mobility && ir.mobility.engine || {};
  const transmission = ir.mobility && ir.mobility.transmission || {};
  const track = ir.mobility && ir.mobility.tracks && ir.mobility.tracks[0] || {};
  const belt = ir.mobility && ir.mobility.trackBelts && ir.mobility.trackBelts[0] || {};
  const sprocket = ir.mobility && ir.mobility.runningGear &&
    ir.mobility.runningGear.sprockets && ir.mobility.runningGear.sprockets[0] || {};
  const massKg = Number(ir.physical && ir.physical.massKg);
  const tonnes = massKg / 1000;
  const maxRpm = Number(engine.targetMaxRpm);
  const forwardGearRatio = lowestPositive(transmission.forwardRatios);
  const reverseGearRatio = lowestPositive(transmission.reverseRatios);
  const finalDriveRatio = Number(track.finalDriveRatio) > 0
    ? Number(track.finalDriveRatio)
    : Number(transmission.finalDriveRatio);
  const sprocketDiameterM = Number(sprocket.diameterM);
  const rawForwardKph = gearedSpeedKph(maxRpm, forwardGearRatio, finalDriveRatio, sprocketDiameterM);
  const rawReverseKph = gearedSpeedKph(maxRpm, reverseGearRatio, finalDriveRatio, sprocketDiameterM);
  const sourceSpeedResolved = Number.isFinite(rawForwardKph) && rawForwardKph > 0;
  const sourceReverseResolved = Number.isFinite(rawReverseKph) && rawReverseKph > 0;
  const speedKph = sourceSpeedResolved ? clamp(rawForwardKph, 3, 120) : 48;
  const reverseKph = sourceReverseResolved ? clamp(rawReverseKph, 2, 60) : 8;

  const maxInputTorqueNm = Number(transmission.maxInputTorque);
  const transmissionInstanceCount = Math.max(1, Number(transmission.instanceCount) || 1);
  const torqueAtPowerRpmFraction = Number(engine.torqueCoefficient);
  const sourcePowerHp = maxInputTorqueNm * transmissionInstanceCount *
    torqueAtPowerRpmFraction * maxRpm / NEWTON_METRE_RPM_PER_MECHANICAL_HP;
  const proxyPowerHp = Number(proxy.proxyPowerHp);
  const powerResolved = Number.isFinite(sourcePowerHp) && sourcePowerHp > 0;
  const powerHp = powerResolved
    ? sourcePowerHp
    : Number.isFinite(proxyPowerHp) && proxyPowerHp > 0 ? proxyPowerHp : Math.max(50, tonnes * 13);
  const powerToWeightHpPerTonne = Number.isFinite(tonnes) && tonnes > 0 ? powerHp / tonnes : 13;

  const trackWidthM = Number(belt.widthM);
  const contactLengthM = Number(track.contactLengthM);
  const contactAreaM2 = trackWidthM > 0 && contactLengthM > 0
    ? 2 * trackWidthM * contactLengthM
    : null;
  const groundPressureTonnesPerM2 = contactAreaM2 && tonnes > 0 ? tonnes / contactAreaM2 : null;
  const trackPerformance = groundPressureTonnesPerM2
    ? clamp(8 - groundPressureTonnesPerM2 * 0.45, 3, 8)
    : clamp(4 + (trackWidthM > 0 ? trackWidthM * 4 : 1), 3, 8);
  const lengthPenalty = contactLengthM > 3 ? (contactLengthM - 3) * 1.5 : 0;
  const widthBonus = trackWidthM > 0 ? trackWidthM * 5 : 1.5;
  const traverseDegPerSecond = clamp(
    12 + powerToWeightHpPerTonne * 1.3 + widthBonus - lengthPenalty,
    12,
    45
  );

  return {
    method: 'Sprocket engine, transmission ratios, final drive, drive sprocket and track footprint',
    speed: {
      forwardKph: speedKph,
      reverseKph,
      unclampedForwardKph: rawForwardKph,
      unclampedReverseKph: rawReverseKph,
      sourceResolved: sourceSpeedResolved && sourceReverseResolved,
      maxRpm,
      forwardGearRatio,
      reverseGearRatio,
      finalDriveRatio,
      sprocketDiameterM
    },
    engine: {
      powerHp,
      sourcePowerHp: powerResolved ? sourcePowerHp : null,
      powerToWeightHpPerTonne,
      maxInputTorqueNm,
      transmissionInstanceCount,
      torqueAtPowerRpmFraction,
      calculation: powerResolved
        ? 'maxInputTorque * transmissionInstanceCount * torqueCoefficient * targetMaxRpm / 7120.909'
        : 'proxy power-to-weight fallback'
    },
    terrain: {
      trackWidthM: Number.isFinite(trackWidthM) ? trackWidthM : null,
      contactLengthM: Number.isFinite(contactLengthM) ? contactLengthM : null,
      contactAreaM2,
      groundPressureTonnesPerM2,
      trackPerformance
    },
    traverseDegPerSecond
  };
}

const CREW_TEMPLATE_SLOTS = Object.freeze({
  crew_1_human: ['driver'],
  crew_2_human: ['gunner', 'driver'],
  crew_2_human_2: ['driver', 'commander'],
  crew_3_human: ['gunner', 'driver', 'charger'],
  crew_3_human_2: ['gunner', 'driver', 'commander'],
  crew_4_human: ['gunner', 'driver', 'charger', 'commander'],
  crew_4_human_2: ['gunner', 'driver', 'gunner3', 'commander'],
  crew_4_human_3: ['gunner', 'driver', 'gunner3', 'charger'],
  crew_5_human: ['gunner', 'driver', 'charger', 'gunner3', 'commander'],
  crew_5_human_2: ['gunner', 'driver', 'charger', 'charger2', 'commander'],
  crew_6_human: ['gunner', 'driver', 'charger', 'charger2', 'gunner3', 'commander'],
  crew_7_human: ['gunner', 'driver', 'charger', 'charger2', 'gunner3', 'charger3', 'commander']
});

function crewTemplateForRoles(crewCount, roleCounts) {
  if (crewCount === 2 && roleCounts.commander && !roleCounts.gunner) return 'crew_2_human_2';
  if (crewCount === 3 && roleCounts.commander && !roleCounts.loader) return 'crew_3_human_2';
  if (crewCount === 4 && roleCounts.radio_hull_gunner && roleCounts.commander && !roleCounts.loader) {
    return 'crew_4_human_2';
  }
  if (crewCount === 4 && roleCounts.radio_hull_gunner && roleCounts.loader && !roleCounts.commander) {
    return 'crew_4_human_3';
  }
  if (crewCount === 5 && roleCounts.assistant_loader && !roleCounts.radio_hull_gunner) {
    return 'crew_5_human_2';
  }
  return `crew_${crewCount}_human`;
}

function sprocketCrewProfile(ir) {
  const sourceSeats = (ir.crew && ir.crew.seats || []).filter((seat) => seat.occupied).slice(0, 7);
  const crewCount = Math.min(7, Math.max(
    1,
    sourceSeats.length || Number(ir.crew && ir.crew.occupiedSeatCount) || 1
  ));
  const roleCounts = sourceSeats.reduce((counts, seat) => {
    counts[seat.role] = (counts[seat.role] || 0) + 1;
    return counts;
  }, {});
  const template = crewTemplateForRoles(crewCount, roleCounts);
  const slots = CREW_TEMPLATE_SLOTS[template] || CREW_TEMPLATE_SLOTS[`crew_${crewCount}_human`] || ['driver'];
  const available = [...slots];
  const preferred = {
    driver: ['driver'],
    gunner: ['gunner'],
    loader: ['charger', 'charger2', 'charger3'],
    commander: ['commander'],
    radio_hull_gunner: ['gunner3'],
    assistant_loader: ['charger2', 'charger3', 'gunner3']
  };
  const assignments = sourceSeats.map((seat) => {
    const choices = preferred[seat.role] || [];
    const place = choices.find((candidate) => available.includes(candidate)) || available[0] || null;
    if (place) available.splice(available.indexOf(place), 1);
    return {
      objectVuid: seat.objectVuid,
      sourceRole: seat.role,
      roleSource: seat.roleSource,
      operatedComponents: seat.operatedComponents,
      inTurret: seat.inTurret,
      gohPlace: place,
      sourcePositionM: seat.worldPositionM || seat.transform.positionM,
      sourceLocalPositionM: seat.transform.positionM
    };
  });
  return {
    method: 'Sprocket operated behaviours mapped to native GoH tank crew places',
    count: crewCount,
    template,
    slots,
    roleCounts,
    assignments
  };
}

function crewVisorForPlace(place) {
  if (place === 'driver' || place === 'gunner3') return 'driver';
  if (place === 'gunner') return 'main';
  if (place === 'commander') return 'around';
  return 'main';
}

function crewDoorForPlace(place, index) {
  if (place === 'driver') return 'emit1';
  if (place === 'gunner' || place === 'commander') return 'emit2';
  return ['emit1', 'emit2', 'emit3', 'emit0'][index % 4];
}

function visibleCrewAnimationForPlace(place, door) {
  if (place === 'driver') return { left: 'driver', right: 'driver' };
  if (door === 'emit2') return { left: 'right', right: 'right' };
  return { left: 'left', right: 'left' };
}

function crewVisibilityOverrideMap(overrides = {}) {
  const entries = Array.isArray(overrides.crewVisibility)
    ? overrides.crewVisibility
    : Array.isArray(overrides.crew)
      ? overrides.crew
      : [];
  const byObjectVuid = new Map();
  const byPlace = new Map();
  for (const entry of entries) {
    const resolved = {
      visible: entry && entry.visible === true,
      required: !(entry && (entry.required === false || entry.mandatory === false || entry.passenger === true))
    };
    if (Number.isFinite(Number(entry && entry.objectVuid))) {
      byObjectVuid.set(Number(entry.objectVuid), resolved);
    }
    if (entry && entry.place) byPlace.set(String(entry.place), resolved);
  }
  return { byObjectVuid, byPlace, hasExplicit: byObjectVuid.size > 0 || byPlace.size > 0 };
}

function placementVisibleByOverride(placement, visibility) {
  if (visibility.byObjectVuid.has(Number(placement.objectVuid))) {
    return visibility.byObjectVuid.get(Number(placement.objectVuid)).visible === true;
  }
  if (visibility.byPlace.has(String(placement.place))) {
    return visibility.byPlace.get(String(placement.place)).visible === true;
  }
  // Same default as crewVisibilityRows in the UI. Explicit open seats still win.
  return false;
}

function placementRequiredByOverride(placement, visibility) {
  if (visibility.byObjectVuid.has(Number(placement.objectVuid))) {
    return visibility.byObjectVuid.get(Number(placement.objectVuid)).required !== false;
  }
  if (visibility.byPlace.has(String(placement.place))) {
    return visibility.byPlace.get(String(placement.place)).required !== false;
  }
  return true;
}

function nativeCrewPlacementProfile(crew, visual, overrides = {}) {
  const seats = visual && visual.crewSeatBones && Array.isArray(visual.crewSeatBones.seats)
    ? visual.crewSeatBones.seats
    : [];
  const byObjectVuid = new Map(seats.map((seat) => [Number(seat.objectVuid), seat]));
  const placements = (crew.assignments || []).map((assignment, index) => {
    const seat = byObjectVuid.get(Number(assignment.objectVuid));
    if (!seat || !seat.bone || !assignment.gohPlace) return null;
    return {
      objectVuid: assignment.objectVuid,
      sourceRole: assignment.sourceRole,
      place: assignment.gohPlace,
      bone: seat.bone,
      parentBone: seat.parentBone,
      door: crewDoorForPlace(assignment.gohPlace, index),
      visor: crewVisorForPlace(assignment.gohPlace),
      animation: visibleCrewAnimationForPlace(assignment.gohPlace, crewDoorForPlace(assignment.gohPlace, index)),
      group: 'crew'
    };
  });
  const complete = placements.length > 0 && placements.every(Boolean) &&
    placements.length === (crew.assignments || []).length;
  if (!complete) {
    return {
      enabled: false,
      reason: 'missing generated visual crew-seat bone for at least one occupied Sprocket seat',
      fallbackTemplate: crew.template,
      fileName: null,
      placements: []
    };
  }
  const visibility = crewVisibilityOverrideMap(overrides);
  const placementsWithMode = placements.map((placement) => ({
    ...placement,
    visible: placementVisibleByOverride(placement, visibility),
    required: placementRequiredByOverride(placement, visibility)
  }));
  const requiredPlacements = placementsWithMode.filter((placement) => placement.required);
  const passengerPlacements = placementsWithMode.filter((placement) => !placement.required);
  const visibleCrewPlacements = requiredPlacements.filter((placement) => placement.visible);
  const hiddenCrewPlacements = requiredPlacements.filter((placement) => !placement.visible);
  const visiblePassengerPlacements = passengerPlacements.filter((placement) => placement.visible);
  const hiddenPassengerPlacements = passengerPlacements.filter((placement) => !placement.visible);
  const passengerMacro = (name, visible) => [
    `(define "${name}"`,
    '  {placer',
    '    {place "%place"',
    '      {group "passenger"}',
    '      {visor "%visor"}',
    visible ? '      {linkbone "%bone"}' : null,
    visible ? '      {turnoff {sensor}}' : null,
    '    }',
    '  }',
    '  {boarder',
    '    {door "%door"}',
    '    {link "%door" "%place" {anm "%animation"} {forward putoff} {reverse puton}}',
    '  }',
    ')',
    ''
  ].filter((line) => line !== null).join('\n');
  const passengerCall = (macro, placement) =>
    `("${macro}" place(${placement.place}) bone(${placement.bone}) door(${placement.door}) ` +
    `visor(${placement.visor}) animation(${placement.animation.left}))`;
  const text = [
    '; Generated by S2G. Uses native GoH crew entities, not exported mannequin meshes.',
    '; The soldier model/faction/skin is the one actually ordered into the vehicle in-game.',
    '; Keep this inline in the vehicle .def: crew_human_visible_anm is defined by /properties/tank.ext.',
    '{boarder',
    '  {anm "driver"',
    '    {forward {begin "board_tank_left"} {end "pose_flak38-1_charger"}}',
    '    {reverse {end "emit_tank_1_hold"}}',
    '  }',
    '  {anm "left"',
    '    {forward {begin "board_tank_left"} {end "pose_vickers_gunlaeyr-R"}}',
    '    {reverse {end "emit_tank_1_hold"}}',
    '  }',
    '  {anm "right"',
    '    {forward {begin "board_tank_right"} {end "pose_vickers_gunlaeyr-R"}}',
    '    {reverse {end "emit_tank_1_hold"}}',
    '  }',
    '}',
    '',
    hiddenCrewPlacements.length ? [
      '(define "s2g_crew_human_hidden"',
      '  {placer',
      '    {place "%place" {group "crew"} {visor "%visor"}}',
      '  }',
      '  {boarder',
      '    {door "emit1"}',
      '    {door "emit2"}',
      '    {door "emit3"}',
      '    {door "emit0"}',
      '    {link "emit1" "%place" {anm "left"} {forward putoff} {reverse puton}}',
      '    {link "emit2" "%place" {anm "right"} {forward putoff} {reverse puton}}',
      '    {link "emit3" "%place" {anm "left"} {forward putoff} {reverse puton}}',
      '    {link "emit0" "%place" {anm "right"} {forward putoff} {reverse puton}}',
      '  }',
      ')',
      '',
      ...hiddenCrewPlacements.map((placement) =>
        `("s2g_crew_human_hidden" place(${placement.place}) visor(${placement.visor}))`
      ),
      ''
    ].join('\n') : null,
    hiddenPassengerPlacements.length ? [
      passengerMacro('s2g_passenger_human_hidden', false),
      ...hiddenPassengerPlacements.map((placement) => passengerCall('s2g_passenger_human_hidden', placement)),
      ''
    ].join('\n') : null,
    visiblePassengerPlacements.length ? [
      passengerMacro('s2g_passenger_human_visible', true),
      ...visiblePassengerPlacements.map((placement) => passengerCall('s2g_passenger_human_visible', placement)),
      ''
    ].join('\n') : null,
    ...visibleCrewPlacements.map((placement) =>
      `("crew_human_visible_anm" place(${placement.place}) door(${placement.door}) ` +
      `visor(${placement.visor}) anm_left(${placement.animation.left}) anm_right(${placement.animation.right}))`
    ),
    ''
  ].filter((line) => line !== null).join('\n');
  return {
    enabled: true,
    method: 'inline native GoH crew placer bound to generated Sprocket seat bones',
    delivery: 'inline_def_after_tank_ext',
    fileName: null,
    fallbackTemplate: crew.template,
    visibilityMode: visibility.hasExplicit ? 'user_configured_per_seat' : 'legacy_non_driver_visible',
    requiredMode: visibility.hasExplicit ? 'user_configured_per_seat' : 'all_required',
    hiddenPlaces: hiddenCrewPlacements.map((placement) => placement.place),
    visiblePlaces: [...visibleCrewPlacements, ...visiblePassengerPlacements].map((placement) => placement.place),
    passengerPlaces: passengerPlacements.map((placement) => placement.place),
    requiredPlaces: requiredPlacements.map((placement) => placement.place),
    placements: placementsWithMode,
    text
  };
}

function distance3(left, right) {
  if (!Array.isArray(left) || !Array.isArray(right)) return Number.POSITIVE_INFINITY;
  return Math.hypot(...left.map((value, axis) => Number(value) - Number(right[axis])));
}

function sprocketSecondaryWeaponProfile(visual, crew) {
  const instances = visual && visual.sprocketAccessories && visual.sprocketAccessories.instances || [];
  const eligibleCrew = crew.assignments.filter((assignment) =>
    assignment.sourceRole !== 'driver' && assignment.gohPlace !== 'driver'
  );
  const weapons = instances
    .filter((instance) => instance.secondaryWeapon)
    .sort((left, right) => Number(left.secondaryWeapon.index) - Number(right.secondaryWeapon.index))
    .map((instance) => {
      const source = instance.secondaryWeapon;
      const rankedCrew = eligibleCrew
        .map((assignment) => ({
          assignment,
          distanceM: distance3(source.worldPositionM, assignment.sourcePositionM)
        }))
        .sort((left, right) => left.distanceM - right.distanceM);
      const operator = rankedCrew[0] || null;
      return {
        index: source.index,
        sourceObjectVuid: instance.objectVuid,
        sourcePartGuid: instance.partGuid,
        sourcePartName: instance.partName,
        kind: source.kind,
        caliberMm: source.caliberMm,
        mount: source.mount,
        rigRole: source.rigRole,
        gohWeaponId: source.gohWeaponId,
        initialFilling: source.initialFilling,
        beltRounds: source.beltRounds,
        ammoInventoryItem: source.ammoInventoryItem,
        reserveRounds: source.reserveRounds,
        place: source.place,
        foresightBone: source.foresightBone,
        nativeForesightAlias: source.nativeForesightAlias || null,
        yawBone: source.yawBone,
        pitchBone: source.pitchBone,
        yawLimitsDeg: source.yawLimitsDeg,
        pitchLimitsDeg: source.pitchLimitsDeg,
        assetFileName: source.assetFileName,
        sourcePositionM: source.worldPositionM,
        operator: operator ? {
          sourceSeatObjectVuid: operator.assignment.objectVuid,
          sourceRole: operator.assignment.sourceRole,
          gohPlace: operator.assignment.gohPlace,
          distanceM: operator.distanceM
        } : null,
        operable: Boolean(operator)
      };
    });
  return {
    method: 'Sprocket MG part GUID and nearest non-driver occupied crew seat',
    count: weapons.length,
    operableCount: weapons.filter((weapon) => weapon.operable).length,
    weapons
  };
}

function crewOperatorForAssignment(assignment, sourcePositionM) {
  if (!assignment) return null;
  return {
    sourceSeatObjectVuid: assignment.objectVuid,
    sourceRole: assignment.sourceRole,
    gohPlace: assignment.gohPlace,
    distanceM: distance3(sourcePositionM, assignment.sourcePositionM)
  };
}

function preferredVehicleFlameOperator(weapon, crew) {
  const assignments = crew && Array.isArray(crew.assignments) ? crew.assignments : [];
  const gunner3 = assignments.find((assignment) => assignment.gohPlace === 'gunner3');
  if (gunner3) return crewOperatorForAssignment(gunner3, weapon.sourcePositionM);
  return weapon.operator || null;
}

function sprocketSmokeLauncherProfile(visual) {
  const launchers = (visual && visual.sprocketAccessories && visual.sprocketAccessories.instances || [])
    .filter((instance) => /smoke.*launcher|launcher.*smoke/i.test(String(instance.partName || '')));
  const german = launchers.some((instance) => /german/i.test(String(instance.partName || '')));
  const grenadesPerLauncher = 3;
  const shotBones = launchers.flatMap((instance, launcherIndex) =>
    Array.from({ length: grenadesPerLauncher }, (_unused, tubeIndex) => ({
      bone: `smoke_shot${launcherIndex * grenadesPerLauncher + tubeIndex + 1}`,
      fxBone: `fxsmoke_shot${launcherIndex * grenadesPerLauncher + tubeIndex + 1}`,
      tubeIndex: tubeIndex + 1,
      objectVuid: instance.objectVuid
    }))
  );
  return {
    enabled: launchers.length > 0,
    method: 'Sprocket smoke-launcher accessory objects mapped to native GoH smokescreen inventory and model smoke_shot bones',
    launcherCount: launchers.length,
    grenadesPerLauncher,
    totalGrenades: launchers.length * grenadesPerLauncher,
    item: german ? 'nbks grenade' : 'no8_smoke grenade',
    itemTags: german ? 'grenade nbks' : 'grenade no8_smoke',
    cooldownSeconds: 5,
    fixedRangeM: 35,
    shotBones,
    launchers: launchers.map((instance, launcherIndex) => ({
      objectVuid: instance.objectVuid,
      partName: instance.partName,
      rigRole: instance.role,
      surfaceAttachment: instance.surfaceAttachment || null,
      shotBones: shotBones
        .filter((entry) => Number(entry.objectVuid) === Number(instance.objectVuid))
        .map((entry) => entry.bone),
      fxBones: shotBones
        .filter((entry) => Number(entry.objectVuid) === Number(instance.objectVuid))
        .map((entry) => entry.fxBone),
      launcherIndex: launcherIndex + 1
    }))
  };
}

function smokeScreenDefinition(profile) {
  if (!profile || !profile.enabled) return '';
  return `  {extender "smokescreen"
    {cooldown ${profile.cooldownSeconds}}
    {itemTags "${profile.itemTags}"}
  }`;
}

function engineSoundCatalog(vehicleType = null) {
  const normalizedType = vehicleType ? normalizeVehicleType(vehicleType) : null;
  return ENGINE_SOUND_OPTIONS.map((entry) => ({
    macro: entry.macro,
    engineBase: entry.engineBase,
    label: entry.label,
    recommendedFor: [...entry.recommendedFor],
    recommended: normalizedType ? entry.recommendedFor.includes(normalizedType) : false
  }));
}

function normalizeEngineSoundOverride(value) {
  if (value === undefined || value === null) return null;
  const raw = typeof value === 'string'
    ? value
    : value.macro || value.engineSound || value.sound || value.id || '';
  const macro = String(raw)
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_]+/g, '');
  if (!macro || macro === 'auto' || macro === 'default') return null;
  const option = ENGINE_SOUND_BY_MACRO.get(macro);
  if (!option) {
    const error = new Error(`Unsupported engine sound macro "${raw}".`);
    error.code = 'S2G_ENGINE_SOUND_UNSUPPORTED';
    error.supportedMacros = engineSoundCatalog().map((entry) => entry.macro);
    throw error;
  }
  return option;
}

function engineSoundProfile(fuel = null, vehicleProfile = null, override = null) {
  const fuelType = String(fuel && fuel.fuelType || 'diesel').trim().toLowerCase() === 'fuel'
    ? 'fuel'
    : 'diesel';
  const selected = normalizeEngineSoundOverride(override);
  const engineBase = selected ? selected.engineBase : fuelType === 'fuel' ? 'pz4' : 't34';
  const rotateTurret = vehicleProfile && vehicleProfile.props === 'heavy'
    ? 'vehicle/turret/handcrank/handcrank_heavy'
    : 'vehicle/turret/handcrank/handcrank_light';
  const macro = `${engineBase}_sound`;
  return {
    enabled: true,
    method: selected
      ? 'vanilla GoH interaction_entity engine sound macro selected by user loadout'
      : 'vanilla GoH interaction_entity engine sound macro selected by mobility fuel type',
    fuelType,
    engineBase,
    macro,
    label: selected ? selected.label : fuelType === 'fuel' ? 'Auto essence moyen (Panzer IV)' : 'Auto diesel moyen (T-34)',
    selection: selected ? selected.macro : 'auto',
    props: ['engine', fuelType],
    links: {
      engineStart: `vehicle/engine/${engineBase}/start`,
      engineStop: `vehicle/engine/${engineBase}/stop`,
      engineIdle: `vehicle/engine/${engineBase}/idle`,
      engineFull: `vehicle/engine/${engineBase}/full`,
      exhaust: `vehicle/engine/${engineBase}/exhaust`,
      move: `vehicle/tracks/${engineBase}`,
      brake: 'vehicle/wheels/brake',
      rotateTurret,
      rotateGun: 'vehicle/turret/gun/gun_vertical'
    }
  };
}

function engineSoundDefinition(profile) {
  // Important: GoH crashes when an `on "add_movement_sound"` block is placed
  // directly at game_entity root in generated playable vehicle definitions.
  // The actual sound macro is emitted in resource/set/interaction_entity/s2g/
  // generated.inc, matching vanilla tank-specifics.inc usage.
  void profile;
  return '';
}

function secondaryWeaponProps(profile) {
  const weapons = profile && Array.isArray(profile.weapons) ? profile.weapons : [];
  const props = [];
  if (weapons.some((weapon) => weapon.operable && String(weapon.gohSetCategory || '').toLowerCase() === 'flame')) {
    props.push('flame');
  }
  return props;
}

function vehicleProps(profile, smokeLaunchers = null, engineSound = engineSoundProfile(), secondaryWeapons = null) {
  const props = [
    ...(profile && Array.isArray(profile.extraProps) ? profile.extraProps : []),
    profile && profile.props || 'medium',
    'vision_lev04',
    'muzzle_75mm_76mm',
    ...(engineSound && Array.isArray(engineSound.props) ? engineSound.props : ['engine', 'diesel']),
    ...secondaryWeaponProps(secondaryWeapons)
  ];
  if (smokeLaunchers && smokeLaunchers.enabled) {
    props.push('smoke', '4in_2x');
  }
  return [...new Set(props)].map((prop) => `"${prop}"`).join(' ');
}

function isFlameWeapon(weapon) {
  return String(weapon && weapon.gohSetCategory || '').toLowerCase() === 'flame';
}

function secondaryWeaponRuntimePlace(profile, weapon) {
  if (!isFlameWeapon(weapon)) return weapon.place;
  const operable = profile && Array.isArray(profile.weapons)
    ? profile.weapons.filter((entry) => entry.operable)
    : [];
  const flameIndex = operable
    .filter((entry) => isFlameWeapon(entry))
    .findIndex((entry) => entry === weapon || Number(entry.sourceObjectVuid) === Number(weapon.sourceObjectVuid));
  return `flamer${Math.max(0, flameIndex) + 1}`;
}

function secondaryWeaponRuntimeForesight(weapon) {
  if (isFlameWeapon(weapon)) return weapon.nativeForesightAlias || 'foresight4';
  return weapon.foresightBone;
}

function secondaryWeaponControlBlock(weapon) {
  if (isFlameWeapon(weapon)) {
    return weapon.mount === 'coaxial'
      ? `\n      {basic}\n      {ai_in_manual}`
      : `\n      ("abm_mgun")\n      {basic}`;
  }
  return `\n      ("abm_mgun")\n      {basic}\n      {ai_in_manual}`;
}

function secondaryWeaponDefinition(profile) {
  return profile.weapons.filter((weapon) => weapon.operable).map((weapon) => {
    const filling = weapon.initialFilling
      ? `filling "${weapon.initialFilling}" ${weapon.beltRounds}`
      : 'filled';
    const isFlame = isFlameWeapon(weapon);
    const type = isFlame
      ? (weapon.mount === 'coaxial' ? 'coaxial_flamer' : 'secondary_flamer')
      : weapon.weaponType || (weapon.mount === 'roof'
      ? 'aa'
      : weapon.mount === 'coaxial' ? 'coaxial' : 'hull');
    const controls = secondaryWeaponControlBlock(weapon);
    const foresight = secondaryWeaponRuntimeForesight(weapon);
    return `    {place "${secondaryWeaponRuntimePlace(profile, weapon)}"
      {type "${type}"}
      {weapon "${weapon.gohWeaponId}" ${filling}}
      {foresight "${foresight}"}
      {gunner "${weapon.operator.gohPlace}"}
      {charger "${weapon.operator.gohPlace}"}${controls}
    }`;
  }).join('\n');
}

function escapeRegExp(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function flameWeaponInteractionSettings(weapon) {
  const weaponId = String(weapon && weapon.gohWeaponId || '').toLowerCase();
  if (weaponId.includes('croc')) {
    return {
      view: 'flamer_fire_croc',
      macro: 'flame_weapon_1x_shot',
      rangeM: 80,
      speed: 45
    };
  }
  if (weaponId.includes('ato')) {
    return {
      view: 'flamer_fire_tank',
      macro: 'flame_weapon',
      rangeM: 80,
      speed: 45
    };
  }
  return {
    view: 'flamer_fire_tank',
    macro: 'flame_weapon',
    rangeM: 55,
    speed: 40
  };
}

function flameForesightIndex(foresight) {
  const match = String(foresight || '').match(/^foresight(\d+)$/i);
  return match ? Math.max(1, Number(match[1]) || 4) : 4;
}

function flameInteractionProfiles(profile) {
  return (profile && Array.isArray(profile.weapons) ? profile.weapons : [])
    .filter((weapon) => weapon.operable && isFlameWeapon(weapon))
    .map((weapon) => {
      const foresight = secondaryWeaponRuntimeForesight(weapon);
      return {
        sourcePlace: weapon.place,
        place: secondaryWeaponRuntimePlace(profile, weapon),
        foresight,
        foresightIndex: flameForesightIndex(foresight),
        weaponId: weapon.gohWeaponId,
        ...flameWeaponInteractionSettings(weapon)
      };
    });
}

function flameInteractionBlock(entityId, secondaryWeapons) {
  const profiles = flameInteractionProfiles(secondaryWeapons);
  if (!profiles.length) return '';
  const viewLines = profiles
    .map((profile) => `\t\t{add_view "${profile.view}" "${profile.place}" "${profile.foresight}"}`)
    .join('\n');
  const macroLines = profiles
    .map((profile) => `\t("${profile.macro}" args ${profile.place} ${profile.rangeM} ${profile.foresightIndex} ${profile.speed})`)
    .join('\n');
  return `; BEGIN S2G ${entityId}
{"${entityId} tank"
\t{on spawn
${viewLines}
\t}
\t{on "_explosion"
\t\t{spawn "fuel_die"}
\t\t{blastwave c4 5 r0 4 r1 15}
\t\t{fire radius 5 time 15 heating 10}
\t}
${macroLines}
}
; END S2G ${entityId}
`;
}

function engineSoundInteractionProfile(engineSound) {
  if (!engineSound || engineSound.enabled === false) return null;
  const option = normalizeEngineSoundOverride(
    engineSound.macro || (engineSound.fuelType === 'fuel' ? 'pz4_sound' : 't34_sound')
  );
  if (!option) return null;
  return {
    macro: option.macro,
    engineBase: engineSound.engineBase || option.engineBase,
    fuelType: engineSound.fuelType || null
  };
}

function trackVisualHideProfile(visual) {
  void visual;
  return {
    enabled: false,
    method: 'disabled: rollback of generated track hide/show runtime hooks for playability',
    left: [],
    right: []
  };
}

function trackVisualBreakInteractionLines(trackVisual) {
  if (!trackVisual || !trackVisual.enabled) return [];
  const hideLines = (trackVisual.left || []).map((bone) => `\t\t\t{bone hide "${bone}"}`)
    .concat((trackVisual.right || []).map((bone) => `\t\t\t{bone hide "${bone}"}`));
  const showLines = (trackVisual.left || []).map((bone) => `\t\t\t{bone show "${bone}"}`)
    .concat((trackVisual.right || []).map((bone) => `\t\t\t{bone show "${bone}"}`));
  const hideLeft = (trackVisual.left || []).map((bone) => `\t\t\t{bone hide "${bone}"}`);
  const hideRight = (trackVisual.right || []).map((bone) => `\t\t\t{bone hide "${bone}"}`);
  const showLeft = (trackVisual.left || []).map((bone) => `\t\t\t{bone show "${bone}"}`);
  const showRight = (trackVisual.right || []).map((bone) => `\t\t\t{bone show "${bone}"}`);
  return [
    '\t{on break overload',
    '\t\t{if component "trackleft"',
    ...hideLeft,
    '\t\telse component "trackright"',
    ...hideRight,
    '\t\t}',
    '\t}',
    '\t{on repair overload',
    '\t\t{if component "trackleft"',
    ...showLeft,
    '\t\telse component "trackright"',
    ...showRight,
    '\t\t}',
    '\t}',
    '\t{on "spawn_no_crew"',
    ...showLines,
    '\t}',
    '\t{on spawn',
    ...showLines,
    '\t}'
  ].filter((line, index, lines) => {
    void lines;
    if (!hideLines.length && line.includes('break')) return false;
    return index >= 0;
  });
}

function playableInteractionBlock(entityId, definition) {
  const engineSound = engineSoundInteractionProfile(definition && definition.engineSound);
  const flameProfiles = flameInteractionProfiles(definition && definition.secondaryWeapons);
  const trackVisual = null;
  if (!engineSound && !flameProfiles.length) return '';
  const lines = [
    `; BEGIN S2G ${entityId}`,
    `{"${entityId} tank"`
  ];
  if (engineSound) lines.push(`\t("${engineSound.macro}")`);
  if (flameProfiles.length) {
    lines.push(
      '\t{on spawn',
      ...flameProfiles.map((profile) =>
        `\t\t{add_view "${profile.view}" "${profile.place}" "${profile.foresight}"}`),
      '\t}',
      '\t{on "_explosion"',
      '\t\t{spawn "fuel_die"}',
      '\t\t{blastwave c4 5 r0 4 r1 15}',
      '\t\t{fire radius 5 time 15 heating 10}',
      '\t}',
      ...flameProfiles.map((profile) =>
        `\t("${profile.macro}" args ${profile.place} ${profile.rangeM} ${profile.foresightIndex} ${profile.speed})`)
    );
  }
  lines.push(...trackVisualBreakInteractionLines(trackVisual));
  lines.push('}');
  lines.push(`; END S2G ${entityId}`);
  return `${lines.join('\n')}\n`;
}

function mergeGeneratedInteractionBlock(existingSource, entityId, block) {
  const marker = escapeRegExp(entityId);
  const pattern = new RegExp(`\\n?; BEGIN S2G ${marker}\\n[\\s\\S]*?; END S2G ${marker}\\n?`, 'g');
  const withoutCurrent = String(existingSource || '').replace(pattern, '').trimEnd();
  const nextBlock = String(block || '').trimEnd();
  if (!nextBlock) return withoutCurrent ? `${withoutCurrent}\n` : '';
  return withoutCurrent ? `${withoutCurrent}\n\n${nextBlock}\n` : `${nextBlock}\n`;
}

function readVanillaInteractionEntitySet(gohInstall) {
  if (!gohInstall) return DEFAULT_INTERACTION_ENTITY_SET;
  const archivePath = path.join(path.resolve(gohInstall), 'resource', 'gamelogic.pak');
  if (!fs.existsSync(archivePath)) return DEFAULT_INTERACTION_ENTITY_SET;
  const archive = new PakArchive(archivePath);
  try {
    const entry = 'set/interaction_entity/entity.set';
    if (!archive.has(entry)) return DEFAULT_INTERACTION_ENTITY_SET;
    return archive.readText(entry);
  } catch (error) {
    return DEFAULT_INTERACTION_ENTITY_SET;
  } finally {
    archive.close();
  }
}

function ensureS2gInteractionInclude(source) {
  const text = String(source || DEFAULT_INTERACTION_ENTITY_SET).trimEnd();
  if (text.includes(S2G_INTERACTION_INCLUDE)) return `${text}\n`;
  const closing = text.lastIndexOf('}');
  if (closing < 0 || !text.includes('{entities')) {
    return ensureS2gInteractionInclude(DEFAULT_INTERACTION_ENTITY_SET);
  }
  const before = text.slice(0, closing).trimEnd();
  const after = text.slice(closing);
  return `${before}\n\t${S2G_INTERACTION_INCLUDE}\n${after}\n`;
}

function writePlayableInteractionEntity(paths, definition, options = {}) {
  const block = playableInteractionBlock(paths.entityId, definition);
  const existingGenerated = fs.existsSync(paths.interactionGeneratedPath)
    ? fs.readFileSync(paths.interactionGeneratedPath, 'utf8')
    : '';
  const generated = mergeGeneratedInteractionBlock(existingGenerated, paths.entityId, block);
  const profiles = flameInteractionProfiles(definition.secondaryWeapons);
  const engineSound = engineSoundInteractionProfile(definition.engineSound);

  if (generated.trim()) {
    fs.mkdirSync(path.dirname(paths.interactionGeneratedPath), { recursive: true });
    fs.writeFileSync(paths.interactionGeneratedPath, normalizeSdlNumbers(generated), 'utf8');
    const entitySetSource = fs.existsSync(paths.interactionEntitySetPath)
      ? fs.readFileSync(paths.interactionEntitySetPath, 'utf8')
      : readVanillaInteractionEntitySet(options.gohInstall);
    fs.mkdirSync(path.dirname(paths.interactionEntitySetPath), { recursive: true });
    fs.writeFileSync(
      paths.interactionEntitySetPath,
      ensureS2gInteractionInclude(entitySetSource),
      'utf8'
    );
  } else if (existingGenerated) {
    fs.writeFileSync(paths.interactionGeneratedPath, '', 'utf8');
  }

  return {
    enabled: Boolean(engineSound || profiles.length),
    include: S2G_INTERACTION_INCLUDE,
    entitySetPath: path.relative(paths.root, paths.interactionEntitySetPath).replace(/\\/g, '/'),
    generatedPath: path.relative(paths.root, paths.interactionGeneratedPath).replace(/\\/g, '/'),
    engineSound,
    flameWeapons: profiles,
    trackBreakVisual: null
  };
}

function secondaryWeaponControllerDefinition(profile) {
  return profile.weapons.filter((weapon) => weapon.operable).map((weapon) => `  {bone "${weapon.yawBone}"
    {limits ${weapon.yawLimitsDeg.join(' ')}}
    {speed2 ${weapon.mount === 'roof' ? 45 : 25}}
  }
  {bone "${weapon.pitchBone}"
    {limits ${weapon.pitchLimitsDeg.join(' ')}}
    {speed2 ${weapon.mount === 'roof' ? 45 : 25}}
  }`).join('\n');
}

function secondaryWeaponTurretControllerDefinition(profile, rigPlan) {
  if (!profile || !Array.isArray(profile.weapons) || !rigPlan || !Array.isArray(rigPlan.turrets)) return '';
  const activeTurretRoles = new Set(profile.weapons
    .filter((weapon) => weapon && weapon.operable)
    .map((weapon) => String(weapon.rigRole || ''))
    .filter((role) => role === 'turret' || /^turret_\d+$/.test(role)));
  if (!activeTurretRoles.size) return '';
  return rigPlan.turrets
    .filter((turret) => turret && Array.isArray(turret.guns) && turret.guns.length === 0)
    .filter((turret) =>
      activeTurretRoles.has(`turret_${turret.index}`) ||
      (Number(turret.index) === 1 && activeTurretRoles.has('turret'))
    )
    .map((turret) => {
      const traverse = turret.traverseDeg || {};
      const min = Number.isFinite(Number(traverse.min)) ? Number(traverse.min) : -180;
      const max = Number.isFinite(Number(traverse.max)) ? Number(traverse.max) : 180;
      return `  {bone "${turret.bone}"
    {limits ${min} ${max}}
    ("turret_medium" power_traverse(24))
  }`;
    })
    .join('\n');
}

function secondaryWeaponMantletControllerDefinition(profile, rigPlan) {
  if (!profile || !Array.isArray(profile.weapons) || !rigPlan || !Array.isArray(rigPlan.turrets)) return '';
  const activeGunRoles = new Set(profile.weapons
    .filter((weapon) => weapon && weapon.operable)
    .map((weapon) => String(weapon.rigRole || ''))
    .filter((role) => /^gun_\d+$/.test(role)));
  if (!activeGunRoles.size) return '';
  return rigPlan.turrets
    .flatMap((turret) => Array.isArray(turret.mounts) ? turret.mounts : [])
    .filter((mount) => mount && mount.virtual && activeGunRoles.has(`gun_${mount.globalIndex}`))
    .map((mount) => {
      const elevation = mount.elevationDeg || {};
      const min = Number.isFinite(Number(elevation.min)) ? Number(elevation.min) : -10;
      const max = Number.isFinite(Number(elevation.max)) ? Number(elevation.max) : 25;
      return `  {bone "${mount.bone}"
    {limits ${min} ${max}}
    {speed2 5}
  }`;
    })
    .join('\n');
}

function secondaryAmmoInventory(profile) {
  const totals = new Map();
  for (const weapon of profile.weapons.filter((entry) => entry.operable)) {
    if (!weapon.ammoInventoryItem || !(Number(weapon.reserveRounds) > 0)) continue;
    totals.set(
      weapon.ammoInventoryItem,
      (totals.get(weapon.ammoInventoryItem) || 0) + Number(weapon.reserveRounds)
    );
  }
  if (!totals.size) return '';
  const items = [...totals.entries()]
    .map(([item, rounds]) => `      {item "${item}" ${Math.round(rounds)}}`)
    .join('\n');
  return `  {extender "inventory"
    {box
${items}
    }
  }`;
}

function projectileFunctionSet(shell) {
  const functions = new Set();
  for (const projectile of shell && shell.projectiles || []) {
    for (const name of projectile.functions || []) functions.add(String(name).toLowerCase());
  }
  return functions;
}

function selectGohAmmoType(shell, availableTypes) {
  const available = new Set((availableTypes || []).map((value) => String(value).toLowerCase()));
  const functions = projectileFunctionSet(shell);
  const preferences = functions.has('heat')
    ? ['heat', 'heatfs']
    : functions.has('ap') && functions.has('he')
      ? ['apcbche', 'aphe', 'apcbc', 'ap', 'he']
      : functions.has('he')
        ? ['he', 'he_frag']
        : functions.has('ap')
          ? ['ap', 'apcbche', 'aphebc', 'apcbc', 'apc', 'apcr', 'hvap']
          : ['ap', 'apcbche', 'he', 'heat'];
  return preferences.find((type) => available.has(type)) || [...available][0] || null;
}

function sprocketMainAmmunitionProfile(ir, proxy, weaponIndex = 0) {
  const gun = proxy && proxy.matchedGun || {};
  const filling = gun.filling || null;
  const mainWeapon = ir.weapons && ir.weapons[weaponIndex] || null;
  const caliber = Number(mainWeapon && mainWeapon.caliberMm);
  const allRacks = ir.ammunition && ir.ammunition.racks || [];
  const exactRacks = mainWeapon && mainWeapon.shell && mainWeapon.shell.blueprintId !== null
    ? allRacks.filter((rack) => Number(rack.shellBlueprintId) === Number(mainWeapon.shell.blueprintId))
    : [];
  const caliberRacks = allRacks.filter((rack) =>
    !(caliber > 0) || Math.abs(Number(rack.caliberMm) - caliber) < 0.5
  );
  const rackMatchMethod = exactRacks.length
    ? 'shell blueprint id'
    : (ir.weapons || []).length === 1 ? 'single-cannon caliber fallback' : 'no unambiguous rack match';
  const selectedRacks = exactRacks.length ? exactRacks : (ir.weapons || []).length === 1 ? caliberRacks : [];
  if (gun.machineGun) {
    const mg = gun.machineGun;
    return {
      method: 'Native GoH machine gun belt and reserve', machineGun:true,
      operable:true, gunId:proxy.matchedGunId, weaponIndex, filling,
      availableTypes:[], racks:[], beltRounds:mg.beltRounds,
      initialItem:mg.initialFilling || null, totalRounds:mg.reserveRounds,
      loadout:[{item:mg.ammoInventoryItem, rounds:mg.reserveRounds}]
    };
  }
  const racks = selectedRacks
    .map((rack) => {
      const ammoType = selectGohAmmoType(rack.shell || mainWeapon && mainWeapon.shell, gun.ammunitionTypes);
      const shellId = (gun.shellIds || []).find((id) =>
        String(id).split('.').pop().toLowerCase() === String(ammoType || '').toLowerCase()
      );
      const rounds = Math.max(0, Math.floor(Number(rack.roundCapacity) || 0));
      return {
        objectVuid: rack.objectVuid,
        shellBlueprintId: rack.shellBlueprintId,
        sourceFunctions: [...projectileFunctionSet(rack.shell || mainWeapon && mainWeapon.shell)],
        ammoType,
        item: shellId
          ? String(shellId).replace(/\./g, ' ')
          : filling && ammoType ? `${filling} ${ammoType}` : null,
        rounds
      };
    });
  // Some multi-gun designs only have racks for the primary gun.
  // Never feed the other breeches a different caliber.
  if (ir.weapons.length > 1 && !racks.some(r => r.rounds && r.item) && gun.shellIds?.length) {
    const shell = gun.shellIds.find(id => id.endsWith('.ap')) || gun.shellIds[0];
    const item = shell.replace(/\./g, ' ');
    const rounds = gun.magazineRounds || 1;
    return {method:'One native reserve magazine (no dedicated Sprocket rack)', fallbackMagazine:true,
      gunId:proxy.matchedGunId, weaponIndex, operable:true, filling, availableTypes:gun.ammunitionTypes,
      racks:[], loadout:[{item, rounds, ammoType:shell.split('.').pop()}],
      totalRounds:rounds, initialItem:item, beltRounds:rounds};
  }
  const totals = new Map();
  for (const rack of racks) {
    if (rack.item && rack.rounds > 0) totals.set(rack.item, (totals.get(rack.item) || 0) + rack.rounds);
  }
  const loadout = [...totals.entries()].map(([item, rounds]) => ({ item, rounds }));
  return {
    method: `Sprocket rack orthogonal capacity (${rackMatchMethod}) and projectile-function mapping to matched GoH ammunition`,
    rackMatchMethod,
    operable: Boolean(filling && loadout.length),
    gunId: proxy && proxy.matchedGunId || null,
    weaponIndex,
    filling,
    availableTypes: gun.ammunitionTypes || [],
    racks,
    loadout,
    totalRounds: loadout.reduce((sum, entry) => sum + entry.rounds, 0),
    initialItem: loadout[0] && loadout[0].item || null
  };
}

function vehicleUtilityInventoryProfile(options = {}) {
  if (options.explosiveCharge === false || options.explosiveChargeItem === false) {
    return {
      explosiveCharge: null
    };
  }
  const item = String(options.explosiveChargeItem || DEFAULT_VEHICLE_EXPLOSIVE_CHARGE_ITEM).trim();
  const count = Math.max(0, Math.min(10, Math.round(Number(options.explosiveChargeCount ?? 1) || 0)));
  return {
    explosiveCharge: item && count > 0 ? { item, count } : null
  };
}

function vehicleAmmoInventory(mainAmmunition, secondaryWeapons, smokeLaunchers = null, utility = vehicleUtilityInventoryProfile()) {
  const totals = new Map();
  const cannonAmmunition = Array.isArray(mainAmmunition) ? mainAmmunition : [mainAmmunition];
  for (const profile of cannonAmmunition.filter(Boolean)) {
    for (const entry of profile.loadout || []) {
      if (entry.item && Number(entry.rounds) > 0) totals.set(entry.item, (totals.get(entry.item) || 0) + Number(entry.rounds));
    }
  }
  for (const weapon of secondaryWeapons && secondaryWeapons.weapons || []) {
    if (!weapon.operable || !weapon.ammoInventoryItem || !(Number(weapon.reserveRounds) > 0)) continue;
    totals.set(
      weapon.ammoInventoryItem,
      (totals.get(weapon.ammoInventoryItem) || 0) + Number(weapon.reserveRounds)
    );
  }
  if (smokeLaunchers && smokeLaunchers.enabled && smokeLaunchers.item && smokeLaunchers.totalGrenades > 0) {
    totals.set(smokeLaunchers.item, (totals.get(smokeLaunchers.item) || 0) + smokeLaunchers.totalGrenades);
  }
  if (utility && utility.explosiveCharge && utility.explosiveCharge.item && utility.explosiveCharge.count > 0) {
    totals.set(
      utility.explosiveCharge.item,
      (totals.get(utility.explosiveCharge.item) || 0) + utility.explosiveCharge.count
    );
  }
  if (!totals.size) return '';
  const items = [...totals.entries()]
    .map(([item, rounds]) => `      {item "${item}" ${Math.round(rounds)}}`)
    .join('\n');
  return `  {extender "inventory"\n    {box\n${items}\n    }\n  }`;
}

function requireSecondaryWeaponReferences(gohInstall, profile) {
  if (!gohInstall || !profile.weapons.length) return;
  const archivePath = path.join(path.resolve(gohInstall), 'resource', 'gamelogic.pak');
  const archive = new PakArchive(archivePath);
  try {
    for (const weapon of profile.weapons) {
      const category = String(weapon.gohSetCategory || 'mgun').trim().replace(/[^a-zA-Z0-9_-]+/g, '');
      const entry = `set/stuff/${category || 'mgun'}/${weapon.gohWeaponId}`;
      if (!archive.has(entry)) throw new Error(`GoH secondary weapon reference is missing: ${entry}`);
    }
  } finally {
    archive.close();
  }
}

function largestStructure(ir, role) {
  return (ir.structures || [])
    .filter((structure) => structure.role === role && structure.geometry && structure.geometry.armor)
    .sort((left, right) => Number(right.armorVolumeM3 || 0) - Number(left.armorVolumeM3 || 0))[0] || null;
}

function armorProfile(ir, role) {
  const structure = largestStructure(ir, role);
  if (!structure) return { side: 20, front: 20, rear: 20, top: 10, bottom: 10, sourceObjectVuid: null };
  const armor = structure.geometry.armor;
  const axes = armor.byLocalAxis || {};
  const axis = (name, fallback) => {
    const value = axes[name] && axes[name].areaWeightedMeanMm;
    return clamp(Number.isFinite(Number(value)) ? Number(value) : fallback);
  };
  return {
    side: axis('width', armor.meanMm),
    front: clamp(armor.maxMm),
    rear: axis('length', armor.meanMm),
    top: axis('height', armor.minMm),
    bottom: axis('height', armor.minMm),
    sourceObjectVuid: structure.objectVuid,
    sourceMinMm: armor.minMm,
    sourceMaxMm: armor.maxMm,
    sourceMeanMm: armor.meanMm
  };
}

function armorVolume(name, profile, component) {
  return `{volume "${name}"
  {thickness ${profile.side.toFixed(1)}
    {front ${profile.front.toFixed(1)}}
    {rear ${profile.rear.toFixed(1)}}
    {top ${profile.top.toFixed(1)}}
    {bottom ${profile.bottom.toFixed(1)}}
  }
  {component "${component}"}
  {tags "${component}"}
}
`;
}

function exactArmorVolume(name, thicknessMm, component) {
  return `{volume "${name}"
  {thickness ${Number(thicknessMm).toFixed(3)}}
  {component "${component}"}
  {tags "${component}"}
}
`;
}

function armorComponent(volume) {
  if (volume.role === 'armor_hull') return 'body';
  if (volume.role === 'armor_turret') return 'turret';
  if (volume.role === 'armor_mantlet') return 'mantlet';
  throw new Error(`Unsupported generated armor role: ${volume.role}`);
}

function internalDamageExtension(visual) {
  const modules = visual && visual.damageModules && visual.damageModules.modules || [];
  return modules.map((module) => {
    if (module.component === 'ammo') return `("ammo" args "${module.name}")`;
    if (module.component === 'fuel') return `("fuel" args "${module.name}")`;
    if (module.component === 'transmission') return `("transmission" args "${module.name}")`;
    if (module.component === 'engine') {
      return `{volume "${module.name}"
  {tags "engine" "no_target"}
  {able {Contact 0} {NoWoundDecal}}
  {thickness 2}
  {component "engine"}
}`;
    }
    return '';
  }).filter(Boolean).join('\n');
}

function spareArmorModules(visual) {
  return visual && visual.spareArmor && visual.spareArmor.modules ||
    visual && visual.sprocketAccessories && visual.sprocketAccessories.spareArmor &&
      visual.sprocketAccessories.spareArmor.modules ||
    [];
}

function externalSpareArmorExtension(visual) {
  const modules = spareArmorModules(visual);
  if (!modules.length) return '';
  const shieldTracks = modules.map((module) =>
    `("shield_track" args "${module.component}" ${Number(module.thicknessMm || 20).toFixed(0)})`
  ).join('\n');
  const components = modules.map((module) =>
    `{component "${module.component}" {tags "cut_part"}}`
  ).join('\n');
  return `${shieldTracks}\n${components}`;
}

function externalSpareArmorProfile(visual) {
  const modules = spareArmorModules(visual);
  return {
    enabled: modules.length > 0,
    method: 'Sprocket spareTracks/spareWheel/trackPanel/fender mapped to GoH shield_track cut_part components',
    count: modules.length,
    modules: modules.map((module) => ({
      component: module.component,
      volumeName: module.volumeName,
      bone: module.bone,
      role: module.role,
      kind: module.kind,
      partGuid: module.partGuid,
      partName: module.partName,
      thicknessMm: module.thicknessMm,
      sourceProfile: module.sourceProfile
    }))
  };
}

function hasVisibleCrewPlacement(crewPlacement) {
  return Boolean(crewPlacement && crewPlacement.enabled &&
    Array.isArray(crewPlacement.visiblePlaces) && crewPlacement.visiblePlaces.length);
}

function playableExtension(ir, profile, visual = null, crewPlacement = null) {
  const hull = armorProfile(ir, 'hull');
  const turret = armorProfile(ir, 'turret');
  const mantlet = armorProfile(ir, 'gun_mount');
  const exactVolumes = (visual && visual.physicalVolumes || []).filter((volume) =>
    volume.shape === 'polyhedron' && Number.isFinite(Number(volume.thicknessMm))
  );
  const optimizedVolumes = (visual && visual.physicalVolumes || []).filter((volume) =>
    ['component_merged', 'component_bounds', 'crew_cutout_bounds'].includes(volume.optimization)
  );
  const internals = internalDamageExtension(visual);
  const externalSpareArmor = externalSpareArmorExtension(visual);
  const externalSpareArmorInfo = externalSpareArmorProfile(visual);
  const preferExactForVisibleCrew = hasVisibleCrewPlacement(crewPlacement) && exactVolumes.length;
  if (optimizedVolumes.length && !preferExactForVisibleCrew) {
    const profileByRole = { armor_hull: hull, armor_turret: turret, armor_mantlet: mantlet };
    const hasCrewCutout = optimizedVolumes.some((volume) => volume.optimization === 'crew_cutout_bounds');
    return {
      text: `; Generated Sprocket armor bridge. ${hasCrewCutout ? 'Optimized native armor bounds split around visible crew/open-top voids.' : 'One convex native volume per damage component for fast spawning.'}
("${profile.tier}")
("tracks" repair(30) thickness(20))
("gun" repair(30) thickness(25))
("mantlet" repair(30))
${internals ? `\n${internals}` : ''}
${externalSpareArmor ? `\n${externalSpareArmor}` : ''}

${optimizedVolumes.map((volume) => armorVolume(
    volume.name,
    profileByRole[volume.role],
    armorComponent(volume)
  )).join('\n')}`,
      armor: {
        method: hasCrewCutout
          ? 'optimized runtime armor bounds with visible crew/open-top cutout and directional Sprocket thickness'
          : 'one runtime convex body/turret/mantlet component with directional Sprocket thickness',
        hull,
        turret,
        mantlet,
        volumeCount: optimizedVolumes.length,
        externalSpareArmor: externalSpareArmorInfo,
        sourcePlatePrismCount: optimizedVolumes.reduce((sum, volume) => sum + Number(volume.faceCount || 0), 0),
        volumes: optimizedVolumes.map((volume) => ({
          name: volume.name,
          bone: volume.bone,
          role: volume.role,
          optimization: volume.optimization,
          meanThicknessMm: volume.meanThicknessMm,
          faceCount: volume.faceCount,
          shape: volume.shape,
          bounds: volume.bounds,
          fileName: volume.fileName || null
        }))
      }
    };
  }
  if (exactVolumes.length) {
    return {
      text: `; Generated Sprocket armor bridge. One closed convex collision prism per source plate face.${preferExactForVisibleCrew ? '\n; Exact mode selected because visible crew needs open gaps to remain shootable.' : ''}
("${profile.tier}")
("tracks" repair(30) thickness(20))
("gun" repair(30) thickness(25))
("mantlet" repair(30))
${internals ? `\n${internals}` : ''}
${externalSpareArmor ? `\n${externalSpareArmor}` : ''}

${exactVolumes.map((volume) => exactArmorVolume(
    volume.name,
    volume.thicknessMm,
    armorComponent(volume)
  )).join('\n')}`,
      armor: {
        method: preferExactForVisibleCrew
          ? 'one closed convex collision prism per source plate face because visible crew requires accurate open gaps'
          : 'one closed convex collision prism per source plate face with exact mean thickness',
        hull,
        turret,
        mantlet,
        volumeCount: exactVolumes.length,
        externalSpareArmor: externalSpareArmorInfo,
        faceCount: exactVolumes.reduce((sum, volume) => sum + Number(volume.faceCount || 0), 0),
        volumes: exactVolumes.map((volume) => ({
          name: volume.name,
          bone: volume.bone,
          role: volume.role,
          thicknessMm: volume.thicknessMm,
          faceCount: volume.faceCount,
          fileName: volume.fileName
        }))
      }
    };
  }
  return {
    text: `; Generated Sprocket armor bridge. Exact structure polyhedra, directional source thickness statistics.
("${profile.tier}")
("tracks" repair(30) thickness(20))
("gun" repair(30) thickness(25))
("mantlet" repair(30))
${internals ? `\n${internals}` : ''}
${externalSpareArmor ? `\n${externalSpareArmor}` : ''}

${armorVolume('body_s2g', hull, 'body')}
${armorVolume('turret_s2g', turret, 'turret')}
${armorVolume('mantlet_s2g', mantlet, 'mantlet')}
`,
    armor: {
      method: 'directional fallback bounds',
      hull,
      turret,
      mantlet,
      volumeCount: 3,
      externalSpareArmor: externalSpareArmorInfo,
      volumes: []
    }
  };
}

function cannonWeaponToken(gunId, ammunition) {
  const fill = ammunition.initialItem
    ? `filling "${ammunition.initialItem}" ${ammunition.beltRounds || 1}`
    : 'filled';
  return `{weapon "${gunId}" ${fill}}`;
}

function cannonWeaponDefinition(cannons) {
  return cannons.map((cannon, index) => `    {place "${cannon.place}"
      ${index === 0 || cannon.independentRig ? '{RestoreIKAfterAim}' : '{type "coaxial"}'}
      ${cannonWeaponToken(cannon.gunId, cannon.ammunition)}
      {foresight "${cannon.foresightBone}"}
      {gunner "${cannon.gunnerPlace || 'gunner'}"}
      {charger "${cannon.chargerPlace || 'charger'}"}
      ("abm_dymamic" zeroing(3) dispersion(0.3))
      ${cannon.aiInManual ? '{basic}\n      {ai_in_manual}' : ''}
    }`).join('\n');
}

function linkCannonsByTurret(cannons, crew = null) {
  const groups = new Map();
  for (const cannon of cannons) {
    const key = [cannon.turretBone || 'fixed', cannon.gunId, cannon.ammunition && cannon.ammunition.initialItem].join('|');
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(cannon);
  }
  const primaryTurret = cannons[0] && cannons[0].turretBone;
  const reservedGunners = new Set(cannons.map((cannon) => cannon.gunnerPlace).filter(Boolean));
  const companionOperators = (crew && crew.slots || []).filter((slot) =>
    slot !== 'driver' && !reservedGunners.has(slot)
  ).sort((left, right) => {
    const priority = (slot) => slot === 'commander' ? 0 : /^gunner/.test(slot) ? 1 : 2;
    return priority(left) - priority(right);
  });
  let companionOperatorIndex = 0;
  return cannons.map((cannon, index) => {
    const key = [cannon.turretBone || 'fixed', cannon.gunId, cannon.ammunition && cannon.ammunition.initialItem].join('|');
    const group = groups.get(key);
    const synchronizedCompanion = group.length > 1 && group.indexOf(cannon) > 0;
    const companionGunner = synchronizedCompanion
      ? companionOperators[companionOperatorIndex++] || cannon.chargerPlace || cannon.gunnerPlace
      : cannon.gunnerPlace;
    return {
      ...cannon,
      gunnerPlace: companionGunner,
      chargerPlace: synchronizedCompanion ? companionGunner : cannon.chargerPlace,
      auxiliaryTurret: Boolean(cannon.turretBone && cannon.turretBone !== primaryTurret),
      synchronizedCompanion,
      synchronizedGroupSize: group.length,
      aiInManual: index > 0
    };
  });
}

function assignCannonCrew(cannons, crew) {
  const slots = crew && crew.slots || [];
  const gunnerSlots = slots.filter((slot) => slot === 'gunner' || /^gunner\d+$/.test(slot));
  const chargerSlots = slots.filter((slot) => slot === 'charger' || /^charger\d+$/.test(slot));
  const fallback = slots.filter((slot) => slot !== 'driver');
  const turretAssignments = new Map();
  const operators = [...new Set([...gunnerSlots, ...fallback.filter(s => !chargerSlots.includes(s)), ...chargerSlots])];
  let turretIndex = 0;
  return cannons.map((cannon) => {
    const key = cannon.turretBone || `fixed:${cannon.gunBone || cannon.place}`;
    if (!turretAssignments.has(key)) {
      const gunnerPlace = operators[turretIndex] || operators[0] || 'gunner';
      const chargerPlace = chargerSlots[turretIndex] ||
        fallback.find((slot) => slot !== gunnerPlace) || gunnerPlace;
      turretAssignments.set(key, { gunnerPlace, chargerPlace });
      turretIndex += 1;
    }
    return { ...cannon, ...turretAssignments.get(key) };
  });
}

function cannonControllerDefinition(cannons, fallbackElevation, fallbackTraverse) {
  const gunBones = cannons.map((cannon) => {
    const elevation = cannon.elevationDeg || fallbackElevation || { min: -10, max: 20 };
    return `  {bone "${cannon.gunBone || 'gun_rot'}"
    {limits ${elevation.min} ${elevation.max}}
    {speed2 5}
  }`;
  });
  const turretBones = [];
  const seen = new Set();
  for (const cannon of cannons) {
    const bone = cannon.turretBone || 'turret';
    if (seen.has(bone)) continue;
    seen.add(bone);
    const traverse = cannon.traverseDeg || fallbackTraverse || { min: -180, max: 180 };
    turretBones.push(`  {bone "${bone}"
    {limits ${traverse.min} ${traverse.max}}
    ("turret_medium" power_traverse(24))
  }`);
  }
  return [...gunBones, ...turretBones].join('\n');
}

function shareEmptyCannonAmmunition(ir, profiles) {
  const claimedRackOwners = new Map();
  return profiles.map((profile, index) => {
    if (profile?.machineGun) return profile;
    const rackIds = (profile && profile.racks || []).map((rack) => profile.gunId + ':' + rack.objectVuid);
    const existingOwner = rackIds.map((id) => claimedRackOwners.get(id)).find((owner) => owner !== undefined);
    if (profile && profile.initialItem && rackIds.length && existingOwner !== undefined &&
      rackIds.every((id) => claimedRackOwners.has(id))) {
      return {
        ...profile,
        method: 'shared vehicle ammunition pool from duplicate Sprocket rack references',
        rackMatchMethod: 'duplicate rack pool shared by same-shell cannon',
        loadout: [],
        totalRounds: 0,
        sharedPoolWeaponIndex: existingOwner
      };
    }
    if (profile && profile.initialItem && !profile.fallbackMagazine) {
      for (const id of rackIds) claimedRackOwners.set(id, index);
      return profile;
    }
    const caliber = Number(ir.weapons[index] && ir.weapons[index].caliberMm);
    const donorIndex = profiles.findIndex((candidate, candidateIndex) =>
      candidateIndex !== index && candidate && candidate.initialItem &&
      !candidate.machineGun && !candidate.fallbackMagazine && candidate.gunId === profile?.gunId &&
      Number(ir.weapons[candidateIndex] && ir.weapons[candidateIndex].caliberMm) === caliber
    );
    if (donorIndex < 0) return profile;
    const donor = profiles[donorIndex];
    const shared = {
      ...profile,
      fallbackMagazine:false, beltRounds:donor.beltRounds,
      method: 'shared vehicle ammunition pool from same-caliber Sprocket cannon',
      rackMatchMethod: 'same-caliber shared inventory',
      operable: true,
      gunId: donor.gunId,
      availableTypes: [...(donor.availableTypes || [])],
      racks: [],
      loadout: [],
      totalRounds: 0,
      initialItem: donor.initialItem,
      sharedPoolWeaponIndex: donorIndex
    };
    return shared;
  });
}

function applyCannonAmmunitionOverrides(profiles, guns, overrides = {}) {
  const requested = new Map((overrides.cannons || []).map((entry) => [Number(entry.weaponIndex), entry]));
  return profiles.map((profile, index) => {
    const override = requested.get(index);
    if (!override || profile.machineGun) return profile;
    const hasAmmunitionLoadout = Array.isArray(override.ammunition) && override.ammunition.some((entry) =>
      Math.max(0, Math.floor(Number(entry.rounds) || 0)) > 0
    );
    const hasCustomShells = override.customShell && override.customShell.enabled === true ||
      (Array.isArray(override.customShells) && override.customShells.some((entry) => entry && entry.enabled === true));
    if (!hasAmmunitionLoadout && !hasCustomShells && !override.ammunition?.length) return profile;
    if (profile.sharedPoolWeaponIndex !== undefined) {
      if (!hasAmmunitionLoadout && !hasCustomShells) return profile;
      const error = new Error(`Cannon ${index + 1} uses the shared ammunition pool of cannon ${profile.sharedPoolWeaponIndex + 1}.`);
      error.code = 'S2G_SHARED_AMMUNITION_OVERRIDE';
      throw error;
    }
    const capacity = Number(profile.totalRounds) || 0;
    const gun = guns[index] && guns[index].matchedGun || {};
    const available = new Set((gun.ammunitionTypes || []).map((type) => String(type).toLowerCase()));
    const loadout = (override.ammunition || []).map((entry) => ({
      type: String(entry.type || '').toLowerCase(),
      rounds: Math.max(0, Math.floor(Number(entry.rounds) || 0))
    })).filter((entry) => entry.rounds > 0);
    const invalid = loadout.find((entry) => !available.has(entry.type));
    if (invalid) {
      const error = new Error(`Ammunition type ${invalid.type} is unavailable for cannon ${index + 1}.`);
      error.code = 'S2G_AMMUNITION_TYPE_INVALID';
      throw error;
    }
    const totalRounds = loadout.reduce((sum, entry) => sum + entry.rounds, 0);
    if (totalRounds > capacity) {
      const error = new Error(`Cannon ${index + 1} loadout exceeds its Sprocket rack capacity (${totalRounds}/${capacity}).`);
      error.code = 'S2G_AMMUNITION_CAPACITY_EXCEEDED';
      throw error;
    }
    const resolved = loadout.map((entry) => {
      const shellId = (gun.shellIds || []).find((id) =>
        String(id).split('.').pop().toLowerCase() === entry.type
      );
      return {
        ammoType: entry.type,
        item: shellId ? String(shellId).replace(/\./g, ' ') : `${gun.filling} ${entry.type}`,
        rounds: entry.rounds
      };
    });
    return {
      ...profile,
      method: 'user loadout editor constrained by Sprocket rack capacity and GoH shell availability',
      loadout: resolved,
      totalRounds,
      initialItem: resolved[0] && resolved[0].item || profile.initialItem,
      userConfigured: true
    };
  });
}

function finiteLimit(value, fallback) {
  return Number.isFinite(Number(value)) ? Number(value) : fallback;
}

function normalizeSecondaryMovementOverride(raw = {}) {
  const source = raw.movementLimitsDeg || raw.movementLimits || raw.limits || raw;
  return {
    leftDeg: source.leftDeg ?? source.left ?? source.yawLeftDeg,
    rightDeg: source.rightDeg ?? source.right ?? source.yawRightDeg,
    upDeg: source.upDeg ?? source.up ?? source.elevationUpDeg,
    downDeg: source.downDeg ?? source.down ?? source.depressionDownDeg
  };
}

function constrainedSecondaryMovementLimits(weapon, override = {}) {
  const maxYaw = Array.isArray(weapon.yawLimitsDeg) ? weapon.yawLimitsDeg : [-10, 10];
  const maxPitch = Array.isArray(weapon.pitchLimitsDeg) ? weapon.pitchLimitsDeg : [-8, 12];
  const maximum = {
    leftDeg: Math.max(0, -finiteLimit(maxYaw[0], -10)),
    rightDeg: Math.max(0, finiteLimit(maxYaw[1], 10)),
    upDeg: Math.max(0, finiteLimit(maxPitch[1], 12)),
    downDeg: Math.max(0, -finiteLimit(maxPitch[0], -8))
  };
  const requested = normalizeSecondaryMovementOverride(override);
  const resolve = (name) => {
    if (requested[name] === null || requested[name] === undefined || requested[name] === '') return maximum[name];
    const value = Number(requested[name]);
    if (!Number.isFinite(value) || value < 0 || value > maximum[name]) {
      const error = new Error(`Machine-gun ${name} limit must be between 0 and ${maximum[name]} degrees.`);
      error.code = 'S2G_MACHINE_GUN_LIMIT_INVALID';
      throw error;
    }
    return value;
  };
  const left = resolve('leftDeg');
  const right = resolve('rightDeg');
  const up = resolve('upDeg');
  const down = resolve('downDeg');
  return {
    maximum,
    requested: { leftDeg: left, rightDeg: right, upDeg: up, downDeg: down },
    yawLimitsDeg: [-left, right],
    pitchLimitsDeg: [-down, up]
  };
}

function applySecondaryWeaponOverrides(profile, overrides = {}, crew = null) {
  const requested = new Map((overrides.machineGuns || []).map((entry) => [Number(entry.sourceObjectVuid), entry]));
  return {
    ...profile,
    weapons: profile.weapons.map((weapon) => {
      const override = requested.get(Number(weapon.sourceObjectVuid));
      if (!override) return weapon;
      if (!override.kind || override.kind === 'disabled') {
        return { ...weapon, operable: false, userConfigured: true, selectedKind: 'disabled' };
      }
      const selected = secondaryWeaponProfileByKind(String(override.kind), weapon.rigRole);
      if (!selected) {
        const error = new Error(`Unknown machine-gun profile: ${override.kind}`);
        error.code = 'S2G_MACHINE_GUN_PROFILE_INVALID';
        throw error;
      }
      const reserveRounds = Math.max(0, Math.min(100000, Math.floor(Number(override.reserveRounds) || 0)));
      const isSelectedFlame = String(selected.gohSetCategory || '').toLowerCase() === 'flame';
      const operator = isSelectedFlame
        ? preferredVehicleFlameOperator(weapon, crew)
        : weapon.operator;
      const resolvedWeapon = {
        ...weapon,
        ...selected,
        sourceObjectVuid: weapon.sourceObjectVuid,
        sourcePartGuid: weapon.sourcePartGuid,
        sourcePartName: weapon.sourcePartName,
        place: weapon.place,
        foresightBone: weapon.foresightBone,
        nativeForesightAlias: weapon.nativeForesightAlias || null,
        yawBone: weapon.yawBone,
        pitchBone: weapon.pitchBone,
        assetFileName: weapon.assetFileName,
        sourcePositionM: weapon.sourcePositionM,
        operator,
        operable: Boolean(operator),
        reserveRounds,
        selectedKind: selected.kind,
        userConfigured: true
      };
      const movement = constrainedSecondaryMovementLimits(resolvedWeapon, override);
      return {
        ...resolvedWeapon,
        yawLimitsDeg: movement.yawLimitsDeg,
        pitchLimitsDeg: movement.pitchLimitsDeg,
        movementLimitsDeg: movement.requested,
        movementMaximumDeg: movement.maximum
      };
    })
  };
}

function normalizeLinkedFireGroupId(value) {
  const text = String(value || '').trim();
  if (!text) return null;
  return text.replace(/[^a-zA-Z0-9_-]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 40) || null;
}

function linkedFireGroupConfig(overrides = {}) {
  const groups = new Map();
  const ensure = (id, source = {}) => {
    const key = normalizeLinkedFireGroupId(id);
    if (!key) return null;
    if (!groups.has(key)) {
      groups.set(key, {
        id: key,
        gunnerPlace: source.gunnerPlace || source.gunner || null,
        cannonIndexes: new Set(),
        cannonObjectVuids: new Set(),
        machineGunObjectVuids: new Set()
      });
    } else if (!groups.get(key).gunnerPlace && (source.gunnerPlace || source.gunner)) {
      groups.get(key).gunnerPlace = source.gunnerPlace || source.gunner;
    }
    return groups.get(key);
  };
  for (const entry of overrides.cannons || []) {
    const group = ensure(entry && (entry.linkedFireGroup || entry.fireGroup || entry.group));
    if (!group) continue;
    if (Number.isFinite(Number(entry.weaponIndex))) group.cannonIndexes.add(Number(entry.weaponIndex));
    if (Number.isFinite(Number(entry.objectVuid))) group.cannonObjectVuids.add(Number(entry.objectVuid));
  }
  for (const entry of overrides.machineGuns || []) {
    const group = ensure(entry && (entry.linkedFireGroup || entry.fireGroup || entry.group));
    if (!group) continue;
    if (Number.isFinite(Number(entry.sourceObjectVuid))) {
      group.machineGunObjectVuids.add(Number(entry.sourceObjectVuid));
    }
  }
  for (const entry of overrides.linkedFireGroups || []) {
    const group = ensure(entry && (entry.id || entry.name || entry.group), entry || {});
    if (!group) continue;
    for (const weaponIndex of entry.cannons || entry.cannonIndexes || []) {
      const value = typeof weaponIndex === 'object' ? weaponIndex.weaponIndex : weaponIndex;
      if (Number.isFinite(Number(value))) group.cannonIndexes.add(Number(value));
    }
    for (const objectVuid of entry.cannonObjectVuids || []) {
      if (Number.isFinite(Number(objectVuid))) group.cannonObjectVuids.add(Number(objectVuid));
    }
    for (const objectVuid of entry.machineGuns || entry.machineGunObjectVuids || []) {
      const value = typeof objectVuid === 'object' ? objectVuid.sourceObjectVuid : objectVuid;
      if (Number.isFinite(Number(value))) group.machineGunObjectVuids.add(Number(value));
    }
  }
  return [...groups.values()];
}

function applyLinkedFireGroups(cannons, secondaryWeapons, overrides = {}) {
  const config = linkedFireGroupConfig(overrides);
  if (!config.length) return { cannons, secondaryWeapons };
  const cannonGroupByPlace = new Map();
  const secondaryGroupByPlace = new Map();
  const summaries = [];
  for (const group of config) {
    const groupCannons = cannons.filter((cannon) =>
      group.cannonIndexes.has(Number(cannon.index) - 1) ||
      group.cannonObjectVuids.has(Number(cannon.objectVuid))
    );
    const groupSecondaries = (secondaryWeapons.weapons || []).filter((weapon) =>
      group.machineGunObjectVuids.has(Number(weapon.sourceObjectVuid))
    );
    const active = [
      ...groupCannons,
      ...groupSecondaries.filter((weapon) => weapon.operable)
    ];
    if (active.length < 2) continue;
    const gunnerPlace = group.gunnerPlace ||
      (groupCannons.find((cannon) => cannon.gunnerPlace) || {}).gunnerPlace ||
      (groupSecondaries.find((weapon) => weapon.operator && weapon.operator.gohPlace) || {}).operator?.gohPlace ||
      'gunner';
    summaries.push({
      id: group.id,
      gunnerPlace,
      cannonPlaces: groupCannons.map((cannon) => cannon.place),
      machineGunPlaces: groupSecondaries.map((weapon) => weapon.place)
    });
    for (const cannon of groupCannons) cannonGroupByPlace.set(cannon.place, { id: group.id, gunnerPlace });
    for (const weapon of groupSecondaries) secondaryGroupByPlace.set(weapon.place, { id: group.id, gunnerPlace });
  }
  if (!summaries.length) return { cannons, secondaryWeapons };
  const groupedCannons = cannons.map((cannon) => {
    const group = cannonGroupByPlace.get(cannon.place);
    if (!group) return cannon;
    return {
      ...cannon,
      gunnerPlace: group.gunnerPlace,
      linkedFireGroup: group.id,
      aiInManual: cannon.aiInManual || summaries.find((entry) => entry.id === group.id).cannonPlaces[0] !== cannon.place
    };
  });
  const groupedSecondaries = {
    ...secondaryWeapons,
    linkedFireGroups: summaries,
    weapons: (secondaryWeapons.weapons || []).map((weapon) => {
      const group = secondaryGroupByPlace.get(weapon.place);
      if (!group) return weapon;
      return {
        ...weapon,
        linkedFireGroup: group.id,
        operator: weapon.operator ? { ...weapon.operator, gohPlace: group.gunnerPlace } : weapon.operator
      };
    })
  };
  return { cannons: groupedCannons, secondaryWeapons: groupedSecondaries };
}

function playableDefinition(ir, context) {
  const crew = sprocketCrewProfile(ir);
  const crewPlacement = nativeCrewPlacementProfile(crew, context.visual, context.loadoutOverrides);
  let secondaryWeapons = applySecondaryWeaponOverrides(
    sprocketSecondaryWeaponProfile(context.visual, crew),
    context.loadoutOverrides,
    crew
  );
  const smokeLaunchers = sprocketSmokeLauncherProfile(context.visual);
  const utilityInventory = vehicleUtilityInventoryProfile(
    context.loadoutOverrides && context.loadoutOverrides.utility || {}
  );
  const hasMainCannon = (ir.weapons || []).length > 0;
  const primaryRig = context.visual && context.visual.riggedVisual && context.visual.riggedVisual.primaryRig || null;
  const weaponRigPlan = context.visual && context.visual.riggedVisual && context.visual.riggedVisual.weaponRigPlan || null;
  const sharedMountCannons = sharedMountCannonProfile(ir, context.visual);
  if (!sharedMountCannons.supported) {
    throw new Error(`Unsupported cannon layout: ${sharedMountCannons.reason}.`);
  }
  const cannonAmmunition = hasMainCannon
    ? applyCannonAmmunitionOverrides(
      shareEmptyCannonAmmunition(ir, context.guns.map((gun, index) =>
        sprocketMainAmmunitionProfile(ir, gun, index)
      )),
      context.guns,
      context.loadoutOverrides
    )
    : [];
  let cannons = linkCannonsByTurret(assignCannonCrew(sharedMountCannons.weapons.map((weapon, index) => ({
    ...weapon,
    gunId: context.guns[index].matchedGunId,
    gunMatchScore: context.guns[index].gunMatchScore,
    ammunition: cannonAmmunition[index]
  })), crew), crew);
  ({ cannons, secondaryWeapons } = applyLinkedFireGroups(cannons, secondaryWeapons, context.loadoutOverrides || {}));
  const mainAmmunition = cannonAmmunition[0] || null;
  const crewCount = crew.count;
  const massKg = Number(ir.physical.massKg);
  const tonnes = massKg / 1000;
  const proxy = context.proxy || {};
  const mobility = sprocketMobilityProfile(ir, proxy);
  const powerHp = mobility.engine.powerHp;
  const elevation = primaryRig && primaryRig.elevationDeg || null;
  const traverse = primaryRig && primaryRig.traverseDeg || null;
  const modelVfs = context.modelFileName;
  const fuel = sprocketFuelProfile(ir, context.visual);
  const engineSound = engineSoundProfile(
    fuel,
    context.profile,
    context.loadoutOverrides && context.loadoutOverrides.engineSound
  );
  const trackVisual = trackVisualHideProfile(context.visual);
  const targetSelector = context.profile.targetSelector || context.profile.target;
  return {
    modelVfs,
    crewCount,
    crew,
    crewPlacement,
    trackVisual,
    secondaryWeapons,
    smokeLaunchers,
    cannons,
    sharedMountCannons,
    cannonAmmunition,
    mainAmmunition,
    massKg,
    powerHp,
    mobility,
    fuel,
    engineSound,
    utilityInventory,
    text: `; Generated native playable bridge — first runtime integration milestone.
; Source blueprint: ${ir.source.path}
; Visual rig: ${context.visual.entityId}
; Balanced gun reference: ${hasMainCannon ? proxy.matchedGunId : 'none (source vehicle has no cannon)'}
{game_entity
  (include "${context.profile.propertyInclude || '/properties/tank.ext'}")
  (include "/properties/selection/vehicle.inc" scale(1.1))
  {props ${vehicleProps(context.profile, smokeLaunchers, engineSound, secondaryWeapons)}}
  {extension "${modelVfs}"}
${crewPlacement.enabled && crewPlacement.fileName ? `  {extension "${crewPlacement.fileName}"}` : ''}
  (include "${context.entityId}.ext")
  {PatherId "m4a3"}
  {targetclass "${context.profile.target}"}
  {targetSelector "${targetSelector}"}
  {collider "${context.profile.collider}"}

${crewPlacement.enabled ? crewPlacement.text : `  ("${crew.template}")`}

${smokeScreenDefinition(smokeLaunchers)}

${vehicleAmmoInventory(cannonAmmunition, secondaryWeapons, smokeLaunchers, utilityInventory)}

  {Weaponry
    ("restore_ik_time")
${cannonWeaponDefinition(cannons)}
${secondaryWeaponDefinition(secondaryWeapons)}
  }

${engineSoundDefinition(engineSound)}

  {mass ${Math.round(massKg)}}
  {Chassis
    ("tank_trace" fx("tracks_mid") step(0.52) len(0.53))
    ("mobility_tank"
      speed(${mobility.speed.forwardKph.toFixed(3)})
      reverse(${mobility.speed.reverseKph.toFixed(3)})
      traverse(${mobility.traverseDegPerSecond.toFixed(3)})
      weight(${tonnes.toFixed(3)})
      power(${powerHp.toFixed(1)})
      track(${mobility.terrain.trackPerformance.toFixed(3)})
      fuel(${fuel.capacityLiters.toFixed(3)})
      type(${fuel.fuelType})
      range(${fuel.rangeKm.toFixed(3)})
    )
  }

${cannonControllerDefinition(cannons, elevation, traverse)}
${secondaryWeaponTurretControllerDefinition(secondaryWeapons, weaponRigPlan)}
${secondaryWeaponMantletControllerDefinition(secondaryWeapons, weaponRigPlan)}
${secondaryWeaponControllerDefinition(secondaryWeapons)}
}
`
  };
}

function localizationClassLabel(vehicleType) {
  switch (normalizeVehicleType(vehicleType)) {
    case 'btr':
      return 'BTR / Armored Car';
    case 'light_tank':
      return 'Light Tank';
    case 'heavy_tank':
      return 'Heavy Tank';
    case 'super_heavy':
      return 'Super Heavy Tank';
    case 'tank_destroyer':
      return 'Tank Destroyer';
    case 'assault_gun':
      return 'Assault Gun';
    case 'medium_tank':
    default:
      return 'Medium Tank';
  }
}

function playableLocalizationLegacyPaths(paths) {
  const textDirectory = path.resolve(paths.root, 'localizations', 'default', 'interface', 'text');
  const files = [
    path.join(path.dirname(paths.localizationPath), 's2g_playable.po'),
    path.join(path.dirname(paths.localizationPath), 's2g_playable.pot'),
    path.join(path.dirname(paths.localizationPath), 'desc_vehicles_s2g.po'),
    path.join(path.dirname(paths.localizationPath), 'desc_vehicles_s2g.pot'),
    path.join(textDirectory, 's2g_playable.po'),
    path.join(textDirectory, 's2g_playable.pot')
  ];
  for (const language of ['default', 'fr']) {
    for (const fileName of ['s2g_playable.po', 's2g_playable.pot', 'desc_vehicles_s2g.po', 'desc_vehicles_s2g.pot']) {
      files.push(path.join(paths.root, 'localizations', language, 'interface', 'text', 'desc', fileName));
      files.push(path.join(paths.root, language, 'interface', 'text', 'desc', fileName));
    }
  }
  return files;
}

function localizationLanguages(gohInstall) {
  const languages = ['default'];
  if (!gohInstall) return languages;
  const localizationRoot = path.join(path.resolve(gohInstall), 'localizations');
  let entries = [];
  try {
    entries = fs.readdirSync(localizationRoot, { withFileTypes: true });
  } catch (_error) {
    return languages;
  }
  for (const entry of entries) {
    if (!entry.isFile() || path.extname(entry.name).toLowerCase() !== '.pak') continue;
    const language = path.basename(entry.name, path.extname(entry.name));
    if (!language || language.toLowerCase() === 'default') continue;
    if (!languages.includes(language)) languages.push(language);
  }
  return languages;
}

function playableLocalizationPaths(paths, gohInstall) {
  return localizationLanguages(gohInstall).map((language) => {
    const extension = language === 'default' ? '.pot' : '.po';
    const fileName = `desc_vehicles_${paths.entityId}${extension}`;
    return {
      language,
      path: path.join(
        paths.root,
        'localizations',
        language,
        'interface',
        'text',
        'desc',
        fileName
      ),
      archivePath: path.join(paths.root, 'localizations', `${language}.pak`),
      archiveEntry: `${language}/interface/text/desc/${fileName}`
    };
  });
}

function playableLocalizationCleanupPaths(paths, gohInstall) {
  const cleanup = new Set(playableLocalizationLegacyPaths(paths));
  for (const entry of playableLocalizationPaths(paths, gohInstall)) {
    cleanup.add(entry.path);
    cleanup.add(entry.path.replace(/\.(po|pot)$/i, '.po'));
    cleanup.add(entry.path.replace(/\.(po|pot)$/i, '.pot'));
    cleanup.add(path.join(
      paths.root,
      'localizations',
      entry.language,
      'interface',
      'text',
      's2g_playable.po'
    ));
    cleanup.add(path.join(
      paths.root,
      'localizations',
      entry.language,
      'interface',
      'text',
      's2g_playable.pot'
    ));
    cleanup.add(path.join(
      paths.root,
      'localizations',
      entry.language,
      'interface',
      'text',
      'desc',
      'desc_vehicles_s2g.po'
    ));
    cleanup.add(path.join(
      paths.root,
      'localizations',
      entry.language,
      'interface',
      'text',
      'desc',
      'desc_vehicles_s2g.pot'
    ));
  }
  return [...cleanup];
}

function localizationText(entityIds, vehicleName, vehicleType = 'medium_tank', options = {}) {
  const ids = [...new Set((Array.isArray(entityIds) ? entityIds : [entityIds]).filter(Boolean))];
  const escaped = String(vehicleName).replace(/\\/g, '\\\\').replace(/"/g, '\\"');
  const special = localizationClassLabel(vehicleType);
  const escapedName = `${escaped} (Sprocket native playable)`;
  const escapedSpecial = `<c(c3baae)>${special}</c>`;
  const translated = Boolean(options.translated);
  const nameMsgstr = translated ? `"${escapedName}"` : '""';
  const specialMsgstr = translated ? `"${escapedSpecial}"` : '""';
  const entries = ids.map((entityId) => `msgctxt "desc/entity/${entityId}"
msgid "${escapedName}"
msgstr ${nameMsgstr}

msgctxt "info/special/${entityId}"
msgid "${escapedSpecial}"
msgstr ${specialMsgstr}`).join('\n\n');
  return `msgid ""
msgstr ""
"Content-Type: text/plain; charset=UTF-8\\n"

${entries}
`;
}

function destroyedVariantDefinition(entityId, modelVfs, suffix, armorVolumes = []) {
  const destroyedProperties = suffix === 'xx' ? '  (include "/properties/vehicle_xx.ext")\n' : '';
  const breech = suffix === 'x' ? '  {volume "breech"}\n' : '';
  const wreckArmor = suffix === 'xx'
    ? [
        ...armorVolumes.map((volume) => `{volume "${volume.name}"\n  {thickness ${Number(volume.thicknessMm ?? volume.meanThicknessMm ?? 20).toFixed(3)}}\n}`),
        '("tracks" thickness(20))'
      ].join('\n') + '\n'
    : '';
  return `{game_entity
${destroyedProperties}  {extension "${modelVfs}"}
${breech}${wreckArmor}}
`;
}

function readVanillaDamageReportSet(gohInstall) {
  const archivePath = path.join(path.resolve(gohInstall), 'resource', 'gamelogic.pak');
  if (!fs.existsSync(archivePath)) return '{damage_reports\n}\n';
  const archive = new PakArchive(archivePath);
  try {
    const entry = 'set/damage_report.set';
    if (!archive.has(entry)) return '{damage_reports\n}\n';
    return archive.readText(entry);
  } finally {
    archive.close();
  }
}

function damageReportEntry(target) {
  return `\t{source ""
\t\t{target "${target}"}
\t\t{component "body"
\t\t\t{injured "component/body_injured"}
\t\t\t{broken "component/body_break"}
\t\t\t{destroyed "component/body_broken"}
\t\t}
\t\t{component "engine"
\t\t\t{injured "component/engine_injured"}
\t\t\t{broken "component/engine_broken"}
\t\t}
\t\t{component "transmission"
\t\t\t{injured "component/engine_injured"}
\t\t\t{broken "component/engine_broken"}
\t\t}
\t\t{component "turret"
\t\t\t{injured "component/turret_injured"}
\t\t\t{broken "component/turret_broken"}
\t\t}
\t\t{component "mantlet" "gun" "barrel1" "breech"
\t\t\t{injured "component/gun_injured"}
\t\t\t{broken "component/gun_broken"}
\t\t}
\t\t{component "trackleft" "trackright"
\t\t\t{broken "component/track_broken"}
\t\t}
\t\t{## default
\t\t\t{injured "component/armor_injured"}
\t\t\t{broken "component/armor_broken"}
\t\t}
\t}`;
}

function writeDamageReportSet(modRoot, gohInstall, targets) {
  const uniqueTargets = [...new Set((targets || [])
    .map((target) => String(target || '').trim())
    .filter(Boolean))];
  if (!uniqueTargets.length) return null;
  const outputPath = path.join(path.resolve(modRoot), 'resource', 'set', 'damage_report.set');
  let source = fs.existsSync(outputPath)
    ? fs.readFileSync(outputPath, 'utf8').trimEnd()
    : readVanillaDamageReportSet(gohInstall).trimEnd();
  let insertAt = source.lastIndexOf('}');
  if (insertAt < 0 || !source.includes('{damage_reports')) {
    source = '{damage_reports\n}';
    insertAt = source.lastIndexOf('}');
  }
  const existing = source;
  const additions = uniqueTargets
    .filter((target) => !existing.includes(`{target "${target}"}`))
    .map(damageReportEntry);
  const output = additions.length
    ? `${source.slice(0, insertAt).trimEnd()}\n${additions.join('\n')}\n${source.slice(insertAt)}\n`
    : `${source}\n`;
  fs.mkdirSync(path.dirname(outputPath), { recursive: true });
  fs.writeFileSync(outputPath, normalizeSdlNumbers(output), 'utf8');
  return {
    file: path.relative(path.resolve(modRoot), outputPath).replace(/\\/g, '/'),
    targets: uniqueTargets,
    addedTargets: additions.length
  };
}

function buildVehicleViewBodyTexture(ir) {
  const profile = findSprocketProfileIcon(ir);
  if (!profile) return null;
  const source = decodePng(fs.readFileSync(profile.sourcePath));
  const body = resizeImageFit(source, VEHICLE_VIEW_WIDTH, VEHICLE_VIEW_HEIGHT);
  return {
    source: profile,
    image: {
      sourceWidth: source.width,
      sourceHeight: source.height,
      width: body.width,
      height: body.height,
      fit: body.fit
    },
    data: encodeUnitIconTga(body)
  };
}

function generateVehicleDamageInterface(modRoot, entityId, gohInstall, aliases = [], options = {}) {
  const sourceEntity = options.sourceEntity || 'm4a1_75_early';
  const archivePath = path.join(path.resolve(gohInstall), 'resource', 'interface', 'scene.pak');
  if (!fs.existsSync(archivePath)) throw new Error(`GoH interface scene archive is missing: ${archivePath}`);
  const sourcePrefix = `scene/vehicle_view/${sourceEntity}/`;
  const targetEntities = [...new Set([
    entityId,
    ...aliases,
    ...(options.viewAliases || [])
  ].filter(Boolean))];
  const damageReportTargets = options.damageReportTargets || ['tank'];
  const damageReport = writeDamageReportSet(modRoot, gohInstall, damageReportTargets);
  const customBody = options.useSprocketProfileBody === true ? buildVehicleViewBodyTexture(options.ir) : null;
  const archive = new PakArchive(archivePath);
  const files = [];
  const packedEntries = [];
  try {
    const entries = archive.list(sourcePrefix).filter((entry) =>
      !entry.isDirectory && /\.(?:ebm|tga)$/i.test(entry.name)
    );
    if (!entries.length) throw new Error(`Vehicle damage interface template ${sourceEntity} is absent from ${archivePath}.`);
    for (const entry of entries) {
      const relativePath = entry.name.slice(sourcePrefix.length);
      const isRootBodyTexture = relativePath.toLowerCase() === 'body.tga';
      const content = isRootBodyTexture && customBody ? customBody.data : archive.read(entry.name);
      for (const targetEntity of targetEntities) {
        const outputPath = path.join(
          path.resolve(modRoot),
          'resource',
          'interface',
          'scene',
          'vehicle_view',
          targetEntity,
          ...relativePath.split('/')
        );
        fs.mkdirSync(path.dirname(outputPath), { recursive: true });
        fs.writeFileSync(outputPath, content);
        files.push(path.relative(path.resolve(modRoot), outputPath).replace(/\\/g, '/'));
        packedEntries.push({
          name: `scene/vehicle_view/${targetEntity}/${relativePath}`,
          data: content
        });
      }
    }
  } finally {
    archive.close();
  }
  const packed = mergeInterfaceScenePakEntries(modRoot, packedEntries);
  return {
    source: `vanilla ${sourceEntity} vehicle_view damage panel`,
    sourceEntity,
    targetEntity: entityId,
    targetEntities,
    delivery: 'loose files plus merged resource/interface/scene.pak',
    archiveFile: packed && packed.archiveFile,
    archiveEntries: packed && packed.archiveEntries || [],
    customBody: customBody ? {
      source: customBody.source,
      image: customBody.image
    } : null,
    componentIcons: ['body', 'engine', 'gun', 'trackleft', 'trackright', 'transmission', 'turret'],
    damageReport,
    files
  };
}

function generateShermanDamageInterface(modRoot, entityId, gohInstall, aliases = [], options = {}) {
  return generateVehicleDamageInterface(modRoot, entityId, gohInstall, aliases, options);
}

function validatePlayableVehicle(modRoot) {
  const root = path.resolve(modRoot);
  const manifestPath = path.join(root, 's2g-playable-manifest.json');
  const errors = [];
  const warnings = [];
  if (!fs.existsSync(manifestPath)) return { valid: false, errors: [`Missing playable manifest: ${manifestPath}`], warnings };
  let manifest;
  try {
    manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  } catch (error) {
    return { valid: false, errors: [`Invalid playable manifest: ${error.message}`], warnings };
  }
  const paths = playablePaths(root, manifest.vehicle.name, manifest.vehicle.classification, {
    vehicleFolder: manifest.paths && manifest.paths.vehicleFolder
  });
  const defVfsPath = `/${path.relative(path.join(root, 'resource'), paths.defPath).replace(/\\/g, '/')}`;
  if (defVfsPath.length >= GEM_UNSAFE_SDL_VFS_PATH_LENGTH) {
    errors.push(`Playable entity VFS path exceeds GEM's safe SDL limit: ${defVfsPath.length} characters.`);
  }
  for (const variant of paths.destroyedVariants || []) {
    const variantVfsPath = `/${path.relative(path.join(root, 'resource'), variant.defPath).replace(/\\/g, '/')}`;
    if (variantVfsPath.length >= GEM_UNSAFE_SDL_VFS_PATH_LENGTH) {
      errors.push(`Destroyed variant VFS path exceeds GEM's safe SDL limit: ${variantVfsPath.length} characters.`);
    }
  }
  for (const filePath of [paths.defPath, paths.extPath, paths.localizationPath]) {
    if (!fs.existsSync(filePath)) errors.push(`Missing playable file: ${filePath}`);
  }
  if (fs.existsSync(paths.localizationPath)) {
    const localization = fs.readFileSync(paths.localizationPath, 'utf8');
    const requiredLocalizationIds = [
      manifest.entityId,
      ...(manifest.destroyedVariants || []).map((variant) => variant.entityId)
    ].filter(Boolean);
    for (const entityId of requiredLocalizationIds) {
      if (!localization.includes(`msgctxt "desc/entity/${entityId}"`)) {
        errors.push(`Playable localization lacks desc/entity/${entityId}.`);
      }
      if (!localization.includes(`msgctxt "info/special/${entityId}"`)) {
        errors.push(`Playable localization lacks info/special/${entityId}.`);
      }
    }
  }
  for (const variant of paths.destroyedVariants) {
    if (!fs.existsSync(variant.defPath)) {
      errors.push(`Missing destroyed vehicle variant: ${variant.defPath}`);
      continue;
    }
    const variantSource = fs.readFileSync(variant.defPath, 'utf8');
    try { parseSdl(variantSource); } catch (error) {
      errors.push(`Invalid destroyed variant SDL ${variant.defPath}: ${error.message}`);
    }
    const expectedVariant = (manifest.destroyedVariants || []).find((entry) => entry.suffix === variant.suffix);
    if (!expectedVariant || !variantSource.includes(`{extension "${expectedVariant.modelVfs}"}`)) {
      errors.push(`Destroyed variant ${variant.entityId} does not reference the staged playable model.`);
    }
    const unsafeNumbers = unsafeSdlNumbers(variantSource);
    if (unsafeNumbers.length) errors.push(`GEM-unsafe numeric notation in ${variant.defPath}: ${unsafeNumbers.join(', ')}`);
  }
  const crewPlacement = manifest.crew && manifest.crew.nativePlacement;
  const crewExtPath = crewPlacement && crewPlacement.enabled && crewPlacement.fileName
    ? path.join(paths.entityDirectory, crewPlacement.fileName)
    : null;
  if (crewExtPath && !fs.existsSync(crewExtPath)) {
    errors.push(`Missing native crew placement extension: ${crewExtPath}`);
  }
  for (const filePath of [paths.defPath, paths.extPath, crewExtPath].filter(Boolean)) {
    if (!fs.existsSync(filePath)) continue;
    const source = fs.readFileSync(filePath, 'utf8');
    try { parseSdl(source); } catch (error) { errors.push(`Invalid SDL ${filePath}: ${error.message}`); }
    const unsafeNumbers = unsafeSdlNumbers(source);
    if (unsafeNumbers.length) errors.push(`GEM-unsafe numeric notation in ${filePath}: ${unsafeNumbers.join(', ')}`);
  }
  const modelPath = path.join(paths.entityDirectory, manifest.visual.modelVfs || '');
  let visualModel = '';
  const manifestCannons = manifest.weapon && Array.isArray(manifest.weapon.cannons)
    ? manifest.weapon.cannons
    : [];
  const hasMainCannon = manifestCannons.length > 0;
  if (!fs.existsSync(modelPath)) {
    errors.push(`Missing playable visual model: ${modelPath}`);
  } else {
    visualModel = fs.readFileSync(modelPath, 'utf8');
    try { parseSdl(visualModel); } catch (error) { errors.push(`Invalid playable model SDL ${modelPath}: ${error.message}`); }
    const unsafeNumbers = unsafeSdlNumbers(visualModel);
    if (unsafeNumbers.length) errors.push(`GEM-unsafe numeric notation in ${modelPath}: ${unsafeNumbers.join(', ')}`);
    for (const match of visualModel.matchAll(/\{(?:VolumeView|polyhedron)\s+"([^"]+)"/g)) {
      const assetPath = path.join(paths.entityDirectory, ...match[1].replace(/\\/g, '/').split('/'));
      if (!fs.existsSync(assetPath)) errors.push(`Playable local model asset is missing: ${assetPath}.`);
    }
    const requiredModelTokens = [
      '{bone "basis"', '{bone "body"', '{bone "emit1"', '{bone "emit2"',
      '{bone "trackl"', '{bone "trackr"', '{bone revolute "wheell1"', '{bone revolute "wheelr1"',
      'id=trackleft;', 'id=trackright;',
      '{volume "trackleft"', '{volume "trackright"'
    ];
    if (hasMainCannon) {
      requiredModelTokens.push(
        '{bone revolute "turret"', '{bone revolute "gun_rot"', '{bone "gun"',
        '{bone "foresight1"', '{volume "barrel1"', '{volume "breech"'
      );
    }
    if (manifest.visual && manifest.visual.damageEffects) {
      requiredModelTokens.push(
        '{bone "FXfire1"', '{bone "FXfire3"', '{bone "FXfire3_2"',
        '{bone "FXfire4"', '{bone "FXfire5"'
      );
    }
    for (const token of requiredModelTokens) {
      if (!visualModel.includes(token)) errors.push(`Playable visual model lacks ${token}.`);
    }
    if (!manifest.armor || !Array.isArray(manifest.armor.volumes) || !manifest.armor.volumes.length) {
      const fallbackVolumeTokens = ['{volume "body_s2g"'];
      if (hasMainCannon || visualModel.includes('{bone revolute "turret"')) {
        fallbackVolumeTokens.push('{volume "turret_s2g"');
      }
      if (hasMainCannon || visualModel.includes('{bone revolute "gun_rot"')) {
        fallbackVolumeTokens.push('{volume "mantlet_s2g"');
      }
      for (const token of fallbackVolumeTokens) {
        if (!visualModel.includes(token)) errors.push(`Playable fallback model lacks ${token}.`);
      }
    }
    if (crewPlacement && crewPlacement.enabled) {
      for (const placement of crewPlacement.placements || []) {
        if (!visualModel.includes(`{bone "${placement.bone}"`)) {
          errors.push(`Native crew place ${placement.place} lacks generated model bone ${placement.bone}.`);
        }
      }
    }
  }
  if (fs.existsSync(paths.defPath)) {
    const definition = fs.readFileSync(paths.defPath, 'utf8');
    if (!manifest.visual.modelVfs || path.basename(manifest.visual.modelVfs) !== manifest.visual.modelVfs) {
      errors.push('Playable definition must use a model staged locally beside the entity definition.');
    } else if (!definition.includes(`{extension "${manifest.visual.modelVfs}"}`)) {
      errors.push(`Playable definition does not load its local model ${manifest.visual.modelVfs}.`);
    }
    if (crewPlacement && crewPlacement.enabled) {
      if (crewPlacement.fileName && !definition.includes(`{extension "${crewPlacement.fileName}"}`)) {
        errors.push(`Playable definition does not load native crew extension ${crewPlacement.fileName}.`);
      } else if (!crewPlacement.fileName &&
        !definition.includes('("crew_human_visible_anm"') &&
        !definition.includes('("s2g_crew_human_hidden"') &&
        !definition.includes('("s2g_passenger_human_hidden"') &&
        !definition.includes('("s2g_passenger_human_visible"')) {
        errors.push('Playable definition lacks inline native crew placement.');
      }
      if (definition.includes(`("${manifest.crew.template}")`)) {
        errors.push('Playable definition mixes native crew placement with the old crew template.');
      }
    }
    if (hasMainCannon) {
      if (!definition.includes(`{weapon "${manifest.weapon.gunId}"`)) errors.push('Playable definition uses the wrong gun reference.');
      const primaryAmmunition = manifest.weapon && manifest.weapon.primaryAmmunition;
      if (!primaryAmmunition || !primaryAmmunition.operable || !(primaryAmmunition.totalRounds > 0)) {
        errors.push('Playable manifest lacks a usable Sprocket main-gun ammunition loadout.');
      } else {
        if (!definition.includes(cannonWeaponToken(manifest.weapon.gunId, primaryAmmunition))) {
          errors.push('Playable definition lacks the initial Sprocket main-gun round.');
        }
      }
    } else if (manifest.weapon && manifest.weapon.gunId) {
      errors.push('Cannonless playable manifest unexpectedly declares a main gun reference.');
    }
    for (const cannon of manifestCannons) {
      for (const token of [
        `{place "${cannon.place}"`,
        cannonWeaponToken(cannon.gunId, cannon.ammunition),
        `{foresight "${cannon.foresightBone}"}`
      ]) {
        if (!definition.includes(token)) errors.push(`Cannon ${cannon.place} lacks ${token}.`);
      }
      if (cannon.aiInManual) {
        for (const token of ['{basic}', '{ai_in_manual}']) {
          const start = definition.indexOf(`{place "${cannon.place}"`);
          const end = start < 0 ? -1 : definition.indexOf('\n    }', start);
          const block = start < 0 || end < 0 ? '' : definition.slice(start, end);
          if (!block.includes(token)) errors.push(`Autonomous cannon ${cannon.place} lacks ${token}.`);
        }
      }
      if (!visualModel.includes(`{bone "${cannon.foresightBone}"`)) {
        errors.push(`Cannon ${cannon.place} lacks visual foresight ${cannon.foresightBone}.`);
      }
      if (cannon.gunBone) {
        if (!definition.includes(`{bone "${cannon.gunBone}"`)) {
          errors.push(`Cannon ${cannon.place} lacks gameplay controller ${cannon.gunBone}.`);
        }
        if (!visualModel.includes(`{bone revolute "${cannon.gunBone}"`)) {
          errors.push(`Cannon ${cannon.place} lacks revolute visual bone ${cannon.gunBone}.`);
        }
      }
      if (cannon.turretBone) {
        if (!definition.includes(`{bone "${cannon.turretBone}"`)) {
          errors.push(`Cannon ${cannon.place} lacks gameplay turret controller ${cannon.turretBone}.`);
        }
        if (!visualModel.includes(`{bone revolute "${cannon.turretBone}"`)) {
          errors.push(`Cannon ${cannon.place} lacks revolute visual turret ${cannon.turretBone}.`);
        }
      }
    }
    const expectedInventory = vehicleAmmoInventory(manifestCannons.map(c => c.ammunition),
      manifest.weapon.secondary, manifest.weapon.smokeLaunchers, manifest.weapon.utilityInventory);
    for (const token of expectedInventory.match(/\{item "[^"]+" \d+\}/g) || []) {
      if (!definition.includes(token)) errors.push(`Invalid combined vehicle inventory: ${token}.`);
    }
    if (!manifest.crew || !manifest.crew.template ||
      (!definition.includes(`("${manifest.crew.template}")`) &&
        !(manifest.crew.nativePlacement && manifest.crew.nativePlacement.enabled))) {
      errors.push('Playable definition uses the wrong inferred crew template.');
    }
    for (const weapon of manifest.weapon && manifest.weapon.secondary && manifest.weapon.secondary.weapons || []) {
      if (weapon.operable) {
        const filling = weapon.initialFilling
          ? `{weapon "${weapon.gohWeaponId}" filling "${weapon.initialFilling}" ${weapon.beltRounds}}`
          : `{weapon "${weapon.gohWeaponId}" filled}`;
        const runtimePlace = secondaryWeaponRuntimePlace(manifest.weapon.secondary, weapon);
        const runtimeForesight = secondaryWeaponRuntimeForesight(weapon);
        const start = definition.indexOf(`{place "${runtimePlace}"`);
        const end = start < 0 ? -1 : definition.indexOf('\n    }', start);
        const block = start < 0 || end < 0 ? '' : definition.slice(start, end);
        for (const token of [
          `{place "${runtimePlace}"`,
          filling,
          `{foresight "${runtimeForesight}"}`,
          `{gunner "${weapon.operator && weapon.operator.gohPlace}"}`,
          `{item "${weapon.ammoInventoryItem}"`,
          `{bone "${weapon.yawBone}"`,
          `{bone "${weapon.pitchBone}"`,
          `{limits ${weapon.yawLimitsDeg.join(' ')}}`,
          `{limits ${weapon.pitchLimitsDeg.join(' ')}}`
        ]) {
          if (!definition.includes(token)) errors.push(`Secondary weapon ${weapon.place} lacks ${token}.`);
        }
        if (isFlameWeapon(weapon)) {
          const expectedType = weapon.mount === 'coaxial' ? 'coaxial_flamer' : 'secondary_flamer';
          const requiredFlameTokens = weapon.mount === 'coaxial'
            ? [`{type "${expectedType}"}`, '{basic}', '{ai_in_manual}']
            : [`{type "${expectedType}"}`, '{basic}', '("abm_mgun")'];
          for (const token of requiredFlameTokens) {
            if (!block.includes(token)) errors.push(`Flame weapon ${weapon.place} lacks ${token}.`);
          }
          if (!/^flamer\d+$/.test(runtimePlace)) {
            errors.push(`Flame weapon ${weapon.place} must use a native flamerN place name.`);
          }
        }
      }
      if (weapon.operator && weapon.operator.gohPlace === 'driver') {
        errors.push(`Secondary weapon ${weapon.place} is incorrectly assigned to the driver.`);
      }
      if (!visualModel.includes(`{bone "${weapon.foresightBone}"`)) {
        errors.push(`Secondary weapon ${weapon.place} lacks visual foresight ${weapon.foresightBone}.`);
      }
      const runtimeForesight = secondaryWeaponRuntimeForesight(weapon);
      if (runtimeForesight !== weapon.foresightBone && !visualModel.includes(`{bone "${runtimeForesight}"`)) {
        errors.push(`Secondary weapon ${weapon.place} lacks native visual foresight alias ${runtimeForesight}.`);
      }
    }
    const flameProfiles = flameInteractionProfiles(manifest.weapon && manifest.weapon.secondary);
    if (flameProfiles.length) {
      if (definition.includes('("flame_weapon"') || definition.includes('("flame_weapon_1x_shot"')) {
        errors.push('Playable definition contains unsafe inline flame runtime macro.');
      }
      if (!manifest.interactionEntity || manifest.interactionEntity.enabled !== true) {
        errors.push('Playable manifest lacks interaction_entity metadata for flamethrower runtime.');
      }
      if (!fs.existsSync(paths.interactionGeneratedPath)) {
        errors.push(`Missing generated flamethrower interaction profile: ${paths.interactionGeneratedPath}`);
      } else {
        const generatedInteraction = fs.readFileSync(paths.interactionGeneratedPath, 'utf8');
        try { parseSdl(generatedInteraction); } catch (error) {
          errors.push(`Invalid generated flamethrower interaction SDL ${paths.interactionGeneratedPath}: ${error.message}`);
        }
        for (const profile of flameProfiles) {
          for (const token of [
            `{add_view "${profile.view}" "${profile.place}" "${profile.foresight}"}`,
            `("${profile.macro}" args ${profile.place} ${profile.rangeM} ${profile.foresightIndex} ${profile.speed})`
          ]) {
            if (!generatedInteraction.includes(token)) {
              errors.push(`Generated flamethrower interaction lacks ${token}.`);
            }
          }
        }
      }
    }
    const trackBreakVisual = manifest.visual && manifest.visual.trackBreakVisual;
    if (trackBreakVisual && trackBreakVisual.enabled) {
      if (!manifest.interactionEntity || manifest.interactionEntity.enabled !== true) {
        errors.push('Playable manifest lacks interaction_entity metadata for track break visuals.');
      }
      if (!fs.existsSync(paths.interactionGeneratedPath)) {
        errors.push(`Missing generated track-break interaction profile: ${paths.interactionGeneratedPath}`);
      } else {
        const generatedInteraction = fs.readFileSync(paths.interactionGeneratedPath, 'utf8');
        try { parseSdl(generatedInteraction); } catch (error) {
          errors.push(`Invalid generated track-break interaction SDL ${paths.interactionGeneratedPath}: ${error.message}`);
        }
        const trackBreakBones = [
          ...(trackBreakVisual.left || []),
          ...(trackBreakVisual.right || [])
        ];
        for (const bone of trackBreakBones) {
          for (const token of [`{bone hide "${bone}"}`, `{bone show "${bone}"}`]) {
            if (!generatedInteraction.includes(token)) {
              errors.push(`Generated track-break interaction lacks ${token}.`);
            }
          }
        }
      }
    }
    const smoke = manifest.weapon && manifest.weapon.smokeLaunchers;
    if (smoke && smoke.enabled) {
      for (const token of [
        '"smoke"',
        '{extender "smokescreen"',
        `{itemTags "${smoke.itemTags}"}`,
        `{item "${smoke.item}" ${smoke.totalGrenades}}`
      ]) {
        if (!definition.includes(token)) errors.push(`Smoke-launcher profile lacks ${token}.`);
      }
      if (smoke.totalGrenades !== smoke.launcherCount * smoke.grenadesPerLauncher) {
        errors.push('Smoke-launcher ammunition does not provide three grenades per Sprocket object.');
      }
      for (const shot of smoke.shotBones || []) {
        for (const bone of [shot.bone, shot.fxBone].filter(Boolean)) {
          if (!visualModel.includes(`{bone "${bone}"`)) {
            errors.push(`Smoke-launcher profile lacks visual launch bone ${bone}.`);
          }
        }
      }
    }
    const utility = manifest.weapon && manifest.weapon.utilityInventory;
    if (utility && utility.explosiveCharge) {
      const token = `{item "${utility.explosiveCharge.item}" ${utility.explosiveCharge.count}}`;
      if (!definition.includes(token)) errors.push(`Vehicle utility inventory lacks ${token}.`);
    }
    const customAmmunition = manifest.weapon && manifest.weapon.customAmmunition;
    if (customAmmunition && customAmmunition.enabled) {
      const customManifestPath = path.join(root, 's2g-custom-ammunition.json');
      if (!fs.existsSync(customManifestPath)) errors.push(`Missing custom ammunition manifest: ${customManifestPath}`);
      for (const cannon of customAmmunition.cannons || []) {
        const gunPath = path.join(root, 'resource', 'set', 'stuff', 'gun', cannon.gunId);
        if (!fs.existsSync(gunPath)) errors.push(`Missing custom gun definition: ${gunPath}`);
        else {
          try { parseSdl(fs.readFileSync(gunPath, 'utf8')); } catch (error) {
            errors.push(`Invalid custom gun SDL ${gunPath}: ${error.message}`);
          }
        }
        if (!definition.includes(`{weapon "${cannon.gunId}"`)) {
          errors.push(`Playable definition does not use custom gun ${cannon.gunId}.`);
        }
        for (const shell of cannon.shells || []) {
          const shellPath = path.join(root, 'resource', ...String(shell.output).split('/'));
          if (!fs.existsSync(shellPath)) errors.push(`Missing custom shell definition: ${shellPath}`);
          else {
            try { parseSdl(fs.readFileSync(shellPath, 'utf8')); } catch (error) {
              errors.push(`Invalid custom shell SDL ${shellPath}: ${error.message}`);
            }
          }
        }
        for (const sharedIndex of cannon.sharedWeaponIndexes || []) {
          const sharedCannon = manifest.weapon.cannons[sharedIndex];
          if (!sharedCannon || sharedCannon.gunId !== cannon.gunId) {
            errors.push(`Shared cannon ${sharedIndex + 1} does not use custom gun ${cannon.gunId}.`);
          }
        }
      }
    }
    const profile = manifest.mobility && manifest.mobility.profile;
    if (!profile || !profile.speed || !profile.engine || !profile.terrain) {
      errors.push('Playable manifest lacks a complete Sprocket mobility profile.');
    } else {
      for (const [token, value] of [
        ['speed', profile.speed.forwardKph],
        ['reverse', profile.speed.reverseKph],
        ['traverse', profile.traverseDegPerSecond],
        ['weight', Number(manifest.vehicle.massKg) / 1000],
        ['power', profile.engine.powerHp],
        ['track', profile.terrain.trackPerformance]
      ]) {
        const precision = token === 'power' ? 1 : 3;
        if (!definition.includes(`${token}(${Number(value).toFixed(precision)})`)) {
          errors.push(`Playable definition uses the wrong Sprocket mobility ${token}.`);
        }
      }
    }
    if (!definition.includes(`fuel(${Number(manifest.mobility.fuel.capacityLiters).toFixed(3)})`)) {
      errors.push('Playable definition uses the wrong Sprocket fuel capacity.');
    }
    if (!definition.includes(`range(${Number(manifest.mobility.fuel.rangeKm).toFixed(3)})`)) {
      errors.push('Playable definition uses the wrong Sprocket fuel range.');
    }
    const engineSound = manifest.mobility && manifest.mobility.engineSound;
    if (!engineSound || !Array.isArray(engineSound.props) || !engineSound.props.includes('engine')) {
      errors.push('Playable manifest lacks an engine sound profile.');
    } else {
      if (definition.includes('{on "add_movement_sound" overload')) {
        errors.push('Playable definition contains unsafe root-level add_movement_sound handler.');
      }
      for (const prop of engineSound.props) {
        if (!definition.includes(`"${prop}"`)) {
          errors.push(`Playable definition lacks engine sound prop "${prop}".`);
        }
      }
      const soundProfile = engineSoundInteractionProfile(engineSound);
      if (!manifest.interactionEntity || manifest.interactionEntity.enabled !== true) {
        errors.push('Playable manifest lacks native interaction_entity engine-sound metadata.');
      }
      if (!soundProfile) {
        errors.push('Playable manifest lacks a valid native engine-sound macro.');
      } else {
        if (!manifest.interactionEntity || !manifest.interactionEntity.engineSound ||
          manifest.interactionEntity.engineSound.macro !== soundProfile.macro) {
          errors.push(`Playable interaction metadata lacks ${soundProfile.macro}.`);
        }
        if (!fs.existsSync(paths.interactionEntitySetPath)) {
          errors.push(`Missing interaction_entity include set: ${paths.interactionEntitySetPath}`);
        } else {
          const entitySet = fs.readFileSync(paths.interactionEntitySetPath, 'utf8');
          if (!entitySet.includes(S2G_INTERACTION_INCLUDE)) {
            errors.push(`interaction_entity/entity.set lacks ${S2G_INTERACTION_INCLUDE}.`);
          }
        }
        if (!fs.existsSync(paths.interactionGeneratedPath)) {
          errors.push(`Missing generated engine-sound interaction profile: ${paths.interactionGeneratedPath}`);
        } else {
          const generatedInteraction = fs.readFileSync(paths.interactionGeneratedPath, 'utf8');
          if (!generatedInteraction.includes(`{"${manifest.entityId} tank"`)) {
            errors.push(`Generated interaction lacks entity block for ${manifest.entityId}.`);
          }
          if (!generatedInteraction.includes(`("${soundProfile.macro}")`)) {
            errors.push(`Generated interaction lacks engine sound macro ${soundProfile.macro}.`);
          }
        }
      }
    }
  }
  const fuel = manifest.mobility && manifest.mobility.fuel;
  if (!fuel || !(Number(fuel.capacityLiters) > 0) || !(Number(fuel.consumptionLitersPerKm) > 0) || !(Number(fuel.rangeKm) > 0)) {
    errors.push('Playable manifest lacks a valid fuel-consumption profile.');
  }
  if (!manifest.crew || !Array.isArray(manifest.crew.assignments) ||
    manifest.crew.assignments.some((assignment) => !assignment.gohPlace)) {
    errors.push('Playable manifest lacks valid Sprocket-to-GoH crew assignments.');
  } else {
    const places = manifest.crew.assignments.map((assignment) => assignment.gohPlace);
    if (new Set(places).size !== places.length) errors.push('Playable crew assignments reuse a GoH place.');
  }
  const extensionSource = fs.existsSync(paths.extPath) ? fs.readFileSync(paths.extPath, 'utf8') : '';
  for (const volume of manifest.armor && manifest.armor.volumes || []) {
    const component = armorComponent(volume);
    const start = extensionSource.indexOf(`{volume "${volume.name}"`);
    const end = start < 0 ? -1 : extensionSource.indexOf('\n}', start);
    const block = start < 0 || end < 0 ? '' : extensionSource.slice(start, end + 2);
    if (!block.includes(`{component "${component}"}`)) {
      errors.push(`Armor volume ${volume.name} is not routed to gameplay component ${component}.`);
    }
  }
  if (!manifest.visual.runningGearAnimation || manifest.visual.runningGearAnimation.wheelBones !== 'revolute') {
    errors.push('Playable manifest lacks revolute Sprocket wheel animation metadata.');
  }
  if (!manifest.visual.runningGearAnimation || manifest.visual.runningGearAnimation.trackMeshSkinning !== true) {
    errors.push('Playable manifest lacks vanilla-compatible EPLY track skinning metadata.');
  }
  const suspension = manifest.visual.runningGearSuspension;
  if (!suspension || suspension.enabled !== true || !Array.isArray(suspension.groups) || !suspension.groups.length) {
    errors.push('Playable manifest lacks generated Sprocket suspension metadata.');
  } else {
    if (Number(suspension.groupCount) !== suspension.groups.length) {
      errors.push('Playable suspension group count does not match its generated groups.');
    }
    for (const group of suspension.groups) {
      if (!group.name || !visualModel.includes(`{bone prizmatic "${group.name}"`)) {
        errors.push(`Playable visual model lacks suspension bone ${group.name || '<unnamed>'}.`);
      }
    }
  }
  const damageModules = manifest.visual.damageModules && manifest.visual.damageModules.modules || [];
  if (manifest.visual.damageModules && !damageModules.length) {
    errors.push('Playable manifest declares an empty internal damage-module set.');
  }
  if (damageModules.length) {
    const components = new Set(damageModules.map((module) => module.component));
    const requiredComponents = ['engine', 'transmission', 'fuel'];
    if (manifestCannons.length > 0) requiredComponents.push('ammo');
    for (const required of requiredComponents) {
      if (!components.has(required)) errors.push(`Playable damage modules lack ${required}.`);
    }
    const extension = fs.existsSync(paths.extPath) ? fs.readFileSync(paths.extPath, 'utf8') : '';
    for (const module of damageModules) {
      if (!visualModel.includes(`{bone "${module.bone}"`)) {
        errors.push(`Playable visual model lacks internal bone ${module.bone}.`);
      }
      if (!visualModel.includes(`{volume "${module.name}"`)) {
        errors.push(`Playable visual model lacks internal volume ${module.name}.`);
      }
      if (module.component === 'engine' && !extension.includes(`{volume "${module.name}"`)) {
        errors.push(`Playable extension lacks engine component ${module.name}.`);
      }
      if (['ammo', 'fuel', 'transmission'].includes(module.component) &&
          !extension.includes(`("${module.component}" args "${module.name}")`)) {
        errors.push(`Playable extension lacks ${module.component} component ${module.name}.`);
      }
    }
  }
  if (manifest.damageInterface) {
    if (manifest.damageInterface.targetEntity !== manifest.entityId) {
      errors.push('Damage interface target does not match the playable entity.');
    }
    for (const requiredTarget of [
      manifest.entityId,
      manifest.visual.entityId,
      entitySlug(manifest.vehicle.name),
      `${manifest.entityId}_x`,
      `${manifest.entityId}_xx`
    ]) {
      if (!(manifest.damageInterface.targetEntities || []).includes(requiredTarget)) {
        errors.push(`Damage interface lacks runtime alias ${requiredTarget}.`);
      }
    }
    const damageInterfaceArchiveEntries = new Set(manifest.damageInterface.archiveEntries || []);
    for (const relativePath of manifest.damageInterface.files || []) {
      const filePath = path.join(root, ...relativePath.split('/'));
      if (!fs.existsSync(filePath)) errors.push(`Missing damage-interface asset: ${filePath}`);
      const entryName = relativePath.replace(/^resource\/interface\/scene\//, 'scene/');
      if (!damageInterfaceArchiveEntries.has(entryName)) {
        errors.push(`Damage-interface PAK lacks expected vehicle_view entry ${entryName}.`);
      }
    }
    if (!manifest.damageInterface.archiveFile) {
      errors.push('Damage interface lacks its dedicated PAK archive.');
    } else {
      const archivePath = path.join(root, ...manifest.damageInterface.archiveFile.split('/'));
      if (!fs.existsSync(archivePath)) {
        errors.push(`Missing damage-interface PAK: ${archivePath}`);
      } else {
        const packed = new PakArchive(archivePath);
        try {
          const names = new Set(packed.list('').filter((entry) => !entry.isDirectory).map((entry) => entry.name));
          for (const entryName of manifest.damageInterface.archiveEntries || []) {
            if (!names.has(entryName)) errors.push(`Damage-interface PAK lacks ${entryName}.`);
          }
        } finally {
          packed.close();
        }
      }
    }
    if (!manifest.damageInterface.damageReport || !manifest.damageInterface.damageReport.file) {
      errors.push('Damage interface lacks generated damage_report.set registration.');
    } else {
      const reportPath = path.join(root, ...manifest.damageInterface.damageReport.file.split('/'));
      if (!fs.existsSync(reportPath)) {
        errors.push(`Missing generated damage_report.set: ${reportPath}`);
      } else {
        const reportSource = fs.readFileSync(reportPath, 'utf8');
        try { parseSdl(reportSource); } catch (error) {
          errors.push(`Invalid generated damage_report.set: ${error.message}`);
        }
        const expectedTargets = manifest.damageInterface.damageReport.targets || [];
        for (const target of expectedTargets) {
          if (!reportSource.includes(`{target "${target}"}`)) {
            errors.push(`Generated damage_report.set lacks target ${target}.`);
          }
        }
      }
    }
  }
  if (manifest.armor && Array.isArray(manifest.armor.volumes) && manifest.armor.volumes.length) {
    for (const volume of manifest.armor.volumes) {
      if (!visualModel.includes(`{volume "${volume.name}"`)) {
        errors.push(`Playable visual model lacks exact armor volume ${volume.name}.`);
      }
      if (fs.existsSync(paths.extPath)) {
        const extension = fs.readFileSync(paths.extPath, 'utf8');
        if (!extension.includes(`{volume "${volume.name}"`)) {
          errors.push(`Playable extension lacks exact armor thickness for ${volume.name}.`);
        }
      }
      const route = volume.role === 'armor_hull'
        ? { prefix: 'body', bone: 'body' }
        : volume.role === 'armor_turret'
          ? { prefix: 'turret', bone: 'turret' }
          : volume.role === 'armor_mantlet'
            ? { prefix: 'mantlet', bone: 'gun_rot' }
            : null;
      const numbered = /^(turret|mantlet)_(\d+)_s2g/.exec(volume.name);
      if (route && numbered && Number(numbered[2]) > 1) {
        const suffix = Number(numbered[2]) - 1;
        route.bone = (route.prefix === 'turret' ? 'aux_turret' : 'gun_rot') + suffix;
      }
      if (route && !volume.name.startsWith(route.prefix)) {
        errors.push(`Exact armor volume ${volume.name} bypasses ${route.prefix} durability routing.`);
      }
      if (route && volume.bone !== route.bone) {
        errors.push(`Exact armor volume ${volume.name} targets ${volume.bone}, expected ${route.bone}.`);
      }
      if (route) {
        const blockStart = visualModel.indexOf(`{volume "${volume.name}"`);
        const blockEnd = blockStart < 0 ? -1 : visualModel.indexOf('\n}', blockStart);
        const block = blockStart < 0 || blockEnd < 0 ? '' : visualModel.slice(blockStart, blockEnd + 2);
        if (!block.includes(`{bone "${route.bone}"}`)) {
          errors.push(`Exact armor volume ${volume.name} is not attached to the ${route.bone} bone.`);
        }
      }
    }
  }
  warnings.push('Runtime track deformation on the generated EPLY SKIN still requires GEM Editor validation.');
  return { valid: errors.length === 0, errors, warnings, manifest, paths };
}

function generatePlayableVehicle(ir, modRoot, options = {}) {
  const requestedVehicleType = options.vehicleType || ir.classification.type;
  const paths = playablePaths(modRoot, ir.identity.name, requestedVehicleType, {
    vehicleFolder: options.vehicleFolder
  });
  if (!fs.existsSync(paths.visualManifestPath)) {
    throw new Error(`Playable generation requires ${paths.visualManifestPath}.`);
  }
  const visual = JSON.parse(fs.readFileSync(paths.visualManifestPath, 'utf8'));
  const proxyManifest = fs.existsSync(paths.proxyManifestPath)
    ? JSON.parse(fs.readFileSync(paths.proxyManifestPath, 'utf8'))
    : {};
  const hasMainCannon = (ir.weapons || []).length > 0;
  if (hasMainCannon && (!visual.riggedVisual || !visual.riggedVisual.primaryRig)) {
    throw new Error('Playable generation requires a rigged visual manifest.');
  }
  const automaticGuns = resolvePlayableGuns(
    ir,
    proxyManifest.proxy || {},
    options.referenceIndex,
    options.loadoutOverrides || {}
  );
  const customAmmunition = generateCustomAmmunition(
    ir,
    paths.root,
    automaticGuns,
    options.loadoutOverrides || {},
    options.gohInstall
  );
  const guns = customAmmunition.guns;
  const proxy = guns[0] || {};
  const stagedVisual = stagePlayableVisualAssets(paths, visual);
  const context = {
    entityId: paths.entityId,
    profile: paths.profile,
    visual,
    proxy,
    guns,
    modelFileName: stagedVisual.modelFileName,
    loadoutOverrides: options.loadoutOverrides || {}
  };
  const definition = playableDefinition(ir, context);
  requireSecondaryWeaponReferences(options.gohInstall, definition.secondaryWeapons);
  const interactionEntity = writePlayableInteractionEntity(paths, definition, {
    gohInstall: options.gohInstall
  });
  const extension = playableExtension(ir, paths.profile, visual, definition.crewPlacement);
  fs.mkdirSync(path.dirname(paths.localizationPath), { recursive: true });
  fs.writeFileSync(paths.defPath, normalizeSdlNumbers(definition.text), 'utf8');
  fs.writeFileSync(paths.extPath, normalizeSdlNumbers(extension.text), 'utf8');
  if (definition.crewPlacement && definition.crewPlacement.enabled && definition.crewPlacement.fileName) {
    fs.writeFileSync(
      path.join(paths.entityDirectory, definition.crewPlacement.fileName),
      normalizeSdlNumbers(definition.crewPlacement.text),
      'utf8'
    );
  }
  for (const variant of paths.destroyedVariants) {
    const destroyedModelFileName = stagedVisual.destroyedModelFileNames &&
      stagedVisual.destroyedModelFileNames[variant.suffix] || definition.modelVfs;
    fs.mkdirSync(variant.entityDirectory, { recursive: true });
    fs.writeFileSync(
      variant.defPath,
      normalizeSdlNumbers(destroyedVariantDefinition(
        paths.entityId,
        `../../${paths.entityId}/${destroyedModelFileName}`,
        variant.suffix,
        extension.armor.volumes
      )),
      'utf8'
    );
    if (fs.existsSync(variant.extPath)) fs.unlinkSync(variant.extPath);
  }
  const runtimeEntityAliases = [
    paths.entityId,
    visual.entityId,
    entitySlug(ir.identity.name),
    proxyManifest.entityId,
    ...paths.destroyedVariants.map((variant) => variant.entityId)
  ];
  for (const cleanupPath of playableLocalizationCleanupPaths(paths, options.gohInstall)) {
    if (fs.existsSync(cleanupPath)) fs.unlinkSync(cleanupPath);
  }
  const localizationFiles = playableLocalizationPaths(paths, options.gohInstall);
  const localizationArchives = new Map();
  for (const localizationFile of localizationFiles) {
    const localization = localizationText(runtimeEntityAliases, ir.identity.name, paths.vehicleType, {
      translated: localizationFile.language !== 'default'
    });
    fs.mkdirSync(path.dirname(localizationFile.path), { recursive: true });
    fs.writeFileSync(localizationFile.path, localization, 'utf8');
    if (!localizationArchives.has(localizationFile.archivePath)) localizationArchives.set(localizationFile.archivePath, []);
    localizationArchives.get(localizationFile.archivePath).push({
      name: localizationFile.archiveEntry,
      data: Buffer.from(localization, 'utf8')
    });
  }
  for (const [archivePath, entries] of localizationArchives) {
    fs.mkdirSync(path.dirname(archivePath), { recursive: true });
    mergeStoredZipEntries(archivePath, entries);
  }
  const damageInterface = options.gohInstall
    ? generateVehicleDamageInterface(
      paths.root,
      paths.entityId,
      options.gohInstall,
      runtimeEntityAliases.filter((entityId) => entityId !== paths.entityId),
      {
        ir,
        viewAliases: [
          'tank',
          paths.profile.target,
          paths.profile.directory,
          paths.vehicleType,
          ...paths.vehicleFolderSegments.slice(-1)
        ]
      }
    )
    : null;
  const unitIcon = stagePlayableUnitIcons(paths, ir, runtimeEntityAliases);
  const manifest = {
    schemaVersion: '1.6.0',
    generatedAt: new Date().toISOString(),
    entityId: paths.entityId,
    paths: {
      vehicleFolder: paths.vehicleFolder,
      vehicleType: paths.vehicleType,
      entityDirectoryVfs: `/entity/-vehicle/${paths.vehicleFolder}/${paths.entityId}`,
      destroyedDirectoryVfs: `/entity/-vehicle/${paths.vehicleFolder}/x`
    },
    vehicle: {
      name: ir.identity.name,
      sourcePath: ir.source.path,
      classification: paths.vehicleType,
      sourceClassification: ir.classification.type,
      massKg: definition.massKg
    },
    localization: {
      files: localizationFiles.map((entry) => ({
        language: entry.language,
        file: path.relative(paths.root, entry.path).replace(/\\/g, '/'),
        archiveFile: path.relative(paths.root, entry.archivePath).replace(/\\/g, '/'),
        archiveEntry: entry.archiveEntry
      }))
    },
    visual: {
      entityId: visual.entityId,
      modelVfs: definition.modelVfs,
      sourceModelVfs: `/entity/-vehicle/${paths.vehicleFolder}/${paths.entityId}/${visual.entityId}.mdl`,
      stagedModelVfs: `/entity/-vehicle/${paths.vehicleFolder}/${paths.entityId}/${visual.entityId}.mdl`,
      stagedAssets: stagedVisual.copied,
      rigProfile: visual.riggedVisual && visual.riggedVisual.primaryRig
        ? visual.riggedVisual.primaryRig.profile
        : null,
      physicalVolumes: visual.physicalVolumes.map((volume) => volume.name),
      ballisticCollision: visual.ballisticCollision || null,
      damageModules: visual.damageModules,
      damageEffects: visual.damageEffects,
      runningGearAnimation: visual.sprocketRunningGear && visual.sprocketRunningGear.animation,
      runningGearSuspension: visual.sprocketRunningGear && visual.sprocketRunningGear.suspension,
      trackBreakVisual: definition.trackVisual
    },
    unitIcon,
    weapon: {
      gunId: proxy.matchedGunId || null,
      primaryAmmunition: definition.mainAmmunition,
      sharedMount: definition.sharedMountCannons,
      cannons: definition.cannons,
      secondary: definition.secondaryWeapons,
      smokeLaunchers: definition.smokeLaunchers,
      utilityInventory: definition.utilityInventory,
      customAmmunition: customAmmunition.manifest
    },
    interactionEntity,
    crew: {
      ...definition.crew,
      nativePlacement: definition.crewPlacement,
      sourceOccupiedSeats: ir.crew.occupiedSeatCount,
      sourceRoleInference: ir.crew.roleInference
    },
    mobility: {
      powerHp: definition.powerHp,
      fallbackMethod: proxy.fallbackMethod || null,
      profile: definition.mobility,
      fuel: definition.fuel,
      engineSound: definition.engineSound
    },
    armor: extension.armor,
    destroyedVariants: paths.destroyedVariants.map((variant) => ({
      suffix: variant.suffix,
      entityId: variant.entityId,
      modelVfs: `../../${paths.entityId}/${stagedVisual.destroyedModelFileNames &&
        stagedVisual.destroyedModelFileNames[variant.suffix] || definition.modelVfs}`
    })),
    damageInterface
  };
  fs.writeFileSync(paths.manifestPath, `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');
  const validation = validatePlayableVehicle(paths.root);
  if (!validation.valid) throw new Error(`Generated playable vehicle is invalid: ${validation.errors.join(' ')}`);
  return validation;
}

module.exports = {
  playableEntityId,
  normalizeVehicleType,
  classificationProfile,
  vehicleFolderSegments,
  playablePaths,
  sprocketProfileDirectories,
  findSprocketProfileIcon,
  resizeImageFit,
  stagePlayableUnitIcons,
  playableGunProfileFromMatch,
  resolvePlayableGun,
  resolvePlayableGuns,
  sharedMountCannonProfile,
  shareEmptyCannonAmmunition,
  applyCannonAmmunitionOverrides,
  applySecondaryWeaponOverrides,
  armorProfile,
  sprocketFuelProfile,
  gearedSpeedKph,
  sprocketMobilityProfile,
  crewTemplateForRoles,
  sprocketCrewProfile,
  nativeCrewPlacementProfile,
  sprocketSecondaryWeaponProfile,
  sprocketSmokeLauncherProfile,
  smokeScreenDefinition,
  engineSoundCatalog,
  normalizeEngineSoundOverride,
  engineSoundProfile,
  engineSoundDefinition,
  secondaryWeaponProps,
  vehicleProps,
  spareArmorModules,
  externalSpareArmorExtension,
  externalSpareArmorProfile,
  flameInteractionProfiles,
  flameInteractionBlock,
  engineSoundInteractionProfile,
  playableInteractionBlock,
  mergeGeneratedInteractionBlock,
  ensureS2gInteractionInclude,
  writePlayableInteractionEntity,
  secondaryWeaponDefinition,
  constrainedSecondaryMovementLimits,
  secondaryWeaponControllerDefinition,
  secondaryWeaponTurretControllerDefinition,
  secondaryWeaponMantletControllerDefinition,
  normalizeLinkedFireGroupId,
  linkedFireGroupConfig,
  applyLinkedFireGroups,
  secondaryAmmoInventory,
  selectGohAmmoType,
  sprocketMainAmmunitionProfile,
  vehicleUtilityInventoryProfile,
  vehicleAmmoInventory,
  cannonWeaponDefinition,
  assignCannonCrew,
  linkCannonsByTurret,
  cannonControllerDefinition,
  playableExtension,
  playableDefinition,
  destroyedVariantDefinition,
  stagePlayableVisualAssets,
  validatePlayableVehicle,
  generateVehicleDamageInterface,
  generateShermanDamageInterface,
  generatePlayableVehicle
};
