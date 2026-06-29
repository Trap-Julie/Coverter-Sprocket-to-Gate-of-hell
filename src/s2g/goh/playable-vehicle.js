'use strict';

const fs = require('fs');
const path = require('path');
const { parseSdl } = require('./sdl-parser');
const { entitySlug } = require('./proxy-generator');
const { PakArchive } = require('./pak-reader');

function playableEntityId(vehicleName) {
  return `${entitySlug(vehicleName)}_native_playable`;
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
  return profiles[type] || profiles.medium_tank;
}

function playablePaths(modRoot, vehicleName, classification) {
  const root = path.resolve(modRoot);
  const entityId = playableEntityId(vehicleName);
  const profile = classificationProfile(classification);
  const entityDirectory = path.join(root, 'resource', 'entity', '-vehicle', 's2g', profile.directory, entityId);
  const destroyedRoot = path.join(root, 'resource', 'entity', '-vehicle', 's2g', profile.directory, 'x');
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
    profile,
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

function clamp(value, min = 5, max = 300) {
  return Math.max(min, Math.min(max, Number(value)));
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

function playableExtension(ir, profile, visual = null) {
  const hull = armorProfile(ir, 'hull');
  const turret = armorProfile(ir, 'turret');
  const mantlet = armorProfile(ir, 'gun_mount');
  const exactVolumes = (visual && visual.physicalVolumes || []).filter((volume) =>
    volume.shape === 'polyhedron' && Number.isFinite(Number(volume.thicknessMm))
  );
  const internals = internalDamageExtension(visual);
  if (exactVolumes.length) {
    return {
      text: `; Generated Sprocket armor bridge. One closed convex collision prism per source plate face.
("${profile.tier}")
("tracks" repair(30) thickness(20))
("gun" repair(30) thickness(25))
("mantlet" repair(30))
${internals ? `\n${internals}` : ''}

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

${armorVolume('body_s2g', hull, 'body')}
${armorVolume('turret_s2g', turret, 'turret')}
${armorVolume('mantlet_s2g', mantlet, 'mantlet')}
`,
    armor: { method: 'directional fallback bounds', hull, turret, mantlet, volumeCount: 3, volumes: [] }
  };
}

function playableDefinition(ir, context) {
  const crewCount = Math.max(1, Math.min(7, Number(ir.crew && ir.crew.occupiedSeatCount || 1)));
  const massKg = Number(ir.physical.massKg);
  const tonnes = massKg / 1000;
  const powerHp = Number(context.proxy.proxyPowerHp || tonnes * 13);
  const elevation = context.visual.riggedVisual.primaryRig.elevationDeg;
  const traverse = context.visual.riggedVisual.primaryRig.traverseDeg;
  const modelVfs = `/entity/-vehicle/s2g/development/${context.visual.entityId}/${context.visual.entityId}.mdl`;
  const trackWidthM = Number(ir.mobility.trackBelts[0] && ir.mobility.trackBelts[0].widthM || 0.3);
  const trackPerformance = clamp(4 + trackWidthM * 4 - Math.max(0, tonnes - 20) * 0.02, 3, 8);
  return {
    modelVfs,
    crewCount,
    massKg,
    powerHp,
    text: `; Generated native playable bridge — first runtime integration milestone.
; Source blueprint: ${ir.source.path}
; Visual rig: ${context.visual.entityId}
; Balanced gun reference: ${context.proxy.matchedGunId}
{game_entity
  (include "/properties/tank.ext")
  (include "/properties/selection/vehicle.inc" scale(1.1))
  {props "${context.profile.props}" "vision_lev04" "muzzle_75mm_76mm" "diesel"}
  {extension "${modelVfs}"}
  (include "${context.entityId}.ext")
  {PatherId "m4a3"}
  {targetclass "${context.profile.target}"}
  {targetSelector "${context.profile.target}"}
  {collider "${context.profile.collider}"}

  ("crew_${crewCount}_human")

  {Weaponry
    ("restore_ik_time")
    {place "gun"
      {RestoreIKAfterAim}
      {weapon "${context.proxy.matchedGunId}" filled}
      {foresight "foresight1"}
      {gunner "gunner"}
      {charger "charger"}
      ("abm_dymamic" zeroing(3) dispersion(0.3))
    }
  }

  {mass ${Math.round(massKg)}}
  {Chassis
    ("tank_trace" fx("tracks_mid") step(0.52) len(0.53))
    ("mobility_tank"
      speed(48)
      reverse(8)
      traverse(30)
      weight(${tonnes.toFixed(3)})
      power(${powerHp.toFixed(1)})
      track(${trackPerformance.toFixed(2)})
      fuel(400)
      type(diesel)
      range(180)
    )
  }

  {bone "gun_rot"
    {limits ${elevation.min} ${elevation.max}}
    {speed2 5}
  }
  {bone "turret"
    {limits ${traverse.min} ${traverse.max}}
    ("turret_medium" power_traverse(24))
  }
}
`
  };
}

function localizationPot(entityId, vehicleName) {
  const escaped = String(vehicleName).replace(/\\/g, '\\\\').replace(/"/g, '\\"');
  return `msgid ""
msgstr ""
"Content-Type: text/plain; charset=UTF-8\\n"

msgctxt "desc/entity/${entityId}"
msgid "${escaped} (Sprocket native playable)"
msgstr ""
`;
}

function destroyedVariantDefinition(entityId, modelVfs, suffix) {
  const variantEntityId = `${entityId}_${suffix}`;
  const destroyedProperties = suffix === 'xx' ? '  (include "/properties/vehicle_xx.ext")\n' : '';
  const extension = suffix === 'xx' ? `  (include "${variantEntityId}.ext")\n` : '';
  const breech = suffix === 'x' ? '  {volume "breech"}\n' : '';
  return `{game_entity
${destroyedProperties}  {extension "${modelVfs}"}
${extension}${breech}}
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
      }
    }
  } finally {
    archive.close();
  }
  return {
    source: 'vanilla Sherman M4A2 75 early damage panel',
    sourceEntity,
    targetEntity: entityId,
    targetEntities,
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
  const paths = playablePaths(root, manifest.vehicle.name, manifest.vehicle.classification);
  for (const filePath of [paths.defPath, paths.extPath, paths.localizationPath]) {
    if (!fs.existsSync(filePath)) errors.push(`Missing playable file: ${filePath}`);
  }
  for (const variant of paths.destroyedVariants) {
    if (!fs.existsSync(variant.defPath)) {
      errors.push(`Missing destroyed vehicle variant: ${variant.defPath}`);
      continue;
    }
    try { parseSdl(fs.readFileSync(variant.defPath, 'utf8')); } catch (error) {
      errors.push(`Invalid destroyed variant SDL ${variant.defPath}: ${error.message}`);
    }
    if (variant.suffix === 'xx' && !fs.existsSync(variant.extPath)) {
      errors.push(`Missing destroyed vehicle extension: ${variant.extPath}`);
    }
  }
  for (const filePath of [paths.defPath, paths.extPath]) {
    if (!fs.existsSync(filePath)) continue;
    try { parseSdl(fs.readFileSync(filePath, 'utf8')); } catch (error) { errors.push(`Invalid SDL ${filePath}: ${error.message}`); }
  }
  const visualDirectory = path.join(root, 'resource', 'entity', '-vehicle', 's2g', 'development', manifest.visual.entityId);
  const modelPath = path.join(visualDirectory, `${manifest.visual.entityId}.mdl`);
  let visualModel = '';
  if (!fs.existsSync(modelPath)) {
    errors.push(`Missing playable visual model: ${modelPath}`);
  } else {
    visualModel = fs.readFileSync(modelPath, 'utf8');
    try { parseSdl(visualModel); } catch (error) { errors.push(`Invalid playable model SDL ${modelPath}: ${error.message}`); }
    for (const token of [
      '{bone revolute "turret"', '{bone revolute "gun_rot"', '{bone "gun"',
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
  }
  if (fs.existsSync(paths.defPath)) {
    const definition = fs.readFileSync(paths.defPath, 'utf8');
    if (!definition.includes(`{weapon "${manifest.weapon.gunId}"`)) errors.push('Playable definition uses the wrong gun reference.');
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
    for (const requiredTarget of [manifest.entityId, manifest.visual.entityId, `${manifest.entityId}_x`, `${manifest.entityId}_xx`]) {
      if (!(manifest.damageInterface.targetEntities || []).includes(requiredTarget)) {
        errors.push(`Damage interface lacks runtime alias ${requiredTarget}.`);
      }
    }
    for (const relativePath of manifest.damageInterface.files || []) {
      const filePath = path.join(root, ...relativePath.split('/'));
      if (!fs.existsSync(filePath)) errors.push(`Missing Sherman damage-interface asset: ${filePath}`);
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
  warnings.push('Armor uses one closed connected Sprocket collision prism per source plate face.');
  warnings.push('Runtime track deformation on the generated EPLY SKIN still requires GEM Editor validation.');
  return { valid: errors.length === 0, errors, warnings, manifest, paths };
}

function generatePlayableVehicle(ir, modRoot, options = {}) {
  const paths = playablePaths(modRoot, ir.identity.name, ir.classification.type);
  for (const filePath of [paths.visualManifestPath, paths.proxyManifestPath]) {
    if (!fs.existsSync(filePath)) throw new Error(`Playable generation requires ${filePath}.`);
  }
  const visual = JSON.parse(fs.readFileSync(paths.visualManifestPath, 'utf8'));
  const proxyManifest = JSON.parse(fs.readFileSync(paths.proxyManifestPath, 'utf8'));
  if (!visual.riggedVisual || !visual.riggedVisual.primaryRig) {
    throw new Error('Playable generation requires a rigged visual manifest.');
  }
  const proxy = proxyManifest.proxy || {};
  if (!proxy.matchedGunId) throw new Error('Playable generation requires a matched GoH gun reference.');
  const context = { entityId: paths.entityId, profile: paths.profile, visual, proxy };
  const definition = playableDefinition(ir, context);
  const extension = playableExtension(ir, paths.profile, visual);
  fs.mkdirSync(paths.entityDirectory, { recursive: true });
  fs.mkdirSync(path.dirname(paths.localizationPath), { recursive: true });
  fs.writeFileSync(paths.defPath, definition.text, 'utf8');
  fs.writeFileSync(paths.extPath, extension.text, 'utf8');
  for (const variant of paths.destroyedVariants) {
    fs.mkdirSync(variant.entityDirectory, { recursive: true });
    fs.writeFileSync(
      variant.defPath,
      destroyedVariantDefinition(paths.entityId, definition.modelVfs, variant.suffix),
      'utf8'
    );
    if (variant.suffix === 'xx') fs.writeFileSync(variant.extPath, extension.text, 'utf8');
  }
  fs.writeFileSync(paths.localizationPath, localizationPot(paths.entityId, ir.identity.name), 'utf8');
  const damageInterface = options.gohInstall
    ? generateShermanDamageInterface(paths.root, paths.entityId, options.gohInstall, [
      visual.entityId,
      ...paths.destroyedVariants.map((variant) => variant.entityId)
    ])
    : null;
  const manifest = {
    schemaVersion: '0.7.0',
    generatedAt: new Date().toISOString(),
    entityId: paths.entityId,
    vehicle: {
      name: ir.identity.name,
      sourcePath: ir.source.path,
      classification: ir.classification.type,
      massKg: definition.massKg
    },
    visual: {
      entityId: visual.entityId,
      modelVfs: definition.modelVfs,
      rigProfile: visual.riggedVisual.primaryRig.profile,
      physicalVolumes: visual.physicalVolumes.map((volume) => volume.name),
      damageModules: visual.damageModules,
      runningGearAnimation: visual.sprocketRunningGear && visual.sprocketRunningGear.animation,
      runningGearSuspension: visual.sprocketRunningGear && visual.sprocketRunningGear.suspension
    },
    weapon: { gunId: proxy.matchedGunId },
    crew: { count: definition.crewCount, sourceOccupiedSeats: ir.crew.occupiedSeatCount },
    mobility: { powerHp: definition.powerHp, fallbackMethod: proxy.fallbackMethod },
    armor: extension.armor,
    destroyedVariants: paths.destroyedVariants.map((variant) => ({
      suffix: variant.suffix,
      entityId: variant.entityId,
      modelVfs: definition.modelVfs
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
  classificationProfile,
  playablePaths,
  armorProfile,
  playableExtension,
  playableDefinition,
  destroyedVariantDefinition,
  validatePlayableVehicle,
  generateShermanDamageInterface,
  generatePlayableVehicle
};
