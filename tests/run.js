'use strict';

const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const { analyzeBlueprint } = require('../src/s2g/sprocket');
const { convertV2, orthogonalRackCapacity } = require('../src/s2g/sprocket/adapters/v2');
const { validateSourceDocument } = require('../src/s2g/validation/source');
const { summarizeMesh } = require('../src/s2g/sprocket/geometry');
const { PakArchive } = require('../src/s2g/goh/pak-reader');
const {
  parseSdl,
  groups,
  groupName,
  namedArguments,
  unsafeSdlNumbers,
  normalizeSdlNumbers
} = require('../src/s2g/goh/sdl-parser');
const { parseGunDefinition } = require('../src/s2g/goh/reference-index');
const { matchGun } = require('../src/s2g/balance/gun-matcher');
const { vehicleBlueprintFiles, auditVehicle, auditLibrary, markdownAudit } = require('../src/s2g/audit/library-audit');
const { parseSteamLibraryFolders, discoverGamePaths } = require('../src/s2g/path-discovery');
const { createOperationReporter } = require('../src/s2g/operation');
const { clearManagedCache } = require('../src/s2g/cache-management');
const { machineGunCatalog, ammunitionRows, engineSoundCatalog: loadoutEngineSoundCatalog } = require('../src/s2g/loadout-editor');
const {
  validateCustomShell,
  patchGunDefinition,
  patchShellDefinition,
  selectedAmmunitionTypes,
  sharesSourceAmmunition
} = require('../src/s2g/goh/custom-ammunition');
const {
  DEFAULT_OUTPUT_ROOT,
  slugify: guiSlugify,
  isPathInside,
  listBlueprints,
  conversionRequest,
  defaultVehicleFolderForFaction,
  appendJobLog,
  safeTokenMatch
} = require('../src/gui/server');
const { buildPreviewScene } = require('../src/gui/preview');
const {
  eulerDegreesToQuaternion,
  eulerDegreesToUnityQuaternion,
  rotateVectorByQuaternion,
  applyWorldTransformUnityEuler
} = require('../src/s2g/geometry/coordinate-system');
const { triangulateFaces, vertexNormals, buildGltf } = require('../src/s2g/geometry/gltf-exporter');
const { calculateWorldBounds } = require('../src/s2g/validation/geometry');
const { cubeMesh, encodeEply, parseEply } = require('../src/s2g/goh/eply');
const {
  encodeVolume,
  parseVolume,
  volumeEdgeTopology,
  volumeConnectedComponents,
  sideFromNormal
} = require('../src/s2g/goh/volume');
const {
  buildFacePrism,
  mergePlateMeshes,
  meshBounds,
  buildSprocketArmorVolumes
} = require('../src/s2g/geometry/sprocket-armor-volumes');
const { generateMeshSpike, validateMeshSpike } = require('../src/s2g/goh/mesh-spike');
const {
  sprocketToGem,
  buildGemVehicleMesh,
  MAX_GEM_SOURCE_VERTICES
} = require('../src/s2g/geometry/gem-mesh');
const { decodeLz4Block } = require('../src/s2g/sprocket/unityfs');
const {
  RAW_HUMAN_SCALE,
  APPLIED_HUMAN_SCALE,
  readEplyBounds,
  defaultHumanCalibration
} = require('../src/s2g/geometry/human-scale');
const {
  generateVehicleVisual,
  validateVehicleVisual,
  visualModel,
  crewSeatBoneFragment,
  fightingCompartmentCollisionProfile,
  exhaustOutletsFromAccessories,
  smokePointsFromExhaustOutlets,
  damageEffectsFragment,
  cannonMuzzleBoneFragment,
  staticHullFragment,
  weaponAnimationFragment,
  secondaryWeaponForesightFragment,
  smokeLauncherBoneFragment,
  smokeLauncherShotBones
} = require('../src/s2g/goh/vehicle-visual');
const { expandedArrayPositions } = require('../src/s2g/geometry/procedural-parts');
const { addMeshTangents } = require('../src/s2g/geometry/mesh-tangents');
const { parseObj, ensureGemWinding } = require('../src/s2g/geometry/obj-mesh');
const {
  supportTrackPath,
  wheelGuidedTrackPath,
  sprocketTrackPath,
  closedPolylineMetrics,
  resolveLateralPlacement,
  wheelMeshFromObj,
  groupRoadwheelsForSuspension,
  runningGearLayout,
  runningGearLayoutText,
  validateRunningGearLayout,
  validateRunningGearBoundary,
  runningGearBoundaryErrorMessage,
  trackMeshesFromObj,
  trackSkinGroups,
  trackSkinInfluence,
  sprocketSuspensionProfile,
  wheelMountSourceAxisScale,
  roadwheelSuspensionVisualOffsetGem,
  runningGearWheelPositionGem,
  mirrorSprocketRunningGearMeshSide,
  mirrorSprocketRunningGearWheelMeshSide,
  mirrorSprocketRunningGearMountModelSide,
  effectiveWheelMountRearFacing,
  wheelMountRearFacingAxis,
  alignAxleRodInward,
  centerMountBetweenPairedRoadwheels,
  mountHasVisibleSuspension
} = require('../src/s2g/geometry/sprocket-running-gear');
const { readCatalogObject } = require('../src/s2g/sprocket/addressables-catalog');
const { parsePartJson } = require('../src/s2g/sprocket/part-registry');
const {
  buildSprocketWeaponAssets,
  casemateExposureAdjustment,
  ensureGemClockwiseWinding
} = require('../src/s2g/geometry/sprocket-weapons');
const {
  decodePng,
  encodePng,
  encodeTga,
  encodeUnitIconTga,
  encodeDdsBc3,
  applyPaintJob,
  blendWithPaintMask
} = require('../src/s2g/geometry/raster');
const {
  vehicleAtlasLayout,
  remapMeshUvToAtlas,
  exportSprocketTextures
} = require('../src/s2g/geometry/sprocket-textures');
const { exportSprocketPartMaterial } = require('../src/s2g/geometry/sprocket-materials');
const {
  GUN_LOCAL_AXES,
  resolvePrimaryTurretRig,
  resolveWeaponRigPlan,
  splitMeshForPrimaryRig,
  splitMeshForWeaponRigPlan
} = require('../src/s2g/geometry/sprocket-rig');
const {
  collectPartModels,
  transformPartModelMesh
} = require('../src/s2g/geometry/sprocket-part-models');
const {
  accessoryRigRole,
  accessoryExportCategory,
  isExternalAccessoryNode,
  accessoryUsesNativeDecorationTexture,
  spareArmorKind,
  spareTrackSegmentCount,
  spareTrackSegmentPitchM,
  transformPlacedPartModelMesh,
  dynamicPartTargetSize,
  exhaustComponentProfile,
  placedExhaustOutlet,
  accessoryRigBinding,
  secondaryWeaponPartProfile
} = require('../src/s2g/geometry/sprocket-accessories');
const {
  extractBraceBlock,
  absoluteVolumeViews,
  referencedVolumeViews,
  roadwheelLongitudinalAxleStepM,
  roadwheelLateralAxleStepM,
  automaticWheelInstances,
  sprocketTrackEnvelope
} = require('../src/s2g/goh/vanilla-running-gear');
const {
  runningGearComparisonReport,
  runningGearMountAnchorPositionGem
} = require('../src/s2g/geometry/sprocket-running-gear-layout');
const { patchProxyDefinition, requireModFolderName } = require('../src/s2g/goh/proxy-generator');
const {
  initializeNativeMod,
  renderConversionReport,
  installedModTarget,
  uninstallConvertedMod
} = require('../src/s2g/conversion-pipeline');
const {
  playableEntityId,
  normalizeVehicleType,
  classificationProfile,
  vehicleFolderSegments,
  playablePaths,
  findSprocketProfileIcon,
  stagePlayableUnitIcons,
  generatePlayableVehicle,
  validatePlayableVehicle,
  generateVehicleDamageInterface,
  generateShermanDamageInterface,
  resolvePlayableGun,
  resolvePlayableGuns,
  sharedMountCannonProfile,
  shareEmptyCannonAmmunition,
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
  playableDefinition,
  playableExtension,
  externalSpareArmorExtension,
  externalSpareArmorProfile,
  flameInteractionProfiles,
  flameInteractionBlock,
  engineSoundInteractionProfile,
  playableInteractionBlock,
  mergeGeneratedInteractionBlock,
  ensureS2gInteractionInclude,
  secondaryWeaponDefinition,
  secondaryAmmoInventory,
  applyCannonAmmunitionOverrides,
  applySecondaryWeaponOverrides,
  constrainedSecondaryMovementLimits,
  secondaryWeaponControllerDefinition,
  secondaryWeaponTurretControllerDefinition,
  secondaryWeaponMantletControllerDefinition,
  applyLinkedFireGroups,
  selectGohAmmoType,
  sprocketMainAmmunitionProfile,
  vehicleUtilityInventoryProfile,
  vehicleAmmoInventory,
  cannonWeaponDefinition,
  assignCannonCrew,
  linkCannonsByTurret,
  cannonControllerDefinition,
  destroyedVariantDefinition
} = require('../src/s2g/goh/playable-vehicle');

const root = path.resolve(__dirname, '..');
const fixture = path.join(__dirname, 'fixtures', 'minimal-v2.blueprint');
let passed = 0;

function test(name, callback) {
  try {
    callback();
    passed += 1;
    process.stdout.write(`PASS ${name}\n`);
  } catch (error) {
    process.stderr.write(`FAIL ${name}\n${error.stack}\n`);
    process.exitCode = 1;
  }
}

test('caps long playable entity ids below the GEM 128-byte VFS boundary', () => {
  const falchion = playableEntityId('[Foxhole] Colonial Medium - Falchion ');
  const reco = playableEntityId('AV Reco Porte Epine 1960r');
  assert.ok(falchion.length <= 36);
  assert.ok(reco.length <= 36);
  assert.strictEqual(falchion, playableEntityId('[Foxhole] Colonial Medium - Falchion '));
  assert.notStrictEqual(falchion, reco);
  assert.strictEqual(playableEntityId('Nova-3'), 's2g_nova_3_native_playable');
});

test('shortens playable entity ids against long custom vehicle folders', () => {
  const vehicleName = 'Very Long Prototype Tank Name That Would Normally Keep A Long Playable Entity Id';
  const vehicleFolder = 's2g/very_long_custom_vehicle_folder/tank_destroyer_prototypes';
  const paths = playablePaths('C:/tmp/s2g-mod', vehicleName, 'tank_destroyer', { vehicleFolder });
  const resourceRoot = path.join(paths.root, 'resource');
  const primaryVfs = `/${path.relative(resourceRoot, paths.defPath).replace(/\\/g, '/')}`;
  assert.ok(primaryVfs.length < 127, primaryVfs);
  for (const variant of paths.destroyedVariants) {
    const variantVfs = `/${path.relative(resourceRoot, variant.defPath).replace(/\\/g, '/')}`;
    assert.ok(variantVfs.length < 127, variantVfs);
  }
  assert.strictEqual(paths.entityId, playablePaths('C:/tmp/s2g-mod', vehicleName, 'tank_destroyer', { vehicleFolder }).entityId);
  assert.notStrictEqual(paths.entityId, playableEntityId(vehicleName));
});

test('stages Sprocket faction profile PNGs as Gate of Hell unit icons', () => {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 's2g-icon-'));
  const vehicleDirectory = path.join(temp, 'Factions', 'Avilone', 'Blueprints', 'Vehicles');
  const profileDirectory = path.join(vehicleDirectory, 'Profiles');
  fs.mkdirSync(profileDirectory, { recursive: true });
  const sourcePath = path.join(vehicleDirectory, 'Icon Tank.blueprint');
  fs.writeFileSync(sourcePath, '{}', 'utf8');
  fs.writeFileSync(path.join(profileDirectory, 'Icon Tank.png'), encodePng({
    width: 4,
    height: 2,
    rgba: Buffer.from([
      255, 0, 0, 255, 0, 255, 0, 255, 0, 0, 255, 255, 255, 255, 255, 255,
      255, 255, 0, 255, 0, 255, 255, 255, 255, 0, 255, 255, 32, 64, 96, 255
    ])
  }));
  const ir = {
    identity: { name: 'Icon Tank' },
    source: { path: sourcePath }
  };
  const found = findSprocketProfileIcon(ir);
  assert.ok(found);
  assert.strictEqual(found.sourceName, 'Icon Tank.png');
  fs.writeFileSync(path.join(profileDirectory, 'Trailing Name .png'), encodePng({
    width: 1,
    height: 1,
    rgba: Buffer.from([128, 128, 128, 255])
  }));
  assert.strictEqual(findSprocketProfileIcon({
    identity: { name: 'Trailing Name ' },
    source: { path: path.join(vehicleDirectory, 'Trailing Name .blueprint') }
  }).sourceName, 'Trailing Name .png');
  const paths = playablePaths(path.join(temp, 'mod'), 'Icon Tank', 'medium_tank');
  const staged = stagePlayableUnitIcons(paths, ir, ['icon_tank_alias']);
  assert.strictEqual(staged.found, true);
  assert.ok(staged.aliases.includes('s2g_icon_tank_native_playable'));
  assert.ok(staged.aliases.includes('icon_tank_alias'));
  assert.strictEqual(staged.generated.filter((entry) => entry.kind === 'unit_icon').length, staged.aliases.length * 4);
  assert.strictEqual(staged.generated.filter((entry) => entry.kind === 'unit_icon_small').length, staged.aliases.length * 4);
  assert.strictEqual(staged.generated.filter((entry) => entry.kind === 'portrait_squad').length, staged.aliases.length * 4);
  const first = path.join(paths.unitIconDirectory, 's2g_icon_tank_native_playable_00.tga');
  assert.ok(fs.existsSync(first));
  const tga = fs.readFileSync(first);
  assert.strictEqual(tga.readUInt16LE(12), 144);
  assert.strictEqual(tga.readUInt16LE(14), 72);
  assert.strictEqual(tga[16], 32);
  assert.strictEqual(tga[17], 0x08);
  assert.strictEqual(tga.length, 18 + 144 * 72 * 4 + 26);
  assert.strictEqual(tga.subarray(-18, -1).toString('ascii'), 'TRUEVISION-XFILE.');
  assert.strictEqual(tga[tga.length - 1], 0);
  for (let offset = 18 + 3; offset < 18 + 144 * 72 * 4; offset += 4) {
    assert.strictEqual(tga[offset], 255);
  }
  const small = path.join(paths.unitIconSmallDirectory, 's2g_icon_tank_native_playable_00.tga');
  assert.ok(fs.existsSync(small));
  const smallTga = fs.readFileSync(small);
  assert.strictEqual(smallTga.readUInt16LE(12), 112);
  assert.strictEqual(smallTga.readUInt16LE(14), 48);
  assert.strictEqual(smallTga[16], 32);
  assert.strictEqual(smallTga[17], 0x08);
  assert.strictEqual(smallTga.length, 18 + 112 * 48 * 4 + 26);
  const portrait = path.join(paths.squadPortraitDirectory, 's2g_icon_tank_native_playable_00.png');
  assert.ok(fs.existsSync(portrait));
  const portraitPng = decodePng(fs.readFileSync(portrait));
  assert.strictEqual(portraitPng.width, 112);
  assert.strictEqual(portraitPng.height, 140);
  assert.ok(!fs.existsSync(path.join(paths.squadPortraitDirectory, 's2g_icon_tank_native_playable_00.tga')));
  const iconPak = new PakArchive(path.join(temp, 'mod', 'resource', 'interface', 'scene.pak'));
  try {
    assert.ok(iconPak.has('scene/unit_icon/s2g_icon_tank_native_playable_00.tga'));
    assert.ok(iconPak.has('scene/unit_icon/icon_tank_alias_03.tga'));
    assert.ok(iconPak.has('scene/unit_icon_small/s2g_icon_tank_native_playable_00.tga'));
    assert.ok(iconPak.has('scene/unit_icon_small/icon_tank_alias_03.tga'));
    assert.ok(iconPak.has('scene/portrait_squad/s2g_icon_tank_native_playable_00.png'));
    assert.ok(iconPak.has('scene/portrait_squad/icon_tank_alias_03.png'));
    assert.ok(!iconPak.has('scene/portrait_squad/s2g_icon_tank_native_playable_00.tga'));
    const packedIcon = iconPak.read('scene/unit_icon/s2g_icon_tank_native_playable_00.tga');
    assert.strictEqual(packedIcon[17], 0x08);
    assert.strictEqual(packedIcon.subarray(-18, -1).toString('ascii'), 'TRUEVISION-XFILE.');
    const packedSmall = iconPak.read('scene/unit_icon_small/s2g_icon_tank_native_playable_00.tga');
    assert.strictEqual(packedSmall.readUInt16LE(12), 112);
    assert.strictEqual(packedSmall.readUInt16LE(14), 48);
    const packedPortrait = decodePng(iconPak.read('scene/portrait_squad/s2g_icon_tank_native_playable_00.png'));
    assert.strictEqual(packedPortrait.width, 112);
    assert.strictEqual(packedPortrait.height, 140);
  } finally {
    iconPak.close();
  }
});

test('maps requested GoH vehicle types and custom -vehicle folders safely', () => {
  assert.strictEqual(normalizeVehicleType('medium tank'), 'medium_tank');
  assert.strictEqual(normalizeVehicleType('tank_medium'), 'medium_tank');
  assert.strictEqual(normalizeVehicleType('SPG'), 'assault_gun');
  assert.strictEqual(normalizeVehicleType('BTR'), 'btr');
  assert.strictEqual(normalizeVehicleType('armored car'), 'btr');
  assert.strictEqual(classificationProfile('spg').directory, 'tank_destroyer');
  assert.strictEqual(classificationProfile('spg').target, 'tank_medium');
  assert.strictEqual(classificationProfile('tank_destroyer').target, 'tank_medium');
  assert.strictEqual(classificationProfile('btr').directory, 'btr');
  assert.strictEqual(classificationProfile('btr').target, 'armoredcar');
  assert.strictEqual(classificationProfile('btr').targetSelector, 'tank_light');
  assert.strictEqual(defaultVehicleFolderForFaction('USA', 'btr'), 's2g/usa/btr');
  assert.deepStrictEqual(vehicleFolderSegments('France/Prototype Tanks', classificationProfile('medium_tank')), [
    'france',
    'prototype_tanks'
  ]);
  const paths = playablePaths('C:/tmp/s2g-mod', 'Folder Test', 'tank destroyer', {
    vehicleFolder: 'usa/custom_td'
  });
  assert.strictEqual(paths.vehicleType, 'tank_destroyer');
  assert.strictEqual(paths.vehicleFolder, 'usa/custom_td');
  assert.ok(paths.entityDirectory.replace(/\\/g, '/').includes('/resource/entity/-vehicle/usa/custom_td/'));
  const btrDefinition = playableDefinition(analyzeBlueprint(fixture), {
    entityId: 's2g_fixture_btr',
    profile: classificationProfile('btr'),
    visual: {
      entityId: 'fixture_visual',
      riggedVisual: {
        primaryRig: {
          profile: 'TURRET_MAIN',
          weaponObjectVuid: 15,
          ringObjectVuid: 10,
          elevationDeg: { min: -8, max: 20 },
          traverseDeg: { min: -180, max: 180 }
        }
      },
      sprocketWeapons: {
        muzzles: [{ objectVuid: 15, foresightBone: 'foresight1' }]
      }
    },
    proxy: { matchedGunId: '75mm_m3' },
    guns: [{
      matchedGunId: '75mm_m3',
      gunMatchScore: 1,
      matchedGun: {
        filling: 'bulletusa_75x350',
        ammunitionTypes: ['ap'],
        shellIds: ['bulletusa_75x350.ap']
      }
    }],
    modelFileName: 'fixture_visual.mdl',
    loadoutOverrides: {}
  });
  assert.ok(btrDefinition.text.includes('(include "/properties/tank.ext")'));
  assert.ok(!btrDefinition.text.includes('(include "/properties/armoredcar.ext")'));
  assert.ok(btrDefinition.text.includes('{targetclass "armoredcar"}'));
  assert.ok(btrDefinition.text.includes('{targetSelector "tank_light"}'));
});

function writeStoredZip(filePath, name, content) {
  const nameBuffer = Buffer.from(name, 'utf8');
  const data = Buffer.from(content, 'utf8');
  const local = Buffer.alloc(30);
  local.writeUInt32LE(0x04034b50, 0);
  local.writeUInt16LE(20, 4);
  local.writeUInt16LE(0, 6);
  local.writeUInt16LE(0, 8);
  local.writeUInt32LE(0, 14);
  local.writeUInt32LE(data.length, 18);
  local.writeUInt32LE(data.length, 22);
  local.writeUInt16LE(nameBuffer.length, 26);
  local.writeUInt16LE(0, 28);
  const localRecord = Buffer.concat([local, nameBuffer, data]);

  const central = Buffer.alloc(46);
  central.writeUInt32LE(0x02014b50, 0);
  central.writeUInt16LE(20, 4);
  central.writeUInt16LE(20, 6);
  central.writeUInt16LE(0, 8);
  central.writeUInt16LE(0, 10);
  central.writeUInt32LE(0, 16);
  central.writeUInt32LE(data.length, 20);
  central.writeUInt32LE(data.length, 24);
  central.writeUInt16LE(nameBuffer.length, 28);
  central.writeUInt16LE(0, 30);
  central.writeUInt16LE(0, 32);
  central.writeUInt32LE(0, 42);
  const centralRecord = Buffer.concat([central, nameBuffer]);

  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(1, 8);
  eocd.writeUInt16LE(1, 10);
  eocd.writeUInt32LE(centralRecord.length, 12);
  eocd.writeUInt32LE(localRecord.length, 16);
  fs.writeFileSync(filePath, Buffer.concat([localRecord, centralRecord, eocd]));
}

test('GUI lists faction blueprints and rejects sources outside the selected library', () => {
  const factions = fs.mkdtempSync(path.join(os.tmpdir(), 's2g-gui-factions-'));
  const vehicles = path.join(factions, 'Test Faction', 'Blueprints', 'Vehicles');
  fs.mkdirSync(vehicles, { recursive: true });
  const source = path.join(vehicles, 'Char Démo.blueprint');
  const component = path.join(factions, 'Test Faction', 'Blueprints', 'Compartments', 'Tourelle.blueprint');
  fs.mkdirSync(path.dirname(component), { recursive: true });
  fs.copyFileSync(fixture, source);
  fs.copyFileSync(fixture, component);
  const listed = listBlueprints(factions);
  assert.strictEqual(listed.length, 1);
  assert.strictEqual(listed[0].name, 'Char Démo');
  assert.strictEqual(listed[0].faction, 'Test Faction');
  assert.strictEqual(guiSlugify('Char Démo / Mk-II'), 'char_demo_mk_ii');
  assert.strictEqual(guiSlugify('Nova-2A'), 'nova_two_a');
  assert.strictEqual(isPathInside(factions, source), true);
  assert.strictEqual(isPathInside(factions, path.join(os.tmpdir(), 'outside.blueprint')), false);
});

test('GUI builds a shell-free conversion command with managed output and cancellation paths', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 's2g-gui-request-'));
  const factions = path.join(root, 'Factions');
  const sprocket = path.join(root, 'Sprocket');
  const goh = path.join(root, 'Gates of Hell');
  const source = path.join(factions, 'Nova', 'Blueprints', 'Vehicles', 'Nova-2A.blueprint');
  fs.mkdirSync(path.dirname(source), { recursive: true });
  fs.mkdirSync(sprocket, { recursive: true });
  fs.mkdirSync(goh, { recursive: true });
  fs.copyFileSync(fixture, source);
  const request = conversionRequest({
    factions,
    sprocket,
    goh,
    source,
    scale: 25,
    modName: 'Nova 2A',
    vehicleType: 'tank_destroyer',
    vehicleFolder: 'usa/custom_td'
  });
  assert.strictEqual(request.args[0], 'convert');
  assert.strictEqual(request.args[1], source);
  assert.ok(request.args.includes('--progress-json'));
  assert.ok(request.args.includes('--cancel-file'));
  assert.ok(request.args.includes('--vehicle-type'));
  assert.ok(request.args.includes('tank_destroyer'));
  assert.ok(request.args.includes('--vehicle-folder'));
  assert.ok(request.args.includes('usa/custom_td'));
  assert.strictEqual(request.metadata.modName, 'nova_two_a');
  assert.strictEqual(isPathInside(DEFAULT_OUTPUT_ROOT, request.metadata.output), true);
  const localMod = path.join(goh, 'mods', 'existing_local_mod');
  fs.mkdirSync(localMod, { recursive: true });
  fs.writeFileSync(path.join(localMod, 'mod.info'), '{mod {name "Existing Local"}}', 'utf8');
  const direct = conversionRequest({
    factions,
    sprocket,
    goh,
    source,
    scale: 25,
    modName: 'Ignored For Direct',
    localModPath: localMod
  });
  assert.strictEqual(direct.metadata.output, localMod);
  assert.strictEqual(direct.metadata.modName, 'existing_local_mod');
  assert.strictEqual(direct.metadata.directLocalMod, true);
  assert.strictEqual(direct.metadata.sourceFaction, 'Nova');
  assert.strictEqual(direct.metadata.automaticVehicleFolder, true);
  assert.strictEqual(direct.metadata.vehicleFolder, defaultVehicleFolderForFaction('Nova', analyzeBlueprint(source).classification.type));
  assert.ok(direct.args.includes('--vehicle-folder'));
  assert.ok(direct.args.includes(direct.metadata.vehicleFolder));
  assert.ok(direct.args.includes('--merge-local-mod'));
  assert.throws(() => conversionRequest({
    factions,
    sprocket,
    goh,
    source,
    localModPath: path.dirname(goh)
  }), (error) => error.code === 'INVALID_LOCAL_MOD_TARGET');
  assert.strictEqual(safeTokenMatch('launcher-secret', 'launcher-secret'), true);
  assert.strictEqual(safeTokenMatch('launcher-secret', 'wrong-secret'), false);
  assert.strictEqual(safeTokenMatch('', ''), false);
});

test('mirrors GUI converter output into the application text log', () => {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 's2g-gui-text-log-'));
  const applicationTextLogPath = path.join(temp, 'converter.log');
  const job = {
    id: 'abc123',
    kind: 'convert',
    modName: 'spr_bt',
    progress: 0,
    stage: 'queued',
    message: '',
    logs: [],
    applicationTextLogPath
  };
  appendJobLog(
    job,
    'stdout',
    '{"type":"s2g-progress","stage":"visual","status":"running","percent":42,"message":"Visual generation"}\nConversion : ready\n'
  );
  appendJobLog(job, 'stderr', 'AVERTISSEMENT : verifier dans GEM\n');
  const text = fs.readFileSync(applicationTextLogPath, 'utf8');
  assert.ok(text.includes('[convert abc123 spr_bt] progress: 42% visual/running Visual generation'));
  assert.ok(text.includes('[convert abc123 spr_bt] stdout: Conversion : ready'));
  assert.ok(text.includes('[convert abc123 spr_bt] stderr: AVERTISSEMENT : verifier dans GEM'));
  assert.strictEqual(job.progress, 42);
  assert.strictEqual(job.stage, 'visual');
  assert.strictEqual(job.logs.length, 2);
});

test('GUI builds a WebGL preview scene from staged GoH EPLY meshes', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 's2g-preview-'));
  const entityDirectory = path.join(root, 'resource', 'entity', '-vehicle', 's2g', 'development', 's2g_preview_vehicle');
  fs.mkdirSync(entityDirectory, { recursive: true });
  fs.writeFileSync(path.join(root, 's2g-vehicle-visual.json'), JSON.stringify({
    entityId: 's2g_preview_vehicle',
    geometry: { vertexCount: 8, triangleCount: 12 }
  }), 'utf8');
  fs.writeFileSync(path.join(entityDirectory, 'body.ply'), encodeEply(cubeMesh(1, 's2g_vehicle.mtl', [0, 0, 1])));
  fs.writeFileSync(path.join(entityDirectory, 's2g_vehicle.mtl'), `{material simple
  {diffuse "$/_vehicle/m24_chaffee"}
  {color "128 64 32 255"}
}
`, 'utf8');
  fs.writeFileSync(path.join(entityDirectory, 's2g_preview_vehicle.mdl'), `{skeleton
  {bone "basis"
    {bone "turret"
      {matrix34
        1 0 0
        0 0 1
        0 -1 0
        0 2 3
      }
      {VolumeView "body.ply"}
    }
  }
}
`, 'utf8');
  const preview = buildPreviewScene(root);
  assert.strictEqual(preview.entityId, 's2g_preview_vehicle');
  assert.strictEqual(preview.meshCount, 1);
  assert.strictEqual(preview.instanceCount, 1);
  assert.strictEqual(preview.transformSource, 'mdl_bone_volumeview_instances');
  assert.strictEqual(preview.triangleCount, 12);
  assert.deepStrictEqual(preview.meshes[0].color, [0.502, 0.251, 0.125, 1]);
  assert.strictEqual(preview.meshes[0].bone, 'turret');
  assert.strictEqual(preview.meshes[0].positions.length, 72);
  assert.deepStrictEqual(preview.bounds, { min: [-1, 2, -2], max: [1, 4, 0] });
});

test('extracts normalized vehicle data', () => {
  const ir = analyzeBlueprint(fixture);
  assert.strictEqual(ir.schemaVersion, '0.3.0');
  assert.strictEqual(ir.identity.name, 'Fixture Medium');
  assert.strictEqual(ir.physical.massKg, 20500);
  assert.strictEqual(ir.physical.dimensionsM.length, 6);
  assert.strictEqual(ir.physical.dimensionsM.width, 3);
  assert.strictEqual(ir.structures.length, 2);
  assert.strictEqual(ir.scene.nodes.length, 9);
  assert.strictEqual(ir.structures[0].mesh.vertices.length, 4);
  assert.deepStrictEqual(ir.structures[0].mesh.faces[0].indices, [0, 1, 2, 3]);
  const ringNode = ir.scene.nodes.find((node) => node.objectVuid === 10);
  const cannonNode = ir.scene.nodes.find((node) => node.objectVuid === 15);
  assert.strictEqual(ringNode.dynamicGeometry.turretRing.diameterM, 1.6);
  assert.strictEqual(ringNode.dynamicGeometry.turretRing.heightM, 0.03);
  assert.strictEqual(cannonNode.dynamicGeometry.cannonBreech.breechLengthM, 0.4);
  assert.strictEqual(cannonNode.dynamicGeometry.cannonBreech.caliberM, 0.075);
  assert.strictEqual(ir.weapons.length, 1);
  assert.strictEqual(ir.weapons[0].caliberMm, 75);
  assert.strictEqual(ir.weapons[0].barrelLengthMm, 3000);
  assert.strictEqual(ir.weapons[0].muzzleGuid, null);
  assert.strictEqual(ir.weapons[0].muzzleMassKg, null);
  assert.strictEqual(ir.weapons[0].mountProfile, 'TURRET_MAIN');
  assert.strictEqual(ir.weapons[0].layingDrive.elevationDeg.min, -8);
  assert.strictEqual(ir.weapons[0].layingDrive.elevationDeg.max, 20);
  assert.strictEqual(ir.crew.occupiedSeatCount, 1);
  assert.strictEqual(ir.crew.seats[0].role, 'driver');
  assert.strictEqual(ir.ammunition.totalRackCount, 1);
  assert.strictEqual(ir.ammunition.totalRoundCapacity, 36);
  assert.strictEqual(ir.ammunition.racks[0].roundCapacity, 36);
  assert.strictEqual(ir.classification.type, 'medium_tank');
  assert.strictEqual(ir.provenance['physical.massKg'].path, 'header.mass');
  assert.strictEqual(ir.diagnostics.filter((item) => item.severity === 'error').length, 0);
});

test('extracts editable paint jobs and projected emblem transforms', () => {
  const document = JSON.parse(fs.readFileSync(fixture, 'utf8'));
  document.blueprints.push(
    { id: 90, type: 'paintJob', blueprint: { v: '2.2', name: 'Primary', colourMapUrl: 'Sprocket/Paint/test.png', scale: 2, roughness: 1, metallic: 0, r: 1, g: 1, b: 1 } },
    { id: 91, type: 'decalTransform', blueprint: { v: '0.0', x: 200, y: 300, z: 25, flags: 0 } },
    { id: 92, type: 'decal', blueprint: { v: '0.3', imageURL: 'Sprocket/Decals/star.png' } }
  );
  document.objects.push({
    guid: 'decal', vuid: 99, pvuid: 0, flags: 2,
    transform: { mirrorVuid: -1, pos: [0, 0.5, 0], rot: [0, 180, 0, 0], scale: [0.2, 0.3, 0.025] },
    decalProjectionBlueprintVuid: 91, decalBlueprintVuid: 92
  });
  const ir = convertV2(document, fixture);
  assert.strictEqual(ir.appearance.paintJobs[0].colourMapUrl, 'Sprocket/Paint/test.png');
  assert.strictEqual(ir.appearance.decals[0].imageUrl, 'Sprocket/Decals/star.png');
  assert.deepStrictEqual(ir.appearance.decals[0].dimensionsMm, { x: 200, y: 300, z: 25 });
});

test('packs Sprocket cannon rounds and maps their projectile type to GoH ammunition', () => {
  assert.strictEqual(orthogonalRackCapacity({ x: 545, y: 486, z: 1310 }, 75, 630), 84);
  assert.strictEqual(orthogonalRackCapacity({ x: 300, y: 509, z: 630 }, 75, 630), 24);
  assert.strictEqual(selectGohAmmoType(
    { projectiles: [{ functions: ['AP', 'Propellant'] }] },
    ['ap', 'apcbche', 'he']
  ), 'ap');
  const profile = sprocketMainAmmunitionProfile(analyzeBlueprint(fixture), {
    matchedGunId: '75mm_m3',
    matchedGun: {
      filling: 'bulletusa_75x350',
      ammunitionTypes: ['ap', 'apcbche', 'he']
    }
  });
  assert.strictEqual(profile.operable, true);
  assert.strictEqual(profile.totalRounds, 36);
  assert.strictEqual(profile.initialItem, 'bulletusa_75x350 ap');
  assert.ok(vehicleAmmoInventory(profile, { weapons: [] })
    .includes('{item "bulletusa_75x350 ap" 36}'));
  const mismatched = analyzeBlueprint(fixture);
  mismatched.weapons[0].shell.blueprintId = 9999;
  const fallback = sprocketMainAmmunitionProfile(mismatched, {
    matchedGunId: '75mm_m3',
    matchedGun: {
      filling: 'bulletusa_75x350',
      ammunitionTypes: ['ap', 'he']
    }
  });
  assert.strictEqual(fallback.rackMatchMethod, 'single-cannon caliber fallback');
  assert.strictEqual(fallback.totalRounds, 36);
});

test('builds a playable casemate rig without a turret ring or trunnion object', () => {
  const transform = (positionM) => ({
    positionM, rotationRaw: [0, 0, 0, 0], scale: [1, 1, 1], mirrorVuid: -1
  });
  const rig = resolvePrimaryTurretRig({
    scene: { nodes: [
      { objectVuid: 0, parentVuid: -1, tags: ['plateStructure'], transform: transform([0, 0, 0]) },
      { objectVuid: 46, parentVuid: 0, tags: ['cannon'], transform: transform([0.4, 0.8, 2.4]) }
    ] },
    weapons: [{ objectVuid: 46, mountProfile: 'FIXED_HULL_GUN', turretTraverseDeg: null, layingDrive: null }]
  }, 20);
  assert.strictEqual(rig.casemate, true);
  assert.strictEqual(rig.ringObjectVuid, null);
  assert.strictEqual(rig.pivotSource, 'fixed cannon origin fallback');
  assert.deepStrictEqual(rig.traverseDeg, { min: -3, max: 3 });
  assert.deepStrictEqual(rig.elevationDeg, { min: -5, max: 15 });
});

test('plans independent bones for multiple turret rings and gun mounts', () => {
  const transform = (positionM) => ({
    positionM, rotationRaw: [0, 0, 0, 0], scale: [1, 1, 1], mirrorVuid: -1
  });
  const plan = resolveWeaponRigPlan({
    scene: { nodes: [
      { objectVuid: 0, parentVuid: -1, tags: [], transform: transform([0, 0, 0]) },
      { objectVuid: 10, parentVuid: 0, tags: ['turretRing'], transform: transform([0, 0, 1]) },
      { objectVuid: 11, parentVuid: 10, tags: ['trunnions'], transform: transform([0, 0, 0.5]) },
      { objectVuid: 12, parentVuid: 11, tags: ['cannon'], transform: transform([0, 0, 0]) },
      { objectVuid: 13, parentVuid: 10, tags: ['plateStructure'], transform: transform([0, 0, 0]) },
      { objectVuid: 20, parentVuid: 0, tags: ['turretRing'], transform: transform([1, 0, 1]) },
      { objectVuid: 21, parentVuid: 20, tags: ['trunnions'], transform: transform([0, 0, 0.5]) },
      { objectVuid: 22, parentVuid: 21, tags: ['cannon'], transform: transform([0, 0, 0]) },
      { objectVuid: 23, parentVuid: 20, tags: ['plateStructure'], transform: transform([0, 0, 0]) }
    ] },
    structures: [{ objectVuid: 13, role: 'turret' }, { objectVuid: 23, role: 'turret' }],
    weapons: [
      { objectVuid: 12, name: 'A', caliberMm: 47, mountProfile: 'TURRET_MAIN', turretTraverseDeg: { ringObjectVuid: 10, min: -90, max: 90 } },
      { objectVuid: 22, name: 'B', caliberMm: 75, mountProfile: 'SECONDARY_TURRET', turretTraverseDeg: { ringObjectVuid: 20, min: -180, max: 180 } }
    ]
  }, 20);
  assert.strictEqual(plan.profile, 'MULTI_TURRET');
  assert.strictEqual(plan.turretCount, 2);
  assert.strictEqual(plan.turretGunCount, 2);
  assert.strictEqual(plan.requiresIndependentTurretBones, true);
  assert.deepStrictEqual(plan.turrets.map((turret) => turret.structureVuids), [[13], [23]]);
  assert.deepStrictEqual(plan.turrets.map((turret) => turret.bone), ['turret', 'aux_turret1']);
  assert.deepStrictEqual(plan.turrets.flatMap((turret) => turret.guns.map((gun) => gun.bone)), ['gun_rot', 'gun_rot1']);
});

