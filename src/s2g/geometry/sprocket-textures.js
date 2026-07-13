'use strict';

const fs = require('fs');
const path = require('path');
const { encodeEply } = require('../goh/eply');
const { applyWorldTransform } = require('./coordinate-system');
const { sprocketToGem } = require('./gem-mesh');
const { accessoryRigRole } = require('./sprocket-accessories');
const { bodyMeshToGunLocal, mirrorTurretLocalPoint } = require('./sprocket-rig');
const { addMeshTangents } = require('./mesh-tangents');
const {
  decodePng,
  encodeTga,
  encodeDdsBc3,
  applyPaintJob,
  solidImage,
  specularFromArm
} = require('./raster');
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
  const armSource = extracted.textures.find((filePath) =>
    /(?:^|[_\-.])arm(?:[_\-.]|$)|maskmap|occlusion.*rough.*metal/i.test(path.basename(filePath))
  ) || null;
  const normalSource = extracted.textures.find((filePath) =>
    /normal|(?:^|[_\-.])n(?:[_\-.]|$)/i.test(path.basename(filePath))
  ) || null;
  return {
    source,
    armSource,
    normalSource,
    method: 'Sprocket paint-job part and Addressables Texture2D',
    paintPartGuid: String(imageUrl),
    textureGuid: String(texture.info.guid),
    assetPath: extracted.assetPath,
    bundleName: extracted.bundleName
  };
}

const ATLAS_GRID = 16;

function atlasRect(x, y, width, height) {
  return {
    x: x / ATLAS_GRID,
    y: y / ATLAS_GRID,
    width: width / ATLAS_GRID,
    height: height / ATLAS_GRID,
    grid: [x, y, width, height]
  };
}

function vehicleAtlasLayout(uniqueEmblemCount = 0) {
  if (uniqueEmblemCount > 32) {
    throw new Error(`Vehicle atlas supports at most 32 unique emblems, found ${uniqueEmblemCount}.`);
  }
  const emblems = Array.from({ length: uniqueEmblemCount }, (_unused, index) =>
    atlasRect(8 + index % 8, 12 + Math.floor(index / 8), 1, 1)
  );
  return {
    gridSize: ATLAS_GRID,
    paddingPixels: 4,
    zones: {
      hull: atlasRect(0, 0, 8, 8),
      turret: atlasRect(8, 0, 8, 8),
      gun: atlasRect(0, 8, 8, 8),
      accessories: atlasRect(8, 8, 4, 4),
      fixed: atlasRect(12, 8, 4, 4)
    },
    emblems
  };
}

function atlasImage(size, colour = [0, 0, 0, 0]) {
  const rgba = Buffer.alloc(size * size * 4);
  for (let offset = 0; offset < rgba.length; offset += 4) {
    rgba[offset] = colour[0];
    rgba[offset + 1] = colour[1];
    rgba[offset + 2] = colour[2];
    rgba[offset + 3] = colour[3];
  }
  return { width: size, height: size, rgba };
}

function blitScaled(source, target, rect, paddingPixels = 0) {
  const x0 = Math.round(rect.x * target.width) + paddingPixels;
  const y0 = Math.round(rect.y * target.height) + paddingPixels;
  const width = Math.max(1, Math.round(rect.width * target.width) - paddingPixels * 2);
  const height = Math.max(1, Math.round(rect.height * target.height) - paddingPixels * 2);
  for (let y = 0; y < height; y += 1) {
    const sourceY = Math.min(source.height - 1, Math.floor(y * source.height / height));
    for (let x = 0; x < width; x += 1) {
      const sourceX = Math.min(source.width - 1, Math.floor(x * source.width / width));
      const from = (sourceY * source.width + sourceX) * 4;
      const to = ((y0 + y) * target.width + x0 + x) * 4;
      source.rgba.copy(target.rgba, to, from, from + 4);
    }
  }
}

function damagedTextureVariant(source, severity = 0.45) {
  const rgba = Buffer.from(source.rgba);
  const amount = Math.max(0, Math.min(1, Number(severity)));
  for (let y = 0; y < source.height; y += 1) {
    for (let x = 0; x < source.width; x += 1) {
      const offset = (y * source.width + x) * 4;
      const grain = ((x * 73856093) ^ (y * 19349663)) >>> 0;
      const soot = ((grain % 997) / 996) * amount;
      const burn = Math.min(0.85, amount * 0.65 + soot * 0.35);
      const gray = rgba[offset] * 0.28 + rgba[offset + 1] * 0.45 + rgba[offset + 2] * 0.27;
      rgba[offset] = Math.max(0, Math.min(255, Math.round(rgba[offset] * (1 - burn) + gray * burn * 0.55)));
      rgba[offset + 1] = Math.max(0, Math.min(255, Math.round(rgba[offset + 1] * (1 - burn) + gray * burn * 0.50)));
      rgba[offset + 2] = Math.max(0, Math.min(255, Math.round(rgba[offset + 2] * (1 - burn) + gray * burn * 0.42)));
    }
  }
  return { width: source.width, height: source.height, rgba };
}

