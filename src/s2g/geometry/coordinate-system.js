'use strict';

function finiteOr(value, fallback) {
  const number = Number(value);
  return Number.isFinite(number) ? number : fallback;
}

function degreesToRadians(value) {
  return finiteOr(value, 0) * Math.PI / 180;
}

function eulerDegreesToQuaternion(rotationRaw) {
  const source = Array.isArray(rotationRaw) ? rotationRaw : [];
  const x = degreesToRadians(source[0]) / 2;
  const y = degreesToRadians(source[1]) / 2;
  const z = degreesToRadians(source[2]) / 2;
  const sx = Math.sin(x);
  const cx = Math.cos(x);
  const sy = Math.sin(y);
  const cy = Math.cos(y);
  const sz = Math.sin(z);
  const cz = Math.cos(z);
  return [
    sx * cy * cz + cx * sy * sz,
    cx * sy * cz - sx * cy * sz,
    cx * cy * sz + sx * sy * cz,
    cx * cy * cz - sx * sy * sz
  ].map((value) => Math.abs(value) < 1e-12 ? 0 : value);
}

function gltfTransform(transform) {
  const source = transform || {};
  const position = Array.isArray(source.positionM) ? source.positionM : [];
  const scale = Array.isArray(source.scale) ? source.scale : [];
  return {
    translation: [0, 1, 2].map((axis) => finiteOr(position[axis], 0)),
    rotation: eulerDegreesToQuaternion(source.rotationRaw),
    scale: [0, 1, 2].map((axis) => finiteOr(scale[axis], 1))
  };
}

function rotateVectorByQuaternion(vector, quaternion) {
  const [x, y, z] = vector;
  const [qx, qy, qz, qw] = quaternion;
  const dot = qx * x + qy * y + qz * z;
  const qLengthSquared = qx * qx + qy * qy + qz * qz;
  const crossX = qy * z - qz * y;
  const crossY = qz * x - qx * z;
  const crossZ = qx * y - qy * x;
  return [
    2 * dot * qx + (qw * qw - qLengthSquared) * x + 2 * qw * crossX,
    2 * dot * qy + (qw * qw - qLengthSquared) * y + 2 * qw * crossY,
    2 * dot * qz + (qw * qw - qLengthSquared) * z + 2 * qw * crossZ
  ];
}

function applyLocalTransform(point, transform) {
  const normalized = gltfTransform(transform);
  const scaled = point.map((value, axis) => value * normalized.scale[axis]);
  const rotated = rotateVectorByQuaternion(scaled, normalized.rotation);
  return rotated.map((value, axis) => value + normalized.translation[axis]);
}

function applyWorldTransform(point, objectVuid, nodesById) {
  let result = [...point];
  let node = nodesById.get(objectVuid);
  const visited = new Set();
  while (node) {
    if (visited.has(node.objectVuid)) break;
    visited.add(node.objectVuid);
    result = applyLocalTransform(result, node.transform);
    if (node.parentVuid === null || node.parentVuid === -1) break;
    node = nodesById.get(node.parentVuid);
  }
  return result;
}

function applyWorldTransformWithNormalizedAxes(point, objectVuid, nodesById) {
  const origin = applyWorldTransform([0, 0, 0], objectVuid, nodesById);
  const axes = [
    [1, 0, 0],
    [0, 1, 0],
    [0, 0, 1]
  ].map((basis) => {
    const transformed = applyWorldTransform(basis, objectVuid, nodesById);
    const direction = transformed.map((value, axis) => value - origin[axis]);
    const length = Math.hypot(...direction);
    return length > 1e-8
      ? direction.map((value) => value / length)
      : basis;
  });
  return origin.map((value, axis) =>
    value + axes[0][axis] * Number(point[0]) +
      axes[1][axis] * Number(point[1]) +
      axes[2][axis] * Number(point[2])
  );
}

module.exports = {
  degreesToRadians,
  eulerDegreesToQuaternion,
  gltfTransform,
  rotateVectorByQuaternion,
  applyLocalTransform,
  applyWorldTransform,
  applyWorldTransformWithNormalizedAxes
};