test('keeps a cannonless armed turret as a mobile turret-only rig', () => {
  const transform = (positionM) => ({
    positionM, rotationRaw: [0, 0, 0, 0], scale: [1, 1, 1], mirrorVuid: -1
  });
  const ir = {
    scene: { nodes: [
      { objectVuid: 0, parentVuid: -1, tags: ['plateStructure'], transform: transform([0, 0, 0]) },
      { objectVuid: 10, parentVuid: 0, tags: ['turretRing'], transform: transform([0, 0, 1]) },
      { objectVuid: 13, parentVuid: 10, tags: ['plateStructure'], transform: transform([0, 0, 0]) },
      { objectVuid: 30, parentVuid: 13, tags: ['decoration'], transform: transform([0, 0, 0.4]) }
    ] },
    structures: [{ objectVuid: 0, role: 'hull' }, { objectVuid: 13, role: 'turret' }],
    weapons: []
  };
  const plan = resolveWeaponRigPlan(ir, 20);
  assert.strictEqual(plan.profile, 'AUXILIARY_TURRETS');
  assert.strictEqual(plan.turretCount, 1);
  assert.strictEqual(plan.turretGunCount, 0);
  assert.strictEqual(plan.turrets[0].bone, 'turret');
  assert.deepStrictEqual(plan.turrets[0].structureVuids, [13]);

  const mesh = {
    material: 's2g_vehicle.mtl',
    vertices: Array.from({ length: 6 }, (_unused, index) => ({
      position: [index, 0, 0],
      normal: [1, 0, 0],
      uv: [0, 0]
    })),
    indices: [0, 1, 2, 3, 4, 5],
    structures: ir.structures.map((structure, index) => ({
      ...structure,
      vertexStart: index * 3,
      vertexCount: 3,
      triangleStart: index,
      triangleCount: 1
    }))
  };
  const split = splitMeshForWeaponRigPlan(mesh, plan);
  assert.deepStrictEqual(split.parts.map((part) => part.id), ['hull', 'turret_1']);
  assert.deepStrictEqual(split.parts.map((part) => part.bone), ['body', 'turret']);

  const controller = secondaryWeaponTurretControllerDefinition({
    weapons: [{ operable: true, rigRole: 'turret_1' }]
  }, plan);
  assert.ok(controller.includes('{bone "turret"'));
  assert.ok(controller.includes('{limits -180 180}'));
  assert.ok(controller.includes('("turret_medium" power_traverse(24))'));
  assert.strictEqual(secondaryWeaponTurretControllerDefinition({
    weapons: [{ operable: true, rigRole: 'body' }]
  }, plan), '');
});

test('keeps cannonless mantlet children on a generated mantlet bone', () => {
  const transform = (positionM) => ({
    positionM, rotationRaw: [0, 0, 0, 0], scale: [1, 1, 1], mirrorVuid: -1
  });
  const layingDriveData = {
    layingDrive: {
      blueprint: {
        elevation: { min: -1.5, max: 36 },
        azimuth: { min: 0, max: 0 }
      }
    }
  };
  const ir = {
    scene: { nodes: [
      { objectVuid: 0, parentVuid: -1, tags: ['plateStructure'], transform: transform([0, 0, 0]) },
      { objectVuid: 10, parentVuid: 0, tags: ['turretRing'], transform: transform([0.2, 1, 1.2]) },
      { objectVuid: 13, parentVuid: 10, tags: ['plateStructure'], transform: transform([0, 0, 0]) },
      { objectVuid: 18, parentVuid: 13, tags: ['mantlet'], transform: transform([0, 0.2, 0.4]) },
      { objectVuid: 19, parentVuid: 18, tags: ['layingDrive'], componentData: layingDriveData, transform: transform([0, 0, 0]) },
      { objectVuid: 20, parentVuid: 18, tags: ['trunnions'], transform: transform([0, 0, 0]) },
      { objectVuid: 21, parentVuid: 20, tags: ['plateStructure'], transform: transform([0, 0, 0]) },
      { objectVuid: 22, parentVuid: 21, tags: [], transform: transform([0.1, 0.2, 0.3]) }
    ] },
    structures: [
      { objectVuid: 0, role: 'hull' },
      { objectVuid: 13, role: 'turret' },
      { objectVuid: 21, role: 'gun_mount' }
    ],
    weapons: []
  };
  const plan = resolveWeaponRigPlan(ir, 20);
  assert.strictEqual(plan.profile, 'AUXILIARY_TURRETS');
  assert.strictEqual(plan.turrets[0].guns.length, 0);
  assert.strictEqual(plan.turrets[0].mounts.length, 1);
  assert.strictEqual(plan.turrets[0].mounts[0].bone, 'gun_rot');
  assert.deepStrictEqual(plan.turrets[0].mounts[0].gunMountStructureVuids, [21]);
  assert.deepStrictEqual(plan.turrets[0].mounts[0].elevationDeg, { min: -1.5, max: 36 });

  const mesh = {
    material: 's2g_vehicle.mtl',
    vertices: Array.from({ length: 9 }, (_unused, index) => ({
      position: [index, 0, 0],
      normal: [1, 0, 0],
      uv: [0, 0]
    })),
    indices: [0, 1, 2, 3, 4, 5, 6, 7, 8],
    structures: ir.structures.map((structure, index) => ({
      ...structure,
      vertexStart: index * 3,
      vertexCount: 3,
      triangleStart: index,
      triangleCount: 1
    }))
  };
  const split = splitMeshForWeaponRigPlan(mesh, plan);
  assert.deepStrictEqual(split.parts.map((part) => part.id), ['hull', 'turret_1', 'gun_mount_1']);
  assert.deepStrictEqual(split.parts.map((part) => part.bone), ['body', 'turret', 'gun_rot']);

  const nodesById = new Map(ir.scene.nodes.map((node) => [node.objectVuid, node]));
  const binding = accessoryRigBinding(ir.scene.nodes.find((node) => node.objectVuid === 22), nodesById, null, plan);
  assert.strictEqual(binding.role, 'gun_1');
  assert.strictEqual(binding.rig.virtualMantlet, true);
  const controller = secondaryWeaponMantletControllerDefinition({
    weapons: [{ operable: true, rigRole: 'gun_1' }]
  }, plan);
  assert.ok(controller.includes('{bone "gun_rot"'));
  assert.ok(controller.includes('{limits -1.5 36}'));
});

test('keeps casemate cannon rig separate from an MG-only auxiliary turret ring', () => {
  const transform = (positionM) => ({
    positionM, rotationRaw: [0, 0, 0, 0], scale: [1, 1, 1], mirrorVuid: -1
  });
  const ir = {
    scene: { nodes: [
      { objectVuid: 0, parentVuid: -1, tags: ['plateStructure'], transform: transform([0, 0, 0]) },
      { objectVuid: 100, parentVuid: 0, tags: ['turretRing'], transform: transform([0, 0, 1]) },
      { objectVuid: 101, parentVuid: 100, tags: ['trunnions'], transform: transform([0.2, 0, 1.1]) },
      { objectVuid: 102, parentVuid: 101, tags: ['cannon'], transform: transform([0, 0, 0]) },
      { objectVuid: 110, parentVuid: 100, tags: ['plateStructure'], transform: transform([0, 0, 0]) },
      { objectVuid: 120, parentVuid: 101, tags: ['plateStructure'], transform: transform([0, 0, 0]) },
      { objectVuid: 200, parentVuid: 0, tags: ['turretRing'], transform: transform([1, 0, 1]) },
      { objectVuid: 210, parentVuid: 200, tags: ['plateStructure'], transform: transform([0, 0, 0]) },
      { objectVuid: 282, parentVuid: 210, tags: ['decoration'], transform: transform([0, 0, 0]) }
    ] },
    structures: [
      { objectVuid: 0, role: 'hull' },
      { objectVuid: 110, role: 'turret' },
      { objectVuid: 120, role: 'gun_mount' },
      { objectVuid: 210, role: 'turret' }
    ],
    weapons: [
      {
        objectVuid: 102,
        name: '37mm casemate',
        caliberMm: 37,
        mountProfile: 'CASEMATE_MAIN',
        turretTraverseDeg: { ringObjectVuid: 100, min: -15, max: 15 },
        layingDrive: { elevationDeg: { min: -8, max: 15 } }
      }
    ]
  };
  const plan = resolveWeaponRigPlan(ir, 20);
  assert.strictEqual(plan.profile, 'HYBRID_FIXED_AUX_TURRET');
  assert.strictEqual(plan.fixedGunCount, 1);
  assert.strictEqual(plan.auxiliaryTurretCount, 1);
  assert.strictEqual(plan.turretGunCount, 0);
  assert.deepStrictEqual(plan.turrets.map((turret) => turret.ringObjectVuid), [200]);
  assert.deepStrictEqual(plan.turrets.map((turret) => turret.bone), ['aux_turret1']);
  assert.deepStrictEqual(plan.turrets[0].structureVuids, [210]);

  const primaryRig = resolvePrimaryTurretRig(ir, 20);
  assert.strictEqual(primaryRig.casemate, true);
  assert.strictEqual(primaryRig.casemateRingObjectVuid, 100);
  assert.deepStrictEqual(primaryRig.turretStructureVuids, [110]);
  assert.deepStrictEqual(primaryRig.gunMountStructureVuids, [120]);
  const binding = accessoryRigBinding(
    ir.scene.nodes.find((node) => node.objectVuid === 282),
    new Map(ir.scene.nodes.map((node) => [node.objectVuid, node])),
    primaryRig,
    plan
  );
  assert.strictEqual(binding.role, 'turret_1');
  assert.deepStrictEqual(binding.rig.turretPivotGem, plan.turrets[0].pivotGem);

  const mesh = {
    material: 's2g_vehicle.mtl',
    vertices: Array.from({ length: 12 }, (_unused, index) => ({
      position: [index, 0, 0],
      normal: [1, 0, 0],
      uv: [0, 0]
    })),
    indices: Array.from({ length: 12 }, (_unused, index) => index),
    structures: ir.structures.map((structure, index) => ({
      ...structure,
      vertexStart: index * 3,
      vertexCount: 3,
      triangleStart: index,
      triangleCount: 1
    }))
  };
  const split = splitMeshForPrimaryRig(mesh, primaryRig, plan);
  assert.deepStrictEqual(split.parts.map((part) => part.id), ['hull', 'turret', 'gun_mount', 'turret_1']);
  assert.deepStrictEqual(split.parts.map((part) => part.mesh.statistics.objectVuids), [[0], [110], [120], [210]]);
});

test('converts PNG textures to runtime GoH TGA and DDS textures', () => {
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', 'base64');
  const image = decodePng(png);
  assert.strictEqual(image.width, 1);
  assert.strictEqual(image.height, 1);
  assert.strictEqual(image.rgba.length, 4);
  const tga = encodeTga(image);
  assert.strictEqual(tga.readUInt16LE(12), 1);
  assert.strictEqual(tga.readUInt16LE(14), 1);
  assert.strictEqual(tga[16], 32);
  assert.strictEqual(tga[17], 0x28);
  const unitIconTga = encodeUnitIconTga({
    width: 1,
    height: 2,
    rgba: Buffer.from([
      10, 20, 30, 40,
      50, 60, 70, 80
    ])
  });
  assert.strictEqual(unitIconTga.readUInt16LE(12), 1);
  assert.strictEqual(unitIconTga.readUInt16LE(14), 2);
  assert.strictEqual(unitIconTga[16], 32);
  assert.strictEqual(unitIconTga[17], 0x08);
  assert.deepStrictEqual([...unitIconTga.subarray(18, 26)], [
    22, 19, 16, 255,
    5, 3, 2, 255
  ]);
  assert.strictEqual(unitIconTga.subarray(-18, -1).toString('ascii'), 'TRUEVISION-XFILE.');
  const roundTrip = decodePng(encodePng(image));
  assert.deepStrictEqual(roundTrip, image);
  const dds = encodeDdsBc3({
    width: 4,
    height: 4,
    rgba: Buffer.from(Array.from({ length: 16 }, () => [128, 128, 255, 255]).flat())
  });
  assert.strictEqual(dds.toString('ascii', 0, 4), 'DDS ');
  assert.strictEqual(dds.toString('ascii', 84, 88), 'DXT5');
  assert.strictEqual(dds.readUInt32LE(28), 3);
});

test('bakes Sprocket saturation tint condition and grime into runtime paint', () => {
  const source = { width: 1, height: 1, rgba: Buffer.from([200, 100, 50, 255]) };
  const clean = applyPaintJob(source, {
    tint: [1, 1, 1], saturation: 1, condition: 1, grime: 0
  });
  assert.deepStrictEqual([...clean.rgba], [...source.rgba]);
  const painted = applyPaintJob(source, {
    tint: [0.5, 0.75, 1], saturation: 0, condition: 0.5, grime: 1
  });
  assert.strictEqual(painted.rgba[3], 255);
  assert.ok(painted.rgba[0] < painted.rgba[1]);
  assert.ok(painted.rgba[1] < painted.rgba[2]);
  assert.ok(painted.rgba[2] < source.rgba[0]);
  const masked = blendWithPaintMask(
    { width: 2, height: 1, rgba: Buffer.from([100, 100, 100, 255, 100, 100, 100, 255]) },
    { width: 2, height: 1, rgba: Buffer.from([20, 40, 60, 255, 20, 40, 60, 255]) },
    { width: 2, height: 1, rgba: Buffer.from([0, 0, 0, 255, 0, 255, 0, 255]) }
  );
  assert.deepStrictEqual([...masked.rgba], [100, 100, 100, 255, 20, 40, 60, 255]);
});

test('assigns non-overlapping runtime atlas zones to vehicle components', () => {
  const atlas = vehicleAtlasLayout(3);
  const zones = Object.values(atlas.zones);
  for (let left = 0; left < zones.length; left += 1) {
    for (let right = left + 1; right < zones.length; right += 1) {
      const a = zones[left];
      const b = zones[right];
      const overlapX = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x);
      const overlapY = Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y);
      assert.ok(overlapX <= 0 || overlapY <= 0);
    }
  }
  const mesh = {
    vertices: [
      { uv: [0, 0] },
      { uv: [1, 1] },
      { uv: [2.25, -0.25] }
    ]
  };
  remapMeshUvToAtlas(mesh, atlas.zones.gun, 4096, atlas.paddingPixels);
  for (const vertex of mesh.vertices) {
    assert.ok(vertex.uv[0] >= atlas.zones.gun.x && vertex.uv[0] <= atlas.zones.gun.x + atlas.zones.gun.width);
    assert.ok(vertex.uv[1] >= atlas.zones.gun.y && vertex.uv[1] <= atlas.zones.gun.y + atlas.zones.gun.height);
  }
});

test('exports runtime texture files plus manual custom skin templates', () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 's2g-runtime-textures-'));
  const vehicle = exportSprocketTextures({
    source: { path: fixture },
    appearance: { paintJobs: [], decals: [] }
  }, directory, {
    skinTemplateSize: 64,
    skinTemplateMeshes: [{
      group: 'chassis',
      label: 'test hull',
      fileName: 'body.ply',
      mesh: {
        vertices: [
          { position: [0, 0, 0], normal: [0, -1, 0], uv: [0.1, 0.1] },
          { position: [2, 0, 0], normal: [0, -1, 0], uv: [1.9, 0.1] },
          { position: [0, 0, 1], normal: [0, -1, 0], uv: [0.1, -0.9] }
        ],
        indices: [0, 1, 2]
      }
    }]
  });
  assert.ok(vehicle.references.includes('textures/runtime/s2g_vehicle_diffuse.tga'));
  assert.ok(vehicle.references.includes('textures/runtime/s2g_vehicle_normal_bc3.dds'));
  assert.ok(vehicle.references.includes('textures/runtime/s2g_vehicle_x_diffuse.tga'));
  assert.ok(vehicle.references.includes('textures/runtime/s2g_vehicle_xx_diffuse.tga'));
  assert.ok(vehicle.references.includes('textures/custom_skin_templates/vehicle_chassis_template.png'));
  assert.ok(vehicle.references.includes('textures/custom_skin_templates/vehicle_chassis_uv_guide.png'));
  assert.ok(vehicle.references.includes('textures/custom_skin_templates/custom_skin_templates.json'));
  assert.ok(vehicle.references.includes('textures/custom_skin_templates/README_custom_skin_templates.txt'));
  assert.ok(vehicle.material.includes('{diffuse "textures/runtime/s2g_vehicle_diffuse"}'));
  assert.ok(vehicle.material.includes('{bump "textures/runtime/s2g_vehicle_normal_bc3"}'));
  assert.ok(!vehicle.material.includes('custom_skin_templates'));
  assert.strictEqual(vehicle.runtimeUvMode, 'native_vehicle_uv_bc3_normal');
  assert.strictEqual(vehicle.atlas, null);
  assert.strictEqual(vehicle.customSkinTemplates.activation, 'manual_only');
  assert.strictEqual(vehicle.customSkinTemplates.defaultRuntimeTexturesUnchanged, true);
  assert.ok(vehicle.customSkinTemplates.uvMode.includes('separate clean normalized custom UV'));
  assert.strictEqual(vehicle.customSkinTemplates.groups[0].sourceMeshCount, 1);
  assert.ok(vehicle.customSkinTemplates.groups[0].customMeshFiles[0].endsWith('_custom_uv.ply'));
  assert.strictEqual(vehicle.customSkinTemplates.groups[0].sources[0].nativeUv.outside01VertexCount, 2);
  assert.strictEqual(vehicle.customSkinTemplates.groups[0].sources[0].customUv.outside01VertexCount, 0);
  assert.strictEqual(path.basename(vehicle.textureMetadata.destroyedMasks.x.source), 'mask_x_diffuse.png');
  assert.strictEqual(path.basename(vehicle.textureMetadata.destroyedMasks.xx.source), 'mask_xx_diffuse.png');
  assert.strictEqual(vehicle.textureMetadata.destroyedMasks.x.channel, 'alpha');
  assert.strictEqual(vehicle.textureMetadata.destroyedMasks.xx.channel, 'alpha');
  assert.ok(vehicle.references.every((entry) => !entry.includes('s2g_vehicle_atlas')));
  assert.strictEqual(vehicle.destroyedTextureVariants.x.materialName, 's2g_vehicle_x.mtl');
  assert.ok(vehicle.destroyedTextureVariants.xx.material.includes('s2g_vehicle_xx_diffuse'));
  assert.ok(vehicle.references.every((entry) => !entry.includes('/editable/')));
  assert.strictEqual(fs.existsSync(path.join(directory, 'textures', 'editable')), false);
  const template = decodePng(fs.readFileSync(path.join(directory, 'textures', 'custom_skin_templates', 'vehicle_chassis_template.png')));
  assert.strictEqual(template.width, 64);
  assert.strictEqual(template.height, 64);
  const guide = decodePng(fs.readFileSync(path.join(directory, 'textures', 'custom_skin_templates', 'vehicle_chassis_uv_guide.png')));
  assert.ok([...guide.rgba].some((value, index) => index % 4 === 3 && value > 0));
  assert.strictEqual(fs.existsSync(path.join(directory, 'textures', 'custom_skin_templates', vehicle.customSkinTemplates.groups[0].customMeshFiles[0])), true);

  const basePath = path.join(directory, 'base.png');
  fs.writeFileSync(basePath, encodePng({ width: 1, height: 1, rgba: Buffer.from([80, 120, 160, 255]) }));
  const material = exportSprocketPartMaterial({
    id: 'part_test',
    entityDirectory: directory,
    materialGuid: 'mat',
    inspection: {
      extracted: { assetPath: 'asset', bundleName: 'bundle' },
      base: basePath,
      normal: null,
      arm: null,
      mask: null
    }
  });
  assert.ok(material.references.includes('textures/runtime/part_test_diffuse.tga'));
  assert.ok(material.references.every((entry) => !entry.includes('/editable/')));
  assert.strictEqual(fs.existsSync(path.join(directory, 'textures', 'editable')), false);
});

test('audits a Sprocket vehicle library for automatic-conversion blockers', () => {
  const library = fs.mkdtempSync(path.join(os.tmpdir(), 's2g-library-'));
  const vehicles = path.join(library, 'Faction', 'Blueprints', 'Vehicles');
  fs.mkdirSync(vehicles, { recursive: true });
  fs.copyFileSync(fixture, path.join(vehicles, 'fixture.blueprint'));
  fs.copyFileSync(fixture, path.join(library, 'ignored.blueprint'));
  assert.strictEqual(vehicleBlueprintFiles(library).length, 1);
  const report = auditLibrary(library, { guns: [{
    id: '75mm_m3', caliberMm: 75, barrelLengthInCalibers: 40,
    role: 'tank_gun', filling: 'bulletusa_75x350',
    ammunitionTypes: ['ap', 'he'], shellIds: ['bulletusa_75x350.ap']
  }] });
  assert.strictEqual(report.statistics.vehicleCount, 1);
  assert.strictEqual(report.vehicles[0].roundCapacity, 36);
  assert.strictEqual(report.vehicles[0].gunMatch.gunId, '75mm_m3');
  assert.ok(markdownAudit(report).includes('Fixture Medium'));
});

test('does not block automatic audit solely because a vehicle has no cannon', () => {
  const library = fs.mkdtempSync(path.join(os.tmpdir(), 's2g-cannonless-'));
  const vehicles = path.join(library, 'Faction', 'Blueprints', 'Vehicles');
  fs.mkdirSync(vehicles, { recursive: true });
  const document = JSON.parse(fs.readFileSync(fixture, 'utf8'));
  document.header.name = 'Fixture Carrier';
  const removedBlueprintTypes = new Set(['cannon', 'shellSlot', 'ammoRack']);
  document.blueprints = document.blueprints.filter((entry) => !removedBlueprintTypes.has(entry.type));
  document.objects = document.objects.filter((entry) =>
    !entry.cannon && !entry.cannonBlueprintVuid && !entry.ammoRack && !entry.ammoRackBlueprintVuid
  );
  const filePath = path.join(vehicles, 'carrier.blueprint');
  fs.writeFileSync(filePath, JSON.stringify(document), 'utf8');
  const referenceIndex = { guns: [{
    id: '75mm_m3', caliberMm: 75, barrelLengthInCalibers: 40,
    role: 'tank_gun', filling: 'bulletusa_75x350',
    ammunitionTypes: ['ap', 'he'], shellIds: ['bulletusa_75x350.ap']
  }] };
  const audit = auditVehicle(filePath, referenceIndex);
  const noCannon = audit.issues.find((entry) => entry.code === 'NO_CANNON');
  assert.strictEqual(audit.cannonCount, 0);
  assert.strictEqual(noCannon && noCannon.severity, 'partial');
  assert.strictEqual(audit.issues.some((entry) => entry.code === 'NO_MAIN_AMMUNITION'), false);
  const ir = analyzeBlueprint(filePath);
  assert.deepStrictEqual(resolvePlayableGuns(ir, {}, null), []);
  assert.deepStrictEqual(resolvePlayableGuns(ir, {}, referenceIndex), []);
});

test('maps multiple cannons sharing one turret mount to separate GoH places', () => {
  const ir = analyzeBlueprint(fixture);
  const second = JSON.parse(JSON.stringify(ir.weapons[0]));
  second.objectVuid = 16;
  second.name = 'Fixture coaxial 75';
  second.mountProfile = 'SECONDARY_TURRET';
  ir.weapons.push(second);
  const visual = {
    riggedVisual: { primaryRig: { weaponObjectVuid: 15, ringObjectVuid: 10 } },
    sprocketWeapons: { muzzles: [
      { objectVuid: 15, foresightBone: 'foresight1', positionGem: [10, 0, 0] },
      { objectVuid: 16, foresightBone: 'foresight2', positionGem: [10, 2, 0] }
    ] }
  };
  const mount = sharedMountCannonProfile(ir, visual);
  assert.strictEqual(mount.supported, true);
  assert.deepStrictEqual(mount.weapons.map((weapon) => weapon.place), ['gun', 'gun1']);
  const index = { guns: [{
    id: '75mm_m3', caliberMm: 75, barrelLengthInCalibers: 40,
    role: 'tank_gun', filling: 'bulletusa_75x350',
    ammunitionTypes: ['ap', 'he'], shellIds: ['bulletusa_75x350.ap']
  }] };
  assert.strictEqual(resolvePlayableGuns(ir, {}, index).length, 2);
  const definition = cannonWeaponDefinition(mount.weapons.map((weapon) => ({
    ...weapon,
    gunId: '75mm_m3',
    ammunition: { initialItem: 'bulletusa_75x350 ap' }
  })));
  assert.ok(definition.includes('{place "gun1"'));
  assert.ok(definition.includes('{foresight "foresight2"}'));
  assert.ok(definition.includes('{type "coaxial"}'));
});

test('links explicitly grouped cannons and machine guns to one gunner only when configured', () => {
  const cannons = [
    { index: 1, objectVuid: 15, place: 'gun', gunnerPlace: 'gunner', chargerPlace: 'charger', aiInManual: false },
    { index: 2, objectVuid: 16, place: 'gun1', gunnerPlace: 'commander', chargerPlace: 'charger2', aiInManual: false }
  ];
  const secondaryWeapons = {
    weapons: [
      { place: 's2g_mgun1', sourceObjectVuid: 248, operable: true, operator: { gohPlace: 'charger' } },
      { place: 's2g_mgun2', sourceObjectVuid: 250, operable: true, operator: { gohPlace: 'commander' } }
    ]
  };
  const unchanged = applyLinkedFireGroups(cannons, secondaryWeapons, {});
  assert.deepStrictEqual(unchanged.cannons, cannons);
  assert.deepStrictEqual(unchanged.secondaryWeapons, secondaryWeapons);

  const grouped = applyLinkedFireGroups(cannons, secondaryWeapons, {
    cannons: [{ weaponIndex: 0, linkedFireGroup: 'aa_main' }],
    machineGuns: [{ sourceObjectVuid: 248, linkedFireGroup: 'aa_main' }],
    linkedFireGroups: [{ id: 'aa_aux', gunnerPlace: 'gunner', machineGuns: [250], cannons: [1] }]
  });
  assert.strictEqual(grouped.cannons[0].gunnerPlace, 'gunner');
  assert.strictEqual(grouped.secondaryWeapons.weapons[0].operator.gohPlace, 'gunner');
  assert.strictEqual(grouped.cannons[1].gunnerPlace, 'gunner');
  assert.strictEqual(grouped.cannons[1].linkedFireGroup, 'aa_aux');
  assert.strictEqual(grouped.secondaryWeapons.weapons[1].operator.gohPlace, 'gunner');
  assert.deepStrictEqual(grouped.secondaryWeapons.linkedFireGroups.map((entry) => entry.id), ['aa_main', 'aa_aux']);

  const pairedCannons = applyLinkedFireGroups(cannons, { weapons: [] }, {
    linkedFireGroups: [{ id: 'dual', gunnerPlace: 'gunner', cannons: [0, 1] }]
  });
  assert.deepStrictEqual(pairedCannons.cannons.map((cannon) => cannon.gunnerPlace), ['gunner', 'gunner']);
  assert.strictEqual(pairedCannons.cannons[1].aiInManual, true);
});

test('maps independent turret cannons and shares same-caliber vehicle ammunition', () => {
  const ir = { weapons: [
    { objectVuid: 1, caliberMm: 47, mountProfile: 'TURRET_MAIN' },
    { objectVuid: 2, caliberMm: 47, mountProfile: 'SECONDARY_TURRET' }
  ] };
  const visual = {
    riggedVisual: {
      primaryRig: { weaponObjectVuid: 1 },
      weaponRigPlan: {
        profile: 'MULTI_TURRET',
        turretCount: 2,
        turrets: [
          { index: 1, bone: 'turret', guns: [{ weaponObjectVuid: 1, place: 'gun', foresightBone: 'foresight1', bone: 'gun_rot', modelBone: 'gun' }] },
          { index: 2, bone: 'aux_turret1', guns: [{ weaponObjectVuid: 2, place: 'gun1', foresightBone: 'foresight2', bone: 'gun_rot1', modelBone: 'gun1' }] }
        ]
      }
    },
    sprocketWeapons: { muzzles: [
      { objectVuid: 1, foresightBone: 'foresight1' },
      { objectVuid: 2, foresightBone: 'foresight2' }
    ] }
  };
  const mount = sharedMountCannonProfile(ir, visual);
  assert.strictEqual(mount.supported, true);
  assert.strictEqual(mount.independentTurrets, true);
  assert.deepStrictEqual(mount.weapons.map((weapon) => weapon.turretBone), ['turret', 'aux_turret1']);
  const shared = shareEmptyCannonAmmunition(ir, [
    { gunId: '47mm', initialItem: 'ammo 47 ap', availableTypes: ['ap'], totalRounds: 72 },
    { gunId: '47mm', initialItem: null, availableTypes: [], totalRounds: 0 }
  ]);
  assert.strictEqual(shared[1].initialItem, 'ammo 47 ap');
  assert.strictEqual(shared[1].totalRounds, 0);
  assert.strictEqual(shared[1].sharedPoolWeaponIndex, 0);
  const controllers = cannonControllerDefinition([
    { gunBone: 'gun_rot', turretBone: 'turret', elevationDeg: { min: -10, max: 20 }, traverseDeg: { min: -126, max: 126 } },
    { gunBone: 'gun_rot1', turretBone: 'aux_turret1', elevationDeg: { min: -7.5, max: 20 }, traverseDeg: { min: -180, max: 180 } }
  ]);
  assert.ok(controllers.includes('{bone "gun_rot1"'));
  assert.ok(controllers.includes('{limits -7.5 20}'));
  assert.ok(controllers.includes('{bone "aux_turret1"'));
  assert.ok(controllers.includes('{limits -180 180}'));
  const crewed = assignCannonCrew([
    { place: 'gun', turretBone: 'turret' },
    { place: 'gun1', turretBone: 'turret' },
    { place: 'gun2', turretBone: 'aux_turret1' }
  ], { slots: ['gunner', 'driver', 'charger', 'charger2', 'gunner3', 'commander'] });
  assert.deepStrictEqual(crewed.map((cannon) => [cannon.gunnerPlace, cannon.chargerPlace]), [
    ['gunner', 'charger'],
    ['gunner', 'charger'],
    ['gunner3', 'charger2']
  ]);
  const linked = linkCannonsByTurret(crewed.map((cannon, index) => ({
    ...cannon,
    gunId: index < 2 ? '47mm' : '75mm',
    ammunition: { initialItem: index < 2 ? '47mm ap' : '75mm ap' }
  })), { slots: ['gunner', 'driver', 'charger', 'charger2', 'gunner3', 'commander'] });
  assert.strictEqual(linked[0].synchronizedGroupSize, 2);
  assert.strictEqual(linked[1].synchronizedCompanion, true);
  assert.strictEqual(linked[1].aiInManual, true);
  assert.strictEqual(linked[1].gunnerPlace, 'commander');
  assert.strictEqual(linked[2].auxiliaryTurret, true);
  assert.ok(cannonWeaponDefinition(linked).includes('{place "gun"'));
  assert.ok(cannonWeaponDefinition(linked).includes('{place "gun1"'));
  assert.ok(cannonWeaponDefinition(linked).includes('{place "gun2"'));
  assert.ok(cannonWeaponDefinition(linked).includes('{ai_in_manual}'));
});

test('maps each Sprocket smoke-launcher object to three native grenades', () => {
  const smoke = sprocketSmokeLauncherProfile({
    sprocketAccessories: { instances: [
      { objectVuid: 1, partName: 'germanSmokeLauncher', role: 'turret_1' },
      { objectVuid: 2, partName: 'germanSmokeLauncher', role: 'turret_2' }
    ] }
  });
  assert.strictEqual(smoke.launcherCount, 2);
  assert.strictEqual(smoke.totalGrenades, 6);
  assert.strictEqual(smoke.item, 'nbks grenade');
  assert.strictEqual(smoke.fixedRangeM, 35);
  assert.deepStrictEqual(smoke.launchers[0].shotBones, ['smoke_shot1', 'smoke_shot2', 'smoke_shot3']);
  assert.ok(smokeScreenDefinition(smoke).includes('{itemTags "grenade nbks"}'));
  assert.strictEqual(vehicleProps({ props: 'medium' }, smoke), '"medium" "vision_lev04" "muzzle_75mm_76mm" "engine" "diesel" "smoke" "4in_2x"');
  assert.ok(vehicleAmmoInventory([], { weapons: [] }, smoke).includes('{item "nbks grenade" 6}'));
  assert.ok(vehicleAmmoInventory([], { weapons: [] }, smoke).includes('{item "satchel_charge_usa" 1}'));
  assert.deepStrictEqual(vehicleUtilityInventoryProfile({ explosiveChargeItem: 'satchel_charge_eng', explosiveChargeCount: 2 }), {
    explosiveCharge: { item: 'satchel_charge_eng', count: 2 }
  });
});

test('builds oriented smoke-shot model bones from Sprocket launcher decorations', () => {
  const accessories = { profile: { instances: [{
    objectVuid: 44,
    partName: 'smoke launcher german',
    role: 'turret',
    surfaceAttachment: {
      positionGem: [10, 2, 3],
      surfaceNormalGem: [0, 1, 0]
    }
  }] } };
  const bones = smokeLauncherShotBones(accessories);
  assert.strictEqual(bones.length, 3);
  assert.strictEqual(bones[2].bone, 'smoke_shot3');
  const fragment = smokeLauncherBoneFragment(accessories, 'turret');
  assert.ok(fragment.includes('{bone "smoke_shot1"'));
  assert.ok(fragment.includes('{bone "fxsmoke_shot3"'));
  assert.ok(fragment.includes('0 1 0'));
});

test('maps spare tracks and wheels to detachable GoH shield components', () => {
  const visual = {
    sprocketAccessories: {
      spareArmor: {
        modules: [{
          component: 'shield1',
          volumeName: 'shield1',
          bone: 'shield1',
          role: 'body',
          kind: 'spare_tracks',
          partName: 'spareTracks',
          thicknessMm: 20
        }, {
          component: 'shield2',
          volumeName: 'shield2',
          bone: 'shield2',
          role: 'body',
          kind: 'track_panel',
          partName: 'rivetedTrackPanel',
          thicknessMm: 12
        }, {
          component: 'shield3',
          volumeName: 'shield3',
          bone: 'shield3',
          role: 'body',
          kind: 'fender',
          partName: 'slopedMidFender',
          thicknessMm: 5
        }]
      }
    }
  };
  const text = externalSpareArmorExtension(visual);
  assert.ok(text.includes('("shield_track" args "shield1" 20)'));
  assert.ok(text.includes('("shield_track" args "shield2" 12)'));
  assert.ok(text.includes('("shield_track" args "shield3" 5)'));
  assert.ok(text.includes('{component "shield1" {tags "cut_part"}}'));
  assert.ok(text.includes('{component "shield2" {tags "cut_part"}}'));
  assert.ok(text.includes('{component "shield3" {tags "cut_part"}}'));
  const profile = externalSpareArmorProfile(visual);
  assert.strictEqual(profile.enabled, true);
  assert.strictEqual(profile.modules[0].kind, 'spare_tracks');
  assert.strictEqual(profile.modules[1].kind, 'track_panel');
  assert.strictEqual(profile.modules[2].kind, 'fender');
});

test('shares duplicate Sprocket rack pools instead of doubling multi-cannon inventory', () => {
  const ir = analyzeBlueprint(fixture);
  ir.weapons.push({ ...ir.weapons[0], objectVuid: 999 });
  const profiles = shareEmptyCannonAmmunition(ir, [
    { initialItem: 'bullet ap', totalRounds: 36, racks: [{ objectVuid: 12 }], loadout: [{ item: 'bullet ap', rounds: 36 }] },
    { initialItem: 'bullet ap', totalRounds: 36, racks: [{ objectVuid: 12 }], loadout: [{ item: 'bullet ap', rounds: 36 }] }
  ]);
  assert.strictEqual(profiles[0].totalRounds, 36);
  assert.strictEqual(profiles[1].totalRounds, 0);
  assert.strictEqual(profiles[1].sharedPoolWeaponIndex, 0);
  assert.deepStrictEqual(profiles[1].loadout, []);
});

