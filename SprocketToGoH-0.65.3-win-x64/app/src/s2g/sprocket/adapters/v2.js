'use strict';

const path = require('path');
const { createVehicleIR } = require('../../domain/vehicle-ir');
const { info, warning, summarizeDiagnostics } = require('../../domain/diagnostics');
const { BlueprintGraph, asInteger } = require('../relationships');
const {
  finiteNumber,
  numberArray,
  summarizeMesh,
  extractMeshGeometry
} = require('../geometry');
const { validateSourceDocument } = require('../../validation/source');
const { classifyVehicle } = require('../../balance/classifier');
const { applyWorldTransform } = require('../../geometry/coordinate-system');

function componentEntries(document, type) {
  return (document.blueprints || []).filter((entry) => entry && entry.type === type);
}

function firstComponent(document, type) {
  return componentEntries(document, type)[0] || null;
}

function dataOf(entry) {
  return entry && entry.blueprint && typeof entry.blueprint === 'object'
    ? entry.blueprint
    : {};
}

function mmToM(value) {
  const number = finiteNumber(value);
  return number === null ? null : number / 1000;
}

function normalizedVector(value, expectedLength = 3) {
  const values = numberArray(value).slice(0, expectedLength);
  while (values.length < expectedLength) values.push(expectedLength === 4 ? 0 : null);
  return values;
}

function normalizeTransform(transform) {
  const source = transform && typeof transform === 'object' ? transform : {};
  return {
    positionM: normalizedVector(source.pos),
    rotationRaw: normalizedVector(source.rot, 4),
    scale: normalizedVector(source.scale).map((value) => value === null ? 1 : value),
    mirrorVuid: asInteger(source.mirrorVuid)
  };
}

const SCENE_TAGS = [
  'plateStructure',
  'turretRing',
  'mantlet',
  'layingDrive',
  'trunnions',
  'cannon',
  'crewSeat',
  'ammoRack',
  'fuelTank',
  'track',
  'trackBelt',
  'wheel',
  'sprocket',
  'idler'
];

function extractScene(document) {
  const metadataKeys = new Set(['guid', 'vuid', 'pvuid', 'flags', 'transform']);
  const blueprintsById = new Map((document.blueprints || []).map((entry) => [asInteger(entry.id), entry]));
  const referencedBlueprint = (value) => {
    const entry = blueprintsById.get(asInteger(value));
    if (!entry) return null;
    return {
      id: asInteger(entry.id),
      type: entry.type || null,
      blueprint: dataOf(entry)
    };
  };
  const componentData = (object) => {
    const result = {};
    for (const [key, value] of Object.entries(object)) {
      if (metadataKeys.has(key)) continue;
      if (!/(^blueprintID$|BlueprintVuid$|BlueprintID$)/.test(key)) continue;
      const reference = referencedBlueprint(value);
      if (!reference) continue;
      result[key] = reference;
      if (reference.type && !result[reference.type]) result[reference.type] = reference;
    }
    return Object.keys(result).length ? result : null;
  };
  const dynamicGeometry = (object) => {
    const ring = dataOf(blueprintsById.get(asInteger(object.ringBlueprintVuid)));
    const cannon = dataOf(blueprintsById.get(asInteger(object.cannonBlueprintVuid)));
    const result = {};
    if (Object.prototype.hasOwnProperty.call(object, 'turretRing')) {
      result.turretRing = {
        diameterM: mmToM(ring.ringDiameter),
        heightM: mmToM(ring.ringHeight),
        thicknessM: mmToM(ring.ringThickness)
      };
    }
    if (Object.prototype.hasOwnProperty.call(object, 'cannon')) {
      result.cannonBreech = {
        breechLengthM: mmToM(cannon.breechLength),
        caliberM: mmToM(cannon.caliber)
      };
    }
    if (Object.prototype.hasOwnProperty.call(object, 'fuelTank')) {
      const tank = dataOf(blueprintsById.get(asInteger(object.fuelTankBlueprintVuid)));
      result.fuelTank = {
        dimensionsM: [mmToM(tank.x), mmToM(tank.y), mmToM(tank.z)]
      };
    }
    return Object.keys(result).length ? result : null;
  };
  return {
    coordinateSystem: {
      unit: 'meter',
      axes: ['width', 'height', 'length'],
      handedness: 'source-preserved'
    },
    nodes: (document.objects || []).map((object) => ({
      objectVuid: asInteger(object.vuid),
      parentVuid: asInteger(object.pvuid),
      sourceFlags: asInteger(object.flags),
      guid: object.guid || null,
      tags: SCENE_TAGS.filter((tag) =>
        Object.prototype.hasOwnProperty.call(object, tag)
      ),
      componentKeys: Object.keys(object).filter((key) => !metadataKeys.has(key)),
      componentData: componentData(object),
      dynamicGeometry: dynamicGeometry(object),
      transform: normalizeTransform(object.transform)
    }))
  };
}

