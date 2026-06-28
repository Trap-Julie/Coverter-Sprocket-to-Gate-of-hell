'use strict';

const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const { analyzeBlueprint } = require('../src/s2g/sprocket');
const { convertV2 } = require('../src/s2g/sprocket/adapters/v2');
const { validateSourceDocument } = require('../src/s2g/validation/source');
const { summarizeMesh } = require('../src/s2g/sprocket/geometry');
const { PakArchive } = require('../src/s2g/goh/pak-reader');
const { parseSdl, groups, groupName, namedArguments } = require('../src/s2g/goh/sdl-parser');
const { parseGunDefinition } = require('../src/s2g/goh/reference-index');
const { matchGun } = require('../src/s2g/balance/gun-matcher');
const { eulerDegreesToQuaternion } = require('../src/s2g/geometry/coordinate-system');
const { triangulateFaces, vertexNormals, buildGltf } = require('../src/s2g/geometry/gltf-exporter');
const { calculateWorldBounds } = require('../src/s2g/validation/geometry');
const { cubeMesh, encodeEply, parseEply } = require('../src/s2g/goh/eply');
const { generateMeshSpike, validateMeshSpike } = require('../src/s2g/goh/mesh-spike');
const { sprocketToGem, buildGemVehicleMesh } = require('../src/s2g/geometry/gem-mesh');
const { decodeLz4Block } = require('../src/s2g/sprocket/unityfs');
const {
  RAW_HUMAN_SCALE,
  APPLIED_HUMAN_SCALE,
  readEplyBounds,
  defaultHumanCalibration
} = require('../src/s2g/geometry/human-scale');
const { generateVehicleVisual, validateVehicleVisual, visualModel } = require('../src/s2g/goh/vehicle-visual');
const { expandedArrayPositions } = require('../src/s2g/geometry/procedural-parts');
const { parseObj, ensureGemWinding } = require('../src/s2g/geometry/obj-mesh');
const { supportTrackPath, closedPolylineMetrics } = require('../src/s2g/geometry/sprocket-running-gear');
const { readCatalogObject } = require('../src/s2g/sprocket/addressables-catalog');
const {
  extractBraceBlock,
  absoluteVolumeViews,
  referencedVolumeViews,
  automaticWheelInstances,
  sprocketTrackEnvelope
} = require('../src/s2g/goh/vanilla-running-gear');
const { patchProxyDefinition, requireModFolderName } = require('../src/s2g/goh/proxy-generator');

const root = path.resolve(__dirname, '..');
const fixture = path.join(__dirname, 'fixtures', 'minimal-v2.blueprint');
let passed = 0;

function test(name, callback) {
  try {
    callback();
    passed += 1;
    process.stdout.write(`PASS ${name}\n`);
  } catch (error) {
    process.stderr.write(`FAIL ${name}\n${error.stack}\n`);
    process.exitCode = 1;
  }
}

function writeStoredZip(filePath, name, content) {
  const nameBuffer = Buffer.from(name, 'utf8');
  const data = Buffer.from(content, 'utf8');
  const local = Buffer.alloc(30);
  local.writeUInt32LE(0x04034b50, 0);
  local.writeUInt16LE(20, 4);
  local.writeUInt16LE(0, 6);
  local.writeUInt16LE(0, 8);
  local.writeUInt32LE(0, 14);
  local.writeUInt32LE(data.length, 18);
  local.writeUInt32LE(data.length, 22);
  local.writeUInt16LE(nameBuffer.length, 26);
  local.writeUInt16LE(0, 28);
  const localRecord = Buffer.concat([local, nameBuffer, data]);

  const central = Buffer.alloc(46);
  central.writeUInt32LE(0x02014b50, 0);
  central.writeUInt16LE(20, 4);
  central.writeUInt16LE(20, 6);
  central.writeUInt16LE(0, 8);
  central.writeUInt16LE(0, 10);
  central.writeUInt32LE(0, 16);
  central.writeUInt32LE(data.length, 20);
  central.writeUInt32LE(data.length, 24);
  central.writeUInt16LE(nameBuffer.length, 28);
  central.writeUInt16LE(0, 30);
  central.writeUInt16LE(0, 32);
  central.writeUInt32LE(0, 42);
  const centralRecord = Buffer.concat([central, nameBuffer]);

  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(1, 8);
  eocd.writeUInt16LE(1, 10);
  eocd.writeUInt32LE(centralRecord.length, 12);
  eocd.writeUInt32LE(localRecord.length, 16);
  fs.writeFileSync(filePath, Buffer.concat([localRecord, centralRecord, eocd]));
}