test('applies constrained ammunition and 3D machine-gun position overrides', () => {
  const profiles = applyCannonAmmunitionOverrides([
    { totalRounds: 40, initialItem: 'bullet ap', availableTypes: ['ap', 'he'], racks: [], loadout: [] }
  ], [{ matchedGun: { filling: 'bullet_47', ammunitionTypes: ['ap', 'he'], shellIds: [] } }], {
    cannons: [{ weaponIndex: 0, ammunition: [{ type: 'ap', rounds: 25 }, { type: 'he', rounds: 15 }] }]
  });
  assert.strictEqual(profiles[0].totalRounds, 40);
  assert.deepStrictEqual(profiles[0].loadout, [
    { ammoType: 'ap', item: 'bullet_47 ap', rounds: 25 },
    { ammoType: 'he', item: 'bullet_47 he', rounds: 15 }
  ]);
  assert.throws(() => applyCannonAmmunitionOverrides([
    { totalRounds: 10, initialItem: 'bullet ap', availableTypes: ['ap'], racks: [], loadout: [] }
  ], [{ matchedGun: { filling: 'bullet_47', ammunitionTypes: ['ap'], shellIds: [] } }], {
    cannons: [{ weaponIndex: 0, ammunition: [{ type: 'ap', rounds: 11 }] }]
  }), (error) => error.code === 'S2G_AMMUNITION_CAPACITY_EXCEEDED');
  const mg = applySecondaryWeaponOverrides({ weapons: [{
    sourceObjectVuid: 77, rigRole: 'turret', sourcePartGuid: 'x', sourcePartName: 'port',
    place: 's2g_mgun1', foresightBone: 'f', yawBone: 'y', pitchBone: 'p',
    sourcePositionM: [1, 2, 3], operator: { gohPlace: 'gunner' }, operable: true
  }] }, { machineGuns: [{ sourceObjectVuid: 77, kind: 'mg34_port', reserveRounds: 420 }] });
  assert.strictEqual(mg.weapons[0].gohWeaponId, 'mg34_tank');
  assert.strictEqual(mg.weapons[0].reserveRounds, 420);
  assert.deepStrictEqual(mg.weapons[0].sourcePositionM, [1, 2, 3]);
  assert.deepStrictEqual(mg.weapons[0].yawLimitsDeg, [-10, 10]);
  assert.deepStrictEqual(mg.weapons[0].pitchLimitsDeg, [-8, 12]);
  const narrowedMg = applySecondaryWeaponOverrides({ weapons: [{
    sourceObjectVuid: 177, rigRole: 'turret', sourcePartGuid: 'x', sourcePartName: 'port',
    place: 's2g_mgun7', foresightBone: 'f7', yawBone: 'y7', pitchBone: 'p7',
    sourcePositionM: [1, 2, 3], operator: { gohPlace: 'gunner' }, operable: true
  }] }, { machineGuns: [{
    sourceObjectVuid: 177,
    kind: 'mg34_port',
    reserveRounds: 420,
    movementLimitsDeg: { leftDeg: 4, rightDeg: 6, upDeg: 7, downDeg: 3 }
  }] });
  assert.deepStrictEqual(narrowedMg.weapons[0].yawLimitsDeg, [-4, 6]);
  assert.deepStrictEqual(narrowedMg.weapons[0].pitchLimitsDeg, [-3, 7]);
  assert.deepStrictEqual(constrainedSecondaryMovementLimits({
    yawLimitsDeg: [-30, 30],
    pitchLimitsDeg: [-10, 20]
  }, { movementLimitsDeg: { leftDeg: 15, rightDeg: 20, upDeg: 10, downDeg: 5 } }).yawLimitsDeg, [-15, 20]);
  assert.throws(() => applySecondaryWeaponOverrides({ weapons: [{
    sourceObjectVuid: 178, rigRole: 'turret', sourcePartGuid: 'x', sourcePartName: 'port',
    place: 's2g_mgun8', foresightBone: 'f8', yawBone: 'y8', pitchBone: 'p8',
    sourcePositionM: [1, 2, 3], operator: { gohPlace: 'gunner' }, operable: true
  }] }, { machineGuns: [{
    sourceObjectVuid: 178,
    kind: 'mg34_port',
    movementLimitsDeg: { leftDeg: 11, rightDeg: 10, upDeg: 12, downDeg: 8 }
  }] }), (error) => error.code === 'S2G_MACHINE_GUN_LIMIT_INVALID');
  const maxim = applySecondaryWeaponOverrides({ weapons: [{
    sourceObjectVuid: 78, rigRole: 'turret', sourcePartGuid: 'x', sourcePartName: 'port',
    place: 's2g_mgun2', foresightBone: 'f2', yawBone: 'y2', pitchBone: 'p2',
    sourcePositionM: [4, 5, 6], operator: { gohPlace: 'charger' }, operable: true
  }] }, { machineGuns: [{ sourceObjectVuid: 78, kind: 'maxim_1910_turret', reserveRounds: 2500 }] });
  assert.strictEqual(maxim.weapons[0].gohWeaponId, 'maxim_1910_30');
  assert.strictEqual(maxim.weapons[0].ammoInventoryItem, 'ammo mgun_rus belt ap');
  const flamer = applySecondaryWeaponOverrides({ weapons: [{
    sourceObjectVuid: 79, rigRole: 'body', sourcePartGuid: 'x', sourcePartName: 'port',
    place: 's2g_mgun3', foresightBone: 'f3', yawBone: 'y3', pitchBone: 'p3',
    nativeForesightAlias: 'foresight4',
    sourcePositionM: [7, 8, 9], operator: { gohPlace: 'gunner3' }, operable: true
  }] }, { machineGuns: [{ sourceObjectVuid: 79, kind: 'vehicle_flamethrower', reserveRounds: 450 }] });
  assert.strictEqual(flamer.weapons[0].gohSetCategory, 'flame');
  assert.strictEqual(flamer.weapons[0].weaponType, 'secondary_flamer');
  assert.strictEqual(flamer.weapons[0].gohWeaponId, 'e4_5_flame_thrower');
  assert.deepStrictEqual(secondaryWeaponProps(flamer), ['flame']);
  const flameDefinition = secondaryWeaponDefinition(flamer);
  assert.ok(flameDefinition.includes('{place "flamer1"'));
  assert.ok(flameDefinition.includes('{type "secondary_flamer"}'));
  assert.ok(flameDefinition.includes('{foresight "foresight4"}'));
  assert.ok(flameDefinition.includes('("abm_mgun")'));
  assert.ok(flameDefinition.includes('{basic}'));
  assert.ok(!flameDefinition.includes('{ai_in_manual}'));
  const flameVisualFragment = secondaryWeaponForesightFragment({ profile: { instances: [{
    role: 'body',
    secondaryWeapon: {
      index: 3,
      yawBone: 'y3',
      pitchBone: 'p3',
      yawLimitsDeg: [-10, 10],
      pitchLimitsDeg: [-8, 12],
      assetFileName: 'flamer.ply',
      foresightBone: 'f3',
      gohSetCategory: 'flame',
      nativeForesightAlias: 'foresight4',
      nativeForesightEmitterOffsetGem: 12,
      modelForwardExtentGem: 25,
      basis: [[1, 0, 0], [0, 1, 0], [0, 0, 1]],
      muzzlePositionLocalGem: [2, -0.4, -0.7],
      positionGem: [0, 0, 0]
    }
  }] } }, 'body');
  assert.ok(flameVisualFragment.includes('{bone "f3"'));
  assert.ok(flameVisualFragment.includes('{bone "foresight4"'));
  assert.ok(flameVisualFragment.includes('2 -0.4 -0.7'));
  assert.ok(flameVisualFragment.includes('33 -0.4 -0.7'));
  assert.ok(vehicleProps({ props: 'medium' }, null, undefined, flamer).includes('"flame"'));
  assert.ok(vehicleAmmoInventory([], flamer).includes('{item "ammo flame_thrower" 450}'));
  const flameInteractionProfilesList = flameInteractionProfiles(flamer);
  assert.deepStrictEqual(flameInteractionProfilesList.map((entry) => ({
    place: entry.place,
    foresight: entry.foresight,
    macro: entry.macro,
    rangeM: entry.rangeM,
    speed: entry.speed
  })), [{
    place: 'flamer1',
    foresight: 'foresight4',
    macro: 'flame_weapon',
    rangeM: 55,
    speed: 40
  }]);
  const flameInteraction = flameInteractionBlock('s2g_test_flamer', flamer);
  assert.ok(flameInteraction.includes('{"s2g_test_flamer tank"'));
  assert.ok(flameInteraction.includes('{add_view "flamer_fire_tank" "flamer1" "foresight4"}'));
  assert.ok(flameInteraction.includes('("flame_weapon" args flamer1 55 4 40)'));
  parseSdl(flameInteraction);
  const entitySet = ensureS2gInteractionInclude('{entities\n\t(include "tank/tank-specifics.inc")\n}\n');
  assert.ok(entitySet.includes('(include "s2g/generated.inc")'));
  parseSdl(entitySet);
  const mergedInteraction = mergeGeneratedInteractionBlock('', 's2g_test_flamer', flameInteraction);
  assert.ok(mergedInteraction.includes('BEGIN S2G s2g_test_flamer'));
  assert.strictEqual(mergeGeneratedInteractionBlock(mergedInteraction, 's2g_test_flamer', '').trim(), '');
  const engineSound = engineSoundProfile({ fuelType: 'fuel' }, { props: 'medium' });
  assert.deepStrictEqual(engineSoundInteractionProfile(engineSound), {
    macro: 'pz4_sound',
    engineBase: 'pz4',
    fuelType: 'fuel'
  });
  const heavyEngineSound = engineSoundProfile({ fuelType: 'diesel' }, { props: 'heavy' }, { macro: 'pz6_sound' });
  assert.strictEqual(heavyEngineSound.macro, 'pz6_sound');
  assert.strictEqual(heavyEngineSound.engineBase, 'pz6');
  assert.strictEqual(heavyEngineSound.selection, 'pz6_sound');
  assert.ok(engineSoundCatalog('heavy_tank').some((entry) => entry.macro === 'pz6_sound' && entry.recommended));
  assert.ok(loadoutEngineSoundCatalog('light_tank').some((entry) => entry.macro === 'bt_sound' && entry.recommended));
  assert.strictEqual(normalizeEngineSoundOverride('Auto'), null);
  assert.throws(() => normalizeEngineSoundOverride({ macro: 'missing_sound' }), /Unsupported engine sound macro/);
  const playableInteraction = playableInteractionBlock('s2g_test_vehicle', {
    engineSound,
    secondaryWeapons: flamer,
    trackVisual: {
      enabled: true,
      left: ['trackl', 'trackl_1'],
      right: ['trackr']
    }
  });
  assert.ok(playableInteraction.includes('{"s2g_test_vehicle tank"'));
  assert.ok(playableInteraction.includes('("pz4_sound")'));
  assert.ok(playableInteraction.includes('{add_view "flamer_fire_tank" "flamer1" "foresight4"}'));
  assert.ok(playableInteraction.includes('("flame_weapon" args flamer1 55 4 40)'));
  assert.ok(!playableInteraction.includes('{bone hide "trackl_1"}'));
  assert.ok(!playableInteraction.includes('{bone show "trackr"}'));
  parseSdl(playableInteraction);
  const reassignedFlamer = applySecondaryWeaponOverrides({ weapons: [{
    sourceObjectVuid: 80, rigRole: 'body', sourcePartGuid: 'x', sourcePartName: 'port',
    place: 's2g_mgun5', foresightBone: 'f5', yawBone: 'y5', pitchBone: 'p5',
    sourcePositionM: [0, 0, 0], operator: { gohPlace: 'commander' }, operable: true
  }] }, { machineGuns: [{ sourceObjectVuid: 80, kind: 'vehicle_flamethrower', reserveRounds: 300 }] }, {
    assignments: [
      { objectVuid: 1, sourceRole: 'commander', gohPlace: 'commander', sourcePositionM: [0, 0, 0] },
      { objectVuid: 2, sourceRole: 'gunner', gohPlace: 'gunner3', sourcePositionM: [1, 0, 0] }
    ]
  });
  assert.strictEqual(reassignedFlamer.weapons[0].operator.gohPlace, 'gunner3');
  const coaxFlamer = {
    weapons: [{
      ...flamer.weapons[0],
      place: 's2g_mgun4',
      mount: 'coaxial',
      weaponType: 'coaxial_flamer'
    }]
  };
  const coaxFlameDefinition = secondaryWeaponDefinition(coaxFlamer);
  assert.ok(coaxFlameDefinition.includes('{place "flamer1"'));
  assert.ok(coaxFlameDefinition.includes('{type "coaxial_flamer"}'));
  assert.ok(coaxFlameDefinition.includes('{basic}'));
  assert.ok(coaxFlameDefinition.includes('{ai_in_manual}'));
  assert.ok(!coaxFlameDefinition.includes('("abm_mgun")'));
  assert.ok(machineGunCatalog().some((entry) => entry.kind === 'browning_50_roof'));
  assert.ok(machineGunCatalog().some((entry) => entry.kind === 'mg42_tank_port' && entry.gohWeaponId === 'mg42_tank'));
  assert.ok(!machineGunCatalog().some((entry) => entry.kind === 'maxim_quad_roof'));
  assert.ok(machineGunCatalog().some((entry) => entry.kind === 'vehicle_flamethrower' && entry.gohWeaponId === 'e4_5_flame_thrower'));
  assert.deepStrictEqual(ammunitionRows({ totalRounds: 4, availableTypes: ['ap', 'he'], racks: [
    { ammoType: 'ap', rounds: 4 }
  ] }), [{ type: 'ap', rounds: 4 }, { type: 'he', rounds: 0 }]);
});

test('validates and patches local custom GoH cannon ammunition definitions', () => {
  const custom = validateCustomShell({
    enabled: true,
    type: 'apc',
    velocityMps: 700,
    massKg: 3.2,
    fillerKg: 0.04,
    penetrationMm: [65, 60, 50, 40, 30]
  }, ['apc', 'he'], 0);
  const gun = patchGunDefinition(`{from "pattern gun"
  {filling "bullet_old"}
  ("velocity m/s" apc(660) he(590))
  ("armor health custom" shell(apc) damage(125) velocity(660) filler(0))
  ("penetration_medium" shell(apc) range(170) a(53) b(40) c(28) d(21) e(17))
}
`, 's2g_fixture_gun_1', custom);
  assert.ok(gun.includes('{filling "s2g_fixture_gun_1"}'));
  assert.ok(gun.includes('apc(700)'));
  assert.ok(gun.includes('shell(apc) damage(125) velocity(700) filler(0.04)'));
  assert.ok(gun.includes('a(65) b(60) c(50) d(40) e(30)'));
  const multiGun = patchGunDefinition(`{from "pattern gun"
  {filling "bullet_old"}
  ("velocity m/s" apc(660) he(590))
  ("armor health custom" shell(apc) damage(125) velocity(660) filler(0))
  ("armor health custom" shell(he) damage(90) velocity(590) filler(0.2))
  ("penetration_medium" shell(apc) range(170) a(53) b(40) c(28) d(21) e(17))
}
`, 's2g_fixture_gun_multi', [custom, {
    ...custom,
    type: 'he',
    velocityMps: 510,
    massKg: 3.5,
    fillerKg: 0.6,
    penetrationMm: [0, 0, 0, 0, 0]
  }]);
  assert.ok(multiGun.includes('apc(700)'));
  assert.ok(multiGun.includes('he(510)'));
  assert.ok(multiGun.includes('shell(he) damage(90) velocity(510) filler(0.6)'));
  const shell = patchShellDefinition(`{from "pattern apc"
  {mass 3.06}
  ("ap_blast" args 0.4)
}
`, custom);
  assert.ok(shell.includes('{mass 3.2}'));
  assert.deepStrictEqual(selectedAmmunitionTypes({ ammunition: [
    { type: 'apc', rounds: 20 }, { type: 'he', rounds: 0 }, { type: 'apc', rounds: 5 }
  ] }), ['apc']);
  assert.strictEqual(sharesSourceAmmunition({
    weapons: [
      { caliberMm: 47, shell: { blueprintId: 1 } },
      { caliberMm: 47, shell: { blueprintId: 2 } },
      { caliberMm: 75, shell: { blueprintId: 3 } }
    ],
    ammunition: { racks: [{ shellBlueprintId: 1 }] }
  }, 0, 1), true);
  assert.throws(() => validateCustomShell({
    enabled: true, type: 'apc', velocityMps: 700, massKg: 3, fillerKg: 0,
    penetrationMm: [50, 60, 40, 30, 20]
  }, ['apc'], 0), (error) => error.code === 'S2G_CUSTOM_SHELL_PENETRATION_INVALID');
});

test('treats a limited turret ring as a casemate', () => {
  const document = JSON.parse(fs.readFileSync(fixture, 'utf8'));
  const turret = document.blueprints.find((entry) => entry.type === 'turret');
  turret.blueprint.minRot = -12;
  turret.blueprint.maxRot = 12;
  const ir = convertV2(document, fixture);
  assert.strictEqual(ir.weapons[0].mountProfile, 'CASEMATE_MAIN');
  assert.strictEqual(ir.classification.type, 'tank_destroyer');
});

test('infers Sprocket crew roles from operated component behaviours', () => {
  const document = JSON.parse(fs.readFileSync(fixture, 'utf8'));
  const baseSeat = document.blueprints.find((entry) => entry.type === 'crewSeat');
  baseSeat.blueprint.operatedBehaviours = [700];
  for (const [index, behaviour] of [701, 702, 703, null].entries()) {
    const id = 800 + index;
    document.blueprints.push({
      id,
      type: 'crewSeat',
      blueprint: {
        v: '0.3', occupied: true, baseEfficiency: 1, priority: 5,
        operatedBehaviours: behaviour === null ? [] : [behaviour]
      }
    });
    document.objects.push({
      guid: `crew-${id}`,
      vuid: 820 + index,
      pvuid: behaviour === null ? 0 : 11,
      flags: 3,
      crewSeat: 810 + index,
      transform: { mirrorVuid: -1, pos: [index * 0.1, 0, 1 - index], rot: [0, 0, 0, 0], scale: [1, 1, 1] },
      seatBlueprintVuid: id
    });
  }
  document.objects.push({
    guid: 'crew-behaviours',
    vuid: 900,
    pvuid: 0,
    flags: 2,
    powertrainSteering: 700,
    cannon: 701,
    breech: 702,
    cupola: 703,
    transform: { mirrorVuid: -1, pos: [0, 0, 0], rot: [0, 0, 0, 0], scale: [1, 1, 1] }
  });
  const crew = convertV2(document, fixture).crew;
  assert.deepStrictEqual(
    crew.seats.filter((seat) => seat.occupied).map((seat) => seat.role),
    ['driver', 'gunner', 'loader', 'commander', 'radio_hull_gunner']
  );
  assert.deepStrictEqual(crew.roleCounts, {
    driver: 1, gunner: 1, loader: 1, commander: 1, radio_hull_gunner: 1
  });
  assert.strictEqual(crew.roleInference.unresolvedOccupiedSeatCount, 0);
});

test('maps inferred Sprocket roles onto native GoH crew templates and places', () => {
  const ir = analyzeBlueprint(fixture);
  ir.crew.seats = [
    { objectVuid: 1, occupied: true, role: 'driver', roleSource: 'test', operatedComponents: [], inTurret: false, transform: { positionM: [0, 0, 1] } },
    { objectVuid: 2, occupied: true, role: 'gunner', roleSource: 'test', operatedComponents: ['cannon'], inTurret: true, transform: { positionM: [0, 0, 0] } },
    { objectVuid: 3, occupied: true, role: 'loader', roleSource: 'test', operatedComponents: ['breech'], inTurret: true, transform: { positionM: [0, 0, 0] } },
    { objectVuid: 4, occupied: true, role: 'commander', roleSource: 'test', operatedComponents: ['cupola'], inTurret: true, transform: { positionM: [0, 0, 0] } },
    { objectVuid: 5, occupied: true, role: 'radio_hull_gunner', roleSource: 'test', operatedComponents: [], inTurret: false, transform: { positionM: [0, 0, 1] } }
  ];
  ir.crew.occupiedSeatCount = 5;
  const profile = sprocketCrewProfile(ir);
  assert.strictEqual(crewTemplateForRoles(5, profile.roleCounts), 'crew_5_human');
  assert.strictEqual(profile.template, 'crew_5_human');
  assert.deepStrictEqual(profile.assignments.map((assignment) => assignment.gohPlace), [
    'driver', 'gunner', 'charger', 'commander', 'gunner3'
  ]);
});

test('binds native GoH crew entities to generated Sprocket seat bones', () => {
  const ir = analyzeBlueprint(fixture);
  ir.crew.seats = [
    {
      objectVuid: 1,
      occupied: true,
      role: 'driver',
      roleSource: 'test',
      operatedComponents: [],
      inTurret: false,
      transform: { positionM: [0.1, 0.2, 0.3] },
      worldPositionM: [0.1, 0.2, 0.3]
    },
    {
      objectVuid: 2,
      occupied: true,
      role: 'gunner',
      roleSource: 'test',
      operatedComponents: ['cannon'],
      inTurret: true,
      transform: { positionM: [0.2, 0.3, 1.2] },
      worldPositionM: [0.2, 0.3, 1.2]
    },
    {
      objectVuid: 3,
      occupied: true,
      role: 'loader',
      roleSource: 'test',
      operatedComponents: ['breech'],
      inTurret: false,
      transform: { positionM: [0.8, 0.1, -0.5] },
      worldPositionM: [0.8, 0.1, -0.5]
    }
  ];
  ir.crew.occupiedSeatCount = 3;
  const crew = sprocketCrewProfile(ir);
  const visual = {
    crewSeatBones: crewSeatBoneFragment(
      ir,
      { statistics: { scale: 20 } },
      { turretPivotGem: [0, 0, 20] },
      null,
      1
    )
  };
  const placement = nativeCrewPlacementProfile(crew, visual);
  assert.strictEqual(placement.enabled, true);
  assert.deepStrictEqual(placement.placements.map((entry) => [entry.place, entry.bone]), [
    ['driver', 'driver'],
    ['gunner', 'gunner'],
    ['charger', 'charger']
  ]);
  assert.strictEqual(placement.fileName, null);
  assert.strictEqual(placement.delivery, 'inline_def_after_tank_ext');
  assert.deepStrictEqual(placement.hiddenPlaces, ['driver']);
  assert.deepStrictEqual(placement.visiblePlaces, ['gunner', 'charger']);
  assert.ok(visual.crewSeatBones.bodyFragment.includes('{bone "driver"'));
  assert.ok(visual.crewSeatBones.bodyFragment.includes('{Position 6 -2 4}'));
  assert.ok(visual.crewSeatBones.bodyFragment.includes('{bone "charger"'));
  assert.ok(visual.crewSeatBones.bodyFragment.includes('{Position -10 -9 2}'));
  assert.ok(visual.crewSeatBones.turretFragment('turret').includes('{bone "gunner"'));
  assert.ok(placement.text.includes('("s2g_crew_human_hidden" place(driver) visor(driver))'));
  assert.ok(!placement.text.includes('("crew_human_visible_anm" place(driver)'));
  assert.ok(placement.text.includes('("crew_human_visible_anm" place(gunner)'));
  assert.ok(placement.text.includes('("crew_human_visible_anm" place(charger)'));
  assert.ok(placement.text.includes('crew_human_visible_anm is defined by /properties/tank.ext'));
  assert.ok(!placement.text.includes('{bone'));
  assert.ok(!placement.text.includes('crew_2_human'));
  const userConfigured = nativeCrewPlacementProfile(crew, visual, {
    crewVisibility: [
      { objectVuid: 1, visible: false },
      { objectVuid: 2, visible: true },
      { objectVuid: 3, visible: false }
    ]
  });
  assert.strictEqual(userConfigured.visibilityMode, 'user_configured_per_seat');
  assert.deepStrictEqual(userConfigured.hiddenPlaces, ['driver', 'charger']);
  assert.deepStrictEqual(userConfigured.visiblePlaces, ['gunner']);
  assert.ok(userConfigured.text.includes('("s2g_crew_human_hidden" place(charger) visor(main))'));
  assert.ok(!userConfigured.text.includes('("crew_human_visible_anm" place(charger)'));
  const passengerConfigured = nativeCrewPlacementProfile(crew, visual, {
    crewVisibility: [
      { objectVuid: 1, visible: false, required: true },
      { objectVuid: 2, visible: true, required: true },
      { objectVuid: 3, visible: false, required: false }
    ]
  });
  assert.deepStrictEqual(passengerConfigured.requiredPlaces, ['driver', 'gunner']);
  assert.deepStrictEqual(passengerConfigured.passengerPlaces, ['charger']);
  assert.strictEqual(passengerConfigured.placements.find((entry) => entry.place === 'charger').required, false);
  assert.ok(passengerConfigured.text.includes('(define "s2g_passenger_human_hidden"'));
  assert.ok(passengerConfigured.text.includes('{group "passenger"}'));
  assert.ok(passengerConfigured.text.includes('("s2g_passenger_human_hidden" place(charger) bone(charger)'));
  assert.ok(!passengerConfigured.text.includes('("s2g_crew_human_hidden" place(charger)'));
});

test('uses exact armor volumes when visible crew needs shootable openings', () => {
  const ir = analyzeBlueprint(fixture);
  const visual = {
    physicalVolumes: [
      {
        name: 'body_s2g',
        bone: 'body',
        role: 'armor_hull',
        shape: 'box',
        optimization: 'component_bounds',
        meanThicknessMm: 25,
        faceCount: 12,
        bounds: { min: [0, 0, 0], max: [1, 1, 1], size: [1, 1, 1] }
      },
      {
        name: 'body_plate_1',
        bone: 'body',
        role: 'armor_hull',
        shape: 'polyhedron',
        thicknessMm: 18,
        fileName: 'body_plate_1.vol',
        faceCount: 1
      }
    ]
  };
  const hiddenCrew = playableExtension(ir, classificationProfile('medium_tank'), visual, {
    enabled: true,
    visiblePlaces: []
  });
  assert.ok(hiddenCrew.text.includes('{volume "body_s2g"'));
  const visibleCrew = playableExtension(ir, classificationProfile('medium_tank'), visual, {
    enabled: true,
    visiblePlaces: ['gunner']
  });
  assert.ok(visibleCrew.armor.method.includes('visible crew'));
  assert.ok(visibleCrew.text.includes('{volume "body_plate_1"'));
  assert.ok(!visibleCrew.text.includes('{volume "body_s2g"'));
});

test('recognizes Sprocket hull, turret and roof machine-gun parts', () => {
  const profile = (guid, role) => secondaryWeaponPartProfile({ guid }, role);
  assert.deepStrictEqual(
    [
      profile('c1dcc582-bb84-4c2e-ac0e-996ae0656855', 'body'),
      profile('e0dadac7-3974-4638-bcb0-39a5d59619e3', 'turret'),
      profile('845303c3-4da2-42d9-9b05-d8d277c20265', 'turret'),
      profile('01c4af63-95ac-4c94-a300-f09d68d18c07', 'turret')
    ].map((entry) => [entry.gohWeaponId, entry.mount]),
    [
      ['browning_m19a4_tank', 'hull'],
      ['mg34_tank', 'turret'],
      ['browning_m2', 'roof'],
      ['dshk', 'roof']
    ]
  );
  assert.strictEqual(
    profile('c1dcc582-bb84-4c2e-ac0e-996ae0656855', 'body').ammoInventoryItem,
    'ammo mgun_usa belt'
  );
});

test('assigns every secondary machine gun to the nearest non-driver crewman', () => {
  const weapon = (index, position, kind = 'browning_30_port') => ({
    objectVuid: 100 + index,
    partGuid: `part-${index}`,
    partName: kind,
    secondaryWeapon: {
      index,
      kind,
      caliberMm: 7.62,
      mount: index === 1 ? 'hull' : 'turret',
      rigRole: index === 1 ? 'body' : 'turret',
      gohWeaponId: 'browning_m19a4_tank',
      place: `s2g_mgun${index}`,
      foresightBone: `foresight_s2g_mgun${index}`,
      yawBone: `s2g_mgun${index}_yaw`,
      pitchBone: `s2g_mgun${index}_pitch`,
      yawLimitsDeg: [-10, 10],
      pitchLimitsDeg: [-8, 12],
      worldPositionM: position
    }
  });
  const visual = { sprocketAccessories: { instances: [
    weapon(1, [0, 0, 0]), weapon(2, [10, 0, 0]), weapon(3, [20, 0, 0])
  ] } };
  const crew = { assignments: [
    { objectVuid: 1, sourceRole: 'driver', gohPlace: 'driver', sourcePositionM: [0, 0, 0] },
    { objectVuid: 2, sourceRole: 'radio_hull_gunner', gohPlace: 'gunner3', sourcePositionM: [1, 0, 0] },
    { objectVuid: 3, sourceRole: 'gunner', gohPlace: 'gunner', sourcePositionM: [11, 0, 0] },
    { objectVuid: 4, sourceRole: 'loader', gohPlace: 'charger', sourcePositionM: [19, 0, 0] }
  ] };
  const profile = sprocketSecondaryWeaponProfile(visual, crew);
  assert.deepStrictEqual(profile.weapons.map((entry) => entry.operator.gohPlace), [
    'gunner3', 'gunner', 'charger'
  ]);
  assert.ok(profile.weapons.every((entry) => entry.operator.gohPlace !== 'driver'));
  const definition = secondaryWeaponDefinition(profile);
  assert.ok(definition.includes('{weapon "browning_m19a4_tank" filled}'));
  assert.ok(definition.includes('{gunner "gunner3"}'));
  const controllers = secondaryWeaponControllerDefinition(profile);
  assert.ok(controllers.includes('{bone "s2g_mgun1_yaw"'));
  assert.ok(controllers.includes('{limits -8 12}'));
});

test('aggregates reserve ammunition for every generated secondary weapon', () => {
  const inventory = secondaryAmmoInventory({ weapons: [
    { operable: true, ammoInventoryItem: 'ammo mgun_usa belt', reserveRounds: 1500 },
    { operable: true, ammoInventoryItem: 'ammo mgun_usa belt', reserveRounds: 1500 },
    { operable: true, ammoInventoryItem: 'ammo hmgun_usa', reserveRounds: 600 },
    { operable: false, ammoInventoryItem: 'ammo mgun_ger belt ap', reserveRounds: 900 }
  ] });
  assert.ok(inventory.includes('{item "ammo mgun_usa belt" 3000}'));
  assert.ok(inventory.includes('{item "ammo hmgun_usa" 600}'));
  assert.ok(!inventory.includes('ammo mgun_ger belt ap'));
});

test('generates oriented foresight bones for Sprocket secondary weapons', () => {
  const fragment = secondaryWeaponForesightFragment({ profile: { instances: [{
    role: 'body',
    secondaryWeapon: {
      index: 1,
      foresightBone: 'foresight_s2g_mgun1',
      yawBone: 's2g_mgun1_yaw',
      pitchBone: 's2g_mgun1_pitch',
      yawLimitsDeg: [-10, 10],
      pitchLimitsDeg: [-8, 12],
      assetFileName: 's2g_mgun1.ply',
      forwardGem: [0, 1, 0],
      positionGem: [10, 20, 30],
      muzzlePositionLocalGem: [5, -1, 2]
    }
  }] } }, 'body');
  assert.ok(fragment.includes('{bone revolute "s2g_mgun1_yaw"'));
  assert.ok(fragment.includes('{bone revolute "s2g_mgun1_pitch"'));
  assert.ok(fragment.includes('{bone "foresight_s2g_mgun1"'));
  assert.ok(fragment.includes('{VolumeView "s2g_mgun1.ply"}'));
  assert.ok(fragment.includes('0 1 0'));
  assert.ok(fragment.includes('10 20 30'));
  assert.ok(fragment.includes('5 -1 2'));
});

test('summarizes armor from numeric strings and arrays', () => {
  const summary = summarizeMesh({
    meshData: {
      mesh: {
        vertices: '0 0 0 1 0 0 1 1 0 0 1 0',
        faces: [{ v: [0, 1, 2, 3], t: '10 20 30 40' }]
      }
    }
  });
  assert.strictEqual(summary.vertexCount, 4);
  assert.strictEqual(summary.faceCount, 1);
  assert.strictEqual(summary.armor.minMm, 10);
  assert.strictEqual(summary.armor.maxMm, 40);
  assert.strictEqual(summary.armor.meanMm, 25);
});

test('reports broken parent references', () => {
  const document = JSON.parse(fs.readFileSync(fixture, 'utf8'));
  document.objects[1].pvuid = 999999;
  const diagnostics = validateSourceDocument(document);
  assert.ok(diagnostics.some((item) => item.code === 'SPROCKET_PARENT_MISSING'));
});

test('reads a stored ZIP/PAK entry without extraction', () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 's2g-pak-'));
  const pakPath = path.join(directory, 'fixture.pak');
  writeStoredZip(pakPath, 'set/stuff/gun/fixture', '{from "pattern gun"}');
  const archive = new PakArchive(pakPath);
  try {
    assert.strictEqual(archive.list('set/stuff/gun/').length, 1);
    assert.strictEqual(archive.readText('set/stuff/gun/fixture'), '{from "pattern gun"}');
  } finally {
    archive.close();
  }
});

test('builds vehicle damage-panel assets for every runtime entity alias', () => {
  const goh = fs.mkdtempSync(path.join(os.tmpdir(), 's2g-goh-ui-'));
  const mod = fs.mkdtempSync(path.join(os.tmpdir(), 's2g-mod-ui-'));
  const archivePath = path.join(goh, 'resource', 'interface', 'scene.pak');
  fs.mkdirSync(path.dirname(archivePath), { recursive: true });
  writeStoredZip(
    archivePath,
    'scene/vehicle_view/m4a1_75_early/body.tga',
    'fixture-sherman-icon'
  );
  const vehicleDirectory = path.join(goh, 'Factions', 'Avilone', 'Blueprints', 'Vehicles');
  const profileDirectory = path.join(vehicleDirectory, 'Profiles');
  fs.mkdirSync(profileDirectory, { recursive: true });
  const sourcePath = path.join(vehicleDirectory, 'Fixture Playable.blueprint');
  fs.writeFileSync(sourcePath, '{}', 'utf8');
  fs.writeFileSync(path.join(profileDirectory, 'Fixture Playable.png'), encodePng({
    width: 2,
    height: 1,
    rgba: Buffer.from([
      250, 40, 20, 255,
      20, 60, 250, 255
    ])
  }));
  const ir = { identity: { name: 'Fixture Playable' }, source: { path: sourcePath } };
  const result = generateVehicleDamageInterface(
    mod,
    'fixture_playable',
    goh,
    ['fixture_visual', 'fixture_playable_xx'],
    { ir }
  );
  assert.strictEqual(result.sourceEntity, 'm4a1_75_early');
  assert.strictEqual(result.targetEntity, 'fixture_playable');
  assert.deepStrictEqual(result.targetEntities, ['fixture_playable', 'fixture_visual', 'fixture_playable_xx']);
  assert.strictEqual(result.customBody, null);
  assert.ok(result.damageReport.file.endsWith('resource/set/damage_report.set'));
  assert.deepStrictEqual(result.damageReport.targets, ['tank']);
  const damageReportSource = fs.readFileSync(path.join(mod, ...result.damageReport.file.split('/')), 'utf8');
  assert.ok(!damageReportSource.includes('{target "tank_destroyer"}'));
  assert.ok(!damageReportSource.includes('{target "fixture_playable"}'));
  assert.ok(damageReportSource.includes('{target "tank"}'));
  assert.ok(damageReportSource.includes('{component "trackleft" "trackright"'));
  parseSdl(damageReportSource);
  assert.strictEqual(result.files.length, 3);
  for (const relativePath of result.files) {
    assert.ok(fs.existsSync(path.join(mod, ...relativePath.split('/'))));
  }
  const packed = new PakArchive(path.join(mod, ...result.archiveFile.split('/')));
  try {
    assert.deepStrictEqual(
      packed.list('').filter((entry) => !entry.isDirectory).map((entry) => entry.name).sort(),
      result.archiveEntries.slice().sort()
    );
    assert.strictEqual(packed.read('scene/vehicle_view/fixture_playable/body.tga').toString('utf8'), 'fixture-sherman-icon');
  } finally {
    packed.close();
  }
  const customMod = fs.mkdtempSync(path.join(os.tmpdir(), 's2g-mod-ui-custom-'));
  const custom = generateVehicleDamageInterface(
    customMod,
    'fixture_playable_custom',
    goh,
    [],
    { ir, useSprocketProfileBody: true }
  );
  assert.ok(custom.customBody);
  assert.strictEqual(custom.customBody.image.width, 164);
  assert.strictEqual(custom.customBody.image.height, 312);
  const customPacked = new PakArchive(path.join(customMod, ...custom.archiveFile.split('/')));
  try {
    const body = customPacked.read('scene/vehicle_view/fixture_playable_custom/body.tga');
    assert.notStrictEqual(body.toString('utf8'), 'fixture-sherman-icon');
    assert.strictEqual(body.readUInt16LE(12), 164);
    assert.strictEqual(body.readUInt16LE(14), 312);
  } finally {
    customPacked.close();
  }
  const fallback = generateShermanDamageInterface(
    fs.mkdtempSync(path.join(os.tmpdir(), 's2g-mod-ui-fallback-')),
    'fixture_playable_no_profile',
    goh
  );
  assert.strictEqual(fallback.sourceEntity, 'm4a1_75_early');
  assert.strictEqual(fallback.customBody, null);
});

test('derives native fire and smoke anchors from generated tank geometry', () => {
  const bounds = (min, max) => ({ min, max, size: max.map((value, axis) => value - min[axis]) });
  const result = damageEffectsFragment(
    { statistics: { bounds: bounds([-50, -20, 0], [50, 20, 30]) } },
    { parts: [
      { id: 'hull', mesh: { statistics: { bounds: bounds([-50, -20, 0], [50, 20, 30]) } } },
      { id: 'turret', mesh: { statistics: { bounds: bounds([-10, -12, 0], [10, 12, 20]) } } }
    ] },
    { turretPivotGem: [-10, 0, 30] },
    { modules: [{ component: 'engine', positionGem: [30, 0, 15] }] },
    5
  );
  assert.deepStrictEqual(result.points.FXfire1, [30, 0, 15]);
  assert.deepStrictEqual(result.points.FXfire4, [-10, 0, 35]);
  assert.ok(result.fragment.includes('{bone "FXfire3"'));
  assert.ok(result.fragment.includes('{bone "FXsmoke4"'));
  const exhaustProfile = exhaustComponentProfile({
    components: [{ type: 'exhaust', info: { outputPosition: [0.1, 0.2, 0.3], outputRotation: [0, 90, 0] } }]
  });
  assert.deepStrictEqual(exhaustProfile.outputPositionM, [0.1, 0.2, 0.3]);
  const exhaustOutlet = placedExhaustOutlet({
    objectVuid: 77,
    parentVuid: -1,
    transform: { positionM: [1, 2, 3], rotationRaw: [0, 0, 0], scale: [1, 1, 1] }
  }, new Map([[77, {
    objectVuid: 77,
    parentVuid: -1,
    transform: { positionM: [1, 2, 3], rotationRaw: [0, 0, 0], scale: [1, 1, 1] }
  }]]), 'body', {}, 10, exhaustProfile);
  assert.deepStrictEqual(exhaustOutlet.positionGem.map((value) => Number(value.toFixed(6))), [33, -11, 22]);
  const exhaustDriven = damageEffectsFragment(
    { statistics: { bounds: bounds([-50, -20, 0], [50, 20, 30]) } },
    { parts: [
      { id: 'hull', mesh: { statistics: { bounds: bounds([-50, -20, 0], [50, 20, 30]) } } }
    ] },
    { turretPivotGem: [-10, 0, 30], gunPivotGem: [0, 0, 20] },
    { modules: [{ component: 'engine', positionGem: [30, 0, 15] }] },
    5,
    { profile: { instances: [{
      objectVuid: 77,
      role: 'body',
      partGuid: 'exhaust-guid',
      partName: 't34Exhaust',
      exhaust: { positionGem: [33, -11, 22], forwardGem: [1, 0, 0], worldPositionM: [1.1, 2.2, 3.3] }
    }] } }
  );
  assert.strictEqual(exhaustDriven.exhaustSource, 'Sprocket exhaust decoration outputPosition');
  assert.deepStrictEqual(exhaustDriven.points.FXsmoke1, [33, -11, 27]);
  assert.deepStrictEqual(exhaustOutletsFromAccessories({ profile: { instances: [{
    objectVuid: 77,
    role: 'body',
    exhaust: { positionGem: [1, 2, 3], forwardGem: [0, 1, 0] }
  }] } }, 4)[0].positionGem, [1, 2, 7]);
  assert.deepStrictEqual(smokePointsFromExhaustOutlets([
    { positionGem: [1, -1, 2], forwardGem: [1, 0, 0] },
    { positionGem: [1, 1, 2], forwardGem: [1, 0, 0] }
  ], {}).FXsmoke3, [1, -1, 2]);
});

test('parses GoH SDL named arguments', () => {
  const ast = parseSdl('{from "pattern gun" {calibre 75} ("velocity m/s" ap(740) he(570))}');
  const root = groups(ast)[0];
  assert.strictEqual(groupName(root), 'from');
  const velocity = groups(root).find((group) => groupName(group) === 'velocity m/s');
  assert.deepStrictEqual(namedArguments(velocity), { ap: 740, he: 570 });
});

test('normalizes scientific notation rejected by the GEM SDL runtime', () => {
  const source = '{matrix34 1e-7 -2.5E+2 3}';
  assert.deepStrictEqual(unsafeSdlNumbers(source), ['1e-7', '-2.5E+2']);
  const normalized = normalizeSdlNumbers(source);
  assert.strictEqual(normalized, '{matrix34 0.0000001 -250 3}');
  assert.deepStrictEqual(unsafeSdlNumbers(normalized), []);
  assert.throws(() => normalizeSdlNumbers('{Position NaN 0 0}'), /Non-finite SDL number/);
  parseSdl(normalized);
});

