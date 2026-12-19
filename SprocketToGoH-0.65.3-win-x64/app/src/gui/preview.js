'use strict';

const fs = require('fs');
const path = require('path');
const { parseEply } = require('../s2g/goh/eply');
const { parseSdl, groupName, groups, positionalValues } = require('../s2g/goh/sdl-parser');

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

function identityTransform() {
  return { m: [1, 0, 0, 0, 1, 0, 0, 0, 1], t: [0, 0, 0] };
}

function transformPointRaw(transform, point) {
  const m = transform.m;
  const t = transform.t;
  return [
    m[0] * point[0] + m[1] * point[1] + m[2] * point[2] + t[0],
    m[3] * point[0] + m[4] * point[1] + m[5] * point[2] + t[1],
    m[6] * point[0] + m[7] * point[1] + m[8] * point[2] + t[2]
  ];
}

function transformDirectionRaw(transform, direction) {
  const m = transform.m;
  return [
    m[0] * direction[0] + m[1] * direction[1] + m[2] * direction[2],
    m[3] * direction[0] + m[4] * direction[1] + m[5] * direction[2],
    m[6] * direction[0] + m[7] * direction[1] + m[8] * direction[2]
  ];
}

function multiplyTransform(parent, local) {
  const a = parent.m;
  const b = local.m;
  return {
    m: [
      a[0] * b[0] + a[1] * b[3] + a[2] * b[6],
      a[0] * b[1] + a[1] * b[4] + a[2] * b[7],
      a[0] * b[2] + a[1] * b[5] + a[2] * b[8],
      a[3] * b[0] + a[4] * b[3] + a[5] * b[6],
      a[3] * b[1] + a[4] * b[4] + a[5] * b[7],
      a[3] * b[2] + a[4] * b[5] + a[5] * b[8],
      a[6] * b[0] + a[7] * b[3] + a[8] * b[6],
      a[6] * b[1] + a[7] * b[4] + a[8] * b[7],
      a[6] * b[2] + a[7] * b[5] + a[8] * b[8]
    ],
    t: transformPointRaw(parent, local.t)
  };
}

function basisRowsToTransformMatrix(values) {
  const rows = values.slice(0, 9).map(Number);
  return [
    rows[0], rows[3], rows[6],
    rows[1], rows[4], rows[7],
    rows[2], rows[5], rows[8]
  ];
}

function localTransformFromBone(node) {
  const local = identityTransform();
  for (const child of groups(node, 'brace')) {
    const name = groupName(child);
    const values = positionalValues(child).map(Number);
    if (name === 'Position' && values.length >= 3) {
      local.t = values.slice(0, 3);
    } else if (name === 'orientation' && values.length >= 9) {
      local.m = basisRowsToTransformMatrix(values);
    } else if (name === 'matrix34' && values.length >= 12) {
      local.m = basisRowsToTransformMatrix(values);
      local.t = values.slice(9, 12);
    }
  }
  return local;
}

function volumeViewName(node) {
  const values = positionalValues(node);
  return values.length ? String(values[0]) : null;
}

function resolveVolumePath(root, entityDirectory, fileName) {
  const normalized = String(fileName || '').replace(/\\/g, '/');
  if (!normalized) return null;
  if (normalized.startsWith('/entity/')) {
    return path.join(path.resolve(root), 'resource', ...normalized.replace(/^\/+/, '').split('/'));
  }
  return path.join(entityDirectory, ...normalized.split('/'));
}

function mdlPathForPreview(entityDirectory, visualManifest, playableManifest) {
  const candidates = [
    playableManifest && playableManifest.visual && playableManifest.visual.modelVfs,
    visualManifest && visualManifest.entityId && `${visualManifest.entityId}.mdl`
  ].filter(Boolean).map((name) => path.join(entityDirectory, path.basename(String(name))));
  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) return candidate;
  }
  const first = collectFiles(entityDirectory, '.mdl', 1)[0];
  return first || null;
}

