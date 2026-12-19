'use strict';

function tag(value) {
  return Buffer.from(value, 'ascii');
}

function uint32(value) {
  const buffer = Buffer.alloc(4);
  buffer.writeUInt32LE(value, 0);
  return buffer;
}

function uint16(value) {
  const buffer = Buffer.alloc(2);
  buffer.writeUInt16LE(value, 0);
  return buffer;
}

function float32(values) {
  const buffer = Buffer.alloc(values.length * 4);
  values.forEach((value, index) => buffer.writeFloatLE(Number(value), index * 4));
  return buffer;
}

function normalize(vector) {
  const length = Math.hypot(...vector);
  return length > 1e-12 ? vector.map((value) => value / length) : [0, 0, 1];
}

function sideFromNormal(normal) {
  const vector = normalize(normal.map(Number));
  const axis = vector.map(Math.abs).indexOf(Math.max(...vector.map(Math.abs)));
  if (axis === 2) return vector[2] >= 0 ? 2 : 1;
  if (axis === 0) return vector[0] >= 0 ? 3 : 4;
  return vector[1] >= 0 ? 5 : 6;
}

function triangleNormal(mesh, triangleIndex) {
  const indices = mesh.indices.slice(triangleIndex * 3, triangleIndex * 3 + 3);
  const normals = indices.map((index) => mesh.vertices[index].normal).filter(Array.isArray);
  if (normals.length === 3) {
    return normalize([0, 1, 2].map((axis) =>
      normals.reduce((sum, normal) => sum + Number(normal[axis]), 0)
    ));
  }
  const [a, b, c] = indices.map((index) => mesh.vertices[index].position.map(Number));
  const u = b.map((value, axis) => value - a[axis]);
  const v = c.map((value, axis) => value - a[axis]);
  return normalize([
    u[1] * v[2] - u[2] * v[1],
    u[2] * v[0] - u[0] * v[2],
    u[0] * v[1] - u[1] * v[0]
  ]);
}

function validateVolumeMesh(mesh) {
  if (!mesh || !Array.isArray(mesh.vertices) || !mesh.vertices.length) {
    throw new Error('EVLM volume requires vertices.');
  }
  if (mesh.vertices.length > 65535) throw new Error('EVLM volume supports at most 65535 vertices.');
  if (!Array.isArray(mesh.indices) || !mesh.indices.length || mesh.indices.length % 3 !== 0) {
    throw new Error('EVLM indices must contain complete triangles.');
  }
  mesh.vertices.forEach((vertex, index) => {
    if (!vertex || !Array.isArray(vertex.position) || vertex.position.length !== 3 ||
        vertex.position.some((value) => !Number.isFinite(Number(value)))) {
      throw new Error(`Invalid EVLM vertex ${index}.`);
    }
  });
  if (mesh.indices.some((index) =>
    !Number.isInteger(index) || index < 0 || index >= mesh.vertices.length
  )) throw new Error('EVLM indices reference a missing vertex.');
}

function encodeVolume(mesh) {
  validateVolumeMesh(mesh);
  const triangleCount = mesh.indices.length / 3;
  const sides = Array.from({ length: triangleCount }, (_unused, index) =>
    sideFromNormal(triangleNormal(mesh, index))
  );
  return Buffer.concat([
    tag('EVLM'),
    tag('VERT'),
    uint32(mesh.vertices.length),
    ...mesh.vertices.map((vertex) => float32(vertex.position)),
    tag('INDX'),
    uint32(mesh.indices.length),
    ...mesh.indices.map(uint16),
    tag('SIDE'),
    uint32(sides.length),
    Buffer.from(sides)
  ]);
}

class VolumeReader {
  constructor(buffer) {
    this.buffer = buffer;
    this.offset = 0;
  }

  require(length) {
    if (this.offset + length > this.buffer.length) throw new Error('Truncated EVLM volume.');
  }