test('parses and matches a GoH gun definition', () => {
  const raw = '; L/40 tank gun\n{from "pattern gun" {filling "fixture_75"} {calibre 75} ("reload time" seconds(7)) ("velocity m/s" ap(620) he(600)) ("penetration_medium" shell(ap) range(190) a(100) b(90) c(80) d(70) e(60))}';
  const gun = parseGunDefinition('set/stuff/gun/75mm_fixture', raw);
  gun.ammunitionTypes = ['ap', 'he'];
  const weapon = analyzeBlueprint(fixture).weapons[0];
  const result = matchGun(weapon, { guns: [gun] }, 1);
  assert.strictEqual(gun.caliberMm, 75);
  assert.strictEqual(gun.barrelLengthInCalibers, 40);
  assert.strictEqual(result.matches[0].gunId, '75mm_fixture');
  assert.ok(result.matches[0].score > 0.9);
});

test('allows selecting a GoH cannon from the current top five matches only', () => {
  const ir = analyzeBlueprint(fixture);
  const referenceIndex = { guns: [
    {
      id: '75mm_exact', caliberMm: 75, barrelLengthInCalibers: 40,
      role: 'tank_gun', filling: 'bullet_exact',
      ammunitionTypes: ['ap', 'he'], shellIds: ['bullet_exact.ap', 'bullet_exact.he']
    },
    {
      id: '76mm_manual_choice', caliberMm: 76, barrelLengthInCalibers: 40,
      role: 'tank_gun', filling: 'bullet_manual',
      ammunitionTypes: ['ap', 'he'], shellIds: ['bullet_manual.ap', 'bullet_manual.he']
    },
    {
      id: '90mm_far', caliberMm: 90, barrelLengthInCalibers: 50,
      role: 'tank_gun', filling: 'bullet_far',
      ammunitionTypes: ['ap'], shellIds: ['bullet_far.ap']
    }
  ], shells: [] };
  const automatic = resolvePlayableGuns(ir, {}, referenceIndex);
  assert.strictEqual(automatic[0].matchedGunId, '75mm_exact');
  const manual = resolvePlayableGuns(ir, {}, referenceIndex, {
    cannons: [{ weaponIndex: 0, selectedGunId: '76mm_manual_choice' }]
  });
  assert.strictEqual(manual[0].matchedGunId, '76mm_manual_choice');
  assert.strictEqual(manual[0].gunMatchRank, 2);
  assert.deepStrictEqual(manual[0].matchedGun.shellIds, ['bullet_manual.ap', 'bullet_manual.he']);
  assert.throws(() => resolvePlayableGuns(ir, {}, referenceIndex, {
    cannons: [{ weaponIndex: 0, selectedGunId: 'missing_gun' }]
  }), (error) => error.code === 'S2G_GUN_SELECTION_INVALID');
});

test('patches a proxy definition without copying model assets', () => {
  const source = '{game_entity {extension "base.mdl"} (include "base.ext") {Weaponry {place "gun" {weapon "75mm_m3" filled}}} {mass 30000} {Chassis ("mobility_tank" weight(30) power(400))}}';
  const result = patchProxyDefinition(source, {
    profile: {
      sourceDirectory: '-vehicle/test/medium/base',
      sourceEntity: 'base'
    },
    entityId: 's2g_fixture',
    massKg: 20500,
    proxyPowerHp: 275,
    gunId: '75mm_m3',
    sourceBlueprint: fixture
  });
  assert.ok(result.includes('{extension "/entity/-vehicle/test/medium/base/base.mdl"}'));
  assert.ok(result.includes('(include "s2g_fixture.ext")'));
  assert.ok(result.includes('{mass 20500}'));
  assert.ok(result.includes('weight(20.500)'));
  assert.ok(result.includes('power(275.0)'));
  parseSdl(result);
  assert.strictEqual(requireModFolderName(path.join(root, 'out', 'sprocket_to_goh')), 'sprocket_to_goh');
});

test('initializes a native converter-managed mod without a vanilla proxy profile', () => {
  const modRoot = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 's2g-native-init-')), 'native_vehicle');
  const gohRoot = fs.mkdtempSync(path.join(os.tmpdir(), 's2g-fake-goh-'));
  const initialized = initializeNativeMod(analyzeBlueprint(fixture), gohRoot, modRoot);
  assert.strictEqual(initialized.modName, 'native_vehicle');
  assert.ok(fs.existsSync(path.join(modRoot, 'mod.info')));
  assert.ok(fs.readFileSync(path.join(modRoot, 'mod.info'), 'utf8').includes('Fixture Medium'));
  assert.strictEqual(fs.existsSync(path.join(modRoot, 's2g-proxy-manifest.json')), false);
});

test('merges into an existing local GoH mod without replacing existing generated vehicles by default', () => {
  const gohRoot = fs.mkdtempSync(path.join(os.tmpdir(), 's2g-local-merge-'));
  const modRoot = path.join(gohRoot, 'mods', 'existing_local_mod');
  fs.mkdirSync(modRoot, { recursive: true });
  const originalInfo = '{mod {name "Existing Local Mod"}}';
  fs.writeFileSync(path.join(modRoot, 'mod.info'), originalInfo, 'utf8');
  const staleRootVisual = path.join(
    modRoot,
    'resource',
    'entity',
    '-vehicle',
    's2g',
    'tank_medium',
    's2g_stale_visual',
    'textures',
    'editable'
  );
  const staleCustomPlayable = path.join(
    modRoot,
    'resource',
    'entity',
    '-vehicle',
    'custom_faction',
    'tank_light',
    's2g_stale_playable'
  );
  fs.mkdirSync(staleRootVisual, { recursive: true });
  fs.mkdirSync(staleCustomPlayable, { recursive: true });
  fs.mkdirSync(path.join(modRoot, 'resource', 'interface'), { recursive: true });
  fs.writeFileSync(path.join(staleRootVisual, 's2g_vehicle_atlas.json'), '{}', 'utf8');
  fs.writeFileSync(path.join(staleCustomPlayable, 'old.def'), '{}', 'utf8');
  fs.writeFileSync(path.join(modRoot, 'resource', 'interface', 's2g_vehicle_view.pak'), 'old', 'utf8');
  const initialized = initializeNativeMod(analyzeBlueprint(fixture), gohRoot, modRoot, {
    mergeLocalMod: true
  });
  assert.strictEqual(initialized.modName, 'existing_local_mod');
  assert.strictEqual(initialized.mergeLocalMod, true);
  assert.strictEqual(initialized.preservedModInfo, true);
  assert.strictEqual(fs.readFileSync(path.join(modRoot, 'mod.info'), 'utf8'), originalInfo);
  assert.strictEqual(fs.existsSync(path.join(modRoot, 'resource', 'entity', '-vehicle', 's2g')), true);
  assert.strictEqual(fs.existsSync(staleCustomPlayable), true);
  assert.strictEqual(fs.existsSync(path.join(modRoot, 'resource', 'interface', 's2g_vehicle_view.pak')), true);
  assert.deepStrictEqual(initialized.cleaned, []);
  const cleaned = initializeNativeMod(analyzeBlueprint(fixture), gohRoot, modRoot, {
    mergeLocalMod: true,
    clearExistingGeneratedOutput: true
  });
  assert.strictEqual(cleaned.preservedModInfo, true);
  assert.strictEqual(fs.existsSync(path.join(modRoot, 'resource', 'entity', '-vehicle', 's2g')), false);
  assert.strictEqual(fs.existsSync(staleCustomPlayable), false);
  assert.strictEqual(fs.existsSync(path.join(modRoot, 'resource', 'interface', 's2g_vehicle_view.pak')), false);
  assert.ok(cleaned.cleaned.includes('resource/entity/-vehicle/s2g'));
  assert.ok(cleaned.cleaned.some((entry) => entry.includes('s2g_stale_playable')));
  assert.throws(() => initializeNativeMod(analyzeBlueprint(fixture), gohRoot, path.join(gohRoot, 'workshop', 'bad'), {
    mergeLocalMod: true
  }), (error) => error.code === 'GOH_LOCAL_MOD_TARGET_INVALID');
});

test('safely uninstalls only converter-managed mods into backup storage', () => {
  const gohRoot = fs.mkdtempSync(path.join(os.tmpdir(), 's2g-uninstall-'));
  const target = installedModTarget(gohRoot, 'managed_test');
  fs.mkdirSync(target, { recursive: true });
  fs.writeFileSync(path.join(target, 's2g-conversion-manifest.json'), '{}', 'utf8');
  fs.writeFileSync(path.join(target, 'marker.txt'), 'preserved', 'utf8');
  const result = uninstallConvertedMod('managed_test', gohRoot, {
    timestamp: '2026-07-02T12:00:00.000Z'
  });
  assert.strictEqual(fs.existsSync(target), false);
  assert.strictEqual(fs.readFileSync(path.join(result.backup, 'marker.txt'), 'utf8'), 'preserved');
  const unmanaged = installedModTarget(gohRoot, 'unmanaged_test');
  fs.mkdirSync(unmanaged, { recursive: true });
  assert.throws(
    () => uninstallConvertedMod('unmanaged_test', gohRoot),
    (error) => error.code === 'GOH_INSTALLED_MOD_NOT_MANAGED'
  );
});

test('detects Sprocket and Gates of Hell across Steam library folders', () => {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 's2g-paths-'));
  const steam = path.join(temp, 'Steam');
  const library = path.join(temp, 'SteamLibrary');
  const home = path.join(temp, 'User');
  fs.mkdirSync(path.join(steam, 'steamapps'), { recursive: true });
  fs.mkdirSync(path.join(library, 'steamapps', 'common', 'Sprocket'), { recursive: true });
  fs.mkdirSync(path.join(library, 'steamapps', 'common', 'Call to Arms - Gates of Hell'), { recursive: true });
  fs.mkdirSync(path.join(home, 'Documents', 'My Games', 'Sprocket', 'Factions'), { recursive: true });
  const escapedLibrary = library.replace(/\\/g, '\\\\');
  fs.writeFileSync(
    path.join(steam, 'steamapps', 'libraryfolders.vdf'),
    `"libraryfolders"\n{\n "1" { "path" "${escapedLibrary}" }\n}`,
    'utf8'
  );
  assert.deepStrictEqual(parseSteamLibraryFolders(`"path" "${escapedLibrary}"`), [path.resolve(library)]);
  const detected = discoverGamePaths({ steamRoots: [steam], home });
  assert.strictEqual(detected.complete, true);
  assert.strictEqual(detected.sprocket, path.resolve(library, 'steamapps', 'common', 'Sprocket'));
  assert.strictEqual(detected.goh, path.resolve(library, 'steamapps', 'common', 'Call to Arms - Gates of Hell'));
  assert.strictEqual(detected.factions, path.resolve(home, 'Documents', 'My Games', 'Sprocket', 'Factions'));
});

test('emits GUI progress logs and honours safe cancellation checkpoints', () => {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 's2g-operation-'));
  const logPath = path.join(temp, 'conversion.jsonl');
  const cancelFile = path.join(temp, 'cancel.requested');
  const observed = [];
  const reporter = createOperationReporter({
    logPath,
    cancelFile,
    onProgress: (event) => observed.push(event)
  });
  reporter.checkpoint('source', 2, 'start');
  reporter.emit('source', 'completed', 10, 'done');
  fs.writeFileSync(cancelFile, '', 'utf8');
  assert.throws(
    () => reporter.checkpoint('visual', 52, 'visual'),
    (error) => error.code === 'S2G_CONVERSION_CANCELLED' && error.stage === 'visual'
  );
  const logged = fs.readFileSync(logPath, 'utf8').trim().split(/\r?\n/).map(JSON.parse);
  assert.strictEqual(logged.length, 3);
  assert.strictEqual(logged[2].status, 'cancelled');
  assert.deepStrictEqual(observed.map((event) => event.percent), [2, 10, 52]);
});

test('clears only converter-managed cache entries', () => {
  const cache = fs.mkdtempSync(path.join(os.tmpdir(), 's2g-cache-'));
  fs.writeFileSync(path.join(cache, 'goh-reference-index.json'), '{}', 'utf8');
  fs.mkdirSync(path.join(cache, 'sprocket-addressables'), { recursive: true });
  fs.writeFileSync(path.join(cache, 'sprocket-addressables', 'mesh.obj'), 'mesh', 'utf8');
  fs.writeFileSync(path.join(cache, 'keep-user-file.txt'), 'keep', 'utf8');
  const result = clearManagedCache(cache);
  assert.strictEqual(result.removed.length, 2);
  assert.strictEqual(fs.existsSync(path.join(cache, 'goh-reference-index.json')), false);
  assert.strictEqual(fs.existsSync(path.join(cache, 'sprocket-addressables')), false);
  assert.strictEqual(fs.readFileSync(path.join(cache, 'keep-user-file.txt'), 'utf8'), 'keep');
});

test('renders a complete native conversion report including runtime appearance', () => {
  const report = renderConversionReport({
    status: 'ready',
    source: { path: fixture, sha256: 'abc' },
    vehicle: { name: 'Fixture Medium' },
    output: { modRoot: 'out/native', visualEntityId: 'visual', playableEntityId: 'playable' },
    audit: { status: 'ready' },
    gunMatches: [{ index: 1, sourceName: '75 mm', caliberMm: 75, gunId: '75mm_m3', score: 0.95 }],
    appearance: { runtimeTextures: true, decalCount: 2, uniqueEmblemCount: 1 },
    stages: [{ name: 'visual', valid: true }, { name: 'playable', valid: true }]
  });
  assert.ok(report.includes('Textures runtime : oui'));
  assert.ok(report.includes('Emblemes : 2 instance(s), 1 image(s)'));
  assert.ok(report.includes('75mm_m3'));
});

test('exports plate structures and pivot hierarchy as embedded glTF', () => {
  const ir = analyzeBlueprint(fixture);
  const result = buildGltf(ir);
  assert.strictEqual(result.gltf.asset.version, '2.0');
  assert.strictEqual(result.gltf.meshes.length, 2);
  assert.strictEqual(result.gltf.nodes.length, 7);
  assert.strictEqual(result.report.validation.statistics.vertexCount, 8);
  assert.strictEqual(result.report.validation.statistics.triangleCount, 4);
  assert.deepStrictEqual(calculateWorldBounds(ir).size, [2, 1.8, 6]);
  assert.ok(result.gltf.buffers[0].uri.startsWith('data:application/octet-stream;base64,'));
  assert.ok(Number.isInteger(result.gltf.meshes[0].primitives[0].attributes.NORMAL));
  const ringIndex = result.gltf.nodes.findIndex((node) => node.extras.sprocketObjectVuid === 10);
  const turretIndex = result.gltf.nodes.findIndex((node) => node.extras.sprocketObjectVuid === 11);
  assert.ok(result.gltf.nodes[ringIndex].children.includes(turretIndex));
  assert.deepStrictEqual(triangulateFaces([{ indices: [0, 1, 2, 3] }], 4), [0, 1, 2, 0, 2, 3]);
  const quarterTurn = eulerDegreesToQuaternion([90, 0, 0, 0]);
  assert.ok(Math.abs(quarterTurn[0] - Math.SQRT1_2) < 1e-9);
  assert.ok(Math.abs(quarterTurn[3] - Math.SQRT1_2) < 1e-9);
  const tankAxis = rotateVectorByQuaternion([1, 0, 0], eulerDegreesToUnityQuaternion([270, 270, 0, 90]));
  assert.ok(Math.abs(tankAxis[1]) < 1e-9);
  assert.ok(Math.abs(Math.abs(tankAxis[2]) - 1) < 1e-9);
  const normals = vertexNormals([[0, 0, 0], [1, 0, 0], [0, 1, 0]], [0, 1, 2]);
  assert.deepStrictEqual(normals, [[0, 0, 1], [0, 0, 1], [0, 0, 1]]);
});

test('encodes the installed EPLY vertex and index layout', () => {
  const buffer = encodeEply(cubeMesh());
  const parsed = parseEply(buffer);
  assert.strictEqual(buffer.toString('ascii', 0, 4), 'EPLY');
  assert.strictEqual(parsed.vertexCount, 24);
  assert.strictEqual(parsed.vertexStride, 32);
  assert.strictEqual(parsed.indexCount, 36);
  assert.strictEqual(parsed.materials[0].flags, 0x112);
  assert.strictEqual(parsed.materials[0].materialFlags, 0x404);
  assert.strictEqual(parsed.materials[0].name, 's2g_spike.mtl');
  assert.deepStrictEqual(parsed.indices.slice(0, 6), [2, 1, 0, 0, 3, 2]);
  assert.deepStrictEqual(parsed.bounds.min, [-10, -10, 0]);
  assert.deepStrictEqual(parsed.bounds.max, [10, 10, 20]);
});

test('encodes vanilla-compatible static bump tangents', () => {
  const mesh = cubeMesh();
  addMeshTangents(mesh);
  const parsed = parseEply(encodeEply(mesh));
  assert.strictEqual(parsed.vertexStride, 48);
  assert.strictEqual(parsed.materials[0].materialFlags, 0x704);
  assert.deepStrictEqual(parsed.materials[0].color, [230, 230, 230, 25]);
  assert.ok(parsed.vertices.every((vertex) => Array.isArray(vertex.tangent) && vertex.tangent.length === 4));
});

test('round-trips the vanilla GoH EPLY skin and two-bone influence layout', () => {
  const mesh = cubeMesh();
  mesh.skin = { bones: ['body', 'suspension_l1'] };
  mesh.vertices = mesh.vertices.map((vertex, index) => ({
    ...vertex,
    skinWeight: index % 2 ? 0.75 : 1,
    boneIndices: index % 2 ? [2, 1, 0, 0] : [1, 0, 0, 0],
    tangent: [1, 0, 0, 1]
  }));
  const buffer = encodeEply(mesh);
  const parsed = parseEply(buffer);
  assert.strictEqual(buffer.toString('ascii', 32, 36), 'SKIN');
  assert.deepStrictEqual(parsed.skin.bones, ['body', 'suspension_l1']);
  assert.strictEqual(parsed.vertexStride, 56);
  assert.strictEqual(parsed.materials[0].flags, 0x1118);
  assert.strictEqual(parsed.materials[0].materialFlags, 0xf15);
  assert.deepStrictEqual(parsed.materials[0].palette, [0, 1, 2]);
  assert.strictEqual(parsed.vertices[1].skinWeight, 0.75);
  assert.deepStrictEqual(parsed.vertices[1].boneIndices, [2, 1, 0, 0]);
  assert.deepStrictEqual(parsed.vertices[1].tangent, [1, 0, 0, 1]);
});

test('round-trips a vanilla-compatible EVLM armor polyhedron', () => {
  const mesh = cubeMesh();
  const parsed = parseVolume(encodeVolume(mesh));
  assert.strictEqual(parsed.vertexCount, 24);
  assert.strictEqual(parsed.indexCount, 36);
  assert.strictEqual(parsed.sideCount, 12);
  assert.deepStrictEqual([...new Set(parsed.sides)].sort(), [1, 2, 3, 4, 5, 6]);
  assert.strictEqual(sideFromNormal([0, 0, 1]), 2);
  assert.strictEqual(sideFromNormal([-1, 0, 0]), 4);
});

test('extrudes a Sprocket armor face into a closed plate prism', () => {
  const prism = buildFacePrism(
    [[-1, 0, -1], [1, 0, -1], [1, 0, 1], [-1, 0, 1]],
    [0, 1, 0],
    0.5
  );
  const parsed = parseVolume(encodeVolume(prism));
  assert.strictEqual(parsed.vertexCount, 8);
  assert.strictEqual(parsed.indexCount / 3, 12);
  assert.strictEqual(volumeEdgeTopology(parsed.indices).closed, true);
  assert.strictEqual(volumeConnectedComponents(parsed.indices), 1);
});

test('detects disconnected merged prisms and derives one convex runtime bounds volume', () => {
  const first = buildFacePrism(
    [[-1, 0, -1], [1, 0, -1], [1, 0, 1], [-1, 0, 1]],
    [0, 1, 0],
    0.5
  );
  const second = buildFacePrism(
    [[2, 0, -1], [4, 0, -1], [4, 0, 1], [2, 0, 1]],
    [0, 1, 0],
    0.5
  );
  const merged = mergePlateMeshes([{ mesh: first }, { mesh: second }]);
  const parsed = parseVolume(encodeVolume(merged));
  assert.strictEqual(volumeEdgeTopology(parsed.indices).closed, true);
  assert.strictEqual(volumeConnectedComponents(parsed.indices), 2);
  assert.deepStrictEqual(meshBounds(merged), {
    min: [-1, -0.5, -1],
    max: [4, 0, 1],
    size: [5, 0.5, 2]
  });
  const wreck = destroyedVariantDefinition('fixture', '/fixture.mdl', 'xx', [
    { name: 'body_s2g', meanThicknessMm: 22.5 }
  ]);
  assert.ok(wreck.includes('{thickness 22.500}'));
  assert.ok(!wreck.includes('NaN'));
});

test('writes exact per-plate ballistic volumes for open fighting compartments', () => {
  const ir = analyzeBlueprint(fixture);
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 's2g-exact-armor-'));
  const result = buildSprocketArmorVolumes(ir, directory, {
    gemScale: 20,
    mode: 'exact_plate_prisms'
  });
  assert.strictEqual(result.optimization, 'exact_plate_prisms');
  assert.strictEqual(result.globalClosedEnvelope, false);
  assert.ok(result.openGapsPreserved);
  assert.ok(result.volumes.length > 1);
  assert.ok(!result.volumes.some((volume) => volume.name === 'body_s2g' || volume.optimization === 'component_bounds'));
  const first = result.volumes[0];
  assert.strictEqual(first.shape, 'polyhedron');
  assert.ok(first.fileName.endsWith('.vol'));
  const parsed = parseVolume(fs.readFileSync(path.join(directory, first.fileName)));
  assert.strictEqual(volumeEdgeTopology(parsed.indices).closed, true);
  assert.strictEqual(volumeConnectedComponents(parsed.indices), 1);
});

test('writes optimized crew-cutout ballistic volumes for visible open crew compartments', () => {
  const ir = analyzeBlueprint(fixture);
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 's2g-cutout-armor-'));
  const baseline = buildSprocketArmorVolumes(ir, directory, {
    gemScale: 20,
    mode: 'component_bounds'
  });
  const hull = baseline.volumes.find((volume) => volume.role === 'armor_hull');
  assert.ok(hull);
  const centerGem = hull.bounds.min.map((value, axis) => (Number(value) + Number(hull.bounds.max[axis])) / 2);
  ir.crew = {
    seats: [{
      occupied: true,
      role: 'gunner',
      objectVuid: 12345,
      inTurret: false,
      worldPositionM: [
        -centerGem[1] / 20,
        centerGem[2] / 20,
        centerGem[0] / 20
      ]
    }]
  };
  const result = buildSprocketArmorVolumes(ir, directory, {
    gemScale: 20,
    mode: 'crew_cutout_bounds',
    crewCutoutObjectVuids: [12345]
  });
  assert.strictEqual(result.optimization, 'crew_cutout_bounds');
  assert.strictEqual(result.globalClosedEnvelope, false);
  assert.ok(result.openGapsPreserved);
  assert.ok(result.crewCutouts.length >= 1);
  assert.ok(result.volumes.some((volume) => volume.optimization === 'crew_cutout_bounds'));
  assert.ok(!result.volumes.some((volume) => volume.name === 'body_s2g'));
  assert.ok(result.volumes.every((volume) => !volume.fileName));
  assert.ok(result.runtimeFileCount <= 8);
});

test('selects optimized crew-cutout armor only when visible crew needs open ballistic gaps', () => {
  const profile = fightingCompartmentCollisionProfile({
    crew: {
      seats: [
        { occupied: true, role: 'driver', inTurret: false, objectVuid: 1 },
        { occupied: true, role: 'gunner', inTurret: false, objectVuid: 2 }
      ]
    },
    structures: [
      { role: 'hull' },
      { role: 'gun_mount' }
    ]
  }, { profile: 'CASEMATE_MAIN' }, null);
  assert.strictEqual(profile.openFightingCompartment, true);
  assert.strictEqual(profile.mode, 'crew_cutout_bounds');
  assert.ok(profile.reasons.some((reason) => reason.includes('casemate')));
  assert.deepStrictEqual(profile.crewCutoutObjectVuids, [2]);

  const explicitlyHiddenCasemate = fightingCompartmentCollisionProfile({
    crew: {
      seats: [
        { occupied: true, role: 'driver', inTurret: false },
        { occupied: true, role: 'gunner', inTurret: false },
        { occupied: true, role: 'loader', inTurret: false }
      ]
    },
    structures: [
      { role: 'hull' },
      { role: 'gun_mount' }
    ]
  }, { profile: 'CASEMATE_MAIN' }, {
    crewVisibility: [
      { place: 'driver', visible: false },
      { place: 'gunner', visible: false },
      { place: 'charger', visible: false }
    ]
  });
  assert.strictEqual(explicitlyHiddenCasemate.openFightingCompartment, false);
  assert.strictEqual(explicitlyHiddenCasemate.mode, 'component_bounds');

  const closed = fightingCompartmentCollisionProfile({
    crew: {
      seats: [
        { occupied: true, role: 'driver', inTurret: false },
        { occupied: true, role: 'gunner', inTurret: true }
      ]
    },
    structures: [
      { role: 'hull' },
      { role: 'turret' },
      { role: 'gun_mount' }
    ]
  }, { profile: 'TURRET_MAIN' }, null);
  assert.strictEqual(closed.openFightingCompartment, false);
  assert.strictEqual(closed.mode, 'component_bounds');

  const explicitVisible = fightingCompartmentCollisionProfile({
    crew: { seats: [{ occupied: true, role: 'commander', inTurret: true, objectVuid: 7 }] },
    structures: [{ role: 'hull' }, { role: 'turret' }]
  }, { profile: 'TURRET_MAIN' }, { crewVisibility: [{ objectVuid: 7, place: 'commander', visible: true }] });
  assert.strictEqual(explicitVisible.mode, 'crew_cutout_bounds');
  assert.deepStrictEqual(explicitVisible.crewCutoutObjectVuids, [7]);
});

test('derives the GEM scale from Sprocket and GoH human bounds', () => {
  const eply = encodeEply(cubeMesh());
  assert.deepStrictEqual(readEplyBounds(eply), { min: [-10, -10, 0], max: [10, 10, 20] });
  assert.ok(Math.abs(RAW_HUMAN_SCALE - 19.98382) < 0.0001);
  assert.strictEqual(APPLIED_HUMAN_SCALE, 20);
  assert.strictEqual(defaultHumanCalibration().appliedScale, 20);
  assert.strictEqual(decodeLz4Block(Buffer.concat([Buffer.from([0x50]), Buffer.from('hello')]), 5).toString(), 'hello');
});

test('generates a statically valid GEM mesh spike in a managed mod', () => {
  const modRoot = fs.mkdtempSync(path.join(os.tmpdir(), 's2g-spike-'));
  fs.writeFileSync(path.join(modRoot, 's2g-proxy-manifest.json'), '{}\n', 'utf8');
  const generated = generateMeshSpike(modRoot);
  const validated = validateMeshSpike(modRoot);
  assert.strictEqual(generated.valid, true);
  assert.strictEqual(validated.valid, true);
  assert.strictEqual(validated.mesh.vertexCount, 24);
  assert.ok(fs.existsSync(validated.paths.defPath));
  assert.ok(fs.existsSync(validated.paths.mdlPath));
  assert.ok(fs.existsSync(validated.paths.plyPath));
  assert.ok(fs.existsSync(validated.paths.materialPath));
});

test('maps Sprocket plate structures into a clockwise GEM EPLY mesh', () => {
  const ir = analyzeBlueprint(fixture);
  const mesh = buildGemVehicleMesh(ir);
  const resized = buildGemVehicleMesh(ir, 's2g_vehicle.mtl', { targetHullHeightM: 2 });
  const parsed = parseEply(encodeEply(mesh));
  assert.deepStrictEqual(sprocketToGem([1, 2, 3]), [60, -20, 40]);
  assert.strictEqual(mesh.statistics.structureCount, 2);
  assert.strictEqual(mesh.statistics.vertexCount, 16);
  assert.strictEqual(mesh.statistics.triangleCount, 8);
  assert.strictEqual(mesh.statistics.doubleSidedArmorVisual, true);
  assert.strictEqual(mesh.statistics.doubleSidedVisualFaces, 2);
  assert.strictEqual(mesh.statistics.skippedFaces, 0);
  assert.deepStrictEqual(mesh.statistics.bounds.min, [-60, -20, 0]);
  assert.deepStrictEqual(mesh.statistics.bounds.max, [60, 20, 36]);
  assert.strictEqual(parsed.vertexCount, 16);
  assert.strictEqual(parsed.indexCount, 24);
  assert.ok(Math.abs(resized.statistics.resultingHullHeightM - 2) < 1e-9);
  assert.ok(resized.statistics.scale > 20);
});

test('allows high-detail vehicle geometry up to the converter global mesh budget before split', () => {
  const faceCount = 8500;
  const vertices = [];
  const faces = [];
  for (let index = 0; index < faceCount; index += 1) {
    const base = vertices.length;
    const x = index * 0.001;
    vertices.push(
      [x, 0, 0],
      [x + 0.0005, 0, 0],
      [x + 0.0005, 1, 0],
      [x, 1, 0]
    );
    faces.push({ indices: [base, base + 1, base + 2, base + 3] });
  }
  const mesh = buildGemVehicleMesh({
    scene: {
      nodes: [{ objectVuid: 0, parentVuid: -1, transform: { positionM: [0, 0, 0], rotationRaw: [0, 0, 0, 0], scale: [1, 1, 1] } }]
    },
    structures: [{
      objectVuid: 0,
      role: 'hull',
      mesh: { vertices, faces }
    }]
  });
  assert.ok(mesh.vertices.length > 65535);
  assert.ok(mesh.vertices.length < MAX_GEM_SOURCE_VERTICES);
  assert.strictEqual(mesh.statistics.vertexCount, faceCount * 8);
});

test('mirrors implicit Sprocket symmetric hull attachment structures', () => {
  const ir = analyzeBlueprint(fixture);
  const hull = ir.structures.find((structure) => structure.role === 'hull');
  ir.scene.nodes.push({
    objectVuid: 80,
    parentVuid: 0,
    tags: ['plateStructure'],
    componentKeys: ['plateStructure'],
    sourceFlags: 7,
    transform: { positionM: [-1, 0, 0], rotationRaw: [0, 0, 0, 0], scale: [1, 1, 1], mirrorVuid: -1 }
  });
  ir.structures.push({
    objectVuid: 80,
    parentVuid: 0,
    role: 'hull_attachment',
    sourceFlags: 7,
    transform: { positionM: [-1, 0, 0], rotationRaw: [0, 0, 0, 0], scale: [1, 1, 1], mirrorVuid: -1 },
    mesh: {
      vertices: [[-0.1, 0, -0.1], [0.1, 0, -0.1], [0.1, 0, 0.1], [-0.1, 0, 0.1]],
      faces: [{ indices: [0, 1, 2, 3] }]
    }
  });
  const mesh = buildGemVehicleMesh(ir);
  const mirrored = mesh.structures.filter((structure) => structure.objectVuid === 80);
  assert.strictEqual(mirrored.length, 2);
  assert.deepStrictEqual(mirrored.map((structure) => structure.mirrored), [false, true]);
  const positions = mirrored.flatMap((structure) =>
    mesh.vertices
      .slice(structure.vertexStart, structure.vertexStart + structure.vertexCount)
      .map((vertex) => vertex.position[1])
  );
  assert.ok(Math.min(...positions) < -18);
  assert.ok(Math.max(...positions) > 18);
  assert.strictEqual(hull.role, 'hull');
});

test('keeps authored gun-mount dimensions under a scaled mantlet parent', () => {
  const ir = analyzeBlueprint(fixture);
  ir.scene.nodes.find((node) => node.objectVuid === 10).transform.scale = [0.5, 0.5, 0.5];
  ir.structures[1].role = 'gun_mount';
  const mesh = buildGemVehicleMesh(ir);
  const exported = mesh.structures[1];
  const positions = mesh.vertices
    .slice(exported.vertexStart, exported.vertexStart + exported.vertexCount)
    .map((vertex) => vertex.position);
  const widthGem = Math.max(...positions.map((point) => point[1])) -
    Math.min(...positions.map((point) => point[1]));
  assert.ok(Math.abs(widthGem - 32) < 1e-6);
  assert.strictEqual(mesh.statistics.normalizedGunMountStructures, 1);
  assert.deepStrictEqual(mesh.statistics.hierarchyScaleIgnoredRoles, ['gun_mount']);
});

test('splits turret geometry around Sprocket-derived rotation pivots', () => {
  const ir = analyzeBlueprint(fixture);
  const mesh = buildGemVehicleMesh(ir);
  const rig = resolvePrimaryTurretRig(ir, mesh.statistics.scale);
  const split = splitMeshForPrimaryRig(mesh, rig);
  assert.deepStrictEqual(rig.turretPivotGem, [0, 0, 20]);
  assert.deepStrictEqual(rig.gunPivotGem, [20, 0, 20]);
  assert.deepStrictEqual(rig.gunPositionInTurretGem, [20, 0, 0]);
  assert.deepStrictEqual(rig.elevationDeg, { min: -8, max: 20 });
  assert.strictEqual(split.vertexCount, mesh.vertices.length);
  assert.strictEqual(split.triangleCount, mesh.indices.length / 3);
  assert.deepStrictEqual(split.parts.map((part) => part.id), ['hull', 'turret']);
  assert.deepStrictEqual(split.parts[1].mesh.statistics.bounds.min, [-20, -16, 0]);
  assert.deepStrictEqual(split.parts[1].mesh.statistics.bounds.max, [20, 16, 16]);
});

test('expands Sprocket wheel arrays by longitudinal axle groups', () => {
  const positions = expandedArrayPositions({
    transform: { positionM: [0, 0.025, -1.715] },
    array: { count: 4, perGroup: 2, spacingM: 0.135, lengthM: 5.412, xOffsetM: 0.991 }
  }, 5.412);
  assert.strictEqual(positions.length, 4);
  assert.ok(Math.abs(positions[0] + 1.715) < 1e-9);
  assert.ok(Math.abs(positions[3] - 1.715) < 1e-9);
});

test('uses Sprocket uniform spacing for paired roadwheel suspension groups', () => {
  const positions = expandedArrayPositions({
    kind: 'roadwheel',
    suspensionKind: 'vvss',
    diameterM: 0.3,
    transform: { positionM: [0, 0.025, -2.14] },
    array: {
      spacingMode: 0,
      count: 4,
      perGroup: 2,
      spacingM: 0.135,
      lengthM: 6,
      xOffsetM: 0.36
    }
  }, 6);
  assert.deepStrictEqual(positions.map((value) => Number(value.toFixed(6))), [-1.7725, -0.9025, -0.0325, 0.8375]);
});

test('does not apply VVSS wheel-array placement to generic suspensions', () => {
  const positions = expandedArrayPositions({
    kind: 'roadwheel',
    suspensionKind: 'generic',
    diameterM: 0.3,
    transform: { positionM: [0, 0.025, -2.14] },
    array: {
      spacingMode: 0,
      count: 4,
      perGroup: 2,
      spacingM: 0.135,
      lengthM: 6,
      xOffsetM: 0.36
    }
  }, 6);
  assert.deepStrictEqual(positions.map((value) => Number(value.toFixed(6))), [-2.14, -0.546667, 1.046667, 2.64]);
});

test('uses Sprocket uniform spacing for return rollers instead of stretching to active span', () => {
  const positions = expandedArrayPositions({
    kind: 'roller',
    suspensionKind: 'generic',
    diameterM: 0.2,
    transform: { positionM: [0, 0.68, -1.84] },
    array: {
      spacingMode: 0,
      count: 2,
      syncLengthEnabled: false,
      perGroup: 1,
      spacingM: 1.3,
      groupSpacingM: 0.05,
      lengthM: 6,
      xOriginM: -3,
      xOffsetM: 1.16,
      yOffsetM: 0.68,
      zOffsetM: 0,
      angleDeg: 7.24926758
    }
  }, 6);
  assert.deepStrictEqual(positions.map((value) => Number(value.toFixed(6))), [-1.84, -0.54]);
});

test('uses explicit Sprocket Interleaved wheel-array stations without changing the active span', () => {
  const positions = expandedArrayPositions({
    kind: 'roadwheel',
    suspensionKind: 'torsion_bar',
    diameterM: 0.5,
    transform: { positionM: [0, 0.1, -2] },
    array: {
      spacingMode: 1,
      count: 4,
      perGroup: 2,
      spacingM: 0.135,
      groupSpacingM: 0.25,
      interleaveOverlapFraction: 0.5,
      lengthM: 4,
      xOffsetM: 0
    }
  }, 4);
  assert.deepStrictEqual(positions.map((value) => Number(value.toFixed(6))), [-2, -0.666667, 0.666667, 2]);
});

test('uses compact grouped wheel-array spacing for torsion-bar roadwheels', () => {
  const positions = expandedArrayPositions({
    kind: 'roadwheel',
    suspensionKind: 'torsion_bar',
    diameterM: 0.38,
    transform: { positionM: [0, 0.025, -1.33100009] },
    array: {
      spacingMode: 2,
      count: 4,
      syncLengthEnabled: true,
      perGroup: 2,
      groupingOffset: 1,
      spacingM: 0.135,
      groupSpacingM: 0.25,
      xOriginM: -1.288,
      xOffsetM: -0.043,
      lengthM: 2.577
    }
  }, 2.577);
  assert.deepStrictEqual(positions.map((value) => Number(value.toFixed(6))), [-1.141, -0.2535, 0.634]);
});

test('uses Sprocket Grouped spacing for non-torsion suspension wheel arrays', () => {
  const positions = expandedArrayPositions({
    kind: 'roadwheel',
    suspensionKind: 'hvss',
    diameterM: 0.471999973,
    mountScale: 0.59,
    mountAssemblyLengthM: 1.3243,
    transform: { positionM: [0, 0.025, -4.2510004] },
    array: {
      spacingMode: 2,
      count: 6,
      syncLengthEnabled: false,
      perGroup: 2,
      spacingM: 0.086,
      groupSpacingM: 0.028,
      groupingOffset: 0,
      xOriginM: -4.5,
      xOffsetM: 0.249,
      lengthM: 9
    }
  }, 9);
  assert.deepStrictEqual(
    positions.map((value) => Number(value.toFixed(6))),
    [-2.023343, -1.214006, -0.404669, 0.404668, 1.214005, 2.023342]
  );
});

test('uses authored compact pattern for torsion-bar uniform grouped roadwheels', () => {
  const positions = expandedArrayPositions({
    kind: 'roadwheel',
    suspensionKind: 'torsion_bar',
    diameterM: 0.55,
    transform: { positionM: [0, 0.104, -1.098] },
    array: {
      spacingMode: 0,
      count: 4,
      syncLengthEnabled: false,
      perGroup: 2,
      interleaveOverlapFraction: 0.5,
      groupingOffset: 0,
      spacingM: 0.183,
      groupSpacingM: 0.25,
      lengthM: 3.94,
      xOriginM: -1.97,
      xOffsetM: 0.872,
      yOffsetM: 0.104,
      zOffsetM: 0,
      angleDeg: 0
    }
  }, 3.94);
  assert.deepStrictEqual(positions.map((value) => Number(value.toFixed(6))), [-1.0065, -0.3905, 0.2255, 0.8415]);
});

