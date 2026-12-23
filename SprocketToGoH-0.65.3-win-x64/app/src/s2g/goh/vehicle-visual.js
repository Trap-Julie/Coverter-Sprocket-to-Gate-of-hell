'use strict';

const fs = require('fs');
const path = require('path');
const { parseSdl, normalizeSdlNumbers, unsafeSdlNumbers } = require('./sdl-parser');
const { encodeEply, parseEply } = require('./eply');
const {
  encodeVolume,
  parseVolume,
  volumeEdgeTopology,
  volumeConnectedComponents
} = require('./volume');
const { entitySlug } = require('./proxy-generator');
const { buildGemVehicleMesh, sprocketToGem } = require('../geometry/gem-mesh');
const { applyWorldTransform } = require('../geometry/coordinate-system');
const { appendProceduralParts } = require('../geometry/procedural-parts');
const { APPLIED_HUMAN_SCALE, defaultHumanCalibration } = require('../geometry/human-scale');
const {
  buildVanillaRunningGearFragment,
  buildAutomaticVanillaRunningGearFragment
} = require('./vanilla-running-gear');
const { buildSprocketRunningGearAssets } = require('../geometry/sprocket-running-gear');
const { addMeshTangents } = require('../geometry/mesh-tangents');
const {
  buildSprocketWeaponAssets,
  buildSprocketMultiWeaponAssets
} = require('../geometry/sprocket-weapons');
const { buildSprocketAccessoryAssets } = require('../geometry/sprocket-accessories');
const { exportSprocketTextures, remapMeshUvToAtlas } = require('../geometry/sprocket-textures');
const { buildSprocketArmorVolumes, crewCutoutForBounds, splitBoundsAroundOpenCutout } = require('../geometry/sprocket-armor-volumes');
const {
  resolvePrimaryTurretRig,
  resolveWeaponRigPlan, withWeaponFrames,
  bindSingleTurretAddons,
  splitMeshForPrimaryRig,
  splitMeshForWeaponRigPlan
} = require('../geometry/sprocket-rig');

// The .mdl name is repeated in development and in the destroyed variants.
// Reserve space for the actual game/mod folder, not only the staging root.
function compactVisualId(full) {
  const digest = require('node:crypto').createHash('sha256').update(full).digest('hex').slice(0,12);
  return full.slice(0,11).replace(/_+$/, '') + '_' + digest;
}

function visualEntityId(
  vehicleName,
  targetHullHeightM = null,
  includeProceduralParts = false,
  vanillaRunningGearProfile = null,
  explicitScale = null
) {
  // The suffix also busts GEM Editor's mesh cache after scale revisions.
  const variant = vanillaRunningGearProfile
    ? `${vanillaRunningGearProfile}rg`
    : includeProceduralParts ? 'p1' : 'clean';
  if (explicitScale !== null && explicitScale !== undefined) {
    const scaleLabel = String(Math.round(Number(explicitScale) * 1000) / 1000).replace('.', 'p');
    return compactVisualId(`${entitySlug(vehicleName)}_visual_scale${scaleLabel}_${variant}`);
  }
  if (targetHullHeightM !== null && targetHullHeightM !== undefined) {
    return compactVisualId(`${entitySlug(vehicleName)}_visual_hull${Math.round(Number(targetHullHeightM) * 100)}cm_${variant}`);
  }
  return compactVisualId(`${entitySlug(vehicleName)}_visual_hs${APPLIED_HUMAN_SCALE}_${variant}`);
}

function visualPaths(modRoot, entityId) {
  const root = path.resolve(modRoot);
  const entityDirectory = path.join(
    root,
    'resource',
    'entity',
    '-vehicle',
    's2g',
    'development',
    entityId
  );
  return {
    root,
    entityDirectory,
    defPath: path.join(entityDirectory, `${entityId}.def`),
    mdlPath: path.join(entityDirectory, `${entityId}.mdl`),
    plyPath: path.join(entityDirectory, 'body.ply'),
    materialPath: path.join(entityDirectory, 's2g_vehicle.mtl'),
    manifestPath: path.join(root, 's2g-vehicle-visual.json')
  };
}

function pathFromEntityVfs(root, vfsPath) {
  const normalized = String(vfsPath || '').replace(/\\/g, '/').replace(/^\/+/, '');
  const prefix = 'entity/';
  if (!normalized.toLowerCase().startsWith(prefix)) return null;
  const relative = normalized.slice(prefix.length).split('/').filter(Boolean);
  return path.join(root, 'resource', 'entity', ...relative);
}

function stagedPlayableVisualPaths(root, visualManifest) {
  const playableManifestPath = path.join(root, 's2g-playable-manifest.json');
  if (!fs.existsSync(playableManifestPath)) return null;
  let playable;
  try {
    playable = JSON.parse(fs.readFileSync(playableManifestPath, 'utf8'));
  } catch (_error) {
    return null;
  }
  if (!playable || !playable.visual || playable.visual.entityId !== visualManifest.entityId) return null;
  const entityDirectory = pathFromEntityVfs(root, playable.paths && playable.paths.entityDirectoryVfs);
  if (!entityDirectory) return null;
  const modelName = playable.visual.modelVfs || `${visualManifest.entityId}.mdl`;
  return {
    root,
    entityDirectory,
    defPath: null,
    mdlPath: path.join(entityDirectory, modelName),
    plyPath: path.join(entityDirectory, 'body.ply'),
    materialPath: path.join(entityDirectory, 's2g_vehicle.mtl'),
    manifestPath: path.join(root, 's2g-vehicle-visual.json'),
    source: 'playable'
  };
}

function visualValidationPaths(root, manifest) {
  const development = visualPaths(root, manifest.entityId);
  if (fs.existsSync(development.mdlPath)) return { ...development, source: 'development' };
  return stagedPlayableVisualPaths(root, manifest) || { ...development, source: 'development_missing' };
}

function visualDefinition(entityId) {
  return `{game_entity
  {extension "${entityId}.mdl"}
}
`;
}

function visualModel(additionalBones = '', hullLiftGem = 0, riggedHull = '', volumes = '', rootAnimation = '') {
  const extra = additionalBones
    ? `${additionalBones.split(/\r?\n/).map((line) => `    ${line}`).join('\n')}\n`
    : '';
  const animation = rootAnimation
    ? `${rootAnimation.split(/\r?\n/).map((line) => `  ${line}`).join('\n')}\n`
    : '';
  const lift = Number(hullLiftGem) || 0;
  const hullVisual = riggedHull
    ? riggedHull.split(/\r?\n/).map((line) => `    ${line}`).join('\n')
    : lift > 0
    ? `    {bone "s2g_hull_visual"
      {Position 0 0 ${lift}}
      {VolumeView "body.ply"}
    }`
    : '    {VolumeView "body.ply"}';
  return `{skeleton
${animation}
  {bone "basis"
  {bone "body"
    {parameters "id=body;"}
    {orientation
      1  0  0
      0 -1  0
      0  0  1
    }
${hullVisual}
${extra}  }
  }
}
${volumes}
`;
}

function weaponAnimationFragment(weaponAnimations) {
  if (!weaponAnimations || !weaponAnimations.enabled) return '';
  // Do not emit a borrowed vanilla fire sequence here. GoH fire.anm files are
  // authored for exact bone names and can contain body/turret tracks; copying
  // one from another tank can corrupt the whole vehicle after the first shot.
  return '';
}

function copyDefaultWeaponAnimations(gohInstall, entityDirectory, sprocketWeapons) {
  return {
    enabled: false,
    references: [],
    method: 'disabled: vanilla fire.anm is vehicle-specific and can animate unrelated body bones',
    planned: 'generate a converter-authored recoil animation per cannon bone instead of copying a vanilla one'
  };
}

function boundsCenter(bounds) {
  return bounds.min.map((value, axis) => (Number(value) + Number(bounds.max[axis])) / 2);
}

function boxVolume(name, bone, bounds) {
  return [
    `{volume "${name}"`,
    `  {box ${bounds.size.join(' ')}}`,
    `  {bone "${bone}"}`,
    `  {Position ${boundsCenter(bounds).join(' ')}}`,
    '}'
  ].join('\n');
}

function polyhedronVolume(name, bone, fileName) {
  return [
    `{volume "${name}"`,
    `  {polyhedron "${fileName}"}`,
    `  {bone "${bone}"}`,
    '}'
  ].join('\n');
}

function writeRiggedArmorVolumes(riggedGeometry, entityDirectory) {
  if (!riggedGeometry) return {};
  const definitions = {
    hull: { fileName: 'body_s2g.vol', volumeName: 'body_s2g', bone: 'body' },
    turret: { fileName: 'turret_s2g.vol', volumeName: 'turret_s2g', bone: 'turret' },
    gun_mount: { fileName: 'mantlet_s2g.vol', volumeName: 'mantlet_s2g', bone: 'gun_rot' }
  };
  const result = {};
  for (const part of riggedGeometry.parts) {
    const definition = definitions[part.id];
    if (!definition) continue;
    fs.writeFileSync(path.join(entityDirectory, definition.fileName), encodeVolume(part.mesh));
    result[part.id] = {
      ...definition,
      bone: definition.bone,
      vertexCount: part.mesh.vertices.length,
      triangleCount: part.mesh.indices.length / 3,
      bounds: part.mesh.statistics.bounds
    };
  }
  return result;
}

function riggedVolumeFragment(
  riggedGeometry,
  runningGear,
  sprocketWeapons,
  armorPolyhedra = {},
  damageModules = null,
  spareArmor = null
) {
  if (!riggedGeometry) return { fragment: '', volumes: [] };
  const parts = new Map(riggedGeometry.parts.map((part) => [part.id, part]));
  const definitions = [];
  const volumes = [];
  const addBox = (name, bone, bounds, role) => {
    if (!bounds) return;
    if (armorPolyhedra?.multi && role.startsWith('armor_')) {
      // Only emit collision for real parts. A hull gun can lack a separate
      // mantlet or turret. Keep each box in its own moving bone's space.
      const points = armorPolyhedra.seats.filter(s => s.parentBone === bone).map(s => s.localPositionGem);
      const cutout = points.length && crewCutoutForBounds(points,bounds,armorPolyhedra.gemScale);
      const segments = cutout ? splitBoundsAroundOpenCutout(bounds,cutout) : [{bounds}];
      for (const segment of segments) {
        const id = cutout ? name + '_open_' + segment.suffix : name;
        definitions.push(boxVolume(id,bone,segment.bounds));
        volumes.push({name:id,bone,shape:'box',role,bounds:segment.bounds,
          optimization:cutout ? 'crew_cutout_bounds' : 'component_bounds'});
      }
      return;
    }
    definitions.push(boxVolume(name, bone, bounds));
    volumes.push({ name, bone, shape: 'box', role, bounds });
  };
  const addArmor = (partId, name, bone, bounds, role) => {
    const polyhedron = armorPolyhedra && armorPolyhedra[partId];
    if (!polyhedron) {
      addBox(name, bone, bounds, role);
      return;
    }
    definitions.push(polyhedronVolume(name, bone, polyhedron.fileName));
    volumes.push({
      name,
      bone,
      shape: 'polyhedron',
      role,
      fileName: polyhedron.fileName,
      vertexCount: polyhedron.vertexCount,
      triangleCount: polyhedron.triangleCount,
      bounds
    });
  };
  const hull = parts.get('hull');
  const turret = parts.get('turret');
  const gunMount = parts.get('gun_mount');
  if (armorPolyhedra && Array.isArray(armorPolyhedra.volumes) && armorPolyhedra.volumes.length) {
    for (const volume of armorPolyhedra.volumes) {
      if (volume.shape === 'box') definitions.push(boxVolume(volume.name, volume.bone, volume.bounds));
      else definitions.push(polyhedronVolume(volume.name, volume.bone, volume.fileName));
      volumes.push({ ...volume });
    }
  } else {
    if (hull) addArmor('hull', 'body_s2g', 'body', hull.mesh.statistics.bounds, 'armor_hull');
    if (turret) addArmor('turret', 'turret_s2g', 'turret', turret.mesh.statistics.bounds, 'armor_turret');
    if (gunMount) addArmor('gun_mount', 'mantlet_s2g', 'gun_rot', gunMount.mesh.statistics.bounds, 'armor_mantlet');
    for (const part of riggedGeometry.parts.filter((entry) => /^turret_\d+$/.test(entry.id))) {
      addBox(part.id === 'turret_1' ? 'turret_s2g' : `${part.id}_s2g`, part.bone, part.mesh.statistics.bounds, 'armor_turret');
    }
    for (const part of riggedGeometry.parts.filter((entry) => /^gun_mount_\d+$/.test(entry.id))) {
      addBox(part.id === 'gun_mount_1' ? 'mantlet_s2g' : `mantlet_${part.gunIndex}_s2g`, part.bone, part.mesh.statistics.bounds, 'armor_mantlet');
    }
  }

  const track = runningGear && runningGear.profile && runningGear.profile.track;
  const lateral = runningGear && runningGear.profile && runningGear.profile.lateralPlacement;
  if (track && track.localBounds && lateral) {
    for (const [side, sign] of [['left', -1], ['right', 1]]) {
      const bounds = JSON.parse(JSON.stringify(track.localBounds));
      const shift = sign * Number(lateral.trackCenterM) * Number(runningGear.profile.gemScale);
      bounds.min[1] += shift;
      bounds.max[1] += shift;
      bounds.size = bounds.max.map((value, axis) => value - bounds.min[axis]);
      addBox(`track${side}`, 's2g_sprocket_running_gear', bounds, `track_${side}`);
    }
  }

  for (const module of damageModules && damageModules.modules || []) {
    const half = module.sizeGem.map((value) => Number(value) / 2);
    addBox(module.name, module.bone, {
      min: half.map((value) => -value),
      max: [...half],
      size: [...module.sizeGem]
    }, `internal_${module.component}`);
  }

  for (const module of spareArmor && spareArmor.modules || []) {
    if (!module || !module.bounds) continue;
    definitions.push(boxVolume(module.volumeName, module.bone, module.bounds));
    volumes.push({
      name: module.volumeName,
      bone: module.bone,
      shape: 'box',
      role: 'spare_armor',
      component: module.component,
      kind: module.kind,
      partGuid: module.partGuid,
      partName: module.partName,
      thicknessMm: module.thicknessMm,
      detachable: true,
      bounds: module.bounds
    });
  }

  if (sprocketWeapons) {
    const weaponVolumes = sprocketWeapons.profile.multiRig
      ? sprocketWeapons.profile.weapons
      : [{
          ...sprocketWeapons.profile.weapons[0],
          index: 1,
          modelBone: 'gun',
          bounds: sprocketWeapons.profile.bounds
        }];
    for (const weaponVolume of weaponVolumes) {
    const bounds = weaponVolume.bounds;
    const center = boundsCenter(bounds);
    const length = Number(bounds.size[0]);
    const radius = Math.max(Number(bounds.size[1]), Number(bounds.size[2])) / 2;
    definitions.push([
      `{volume "barrel${weaponVolume.index}"`,
      `  {cylinder ${radius} ${length}}`,
      `  {bone "${weaponVolume.modelBone}"}`,
      '  {matrix34',
      '    0 0 -1',
      '    0 1 0',
      '    1 0 0',
      `    ${center.join(' ')}`,
      '  }',
      '}'
    ].join('\n'));
    volumes.push({ name: `barrel${weaponVolume.index}`, bone: weaponVolume.modelBone, shape: 'cylinder', role: 'barrel', radius, length, center });
    const weapon = weaponVolume || {};
    const gemScale = Number(sprocketWeapons.profile.gemScale);
    const breechLength = Math.max(1, Number(weapon.breechLengthMm || 400) / 1000 * gemScale);
    const breechWidth = Math.max(1, Number(weapon.caliberMm || 75) / 1000 * gemScale * 3);
    const breechBounds = {
      min: [bounds.min[0] - breechLength, -breechWidth / 2, -breechWidth / 2],
      max: [bounds.min[0], breechWidth / 2, breechWidth / 2]
    };
    breechBounds.size = breechBounds.max.map((value, axis) => value - breechBounds.min[axis]);
    addBox(weaponVolume.index === 1 ? 'breech' : `breech${weaponVolume.index}`, weaponVolume.modelBone, breechBounds, 'breech');
    }
  }
  return { fragment: definitions.join('\n'), volumes };
}

