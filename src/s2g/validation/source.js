'use strict';

const { error, warning } = require('../domain/diagnostics');
const { BlueprintGraph, asInteger } = require('../sprocket/relationships');
const { numberArray } = require('../sprocket/geometry');

function duplicateValues(items, selector) {
  const seen = new Set();
  const duplicates = new Set();
  for (const item of items) {
    const value = selector(item);
    if (value === null || value === undefined) continue;
    if (seen.has(value)) duplicates.add(value);
    seen.add(value);
  }
  return [...duplicates];
}

function validateSourceDocument(document) {
  const diagnostics = [];
  const blueprints = Array.isArray(document.blueprints) ? document.blueprints : [];
  const objects = Array.isArray(document.objects) ? document.objects : [];
  const meshes = Array.isArray(document.meshes) ? document.meshes : [];

  if (typeof document.v !== 'string') {
    diagnostics.push(error('SPROCKET_FORMAT_VERSION_MISSING', 'Root format version is missing.', 'v'));
  } else if (!document.v.startsWith('2.')) {
    diagnostics.push(error(
      'SPROCKET_FORMAT_UNSUPPORTED',
      `Unsupported Sprocket root format: ${document.v}.`,
      'v'
    ));
  }
  if (!document.header || typeof document.header !== 'object') {
    diagnostics.push(error('SPROCKET_HEADER_MISSING', 'Blueprint header is missing.', 'header'));
  }
  if (!Array.isArray(document.blueprints)) {
    diagnostics.push(error('SPROCKET_BLUEPRINTS_MISSING', 'Component blueprints array is missing.', 'blueprints'));
  }
  if (!Array.isArray(document.objects)) {
    diagnostics.push(error('SPROCKET_OBJECTS_MISSING', 'Objects array is missing.', 'objects'));
  }
  if (!Array.isArray(document.meshes)) {
    diagnostics.push(error('SPROCKET_MESHES_MISSING', 'Meshes array is missing.', 'meshes'));
  }

  for (const duplicate of duplicateValues(blueprints, (item) => asInteger(item && item.id))) {
    diagnostics.push(error('SPROCKET_BLUEPRINT_ID_DUPLICATE', `Duplicate blueprint id ${duplicate}.`));
  }
  for (const duplicate of duplicateValues(objects, (item) => asInteger(item && item.vuid))) {
    diagnostics.push(error('SPROCKET_OBJECT_VUID_DUPLICATE', `Duplicate object vuid ${duplicate}.`));
  }
  for (const duplicate of duplicateValues(meshes, (item) => asInteger(item && item.vuid))) {
    diagnostics.push(error('SPROCKET_MESH_VUID_DUPLICATE', `Duplicate mesh vuid ${duplicate}.`));
  }

  const graph = new BlueprintGraph(document);
  const reportedCycles = new Set();
  for (const [index, object] of objects.entries()) {
    const parent = asInteger(object && object.pvuid);
    if (parent !== null && parent >= 0 && !graph.getObject(parent)) {
      diagnostics.push(error(
        'SPROCKET_PARENT_MISSING',
        `Object ${object.vuid} references missing parent ${parent}.`,
        `objects[${index}].pvuid`
      ));
    }

    for (const property of Object.keys(object || {}).filter((key) => key.endsWith('BlueprintVuid'))) {
      const reference = asInteger(object[property]);
      if (reference !== null && reference >= 0 && !graph.getBlueprint(reference)) {
        diagnostics.push(warning(
          'SPROCKET_COMPONENT_BLUEPRINT_MISSING',
          `Object ${object.vuid} references missing component blueprint ${reference}.`,
          `objects[${index}].${property}`
        ));
      }
    }

    const ancestry = new Set();
    let current = object;
    while (current) {
      const currentId = asInteger(current.vuid);
      if (currentId === null) break;
      if (ancestry.has(currentId)) {
        if (!reportedCycles.has(currentId)) {
          diagnostics.push(error(
            'SPROCKET_PARENT_CYCLE',
            `Parent cycle detected at object ${currentId}.`,
            `objects[${index}]`
          ));
          reportedCycles.add(currentId);
        }
        break;
      }
      ancestry.add(currentId);
      current = graph.getObject(current.pvuid);
    }
  }

  for (const [index, entry] of blueprints.entries()) {
    if (entry && entry.type === 'structure') {
      const meshVuid = asInteger(entry.blueprint && entry.blueprint.bodyMeshVuid);
      if (meshVuid !== null && meshVuid >= 0 && !graph.getMesh(meshVuid)) {
        diagnostics.push(error(
          'SPROCKET_STRUCTURE_MESH_MISSING',
          `Structure blueprint ${entry.id} references missing mesh ${meshVuid}.`,
          `blueprints[${index}].blueprint.bodyMeshVuid`
        ));
      }
    }
  }

  for (const [meshIndex, mesh] of meshes.entries()) {
    const meshData = mesh && mesh.meshData && mesh.meshData.mesh;
    if (!meshData) {
      diagnostics.push(error(
        'SPROCKET_MESH_DATA_MISSING',
        `Mesh ${mesh && mesh.vuid} has no mesh data.`,
        `meshes[${meshIndex}].meshData.mesh`
      ));
      continue;
    }
    const vertexValues = numberArray(meshData.vertices);
    if (vertexValues.length % 3 !== 0) {
      diagnostics.push(error(
        'SPROCKET_VERTEX_ARRAY_INVALID',
        `Mesh ${mesh.vuid} vertex array is not divisible by three.`,
        `meshes[${meshIndex}].meshData.mesh.vertices`
      ));
    }
    const vertexCount = Math.floor(vertexValues.length / 3);
    for (const [faceIndex, face] of (Array.isArray(meshData.faces) ? meshData.faces : []).entries()) {
      const indices = numberArray(face && face.v).map((value) => Math.trunc(value));
      const thicknesses = numberArray(face && face.t);
      if (indices.some((value) => value < 0 || value >= vertexCount)) {
        diagnostics.push(error(
          'SPROCKET_FACE_VERTEX_INVALID',
          `Mesh ${mesh.vuid} face ${faceIndex} references an invalid vertex.`,
          `meshes[${meshIndex}].meshData.mesh.faces[${faceIndex}].v`
        ));
      }
      if (thicknesses.length && thicknesses.length !== indices.length) {
        diagnostics.push(warning(
          'SPROCKET_FACE_ARMOR_COUNT_MISMATCH',
          `Mesh ${mesh.vuid} face ${faceIndex} armor count differs from its vertex count.`,
          `meshes[${meshIndex}].meshData.mesh.faces[${faceIndex}].t`
        ));
      }
      if (thicknesses.some((value) => value < 0)) {
        diagnostics.push(error(
          'SPROCKET_FACE_ARMOR_NEGATIVE',
          `Mesh ${mesh.vuid} face ${faceIndex} has negative armor.`,
          `meshes[${meshIndex}].meshData.mesh.faces[${faceIndex}].t`
        ));
      }
    }
  }
  return diagnostics;
}

module.exports = { validateSourceDocument };