test('syncs torsion-bar Uniform arrays across the authored active length', () => {
  const roadwheel = {
    kind: 'roadwheel',
    suspensionKind: 'torsion_bar',
    transform: { positionM: [0, 0.025, -2.80000019] },
    diameterM: 0.75,
    widthM: 0.14,
    spacingOnAxleM: 0.05,
    wheelOffsetM: 0.05,
    perAxle: 2,
    mountScale: 0.6,
    array: {
      spacingMode: 0,
      count: 6,
      syncLengthEnabled: true,
      perGroup: 2,
      interleaveOverlapFraction: 0.5,
      groupingOffset: 0,
      spacingM: 0.135,
      groupSpacingM: 0.25,
      lengthM: 6,
      xOriginM: -3,
      xOffsetM: 0.2,
      yOffsetM: 0.025,
      zOffsetM: 0,
      angleDeg: 0
    }
  };
  const positions = expandedArrayPositions(roadwheel, 6);
  assert.deepStrictEqual(positions.map((value) => Number(value.toFixed(6))), [
    -2.2125,
    -1.3275,
    -0.4425,
    0.4425,
    1.3275,
    2.2125
  ]);
  const visualGaps = positions.slice(1).map((position, index) =>
    position - positions[index] - roadwheel.diameterM
  );
  assert.ok(visualGaps.every((gap) => Math.abs(gap - roadwheel.array.spacingM) < 1e-9));

  const wheels = automaticWheelInstances({
    mobility: {
      tracks: [{ contactLengthM: 6, rollersEnabled: false }],
      runningGear: {
        trackSides: [
          { transform: { positionM: [-0.950000048, 0, 0] } },
          { transform: { positionM: [0.950000048, 0, 0] } }
        ],
        sprockets: [],
        idlers: [],
        rollers: [],
        roadwheels: [roadwheel]
      }
    }
  });
  const leftRoadwheelStations = [...new Set(wheels
    .filter((wheel) => wheel.kind === 'roadwheel' && wheel.side === 'left')
    .map((wheel) => Number(wheel.sourcePosition[2].toFixed(6))))].sort((left, right) => left - right);
  assert.deepStrictEqual(leftRoadwheelStations, [-2.2125, -1.3275, -0.4425, 0.4425, 1.3275, 2.2125]);
  assert.strictEqual(wheels.filter((wheel) => wheel.kind === 'roadwheel' && wheel.side === 'left').length, 12);
});

test('spreads Panzer Tiger torsion-bar Uniform roadwheels across the authored length', () => {
  const roadwheel = {
    kind: 'roadwheel',
    suspensionKind: 'torsion_bar',
    transform: { positionM: [0, 0.025, -2.726] },
    diameterM: 0.75,
    widthM: 0.14,
    spacingOnAxleM: 0.05,
    wheelOffsetM: 0.05,
    perAxle: 2,
    mountScale: 0.6,
    array: {
      spacingMode: 0,
      count: 6,
      syncLengthEnabled: false,
      perGroup: 2,
      interleaveOverlapFraction: 0.5,
      groupingOffset: 0,
      spacingM: 0.135,
      groupSpacingM: 0.25,
      lengthM: 6,
      xOriginM: -3,
      xOffsetM: 0.274,
      yOffsetM: 0.025,
      zOffsetM: 0,
      angleDeg: 0
    }
  };
  const positions = expandedArrayPositions(roadwheel, 6);
  assert.deepStrictEqual(positions.map((value) => Number(value.toFixed(6))), [
    -2.2125,
    -1.3275,
    -0.4425,
    0.4425,
    1.3275,
    2.2125
  ]);
  const wheels = automaticWheelInstances({
    mobility: {
      tracks: [{ contactLengthM: 6, rollersEnabled: false }],
      runningGear: {
        trackSides: [
          { transform: { positionM: [-0.950000048, 0, 0] } },
          { transform: { positionM: [0.950000048, 0, 0] } }
        ],
        sprockets: [],
        idlers: [],
        rollers: [],
        roadwheels: [roadwheel]
      }
    }
  });
  const leftRoadwheelStations = [...new Set(wheels
    .filter((wheel) => wheel.kind === 'roadwheel' && wheel.side === 'left')
    .map((wheel) => Number(wheel.sourcePosition[2].toFixed(6))))].sort((left, right) => left - right);
  assert.deepStrictEqual(leftRoadwheelStations, [-2.2125, -1.3275, -0.4425, 0.4425, 1.3275, 2.2125]);
  assert.strictEqual(wheels.filter((wheel) => wheel.kind === 'roadwheel' && wheel.side === 'left').length, 12);
});

test('keeps 38M Toldi I torsion-bar roadwheel extents inside sprocket-idler limits', () => {
  const wheels = automaticWheelInstances({
    mobility: {
      tracks: [{ contactLengthM: 3.94, rollersEnabled: true }],
      runningGear: {
        trackSides: [
          { transform: { positionM: [-0.7095, 0, 0] } },
          { transform: { positionM: [0.7095, 0, 0] } }
        ],
        sprockets: [{
          kind: 'sprocket',
          suspensionKind: 'generic',
          transform: { positionM: [-0.1, 0.479000032, 2.114] },
          diameterM: 0.6,
          widthM: 0.205,
          wheelOffsetM: -0.003,
          perAxle: 1
        }],
        idlers: [{
          kind: 'idler',
          suspensionKind: 'generic',
          transform: { positionM: [-0.1, 0.138000011, -1.42600012] },
          diameterM: 0.55,
          widthM: 0.14,
          wheelOffsetM: 0.04,
          perAxle: 1
        }],
        rollers: [{
          kind: 'roller',
          suspensionKind: 'generic',
          transform: { positionM: [0, 0.411, -0.523] },
          diameterM: 0.2,
          widthM: 0.14,
          wheelOffsetM: 0.02,
          perAxle: 1,
          array: {
            spacingMode: 0,
            count: 2,
            syncLengthEnabled: false,
            perGroup: 1,
            spacingM: 1.289,
            groupSpacingM: 0.05,
            lengthM: 3.94,
            xOriginM: -1.97,
            xOffsetM: 1.447,
            yOffsetM: 0.411,
            zOffsetM: 0,
            angleDeg: 5
          }
        }],
        roadwheels: [{
          kind: 'roadwheel',
          suspensionKind: 'torsion_bar',
          transform: { positionM: [0, 0.104, -1.098] },
          diameterM: 0.55,
          widthM: 0.14,
          wheelOffsetM: 0.03,
          perAxle: 1,
          mountScale: 0.6,
          array: {
            spacingMode: 0,
            count: 4,
            syncLengthEnabled: false,
            perGroup: 2,
            interleaveOverlapFraction: 0.5,
            groupingOffset: 0,
            spacingM: 0.183,
            groupSpacingM: 0.25,
            lengthM: 3.94,
            xOriginM: -1.97,
            xOffsetM: 0.872,
            yOffsetM: 0.104,
            zOffsetM: 0,
            angleDeg: 0
          }
        }]
      }
    }
  });
  const left = wheels.filter((wheel) => wheel.side === 'left');
  const roadwheels = left.filter((wheel) => wheel.kind === 'roadwheel');
  const groups = groupRoadwheelsForSuspension(left);
  assert.deepStrictEqual(groups.left.map((group) => group.length), [1, 1, 1, 1]);
  assert.strictEqual(new Set(roadwheels.map((wheel) => Number(wheel.sourcePosition[0].toFixed(6)))).size, 1);
  assert.strictEqual(roadwheels.every((wheel) => Number(wheel.perAxle) === 1), true);
  const validation = validateRunningGearBoundary(left);
  assert.strictEqual(validation.ok, true);
  assert.deepStrictEqual(
    roadwheels.map((wheel) => Number(wheel.sourcePosition[2].toFixed(6))),
    [-1.0065, -0.3905, 0.2255, 0.8415]
  );
  assert.deepStrictEqual(
    roadwheels.map((wheel) => wheel.array.sourcePlacement.wheelLayer),
    ['single', 'single', 'single', 'single']
  );
});

test('uses source first-wheel station and wheel clearance for LSS uniform units', () => {
  const positions = expandedArrayPositions({
    kind: 'roadwheel',
    suspensionKind: 'lss',
    diameterM: 0.35,
    mountScale: 1.25,
    mountAssemblyLengthM: 1.18,
    transform: { positionM: [0, -0.09, -1.59200013] },
    array: {
      spacingMode: 0,
      count: 2,
      syncLengthEnabled: false,
      perGroup: 2,
      interleaveOverlapFraction: 0.5,
      groupingOffset: 0,
      spacingM: 0.154,
      groupSpacingM: 0.25,
      lengthM: 5.55,
      xOriginM: -2.775,
      xOffsetM: 1.183,
      yOffsetM: -0.09,
      zOffsetM: 0,
      angleDeg: 0
    }
  }, 5.55);
  assert.deepStrictEqual(positions.map((value) => Number(value.toFixed(6))), [-0.852879, 1.129364]);
});

test('keeps 43M Zrinyi II LSS wheels attached to their suspension unit centres', () => {
  const wheels = automaticWheelInstances({
    mobility: {
      tracks: [{ contactLengthM: 5.55, rollersEnabled: true }],
      runningGear: {
        trackSides: [
          { transform: { positionM: [-0.9405, 0, 0] } },
          { transform: { positionM: [0.9405, 0, 0] } }
        ],
        sprockets: [{
          kind: 'sprocket',
          suspensionKind: 'generic',
          transform: { positionM: [-0.1, 0.0590000041, -2.374] },
          diameterM: 0.65,
          widthM: 0.3255,
          wheelOffsetM: 0.0550000072,
          perAxle: 1
        }],
        idlers: [{
          kind: 'idler',
          suspensionKind: 'generic',
          transform: { positionM: [-0.1, 0.352000028, 2.42500019] },
          diameterM: 0.6,
          widthM: 0.14,
          wheelOffsetM: 0.03,
          perAxle: 2
        }],
        rollers: [],
        roadwheels: [{
          kind: 'roadwheel',
          suspensionKind: 'lss',
          transform: { positionM: [0, -0.09, -1.59200013] },
          diameterM: 0.35,
          widthM: 0.099999994,
          spacingOnAxleM: 0.0899999961,
          wheelOffsetM: 0.049999997,
          perAxle: 2,
          mountScale: 1.25,
          mountAssemblyLengthM: 1.18,
          mountRearFacing: true,
          array: {
            spacingMode: 0,
            count: 2,
            syncLengthEnabled: false,
            perGroup: 2,
            interleaveOverlapFraction: 0.5,
            groupingOffset: 0,
            spacingM: 0.154,
            groupSpacingM: 0.25,
            lengthM: 5.55,
            xOriginM: -2.775,
            xOffsetM: 1.183,
            yOffsetM: -0.09,
            zOffsetM: 0,
            angleDeg: 0
          }
        }]
      }
    }
  });
  const left = wheels.filter((wheel) => wheel.side === 'left');
  const roadwheelCenters = [...new Set(left
    .filter((wheel) => wheel.kind === 'roadwheel')
    .map((wheel) => Number(wheel.sourcePosition[2].toFixed(6))))].sort((a, b) => a - b);
  assert.deepStrictEqual(roadwheelCenters, [
    -1.592,
    -1.096258,
    -0.6095,
    -0.113758,
    0.390242,
    0.885985,
    1.372742,
    1.868485
  ]);
  const groups = groupRoadwheelsForSuspension(left);
  assert.deepStrictEqual(groups.left.map((group) =>
    Number((group.reduce((sum, wheel) => sum + wheel.sourcePosition[2], 0) / group.length).toFixed(6))
  ), [-0.852879, 1.129364]);
  const layout = runningGearLayout(wheels);
  assert.strictEqual(layout.sides.left.suspensionUnits[0].suspensionKind, 'lss');
  assert.strictEqual(layout.sides.left.suspensionUnits[1].distanceFromPreviousM, 1.982243);
  assert.strictEqual(
    Number(layout.sides.left.suspensionUnits[0].wheels[0].array.sourcePlacement.rawGroupCenterM.toFixed(4)),
    -0.8529
  );
  assert.strictEqual(
    Number(layout.sides.left.suspensionUnits[0].wheels[0].array.sourcePlacement.longitudinalOffsetM.toFixed(3)),
    0.739
  );
  assert.strictEqual(layout.sides.left.suspensionUnits[0].wheels[0].array.sourcePlacement.parentArmName, 'rearArm');
  assert.strictEqual(layout.sides.left.suspensionUnits[0].wheels[0].array.sourcePlacement.axleName, 'rearBogieRearAxle');
  assert.strictEqual(layout.sides.left.suspensionUnits[0].wheels[0].array.sourcePlacement.wheelLayer, 'outer');
  assert.strictEqual(layout.sides.left.suspensionUnits[0].wheels[1].array.sourcePlacement.wheelLayer, 'inner');
  assert.ok(
    Math.abs(layout.sides.left.suspensionUnits[0].wheels[0].sourcePosition[0]) >
    Math.abs(layout.sides.left.suspensionUnits[0].wheels[1].sourcePosition[0])
  );
  assert.deepStrictEqual(
    layout.sides.left.suspensionUnits[0].wheels[0].array.sourcePlacement.transformPositionM,
    [0, -0.09, -1.59200013]
  );
  const text = runningGearLayoutText(layout, 'lss');
  assert.ok(text.includes('LSS UNIT 0: X=-0.853 DIST_PREV=n/a WHEELS=8'));
  assert.ok(text.includes('ARM=rearArm'));
  assert.ok(text.includes('AXLE_NAME=rearBogieRearAxle'));
  assert.ok(text.includes('WHEEL_LAYER=inner'));
  assert.ok(text.includes('WHEEL_LAYER=outer'));
  assert.ok(text.includes('LSS UNIT 1: X=1.129 DIST_PREV=1.982m WHEELS=8'));
  assert.strictEqual(validateRunningGearBoundary(wheels).ok, true);
});

test('places compact HVSS wheel-array groups inside the authored track span', () => {
  const positions = expandedArrayPositions({
    kind: 'roadwheel',
    suspensionKind: 'hvss',
    diameterM: 0.3,
    transform: { positionM: [0, 0.025, -1.34700012] },
    array: {
      spacingMode: 0,
      count: 2,
      perGroup: 2,
      spacingM: 0.135,
      groupSpacingM: 0.25,
      lengthM: 3.237,
      xOffsetM: 0.271
    }
  }, 3.237);
  assert.deepStrictEqual(positions.map((value) => Number(value.toFixed(6))), [-0.55975, 0.56025]);
});

test('keeps HVSS paired wheels away from sprocket and idler extremes', () => {
  const wheels = automaticWheelInstances({
    mobility: {
      tracks: [{ contactLengthM: 3.237, rollersEnabled: false }],
      runningGear: {
        trackSides: [
          { transform: { positionM: [-0.569, 0, 0] } },
          { transform: { positionM: [0.569, 0, 0] } }
        ],
        sprockets: [],
        idlers: [],
        rollers: [],
        roadwheels: [{
          kind: 'roadwheel',
          suspensionKind: 'hvss',
          transform: { positionM: [0, 0.025, -1.34700012] },
          diameterM: 0.3,
          widthM: 0.06,
          spacingOnAxleM: 0.08,
          perAxle: 1,
          mountScale: 0.6,
          mountAssemblyLengthM: 1.3243,
          array: {
            spacingMode: 0,
            count: 2,
            perGroup: 2,
            spacingM: 0.135,
            groupSpacingM: 0.25,
            lengthM: 3.237,
            xOffsetM: 0.271
          }
        }]
      }
    }
  }).filter((wheel) => wheel.side === 'left');
  assert.deepStrictEqual(
    wheels.map((wheel) => Number(wheel.sourcePosition[2].toFixed(6))),
    [-0.95704, -0.16246, 0.16296, 0.95754]
  );
});

test('keeps paired return rollers inside the track width instead of spreading wheel arrays sideways', () => {
  const wheels = automaticWheelInstances({
    mobility: {
      tracks: [{ contactLengthM: 4.116, rollersEnabled: true }],
      runningGear: {
        trackSides: [
          { transform: { positionM: [-0.72450006, 0, 0] } },
          { transform: { positionM: [0.72450006, 0, 0] } }
        ],
        sprockets: [],
        idlers: [],
        rollers: [{
          kind: 'roller',
          suspensionKind: 'generic',
          transform: { positionM: [0, 0.36, -1.50900006] },
          diameterM: 0.25,
          widthM: 0.1,
          spacingOnAxleM: 0.1,
          perAxle: 2,
          array: {
            spacingMode: 0,
            count: 3,
            perGroup: 2,
            spacingM: 1.085,
            groupSpacingM: 0.05,
            lengthM: 4.116,
            xOffsetM: 0.549
          }
        }],
        roadwheels: []
      }
    }
  });
  const leftRollers = wheels.filter((wheel) => wheel.kind === 'roller' && wheel.side === 'left');
  const lateral = [...new Set(leftRollers.map((wheel) => Number(wheel.sourcePosition[0].toFixed(6))))].sort((a, b) => a - b);
  const longitudinal = [...new Set(leftRollers.map((wheel) => Number(wheel.sourcePosition[2].toFixed(6))))].sort((a, b) => a - b);
  const firstPairOuter = leftRollers.find((wheel) =>
    wheel.sourceArrayGroupIndex === 0 && wheel.axleIndex === 0 && wheel.wheelIndex === 0
  );
  const firstPairInner = leftRollers.find((wheel) =>
    wheel.sourceArrayGroupIndex === 0 && wheel.axleIndex === 0 && wheel.wheelIndex === 1
  );
  assert.strictEqual(leftRollers.length, 6);
  assert.deepStrictEqual(lateral, [-0.8245, -0.6245]);
  assert.strictEqual(Number(firstPairOuter.sourcePosition[0].toFixed(6)), -0.8245);
  assert.strictEqual(firstPairOuter.array.sourcePlacement.wheelLayer, 'outer');
  assert.strictEqual(Number(firstPairInner.sourcePosition[0].toFixed(6)), -0.6245);
  assert.strictEqual(firstPairInner.array.sourcePlacement.wheelLayer, 'inner');
  assert.deepStrictEqual(longitudinal, [-1.509, -0.424, 0.661]);
});

test('infers paired longitudinal VVSS bogie wheels when Sprocket stores perGroup as zero', () => {
  const roadwheel = {
    kind: 'roadwheel',
    suspensionKind: 'vvss',
    mountScale: 1,
    mountAssemblyLengthM: 1,
    transform: { positionM: [0, 0.1, -1.59700012] },
    diameterM: 0.55,
    widthM: 0.14,
    spacingOnAxleM: 0.05,
    perAxle: 2,
    array: {
      spacingMode: 0,
      count: 2,
      syncLengthEnabled: true,
      perGroup: 0,
      spacingM: 0.1,
      lengthM: 4.116,
      xOffsetM: 0.461
    }
  };
  const wheels = automaticWheelInstances({
    mobility: {
      tracks: [{ contactLengthM: 4.116, rollersEnabled: false }],
      runningGear: {
        trackSides: [
          { transform: { positionM: [-0.72450006, 0, 0] } },
          { transform: { positionM: [0.72450006, 0, 0] } }
        ],
        sprockets: [],
        idlers: [],
        rollers: [],
        roadwheels: [roadwheel]
      }
    }
  });
  const left = wheels.filter((wheel) => wheel.kind === 'roadwheel' && wheel.side === 'left');
  const longitudinal = [...new Set(left.map((wheel) => Number(wheel.sourcePosition[2].toFixed(6))))].sort((a, b) => a - b);
  const lateral = [...new Set(left.map((wheel) => Number(wheel.sourcePosition[0].toFixed(6))))].sort((a, b) => a - b);
  assert.strictEqual(left.length, 8);
  assert.deepStrictEqual(longitudinal, [-1.597, -0.947, 0.947, 1.597]);
  assert.deepStrictEqual(lateral, [-0.8195, -0.6295]);
  assert.strictEqual(left[0].array.sourcePerGroup, 0);
  assert.strictEqual(left[0].array.perGroup, 2);
  const groups = groupRoadwheelsForSuspension(wheels);
  assert.deepStrictEqual(groups.left.map((group) => group.length), [4, 4]);
  assert.deepStrictEqual(
    groups.left.map((group) => Number(group[0].sourcePosition[2].toFixed(6))),
    [-1.597, 0.947]
  );
});

test('keeps Centor MK3 VVSS and return rollers inside sprocket-idler limits', () => {
  const wheels = automaticWheelInstances({
    mobility: {
      tracks: [{ contactLengthM: 4.116, rollersEnabled: true }],
      runningGear: {
        trackSides: [
          { transform: { positionM: [-0.72450006, 0, 0] } },
          { transform: { positionM: [0.72450006, 0, 0] } }
        ],
        sprockets: [{
          kind: 'sprocket',
          suspensionKind: 'generic',
          transform: { positionM: [-0.1, 0.23, -2.03400016] },
          diameterM: 0.55,
          widthM: 0.529620051,
          wheelOffsetM: 0.0130000012,
          perAxle: 1
        }],
        idlers: [{
          kind: 'idler',
          suspensionKind: 'generic',
          transform: { positionM: [-0.1, 0.18, 1.80800009] },
          diameterM: 0.53,
          widthM: 0.15,
          wheelOffsetM: 0.05,
          perAxle: 2
        }],
        rollers: [{
          kind: 'roller',
          suspensionKind: 'generic',
          transform: { positionM: [0, 0.36, -1.50900006] },
          diameterM: 0.25,
          widthM: 0.1,
          spacingOnAxleM: 0.1,
          wheelOffsetM: 0.05,
          perAxle: 2,
          array: {
            spacingMode: 0,
            count: 3,
            syncLengthEnabled: false,
            perGroup: 2,
            interleaveOverlapFraction: 0.5,
            groupingOffset: 0,
            spacingM: 1.085,
            groupSpacingM: 0.05,
            lengthM: 4.116,
            xOriginM: -2.058,
            xOffsetM: 0.549,
            yOffsetM: 0.36,
            zOffsetM: 0,
            angleDeg: 0
          }
        }],
        roadwheels: [{
          kind: 'roadwheel',
          suspensionKind: 'vvss',
          transform: { positionM: [0, 0.1, -1.59700012] },
          diameterM: 0.55,
          widthM: 0.14,
          spacingOnAxleM: 0.05,
          wheelOffsetM: 0.05,
          perAxle: 2,
          mountScale: 1,
          mountAssemblyLengthM: 1,
          array: {
            spacingMode: 0,
            count: 2,
            syncLengthEnabled: true,
            perGroup: 0,
            interleaveOverlapFraction: 0,
            groupingOffset: 0,
            spacingM: 0.1,
            groupSpacingM: 0,
            lengthM: 4.116,
            xOriginM: -2.058,
            xOffsetM: 0.461,
            yOffsetM: 0.1,
            zOffsetM: 0,
            angleDeg: 0
          }
        }]
      }
    }
  });
  const left = wheels.filter((wheel) => wheel.side === 'left');
  const roadwheelX = [...new Set(left
    .filter((wheel) => wheel.kind === 'roadwheel')
    .map((wheel) => Number(wheel.sourcePosition[2].toFixed(6))))].sort((a, b) => a - b);
  const rollerX = [...new Set(left
    .filter((wheel) => wheel.kind === 'roller')
    .map((wheel) => Number(wheel.sourcePosition[2].toFixed(6))))].sort((a, b) => a - b);
  const rollerY = [...new Set(left
    .filter((wheel) => wheel.kind === 'roller')
    .map((wheel) => Number(wheel.sourcePosition[1].toFixed(6))))].sort((a, b) => a - b);
  assert.deepStrictEqual(roadwheelX, [-1.597, -0.947, 0.947, 1.597]);
  assert.deepStrictEqual(rollerX, [-1.509, -0.424, 0.661]);
  assert.deepStrictEqual(rollerY, [0.36]);
  assert.strictEqual(left.filter((wheel) => wheel.kind === 'roller').length, 6);
  assert.strictEqual(validateRunningGearBoundary(wheels, groupRoadwheelsForSuspension(wheels)).ok, true);
});

test('uses Sprocket wheel-array height for generated roadwheel positions', () => {
  const wheels = automaticWheelInstances({
    mobility: {
      tracks: [{ contactLengthM: 3, rollersEnabled: false }],
      runningGear: {
        trackSides: [
          { transform: { positionM: [-0.5, 0, 0] } },
          { transform: { positionM: [0.5, 0, 0] } }
        ],
        sprockets: [],
        idlers: [],
        rollers: [],
        roadwheels: [{
          kind: 'roadwheel',
          suspensionKind: 'generic',
          transform: { positionM: [0, 0.5, -1] },
          diameterM: 0.4,
          widthM: 0.1,
          spacingOnAxleM: 0.05,
          perAxle: 1,
          mountScale: 1,
          array: {
            spacingMode: 0,
            count: 1,
            perGroup: 1,
            spacingM: 0,
            lengthM: 3,
            xOffsetM: 0,
            yOffsetM: 0.025
          }
        }]
      }
    }
  });
  const left = wheels.find((wheel) => wheel.kind === 'roadwheel' && wheel.side === 'left');
  assert.strictEqual(Number(left.sourcePosition[1].toFixed(6)), 0.025);
});

test('keeps fixed sprocket and idler heights from their Sprocket transforms', () => {
  const wheels = automaticWheelInstances({
    mobility: {
      tracks: [{ contactLengthM: 3, rollersEnabled: false }],
      runningGear: {
        trackSides: [
          { transform: { positionM: [-0.5, 0, 0] } },
          { transform: { positionM: [0.5, 0, 0] } }
        ],
        sprockets: [{
          kind: 'sprocket',
          suspensionKind: 'generic',
          transform: { positionM: [0, 0.23, -1.4] },
          diameterM: 0.5,
          widthM: 0.2
        }],
        idlers: [{
          kind: 'idler',
          suspensionKind: 'generic',
          transform: { positionM: [0, 0.18, 1.4] },
          diameterM: 0.45,
          widthM: 0.2
        }],
        rollers: [],
        roadwheels: []
      }
    }
  });
  const leftSprocket = wheels.find((wheel) => wheel.kind === 'sprocket' && wheel.side === 'left');
  const leftIdler = wheels.find((wheel) => wheel.kind === 'idler' && wheel.side === 'left');
  assert.strictEqual(Number(leftSprocket.sourcePosition[1].toFixed(6)), 0.23);
  assert.strictEqual(Number(leftIdler.sourcePosition[1].toFixed(6)), 0.18);
});

test('keeps fixed endpoint mount anchors on the wheel axle in length and height', () => {
  const wheels = automaticWheelInstances({
    mobility: {
      tracks: [{ contactLengthM: 3, rollersEnabled: false }],
      runningGear: {
        trackSides: [
          { transform: { positionM: [-0.5, 0, 0] } },
          { transform: { positionM: [0.5, 0, 0] } }
        ],
        sprockets: [{
          kind: 'sprocket',
          suspensionKind: 'generic',
          transform: { positionM: [-0.1, 0.23, -1.4] },
          diameterM: 0.5,
          widthM: 0.2,
          wheelOffsetM: 0.02,
          mountOffsetM: [0.03, 0, 0.2]
        }],
        idlers: [],
        rollers: [],
        roadwheels: []
      }
    }
  });
  const leftSprocket = wheels.find((wheel) => wheel.kind === 'sprocket' && wheel.side === 'left');
  assert.deepStrictEqual(leftSprocket.sourcePosition.map((value) => Number(value.toFixed(6))), [-0.62, 0.23, -1.4]);
  assert.deepStrictEqual(leftSprocket.mountAnchorPosition.map((value) => Number(value.toFixed(6))), [-0.63, 0.23, -1.4]);
  assert.deepStrictEqual(
    runningGearMountAnchorPositionGem(leftSprocket, { outwardShiftM: 0.2 }, 20, 1)
      .map((value) => Number(value.toFixed(6))),
    [-28, 12.6, 5.6]
  );
});

test('reports source unit stations and generated wheel stations for paired arrays', () => {
  const report = runningGearComparisonReport({
    mobility: {
      tracks: [{ contactLengthM: 4.116, rollersEnabled: false }],
      runningGear: {
        trackSides: [
          { transform: { positionM: [-0.72450006, 0, 0] } },
          { transform: { positionM: [0.72450006, 0, 0] } }
        ],
        sprockets: [],
        idlers: [],
        rollers: [],
        roadwheels: [{
          kind: 'roadwheel',
          suspensionKind: 'vvss',
          transform: { positionM: [0, 0.1, -1.59700012] },
          diameterM: 0.55,
          widthM: 0.14,
          spacingOnAxleM: 0.05,
          perAxle: 2,
          array: {
            spacingMode: 0,
            count: 2,
            syncLengthEnabled: true,
            perGroup: 0,
            spacingM: 0.1,
            lengthM: 4.116,
            xOriginM: -2.058,
            xOffsetM: 0.461
          }
        }]
      }
    }
  });
  const roadwheelArray = report.arrays.find((array) => array.kind === 'roadwheel');
  assert.deepStrictEqual(roadwheelArray.expectedUnitStationsM.map((value) => Number(value.toFixed(6))), [-1.272, 1.272]);
  assert.deepStrictEqual(roadwheelArray.expectedStationsM, [-1.597, -0.947, 0.947, 1.597]);
  assert.deepStrictEqual(roadwheelArray.converterStationsM, roadwheelArray.expectedStationsM);
  assert.deepStrictEqual(roadwheelArray.deltasM, [0, 0, 0, 0]);
  assert.strictEqual(roadwheelArray.maxDeltaM, 0);
});

test('applies Sprocket wheel offset laterally away from the hull', () => {
  const wheels = automaticWheelInstances({
    mobility: {
      tracks: [{ contactLengthM: 3, rollersEnabled: false }],
      runningGear: {
        trackSides: [
          { transform: { positionM: [-0.5, 0, 0] } },
          { transform: { positionM: [0.5, 0, 0] } }
        ],
        sprockets: [],
        idlers: [],
        rollers: [],
        roadwheels: [{
          kind: 'roadwheel',
          suspensionKind: 'generic',
          transform: { positionM: [0, 0.1, -1] },
          diameterM: 0.4,
          widthM: 0.1,
          spacingOnAxleM: 0,
          wheelOffsetM: 0.05,
          perAxle: 1,
          array: {
            spacingMode: 0,
            count: 1,
            perGroup: 1,
            spacingM: 0,
            lengthM: 3,
            xOffsetM: 0
          }
        }]
      }
    }
  });
  const left = wheels.find((wheel) => wheel.kind === 'roadwheel' && wheel.side === 'left');
  const right = wheels.find((wheel) => wheel.kind === 'roadwheel' && wheel.side === 'right');
  assert.strictEqual(Number(left.sourcePosition[0].toFixed(6)), -0.55);
  assert.strictEqual(Number(right.sourcePosition[0].toFixed(6)), 0.55);
});

test('applies Sprocket wheel-array lateral offset symmetrically by side', () => {
  const wheels = automaticWheelInstances({
    mobility: {
      tracks: [{ contactLengthM: 3, rollersEnabled: false }],
      runningGear: {
        trackSides: [
          { transform: { positionM: [-0.5, 0, 0] } },
          { transform: { positionM: [0.5, 0, 0] } }
        ],
        sprockets: [],
        idlers: [],
        rollers: [],
        roadwheels: [{
          kind: 'roadwheel',
          suspensionKind: 'generic',
          transform: { positionM: [0.02, 0.1, -1] },
          diameterM: 0.4,
          widthM: 0.1,
          spacingOnAxleM: 0,
          wheelOffsetM: 0.05,
          perAxle: 1,
          array: {
            spacingMode: 0,
            count: 1,
            perGroup: 1,
            spacingM: 0,
            lengthM: 3,
            xOffsetM: 0,
            zOffsetM: 0.03
          }
        }]
      }
    }
  });
  const left = wheels.find((wheel) => wheel.kind === 'roadwheel' && wheel.side === 'left');
  const right = wheels.find((wheel) => wheel.kind === 'roadwheel' && wheel.side === 'right');
  assert.strictEqual(Number(left.sourcePosition[0].toFixed(6)), -0.54);
  assert.strictEqual(Number(right.sourcePosition[0].toFixed(6)), 0.54);
  assert.strictEqual(left.array.sourcePlacement.zOffsetM, 0.03);
  assert.strictEqual(left.array.sourcePlacement.mirroredZOffsetM, -0.03);
});

test('applies Sprocket wheel-array angle to generated wheel heights', () => {
  const wheels = automaticWheelInstances({
    mobility: {
      tracks: [{ contactLengthM: 4, rollersEnabled: false }],
      runningGear: {
        trackSides: [
          { transform: { positionM: [-0.5, 0, 0] } },
          { transform: { positionM: [0.5, 0, 0] } }
        ],
        sprockets: [],
        idlers: [],
        rollers: [],
        roadwheels: [{
          kind: 'roadwheel',
          suspensionKind: 'generic',
          transform: { positionM: [0, 0.5, -2] },
          diameterM: 0.4,
          widthM: 0.1,
          spacingOnAxleM: 0,
          perAxle: 1,
          mountScale: 1,
          array: {
            spacingMode: 0,
            count: 3,
            perGroup: 1,
            spacingM: 0,
            lengthM: 4,
            xOffsetM: 0,
            yOffsetM: 0.1,
            angleDeg: 10
          }
        }]
      }
    }
  }).filter((wheel) => wheel.kind === 'roadwheel' && wheel.side === 'left');
  assert.deepStrictEqual(
    wheels.map((wheel) => Number(wheel.sourcePosition[2].toFixed(6))),
    [-2, 0, 2]
  );
  assert.deepStrictEqual(
    wheels.map((wheel) => Number(wheel.sourcePosition[1].toFixed(6))),
    [0.1, 0.452654, 0.805308]
  );
});

test('uses Sprocket grouped spacing inside torsion-bar wheel arrays', () => {
  const wheels = automaticWheelInstances({
    mobility: {
      tracks: [{ contactLengthM: 2.577, rollersEnabled: false }],
      runningGear: {
        trackSides: [
          { transform: { positionM: [-0.564, 0, 0] } },
          { transform: { positionM: [0.564, 0, 0] } }
        ],
        sprockets: [],
        idlers: [],
        rollers: [],
        roadwheels: [{
          kind: 'roadwheel',
          suspensionKind: 'torsion_bar',
          transform: { positionM: [0, 0.025, -1.33100009] },
          diameterM: 0.38,
          widthM: 0.09,
          spacingOnAxleM: 0.05,
          perAxle: 2,
          mountScale: 0.6,
          array: {
            spacingMode: 2,
            count: 4,
            perGroup: 2,
            groupingOffset: 1,
            spacingM: 0.135,
            groupSpacingM: 0.25,
            xOriginM: -1.288,
            xOffsetM: -0.043,
            lengthM: 2.577
          }
        }]
      }
    }
  }).filter((wheel) => wheel.side === 'left');
  assert.strictEqual(wheels.length, 8);
  assert.deepStrictEqual(
    [...new Set(wheels.map((wheel) => Number(wheel.sourcePosition[2].toFixed(6))))],
    [-1.141, -0.511, 0.004, 0.634]
  );
});

test('preserves SPR-BT torsion-bar Grouped roadwheel stations', () => {
  const wheels = automaticWheelInstances({
    mobility: {
      tracks: [{ contactLengthM: 6, rollersEnabled: false }],
      runningGear: {
        trackSides: [
          { transform: { positionM: [-0.7235, 0, 0] } },
          { transform: { positionM: [0.7235, 0, 0] } }
        ],
        sprockets: [],
        idlers: [],
        rollers: [],
        roadwheels: [{
          kind: 'roadwheel',
          suspensionKind: 'torsion_bar',
          transform: { positionM: [0, 0.205000013, -1.95300007] },
          diameterM: 0.815,
          widthM: 0.07,
          spacingOnAxleM: 0.08,
          wheelOffsetM: 0.02,
          perAxle: 2,
          mountScale: 0.65,
          array: {
            spacingMode: 2,
            count: 4,
            syncLengthEnabled: false,
            perGroup: 2,
            interleaveOverlapFraction: 0.5,
            groupingOffset: 0,
            spacingM: 0.135,
            groupSpacingM: 0.29,
            lengthM: 6,
            xOriginM: -3,
            xOffsetM: 1.047,
            yOffsetM: 0.205,
            zOffsetM: 0,
            angleDeg: 0
          }
        }]
      }
    }
  });
  const left = wheels.filter((wheel) => wheel.kind === 'roadwheel' && wheel.side === 'left');
  const stationXs = [...new Set(left.map((wheel) => Number(wheel.sourcePosition[2].toFixed(6))))];
  assert.deepStrictEqual(stationXs, [-1.5455, -0.5955, 0.5095, 1.4595]);
  const groups = groupRoadwheelsForSuspension(wheels);
  assert.deepStrictEqual(
    groups.left.map((group) => [...new Set(group.map((wheel) => Number(wheel.sourcePosition[2].toFixed(6))))]),
    [[-1.5455, -0.5955], [0.5095, 1.4595]]
  );
});

test('separates torsion-bar interleaved wheel-array layers laterally', () => {
  const wheels = automaticWheelInstances({
    mobility: {
      tracks: [{ contactLengthM: 3.2, rollersEnabled: false }],
      runningGear: {
        trackSides: [
          { transform: { positionM: [-0.6, 0, 0] } },
          { transform: { positionM: [0.6, 0, 0] } }
        ],
        sprockets: [],
        idlers: [],
        rollers: [],
        roadwheels: [{
          kind: 'roadwheel',
          suspensionKind: 'torsion_bar',
          transform: { positionM: [0, 0.025, -1.2] },
          diameterM: 0.38,
          widthM: 0.09,
          spacingOnAxleM: 0.05,
          perAxle: 1,
          mountScale: 0.6,
          array: {
            spacingMode: 1,
            count: 3,
            perGroup: 2,
            spacingM: 0.135,
            interleaveOverlapFraction: 0.5,
            xOriginM: -1.2,
            xOffsetM: 0,
            lengthM: 2.4
          }
        }]
      }
    }
  }).filter((wheel) => wheel.side === 'left');
  const lateral = [...new Set(wheels.map((wheel) => Number(wheel.sourcePosition[0].toFixed(6))))].sort((a, b) => a - b);
  const longitudinalPairs = new Map();
  for (const wheel of wheels) {
    const key = wheel.groupIndex;
    if (!longitudinalPairs.has(key)) longitudinalPairs.set(key, []);
    longitudinalPairs.get(key).push(Number(wheel.sourcePosition[2].toFixed(6)));
  }
  assert.deepStrictEqual(lateral, [-0.67, -0.53]);
  assert.strictEqual(Number(wheels[0].sourcePosition[0].toFixed(6)), -0.67);
  assert.strictEqual(wheels[0].array.sourcePlacement.wheelLayer, 'outer');
  assert.strictEqual(Number(wheels[1].sourcePosition[0].toFixed(6)), -0.53);
  assert.strictEqual(wheels[1].array.sourcePlacement.wheelLayer, 'inner');
  assert.deepStrictEqual([...longitudinalPairs.values()].map((pair) => pair.sort((a, b) => a - b)), [
    [-1.2],
    [0],
    [1.2]
  ]);
});

