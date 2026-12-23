'use strict';

const { calculateBounds } = require('../sprocket/geometry');

const EPLY_MESH_FLAGS = 0x112;
const EPLY_MATERIAL_FLAGS = 0x404;
const EPLY_TANGENT_MATERIAL_FLAGS = 0x704;
const EPLY_VERTEX_STRIDE = 32;
const EPLY_TANGENT_VERTEX_STRIDE = 48;
const EPLY_SKINNED_MESH_FLAGS = 0x1118;
const EPLY_SKINNED_MATERIAL_FLAGS = 0xf15;
// Native suspl/suspr (Sherman and Churchill) use 0xf14, not the belt flag.
const EPLY_SUSPENSION_FLAGS = 0xf14;
const paletteMaterial = flags => flags === EPLY_SKINNED_MATERIAL_FLAGS || flags === EPLY_SUSPENSION_FLAGS;
const EPLY_SKINNED_VERTEX_STRIDE = 56;
const EPLY_VERTEX_FLAGS = 7;
const EPLY_SKINNED_COLOR = [0xe6, 0xe6, 0xe6, 0x19];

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

function validateSkin(mesh) {
  if (!mesh.skin) return null;
  const bones = mesh.skin.bones;
  if (!Array.isArray(bones) || !bones.length || bones.length > 254) {
    throw new Error('EPLY skin requires 1..254 bones.');
  }
  const seen = new Set();
  for (const bone of bones) {
    const name = String(bone);
    if (!/^[\x20-\x7e]+$/.test(name) || Buffer.byteLength(name, 'ascii') > 255) {
      throw new Error('EPLY skin bone names must be printable ASCII and at most 255 bytes.');
    }
    if (seen.has(name)) throw new Error(`Duplicate EPLY skin bone: ${name}`);
    seen.add(name);
  }
  return { bones: bones.map(String) };
}

function validateMesh(mesh) {
  if (!mesh || !Array.isArray(mesh.vertices) || !mesh.vertices.length) {
    throw new Error('EPLY mesh requires vertices.');
  }
  if (!Array.isArray(mesh.indices) || !mesh.indices.length || mesh.indices.length % 3 !== 0) {
    throw new Error('EPLY mesh indices must contain complete triangles.');
  }
  if (mesh.vertices.length > 65535) {
    throw new Error('EPLY encoder currently supports at most 65535 vertices.');
  }
  for (const [index, vertex] of mesh.vertices.entries()) {
    if (!vertex || !Array.isArray(vertex.position) || vertex.position.length !== 3 ||
        !Array.isArray(vertex.normal) || vertex.normal.length !== 3 ||
        !Array.isArray(vertex.uv) || vertex.uv.length !== 2) {
      throw new Error(`Invalid EPLY vertex ${index}.`);
    }
    if ([...vertex.position, ...vertex.normal, ...vertex.uv].some((value) => !Number.isFinite(Number(value)))) {
      throw new Error(`Non-finite EPLY vertex ${index}.`);
    }
  }
  if (mesh.indices.some((index) =>
    !Number.isInteger(index) || index < 0 || index >= mesh.vertices.length
  )) {
    throw new Error('EPLY indices reference a missing vertex.');
  }
  const material = String(mesh.material || 'material.mtl');
  if (!/^[\x20-\x7e]+$/.test(material) || Buffer.byteLength(material, 'ascii') > 255) {
    throw new Error('EPLY material name must be printable ASCII and at most 255 bytes.');
  }
  const skin = validateSkin(mesh);
  if (skin) {
    for (const [index, vertex] of mesh.vertices.entries()) {
      const weight = Number(vertex.skinWeight);
      const boneIndices = vertex.boneIndices;
      if (!Number.isFinite(weight) || weight < 0 || weight > 1) {
        throw new Error(`Invalid EPLY skin weight at vertex ${index}.`);
      }
      if (!Array.isArray(boneIndices) || boneIndices.length !== 4 || boneIndices.some((boneIndex) =>
        !Number.isInteger(boneIndex) || boneIndex < 0 || boneIndex > skin.bones.length
      )) {
        throw new Error(`Invalid EPLY skin bone indices at vertex ${index}.`);
      }
      if (boneIndices[0] === 0 || (weight < 1 && boneIndices[1] === 0)) {
        throw new Error(`Incomplete EPLY skin influences at vertex ${index}.`);
      }
      if (vertex.tangent !== undefined && (!Array.isArray(vertex.tangent) || vertex.tangent.length !== 4 ||
          vertex.tangent.some((value) => !Number.isFinite(Number(value))))) {
        throw new Error(`Invalid EPLY tangent at vertex ${index}.`);
      }
    }
  }
  return { material, skin };
}

