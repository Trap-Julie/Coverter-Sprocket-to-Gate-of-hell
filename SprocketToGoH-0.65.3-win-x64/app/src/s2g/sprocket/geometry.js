'use strict';

function finiteNumber(value) {
  if (value === null || value === undefined || value === '') return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

function numberArray(value) {
  const source = Array.isArray(value)
    ? value
    : typeof value === 'string'
      ? value.trim().split(/\s+/)
      : [];
  return source.map(finiteNumber).filter((number) => number !== null);
}

function vector3List(value) {
  const flat = numberArray(value);
  const vectors = [];
  for (let index = 0; index + 2 < flat.length; index += 3) {
    vectors.push([flat[index], flat[index + 1], flat[index + 2]]);
  }
  return vectors;
}

function calculateBounds(vertices) {
  if (!vertices.length) return null;
  const min = [...vertices[0]];
  const max = [...vertices[0]];
  for (const vertex of vertices.slice(1)) {
    for (let axis = 0; axis < 3; axis += 1) {
      min[axis] = Math.min(min[axis], vertex[axis]);
      max[axis] = Math.max(max[axis], vertex[axis]);
    }
  }
  return {
    min,
    max,
    size: max.map((value, axis) => value - min[axis])
  };
}

function subtract(a, b) {
  return [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
}

function cross(a, b) {
  return [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0]
  ];
}

function magnitude(vector) {
  return Math.sqrt(vector.reduce((sum, value) => sum + value * value, 0));
}

function polygonArea(faceVertices) {
  if (faceVertices.length < 3) return 0;
  let area = 0;
  const origin = faceVertices[0];
  for (let index = 1; index + 1 < faceVertices.length; index += 1) {
    const first = subtract(faceVertices[index], origin);
    const second = subtract(faceVertices[index + 1], origin);
    area += magnitude(cross(first, second)) / 2;
  }
  return area;
}

function faceNormal(faceVertices) {
  if (faceVertices.length < 3) return null;
  const normal = cross(
    subtract(faceVertices[1], faceVertices[0]),
    subtract(faceVertices[2], faceVertices[0])
  );
  const length = magnitude(normal);
  return length > 0 ? normal.map((value) => value / length) : null;
}

function dominantAxis(normal) {
  if (!normal) return 'unknown';
  const absolute = normal.map(Math.abs);
  const index = absolute.indexOf(Math.max(...absolute));
  return ['width', 'height', 'length'][index];
}

function summarizeArmor(faces, vertices) {
  const observations = [];
  const byAxis = {
    width: { weightedThickness: 0, area: 0, faceCount: 0 },
    height: { weightedThickness: 0, area: 0, faceCount: 0 },
    length: { weightedThickness: 0, area: 0, faceCount: 0 },
    unknown: { weightedThickness: 0, area: 0, faceCount: 0 }
  };

  for (const face of Array.isArray(faces) ? faces : []) {
    const indices = numberArray(face && face.v).map((value) => Math.trunc(value));
    const thicknesses = numberArray(face && face.t);
    if (!indices.length || !thicknesses.length) continue;
    const validVertices = indices.map((index) => vertices[index]).filter(Boolean);
    const area = polygonArea(validVertices);
    const averageThickness = thicknesses.reduce((sum, value) => sum + value, 0) /
      thicknesses.length;
    const axis = dominantAxis(faceNormal(validVertices));
    observations.push(...thicknesses);
    byAxis[axis].weightedThickness += averageThickness * area;
    byAxis[axis].area += area;
    byAxis[axis].faceCount += 1;
  }

  if (!observations.length) return null;
  const sorted = [...observations].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  const median = sorted.length % 2
    ? sorted[middle]
    : (sorted[middle - 1] + sorted[middle]) / 2;

  const axisSummary = {};
  for (const [axis, value] of Object.entries(byAxis)) {
    if (!value.faceCount) continue;
    axisSummary[axis] = {
      faceCount: value.faceCount,
      areaM2: value.area,
      areaWeightedMeanMm: value.area > 0
        ? value.weightedThickness / value.area
        : null
    };
  }

  return {
    sampleCount: observations.length,
    minMm: sorted[0],
    maxMm: sorted[sorted.length - 1],
    meanMm: observations.reduce((sum, value) => sum + value, 0) / observations.length,
    medianMm: median,
    byLocalAxis: axisSummary
  };
}

function summarizeMesh(mesh) {
  const meshData = mesh && mesh.meshData && mesh.meshData.mesh;
  if (!meshData) {
    return { vertexCount: 0, faceCount: 0, boundsM: null, armor: null };
  }
  const vertices = vector3List(meshData.vertices);
  const faces = Array.isArray(meshData.faces) ? meshData.faces : [];
  return {
    vertexCount: vertices.length,
    faceCount: faces.length,
    boundsM: calculateBounds(vertices),
    armor: summarizeArmor(faces, vertices)
  };
}

function extractMeshGeometry(mesh) {
  const meshData = mesh && mesh.meshData && mesh.meshData.mesh;
  if (!meshData) return { vertices: [], faces: [] };
  return {
    rivets: mesh.meshData.rivets || null,
    vertices: vector3List(meshData.vertices),
    faces: (Array.isArray(meshData.faces) ? meshData.faces : []).map((face) => ({
      indices: numberArray(face && face.v).map((value) => Math.trunc(value)),
      thicknessMm: numberArray(face && face.t)
    }))
  };
}

function unionBounds(boundsList) {
  const valid = boundsList.filter(Boolean);
  if (!valid.length) return null;
  const min = [...valid[0].min];
  const max = [...valid[0].max];
  for (const bounds of valid.slice(1)) {
    for (let axis = 0; axis < 3; axis += 1) {
      min[axis] = Math.min(min[axis], bounds.min[axis]);
      max[axis] = Math.max(max[axis], bounds.max[axis]);
    }
  }
  return { min, max, size: max.map((value, axis) => value - min[axis]) };
}

module.exports = {
  finiteNumber,
  numberArray,
  vector3List,
  calculateBounds,
  summarizeArmor,
  summarizeMesh,
  extractMeshGeometry,
  unionBounds
};
