'use strict';

const fs = require('fs');
const path = require('path');
const { encodeEply } = require('../goh/eply');
const { calculateBounds } = require('../sprocket/geometry');
const { loadSprocketCatalog } = require('../sprocket/addressables-catalog');
const { extractAddressableMesh } = require('../sprocket/assetstudio-extractor');
const { loadPartRegistry, sprocketDataDirectory } = require('../sprocket/part-registry');
const { appendCannons } = require('./procedural-parts');
const { parseObjFile, normalize, ensureGemWinding } = require('./obj-mesh');
const { collectPartModels, applyChain, transformDirection } = require('./sprocket-part-models');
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

function loadSprocketPartContext(sprocketInstall, cacheDirectory) {
  if (!sprocketInstall) return null;
  try {
    const dataDirectory = sprocketDataDirectory(sprocketInstall);
    return {
      sprocketInstall,
      registry: loadPartRegistry(sprocketInstall),
      catalog: loadSprocketCatalog(dataDirectory),
      cacheDirectory: path.resolve(cacheDirectory || path.join('out', 'cache', 'sprocket-addressables'))
    };
  } catch (error) {
    return { error: error.message };
  }
}

function withSprocketMuzzleParts(ir, partContext) {
  if (!partContext || partContext.error || !Array.isArray(ir && ir.weapons)) return ir;
  return {
    ...ir,
    weapons: ir.weapons.map((weapon) => {
      const guid = weapon && weapon.muzzleGuid ? String(weapon.muzzleGuid) : null;
      if (!guid) return weapon;
      const part = partContext.registry.byGuid.get(guid);
      const metadata = muzzlePartMetadata(part);
      return metadata ? { ...weapon, muzzlePart: metadata } : weapon;
    })
  };
}

function appendMesh(target, source) {
  const base = target.vertices.length;
  target.vertices.push(...source.vertices.map((vertex) => ({
    ...vertex,
    position: [...vertex.position],
    normal: [...vertex.normal],
    uv: [...vertex.uv]
  })));
  target.indices.push(...source.indices.map((index) => index + base));
  return source.indices.length / 3;
}

function sourceMeshBounds(mesh) {
  return calculateBounds(mesh.vertices.map((vertex) => vertex.position));
}

function transformExactMuzzleMesh(source, model, context, material) {
  const rawMesh = {
    material,
    vertices: source.vertices.map((vertex) => ({
      position: applyChain([...vertex.position], model.transformChain),
      normal: normalize(transformDirection([...vertex.normal], model.transformChain, false)),
      uv: [...vertex.uv]
    })),
    indices: [...source.indices]
  };
  const bounds = sourceMeshBounds(rawMesh);
  const radialRadius = Math.max(
    Math.abs(Number(bounds.min[0])),
    Math.abs(Number(bounds.max[0])),
    Math.abs(Number(bounds.min[1])),
    Math.abs(Number(bounds.max[1]))
  );
  const targetRadius = Math.max(
    Number(context.barrelRadiusM) * 1.18,
    Number(context.caliberRadiusM) * 1.95
  );
  const scale = Number.isFinite(radialRadius) && radialRadius > 1e-9 &&
    Number.isFinite(targetRadius) && targetRadius > 0
    ? targetRadius / radialRadius
    : 1;
  const rearZ = Number(bounds.min[2]);
  const muzzleZ = Number(context.muzzleZ);
  const normalOrigin = context.localToGem([0, 0, muzzleZ]);
  const mesh = {
    material,
    vertices: rawMesh.vertices.map((vertex) => {
      const localPosition = [
        Number(vertex.position[0]) * scale,
        Number(vertex.position[1]) * scale,
        (Number(vertex.position[2]) - rearZ) * scale + muzzleZ
      ];
      const normalEndpoint = context.localToGem([
        Number(vertex.normal[0]),
        Number(vertex.normal[1]),
        muzzleZ + Number(vertex.normal[2])
      ]);
      return {
        position: context.localToGem(localPosition),
        normal: normalize(normalEndpoint.map((value, axis) => value - normalOrigin[axis])),
        uv: [...vertex.uv]
      };
    }),
    indices: [...rawMesh.indices]
  };
  ensureGemWinding(mesh);
  return { mesh, sourceBounds: bounds, scale, targetRadius, rearZ };
}

function createExactMuzzleMeshProvider(partContext, material) {
  if (!partContext || partContext.error) return null;
  const extractionCache = new Map();
  return (weapon, context) => {
    const guid = weapon && weapon.muzzleGuid ? String(weapon.muzzleGuid) : null;
    const part = guid ? partContext.registry.byGuid.get(guid) : null;
    if (!part) return null;
    const models = collectPartModels(part).filter((model) =>
      model.type === 'model' || !/icon/i.test(String(model.type || ''))
    );
    if (!models.length) return null;
    const converted = [];
    const failures = [];
    for (const model of models) {
      try {
        let extracted = extractionCache.get(model.meshGuid);
        if (!extracted) {
          extracted = extractAddressableMesh(
            partContext.sprocketInstall,
            model.meshGuid,
            partContext.cacheDirectory,
            { catalog: partContext.catalog }
          );
          extractionCache.set(model.meshGuid, extracted);
        }
        const source = parseObjFile(extracted.objPath, material);
        const transformed = transformExactMuzzleMesh(source, model, context, material);
        appendMesh(context.mesh, transformed.mesh);
        converted.push({
          meshGuid: model.meshGuid,
          bundleName: extracted.bundleName,
          objPath: extracted.objPath,
          sourceBounds: transformed.sourceBounds,
          scale: transformed.scale,
          targetRadiusM: transformed.targetRadius,
          rearZ: transformed.rearZ,
          triangleCount: transformed.mesh.indices.length / 3
        });
      } catch (error) {
        failures.push({ meshGuid: model.meshGuid, error: error.message });
      }
    }
    const triangles = converted.reduce((sum, item) => sum + item.triangleCount, 0);
    if (!triangles) {
      return failures.length
        ? { triangles: 0, error: failures.map((item) => item.error).join('; ') }
        : null;
    }
    return {
      triangles,
      profile: {
        partGuid: part.guid,
        partName: part.name,
        modelCount: converted.length,
        models: converted,
        failures
      }
    };
  };
}

