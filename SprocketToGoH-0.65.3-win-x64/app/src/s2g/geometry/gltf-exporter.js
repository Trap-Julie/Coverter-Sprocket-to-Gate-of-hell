'use strict';

const fs = require('fs');
const path = require('path');
const { calculateBounds } = require('../sprocket/geometry');
const { gltfTransform } = require('./coordinate-system');
const { geometryRelevantNodes, validateGeometryIR } = require('../validation/geometry');

const ARRAY_BUFFER = 34962;
const ELEMENT_ARRAY_BUFFER = 34963;
const FLOAT = 5126;
const UNSIGNED_SHORT = 5123;
const UNSIGNED_INT = 5125;

function roleMaterial(role) {
  const colors = {
    hull: [0.28, 0.34, 0.18, 1],
    turret: [0.34, 0.40, 0.21, 1],
    gun_mount: [0.20, 0.23, 0.16, 1],
    hull_attachment: [0.42, 0.39, 0.27, 1]
  };
  return {
    name: `sprocket_${role}`,
    pbrMetallicRoughness: {
      baseColorFactor: colors[role] || [0.4, 0.4, 0.4, 1],
      metallicFactor: 0.35,
      roughnessFactor: 0.72
    },
    doubleSided: true
  };
}

function triangulateFaces(faces, vertexCount) {
  const indices = [];
  for (const face of faces || []) {
    const values = Array.isArray(face.indices) ? face.indices : [];
    if (values.length < 3 || values.some((value) =>
      !Number.isInteger(value) || value < 0 || value >= vertexCount
    )) continue;
    for (let index = 1; index + 1 < values.length; index += 1) {
      indices.push(values[0], values[index], values[index + 1]);
    }
  }
  return indices;
}

function float32Buffer(values) {
  const buffer = Buffer.alloc(values.length * 4);
  values.forEach((value, index) => buffer.writeFloatLE(Number(value), index * 4));
  return buffer;
}

function indexBuffer(values, componentType) {
  const byteSize = componentType === UNSIGNED_SHORT ? 2 : 4;
  const buffer = Buffer.alloc(values.length * byteSize);
  values.forEach((value, index) => {
    if (componentType === UNSIGNED_SHORT) buffer.writeUInt16LE(value, index * byteSize);
    else buffer.writeUInt32LE(value, index * byteSize);
  });
  return buffer;
}

function vertexNormals(vertices, triangles) {
  const normals = vertices.map(() => [0, 0, 0]);
  for (let index = 0; index + 2 < triangles.length; index += 3) {
    const ia = triangles[index];
    const ib = triangles[index + 1];
    const ic = triangles[index + 2];
    const a = vertices[ia];
    const b = vertices[ib];
    const c = vertices[ic];
    const ab = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    const ac = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    const normal = [
      ab[1] * ac[2] - ab[2] * ac[1],
      ab[2] * ac[0] - ab[0] * ac[2],
      ab[0] * ac[1] - ab[1] * ac[0]
    ];
    for (const vertexIndex of [ia, ib, ic]) {
      normals[vertexIndex][0] += normal[0];
      normals[vertexIndex][1] += normal[1];
      normals[vertexIndex][2] += normal[2];
    }
  }
  return normals.map((normal) => {
    const length = Math.hypot(normal[0], normal[1], normal[2]);
    return length > 0 ? normal.map((value) => value / length) : [0, 1, 0];
  });
}

function createBufferBuilder(gltf) {
  const chunks = [];
  let byteLength = 0;
  return {
    append(data, target) {
      const padding = (4 - (byteLength % 4)) % 4;
      if (padding) {
        chunks.push(Buffer.alloc(padding));
        byteLength += padding;
      }
      const byteOffset = byteLength;
      chunks.push(data);
      byteLength += data.length;
      const index = gltf.bufferViews.length;
      gltf.bufferViews.push({ buffer: 0, byteOffset, byteLength: data.length, target });
      return index;
    },
    finish() {
      const data = Buffer.concat(chunks);
      gltf.buffers.push({
        byteLength: data.length,
        uri: `data:application/octet-stream;base64,${data.toString('base64')}`
      });
    }
  };
}

function addAccessor(gltf, bufferView, componentType, count, type, bounds) {
  const accessor = { bufferView, componentType, count, type };
  if (bounds) {
    accessor.min = bounds.min;
    accessor.max = bounds.max;
  }
  const index = gltf.accessors.length;
  gltf.accessors.push(accessor);
  return index;
}