function structureRole(graph, object) {
  if (asInteger(object.pvuid) === -1) return 'hull';
  const ancestry = graph.ancestors(object.vuid, true);
  const hasAnyKey = (keys) => ancestry.some((item) =>
    keys.some((key) => Object.prototype.hasOwnProperty.call(item, key))
  );
  if (hasAnyKey(['cannon', 'trunnions', 'mantlet', 'layingDrive'])) return 'gun_mount';
  if (hasAnyKey(['turretRing'])) return 'turret';
  return 'hull_attachment';
}

function extractStructures(document, graph, diagnostics) {
  const structures = [];
  for (const object of document.objects || []) {
    if (!Object.prototype.hasOwnProperty.call(object, 'plateStructure')) continue;
    const component = graph.getBlueprint(object.structureBlueprintVuid);
    const componentData = dataOf(component);
    const meshVuid = asInteger(componentData.bodyMeshVuid);
    const mesh = meshVuid === null ? null : graph.getMesh(meshVuid);
    const meshSummary = summarizeMesh(mesh);
    const role = structureRole(graph, object);
    structures.push({
      objectVuid: asInteger(object.vuid),
      parentVuid: asInteger(object.pvuid),
      blueprintId: component ? asInteger(component.id) : null,
      meshVuid,
      role,
      sourceFlags: asInteger(object.flags),
      guid: object.guid || null,
      armorMaterial: componentData.armourTechID || null,
      armorVolumeM3: finiteNumber(componentData.armourVolume),
      provenance: {
        objectVuid: asInteger(object.vuid),
        componentBlueprintId: component ? asInteger(component.id) : null,
        meshVuid
      },
      transform: normalizeTransform(object.transform),
      geometry: meshSummary,
      mesh: extractMeshGeometry(mesh)
    });

    if (!mesh) {
      diagnostics.push(warning(
        'SPROCKET_STRUCTURE_WITHOUT_MESH',
        `Structure object ${object.vuid} has no readable mesh.`,
        `objects[vuid=${object.vuid}]`
      ));
    } else if (!meshSummary.faceCount) {
      diagnostics.push(warning(
        'SPROCKET_STRUCTURE_WITHOUT_FACES',
        `Structure mesh ${meshVuid} contains no faces.`
      ));
    }
    if (meshSummary.armor && meshSummary.armor.minMm <= 0) {
      diagnostics.push(warning(
        'SPROCKET_ZERO_ARMOR',
        `Structure mesh ${meshVuid} contains zero or negative armor values.`
      ));
    }
  }
  return structures;
}

function barrelLengthMm(cannon) {
  let length = 0;
  for (const group of Array.isArray(cannon.segments) ? cannon.segments : []) {
    for (const segment of Array.isArray(group && group.segments) ? group.segments : []) {
      const segmentLength = finiteNumber(segment && segment.l);
      if (segmentLength !== null) length += segmentLength;
    }
  }
  return length || null;
}

function barrelSegments(cannon) {
  const result = [];
  for (const [groupIndex, group] of (Array.isArray(cannon.segments) ? cannon.segments : []).entries()) {
    for (const [segmentIndex, segment] of (Array.isArray(group && group.segments) ? group.segments : []).entries()) {
      const lengthMm = finiteNumber(segment && segment.l);
      if (lengthMm === null || lengthMm <= 0) continue;
      result.push({
        groupIndex,
        segmentIndex,
        lengthMm,
        wallStartMm: finiteNumber(segment.t0),
        wallEndMm: finiteNumber(segment.t1)
      });
    }
  }
  return result;
}

function optionalString(value) {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed.length ? trimmed : null;
}

function extractShell(graph, shellId) {
  const shellEntry = graph.getBlueprint(shellId);
  const shell = dataOf(shellEntry);
  if (!shellEntry) return null;
  const projectiles = (shell.generatedProjectiles || []).map((projectile) => ({
    projectileTypeGuid: projectile.projectileTypeGuid || null,
    functions: (projectile.functions || []).map((item) => item && item.id).filter(Boolean)
  }));
  return {
    blueprintId: asInteger(shellEntry.id),
    caliberMm: finiteNumber(shell.diameter),
    propellantLengthMm: finiteNumber(shell.propellantLength),
    projectiles
  };
}

function extractLayingDrive(graph, cannonObject) {
  if (!cannonObject) return null;
  const layingObject = graph.nearestRelatedObject(
    cannonObject.vuid,
    (object) => Object.prototype.hasOwnProperty.call(object, 'layingDriveBlueprintVuid')
  );
  if (!layingObject) return null;
  const entry = graph.getBlueprint(layingObject.layingDriveBlueprintVuid);
  const data = dataOf(entry);
  return {
    objectVuid: asInteger(layingObject.vuid),
    blueprintId: entry ? asInteger(entry.id) : null,
    elevationDeg: {
      min: finiteNumber(data.elevation && data.elevation.min),
      max: finiteNumber(data.elevation && data.elevation.max)
    },
    azimuthDeg: {
      min: finiteNumber(data.azimuth && data.azimuth.min),
      max: finiteNumber(data.azimuth && data.azimuth.max)
    }
  };
}

