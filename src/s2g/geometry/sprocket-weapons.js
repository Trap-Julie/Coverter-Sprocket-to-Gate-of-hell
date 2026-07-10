'use strict';

const fs = require('fs');
const path = require('path');
const { encodeEply } = require('../goh/eply');
const { calculateBounds } = require('../sprocket/geometry');
const { loadPartRegistry } = require('../sprocket/part-registry');
const { appendCannons } = require('./procedural-parts');
const { GUN_LOCAL_AXES, bodyMeshToGunLocal, bodyPointToGunLocal } = require('./sprocket-rig');
const { addMeshTangents } = require('./mesh-tangents');

function indent(source, prefix) {
  return source.split(/\r?\n/).map((line) => `${prefix}${line}`).join('\n');
}

function ensureGemClockwiseWinding(mesh) {
  let flipped = 0;
  for (let index = 0; index + 2 < mesh.indices.length; index += 3) {
    const a = mesh.vertices[mesh.indices[index]];
    const b = mesh.vertices[mesh.indices[index + 1]];
    const c = mesh.vertices[mesh.indices[index + 2]];
    const ab = b.position.map((value, axis) => value - a.position[axis]);
    const ac = c.position.map((value, axis) => value - a.position[axis]);
    const geometric = [
      ab[1] * ac[2] - ab[2] * ac[1],
      ab[2] * ac[0] - ab[0] * ac[2],
      ab[0] * ac[1] - ab[1] * ac[0]
    ];
    const normal = a.normal.map((value, axis) => value + b.normal[axis] + c.normal[axis]);
    const alignment = geometric.reduce((sum, value, axis) => sum + value * normal[axis], 0);
    // GEM/DirectX treats clockwise triangles as front-facing, which is the
    // opposite sign of the right-handed geometric normal used above.
    if (alignment > 0) {
      [mesh.indices[index + 1], mesh.indices[index + 2]] =
        [mesh.indices[index + 2], mesh.indices[index + 1]];
      flipped += 1;
    }
  }
  return flipped;
}

function casemateExposureAdjustment(ir, rig, hullBounds, scale, muzzleLocalGem) {
  const weapon = ir && ir.weapons && ir.weapons[0];
  const muzzleForwardGem = Number(muzzleLocalGem && muzzleLocalGem[0]);
  if (!rig || !rig.casemate || !weapon || (ir.weapons || []).length !== 1 ||
      !hullBounds || !Number.isFinite(muzzleForwardGem) || muzzleForwardGem <= 0) {
    return { applied: false, forwardScale: 1, extensionGem: 0 };
  }
  const barrelLengthGem = Number(weapon.barrelLengthMm) / 1000 * Number(scale);
  const caliberGem = Number(weapon.caliberMm) / 1000 * Number(scale);
  if (![barrelLengthGem, caliberGem].every((value) => Number.isFinite(value) && value > 0)) {
    return { applied: false, forwardScale: 1, extensionGem: 0 };
  }
  const hullFrontGem = Number(hullBounds.max && hullBounds.max[0]);
  const pivotForwardGem = Number(rig.gunPivotGem && rig.gunPivotGem[0]);
  if (![hullFrontGem, pivotForwardGem].every(Number.isFinite)) {
    return { applied: false, forwardScale: 1, extensionGem: 0 };
  }
  const visibleGem = pivotForwardGem + muzzleForwardGem - hullFrontGem;
  const targetVisibleGem = Math.max(caliberGem * 6, barrelLengthGem * 0.35);
  const requestedExtensionGem = Math.max(0, targetVisibleGem - visibleGem);
  const extensionGem = Math.min(requestedExtensionGem, barrelLengthGem * 0.35);
  const forwardScale = (muzzleForwardGem + extensionGem) / muzzleForwardGem;
  return {
    applied: extensionGem > 1e-6,
    method: 'minimum casemate barrel exposure from hull bounds',
    forwardScale,
    extensionGem,
    sourceVisibleGem: visibleGem,
    targetVisibleGem,
    resultingVisibleGem: visibleGem + extensionGem,
    hullFrontGem,
    pivotForwardGem
  };
}

function partHasModel(part) {
  const components = part && part.components || [];
  const objectComponents = part && part.transform && Array.isArray(part.transform.objects)
    ? part.transform.objects.flatMap((object) => object && object.components || [])
    : [];
  return [...components, ...objectComponents].some((component) =>
    component && component.info && component.info.meshGuid
  );
}

