'use strict';

function normalize(vector) {
  const length = Math.hypot(...vector);
  return length > 1e-9 ? vector.map((value) => value / length) : [1, 0, 0];
}

function cross(left, right) {
  return [
    left[1] * right[2] - left[2] * right[1],
    left[2] * right[0] - left[0] * right[2],
    left[0] * right[1] - left[1] * right[0]
  ];
}

function addMeshTangents(mesh) {
  const sums = Array.from({ length: mesh.vertices.length }, () => [0, 0, 0]);
  for (let index = 0; index < mesh.indices.length; index += 3) {
    const triangle = mesh.indices.slice(index, index + 3);
    const [a, b, c] = triangle.map((vertexIndex) => mesh.vertices[vertexIndex]);
    const edge1 = b.position.map((value, axis) => value - a.position[axis]);
    const edge2 = c.position.map((value, axis) => value - a.position[axis]);
    const du1 = b.uv[0] - a.uv[0];
    const dv1 = b.uv[1] - a.uv[1];
    const du2 = c.uv[0] - a.uv[0];
    const dv2 = c.uv[1] - a.uv[1];
    const denominator = du1 * dv2 - du2 * dv1;
    if (Math.abs(denominator) < 1e-12) continue;
    const scale = 1 / denominator;
    const tangent = edge1.map((value, axis) => (value * dv2 - edge2[axis] * dv1) * scale);
    for (const vertexIndex of triangle) {
      sums[vertexIndex] = sums[vertexIndex].map((value, axis) => value + tangent[axis]);
    }
  }
  mesh.vertices.forEach((vertex, index) => {
    const normal = normalize(vertex.normal);
    const dot = sums[index].reduce((sum, value, axis) => sum + value * normal[axis], 0);
    const projected = sums[index].map((value, axis) => value - normal[axis] * dot);
    const tangent = Math.hypot(...projected) < 1e-8
      ? normalize(cross(Math.abs(normal[2]) < 0.9 ? [0, 0, 1] : [0, 1, 0], normal))
      : normalize(projected);
    vertex.tangent = [...tangent, 1];
  });
  return mesh;
}

module.exports = { addMeshTangents };