function buildGltf(ir) {
  const validation = validateGeometryIR(ir);
  if (!validation.valid) {
    const error = new Error(`Geometry IR is not exportable: ${validation.errors.join(' ')}`);
    error.code = 'GEOMETRY_INVALID';
    error.validation = validation;
    throw error;
  }

  const gltf = {
    asset: {
      version: '2.0',
      generator: 'Sprocket to Gates of Hell Converter 0.6.0',
      extras: {
        sourceBlueprint: ir.source.path,
        sourceFormatVersion: ir.source.formatVersion,
        vehicleName: ir.identity.name
      }
    },
    scene: 0,
    scenes: [{ name: ir.identity.name, nodes: [] }],
    nodes: [],
    meshes: [],
    materials: [],
    buffers: [],
    bufferViews: [],
    accessors: []
  };
  const bufferBuilder = createBufferBuilder(gltf);
  const materialByRole = new Map();
  const nodeIndexByVuid = new Map();
  const sourceNodes = geometryRelevantNodes(ir);

  for (const sourceNode of sourceNodes) {
    const transform = gltfTransform(sourceNode.transform);
    const label = sourceNode.tags && sourceNode.tags.length
      ? sourceNode.tags.join('_')
      : sourceNode.guid || 'node';
    const node = {
      name: `${label}_${sourceNode.objectVuid}`,
      translation: transform.translation,
      rotation: transform.rotation,
      scale: transform.scale,
      extras: {
        sprocketObjectVuid: sourceNode.objectVuid,
        sprocketParentVuid: sourceNode.parentVuid,
        sprocketGuid: sourceNode.guid,
        sprocketTags: sourceNode.tags,
        ignoredRotationComponent: Number(sourceNode.transform.rotationRaw[3]) || 0
      }
    };
    nodeIndexByVuid.set(sourceNode.objectVuid, gltf.nodes.length);
    gltf.nodes.push(node);
  }

  for (const sourceNode of sourceNodes) {
    const nodeIndex = nodeIndexByVuid.get(sourceNode.objectVuid);
    if (sourceNode.parentVuid === -1 || sourceNode.parentVuid === null) {
      gltf.scenes[0].nodes.push(nodeIndex);
      continue;
    }
    const parentIndex = nodeIndexByVuid.get(sourceNode.parentVuid);
    if (parentIndex === undefined) continue;
    if (!gltf.nodes[parentIndex].children) gltf.nodes[parentIndex].children = [];
    gltf.nodes[parentIndex].children.push(nodeIndex);
  }

  for (const structure of ir.structures || []) {
    const vertices = structure.mesh.vertices;
    const triangles = triangulateFaces(structure.mesh.faces, vertices.length);
    if (!vertices.length || !triangles.length) continue;
    const flatVertices = vertices.flat();
    const positionView = bufferBuilder.append(float32Buffer(flatVertices), ARRAY_BUFFER);
    const positionAccessor = addAccessor(
      gltf,
      positionView,
      FLOAT,
      vertices.length,
      'VEC3',
      calculateBounds(vertices)
    );
    const normalView = bufferBuilder.append(
      float32Buffer(vertexNormals(vertices, triangles).flat()),
      ARRAY_BUFFER
    );
    const normalAccessor = addAccessor(gltf, normalView, FLOAT, vertices.length, 'VEC3', null);
    const componentType = vertices.length <= 65535 ? UNSIGNED_SHORT : UNSIGNED_INT;
    const indexView = bufferBuilder.append(indexBuffer(triangles, componentType), ELEMENT_ARRAY_BUFFER);
    const indicesAccessor = addAccessor(
      gltf,
      indexView,
      componentType,
      triangles.length,
      'SCALAR',
      null
    );
    if (!materialByRole.has(structure.role)) {
      materialByRole.set(structure.role, gltf.materials.length);
      gltf.materials.push(roleMaterial(structure.role));
    }
    const meshIndex = gltf.meshes.length;
    gltf.meshes.push({
      name: `${structure.role}_${structure.objectVuid}`,
      primitives: [{
        attributes: { POSITION: positionAccessor, NORMAL: normalAccessor },
        indices: indicesAccessor,
        material: materialByRole.get(structure.role),
        mode: 4
      }],
      extras: {
        sprocketObjectVuid: structure.objectVuid,
        sprocketMeshVuid: structure.meshVuid,
        role: structure.role,
        armorSummary: structure.geometry.armor,
        sourceFaceArmorMm: structure.mesh.faces.map((face) => face.thicknessMm)
      }
    });
    const nodeIndex = nodeIndexByVuid.get(structure.objectVuid);
    if (nodeIndex !== undefined) gltf.nodes[nodeIndex].mesh = meshIndex;
  }

  bufferBuilder.finish();
  return {
    gltf,
    report: {
      schemaVersion: '0.1.0',
      vehicle: { name: ir.identity.name, sourcePath: ir.source.path },
      coordinateSystem: {
        unit: 'meter',
        sourceAxes: ['width', 'height', 'length'],
        gltfAxes: ['x', 'y', 'z'],
        axisRemap: 'identity'
      },
      rotationAssumption: 'Sprocket rotationRaw[0..2] interpreted as XYZ Euler degrees.',
      validation
    }
  };
}

function writeGltf(ir, outputPath) {
  const absolutePath = path.resolve(outputPath);
  const result = buildGltf(ir);
  fs.mkdirSync(path.dirname(absolutePath), { recursive: true });
  fs.writeFileSync(absolutePath, `${JSON.stringify(result.gltf, null, 2)}\n`, 'utf8');
  const reportPath = path.join(path.dirname(absolutePath), 'geometry-report.json');
  fs.writeFileSync(reportPath, `${JSON.stringify(result.report, null, 2)}\n`, 'utf8');
  return { ...result, outputPath: absolutePath, reportPath };
}

module.exports = {
  triangulateFaces,
  vertexNormals,
  buildGltf,
  writeGltf
};