function muzzlePartMetadata(part) {
  if (!part) return null;
  return {
    guid: part.guid || null,
    name: part.name || null,
    tags: Array.isArray(part.tags) ? [...part.tags] : [],
    hasModel: partHasModel(part)
  };
}

function withSprocketMuzzleParts(ir, sprocketInstall) {
  if (!sprocketInstall || !Array.isArray(ir && ir.weapons)) return ir;
  let registry;
  try {
    registry = loadPartRegistry(sprocketInstall);
  } catch (_error) {
    return ir;
  }
  return {
    ...ir,
    weapons: ir.weapons.map((weapon) => {
      const guid = weapon && weapon.muzzleGuid ? String(weapon.muzzleGuid) : null;
      if (!guid) return weapon;
      const part = registry.byGuid.get(guid);
      const metadata = muzzlePartMetadata(part);
      return metadata ? { ...weapon, muzzlePart: metadata } : weapon;
    })
  };
}

function buildSprocketWeaponAssets(ir, entityDirectory, options = {}) {
  const sourceIr = withSprocketMuzzleParts(ir, options.sprocketInstall);
  if (!Array.isArray(sourceIr.weapons) || !sourceIr.weapons.length) return null;
  const scale = Number(options.gemScale);
  const hullLiftGem = Number(options.hullLiftGem) || 0;
  const mesh = { vertices: [], indices: [], material: 's2g_vehicle.mtl' };
  const statistics = appendCannons(mesh, sourceIr, scale, { ignoreHierarchyScale: true });
  if (!mesh.vertices.length || !mesh.indices.length) return null;
  if (options.rig) bodyMeshToGunLocal(mesh, options.rig);
  const sourceMuzzles = (statistics.muzzles || []).map((muzzle) =>
    bodyPointToGunLocal(muzzle.positionGem, options.rig)
  );
  const exposure = casemateExposureAdjustment(
    sourceIr,
    options.rig,
    options.hullBounds,
    scale,
    sourceMuzzles[0]
  );
  if (exposure.applied) {
    for (const vertex of mesh.vertices) vertex.position[0] *= exposure.forwardScale;
  }
  statistics.correctedTriangleWinding = ensureGemClockwiseWinding(mesh);
  addMeshTangents(mesh);
  const bounds = calculateBounds(mesh.vertices.map((vertex) => vertex.position));
  const muzzles = (statistics.muzzles || []).map((muzzle, index) => ({
    index: index + 1,
    objectVuid: muzzle.objectVuid,
    muzzleGuid: muzzle.muzzleGuid || null,
    muzzleMassKg: muzzle.muzzleMassKg,
    muzzleDevice: muzzle.muzzleDevice || null,
    foresightBone: `foresight${index + 1}`,
    muzzleBone: `muzzle${index + 1}`,
    muzzleAliasBone: index === 0 ? 'muzzle' : null,
    positionGem: sourceMuzzles[index].map((value, axis) =>
      axis === 0 ? value * exposure.forwardScale : value
    )
  }));
  const firstMuzzle = muzzles[0];
  const muzzlePositionGem = firstMuzzle
    ? firstMuzzle.positionGem
    : [
        bounds.max[0],
        (bounds.min[1] + bounds.max[1]) / 2,
        (bounds.min[2] + bounds.max[2]) / 2
      ];
  const fileName = 's2g_cannons.ply';
  fs.mkdirSync(entityDirectory, { recursive: true });
  fs.writeFileSync(path.join(entityDirectory, fileName), encodeEply(mesh));
  const weaponMetadata = sourceIr.weapons.map((weapon) => ({
    objectVuid: weapon.objectVuid,
    name: weapon.name,
    caliberMm: weapon.caliberMm,
    breechLengthMm: weapon.breechLengthMm,
    barrelLengthMm: weapon.barrelLengthMm,
    segmentCount: Array.isArray(weapon.barrelSegments) ? weapon.barrelSegments.length : 0,
    muzzleGuid: weapon.muzzleGuid || null,
    muzzleMassKg: Number.isFinite(Number(weapon.muzzleMassKg)) ? Number(weapon.muzzleMassKg) : null,
    muzzlePart: weapon.muzzlePart || null,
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
      exposure,
      ...statistics,
      muzzlePositionGem,
      muzzles,
      hullLiftGem,
      vertexCount: mesh.vertices.length,
      triangleCount: mesh.indices.length / 3,
      weapons: weaponMetadata
    }
  };
}

function buildSprocketMultiWeaponAssets(ir, entityDirectory, options = {}) {
  const plan = options.rigPlan;
  if (!plan || !Array.isArray(plan.turrets) || plan.profile !== 'MULTI_TURRET') return null;
  const sourceIr = withSprocketMuzzleParts(ir, options.sprocketInstall);
  const scale = Number(options.gemScale);
  const references = [];
  const weapons = [];
  const muzzles = [];
  let vertexCount = 0;
  let triangleCount = 0;
  fs.mkdirSync(entityDirectory, { recursive: true });
  for (const turret of plan.turrets) {
    for (const gun of turret.guns) {
      const weapon = (sourceIr.weapons || []).find((candidate) =>
        Number(candidate.objectVuid) === Number(gun.weaponObjectVuid)
      );
      if (!weapon) throw new Error(`Missing Sprocket weapon ${gun.weaponObjectVuid} for multi-turret rig.`);
      const mesh = { vertices: [], indices: [], material: 's2g_vehicle.mtl' };
      const statistics = appendCannons(mesh, { ...ir, weapons: [weapon] }, scale, {
        ignoreHierarchyScale: true
      });
      const rig = { gunPivotGem: gun.pivotGem, gunLocalAxes: GUN_LOCAL_AXES };
      bodyMeshToGunLocal(mesh, rig);
      statistics.correctedTriangleWinding = ensureGemClockwiseWinding(mesh);
      addMeshTangents(mesh);
      const fileName = `s2g_cannon_${gun.globalIndex}.ply`;
      fs.writeFileSync(path.join(entityDirectory, fileName), encodeEply(mesh));
      const muzzleSource = statistics.muzzles && statistics.muzzles[0];
      const muzzlePositionGem = muzzleSource
        ? bodyPointToGunLocal(muzzleSource.positionGem, rig)
        : [Number(weapon.barrelLengthMm) / 1000 * scale, 0, 0];
      const bounds = calculateBounds(mesh.vertices.map((vertex) => vertex.position));
      const profile = {
        index: gun.globalIndex,
        turretIndex: turret.index,
        objectVuid: weapon.objectVuid,
        name: weapon.name,
        caliberMm: weapon.caliberMm,
        breechLengthMm: weapon.breechLengthMm,
        barrelLengthMm: weapon.barrelLengthMm,
        muzzleGuid: weapon.muzzleGuid || null,
        muzzleMassKg: Number.isFinite(Number(weapon.muzzleMassKg)) ? Number(weapon.muzzleMassKg) : null,
        muzzleDevice: muzzleSource && muzzleSource.muzzleDevice || null,
        mountProfile: weapon.mountProfile,
        turretBone: turret.bone,
        gunBone: gun.bone,
        modelBone: gun.modelBone,
        place: gun.place,
        foresightBone: gun.foresightBone,
        fileName,
        bounds,
        muzzlePositionGem
      };
      weapons.push(profile);
      muzzles.push({
        index: gun.globalIndex,
        objectVuid: weapon.objectVuid,
        muzzleGuid: muzzleSource && muzzleSource.muzzleGuid || weapon.muzzleGuid || null,
        muzzleMassKg: muzzleSource ? muzzleSource.muzzleMassKg : (
          Number.isFinite(Number(weapon.muzzleMassKg)) ? Number(weapon.muzzleMassKg) : null
        ),
        muzzleDevice: muzzleSource && muzzleSource.muzzleDevice || null,
        turretIndex: turret.index,
        gunBone: gun.bone,
        modelBone: gun.modelBone,
        foresightBone: gun.foresightBone,
        muzzleBone: `muzzle${gun.globalIndex}`,
        muzzleAliasBone: gun.globalIndex === 1 ? 'muzzle' : null,
        positionGem: muzzlePositionGem
      });
      references.push(fileName);
      vertexCount += mesh.vertices.length;
      triangleCount += mesh.indices.length / 3;
    }
  }
  return {
    fragment: '',
    references,
    profile: {
      sourceGeometry: 'independent Sprocket cannon barrel segments by turret and trunnion',
      multiRig: true,
      gemScale: scale,
      turretCount: plan.turretCount,
      cannonCount: weapons.length,
      vertexCount,
      triangleCount,
      weapons,
      muzzles
    }
  };
}

module.exports = {
  buildSprocketWeaponAssets,
  buildSprocketMultiWeaponAssets,
  casemateExposureAdjustment,
  ensureGemClockwiseWinding,
  indent
};