function turretTraverseForCannon(document, graph, cannonObject) {
  if (!cannonObject) return null;
  const ringObject = graph.ancestors(cannonObject.vuid, true).find((object) =>
    Object.prototype.hasOwnProperty.call(object, 'turretRing')
  );
  if (!ringObject) return null;
  const ringObjects = (document.objects || []).filter((object) =>
    Object.prototype.hasOwnProperty.call(object || {}, 'turretRing')
  );
  const ringIndex = ringObjects.findIndex((object) => object.vuid === ringObject.vuid);
  const turretEntry = componentEntries(document, 'turret')[ringIndex] || null;
  const turret = dataOf(turretEntry);
  const min = finiteNumber(turret.minRot);
  const max = finiteNumber(turret.maxRot);
  return {
    ringObjectVuid: asInteger(ringObject.vuid),
    blueprintId: turretEntry ? asInteger(turretEntry.id) : null,
    min,
    max,
    arc: min !== null && max !== null ? Math.abs(max - min) : null
  };
}

function mountProfile(cannonObject, layingDrive, turretTraverse, weaponIndex) {
  if (turretTraverse) {
    if (turretTraverse.arc === null || turretTraverse.arc > 180) {
      return weaponIndex === 0 ? 'TURRET_MAIN' : 'SECONDARY_TURRET';
    }
    if (turretTraverse.arc > 2) return 'CASEMATE_MAIN';
    return 'FIXED_HULL_GUN';
  }
  const azimuth = layingDrive && layingDrive.azimuthDeg;
  const arc = azimuth && azimuth.min !== null && azimuth.max !== null
    ? Math.abs(azimuth.max - azimuth.min)
    : 0;
  return arc > 2 ? 'CASEMATE_MAIN' : 'FIXED_HULL_GUN';
}

function extractWeapons(document, graph, diagnostics) {
  const weapons = [];
  const cannonEntries = componentEntries(document, 'cannon');
  for (const [index, entry] of cannonEntries.entries()) {
    const cannon = dataOf(entry);
    const cannonObject = (document.objects || []).find((object) =>
      asInteger(object && object.cannonBlueprintVuid) === asInteger(entry.id)
    ) || null;
    const layingDrive = extractLayingDrive(graph, cannonObject);
    const turretTraverse = turretTraverseForCannon(document, graph, cannonObject);
    const length = barrelLengthMm(cannon);
    const caliber = finiteNumber(cannon.caliber);
    weapons.push({
      blueprintId: asInteger(entry.id),
      objectVuid: cannonObject ? asInteger(cannonObject.vuid) : null,
      name: cannon.name || `Unnamed cannon ${index + 1}`,
      caliberMm: caliber,
      breechLengthMm: finiteNumber(cannon.breechLength),
      barrelLengthMm: length,
      barrelLengthInCalibers: length && caliber ? length / caliber : null,
      barrelSegments: barrelSegments(cannon),
      muzzleGuid: optionalString(cannon.muzzle),
      muzzleMassKg: finiteNumber(cannon.muzzleMass),
      mountProfile: mountProfile(cannonObject, layingDrive, turretTraverse, index),
      turretTraverseDeg: turretTraverse,
      layingDrive,
      shell: extractShell(graph, cannon.shellID),
      sprocketBallistics: {
        pressurePsi: finiteNumber(cannon.PSI),
        penetratorConstant: finiteNumber(cannon.K)
      },
      provenance: {
        cannonBlueprintId: asInteger(entry.id),
        cannonObjectVuid: cannonObject ? asInteger(cannonObject.vuid) : null,
        layingDriveBlueprintId: layingDrive ? layingDrive.blueprintId : null,
        shellBlueprintId: asInteger(cannon.shellID)
      }
    });
    if (!cannonObject) {
      diagnostics.push(warning(
        'SPROCKET_CANNON_INSTANCE_MISSING',
        `Cannon blueprint ${entry.id} has no object instance.`
      ));
    }
    if (!layingDrive) {
      diagnostics.push(warning(
        'SPROCKET_LAYING_DRIVE_MISSING',
        `No laying drive could be associated with cannon blueprint ${entry.id}.`
      ));
    }
  }
  if (!weapons.length) {
    diagnostics.push(warning('SPROCKET_MAIN_WEAPON_MISSING', 'No cannon blueprint was found.'));
  }
  return weapons;
}

const CREW_ROLE_COMPONENTS = [
  { role: 'driver', keys: ['powertrainSteering', 'steering', 'driverControls'] },
  { role: 'loader', keys: ['breech', 'loader', 'ammoFeed'] },
  { role: 'commander', keys: ['cupola', 'commanderControls'] },
  { role: 'radio_hull_gunner', keys: ['radio', 'hullMachineGun', 'machineGun'] },
  { role: 'gunner', keys: ['cannon', 'layingDrive', 'motor', 'trunnions', 'turretRing'] }
];