test('preserves Sprocket wheel dimensions and part GUIDs', () => {
  const document = JSON.parse(fs.readFileSync(fixture, 'utf8'));
  document.blueprints.push({
    id: 900,
    type: 'trackWheel',
    blueprint: { wheelID: 'fixture-wheel-guid', diameter: 0.8, width: 0.13, perAxle: 1, spacingOnAxle: 0.04 }
  }, {
    id: 901,
    type: 'trackWheelMount',
    blueprint: { mountID: 'fixture-mount-guid', scale: 0.6, rearFacing: true }
  });
  document.objects.push({
    vuid: 9000,
    pvuid: 2,
    transform: { pos: [-0.7, 0, 0], rot: [0, 0, 0, 0], scale: [1, 1, 1] },
    trackInstanceInfo: {
      sprocketMountVuid: 9001,
      idlerMountVuid: -1,
      rollerArrayVuid: -1,
      roadwheelArrayVuid: -1
    }
  }, {
    vuid: 9002,
    pvuid: 9000,
    wheelMount: 9001,
    wheelBlueprintVuid: 900,
    wheelMountBlueprintVuid: 901,
    transform: { pos: [-0.1, 0.45, -2.7], rot: [0, 0, 0, 0], scale: [1, 1, 1] }
  });
  const wheel = convertV2(document, fixture).mobility.runningGear.sprockets[0];
  assert.strictEqual(wheel.partGuid, 'fixture-wheel-guid');
  assert.strictEqual(wheel.diameterM, 0.8);
  assert.strictEqual(wheel.spacingOnAxleM, 0.04);
  assert.strictEqual(wheel.mountPartGuid, 'fixture-mount-guid');
  assert.strictEqual(wheel.suspensionKind, 'generic');
  assert.strictEqual(wheel.mountScale, 0.6);
  assert.strictEqual(wheel.mountRearFacing, true);
});

test('recognizes Sprocket HVSS and LSS wheel mounts separately from VVSS and generic mounts', () => {
  const document = JSON.parse(fs.readFileSync(fixture, 'utf8'));
  document.blueprints.push({
    id: 940,
    type: 'trackWheel',
    blueprint: { wheelID: 'fixture-wheel-guid', diameter: 0.3, width: 0.06, perAxle: 1, spacingOnAxle: 0.08 }
  }, {
    id: 941,
    type: 'trackWheelMount',
    blueprint: { mountID: 'b84298aa-f287-4752-aca5-fa2b78ce4f02', scale: 0.6, rearFacing: true }
  });
  document.objects.push({
    vuid: 9400,
    pvuid: 2,
    transform: { pos: [-0.7, 0, 0], rot: [0, 0, 0, 0], scale: [1, 1, 1] },
    trackInstanceInfo: {
      sprocketMountVuid: 9401,
      idlerMountVuid: -1,
      rollerArrayVuid: -1,
      roadwheelArrayVuid: -1
    }
  }, {
    vuid: 9402,
    pvuid: 9400,
    wheelMount: 9401,
    wheelBlueprintVuid: 940,
    wheelMountBlueprintVuid: 941,
    transform: { pos: [-0.1, 0.025, -1.347], rot: [0, 0, 0, 0], scale: [1, 1, 1] }
  });
  const wheel = convertV2(document, fixture).mobility.runningGear.sprockets[0];
  assert.strictEqual(wheel.suspensionKind, 'hvss');
  assert.strictEqual(wheel.mountAssemblyLengthM, 1.3243);

  document.blueprints.push({
    id: 942,
    type: 'trackWheelMount',
    blueprint: { mountID: 'a5d242f0-ab76-4f51-b8c0-5ffd795c9130', scale: 1.25, rearFacing: true }
  });
  document.objects[document.objects.length - 1].wheelMountBlueprintVuid = 942;
  const lssWheel = convertV2(document, fixture).mobility.runningGear.sprockets[0];
  assert.strictEqual(lssWheel.suspensionKind, 'lss');
  assert.strictEqual(lssWheel.mountAssemblyLengthM, 1.18);
});

test('extracts placed Sprocket fuel tanks into the mobility IR', () => {
  const document = JSON.parse(fs.readFileSync(fixture, 'utf8'));
  document.blueprints.push({
    id: 910,
    type: 'fuelTank',
    blueprint: { x: 2000, y: 500, z: 500 }
  });
  document.objects.push({
    guid: 'fixture-fuel-tank-guid',
    vuid: 9100,
    pvuid: 2,
    flags: 2,
    fuelTank: 910,
    fuelTankBlueprintVuid: 910,
    transform: { pos: [0, 0, 0], rot: [0, 0, 0, 0], scale: [2, 0.5, 0.5] }
  });
  const tank = convertV2(document, fixture).mobility.fuelTanks[0];
  const tankNode = convertV2(document, fixture).scene.nodes.find((node) => node.objectVuid === 9100);
  assert.strictEqual(tank.objectVuid, 9100);
  assert.strictEqual(tank.blueprintId, 910);
  assert.strictEqual(tank.partGuid, 'fixture-fuel-tank-guid');
  assert.deepStrictEqual(tank.transformScale, [2, 0.5, 0.5]);
  assert.deepStrictEqual(tank.blueprintScale, [2, 0.5, 0.5]);
  assert.deepStrictEqual(tankNode.dynamicGeometry.fuelTank.dimensionsM, [2, 0.5, 0.5]);
});

test('derives Sprocket fuel capacity, consumption and range automatically', () => {
  const ir = analyzeBlueprint(fixture);
  ir.physical.massKg = 20000;
  ir.mobility.fuelTanks = [
    { objectVuid: 1, blueprintId: 1, partGuid: 'box', transformScale: [2, 1, 1] },
    { objectVuid: 2, blueprintId: 2, partGuid: 'cylinder', transformScale: [1, 1, 1] }
  ];
  const visual = {
    sprocketAccessories: {
      internal: {
        instances: [
          { objectVuid: 1, fuelTank: { shape: 0, axis: 0, baseDimensionsM: [1, 0.5, 1] } },
          { objectVuid: 2, fuelTank: { shape: 1, axis: 0, baseDimensionsM: [1, 0.5, 0.5] } }
        ]
      }
    }
  };
  const profile = sprocketFuelProfile(ir, visual);
  const expectedCapacity = 1000 + 250 * Math.PI / 4;
  const expectedSourceConsumption = 20000 * 7.211538388673944e-8 * 1000;
  const expectedConsumption = expectedSourceConsumption * 4;
  assert.ok(Math.abs(profile.capacityLiters - expectedCapacity) < 1e-9);
  assert.ok(Math.abs(profile.sourceConsumptionLitersPerKm - expectedSourceConsumption) < 1e-12);
  assert.strictEqual(profile.gameplayConsumptionMultiplier, 4);
  assert.ok(Math.abs(profile.consumptionLitersPerKm - expectedConsumption) < 1e-12);
  assert.ok(Math.abs(profile.rangeKm - expectedCapacity / expectedConsumption) < 1e-9);
  assert.ok(Math.abs(profile.gohRate - expectedConsumption * 10) < 1e-12);
  assert.deepStrictEqual(profile.tanks.map((tank) => tank.shape), ['box', 'cylinder']);
});

test('derives speed, power, terrain performance and traverse from Sprocket mobility', () => {
  const ir = analyzeBlueprint(fixture);
  ir.physical.massKg = 20000;
  ir.mobility.engine = { targetMaxRpm: 2000, torqueCoefficient: 0.75 };
  ir.mobility.transmission = {
    instanceCount: 2,
    maxInputTorque: 1000,
    forwardRatios: [4, 2, 1],
    reverseRatios: [4],
    finalDriveRatio: 12
  };
  ir.mobility.tracks = [{ finalDriveRatio: 10, contactLengthM: 4 }];
  ir.mobility.trackBelts = [{ widthM: 0.5 }];
  ir.mobility.runningGear.sprockets = [{ diameterM: 0.8 }];
  const profile = sprocketMobilityProfile(ir);
  assert.ok(Math.abs(gearedSpeedKph(2000, 1, 10, 0.8) - profile.speed.forwardKph) < 1e-12);
  assert.ok(Math.abs(gearedSpeedKph(2000, 4, 10, 0.8) - profile.speed.reverseKph) < 1e-12);
  assert.ok(Math.abs(profile.engine.powerHp - (1000 * 2 * 0.75 * 2000 / 7120.909)) < 1e-12);
  assert.ok(Math.abs(profile.engine.powerToWeightHpPerTonne - profile.engine.powerHp / 20) < 1e-12);
  assert.strictEqual(profile.terrain.contactAreaM2, 4);
  assert.strictEqual(profile.terrain.groundPressureTonnesPerM2, 5);
  assert.strictEqual(profile.terrain.trackPerformance, 5.75);
  assert.ok(profile.traverseDegPerSecond > 12 && profile.traverseDegPerSecond < 45);
  assert.strictEqual(profile.speed.sourceResolved, true);
});

test('collects and transforms nested Sprocket part model components', () => {
  const models = collectPartModels({
    components: [{ fileID: 'rootModel', type: 'model', info: { meshGuid: 'mesh-root' } }],
    transform: {
      objects: [{
        fileID: 'arm',
        parentFileID: null,
        localPosition: [0, 0, 1],
        components: [{ fileID: 'armModel', type: 'model', info: { meshGuid: 'mesh-arm' } }]
      }]
    }
  });
  assert.deepStrictEqual(models.map((model) => model.meshGuid), ['mesh-root', 'mesh-arm']);
  assert.strictEqual(models[1].transformChain.length, 1);
  const source = {
    vertices: [
      { position: [1, 2, 3], normal: [0, 1, 0], uv: [0, 0] },
      { position: [0, 2, 3], normal: [0, 1, 0], uv: [1, 0] },
      { position: [0, 2, 2], normal: [0, 1, 0], uv: [0, 1] }
    ],
    indices: [0, 1, 2]
  };
  const mesh = transformPartModelMesh(source, models[1], {
    gemScale: 10,
    partScale: 0.5,
    material: 'fixture.mtl'
  });
  assert.deepStrictEqual(mesh.vertices[0].position, [10, -15, 10]);
  const offsetMesh = transformPartModelMesh(source, models[1], {
    gemScale: 10,
    partScale: 0.5,
    gemOffset: [0, 2, 0],
    material: 'fixture.mtl'
  });
  assert.deepStrictEqual(offsetMesh.vertices[0].position, [10, -13, 10]);
  const unityMesh = transformPartModelMesh(source, models[1], {
    gemScale: 10,
    partScale: 0.5,
    sourceAxisConvention: 'unity',
    material: 'fixture.mtl'
  });
  assert.deepStrictEqual(unityMesh.vertices[0].position, [20, -5, 10]);
});

test('rotates rear-facing wheel mounts around their axle', () => {
  const source = {
    vertices: [
      { position: [1, 2, 3], normal: [0, 1, 0], uv: [0, 0] },
      { position: [0, 2, 3], normal: [0, 1, 0], uv: [1, 0] },
      { position: [0, 2, 2], normal: [0, 1, 0], uv: [0, 1] }
    ],
    indices: [0, 1, 2]
  };
  const mesh = transformPartModelMesh(source, { transformChain: [] }, {
    gemScale: 1,
    rearFacing: true,
    sourceAxisConvention: 'unity',
    material: 'fixture.mtl'
  });
  assert.deepStrictEqual(mesh.vertices[0].position, [-3, -1, -2]);
  const uprightEndpoint = transformPartModelMesh(source, { transformChain: [] }, {
    gemScale: 1,
    rearFacing: true,
    rearFacingAxis: 'vertical',
    sourceAxisConvention: 'unity',
    material: 'fixture.mtl'
  });
  assert.deepStrictEqual(uprightEndpoint.vertices[0].position, [-3, 1, 2]);
});

test('mirrors torsion-bar rear-facing mounts laterally without moving length or height', () => {
  const source = {
    vertices: [
      { position: [1, 2, 3], normal: [1, 0, 0], uv: [0, 0] },
      { position: [0, 2, 3], normal: [1, 0, 0], uv: [1, 0] },
      { position: [0, 2, 2], normal: [1, 0, 0], uv: [0, 1] }
    ],
    indices: [0, 1, 2]
  };
  const base = transformPartModelMesh(source, { transformChain: [] }, {
    gemScale: 1,
    rearFacing: false,
    rearFacingAxis: 'lateral',
    sourceAxisConvention: 'unity',
    material: 'fixture.mtl'
  });
  const mirrored = transformPartModelMesh(source, { transformChain: [] }, {
    gemScale: 1,
    rearFacing: true,
    rearFacingAxis: 'lateral',
    sourceAxisConvention: 'unity',
    material: 'fixture.mtl'
  });
  assert.deepStrictEqual(base.vertices[0].position, [3, -1, 2]);
  assert.deepStrictEqual(mirrored.vertices[0].position, [3, 1, 2]);
  assert.strictEqual(mirrored.vertices[0].position[0], base.vertices[0].position[0]);
  assert.strictEqual(mirrored.vertices[0].position[2], base.vertices[0].position[2]);
  assert.strictEqual(mirrored.vertices[0].position[1], -base.vertices[0].position[1]);
  assert.deepStrictEqual(mirrored.vertices[0].normal, [0, 1, 0]);
});

test('keeps rear-facing visible suspension mounts upright when reversed', () => {
  const source = {
    vertices: [
      { position: [1, 2, 3], normal: [0, 1, 0], uv: [0, 0] },
      { position: [0, 2, 3], normal: [0, 1, 0], uv: [1, 0] },
      { position: [0, 2, 2], normal: [0, 1, 0], uv: [0, 1] }
    ],
    indices: [0, 1, 2]
  };
  const mesh = transformPartModelMesh(source, { transformChain: [] }, {
    gemScale: 1,
    rearFacing: true,
    rearFacingAxis: 'vertical',
    sourceAxisConvention: 'unity',
    material: 'fixture.mtl'
  });
  assert.deepStrictEqual(mesh.vertices[0].position, [-3, 1, 2]);
  mesh.vertices[0].normal.forEach((value, axis) =>
    assert.ok(Math.abs(value - [0, 0, 1][axis]) < 1e-12)
  );
});

test('ensures a minimum visible casemate barrel length', () => {
  const adjustment = casemateExposureAdjustment({
    weapons: [{ barrelLengthMm: 1000, caliberMm: 50 }]
  }, {
    casemate: true,
    gunPivotGem: [40, 0, 0]
  }, {
    max: [58, 10, 10]
  }, 20, [20, 0, 0]);
  assert.strictEqual(adjustment.applied, true);
  assert.strictEqual(adjustment.extensionGem, 5);
  assert.strictEqual(adjustment.forwardScale, 1.25);
  assert.strictEqual(adjustment.resultingVisibleGem, 7);
});

test('classifies placed Sprocket accessories by rig ancestry', () => {
  const nodes = [
    { objectVuid: 1, parentVuid: -1, tags: ['turretRing'], componentKeys: [] },
    { objectVuid: 2, parentVuid: 1, tags: [], componentKeys: ['model'] },
    { objectVuid: 3, parentVuid: 2, tags: ['trunnions'], componentKeys: ['trunnions'] },
    { objectVuid: 4, parentVuid: 3, tags: [], componentKeys: ['model'] }
  ];
  const byId = new Map(nodes.map((node) => [node.objectVuid, node]));
  assert.strictEqual(accessoryRigRole(nodes[1], byId), 'turret');
  assert.strictEqual(accessoryRigRole(nodes[3], byId), 'gun');
  assert.deepStrictEqual(accessoryRigBinding(nodes[1], byId, null, null), { role: 'body', rig: null });
  assert.deepStrictEqual(accessoryRigBinding(nodes[3], byId, null, null), { role: 'body', rig: null });
  assert.strictEqual(isExternalAccessoryNode({ componentKeys: ['model'] }), true);
  assert.strictEqual(isExternalAccessoryNode({ componentKeys: ['engine', 'model'] }), false);
  assert.strictEqual(accessoryExportCategory({ componentKeys: ['fuelTank', 'model'] }), 'internal');
  assert.strictEqual(accessoryExportCategory({ componentKeys: ['wheelMount', 'model'] }), 'already_converted_or_unrendered');
  assert.strictEqual(accessoryExportCategory({ componentKeys: ['model'] }), 'external');
});

test('limits native accessory textures to the approved decoration list', () => {
  assert.strictEqual(accessoryUsesNativeDecorationTexture({ name: 'sandbag1' }), true);
  assert.strictEqual(accessoryUsesNativeDecorationTexture({ name: 'Wooden Crate' }), true);
  assert.strictEqual(accessoryUsesNativeDecorationTexture({ guid: '381303cf-dbb9-435f-8ce0-2bf73549deaf' }), true);
  assert.strictEqual(accessoryUsesNativeDecorationTexture({ name: 'smoke launcher german' }), false);
  assert.strictEqual(accessoryUsesNativeDecorationTexture({ name: 'antenna' }), false);
  assert.strictEqual(spareArmorKind({ name: 'spareTracks' }), 'spare_tracks');
  assert.strictEqual(spareArmorKind({ guid: '293e9b84-7aa7-4d9b-9159-5e7a38cc5c89' }), 'spare_wheel');
  assert.strictEqual(spareArmorKind({ name: 'rivetedTrackPanel' }), 'track_panel');
  assert.strictEqual(spareArmorKind({ tags: ['trackPanel'] }), 'track_panel');
  assert.strictEqual(spareArmorKind({ name: 'slopedMidFender' }), 'fender');
  assert.strictEqual(spareArmorKind({ tags: ['fender'] }), 'fender');
});

test('preserves Sprocket spare-track segment counts for generated armor', () => {
  const document = JSON.parse(fs.readFileSync(fixture, 'utf8'));
  document.blueprints.push({
    id: 930,
    type: 'spareBeltSegmentArray',
    blueprint: { v: '0.0', count: 4 }
  });
  document.objects.push({
    guid: '3c589b94-9a52-43a6-9efa-8994fa4c2c3b',
    vuid: 9300,
    pvuid: 0,
    flags: 7,
    trackBeltSegmentArray: 9301,
    blueprintID: 930,
    transform: { mirrorVuid: -1, pos: [0, 0, 0], rot: [0, 0, 0, 0], scale: [1, 1, 1] }
  });
  const ir = convertV2(document, fixture);
  const node = ir.scene.nodes.find((entry) => entry.objectVuid === 9300);
  assert.strictEqual(node.componentData.spareBeltSegmentArray.blueprint.count, 4);
  assert.strictEqual(spareTrackSegmentCount(node), 4);
});

test('uses Sprocket track pitch, not mesh depth, to pack spare-track armor segments', () => {
  assert.strictEqual(spareTrackSegmentPitchM({
    pitchM: 0.17,
    depthM: 0.3
  }, {
    length: 300
  }), 0.17);
  assert.strictEqual(spareTrackSegmentPitchM({
    pitchM: null,
    depthM: 0.145
  }, {
    length: 300
  }), 0.145);
  assert.strictEqual(spareTrackSegmentPitchM(null, {
    length: 250
  }), 0.25);
});

test('derives exact dynamic turret-ring and cannon-breech dimensions', () => {
  const ring = dynamicPartTargetSize({
    dynamicGeometry: { turretRing: { diameterM: 1.6, heightM: 0.03, thicknessM: 0.02 } }
  }, { components: [] }, 25);
  assert.deepStrictEqual(ring.sizeGem, [40, 40, 0.75]);
  const breech = dynamicPartTargetSize({
    dynamicGeometry: { cannonBreech: { breechLengthM: 0.4, caliberM: 0.075 } }
  }, {
    components: [{ type: 'cannonBreech', info: { dimensions: [1.15, 0.5, 1.65] } }]
  }, 25);
  assert.deepStrictEqual(breech.sizeGem.map((value) => Number(value.toFixed(6))), [10, 6.969697, 3.375]);
  const longCasemateBreech = dynamicPartTargetSize({
    dynamicGeometry: { cannonBreech: { breechLengthM: 0.792, caliberM: 0.075 } }
  }, {
    components: [{ type: 'cannonBreech', info: { dimensions: [1.15, 0.5, 1.65] } }]
  }, 25);
  assert.deepStrictEqual(longCasemateBreech.sizeGem.map((value) => Number(value.toFixed(6))), [19.8, 13.8, 6]);
  assert.ok(longCasemateBreech.source.targetDimensionsM.vertical < 0.3);
});

test('normalizes scaled Sprocket fuel-tank barrels to blueprint dimensions', () => {
  const targetDimensionsM = [0.6045, 0.3, 0.3];
  const target = dynamicPartTargetSize({
    transform: { scale: targetDimensionsM },
    dynamicGeometry: { fuelTank: { dimensionsM: targetDimensionsM } }
  }, {
    components: [{
      type: 'fuelTank',
      info: {
        modelFileID: 'model',
        dimensions: targetDimensionsM,
        axis: 0,
        shape: 1
      }
    }]
  }, 20);
  assert.strictEqual(target.kind, 'fuel_tank');
  assert.strictEqual(target.modelFileId, 'model');
  assert.deepStrictEqual(target.sizeGem, [12.09, 6, 6]);

  const sourceSize = [0.62726476, 0.32284637, 0.346902924];
  const source = {
    vertices: [
      { position: [0, 0, 0], normal: [1, 0, 0], uv: [0, 0] },
      { position: [sourceSize[0], 0, 0], normal: [1, 0, 0], uv: [1, 0] },
      { position: [sourceSize[0], sourceSize[1], 0], normal: [1, 0, 0], uv: [1, 1] },
      { position: [0, sourceSize[1], 0], normal: [1, 0, 0], uv: [0, 1] },
      { position: [0, 0, sourceSize[2]], normal: [1, 0, 0], uv: [0, 0] },
      { position: [sourceSize[0], 0, sourceSize[2]], normal: [1, 0, 0], uv: [1, 0] },
      { position: [sourceSize[0], sourceSize[1], sourceSize[2]], normal: [1, 0, 0], uv: [1, 1] },
      { position: [0, sourceSize[1], sourceSize[2]], normal: [1, 0, 0], uv: [0, 1] }
    ],
    indices: [0, 1, 2, 0, 2, 3]
  };
  const node = {
    objectVuid: 77,
    parentVuid: -1,
    transform: {
      positionM: [0, 0, 0],
      rotationRaw: [0, 0, 0, 0],
      scale: targetDimensionsM
    }
  };
  const sourceAxisScale = target.targetDimensionsM.map((value, axis) =>
    value / node.transform.scale[axis] / sourceSize[axis]
  );
  const mesh = transformPlacedPartModelMesh(source, { transformChain: [] }, node, new Map([[77, node]]), {
    gemScale: 20,
    role: 'body',
    rig: {},
    material: 'fuel.mtl',
    sourceAxisScale,
    doubleSided: false
  });
  const bounds = mesh.vertices.reduce((accumulator, vertex) => {
    for (let axis = 0; axis < 3; axis += 1) {
      accumulator.min[axis] = Math.min(accumulator.min[axis], vertex.position[axis]);
      accumulator.max[axis] = Math.max(accumulator.max[axis], vertex.position[axis]);
    }
    return accumulator;
  }, { min: [Infinity, Infinity, Infinity], max: [-Infinity, -Infinity, -Infinity] });
  const size = bounds.max.map((value, axis) => Number((value - bounds.min[axis]).toFixed(6)));
  assert.deepStrictEqual(size, [6, 12.09, 6]);
});

test('places Sprocket accessory meshes through the vehicle scene transform', () => {
  const source = {
    vertices: [
      { position: [1, 2, 3], normal: [0, 1, 0], uv: [0, 0] },
      { position: [0, 2, 3], normal: [0, 1, 0], uv: [1, 0] },
      { position: [0, 2, 2], normal: [0, 1, 0], uv: [0, 1] }
    ],
    indices: [0, 1, 2]
  };
  const node = {
    objectVuid: 5,
    parentVuid: -1,
    transform: {
      positionM: [1, 2, 3],
      rotationRaw: [0, 0, 0, 0],
      scale: [1, 1, 1]
    }
  };
  const mesh = transformPlacedPartModelMesh(source, { transformChain: [] }, node, new Map([[5, node]]), {
    gemScale: 10,
    role: 'body',
    rig: {},
    material: 'fixture.mtl'
  });
  assert.deepStrictEqual(mesh.vertices[0].position, [60, -20, 40]);
  assert.strictEqual(mesh.doubleSided, true);
  assert.strictEqual(mesh.vertices.length, 6);
  assert.strictEqual(mesh.indices.length, 6);
  assert.deepStrictEqual(mesh.vertices[3].normal, mesh.vertices[0].normal.map((value) => -value));
  const mirroredNode = {
    ...node,
    sourceFlags: 6,
    transform: { ...node.transform, mirrorVuid: 6 }
  };
  const mirroredMesh = transformPlacedPartModelMesh(source, {
    transformChain: [],
    flipping: true
  }, mirroredNode, new Map([[5, mirroredNode]]), {
    gemScale: 10,
    role: 'body',
    rig: {},
    material: 'fixture.mtl'
  });
  assert.deepStrictEqual(mirroredMesh.vertices[0].position, [60, 0, 40]);

  const implicitNode = {
    ...node,
    sourceFlags: 2,
    guid: 'paired-part',
    transform: { ...node.transform, mirrorVuid: -1 }
  };
  const implicitSibling = {
    ...node,
    objectVuid: 6,
    sourceFlags: 3,
    guid: 'paired-part',
    transform: { ...node.transform, mirrorVuid: -1 }
  };
  const implicitMesh = transformPlacedPartModelMesh(source, {
    transformChain: [],
    flipping: true
  }, implicitNode, new Map([[5, implicitNode], [6, implicitSibling]]), {
    gemScale: 10,
    role: 'body',
    rig: {},
    material: 'fixture.mtl'
  });
  assert.deepStrictEqual(implicitMesh.vertices[0].position, [60, 0, 40]);
});

test('keeps cannon-attached decoration at the generated barrel muzzle', () => {
  const source = {
    vertices: [
      { position: [0, 0, 0], normal: [0, 0, 1], uv: [0, 0] },
      { position: [0.1, 0, 0], normal: [0, 0, 1], uv: [1, 0] },
      { position: [0, 0.1, 0], normal: [0, 0, 1], uv: [0, 1] }
    ],
    indices: [0, 1, 2]
  };
  const trunnions = {
    objectVuid: 10,
    parentVuid: -1,
    tags: ['trunnions'],
    transform: { positionM: [0, 0, 0], rotationRaw: [0, 0, 0], scale: [1, 1, 1] }
  };
  const cannon = {
    objectVuid: 20,
    parentVuid: 10,
    tags: ['cannon'],
    transform: { positionM: [0, 0, 0], rotationRaw: [0, 0, 0], scale: [0.5, 0.5, 0.5] }
  };
  const muzzleDecoration = {
    objectVuid: 30,
    parentVuid: 20,
    transform: { positionM: [0, 0, 1], rotationRaw: [0, 0, 0], scale: [1, 1, 1] }
  };
  const nodes = new Map([
    [10, trunnions],
    [20, cannon],
    [30, muzzleDecoration]
  ]);
  const mesh = transformPlacedPartModelMesh(
    source,
    { transformChain: [] },
    muzzleDecoration,
    nodes,
    {
      gemScale: 10,
      role: 'gun_1',
      rig: {
        gunPivotGem: [0, 0, 0],
        gunLocalAxes: GUN_LOCAL_AXES,
        weaponObjectVuid: 20,
        trunnionsObjectVuid: 10,
        barrelLengthM: 4
      },
      material: 'fixture.mtl',
      doubleSided: false
    }
  );
  assert.strictEqual(mesh.vertices.length, 3);
  assert.deepStrictEqual(mesh.vertices[0].position.map((value) => Number(value.toFixed(6))), [40, 0, 0]);
  assert.deepStrictEqual(mesh.vertices[0].normal.map((value) => Number(value.toFixed(6))), [1, 0, 0]);
});

test('uses Unity Euler order for decorations on inclined compound surfaces', () => {
  const source = {
    vertices: [
      { position: [0, 0, 1], normal: [0, 0, 1], uv: [0, 0] },
      { position: [1, 0, 1], normal: [0, 0, 1], uv: [1, 0] },
      { position: [0, 1, 1], normal: [0, 0, 1], uv: [0, 1] }
    ],
    indices: [0, 1, 2]
  };
  const node = {
    objectVuid: 55,
    parentVuid: -1,
    transform: { positionM: [0, 0, 0], rotationRaw: [35, 20, 15, 0], scale: [1, 1, 1] }
  };
  const nodes = new Map([[55, node]]);
  const mesh = transformPlacedPartModelMesh(source, { transformChain: [] }, node, nodes, {
    gemScale: 1,
    role: 'body',
    rig: {},
    material: 'fixture.mtl'
  });
  const expected = sprocketToGem(applyWorldTransformUnityEuler([0, 0, 1], 55, nodes), 1);
  mesh.vertices[0].position.forEach((value, axis) => assert.ok(Math.abs(value - expected[axis]) < 1e-12));
});

test('derives automatic wheel positions and track bounds from the Sprocket IR', () => {
  const runningGear = {
    trackSides: [
      { transform: { positionM: [-0.731, 0, 0] } },
      { transform: { positionM: [0.731, 0, 0] } }
    ],
    sprockets: [{ transform: { positionM: [-0.1, 0.45, -2.756] }, diameterM: 0.8, widthM: 0.1316 }],
    idlers: [{ transform: { positionM: [-0.1, 0.45, 2.74] }, diameterM: 0.54, widthM: 0.14 }],
    rollers: [{
      transform: { positionM: [0, 0.732, -1.728] },
      diameterM: 0.2,
      widthM: 0.14,
      array: { count: 4, perGroup: 1, spacingM: 0.94, lengthM: 5.412, xOffsetM: 0.978 }
    }],
    roadwheels: [{
      transform: { positionM: [0, 0.025, -1.715] },
      diameterM: 0.192,
      widthM: 0.2,
      array: { count: 4, perGroup: 2, spacingM: 0.135, lengthM: 5.412, xOffsetM: 0.991 }
    }]
  };
  const ir = {
    mobility: {
      tracks: [{ separationM: 1.462, contactLengthM: 5.412, rollersEnabled: false }],
      trackBelts: [{ widthM: 0.376, heightM: 0.086 }],
      runningGear
    }
  };
  const wheels = automaticWheelInstances(ir);
  const envelope = sprocketTrackEnvelope(ir);
  const suspensionGroups = groupRoadwheelsForSuspension(wheels);
  assert.strictEqual(wheels.length, 20);
  assert.deepStrictEqual(suspensionGroups.left.map((group) => group.length), [2, 2, 2, 2]);
  assert.deepStrictEqual(suspensionGroups.right.map((group) => group.length), [2, 2, 2, 2]);
  for (const groups of Object.values(suspensionGroups)) {
    for (const group of groups) {
      const positions = group.map((wheel) => wheel.sourcePosition);
      const center = [0, 1, 2].map((axis) =>
        positions.reduce((sum, position) => sum + position[axis], 0) / positions.length
      );
      positions.forEach((position) => {
        const relative = position.map((value, axis) => value - center[axis]);
        assert.deepStrictEqual(relative.map((value, axis) => value + center[axis]), position);
      });
    }
  }
  assert.deepStrictEqual(wheels[0].sourcePosition, [-0.831, 0.45, -2.756]);
  assert.ok(Math.abs(envelope.lengthM - 6.166) < 1e-9);
  assert.ok(Math.abs(envelope.heightMin + 0.114) < 1e-9);
  assert.ok(Math.abs(envelope.heightMax - 0.893) < 1e-9);
  const lateral = resolveLateralPlacement(ir, 0.831, 0.02);
  assert.ok(Math.abs(lateral.trackSideDatumM - 0.731) < 1e-9);
  assert.ok(Math.abs(lateral.separationHalfM - 0.731) < 1e-9);
  assert.ok(Math.abs(lateral.wheelTrackCenterM - 0.831) < 1e-9);
  assert.ok(Math.abs(lateral.innerEdgeM - 0.743) < 1e-9);
  assert.ok(Math.abs(lateral.trackCenterM - 0.931) < 1e-9);
  assert.ok(Math.abs(lateral.outwardShiftM - 0.20) < 1e-9);
  assert.ok(Math.abs(lateral.trackOutwardCorrectionM) < 1e-9);
  assert.ok(Math.abs(lateral.visualOutwardClearanceM - 0.20) < 1e-9);
  assert.strictEqual(lateral.exactSourcePlacement, false);
  const torsionIr = JSON.parse(JSON.stringify(ir));
  torsionIr.mobility.runningGear.roadwheels[0].suspensionKind = 'torsion_bar';
  const torsionLateral = resolveLateralPlacement(torsionIr, 0.831, 0.02);
  assert.ok(Math.abs(torsionLateral.visualOutwardClearanceM - 0.20) < 1e-9);
  assert.ok(Math.abs(torsionLateral.outwardShiftM - 0.20) < 1e-9);
  const wideHull = resolveLateralPlacement(ir, 1.4, 0.02);
  assert.ok(Math.abs(wideHull.trackCenterM - 0.931) < 1e-9);
  assert.ok(Math.abs(wideHull.outwardShiftM - 0.20) < 1e-9);
  assert.strictEqual(wideHull.exactSourcePlacement, false);
  assert.strictEqual(wideHull.possibleHullIntersection, true);

  const gemScale = 20;
  const leftSprocket = wheels.find((wheel) => wheel.kind === 'sprocket' && wheel.side === 'left');
  const leftIdler = wheels.find((wheel) => wheel.kind === 'idler' && wheel.side === 'left');
  const leftRoadwheel = wheels.find((wheel) => wheel.kind === 'roadwheel' && wheel.side === 'left');
  const rightRoadwheel = wheels.find((wheel) => wheel.kind === 'roadwheel' && wheel.side === 'right');
  assert.strictEqual(
    Number(runningGearWheelPositionGem(leftSprocket, lateral, gemScale, 0)[1].toFixed(6)),
    Number((-leftSprocket.sourcePosition[0] * gemScale).toFixed(6))
  );
  assert.strictEqual(
    Number(runningGearWheelPositionGem(leftIdler, lateral, gemScale, 0)[1].toFixed(6)),
    Number((-leftIdler.sourcePosition[0] * gemScale).toFixed(6))
  );
  assert.strictEqual(
    Number(runningGearWheelPositionGem(leftRoadwheel, lateral, gemScale, 0)[1].toFixed(6)),
    Number((-(leftRoadwheel.sourcePosition[0] - lateral.outwardShiftM) * gemScale).toFixed(6))
  );
  assert.strictEqual(
    Number(runningGearWheelPositionGem(rightRoadwheel, lateral, gemScale, 0)[1].toFixed(6)),
    Number((-(rightRoadwheel.sourcePosition[0] + lateral.outwardShiftM) * gemScale).toFixed(6))
  );
  assert.strictEqual(mirrorSprocketRunningGearMeshSide('left'), true);
  assert.strictEqual(mirrorSprocketRunningGearMeshSide('right'), false);
  assert.strictEqual(mirrorSprocketRunningGearMeshSide('left', { kind: 'roadwheel', suspensionKind: 'lss' }), false);
  assert.strictEqual(mirrorSprocketRunningGearMeshSide('right', { kind: 'roadwheel', suspensionKind: 'lss' }), true);
  assert.strictEqual(mirrorSprocketRunningGearWheelMeshSide('left', { kind: 'roadwheel', suspensionKind: 'lss' }), false);
  assert.strictEqual(mirrorSprocketRunningGearWheelMeshSide('right', { kind: 'roadwheel', suspensionKind: 'lss' }), true);
  assert.strictEqual(mirrorSprocketRunningGearWheelMeshSide('left', { kind: 'roadwheel', suspensionKind: 'torsion_bar' }), false);
  assert.strictEqual(mirrorSprocketRunningGearWheelMeshSide('right', { kind: 'roadwheel', suspensionKind: 'torsion_bar' }), true);
  assert.strictEqual(mirrorSprocketRunningGearWheelMeshSide('left', { kind: 'roadwheel', suspensionKind: 'vvss', mountRearFacing: true }), false);
  assert.strictEqual(mirrorSprocketRunningGearWheelMeshSide('right', { kind: 'roadwheel', suspensionKind: 'vvss', mountRearFacing: true }), true);
  assert.strictEqual(mirrorSprocketRunningGearWheelMeshSide('left', { kind: 'roadwheel', suspensionKind: 'vvss', mountRearFacing: false }), true);
  assert.strictEqual(mirrorSprocketRunningGearWheelMeshSide('right', { kind: 'roadwheel', suspensionKind: 'vvss', mountRearFacing: false }), false);
  assert.strictEqual(mirrorSprocketRunningGearWheelMeshSide('left', { kind: 'roller', suspensionKind: 'torsion_bar' }), true);
  assert.strictEqual(mirrorSprocketRunningGearWheelMeshSide('right', { kind: 'roller', suspensionKind: 'torsion_bar' }), false);
  assert.strictEqual(mirrorSprocketRunningGearMeshSide('left', { kind: 'roadwheel', suspensionKind: 'torsion_bar' }), true);
  assert.strictEqual(mirrorSprocketRunningGearMeshSide('right', { kind: 'roadwheel', suspensionKind: 'torsion_bar' }), false);
  assert.strictEqual(mirrorSprocketRunningGearMountModelSide(
    'left',
    { kind: 'roadwheel', suspensionKind: 'torsion_bar' },
    { drivenBy: [{ type: 'torsionBar' }] }
  ), false);
  assert.strictEqual(mirrorSprocketRunningGearMountModelSide(
    'right',
    { kind: 'roadwheel', suspensionKind: 'torsion_bar' },
    { drivenBy: [{ type: 'torsionBar' }] }
  ), true);
  assert.strictEqual(mirrorSprocketRunningGearMountModelSide(
    'left',
    { kind: 'roadwheel', suspensionKind: 'torsion_bar' },
    { drivenBy: [{ type: 'axleRod' }] }
  ), true);
  assert.strictEqual(mirrorSprocketRunningGearMountModelSide(
    'right',
    { kind: 'roadwheel', suspensionKind: 'torsion_bar' },
    { drivenBy: [{ type: 'axleRod' }] }
  ), false);
});

