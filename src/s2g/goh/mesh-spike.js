'use strict';

const fs = require('fs');
const path = require('path');
const { parseSdl } = require('./sdl-parser');
const { cubeMesh, encodeEply, parseEply } = require('./eply');

const SPIKE_ENTITY_ID = 's2g_mesh_spike';

function spikePaths(modRoot) {
  const root = path.resolve(modRoot);
  const entityDirectory = path.join(
    root,
    'resource',
    'entity',
    '-vehicle',
    's2g',
    'development',
    SPIKE_ENTITY_ID
  );
  return {
    root,
    entityDirectory,
    defPath: path.join(entityDirectory, `${SPIKE_ENTITY_ID}.def`),
    mdlPath: path.join(entityDirectory, `${SPIKE_ENTITY_ID}.mdl`),
    plyPath: path.join(entityDirectory, 'body.ply'),
    materialPath: path.join(entityDirectory, 's2g_spike.mtl'),
    manifestPath: path.join(root, 's2g-mesh-spike.json')
  };
}

function spikeDefinition() {
  return `{game_entity
  {extension "${SPIKE_ENTITY_ID}.mdl"}
}
`;
}

function spikeModel() {
  return `{skeleton
  {bone "body"
    {orientation
      1  0  0
      0 -1  0
      0  0  1
    }
    {VolumeView "body.ply"}
  }
}
`;
}

function spikeMaterial() {
  return `{material bump
  {diffuse "$/_vehicle/m24_chaffee"}
  {bump "$/_vehicle/m24_chaffee_bp"}
  {specular "$/_vehicle/m24_chaffee_sp"}
  {color "190 215 120 255"}
}
`;
}

function validateMeshSpike(modRoot) {
  const paths = spikePaths(modRoot);
  const errors = [];
  const required = [paths.defPath, paths.mdlPath, paths.plyPath, paths.materialPath];
  for (const filePath of required) {
    if (!fs.existsSync(filePath)) errors.push(`Missing mesh-spike file: ${filePath}`);
  }
  for (const filePath of [paths.defPath, paths.mdlPath, paths.materialPath]) {
    if (!fs.existsSync(filePath)) continue;
    try {
      parseSdl(fs.readFileSync(filePath, 'utf8'));
    } catch (error) {
      errors.push(`Invalid SDL in ${filePath}: ${error.message}`);
    }
  }
  let mesh = null;
  if (fs.existsSync(paths.plyPath)) {
    try {
      mesh = parseEply(fs.readFileSync(paths.plyPath));
      if (mesh.vertexCount !== 24 || mesh.indexCount !== 36) {
        errors.push(`Unexpected spike topology: ${mesh.vertexCount} vertices, ${mesh.indexCount} indices.`);
      }
      if (!mesh.materials.some((material) => material.name === 's2g_spike.mtl')) {
        errors.push('Spike EPLY does not reference s2g_spike.mtl.');
      }
    } catch (error) {
      errors.push(`Invalid EPLY in ${paths.plyPath}: ${error.message}`);
    }
  }
  return {
    valid: errors.length === 0,
    errors,
    entityId: SPIKE_ENTITY_ID,
    paths,
    mesh: mesh ? {
      vertexCount: mesh.vertexCount,
      triangleCount: mesh.indexCount / 3,
      bounds: mesh.bounds,
      material: mesh.materials[0] && mesh.materials[0].name
    } : null
  };
}

function generateMeshSpike(modRoot) {
  const paths = spikePaths(modRoot);
  const proxyManifest = path.join(paths.root, 's2g-proxy-manifest.json');
  if (!fs.existsSync(proxyManifest)) {
    const error = new Error(`Mesh spike requires a converter-managed proxy mod: ${paths.root}`);
    error.code = 'GOH_SPIKE_MOD_UNMANAGED';
    throw error;
  }
  fs.mkdirSync(paths.entityDirectory, { recursive: true });
  fs.writeFileSync(paths.defPath, spikeDefinition(), 'utf8');
  fs.writeFileSync(paths.mdlPath, spikeModel(), 'utf8');
  fs.writeFileSync(paths.plyPath, encodeEply(cubeMesh()));
  fs.writeFileSync(paths.materialPath, spikeMaterial(), 'utf8');
  const validation = validateMeshSpike(paths.root);
  const manifest = {
    schemaVersion: '0.1.0',
    generatedAt: new Date().toISOString(),
    entityId: SPIKE_ENTITY_ID,
    purpose: 'Validate direct EPLY encoding in GEM Editor before vehicle mesh generation.',
    units: 'GEM units (approximately 0.05 meter)',
    validation: {
      valid: validation.valid,
      errors: validation.errors,
      mesh: validation.mesh
    }
  };
  fs.writeFileSync(paths.manifestPath, `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');
  if (!validation.valid) {
    const error = new Error(`Generated EPLY spike is invalid: ${validation.errors.join(' ')}`);
    error.code = 'GOH_SPIKE_INVALID';
    throw error;
  }
  return { ...validation, manifest };
}

module.exports = {
  SPIKE_ENTITY_ID,
  spikePaths,
  spikeDefinition,
  spikeModel,
  spikeMaterial,
  validateMeshSpike,
  generateMeshSpike
};