function normalizedAtlasUv(value) {
  const number = Number(value);
  if (!Number.isFinite(number)) return 0;
  if (number >= 0 && number <= 1) return number;
  return ((number % 1) + 1) % 1;
}

function remapMeshUvToAtlas(mesh, rect, atlasSize, paddingPixels = 4) {
  const padding = Number(paddingPixels) / Number(atlasSize);
  const width = Math.max(0, rect.width - padding * 2);
  const height = Math.max(0, rect.height - padding * 2);
  for (const vertex of mesh.vertices) {
    vertex.uv = [
      rect.x + padding + normalizedAtlasUv(vertex.uv[0]) * width,
      rect.y + padding + normalizedAtlasUv(vertex.uv[1]) * height
    ];
  }
  return mesh;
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

function decalMesh(ir, decal, rig, gemScale, material, atlas = null) {
  const nodesById = new Map(ir.scene.nodes.map((node) => [node.objectVuid, node]));
  const node = nodesById.get(decal.objectVuid);
  const role = accessoryRigRole(node, nodesById);
  const local = [[-0.5, -0.5, -0.51], [0.5, -0.5, -0.51], [0.5, 0.5, -0.51], [-0.5, 0.5, -0.51]];
  let positions = local.map((point) => sprocketToGem(
    applyWorldTransform(point, decal.objectVuid, nodesById), gemScale
  ));
  if (role === 'turret' && rig) {
    positions = positions.map((position) => mirrorTurretLocalPoint(vectorSubtract(position, rig.turretPivotGem)));
  }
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
  if (atlas && atlas.rect) {
    remapMeshUvToAtlas(mesh, atlas.rect, atlas.size, atlas.paddingPixels);
  }
  addMeshTangents(mesh);
  return { mesh, role };
}

function exportSprocketTextures(ir, entityDirectory, options = {}) {
  const appearance = ir.appearance || { paintJobs: [], decals: [] };
  const sourceDecals = Array.isArray(appearance.decals) ? appearance.decals : [];
  const exportRuntimeDecals = options.includeDecals === true;
  const runtimeDecals = exportRuntimeDecals ? sourceDecals : [];
  const runtimeDirectory = path.join(entityDirectory, 'textures', 'runtime');
  fs.mkdirSync(runtimeDirectory, { recursive: true });
  const references = [];
  const unresolved = [];
  const primaryPaint = appearance.paintJobs[0] || null;
  const paintResolution = primaryPaint
    ? resolvePaintTexture(ir, primaryPaint.colourMapUrl, options)
    : null;
  const paintSource = paintResolution && paintResolution.source;
  const assetsByImage = new Map();
  for (const decal of runtimeDecals) {
    const source = resolveUserTexture(ir.source.path, decal.imageUrl);
    if (!source || path.extname(source).toLowerCase() !== '.png') {
      unresolved.push(decal.imageUrl);
      continue;
    }
    const key = path.resolve(source).toLowerCase();
    if (!assetsByImage.has(key)) assetsByImage.set(key, {
      source,
      imageUrl: decal.imageUrl,
      image: decodePng(fs.readFileSync(source)),
      index: assetsByImage.size
    });
  }

  let sourcePaint;
  if (paintSource && path.extname(paintSource).toLowerCase() === '.png') {
    sourcePaint = decodePng(fs.readFileSync(paintSource));
  } else {
    sourcePaint = solidImage(190, 190, 190, 255, 1024);
    if (primaryPaint && primaryPaint.colourMapUrl) unresolved.push(primaryPaint.colourMapUrl);
  }
  const bakedPaint = applyPaintJob(sourcePaint, primaryPaint || {});
  const armSource = paintResolution && paintResolution.armSource;
  const arm = armSource && path.extname(armSource).toLowerCase() === '.png'
    ? decodePng(fs.readFileSync(armSource))
    : solidImage(255, 255, 0, 255, 4);
  const specularPaint = specularFromArm(arm, primaryPaint || {});
  const normalSource = paintResolution && paintResolution.normalSource;
  const normalPaint = normalSource && path.extname(normalSource).toLowerCase() === '.png'
    ? decodePng(fs.readFileSync(normalSource))
    : solidImage(128, 128, 255, 255, 4);
  const atlasSize = Math.max(1024, Math.min(4096, 2 ** Math.ceil(Math.log2(
    Math.max(sourcePaint.width, sourcePaint.height) * 2
  ))));
  const layout = vehicleAtlasLayout(assetsByImage.size);
  const bakedAtlas = atlasImage(atlasSize);
  const specularAtlas = atlasImage(atlasSize, [20, 20, 20, 255]);
  const normalAtlas = atlasImage(atlasSize, [128, 128, 255, 255]);
  for (const rect of Object.values(layout.zones)) {
    blitScaled(bakedPaint, bakedAtlas, rect, layout.paddingPixels);
    blitScaled(specularPaint, specularAtlas, rect, layout.paddingPixels);
    blitScaled(normalPaint, normalAtlas, rect, layout.paddingPixels);
  }
  for (const asset of assetsByImage.values()) {
    asset.rect = layout.emblems[asset.index];
    blitScaled(asset.image, bakedAtlas, asset.rect, layout.paddingPixels);
  }

  const runtimeName = 's2g_vehicle_diffuse.tga';
  const specularName = 's2g_vehicle_specular.tga';
  const normalName = 's2g_vehicle_normal_bc3.dds';
  const atlasRuntimeName = 's2g_vehicle_atlas_diffuse.tga';
  const atlasSpecularName = 's2g_vehicle_atlas_specular.tga';
  const atlasNormalName = 's2g_vehicle_atlas_normal_bc3.dds';
  const atlasXRuntimeName = 's2g_vehicle_atlas_x_diffuse.tga';
  const atlasXXRuntimeName = 's2g_vehicle_atlas_xx_diffuse.tga';
  const atlasXSpecularName = 's2g_vehicle_atlas_x_specular.tga';
  const atlasXXSpecularName = 's2g_vehicle_atlas_xx_specular.tga';
  fs.writeFileSync(path.join(runtimeDirectory, runtimeName), encodeTga(bakedPaint));
  fs.writeFileSync(path.join(runtimeDirectory, specularName), encodeTga(specularPaint));
  fs.writeFileSync(path.join(runtimeDirectory, normalName), encodeDdsBc3(normalPaint));
  fs.writeFileSync(path.join(runtimeDirectory, atlasRuntimeName), encodeTga(bakedAtlas));
  fs.writeFileSync(path.join(runtimeDirectory, atlasSpecularName), encodeTga(specularAtlas));
  fs.writeFileSync(path.join(runtimeDirectory, atlasNormalName), encodeDdsBc3(normalAtlas));
  fs.writeFileSync(path.join(runtimeDirectory, atlasXRuntimeName), encodeTga(damagedTextureVariant(bakedAtlas, 0.45)));
  fs.writeFileSync(path.join(runtimeDirectory, atlasXXRuntimeName), encodeTga(damagedTextureVariant(bakedAtlas, 0.72)));
  fs.writeFileSync(path.join(runtimeDirectory, atlasXSpecularName), encodeTga(damagedTextureVariant(specularAtlas, 0.65)));
  fs.writeFileSync(path.join(runtimeDirectory, atlasXXSpecularName), encodeTga(damagedTextureVariant(specularAtlas, 0.9)));
  const atlasMetadata = {
    schemaVersion: '1.0.0',
    size: atlasSize,
    layout,
    paint: primaryPaint,
    sources: {
      diffuse: paintSource || null,
      arm: armSource || null,
      normal: normalSource || null
    },
    emblems: [...assetsByImage.values()].map((asset) => ({
      imageUrl: asset.imageUrl,
      source: asset.source,
      rect: asset.rect
    })),
    decals: {
      runtimeExportEnabled: exportRuntimeDecals,
      sourceCount: sourceDecals.length,
      exportedCount: 0,
      skippedCount: exportRuntimeDecals ? 0 : sourceDecals.length,
      skippedReason: exportRuntimeDecals
        ? null
        : 'disabled by default: projected Sprocket decal volumes can crash GEM/GoH on some vehicles'
    },
    runtimeUvMode: 'single editable vehicle atlas for hull, turret, gun and vehicle-painted accessories'
  };
  references.push(
    `textures/runtime/${runtimeName}`,
    `textures/runtime/${specularName}`,
    `textures/runtime/${normalName}`,
    `textures/runtime/${atlasRuntimeName}`,
    `textures/runtime/${atlasSpecularName}`,
    `textures/runtime/${atlasNormalName}`
    , `textures/runtime/${atlasXRuntimeName}`,
    `textures/runtime/${atlasXSpecularName}`,
    `textures/runtime/${atlasXXRuntimeName}`,
    `textures/runtime/${atlasXXSpecularName}`
  );
  const vehicleDiffuse = 'textures/runtime/s2g_vehicle_diffuse';
  const vehicleSpecular = 'textures/runtime/s2g_vehicle_specular';
  const vehicleNormal = 'textures/runtime/s2g_vehicle_normal_bc3';
  const atlasDiffuse = 'textures/runtime/s2g_vehicle_atlas_diffuse';
  const atlasSpecular = 'textures/runtime/s2g_vehicle_atlas_specular';
  const atlasNormal = 'textures/runtime/s2g_vehicle_atlas_normal_bc3';
  const atlasXDiffuse = 'textures/runtime/s2g_vehicle_atlas_x_diffuse';
  const atlasXSpecular = 'textures/runtime/s2g_vehicle_atlas_x_specular';
  const atlasXXDiffuse = 'textures/runtime/s2g_vehicle_atlas_xx_diffuse';
  const atlasXXSpecular = 'textures/runtime/s2g_vehicle_atlas_xx_specular';
  const decalMaterialName = 's2g_vehicle_decal.mtl';
  if (assetsByImage.size) {
    fs.writeFileSync(
      path.join(entityDirectory, decalMaterialName),
      textureMaterial(atlasDiffuse, 'blend'),
      'utf8'
    );
    references.push(decalMaterialName);
  }

  const instances = [];
  for (const [index, decal] of runtimeDecals.entries()) {
    const source = resolveUserTexture(ir.source.path, decal.imageUrl);
    if (!source || path.extname(source).toLowerCase() !== '.png') continue;
    const asset = assetsByImage.get(path.resolve(source).toLowerCase());
    const fileName = `s2g_decal_${String(index + 1).padStart(3, '0')}.ply`;
    const built = decalMesh(ir, decal, options.rig, options.gemScale, decalMaterialName, {
      rect: asset.rect,
      size: atlasSize,
      paddingPixels: layout.paddingPixels
    });
    fs.writeFileSync(path.join(entityDirectory, fileName), encodeEply(built.mesh));
    references.push(fileName);
    instances.push({
      objectVuid: decal.objectVuid,
      imageUrl: decal.imageUrl,
      role: built.role,
      fileName,
      materialName: decalMaterialName,
      atlasRect: asset.rect,
      runtimeTexture: `textures/runtime/${atlasRuntimeName}`
    });
  }
  atlasMetadata.decals.exportedCount = instances.length;
  atlasMetadata.decals.skippedCount = Math.max(0, sourceDecals.length - instances.length);
  if (exportRuntimeDecals && atlasMetadata.decals.skippedCount > 0) {
    atlasMetadata.decals.skippedReason = 'source decal texture unresolved or unsupported';
  }
  return {
    references,
    vehicleDiffuse,
    vehicleSpecular,
    vehicleNormal,
    atlasDiffuse,
    atlasSpecular,
    atlasNormal,
    destroyedTextureVariants: {
      x: {
        materialName: 's2g_vehicle_x.mtl',
        diffuse: atlasXDiffuse,
        specular: atlasXSpecular,
        normal: atlasNormal,
        material: textureMaterial(atlasXDiffuse, 'test', { bump: atlasNormal, specular: atlasXSpecular })
      },
      xx: {
        materialName: 's2g_vehicle_xx.mtl',
        diffuse: atlasXXDiffuse,
        specular: atlasXXSpecular,
        normal: atlasNormal,
        material: textureMaterial(atlasXXDiffuse, 'test', { bump: atlasNormal, specular: atlasXXSpecular })
      }
    },
    material: textureMaterial(atlasDiffuse, 'test', {
      bump: atlasNormal,
      specular: atlasSpecular
    }),
    primaryPaint,
    bakeMethod: 'single runtime atlas for vehicle-painted geometry; Sprocket saturation/tint/condition/grime plus ARM roughness/metallic and normal maps',
    runtimeUvMode: 'single_vehicle_atlas',
    paintSource,
    paintResolution,
    atlas: atlasMetadata,
    uniqueEmblemCount: assetsByImage.size,
    decalCount: instances.length,
    sourceDecalCount: sourceDecals.length,
    skippedDecalCount: atlasMetadata.decals.skippedCount,
    decalsEnabled: exportRuntimeDecals,
    decalRuntimeMode: exportRuntimeDecals ? 'runtime_ply_enabled' : 'runtime_ply_disabled_safe_mode',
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
  vehicleAtlasLayout,
  remapMeshUvToAtlas,
  exportSprocketTextures
};
