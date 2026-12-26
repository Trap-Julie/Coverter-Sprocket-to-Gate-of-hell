'use strict';

const { calculateBounds } = require('../sprocket/geometry');
const {
  applyWorldTransform,
  applyWorldTransformWithNormalizedAxes
} = require('./coordinate-system');
const { APPLIED_HUMAN_SCALE } = require('./human-scale');

const SPROCKET_TO_GEM_SCALE = APPLIED_HUMAN_SCALE;
const MAX_GEM_SOURCE_VERTICES = 250000;

function sprocketToGem(point, scale = SPROCKET_TO_GEM_SCALE) {
  const lateral = -Number(point[0]) * scale;
  return [
    Number(point[2]) * scale,
    lateral || 0,
    Number(point[1]) * scale
  ];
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

function dot(a, b) {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

function normalize(vector) {
  const length = Math.hypot(vector[0], vector[1], vector[2]);
  return length > 1e-8 ? vector.map((value) => value / length) : null;
}

function mean(points) {
  if (!points.length) return [0, 0, 0];
  const sum = points.reduce((result, point) => [
    result[0] + point[0],
    result[1] + point[1],
    result[2] + point[2]
  ], [0, 0, 0]);
  return sum.map((value) => value / points.length);
}

function polygonNormal(points) {
  if (points.length < 3) return null;
  const origin = points[0];
  for (let index = 1; index + 1 < points.length; index += 1) {
    const normal = normalize(cross(
      subtract(points[index], origin),
      subtract(points[index + 1], origin)
    ));
    if (normal) return normal;
  }
  return null;
}

function projectedUv(point, normal) {
  const absolute = normal.map(Math.abs);
  const axis = absolute.indexOf(Math.max(...absolute));
  const scale = 1 / 20;
  if (axis === 0) return [point[1] * scale, point[2] * scale];
  if (axis === 1) return [point[0] * scale, point[2] * scale];
  return [point[0] * scale, point[1] * scale];
}

function appendVisualPolygon(vertices, indices, points, normal, doubleSided = true) {
  const appendSide = (sidePoints, sideNormal) => {
    const offset = vertices.length;
    for (const point of sidePoints) {
      vertices.push({
        position: point,
        normal: sideNormal,
        uv: projectedUv(point, sideNormal)
      });
    }
    for (let index = 1; index + 1 < sidePoints.length; index += 1) {
      // GEM uses the clockwise winding observed in vanilla EPLY meshes.
      indices.push(offset + index + 1, offset + index, offset);
    }
    return sidePoints.length - 2;
  };
  let triangles = appendSide(points, normal);
  if (doubleSided) {
    triangles += appendSide(
      [...points].reverse(),
      normal.map((value) => -value)
    );
  }
  return triangles;
}

function sourceHullHeight(ir, nodesById) {
  const hull = ir.structures.find((structure) => structure.role === 'hull');
  if (!hull || !hull.mesh || !Array.isArray(hull.mesh.vertices) || !hull.mesh.vertices.length) {
    throw new Error('Vehicle IR contains no measurable hull structure.');
  }
  const points = hull.mesh.vertices.map((vertex) =>
    applyWorldTransform(vertex, hull.objectVuid, nodesById)
  );
  return calculateBounds(points).size[1];
}

function resolveGemScale(ir, nodesById, options = {}) {
  if (options.scale !== undefined) {
    const scale = Number(options.scale);
    if (!Number.isFinite(scale) || scale <= 0) throw new Error('GEM scale must be positive.');
    return { scale, sourceHullHeightM: sourceHullHeight(ir, nodesById), targetHullHeightM: null };
  }
  if (options.targetHullHeightM !== undefined) {
    const targetHullHeightM = Number(options.targetHullHeightM);
    if (!Number.isFinite(targetHullHeightM) || targetHullHeightM <= 0) {
      throw new Error('Target hull height must be positive.');
    }
    const sourceHullHeightM = sourceHullHeight(ir, nodesById);
    if (!Number.isFinite(sourceHullHeightM) || sourceHullHeightM <= 0) {
      throw new Error('Source hull height is invalid.');
    }
    return {
      scale: (targetHullHeightM * APPLIED_HUMAN_SCALE) / sourceHullHeightM,
      sourceHullHeightM,
      targetHullHeightM
    };
  }
  return {
    scale: SPROCKET_TO_GEM_SCALE,
    sourceHullHeightM: sourceHullHeight(ir, nodesById),
    targetHullHeightM: null
  };
}

function shouldMirrorImplicitSprocketStructure(structure) {
  const flags = Number(structure && structure.sourceFlags);
  const mirrorVuid = Number(structure && structure.transform && structure.transform.mirrorVuid);
  return Boolean(
    structure &&
    structure.role === 'hull_attachment' &&
    Number.isFinite(flags) &&
    (flags & 4) !== 0 &&
    (!Number.isFinite(mirrorVuid) || mirrorVuid < 0)
  );
}

function mirrorSourcePointLateral(point) {
  return [-Number(point[0]), Number(point[1]), Number(point[2])];
}

function buildGemVehicleMesh(ir, material = 's2g_vehicle.mtl', options = {}) {
  if (!ir || !ir.scene || !Array.isArray(ir.structures)) {
    throw new Error('Vehicle IR with scene and structures is required.');
  }
  const nodesById = new Map(ir.scene.nodes.map((node) => [node.objectVuid, node]));
  const scaleCalibration = resolveGemScale(ir, nodesById, options);
  const vertices = [];
  const indices = [];
  const structures = [];
  const panels = [];
  let skippedFaces = 0;
  let flippedFaces = 0;
  let normalizedGunMountStructures = 0;
  let doubleSidedVisualFaces = 0;
  let doubleSidedVisualTriangles = 0;
  const doubleSidedArmorVisual = options.doubleSidedArmorVisual !== false;

  for (const structure of ir.structures) {
    const sourceVertices = structure.mesh && structure.mesh.vertices || [];
    // Sprocket stores the mantlet assembly under a visual 0.5 parent scale, but
    // its plate structure and barrel retain their authored dimensions in game.
    // Keeping the scaled origin while normalizing the axes reproduces that
    // behaviour and prevents a gap around the cannon in the turret face.
    const normalizeDimensions = structure.role === 'gun_mount';
    if (normalizeDimensions && sourceVertices.length) normalizedGunMountStructures += 1;
    const variants = shouldMirrorImplicitSprocketStructure(structure)
      ? [
          { mirrored: false },
          { mirrored: true }
        ]
      : [{ mirrored: false }];

    for (const variant of variants) {
      const worldVertices = sourceVertices.map((vertex) => {
        const worldPoint = normalizeDimensions
          ? applyWorldTransformWithNormalizedAxes(vertex, structure.objectVuid, nodesById)
          : applyWorldTransform(vertex, structure.objectVuid, nodesById);
        return sprocketToGem(
          variant.mirrored ? mirrorSourcePointLateral(worldPoint) : worldPoint,
          scaleCalibration.scale
        );
      });
      const structureCenter = mean(worldVertices);
      const startVertex = vertices.length;
      const startTriangle = indices.length / 3;
      let structureTriangles = 0;

      for (const [faceIndex, face] of (structure.mesh && structure.mesh.faces || []).entries()) {
        const sourceIndices = Array.isArray(face.indices) ? face.indices : [];
        if (sourceIndices.length < 3 || sourceIndices.some((index) =>
          !Number.isInteger(index) || index < 0 || index >= worldVertices.length
        )) {
          skippedFaces += 1;
          continue;
        }
        let points = sourceIndices.map((index) => worldVertices[index]);
        let normal = polygonNormal(points);
        if (!normal) {
          skippedFaces += 1;
          continue;
        }
        const original = points;
        const faceCenter = mean(points);
        if (dot(normal, subtract(faceCenter, structureCenter)) < -1e-6) {
          points = [...points].reverse();
          normal = polygonNormal(points) || normal.map(x => -x);
          flippedFaces += 1;
        }
        panels.push({ start: vertices.length, faceIndex, object: structure.objectVuid,
          mirrored: variant.mirrored, role: structure.role, points, original, normal,
          back: doubleSidedArmorVisual, rivets: structure.mesh.rivets });
        const addedTriangles = appendVisualPolygon(vertices, indices, points, normal, doubleSidedArmorVisual);
        structureTriangles += addedTriangles;
        if (doubleSidedArmorVisual) {
          doubleSidedVisualFaces += 1;
          doubleSidedVisualTriangles += points.length - 2;
        }
      }
      structures.push({
        objectVuid: structure.objectVuid,
        meshVuid: structure.meshVuid,
        role: structure.role,
        mirrored: variant.mirrored,
        vertexStart: startVertex,
        vertexCount: vertices.length - startVertex,
        triangleStart: startTriangle,
        triangleCount: structureTriangles
      });
    }
  }

  if (!vertices.length || !indices.length) throw new Error('Vehicle IR contains no exportable GEM geometry.');
  if (vertices.length > MAX_GEM_SOURCE_VERTICES) {
    throw new Error(
      `Vehicle GEM mesh has ${vertices.length} vertices; converter global budget is ${MAX_GEM_SOURCE_VERTICES}. ` +
      'Reduce exported geometry or split generation before EPLY encoding.'
    );
  }
  const bounds = calculateBounds(vertices.map((vertex) => vertex.position));
  return {
    vertices,
    indices,
    material,
    statistics: {
      sourceStructureCount: ir.structures.length,
      structureCount: structures.filter((structure) => structure.triangleCount > 0).length,
      vertexCount: vertices.length,
      triangleCount: indices.length / 3,
      skippedFaces,
      flippedFaces,
      doubleSidedArmorVisual,
      doubleSidedVisualFaces,
      doubleSidedVisualTriangles,
      normalizedGunMountStructures,
      hierarchyScaleIgnoredRoles: normalizedGunMountStructures ? ['gun_mount'] : [],
      bounds,
      axisMapping: `GEM(x,y,z) = Sprocket(length,width,height) * ${scaleCalibration.scale}`,
      scale: scaleCalibration.scale,
      sourceHullHeightM: scaleCalibration.sourceHullHeightM,
      targetHullHeightM: scaleCalibration.targetHullHeightM,
      resultingHullHeightGem: scaleCalibration.sourceHullHeightM * scaleCalibration.scale,
      resultingHullHeightM: (scaleCalibration.sourceHullHeightM * scaleCalibration.scale) / APPLIED_HUMAN_SCALE
    },
    structures, panels
  };
}

module.exports = {
  SPROCKET_TO_GEM_SCALE,
  MAX_GEM_SOURCE_VERTICES,
  sprocketToGem,
  sourceHullHeight,
  resolveGemScale,
  polygonNormal,
  shouldMirrorImplicitSprocketStructure,
  buildGemVehicleMesh
};
