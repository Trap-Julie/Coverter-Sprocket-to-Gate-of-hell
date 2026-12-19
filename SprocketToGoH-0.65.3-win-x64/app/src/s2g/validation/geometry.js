'use strict';

const { calculateBounds } = require('../sprocket/geometry');
const { applyWorldTransform } = require('../geometry/coordinate-system');

const GEOMETRY_TAGS = new Set([
  'plateStructure',
  'turretRing',
  'mantlet',
  'layingDrive',
  'trunnions',
  'cannon'
]);

function geometryRelevantNodes(ir) {
  const nodes = ir && ir.scene && Array.isArray(ir.scene.nodes) ? ir.scene.nodes : [];
  const byId = new Map(nodes.map((node) => [node.objectVuid, node]));
  const included = new Set(nodes.filter((node) =>
    (node.tags || []).some((tag) => GEOMETRY_TAGS.has(tag))
  ).map((node) => node.objectVuid));
  for (const objectVuid of [...included]) {
    let node = byId.get(objectVuid);
    while (node && node.parentVuid !== null && node.parentVuid !== -1) {
      included.add(node.parentVuid);
      node = byId.get(node.parentVuid);
    }
  }
  return nodes.filter((node) => included.has(node.objectVuid));
}

function calculateWorldBounds(ir) {
  const nodes = ir && ir.scene && Array.isArray(ir.scene.nodes) ? ir.scene.nodes : [];
  const nodesById = new Map(nodes.map((node) => [node.objectVuid, node]));
  const vertices = [];
  for (const structure of ir.structures || []) {
    for (const vertex of structure.mesh && structure.mesh.vertices || []) {
      vertices.push(applyWorldTransform(vertex, structure.objectVuid, nodesById));
    }
  }
  return calculateBounds(vertices);
}

function validateGeometryIR(ir) {
  const errors = [];
  const warnings = [];
  const nodes = ir && ir.scene && Array.isArray(ir.scene.nodes) ? ir.scene.nodes : [];
  const nodeIds = new Set();
  for (const node of nodes) {
    if (nodeIds.has(node.objectVuid)) {
      errors.push(`Duplicate scene node vuid ${node.objectVuid}.`);
    }
    nodeIds.add(node.objectVuid);
  }
  for (const node of nodes) {
    if (node.parentVuid !== null && node.parentVuid !== -1 && !nodeIds.has(node.parentVuid)) {
      errors.push(`Scene node ${node.objectVuid} has missing parent ${node.parentVuid}.`);
    }
  }

  let vertexCount = 0;
  let sourceFaceCount = 0;
  let triangleCount = 0;
  for (const structure of ir.structures || []) {
    const vertices = structure.mesh && Array.isArray(structure.mesh.vertices)
      ? structure.mesh.vertices
      : [];
    const faces = structure.mesh && Array.isArray(structure.mesh.faces)
      ? structure.mesh.faces
      : [];
    vertexCount += vertices.length;
    sourceFaceCount += faces.length;
    if (!vertices.length || !faces.length) {
      warnings.push(`Structure ${structure.objectVuid} has no exportable mesh.`);
      continue;
    }
    for (const face of faces) {
      if (!Array.isArray(face.indices) || face.indices.length < 3) {
        warnings.push(`Structure ${structure.objectVuid} contains a face with fewer than 3 vertices.`);
        continue;
      }
      if (face.indices.some((index) => !Number.isInteger(index) || index < 0 || index >= vertices.length)) {
        errors.push(`Structure ${structure.objectVuid} contains an out-of-range face index.`);
        continue;
      }
      triangleCount += face.indices.length - 2;
    }
  }

  const relevantNodes = geometryRelevantNodes(ir);
  const fourthRotationNodes = relevantNodes.filter((node) => {
    const rotation = node.transform && node.transform.rotationRaw;
    return Array.isArray(rotation) && Math.abs(Number(rotation[3]) || 0) > 1e-6;
  }).map((node) => node.objectVuid);
  if (fourthRotationNodes.length) {
    warnings.push(
      `${fourthRotationNodes.length} scene node(s) use a fourth Sprocket rotation component; ` +
      'glTF currently exports the first three Euler components.'
    );
  }

  const dimensions = ir.physical && ir.physical.dimensionsM;
  if (dimensions && Number(dimensions.length) > 100) {
    warnings.push('Vehicle length exceeds 100 m; verify source units.');
  }
  const worldBoundsM = calculateWorldBounds(ir);

  return {
    valid: errors.length === 0 && vertexCount > 0 && triangleCount > 0,
    errors,
    warnings,
    statistics: {
      sourceSceneNodeCount: nodes.length,
      sceneNodeCount: relevantNodes.length,
      structureCount: (ir.structures || []).length,
      vertexCount,
      sourceFaceCount,
      triangleCount,
      fourthRotationNodeCount: fourthRotationNodes.length,
      worldBoundsM,
      groundOffsetM: worldBoundsM ? worldBoundsM.min[1] : null
    }
  };
}

module.exports = { geometryRelevantNodes, calculateWorldBounds, validateGeometryIR };
