'use strict';

const fs = require('fs');
const path = require('path');
const { parseEply } = require('../s2g/goh/eply');

const MAX_PREVIEW_TRIANGLES = 260000;
const MAX_PREVIEW_FILES = 320;

function readJson(filePath) {
  if (!fs.existsSync(filePath)) return null;
  return JSON.parse(fs.readFileSync(filePath, 'utf8'));
}

function entityDirectoryFromVfs(root, vfsPath) {
  const normalized = String(vfsPath || '').replace(/\\/g, '/').replace(/^\/+/, '');
  if (!normalized.toLowerCase().startsWith('entity/')) return null;
  return path.join(path.resolve(root), 'resource', ...normalized.split('/'));
}

function defaultVisualEntityDirectory(root, visualManifest) {
  if (!visualManifest || !visualManifest.entityId) return null;
  return path.join(
    path.resolve(root),
    'resource',
    'entity',
    '-vehicle',
    's2g',
    'development',
    visualManifest.entityId
  );
}

function findPreviewEntityDirectory(root, visualManifest, playableManifest) {
  const playableDirectory = entityDirectoryFromVfs(
    root,
    playableManifest && playableManifest.paths && playableManifest.paths.entityDirectoryVfs
  );
  if (playableDirectory && fs.existsSync(playableDirectory)) return playableDirectory;
  const developmentDirectory = defaultVisualEntityDirectory(root, visualManifest);
  if (developmentDirectory && fs.existsSync(developmentDirectory)) return developmentDirectory;
  return playableDirectory || developmentDirectory;
}

function collectFiles(directory, extension, limit = MAX_PREVIEW_FILES) {
  const results = [];
  const pending = [directory];
  while (pending.length && results.length < limit) {
    const current = pending.pop();
    let entries = [];
    try { entries = fs.readdirSync(current, { withFileTypes: true }); } catch { continue; }
    entries.sort((left, right) => left.name.localeCompare(right.name));
    for (const entry of entries) {
      const filePath = path.join(current, entry.name);
      if (entry.isDirectory()) {
        if (!['textures', 'x'].includes(entry.name.toLowerCase())) pending.push(filePath);
      } else if (entry.isFile() && entry.name.toLowerCase().endsWith(extension)) {
        results.push(filePath);
        if (results.length >= limit) break;
      }
    }
  }
  return results.sort((left, right) => path.basename(left).localeCompare(path.basename(right)));
}

function rounded(value) {
  return Math.round(Number(value) * 1000) / 1000;
}

function gemToPreview(position) {
  return [rounded(position[0]), rounded(position[2]), rounded(-position[1])];
}

function normalToPreview(normal) {
  if (!Array.isArray(normal) || normal.length !== 3) return [0, 1, 0];
  return [rounded(normal[0]), rounded(normal[2]), rounded(-normal[1])];
}

function deterministicColor(seed) {
  let hash = 2166136261;
  for (const character of String(seed || 'material')) {
    hash ^= character.charCodeAt(0);
    hash = Math.imul(hash, 16777619);
  }
  return [
    0.28 + ((hash >>> 0) & 0xff) / 650,
    0.28 + ((hash >>> 8) & 0xff) / 650,
    0.28 + ((hash >>> 16) & 0xff) / 650,
    1
  ].map((value, index) => index === 3 ? 1 : rounded(Math.min(0.72, value)));
}

function materialColor(entityDirectory, materialName) {
  const lower = String(materialName || '').toLowerCase();
  if (lower.includes('track')) return [0.16, 0.2, 0.22, 1];
  if (lower.includes('wheel') || lower.includes('powertrain')) return [0.18, 0.22, 0.23, 1];
  if (lower.includes('decal')) return [0.9, 0.88, 0.78, 1];
  const materialPath = path.join(entityDirectory, materialName || '');
  if (fs.existsSync(materialPath)) {
    const source = fs.readFileSync(materialPath, 'utf8');
    const match = source.match(/\{color\s+"?([0-9.\s]+)"?\}/i);
    if (match) {
      const values = match[1].trim().split(/\s+/).map(Number);
      if (values.length >= 3 && values.slice(0, 3).every(Number.isFinite)) {
        const alpha = Number.isFinite(values[3]) ? values[3] : 255;
        return [values[0], values[1], values[2], alpha].map((value) => rounded(Math.max(0, Math.min(255, value)) / 255));
      }
    }
  }
  return deterministicColor(materialName);
}