function operatedComponentIndex(document) {
  const ignored = new Set(['guid', 'vuid', 'pvuid', 'flags', 'transform']);
  const index = new Map();
  for (const object of document.objects || []) {
    for (const [key, value] of Object.entries(object || {})) {
      if (ignored.has(key) || key.endsWith('BlueprintVuid') || !Number.isFinite(Number(value))) continue;
      const id = asInteger(value);
      if (id === null || id < 0) continue;
      if (!index.has(id)) index.set(id, []);
      index.get(id).push({ component: key, objectVuid: asInteger(object.vuid) });
    }
  }
  return index;
}

function seatIsInTurret(graph, seat) {
  const object = graph.getObject(seat.objectVuid);
  return graph.ancestors(object && object.vuid, true).some((ancestor) =>
    ['turretRing', 'cannon', 'layingDrive', 'trunnions'].some((key) =>
      Object.prototype.hasOwnProperty.call(ancestor || {}, key)
    )
  );
}

function assignCrewRoles(seats, graph, behaviourIndex) {
  for (const seat of seats) {
    const references = seat.operatedBehaviours.flatMap((id) => behaviourIndex.get(asInteger(id)) || []);
    seat.operatedComponents = [...new Set(references.map((reference) => reference.component))];
    seat.inTurret = seatIsInTurret(graph, seat);
    const explicit = CREW_ROLE_COMPONENTS.find((candidate) =>
      candidate.keys.some((key) => seat.operatedComponents.includes(key))
    );
    if (explicit) {
      seat.role = explicit.role;
      seat.roleSource = `operated_behaviour:${seat.operatedComponents
        .filter((key) => explicit.keys.includes(key)).join('+')}`;
    }
  }

  const occupied = seats.filter((seat) => seat.occupied);
  const assigned = (role) => occupied.some((seat) => seat.role === role);
  const unassigned = () => occupied.filter((seat) => seat.role === 'unassigned');
  const choose = (role, predicate, sorter, source) => {
    if (assigned(role)) return;
    const candidates = unassigned().filter(predicate);
    const seat = candidates.sort(sorter)[0];
    if (!seat) return;
    seat.role = role;
    seat.roleSource = source;
  };
  const frontFirst = (left, right) =>
    Number(right.transform.positionM[2] || 0) - Number(left.transform.positionM[2] || 0);
  choose('driver', (seat) => !seat.inTurret, frontFirst, 'hierarchy_fallback:hull_front');
  choose('driver', () => true, frontFirst, 'count_fallback:vehicle_controls');
  if (occupied.length >= 2) {
    choose('gunner', (seat) => seat.inTurret, frontFirst, 'hierarchy_fallback:turret');
    choose('gunner', () => true, frontFirst, 'count_fallback:primary_weapon');
  }
  if (occupied.length >= 3) {
    choose('loader', (seat) => seat.inTurret, frontFirst, 'hierarchy_fallback:turret');
    choose('loader', () => true, frontFirst, 'count_fallback:primary_weapon');
  }
  if (occupied.length >= 4) {
    choose('commander', (seat) => seat.inTurret, frontFirst, 'hierarchy_fallback:turret');
    choose('commander', () => true, frontFirst, 'count_fallback:senior_crew');
  }
  for (const seat of unassigned()) {
    seat.role = seat.inTurret ? 'assistant_loader' : 'radio_hull_gunner';
    seat.roleSource = seat.inTurret
      ? 'remaining_seat_fallback:turret'
      : 'remaining_seat_fallback:hull';
  }
  for (const seat of seats.filter((seat) => !seat.occupied)) {
    seat.role = 'empty';
    seat.roleSource = 'source_unoccupied';
  }
  return seats;
}

function extractCrew(document, graph, diagnostics, scene) {
  const seats = [];
  for (const object of document.objects || []) {
    if (!Object.prototype.hasOwnProperty.call(object, 'seatBlueprintVuid')) continue;
    const entry = graph.getBlueprint(object.seatBlueprintVuid);
    const seat = dataOf(entry);
    seats.push({
      objectVuid: asInteger(object.vuid),
      parentVuid: asInteger(object.pvuid),
      blueprintId: entry ? asInteger(entry.id) : null,
      occupied: Boolean(seat.occupied),
      baseEfficiency: finiteNumber(seat.baseEfficiency),
      priority: finiteNumber(seat.priority),
      operatedBehaviours: Array.isArray(seat.operatedBehaviours)
        ? seat.operatedBehaviours
        : [],
      role: 'unassigned',
      roleSource: null,
      operatedComponents: [],
      inTurret: false,
      transform: normalizeTransform(object.transform)
    });
  }
  if (!seats.length) {
    diagnostics.push(warning('SPROCKET_CREW_MISSING', 'No crew seats were found.'));
  }
  assignCrewRoles(seats, graph, operatedComponentIndex(document));
  const nodesById = new Map((scene && scene.nodes || []).map((node) => [node.objectVuid, node]));
  for (const seat of seats) {
    seat.worldPositionM = applyWorldTransform([0, 0, 0], seat.objectVuid, nodesById);
  }
  const occupied = seats.filter((seat) => seat.occupied);
  const roleCounts = occupied.reduce((counts, seat) => {
    counts[seat.role] = (counts[seat.role] || 0) + 1;
    return counts;
  }, {});
  return {
    seats,
    occupiedSeatCount: occupied.length,
    roleCounts,
    roleInference: {
      method: 'operated behaviour component, hierarchy and occupied-seat fallback',
      unresolvedOccupiedSeatCount: occupied.filter((seat) => seat.role === 'unassigned').length
    }
  };
}