test('extracts normalized vehicle data', () => {
  const ir = analyzeBlueprint(fixture);
  assert.strictEqual(ir.schemaVersion, '0.2.0');
  assert.strictEqual(ir.identity.name, 'Fixture Medium');
  assert.strictEqual(ir.physical.massKg, 20500);
  assert.strictEqual(ir.physical.dimensionsM.length, 6);
  assert.strictEqual(ir.physical.dimensionsM.width, 3);
  assert.strictEqual(ir.structures.length, 2);
  assert.strictEqual(ir.scene.nodes.length, 9);
  assert.strictEqual(ir.structures[0].mesh.vertices.length, 4);
  assert.deepStrictEqual(ir.structures[0].mesh.faces[0].indices, [0, 1, 2, 3]);
  assert.strictEqual(ir.weapons.length, 1);
  assert.strictEqual(ir.weapons[0].caliberMm, 75);
  assert.strictEqual(ir.weapons[0].barrelLengthMm, 3000);
  assert.strictEqual(ir.weapons[0].mountProfile, 'TURRET_MAIN');
  assert.strictEqual(ir.weapons[0].layingDrive.elevationDeg.min, -8);
  assert.strictEqual(ir.weapons[0].layingDrive.elevationDeg.max, 20);
  assert.strictEqual(ir.crew.occupiedSeatCount, 1);
  assert.strictEqual(ir.ammunition.totalRackCount, 1);
  assert.strictEqual(ir.classification.type, 'medium_tank');
  assert.strictEqual(ir.provenance['physical.massKg'].path, 'header.mass');
  assert.strictEqual(ir.diagnostics.filter((item) => item.severity === 'error').length, 0);
});

test('treats a limited turret ring as a casemate', () => {
  const document = JSON.parse(fs.readFileSync(fixture, 'utf8'));
  const turret = document.blueprints.find((entry) => entry.type === 'turret');
  turret.blueprint.minRot = -12;
  turret.blueprint.maxRot = 12;
  const ir = convertV2(document, fixture);
  assert.strictEqual(ir.weapons[0].mountProfile, 'CASEMATE_MAIN');
  assert.strictEqual(ir.classification.type, 'tank_destroyer');
});

test('summarizes armor from numeric strings and arrays', () => {
  const summary = summarizeMesh({
    meshData: {
      mesh: {
        vertices: '0 0 0 1 0 0 1 1 0 0 1 0',
        faces: [{ v: [0, 1, 2, 3], t: '10 20 30 40' }]
      }
    }
  });
  assert.strictEqual(summary.vertexCount, 4);
  assert.strictEqual(summary.faceCount, 1);
  assert.strictEqual(summary.armor.minMm, 10);
  assert.strictEqual(summary.armor.maxMm, 40);
  assert.strictEqual(summary.armor.meanMm, 25);
});

test('reports broken parent references', () => {
  const document = JSON.parse(fs.readFileSync(fixture, 'utf8'));
  document.objects[1].pvuid = 999999;
  const diagnostics = validateSourceDocument(document);
  assert.ok(diagnostics.some((item) => item.code === 'SPROCKET_PARENT_MISSING'));
});

test('reads a stored ZIP/PAK entry without extraction', () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 's2g-pak-'));
  const pakPath = path.join(directory, 'fixture.pak');
  writeStoredZip(pakPath, 'set/stuff/gun/fixture', '{from "pattern gun"}');
  const archive = new PakArchive(pakPath);
  try {
    assert.strictEqual(archive.list('set/stuff/gun/').length, 1);
    assert.strictEqual(archive.readText('set/stuff/gun/fixture'), '{from "pattern gun"}');
  } finally {
    archive.close();
  }
});

test('parses GoH SDL named arguments', () => {
  const ast = parseSdl('{from "pattern gun" {calibre 75} ("velocity m/s" ap(740) he(570))}');
  const root = groups(ast)[0];
  assert.strictEqual(groupName(root), 'from');
  const velocity = groups(root).find((group) => groupName(group) === 'velocity m/s');
  assert.deepStrictEqual(namedArguments(velocity), { ap: 740, he: 570 });
});