test('maps paired VVSS roadwheels as four wheels per suspension bogie', () => {
  const runningGear = {
    trackSides: [
      { transform: { positionM: [-0.7885, 0, 0] } },
      { transform: { positionM: [0.7885, 0, 0] } }
    ],
    sprockets: [],
    idlers: [],
    rollers: [],
    roadwheels: [{
      transform: { positionM: [0, 0.025, -2.14] },
      diameterM: 0.3,
      widthM: 0.07,
      spacingOnAxleM: 0.08,
      perAxle: 2,
      array: { count: 1, perGroup: 2, spacingM: 0.135, lengthM: 6, xOffsetM: 0.36 }
    }]
  };
  const wheels = automaticWheelInstances({
    mobility: {
      tracks: [{ contactLengthM: 6, rollersEnabled: false }],
      runningGear
    }
  });
  const groups = groupRoadwheelsForSuspension(wheels);
  assert.deepStrictEqual(groups.left.map((group) => group.length), [4]);
  assert.deepStrictEqual(groups.right.map((group) => group.length), [4]);
  const left = groups.left[0];
  const numericSort = (leftValue, rightValue) => leftValue - rightValue;
  const longitudinal = [...new Set(left.map((wheel) => Number(wheel.sourcePosition[2].toFixed(6))))].sort(numericSort);
  const lateral = [...new Set(left.map((wheel) => Number(wheel.sourcePosition[0].toFixed(6))))].sort(numericSort);
  assert.deepStrictEqual(longitudinal, [-2.3575, -1.9225]);
  assert.deepStrictEqual(lateral, [-0.8635, -0.7135]);
  assert.ok(Math.abs(roadwheelLongitudinalAxleStepM(runningGear.roadwheels[0]) - 0.435) < 1e-9);
  assert.ok(Math.abs(roadwheelLateralAxleStepM(runningGear.roadwheels[0]) - 0.15) < 1e-9);
  const visualGapM = longitudinal[1] - longitudinal[0] - runningGear.roadwheels[0].diameterM;
  assert.ok(Math.abs(visualGapM - runningGear.roadwheels[0].array.spacingM) < 1e-9);
});

test('uses Sprocket wheel spacing for compact paired generic roadwheel mounts', () => {
  const roadwheel = {
    kind: 'roadwheel',
    objectVuid: 36,
    suspensionKind: 'generic',
    mountPartGuid: 'unlisted-compact-paired-mount-guid',
    mountScale: 0.6,
    mountAssemblyLengthM: 1.18,
    mountRearFacing: true,
    transform: { positionM: [0, -0.0530000031, -1.544] },
    diameterM: 0.192,
    widthM: 0.06,
    perAxle: 1,
    array: {
      spacingMode: 0,
      count: 3,
      syncLengthEnabled: true,
      perGroup: 2,
      spacingM: 0.135,
      groupSpacingM: 0.25,
      lengthM: 3.13,
      xOriginM: -1.565,
      xOffsetM: 0.021,
      yOffsetM: -0.053
    }
  };
  const groupCenters = expandedArrayPositions(roadwheel, 3.13);
  assert.deepStrictEqual(groupCenters.map((value) => Number(value.toFixed(6))), [-0.577, 0, 0.577]);

  const wheels = automaticWheelInstances({
    mobility: {
      tracks: [{ contactLengthM: 3.13, rollersEnabled: false }],
      runningGear: {
        trackSides: [
          { transform: { positionM: [-0.569, 0, 0] } },
          { transform: { positionM: [0.569, 0, 0] } }
        ],
        sprockets: [],
        idlers: [],
        rollers: [],
        roadwheels: [roadwheel]
      }
    }
  });
  const leftRoadwheels = wheels
    .filter((wheel) => wheel.kind === 'roadwheel' && wheel.side === 'left')
    .map((wheel) => Number(wheel.sourcePosition[2].toFixed(6)))
    .sort((left, right) => left - right);
  assert.deepStrictEqual(leftRoadwheels, [-0.931, -0.354, -0.223, 0.223, 0.354, 0.931]);
  assert.ok(Math.abs(roadwheelLongitudinalAxleStepM(roadwheel) - 0.327) < 1e-9);

  const av8bRoadwheel = {
    ...roadwheel,
    objectVuid: 44,
    transform: { positionM: [0, 0.025, -2.48500013] },
    diameterM: 0.192,
    widthM: 0.14,
    perAxle: 2,
    spacingOnAxleM: 0.08,
    array: {
      ...roadwheel.array,
      count: 5,
      lengthM: 6,
      xOriginM: -3,
      xOffsetM: 0.515,
      yOffsetM: 0.025
    }
  };
  const av8bCenters = expandedArrayPositions(av8bRoadwheel, 6);
  assert.deepStrictEqual(av8bCenters.map((value) => Number(value.toFixed(6))), [
    -1.154,
    -0.577,
    -0,
    0.577,
    1.154
  ]);
  const av8bWheels = automaticWheelInstances({
    mobility: {
      tracks: [{ contactLengthM: 6, rollersEnabled: false }],
      runningGear: {
        trackSides: [
          { transform: { positionM: [-0.95, 0, 0] } },
          { transform: { positionM: [0.95, 0, 0] } }
        ],
        sprockets: [],
        idlers: [],
        rollers: [],
        roadwheels: [av8bRoadwheel]
      }
    }
  });
  const av8bLeftLongitudinal = [...new Set(av8bWheels
    .filter((wheel) => wheel.kind === 'roadwheel' && wheel.side === 'left')
    .map((wheel) => Number(wheel.sourcePosition[2].toFixed(6))))].sort((left, right) => left - right);
  assert.deepStrictEqual(av8bLeftLongitudinal, [
    -1.508,
    -0.931,
    -0.8,
    -0.354,
    -0.223,
    0.223,
    0.354,
    0.8,
    0.931,
    1.508
  ]);
});

test('keeps BBK 1A LSS and return rollers inside sprocket-idler limits', () => {
  const ir = {
    mobility: {
      tracks: [{ contactLengthM: 6, rollersEnabled: true }],
      runningGear: {
        trackSides: [
          { transform: { positionM: [-0.587500036, 0, 0] } },
          { transform: { positionM: [0.587500036, 0, 0] } }
        ],
        sprockets: [{
          kind: 'sprocket',
          suspensionKind: 'generic',
          transform: { positionM: [-0.1, 0.395, -2.59400034] },
          diameterM: 0.64,
          widthM: 0.118250005,
          wheelOffsetM: 0.0852500051,
          perAxle: 1
        }],
        idlers: [{
          kind: 'idler',
          suspensionKind: 'generic',
          transform: { positionM: [-0.1, 0.593000054, 1.00000024] },
          diameterM: 0.969999969,
          widthM: 0.049999997,
          spacingOnAxleM: 0.09,
          wheelOffsetM: 0.049999997,
          perAxle: 2
        }],
        rollers: [{
          kind: 'roller',
          suspensionKind: 'generic',
          diameterM: 0.2,
          widthM: 0.049999997,
          spacingOnAxleM: 0.09,
          wheelOffsetM: 0.04,
          perAxle: 2,
          transform: { positionM: [0, 0.68, -1.84] },
          array: {
            spacingMode: 0,
            count: 2,
            syncLengthEnabled: false,
            perGroup: 1,
            spacingM: 1.3,
            groupSpacingM: 0.05,
            lengthM: 6,
            xOriginM: -3,
            xOffsetM: 1.16,
            yOffsetM: 0.68,
            zOffsetM: 0,
            angleDeg: 7.24926758
          }
        }],
        roadwheels: [{
          kind: 'roadwheel',
          suspensionKind: 'lss',
          mountScale: 0.64,
          mountAssemblyLengthM: 1.18,
          mountRearFacing: true,
          diameterM: 0.2048,
          widthM: 0.049999997,
          spacingOnAxleM: 0.09,
          wheelOffsetM: 0.03,
          perAxle: 2,
          transform: { positionM: [0, 0.025, -2.141] },
          array: {
            spacingMode: 0,
            count: 3,
            syncLengthEnabled: false,
            perGroup: 2,
            spacingM: 0.135,
            groupSpacingM: 0.25,
            lengthM: 6,
            xOriginM: -3,
            xOffsetM: 0.859,
            yOffsetM: 0.025,
            zOffsetM: 0,
            angleDeg: 0
          }
        }]
      }
    }
  };
  const wheels = automaticWheelInstances(ir);
  const leftRollerCenters = wheels
    .filter((wheel) => wheel.kind === 'roller' && wheel.side === 'left')
    .map((wheel) => Number(wheel.sourcePosition[2].toFixed(6)));
  const leftIdlers = wheels
    .filter((wheel) => wheel.kind === 'idler' && wheel.side === 'left')
    .map((wheel) => Number(wheel.sourcePosition[0].toFixed(6)))
    .sort((a, b) => a - b);
  assert.deepStrictEqual(leftIdlers, [-0.8075, -0.6675]);
  assert.deepStrictEqual(leftRollerCenters, [-1.84, -1.84, -0.54, -0.54]);
  const validation = validateRunningGearBoundary(wheels, groupRoadwheelsForSuspension(wheels));
  assert.strictEqual(validation.ok, true);
});

test('keeps short-span LSS arrays advancing from the authored Sprocket station', () => {
  const ir = {
    mobility: {
      tracks: [{ contactLengthM: 2.149, rollersEnabled: true }],
      runningGear: {
        trackSides: [
          { transform: { positionM: [-0.692000031, 0, 0] } },
          { transform: { positionM: [0.692000031, 0, 0] } }
        ],
        sprockets: [{
          kind: 'sprocket',
          suspensionKind: 'generic',
          transform: { positionM: [-0.1, 0.451000035, -0.262500048] },
          diameterM: 0.39,
          widthM: 0.144336015,
          wheelOffsetM: 0.0496,
          perAxle: 1
        }],
        idlers: [{
          kind: 'idler',
          suspensionKind: 'generic',
          transform: { positionM: [-0.1, 0.257, 2.5445] },
          diameterM: 0.39,
          widthM: 0.14,
          wheelOffsetM: 0.08,
          perAxle: 1
        }],
        rollers: [{
          kind: 'roller',
          suspensionKind: 'generic',
          diameterM: 0.2,
          widthM: 0.11,
          spacingOnAxleM: 0.08,
          wheelOffsetM: 0.07,
          perAxle: 1,
          transform: { positionM: [0, 0.534000039, 0.181000009] },
          array: {
            spacingMode: 0,
            count: 2,
            syncLengthEnabled: false,
            perGroup: 1,
            spacingM: 1.3,
            groupSpacingM: 0.05,
            lengthM: 2.149,
            xOriginM: -1.074,
            xOffsetM: 1.255,
            yOffsetM: 0.534,
            zOffsetM: 0,
            angleDeg: -3.8
          }
        }],
        roadwheels: [{
          kind: 'roadwheel',
          suspensionKind: 'lss',
          mountScale: 0.69,
          mountAssemblyLengthM: 1.18,
          mountRearFacing: false,
          diameterM: 0.191999987,
          widthM: 0.06,
          spacingOnAxleM: 0.04,
          wheelOffsetM: 0.049999997,
          perAxle: 2,
          transform: { positionM: [0, 0.025, 0.316] },
          array: {
            spacingMode: 0,
            count: 2,
            syncLengthEnabled: false,
            perGroup: 2,
            interleaveOverlapFraction: 0.5,
            spacingM: 0.135,
            groupSpacingM: 0.25,
            lengthM: 2.149,
            xOriginM: -1.074,
            xOffsetM: 1.39,
            yOffsetM: 0.025,
            zOffsetM: 0,
            angleDeg: 0
          }
        }]
      }
    }
  };
  const wheels = automaticWheelInstances(ir);
  const left = wheels.filter((wheel) => wheel.side === 'left');
  const rollerCenters = [...new Set(left
    .filter((wheel) => wheel.kind === 'roller')
    .map((wheel) => Number(wheel.sourcePosition[2].toFixed(6))))].sort((a, b) => a - b);
  const roadwheelCenters = [...new Set(left
    .filter((wheel) => wheel.kind === 'roadwheel')
    .map((wheel) => Number(wheel.sourcePosition[2].toFixed(6))))].sort((a, b) => a - b);
  assert.deepStrictEqual(rollerCenters, [0.181, 1.481]);
  const rollerHeights = [...new Set(left
    .filter((wheel) => wheel.kind === 'roller')
    .map((wheel) => Number(wheel.sourcePosition[1].toFixed(6))))].sort((a, b) => a - b);
  assert.deepStrictEqual(rollerHeights, [0.447654, 0.534]);
  assert.ok(left
    .filter((wheel) => wheel.kind === 'roller')
    .every((wheel) => Math.abs(wheel.sourcePosition[1] - wheel.mountAnchorPosition[1]) < 1e-9));
  assert.ok(left
    .filter((wheel) => wheel.kind === 'sprocket' || wheel.kind === 'idler')
    .every((wheel) => Math.abs(wheel.sourcePosition[2] - wheel.mountAnchorPosition[2]) < 1e-9));
  assert.deepStrictEqual(roadwheelCenters, [
    0.316,
    0.58965,
    0.85834,
    1.13199,
    1.45899,
    1.73264,
    2.00133,
    2.27498
  ]);
  const adjacentRoadwheelGaps = roadwheelCenters
    .slice(1)
    .map((center, index) => Number((center - roadwheelCenters[index]).toFixed(6)));
  assert.ok(adjacentRoadwheelGaps.every((gap) => gap >= 0.191999));
  const validation = validateRunningGearBoundary(wheels, groupRoadwheelsForSuspension(wheels));
  assert.strictEqual(validation.ok, true);
});

test('fits synced LSS units between sprocket and idler using full wheel extents', () => {
  const ir = {
    mobility: {
      tracks: [{ contactLengthM: 3.326, rollersEnabled: true }],
      runningGear: {
        trackSides: [
          { transform: { positionM: [-0.5375, 0, 0] } },
          { transform: { positionM: [0.5375, 0, 0] } }
        ],
        sprockets: [{
          kind: 'sprocket',
          suspensionKind: 'generic',
          transform: { positionM: [-0.1, 0.451000035, -0.499000072] },
          diameterM: 0.299999982,
          widthM: 0.144336015,
          wheelOffsetM: 0.0496,
          perAxle: 1
        }],
        idlers: [{
          kind: 'idler',
          suspensionKind: 'generic',
          transform: { positionM: [-0.1, 0.257, 2.76100016] },
          diameterM: 0.41,
          widthM: 0.14,
          wheelOffsetM: 0.08,
          perAxle: 1
        }],
        rollers: [],
        roadwheels: [{
          kind: 'roadwheel',
          suspensionKind: 'lss',
          mountScale: 0.659999967,
          mountAssemblyLengthM: 1.18,
          mountRearFacing: true,
          diameterM: 0.16,
          widthM: 0.06,
          spacingOnAxleM: 0.04,
          wheelOffsetM: 0.08,
          perAxle: 2,
          transform: { positionM: [0, 0.025, -1.057] },
          array: {
            spacingMode: 0,
            count: 3,
            syncLengthEnabled: true,
            perGroup: 2,
            interleaveOverlapFraction: 0.5,
            spacingM: 0.135,
            groupSpacingM: 0.25,
            lengthM: 3.326,
            xOriginM: -1.663,
            xOffsetM: 0.606,
            yOffsetM: 0.025,
            zOffsetM: 0,
            angleDeg: 0
          }
        }]
      }
    }
  };
  const wheels = automaticWheelInstances(ir);
  const left = wheels.filter((wheel) => wheel.side === 'left' && wheel.kind === 'roadwheel');
  const unitCenters = [...new Set(left
    .map((wheel) => Number(wheel.array.sourcePlacement.unitCenterM.toFixed(6))))].sort((a, b) => a - b);
  assert.deepStrictEqual(unitCenters, [-0.178744, 1.1585, 2.495744]);
  const validation = validateRunningGearBoundary(wheels, groupRoadwheelsForSuspension(wheels));
  assert.strictEqual(validation.ok, true);
});

test('centres Sprocket track link meshes on the belt centreline', () => {
  const source = {
    vertices: [
      { position: [0, 0, 0], normal: [0, 1, 0], uv: [0, 0] },
      { position: [1, 0, 0], normal: [0, 1, 0], uv: [1, 0] },
      { position: [0, 0.1, 0.08], normal: [0, 1, 0], uv: [0, 1] }
    ],
    indices: [0, 1, 2]
  };
  const tracks = trackMeshesFromObj(
    source,
    { widthM: 0.4, heightM: 0.08, depthM: 0.16, pitchM: 0.2 },
    { width: 1000, thickness: 100, length: 160 },
    [
      { center: [0, 0], radius: 0.3 },
      { center: [1, 0], radius: 0.3 }
    ],
    10,
    's2g_vehicle.mtl'
  );
  const before = tracks.widthCentering.boundsBefore;
  const after = tracks.widthCentering.boundsAfter;
  assert.ok(Math.abs((before.min[1] + before.max[1]) / 2) > 0.1);
  assert.ok(Math.abs((after.min[1] + after.max[1]) / 2) < 1e-9);
  assert.ok(Math.abs(after.size[1] - 4) < 1e-9);
});

test('records running-gear layout diagnostics from generated wheel instances', () => {
  const wheels = automaticWheelInstances({
    mobility: {
      tracks: [{ contactLengthM: 3, rollersEnabled: false }],
      runningGear: {
        trackSides: [
          { transform: { positionM: [-0.5, 0, 0] } },
          { transform: { positionM: [0.5, 0, 0] } }
        ],
        sprockets: [],
        idlers: [],
        rollers: [],
        roadwheels: [{
          kind: 'roadwheel',
          suspensionKind: 'torsion_bar',
          transform: { positionM: [0, 0.1, -1] },
          diameterM: 0.4,
          widthM: 0.1,
          perAxle: 1,
          array: {
            spacingMode: 2,
            count: 2,
            perGroup: 2,
            spacingM: 0.2,
            groupSpacingM: 0.3,
            lengthM: 3,
            xOriginM: -1.5,
            xOffsetM: 0
          }
        }]
      }
    }
  });
  const layout = runningGearLayout(wheels);
  const validation = validateRunningGearLayout(layout, { perimeterM: 4, appliedPitchM: 0.1, pathPointCount: 16 });
  assert.strictEqual(layout.sides.left.roadwheelCount, 2);
  assert.strictEqual(layout.sides.left.wheelArrays[0].suspensionKind, 'torsion_bar');
  assert.strictEqual(validation.ok, true);
  assert.deepStrictEqual(validation.errors, []);
});

test('validates roadwheel full extents against sprocket-idler longitudinal limits', () => {
  const instances = [
    { kind: 'sprocket', side: 'left', index: 0, sourcePosition: [0, 0.5, 0], diameterM: 1 },
    { kind: 'idler', side: 'left', index: 1, sourcePosition: [0, 0.5, 4], diameterM: 1 },
    {
      kind: 'roadwheel',
      side: 'left',
      index: 0,
      groupIndex: 0,
      axleIndex: 0,
      wheelIndex: 0,
      suspensionKind: 'torsion_bar',
      sourcePosition: [0, 0.1, 4.4],
      diameterM: 0.4,
      array: {
        count: 1,
        spacingMode: 0,
        spacingM: 0,
        perGroup: 1,
        sourcePerGroup: 1,
        groupSpacingM: 0,
        xOriginM: 0,
        xOffsetM: 0,
        yOffsetM: 0,
        zOffsetM: 0,
        angleDeg: 0
      }
    }
  ];
  const validation = validateRunningGearBoundary(instances);
  assert.strictEqual(validation.ok, false);
  assert.strictEqual(validation.sides.left.runningGearMinX, -0.5);
  assert.strictEqual(validation.sides.left.runningGearMaxX, 4.5);
  assert.strictEqual(validation.sides.left.elements[0].centerX, 4.4);
  assert.strictEqual(validation.sides.left.elements[0].maxX, 4.6000000000000005);
  assert.ok(validation.sides.left.elements[0].exceedsRearLimitM > 0.09);
  assert.strictEqual(instances[2].sourcePosition[2], 4.4);
});

test('validates complete suspension-unit extents without clamping generated wheels', () => {
  const instances = [
    { kind: 'sprocket', side: 'left', index: 0, sourcePosition: [0, 0.5, 0], diameterM: 1 },
    { kind: 'idler', side: 'left', index: 1, sourcePosition: [0, 0.5, 4], diameterM: 1 },
    {
      kind: 'roadwheel',
      side: 'left',
      index: 0,
      groupIndex: 0,
      axleIndex: 0,
      wheelIndex: 0,
      suspensionKind: 'hvss',
      sourcePosition: [0, 0.1, 4.2],
      diameterM: 0.4,
      perAxle: 1,
      array: { count: 1, spacingMode: 0, spacingM: 0, perGroup: 2, sourcePerGroup: 2 }
    },
    {
      kind: 'roadwheel',
      side: 'left',
      index: 1,
      groupIndex: 0,
      axleIndex: 1,
      wheelIndex: 0,
      suspensionKind: 'hvss',
      sourcePosition: [0, 0.1, 4.45],
      diameterM: 0.4,
      perAxle: 1,
      array: { count: 1, spacingMode: 0, spacingM: 0, perGroup: 2, sourcePerGroup: 2 }
    }
  ];
  const groups = groupRoadwheelsForSuspension(instances);
  const validation = validateRunningGearBoundary(instances, groups);
  assert.strictEqual(validation.ok, false);
  assert.strictEqual(validation.sides.left.suspensionUnits.length, 1);
  assert.strictEqual(validation.sides.left.suspensionUnits[0].elementType, 'HVSS_SUSPENSION_UNIT');
  assert.ok(validation.sides.left.suspensionUnits[0].exceedsRearLimitM > 0.14);
  const message = runningGearBoundaryErrorMessage(validation);
  assert.ok(message.includes('Invalid Sprocket running-gear geometry'));
  assert.ok(message.includes('ROAD_WHEEL_1'));
  assert.ok(message.includes('HVSS_SUSPENSION_UNIT_0'));
  assert.strictEqual(instances[3].sourcePosition[2], 4.45);
});

test('writes generated cannon faces with GEM clockwise exterior winding', () => {
  const mesh = {
    vertices: [
      { position: [0, 0, 0], normal: [0, 0, 1] },
      { position: [1, 0, 0], normal: [0, 0, 1] },
      { position: [0, 1, 0], normal: [0, 0, 1] }
    ],
    indices: [0, 1, 2]
  };
  assert.strictEqual(ensureGemClockwiseWinding(mesh), 1);
  assert.deepStrictEqual(mesh.indices, [0, 2, 1]);
});

test('maps Sprocket suspension settings to bounded GoH prismatic motion', () => {
  const profile = sprocketSuspensionProfile({
    mobility: {
      suspension: {
        sourceVersion: '0.6',
        targetAngleDeg: -5,
        upTravelLimitRaw: 1000,
        damperRaw: 10000,
        armLengthRaw: 50
      }
    }
  });
  const expectedTravel = 0.05 * Math.cos(5 * Math.PI / 180);
  assert.strictEqual(profile.source, 'Sprocket suspension component');
  assert.strictEqual(profile.sourceVersion, '0.6');
  assert.ok(Math.abs(profile.limitsM[0] + expectedTravel) < 1e-12);
  assert.ok(Math.abs(profile.limitsM[1] - expectedTravel) < 1e-12);
  assert.strictEqual(profile.responseSpeed, 0.15);
  assert.strictEqual(profile.upTravelLimitRaw, 1000);
});

test('skins only lower track links to the nearest Sprocket suspension group', () => {
  const wheel = (x) => ({ sourcePosition: [0, 0.3, x], diameterM: 0.6 });
  const groups = trackSkinGroups([
    [wheel(-1.2), wheel(-0.8)],
    [wheel(0.8), wheel(1.2)]
  ]);
  const lower = trackSkinInfluence([-1, -0.02], groups, 0.1);
  const upper = trackSkinInfluence([-1, 0.7], groups, 0.1);
  const blend = trackSkinInfluence([-1.2 - 0.3 * 0.35 - 0.045, -0.02], groups, 0.1);
  assert.deepStrictEqual(lower.boneIndices, [2, 0, 0, 0]);
  assert.deepStrictEqual(upper.boneIndices, [1, 0, 0, 0]);
  assert.strictEqual(blend.boneIndices[0], 2);
  assert.strictEqual(blend.boneIndices[1], 1);
  assert.ok(blend.skinWeight > 0 && blend.skinWeight < 1);
});

test('scales generic Sprocket axle rods to the authored roadwheel dimensions', () => {
  const dynamic = wheelMountSourceAxisScale({
    drivenBy: [{ type: 'axleRod', info: { modelLength: 1000, modelRadius: 100 } }]
  }, {
    size: [1, 0.2, 0.2]
  }, {
    mountScale: 0.6,
    widthM: 0.2,
    diameterM: 0.192
  });
  const finalSize = [1, 0.2, 0.2].map((size, axis) => size * dynamic.scale[axis] * 0.6);
  assert.strictEqual(dynamic.role, 'scaled_axle_rod');
  assert.ok(Math.abs(finalSize[0] - 0.2) < 1e-12);
  assert.ok(Math.abs(finalSize[1] - 0.03456) < 1e-12);
  assert.ok(Math.abs(finalSize[2] - 0.03456) < 1e-12);
});

test('scales torsion-bar suspension models from Sprocket torsion-bar dimensions', () => {
  const dynamic = wheelMountSourceAxisScale({
    drivenBy: [{ type: 'torsionBar', info: { modelLength: 1000, modelDiameter: 100 } }]
  }, {
    size: [1, 0.1, 0.1]
  }, {
    mountScale: 0.6,
    widthM: 0.09,
    diameterM: 0.38
  }, {
    torsionBarLengthM: 0.234,
    torsionBarDiameterM: 0.02
  });
  const finalSize = [1, 0.1, 0.1].map((size, axis) => size * dynamic.scale[axis] * 0.6);
  assert.strictEqual(dynamic.role, 'scaled_torsion_bar');
  assert.ok(Math.abs(finalSize[0] - 0.234) < 1e-12);
  assert.ok(Math.abs(finalSize[1] - 0.02) < 1e-12);
  assert.ok(Math.abs(finalSize[2] - 0.02) < 1e-12);
});

test('limits torsion-bar visuals to one wheel side without changing longitudinal placement', () => {
  const dynamic = wheelMountSourceAxisScale({
    drivenBy: [{ type: 'torsionBar', info: { modelLength: 1000, modelDiameter: 100 } }]
  }, {
    size: [1, 0.1, 0.1]
  }, {
    mountScale: 0.6,
    widthM: 0.14,
    diameterM: 0.55,
    sourcePosition: [-0.7395, 0.104, -1.098]
  }, {
    torsionBarLengthM: 1.274,
    torsionBarDiameterM: 0.06
  });
  const finalSize = [1, 0.1, 0.1].map((size, axis) => size * dynamic.scale[axis] * 0.6);
  assert.strictEqual(dynamic.role, 'scaled_torsion_bar_single_side');
  assert.ok(Math.abs(dynamic.targetLengthM - 0.6695) < 1e-12);
  assert.ok(Math.abs(finalSize[0] - 0.6695) < 1e-12);
  assert.ok(Math.abs(finalSize[1] - 0.06) < 1e-12);
  assert.ok(Math.abs(finalSize[2] - 0.06) < 1e-12);
});

test('uses lateral rear-facing axis for torsion-bar mounts without changing LSS axes', () => {
  assert.strictEqual(wheelMountRearFacingAxis({
    drivenBy: [{ type: 'torsionBar', info: {} }]
  }, { suspensionKind: 'torsion_bar' }), 'lateral');
  assert.strictEqual(wheelMountRearFacingAxis({
    drivenBy: [{ type: 'axleRod', info: {} }]
  }, { suspensionKind: 'torsion_bar' }), 'lateral');
  assert.strictEqual(wheelMountRearFacingAxis({
    drivenBy: [{ type: 'suspensionArm', info: {} }]
  }, { suspensionKind: 'torsion_bar' }), 'lateral');
  assert.strictEqual(wheelMountRearFacingAxis({
    drivenBy: [{ type: 'wheelMount', info: {} }]
  }, { suspensionKind: 'torsion_bar' }), 'lateral');
  assert.strictEqual(wheelMountRearFacingAxis({
    drivenBy: [{ type: 'suspensionArm', info: {} }]
  }, { suspensionKind: 'lss' }), 'axle');
  assert.strictEqual(wheelMountRearFacingAxis({
    drivenBy: [{ type: 'wheelMount', info: {} }]
  }, { suspensionKind: 'lss' }), 'vertical');
  assert.strictEqual(wheelMountRearFacingAxis({
    drivenBy: [{ type: 'suspensionArm', info: {} }]
  }, { kind: 'roadwheel', suspensionKind: 'vvss', mountRearFacing: true }), 'vertical');
  assert.strictEqual(wheelMountRearFacingAxis({
    drivenBy: [{ type: 'suspensionArm', info: {} }]
  }, { kind: 'roadwheel', suspensionKind: 'vvss', mountRearFacing: false }), 'axle');
});

test('applies explicit rear-facing policy by running-gear family', () => {
  assert.strictEqual(effectiveWheelMountRearFacing({
    kind: 'roller',
    mountRearFacing: true
  }), false);
  assert.strictEqual(effectiveWheelMountRearFacing({
    kind: 'roadwheel',
    suspensionKind: 'lss',
    mountRearFacing: true
  }), false);
  assert.strictEqual(effectiveWheelMountRearFacing({
    kind: 'roadwheel',
    suspensionKind: 'vvss',
    mountRearFacing: false
  }), false);
  assert.strictEqual(effectiveWheelMountRearFacing({
    kind: 'roadwheel',
    suspensionKind: 'vvss',
    mountRearFacing: true
  }), true);
  assert.strictEqual(effectiveWheelMountRearFacing({
    kind: 'roadwheel',
    suspensionKind: 'hvss',
    mountRearFacing: true
  }), false);
  assert.strictEqual(effectiveWheelMountRearFacing({
    kind: 'roadwheel',
    suspensionKind: 'torsion_bar',
    mountRearFacing: true
  }), true);
  assert.strictEqual(effectiveWheelMountRearFacing({
    kind: 'roadwheel',
    suspensionKind: 'torsion_bar',
    mountRearFacing: false
  }), false);
});

test('ignores return-roller rearFacing for both mesh transform and wheel stations', () => {
  const source = {
    vertices: [
      { position: [1, 2, 3], normal: [0, 1, 0], uv: [0, 0] },
      { position: [0, 2, 3], normal: [0, 1, 0], uv: [1, 0] },
      { position: [0, 2, 2], normal: [0, 1, 0], uv: [0, 1] }
    ],
    indices: [0, 1, 2]
  };
  const base = transformPartModelMesh(source, { transformChain: [] }, {
    gemScale: 1,
    rearFacing: false,
    rearFacingAxis: 'vertical',
    sourceAxisConvention: 'unity',
    material: 'fixture.mtl'
  });
  const roller = { kind: 'roller', mountRearFacing: true };
  const ignored = transformPartModelMesh(source, { transformChain: [] }, {
    gemScale: 1,
    rearFacing: effectiveWheelMountRearFacing(roller),
    rearFacingAxis: 'vertical',
    sourceAxisConvention: 'unity',
    material: 'fixture.mtl'
  });
  assert.deepStrictEqual(ignored.vertices[0].position, base.vertices[0].position);

  const rollerIr = (mountRearFacing) => ({
    mobility: {
      tracks: [{ contactLengthM: 3, rollersEnabled: true }],
      runningGear: {
        trackSides: [
          { transform: { positionM: [-0.5, 0, 0] } },
          { transform: { positionM: [0.5, 0, 0] } }
        ],
        sprockets: [],
        idlers: [],
        roadwheels: [],
        rollers: [{
          kind: 'roller',
          suspensionKind: 'generic',
          mountRearFacing,
          transform: { positionM: [0, 0.45, -1] },
          diameterM: 0.2,
          widthM: 0.08,
          spacingOnAxleM: 0.04,
          wheelOffsetM: 0.02,
          perAxle: 1,
          array: {
            spacingMode: 0,
            count: 3,
            perGroup: 1,
            spacingM: 0.6,
            groupSpacingM: 0,
            lengthM: 3,
            xOriginM: -1.5,
            xOffsetM: 0.5,
            yOffsetM: 0.45,
            zOffsetM: 0,
            angleDeg: -5
          }
        }]
      }
    }
  });
  const signature = (wheels) => wheels
    .filter((wheel) => wheel.kind === 'roller')
    .map((wheel) => ({
      side: wheel.side,
      index: wheel.index,
      sourcePosition: wheel.sourcePosition.map((value) => Number(value.toFixed(9))),
      mountAnchorPosition: wheel.mountAnchorPosition.map((value) => Number(value.toFixed(9)))
    }));
  assert.deepStrictEqual(
    signature(automaticWheelInstances(rollerIr(true))),
    signature(automaticWheelInstances(rollerIr(false)))
  );
});

test('keeps torsion-bar wheel stations fixed when mount rearFacing changes', () => {
  const torsionIr = (mountRearFacing) => ({
    mobility: {
      tracks: [{ contactLengthM: 3, rollersEnabled: false }],
      runningGear: {
        trackSides: [
          { transform: { positionM: [-0.6, 0, 0] } },
          { transform: { positionM: [0.6, 0, 0] } }
        ],
        sprockets: [],
        idlers: [],
        rollers: [],
        roadwheels: [{
          kind: 'roadwheel',
          suspensionKind: 'torsion_bar',
          mountRearFacing,
          transform: { positionM: [0, 0.1, -1] },
          diameterM: 0.4,
          widthM: 0.1,
          spacingOnAxleM: 0.04,
          wheelOffsetM: 0.02,
          perAxle: 1,
          array: {
            spacingMode: 0,
            count: 3,
            syncLengthEnabled: false,
            perGroup: 1,
            spacingM: 0.45,
            groupSpacingM: 0,
            lengthM: 3,
            xOriginM: -1.5,
            xOffsetM: 0.35,
            yOffsetM: 0.1,
            zOffsetM: 0,
            angleDeg: 4
          }
        }]
      }
    }
  });
  const placementSignature = (wheels) => wheels
    .filter((wheel) => wheel.kind === 'roadwheel')
    .sort((left, right) =>
      left.side.localeCompare(right.side) ||
      Number(left.index || 0) - Number(right.index || 0)
    )
    .map((wheel) => ({
      side: wheel.side,
      index: wheel.index,
      groupIndex: wheel.groupIndex,
      axleIndex: wheel.axleIndex,
      wheelIndex: wheel.wheelIndex,
      sourcePosition: wheel.sourcePosition.map((value) => Number(value.toFixed(9))),
      mountAnchorPosition: wheel.mountAnchorPosition.map((value) => Number(value.toFixed(9)))
    }));
  const disabled = automaticWheelInstances(torsionIr(false));
  const enabled = automaticWheelInstances(torsionIr(true));
  assert.deepStrictEqual(placementSignature(enabled), placementSignature(disabled));
  const enabledLeft = enabled.filter((wheel) => wheel.side === 'left' && wheel.kind === 'roadwheel');
  const enabledRight = enabled.filter((wheel) => wheel.side === 'right' && wheel.kind === 'roadwheel');
  assert.strictEqual(enabledLeft.length, enabledRight.length);
  enabledLeft.forEach((leftWheel, index) => {
    const rightWheel = enabledRight[index];
    assert.ok(Math.abs(leftWheel.sourcePosition[0] + rightWheel.sourcePosition[0]) < 1e-12);
    assert.ok(Math.abs(leftWheel.sourcePosition[1] - rightWheel.sourcePosition[1]) < 1e-12);
    assert.ok(Math.abs(leftWheel.sourcePosition[2] - rightWheel.sourcePosition[2]) < 1e-12);
    assert.ok(Math.abs(leftWheel.mountAnchorPosition[0] + rightWheel.mountAnchorPosition[0]) < 1e-12);
    assert.ok(Math.abs(leftWheel.mountAnchorPosition[1] - rightWheel.mountAnchorPosition[1]) < 1e-12);
    assert.ok(Math.abs(leftWheel.mountAnchorPosition[2] - rightWheel.mountAnchorPosition[2]) < 1e-12);
  });
});

test('scales suspension-arm visuals from Sprocket arm length around the axle pivot', () => {
  const dynamic = wheelMountSourceAxisScale({
    drivenBy: [{
      type: 'suspensionArm',
      info: { modelArmLength: 656, axleOffset: 187, forwardFacing: true }
    }]
  }, {
    size: [0.2, 0.2, 0.86011978]
  }, {
    mountScale: 0.6
  }, {
    armLengthRaw: 50
  });
  assert.strictEqual(dynamic.role, 'scaled_suspension_arm');
  assert.deepStrictEqual(dynamic.sourceScalePivot, [0, 0, 0]);
  assert.ok(Math.abs(0.656 * dynamic.scale[2] * 0.6 - 0.05) < 1e-12);
  assert.strictEqual(dynamic.sourceModelArmLengthRaw, 656);
  assert.strictEqual(dynamic.sourceAxleOffsetRaw, 187);
  assert.strictEqual(dynamic.sourceForwardFacing, true);

  const source = {
    vertices: [
      { position: [0, 0, 0], normal: [0, 1, 0], uv: [0, 0] },
      { position: [0, 0, 0.656], normal: [0, 1, 0], uv: [1, 0] },
      { position: [0, 0.1, 0], normal: [0, 1, 0], uv: [0, 1] }
    ],
    indices: [0, 1, 2]
  };
  const mesh = transformPartModelMesh(source, { transformChain: [] }, {
    gemScale: 20,
    partScale: 0.6,
    rearFacing: true,
    rearFacingAxis: 'axle',
    sourceBounds: { min: [0, 0, 0], max: [0, 0.1, 0.656], size: [0, 0.1, 0.656] },
    sourceAxisScale: dynamic.scale,
    sourceScalePivot: dynamic.sourceScalePivot,
    sourceAxisConvention: 'unity',
    material: 'fixture.mtl'
  });
  assert.deepStrictEqual(mesh.vertices[0].position.map((value) => Number(value.toFixed(6))), [0, 0, 0]);
  assert.deepStrictEqual(mesh.vertices[1].position.map((value) => Number(value.toFixed(6))), [-1, 0, 0]);
});

test('keeps locked Sprocket suspension-arm visuals at authored scale', () => {
  const dynamic = wheelMountSourceAxisScale({
    drivenBy: [{
      type: 'suspensionArm',
      info: { modelArmLength: 291, axleOffset: 0, forwardFacing: true, lockArmScale: true }
    }]
  }, {
    size: [0.2, 0.2, 0.436]
  }, {
    mountScale: 0.69
  }, {
    armLengthRaw: 50
  });
  assert.strictEqual(dynamic.role, 'locked_suspension_arm');
  assert.deepStrictEqual(dynamic.scale, [1, 1, 1]);
  assert.strictEqual(dynamic.sourceScalePivot, null);
  assert.strictEqual(dynamic.sourceModelArmLengthRaw, 291);
  assert.strictEqual(dynamic.sourceAxleOffsetRaw, 0);
  assert.strictEqual(dynamic.sourceForwardFacing, true);
});