function collectVolumeInstances(root, entityDirectory, visualManifest, playableManifest) {
  const mdlPath = mdlPathForPreview(entityDirectory, visualManifest, playableManifest);
  if (!mdlPath || !fs.existsSync(mdlPath)) return [];
  let tree;
  try {
    tree = parseSdl(fs.readFileSync(mdlPath, 'utf8'));
  } catch (_error) {
    return [];
  }
  const instances = [];
  function visit(node, transform, boneName = 'root') {
    for (const child of groups(node, 'brace')) {
      const name = groupName(child);
      if (name === 'bone') {
        const atoms = child.children.slice(1)
          .filter((entry) => entry.kind === 'atom' || entry.kind === 'string')
          .map((entry) => String(entry.value));
        const nextBoneName = atoms[atoms.length - 1] || boneName;
        visit(child, multiplyTransform(transform, localTransformFromBone(child)), nextBoneName);
      } else if (name === 'VolumeView') {
        const fileName = volumeViewName(child);
        const filePath = resolveVolumePath(root, entityDirectory, fileName);
        if (filePath && fs.existsSync(filePath)) {
          instances.push({ fileName, filePath, boneName, transform });
        }
      } else {
        visit(child, transform, boneName);
      }
    }
  }
  visit(tree, identityTransform());
  return instances;
}

function rounded(value) {
  const result = Math.round(Number(value) * 1000) / 1000;
  return Object.is(result, -0) ? 0 : result;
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

function previewMeshFromEply(entityDirectory, instance, parsed, material, triangleBudget) {
  const positions = [];
  const normals = [];
  const transform = instance.transform || identityTransform();
  for (const vertex of parsed.vertices) {
    positions.push(...gemToPreview(transformPointRaw(transform, vertex.position)));
    normals.push(...normalToPreview(transformDirectionRaw(transform, vertex.normal)));
  }
  const first = Number(material.firstTriangle) * 3;
  const length = Number(material.triangleCount) * 3;
  const rawIndices = parsed.indices.slice(first, first + length);
  const availableTriangles = Math.floor(rawIndices.length / 3);
  const triangles = Math.min(availableTriangles, triangleBudget.remaining);
  triangleBudget.remaining -= triangles;
  return {
    name: `${path.basename(instance.filePath)}:${instance.boneName || 'root'}`,
    file: path.basename(instance.filePath),
    bone: instance.boneName || null,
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
  const volumeInstances = collectVolumeInstances(root, entityDirectory, visualManifest || {}, playableManifest || {});
  const fallbackFiles = collectFiles(entityDirectory, '.ply').map((filePath) => ({
    fileName: path.basename(filePath),
    filePath,
    boneName: 'raw',
    transform: identityTransform()
  }));
  const instances = volumeInstances.length ? volumeInstances : fallbackFiles;
  if (!instances.length) {
    const error = new Error(`Aucun mesh .ply GoH trouve dans ${entityDirectory}.`);
    error.code = 'PREVIEW_MESH_MISSING';
    throw error;
  }
  const meshes = [];
  const bounds = { min: [Infinity, Infinity, Infinity], max: [-Infinity, -Infinity, -Infinity] };
  const triangleBudget = { remaining: MAX_PREVIEW_TRIANGLES };
  const skipped = [];
  const parsedByFile = new Map();
  for (const instance of instances) {
    if (triangleBudget.remaining <= 0) {
      skipped.push({ file: path.basename(instance.filePath), reason: 'triangle_budget_reached' });
      continue;
    }
    let parsed;
    try {
      if (!parsedByFile.has(instance.filePath)) {
        parsedByFile.set(instance.filePath, parseEply(fs.readFileSync(instance.filePath)));
      }
      parsed = parsedByFile.get(instance.filePath);
    } catch (error) {
      skipped.push({ file: path.basename(instance.filePath), reason: error.message });
      continue;
    }
    for (const vertex of parsed.vertices) {
      const position = gemToPreview(transformPointRaw(instance.transform || identityTransform(), vertex.position));
      for (let axis = 0; axis < 3; axis += 1) {
        bounds.min[axis] = Math.min(bounds.min[axis], position[axis]);
        bounds.max[axis] = Math.max(bounds.max[axis], position[axis]);
      }
    }
    for (const material of parsed.materials) {
      if (triangleBudget.remaining <= 0) break;
      const mesh = previewMeshFromEply(entityDirectory, instance, parsed, material, triangleBudget);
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
    instanceCount: instances.length,
    transformSource: volumeInstances.length ? 'mdl_bone_volumeview_instances' : 'raw_ply_files',
    note: 'Preview WebGL construite depuis les fichiers EPLY GoH stagés. Le lighting GEM exact et les shaders TGA/DDS du jeu ne sont pas executes.'
  };
}

module.exports = {
  buildPreviewScene,
  entityDirectoryFromVfs,
  findPreviewEntityDirectory,
  collectFiles,
  collectVolumeInstances
};