function staticPlayableVolumeFragment(mesh, runningGear) {
  const definitions = [];
  const volumes = [];
  const addBox = (name, bone, bounds, role, extra = {}) => {
    if (!bounds) return;
    definitions.push(boxVolume(name, bone, bounds));
    volumes.push({ name, bone, shape: 'box', role, bounds, ...extra });
  };
  const hullBounds = mesh && mesh.statistics && mesh.statistics.bounds;
  addBox('body_s2g', 'body', hullBounds, 'armor_hull', { optimization: 'component_bounds' });

  const track = runningGear && runningGear.profile && runningGear.profile.track;
  const lateral = runningGear && runningGear.profile && runningGear.profile.lateralPlacement;
  if (track && track.localBounds && lateral) {
    for (const [side, sign] of [['left', -1], ['right', 1]]) {
      const bounds = JSON.parse(JSON.stringify(track.localBounds));
      const shift = sign * Number(lateral.trackCenterM) * Number(runningGear.profile.gemScale);
      bounds.min[1] += shift;
      bounds.max[1] += shift;
      bounds.size = bounds.max.map((value, axis) => value - bounds.min[axis]);
      addBox(`track${side}`, 's2g_sprocket_running_gear', bounds, `track_${side}`);
    }
  }

  return { fragment: definitions.join('\n'), volumes };
}

function crewEntryFragment(mesh, runningGear) {
  const scale = Number(mesh.statistics.scale);
  const lateral = runningGear && runningGear.profile && runningGear.profile.lateralPlacement;
  const trackOuter = lateral
    ? (Number(lateral.trackCenterM) + Number(lateral.beltHalfWidthM)) * scale
    : 0;
  const hullOuter = Math.max(
    Math.abs(Number(mesh.statistics.bounds.min[1])),
    Math.abs(Number(mesh.statistics.bounds.max[1]))
  );
  const side = Math.max(trackOuter, hullOuter) + 12;
  const x = (Number(mesh.statistics.bounds.min[0]) + Number(mesh.statistics.bounds.max[0])) / 2;
  return {
    fragment: [
      `{bone "emit0" {Position ${mesh.statistics.bounds.max[0] + 12} 0 0}}`,
      `{bone "emit1" {Position ${x} ${-side} 0}}`,
      `{bone "emit2" {Position ${x} ${side} 0}}`,
      `{bone "emit3" {Position ${mesh.statistics.bounds.min[0] - 12} 0 0}}`
    ].join('\n'),
    points: {
      emit0: [mesh.statistics.bounds.max[0] + 12, 0, 0],
      emit1: [x, -side, 0],
      emit2: [x, side, 0],
      emit3: [mesh.statistics.bounds.min[0] - 12, 0, 0]
    }
  };
}