test('lifts paired roadwheel suspension visuals above paired roadwheels without moving axle rods', () => {
  const wheel = {
    kind: 'roadwheel',
    suspensionKind: 'generic',
    mountScale: 0.67,
    diameterM: 0.3
  };
  const mount = roadwheelSuspensionVisualOffsetGem({
    drivenBy: [{ type: 'wheelMount', info: { maxWheelRadius: 0.35 } }]
  }, wheel, 20);
  const arm = roadwheelSuspensionVisualOffsetGem({
    drivenBy: [{ type: 'suspensionArm', info: {} }]
  }, wheel, 20, 0.35);
  const axle = roadwheelSuspensionVisualOffsetGem({
    drivenBy: [{ type: 'axleRod', info: { modelLength: 1000 } }]
  }, wheel, 20);
  assert.ok(Math.abs(mount.offset - 4.69) < 1e-12);
  assert.ok(Math.abs(arm.offset - 4.69) < 1e-12);
  assert.strictEqual(axle.offset, 0);
});

test('keeps rear-facing VVSS suspension arms lifted to the roadwheel center without changing non-rear VVSS', () => {
  const model = {
    drivenBy: [{ type: 'suspensionArm', info: {} }]
  };
  const mount = {
    drivenBy: [{ type: 'wheelMount', info: { maxWheelRadius: 0.35 } }]
  };
  const nonRear = {
    kind: 'roadwheel',
    suspensionKind: 'vvss',
    mountRearFacing: false,
    mountScale: 0.67,
    diameterM: 0.3
  };
  const rear = {
    ...nonRear,
    mountRearFacing: true
  };
  assert.ok(Math.abs(roadwheelSuspensionVisualOffsetGem(model, nonRear, 20, 0.35).offset - 4.69) < 1e-12);
  assert.ok(Math.abs(roadwheelSuspensionVisualOffsetGem(model, rear, 20, 0.35).offset - 4.69) < 1e-12);
  assert.ok(Math.abs(roadwheelSuspensionVisualOffsetGem(mount, rear, 20).offset - 4.69) < 1e-12);
});

test('keeps LSS roadwheel suspension visuals at authored vertical offsets', () => {
  const result = roadwheelSuspensionVisualOffsetGem({
    drivenBy: [{ type: 'wheelMount', info: { maxWheelRadius: 0.35 } }]
  }, {
    kind: 'roadwheel',
    suspensionKind: 'lss',
    mountScale: 1.25,
    diameterM: 0.35
  }, 20);
  assert.strictEqual(result.offset, 0);
  assert.ok(result.reason.includes('lss'));
});

test('keeps torsion-bar suspension visuals at authored wheel-station offsets', () => {
  const result = roadwheelSuspensionVisualOffsetGem({
    drivenBy: [{ type: 'wheelMount', info: { maxWheelRadius: -1 } }]
  }, {
    kind: 'roadwheel',
    suspensionKind: 'torsion_bar',
    mountScale: 0.6,
    diameterM: 0.55
  }, 20);
  assert.strictEqual(result.offset, 0);
  assert.ok(result.reason.includes('torsion_bar'));
});

test('aligns Sprocket wheel mounts entirely inward from the wheel center', () => {
  const mesh = (minimum, maximum) => ({
    vertices: [
      { position: [0, minimum, 0] },
      { position: [0, maximum, 0] }
    ]
  });
  const left = mesh(5, 10);
  const right = mesh(-10, -5);
  const leftResult = alignAxleRodInward(left, 'left');
  const rightResult = alignAxleRodInward(right, 'right');
  assert.deepStrictEqual(leftResult.bounds.min, [0, -5, 0]);
  assert.deepStrictEqual(leftResult.bounds.max, [0, 0, 0]);
  assert.deepStrictEqual(rightResult.bounds.min, [0, 0, 0]);
  assert.deepStrictEqual(rightResult.bounds.max, [0, 5, 0]);
});

test('centres VVSS mounts between paired inner and outer roadwheels', () => {
  const mesh = {
    vertices: [
      { position: [0, -10, 0] },
      { position: [0, 0, 0] }
    ]
  };
  const result = centerMountBetweenPairedRoadwheels(mesh);
  assert.strictEqual(result.lateralOffsetGem, 5);
  assert.deepStrictEqual(result.bounds.min, [0, -5, 0]);
  assert.deepStrictEqual(result.bounds.max, [0, 5, 0]);
});

test('centres visible HVSS suspension mounts instead of hiding them inside the hull', () => {
  assert.strictEqual(mountHasVisibleSuspension([
    { drivenBy: [{ type: 'wheelMount', info: { maxWheelRadius: 0.24 } }] },
    { drivenBy: [{ type: 'suspensionArm', info: {} }] }
  ]), true);
  assert.strictEqual(mountHasVisibleSuspension([
    { drivenBy: [{ type: 'axleRod', info: { modelLength: 1000 } }] }
  ]), false);
  const mesh = {
    vertices: [
      { position: [0, -4.5, 0] },
      { position: [0, 10, 0] }
    ]
  };
  const result = centerMountBetweenPairedRoadwheels(mesh);
  assert.deepStrictEqual(result.bounds.min, [0, -7.25, 0]);
  assert.deepStrictEqual(result.bounds.max, [0, 7.25, 0]);
});

test('parses AssetStudio OBJ decimal commas and enforces GEM winding', () => {
  const mesh = parseObj([
    'v 0,0 0,0 0,0',
    'v 1,0 0,0 0,0',
    'v 0,0 1,0 0,0',
    'vn 0,0 0,0 1,0',
    'f 1//1 2//1 3//1'
  ].join('\n'));
  assert.deepStrictEqual(mesh.vertices[1].position, [1, 0, 0]);
  assert.strictEqual(mesh.indices.length, 3);
  ensureGemWinding(mesh);
  assert.deepStrictEqual(mesh.indices, [0, 2, 1]);
});

test('builds a closed taut-track envelope around wheel circles', () => {
  const points = supportTrackPath([
    { center: [-2, 0.4], radius: 0.4 },
    { center: [2, 0.4], radius: 0.3 },
    { center: [0, 0], radius: 0.2 }
  ], 360);
  const metrics = closedPolylineMetrics(points);
  assert.ok(points.length > 100);
  assert.ok(metrics.perimeter > 8);
  assert.ok(Math.min(...points.map((point) => point[1])) <= -0.19);
});

test('builds a wheel-guided Sprocket track path through sloped return rollers', () => {
  const circles = [
    { kind: 'sprocket', index: 0, center: [-2.2, 0.42], radius: 0.42 },
    { kind: 'roadwheel', index: 1, center: [-1.1, 0.25], radius: 0.25 },
    { kind: 'roadwheel', index: 2, center: [0.1, 0.32], radius: 0.25 },
    { kind: 'roadwheel', index: 3, center: [1.2, 0.39], radius: 0.25 },
    { kind: 'roller', index: 4, center: [-1.1, 0.82], radius: 0.12 },
    { kind: 'roller', index: 5, center: [0.1, 0.92], radius: 0.12 },
    { kind: 'roller', index: 6, center: [1.2, 1.02], radius: 0.12 },
    { kind: 'idler', index: 7, center: [2.3, 0.8], radius: 0.34 }
  ];
  const points = wheelGuidedTrackPath(circles);
  const hasPoint = (x, z) => points.some((point) =>
    Math.abs(point[0] - x) < 1e-9 &&
    Math.abs(point[1] - z) < 1e-9
  );
  assert.ok(points.length > 20);
  assert.ok(hasPoint(-1.1, 0.94));
  assert.ok(hasPoint(0.1, 1.04));
  assert.ok(hasPoint(1.2, 1.14));
  assert.ok(hasPoint(-1.1, 0));
  assert.ok(hasPoint(0.1, 0.07));
  assert.ok(hasPoint(1.2, 0.14));
  const metrics = closedPolylineMetrics(points);
  assert.ok(metrics.perimeter > 8);
});

test('uses the wheel-guided path for Sprocket wheel circles and keeps generic fallback untouched', () => {
  const sprocketPoints = sprocketTrackPath([
    { kind: 'sprocket', center: [-1, 0.5], radius: 0.3 },
    { kind: 'roller', center: [0, 0.9], radius: 0.1 },
    { kind: 'idler', center: [1, 0.7], radius: 0.3 },
    { kind: 'roadwheel', center: [0, 0.2], radius: 0.2 }
  ]);
  assert.ok(sprocketPoints.some((point) =>
    Math.abs(point[0]) < 1e-9 &&
    Math.abs(point[1] - 1) < 1e-9
  ));
  const fallbackPoints = sprocketTrackPath([
    { center: [-1, 0.5], radius: 0.3 },
    { center: [1, 0.7], radius: 0.3 },
    { center: [0, 0.2], radius: 0.2 }
  ], 360);
  assert.ok(fallbackPoints.length > 100);
});

test('maps wheel meshes into the GoH revolute-bone frame without changing their pose', () => {
  const source = {
    vertices: [
      { position: [1, 2, -0.5], normal: [1, 0, 0], uv: [0, 0] },
      { position: [0, 1, 0.5], normal: [0, 1, 0], uv: [1, 0] },
      { position: [-1, 0, -0.5], normal: [0, 0, 1], uv: [0, 1] }
    ],
    indices: [0, 1, 2]
  };
  const result = wheelMeshFromObj(
    source,
    { kind: 'roadwheel', diameterM: 1, widthM: 1 },
    { diameter: 1000, width: 1000 },
    20,
    'wheel.mtl'
  );
  const local = result.mesh.vertices[0].position;
  assert.deepStrictEqual(local, [20, -40, -10]);
  const reconstructedBody = [local[0], local[2], -local[1]];
  assert.deepStrictEqual(reconstructedBody, [20, -10, 40]);
  const mirrored = wheelMeshFromObj(
    source,
    { kind: 'roadwheel', diameterM: 1, widthM: 1 },
    { diameter: 1000, width: 1000 },
    20,
    'wheel.mtl',
    { mirrorLateral: true }
  );
  assert.strictEqual(mirrored.mesh.vertices[0].position[0], local[0]);
  assert.strictEqual(mirrored.mesh.vertices[0].position[1], local[1]);
  assert.strictEqual(mirrored.mesh.vertices[0].position[2], -local[2]);
});

test('decodes optimized Addressables ASCII catalog keys', () => {
  const text = Buffer.from('fixture-guid', 'ascii');
  const buffer = Buffer.alloc(5 + text.length);
  buffer[0] = 0;
  buffer.writeInt32LE(text.length, 1);
  text.copy(buffer, 5);
  assert.strictEqual(readCatalogObject(buffer, 0), 'fixture-guid');
});

test('parses official Sprocket part JSON with trailing commas', () => {
  const parsed = parsePartJson('{"components":[{"meshGuid":"abc",},],"name":"a,b",}');
  assert.strictEqual(parsed.name, 'a,b');
  assert.strictEqual(parsed.components[0].meshGuid, 'abc');
});

test('lifts only the generated hull visual above the running gear', () => {
  const model = visualModel('{bone "track" {VolumeView "/entity/test/track.ply"}}', 7);
  const ast = parseSdl(model);
  assert.ok(ast);
  assert.ok(model.includes('{bone "s2g_hull_visual"'));
  assert.ok(model.includes('{bone "basis"'));
  assert.ok(model.includes('{parameters "id=body;"}'));
  assert.ok(model.includes('{Position 0 0 7}'));
  assert.ok(model.indexOf('{bone "track"') > model.indexOf('{bone "s2g_hull_visual"'));
});

test('keeps rigless cannonless accessories on the static hull visual', () => {
  const fragment = staticHullFragment({
    assets: {
      body: { fileName: 's2g_accessories_body.ply' }
    },
    internalAssets: {
      body: { fileName: 's2g_internal_body.ply' }
    },
    spareArmor: {
      fragmentsByRole: {
        body: ['{bone "shield1"\n  {VolumeView "shield1.ply"}\n}']
      }
    },
    profile: {
      instances: [{
        role: 'body',
        secondaryWeapon: {
          index: 1,
          foresightBone: 'foresight_s2g_mgun1',
          yawBone: 's2g_mgun1_yaw',
          pitchBone: 's2g_mgun1_pitch',
          assetFileName: 's2g_mgun1.ply',
          basis: [[1, 0, 0], [0, 1, 0], [0, 0, 1]],
          positionGem: [1, 2, 3],
          muzzlePositionLocalGem: [0.5, 0, 0],
          forwardGem: [1, 0, 0],
          yawLimitsDeg: [-10, 10],
          pitchLimitsDeg: [-8, 12]
        }
      }]
    }
  }, {
    instances: [{ role: 'turret', fileName: 's2g_decal_001.ply' }]
  }, 4, {
    bodyFragment: '  {bone "driver"\n    {Position 0 0 1}\n  }'
  });
  assert.ok(fragment.includes('{bone "s2g_hull_visual"'));
  assert.ok(fragment.includes('{Position 0 0 4}'));
  assert.ok(fragment.includes('{VolumeView "body.ply"}'));
  assert.ok(fragment.includes('{VolumeView "s2g_accessories_body.ply"}'));
  assert.ok(fragment.includes('{VolumeView "s2g_internal_body.ply"}'));
  assert.ok(fragment.includes('{VolumeView "shield1.ply"}'));
  assert.ok(fragment.includes('{VolumeView "s2g_mgun1.ply"}'));
  assert.ok(fragment.includes('{bone "foresight_s2g_mgun1"'));
  assert.ok(fragment.includes('{VolumeView "s2g_decal_001.ply"}'));
  assert.ok(fragment.includes('{bone "driver"'));
  parseSdl(visualModel('', 4, fragment));
});

test('adds explicit cannon muzzle bones without borrowed fire animation sequence', () => {
  const muzzle = cannonMuzzleBoneFragment({
    index: 1,
    foresightBone: 'foresight1',
    positionGem: [12, 0.5, 0]
  }, '  ');
  assert.ok(muzzle.includes('{bone "foresight1"'));
  assert.ok(muzzle.includes('{bone "muzzle"'));
  assert.ok(muzzle.includes('{bone "muzzle1"'));
  assert.ok(muzzle.includes('{Position 12 0.5 0}'));
  const animation = weaponAnimationFragment({ enabled: true });
  assert.strictEqual(animation, '');
  const model = visualModel('', 0, '', '', animation);
  assert.ok(!model.includes('{sequence "fire"'));
  parseSdl(model);
});

test('generates Sprocket cannon segments as a separate GEM asset', () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 's2g-cannon-'));
  const result = buildSprocketWeaponAssets(analyzeBlueprint(fixture), directory, {
    gemScale: 20,
    hullLiftGem: 9
  });
  const cannon = parseEply(fs.readFileSync(path.join(directory, 's2g_cannons.ply')));
  assert.ok(result.profile.separatedGunBone);
  assert.strictEqual(result.profile.hierarchyScaleIgnored, true);
  assert.strictEqual(result.profile.hullLiftGem, 9);
  assert.ok(result.profile.muzzlePositionGem[0] > 0);
  assert.strictEqual(result.profile.muzzleDevices, 0);
  assert.strictEqual(result.profile.muzzles[0].muzzleDevice, null);
  assert.strictEqual(result.profile.muzzles[0].muzzleBone, 'muzzle1');
  assert.strictEqual(result.profile.muzzles[0].muzzleAliasBone, 'muzzle');
  assert.ok(cannon.vertexCount > 0);
  assert.ok(cannon.indexCount > 0);
  parseSdl(`{skeleton ${result.fragment}}`);
});

test('adds a cannon muzzle device only when Sprocket has a visible muzzle part', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 's2g-cannon-muzzle-'));
  const source = JSON.parse(fs.readFileSync(fixture, 'utf8'));
  const cannon = source.blueprints.find((entry) => entry.type === 'cannon').blueprint;
  cannon.muzzle = '5ad7ad81-4de0-4861-b1c2-5dddd2d98783';
  cannon.muzzleMass = 18;
  const sourcePath = path.join(root, 'with-muzzle.blueprint');
  fs.writeFileSync(sourcePath, JSON.stringify(source), 'utf8');
  const ir = analyzeBlueprint(sourcePath);
  assert.strictEqual(ir.weapons[0].muzzleGuid, '5ad7ad81-4de0-4861-b1c2-5dddd2d98783');
  assert.strictEqual(ir.weapons[0].muzzleMassKg, 18);
  const result = buildSprocketWeaponAssets(ir, root, {
    gemScale: 20,
    hullLiftGem: 0
  });
  assert.strictEqual(result.profile.muzzleDevices, 1);
  assert.strictEqual(result.profile.muzzles[0].muzzleDevice.kind, 'tiger_i_brake');
  assert.strictEqual(result.profile.weapons[0].muzzleGuid, '5ad7ad81-4de0-4861-b1c2-5dddd2d98783');
});

test('extracts and rewrites vanilla running-gear SDL blocks', () => {
  const block = extractBraceBlock('{bone "track" {note "{quoted}"} {VolumeView "trackl.ply"}} trailing', 0);
  const rewritten = absoluteVolumeViews(block, '-vehicle/test/tank');
  assert.strictEqual(block, '{bone "track" {note "{quoted}"} {VolumeView "trackl.ply"}}');
  assert.ok(rewritten.includes('{VolumeView "/entity/-vehicle/test/tank/trackl.ply"}'));
  assert.deepStrictEqual(referencedVolumeViews(rewritten), ['-vehicle/test/tank/trackl.ply']);
});

test('generates a valid static GEM visual from a vehicle IR', () => {
  const modRoot = fs.mkdtempSync(path.join(os.tmpdir(), 's2g-visual-'));
  fs.writeFileSync(path.join(modRoot, 's2g-proxy-manifest.json'), '{}\n', 'utf8');
  const generated = generateVehicleVisual(analyzeBlueprint(fixture), modRoot);
  const validated = validateVehicleVisual(modRoot);
  assert.strictEqual(generated.valid, true);
  assert.strictEqual(validated.valid, true);
  assert.strictEqual(validated.mesh.vertexCount, 16);
  assert.strictEqual(validated.mesh.triangleCount, 8);
  assert.ok(validated.entityId.endsWith('_visual_hs20_clean'));
  assert.strictEqual(validated.manifest.riggedVisual.topologyPreserved, true);
  assert.deepStrictEqual(
    validated.manifest.riggedVisual.parts.map((part) => part.fileName),
    ['body.ply', 'turret.ply']
  );
  assert.ok(fs.existsSync(path.join(validated.paths.entityDirectory, 'turret.ply')));
  const model = fs.readFileSync(validated.paths.mdlPath, 'utf8');
  assert.ok(model.includes('{bone revolute "turret"'));
  assert.ok(model.includes('{bone revolute "gun_rot"'));
  assert.strictEqual(validated.manifest.scaleCalibration.appliedScale, 20);
  assert.strictEqual(validated.manifest.experimentalProceduralParts, false);
  assert.strictEqual(validated.manifest.geometry.procedural, undefined);
  assert.ok(fs.existsSync(validated.paths.plyPath));
});

test('generates a cache-busted visual with a requested hull height', () => {
  const modRoot = fs.mkdtempSync(path.join(os.tmpdir(), 's2g-visual-height-'));
  fs.writeFileSync(path.join(modRoot, 's2g-proxy-manifest.json'), '{}\n', 'utf8');
  const generated = generateVehicleVisual(analyzeBlueprint(fixture), modRoot, { targetHullHeightM: 2 });
  assert.strictEqual(generated.valid, true);
  assert.ok(generated.entityId.endsWith('_visual_hull200cm_clean'));
  assert.ok(Math.abs(generated.geometry.resultingHullHeightM - 2) < 1e-9);
  assert.ok(Math.abs(generated.mesh.bounds.min[2]) < 1e-6);
  assert.strictEqual(generated.manifest.scaleCalibration.vehicleOverride.targetHullHeightM, 2);
});

test('generates a cache-busted visual with an explicit GEM scale', () => {
  const modRoot = fs.mkdtempSync(path.join(os.tmpdir(), 's2g-visual-scale-'));
  fs.writeFileSync(path.join(modRoot, 's2g-proxy-manifest.json'), '{}\n', 'utf8');
  const generated = generateVehicleVisual(analyzeBlueprint(fixture), modRoot, { scale: 25 });
  assert.strictEqual(generated.valid, true);
  assert.ok(generated.entityId.endsWith('_visual_scale25_clean'));
  assert.strictEqual(generated.geometry.scale, 25);
  assert.strictEqual(generated.manifest.scaleCalibration.vehicleOverride.requestedScale, 25);
});

test('keeps rejected procedural parts behind an explicit experimental option', () => {
  const modRoot = fs.mkdtempSync(path.join(os.tmpdir(), 's2g-visual-experimental-'));
  fs.writeFileSync(path.join(modRoot, 's2g-proxy-manifest.json'), '{}\n', 'utf8');
  const generated = generateVehicleVisual(analyzeBlueprint(fixture), modRoot, {
    includeProceduralParts: true
  });
  assert.strictEqual(generated.valid, true);
  assert.ok(generated.entityId.endsWith('_visual_hs20_p1'));
  assert.strictEqual(generated.mesh.vertexCount, 160);
  assert.strictEqual(generated.manifest.experimentalProceduralParts, true);
  assert.strictEqual(generated.manifest.geometry.procedural.cannons.segments, 2);
  assert.strictEqual(generated.manifest.geometry.procedural.cannons.muzzleDevices, 0);
});

test('generates a statically valid native playable bridge', () => {
  const modRoot = fs.mkdtempSync(path.join(os.tmpdir(), 's2g-playable-'));
  const visualId = 'fixture_native_visual';
  const visualDirectory = path.join(modRoot, 'resource', 'entity', '-vehicle', 's2g', 'development', visualId);
  fs.mkdirSync(visualDirectory, { recursive: true });
  const model = `{skeleton
  {bone "basis"
  {bone "body"
    {bone revolute "turret"
      {bone revolute "gun_rot"
        {parameters "id=mantlet;"}
        {bone "gun" {bone "foresight1"}}
      }
    }
    {bone "emit1"}
    {bone "emit2"}
    {bone "FXfire1"}
    {bone "FXfire3"}
    {bone "FXfire3_2"}
    {bone "FXfire4"}
    {bone "FXfire5"}
    {bone "trackl" {parameters "id=trackleft;"}}
    {bone "trackr" {parameters "id=trackright;"}}
    {bone revolute "wheell1" {parameters "id=trackleft;radius=0.2;"}}
    {bone revolute "wheelr1" {parameters "id=trackright;radius=0.2;"}}
    {bone prizmatic "suspension_l1"
      {bone revolute "wheell2" {parameters "id=trackleft;radius=0.2;"}}
    }
    {bone prizmatic "suspension_r1"
      {bone revolute "wheelr2" {parameters "id=trackright;radius=0.2;"}}
    }
  }
  }
}
{volume "ram" {box 1 1 1} {bone "body"}}
{volume "body_s2g" {box 1 1 1} {bone "body"}}
{volume "turret_s2g" {box 1 1 1} {bone "turret"}}
{volume "mantlet_s2g" {box 1 1 1} {bone "gun_rot"}}
{volume "trackleft" {box 1 1 1} {bone "body"}}
{volume "trackright" {box 1 1 1} {bone "body"}}
{volume "barrel1" {cylinder 1 1} {bone "gun"}}
{volume "breech" {box 1 1 1} {bone "gun"}}
`;
  const bodyMesh = cubeMesh(10, 's2g_vehicle.mtl');
  const skinnedTrackMesh = (bones) => {
    const mesh = cubeMesh(1, 's2g_vehicle.mtl');
    mesh.skin = { bones };
    mesh.vertices = mesh.vertices.map((vertex) => ({
      ...vertex,
      skinWeight: 1,
      boneIndices: [1, 0, 0, 0],
      tangent: [1, 0, 0, 1]
    }));
    return mesh;
  };
  fs.writeFileSync(path.join(visualDirectory, `${visualId}.mdl`), model, 'utf8');
  fs.writeFileSync(path.join(visualDirectory, 'body.ply'), encodeEply(bodyMesh));
  fs.writeFileSync(path.join(visualDirectory, 's2g_track_left_0.ply'), encodeEply(skinnedTrackMesh(['body', 'suspension_l1'])));
  fs.writeFileSync(path.join(visualDirectory, 's2g_track_right_0.ply'), encodeEply(skinnedTrackMesh(['body', 'suspension_r1'])));
  fs.writeFileSync(path.join(visualDirectory, 's2g_vehicle.mtl'), `{material bump
  {diffuse "$/_vehicle/m24_chaffee"}
  {bump "$/_vehicle/m24_chaffee_bp"}
  {specular "$/_vehicle/m24_chaffee_sp"}
  {color "205 220 150 255"}
}
`, 'utf8');
  fs.writeFileSync(path.join(modRoot, 's2g-vehicle-visual.json'), JSON.stringify({
    entityId: visualId,
    geometry: {
      vertexCount: bodyMesh.vertices.length,
      triangleCount: bodyMesh.indices.length / 3,
      bounds: { min: [-10, -10, 0], max: [10, 10, 20] }
    },
    riggedVisual: {
      primaryRig: {
        profile: 'TURRET_MAIN',
        weaponObjectVuid: 15,
        ringObjectVuid: 10,
        elevationDeg: { min: -8, max: 20 },
        traverseDeg: { min: -180, max: 180 }
      }
    },
    physicalVolumes: [
      'ram', 'body_s2g', 'turret_s2g', 'mantlet_s2g',
      'trackleft', 'trackright', 'barrel1', 'breech'
    ].map((name) => ({ name })),
    sprocketRunningGear: {
      track: {
        files: {
          left: ['s2g_track_left_0.ply'],
          right: ['s2g_track_right_0.ply']
        }
      },
      animation: {
        wheelBones: 'revolute',
        trackDriverIds: ['trackleft', 'trackright'],
        trackMeshSkinning: true,
        skinBones: {
          left: ['body', 'suspension_l1'],
          right: ['body', 'suspension_r1']
        }
      },
      suspension: {
        enabled: true,
        type: 'prizmatic',
        groupCount: 2,
        groups: [
          { name: 'suspension_l1', wheelBones: ['wheell2'] },
          { name: 'suspension_r1', wheelBones: ['wheelr2'] }
        ]
      }
    },
    sprocketWeapons: {
      muzzles: [{ index: 1, objectVuid: 15, foresightBone: 'foresight1', positionGem: [1, 0, 0] }]
    }
  }), 'utf8');
  const referenceIndex = { guns: [{
    id: '75mm_m3', caliberMm: 75, barrelLengthInCalibers: 40,
    role: 'tank_gun', filling: 'bulletusa_75x350',
    ammunitionTypes: ['ap', 'apcbche', 'he'],
    shellIds: ['bulletusa_75x350.ap', 'bulletusa_75x350.apcbche', 'bulletusa_75x350.he']
  }] };
  assert.strictEqual(resolvePlayableGun(analyzeBlueprint(fixture), {}, referenceIndex).matchedGunId, '75mm_m3');
  const generated = generatePlayableVehicle(analyzeBlueprint(fixture), modRoot, { referenceIndex });
  const validated = validatePlayableVehicle(modRoot);
  assert.strictEqual(generated.valid, true);
  assert.strictEqual(validated.valid, true);
  assert.strictEqual(validated.manifest.weapon.gunId, '75mm_m3');
  assert.strictEqual(validated.manifest.crew.count, 1);
  assert.strictEqual(validated.manifest.crew.template, 'crew_1_human');
  assert.strictEqual(validated.manifest.crew.assignments[0].sourceRole, 'driver');
  assert.strictEqual(validated.manifest.crew.assignments[0].gohPlace, 'driver');
  assert.strictEqual(validated.manifest.mobility.profile.speed.forwardKph, 48);
  assert.ok(validated.manifest.mobility.profile.engine.powerHp > 0);
  assert.ok(validated.manifest.mobility.profile.terrain.trackPerformance > 0);
  assert.strictEqual(engineSoundDefinition(validated.manifest.mobility.engineSound), '');
  assert.strictEqual(validated.manifest.visual.runningGearSuspension.groupCount, 2);
  assert.strictEqual(validated.manifest.weapon.primaryAmmunition.totalRounds, 36);
  const definition = fs.readFileSync(validated.paths.defPath, 'utf8');
  assert.ok(definition.includes('{extension "fixture_native_visual.mdl"}'));
  assert.ok(!definition.includes('{on "add_movement_sound" overload'));
  assert.ok(definition.includes('"engine"'));
  assert.ok(definition.includes('"diesel"'));
  const generatedInteraction = fs.readFileSync(validated.paths.interactionGeneratedPath, 'utf8');
  assert.ok(generatedInteraction.includes(`{"${validated.manifest.entityId} tank"`));
  assert.ok(generatedInteraction.includes('("t34_sound")'));
  assert.strictEqual(validated.manifest.interactionEntity.engineSound.macro, 't34_sound');
  assert.ok(fs.existsSync(path.join(validated.paths.entityDirectory, 'fixture_native_visual.mdl')));
  fs.rmSync(visualDirectory, { recursive: true, force: true });
  const strippedVisualValidation = validateVehicleVisual(modRoot);
  assert.strictEqual(strippedVisualValidation.valid, true, strippedVisualValidation.errors.join('\n'));
  assert.strictEqual(strippedVisualValidation.paths.source, 'playable');
  assert.ok(definition.includes('{weapon "75mm_m3" filling "bulletusa_75x350 ap" 1}'));
  assert.ok(definition.includes('{item "bulletusa_75x350 ap" 36}'));
  const extension = fs.readFileSync(validated.paths.extPath, 'utf8');
  assert.ok(extension.includes('{component "body"}'));
  assert.ok(extension.includes('{component "turret"}'));
  assert.ok(extension.includes('{component "mantlet"}'));
  for (const variant of validated.paths.destroyedVariants) {
    assert.ok(fs.existsSync(variant.defPath));
    assert.ok(fs.readFileSync(variant.defPath, 'utf8').includes(`../../${validated.paths.entityId}/fixture_native_visual.mdl`));
  }
  const localization = fs.readFileSync(validated.paths.localizationPath, 'utf8');
  assert.ok(validated.paths.localizationPath.includes(path.join('interface', 'text', 'desc')));
  assert.strictEqual(path.basename(validated.paths.localizationPath), `desc_vehicles_${validated.manifest.entityId}.pot`);
  assert.ok(localization.includes(`msgctxt "desc/entity/${validated.manifest.entityId}"`));
  assert.ok(localization.includes(`msgctxt "info/special/${validated.manifest.entityId}"`));
  assert.ok(localization.includes('msgid "Fixture Medium (Sprocket native playable)"'));
  assert.ok(localization.includes('msgid "<c(c3baae)>Medium Tank</c>"'));
  assert.ok(localization.includes('msgstr ""'));
  assert.deepStrictEqual(validated.manifest.localization.files, [{
    language: 'default',
    file: `localizations/default/interface/text/desc/desc_vehicles_${validated.manifest.entityId}.pot`,
    archiveFile: 'localizations/default.pak',
    archiveEntry: `default/interface/text/desc/desc_vehicles_${validated.manifest.entityId}.pot`
  }]);
  const localizationPak = new PakArchive(path.join(modRoot, 'localizations', 'default.pak'));
  try {
    const entry = `default/interface/text/desc/desc_vehicles_${validated.manifest.entityId}.pot`;
    assert.ok(localizationPak.has(entry));
    assert.ok(localizationPak.readText(entry).includes(`desc/entity/${validated.manifest.entityId}`));
  } finally {
    localizationPak.close();
  }
  for (const variant of validated.manifest.destroyedVariants) {
    assert.ok(localization.includes(`msgctxt "desc/entity/${variant.entityId}"`));
    assert.ok(localization.includes(`msgctxt "info/special/${variant.entityId}"`));
  }
  const destroyed = validated.paths.destroyedVariants.find((variant) => variant.suffix === 'xx');
  assert.ok(fs.readFileSync(destroyed.defPath, 'utf8').includes('/properties/vehicle_xx.ext'));
  assert.strictEqual(fs.existsSync(destroyed.extPath), false);
});

test('generates a statically valid cannonless native playable bridge', () => {
  const source = JSON.parse(fs.readFileSync(fixture, 'utf8'));
  source.header.name = 'Fixture Carrier';
  const removedBlueprintTypes = new Set(['cannon', 'shellSlot', 'ammoRack']);
  source.blueprints = source.blueprints.filter((entry) => !removedBlueprintTypes.has(entry.type));
  source.objects = source.objects.filter((entry) =>
    !entry.cannon && !entry.cannonBlueprintVuid && !entry.ammoRack && !entry.ammoRackBlueprintVuid
  );
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 's2g-cannonless-playable-'));
  const sourcePath = path.join(temp, 'carrier.blueprint');
  fs.writeFileSync(sourcePath, JSON.stringify(source), 'utf8');
  const ir = analyzeBlueprint(sourcePath);
  assert.strictEqual(ir.weapons.length, 0);

  const modRoot = path.join(temp, 'mod');
  const visualId = 'fixture_cannonless_visual';
  const visualDirectory = path.join(modRoot, 'resource', 'entity', '-vehicle', 's2g', 'development', visualId);
  fs.mkdirSync(visualDirectory, { recursive: true });
  const model = `{skeleton
  {bone "basis"
  {bone "body"
    {parameters "id=body;"}
    {VolumeView "body.ply"}
    {bone "emit1"}
    {bone "emit2"}
    {bone "driver"}
    {bone "trackl" {parameters "id=trackleft;"} {VolumeView "s2g_track_left_0.ply"}}
    {bone "trackr" {parameters "id=trackright;"} {VolumeView "s2g_track_right_0.ply"}}
    {bone revolute "wheell1" {parameters "id=trackleft;radius=0.2;"}}
    {bone revolute "wheelr1" {parameters "id=trackright;radius=0.2;"}}
    {bone prizmatic "suspension_l1"
      {bone revolute "wheell2" {parameters "id=trackleft;radius=0.2;"}}
    }
    {bone prizmatic "suspension_r1"
      {bone revolute "wheelr2" {parameters "id=trackright;radius=0.2;"}}
    }
  }
  }
}
{volume "body_s2g"
  {box 20 20 20}
  {bone "body"}
}
{volume "trackleft"
  {box 1 1 1}
  {bone "body"}
}
{volume "trackright"
  {box 1 1 1}
  {bone "body"}
}
`;
  fs.writeFileSync(path.join(visualDirectory, `${visualId}.mdl`), model, 'utf8');
  fs.writeFileSync(path.join(visualDirectory, 'body.ply'), encodeEply(cubeMesh(10, 's2g_vehicle.mtl')));
  fs.writeFileSync(path.join(visualDirectory, 's2g_track_left_0.ply'), encodeEply(cubeMesh(1, 's2g_vehicle.mtl')));
  fs.writeFileSync(path.join(visualDirectory, 's2g_track_right_0.ply'), encodeEply(cubeMesh(1, 's2g_vehicle.mtl')));
  fs.writeFileSync(path.join(visualDirectory, 's2g_vehicle.mtl'), `{material solid
  {diffuse "$/_vehicle/m24_chaffee"}
}
`, 'utf8');
  fs.writeFileSync(path.join(modRoot, 's2g-vehicle-visual.json'), `${JSON.stringify({
    entityId: visualId,
    geometry: {
      vertexCount: 8,
      triangleCount: 12,
      bounds: { min: [-10, -10, 0], max: [10, 10, 20] }
    },
    riggedVisual: null,
    physicalVolumes: [
      {
        name: 'body_s2g',
        bone: 'body',
        shape: 'box',
        role: 'armor_hull',
        optimization: 'component_bounds',
        bounds: { min: [-10, -10, 0], max: [10, 10, 20], size: [20, 20, 20] }
      },
      { name: 'trackleft', bone: 'body', shape: 'box', role: 'track_left' },
      { name: 'trackright', bone: 'body', shape: 'box', role: 'track_right' }
    ],
    crewSeatBones: {
      method: 'test cannonless seat bone',
      count: 1,
      seats: [{
        objectVuid: 20,
        sourceRole: 'driver',
        gohPlace: 'driver',
        inTurret: false,
        bone: 'driver',
        parentBone: 'body',
        positionGem: [0, 0, 0],
        localPositionGem: [0, 0, 0]
      }]
    },
    sprocketRunningGear: {
      track: {
        files: {
          left: ['s2g_track_left_0.ply'],
          right: ['s2g_track_right_0.ply']
        }
      },
      animation: {
        wheelBones: 'revolute',
        trackDriverIds: ['trackleft', 'trackright'],
        trackMeshSkinning: true,
        skinBones: {
          left: ['body', 'suspension_l1'],
          right: ['body', 'suspension_r1']
        }
      },
      suspension: {
        enabled: true,
        type: 'prizmatic',
        groupCount: 2,
        groups: [
          { name: 'suspension_l1', wheelBones: ['wheell2'] },
          { name: 'suspension_r1', wheelBones: ['wheelr2'] }
        ]
      }
    }
  }, null, 2)}\n`, 'utf8');

  const generated = generatePlayableVehicle(ir, modRoot, { referenceIndex: { guns: [] } });
  const validated = validatePlayableVehicle(modRoot);
  assert.strictEqual(generated.valid, true, generated.errors.join('\n'));
  assert.strictEqual(validated.valid, true, validated.errors.join('\n'));
  assert.strictEqual(validated.manifest.weapon.gunId, null);
  assert.deepStrictEqual(validated.manifest.weapon.cannons, []);
  assert.strictEqual(validated.manifest.weapon.primaryAmmunition, null);
  assert.strictEqual(validated.manifest.weapon.sharedMount.reason, 'source vehicle has no cannon');
  assert.strictEqual(validated.manifest.visual.rigProfile, null);
  assert.strictEqual(validated.manifest.mobility.fallbackMethod, null);
  const definition = fs.readFileSync(validated.paths.defPath, 'utf8');
  assert.ok(definition.includes('Balanced gun reference: none (source vehicle has no cannon)'));
  assert.ok(!definition.includes('{weapon "null"'));
  assert.ok(!definition.includes('{bone "gun_rot"'));
  assert.ok(!definition.includes('{volume "barrel1"'));
  assert.ok(definition.includes('("s2g_crew_human_hidden" place(driver)'));
  const extension = fs.readFileSync(validated.paths.extPath, 'utf8');
  assert.ok(extension.includes('{volume "body_s2g"'));
  assert.ok(!extension.includes('{volume "turret_s2g"'));
  assert.ok(!extension.includes('{volume "mantlet_s2g"'));
});

test('CLI inspect writes JSON and Markdown reports', () => {
  const output = fs.mkdtempSync(path.join(os.tmpdir(), 's2g-test-'));
  const result = spawnSync(
    process.execPath,
    [path.join(root, 'src', 's2g', 'cli.js'), 'inspect', fixture, '--output', output],
    { cwd: root, encoding: 'utf8' }
  );
  assert.strictEqual(result.status, 0, result.stderr);
  assert.ok(fs.existsSync(path.join(output, 'vehicle.json')));
  assert.ok(fs.existsSync(path.join(output, 'analysis.md')));
  const vehicle = JSON.parse(fs.readFileSync(path.join(output, 'vehicle.json'), 'utf8'));
  assert.strictEqual(vehicle.identity.name, 'Fixture Medium');
});

if (!process.exitCode) {
  process.stdout.write(`\n${passed} tests passed.\n`);
}