test('parses and matches a GoH gun definition', () => {
  const raw = '; L/40 tank gun\n{from "pattern gun" {filling "fixture_75"} {calibre 75} ("reload time" seconds(7)) ("velocity m/s" ap(620) he(600)) ("penetration_medium" shell(ap) range(190) a(100) b(90) c(80) d(70) e(60))}';
  const gun = parseGunDefinition('set/stuff/gun/75mm_fixture', raw);
  gun.ammunitionTypes = ['ap', 'he'];
  const weapon = analyzeBlueprint(fixture).weapons[0];
  const result = matchGun(weapon, { guns: [gun] }, 1);
  assert.strictEqual(gun.caliberMm, 75);
  assert.strictEqual(gun.barrelLengthInCalibers, 40);
  assert.strictEqual(result.matches[0].gunId, '75mm_fixture');
  assert.ok(result.matches[0].score > 0.9);
});

test('patches a proxy definition without copying model assets', () => {
  const source = '{game_entity {extension "base.mdl"} (include "base.ext") {Weaponry {place "gun" {weapon "75mm_m3" filled}}} {mass 30000} {Chassis ("mobility_tank" weight(30) power(400))}}';
  const result = patchProxyDefinition(source, {
    profile: {
      sourceDirectory: '-vehicle/test/medium/base',
      sourceEntity: 'base'
    },
    entityId: 's2g_fixture',
    massKg: 20500,
    proxyPowerHp: 275,
    gunId: '75mm_m3',
    sourceBlueprint: fixture
  });
  assert.ok(result.includes('{extension "/entity/-vehicle/test/medium/base/base.mdl"}'));
  assert.ok(result.includes('(include "s2g_fixture.ext")'));
  assert.ok(result.includes('{mass 20500}'));
  assert.ok(result.includes('weight(20.500)'));
  assert.ok(result.includes('power(275.0)'));
  parseSdl(result);
  assert.strictEqual(requireModFolderName(path.join(root, 'out', 'sprocket_to_goh')), 'sprocket_to_goh');
});

test('exports plate structures and pivot hierarchy as embedded glTF', () => {
  const ir = analyzeBlueprint(fixture);
  const result = buildGltf(ir);
  assert.strictEqual(result.gltf.asset.version, '2.0');
  assert.strictEqual(result.gltf.meshes.length, 2);
  assert.strictEqual(result.gltf.nodes.length, 7);
  assert.strictEqual(result.report.validation.statistics.vertexCount, 8);
  assert.strictEqual(result.report.validation.statistics.triangleCount, 4);
  assert.deepStrictEqual(calculateWorldBounds(ir).size, [2, 1.8, 6]);
  assert.ok(result.gltf.buffers[0].uri.startsWith('data:application/octet-stream;base64,'));
  assert.ok(Number.isInteger(result.gltf.meshes[0].primitives[0].attributes.NORMAL));
  const ringIndex = result.gltf.nodes.findIndex((node) => node.extras.sprocketObjectVuid === 10);
  const turretIndex = result.gltf.nodes.findIndex((node) => node.extras.sprocketObjectVuid === 11);
  assert.ok(result.gltf.nodes[ringIndex].children.includes(turretIndex));
  assert.deepStrictEqual(triangulateFaces([{ indices: [0, 1, 2, 3] }], 4), [0, 1, 2, 0, 2, 3]);
  const quarterTurn = eulerDegreesToQuaternion([90, 0, 0, 0]);
  assert.ok(Math.abs(quarterTurn[0] - Math.SQRT1_2) < 1e-9);
  assert.ok(Math.abs(quarterTurn[3] - Math.SQRT1_2) < 1e-9);
  const normals = vertexNormals([[0, 0, 0], [1, 0, 0], [0, 1, 0]], [0, 1, 2]);
  assert.deepStrictEqual(normals, [[0, 0, 1], [0, 0, 1], [0, 0, 1]]);
});

test('encodes the installed EPLY vertex and index layout', () => {
  const buffer = encodeEply(cubeMesh());
  const parsed = parseEply(buffer);
  assert.strictEqual(buffer.toString('ascii', 0, 4), 'EPLY');
  assert.strictEqual(parsed.vertexCount, 24);
  assert.strictEqual(parsed.vertexStride, 32);
  assert.strictEqual(parsed.indexCount, 36);
  assert.strictEqual(parsed.materials[0].flags, 0x112);
  assert.strictEqual(parsed.materials[0].materialFlags, 0x404);
  assert.strictEqual(parsed.materials[0].name, 's2g_spike.mtl');
  assert.deepStrictEqual(parsed.indices.slice(0, 6), [2, 1, 0, 0, 3, 2]);
  assert.deepStrictEqual(parsed.bounds.min, [-10, -10, 0]);
  assert.deepStrictEqual(parsed.bounds.max, [10, 10, 20]);
});