function orthogonalRackCapacity(dimensionsMm, caliberMm, shellLengthMm) {
  const dimensions = ['x', 'y', 'z'].map((axis) => Number(dimensionsMm && dimensionsMm[axis]));
  const diameter = Number(caliberMm);
  const length = Number(shellLengthMm);
  if (!dimensions.every((value) => Number.isFinite(value) && value > 0) ||
      !Number.isFinite(diameter) || diameter <= 0 ||
      !Number.isFinite(length) || length <= 0) return 0;
  return Math.max(...dimensions.map((axisLength, lengthAxis) => {
    const crossAxes = dimensions.filter((_, axis) => axis !== lengthAxis);
    return Math.floor(axisLength / length) *
      Math.floor(crossAxes[0] / diameter) *
      Math.floor(crossAxes[1] / diameter);
  }));
}

function extractAmmunition(document, graph) {
  const racks = [];
  for (const object of document.objects || []) {
    if (!Object.prototype.hasOwnProperty.call(object, 'ammoRackBlueprintVuid')) continue;
    const entry = graph.getBlueprint(object.ammoRackBlueprintVuid);
    const rack = dataOf(entry);
    const dimensionsMm = {
      x: finiteNumber(rack.x),
      y: finiteNumber(rack.y),
      z: finiteNumber(rack.z)
    };
    const shell = extractShell(graph, rack.shellID);
    racks.push({
      objectVuid: asInteger(object.vuid),
      parentVuid: asInteger(object.pvuid),
      blueprintId: entry ? asInteger(entry.id) : null,
      caliberMm: finiteNumber(rack.diameter),
      shellLengthMm: finiteNumber(rack.length),
      dimensionsMm,
      shellTypeGuid: rack.shellTypeGuid || null,
      shellBlueprintId: asInteger(rack.shellID),
      shell,
      roundCapacity: orthogonalRackCapacity(
        dimensionsMm,
        finiteNumber(rack.diameter),
        finiteNumber(rack.length)
      ),
      transform: normalizeTransform(object.transform)
    });
  }
  return {
    racks,
    totalRackCount: racks.length,
    totalRoundCapacity: racks.reduce((sum, rack) => sum + rack.roundCapacity, 0),
    capacityMethod: 'maximum orthogonal cylinder packing across the three rack axes'
  };
}

function extractAppearance(document, graph) {
  const paintJobs = componentEntries(document, 'paintJob').map((entry) => {
    const paint = dataOf(entry);
    return {
      blueprintId: asInteger(entry.id),
      name: paint.name || null,
      colourMapUrl: paint.colourMapUrl || null,
      scale: finiteNumber(paint.scale),
      roughness: finiteNumber(paint.roughness),
      metallic: finiteNumber(paint.metallic),
      tint: [finiteNumber(paint.r), finiteNumber(paint.g), finiteNumber(paint.b)],
      saturation: finiteNumber(paint.saturation),
      condition: finiteNumber(paint.condition),
      grime: finiteNumber(paint.grime)
    };
  });
  const decals = [];
  for (const object of document.objects || []) {
    if (!Object.prototype.hasOwnProperty.call(object, 'decalBlueprintVuid')) continue;
    const decalEntry = graph.getBlueprint(object.decalBlueprintVuid);
    const projectionEntry = graph.getBlueprint(object.decalProjectionBlueprintVuid);
    const decal = dataOf(decalEntry);
    const projection = dataOf(projectionEntry);
    decals.push({
      objectVuid: asInteger(object.vuid),
      parentVuid: asInteger(object.pvuid),
      blueprintId: decalEntry ? asInteger(decalEntry.id) : null,
      projectionBlueprintId: projectionEntry ? asInteger(projectionEntry.id) : null,
      imageUrl: decal.imageURL || null,
      dimensionsMm: {
        x: finiteNumber(projection.x),
        y: finiteNumber(projection.y),
        z: finiteNumber(projection.z)
      },
      flags: asInteger(projection.flags),
      transform: normalizeTransform(object.transform)
    });
  }
  return { paintJobs, decals };
}

function blueprintDataById(document, id) {
  const entry = (document.blueprints || []).find((candidate) =>
    asInteger(candidate && candidate.id) === asInteger(id)
  );
  return dataOf(entry);
}

const VVSS_WHEEL_MOUNT_GUIDS = new Set([
  'c9314baa-f287-4752-aca5-fa2b78ce4f02'
]);

const HVSS_WHEEL_MOUNT_GUIDS = new Set([
  'b84298aa-f287-4752-aca5-fa2b78ce4f02'
]);

