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
  encodePng,
  encodeTga,
  encodeDdsBc3,
  applyPaintJob,
  solidImage,
  specularFromArm
} = require('./raster');
const { loadPartRegistry } = require('../sprocket/part-registry');
const { extractAddressableTextures } = require('../sprocket/assetstudio-extractor');

const DEFAULT_CUSTOM_SKIN_TEMPLATE_SIZE = 2048;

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

function nearestResizedImage(source, width, height) {
  const target = { width, height, rgba: Buffer.alloc(width * height * 4) };
  for (let y = 0; y < height; y += 1) {
    const sourceY = Math.min(source.height - 1, Math.floor(y * source.height / height));
    for (let x = 0; x < width; x += 1) {
      const sourceX = Math.min(source.width - 1, Math.floor(x * source.width / width));
      const from = (sourceY * source.width + sourceX) * 4;
      const to = (y * width + x) * 4;
      source.rgba.copy(target.rgba, to, from, from + 4);
    }
  }
  return target;
}

function transparentImage(width, height) {
  return { width, height, rgba: Buffer.alloc(width * height * 4) };
}

function blendPixel(image, x, y, colour) {
  const px = Math.round(Number(x));
  const py = Math.round(Number(y));
  if (px < 0 || py < 0 || px >= image.width || py >= image.height) return;
  const offset = (py * image.width + px) * 4;
  const alpha = Math.max(0, Math.min(255, Number(colour[3]) || 0)) / 255;
  for (let channel = 0; channel < 3; channel += 1) {
    image.rgba[offset + channel] = Math.round(
      image.rgba[offset + channel] * (1 - alpha) + Number(colour[channel]) * alpha
    );
  }
  image.rgba[offset + 3] = Math.max(image.rgba[offset + 3], Math.round(alpha * 255));
}

function drawLine(image, from, to, colour, width = 1) {
  const x0 = Number(from[0]);
  const y0 = Number(from[1]);
  const x1 = Number(to[0]);
  const y1 = Number(to[1]);
  if (![x0, y0, x1, y1].every(Number.isFinite)) return;
  const steps = Math.max(1, Math.ceil(Math.hypot(x1 - x0, y1 - y0)));
  const radius = Math.max(0, Math.floor(width / 2));
  for (let step = 0; step <= steps; step += 1) {
    const t = step / steps;
    const x = x0 + (x1 - x0) * t;
    const y = y0 + (y1 - y0) * t;
    for (let dy = -radius; dy <= radius; dy += 1) {
      for (let dx = -radius; dx <= radius; dx += 1) {
        blendPixel(image, x + dx, y + dy, colour);
      }
    }
  }
}

function normalizedUv(value) {
  const number = Number(value);
  if (!Number.isFinite(number)) return 0;
  return ((number % 1) + 1) % 1;
}

