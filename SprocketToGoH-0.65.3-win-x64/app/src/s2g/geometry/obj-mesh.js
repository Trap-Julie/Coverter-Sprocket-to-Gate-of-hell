'use strict';

const fs = require('fs');

function objNumber(value) {
  const result = Number(String(value).replace(',', '.'));
  if (!Number.isFinite(result)) throw new Error(`Invalid OBJ number: ${value}`);
  return result;
}

function objIndex(value, length) {
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed === 0) return null;
  return parsed > 0 ? parsed - 1 : length + parsed;
}

function normalize(vector) {
  const length = Math.hypot(...vector);
  return length > 1e-12 ? vector.map((value) => value / length) : [0, 0, 1];
}

function parseObj(source, material = 'material.mtl') {
  const positions = [];
  const normals = [];
  const uvs = [];
  const vertices = [];
  const indices = [];
  const vertexMap = new Map();
  for (const rawLine of String(source).split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const fields = line.split(/\s+/);
    if (fields[0] === 'v') positions.push(fields.slice(1, 4).map(objNumber));
    else if (fields[0] === 'vn') normals.push(normalize(fields.slice(1, 4).map(objNumber)));
    else if (fields[0] === 'vt') uvs.push(fields.slice(1, 3).map(objNumber));
    else if (fields[0] === 'f') {
      const face = fields.slice(1).map((token) => {
        const parts = token.split('/');
        const positionIndex = objIndex(parts[0], positions.length);
        const uvIndex = parts[1] ? objIndex(parts[1], uvs.length) : null;
        const normalIndex = parts[2] ? objIndex(parts[2], normals.length) : null;
        const key = `${positionIndex}/${uvIndex}/${normalIndex}`;
        if (!vertexMap.has(key)) {
          const position = positions[positionIndex];
          if (!position) throw new Error(`OBJ face references missing position ${parts[0]}.`);
          vertexMap.set(key, vertices.length);
          vertices.push({
            position: [...position],
            normal: normalIndex === null || !normals[normalIndex] ? null : [...normals[normalIndex]],
            uv: uvIndex === null || !uvs[uvIndex] ? [0, 0] : [...uvs[uvIndex]]
          });
        }
        return vertexMap.get(key);
      });
      for (let index = 1; index + 1 < face.length; index += 1) {
        indices.push(face[0], face[index], face[index + 1]);
      }
    }
  }
  if (!vertices.length || !indices.length) throw new Error('OBJ contains no indexed triangles.');
  for (let offset = 0; offset < indices.length; offset += 3) {
    const a = vertices[indices[offset]].position;
    const b = vertices[indices[offset + 1]].position;
    const c = vertices[indices[offset + 2]].position;
    const edge1 = b.map((value, axis) => value - a[axis]);
    const edge2 = c.map((value, axis) => value - a[axis]);
    const faceNormal = normalize([
      edge1[1] * edge2[2] - edge1[2] * edge2[1],
      edge1[2] * edge2[0] - edge1[0] * edge2[2],
      edge1[0] * edge2[1] - edge1[1] * edge2[0]
    ]);
    for (const vertexIndex of indices.slice(offset, offset + 3)) {
      if (!vertices[vertexIndex].normal) vertices[vertexIndex].normal = [...faceNormal];
    }
  }
  return { vertices, indices, material };
}

function parseObjFile(filePath, material) {
  const mesh = parseObj(fs.readFileSync(filePath, 'utf8'), material);
  // AssetStudio exports OBJ V from the bottom. GEM addresses the top row first.
  for (const vertex of mesh.vertices) vertex.uv[1] = 1 - vertex.uv[1];
  return mesh;
}

function ensureGemWinding(mesh) {
  for (let offset = 0; offset < mesh.indices.length; offset += 3) {
    const ids = mesh.indices.slice(offset, offset + 3);
    const [a, b, c] = ids.map((index) => mesh.vertices[index]);
    const edge1 = b.position.map((value, axis) => value - a.position[axis]);
    const edge2 = c.position.map((value, axis) => value - a.position[axis]);
    const cross = [
      edge1[1] * edge2[2] - edge1[2] * edge2[1],
      edge1[2] * edge2[0] - edge1[0] * edge2[2],
      edge1[0] * edge2[1] - edge1[1] * edge2[0]
    ];
    const averageNormal = [0, 1, 2].map((axis) =>
      (a.normal[axis] + b.normal[axis] + c.normal[axis]) / 3
    );
    const dot = cross.reduce((sum, value, axis) => sum + value * averageNormal[axis], 0);
    if (dot > 0) {
      mesh.indices[offset + 1] = ids[2];
      mesh.indices[offset + 2] = ids[1];
    }
  }
  return mesh;
}

module.exports = {
  objNumber,
  parseObj,
  parseObjFile,
  normalize,
  ensureGemWinding
};
