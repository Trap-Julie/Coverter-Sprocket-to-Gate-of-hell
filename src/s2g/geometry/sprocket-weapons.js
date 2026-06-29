'use strict';

const fs = require('fs');
const path = require('path');
const { encodeEply } = require('../goh/eply');
const { calculateBounds } = require('../sprocket/geometry');
const { appendCannons } = require('./procedural-parts');
const { bodyMeshToGunLocal, bodyPointToGunLocal } = require('./sprocket-rig');

function indent(source, prefix) {
  return source.split(/\r?\n/).map((line) => `${prefix}${line}`).join('\n');
}

function buildSprocketWeaponAssets(ir, entityDirectory, options = {}) {
  if (!Array.isArray(ir.weapons) || !ir.weapons.length) return null;
  const scale = Number(options.gemScale);
  const hullLiftGem = Number(options.hullLiftGem) || 0;
  const mesh = { vertices: [], indices: [], material: 's2g_vehicle.mtl' };
  const statistics = appendCannons(mesh, ir, scale, { ignoreHierarchyScale: true });
  if (!mesh.vertices.length || !mesh.indices.length) return null;
  if (options.rig) bodyMeshToGunLocal(mesh, options.rig);
  const bounds = calculateBounds(mesh.vertices.map((vertex) => vertex.position));
  const firstMuzzle = statistics.muzzles && statistics.muzzles[0];
  const muzzlePositionGem = firstMuzzle
    ? bodyPointToGunLocal(firstMuzzle.positionGem, options.rig)
    : [
        bounds.max[0],
        (bounds.min[1] + bounds.max[1]) / 2,
        (bounds.min[2] + bounds.max[2]) / 2
      ];
  const fileName = 's2g_cannons.ply';
  fs.mkdirSync(entityDirectory, { recursive: true });
  fs.writeFileSync(path.join(entityDirectory, fileName), encodeEply(mesh));
  const weaponMetadata = ir.weapons.map((weapon) => ({
    objectVuid: weapon.objectVuid,
    name: weapon.name,
    caliberMm: weapon.caliberMm,
    breechLengthMm: weapon.breechLengthMm,
    barrelLengthMm: weapon.barrelLengthMm,
    segmentCount: Array.isArray(weapon.barrelSegments) ? weapon.barrelSegments.length : 0,
    mountProfile: weapon.mountProfile,
    traverse: weapon.turretTraverseDeg,
    elevation: weapon.layingDrive && weapon.layingDrive.elevationDeg
  }));
  const fragment = options.rig ? '' : [
    '{bone "s2g_weapon_visuals"',
    `  {Position 0 0 ${hullLiftGem}}`,
    '  {bone "gun_rot"',
    `    {VolumeView "${fileName}"}`,
    '  }',
    '}'
  ].join('\n');
  return {
    fragment,
    references: [fileName],
    profile: {
      sourceGeometry: 'Sprocket cannon barrel segments',
      gemScale: scale,
      separatedGunBone: true,
      staticPivotOnly: !options.rig,
      riggedElevation: Boolean(options.rig),
      hierarchyScaleIgnored: true,
      attachedToPrimaryRig: Boolean(options.rig),
      recoilBoneReady: Boolean(options.rig),
      muzzleBoneReady: Boolean(options.rig),
      bounds,
      muzzlePositionGem,
      hullLiftGem,
      vertexCount: mesh.vertices.length,
      triangleCount: mesh.indices.length / 3,
      ...statistics,
      weapons: weaponMetadata
    }
  };
}

module.exports = { buildSprocketWeaponAssets, indent };