test('derives the GEM scale from Sprocket and GoH human bounds', () => {
  const eply = encodeEply(cubeMesh());
  assert.deepStrictEqual(readEplyBounds(eply), { min: [-10, -10, 0], max: [10, 10, 20] });
  assert.ok(Math.abs(RAW_HUMAN_SCALE - 19.98382) < 0.0001);
  assert.strictEqual(APPLIED_HUMAN_SCALE, 20);
  assert.strictEqual(defaultHumanCalibration().appliedScale, 20);
  assert.strictEqual(decodeLz4Block(Buffer.concat([Buffer.from([0x50]), Buffer.from('hello')]), 5).toString(), 'hello');
});

test('generates a statically valid GEM mesh spike in a managed mod', () => {
  const modRoot = fs.mkdtempSync(path.join(os.tmpdir(), 's2g-spike-'));
  fs.writeFileSync(path.join(modRoot, 's2g-proxy-manifest.json'), '{}\n', 'utf8');
  const generated = generateMeshSpike(modRoot);
  const validated = validateMeshSpike(modRoot);
  assert.strictEqual(generated.valid, true);
  assert.strictEqual(validated.valid, true);
  assert.strictEqual(validated.mesh.vertexCount, 24);
  assert.ok(fs.existsSync(validated.paths.defPath));
  assert.ok(fs.existsSync(validated.paths.mdlPath));
  assert.ok(fs.existsSync(validated.paths.plyPath));
  assert.ok(fs.existsSync(validated.paths.materialPath));
});

test('maps Sprocket plate structures into a clockwise GEM EPLY mesh', () => {
  const ir = analyzeBlueprint(fixture);
  const mesh = buildGemVehicleMesh(ir);
  const resized = buildGemVehicleMesh(ir, 's2g_vehicle.mtl', { targetHullHeightM: 2 });
  const parsed = parseEply(encodeEply(mesh));
  assert.deepStrictEqual(sprocketToGem([1, 2, 3]), [60, 20, 40]);
  assert.strictEqual(mesh.statistics.structureCount, 2);
  assert.strictEqual(mesh.statistics.vertexCount, 8);
  assert.strictEqual(mesh.statistics.triangleCount, 4);
  assert.strictEqual(mesh.statistics.skippedFaces, 0);
  assert.deepStrictEqual(mesh.statistics.bounds.min, [-60, -20, 0]);
  assert.deepStrictEqual(mesh.statistics.bounds.max, [60, 20, 36]);
  assert.strictEqual(parsed.vertexCount, 8);
  assert.strictEqual(parsed.indexCount, 12);
  assert.ok(Math.abs(resized.statistics.resultingHullHeightM - 2) < 1e-9);
  assert.ok(resized.statistics.scale > 20);
});

test('expands grouped Sprocket wheel arrays symmetrically', () => {
  const positions = expandedArrayPositions({
    transform: { positionM: [0, 0.025, -1.715] },
    array: { count: 4, perGroup: 2, spacingM: 0.135, lengthM: 5.412, xOffsetM: 0.991 }
  }, 5.412);
  assert.strictEqual(positions.length, 8);
  assert.ok(Math.abs(positions[0] + 1.7825) < 1e-9);
  assert.ok(Math.abs(positions[7] - 1.7825) < 1e-9);
});

test('preserves Sprocket wheel dimensions and part GUIDs', () => {
  const document = JSON.parse(fs.readFileSync(fixture, 'utf8'));
  document.blueprints.push({
    id: 900,
    type: 'trackWheel',
    blueprint: { wheelID: 'fixture-wheel-guid', diameter: 0.8, width: 0.13, perAxle: 1 }
  });
  document.objects.push({
    vuid: 9000,
    pvuid: 2,
    transform: { pos: [-0.7, 0, 0], rot: [0, 0, 0, 0], scale: [1, 1, 1] },
    trackInstanceInfo: {
      sprocketMountVuid: 9001,
      idlerMountVuid: -1,
      rollerArrayVuid: -1,
      roadwheelArrayVuid: -1
    }
  }, {
    vuid: 9002,
    pvuid: 9000,
    wheelMount: 9001,
    wheelBlueprintVuid: 900,
    transform: { pos: [-0.1, 0.45, -2.7], rot: [0, 0, 0, 0], scale: [1, 1, 1] }
  });
  const wheel = convertV2(document, fixture).mobility.runningGear.sprockets[0];
  assert.strictEqual(wheel.partGuid, 'fixture-wheel-guid');
  assert.strictEqual(wheel.diameterM, 0.8);
});

