'use strict';

const fs = require('fs');
const path = require('path');
const { encodeEply } = require('../goh/eply');
const { applyWorldTransform } = require('./coordinate-system');
const { sprocketToGem } = require('./gem-mesh');
const { accessoryRigRole } = require('./sprocket-accessories');
const { bodyMeshToGunLocal } = require('./sprocket-rig');
const { addMeshTangents } = require('./mesh-tangents');
const { decodePng, encodePng, encodeTga, encodeDdsBc3, applyPaintJob, solidImage } = require('./raster');
const { loadPartRegistry } = require('../sprocket/part-registry');
const { extractAddressableTextures } = require('../sprocket/assetstudio-extractor');

function slug(value) {
  return String(value || 'texture').normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9]+/g, '_').replace(/^_+|_+$/g, '').toLowerCase() || 'texture';
}

function sprocketUserRoot(sourcePath) {
  let current = path.dirname(path.resolve(sourcePath));
  while (path.dirname(current) !== current) {
    if (path.basename(current).toLowerCase() === 'sprocket') return current;
    current = path.dirname(current);
  }
  return null;
}

function resolveUserTexture(sourcePath, imageUrl) {
  const root = sprocketUserRoot(sourcePath);
  if (!root || !imageUrl) return null;
  const normalized = String(imageUrl).replace(/\\/g, '/').replace(/^Sprocket\//i, '');
  const direct = path.join(root, ...normalized.split('/'));
  const candidates = [direct, `${direct}.png`, `${direct}.jpg`, `${direct}.jpeg`];
  for (const candidate of candidates) if (fs.existsSync(candidate)) return candidate;
  const base = path.basename(normalized);
  for (const directory of ['Paint', 'Camo', 'Decals']) {
    for (const extension of ['', '.png', '.jpg', '.jpeg']) {
      const candidate = path.join(root, directory, `${base}${extension}`);
      if (fs.existsSync(candidate)) return candidate;
    }
  }
  return null;
}

function resolvePaintTexture(ir, imageUrl, options = {}) {
  const user = resolveUserTexture(ir.source.path, imageUrl);
  if (user) return { source: user, method: 'Sprocket user texture' };
  if (!options.sprocketInstall || !imageUrl) return null;
  const registry = loadPartRegistry(options.sprocketInstall);
  const part = registry.byGuid.get(String(imageUrl));
  const texture = part && (part.components || []).find((component) =>
    component && component.type === 'texture' && component.info && component.info.guid
  );
  if (!texture) return null;
  const cacheDirectory = path.resolve(options.cacheDirectory || path.join('out', 'cache', 'sprocket-addressables'));
  const extracted = extractAddressableTextures(
    options.sprocketInstall,
    texture.info.guid,
    cacheDirectory
  );
  const source = extracted.textures.find((filePath) => /(?:basecolou?r|paint|diffuse|albedo)/i.test(path.basename(filePath))) ||
    extracted.textures[0];
  return {
    source,
    method: 'Sprocket paint-job part and Addressables Texture2D',
    paintPartGuid: String(imageUrl),
    textureGuid: String(texture.info.guid),
    assetPath: extracted.assetPath,
    bundleName: extracted.bundleName
  };
}

function textureMaterial(diffuse, blend = 'test', options = {}) {
  return [
    `{material ${options.bump ? 'bump' : 'simple'}`,
    `  {diffuse "${diffuse}"}`,
    ...(options.bump ? [`  {bump "${options.bump}"}`] : []),
    ...(options.specular ? [`  {specular "${options.specular}"}`] : []),
    `  {blend ${blend}}`,
    '  {color "255 255 255 255"}',
    '}',
    ''
  ].join('\n');
}

function vectorSubtract(a, b) {
  return a.map((value, axis) => Number(value) - Number(b[axis]));
}

function cross(a, b) {
  return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
}

function normalize(vector) {
  const length = Math.hypot(...vector);
  return length > 1e-9 ? vector.map((value) => value / length) : [0, 0, 1];
}

function decalMesh(ir, decal, rig, gemScale, material) {
  const nodesById = new Map(ir.scene.nodes.map((node) => [node.objectVuid, node]));
  const node = nodesById.get(decal.objectVuid);
  const role = accessoryRigRole(node, nodesById);
  const local = [[-0.5, -0.5, -0.51], [0.5, -0.5, -0.51], [0.5, 0.5, -0.51], [-0.5, 0.5, -0.51]];
  let positions = local.map((point) => sprocketToGem(
    applyWorldTransform(point, decal.objectVuid, nodesById), gemScale
  ));
  if (role === 'turret' && rig) positions = positions.map((position) => vectorSubtract(position, rig.turretPivotGem));
  const mesh = {
    material,
    vertices: [],
    indices: [0, 1, 2, 0, 2, 3, 4, 6, 5, 4, 7, 6]
  };
  const normal = normalize(cross(vectorSubtract(positions[1], positions[0]), vectorSubtract(positions[2], positions[0])));
  const uvs = [[0, 1], [1, 1], [1, 0], [0, 0]];
  for (let index = 0; index < 4; index += 1) {
    mesh.vertices.push({ position: positions[index], normal, uv: uvs[index] });
  }
  for (let index = 0; index < 4; index += 1) {
    mesh.vertices.push({ position: positions[index], normal: normal.map((value) => -value), uv: uvs[index] });
  }
  if (role === 'gun' && rig) bodyMeshToGunLocal(mesh, rig);
  addMeshTangents(mesh);
  return { mesh, role };
}

function exportSprocketTextures(ir, entityDirectory, options = {}) {
  const appearance = ir.appearance || { paintJobs: [], decals: [] };
  const editableDirectory = path.join(entityDirectory, 'textures', 'editable');
  const runtimeDirectory = path.join(entityDirectory, 'textures', 'runtime');
  fs.mkdirSync(editableDirectory, { recursive: true });
  fs.mkdirSync(runtimeDirectory, { recursive: true });
  const references = [];
  const unresolved = [];
  const primaryPaint = appearance.paintJobs[0] || null;
  const paintResolution = primaryPaint
    ? resolvePaintTexture(ir, primaryPaint.colourMapUrl, options)
    : null;
  const paintSource = paintResolution && paintResolution.source;
  let vehicleDiffuse = null;
  let vehicleSpecular = null;
  let vehicleNormal = null;
  if (paintSource && path.extname(paintSource).toLowerCase() === '.png') {
    const editableName = 's2g_vehicle_paint_source.png';
    const bakedName = 's2g_vehicle_paint_baked.png';
    const parametersName = 's2g_vehicle_paint_parameters.json';
    const runtimeName = 's2g_vehicle_diffuse.tga';
    const specularName = 's2g_vehicle_specular.tga';
    const normalName = 's2g_vehicle_normal_bc3.dds';
    fs.copyFileSync(paintSource, path.join(editableDirectory, editableName));
    fs.writeFileSync(
      path.join(editableDirectory, parametersName),
      `${JSON.stringify(primaryPaint, null, 2)}\n`,
      'utf8'
    );
    const bakedPaint = applyPaintJob(decodePng(fs.readFileSync(paintSource)), primaryPaint);
    fs.writeFileSync(path.join(editableDirectory, bakedName), encodePng(bakedPaint));
    fs.writeFileSync(path.join(runtimeDirectory, runtimeName), encodeTga(bakedPaint));
    const roughness = Number.isFinite(Number(primaryPaint.roughness)) ? Number(primaryPaint.roughness) : 1;
    const metallic = Number.isFinite(Number(primaryPaint.metallic)) ? Number(primaryPaint.metallic) : 0;
    const specular = Math.round(Math.max(0, Math.min(1, (0.08 + metallic * 0.72) * (1 - roughness * 0.72))) * 255);
    fs.writeFileSync(path.join(runtimeDirectory, specularName), encodeTga(solidImage(specular, specular, specular)));
    fs.writeFileSync(
      path.join(runtimeDirectory, normalName),
      encodeDdsBc3(solidImage(128, 128, 255, 255, 4))
    );
    references.push(
      `textures/editable/${editableName}`,
      `textures/editable/${bakedName}`,
      `textures/editable/${parametersName}`,
      `textures/runtime/${runtimeName}`,
      `textures/runtime/${specularName}`,
      `textures/runtime/${normalName}`
    );
    vehicleDiffuse = 'textures/runtime/s2g_vehicle_diffuse';
    vehicleSpecular = 'textures/runtime/s2g_vehicle_specular';
    vehicleNormal = 'textures/runtime/s2g_vehicle_normal_bc3';
  } else if (primaryPaint) unresolved.push(primaryPaint.colourMapUrl);

  const assetsByImage = new Map();
  const instances = [];
  for (const [index, decal] of appearance.decals.entries()) {
    const source = resolveUserTexture(ir.source.path, decal.imageUrl);
    if (!source || path.extname(source).toLowerCase() !== '.png') {
      unresolved.push(decal.imageUrl);
      continue;
    }
    let asset = assetsByImage.get(path.resolve(source).toLowerCase());
    if (!asset) {
      const id = `s2g_emblem_${String(assetsByImage.size + 1).padStart(2, '0')}_${slug(path.basename(source, path.extname(source)))}`;
      const editableName = `${id}.png`;
      const runtimeName = `${id}.tga`;
      const materialName = `${id}.mtl`;
      fs.copyFileSync(source, path.join(editableDirectory, editableName));
      fs.writeFileSync(path.join(runtimeDirectory, runtimeName), encodeTga(decodePng(fs.readFileSync(source))));
      fs.writeFileSync(path.join(entityDirectory, materialName), textureMaterial(`textures/runtime/${id}`, 'blend'), 'utf8');
      references.push(`textures/editable/${editableName}`, `textures/runtime/${runtimeName}`, materialName);
      asset = { id, source, editableName, runtimeName, materialName };
      assetsByImage.set(path.resolve(source).toLowerCase(), asset);
    }
    const fileName = `s2g_decal_${String(index + 1).padStart(3, '0')}.ply`;
    const built = decalMesh(ir, decal, options.rig, options.gemScale, asset.materialName);
    fs.writeFileSync(path.join(entityDirectory, fileName), encodeEply(built.mesh));
    references.push(fileName);
    instances.push({
      objectVuid: decal.objectVuid,
      imageUrl: decal.imageUrl,
      role: built.role,
      fileName,
      materialName: asset.materialName,
      editableTexture: `textures/editable/${asset.editableName}`,
      runtimeTexture: `textures/runtime/${asset.runtimeName}`
    });
  }
  return {
    references,
    vehicleDiffuse,
    vehicleSpecular,
    vehicleNormal,
    material: vehicleDiffuse ? textureMaterial(vehicleDiffuse, 'test', {
      bump: vehicleNormal,
      specular: vehicleSpecular
    }) : null,
    primaryPaint,
    bakeMethod: 'saturation + RGB tint + deterministic condition wear + deterministic grime + roughness/metallic specular',
    paintSource,
    paintResolution,
    uniqueEmblemCount: assetsByImage.size,
    decalCount: instances.length,
    unresolved: [...new Set(unresolved.filter(Boolean))],
    instances
  };
}

module.exports = {
  sprocketUserRoot,
  resolveUserTexture,
  resolvePaintTexture,
  textureMaterial,
  decalMesh,
  exportSprocketTextures
};
