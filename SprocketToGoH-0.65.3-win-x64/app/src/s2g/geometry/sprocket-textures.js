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

function fillRect(image, x, y, width, height, colour) {
  const x0 = Math.max(0, Math.floor(Number(x)));
  const y0 = Math.max(0, Math.floor(Number(y)));
  const x1 = Math.min(image.width, Math.ceil(Number(x) + Number(width)));
  const y1 = Math.min(image.height, Math.ceil(Number(y) + Number(height)));
  for (let py = y0; py < y1; py += 1) {
    for (let px = x0; px < x1; px += 1) {
      blendPixel(image, px, py, colour);
    }
  }
}

function drawRect(image, x, y, width, height, colour, lineWidth = 2) {
  drawLine(image, [x, y], [x + width, y], colour, lineWidth);
  drawLine(image, [x + width, y], [x + width, y + height], colour, lineWidth);
  drawLine(image, [x + width, y + height], [x, y + height], colour, lineWidth);
  drawLine(image, [x, y + height], [x, y], colour, lineWidth);
}

const FONT_5X7 = {
  A: ['01110', '10001', '10001', '11111', '10001', '10001', '10001'],
  B: ['11110', '10001', '10001', '11110', '10001', '10001', '11110'],
  C: ['01111', '10000', '10000', '10000', '10000', '10000', '01111'],
  D: ['11110', '10001', '10001', '10001', '10001', '10001', '11110'],
  E: ['11111', '10000', '10000', '11110', '10000', '10000', '11111'],
  F: ['11111', '10000', '10000', '11110', '10000', '10000', '10000'],
  G: ['01111', '10000', '10000', '10011', '10001', '10001', '01111'],
  H: ['10001', '10001', '10001', '11111', '10001', '10001', '10001'],
  I: ['11111', '00100', '00100', '00100', '00100', '00100', '11111'],
  J: ['00111', '00010', '00010', '00010', '10010', '10010', '01100'],
  K: ['10001', '10010', '10100', '11000', '10100', '10010', '10001'],
  L: ['10000', '10000', '10000', '10000', '10000', '10000', '11111'],
  M: ['10001', '11011', '10101', '10101', '10001', '10001', '10001'],
  N: ['10001', '11001', '10101', '10011', '10001', '10001', '10001'],
  O: ['01110', '10001', '10001', '10001', '10001', '10001', '01110'],
  P: ['11110', '10001', '10001', '11110', '10000', '10000', '10000'],
  Q: ['01110', '10001', '10001', '10001', '10101', '10010', '01101'],
  R: ['11110', '10001', '10001', '11110', '10100', '10010', '10001'],
  S: ['01111', '10000', '10000', '01110', '00001', '00001', '11110'],
  T: ['11111', '00100', '00100', '00100', '00100', '00100', '00100'],
  U: ['10001', '10001', '10001', '10001', '10001', '10001', '01110'],
  V: ['10001', '10001', '10001', '10001', '10001', '01010', '00100'],
  W: ['10001', '10001', '10001', '10101', '10101', '10101', '01010'],
  X: ['10001', '10001', '01010', '00100', '01010', '10001', '10001'],
  Y: ['10001', '10001', '01010', '00100', '00100', '00100', '00100'],
  Z: ['11111', '00001', '00010', '00100', '01000', '10000', '11111'],
  0: ['01110', '10001', '10011', '10101', '11001', '10001', '01110'],
  1: ['00100', '01100', '00100', '00100', '00100', '00100', '01110'],
  2: ['01110', '10001', '00001', '00010', '00100', '01000', '11111'],
  3: ['11110', '00001', '00001', '01110', '00001', '00001', '11110'],
  4: ['00010', '00110', '01010', '10010', '11111', '00010', '00010'],
  5: ['11111', '10000', '10000', '11110', '00001', '00001', '11110'],
  6: ['01110', '10000', '10000', '11110', '10001', '10001', '01110'],
  7: ['11111', '00001', '00010', '00100', '01000', '01000', '01000'],
  8: ['01110', '10001', '10001', '01110', '10001', '10001', '01110'],
  9: ['01110', '10001', '10001', '01111', '00001', '00001', '01110'],
  '-': ['00000', '00000', '00000', '11111', '00000', '00000', '00000'],
  '/': ['00001', '00001', '00010', '00100', '01000', '10000', '10000'],
  ' ': ['00000', '00000', '00000', '00000', '00000', '00000', '00000']
};

