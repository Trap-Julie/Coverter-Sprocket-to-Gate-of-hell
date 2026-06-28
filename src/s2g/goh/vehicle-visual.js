'use strict';

const fs = require('fs');
const path = require('path');
const { parseSdl } = require('./sdl-parser');
const { encodeEply, parseEply } = require('./eply');
const { entitySlug } = require('./proxy-generator');
const { buildGemVehicleMesh } = require('../geometry/gem-mesh');
const { appendProceduralParts } = require('../geometry/procedural-parts');
const { APPLIED_HUMAN_SCALE, defaultHumanCalibration } = require('../geometry/human-scale');
const {
  buildVanillaRunningGearFragment,
  buildAutomaticVanillaRunningGearFragment
} = require('./vanilla-running-gear');
const { buildSprocketRunningGearAssets } = require('../geometry/sprocket-running-gear');

function visualEntityId(
  vehicleName,
  targetHullHeightM = null,
  includeProceduralParts = false,
  vanillaRunningGearProfile = null
) {
  // The suffix also busts GEM Editor's mesh cache after scale revisions.
  const variant = vanillaRunningGearProfile
    ? `${vanillaRunningGearProfile}rg`
    : includeProceduralParts ? 'p1' : 'clean';
  if (targetHullHeightM !== null && targetHullHeightM !== undefined) {
    return `${entitySlug(vehicleName)}_visual_hull${Math.round(Number(targetHullHeightM) * 100)}cm_${variant}`;
  }
  return `${entitySlug(vehicleName)}_visual_hs${APPLIED_HUMAN_SCALE}_${variant}`;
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

function visualDefinition(entityId) {
  return `{game_entity
  {extension "${entityId}.mdl"}
}
`;
}

function visualModel(additionalBones = '', hullLiftGem = 0) {
  const extra = additionalBones
    ? `${additionalBones.split(/\r?\n/).map((line) => `    ${line}`).join('\n')}\n`
    : '';
  const lift = Number(hullLiftGem) || 0;
  const hullVisual = lift > 0
    ? `    {bone "s2g_hull_visual"
      {Position 0 0 ${lift}}
      {VolumeView "body.ply"}
    }`
    : '    {VolumeView "body.ply"}';
  return `{skeleton
  {bone "body"
    {orientation
      1  0  0
      0 -1  0
      0  0  1
    }
${hullVisual}
${extra}  }
}
`;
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

function validateVehicleVisual(modRoot) {
  const root = path.resolve(modRoot);
  const manifestPath = path.join(root, 's2g-vehicle-visual.json');
  const errors = [];
  if (!fs.existsSync(manifestPath)) {
    return { valid: false, errors: [`Missing vehicle-visual manifest: ${manifestPath}`] };
  }
  let manifest;
  try {
    manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  } catch (error) {
    return { valid: false, errors: [`Invalid vehicle-visual manifest: ${error.message}`] };
  }
  const paths = visualPaths(root, manifest.entityId);
  const sprocketReferences = manifest.sprocketRunningGear && manifest.sprocketRunningGear.references || [];
  const referencedPaths = sprocketReferences.map((fileName) => path.join(paths.entityDirectory, fileName));
  for (const filePath of [paths.defPath, paths.mdlPath, paths.plyPath, paths.materialPath, ...referencedPaths]) {
    if (!fs.existsSync(filePath)) errors.push(`Missing vehicle-visual file: ${filePath}`);
  }
  for (const filePath of [paths.defPath, paths.mdlPath, paths.materialPath, ...referencedPaths.filter((filePath) => filePath.endsWith('.mtl'))]) {
    if (!fs.existsSync(filePath)) continue;
    try {
      parseSdl(fs.readFileSync(filePath, 'utf8'));
    } catch (error) {
      errors.push(`Invalid SDL in ${filePath}: ${error.message}`);
    }
  }
  let mesh = null;
  for (const filePath of referencedPaths.filter((candidate) => candidate.endsWith('.ply'))) {
    if (!fs.existsSync(filePath)) continue;
    try {
      parseEply(fs.readFileSync(filePath));
    } catch (error) {
      errors.push(`Invalid referenced EPLY in ${filePath}: ${error.message}`);
    }
  }
  if (fs.existsSync(paths.plyPath)) {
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
  return {
    valid: errors.length === 0,
    errors,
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
  const entityId = visualEntityId(
    vehicleIr.identity.name,
    targetHullHeightM,
    includeProceduralParts,
    includeSprocketRunningGear ? 'sprocketnative' : vanillaRunningGearProfile
  );
  const paths = visualPaths(modRoot, entityId);
  const proxyManifest = path.join(paths.root, 's2g-proxy-manifest.json');
  if (!fs.existsSync(proxyManifest)) {
    const error = new Error(`Vehicle visual requires a converter-managed proxy mod: ${paths.root}`);
    error.code = 'GOH_VISUAL_MOD_UNMANAGED';
    throw error;
  }
  const mesh = buildGemVehicleMesh(
    vehicleIr,
    's2g_vehicle.mtl',
    targetHullHeightM === null ? {} : { targetHullHeightM }
  );
  if (includeProceduralParts) appendProceduralParts(mesh, vehicleIr);
  fs.mkdirSync(paths.entityDirectory, { recursive: true });
  const sprocketRunningGear = includeSprocketRunningGear
    ? buildSprocketRunningGearAssets(vehicleIr, paths.entityDirectory, {
      sprocketInstall: options.sprocketInstall,
      gemScale: mesh.statistics.scale,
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
  fs.writeFileSync(paths.defPath, visualDefinition(entityId), 'utf8');
  fs.writeFileSync(paths.mdlPath, visualModel(
    runningGear ? runningGear.fragment : '',
    runningGear ? runningGear.hullLiftGem : 0
  ), 'utf8');
  fs.writeFileSync(paths.plyPath, encodeEply(mesh));
  fs.writeFileSync(paths.materialPath, visualMaterial(), 'utf8');
  const manifest = {
    schemaVersion: '0.7.0',
    generatedAt: new Date().toISOString(),
    entityId,
    vehicle: {
      name: vehicleIr.identity.name,
      sourcePath: vehicleIr.source.path
    },
    purpose: 'Static GEM visual validation before rigging and proxy replacement.',
    geometry: mesh.statistics,
    scaleCalibration: {
      ...defaultHumanCalibration(),
      vehicleOverride: targetHullHeightM === null ? null : {
        method: 'requested main-hull height',
        sourceHullHeightM: mesh.statistics.sourceHullHeightM,
        targetHullHeightM,
        appliedScale: mesh.statistics.scale,
        resultingHullHeightGem: mesh.statistics.resultingHullHeightGem
      }
    },
    structures: mesh.structures,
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
    limitations: sprocketRunningGear ? [
      'Wheel and track-link geometry comes from the Sprocket parts selected by the blueprint GUIDs.',
      'Track links are distributed automatically around the convex wheel envelope.',
      'No mobility animation, weapon firing, armor volumes or crew yet.',
      'The Sprocket plate structures remain combined into one EPLY mesh.'
    ] : vanillaRunningGear ? [
      vanillaRunningGear.profile.automaticPlacement
        ? 'Sprocket positions and dimensions drive automatically scaled vanilla running-gear meshes.'
        : `Static comparison using vanilla ${vanillaRunningGear.profile.id} running-gear bones and meshes.`,
      'Vanilla assets are referenced through the game VFS and are not copied into the mod.',
      'No mobility, weapon firing, armor volumes or crew.',
      'The Sprocket plate structures remain combined into one EPLY mesh.'
    ] : includeProceduralParts ? [
      'Experimental static running gear and cannon; rejected for visual fidelity.',
      'No mobility, weapon firing, armor volumes or crew.',
      'All Sprocket structures are combined into one EPLY mesh.',
      'Uses a temporary vanilla material and generated planar UVs.'
    ] : [
      'Clean plate-structure visual: no cannon barrel, wheels or tracks yet.',
      'No mobility, weapon firing, armor volumes or crew.',
      'All Sprocket structures are combined into one EPLY mesh.',
      'Uses a temporary vanilla material and generated planar UVs.'
    ]
  };
  fs.writeFileSync(paths.manifestPath, `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');
  const validation = validateVehicleVisual(paths.root);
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
  validateVehicleVisual,
  generateVehicleVisual
};