function encodeEply(mesh) {
  const { material, skin } = validateMesh(mesh);
  const tangents = !skin && mesh.vertices.every((vertex) =>
    Array.isArray(vertex.tangent) && vertex.tangent.length === 4 &&
    vertex.tangent.every((value) => Number.isFinite(Number(value)))
  );
  const positions = mesh.vertices.map((vertex) => vertex.position.map(Number));
  const bounds = calculateBounds(positions);
  const materialBytes = Buffer.from(material, 'ascii');
  const vertexBytes = [];
  for (const vertex of mesh.vertices) {
    if (skin) {
      vertexBytes.push(Buffer.concat([
        float32(vertex.position),
        float32([vertex.skinWeight]),
        Buffer.from(vertex.boneIndices),
        float32(vertex.normal),
        float32(vertex.uv),
        float32(vertex.tangent || [1, 0, 0, 1])
      ]));
    } else if (tangents) {
      vertexBytes.push(float32([
        ...vertex.position,
        ...vertex.normal,
        ...vertex.uv,
        ...vertex.tangent
      ]));
    } else {
      vertexBytes.push(float32([
        ...vertex.position,
        ...vertex.normal,
        ...vertex.uv
      ]));
    }
  }
  const skinSection = skin ? [
    tag('SKIN'),
    uint32(skin.bones.length),
    ...skin.bones.flatMap((bone) => {
      const bytes = Buffer.from(bone, 'ascii');
      return [Buffer.from([bytes.length]), bytes];
    })
  ] : [];
  const palette = skin ? Array.from({ length: skin.bones.length + 1 }, (_unused, index) => index) : null;
  return Buffer.concat([
    tag('EPLY'),
    tag('BNDS'),
    float32([...bounds.min, ...bounds.max]),
    ...skinSection,
    tag('MESH'),
    uint32(skin ? EPLY_SKINNED_MESH_FLAGS : EPLY_MESH_FLAGS),
    uint32(0),
    uint32(mesh.indices.length / 3),
    uint32(skin ? (mesh.skin.suspension ? EPLY_SUSPENSION_FLAGS : EPLY_SKINNED_MATERIAL_FLAGS) : tangents ? EPLY_TANGENT_MATERIAL_FLAGS : EPLY_MATERIAL_FLAGS),
    ...(skin || tangents ? [Buffer.from(EPLY_SKINNED_COLOR)] : []),
    Buffer.from([materialBytes.length]),
    materialBytes,
    ...(skin ? [Buffer.from([palette.length]), Buffer.from(palette)] : []),
    tag('VERT'),
    uint32(mesh.vertices.length),
    uint16(skin ? EPLY_SKINNED_VERTEX_STRIDE : tangents ? EPLY_TANGENT_VERTEX_STRIDE : EPLY_VERTEX_STRIDE),
    uint16(EPLY_VERTEX_FLAGS),
    ...vertexBytes,
    tag('INDX'),
    uint32(mesh.indices.length),
    ...mesh.indices.map(uint16)
  ]);
}

class EplyReader {
  constructor(buffer) {
    this.buffer = buffer;
    this.offset = 0;
  }

  require(length) {
    if (this.offset + length > this.buffer.length) throw new Error('Truncated EPLY file.');
  }