function drawText(image, text, x, y, colour, scale = 2) {
  let cursor = Math.round(Number(x));
  const top = Math.round(Number(y));
  for (const rawChar of String(text || '').toUpperCase()) {
    const glyph = FONT_5X7[rawChar] || FONT_5X7[' '];
    for (let row = 0; row < glyph.length; row += 1) {
      for (let column = 0; column < glyph[row].length; column += 1) {
        if (glyph[row][column] !== '1') continue;
        fillRect(image, cursor + column * scale, top + row * scale, scale, scale, colour);
      }
    }
    cursor += 6 * scale;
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

function triangleNormal(vertices, ia, ib, ic) {
  const a = vertices[ia] && vertices[ia].position;
  const b = vertices[ib] && vertices[ib].position;
  const c = vertices[ic] && vertices[ic].position;
  if (!Array.isArray(a) || !Array.isArray(b) || !Array.isArray(c)) return [0, 0, 1];
  return normalize(cross(vectorSubtract(b, a), vectorSubtract(c, a)));
}

function customSkinIslandKey(normal) {
  const abs = normal.map((value) => Math.abs(Number(value) || 0));
  if (abs[2] >= abs[0] && abs[2] >= abs[1]) return normal[2] >= 0 ? 'top' : 'bottom';
  if (abs[1] >= abs[0] && abs[1] >= abs[2]) return normal[1] >= 0 ? 'right' : 'left';
  return normal[0] >= 0 ? 'front' : 'rear';
}

function customSkinIslandLabel(groupName, key) {
  const turret = /^turret/i.test(String(groupName || ''));
  const labels = turret
    ? {
      top: 'TURRET ROOF',
      bottom: 'TURRET BOTTOM',
      left: 'LEFT TURRET',
      right: 'RIGHT TURRET',
      front: 'TURRET FRONT',
      rear: 'TURRET REAR',
      other: 'OTHER'
    }
    : {
      top: 'HULL TOP',
      bottom: 'HULL BOTTOM',
      left: 'LEFT HULL',
      right: 'RIGHT HULL',
      front: 'HULL FRONT',
      rear: 'HULL REAR',
      other: 'OTHER'
    };
  return labels[key] || labels.other;
}

function customSkinProjection(position, key) {
  const p = Array.isArray(position) ? position.map(Number) : [0, 0, 0];
  if (key === 'top' || key === 'bottom') return [p[0], p[1]];
  if (key === 'front' || key === 'rear') return [p[1], p[2]];
  return [p[0], p[2]];
}

function expandBounds(bounds, point) {
  if (!bounds) return { min: [...point], max: [...point] };
  bounds.min[0] = Math.min(bounds.min[0], point[0]);
  bounds.min[1] = Math.min(bounds.min[1], point[1]);
  bounds.max[0] = Math.max(bounds.max[0], point[0]);
  bounds.max[1] = Math.max(bounds.max[1], point[1]);
  return bounds;
}

const CUSTOM_SKIN_RECT_LAYOUT = {
  top: { x: 0.05, y: 0.04, width: 0.90, height: 0.27 },
  left: { x: 0.05, y: 0.36, width: 0.42, height: 0.29 },
  right: { x: 0.53, y: 0.36, width: 0.42, height: 0.29 },
  front: { x: 0.05, y: 0.72, width: 0.18, height: 0.21 },
  rear: { x: 0.28, y: 0.72, width: 0.18, height: 0.21 },
  bottom: { x: 0.51, y: 0.72, width: 0.18, height: 0.21 },
  other: { x: 0.74, y: 0.72, width: 0.21, height: 0.21 }
};

const CUSTOM_SKIN_ISLAND_ORDER = ['top', 'left', 'right', 'front', 'rear', 'bottom', 'other'];

function customSkinRectForKey(key) {
  return CUSTOM_SKIN_RECT_LAYOUT[key] || CUSTOM_SKIN_RECT_LAYOUT.other;
}

function mapProjectedPointToCustomUv(point, bounds, rect, paddingUv) {
  const spanU = Math.max(1e-9, bounds.max[0] - bounds.min[0]);
  const spanV = Math.max(1e-9, bounds.max[1] - bounds.min[1]);
  const normalizedU = (point[0] - bounds.min[0]) / spanU;
  const normalizedV = (point[1] - bounds.min[1]) / spanV;
  const usableW = Math.max(1e-6, rect.width - paddingUv * 2);
  const usableH = Math.max(1e-6, rect.height - paddingUv * 2);
  const imageU = rect.x + paddingUv + Math.max(0, Math.min(1, normalizedU)) * usableW;
  const imageVFromTop = rect.y + paddingUv + (1 - Math.max(0, Math.min(1, normalizedV))) * usableH;
  return [
    Math.max(0, Math.min(1, imageU)),
    Math.max(0, Math.min(1, 1 - imageVFromTop))
  ];
}

function copyVertexForCustomUv(vertex, uv, material) {
  const result = {
    position: Array.isArray(vertex.position) ? [...vertex.position] : [0, 0, 0],
    normal: Array.isArray(vertex.normal) ? [...vertex.normal] : [0, 0, 1],
    uv: [...uv]
  };
  if (vertex.skinWeight !== undefined) result.skinWeight = vertex.skinWeight;
  if (vertex.boneIndices) result.boneIndices = [...vertex.boneIndices];
  if (material) result.material = material;
  return result;
}

function collectCustomSkinFaces(entries) {
  const faces = [];
  const islandBounds = new Map();
  for (const [entryIndex, entry] of entries.entries()) {
    const mesh = entry && entry.mesh;
    const vertices = mesh && mesh.vertices || [];
    const indices = mesh && mesh.indices || [];
    for (let index = 0; index + 2 < indices.length; index += 3) {
      const sourceIndices = [indices[index], indices[index + 1], indices[index + 2]];
      if (sourceIndices.some((vertexIndex) => !vertices[vertexIndex])) continue;
      const normal = triangleNormal(vertices, sourceIndices[0], sourceIndices[1], sourceIndices[2]);
      const islandKey = customSkinIslandKey(normal);
      const projected = sourceIndices.map((vertexIndex) =>
        customSkinProjection(vertices[vertexIndex].position, islandKey)
      );
      for (const point of projected) {
        islandBounds.set(islandKey, expandBounds(islandBounds.get(islandKey), point));
      }
      faces.push({
        entryIndex,
        sourceIndices,
        islandKey,
        projected
      });
    }
  }
  return { faces, islandBounds };
}

function buildCustomSkinMeshes(entries, groupName, materialName, size) {
  const { faces, islandBounds } = collectCustomSkinFaces(entries);
  const paddingUv = Math.max(2, Math.round(size * 0.006)) / size;
  const byEntry = new Map();
  const islandUsage = new Set();
  for (const [entryIndex, entry] of entries.entries()) {
    const mesh = entry.mesh || {};
    byEntry.set(entryIndex, {
      ...entry,
      customMesh: {
        material: materialName,
        skin: mesh.skin ? { bones: [...mesh.skin.bones] } : undefined,
        vertices: [],
        indices: []
      }
    });
  }
  for (const face of faces) {
    const entry = entries[face.entryIndex];
    const mesh = entry.mesh;
    const target = byEntry.get(face.entryIndex).customMesh;
    const bounds = islandBounds.get(face.islandKey);
    const rect = customSkinRectForKey(face.islandKey);
    const baseIndex = target.vertices.length;
    for (let corner = 0; corner < 3; corner += 1) {
      const sourceVertex = mesh.vertices[face.sourceIndices[corner]];
      const uv = mapProjectedPointToCustomUv(face.projected[corner], bounds, rect, paddingUv);
      target.vertices.push(copyVertexForCustomUv(sourceVertex, uv));
    }
    target.indices.push(baseIndex, baseIndex + 1, baseIndex + 2);
    islandUsage.add(face.islandKey);
  }
  const islands = CUSTOM_SKIN_ISLAND_ORDER
    .filter((key) => islandUsage.has(key))
    .map((key) => ({
      key,
      label: customSkinIslandLabel(groupName, key),
      rect: { ...customSkinRectForKey(key) },
      projectedBounds: islandBounds.get(key)
    }));
  return {
    entries: [...byEntry.values()],
    islands,
    uvMode: 'clean_normalized_projected_custom_uv'
  };
}

function drawCustomSkinTemplate(image, groupName, islands) {
  fillRect(image, 0, 0, image.width, image.height, [44, 44, 44, 255]);
  const fills = {
    top: [235, 235, 235, 255],
    left: [190, 70, 70, 255],
    right: [65, 95, 190, 255],
    front: [70, 160, 80, 255],
    rear: [215, 185, 65, 255],
    bottom: [110, 110, 110, 255],
    other: [130, 90, 160, 255]
  };
  for (const island of islands) {
    const rect = island.rect;
    const x = rect.x * image.width;
    const y = rect.y * image.height;
    const w = rect.width * image.width;
    const h = rect.height * image.height;
    fillRect(image, x, y, w, h, fills[island.key] || fills.other);
    drawRect(image, x, y, w, h, [255, 255, 255, 240], Math.max(2, Math.round(image.width / 512)));
    const scale = Math.max(1, Math.floor(image.width / 900));
    drawText(image, island.label, x + 10, y + 10, [10, 10, 10, 230], scale);
  }
  drawText(image, /^turret/i.test(String(groupName || '')) ? 'CUSTOM TURRET SKIN' : 'CUSTOM HULL SKIN',
    image.width * 0.05, image.height * 0.965, [230, 230, 230, 230], Math.max(1, Math.floor(image.width / 1000)));
}

function drawCustomSkinUvGuide(image, islands) {
  for (const island of islands) {
    const rect = island.rect;
    const x = rect.x * image.width;
    const y = rect.y * image.height;
    const w = rect.width * image.width;
    const h = rect.height * image.height;
    fillRect(image, x, y, w, h, [40, 40, 40, 36]);
    drawRect(image, x, y, w, h, [90, 220, 255, 245], Math.max(2, Math.round(image.width / 384)));
    drawText(image, island.label, x + 10, y + 10, [255, 255, 255, 245], Math.max(1, Math.floor(image.width / 900)));
  }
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
    `- ${group.label}: edit ${group.templateFile}; use ${group.uvGuideFile} as an overlay/reference; custom UV mesh sidecars: ${(group.customMeshFiles || []).join(', ') || 'none'}.`
  ).join('\n');
  return [
    'Sprocket -> Gates of Hell custom skin templates',
    '',
    'These files are editing resources only.',
    'The converted vehicle does NOT use them automatically.',
    'The active in-game material still uses textures/runtime/s2g_vehicle_diffuse.* exactly as before.',
    'Default/native Sprocket tiled UVs are untouched.',
    '',
    'Workflow:',
    '1. Open a *_template.png file in Photoshop, GIMP, Paint.NET, etc.',
    '2. Use the matching *_uv_guide.png as a reference layer if needed.',
    '3. Save your edited custom texture under a new name.',
    '4. Use the generated *_custom_uv.ply sidecar mesh/material when you want this clean UV layout in game.',
    '5. Manually change the custom material diffuse path to your edited texture.',
    '',
    'Generated groups:',
    groups || '- vehicle_chassis: no UV source mesh was available, but the base template was still written.',
    '',
    'Notes:',
    '- Custom template UVs are clean projected UVs normalized inside 0..1.',
    '- Gates of Hell EPLY meshes expose one active UV set, so the clean UV layout is exported as alternative sidecar meshes instead of replacing the default meshes.',
    '- Important visible islands are separated: left, right, front, rear, top/roof and bottom/other.',
    '- If you keep UV guide lines visible in your final custom texture, they will appear in game.'
  ].join('\n');
}

function generateCustomSkinTemplates(entityDirectory, tile, options = {}) {
  const size = Math.max(64, Math.min(4096, Math.floor(Number(options.size) || DEFAULT_CUSTOM_SKIN_TEMPLATE_SIZE)));
  const directory = path.join(entityDirectory, 'textures', 'custom_skin_templates');
  fs.mkdirSync(directory, { recursive: true });
  const groups = skinTemplateGroups(options.sources);
  const turretGroupCount = [...groups.keys()].filter((group) => /^turret_\d+$/i.test(group)).length;
  const references = [];
  const metadata = {
    schemaVersion: '1.0.0',
    directory: 'textures/custom_skin_templates',
    activation: 'manual_only',
    defaultRuntimeTexturesUnchanged: true,
    uvMode: 'separate clean normalized custom UV unwrap; default runtime mesh/material UVs unchanged',
    gohCompatibility: 'EPLY exposes one active UV set, so custom UVs are exported as alternative sidecar meshes/materials',
    size,
    groups: []
  };
  for (const [groupName, entries] of groups.entries()) {
    const stem = skinTemplateFileStem(groupName, turretGroupCount);
    const templateFile = `${stem}_template.png`;
    const uvGuideFile = `${stem}_uv_guide.png`;
    const materialFile = `${stem}_custom_skin.mtl`;
    const templateRelative = `textures/custom_skin_templates/${templateFile}`;
    const guideRelative = `textures/custom_skin_templates/${uvGuideFile}`;
    const materialRelative = `textures/custom_skin_templates/${materialFile}`;
    const customMaterialPath = path.join(directory, materialFile);
    fs.writeFileSync(
      customMaterialPath,
      textureMaterial(templateRelative.replace(/\.png$/i, ''), 'test'),
      'utf8'
    );
    references.push(materialRelative);
    const unwrap = buildCustomSkinMeshes(entries, groupName, materialRelative, size);
    const template = transparentImage(size, size);
    drawCustomSkinTemplate(template, groupName, unwrap.islands);
    fs.writeFileSync(path.join(directory, templateFile), encodePng(template));
    const guide = transparentImage(size, size);
    const entryStats = [];
    drawCustomSkinUvGuide(guide, unwrap.islands);
    const customMeshFiles = [];
    const skippedCustomMeshes = [];
    for (const [entryIndex, entry] of unwrap.entries.entries()) {
      const sourceMesh = entries[entryIndex] && entries[entryIndex].mesh || null;
      const fileStem = `${stem}_${slug(entry.label || entry.role || entry.fileName || `mesh_${entryIndex + 1}`)}_custom_uv`;
      const meshFile = `${fileStem}.ply`;
      const meshRelative = `textures/custom_skin_templates/${meshFile}`;
      if (entry.customMesh.vertices.length > 0) addMeshTangents(entry.customMesh);
      if (entry.customMesh.vertices.length > 0 && entry.customMesh.vertices.length <= 65535) {
        fs.writeFileSync(path.join(directory, meshFile), encodeEply(entry.customMesh));
        references.push(meshRelative);
        customMeshFiles.push(meshFile);
      } else {
        skippedCustomMeshes.push({
          fileName: meshFile,
          reason: entry.customMesh.vertices.length > 65535
            ? `custom UV mesh has ${entry.customMesh.vertices.length} vertices; EPLY sidecar encoder limit is 65535`
            : 'custom UV mesh has no convertible triangles'
        });
      }
      entryStats.push({
        label: entry.label || groupName,
        fileName: entry.fileName || null,
        role: entry.role || null,
        nativeUv: meshUvStatistics(sourceMesh),
        customUv: meshUvStatistics(entry.customMesh),
        customMeshFile: customMeshFiles.includes(meshFile) ? meshFile : null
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
      customMaterialFile: materialFile,
      customMaterialVfs: materialRelative.replace(/\.mtl$/i, ''),
      customMeshFiles,
      skippedCustomMeshes,
      islands: unwrap.islands.map((island) => ({
        key: island.key,
        label: island.label,
        rect: island.rect
      })),
      sourceMeshCount: entries.length,
      sources: entryStats
    });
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

const {encodeDDS,toGemNormal,half}=require('./gem-dds');
function barrelFinish(src) {
  const {image,normalAt}=require('./gem-dds');
  const diffuse=image(512),normal=image(512),specular=image(512);
  // Machined steel under the vehicle tint, with a separate radial muzzle zone.
  for(let y=0;y<512;y++)for(let x=0;x<512;x++){
    const u=(x+.5)/512,v=(y+.5)/512,i=4*(512*y+x);
    const cap=u>.75,r=Math.hypot(u-.875,v-.25);
    const bore=cap && r<.065;
    const ring=cap && Math.abs(r-.067)<.004;
    const mark=Math.sin(y*1.41)+.55*Math.cos(x*2.7+y*.8);
    const soot=cap?0:Math.pow(v,12);
    const offset=4*(Math.floor(src.height*v)*src.width+Math.floor(src.width*u));
    for(let k=0;k<3;k++){
      const colour=.62*src.rgba[offset+k]+.38*[68,71,73][k]+mark*2;
      diffuse.rgba[i+k]=bore?9:ring?115:Math.min(255,colour*(.92-.33*soot));
      specular.rgba[i+k]=bore?8:ring?132:Math.round(68+mark*4-24*soot);
    }
    diffuse.rgba[i+3]=specular.rgba[i+3]=255;
    normalAt(normal.rgba,i,ring?(u-.875)*6:0,ring?(v-.25)*6:mark*.02);
  }
  return {diffuse,normal,specular};
}
function exportCoating(directory,refs,src,name='s2g_coat') {
  // Separate tiling material for barrels, mounts and paintable parts without a dedicated asset.
  const write=(name,bytes)=>{
    fs.writeFileSync(path.join(directory,name),bytes);refs.push(name);
  };
  const maps={...src};
  for(const key of Object.keys(maps)){
    while(Math.max(maps[key].width,maps[key].height)>1024)maps[key]=half(maps[key],key==='normal');
  }
  const id='textures/runtime/'+name;
  write(id+'_bp.dds',encodeDDS(maps.normal,'normal'));
  for(const [suffix,amount] of [['',0],['_x',.45],['_xx',.72]]){
    const base=id+suffix;
    write(base+'.dds',encodeDDS(amount?damagedTextureVariant(maps.diffuse,amount):maps.diffuse));
    write(base+'_sp.dds',encodeDDS(amount?damagedTextureVariant(maps.specular,amount):maps.specular));
    write(name+suffix+'.mtl',textureMaterial(base,'test',{bump:id+'_bp',specular:base+'_sp'}));
  }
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
  let bakedPaint = applyPaintJob(sourcePaint, primaryPaint || {});
  const armSource = paintResolution && paintResolution.armSource;
  const arm = armSource && path.extname(armSource).toLowerCase() === '.png'
    ? decodePng(fs.readFileSync(armSource))
    : solidImage(255, 255, 0, 255, 4);
  let specularPaint = specularFromArm(arm, primaryPaint || {});
  const normalSource = paintResolution && paintResolution.normalSource;
  let normalPaint = normalSource && path.extname(normalSource).toLowerCase() === '.png'
    ? decodePng(fs.readFileSync(normalSource))
    : solidImage(128, 128, 255, 255, 4);
  const tile=bakedPaint;
  normalPaint=toGemNormal(normalPaint);
  let surface=null;
  if(options.plates){
    const src={diffuse:bakedPaint,normal:normalPaint,specular:specularPaint};
    const cache=new Map();
    const read=url=>{
      if(!cache.has(url)){
        const file=resolveUserTexture(ir.source.path,url);
        let img=null;
        if(file && /\.png$/i.test(file)){
          try{ img=decodePng(fs.readFileSync(file)); }catch(e){unresolved.push(url+' '+e.message);}
        }
        if(!img)unresolved.push(url);
        cache.set(url,img);
      }
      return cache.get(url);
    };
    const baked=require('./plate-atlas').bake(options.plates,ir,src,read);
    surface=baked.stats;
    for(const d of surface.decals)if(!d.pixels)unresolved.push(d.url+' (no plate intersection)');
    exportCoating(entityDirectory,references,src);
    if(ir.weapons?.length)exportCoating(entityDirectory,references,barrelFinish(tile),'s2g_barrel');
    bakedPaint=baked.maps.diffuse;normalPaint=baked.maps.normal;specularPaint=baked.maps.specular;
  }
  const runtimeName = 's2g_vehicle_diffuse.dds';
  const specularName = 's2g_vehicle_specular.dds';
  const normalName = 's2g_vehicle_normal_bc3.dds';
  const xRuntimeName = 's2g_vehicle_x_diffuse.dds';
  const xxRuntimeName = 's2g_vehicle_xx_diffuse.dds';
  const xSpecularName = 's2g_vehicle_x_specular.dds';
  const xxSpecularName = 's2g_vehicle_xx_specular.dds';
  const xDamageMask = resolveDamageMask('x', options);
  const xxDamageMask = resolveDamageMask('xx', options);
  fs.writeFileSync(path.join(runtimeDirectory, runtimeName), encodeDDS(bakedPaint));
  fs.writeFileSync(path.join(runtimeDirectory, specularName), encodeDDS(specularPaint));
  fs.writeFileSync(path.join(runtimeDirectory, normalName), encodeDDS(normalPaint,'normal'));
  fs.writeFileSync(path.join(runtimeDirectory, xRuntimeName), encodeDDS(damagedTextureVariant(bakedPaint, 0.45, xDamageMask && xDamageMask.image)));
  fs.writeFileSync(path.join(runtimeDirectory, xxRuntimeName), encodeDDS(damagedTextureVariant(bakedPaint, 0.72, xxDamageMask && xxDamageMask.image)));
  fs.writeFileSync(path.join(runtimeDirectory, xSpecularName), encodeDDS(damagedTextureVariant(specularPaint, 0.65)));
  fs.writeFileSync(path.join(runtimeDirectory, xxSpecularName), encodeDDS(damagedTextureVariant(specularPaint, 0.9)));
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
    : generateCustomSkinTemplates(entityDirectory, tile, {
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
  const mappedCount=surface?surface.decals.filter(d=>d.pixels).length:instances.length;
  if(surface){
    textureMetadata.surface=surface;
    textureMetadata.runtimeUvMode='GEM plate atlas';
    textureMetadata.decals={runtimeExportEnabled:true,sourceCount:sourceDecals.length,
      exportedCount:mappedCount,skippedCount:sourceDecals.length-mappedCount};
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
    bakeMethod: surface?'plate atlas, baked details, GEM DDS': 'normal runtime vehicle texture; native Sprocket UVs; BC3/DXT5 normal map; Sprocket saturation/tint/condition/grime plus ARM roughness/metallic',
    runtimeUvMode: surface?'plate_atlas':'native_vehicle_uv_bc3_normal',
    paintSource,
    paintResolution,
    atlas: null,
    customSkinTemplates,
    textureMetadata,
    uniqueEmblemCount: surface?new Set(surface.decals.filter(d=>d.pixels).map(d=>d.url)).size:assetsByImage.size,
    decalCount: mappedCount,
    sourceDecalCount: sourceDecals.length,
    skippedDecalCount: textureMetadata.decals.skippedCount,
    decalsEnabled: Boolean(surface)||exportRuntimeDecals,
    decalRuntimeMode: surface?'baked_plates':exportRuntimeDecals ? 'runtime_ply_enabled' : 'runtime_ply_disabled_safe_mode',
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