const TORSION_BAR_WHEEL_MOUNT_GUIDS = new Set([
  '6b0a1425-3943-491b-ad87-f56d8b811e19'
]);

const LSS_WHEEL_MOUNT_GUIDS = new Set([
  // Verified from 43M ZrÃƒÂ­nyi II: this mount is a leaf-spring suspension unit,
  // not a generic paired wheel mount. It needs LSS-specific array expansion.
  'a5d242f0-ab76-4f51-b8c0-5ffd795c9130'
]);

const WHEEL_MOUNT_ASSEMBLY_LENGTH_M = new Map([
  ['b84298aa-f287-4752-aca5-fa2b78ce4f02', 1.3243],
  ['c9314baa-f287-4752-aca5-fa2b78ce4f02', 1],
  ['a5d242f0-ab76-4f51-b8c0-5ffd795c9130', 1.18]
]);

function wheelMountSuspensionKind(mount) {
  const mountId = String(mount && mount.mountID || '').toLowerCase();
  if (mountId === '74fb4df5-590c-41e2-a26c-97ad6ffce845') return 'christie';
  if (VVSS_WHEEL_MOUNT_GUIDS.has(mountId)) return 'vvss';
  if (HVSS_WHEEL_MOUNT_GUIDS.has(mountId)) return 'hvss';
  if (TORSION_BAR_WHEEL_MOUNT_GUIDS.has(mountId)) return 'torsion_bar';
  if (LSS_WHEEL_MOUNT_GUIDS.has(mountId)) return 'lss';
  return 'generic';
}

function wheelMountAssemblyLengthM(mount) {
  const mountId = String(mount && mount.mountID || '').toLowerCase();
  return WHEEL_MOUNT_ASSEMBLY_LENGTH_M.has(mountId)
    ? WHEEL_MOUNT_ASSEMBLY_LENGTH_M.get(mountId)
    : null;
}

function runningGearWheel(document, object, kind) {
  if (!object) return null;
  const wheelBlueprintId = object.wheelBlueprintVuid !== undefined
    ? object.wheelBlueprintVuid
    : object.sharedWheelBlueprintVuid;
  const wheel = blueprintDataById(document, wheelBlueprintId);
  const array = object.wheelMountArrayBlueprintVuid === undefined
    ? null
    : blueprintDataById(document, object.wheelMountArrayBlueprintVuid);
  const mountBlueprintId = object.wheelMountBlueprintVuid !== undefined
    ? object.wheelMountBlueprintVuid
    : object.sharedWheelMountBlueprintVuid;
  const mount = blueprintDataById(document, mountBlueprintId);
  const diameterM = finiteNumber(wheel.diameter);
  const widthM = finiteNumber(wheel.width);
  if (diameterM === null || widthM === null) return null;
  return {
    kind,
    objectVuid: asInteger(object.vuid),
    wheelBlueprintId: asInteger(wheelBlueprintId),
    arrayBlueprintId: object.wheelMountArrayBlueprintVuid === undefined
      ? null
      : asInteger(object.wheelMountArrayBlueprintVuid),
    mountBlueprintId: asInteger(mountBlueprintId),
    mountPartGuid: mount.mountID || null,
    suspensionKind: wheelMountSuspensionKind(mount),
    mountScale: finiteNumber(mount.scale),
    mountAssemblyLengthM: wheelMountAssemblyLengthM(mount),
    mountOffsetM: [mmToM(mount.x), mmToM(mount.y), mmToM(mount.z)],
    mountRearFacing: Boolean(mount.rearFacing),
    partGuid: wheel.wheelID || null,
    diameterM,
    widthM,
    spacingOnAxleM: finiteNumber(wheel.spacingOnAxle),
    wheelOffsetM: finiteNumber(wheel.xOffset),
    perAxle: finiteNumber(wheel.perAxle),
    transform: normalizeTransform(object.transform),
    array: array ? {
      spacingMode: finiteNumber(array.spacingMode),
      count: finiteNumber(array.count),
      syncLengthEnabled: Boolean(array.syncLengthEnabled),
      perGroup: finiteNumber(array.perGroup),
      interleaveOverlapFraction: finiteNumber(array.interleaveOverlapFraction),
      groupingOffset: finiteNumber(array.groupingOffset),
      spacingM: mmToM(array.spacing),
      groupSpacingM: mmToM(array.groupSpacing),
      lengthM: mmToM(array.length),
      xOriginM: mmToM(array.xOrigin),
      xOffsetM: mmToM(array.xOffset),
      yOffsetM: mmToM(array.yOffset),
      zOffsetM: mmToM(array.zOffset),
      angleDeg: finiteNumber(array.angle)
    } : null
  };
}

