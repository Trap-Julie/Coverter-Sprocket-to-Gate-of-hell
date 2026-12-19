'use strict';

const path = require('path');
const { readUnityFs } = require('../sprocket/unityfs');
const { parseSerializedFile, readSerializedObject } = require('../sprocket/unity-serialized');
const { PakArchive } = require('../goh/pak-reader');

const SPROCKET_CREW_BUNDLE = path.join(
  'Sprocket_Data',
  'StreamingAssets',
  'aa',
  'StandaloneWindows64',
  'vehicle_assets_crewmembermesh_7a67dd2af54dd62d325726a148163dbd.bundle'
);
const GOH_HUMANSKIN_PAK = path.join('resource', 'entity', 'humanskin.pak');
const GOH_SOLDIER_PARTS = [
  'humanskin/[civilians]/civ_01/clothes/civ_cloth_pants_boots.ply',
  'humanskin/[civilians]/civ_01/clothes/civ_cloth_shirt.ply',
  'humanskin/[civilians]/civ_01/heads/civ_head_1.ply'
];

// Measured from the installed source assets above. The applied engine scale is
// rounded because GEM vehicle and human assets consistently use 20 units/metre.
const SPROCKET_CREWMAN_HEIGHT = 1.7580559253692627;
const GOH_SOLDIER_HEIGHT = 35.13267344981432;
const RAW_HUMAN_SCALE = GOH_SOLDIER_HEIGHT / SPROCKET_CREWMAN_HEIGHT;
const APPLIED_HUMAN_SCALE = Math.round(RAW_HUMAN_SCALE);

function readEplyBounds(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 32 || buffer.toString('ascii', 0, 8) !== 'EPLYBNDS') {
    throw new Error('Invalid or truncated EPLY bounds header.');
  }
  return {
    min: [buffer.readFloatLE(8), buffer.readFloatLE(12), buffer.readFloatLE(16)],
    max: [buffer.readFloatLE(20), buffer.readFloatLE(24), buffer.readFloatLE(28)]
  };
}

function measureSprocketCrewman(sprocketInstall) {
  const bundlePath = path.join(path.resolve(sprocketInstall), SPROCKET_CREW_BUNDLE);
  const bundle = readUnityFs(bundlePath);
  const serializedNode = bundle.files.find((file) => file.name.startsWith('CAB-')) || bundle.files[0];
  if (!serializedNode) throw new Error(`Crewmember bundle contains no serialized file: ${bundlePath}`);
  const serialized = parseSerializedFile(serializedNode.data);
  const meshes = [];
  for (const object of serialized.objects.filter((candidate) => candidate.classId === 43)) {
    const mesh = readSerializedObject(serialized, object);
    if (!mesh.m_LocalAABB || !mesh.m_LocalAABB.m_Extent) continue;
    meshes.push({
      name: mesh.m_Name,
      center: mesh.m_LocalAABB.m_Center,
      extent: mesh.m_LocalAABB.m_Extent,
      height: Number(mesh.m_LocalAABB.m_Extent.y) * 2
    });
  }
  const reference = meshes.find((mesh) => mesh.name === 'USCrewman_LOD0');
  if (!reference) throw new Error(`USCrewman_LOD0 was not found in ${bundlePath}`);
  return {
    source: bundlePath,
    unityRevision: bundle.unityRevision,
    mesh: reference.name,
    height: reference.height,
    bounds: {
      min: {
        x: reference.center.x - reference.extent.x,
        y: reference.center.y - reference.extent.y,
        z: reference.center.z - reference.extent.z
      },
      max: {
        x: reference.center.x + reference.extent.x,
        y: reference.center.y + reference.extent.y,
        z: reference.center.z + reference.extent.z
      }
    },
    availableMeshes: meshes.map((mesh) => mesh.name)
  };
}

function measureGohSoldier(gohInstall) {
  const pakPath = path.join(path.resolve(gohInstall), GOH_HUMANSKIN_PAK);
  const archive = new PakArchive(pakPath);
  try {
    const parts = GOH_SOLDIER_PARTS.map((entry) => ({ entry, bounds: readEplyBounds(archive.read(entry)) }));
    const min = [0, 1, 2].map((axis) => Math.min(...parts.map((part) => part.bounds.min[axis])));
    const max = [0, 1, 2].map((axis) => Math.max(...parts.map((part) => part.bounds.max[axis])));
    return {
      source: pakPath,
      parts,
      bounds: { min, max },
      height: max[2] - min[2]
    };
  } finally {
    archive.close();
  }
}

function calibrateHumanScale(sprocketInstall, gohInstall) {
  const sprocket = measureSprocketCrewman(sprocketInstall);
  const goh = measureGohSoldier(gohInstall);
  const rawScale = goh.height / sprocket.height;
  return {
    method: 'standing-human mesh bounds',
    sprocket,
    goh,
    rawScale,
    appliedScale: Math.round(rawScale),
    differenceFromAppliedPercent: ((Math.round(rawScale) / rawScale) - 1) * 100
  };
}

function defaultHumanCalibration() {
  return {
    method: 'standing-human mesh bounds',
    sprocketCrewmanMesh: 'USCrewman_LOD0',
    sprocketCrewmanHeight: SPROCKET_CREWMAN_HEIGHT,
    gohSoldierParts: [...GOH_SOLDIER_PARTS],
    gohSoldierHeight: GOH_SOLDIER_HEIGHT,
    rawScale: RAW_HUMAN_SCALE,
    appliedScale: APPLIED_HUMAN_SCALE
  };
}

module.exports = {
  SPROCKET_CREW_BUNDLE,
  GOH_HUMANSKIN_PAK,
  GOH_SOLDIER_PARTS,
  SPROCKET_CREWMAN_HEIGHT,
  GOH_SOLDIER_HEIGHT,
  RAW_HUMAN_SCALE,
  APPLIED_HUMAN_SCALE,
  readEplyBounds,
  measureSprocketCrewman,
  measureGohSoldier,
  calibrateHumanScale,
  defaultHumanCalibration
};