test('derives automatic wheel positions and track bounds from the Sprocket IR', () => {
  const runningGear = {
    trackSides: [
      { transform: { positionM: [-0.731, 0, 0] } },
      { transform: { positionM: [0.731, 0, 0] } }
    ],
    sprockets: [{ transform: { positionM: [-0.1, 0.45, -2.756] }, diameterM: 0.8, widthM: 0.1316 }],
    idlers: [{ transform: { positionM: [-0.1, 0.45, 2.74] }, diameterM: 0.54, widthM: 0.14 }],
    rollers: [{
      transform: { positionM: [0, 0.732, -1.728] },
      diameterM: 0.2,
      widthM: 0.14,
      array: { count: 4, perGroup: 1, spacingM: 0.94, lengthM: 5.412, xOffsetM: 0.978 }
    }],
    roadwheels: [{
      transform: { positionM: [0, 0.025, -1.715] },
      diameterM: 0.192,
      widthM: 0.2,
      array: { count: 4, perGroup: 2, spacingM: 0.135, lengthM: 5.412, xOffsetM: 0.991 }
    }]
  };
  const ir = {
    mobility: {
      tracks: [{ contactLengthM: 5.412, rollersEnabled: false }],
      trackBelts: [{ widthM: 0.376, heightM: 0.086 }],
      runningGear
    }
  };
  const wheels = automaticWheelInstances(ir);
  const envelope = sprocketTrackEnvelope(ir);
  assert.strictEqual(wheels.length, 20);
  assert.deepStrictEqual(wheels[0].sourcePosition, [-0.831, 0.45, -2.756]);
  assert.ok(Math.abs(envelope.lengthM - 6.166) < 1e-9);
  assert.ok(Math.abs(envelope.heightMin + 0.114) < 1e-9);
  assert.ok(Math.abs(envelope.heightMax - 0.893) < 1e-9);
});

test('parses AssetStudio OBJ decimal commas and enforces GEM winding', () => {
  const mesh = parseObj([
    'v 0,0 0,0 0,0',
    'v 1,0 0,0 0,0',
    'v 0,0 1,0 0,0',
    'vn 0,0 0,0 1,0',
    'f 1//1 2//1 3//1'
  ].join('\n'));
  assert.deepStrictEqual(mesh.vertices[1].position, [1, 0, 0]);
  assert.strictEqual(mesh.indices.length, 3);
  ensureGemWinding(mesh);
  assert.deepStrictEqual(mesh.indices, [0, 2, 1]);
});

test('builds a closed taut-track envelope around wheel circles', () => {
  const points = supportTrackPath([
    { center: [-2, 0.4], radius: 0.4 },
    { center: [2, 0.4], radius: 0.3 },
    { center: [0, 0], radius: 0.2 }
  ], 360);
  const metrics = closedPolylineMetrics(points);
  assert.ok(points.length > 100);
  assert.ok(metrics.perimeter > 8);
  assert.ok(Math.min(...points.map((point) => point[1])) <= -0.19);
});

test('decodes optimized Addressables ASCII catalog keys', () => {
  const text = Buffer.from('fixture-guid', 'ascii');
  const buffer = Buffer.alloc(5 + text.length);
  buffer[0] = 0;
  buffer.writeInt32LE(text.length, 1);
  text.copy(buffer, 5);
  assert.strictEqual(readCatalogObject(buffer, 0), 'fixture-guid');
});

test('lifts only the generated hull visual above the running gear', () => {
  const model = visualModel('{bone "track" {VolumeView "/entity/test/track.ply"}}', 7);
  const ast = parseSdl(model);
  assert.ok(ast);
  assert.ok(model.includes('{bone "s2g_hull_visual"'));
  assert.ok(model.includes('{Position 0 0 7}'));
  assert.ok(model.indexOf('{bone "track"') > model.indexOf('{bone "s2g_hull_visual"'));
});