const VISUAL_CREW_TEMPLATE_SLOTS = Object.freeze({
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

function visualCrewTemplateForRoles(crewCount, roleCounts) {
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

function visualCrewAssignments(seats) {
  const occupied = seats.filter((seat) => seat.occupied).slice(0, 7);
  const roleCounts = occupied.reduce((counts, seat) => {
    counts[seat.role] = (counts[seat.role] || 0) + 1;
    return counts;
  }, {});
  const template = visualCrewTemplateForRoles(occupied.length || 1, roleCounts);
  const available = [...(VISUAL_CREW_TEMPLATE_SLOTS[template] || VISUAL_CREW_TEMPLATE_SLOTS.crew_1_human)];
  const preferred = {
    driver: ['driver'],
    gunner: ['gunner'],
    loader: ['charger', 'charger2', 'charger3'],
    commander: ['commander'],
    radio_hull_gunner: ['gunner3'],
    assistant_loader: ['charger2', 'charger3', 'gunner3']
  };
  return new Map(occupied.map((seat) => {
    const choices = preferred[seat.role] || [];
    const place = choices.find((candidate) => available.includes(candidate)) || available[0] || `s2g_crew_${seat.objectVuid}`;
    if (available.includes(place)) available.splice(available.indexOf(place), 1);
    return [Number(seat.objectVuid), place];
  }));
}

const VISIBLE_CREW_MAX_LATERAL_OFFSET_M = 0.45;

function inwardVisibleCrewLocalPosition(localPosition, gohPlace, scale) {
  const result = [...localPosition];
  if (gohPlace === 'driver') return result;
  const maxLateralGem = VISIBLE_CREW_MAX_LATERAL_OFFSET_M * Number(scale || 1);
  if (Number.isFinite(maxLateralGem) && maxLateralGem > 0 &&
    Math.abs(Number(result[1])) > maxLateralGem) {
    result[1] = Math.sign(Number(result[1])) * maxLateralGem;
  }
  return result;
}

function crewSeatBoneFragment(vehicleIr, mesh, rig = null, rigPlan = null, hullLiftGem = 0) {
  const seats = (vehicleIr.crew && vehicleIr.crew.seats || [])
    .filter((seat) => seat.occupied && Number.isFinite(Number(seat.objectVuid)) &&
      (Array.isArray(seat.worldPositionM) || seat.transform && Array.isArray(seat.transform.positionM)));
  const placeBySeat = visualCrewAssignments(seats);
  const bodyBones = [];
  const turretBones = new Map();
  const metadata = [];
  const lift = Number(hullLiftGem) || 0;
  const scale = Number(mesh.statistics.scale);
  const turretPlans = rigPlan && Array.isArray(rigPlan.turrets) ? rigPlan.turrets : [];
  const primaryTurret = rig ? {
    bone: 'turret',
    pivotGem: rig.turretPivotGem
  } : null;
  const allTurrets = [
    ...turretPlans.filter(t=>!t.hullMount).map((turret) => ({ bone: turret.bone, pivotGem: turret.pivotGem, axes:turret.localAxes })),
    ...(primaryTurret ? [primaryTurret] : [])
  ].filter((turret) => Array.isArray(turret.pivotGem));

  const nearestTurret = (positionGem) => {
    if (!allTurrets.length) return null;
    return allTurrets
      .map((turret) => ({
        ...turret,
        distance: Math.hypot(
          Number(positionGem[0]) - Number(turret.pivotGem[0]),
          Number(positionGem[1]) - Number(turret.pivotGem[1])
        )
      }))
      .sort((left, right) => left.distance - right.distance)[0];
  };

  for (const seat of seats) {
    const sourcePosition = seat.worldPositionM || seat.transform.positionM;
    const sourcePositionGem = sprocketToGem(sourcePosition, scale);
    const positionGem = [...sourcePositionGem];
    positionGem[2] += lift;
    const gohPlace = placeBySeat.get(Number(seat.objectVuid)) || `s2g_crew_${Number(seat.objectVuid)}`;
    const bone = gohPlace;
    const turret = seat.inTurret ? nearestTurret(positionGem) : null;
    const targetBone = turret ? turret.bone : 'body';
    const rawLocalPosition = turret
      ? positionGem.map((value, axis) => Number(value) -
        (Number(turret.pivotGem[axis]) + (axis === 2 ? lift : 0)))
      : sourcePositionGem;
    const seatPosition = turret?.axes
      ? turret.axes.map(axis=>axis.reduce((sum,v,i)=>sum+v*rawLocalPosition[i],0))
      : rawLocalPosition;
    const localPosition = inwardVisibleCrewLocalPosition(seatPosition, gohPlace, scale);
    const fragment = [
      `{bone "${bone}"`,
      `  {Position ${localPosition.join(' ')}}`,
      '}'
    ].join('\n');
    if (turret) {
      if (!turretBones.has(turret.bone)) turretBones.set(turret.bone, []);
      turretBones.get(turret.bone).push(fragment);
    } else {
      bodyBones.push(fragment);
    }
    metadata.push({
      objectVuid: seat.objectVuid,
      sourceRole: seat.role,
      gohPlace,
      inTurret: Boolean(seat.inTurret),
      bone,
      parentBone: targetBone,
      positionGem,
      localPositionGem: localPosition
    });
  }

  const fragmentFor = (entries, indent = '') => entries
    .map((entry) => entry.split(/\r?\n/).map((line) => `${indent}${line}`).join('\n'))
    .join('\n');
  return {
    method: 'Sprocket occupied crew-seat positions exported as native GoH crew placement bones',
    seats: metadata,
    bodyFragment: fragmentFor(bodyBones, '  '),
    turretFragment: (bone) => fragmentFor(turretBones.get(bone) || [], '  '),
    count: metadata.length
  };
}

function exhaustOutletsFromAccessories(sprocketAccessories, hullLiftGem = 0) {
  const lift = Number(hullLiftGem) || 0;
  const profile = sprocketAccessories && sprocketAccessories.profile || {};
  const candidates = [
    ...(Array.isArray(profile.instances) ? profile.instances : []),
    ...(profile.internal && Array.isArray(profile.internal.instances) ? profile.internal.instances : [])
  ];
  const seen = new Set();
  return candidates
    .filter((instance) => instance && instance.role === 'body' && instance.exhaust &&
      Array.isArray(instance.exhaust.positionGem))
    .map((instance) => {
      const key = Number(instance.objectVuid);
      if (seen.has(key)) return null;
      seen.add(key);
      const position = instance.exhaust.positionGem.slice(0, 3).map(Number);
      position[2] = Number(position[2]) + lift;
      const forward = Array.isArray(instance.exhaust.forwardGem)
        ? instance.exhaust.forwardGem.slice(0, 3).map(Number)
        : [1, 0, 0];
      return {
        objectVuid: instance.objectVuid,
        partGuid: instance.partGuid,
        partName: instance.partName,
        positionGem: position,
        forwardGem: forward,
        worldPositionM: instance.exhaust.worldPositionM || null
      };
    })
    .filter(Boolean)
    .sort((left, right) => {
      const leftY = Number(left.positionGem[1]) || 0;
      const rightY = Number(right.positionGem[1]) || 0;
      if (Math.abs(leftY - rightY) > 1e-6) return leftY - rightY;
      return Number(left.objectVuid) - Number(right.objectVuid);
    });
}

function smokePointsFromExhaustOutlets(outlets, fallbackPoints) {
  const names = ['FXsmoke1', 'FXsmoke2', 'FXsmoke3', 'FXsmoke4'];
  if (!Array.isArray(outlets) || !outlets.length) {
    return Object.fromEntries(names.map((name) => [name, fallbackPoints[name]]));
  }
  const points = {};
  names.forEach((name, index) => {
    const outlet = outlets[index % outlets.length];
    points[name] = [...outlet.positionGem];
  });
  return points;
}

function damageEffectsFragment(mesh, riggedGeometry, rig, damageModules, hullLiftGem = 0, sprocketAccessories = null) {
  if (!riggedGeometry || !rig) return null;
  const lift = Number(hullLiftGem) || 0;
  const hull = riggedGeometry.parts.find((part) => part.id === 'hull');
  const turret = riggedGeometry.parts.find((part) => part.id === 'turret');
  if (!hull) return null;
  const hullBounds = hull.mesh.statistics.bounds;
  const turretBounds = turret ? turret.mesh.statistics.bounds : null;
  const engine = (damageModules && damageModules.modules || []).find((module) => module.component === 'engine');
  const hullCenter = boundsCenter(hullBounds);
  const turretLocalCenter = turretBounds ? boundsCenter(turretBounds) : [0, 0, 0];
  const turretCenter = turret
    ? turretLocalCenter.map((value, axis) =>
      Number(value) + Number(rig.turretPivotGem[axis]) + (axis === 2 ? lift : 0)
    )
    : rig.turretPivotGem.map((value, axis) => Number(value) + (axis === 2 ? lift : 0));
  const ring = rig.turretPivotGem.map((value, axis) => Number(value) + (axis === 2 ? lift : 0));
  const turretTop = turretBounds
    ? Number(rig.turretPivotGem[2]) + Number(turretBounds.max[2]) + lift
    : Number(rig.gunPivotGem[2]) + Math.max(2, Number(hullBounds.size[2]) * 0.12) + lift;
  const turretHalfWidth = turretBounds
    ? Number(turretBounds.size[1]) / 2
    : Math.max(2, Number(hullBounds.size[1]) * 0.12);
  const enginePoint = engine
    ? [...engine.positionGem]
    : [Number(hullBounds.min[0]) + Number(hullBounds.size[0]) * 0.2, hullCenter[1], Number(hullBounds.max[2]) + lift];
  const exhaustX = enginePoint[0];
  const exhaustY = Math.max(4, Number(hullBounds.size[1]) * 0.32);
  const exhaustZ = Number(hullBounds.max[2]) + lift;
  const trackXFront = Number(hullBounds.max[0]) - Number(hullBounds.size[0]) * 0.18;
  const trackXRear = Number(hullBounds.min[0]) + Number(hullBounds.size[0]) * 0.18;
  const trackY = Math.max(Math.abs(Number(mesh.statistics.bounds.min[1])), Math.abs(Number(mesh.statistics.bounds.max[1]))) + 2;
  const fallbackSmokePoints = {
    FXsmoke1: [exhaustX, -exhaustY, exhaustZ],
    FXsmoke2: [exhaustX, exhaustY, exhaustZ],
    FXsmoke3: [exhaustX - 4, -exhaustY, exhaustZ],
    FXsmoke4: [exhaustX - 4, exhaustY, exhaustZ]
  };
  const exhaustOutlets = exhaustOutletsFromAccessories(sprocketAccessories, lift);
  const smokePoints = smokePointsFromExhaustOutlets(exhaustOutlets, fallbackSmokePoints);
  const points = {
    FXfire1: enginePoint,
    FXfire3: [turretCenter[0], turretCenter[1] - turretHalfWidth * 0.42, turretTop],
    FXfire3_2: [turretCenter[0], turretCenter[1] + turretHalfWidth * 0.42, turretTop],
    FXfire4: ring,
    FXfire5: [hullCenter[0], hullCenter[1], Number(hullBounds.min[2]) + Number(hullBounds.size[2]) * 0.7 + lift],
    ...smokePoints,
    FXtraceL1: [trackXFront, -trackY, lift],
    FXtraceL2: [trackXRear, -trackY, lift],
    FXtraceR1: [trackXFront, trackY, lift],
    FXtraceR2: [trackXRear, trackY, lift],
    FXtraceM1: [trackXRear, 0, lift]
  };
  return {
    method: exhaustOutlets.length
      ? 'native tank fire and track-effect anchors derived from Sprocket bounds; exhaust smoke anchored to Sprocket exhaust part outputPosition'
      : 'native tank fire, exhaust and track-effect anchors derived from Sprocket bounds and modules',
    exhaustSource: exhaustOutlets.length ? 'Sprocket exhaust decoration outputPosition' : 'bounds fallback',
    exhaustOutlets,
    points,
    fragment: Object.entries(points)
      .map(([name, position]) => `{bone "${name}" {Position ${position.join(' ')}}}`)
      .join('\n')
  };
}

function combinedBounds(models) {
  const bounds = (models || []).map((model) => model && model.bounds).filter(Boolean);
  if (!bounds.length) return null;
  const min = [0, 1, 2].map((axis) => Math.min(...bounds.map((entry) => Number(entry.min[axis]))));
  const max = [0, 1, 2].map((axis) => Math.max(...bounds.map((entry) => Number(entry.max[axis]))));
  return { min, max, size: max.map((value, axis) => value - min[axis]) };
}

function clampModuleCenter(center, size, bounds) {
  return center.map((value, axis) => {
    const half = Number(size[axis]) / 2;
    const min = Number(bounds.min[axis]) + half;
    const max = Number(bounds.max[axis]) - half;
    if (min > max) return (Number(bounds.min[axis]) + Number(bounds.max[axis])) / 2;
    return Math.max(min, Math.min(max, Number(value)));
  });
}

function buildDamageModules(ir, mesh, riggedGeometry, sprocketAccessories, hullLiftGem = 0) {
  if (!riggedGeometry) return null;
  const hull = riggedGeometry.parts.find((part) => part.id === 'hull');
  if (!hull) return null;
  const lift = Number(hullLiftGem) || 0;
  const hullBounds = {
    min: [...hull.mesh.statistics.bounds.min],
    max: [...hull.mesh.statistics.bounds.max],
    size: [...hull.mesh.statistics.bounds.size]
  };
  hullBounds.min[2] += lift;
  hullBounds.max[2] += lift;
  const nodesById = new Map(ir.scene.nodes.map((node) => [node.objectVuid, node]));
  const nodeCenter = (node) => {
    const center = sprocketToGem(
      applyWorldTransform([0, 0, 0], node.objectVuid, nodesById),
      mesh.statistics.scale
    );
    center[2] += lift;
    return center;
  };
  const modules = [];
  const addNodeModule = (name, component, node, factors, minimum) => {
    if (!node) return;
    const sizeGem = hullBounds.size.map((value, axis) =>
      Math.max(Number(minimum[axis]), Number(value) * Number(factors[axis]))
    );
    const positionGem = clampModuleCenter(nodeCenter(node), sizeGem, hullBounds);
    modules.push({ name, bone: name, component, positionGem, sizeGem, sourceObjectVuid: node.objectVuid });
  };
  addNodeModule(
    'engine',
    'engine',
    ir.scene.nodes.find((node) => (node.componentKeys || []).includes('engine')),
    [0.28, 0.62, 0.45],
    [18, 16, 12]
  );
  addNodeModule(
    'transmission',
    'transmission',
    ir.scene.nodes.find((node) => (node.componentKeys || []).includes('transmission')),
    [0.18, 0.72, 0.30],
    [14, 18, 8]
  );

  let ammoIndex = 0;
  for (const node of ir.scene.nodes.filter((candidate) => (candidate.tags || []).includes('ammoRack'))) {
    ammoIndex += 1;
    const sizeGem = [12, 10, 10];
    modules.push({
      name: `ammo${ammoIndex}`,
      bone: `ammo${ammoIndex}`,
      component: 'ammo',
      positionGem: clampModuleCenter(nodeCenter(node), sizeGem, hullBounds),
      sizeGem,
      sourceObjectVuid: node.objectVuid
    });
  }

  let fuelIndex = 0;
  const fuelInstances = sprocketAccessories && sprocketAccessories.profile &&
    sprocketAccessories.profile.internal &&
    sprocketAccessories.profile.internal.instances.filter((instance) => /fueltank/i.test(instance.partName || '')) || [];
  for (const instance of fuelInstances) {
    const bounds = combinedBounds(instance.models);
    if (!bounds) continue;
    fuelIndex += 1;
    const sizeGem = bounds.size.map((value) => Math.max(2, Number(value)));
    const center = bounds.min.map((value, axis) => (Number(value) + Number(bounds.max[axis])) / 2);
    center[2] += lift;
    modules.push({
      name: `fuel${fuelIndex}`,
      bone: `fuel${fuelIndex}`,
      component: 'fuel',
      positionGem: clampModuleCenter(center, sizeGem, hullBounds),
      sizeGem,
      sourceObjectVuid: instance.objectVuid
    });
  }
  const representedFuelObjects = new Set(modules
    .filter((module) => module.component === 'fuel')
    .map((module) => Number(module.sourceObjectVuid)));
  for (const tank of ir.mobility && ir.mobility.fuelTanks || []) {
    if (representedFuelObjects.has(Number(tank.objectVuid))) continue;
    const node = nodesById.get(Number(tank.objectVuid));
    if (!node) continue;
    fuelIndex += 1;
    const sourceScale = Array.isArray(tank.transformScale) ? tank.transformScale.map(Number) : [1, 1, 1];
    const sizeGem = [
      Math.max(6, sourceScale[2] * 4),
      Math.max(6, sourceScale[0] * 8),
      Math.max(6, sourceScale[1] * 8)
    ];
    modules.push({
      name: `fuel${fuelIndex}`,
      bone: `fuel${fuelIndex}`,
      component: 'fuel',
      positionGem: clampModuleCenter(nodeCenter(node), sizeGem, hullBounds),
      sizeGem,
      sourceObjectVuid: tank.objectVuid,
      fallbackGeometry: 'Sprocket fuel-tank transform scale'
    });
  }

  const fragment = modules.map((module) => [
    `{bone "${module.bone}"`,
    module.component === 'engine' ? '  {parameters "id=engine;"}' : null,
    `  {Position ${module.positionGem.join(' ')}}`,
    '}'
  ].filter(Boolean).join('\n')).join('\n');
  return {
    method: 'Sprocket powertrain nodes, ammo-rack nodes and authored internal fuel-tank bounds',
    modules,
    fragment
  };
}

function normalizedDirection(vector) {
  const values = (Array.isArray(vector) ? vector : [1, 0, 0]).map(Number);
  const length = Math.hypot(...values);
  return length > 1e-8 ? values.map((value) => value / length) : [1, 0, 0];
}

function crossProduct(left, right) {
  return [
    left[1] * right[2] - left[2] * right[1],
    left[2] * right[0] - left[0] * right[2],
    left[0] * right[1] - left[1] * right[0]
  ];
}

const FLAME_FORESIGHT_MIN_FORWARD_OFFSET_GEM = 20;
const FLAME_FORESIGHT_DECORATION_CLEARANCE_GEM = 8;

function flameForesightForwardOffsetGem(weapon, muzzleLocal) {
  const configured = Math.max(0, Number(weapon && weapon.nativeForesightEmitterOffsetGem) || 0);
  const muzzleX = Array.isArray(muzzleLocal) ? Number(muzzleLocal[0]) : 0;
  const forwardExtent = Number(weapon && weapon.modelForwardExtentGem);
  const afterDecoration = Number.isFinite(forwardExtent) && Number.isFinite(muzzleX)
    ? forwardExtent - muzzleX + FLAME_FORESIGHT_DECORATION_CLEARANCE_GEM
    : 0;
  return Math.max(
    FLAME_FORESIGHT_MIN_FORWARD_OFFSET_GEM,
    configured,
    Number.isFinite(afterDecoration) ? afterDecoration : 0
  );
}

function nativeFlameForesightAliases(loadoutOverrides) {
  const aliases = new Map();
  const machineGuns = loadoutOverrides && Array.isArray(loadoutOverrides.machineGuns)
    ? loadoutOverrides.machineGuns
    : [];
  for (const entry of machineGuns) {
    if (String(entry && entry.kind || '').toLowerCase() === 'vehicle_flamethrower') {
      aliases.set(Number(entry.sourceObjectVuid), 'foresight4');
    }
  }
  return aliases;
}

function applyNativeWeaponVisualAliases(sprocketAccessories, loadoutOverrides) {
  if (!sprocketAccessories || !sprocketAccessories.profile) return sprocketAccessories;
  const aliases = nativeFlameForesightAliases(loadoutOverrides);
  if (!aliases.size) return sprocketAccessories;
  for (const instance of sprocketAccessories.profile.instances || []) {
    if (!instance.secondaryWeapon) continue;
    const alias = aliases.get(Number(instance.objectVuid));
    if (!alias) continue;
    instance.secondaryWeapon.nativeForesightAlias = alias;
    instance.secondaryWeapon.gohSetCategory = 'flame';
  }
  return sprocketAccessories;
}

function secondaryWeaponForesightFragment(sprocketAccessories, role, positionOffset = [0, 0, 0]) {
  const instances = sprocketAccessories && sprocketAccessories.profile &&
    sprocketAccessories.profile.instances || [];
  return instances
    .filter((instance) => instance.role === role && instance.secondaryWeapon)
    .map((instance) => {
      const weapon = instance.secondaryWeapon;
      const basis = Array.isArray(weapon.basis) && weapon.basis.length === 3
        ? weapon.basis.map(normalizedDirection)
        : (() => {
            const forward = normalizedDirection(weapon.forwardGem);
            const referenceUp = Math.abs(forward[2]) > 0.95 ? [0, 1, 0] : [0, 0, 1];
            const right = normalizedDirection(crossProduct(referenceUp, forward));
            return [forward, right, normalizedDirection(crossProduct(forward, right))];
          })();
      const muzzleLocal = Array.isArray(weapon.muzzlePositionLocalGem) && weapon.muzzlePositionLocalGem.length >= 3
        ? weapon.muzzlePositionLocalGem.slice(0, 3).map(Number)
        : [1, 0, 0];
      const safeMuzzleLocal = muzzleLocal.every((value) => Number.isFinite(value)) &&
          Math.hypot(...muzzleLocal) > 1e-6
        ? muzzleLocal
        : [0.1, 0, 0];
      const isFlameWeapon = String(weapon.gohSetCategory || '').toLowerCase() === 'flame';
      const flameEmitterOffsetGem = isFlameWeapon
        ? flameForesightForwardOffsetGem(weapon, safeMuzzleLocal)
        : 0;
      const nativeEmitterOffsetGem = Math.max(
        0,
        Number(weapon.nativeForesightEmitterOffsetGem) || 0,
        flameEmitterOffsetGem
      );
      // GoH flame FX starts with a wide particle volume. If the emitter is
      // exactly on the exported MG/flame decoration muzzle, the flame visually
      // intersects the decoration and can be blocked by the vehicle collision.
      // Move only flamethrower emitters clearly forward in the weapon-local
      // muzzle axis; normal MG/cannon sights keep their exact Sprocket muzzle.
      const emitterLocalForBone = (name) => {
        const offset = name === weapon.nativeForesightAlias
          ? nativeEmitterOffsetGem
          : 0;
        return offset > 0
          ? [safeMuzzleLocal[0] + offset, safeMuzzleLocal[1], safeMuzzleLocal[2]]
          : safeMuzzleLocal;
      };
      const position = weapon.positionGem.map((value, axis) =>
        Number(value) + Number(positionOffset[axis] || 0)
      );
      const foresightNames = [...new Set([
        weapon.foresightBone,
        weapon.nativeForesightAlias
      ].filter(Boolean))];
      const foresightBones = foresightNames.map((name) => [
        `    {bone "${name}"`,
        '      {matrix34',
        '        1 0 0',
        '        0 0 -1',
        '        0 1 0',
        `        ${emitterLocalForBone(name).join(' ')}`,
        '      }',
        '    }'
      ].join('\n'));
      return [
        `{bone revolute "${weapon.yawBone}"`,
        `  {limits ${weapon.yawLimitsDeg.join(' ')}}`,
        '  {speed 0.01}',
        '  {matrix34',
        `    ${basis[0].join(' ')}`,
        `    ${basis[1].join(' ')}`,
        `    ${basis[2].join(' ')}`,
        `    ${position.join(' ')}`,
        '  }',
        `  {bone revolute "${weapon.pitchBone}"`,
        `    {limits ${weapon.pitchLimitsDeg.join(' ')}}`,
        '    {speed 0.01}',
        '    {matrix34',
        '      1 0 0',
        '      0 0 1',
        '      0 -1 0',
        '      0 0 0',
        '    }',
        `    {bone "s2g_mgun${weapon.index}_model"`,
        '      {matrix34',
        '        1 0 0',
        '        0 0 -1',
        '        0 1 0',
        '        0 0 0',
        '      }',
        `      {VolumeView "${weapon.assetFileName}"}`,
        '    }',
        ...foresightBones,
        '  }',
        '}'
      ].join('\n');
    })
    .join('\n');
}

function smokeLauncherInstances(sprocketAccessories) {
  return (sprocketAccessories && sprocketAccessories.profile &&
    sprocketAccessories.profile.instances || [])
    .filter((instance) => /smoke.*launcher|launcher.*smoke/i.test(String(instance.partName || '')))
    .map((instance, launcherIndex) => ({ ...instance, launcherIndex }));
}

function smokeLauncherShotBones(sprocketAccessories) {
  const grenadesPerLauncher = 3;
  return smokeLauncherInstances(sprocketAccessories).flatMap((instance) =>
    Array.from({ length: grenadesPerLauncher }, (_unused, tubeIndex) => ({
      objectVuid: instance.objectVuid,
      role: instance.role,
      tubeIndex: tubeIndex + 1,
      bone: `smoke_shot${instance.launcherIndex * grenadesPerLauncher + tubeIndex + 1}`,
      fxBone: `fxsmoke_shot${instance.launcherIndex * grenadesPerLauncher + tubeIndex + 1}`
    }))
  );
}

function smokeLauncherBoneFragment(sprocketAccessories, role, positionOffset = [0, 0, 0]) {
  const launchers = smokeLauncherInstances(sprocketAccessories).filter((instance) =>
    instance.role === role && instance.surfaceAttachment &&
    Array.isArray(instance.surfaceAttachment.positionGem) &&
    Array.isArray(instance.surfaceAttachment.surfaceNormalGem)
  );
  const grenadesPerLauncher = 3;
  return launchers.map((instance) => {
    const forward = normalizedDirection(instance.surfaceAttachment.surfaceNormalGem);
    const referenceUp = Math.abs(forward[2]) > 0.95 ? [0, 1, 0] : [0, 0, 1];
    const right = normalizedDirection(crossProduct(referenceUp, forward));
    const up = normalizedDirection(crossProduct(forward, right));
    const basePosition = instance.surfaceAttachment.positionGem.map((value, axis) =>
      Number(value) + Number(positionOffset[axis] || 0)
    );
    return Array.from({ length: grenadesPerLauncher }, (_unused, tubeIndex) => {
      const shotIndex = instance.launcherIndex * grenadesPerLauncher + tubeIndex + 1;
      const lateralOffset = (tubeIndex - 1) * 0.12;
      const center = basePosition.map((value, axis) => value + right[axis] * lateralOffset);
      const shotPosition = center.map((value, axis) => value + forward[axis] * 0.25);
      const fxPosition = center.map((value, axis) => value + forward[axis] * 0.05);
      const matrix = (position) => [
        '  {matrix34',
        `    ${forward.join(' ')}`,
        `    ${right.join(' ')}`,
        `    ${up.join(' ')}`,
        `    ${position.join(' ')}`,
        '  }'
      ].join('\n');
      return [
        `{bone "smoke_shot${shotIndex}"`,
        matrix(shotPosition),
        '}',
        `{bone "fxsmoke_shot${shotIndex}"`,
        matrix(fxPosition),
        '}'
      ].join('\n');
    }).join('\n');
  }).join('\n');
}

function assetFileNames(asset) {
  if (!asset) return [];
  if (Array.isArray(asset.files) && asset.files.length) {
    return asset.files.map((file) => file && file.fileName).filter(Boolean);
  }
  return asset.fileName ? [asset.fileName] : [];
}

function volumeViewsForAsset(asset, indent = '') {
  const files = assetFileNames(asset);
  if (!files.length) return null;
  return files.map((fileName) => `${indent}{VolumeView "${fileName}"}`).join('\n');
}

function volumeViewsForAssets(assets, indent = '') {
  if (!assets) return null;
  const lines = Object.keys(assets)
    .sort()
    .map((role) => volumeViewsForAsset(assets[role], indent))
    .filter(Boolean);
  return lines.length ? lines.join('\n') : null;
}

function spareArmorFragmentsForRole(sprocketAccessories, role, indent = '') {
  const fragments = sprocketAccessories &&
    sprocketAccessories.spareArmor &&
    sprocketAccessories.spareArmor.fragmentsByRole &&
    sprocketAccessories.spareArmor.fragmentsByRole[role] || [];
  if (!fragments.length) return null;
  return fragments.map((fragment) =>
    fragment.split(/\r?\n/).map((line) => `${indent}${line}`).join('\n')
  ).join('\n');
}

function spareArmorFragmentsForAllRoles(sprocketAccessories, indent = '') {
  const byRole = sprocketAccessories &&
    sprocketAccessories.spareArmor &&
    sprocketAccessories.spareArmor.fragmentsByRole || {};
  const fragments = Object.keys(byRole)
    .sort()
    .flatMap((role) => byRole[role] || []);
  if (!fragments.length) return null;
  return fragments.map((fragment) =>
    fragment.split(/\r?\n/).map((line) => `${indent}${line}`).join('\n')
  ).join('\n');
}

function muzzleBoneNames(index) {
  const resolved = Math.max(1, Math.round(Number(index) || 1));
  const names = [`muzzle${resolved}`];
  if (resolved === 1) names.unshift('muzzle');
  return names;
}

function cannonMuzzleBoneFragment(muzzle, indent = '') {
  if (!muzzle || !Array.isArray(muzzle.positionGem)) return '';
  const position = muzzle.positionGem.join(' ');
  const bones = [
    muzzle.foresightBone
      ? `${indent}{bone "${muzzle.foresightBone}"\n${indent}  {Position ${position}}\n${indent}}`
      : null,
    ...muzzleBoneNames(muzzle.index).map((bone) =>
      `${indent}{bone "${bone}"\n${indent}  {Position ${position}}\n${indent}}`
    )
  ].filter(Boolean);
  return bones.join('\n');
}

function staticHullFragment(
  sprocketAccessories = null,
  sprocketTextures = null,
  hullLiftGem = 0,
  crewSeatBones = null
) {
  const lift = Number(hullLiftGem) || 0;
  const decals = (sprocketTextures && sprocketTextures.instances || [])
    .map((instance) => `  {VolumeView "${instance.fileName}"}`).join('\n');
  return [
    '{bone "s2g_hull_visual"',
    `  {Position 0 0 ${lift}}`,
    '  {VolumeView "body.ply"}',
    volumeViewsForAssets(sprocketAccessories && sprocketAccessories.assets, '  '),
    spareArmorFragmentsForAllRoles(sprocketAccessories, '  '),
    volumeViewsForAssets(sprocketAccessories && sprocketAccessories.internalAssets, '  '),
    crewSeatBones && crewSeatBones.bodyFragment,
    decals,
    '}',
    secondaryWeaponForesightFragment(sprocketAccessories, 'body', [0, 0, lift]),
    smokeLauncherBoneFragment(sprocketAccessories, 'body', [0, 0, lift])
  ].filter(Boolean).join('\n');
}

function riggedHullFragment(
  rig,
  riggedGeometry,
  sprocketWeapons,
  sprocketAccessories = null,
  sprocketTextures = null,
  hullLiftGem = 0,
  crewSeatBones = null,
  auxiliaryRigPlan = null
) {
  if (!rig || !riggedGeometry) return '';
  const parts = new Map(riggedGeometry.parts.map((part) => [part.id, part]));
  const hull = parts.get('hull');
  const turret = parts.get('turret');
  const gunMount = parts.get('gun_mount');
  if (!hull) return '';
  const cannonForesights = sprocketWeapons
    ? (sprocketWeapons.profile.muzzles || [{
        index: 1,
        foresightBone: 'foresight1',
        positionGem: sprocketWeapons.profile.muzzlePositionGem
      }]).map((muzzle) => cannonMuzzleBoneFragment(muzzle, '      ')).join('\n')
    : '';
  const gunBone = sprocketWeapons ? [
    '    {bone "gun"',
    '      {parameters "id=gun;"}',
    `      {VolumeView "${sprocketWeapons.references[0]}"}`,
    cannonForesights,
    '    }'
  ].join('\n') : '';
  const mantletView = gunMount ? `    {VolumeView "${gunMount.fileName}"}` : '';
  const gunVolumes = [
    mantletView,
    volumeViewsForAsset(sprocketAccessories && sprocketAccessories.assets.gun, '    '),
    volumeViewsForAsset(sprocketAccessories && sprocketAccessories.internalAssets.gun, '    '),
    spareArmorFragmentsForRole(sprocketAccessories, 'gun', '    '),
    secondaryWeaponForesightFragment(sprocketAccessories, 'gun'),
    smokeLauncherBoneFragment(sprocketAccessories, 'gun'),
    ...(sprocketTextures && sprocketTextures.instances || [])
      .filter((instance) => instance.role === 'gun')
      .map((instance) => `    {VolumeView "${instance.fileName}"}`),
    gunBone
  ].filter(Boolean).join('\n');
  const bodyAccessories = volumeViewsForAsset(sprocketAccessories && sprocketAccessories.assets.body, '  ');
  const turretAccessories = volumeViewsForAsset(sprocketAccessories && sprocketAccessories.assets.turret, '  ');
  const bodySpareArmor = spareArmorFragmentsForRole(sprocketAccessories, 'body', '  ');
  const turretSpareArmor = spareArmorFragmentsForRole(sprocketAccessories, 'turret', '  ');
  const bodyInternals = volumeViewsForAsset(sprocketAccessories && sprocketAccessories.internalAssets.body, '  ');
  const turretInternals = volumeViewsForAsset(sprocketAccessories && sprocketAccessories.internalAssets.turret, '  ');
  const lift = Number(hullLiftGem) || 0;
  const bodySecondaryWeapons = secondaryWeaponForesightFragment(sprocketAccessories, 'body', [0, 0, lift]);
  const turretSecondaryWeapons = secondaryWeaponForesightFragment(sprocketAccessories, 'turret');
  const bodySmokeLaunchers = smokeLauncherBoneFragment(sprocketAccessories, 'body', [0, 0, lift]);
  const turretSmokeLaunchers = smokeLauncherBoneFragment(sprocketAccessories, 'turret');
  const bodyDecals = (sprocketTextures && sprocketTextures.instances || [])
    .filter((instance) => instance.role === 'body')
    .map((instance) => `{VolumeView "${instance.fileName}"}`).join('\n');
  const turretDecals = (sprocketTextures && sprocketTextures.instances || [])
    .filter((instance) => instance.role === 'turret')
    .map((instance) => `  {VolumeView "${instance.fileName}"}`).join('\n');
  const auxiliaryTurretBlocks = auxiliaryRigPlan && Array.isArray(auxiliaryRigPlan.turrets)
    ? auxiliaryRigPlan.turrets
      .filter((auxTurret) => auxTurret && Array.isArray(auxTurret.guns) && auxTurret.guns.length === 0)
      .map((auxTurret) => {
        const role = `turret_${auxTurret.index}`;
        const part = parts.get(role);
        const decals = (sprocketTextures && sprocketTextures.instances || [])
          .filter((instance) => instance.role === role)
          .map((instance) => `  {VolumeView "${instance.fileName}"}`).join('\n');
        return [
          `{bone revolute "${auxTurret.bone}"`,
          `  {parameters "id=${auxTurret.bone};"}`,
          `  {limits ${auxTurret.traverseDeg.min} ${auxTurret.traverseDeg.max}}`,
          '  {speed 0.007}',
          `  {Position ${[
            Number(auxTurret.pivotGem[0]),
            Number(auxTurret.pivotGem[1]),
            Number(auxTurret.pivotGem[2]) + lift
          ].join(' ')}}`,
          part ? `  {VolumeView "${part.fileName}"}` : null,
          volumeViewsForAsset(sprocketAccessories && sprocketAccessories.assets[role], '  '),
          volumeViewsForAsset(sprocketAccessories && sprocketAccessories.internalAssets[role], '  '),
          spareArmorFragmentsForRole(sprocketAccessories, role, '  '),
          crewSeatBones && crewSeatBones.turretFragment(auxTurret.bone),
          secondaryWeaponForesightFragment(sprocketAccessories, role),
          smokeLauncherBoneFragment(sprocketAccessories, role),
          decals,
          '}'
        ].filter(Boolean).join('\n');
      }).join('\n')
    : '';
  const gunPosition = rig.gunPositionInTurretGem;
  const turretView = turret ? `  {VolumeView "${turret.fileName}"}` : null;
  const turretPosition = [...rig.turretPivotGem];
  turretPosition[2] = Number(turretPosition[2]) + lift;
  return [
    '{bone "s2g_hull_visual"',
    `  {Position 0 0 ${lift}}`,
    `  {VolumeView "${hull.fileName}"}`,
    bodyAccessories,
    bodySpareArmor,
    bodyInternals,
    crewSeatBones && crewSeatBones.bodyFragment,
    bodyDecals && bodyDecals.split(/\r?\n/).map((line) => `  ${line}`).join('\n'),
    '}',
    bodySecondaryWeapons,
    bodySmokeLaunchers,
    '{bone revolute "turret"',
    '  {parameters "id=turret;"}',
    '  {speed 0.007}',
    `  {Position ${turretPosition.join(' ')}}`,
    turretView,
    turretAccessories,
    turretSpareArmor,
    turretInternals,
    crewSeatBones && crewSeatBones.turretFragment('turret'),
    turretSecondaryWeapons,
    turretSmokeLaunchers,
    turretDecals,
    '  {bone revolute "gun_rot"',
    '    {parameters "id=mantlet;"}',
    `    {limits ${rig.elevationDeg.min} ${rig.elevationDeg.max}}`,
    '    {speed 0.008}',
    '    {matrix34',
    '      1 0 0',
    '      0 0 1',
    '      0 -1 0',
    `      ${gunPosition.join(' ')}`,
    '    }',
    gunVolumes,
    '  }',
    '}',
    auxiliaryTurretBlocks
  ].filter((line) => line !== '' && line !== null).join('\n');
}

function multiRiggedHullFragment(
  rigPlan,
  riggedGeometry,
  sprocketWeapons,
  sprocketAccessories = null,
  sprocketTextures = null,
  hullLiftGem = 0,
  crewSeatBones = null
) {
  if (!rigPlan || !riggedGeometry) return '';
  const parts = new Map(riggedGeometry.parts.map((part) => [part.id, part]));
  const hull = parts.get('hull');
  if (!hull) return '';
  const weaponByIndex = new Map((sprocketWeapons && sprocketWeapons.profile &&
    sprocketWeapons.profile.weapons || [])
    .map((weapon) => [Number(weapon.index), weapon]));
  const bodyDecals = (sprocketTextures && sprocketTextures.instances || [])
    .filter((instance) => instance.role === 'body')
    .map((instance) => `{VolumeView "${instance.fileName}"}`).join('\n');
  const lift = Number(hullLiftGem) || 0;
  const turretBlocks = rigPlan.turrets.map((turret) => {
    const turretPart = parts.get(`turret_${turret.index}`);
    const turretRole = `turret_${turret.index}`;
    const gunBlock = (gun, weapon = null) => {
      const gunPart = parts.get(`gun_mount_${gun.globalIndex}`);
      const gunRole = `gun_${gun.globalIndex}`;
      const elevation = gun.elevationDeg || { min: -10, max: 25 };
      return [
        `  {bone revolute "${gun.bone}"`,
        `    {parameters "id=${gun.modelBone};"}`,
        `    {limits ${elevation.min} ${elevation.max}}`,
        '    {speed 0.008}',
        '    {matrix34',
        ...(gun.axesInTurret || [[1,0,0],[0,0,1],[0,-1,0]]).map(axis => '      ' + axis.join(' ')),
        `      ${(gun.pivotInTurretGem || [0, 0, 0]).join(' ')}`,
        '    }',
        gunPart ? `    {VolumeView "${gunPart.fileName}"}` : null,
        volumeViewsForAsset(sprocketAccessories && sprocketAccessories.assets[gunRole], '    '),
        volumeViewsForAsset(sprocketAccessories && sprocketAccessories.internalAssets[gunRole], '    '),
        spareArmorFragmentsForRole(sprocketAccessories, gunRole, '    '),
        secondaryWeaponForesightFragment(sprocketAccessories, gunRole),
        smokeLauncherBoneFragment(sprocketAccessories, gunRole),
        weapon ? `    {bone "${gun.modelBone}"` : null,
        weapon ? `      {parameters "id=${gun.modelBone};"}` : null,
        weapon ? `      {VolumeView "${weapon.fileName}"}` : null,
        weapon ? cannonMuzzleBoneFragment({
          index: gun.globalIndex,
          foresightBone: gun.foresightBone,
          positionGem: weapon.muzzlePositionGem
        }, '      ') : null,
        weapon ? '    }' : null,
        '  }'
      ].filter(Boolean).join('\n');
    };
    const gunBlocks = [
      ...turret.guns.map((gun) => gunBlock(gun, weaponByIndex.get(Number(gun.globalIndex)))),
      ...(turret.mounts || []).map((mount) => gunBlock(mount))
    ].join('\n');
    return [
      `{bone revolute "${turret.bone}"`,
      `  {parameters "id=${turret.bone};"}`,
      `  {limits ${turret.traverseDeg.min} ${turret.traverseDeg.max}}`,
      '  {speed 0.007}',
      turret.localAxes ? `  {orientation ${turret.localAxes.flat().join(' ')}}` : null,
      `  {Position ${[
        Number(turret.pivotGem[0]),
        Number(turret.pivotGem[1]),
        Number(turret.pivotGem[2]) + lift
      ].join(' ')}}`,
      turretPart ? `  {VolumeView "${turretPart.fileName}"}` : null,
      volumeViewsForAsset(sprocketAccessories && sprocketAccessories.assets[turretRole], '  '),
      volumeViewsForAsset(sprocketAccessories && sprocketAccessories.internalAssets[turretRole], '  '),
      spareArmorFragmentsForRole(sprocketAccessories, turretRole, '  '),
      crewSeatBones && crewSeatBones.turretFragment(turret.bone),
      secondaryWeaponForesightFragment(sprocketAccessories, turretRole),
      smokeLauncherBoneFragment(sprocketAccessories, turretRole),
      gunBlocks,
      '}'
    ].filter(Boolean).join('\n');
  }).join('\n');
  return [
    '{bone "s2g_hull_visual"',
    `  {Position 0 0 ${lift}}`,
    `  {VolumeView "${hull.fileName}"}`,
    volumeViewsForAsset(sprocketAccessories && sprocketAccessories.assets.body, '  '),
    volumeViewsForAsset(sprocketAccessories && sprocketAccessories.internalAssets.body, '  '),
    spareArmorFragmentsForRole(sprocketAccessories, 'body', '  '),
    crewSeatBones && crewSeatBones.bodyFragment,
    bodyDecals && bodyDecals.split(/\r?\n/).map((line) => `  ${line}`).join('\n'),
    '}',
    secondaryWeaponForesightFragment(sprocketAccessories, 'body', [0, 0, lift]),
    smokeLauncherBoneFragment(sprocketAccessories, 'body', [0, 0, lift]),
    turretBlocks
  ].filter(Boolean).join('\n');
}

function visualMaterial() {
  return `{material bump
  {diffuse "$/_vehicle/m24_chaffee"}
  {bump "$/_vehicle/m24_chaffee_bp"}
  {specular "$/_vehicle/m24_chaffee_sp"}
  {color "205 220 150 255"}
}
`;
}

function mainHullHalfWidthM(mesh) {
  const hull = mesh.structures.find((structure) => structure.role === 'hull' && structure.vertexCount > 0);
  if (!hull) throw new Error('Generated vehicle mesh contains no main hull structure.');
  const vertices = mesh.vertices.slice(hull.vertexStart, hull.vertexStart + hull.vertexCount);
  const halfWidthGem = Math.max(...vertices.map((vertex) => Math.abs(Number(vertex.position[1]))));
  return halfWidthGem / mesh.statistics.scale;
}

function loadoutCrewVisibilityOverrideStats(loadoutOverrides) {
  const entries = Array.isArray(loadoutOverrides && loadoutOverrides.crewVisibility)
    ? loadoutOverrides.crewVisibility
    : Array.isArray(loadoutOverrides && loadoutOverrides.crew)
      ? loadoutOverrides.crew
      : [];
  return {
    explicitCount: entries.filter(Boolean).length,
    visibleCount: entries.filter((entry) => entry && entry.visible === true).length,
    hiddenCount: entries.filter((entry) => entry && entry.visible === false).length
  };
}

function loadoutVisibleCrewObjectVuids(loadoutOverrides) {
  const entries = Array.isArray(loadoutOverrides && loadoutOverrides.crewVisibility)
    ? loadoutOverrides.crewVisibility
    : Array.isArray(loadoutOverrides && loadoutOverrides.crew)
      ? loadoutOverrides.crew
      : [];
  return entries
    .filter((entry) => entry && entry.visible === true && Number.isFinite(Number(entry.objectVuid)))
    .map((entry) => Number(entry.objectVuid));
}

function fightingCompartmentCollisionProfile(vehicleIr, primaryRig, loadoutOverrides) {
  const occupiedSeats = (vehicleIr.crew && vehicleIr.crew.seats || []).filter((seat) => seat.occupied);
  const nonDriverSeats = occupiedSeats.filter((seat) => String(seat.role || '').toLowerCase() !== 'driver');
  const nonTurretCrew = nonDriverSeats.filter((seat) => seat.inTurret !== true);
  const visibilityOverrides = loadoutCrewVisibilityOverrideStats(loadoutOverrides);
  const rigProfile = String(primaryRig && primaryRig.profile || '').toUpperCase();
  const hasTurretStructure = (vehicleIr.structures || []).some((structure) => structure.role === 'turret');
  const hasGunMountStructure = (vehicleIr.structures || []).some((structure) => structure.role === 'gun_mount');
  const casemateLike = rigProfile.includes('CASEMATE') || (!hasTurretStructure && hasGunMountStructure);
  const reasons = [];
  let crewCutoutObjectVuids = [];
  if (visibilityOverrides.visibleCount > 0) reasons.push('explicit visible crew override');
  if (rigProfile !== 'MULTI_TURRET' && visibilityOverrides.explicitCount === 0 && casemateLike && nonTurretCrew.length > 0) {
    reasons.push('non-driver crew in casemate/body fighting compartment');
    crewCutoutObjectVuids = nonTurretCrew.map((seat) => Number(seat.objectVuid)).filter(Number.isFinite);
  } else if (visibilityOverrides.visibleCount > 0) {
    const explicit = loadoutVisibleCrewObjectVuids(loadoutOverrides);
    crewCutoutObjectVuids = explicit.length
      ? explicit
      : nonDriverSeats.map((seat) => Number(seat.objectVuid)).filter(Number.isFinite);
  }
  const open = reasons.length > 0;
  return {
    mode: open ? 'crew_cutout_bounds' : 'component_bounds',
    openFightingCompartment: open,
    method: open
      ? 'geometry/crew heuristic: preserve ballistic openings with optimized crew cutout bounds'
      : 'optimized closed component bounds for fully protected vehicles',
    reasons,
    rigProfile: primaryRig && primaryRig.profile || null,
    occupiedCrewCount: occupiedSeats.length,
    nonDriverCrewCount: nonDriverSeats.length,
    nonTurretCrewCount: nonTurretCrew.length,
    crewCutoutObjectVuids,
    explicitCrewVisibilityOverrideCount: visibilityOverrides.explicitCount,
    visibleCrewOverrideCount: visibilityOverrides.visibleCount,
    hiddenCrewOverrideCount: visibilityOverrides.hiddenCount,
    hasTurretStructure,
    hasGunMountStructure,
    physicalCollision: 'unchanged visual hull/running gear volumes for movement and contact',
    ballisticCollision: open
      ? 'optimized hull/turret bounds split around visible crew voids; no closed armor over the open compartment'
      : 'component hull/turret/mantlet bounds routed to native durability'
  };
}

function enrichBallisticCollisionProfile(profile, physicalVolumes) {
  const volumes = Array.isArray(physicalVolumes && physicalVolumes.volumes)
    ? physicalVolumes.volumes
    : [];
  const armorVolumes = volumes.filter((volume) => String(volume.role || '').startsWith('armor_'));
  const exactPlateVolumes = armorVolumes.filter((volume) => volume.shape === 'polyhedron' && volume.fileName);
  const optimizedGlobalVolumes = armorVolumes.filter((volume) =>
    ['component_bounds', 'component_merged'].includes(volume.optimization)
  );
  const crewCutoutVolumes = armorVolumes.filter((volume) => volume.optimization === 'crew_cutout_bounds');
  return {
    ...profile,
    volumeCounts: {
      totalPhysical: volumes.length,
      ballisticArmor: armorVolumes.length,
      exactPlatePrisms: exactPlateVolumes.length,
      optimizedGlobalArmor: optimizedGlobalVolumes.length,
      crewCutoutArmor: crewCutoutVolumes.length
    },
    debugViews: {
      physical: volumes.filter((volume) => !String(volume.role || '').startsWith('armor_')).map((volume) => volume.name),
      ballistic: armorVolumes.map((volume) => volume.name),
      crewHitboxes: 'native GoH crew entities placed on generated Sprocket seat bones',
      openings: profile.openFightingCompartment
        ? 'preserved by splitting optimized armor bounds around the visible crew cutout'
        : 'not detected'
    },
    warnings: profile.openFightingCompartment && !crewCutoutVolumes.length
      ? ['open fighting compartment has no optimized crew cutout armor volumes']
      : []
  };
}

function atlasZoneForRigPart(part) {
  if (/^turret(?:_|$)/.test(part.id)) return 'turret';
  if (/^gun_mount(?:_|$)/.test(part.id)) return 'gun';
  return 'hull';
}

function skinTemplateGroupForRigPart(part) {
  if (!part) return 'chassis';
  if (/^turret(?:_|$)/.test(part.id)) {
    const index = Number(part.turretIndex) > 0 ? Number(part.turretIndex) : 1;
    return `turret_${String(index).padStart(2, '0')}`;
  }
  if (/^gun_mount(?:_|$)/.test(part.id)) {
    const index = Number(part.turretIndex) > 0 ? Number(part.turretIndex) : 1;
    return `turret_${String(index).padStart(2, '0')}`;
  }
  return 'chassis';
}

function skinTemplateMeshesForVisual(mesh, riggedGeometry) {
  if (riggedGeometry && Array.isArray(riggedGeometry.parts) && riggedGeometry.parts.length) {
    return riggedGeometry.parts.map((part) => ({
      group: skinTemplateGroupForRigPart(part),
      label: part.id,
      role: part.bone,
      fileName: part.fileName,
      mesh: part.mesh
    }));
  }
  return [{
    group: 'chassis',
    label: 'body',
    role: 'body',
    fileName: 'body.ply',
    mesh
  }];
}

function parsedEplyMesh(parsed, material = null) {
  return {
    material: material || parsed.materials[0].name,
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
}

function remapEplyFileToAtlas(filePath, rect, atlas) {
  if (!fs.existsSync(filePath)) return null;
  const parsed = parseEply(fs.readFileSync(filePath));
  const mesh = parsedEplyMesh(parsed);
  remapMeshUvToAtlas(mesh, rect, atlas.size, atlas.layout.paddingPixels);
  addMeshTangents(mesh);
  fs.writeFileSync(filePath, encodeEply(mesh));
  return {
    fileName: path.basename(filePath),
    zone: rect,
    vertexCount: mesh.vertices.length,
    triangleCount: mesh.indices.length / 3
  };
}

function meshUvBounds(mesh) {
  const vertices = mesh && mesh.vertices || [];
  if (!vertices.length) return null;
  const min = [Infinity, Infinity];
  const max = [-Infinity, -Infinity];
  let nonFinite = 0;
  for (const vertex of vertices) {
    const uv = Array.isArray(vertex.uv) ? vertex.uv : [NaN, NaN];
    for (let axis = 0; axis < 2; axis += 1) {
      const value = Number(uv[axis]);
      if (!Number.isFinite(value)) {
        nonFinite += 1;
        continue;
      }
      min[axis] = Math.min(min[axis], value);
      max[axis] = Math.max(max[axis], value);
    }
  }
  if (!Number.isFinite(min[0]) || !Number.isFinite(min[1]) ||
      !Number.isFinite(max[0]) || !Number.isFinite(max[1])) {
    return { min: null, max: null, size: null, nonFinite };
  }
  return {
    min,
    max,
    size: max.map((value, axis) => value - min[axis]),
    nonFinite
  };
}

function applyVehicleAtlasUv(paths, atlas, mesh, riggedGeometry, sprocketWeapons, sprocketAccessories) {
  if (!atlas || !atlas.layout || !atlas.layout.zones) return null;
  const mapped = [];
  const preserved = [];
  const mapMesh = (target, zone, fileName) => {
    const before = meshUvBounds(target);
    const rect = atlas.layout.zones[zone] || atlas.layout.zones.hull;
    remapMeshUvToAtlas(target, rect, atlas.size, atlas.layout.paddingPixels);
    addMeshTangents(target);
    mapped.push({
      fileName,
      zone,
      atlasRect: rect,
      beforeUvBounds: before,
      afterUvBounds: meshUvBounds(target),
      vertexCount: target.vertices.length,
      triangleCount: target.indices.length / 3
    });
  };
  if (riggedGeometry) {
    for (const part of riggedGeometry.parts) mapMesh(part.mesh, atlasZoneForRigPart(part), part.fileName);
  } else {
    mapMesh(mesh, 'hull', 'body.ply');
  }
  const mapWritten = (fileName, zone) => {
    if (!fileName || !fileName.endsWith('.ply')) return;
    const filePath = path.join(paths.entityDirectory, fileName);
    if (!fs.existsSync(filePath)) return;
    const parsed = parseEply(fs.readFileSync(filePath));
    const material = parsed.materials && parsed.materials[0] && parsed.materials[0].name;
    if (material && material !== 's2g_vehicle.mtl') {
      preserved.push({
        fileName,
        zone,
        reason: `material ${material} keeps its own texture`,
        uvBounds: meshUvBounds(parsedEplyMesh(parsed)),
        vertexCount: parsed.vertexCount,
        triangleCount: parsed.indexCount / 3
      });
      return;
    }
    const beforeMesh = parsedEplyMesh(parsed);
    const rect = atlas.layout.zones[zone] || atlas.layout.zones.accessories;
    remapMeshUvToAtlas(beforeMesh, rect, atlas.size, atlas.layout.paddingPixels);
    addMeshTangents(beforeMesh);
    fs.writeFileSync(filePath, encodeEply(beforeMesh));
    mapped.push({
      fileName,
      zone,
      atlasRect: rect,
      beforeUvBounds: meshUvBounds(parsedEplyMesh(parsed)),
      afterUvBounds: meshUvBounds(beforeMesh),
      vertexCount: parsed.vertexCount,
      triangleCount: parsed.indexCount / 3
    });
  };
  for (const fileName of sprocketWeapons && sprocketWeapons.references || []) mapWritten(fileName, 'gun');
  for (const asset of Object.values(sprocketAccessories && sprocketAccessories.assets || {})) {
    for (const fileName of assetFileNames(asset)) mapWritten(fileName, 'accessories');
  }
  for (const asset of Object.values(sprocketAccessories && sprocketAccessories.internalAssets || {})) {
    for (const fileName of assetFileNames(asset)) mapWritten(fileName, 'fixed');
  }
  const knownAccessoryFiles = new Set([
    ...Object.values(sprocketAccessories && sprocketAccessories.assets || {}).flatMap(assetFileNames),
    ...Object.values(sprocketAccessories && sprocketAccessories.internalAssets || {}).flatMap(assetFileNames)
  ]);
  for (const fileName of sprocketAccessories && sprocketAccessories.references || []) {
    if (fileName.endsWith('.ply') && !knownAccessoryFiles.has(fileName)) mapWritten(fileName, 'accessories');
  }
  return {
    method: 'vehicle-painted geometry UVs remapped into one editable runtime atlas; own-texture decorations preserved',
    runtimeUvMode: 'single_vehicle_atlas',
    atlasSize: atlas.size,
    paddingPixels: atlas.layout.paddingPixels,
    mapped,
    preserved
  };
}

function validateVehicleVisual(modRoot) {
  const root = path.resolve(modRoot);
  const manifestPath = path.join(root, 's2g-vehicle-visual.json');
  const errors = [];
  const warnings = [];
  if (!fs.existsSync(manifestPath)) {
    return { valid: false, errors: [`Missing vehicle-visual manifest: ${manifestPath}`] };
  }
  let manifest;
  try {
    manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  } catch (error) {
    return { valid: false, errors: [`Invalid vehicle-visual manifest: ${error.message}`] };
  }
  const paths = visualValidationPaths(root, manifest);
  const sprocketReferences = [
    ...(manifest.riggedVisual && manifest.riggedVisual.references || []),
    ...(manifest.sprocketRunningGear && manifest.sprocketRunningGear.references || []),
    ...(manifest.sprocketWeapons && manifest.sprocketWeapons.references || []),
    ...(manifest.weaponAnimations && manifest.weaponAnimations.references || []),
    ...(manifest.sprocketAccessories && manifest.sprocketAccessories.references || []),
    ...(manifest.sprocketTextures && manifest.sprocketTextures.references || []),
    ...(manifest.physicalVolumes || []).filter((volume) => volume.fileName).map((volume) => volume.fileName)
  ];
  const referencedPaths = [...new Set(sprocketReferences)].map((fileName) => path.join(paths.entityDirectory, fileName));
  const requiredPaths = [
    ...(paths.defPath ? [paths.defPath] : []),
    paths.mdlPath,
    paths.plyPath,
    paths.materialPath,
    ...referencedPaths
  ];
  for (const filePath of requiredPaths) {
    if (!fs.existsSync(filePath)) errors.push(`Missing vehicle-visual file: ${filePath}`);
  }
  const sdlPaths = [
    ...(paths.defPath ? [paths.defPath] : []),
    paths.mdlPath,
    paths.materialPath,
    ...referencedPaths.filter((filePath) => filePath.endsWith('.mtl'))
  ];
  for (const filePath of sdlPaths) {
    if (!fs.existsSync(filePath)) continue;
    const source = fs.readFileSync(filePath, 'utf8');
    const unsafeNumbers = unsafeSdlNumbers(source);
    if (unsafeNumbers.length) {
      errors.push(`GEM-unsafe numeric notation in ${filePath}: ${unsafeNumbers.join(', ')}`);
    }
    try {
      parseSdl(source);
    } catch (error) {
      errors.push(`Invalid SDL in ${filePath}: ${error.message}`);
    }
  }
  const modelSource = fs.existsSync(paths.mdlPath) ? fs.readFileSync(paths.mdlPath, 'utf8') : '';
  if (modelSource) {
    try {
      const parsedModel = parseSdl(modelSource);
      const groupName = (node) => node && node.children && node.children[0] && node.children[0].value;
      const boneName = (node) => node && node.children &&
        node.children.slice(1).find((item) => item.kind === 'string')?.value;
      const directBone = (node, name) => (node && node.children || []).find((child) =>
        child.children && groupName(child) === 'bone' && boneName(child) === name
      );
      const skeleton = (parsedModel.children || []).find((node) => groupName(node) === 'skeleton');
      const names = [];
      const collectBoneNames = (node) => {
        for (const child of node && node.children || []) {
          if (!child.children) continue;
          if (groupName(child) === 'bone') {
            const nameNode = child.children.slice(1).find((item) => item.kind === 'string');
            if (nameNode) names.push(nameNode.value);
          }
          collectBoneNames(child);
        }
      };
      collectBoneNames(skeleton);
      const duplicateNames = [...new Set(names.filter((name, index) => names.indexOf(name) !== index))];
      if (duplicateNames.length) {
        errors.push(`Visual skeleton contains duplicate bone names: ${duplicateNames.join(', ')}.`);
      }
      const basis = directBone(skeleton, 'basis');
      const body = directBone(basis, 'body');
      const turret = directBone(body, 'turret');
      const gunRot = directBone(turret, 'gun_rot');
      if (modelSource.includes('{bone revolute "turret"') && !turret) {
        errors.push('Gameplay turret bone must be a direct child of body.');
      }
      if (modelSource.includes('{bone revolute "gun_rot"') && !gunRot) {
        errors.push('Gameplay gun_rot bone must be a direct child of turret, as in native GoH vehicle rigs.');
      }
    } catch (_error) {
      // The SDL validation above already reports the parser error with its file path.
    }
  }
  for (const muzzle of manifest.sprocketWeapons && manifest.sprocketWeapons.muzzles || []) {
    if (!muzzle.foresightBone || !Array.isArray(muzzle.positionGem) ||
      !modelSource.includes(`{bone "${muzzle.foresightBone}"`)) {
      errors.push(`Cannon muzzle ${muzzle.objectVuid} lacks its generated foresight bone.`);
    }
    const requiredMuzzleBones = [
      muzzle.muzzleBone,
      muzzle.muzzleAliasBone
    ].filter(Boolean);
    for (const bone of requiredMuzzleBones) {
      if (!modelSource.includes(`{bone "${bone}"`)) {
        errors.push(`Cannon muzzle ${muzzle.objectVuid} lacks visual muzzle bone ${bone}.`);
      }
    }
  }
  if (manifest.weaponAnimations && manifest.weaponAnimations.enabled) {
    if (!modelSource.includes('{sequence "fire"')) {
      errors.push('Visual model has copied fire.anm but lacks the fire animation sequence.');
    }
  }
  const internalAssets = manifest.sprocketAccessories && manifest.sprocketAccessories.internalAssets;
  for (const asset of Object.values(internalAssets || {})) {
    for (const fileName of assetFileNames(asset)) {
      if (!modelSource.includes(`{VolumeView "${fileName}"}`)) {
        errors.push(`Internal Sprocket asset is not attached to the visual rig: ${fileName}.`);
      }
    }
  }
  if (manifest.sprocketTextures) {
    const vehicleMaterialSource = fs.existsSync(paths.materialPath)
      ? fs.readFileSync(paths.materialPath, 'utf8')
      : '';
    const expectedPaintTexture = manifest.sprocketTextures.runtimeUvMode === 'single_vehicle_atlas'
      ? manifest.sprocketTextures.atlasDiffuse || manifest.sprocketTextures.vehicleDiffuse
      : manifest.sprocketTextures.vehicleDiffuse;
    if (expectedPaintTexture && !vehicleMaterialSource.includes(expectedPaintTexture)) {
      errors.push('Vehicle material does not reference the exported Sprocket paint texture.');
    }
    for (const decal of manifest.sprocketTextures.instances || []) {
      if (!modelSource.includes(`{VolumeView "${decal.fileName}"}`)) {
        errors.push(`Sprocket decal ${decal.objectVuid} is not attached to the visual rig.`);
      }
    }
    if (!manifest.sprocketTextures.vehicleSpecular || !manifest.sprocketTextures.vehicleNormal) {
      errors.push('Vehicle material lacks exported roughness/metallic or normal-map outputs.');
    }
    for (const unresolved of manifest.sprocketTextures.unresolved || []) {
      warnings.push(`Sprocket texture source could not be resolved: ${unresolved}.`);
    }
  }
  const accessoryInstances = manifest.sprocketAccessories && manifest.sprocketAccessories.instances || [];
  for (const material of manifest.sprocketAccessories && manifest.sprocketAccessories.accessoryMaterials || []) {
    if (material.nativeDecorationTexture && material.paintEffectsApplied) {
      errors.push(`Native decoration material must not receive Sprocket paint effects: ${material.materialName}.`);
    }
  }
  const smokeBones = smokeLauncherShotBones({ profile: { instances: accessoryInstances } });
  for (const shot of smokeBones) {
    for (const bone of [shot.bone, shot.fxBone]) {
      if (!modelSource.includes(`{bone "${bone}"`)) {
        errors.push(`Smoke launcher ${shot.objectVuid} lacks oriented model bone ${bone}.`);
      }
    }
  }
  for (const instance of accessoryInstances.filter((candidate) => candidate.secondaryWeapon)) {
    const weapon = instance.secondaryWeapon;
    if (!weapon.gohWeaponId || !weapon.place || !weapon.foresightBone ||
      !weapon.yawBone || !weapon.pitchBone || !weapon.assetFileName) {
      errors.push(`Secondary weapon metadata is incomplete on Sprocket object ${instance.objectVuid}.`);
    }
    if (!Array.isArray(weapon.worldPositionM) || !Array.isArray(weapon.muzzlePositionGem) ||
      !Array.isArray(weapon.forwardGem)) {
      errors.push(`Secondary weapon transform is incomplete on Sprocket object ${instance.objectVuid}.`);
    }
    if (!modelSource.includes(`{bone "${weapon.foresightBone}"`)) {
      errors.push(`Secondary weapon lacks foresight bone ${weapon.foresightBone}.`);
    }
    if (weapon.nativeForesightAlias && !modelSource.includes(`{bone "${weapon.nativeForesightAlias}"`)) {
      errors.push(`Secondary weapon lacks native foresight alias ${weapon.nativeForesightAlias}.`);
    }
    for (const bone of [weapon.yawBone, weapon.pitchBone]) {
      if (!modelSource.includes(`{bone revolute "${bone}"`)) {
        errors.push(`Secondary weapon lacks animated bone ${bone}.`);
      }
    }
    if (!modelSource.includes(`{VolumeView "${weapon.assetFileName}"}`)) {
      errors.push(`Secondary weapon mesh is not attached to its animated rig: ${weapon.assetFileName}.`);
    }
  }
  for (const module of manifest.damageModules && manifest.damageModules.modules || []) {
    if (!modelSource.includes(`{bone "${module.bone}"`)) {
      errors.push(`Internal damage module lacks bone ${module.bone}.`);
    }
    if (!modelSource.includes(`{volume "${module.name}"`)) {
      errors.push(`Internal damage module lacks volume ${module.name}.`);
    }
    if (!(manifest.physicalVolumes || []).some((volume) =>
      volume.name === module.name && volume.bone === module.bone
    )) {
      errors.push(`Internal damage module ${module.name} is absent from physical-volume metadata.`);
    }
  }
  const damageEffects = manifest.damageEffects;
  if (damageEffects) {
    for (const bone of [
      'FXfire1', 'FXfire3', 'FXfire3_2', 'FXfire4', 'FXfire5',
      'FXsmoke1', 'FXsmoke2', 'FXsmoke3', 'FXsmoke4'
    ]) {
      if (!damageEffects.points || !Array.isArray(damageEffects.points[bone])) {
        errors.push(`Damage-effect metadata lacks ${bone}.`);
      }
      if (!modelSource.includes(`{bone "${bone}"`)) {
        errors.push(`Visual model lacks native damage-effect bone ${bone}.`);
      }
    }
  }
  let mesh = null;
  for (const filePath of referencedPaths.filter((candidate) => candidate.endsWith('.ply'))) {
    if (!fs.existsSync(filePath)) continue;
    try {
      const parsed = parseEply(fs.readFileSync(filePath));
      for (const material of parsed.materials) {
        const materialPath = path.join(paths.entityDirectory, material.name);
        if (!fs.existsSync(materialPath)) continue;
        const materialSource = fs.readFileSync(materialPath, 'utf8');
        if (/\{material\s+bump\b/i.test(materialSource) &&
          parsed.vertices.some((vertex) => !Array.isArray(vertex.tangent))) {
          errors.push(`Bump-mapped EPLY lacks tangent vectors in ${path.basename(filePath)}.`);
        }
      }
    } catch (error) {
      errors.push(`Invalid referenced EPLY in ${filePath}: ${error.message}`);
    }
  }
  for (const material of manifest.sprocketRunningGear && manifest.sprocketRunningGear.materials || []) {
    if (!material.bumpVfs) continue;
    const ddsPath = path.join(paths.entityDirectory, `${material.bumpVfs}.dds`);
    if (!fs.existsSync(ddsPath)) {
      errors.push(`Sprocket normal map is missing its DDS file: ${material.bumpVfs}.dds.`);
      continue;
    }
    const dds = fs.readFileSync(ddsPath);
    if (dds.toString('ascii', 0, 4) !== 'DDS ' || dds.toString('ascii', 84, 88) !== 'DXT5') {
      errors.push(`Sprocket normal map is not BC3/DXT5-compressed: ${material.bumpVfs}.dds.`);
    }
  }
  if (manifest.sprocketTextures && manifest.sprocketTextures.vehicleNormal) {
    const ddsPath = path.join(paths.entityDirectory, `${manifest.sprocketTextures.vehicleNormal}.dds`);
    const dds = fs.existsSync(ddsPath) ? fs.readFileSync(ddsPath) : null;
    if (!dds || dds.toString('ascii', 0, 4) !== 'DDS ' || dds.toString('ascii', 84, 88) !== 'DXT5') {
      errors.push('Vehicle normal map is missing or is not BC3/DXT5-compressed.');
    }
  }
  for (const volume of (manifest.physicalVolumes || []).filter((entry) => entry.shape === 'polyhedron')) {
    const filePath = path.join(paths.entityDirectory, volume.fileName);
    if (!fs.existsSync(filePath)) continue;
    try {
      const parsed = parseVolume(fs.readFileSync(filePath));
      if (parsed.vertexCount !== volume.vertexCount || parsed.indexCount / 3 !== volume.triangleCount) {
        errors.push(`Armor polyhedron topology differs from the manifest in ${volume.fileName}.`);
      }
      const topology = volumeEdgeTopology(parsed.indices);
      if (!topology.closed) {
        errors.push(`Armor polyhedron is not closed in ${volume.fileName}: ${JSON.stringify(topology)}.`);
      }
      const connectedComponentCount = volumeConnectedComponents(parsed.indices);
      const expectedComponents = Number(volume.connectedComponentCount || 1);
      if (connectedComponentCount !== expectedComponents) {
        errors.push(`Armor polyhedron component count differs in ${volume.fileName}: expected ${expectedComponents}, found ${connectedComponentCount}.`);
      }
      if (!modelSource.includes(`{polyhedron "${volume.fileName}"}`)) {
        errors.push(`Armor polyhedron is not attached to the visual model: ${volume.fileName}.`);
      }
      const damageRoutes = {
        armor_hull: { prefix: 'body', bone: 'body' },
        armor_turret: { prefix: 'turret', bone: 'turret' },
        armor_mantlet: { prefix: 'mantlet', bone: 'gun_rot' }
      };
      const route = damageRoutes[volume.role];
      if (route && !volume.name.startsWith(route.prefix)) {
        errors.push(`Armor volume ${volume.name} is not routed to native ${route.prefix} durability.`);
      }
      if (route && volume.bone !== route.bone) {
        errors.push(`Armor volume ${volume.name} is attached to ${volume.bone}, expected ${route.bone}.`);
      }
    } catch (error) {
      errors.push(`Invalid armor polyhedron ${filePath}: ${error.message}`);
    }
  }
  if (manifest.ballisticCollision && manifest.ballisticCollision.mode === 'exact_plate_prisms') {
    const armorVolumes = (manifest.physicalVolumes || []).filter((volume) =>
      String(volume.role || '').startsWith('armor_')
    );
    const optimizedArmor = armorVolumes.filter((volume) =>
      ['component_bounds', 'component_merged'].includes(volume.optimization)
    );
    const exactArmor = armorVolumes.filter((volume) => volume.shape === 'polyhedron' && volume.fileName);
    if (!exactArmor.length) {
      errors.push('Open fighting compartment mode lacks exact ballistic plate prisms.');
    }
    if (optimizedArmor.length) {
      errors.push('Open fighting compartment mode still contains optimized global armor volumes.');
    }
    for (const globalName of ['body_s2g', 'turret_s2g', 'mantlet_s2g']) {
      if (modelSource.includes(`{volume "${globalName}"`)) {
        errors.push(`Open fighting compartment mode still emits global ballistic envelope ${globalName}.`);
      }
    }
  }
  if (manifest.ballisticCollision && manifest.ballisticCollision.mode === 'crew_cutout_bounds') {
    const armorVolumes = (manifest.physicalVolumes || []).filter((volume) =>
      String(volume.role || '').startsWith('armor_')
    );
    const cutoutArmor = armorVolumes.filter((volume) => volume.optimization === 'crew_cutout_bounds');
    if (!cutoutArmor.length) {
      errors.push('Open fighting compartment mode lacks optimized crew cutout armor volumes.');
    }
    const closedNames = manifest.riggedVisual?.weaponRigPlan?.profile === 'MULTI_TURRET'
      ? cutoutArmor.map(v => v.name.split('_open_')[0]) : ['body_s2g', 'turret_s2g'];
    for (const globalName of closedNames) {
      if (modelSource.includes(`{volume "${globalName}"`)) {
        errors.push(`Open fighting compartment cutout mode still emits global ballistic envelope ${globalName}.`);
      }
    }
  }
  const runningGear = manifest.sprocketRunningGear;
  if (runningGear && runningGear.lateralPlacement) {
    const lateral = runningGear.lateralPlacement;
    const expectedCenter = Number(lateral.trackSideDatumM || lateral.separationHalfM) +
      Number(lateral.visualOutwardClearanceM || 0);
    const deviation = Math.abs(Number(lateral.trackCenterM) - expectedCenter);
    if (!Number.isFinite(deviation) || deviation > 1e-6) {
      errors.push(`Track lateral placement differs from Sprocket track-side centreline by ${deviation} m.`);
    }
    if (lateral.possibleHullIntersection) {
      warnings.push(
        `Authored Sprocket track envelope overlaps the rendered hull/fender bound by ${Number(lateral.hullOverlapM).toFixed(4)} m after wheel-centreline placement.`
      );
    }
  }
  if (runningGear && runningGear.animation && runningGear.animation.trackMeshSkinning) {
    const filesBySide = runningGear.track && runningGear.track.files;
    const bonesBySide = runningGear.animation.skinBones;
    for (const side of ['left', 'right']) {
      if (!filesBySide || !Array.isArray(filesBySide[side]) || !filesBySide[side].length) {
        errors.push(`Skinned running gear lacks ${side} track files.`);
        continue;
      }
      const expectedBones = bonesBySide && bonesBySide[side];
      for (const fileName of filesBySide[side]) {
        const filePath = path.join(paths.entityDirectory, fileName);
        if (!fs.existsSync(filePath)) continue;
        try {
          const parsed = parseEply(fs.readFileSync(filePath));
          if (!parsed.skin || JSON.stringify(parsed.skin.bones) !== JSON.stringify(expectedBones)) {
            errors.push(`Track skin bones differ from the manifest in ${fileName}.`);
          }
          const expectedPalette = Array.from({ length: (expectedBones || []).length + 1 }, (_unused, index) => index);
          if (!parsed.materials.every((material) =>
            JSON.stringify(material.palette) === JSON.stringify(expectedPalette)
          )) {
            errors.push(`Track skin palette differs from the manifest in ${fileName}.`);
          }
          for (const bone of expectedBones || []) {
            if (!modelSource.includes(`\"${bone}\"`)) errors.push(`Track skin references missing model bone ${bone}.`);
          }
        } catch (error) {
          errors.push(`Invalid skinned track EPLY ${filePath}: ${error.message}`);
        }
      }
    }
  }
  if (manifest.riggedVisual && Array.isArray(manifest.riggedVisual.parts)) {
    const parsedParts = [];
    for (const part of manifest.riggedVisual.parts) {
      const filePath = path.join(paths.entityDirectory, part.fileName);
      if (!fs.existsSync(filePath)) continue;
      try {
        const parsed = parseEply(fs.readFileSync(filePath));
        parsedParts.push(parsed);
        if (!parsed.materials.some((material) => material.name === 's2g_vehicle.mtl')) {
          errors.push(`Rigged vehicle part ${part.fileName} does not reference s2g_vehicle.mtl.`);
        }
        if (parsed.vertexCount !== part.vertexCount || parsed.indexCount / 3 !== part.triangleCount) {
          errors.push(`Rigged vehicle part ${part.fileName} topology differs from its manifest.`);
        }
      } catch (error) {
        errors.push(`Invalid rigged vehicle EPLY ${filePath}: ${error.message}`);
      }
    }
    if (parsedParts.length === manifest.riggedVisual.parts.length) {
      const vertexCount = parsedParts.reduce((sum, part) => sum + part.vertexCount, 0);
      const triangleCount = parsedParts.reduce((sum, part) => sum + part.indexCount / 3, 0);
      if (vertexCount !== manifest.geometry.vertexCount || triangleCount !== manifest.geometry.triangleCount) {
        errors.push('Combined rigged plate topology differs from the source geometry manifest.');
      }
      mesh = {
        vertexCount,
        indexCount: triangleCount * 3,
        bounds: manifest.geometry.bounds
      };
    }
  } else if (fs.existsSync(paths.plyPath)) {
    try {
      mesh = parseEply(fs.readFileSync(paths.plyPath));
      if (!mesh.materials.some((material) => material.name === 's2g_vehicle.mtl')) {
        errors.push('Vehicle EPLY does not reference s2g_vehicle.mtl.');
      }
      if (mesh.vertexCount !== manifest.geometry.vertexCount ||
          mesh.indexCount / 3 !== manifest.geometry.triangleCount) {
        errors.push('Vehicle EPLY topology differs from its manifest.');
      }
    } catch (error) {
      errors.push(`Invalid vehicle EPLY: ${error.message}`);
    }
  }
  const atlasUv = manifest.vehicleAtlasUv;
  if (atlasUv) {
    for (const mapping of atlasUv.mapped || []) {
      const filePath = path.join(paths.entityDirectory, mapping.fileName);
      if (!fs.existsSync(filePath)) continue;
      try {
        const parsed = parseEply(fs.readFileSync(filePath));
        const rect = mapping.atlasRect || mapping.rect;
        if (!rect || !Number.isFinite(Number(rect.x)) || !Number.isFinite(Number(rect.y)) ||
          !Number.isFinite(Number(rect.width)) || !Number.isFinite(Number(rect.height))) {
          errors.push(`Atlas UV mapping lacks a valid rectangle for ${mapping.fileName}.`);
          continue;
        }
        const epsilon = 1e-5;
        if (parsed.vertices.some((vertex) => !Array.isArray(vertex.uv) || vertex.uv.some((value) => !Number.isFinite(value)))) {
          errors.push(`Atlas UV contains non-finite coordinates in ${mapping.fileName}.`);
        } else if (parsed.vertices.some((vertex) =>
          vertex.uv[0] < rect.x - epsilon || vertex.uv[0] > rect.x + rect.width + epsilon ||
          vertex.uv[1] < rect.y - epsilon || vertex.uv[1] > rect.y + rect.height + epsilon
        )) {
          errors.push(`Atlas UV escapes its logical ${mapping.zone} zone in ${mapping.fileName}.`);
        }
      } catch (error) {
        errors.push(`Atlas UV validation failed for ${mapping.fileName}: ${error.message}`);
      }
    }
  }
  for (const instance of manifest.sprocketAccessories && manifest.sprocketAccessories.instances || []) {
    const attachment = instance.surfaceAttachment;
    if (!attachment || !Array.isArray(attachment.positionGem) || !Array.isArray(attachment.surfaceNormalGem)) {
      errors.push(`Accessory ${instance.objectVuid} lacks a Sprocket surface attachment frame.`);
      continue;
    }
    const normalLength = Math.hypot(...attachment.surfaceNormalGem.map(Number));
    if (!Number.isFinite(normalLength) || Math.abs(normalLength - 1) > 1e-4) {
      errors.push(`Accessory ${instance.objectVuid} has an invalid surface normal.`);
    }
    if (Number(attachment.parentVuid) !== Number(instance.parentVuid)) {
      errors.push(`Accessory ${instance.objectVuid} is attached to the wrong parent frame.`);
    }
  }
  return {
    valid: errors.length === 0,
    errors,
    warnings,
    entityId: manifest.entityId,
    manifest,
    paths,
    mesh: mesh ? {
      vertexCount: mesh.vertexCount,
      triangleCount: mesh.indexCount / 3,
      bounds: mesh.bounds
    } : null
  };
}

function generateVehicleVisual(vehicleIr, modRoot, options = {}) {
  const includeProceduralParts = Boolean(options.includeProceduralParts);
  const vanillaRunningGearProfile = options.vanillaRunningGearProfile || null;
  const includeSprocketRunningGear = Boolean(options.includeSprocketRunningGear);
  if ([includeProceduralParts, Boolean(vanillaRunningGearProfile), includeSprocketRunningGear].filter(Boolean).length > 1) {
    throw new Error('Procedural, vanilla and Sprocket running-gear modes are mutually exclusive.');
  }
  if (vanillaRunningGearProfile && !options.gohInstall) {
    throw new Error('Vanilla running gear requires the Gates of Hell install path.');
  }
  if (includeSprocketRunningGear && !options.sprocketInstall) {
    throw new Error('Native Sprocket running gear requires the Sprocket install path.');
  }
  const targetHullHeightM = options.targetHullHeightM === undefined
    ? null
    : Number(options.targetHullHeightM);
  const explicitScale = options.scale === undefined ? null : Number(options.scale);
  if (targetHullHeightM !== null && explicitScale !== null) {
    throw new Error('Requested hull height and explicit scale are mutually exclusive.');
  }
  const entityId = visualEntityId(
    vehicleIr.identity.name,
    targetHullHeightM,
    includeProceduralParts,
    includeSprocketRunningGear ? 'sprocketnative28' : vanillaRunningGearProfile,
    explicitScale
  );
  const paths = visualPaths(modRoot, entityId);
  const proxyManifest = path.join(paths.root, 's2g-proxy-manifest.json');
  const conversionManifest = path.join(paths.root, 's2g-conversion-manifest.json');
  if (!fs.existsSync(proxyManifest) && !fs.existsSync(conversionManifest)) {
    const error = new Error(`Vehicle visual requires a converter-managed mod: ${paths.root}`);
    error.code = 'GOH_VISUAL_MOD_UNMANAGED';
    throw error;
  }
  if (!includeProceduralParts) vehicleIr = withWeaponFrames(vehicleIr);
  const mesh = buildGemVehicleMesh(
    vehicleIr,
    's2g_vehicle.mtl',
    explicitScale !== null
      ? { scale: explicitScale }
      : targetHullHeightM === null ? {} : { targetHullHeightM }
  );
  if (includeProceduralParts) appendProceduralParts(mesh, vehicleIr);
  fs.mkdirSync(paths.entityDirectory, { recursive: true });
  const weaponRigPlan = includeProceduralParts
    ? null
    : resolveWeaponRigPlan(vehicleIr, mesh.statistics.scale);
  const primaryRig = includeProceduralParts ? null : bindSingleTurretAddons(
    resolvePrimaryTurretRig(vehicleIr, mesh.statistics.scale), weaponRigPlan, vehicleIr.structures
  );
  const turretOnlyRigPlan = !primaryRig && weaponRigPlan && weaponRigPlan.profile === 'AUXILIARY_TURRETS'
    ? weaponRigPlan
    : null;
  const multiRigPlan = weaponRigPlan &&
    (weaponRigPlan.profile === 'MULTI_TURRET' || turretOnlyRigPlan)
    ? weaponRigPlan
    : null;
  const auxiliaryRigPlan = weaponRigPlan &&
    !multiRigPlan &&
    Number(weaponRigPlan.auxiliaryTurretCount) > 0
    ? weaponRigPlan
    : null;
  // Unwrap while all surfaces are still in the same space. Rigid splitting
  // copies these UVs with the positions into the turret and gun-local meshes.
  const plates = includeSprocketRunningGear && !(options.enableAtlas || options.enableVehicleAtlas)
    ? require('../geometry/plate-atlas').unwrap(mesh) : null;
  const riggedGeometry = multiRigPlan
    ? splitMeshForWeaponRigPlan(mesh, multiRigPlan)
    : primaryRig ? splitMeshForPrimaryRig(mesh, primaryRig, auxiliaryRigPlan) : null;
  if (riggedGeometry) {
    for (const part of riggedGeometry.parts) addMeshTangents(part.mesh);
  } else addMeshTangents(mesh);
  const sprocketRunningGear = includeSprocketRunningGear
    ? buildSprocketRunningGearAssets(vehicleIr, paths.entityDirectory, {
      sprocketInstall: options.sprocketInstall,
      gemScale: mesh.statistics.scale,
      hullHalfWidthM: mainHullHalfWidthM(mesh),
      runningGearComparisonReport: options.runningGearComparisonReport === true,
      cacheDirectory: options.sprocketCacheDirectory
    })
    : null;
  const vanillaRunningGear = vanillaRunningGearProfile === 't35auto'
    ? buildAutomaticVanillaRunningGearFragment(
      options.gohInstall,
      vehicleIr,
      mesh.statistics.scale,
      vanillaRunningGearProfile
    )
    : vanillaRunningGearProfile
      ? buildVanillaRunningGearFragment(options.gohInstall, vanillaRunningGearProfile)
      : null;
  const runningGear = sprocketRunningGear || vanillaRunningGear;
  const sprocketWeapons = includeSprocketRunningGear
    ? multiRigPlan && multiRigPlan.profile === 'MULTI_TURRET'
      ? buildSprocketMultiWeaponAssets(vehicleIr, paths.entityDirectory, {
        gemScale: mesh.statistics.scale,
        rigPlan: multiRigPlan,
        riggedGeometry,
        sprocketInstall: options.sprocketInstall,
        cacheDirectory: options.sprocketCacheDirectory,
        material: plates ? 's2g_barrel.mtl' : 's2g_vehicle.mtl'
      })
      : buildSprocketWeaponAssets(vehicleIr, paths.entityDirectory, {
      gemScale: mesh.statistics.scale,
      hullLiftGem: runningGear ? runningGear.hullLiftGem : 0,
      rig: primaryRig,
      hullBounds: mesh.statistics.bounds,
      sprocketInstall: options.sprocketInstall,
      cacheDirectory: options.sprocketCacheDirectory,
      material: plates ? 's2g_barrel.mtl' : 's2g_vehicle.mtl'
      })
    : null;
  const weaponAnimations = copyDefaultWeaponAnimations(
    options.gohInstall,
    paths.entityDirectory,
    sprocketWeapons
  );
  const accessoryRigPlan = primaryRig || multiRigPlan
    ? multiRigPlan || auxiliaryRigPlan
    : null;
  const sprocketAccessories = applyNativeWeaponVisualAliases(includeSprocketRunningGear
    ? buildSprocketAccessoryAssets(vehicleIr, paths.entityDirectory, {
      sprocketInstall: options.sprocketInstall,
      gemScale: mesh.statistics.scale,
      rig: primaryRig,
      rigPlan: accessoryRigPlan,
      cacheDirectory: options.sprocketCacheDirectory,
      material: plates ? 's2g_coat.mtl' : 's2g_vehicle.mtl'
    })
    : null, options.loadoutOverrides);
  const sprocketTextures = includeSprocketRunningGear
    ? exportSprocketTextures(vehicleIr, paths.entityDirectory, {
      gemScale: mesh.statistics.scale,
      rig: primaryRig,
      sprocketInstall: options.sprocketInstall,
      cacheDirectory: options.sprocketCacheDirectory,
      plates,
      includeDecals: options.includeSprocketDecals === true || options.includeDecals === true,
      enableAtlas: options.enableAtlas === true || options.enableVehicleAtlas === true,
      skinTemplateMeshes: skinTemplateMeshesForVisual(mesh, riggedGeometry),
      skinTemplateSize: options.skinTemplateSize
    })
    : null;
  const vehicleAtlasUv = sprocketTextures && sprocketTextures.atlas
    ? applyVehicleAtlasUv(
      paths,
      sprocketTextures.atlas,
      mesh,
      riggedGeometry,
      sprocketWeapons,
      sprocketAccessories
    )
    : null;
  const crewSeatBones = primaryRig || multiRigPlan || !riggedGeometry
    ? crewSeatBoneFragment(
      vehicleIr,
      mesh,
      primaryRig,
      multiRigPlan,
      runningGear ? runningGear.hullLiftGem : 0
    )
    : null;
  const ballisticCollisionBase = fightingCompartmentCollisionProfile(
    vehicleIr,
    multiRigPlan || primaryRig,
    options.loadoutOverrides
  );
  const armorPolyhedra = riggedGeometry && !multiRigPlan
    ? buildSprocketArmorVolumes(vehicleIr, paths.entityDirectory, {
      gemScale: mesh.statistics.scale,
      rig: primaryRig,
      hullLiftGem: runningGear ? runningGear.hullLiftGem : 0,
      mode: ballisticCollisionBase.mode,
      crewCutoutObjectVuids: ballisticCollisionBase.crewCutoutObjectVuids || []
    })
    : multiRigPlan ? {
      multi:true, gemScale:mesh.statistics.scale,
      seats:crewSeatBones.seats.filter(s => ballisticCollisionBase.crewCutoutObjectVuids.includes(Number(s.objectVuid)))
    } : null;
  const damageModules = buildDamageModules(
    vehicleIr,
    mesh,
    riggedGeometry,
    sprocketAccessories,
    runningGear ? runningGear.hullLiftGem : 0
  );
  const physicalVolumes = riggedGeometry
    ? riggedVolumeFragment(
      riggedGeometry,
      runningGear,
      sprocketWeapons,
      armorPolyhedra,
      damageModules,
      sprocketAccessories && sprocketAccessories.spareArmor
    )
    : staticPlayableVolumeFragment(mesh, runningGear);
  const ballisticCollision = enrichBallisticCollisionProfile(ballisticCollisionBase, physicalVolumes);
  const crewEntries = crewEntryFragment(mesh, runningGear);
  const damageEffects = primaryRig
    ? damageEffectsFragment(
      mesh,
      riggedGeometry,
      primaryRig,
      damageModules,
      runningGear ? runningGear.hullLiftGem : 0,
      sprocketAccessories
    )
    : null;
  const staticHull = !multiRigPlan && !primaryRig
    ? staticHullFragment(
      sprocketAccessories,
      sprocketTextures,
      runningGear ? runningGear.hullLiftGem : 0,
      crewSeatBones
    )
    : '';
  const additionalBones = [
    runningGear && runningGear.fragment,
    sprocketWeapons && sprocketWeapons.fragment,
    damageModules && damageModules.fragment,
    crewEntries && crewEntries.fragment,
    damageEffects && damageEffects.fragment
  ].filter(Boolean).join('\n');
  fs.writeFileSync(paths.defPath, normalizeSdlNumbers(visualDefinition(entityId, primaryRig, multiRigPlan)), 'utf8');
  const hullLiftGem = runningGear ? runningGear.hullLiftGem : 0;
  const hullVisualFragment = multiRigPlan
    ? multiRiggedHullFragment(
      multiRigPlan,
      riggedGeometry,
      sprocketWeapons,
      sprocketAccessories,
      sprocketTextures,
      hullLiftGem,
      crewSeatBones
    )
    : primaryRig
      ? riggedHullFragment(
        primaryRig,
        riggedGeometry,
        sprocketWeapons,
        sprocketAccessories,
        sprocketTextures,
        hullLiftGem,
        crewSeatBones,
        auxiliaryRigPlan
      )
      : staticHull;
  fs.writeFileSync(paths.mdlPath, normalizeSdlNumbers(visualModel(
    additionalBones,
    hullLiftGem,
    hullVisualFragment,
    physicalVolumes.fragment,
    weaponAnimationFragment(weaponAnimations)
  )), 'utf8');
  if (riggedGeometry) {
    for (const part of riggedGeometry.parts) {
      fs.writeFileSync(path.join(paths.entityDirectory, part.fileName), encodeEply(part.mesh));
    }
  } else {
    fs.writeFileSync(paths.plyPath, encodeEply(mesh));
  }
  fs.writeFileSync(paths.materialPath, sprocketTextures && sprocketTextures.material || visualMaterial(), 'utf8');
  if (sprocketTextures && sprocketTextures.destroyedTextureVariants) {
    for (const variant of Object.values(sprocketTextures.destroyedTextureVariants)) {
      fs.writeFileSync(path.join(paths.entityDirectory, variant.materialName), variant.material, 'utf8');
      if (!sprocketTextures.references.includes(variant.materialName)) {
        sprocketTextures.references.push(variant.materialName);
      }
    }
  }
  const manifest = {
    schemaVersion: '0.22.0',
    generatedAt: new Date().toISOString(),
    entityId,
    vehicle: {
      name: vehicleIr.identity.name,
      sourcePath: vehicleIr.source.path
    },
    purpose: primaryRig
      ? 'Separated GEM visual with Sprocket-derived turret and gun elevation pivots.'
      : 'Static GEM visual validation before rigging and proxy replacement.',
    geometry: mesh.statistics,
    scaleCalibration: {
      ...defaultHumanCalibration(),
      vehicleOverride: explicitScale !== null ? {
        method: 'requested explicit GEM scale',
        sourceHullHeightM: mesh.statistics.sourceHullHeightM,
        requestedScale: explicitScale,
        appliedScale: mesh.statistics.scale,
        resultingHullHeightGem: mesh.statistics.resultingHullHeightGem
      } : targetHullHeightM === null ? null : {
          method: 'requested main-hull height',
          sourceHullHeightM: mesh.statistics.sourceHullHeightM,
          targetHullHeightM,
          appliedScale: mesh.statistics.scale,
          resultingHullHeightGem: mesh.statistics.resultingHullHeightGem
        }
    },
    structures: mesh.structures,
    riggedVisual: riggedGeometry ? {
      sourceGeometry: 'Sprocket plate structures split by semantic role',
      primaryRig,
      weaponRigPlan,
      topologyPreserved: true,
      references: riggedGeometry.parts.map((part) => part.fileName),
      parts: riggedGeometry.parts.map((part) => ({
        id: part.id,
        fileName: part.fileName,
        bone: part.bone,
        ...part.mesh.statistics
      }))
    } : null,
    physicalVolumes: physicalVolumes.volumes,
    ballisticCollision,
    sprocketArmor: armorPolyhedra,
    spareArmor: sprocketAccessories && sprocketAccessories.spareArmor,
    damageModules,
    damageEffects,
    crewEntryPoints: crewEntries && crewEntries.points,
    crewSeatBones,
    experimentalProceduralParts: includeProceduralParts,
    vanillaRunningGear: vanillaRunningGear ? {
      ...vanillaRunningGear.profile,
      referenceCount: vanillaRunningGear.references.length,
      references: vanillaRunningGear.references
    } : null,
    sprocketRunningGear: sprocketRunningGear ? {
      ...sprocketRunningGear.profile,
      referenceCount: sprocketRunningGear.references.length,
      references: sprocketRunningGear.references
    } : null,
    sprocketWeapons: sprocketWeapons ? {
      ...sprocketWeapons.profile,
      referenceCount: sprocketWeapons.references.length,
      references: sprocketWeapons.references
    } : null,
    weaponAnimations,
    sprocketAccessories: sprocketAccessories ? {
      ...sprocketAccessories.profile,
      assets: sprocketAccessories.assets,
      internalAssets: sprocketAccessories.internalAssets,
      referenceCount: sprocketAccessories.references.length,
      references: sprocketAccessories.references
    } : null,
    sprocketTextures,
    vehicleAtlasUv,
    limitations: sprocketRunningGear ? [
      'Wheel and track-link geometry comes from the Sprocket parts selected by the blueprint GUIDs.',
      'Track links are distributed automatically around the convex wheel envelope.',
      'Hull, turret and gun mount are separated and attached to Sprocket-derived pivots.',
      'Internal renderable parts are attached to matching rig bones and naturally occluded by armor.',
      'Per-plate armor is routed to independent native body, turret and mantlet durability components.'
    ] : vanillaRunningGear ? [
      vanillaRunningGear.profile.automaticPlacement
        ? 'Sprocket positions and dimensions drive automatically scaled vanilla running-gear meshes.'
        : `Static comparison using vanilla ${vanillaRunningGear.profile.id} running-gear bones and meshes.`,
      'Vanilla assets are referenced through the game VFS and are not copied into the mod.',
      'No mobility, weapon firing, armor volumes or crew.',
      primaryRig
        ? 'Hull, turret and gun mount are separated and attached to Sprocket-derived pivots.'
        : 'The Sprocket plate structures remain combined into one EPLY mesh.'
    ] : includeProceduralParts ? [
      'Experimental static running gear and cannon; rejected for visual fidelity.',
      'No mobility, weapon firing, armor volumes or crew.',
      'All Sprocket structures are combined into one EPLY mesh.',
      'Uses a temporary vanilla material and generated planar UVs.'
    ] : [
      'Clean plate-structure visual: no cannon barrel, wheels or tracks yet.',
      'No mobility, weapon firing, armor volumes or crew.',
      primaryRig
        ? 'Hull, turret and gun mount are separated and attached to Sprocket-derived pivots.'
        : 'All Sprocket structures are combined into one EPLY mesh.',
      'Uses a temporary vanilla material and generated planar UVs.'
    ]
  };
  fs.writeFileSync(paths.manifestPath, `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');
  const validation = validateVehicleVisual(paths.root);
  const entityRelative = path.relative(paths.root, paths.entityDirectory);
  const reportReference = (fileName) => path.join(entityRelative, fileName);
  const visualReport = {
    schemaVersion: '1.0.0',
    generatedAt: new Date().toISOString(),
    vehicle: vehicleIr.identity.name,
    sourcePath: vehicleIr.source.path,
    problemsDetected: [...validation.errors, ...validation.warnings],
    correctionsApplied: [
      'Track belt lateral placement follows Sprocket track-side centreline plus the requested outward clearance; belt width scales the mesh only.',
      'Skinned track strips with repeated source tread and preserved Sprocket belt centreline.',
      'Placed 3D parts transformed with Unity Quaternion.Euler Z-X-Y surface frames.',
      'Sprocket paint and detail maps baked for GEM with plate UVs and separate tiling material for unassigned parts.',
      'Editable custom-skin PNG templates are exported as manual sidecars; active runtime texture paths are unchanged.'
    ],
    filesModified: [...new Set([
      path.relative(paths.root, paths.mdlPath),
      path.relative(paths.root, paths.materialPath),
      ...(manifest.riggedVisual && manifest.riggedVisual.references || []).map(reportReference),
      ...(manifest.sprocketRunningGear && manifest.sprocketRunningGear.references || []).map(reportReference),
      ...(manifest.sprocketWeapons && manifest.sprocketWeapons.references || []).map(reportReference),
      ...(manifest.weaponAnimations && manifest.weaponAnimations.references || []).map(reportReference),
      ...(manifest.sprocketAccessories && manifest.sprocketAccessories.references || []).map(reportReference),
      ...(manifest.sprocketTextures && manifest.sprocketTextures.references || []).map(reportReference)
    ])],
    status: validation.valid ? 'valid' : 'invalid'
  };
  fs.writeFileSync(
    path.join(paths.root, 's2g-visual-validation-report.json'),
    `${JSON.stringify(visualReport, null, 2)}\n`,
    'utf8'
  );
  if (!validation.valid) {
    const error = new Error(`Generated vehicle visual is invalid: ${validation.errors.join(' ')}`);
    error.code = 'GOH_VISUAL_INVALID';
    throw error;
  }
  return { ...validation, geometry: mesh.statistics };
}

module.exports = {
  visualEntityId,
  visualPaths,
  visualDefinition,
  visualModel,
  visualMaterial,
  mainHullHalfWidthM,
  fightingCompartmentCollisionProfile,
  writeRiggedArmorVolumes,
  cannonMuzzleBoneFragment,
  staticHullFragment,
  weaponAnimationFragment,
  crewSeatBoneFragment,
  exhaustOutletsFromAccessories,
  smokePointsFromExhaustOutlets,
  damageEffectsFragment,
  secondaryWeaponForesightFragment,
  smokeLauncherBoneFragment,
  smokeLauncherShotBones,
  validateVehicleVisual,
  generateVehicleVisual
};