  tag(expected) {
    this.require(4);
    const value = this.buffer.toString('ascii', this.offset, this.offset + 4);
    this.offset += 4;
    if (expected && value !== expected) throw new Error(`Expected EPLY tag ${expected}, found ${value}.`);
    return value;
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

  uint8() {
    this.require(1);
    return this.buffer[this.offset++];
  }

  float32() {
    this.require(4);
    const value = this.buffer.readFloatLE(this.offset);
    this.offset += 4;
    return value;
  }

  ascii(length) {
    this.require(length);
    const value = this.buffer.toString('ascii', this.offset, this.offset + length);
    this.offset += length;
    return value;
  }
}

function parseEply(buffer) {
  if (!Buffer.isBuffer(buffer)) throw new Error('EPLY parser requires a Buffer.');
  const reader = new EplyReader(buffer);
  reader.tag('EPLY');
  reader.tag('BNDS');
  const bounds = {
    min: [reader.float32(), reader.float32(), reader.float32()],
    max: [reader.float32(), reader.float32(), reader.float32()]
  };
  let skin = null;
  if (buffer.toString('ascii', reader.offset, reader.offset + 4) === 'SKIN') {
    reader.tag('SKIN');
    const boneCount = reader.uint32();
    if (!boneCount || boneCount > 254) throw new Error(`Unsupported EPLY skin bone count ${boneCount}.`);
    const bones = [];
    for (let index = 0; index < boneCount; index += 1) bones.push(reader.ascii(reader.uint8()));
    skin = { bones };
  }
  const materials = [];
  while (buffer.toString('ascii', reader.offset, reader.offset + 4) === 'MESH') {
    reader.tag('MESH');
    const flags = reader.uint32();
    const firstTriangle = reader.uint32();
    const triangleCount = reader.uint32();
    const materialFlags = reader.uint32();
    let color = null;
    if (materialFlags === 0x704 || paletteMaterial(materialFlags)) {
      reader.require(4);
      color = [...buffer.subarray(reader.offset, reader.offset + 4)];
      reader.offset += 4;
    } else if (materialFlags !== EPLY_MATERIAL_FLAGS) {
      throw new Error(`Unsupported EPLY material flags 0x${materialFlags.toString(16)}.`);
    }
    const name = reader.ascii(reader.uint8());
    let palette = null;
    if (paletteMaterial(materialFlags)) {
      const paletteCount = reader.uint8();
      reader.require(paletteCount);
      palette = [...buffer.subarray(reader.offset, reader.offset + paletteCount)];
      reader.offset += paletteCount;
    }
    materials.push({ flags, firstTriangle, triangleCount, materialFlags, color, name, palette });
  }
  reader.tag('VERT');
  const vertexCount = reader.uint32();
  const vertexStride = reader.uint16();
  const vertexFlags = reader.uint16();
  if (vertexStride < 12) throw new Error(`Unsupported EPLY vertex stride ${vertexStride}.`);
  const vertices = [];
  for (let index = 0; index < vertexCount; index += 1) {
    const start = reader.offset;
    const position = [reader.float32(), reader.float32(), reader.float32()];
    let skinWeight = null;
    let boneIndices = null;
    let normal;
    let uv;
    let tangent = null;
    if (skin) {
      if (vertexStride < EPLY_SKINNED_VERTEX_STRIDE) {
        throw new Error(`Unsupported skinned EPLY vertex stride ${vertexStride}.`);
      }
      skinWeight = reader.float32();
      reader.require(4);
      boneIndices = [...buffer.subarray(reader.offset, reader.offset + 4)];
      reader.offset += 4;
      normal = [reader.float32(), reader.float32(), reader.float32()];
      uv = [reader.float32(), reader.float32()];
      tangent = [reader.float32(), reader.float32(), reader.float32(), reader.float32()];
    } else {
      normal = vertexStride >= 24
        ? [reader.float32(), reader.float32(), reader.float32()]
        : null;
      uv = vertexStride >= 32 ? [reader.float32(), reader.float32()] : null;
      tangent = vertexStride >= EPLY_TANGENT_VERTEX_STRIDE
        ? [reader.float32(), reader.float32(), reader.float32(), reader.float32()]
        : null;
    }
    reader.offset = start + vertexStride;
    reader.require(0);
    vertices.push({ position, normal, uv, skinWeight, boneIndices, tangent });
  }
  reader.tag('INDX');
  const indexCount = reader.uint32();
  const indices = [];
  for (let index = 0; index < indexCount; index += 1) indices.push(reader.uint16());
  if (skin) {
    for (const [index, vertex] of vertices.entries()) {
      if (!Number.isFinite(vertex.skinWeight) || vertex.skinWeight < 0 || vertex.skinWeight > 1 ||
          vertex.boneIndices[0] === 0 || vertex.boneIndices.some((boneIndex) => boneIndex > skin.bones.length) ||
          (vertex.skinWeight < 1 && vertex.boneIndices[1] === 0)) {
        throw new Error(`Invalid skinned EPLY influence at vertex ${index}.`);
      }
    }
  }
  if (reader.offset !== buffer.length) {
    throw new Error(`Unexpected ${buffer.length - reader.offset} trailing EPLY byte(s).`);
  }
  return {
    bounds,
    skin,
    materials,
    vertexCount,
    vertexStride,
    vertexFlags,
    vertices,
    indexCount,
    indices
  };
}

function cubeMesh(halfSize = 10, material = 's2g_spike.mtl', center = [0, 0, 10]) {
  const h = Number(halfSize);
  if (!Number.isFinite(h) || h <= 0) throw new Error('Cube half-size must be positive.');
  if (!Array.isArray(center) || center.length !== 3 || center.some((value) => !Number.isFinite(Number(value)))) {
    throw new Error('Cube center must contain three finite coordinates.');
  }
  const point = (x, y, z) => [x + Number(center[0]), y + Number(center[1]), z + Number(center[2])];
  const faces = [
    { normal: [1, 0, 0], points: [point(h, -h, -h), point(h, h, -h), point(h, h, h), point(h, -h, h)] },
    { normal: [-1, 0, 0], points: [point(-h, h, -h), point(-h, -h, -h), point(-h, -h, h), point(-h, h, h)] },
    { normal: [0, 1, 0], points: [point(-h, h, -h), point(-h, h, h), point(h, h, h), point(h, h, -h)] },
    { normal: [0, -1, 0], points: [point(-h, -h, h), point(-h, -h, -h), point(h, -h, -h), point(h, -h, h)] },
    { normal: [0, 0, 1], points: [point(-h, -h, h), point(h, -h, h), point(h, h, h), point(-h, h, h)] },
    { normal: [0, 0, -1], points: [point(h, -h, -h), point(-h, -h, -h), point(-h, h, -h), point(h, h, -h)] }
  ];
  const uvs = [[0, 0], [1, 0], [1, 1], [0, 1]];
  const vertices = [];
  const indices = [];
  for (const face of faces) {
    const offset = vertices.length;
    face.points.forEach((position, index) => vertices.push({
      position,
      normal: face.normal,
      uv: uvs[index]
    }));
    // GEM's DirectX renderer treats clockwise triangles as front-facing.
    // This matches the installed misc/test_box/box001.ply reference.
    indices.push(offset + 2, offset + 1, offset, offset, offset + 3, offset + 2);
  }
  return { vertices, indices, material };
}

module.exports = {
  EPLY_MESH_FLAGS,
  EPLY_MATERIAL_FLAGS,
  EPLY_TANGENT_MATERIAL_FLAGS,
  EPLY_VERTEX_STRIDE,
  EPLY_TANGENT_VERTEX_STRIDE,
  EPLY_SKINNED_MESH_FLAGS,
  EPLY_SKINNED_MATERIAL_FLAGS,
  EPLY_SKINNED_VERTEX_STRIDE,
  encodeEply,
  parseEply,
  cubeMesh
};