test('extracts and rewrites vanilla running-gear SDL blocks', () => {
  const block = extractBraceBlock('{bone "track" {note "{quoted}"} {VolumeView "trackl.ply"}} trailing', 0);
  const rewritten = absoluteVolumeViews(block, '-vehicle/test/tank');
  assert.strictEqual(block, '{bone "track" {note "{quoted}"} {VolumeView "trackl.ply"}}');
  assert.ok(rewritten.includes('{VolumeView "/entity/-vehicle/test/tank/trackl.ply"}'));
  assert.deepStrictEqual(referencedVolumeViews(rewritten), ['-vehicle/test/tank/trackl.ply']);
});

test('generates a valid static GEM visual from a vehicle IR', () => {
  const modRoot = fs.mkdtempSync(path.join(os.tmpdir(), 's2g-visual-'));
  fs.writeFileSync(path.join(modRoot, 's2g-proxy-manifest.json'), '{}\n', 'utf8');
  const generated = generateVehicleVisual(analyzeBlueprint(fixture), modRoot);
  const validated = validateVehicleVisual(modRoot);
  assert.strictEqual(generated.valid, true);
  assert.strictEqual(validated.valid, true);
  assert.strictEqual(validated.mesh.vertexCount, 8);
  assert.strictEqual(validated.mesh.triangleCount, 4);
  assert.ok(validated.entityId.endsWith('_visual_hs20_clean'));
  assert.strictEqual(validated.manifest.scaleCalibration.appliedScale, 20);
  assert.strictEqual(validated.manifest.experimentalProceduralParts, false);
  assert.strictEqual(validated.manifest.geometry.procedural, undefined);
  assert.ok(fs.existsSync(validated.paths.plyPath));
});

test('generates a cache-busted visual with a requested hull height', () => {
  const modRoot = fs.mkdtempSync(path.join(os.tmpdir(), 's2g-visual-height-'));
  fs.writeFileSync(path.join(modRoot, 's2g-proxy-manifest.json'), '{}\n', 'utf8');
  const generated = generateVehicleVisual(analyzeBlueprint(fixture), modRoot, { targetHullHeightM: 2 });
  assert.strictEqual(generated.valid, true);
  assert.ok(generated.entityId.endsWith('_visual_hull200cm_clean'));
  assert.ok(Math.abs(generated.geometry.resultingHullHeightM - 2) < 1e-9);
  assert.ok(Math.abs(generated.mesh.bounds.min[2]) < 1e-6);
  assert.strictEqual(generated.manifest.scaleCalibration.vehicleOverride.targetHullHeightM, 2);
});

test('keeps rejected procedural parts behind an explicit experimental option', () => {
  const modRoot = fs.mkdtempSync(path.join(os.tmpdir(), 's2g-visual-experimental-'));
  fs.writeFileSync(path.join(modRoot, 's2g-proxy-manifest.json'), '{}\n', 'utf8');
  const generated = generateVehicleVisual(analyzeBlueprint(fixture), modRoot, {
    includeProceduralParts: true
  });
  assert.strictEqual(generated.valid, true);
  assert.ok(generated.entityId.endsWith('_visual_hs20_p1'));
  assert.strictEqual(generated.mesh.vertexCount, 152);
  assert.strictEqual(generated.manifest.experimentalProceduralParts, true);
  assert.strictEqual(generated.manifest.geometry.procedural.cannons.segments, 2);
});

test('CLI inspect writes JSON and Markdown reports', () => {
  const output = fs.mkdtempSync(path.join(os.tmpdir(), 's2g-test-'));
  const result = spawnSync(
    process.execPath,
    [path.join(root, 'src', 's2g', 'cli.js'), 'inspect', fixture, '--output', output],
    { cwd: root, encoding: 'utf8' }
  );
  assert.strictEqual(result.status, 0, result.stderr);
  assert.ok(fs.existsSync(path.join(output, 'vehicle.json')));
  assert.ok(fs.existsSync(path.join(output, 'analysis.md')));
  const vehicle = JSON.parse(fs.readFileSync(path.join(output, 'vehicle.json'), 'utf8'));
  assert.strictEqual(vehicle.identity.name, 'Fixture Medium');
});

if (!process.exitCode) {
  process.stdout.write(`\n${passed} tests passed.\n`);
}
