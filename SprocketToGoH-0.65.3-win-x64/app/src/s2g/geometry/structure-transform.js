'use strict';

const {
  applyWorldTransform, applyWorldTransformWithNormalizedAxes,
  applyLocalTransformUnityEuler
} = require('./coordinate-system');

// StreamingAssets/Parts/addonPlateStructure. A turret plate can have the
// same role as an applique, but does not have the same transform contract.
const ADDON_GUID = '8f8a9d20-eb45-482e-b149-014c964c4e2c';
const isAddon = node => node && node.guid === ADDON_GUID;
function visualSize(node) {
  return [...(node.tags || []), ...(node.componentKeys || [])]
    .some(key => key === 'mantlet' || key === 'ammoRack');
}

function createStructureTransform(structure, nodes) {
  const id = structure.objectVuid;
  if (!isAddon(nodes.get(id))) {
    const apply = structure.role === 'gun_mount'
      ? applyWorldTransformWithNormalizedAxes : applyWorldTransform;
    return point => apply(point, id, nodes);
  }

  // Local vertices already encode edits made independently of the hinge.
  // Compose nested hinges in metres, stopping at the first physical support.
  const path = [], seen = new Set();
  for (let node = nodes.get(id); node && !seen.has(node.objectVuid);
       node = nodes.get(node.parentVuid)) {
    path.push(node);
    seen.add(node.objectVuid);
    if (node.parentVuid == null || node.parentVuid === -1) break;
  }
  const support = path.findIndex(node => !isAddon(node));
  // Keep the gun/rig origin as exported. Visual dimensions above that
  // origin must not rescale the offset of a hinge relative to the support.
  const origin = support < 0 ? [0, 0, 0]
    : applyWorldTransform([0, 0, 0], path[support].objectVuid, nodes);
  const transforms = path.map((node, i) => {
    const t = node.transform || {};
    if (support < 0 || i < support) return t;
    return {
      rotationRaw: t.rotationRaw,
      scale: visualSize(node) ? (t.scale || []).map(s => s < 0 ? -1 : 1) : t.scale
    };
  });
  const project = p => transforms.reduce(applyLocalTransformUnityEuler, p);
  // Cache the affine map per structure, including reflections. Do not
  // renormalize its columns (that would erase explicit local scaling).
  const pivot = project([0, 0, 0]);
  const basis = [[1,0,0], [0,1,0], [0,0,1]].map(axis =>
    project(axis).map((v, i) => v - pivot[i]));
  return p => pivot.map((v, i) => origin[i] + v +
    basis[0][i]*p[0] + basis[1][i]*p[1] + basis[2][i]*p[2]);
}

module.exports = { createStructureTransform, ADDON_GUID };