function previewMeshFromEply(entityDirectory, filePath, parsed, material, triangleBudget) {
  const positions = [];
  const normals = [];
  for (const vertex of parsed.vertices) {
    positions.push(...gemToPreview(vertex.position));
    normals.push(...normalToPreview(vertex.normal));
  }
  const first = Number(material.firstTriangle) * 3;
  const length = Number(material.triangleCount) * 3;
  const rawIndices = parsed.indices.slice(first, first + length);
  const availableTriangles = Math.floor(rawIndices.length / 3);
  const triangles = Math.min(availableTriangles, triangleBudget.remaining);
  triangleBudget.remaining -= triangles;
  return {
    name: path.basename(filePath),
    material: material.name,
    color: materialColor(entityDirectory, material.name),
    positions,
    normals,
    indices: rawIndices.slice(0, triangles * 3),
    vertexCount: parsed.vertexCount,
    triangleCount: triangles,
    sourceTriangleCount: availableTriangles
  };
}

function buildPreviewScene(modRoot) {
  const root = path.resolve(modRoot);
  const visualManifest = readJson(path.join(root, 's2g-vehicle-visual.json'));
  const playableManifest = readJson(path.join(root, 's2g-playable-manifest.json'));
  if (!visualManifest && !playableManifest) {
    const error = new Error(`Aucune conversion S2G valide dans ${root}.`);
    error.code = 'PREVIEW_MANIFEST_MISSING';
    throw error;
  }
  const entityDirectory = findPreviewEntityDirectory(root, visualManifest || {}, playableManifest || {});
  if (!entityDirectory || !fs.existsSync(entityDirectory)) {
    const error = new Error(`Dossier visuel introuvable pour la preview : ${entityDirectory || '<inconnu>'}`);
    error.code = 'PREVIEW_ENTITY_MISSING';
    throw error;
  }
  const files = collectFiles(entityDirectory, '.ply');
  if (!files.length) {
    const error = new Error(`Aucun mesh .ply GoH trouve dans ${entityDirectory}.`);
    error.code = 'PREVIEW_MESH_MISSING';
    throw error;
  }
  const meshes = [];
  const bounds = { min: [Infinity, Infinity, Infinity], max: [-Infinity, -Infinity, -Infinity] };
  const triangleBudget = { remaining: MAX_PREVIEW_TRIANGLES };
  const skipped = [];
  for (const filePath of files) {
    if (triangleBudget.remaining <= 0) {
      skipped.push({ file: path.basename(filePath), reason: 'triangle_budget_reached' });
      continue;
    }
    let parsed;
    try {
      parsed = parseEply(fs.readFileSync(filePath));
    } catch (error) {
      skipped.push({ file: path.basename(filePath), reason: error.message });
      continue;
    }
    for (const vertex of parsed.vertices) {
      const position = gemToPreview(vertex.position);
      for (let axis = 0; axis < 3; axis += 1) {
        bounds.min[axis] = Math.min(bounds.min[axis], position[axis]);
        bounds.max[axis] = Math.max(bounds.max[axis], position[axis]);
      }
    }
    for (const material of parsed.materials) {
      if (triangleBudget.remaining <= 0) break;
      const mesh = previewMeshFromEply(entityDirectory, filePath, parsed, material, triangleBudget);
      if (mesh.indices.length) meshes.push(mesh);
    }
  }
  if (!meshes.length) {
    const error = new Error('Aucun mesh lisible pour la preview.');
    error.code = 'PREVIEW_EMPTY';
    throw error;
  }
  const safeBounds = bounds.min.every(Number.isFinite) && bounds.max.every(Number.isFinite)
    ? bounds
    : { min: [-1, -1, -1], max: [1, 1, 1] };
  const vehicleName = playableManifest && playableManifest.vehicle && playableManifest.vehicle.name ||
    visualManifest && visualManifest.vehicle && visualManifest.vehicle.name ||
    visualManifest && visualManifest.entityId ||
    path.basename(root);
  return {
    schemaVersion: '1.0.0',
    source: root,
    vehicleName,
    entityId: playableManifest && playableManifest.entityId || visualManifest && visualManifest.entityId || null,
    entityDirectory,
    bounds: safeBounds,
    meshes,
    skipped,
    limited: triangleBudget.remaining <= 0,
    maxTriangles: MAX_PREVIEW_TRIANGLES,
    triangleCount: meshes.reduce((sum, mesh) => sum + mesh.triangleCount, 0),
    meshCount: meshes.length,
    note: 'Preview WebGL construite depuis les fichiers EPLY GoH stagés. Le lighting GEM exact et les shaders TGA/DDS du jeu ne sont pas executes.'
  };
}

module.exports = {
  buildPreviewScene,
  entityDirectoryFromVfs,
  findPreviewEntityDirectory,
  collectFiles
};