  tag(expected) {
    this.require(4);
    const value = this.buffer.toString('ascii', this.offset, this.offset + 4);
    this.offset += 4;
    if (value !== expected) throw new Error(`Expected EVLM tag ${expected}, found ${value}.`);
  }

  uint32() {
    this.require(4);
    const value = this.buffer.readUInt32LE(this.offset);
    this.offset += 4;
    return value;
  }

  uint16() {
    this.require(2);
    const value = this.buffer.readUInt16LE(this.offset);
    this.offset += 2;
    return value;
  }

  float32() {
    this.require(4);
    const value = this.buffer.readFloatLE(this.offset);
    this.offset += 4;
    return value;
  }
}

function parseVolume(buffer) {
  if (!Buffer.isBuffer(buffer)) throw new Error('EVLM parser requires a Buffer.');
  const reader = new VolumeReader(buffer);
  reader.tag('EVLM');
  reader.tag('VERT');
  const vertexCount = reader.uint32();
  const vertices = Array.from({ length: vertexCount }, () => [
    reader.float32(), reader.float32(), reader.float32()
  ]);
  reader.tag('INDX');
  const indexCount = reader.uint32();
  const indices = Array.from({ length: indexCount }, () => reader.uint16());
  reader.tag('SIDE');
  const sideCount = reader.uint32();
  reader.require(sideCount);
  const sides = [...buffer.subarray(reader.offset, reader.offset + sideCount)];
  reader.offset += sideCount;
  if (indexCount % 3 !== 0 || sideCount !== indexCount / 3) {
    throw new Error('EVLM side count does not match its triangles.');
  }
  if (indices.some((index) => index >= vertexCount)) throw new Error('EVLM index exceeds vertex count.');
  if (sides.some((side) => side < 1 || side > 6)) throw new Error('EVLM side code must be 1..6.');
  if (reader.offset !== buffer.length) throw new Error(`Unexpected ${buffer.length - reader.offset} EVLM byte(s).`);
  return { vertexCount, vertices, indexCount, indices, sideCount, sides };
}

function volumeEdgeTopology(indices) {
  const edges = new Map();
  for (let index = 0; index < indices.length; index += 3) {
    const triangle = indices.slice(index, index + 3);
    for (const [left, right] of [
      [triangle[0], triangle[1]],
      [triangle[1], triangle[2]],
      [triangle[2], triangle[0]]
    ]) {
      const key = left < right ? `${left}/${right}` : `${right}/${left}`;
      edges.set(key, (edges.get(key) || 0) + 1);
    }
  }
  const counts = [...edges.values()];
  return {
    edgeCount: counts.length,
    boundaryEdgeCount: counts.filter((count) => count === 1).length,
    manifoldEdgeCount: counts.filter((count) => count === 2).length,
    nonManifoldEdgeCount: counts.filter((count) => count > 2).length,
    closed: counts.length > 0 && counts.every((count) => count === 2)
  };
}

function volumeConnectedComponents(indices) {
  const adjacency = new Map();
  for (let index = 0; index < indices.length; index += 3) {
    const triangle = indices.slice(index, index + 3);
    for (const vertex of triangle) {
      if (!adjacency.has(vertex)) adjacency.set(vertex, new Set());
      for (const other of triangle) if (other !== vertex) adjacency.get(vertex).add(other);
    }
  }
  let count = 0;
  const visited = new Set();
  for (const vertex of adjacency.keys()) {
    if (visited.has(vertex)) continue;
    count += 1;
    const pending = [vertex];
    while (pending.length) {
      const current = pending.pop();
      if (visited.has(current)) continue;
      visited.add(current);
      for (const neighbor of adjacency.get(current) || []) {
        if (!visited.has(neighbor)) pending.push(neighbor);
      }
    }
  }
  return count;
}

module.exports = {
  encodeVolume,
  parseVolume,
  volumeEdgeTopology,
  volumeConnectedComponents,
  sideFromNormal
};