function uvToTemplatePixel(uv, size) {
  return [
    normalizedUv(uv[0]) * (size - 1),
    (1 - normalizedUv(uv[1])) * (size - 1)
  ];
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

function defaultDamageMaskPath(suffix) {
  return path.resolve(__dirname, '..', '..', '..', 'assets', 'damage_masks', `mask_${suffix}_diffuse.png`);
}

function resolveDamageMask(suffix, options = {}) {
  const configured = options.damageMasks && options.damageMasks[suffix] ||
    options[`damageMask${suffix.toUpperCase()}`] ||
    (options.damageMaskDirectory ? path.join(options.damageMaskDirectory, `mask_${suffix}_diffuse.png`) : null);
  const candidates = [
    configured,
    defaultDamageMaskPath(suffix)
  ].filter(Boolean);
  for (const candidate of candidates) {
    const resolved = path.resolve(candidate);
    if (!fs.existsSync(resolved)) continue;
    return {
      suffix,
      source: resolved,
      image: decodePng(fs.readFileSync(resolved))
    };
  }
  return null;
}

function sampleMask(mask, x, y, width, height) {
  const maskX = Math.min(mask.width - 1, Math.max(0, Math.floor(x * mask.width / width)));
  const maskY = Math.min(mask.height - 1, Math.max(0, Math.floor(y * mask.height / height)));
  const offset = (maskY * mask.width + maskX) * 4;
  return [
    mask.rgba[offset],
    mask.rgba[offset + 1],
    mask.rgba[offset + 2],
    mask.rgba[offset + 3]
  ];
}

function maskedDamagedTextureVariant(source, mask, severity = 0.45) {
  const rgba = Buffer.from(source.rgba);
  const strength = Math.max(0, Math.min(1, Number(severity)));
  for (let y = 0; y < source.height; y += 1) {
    for (let x = 0; x < source.width; x += 1) {
      const offset = (y * source.width + x) * 4;
      const [maskR, maskG, maskB, maskA] = sampleMask(mask, x, y, source.width, source.height);
      const alpha = (maskA / 255) * (0.55 + strength * 0.45);
      if (alpha <= 0) continue;
      const sourceGray = rgba[offset] * 0.28 + rgba[offset + 1] * 0.45 + rgba[offset + 2] * 0.27;
      const maskGray = maskR * 0.28 + maskG * 0.45 + maskB * 0.27;
      const burn = Math.max(maskGray, sourceGray * (0.08 + strength * 0.12));
      for (let colour = 0; colour < 3; colour += 1) {
        const maskColour = [maskR, maskG, maskB][colour];
        const soot = burn * 0.55 + maskColour * 0.45;
        rgba[offset + colour] = Math.max(0, Math.min(255, Math.round(
          rgba[offset + colour] * (1 - alpha) + soot * alpha
        )));
      }
      rgba[offset + 3] = source.rgba[offset + 3];
    }
  }
  return { width: source.width, height: source.height, rgba };
}

function damagedTextureVariant(source, severity = 0.45, mask = null) {
  if (mask) return maskedDamagedTextureVariant(source, mask, severity);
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

function skinTemplateFileStem(groupName, turretGroupCount) {
  if (groupName === 'chassis') return 'vehicle_chassis';
  const turretMatch = /^turret_(\d+)$/i.exec(String(groupName || ''));
  if (turretMatch) {
    return turretGroupCount === 1
      ? 'vehicle_turret'
      : `vehicle_turret_${turretMatch[1].padStart(2, '0')}`;
  }
  return `vehicle_${slug(groupName)}`;
}

function skinTemplateGroups(sources) {
  const groups = new Map();
  for (const source of Array.isArray(sources) ? sources : []) {
    if (!source || !source.mesh) continue;
    const group = source.group || 'chassis';
    if (!groups.has(group)) groups.set(group, []);
    groups.get(group).push(source);
  }
  if (!groups.has('chassis')) groups.set('chassis', []);
  return groups;
}

function meshUvStatistics(mesh) {
  const stats = {
    vertexCount: 0,
    triangleCount: 0,
    outside01VertexCount: 0,
    nonFiniteUvCount: 0,
    min: [Infinity, Infinity],
    max: [-Infinity, -Infinity]
  };
  const vertices = mesh && mesh.vertices || [];
  const indices = mesh && mesh.indices || [];
  stats.vertexCount = vertices.length;
  stats.triangleCount = Math.floor(indices.length / 3);
  for (const vertex of vertices) {
    const uv = Array.isArray(vertex.uv) ? vertex.uv : [NaN, NaN];
    const u = Number(uv[0]);
    const v = Number(uv[1]);
    if (!Number.isFinite(u) || !Number.isFinite(v)) {
      stats.nonFiniteUvCount += 1;
      continue;
    }
    stats.min[0] = Math.min(stats.min[0], u);
    stats.min[1] = Math.min(stats.min[1], v);
    stats.max[0] = Math.max(stats.max[0], u);
    stats.max[1] = Math.max(stats.max[1], v);
    if (u < 0 || u > 1 || v < 0 || v > 1) stats.outside01VertexCount += 1;
  }
  if (!Number.isFinite(stats.min[0]) || !Number.isFinite(stats.min[1])) {
    stats.min = null;
    stats.max = null;
  }
  return stats;
}

function drawMeshUvGuide(image, mesh, colour) {
  const vertices = mesh && mesh.vertices || [];
  const indices = mesh && mesh.indices || [];
  for (let index = 0; index + 2 < indices.length; index += 3) {
    const a = vertices[indices[index]];
    const b = vertices[indices[index + 1]];
    const c = vertices[indices[index + 2]];
    if (!a || !b || !c || !a.uv || !b.uv || !c.uv) continue;
    const pa = uvToTemplatePixel(a.uv, image.width);
    const pb = uvToTemplatePixel(b.uv, image.width);
    const pc = uvToTemplatePixel(c.uv, image.width);
    drawLine(image, pa, pb, colour, 2);
    drawLine(image, pb, pc, colour, 2);
    drawLine(image, pc, pa, colour, 2);
  }
}

function customSkinTemplateReadme(metadata) {
  const groups = (metadata.groups || []).map((group) =>
    `- ${group.label}: edit ${group.templateFile}; use ${group.uvGuideFile} as an overlay/reference.`
  ).join('\n');
  return [
    'Sprocket -> Gates of Hell custom skin templates',
    '',
    'These files are editing resources only.',
    'The converted vehicle does NOT use them automatically.',
    'The active in-game material still uses textures/runtime/s2g_vehicle_diffuse.* exactly as before.',
    '',
    'Workflow:',
    '1. Open a *_template.png file in Photoshop, GIMP, Paint.NET, etc.',
    '2. Use the matching *_uv_guide.png as a reference layer if needed.',
    '3. Save your edited custom texture under a new name.',
    '4. Manually change the desired Gates of Hell material diffuse path to your custom texture.',
    '',
    'Generated groups:',
    groups || '- vehicle_chassis: no UV source mesh was available, but the base template was still written.',
    '',
    'Notes:',
    '- The templates use the current native Sprocket UVs. No atlas remap is applied.',
    '- UVs outside 0..1 are wrapped in the guide because Gates of Hell samples tiled texture coordinates that way.',
    '- If you keep UV guide lines visible in your final custom texture, they will appear in game.'
  ].join('\n');
}

function generateCustomSkinTemplates(entityDirectory, bakedPaint, options = {}) {
  const size = Math.max(64, Math.min(4096, Math.floor(Number(options.size) || DEFAULT_CUSTOM_SKIN_TEMPLATE_SIZE)));
  const directory = path.join(entityDirectory, 'textures', 'custom_skin_templates');
  fs.mkdirSync(directory, { recursive: true });
  const groups = skinTemplateGroups(options.sources);
  const turretGroupCount = [...groups.keys()].filter((group) => /^turret_\d+$/i.test(group)).length;
  const base = nearestResizedImage(bakedPaint, size, size);
  const references = [];
  const metadata = {
    schemaVersion: '1.0.0',
    directory: 'textures/custom_skin_templates',
    activation: 'manual_only',
    defaultRuntimeTexturesUnchanged: true,
    uvMode: 'native Sprocket UVs; no atlas remap; no automatic material path changes',
    size,
    groups: []
  };
  const guideColours = [
    [90, 210, 255, 235],
    [255, 222, 70, 235],
    [255, 142, 70, 235],
    [190, 255, 110, 235]
  ];
  let groupIndex = 0;
  for (const [groupName, entries] of groups.entries()) {
    const stem = skinTemplateFileStem(groupName, turretGroupCount);
    const templateFile = `${stem}_template.png`;
    const uvGuideFile = `${stem}_uv_guide.png`;
    const templateRelative = `textures/custom_skin_templates/${templateFile}`;
    const guideRelative = `textures/custom_skin_templates/${uvGuideFile}`;
    fs.writeFileSync(path.join(directory, templateFile), encodePng(base));
    const guide = transparentImage(size, size);
    const entryStats = [];
    for (const entry of entries) {
      const colour = guideColours[groupIndex % guideColours.length];
      drawMeshUvGuide(guide, entry.mesh, colour);
      entryStats.push({
        label: entry.label || groupName,
        fileName: entry.fileName || null,
        role: entry.role || null,
        uv: meshUvStatistics(entry.mesh)
      });
    }
    fs.writeFileSync(path.join(directory, uvGuideFile), encodePng(guide));
    references.push(templateRelative, guideRelative);
    metadata.groups.push({
      group: groupName,
      label: groupName === 'chassis'
        ? 'CHASSIS / HULL'
        : groupName.replace(/^turret_0*/i, 'TURRET '),
      templateFile,
      uvGuideFile,
      templateVfs: templateRelative.replace(/\.png$/i, ''),
      uvGuideVfs: guideRelative.replace(/\.png$/i, ''),
      sourceMeshCount: entries.length,
      sources: entryStats
    });
    groupIndex += 1;
  }
  const manifestFile = 'custom_skin_templates.json';
  const readmeFile = 'README_custom_skin_templates.txt';
  fs.writeFileSync(path.join(directory, manifestFile), `${JSON.stringify(metadata, null, 2)}\n`, 'utf8');
  fs.writeFileSync(path.join(directory, readmeFile), customSkinTemplateReadme(metadata), 'utf8');
  references.push(
    `textures/custom_skin_templates/${manifestFile}`,
    `textures/custom_skin_templates/${readmeFile}`
  );
  return {
    ...metadata,
    references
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
  const enableAtlas = options.enableAtlas === true;
  const exportRuntimeDecals = enableAtlas && options.includeDecals === true;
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
  const runtimeName = 's2g_vehicle_diffuse.tga';
  const specularName = 's2g_vehicle_specular.tga';
  const normalName = 's2g_vehicle_normal_bc3.dds';
  const xRuntimeName = 's2g_vehicle_x_diffuse.tga';
  const xxRuntimeName = 's2g_vehicle_xx_diffuse.tga';
  const xSpecularName = 's2g_vehicle_x_specular.tga';
  const xxSpecularName = 's2g_vehicle_xx_specular.tga';
  const xDamageMask = resolveDamageMask('x', options);
  const xxDamageMask = resolveDamageMask('xx', options);
  fs.writeFileSync(path.join(runtimeDirectory, runtimeName), encodeTga(bakedPaint));
  fs.writeFileSync(path.join(runtimeDirectory, specularName), encodeTga(specularPaint));
  fs.writeFileSync(path.join(runtimeDirectory, normalName), encodeDdsBc3(normalPaint));
  fs.writeFileSync(path.join(runtimeDirectory, xRuntimeName), encodeTga(damagedTextureVariant(bakedPaint, 0.45, xDamageMask && xDamageMask.image)));
  fs.writeFileSync(path.join(runtimeDirectory, xxRuntimeName), encodeTga(damagedTextureVariant(bakedPaint, 0.72, xxDamageMask && xxDamageMask.image)));
  fs.writeFileSync(path.join(runtimeDirectory, xSpecularName), encodeTga(damagedTextureVariant(specularPaint, 0.65)));
  fs.writeFileSync(path.join(runtimeDirectory, xxSpecularName), encodeTga(damagedTextureVariant(specularPaint, 0.9)));
  const textureMetadata = {
    schemaVersion: '1.0.0',
    paint: primaryPaint,
    sources: {
      diffuse: paintSource || null,
      arm: armSource || null,
      normal: normalSource || null
    },
    emblems: enableAtlas ? [...assetsByImage.values()].map((asset) => ({
      imageUrl: asset.imageUrl,
      source: asset.source,
      rect: asset.rect
    })) : [],
    decals: {
      runtimeExportEnabled: exportRuntimeDecals,
      sourceCount: sourceDecals.length,
      exportedCount: 0,
      skippedCount: sourceDecals.length,
      skippedReason: exportRuntimeDecals
        ? null
        : enableAtlas
          ? 'disabled by default: projected Sprocket decal volumes can crash GEM/GoH on some vehicles'
          : 'disabled because automatic vehicle atlas is disabled; atlas export is manual/opt-in'
    },
    runtimeUvMode: 'native Sprocket UVs using one normal BC3 vehicle texture, no automatic atlas'
  };
  textureMetadata.destroyedMasks = {
    x: xDamageMask ? {
      source: xDamageMask.source,
      width: xDamageMask.image.width,
      height: xDamageMask.image.height,
      channel: 'alpha'
    } : null,
    xx: xxDamageMask ? {
      source: xxDamageMask.source,
      width: xxDamageMask.image.width,
      height: xxDamageMask.image.height,
      channel: 'alpha'
    } : null,
    fallback: 'procedural soot when a mask is missing'
  };
  const customSkinTemplates = options.generateCustomSkinTemplates === false
    ? null
    : generateCustomSkinTemplates(entityDirectory, bakedPaint, {
      size: options.skinTemplateSize,
      sources: options.skinTemplateMeshes
    });
  textureMetadata.customSkinTemplates = customSkinTemplates ? {
    directory: customSkinTemplates.directory,
    activation: customSkinTemplates.activation,
    defaultRuntimeTexturesUnchanged: customSkinTemplates.defaultRuntimeTexturesUnchanged,
    uvMode: customSkinTemplates.uvMode,
    size: customSkinTemplates.size,
    groupCount: customSkinTemplates.groups.length
  } : null;
  references.push(
    `textures/runtime/${runtimeName}`,
    `textures/runtime/${specularName}`,
    `textures/runtime/${normalName}`,
    `textures/runtime/${xRuntimeName}`,
    `textures/runtime/${xSpecularName}`,
    `textures/runtime/${xxRuntimeName}`,
    `textures/runtime/${xxSpecularName}`
  );
  if (customSkinTemplates) references.push(...customSkinTemplates.references);
  const vehicleDiffuse = 'textures/runtime/s2g_vehicle_diffuse';
  const vehicleSpecular = 'textures/runtime/s2g_vehicle_specular';
  const vehicleNormal = 'textures/runtime/s2g_vehicle_normal_bc3';
  const xDiffuse = 'textures/runtime/s2g_vehicle_x_diffuse';
  const xSpecular = 'textures/runtime/s2g_vehicle_x_specular';
  const xxDiffuse = 'textures/runtime/s2g_vehicle_xx_diffuse';
  const xxSpecular = 'textures/runtime/s2g_vehicle_xx_specular';
  const decalMaterialName = 's2g_vehicle_decal.mtl';
  if (enableAtlas && assetsByImage.size) {
    const atlasSize = Math.max(1024, Math.min(4096, 2 ** Math.ceil(Math.log2(
      Math.max(sourcePaint.width, sourcePaint.height) * 2
    ))));
    const layout = vehicleAtlasLayout(assetsByImage.size);
    const bakedAtlas = atlasImage(atlasSize);
    for (const rect of Object.values(layout.zones)) blitScaled(bakedPaint, bakedAtlas, rect, layout.paddingPixels);
    for (const asset of assetsByImage.values()) {
      asset.rect = layout.emblems[asset.index];
      blitScaled(asset.image, bakedAtlas, asset.rect, layout.paddingPixels);
    }
    const atlasRuntimeName = 's2g_vehicle_atlas_diffuse.tga';
    fs.writeFileSync(path.join(runtimeDirectory, atlasRuntimeName), encodeTga(bakedAtlas));
    fs.writeFileSync(
      path.join(entityDirectory, decalMaterialName),
      textureMaterial('textures/runtime/s2g_vehicle_atlas_diffuse', 'blend'),
      'utf8'
    );
    references.push(`textures/runtime/${atlasRuntimeName}`, decalMaterialName);
    textureMetadata.atlas = {
      size: atlasSize,
      layout,
      runtimeTexture: `textures/runtime/${atlasRuntimeName}`
    };
  }

  const instances = [];
  for (const [index, decal] of runtimeDecals.entries()) {
    const source = resolveUserTexture(ir.source.path, decal.imageUrl);
    if (!source || path.extname(source).toLowerCase() !== '.png') continue;
    const asset = assetsByImage.get(path.resolve(source).toLowerCase());
    const fileName = `s2g_decal_${String(index + 1).padStart(3, '0')}.ply`;
    const atlas = textureMetadata.atlas;
    const built = decalMesh(ir, decal, options.rig, options.gemScale, decalMaterialName, {
      rect: asset.rect,
      size: atlas.size,
      paddingPixels: atlas.layout.paddingPixels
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
      runtimeTexture: atlas.runtimeTexture
    });
  }
  textureMetadata.decals.exportedCount = instances.length;
  textureMetadata.decals.skippedCount = Math.max(0, sourceDecals.length - instances.length);
  if (exportRuntimeDecals && textureMetadata.decals.skippedCount > 0) {
    textureMetadata.decals.skippedReason = 'source decal texture unresolved or unsupported';
  }
  return {
    references,
    vehicleDiffuse,
    vehicleSpecular,
    vehicleNormal,
    atlasDiffuse: null,
    atlasSpecular: null,
    atlasNormal: null,
    destroyedTextureVariants: {
      x: {
        materialName: 's2g_vehicle_x.mtl',
        diffuse: xDiffuse,
        specular: xSpecular,
        normal: vehicleNormal,
        material: textureMaterial(xDiffuse, 'test', { bump: vehicleNormal, specular: xSpecular })
      },
      xx: {
        materialName: 's2g_vehicle_xx.mtl',
        diffuse: xxDiffuse,
        specular: xxSpecular,
        normal: vehicleNormal,
        material: textureMaterial(xxDiffuse, 'test', { bump: vehicleNormal, specular: xxSpecular })
      }
    },
    material: textureMaterial(vehicleDiffuse, 'test', {
      bump: vehicleNormal,
      specular: vehicleSpecular
    }),
    primaryPaint,
    bakeMethod: 'normal runtime vehicle texture; native Sprocket UVs; BC3/DXT5 normal map; Sprocket saturation/tint/condition/grime plus ARM roughness/metallic',
    runtimeUvMode: 'native_vehicle_uv_bc3_normal',
    paintSource,
    paintResolution,
    atlas: null,
    customSkinTemplates,
    textureMetadata,
    uniqueEmblemCount: assetsByImage.size,
    decalCount: instances.length,
    sourceDecalCount: sourceDecals.length,
    skippedDecalCount: textureMetadata.decals.skippedCount,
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
