'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { parseSdl, normalizeSdlNumbers, unsafeSdlNumbers } = require('./sdl-parser');
const { entitySlug } = require('./proxy-generator');
const { PakArchive } = require('./pak-reader');
const { writeStoredZip } = require('./zip-writer');
const { matchVehicleGuns } = require('../balance/gun-matcher');
const { secondaryWeaponProfileByKind } = require('../geometry/sprocket-accessories');
const { generateCustomAmmunition } = require('./custom-ammunition');

// Extracted from Sprocket 0.2.30 IL2CPP metadata:
// Sprocket.Vehicles.Powertrains.FuelConsumptionRules.FuelPerKilogramPerMetre.
const SPROCKET_FUEL_LITERS_PER_KG_METRE = 7.211538388673944e-8;
const GOH_FUEL_CONSUMPTION_MULTIPLIER = 4;
const NEWTON_METRE_RPM_PER_MECHANICAL_HP = 7120.909;
const MAX_PLAYABLE_ENTITY_ID_LENGTH = 36;
const DEFAULT_VEHICLE_EXPLOSIVE_CHARGE_ITEM = 'satchel_charge_usa';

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
  assault_gun: 'assault_gun',
  assaultgun: 'assault_gun',
  'assault gun': 'assault_gun',
  spg: 'assault_gun',
  'self propelled gun': 'assault_gun',
  self_propelled_gun: 'assault_gun'
});

function playableEntityId(vehicleName) {
  const full = `${entitySlug(vehicleName)}_native_playable`;
  if (full.length <= MAX_PLAYABLE_ENTITY_ID_LENGTH) return full;
  const readable = entitySlug(vehicleName)
    .replace(/^s2g_/, '')
    .slice(0, 16)
    .replace(/_+$/, '');
  const hash = crypto.createHash('sha256').update(full).digest('hex').slice(0, 6);
  return `s2g_${readable}_${hash}_playable`;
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
  const profiles = {
    light_tank: { directory: 'tank_light', target: 'tank_light', collider: 'tank.light', tier: 'tank_light_tier2', props: 'light' },
    heavy_tank: { directory: 'tank_heavy', target: 'tank_heavy', collider: 'tank.heavy', tier: 'tank_heavy_tier2', props: 'heavy' },
    super_heavy: { directory: 'tank_heavy', target: 'tank_heavy', collider: 'tank.heavy', tier: 'tank_heavy_tier3', props: 'heavy' },
    tank_destroyer: { directory: 'tank_destroyer', target: 'tank_destroyer', collider: 'tank.medium', tier: 'tank_medium_tier2', props: 'medium' },
    assault_gun: { directory: 'tank_destroyer', target: 'tank_destroyer', collider: 'tank.medium', tier: 'tank_medium_tier2', props: 'medium' },
    medium_tank: { directory: 'tank_medium', target: 'tank_medium', collider: 'tank.medium', tier: 'tank_medium_tier2', props: 'medium' }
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
  const entityId = playableEntityId(vehicleName);
  const vehicleType = normalizeVehicleType(classification);
  const profile = classificationProfile(vehicleType);
  const folderSegments = vehicleFolderSegments(options.vehicleFolder, profile);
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
    vehicleFolder: folderSegments.join('/'),
    vehicleFolderSegments: folderSegments,
    vehicleRoot,
    entityDirectory,
    defPath: path.join(entityDirectory, `${entityId}.def`),
    extPath: path.join(entityDirectory, `${entityId}.ext`),
    destroyedVariants,
    localizationPath: path.join(root, 'localizations', 'default', 'interface', 'text', 's2g_playable.pot'),
    manifestPath: path.join(root, 's2g-playable-manifest.json'),
    visualManifestPath: path.join(root, 's2g-vehicle-visual.json'),
    proxyManifestPath: path.join(root, 's2g-proxy-manifest.json')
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
  return { modelFileName, sourceDirectory, copied };
}

function resolvePlayableGun(ir, proxy = {}, referenceIndex = null) {
  if (referenceIndex) {
    const report = matchVehicleGuns(ir, referenceIndex, 1);
    const match = report.weapons[0] && report.weapons[0].matches[0] || null;
    if (match) {
      return {
        ...proxy,
        matchedGunId: match.gunId,
        matchedGun: {
          id: match.reference.id,
          filling: match.reference.filling,
          ammunitionTypes: match.reference.ammunitionTypes,
          shellIds: match.reference.shellIds
        },
        gunMatchScore: match.score,
        fallbackMethod: proxy.fallbackMethod || 'direct native gun match without a vanilla vehicle proxy'
      };
    }
  }
  if (proxy.matchedGunId && proxy.matchedGun) return proxy;
  throw new Error('Playable generation requires a matched GoH gun reference or a current GoH reference index.');
}

function resolvePlayableGuns(ir, proxy = {}, referenceIndex = null) {
  if (!referenceIndex) return [resolvePlayableGun(ir, proxy, null)];
  const report = matchVehicleGuns(ir, referenceIndex, 1);
  return report.weapons.map((weaponReport, index) => {
    const match = weaponReport.matches[0];
    if (!match) throw new Error(`No GoH gun match for Sprocket cannon ${index + 1}.`);
    const filling = match.reference.filling;
    const indexedShellIds = (referenceIndex.shells || [])
      .map((shell) => shell.id)
      .filter((id) => filling && String(id).startsWith(`${filling}.`));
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
        filling,
        ammunitionTypes,
        shellIds
      },
      gunMatchScore: match.score,
      fallbackMethod: 'direct native gun match without a vanilla vehicle proxy'
    };
  });
}