function extractRunningGear(document) {
  const objects = document.objects || [];
  const trackObjects = objects.filter((object) =>
    object && object.trackInstanceInfo && object.transform
  );
  const trackSides = trackObjects.map((object) => ({
    objectVuid: asInteger(object.vuid),
    leftSide: Boolean(object.trackInstanceInfo.leftSide),
    transform: normalizeTransform(object.transform)
  }));
  const referenceTrack = trackObjects.find((object) => {
    const info = object.trackInstanceInfo;
    return objects.some((candidate) => asInteger(candidate && candidate.wheelMount) === asInteger(info.sprocketMountVuid));
  }) || trackObjects[0] || null;
  if (!referenceTrack) {
    return { trackSides, sprockets: [], idlers: [], rollers: [], roadwheels: [] };
  }
  const info = referenceTrack.trackInstanceInfo;
  const findWheel = (field, value) => objects.find((object) =>
    asInteger(object && object[field]) === asInteger(value)
  ) || null;
  const sprocket = runningGearWheel(document, findWheel('wheelMount', info.sprocketMountVuid), 'sprocket');
  const idler = runningGearWheel(document, findWheel('wheelMount', info.idlerMountVuid), 'idler');
  const rollers = runningGearWheel(document, findWheel('wheelMountArray', info.rollerArrayVuid), 'roller');
  const roadwheels = runningGearWheel(document, findWheel('wheelMountArray', info.roadwheelArrayVuid), 'roadwheel');
  return {
    referenceTrackObjectVuid: asInteger(referenceTrack.vuid),
    trackSides,
    sprockets: sprocket ? [sprocket] : [],
    idlers: idler ? [idler] : [],
    rollers: rollers ? [rollers] : [],
    roadwheels: roadwheels ? [roadwheels] : []
  };
}

function extractMobility(document) {
  const engine = dataOf(firstComponent(document, 'engine'));
  const transmission = dataOf(firstComponent(document, 'transmission'));
  const transmissionInstanceCount = Math.max(1, (document.objects || [])
    .filter((object) => Object.prototype.hasOwnProperty.call(object, 'transmission'))
    .length);
  const suspension = dataOf(firstComponent(document, 'suspension'));
  const coil = dataOf(firstComponent(document, 'coilSpring'));
  const torsionBar = dataOf(firstComponent(document, 'torsionBar'));
  const fuelTankBlueprints = new Map(componentEntries(document, 'fuelTank').map((entry) => [
    asInteger(entry.id),
    dataOf(entry)
  ]));
  const fuelTanks = (document.objects || [])
    .filter((object) => Object.prototype.hasOwnProperty.call(object, 'fuelTank'))
    .map((object) => {
      const blueprintId = asInteger(object.fuelTankBlueprintVuid);
      const tank = fuelTankBlueprints.get(blueprintId) || {};
      return {
        objectVuid: asInteger(object.vuid),
        blueprintId,
        partGuid: object.guid || null,
        transformScale: normalizeTransform(object.transform).scale,
        blueprintScale: [mmToM(tank.x), mmToM(tank.y), mmToM(tank.z)],
        shape: null
      };
    });
  const runningGear = extractRunningGear(document);
  // Sprocket wheelMount.forceRollers is set on HVSS, VVSS and leaf bogies.
  const forcedRollers = ['hvss','vvss','lss'].includes(runningGear.roadwheels[0]?.suspensionKind)
    && runningGear.rollers.some(w=>w.array?.count>0);
  const tracks = componentEntries(document, 'track').map((entry) => {
    const track = dataOf(entry);
    return {
      blueprintId: asInteger(entry.id),
      separationM: mmToM(track.separation),
      contactLengthM: mmToM(track.length),
      finalDriveRatio: finiteNumber(track.finalDriveRatio),
      brake: finiteNumber(track.brake),
      frontalTransmission: Boolean(track.frontalTransmission),
      rollersEnabled: Boolean(track.rollersEnabled || forcedRollers)
    };
  });
  const trackBelts = componentEntries(document, 'trackBelt').map((entry) => {
    const belt = dataOf(entry);
    return {
      blueprintId: asInteger(entry.id),
      segmentPartGuid: belt.segmentID || null,
      widthM: mmToM(belt.x),
      heightM: mmToM(belt.y),
      depthM: mmToM(belt.z),
      pitchM: mmToM(belt.pitch),
      tension: finiteNumber(belt.tension)
    };
  });

  return {
    engine: Object.keys(engine).length ? {
      cylinders: finiteNumber(engine.cylinders),
      cylinderDisplacementRaw: finiteNumber(engine.cylinderDisplacement),
      idleRpm: finiteNumber(engine.idleRPM),
      targetMinRpm: finiteNumber(engine.targetMinRPM),
      targetMaxRpm: finiteNumber(engine.targetMaxRPM),
      torqueCoefficient: finiteNumber(engine.torqueCoeff),
      technology: finiteNumber(engine.tech)
    } : null,
    transmission: Object.keys(transmission).length ? {
      type: transmission.meshType || null,
      instanceCount: transmissionInstanceCount,
      finalDriveRatio: finiteNumber(transmission.finalDriveRatio),
      forwardRatios: numberArray(transmission.d),
      reverseRatios: numberArray(transmission.r),
      maxInputTorque: finiteNumber(transmission.maxInputTorque)
    } : null,
    fuelTanks,
    tracks,
    trackBelts,
    suspension: Object.keys(suspension).length ? {
      sourceVersion: suspension.v || null,
      targetAngleDeg: finiteNumber(suspension.targetAngle),
      upTravelLimitRaw: finiteNumber(suspension.upTravelLimit),
      damperRaw: finiteNumber(suspension.damper),
      armLengthRaw: finiteNumber(suspension.armLength),
      coil: Object.keys(coil).length ? {
        lengthM: mmToM(coil.springLength), diameterM: mmToM(coil.springDiameter),
        angleDeg: finiteNumber(coil.springAngle), offsetRaw: finiteNumber(coil.springOffset),
        endMultiplier: finiteNumber(coil.endSpringLengthMultiplier)
      } : null,
      torsionBarLengthM: mmToM(torsionBar.torsionBarLength),
      torsionBarDiameterM: mmToM(torsionBar.torsionBarDiameter)
    } : null,
    runningGear
  };
}

