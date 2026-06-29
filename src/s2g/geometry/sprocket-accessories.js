'use strict';

const fs = require('fs');
const path = require('path');
const { calculateBounds } = require('../sprocket/geometry');
const { loadCatalog } = require('../sprocket/addressables-catalog');
const { loadPartRegistry, sprocketDataDirectory } = require('../sprocket/part-registry');
const { extractAddressableMesh } = require('../sprocket/assetstudio-extractor');
const { parseObjFile, normalize, ensureGemWinding } = require('./obj-mesh');
const { applyWorldTransform, applyWorldTransformUnityEuler } = require('./coordinate-system');
const { sprocketToGem } = require('./gem-mesh');
const {
  collectPartModels,
  applyChain,
  transformDirection,
  mergePartModelMeshes
} = require('./sprocket-part-models');
const { encodeEply } = require('../goh/eply');

const ALREADY_CONVERTED_COMPONENT_KEYS = new Set([
  'plateStructure',
  'powertrain',
  'engine',
  'transmission',
  'crewSeat',
  'ammoRack',
  'track',
  'wheelMount',
  'wheelMountArray'
]);

const INTERNAL_COMPONENT_KEYS = new Set([
  'powertrainSteering',
  'fuelTank',
  'turretRing',
  'layingDrive',
  'trunnions',
  'cannon'
]);

const EXCLUDED_COMPONENT_KEYS = new Set([
  ...ALREADY_CONVERTED_COMPONENT_KEYS,
  ...INTERNAL_COMPONENT_KEYS
]);

function subtract(a, b) {
  return a.map((value, axis) => Number(value) - Number(b[axis]));
}

function dot(a, b) {
  return a.reduce((sum, value, axis) => sum + Number(value) * Number(b[axis]), 0);
}

function toBasis(vector, axes) {
  return axes.map((axis) => dot(vector, axis));
}

function ancestry(node, nodesById) {
  const result = [];
  const visited = new Set();
  let current = node;
  while (current && !visited.has(current.objectVuid)) {
    visited.add(current.objectVuid);
    result.push(current);
    current = nodesById.get(current.parentVuid);
  }
  return result;
}

function accessoryRigRole(node, nodesById) {
  const chain = ancestry(node, nodesById);
  if (chain.some((entry) => (entry.tags || []).some((tag) =>
    ['trunnions', 'mantlet', 'layingDrive', 'cannon'].includes(tag)
  ))) return 'gun';
  if (chain.some((entry) => (entry.tags || []).includes('turretRing'))) return 'turret';
  return 'body';
}

function isExternalAccessoryNode(node) {
  return !(node.componentKeys || []).some((key) => EXCLUDED_COMPONENT_KEYS.has(key));
}

function accessoryExportCategory(node) {
  const keys = node.componentKeys || [];
  if (keys.some((key) => ALREADY_CONVERTED_COMPONENT_KEYS.has(key))) return 'already_converted_or_unrendered';
  if (keys.some((key) => INTERNAL_COMPONENT_KEYS.has(key))) return 'internal';
  return 'external';
}

function roleTransform(position, normal, role, rig) {
  if (role === 'turret') {
    return {
      position: subtract(position, rig.turretPivotGem),
      normal
    };
  }
  if (role === 'gun') {
    return {
      position: toBasis(subtract(position, rig.gunPivotGem), rig.gunLocalAxes),
      normal: normalize(toBasis(normal, rig.gunLocalAxes))
    };
  }
  return { position, normal };
}

function transformPlacedPartModelMesh(source, model, node, nodesById, options) {
  const gemScale = Number(options.gemScale);
  const role = options.role;
  const rig = options.rig;
  const worldTransform = options.unityEuler === true
    ? applyWorldTransformUnityEuler
    : applyWorldTransform;
  const objectOrigin = worldTransform([0, 0, 0], node.objectVuid, nodesById);
  const flipPlacedModelX = Boolean(
    model.flipping &&
    Number(node.transform && node.transform.mirrorVuid) >= 0 &&
    (Number(node.sourceFlags) & 1) === 0
  );
  const mesh = {
    material: options.material,
    vertices: source.vertices.map((vertex) => {
      // AssetStudio's placed-part OBJ axes already match Unity/Sprocket local
      // X/Y/Z. Unlike wheel assets, they must not swap X and Z here.
      const sourcePosition = [...vertex.position];
      const sourceNormal = [...vertex.normal];
      if (flipPlacedModelX) {
        sourcePosition[0] *= -1;
        sourceNormal[0] *= -1;
      }
      const localPosition = applyChain(sourcePosition, model.transformChain);
      const worldPosition = worldTransform(localPosition, node.objectVuid, nodesById);
      const localNormal = normalize(transformDirection(
        sourceNormal,
        model.transformChain,
        false
      ));
      const normalEndpoint = worldTransform(localNormal, node.objectVuid, nodesById);
      const worldNormal = normalize(subtract(normalEndpoint, objectOrigin));
      const bodyPosition = sprocketToGem(worldPosition, gemScale);
      const bodyNormal = normalize([worldNormal[2], worldNormal[0], worldNormal[1]]);
      const transformed = roleTransform(bodyPosition, bodyNormal, role, rig);
      return {
        position: transformed.position,
        normal: transformed.normal,
        uv: [...vertex.uv]
      };
    }),
    indices: [...source.indices]
  };
  ensureGemWinding(mesh);
  return mesh;
}