function sharedMountCannonProfile(ir, visual) {
  const weapons = ir.weapons || [];
  const rig = visual && visual.riggedVisual && visual.riggedVisual.primaryRig;
  const rigPlan = visual && visual.riggedVisual && visual.riggedVisual.weaponRigPlan;
  const muzzles = visual && visual.sprocketWeapons && visual.sprocketWeapons.muzzles || [];
  if (!weapons.length || !rig) return { supported: false, reason: 'primary rig unavailable', weapons: [] };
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
    const visible = entry && entry.visible === true;
    if (Number.isFinite(Number(entry && entry.objectVuid))) {
      byObjectVuid.set(Number(entry.objectVuid), visible);
    }
    if (entry && entry.place) byPlace.set(String(entry.place), visible);
  }
  return { byObjectVuid, byPlace, hasExplicit: byObjectVuid.size > 0 || byPlace.size > 0 };
}

function placementVisibleByOverride(placement, visibility) {
  if (visibility.byObjectVuid.has(Number(placement.objectVuid))) {
    return visibility.byObjectVuid.get(Number(placement.objectVuid)) === true;
  }
  if (visibility.byPlace.has(String(placement.place))) {
    return visibility.byPlace.get(String(placement.place)) === true;
  }
  return placement.place !== 'driver';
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
  const visiblePlacements = placements.filter((placement) => placementVisibleByOverride(placement, visibility));
  const hiddenPlacements = placements.filter((placement) => !placementVisibleByOverride(placement, visibility));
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
    hiddenPlacements.length ? [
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
      ...hiddenPlacements.map((placement) =>
        `("s2g_crew_human_hidden" place(${placement.place}) visor(${placement.visor}))`
      ),
      ''
    ].join('\n') : null,
    ...visiblePlacements.map((placement) =>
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
    hiddenPlaces: hiddenPlacements.map((placement) => placement.place),
    visiblePlaces: visiblePlacements.map((placement) => placement.place),
    placements,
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

function vehicleProps(profile, smokeLaunchers = null) {
  const props = [
    profile && profile.props || 'medium',
    'vision_lev04',
    'muzzle_75mm_76mm',
    'diesel'
  ];
  if (smokeLaunchers && smokeLaunchers.enabled) {
    props.push('smoke', '4in_2x');
  }
  return [...new Set(props)].map((prop) => `"${prop}"`).join(' ');
}

function secondaryWeaponDefinition(profile) {
  return profile.weapons.filter((weapon) => weapon.operable).map((weapon) => {
    const filling = weapon.initialFilling
      ? `filling "${weapon.initialFilling}" ${weapon.beltRounds}`
      : 'filled';
    const type = weapon.mount === 'roof'
      ? 'aa'
      : weapon.mount === 'coaxial' ? 'coaxial' : 'hull';
    return `    {place "${weapon.place}"
      {type "${type}"}
      {weapon "${weapon.gohWeaponId}" ${filling}}
      {foresight "${weapon.foresightBone}"}
      {gunner "${weapon.operator.gohPlace}"}
      {charger "${weapon.operator.gohPlace}"}
      ("abm_mgun")
      {basic}
      {ai_in_manual}
    }`;
  }).join('\n');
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
      const entry = `set/stuff/mgun/${weapon.gohWeaponId}`;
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
    method: 'Sprocket spareTracks/spareWheel mapped to GoH shield_track cut_part components',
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

function playableExtension(ir, profile, visual = null) {
  const hull = armorProfile(ir, 'hull');
  const turret = armorProfile(ir, 'turret');
  const mantlet = armorProfile(ir, 'gun_mount');
  const exactVolumes = (visual && visual.physicalVolumes || []).filter((volume) =>
    volume.shape === 'polyhedron' && Number.isFinite(Number(volume.thicknessMm))
  );
  const optimizedVolumes = (visual && visual.physicalVolumes || []).filter((volume) =>
    ['component_merged', 'component_bounds'].includes(volume.optimization)
  );
  const internals = internalDamageExtension(visual);
  const externalSpareArmor = externalSpareArmorExtension(visual);
  const externalSpareArmorInfo = externalSpareArmorProfile(visual);
  if (optimizedVolumes.length) {
    const profileByRole = { armor_hull: hull, armor_turret: turret, armor_mantlet: mantlet };
    return {
      text: `; Generated Sprocket armor bridge. One convex native volume per damage component for fast spawning.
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
        method: 'one runtime convex body/turret/mantlet component with directional Sprocket thickness',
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
      text: `; Generated Sprocket armor bridge. One closed convex collision prism per source plate face.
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
        method: 'one closed convex collision prism per source plate face with exact mean thickness',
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

function cannonWeaponDefinition(cannons) {
  return cannons.map((cannon, index) => `    {place "${cannon.place}"
      ${index === 0 || cannon.independentRig ? '{RestoreIKAfterAim}' : '{type "coaxial"}'}
      {weapon "${cannon.gunId}" ${cannon.ammunition.initialItem
        ? `filling "${cannon.ammunition.initialItem}" 1`
        : 'filled'}}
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
  let turretIndex = 0;
  return cannons.map((cannon) => {
    const key = cannon.turretBone || `fixed:${cannon.gunBone || cannon.place}`;
    if (!turretAssignments.has(key)) {
      const gunnerPlace = gunnerSlots[turretIndex] || fallback[turretIndex] || gunnerSlots[0] || 'gunner';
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
    const rackIds = (profile && profile.racks || []).map((rack) => Number(rack.objectVuid));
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
    if (profile && profile.initialItem) {
      for (const id of rackIds) claimedRackOwners.set(id, index);
      return profile;
    }
    const caliber = Number(ir.weapons[index] && ir.weapons[index].caliberMm);
    const donorIndex = profiles.findIndex((candidate, candidateIndex) =>
      candidateIndex !== index && candidate && candidate.initialItem &&
      Number(ir.weapons[candidateIndex] && ir.weapons[candidateIndex].caliberMm) === caliber
    );
    if (donorIndex < 0) return profile;
    const donor = profiles[donorIndex];
    const shared = {
      ...profile,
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
    if (!override) return profile;
    if (profile.sharedPoolWeaponIndex !== undefined) {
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

function applySecondaryWeaponOverrides(profile, overrides = {}) {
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
      return {
        ...weapon,
        ...selected,
        sourceObjectVuid: weapon.sourceObjectVuid,
        sourcePartGuid: weapon.sourcePartGuid,
        sourcePartName: weapon.sourcePartName,
        place: weapon.place,
        foresightBone: weapon.foresightBone,
        yawBone: weapon.yawBone,
        pitchBone: weapon.pitchBone,
        assetFileName: weapon.assetFileName,
        sourcePositionM: weapon.sourcePositionM,
        operator: weapon.operator,
        operable: Boolean(weapon.operator),
        reserveRounds,
        selectedKind: selected.kind,
        userConfigured: true
      };
    })
  };
}

function playableDefinition(ir, context) {
  const crew = sprocketCrewProfile(ir);
  const crewPlacement = nativeCrewPlacementProfile(crew, context.visual, context.loadoutOverrides);
  const secondaryWeapons = applySecondaryWeaponOverrides(
    sprocketSecondaryWeaponProfile(context.visual, crew),
    context.loadoutOverrides
  );
  const smokeLaunchers = sprocketSmokeLauncherProfile(context.visual);
  const utilityInventory = vehicleUtilityInventoryProfile(
    context.loadoutOverrides && context.loadoutOverrides.utility || {}
  );
  const sharedMountCannons = sharedMountCannonProfile(ir, context.visual);
  if (!sharedMountCannons.supported) {
    throw new Error(`Unsupported cannon layout: ${sharedMountCannons.reason}.`);
  }
  const cannonAmmunition = applyCannonAmmunitionOverrides(
    shareEmptyCannonAmmunition(ir, context.guns.map((gun, index) =>
      sprocketMainAmmunitionProfile(ir, gun, index)
    )),
    context.guns,
    context.loadoutOverrides
  );
  const cannons = linkCannonsByTurret(assignCannonCrew(sharedMountCannons.weapons.map((weapon, index) => ({
    ...weapon,
    gunId: context.guns[index].matchedGunId,
    gunMatchScore: context.guns[index].gunMatchScore,
    ammunition: cannonAmmunition[index]
  })), crew), crew);
  const mainAmmunition = cannonAmmunition[0];
  const crewCount = crew.count;
  const massKg = Number(ir.physical.massKg);
  const tonnes = massKg / 1000;
  const mobility = sprocketMobilityProfile(ir, context.proxy);
  const powerHp = mobility.engine.powerHp;
  const elevation = context.visual.riggedVisual.primaryRig.elevationDeg;
  const traverse = context.visual.riggedVisual.primaryRig.traverseDeg;
  const modelVfs = context.modelFileName;
  const fuel = sprocketFuelProfile(ir, context.visual);
  return {
    modelVfs,
    crewCount,
    crew,
    crewPlacement,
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
    utilityInventory,
    text: `; Generated native playable bridge — first runtime integration milestone.
; Source blueprint: ${ir.source.path}
; Visual rig: ${context.visual.entityId}
; Balanced gun reference: ${context.proxy.matchedGunId}
{game_entity
  (include "/properties/tank.ext")
  (include "/properties/selection/vehicle.inc" scale(1.1))
  {props ${vehicleProps(context.profile, smokeLaunchers)}}
  {extension "${modelVfs}"}
${crewPlacement.enabled && crewPlacement.fileName ? `  {extension "${crewPlacement.fileName}"}` : ''}
  (include "${context.entityId}.ext")
  {PatherId "m4a3"}
  {targetclass "${context.profile.target}"}
  {targetSelector "${context.profile.target}"}
  {collider "${context.profile.collider}"}

${crewPlacement.enabled ? crewPlacement.text : `  ("${crew.template}")`}

${smokeScreenDefinition(smokeLaunchers)}

${vehicleAmmoInventory(cannonAmmunition, secondaryWeapons, smokeLaunchers, utilityInventory)}

  {Weaponry
    ("restore_ik_time")
${cannonWeaponDefinition(cannons)}
${secondaryWeaponDefinition(secondaryWeapons)}
  }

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
${secondaryWeaponControllerDefinition(secondaryWeapons)}
}
`
  };
}

function localizationPot(entityIds, vehicleName) {
  const ids = [...new Set((Array.isArray(entityIds) ? entityIds : [entityIds]).filter(Boolean))];
  const escaped = String(vehicleName).replace(/\\/g, '\\\\').replace(/"/g, '\\"');
  const entries = ids.map((entityId) => `msgctxt "desc/entity/${entityId}"
msgid "${escaped} (Sprocket native playable)"
msgstr ""`).join('\n\n');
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

function generateShermanDamageInterface(modRoot, entityId, gohInstall, aliases = []) {
  const sourceEntity = 'm4a2_75_early_rus';
  const archivePath = path.join(path.resolve(gohInstall), 'resource', 'interface', 'scene.pak');
  if (!fs.existsSync(archivePath)) throw new Error(`GoH interface scene archive is missing: ${archivePath}`);
  const sourcePrefix = `scene/vehicle_view/${sourceEntity}/`;
  const targetEntities = [...new Set([entityId, ...aliases].filter(Boolean))];
  const archive = new PakArchive(archivePath);
  const files = [];
  const packedEntries = [];
  try {
    const entries = archive.list(sourcePrefix).filter((entry) =>
      !entry.isDirectory && /\.(?:ebm|tga)$/i.test(entry.name)
    );
    if (!entries.length) throw new Error(`Sherman damage interface is absent from ${archivePath}.`);
    for (const entry of entries) {
      const relativePath = entry.name.slice(sourcePrefix.length);
      const content = archive.read(entry.name);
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
  const interfaceArchivePath = path.join(
    path.resolve(modRoot),
    'resource',
    'interface',
    's2g_vehicle_view.pak'
  );
  const packed = writeStoredZip(interfaceArchivePath, packedEntries);
  return {
    source: 'vanilla Sherman M4A2 75 early damage panel',
    sourceEntity,
    targetEntity: entityId,
    targetEntities,
    delivery: 'loose files plus a dedicated interface PAK',
    archiveFile: path.relative(path.resolve(modRoot), interfaceArchivePath).replace(/\\/g, '/'),
    archiveEntries: packed.entries,
    componentIcons: ['body', 'engine', 'gun', 'trackleft', 'trackright', 'transmission', 'turret'],
    files
  };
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
  if (defVfsPath.length >= 127) {
    errors.push(`Playable entity VFS path exceeds GEM's safe SDL limit: ${defVfsPath.length} characters.`);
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
    for (const token of [
      '{bone "basis"', '{bone revolute "turret"', '{bone revolute "gun_rot"', '{bone "gun"',
      '{bone "foresight1"', '{bone "emit1"', '{bone "emit2"',
      '{bone "trackl"', '{bone "trackr"', '{bone revolute "wheell1"', '{bone revolute "wheelr1"',
      'id=trackleft;', 'id=trackright;',
      '{volume "trackleft"', '{volume "trackright"',
      '{volume "barrel1"', '{volume "breech"'
      , '{bone "FXfire1"', '{bone "FXfire3"', '{bone "FXfire3_2"',
      '{bone "FXfire4"', '{bone "FXfire5"'
    ]) {
      if (!visualModel.includes(token)) errors.push(`Playable visual model lacks ${token}.`);
    }
    if (!manifest.armor || !Array.isArray(manifest.armor.volumes) || !manifest.armor.volumes.length) {
      for (const token of ['{volume "body_s2g"', '{volume "turret_s2g"', '{volume "mantlet_s2g"']) {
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
        !definition.includes('("s2g_crew_human_hidden"')) {
        errors.push('Playable definition lacks inline native crew placement.');
      }
      if (definition.includes(`("${manifest.crew.template}")`)) {
        errors.push('Playable definition mixes native crew placement with the old crew template.');
      }
    }
    if (!definition.includes(`{weapon "${manifest.weapon.gunId}"`)) errors.push('Playable definition uses the wrong gun reference.');
    const primaryAmmunition = manifest.weapon && manifest.weapon.primaryAmmunition;
    if (!primaryAmmunition || !primaryAmmunition.operable || !(primaryAmmunition.totalRounds > 0)) {
      errors.push('Playable manifest lacks a usable Sprocket main-gun ammunition loadout.');
    } else {
      if (!definition.includes(`{weapon "${manifest.weapon.gunId}" filling "${primaryAmmunition.initialItem}" 1}`)) {
        errors.push('Playable definition lacks the initial Sprocket main-gun round.');
      }
      for (const entry of primaryAmmunition.loadout || []) {
        if (!definition.includes(`{item "${entry.item}" ${entry.rounds}}`)) {
          errors.push(`Playable definition lacks ${entry.rounds} rounds of ${entry.item}.`);
        }
      }
    }
    for (const cannon of manifest.weapon && manifest.weapon.cannons || []) {
      for (const token of [
        `{place "${cannon.place}"`,
        `{weapon "${cannon.gunId}" ${cannon.ammunition.initialItem
          ? `filling "${cannon.ammunition.initialItem}" 1`
          : 'filled'}}`,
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
      for (const entry of cannon.ammunition.loadout || []) {
        if (!definition.includes(`{item "${entry.item}" ${entry.rounds}}`)) {
          errors.push(`Cannon ${cannon.place} lacks ${entry.rounds} rounds of ${entry.item}.`);
        }
      }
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
        for (const token of [
          `{place "${weapon.place}"`,
          filling,
          `{foresight "${weapon.foresightBone}"}`,
          `{gunner "${weapon.operator && weapon.operator.gohPlace}"}`,
          `{item "${weapon.ammoInventoryItem}"`,
          `{bone "${weapon.yawBone}"`,
          `{bone "${weapon.pitchBone}"`,
          `{limits ${weapon.yawLimitsDeg.join(' ')}}`,
          `{limits ${weapon.pitchLimitsDeg.join(' ')}}`
        ]) {
          if (!definition.includes(token)) errors.push(`Secondary weapon ${weapon.place} lacks ${token}.`);
        }
      }
      if (weapon.operator && weapon.operator.gohPlace === 'driver') {
        errors.push(`Secondary weapon ${weapon.place} is incorrectly assigned to the driver.`);
      }
      if (!visualModel.includes(`{bone "${weapon.foresightBone}"`)) {
        errors.push(`Secondary weapon ${weapon.place} lacks visual foresight ${weapon.foresightBone}.`);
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
    for (const required of ['engine', 'transmission', 'ammo', 'fuel']) {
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
    if ((manifest.damageInterface.archiveEntries || []).length !== (manifest.damageInterface.files || []).length) {
      errors.push('Damage-interface PAK and loose-file lists differ.');
    }
    for (const relativePath of manifest.damageInterface.files || []) {
      const filePath = path.join(root, ...relativePath.split('/'));
      if (!fs.existsSync(filePath)) errors.push(`Missing Sherman damage-interface asset: ${filePath}`);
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
  if (!visual.riggedVisual || !visual.riggedVisual.primaryRig) {
    throw new Error('Playable generation requires a rigged visual manifest.');
  }
  const automaticGuns = resolvePlayableGuns(ir, proxyManifest.proxy || {}, options.referenceIndex);
  const customAmmunition = generateCustomAmmunition(
    ir,
    paths.root,
    automaticGuns,
    options.loadoutOverrides || {},
    options.gohInstall
  );
  const guns = customAmmunition.guns;
  const proxy = guns[0];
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
  const extension = playableExtension(ir, paths.profile, visual);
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
    fs.mkdirSync(variant.entityDirectory, { recursive: true });
    fs.writeFileSync(
      variant.defPath,
      normalizeSdlNumbers(destroyedVariantDefinition(
        paths.entityId,
        `../../${paths.entityId}/${definition.modelVfs}`,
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
  fs.writeFileSync(paths.localizationPath, localizationPot(runtimeEntityAliases, ir.identity.name), 'utf8');
  const damageInterface = options.gohInstall
    ? generateShermanDamageInterface(
      paths.root,
      paths.entityId,
      options.gohInstall,
      runtimeEntityAliases.filter((entityId) => entityId !== paths.entityId)
    )
    : null;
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
    visual: {
      entityId: visual.entityId,
      modelVfs: definition.modelVfs,
      sourceModelVfs: `/entity/-vehicle/${paths.vehicleFolder}/${paths.entityId}/${visual.entityId}.mdl`,
      stagedModelVfs: `/entity/-vehicle/${paths.vehicleFolder}/${paths.entityId}/${visual.entityId}.mdl`,
      stagedAssets: stagedVisual.copied,
      rigProfile: visual.riggedVisual.primaryRig.profile,
      physicalVolumes: visual.physicalVolumes.map((volume) => volume.name),
      damageModules: visual.damageModules,
      runningGearAnimation: visual.sprocketRunningGear && visual.sprocketRunningGear.animation,
      runningGearSuspension: visual.sprocketRunningGear && visual.sprocketRunningGear.suspension
    },
    weapon: {
      gunId: proxy.matchedGunId,
      primaryAmmunition: definition.mainAmmunition,
      sharedMount: definition.sharedMountCannons,
      cannons: definition.cannons,
      secondary: definition.secondaryWeapons,
      smokeLaunchers: definition.smokeLaunchers,
      utilityInventory: definition.utilityInventory,
      customAmmunition: customAmmunition.manifest
    },
    crew: {
      ...definition.crew,
      nativePlacement: definition.crewPlacement,
      sourceOccupiedSeats: ir.crew.occupiedSeatCount,
      sourceRoleInference: ir.crew.roleInference
    },
    mobility: {
      powerHp: definition.powerHp,
      fallbackMethod: proxy.fallbackMethod,
      profile: definition.mobility,
      fuel: definition.fuel
    },
    armor: extension.armor,
    destroyedVariants: paths.destroyedVariants.map((variant) => ({
      suffix: variant.suffix,
      entityId: variant.entityId,
      modelVfs: `../../${paths.entityId}/${definition.modelVfs}`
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
  vehicleProps,
  spareArmorModules,
  externalSpareArmorExtension,
  externalSpareArmorProfile,
  secondaryWeaponDefinition,
  secondaryWeaponControllerDefinition,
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
  generateShermanDamageInterface,
  generatePlayableVehicle
};
