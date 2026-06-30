'use strict';

const fs = require('fs');
const path = require('path');
const { encodeEply } = require('../goh/eply');
const { applyWorldTransform } = require('./coordinate-system');
const { sprocketToGem } = require('./gem-mesh');
const { accessoryRigRole } = require('./sprocket-accessories');
const { bodyMeshToGunLocal } = require('./sprocket-rig');
const { decodePng, encodeTga } = require('./raster');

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

function textureMaterial(diffuse, blend = 'test') {
  return `{material bump
  {diffuse "${diffuse}"}
  {blend ${blend}}
  {color "255 255 255 255"}
}
`;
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
  const paintSource = resolveUserTexture(ir.source.path, primaryPaint && primaryPaint.colourMapUrl);
  let vehicleDiffuse = null;
  if (paintSource && path.extname(paintSource).toLowerCase() === '.png') {
    const editableName = 's2g_vehicle_paint_source.png';
    const runtimeName = 's2g_vehicle_diffuse.tga';
    fs.copyFileSync(paintSource, path.join(editableDirectory, editableName));
    fs.writeFileSync(path.join(runtimeDirectory, runtimeName), encodeTga(decodePng(fs.readFileSync(paintSource))));
    references.push(`textures/editable/${editableName}`, `textures/runtime/${runtimeName}`);
    vehicleDiffuse = 'textures/runtime/s2g_vehicle_diffuse';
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
    material: vehicleDiffuse ? textureMaterial(vehicleDiffuse, 'test') : null,
    primaryPaint,
    paintSource,
    uniqueEmblemCount: assetsByImage.size,
    decalCount: instances.length,
    unresolved: [...new Set(unresolved.filter(Boolean))],
    instances
  };
}

module.exports = {
  sprocketUserRoot,
  resolveUserTexture,
  textureMaterial,
  decalMesh,
  exportSprocketTextures
};