function buildSprocketAccessoryAssets(ir, entityDirectory, options) {
  if (!options.rig) return null;
  const sprocketInstall = options.sprocketInstall;
  const gemScale = Number(options.gemScale);
  const dataDirectory = sprocketDataDirectory(sprocketInstall);
  const catalog = loadCatalog(path.join(dataDirectory, 'StreamingAssets', 'aa', 'catalog.json'));
  const registry = loadPartRegistry(sprocketInstall);
  const cacheDirectory = path.resolve(options.cacheDirectory || path.join('out', 'cache', 'sprocket-addressables'));
  const material = options.material || 's2g_vehicle.mtl';
  const nodesById = new Map(ir.scene.nodes.map((node) => [node.objectVuid, node]));
  const meshesByRole = { body: [], turret: [], gun: [] };
  const internalMeshesByRole = { body: [], turret: [], gun: [] };
  const instances = [];
  const internalInstances = [];
  const skipped = [];
  const extractionCache = new Map();

  for (const node of ir.scene.nodes) {
    const part = node.guid ? registry.byGuid.get(String(node.guid)) : null;
    if (!part) continue;
    const models = collectPartModels(part);
    if (!models.length) continue;
    const category = accessoryExportCategory(node);
    if (category === 'already_converted_or_unrendered') {
      skipped.push({
        objectVuid: node.objectVuid,
        partGuid: part.guid,
        partName: part.name,
        reason: category
      });
      continue;
    }
    const role = accessoryRigRole(node, nodesById);
    const fuelTank = (part.components || []).find((component) => component.type === 'fuelTank');
    const unityEuler = Boolean(
      fuelTank &&
      Number(fuelTank.info && fuelTank.info.shape) === 1 &&
      part.transform && part.transform.placementMode === 'forwardFaceNormal'
    );
    const targetMeshes = category === 'internal' ? internalMeshesByRole : meshesByRole;
    const convertedModels = [];
    for (const model of models) {
      try {
        let extracted = extractionCache.get(model.meshGuid);
        if (!extracted) {
          extracted = extractAddressableMesh(sprocketInstall, model.meshGuid, cacheDirectory, { catalog });
          extractionCache.set(model.meshGuid, extracted);
        }
        const source = parseObjFile(extracted.objPath, material);
        const mesh = transformPlacedPartModelMesh(source, model, node, nodesById, {
          gemScale,
          role,
          rig: options.rig,
          material,
          unityEuler
        });
        targetMeshes[role].push(mesh);
        convertedModels.push({
          fileId: model.fileId,
          objectFileId: model.objectFileId,
          meshGuid: model.meshGuid,
          bundleName: extracted.bundleName,
          rotationConvention: unityEuler ? 'Unity Z-X-Y' : 'legacy validated XYZ',
          bounds: calculateBounds(mesh.vertices.map((vertex) => vertex.position))
        });
      } catch (error) {
        skipped.push({
          objectVuid: node.objectVuid,
          partGuid: part.guid,
          partName: part.name,
          meshGuid: model.meshGuid,
          reason: `mesh_export_failed: ${error.message}`
        });
      }
    }
    if (convertedModels.length) (category === 'internal' ? internalInstances : instances).push({
      objectVuid: node.objectVuid,
      parentVuid: node.parentVuid,
      partGuid: part.guid,
      partName: part.name,
      category,
      role,
      modelCount: convertedModels.length,
      models: convertedModels
    });
  }

  const assets = {};
  const internalAssets = {};
  const references = [];
  for (const [kind, meshes, output] of [
    ['accessories', meshesByRole, assets],
    ['internal', internalMeshesByRole, internalAssets]
  ]) {
    for (const role of ['body', 'turret', 'gun']) {
      if (!meshes[role].length) continue;
      const mesh = mergePartModelMeshes(meshes[role], material);
      const fileName = `s2g_${kind}_${role}.ply`;
      fs.writeFileSync(path.join(entityDirectory, fileName), encodeEply(mesh));
      references.push(fileName);
      output[role] = {
        fileName,
        modelCount: meshes[role].length,
        vertexCount: mesh.vertices.length,
        triangleCount: mesh.indices.length / 3,
        bounds: calculateBounds(mesh.vertices.map((vertex) => vertex.position))
      };
    }
  }
  return {
    references,
    assets,
    internalAssets,
    profile: {
      source: 'Sprocket placed part GUIDs and Addressables LOD0 meshes',
      visibleGeometry: 'external and renderable internal parts attached to matching rig bones',
      instanceCount: instances.length,
      modelCount: instances.reduce((sum, instance) => sum + instance.modelCount, 0),
      uniquePartCount: new Set(instances.map((instance) => instance.partGuid)).size,
      instances,
      internal: {
        visibility: 'attached to the default visual skeleton and naturally occluded by armor',
        intendedUse: 'open-top detail, future damage modules and optional cutaway/debug view',
        instanceCount: internalInstances.length,
        modelCount: internalInstances.reduce((sum, instance) => sum + instance.modelCount, 0),
        uniquePartCount: new Set(internalInstances.map((instance) => instance.partGuid)).size,
        instances: internalInstances
      },
      coverage: {
        renderableSceneNodeCount: instances.length + internalInstances.length + skipped.length,
        directlyExportedNodeCount: instances.length + internalInstances.length,
        delegatedOrUnrenderedNodeCount: skipped.filter((entry) =>
          entry.reason === 'already_converted_or_unrendered'
        ).length,
        failedModelCount: skipped.filter((entry) => entry.reason.startsWith('mesh_export_failed:')).length
      },
      skipped
    }
  };
}

module.exports = {
  EXCLUDED_COMPONENT_KEYS,
  ALREADY_CONVERTED_COMPONENT_KEYS,
  INTERNAL_COMPONENT_KEYS,
  ancestry,
  accessoryRigRole,
  accessoryExportCategory,
  isExternalAccessoryNode,
  transformPlacedPartModelMesh,
  buildSprocketAccessoryAssets
};
