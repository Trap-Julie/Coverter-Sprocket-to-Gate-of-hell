'use strict';

const { applyLocalTransform } = require('./coordinate-system');
const { normalize, ensureGemWinding } = require('./obj-mesh');

function vector(source, fallback) {
  const values = Array.isArray(source) ? source : [];
  return [0, 1, 2].map((axis) => {
    const value = Number(values[axis]);
    return Number.isFinite(value) ? value : fallback[axis];
  });
}

function partObjectTransform(object) {
  return {
    positionM: vector(object && object.localPosition, [0, 0, 0]),
    rotationRaw: vector(object && object.localRotation, [0, 0, 0]),
    scale: vector(object && object.localScale, [1, 1, 1])
  };
}

function modelComponents(components) {
  const source = components || [];
  return source
    .filter((component) => component && component.info && component.info.meshGuid)
    .map((component) => ({
      fileId: component.fileID || null,
      type: component.type || null,
      meshGuid: String(component.info.meshGuid),
      scaling: Boolean(component.info.scaling),
      flipping: Boolean(component.info.flipping),
      materialGuids: [
        ...(Array.isArray(component.info.materialGuids) ? component.info.materialGuids : []),
        ...(component.info.materialGuid ? [component.info.materialGuid] : [])
      ].map(String),
      drivenBy: source
        .filter((candidate) => candidate && candidate.info &&
          String(candidate.info.modelFileID || '') === String(component.fileID || ''))
        .map((candidate) => ({
          fileId: candidate.fileID || null,
          type: candidate.type || null,
          info: { ...candidate.info }
        }))
    }));
}

function collectPartModels(part) {
  const result = modelComponents(part && part.components).map((model) => ({
    ...model,
    objectFileId: null,
    transformChain: []
  }));
  const objects = part && part.transform && Array.isArray(part.transform.objects)
    ? part.transform.objects
    : [];
  const byId = new Map(objects.map((object) => [String(object.fileID), object]));
  for (const object of objects) {
    const chain = [];
    const visited = new Set();
    let current = object;
    while (current && !visited.has(String(current.fileID))) {
      visited.add(String(current.fileID));
      chain.push(partObjectTransform(current));
      current = current.parentFileID === null || current.parentFileID === undefined
        ? null
        : byId.get(String(current.parentFileID));
    }
    for (const model of modelComponents(object.components)) {
      result.push({
        ...model,
        objectFileId: object.fileID || null,
        transformChain: chain
      });
    }
  }
  return result;
}

function objToUnity(point) {
  return [Number(point[2]), Number(point[1]), Number(point[0])];
}

function sourceToUnity(point, convention) {
  if (convention === 'unity') return vector(point, [0, 0, 0]);
  return objToUnity(point);
}

function unityToGem(point) {
  // Unity/Sprocket is left-handed (X right, Y up, Z forward), while GEM uses
  // X forward, Y left, Z up. Negating Unity X preserves the hull/body
  // handedness that matches the in-game Sprocket chassis orientation.
  return [Number(point[2]), -Number(point[0]), Number(point[1])];
}

function applyChain(point, chain) {
  return (chain || []).reduce((value, transform) => applyLocalTransform(value, transform), [...point]);
}

function applyRearFacing(point, rearFacing, axis = 'axle') {
  if (!rearFacing) return point;
  // Suspension arms reverse around the axle. Endpoint support plates remain
  // upright and reverse around Unity Y so their upper/lower profile is not
  // moved to the opposite side of the wheel.
  if (axis === 'lateral') return [-point[0], point[1], point[2]];
  return axis === 'vertical'
    ? [-point[0], point[1], -point[2]]
    : [point[0], -point[1], -point[2]];
}

function transformDirection(direction, chain, rearFacing, rearFacingAxis) {
  const origin = applyChain([0, 0, 0], chain);
  const endpoint = applyChain(direction, chain);
  const transformed = endpoint.map((value, axis) => value - origin[axis]);
  return applyRearFacing(transformed, rearFacing, rearFacingAxis);
}

function transformPartModelMesh(source, model, options = {}) {
  const gemScale = Number(options.gemScale);
  const partScale = Number(options.partScale === undefined ? 1 : options.partScale);
  if (!Number.isFinite(gemScale) || gemScale <= 0 || !Number.isFinite(partScale) || partScale <= 0) {
    throw new Error('Sprocket part model requires positive GEM and part scales.');
  }
  const rearFacing = Boolean(options.rearFacing);
  const rearFacingAxis = options.rearFacingAxis || 'axle';
  const sourceBounds = options.sourceBounds || null;
  const sourceAxisScale = vector(options.sourceAxisScale, [1, 1, 1]);
  const sourceCenter = sourceBounds
    ? sourceBounds.min.map((value, axis) => (Number(value) + Number(sourceBounds.max[axis])) / 2)
    : [0, 0, 0];
  const sourceScalePivot = options.sourceScalePivot
    ? vector(options.sourceScalePivot, [0, 0, 0])
    : sourceCenter;
  const gemOffset = vector(options.gemOffset, [0, 0, 0]);
  const sourceAxisConvention = options.sourceAxisConvention || 'assetstudio_lateral_driver';
  const mesh = {
    material: options.material,
    vertices: source.vertices.map((vertex) => {
      const scaledSourcePosition = vertex.position.map((value, axis) =>
        sourceScalePivot[axis] + (Number(value) - sourceScalePivot[axis]) * sourceAxisScale[axis]
      );
      const scaledSourceNormal = normalize(vertex.normal.map((value, axis) =>
        Number(value) / sourceAxisScale[axis]
      ));
      const unityPosition = applyRearFacing(
        applyChain(sourceToUnity(scaledSourcePosition, sourceAxisConvention), model.transformChain),
        rearFacing,
        rearFacingAxis
      );
      if (options.mirrorLateral) unityPosition[0] *= -1;
      const unityNormal = normalize(transformDirection(
        sourceToUnity(scaledSourceNormal, sourceAxisConvention),
        model.transformChain,
        rearFacing,
        rearFacingAxis
      ));
      if (options.mirrorLateral) unityNormal[0] *= -1;
      return {
        position: unityToGem(unityPosition).map((value, axis) =>
          value * partScale * gemScale + gemOffset[axis]
        ),
        normal: normalize(unityToGem(unityNormal)),
        uv: [...vertex.uv]
      };
    }),
    indices: [...source.indices]
  };
  // Use the authored object origin, not the centre of its bounding box.
  // This includes the same parent transforms and reflections as the vertices.
  const pivot = applyRearFacing(applyChain([0,0,0], model.transformChain), rearFacing, rearFacingAxis);
  if (options.mirrorLateral) pivot[0] *= -1;
  mesh.pivotGem = unityToGem(pivot).map((v,i) => v * partScale * gemScale + gemOffset[i]);
  ensureGemWinding(mesh);
  return mesh;
}

function mergePartModelMeshes(meshes, material) {
  const vertices = [];
  const indices = [];
  for (const mesh of meshes) {
    const base = vertices.length;
    vertices.push(...mesh.vertices);
    indices.push(...mesh.indices.map((index) => index + base));
  }
  return { material, vertices, indices };
}

module.exports = {
  partObjectTransform,
  collectPartModels,
  objToUnity,
  sourceToUnity,
  unityToGem,
  applyChain,
  transformDirection,
  transformPartModelMesh,
  mergePartModelMeshes
};