function exactMuzzleOptions(partContext, material) {
  const provider = createExactMuzzleMeshProvider(partContext, material);
  if (!provider) return {};
  return {
    muzzleMeshProvider: provider,
    includeProceduralMuzzleDevice: false
  };
}

function buildSprocketWeaponAssets(ir, entityDirectory, options = {}) {
  const partContext = loadSprocketPartContext(options.sprocketInstall, options.cacheDirectory);
  const sourceIr = withSprocketMuzzleParts(ir, partContext);
  if (!Array.isArray(sourceIr.weapons) || !sourceIr.weapons.length) return null;
  const scale = Number(options.gemScale);
  const hullLiftGem = Number(options.hullLiftGem) || 0;
  const material = options.material || 's2g_vehicle.mtl';
  const mesh = { vertices: [], indices: [], material };
  const statistics = appendCannons(mesh, sourceIr, scale, {
    ignoreHierarchyScale: true,
    ...exactMuzzleOptions(partContext, material)
  });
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

// A very short Sprocket tube can be a placeholder inside a custom barrel.
// Accept only a narrow, circular forward rim on this gun's own moving mesh.
function addonMuzzle(gun, weapon, geometry, scale) {
  if (!geometry || !(weapon.caliberMm > 0) || !(weapon.barrelLengthMm <= weapon.caliberMm)) return null;
  const mesh = geometry.parts.find(p => p.id === 'gun_mount_' + gun.globalIndex)?.mesh;
  if (!mesh?.vertices.length) return null;
  const x = mesh.statistics.bounds.max[0];
  if (!(x > scale * weapon.caliberMm / 1000)) return null;
  const tip = mesh.vertices.map(v=>v.position).filter(p=>x-p[0] < scale*0.0005);
  if (tip.length < 8) return null;
  const {min,max,size} = calculateBounds(tip);
  const radius = Math.max(size[1],size[2])/2;
  if (!(radius > scale*0.001 && radius <= scale*weapon.caliberMm/500) ||
      Math.min(size[1],size[2]) < 1.8*radius) return null;
  const y=(min[1]+max[1])/2, z=(min[2]+max[2])/2;
  const angles = [];
  for (const [,a,b] of tip) {
    const r = Math.hypot(a-y,b-z)/radius;
    // An octagon rotated half a sector has a circumradius 1/cos(pi/8)
    // times its half-width. Reject square plates and incomplete rings.
    if (r > 1.10) return null;
    if (r >= 0.92) angles.push(Math.atan2(b-z,a-y));
  }
  if (angles.length < 8) return null;
  angles.sort((a,b)=>a-b);
  angles.push(angles[0]+2*Math.PI);
  return angles.every((a,i)=>!i || a-angles[i-1] < Math.PI/3) ? [x,y,z] : null;
}

function buildSprocketMultiWeaponAssets(ir, entityDirectory, options = {}) {
  const plan = options.rigPlan;
  if (!plan || !Array.isArray(plan.turrets) || plan.profile !== 'MULTI_TURRET') return null;
  const partContext = loadSprocketPartContext(options.sprocketInstall, options.cacheDirectory);
  const sourceIr = withSprocketMuzzleParts(ir, partContext);
  const scale = Number(options.gemScale);
  const material = options.material || 's2g_vehicle.mtl';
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
      const mesh = { vertices: [], indices: [], material };
      const statistics = appendCannons(mesh, { ...ir, weapons: [weapon] }, scale, {
        ignoreHierarchyScale: true,
        ...exactMuzzleOptions(partContext, material)
      });
      const rig = { gunPivotGem: gun.pivotGem, gunLocalAxes: gun.localAxes || GUN_LOCAL_AXES };
      bodyMeshToGunLocal(mesh, rig);
      statistics.correctedTriangleWinding = ensureGemClockwiseWinding(mesh);
      addMeshTangents(mesh);
      const fileName = `s2g_cannon_${gun.globalIndex}.ply`;
      fs.writeFileSync(path.join(entityDirectory, fileName), encodeEply(mesh));
      const muzzleSource = statistics.muzzles && statistics.muzzles[0];
      const rim = addonMuzzle(gun,weapon,options.riggedGeometry,scale);
      const muzzlePositionGem = rim || (muzzleSource
        ? bodyPointToGunLocal(muzzleSource.positionGem, rig)
        : [Number(weapon.barrelLengthMm) / 1000 * scale, 0, 0]);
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
        positionGem: muzzlePositionGem,
        placement:rim ? 'custom_barrel_rim' : 'source_barrel'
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