function calculateConfidence(ir) {
  const structuresWithGeometry = ir.structures.filter((item) => item.geometry.faceCount > 0).length;
  const geometry = ir.structures.length
    ? (structuresWithGeometry / ir.structures.length) * 0.9
    : 0;
  const gameplaySignals = [
    ir.physical.massKg !== null,
    ir.weapons.length > 0,
    ir.crew.occupiedSeatCount > 0,
    ir.mobility.engine !== null,
    ir.mobility.transmission !== null
  ];
  const gameplay = (gameplaySignals.filter(Boolean).length / gameplaySignals.length) * 0.85;
  const summary = summarizeDiagnostics(ir.diagnostics);
  const penalty = Math.min(0.4, summary.error * 0.2 + summary.warning * 0.025);
  return {
    overall: Math.max(0, Math.min(1, (geometry + gameplay) / 2 - penalty)),
    geometry,
    gameplay
  };
}

function convertV2(document, sourcePath) {
  const graph = new BlueprintGraph(document);
  const header = document.header || {};
  const diagnostics = validateSourceDocument(document);
  const ir = createVehicleIR({
    path: path.resolve(sourcePath),
    formatVersion: document.v || null,
    blueprintVersion: header.v || null,
    gameVersion: header.gameVersion || null
  });

  ir.identity = {
    name: header.name || path.basename(sourcePath, path.extname(sourcePath)),
    description: header.desc || '',
    creationDate: header.creationDate || null
  };
  const chassis = dataOf(firstComponent(document, 'chassis'));
  ir.physical.massKg = finiteNumber(header.mass);
  ir.physical.dimensionsM = {
    length: mmToM(chassis.length),
    width: mmToM(chassis.width),
    height: null,
    groundClearance: mmToM(chassis.groundClearance)
  };
  ir.scene = extractScene(document);
  ir.structures = extractStructures(document, graph, diagnostics);
  ir.weapons = extractWeapons(document, graph, diagnostics);
  ir.crew = extractCrew(document, graph, diagnostics, ir.scene);
  ir.ammunition = extractAmmunition(document, graph);
  ir.appearance = extractAppearance(document, graph);
  ir.mobility = extractMobility(document);
  ir.economy.sprocketCost = finiteNumber(header.cost);
  ir.statistics = {
    blueprintCount: (document.blueprints || []).length,
    objectCount: (document.objects || []).length,
    meshCount: (document.meshes || []).length
  };
  ir.provenance = {
    'identity.name': { kind: 'source', path: 'header.name' },
    'identity.description': { kind: 'source', path: 'header.desc' },
    'physical.massKg': { kind: 'source', path: 'header.mass' },
    'physical.dimensionsM.length': { kind: 'source-converted', path: 'chassis.length', conversion: 'mm_to_m' },
    'physical.dimensionsM.width': { kind: 'source-converted', path: 'chassis.width', conversion: 'mm_to_m' },
    'physical.dimensionsM.groundClearance': { kind: 'source-converted', path: 'chassis.groundClearance', conversion: 'mm_to_m' },
    classification: { kind: 'derived', method: 'mass_mount_and_caliber_heuristic_v1' },
    confidence: { kind: 'derived', method: 'source_completeness_v1' }
  };
  ir.diagnostics = diagnostics;

  if (ir.economy.sprocketCost !== null) {
    ir.diagnostics.push(info(
      'PRODUCTION_COMPLEXITY_UNCALIBRATED',
      'Le coÃƒÂ»t Sprocket est conservÃƒÂ©, mais la complexitÃƒÂ© de production attend une calibration.'
    ));
  }
  if (ir.structures.some((structure) => structure.role === 'hull_attachment')) {
    ir.diagnostics.push(info(
      'SPROCKET_ATTACHMENTS_REQUIRE_MAPPING',
      'Les structures auxiliaires sont conservÃƒÂ©es mais demanderont un mapping sÃƒÂ©mantique ÃƒÂ  lÃ¢â‚¬â„¢export 3D.'
    ));
  }

  ir.classification = classifyVehicle(ir);
  ir.confidence = calculateConfidence(ir);
  return ir;
}

module.exports = { convertV2, orthogonalRackCapacity };
