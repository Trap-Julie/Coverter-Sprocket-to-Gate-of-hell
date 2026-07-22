'use strict';

const { calculateBounds } = require('../sprocket/geometry');
const { applyWorldTransform } = require('./coordinate-system');
const { sprocketToGem } = require('./gem-mesh');
const { lssAxleLongitudinalExtentsM } = require('./lss-part-layout');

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
  const length = Math.hypot(...vector);
  return length > 1e-9 ? vector.map((value) => value / length) : null;
}

function mean(points) {
  const sum = points.reduce((result, point) => [
    result[0] + point[0],
    result[1] + point[1],
    result[2] + point[2]
  ], [0, 0, 0]);
  return sum.map((value) => value / points.length);
}

function faceNormal(points) {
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

function planarUv(point, normal) {
  const absolute = normal.map(Math.abs);
  const axis = absolute.indexOf(Math.max(...absolute));
  const scale = 1 / 20;
  if (axis === 0) return [point[1] * scale, point[2] * scale];
  if (axis === 1) return [point[0] * scale, point[2] * scale];
  return [point[0] * scale, point[1] * scale];
}

function appendFace(mesh, sourcePoints, solidCenter) {
  let points = sourcePoints;
  let normal = faceNormal(points);
  if (!normal) return 0;
  if (dot(normal, subtract(mean(points), solidCenter)) < 0) {
    points = [...points].reverse();
    normal = faceNormal(points);
  }
  const offset = mesh.vertices.length;
  for (const position of points) {
    mesh.vertices.push({ position: [...position], normal, uv: planarUv(position, normal) });
  }
  for (let index = 1; index + 1 < points.length; index += 1) {
    mesh.indices.push(offset + index + 1, offset + index, offset);
  }
  return points.length - 2;
}

function appendSolid(mesh, faces) {
  const center = mean(faces.flat());
  return faces.reduce((count, face) => count + appendFace(mesh, face, center), 0);
}

function appendTrackRun(mesh, sourceToGem, centerX, width, start, end, thickness) {
  const dy = end[0] - start[0];
  const dz = end[1] - start[1];
  const length = Math.hypot(dy, dz);
  if (length < 1e-9) return 0;
  const offsetY = (-dz / length) * (thickness / 2);
  const offsetZ = (dy / length) * (thickness / 2);
  const x0 = centerX - width / 2;
  const x1 = centerX + width / 2;
  const corners = [
    [x0, start[0] + offsetY, start[1] + offsetZ],
    [x1, start[0] + offsetY, start[1] + offsetZ],
    [x0, start[0] - offsetY, start[1] - offsetZ],
    [x1, start[0] - offsetY, start[1] - offsetZ],
    [x0, end[0] + offsetY, end[1] + offsetZ],
    [x1, end[0] + offsetY, end[1] + offsetZ],
    [x0, end[0] - offsetY, end[1] - offsetZ],
    [x1, end[0] - offsetY, end[1] - offsetZ]
  ].map(sourceToGem);
  return appendSolid(mesh, [
    [corners[0], corners[4], corners[5], corners[1]],
    [corners[2], corners[3], corners[7], corners[6]],
    [corners[0], corners[2], corners[6], corners[4]],
    [corners[1], corners[5], corners[7], corners[3]],
    [corners[0], corners[1], corners[3], corners[2]],
    [corners[4], corners[6], corners[7], corners[5]]
  ]);
}

function appendWidthCylinder(mesh, sourceToGem, center, radius, width, sides = 12) {
  const rings = [-width / 2, width / 2].map((axisOffset) =>
    Array.from({ length: sides }, (_, index) => {
      const angle = (index / sides) * Math.PI * 2;
      return sourceToGem([
        center[0] + axisOffset,
        center[1] + Math.cos(angle) * radius,
        center[2] + Math.sin(angle) * radius
      ]);
    })
  );
  const faces = [];
  for (let index = 0; index < sides; index += 1) {
    const next = (index + 1) % sides;
    faces.push([rings[0][index], rings[0][next], rings[1][next], rings[1][index]]);
  }
  faces.push([...rings[0]].reverse(), [...rings[1]]);
  return appendSolid(mesh, faces);
}

function appendLocalFrustum(mesh, localToGem, startZ, endZ, startRadius, endRadius, sides = 12) {
  const rings = [
    { z: startZ, radius: startRadius },
    { z: endZ, radius: endRadius }
  ].map(({ z, radius }) => Array.from({ length: sides }, (_, index) => {
    const angle = (index / sides) * Math.PI * 2;
    return localToGem([Math.cos(angle) * radius, Math.sin(angle) * radius, z]);
  }));
  const faces = [];
  for (let index = 0; index < sides; index += 1) {
    const next = (index + 1) % sides;
    faces.push([rings[0][index], rings[0][next], rings[1][next], rings[1][index]]);
  }
  faces.push([...rings[0]].reverse(), [...rings[1]]);
  return appendSolid(mesh, faces);
}

const NO_MUZZLE_GUIDS = new Set([
  '34c1eda8-bcff-4879-89df-1e826cce8b51'
]);

const MUZZLE_DEVICE_PROFILES = new Map([
  ['34c1eda8-bcff-4879-89df-1e826cce8b50', { kind: 'end_cap', name: 'endCapMuzzle' }],
  ['5ad7ad81-4de0-4861-b1c2-5dddd2d98783', { kind: 'tiger_i_brake', name: 'tigerIMuzzleBrake' }],
  ['7516da67-d1bf-422f-92d8-761a21a1c632', { kind: 'bulldog_brake', name: 'bulldogMuzzleBrake' }],
  ['2f4e2928-ca82-47e4-a41f-8e6c8ebecef0', { kind: 'holey_brake', name: 'holeyMuzzleBrake' }],
  ['f8c8cca2-ea82-4d00-b697-17d97ea97628', { kind: 'seventeen_pdr_brake', name: '17pdrMuzzleBrake' }],
  ['976837fc-ebf2-4b98-bb6b-e7f1546759d8', { kind: 'isu152_brake', name: 'isu152MuzzleBrake' }],
  ['482757194dd8f39488d8f3c77c440f81', { kind: 'muzzle_brake', name: 'sprocketMuzzleBrake' }]
]);

function normalizedGuid(value) {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim().toLowerCase();
  return trimmed.length ? trimmed : null;
}

function normalizedPartName(value) {
  return String(value || '').toLowerCase().replace(/[^a-z0-9]+/g, '');
}

function muzzleProfileFromPartName(name) {
  const normalized = normalizedPartName(name);
  if (!normalized) return null;
  if (normalized === 'nomuzzle') return { disabled: true };
  if (normalized.includes('endcap') || normalized.includes('counterweight')) {
    return { kind: 'end_cap', name };
  }
  if (normalized.includes('tiger')) {
    return { kind: 'tiger_i_brake', name };
  }
  if (normalized.includes('bulldog')) {
    return { kind: 'bulldog_brake', name };
  }
  if (normalized.includes('holey') || normalized.includes('perforated')) {
    return { kind: 'holey_brake', name };
  }
  if (normalized.includes('17pdr') || normalized.includes('seventeenpdr')) {
    return { kind: 'seventeen_pdr_brake', name };
  }
  if (normalized.includes('isu152')) {
    return { kind: 'isu152_brake', name };
  }
  if (normalized.includes('brake')) {
    return { kind: 'muzzle_brake', name };
  }
  return null;
}

function sprocketMuzzleDescriptor(weapon) {
  const guid = normalizedGuid(weapon && weapon.muzzleGuid);
  const massKg = Number(weapon && weapon.muzzleMassKg);
  const part = weapon && weapon.muzzlePart || null;
  const partName = part && part.name || weapon && weapon.muzzlePartName || null;
  if (!guid && !(Number.isFinite(massKg) && massKg > 0)) return null;
  if (guid && NO_MUZZLE_GUIDS.has(guid)) return null;
  const nameProfile = muzzleProfileFromPartName(partName);
  if (nameProfile && nameProfile.disabled) return null;
  const profile = guid && MUZZLE_DEVICE_PROFILES.get(guid) ||
    nameProfile ||
    { kind: 'muzzle_brake', name: 'unknownSprocketMuzzle' };
  return {
    guid,
    massKg: Number.isFinite(massKg) ? massKg : null,
    partName,
    partTags: part && Array.isArray(part.tags) ? [...part.tags] : [],
    partHasModel: part ? Boolean(part.hasModel) : null,
    ...profile
  };
}

function appendMuzzleProfile(mesh, localToGem, z, caliberRadius, barrelRadius, profile, sides) {
  const kind = profile && profile.kind;
  const caliber = caliberRadius * 2;
  let triangles = 0;
  if (kind === 'end_cap') {
    const length = Math.max(caliber * 0.55, 0.028);
    const sleeveRadius = Math.max(barrelRadius * 1.08, caliberRadius * 1.35);
    const lipRadius = Math.max(barrelRadius * 1.16, caliberRadius * 1.55);
    triangles += appendLocalFrustum(mesh, localToGem, z - length, z - length * 0.18, sleeveRadius, lipRadius, sides);
    triangles += appendLocalFrustum(mesh, localToGem, z - length * 0.18, z, lipRadius, sleeveRadius, sides);
    return triangles;
  }

  if (
    kind === 'tiger_i_brake' ||
    kind === 'bulldog_brake' ||
    kind === 'holey_brake' ||
    kind === 'seventeen_pdr_brake' ||
    kind === 'isu152_brake'
  ) {
    const lengthFactor = kind === 'bulldog_brake' ? 1.7
      : kind === 'holey_brake' ? 1.9
      : kind === 'seventeen_pdr_brake' ? 1.45
      : kind === 'isu152_brake' ? 1.15
      : 1.55;
    const length = Math.max(caliber * lengthFactor, 0.07);
    const neckRadius = Math.max(barrelRadius * 1.03, caliberRadius * 1.28);
    const bodyScale = kind === 'isu152_brake' ? 1.55
      : kind === 'seventeen_pdr_brake' ? 1.34
      : kind === 'holey_brake' ? 1.38
      : 1.28;
    const bodyRadius = Math.max(barrelRadius * bodyScale, caliberRadius * 1.95);
    const lipRadius = Math.max(bodyRadius * (kind === 'isu152_brake' ? 1.2 : 1.12), caliberRadius * 2.2);
    triangles += appendLocalFrustum(mesh, localToGem, z - length, z - length * 0.76, neckRadius, bodyRadius, sides);
    triangles += appendLocalFrustum(mesh, localToGem, z - length * 0.76, z - length * 0.22, bodyRadius, bodyRadius, sides);
    triangles += appendLocalFrustum(mesh, localToGem, z - length * 0.22, z, lipRadius, bodyRadius, sides);
    return triangles;
  }

  const length = Math.max(caliber * 1.25, 0.055);
  const sleeveRadius = Math.max(barrelRadius * 1.16, caliberRadius * 1.75);
  const lipRadius = Math.max(barrelRadius * 1.3, caliberRadius * 2.05);
  triangles += appendLocalFrustum(mesh, localToGem, z - length, z - length * 0.28, sleeveRadius, lipRadius, sides);
  triangles += appendLocalFrustum(mesh, localToGem, z - length * 0.28, z, lipRadius, sleeveRadius, sides);
  return triangles;
}

function appendSprocketMuzzleDevice(mesh, localToGem, muzzleZ, caliberRadiusM, barrelRadiusM, descriptor, sides = 16) {
  const values = [muzzleZ, caliberRadiusM, barrelRadiusM].map(Number);
  if (!descriptor || !values.every((value) => Number.isFinite(value) && value > 0)) return 0;
  const [z, caliberRadius, barrelRadius] = values;
  return appendMuzzleProfile(mesh, localToGem, z, caliberRadius, barrelRadius, descriptor, sides);
}

function uniformRoadwheelGroupPositions(entry, count, start, end) {
  const array = entry && entry.array || {};
  const spacingMode = Number(array.spacingMode);
  const perGroup = Math.max(1, Math.round(Number(array.perGroup) || 1));
  if (
    entry.kind !== 'roadwheel' ||
    entry.suspensionKind !== 'vvss' ||
    spacingMode !== 0 ||
    perGroup <= 1 ||
    count <= 1
  ) return null;

  const diameterM = Math.max(0, Number(entry.diameterM) || 0);
  const spacingM = Math.max(0, Number(array.spacingM) || 0);
  if (!Number.isFinite(diameterM) || diameterM <= 0 || !Number.isFinite(spacingM)) return null;

  // VVSS-specific mapping: Sprocket's "Uniform" wheel-array spacing is the
  // visible gap; centre-to-centre pitch is wheel diameter plus that gap.
  // The array transform/Forward value is the
  // leading start of the sequence, not the centre of the whole generated
  // block. The old converter spread group centres over the full length
  // envelope, so the spacing looked right only after losing the Forward
  // placement.
  const axleStepM = diameterM + spacingM;
  const groupStepM = perGroup * axleStepM;
  if (!Number.isFinite(groupStepM) || groupStepM <= 0) return null;

  const direction = Math.sign(end - start) || 1;
  const firstWheelCenter = start + direction * (diameterM / 2);
  const firstGroupCenter = firstWheelCenter + direction * ((perGroup - 1) * axleStepM / 2);
  return Array.from({ length: count }, (_unused, group) =>
    firstGroupCenter + direction * group * groupStepM
  );
}

function centeredHvssRoadwheelGroupPositions(entry, count, start, end) {
  const array = entry && entry.array || {};
  const spacingMode = Number(array.spacingMode);
  const perGroup = Math.max(1, Math.round(Number(array.perGroup) || 1));
  if (
    entry.kind !== 'roadwheel' ||
    entry.suspensionKind !== 'hvss' ||
    spacingMode !== 0 ||
    perGroup <= 1 ||
    count <= 1
  ) return null;

  const diameterM = Math.max(0, Number(entry.diameterM) || 0);
  const spacingM = Math.max(0, Number(array.spacingM) || 0);
  if (!Number.isFinite(diameterM) || diameterM <= 0 || !Number.isFinite(spacingM)) return null;

  // HVSS bogies are compact assemblies. Distributing their group centres over
  // the full Sprocket track length pushes the first/last wheels into the
  // sprocket/idler and changes the track contour. Build the visible bogie
  // block from Sprocket's wheel spacing plus group spacing, then centre that
  // block inside the authored array span.
  const axleStepM = diameterM + spacingM;
  const groupSpacingM = Math.max(0, Number(array.groupSpacingM) || 0);
  const groupStepM = perGroup * axleStepM + groupSpacingM;
  if (!Number.isFinite(groupStepM) || groupStepM <= 0) return null;

  const direction = Math.sign(end - start) || 1;
  const center = (start + end) / 2;
  const firstGroupCenter = center - direction * ((count - 1) * groupStepM / 2);
  return Array.from({ length: count }, (_unused, group) =>
    firstGroupCenter + direction * group * groupStepM
  );
}

function authoredArrayEnd(entry, fallbackEnd) {
  const array = entry && entry.array || {};
  const origin = Number(array.xOriginM);
  const offset = Number(array.xOffsetM);
  const length = Number(array.lengthM);
  if (![origin, offset, length].every(Number.isFinite) || length <= 0) return fallbackEnd;
  return origin + offset + length;
}

function finitePositive(value) {
  const numeric = Number(value);
  return Number.isFinite(numeric) && numeric > 0 ? numeric : null;
}

function wheelArrayElementStepM(entry) {
  const array = entry && entry.array || {};
  const spacingM = Math.max(0, Number(array.spacingM) || 0);
  const diameterM = Math.max(0, Number(entry && entry.diameterM) || 0);
  const mountScale = Math.max(0, Number(entry && entry.mountScale) || 0);
  const mountAssemblyLengthM = Math.max(0, Number(entry && entry.mountAssemblyLengthM) || 0);
  const suspensionKind = String(entry && entry.suspensionKind || '').toLowerCase();
  if (entry && entry.kind === 'roller') return finitePositive(spacingM) || finitePositive(diameterM);
  if (suspensionKind === 'torsion_bar') return finitePositive(spacingM);
  if (suspensionKind === 'lss') {
    const lssExtents = lssAxleLongitudinalExtentsM({
      mountScale,
      mountRearFacing: Boolean(entry && entry.mountRearFacing)
    });
    const exactSpanM = lssExtents && finitePositive(lssExtents.spanM);
    const fallbackSpanM = mountScale > 0 && mountAssemblyLengthM > 0
      ? mountAssemblyLengthM * mountScale
      : null;
    const spanM = exactSpanM || finitePositive(fallbackSpanM);
    return spanM ? spanM + spacingM : null;
  }
  if (suspensionKind === 'vvss') return diameterM > 0 ? diameterM + spacingM : null;
  if (mountScale > 0 && mountAssemblyLengthM > 0) return mountAssemblyLengthM * mountScale;
  if (diameterM > 0) return diameterM + spacingM;
  return finitePositive(spacingM);
}

function groupedArrayPositions(entry, count, start, end, elementStepM = null, options = {}) {
  const array = entry && entry.array || {};
  const spacingMode = Number(array.spacingMode);
  const perGroup = Math.max(1, Math.round(Number(array.perGroup) || 1));
  const stepM = finitePositive(elementStepM) || wheelArrayElementStepM(entry);
  if (
    spacingMode !== 2 ||
    count <= 1 ||
    perGroup <= 0 ||
    !Number.isFinite(start) ||
    !Number.isFinite(end) ||
    !stepM
  ) return null;

  const direction = Math.sign(end - start) || 1;
  const arrayCenter = (start + end) / 2;
  const groupSpacingM = Math.max(0, Number(array.groupSpacingM) || 0);
  const groupStepMultiplier = Number.isFinite(Number(options.groupStepMultiplier))
    ? Math.max(1, Number(options.groupStepMultiplier))
    : perGroup;
  const groupStepM = groupStepMultiplier * stepM + groupSpacingM;
  if (!Number.isFinite(groupStepM) || groupStepM <= 0) return null;
  const groupingOffset = Number(array.groupingOffset);
  const offsetM = Number.isFinite(groupingOffset) ? groupingOffset * stepM : 0;
  const firstGroupCenter = arrayCenter + direction * offsetM -
    direction * ((count - 1) * groupStepM / 2);
  return Array.from({ length: count }, (_unused, group) =>
    firstGroupCenter + direction * group * groupStepM
  );
}

function interleavedArrayPositions(entry, count, start, end) {
  const array = entry && entry.array || {};
  const spacingMode = Number(array.spacingMode);
  if (
    spacingMode !== 1 ||
    count <= 1 ||
    !Number.isFinite(start) ||
    !Number.isFinite(end)
  ) return null;
  // In Sprocket's Interleaved mode the longitudinal stations still fill the
  // authored active span; the interleave value is consumed by the lateral layer
  // split later in automaticWheelInstances().
  const groupStep = (end - start) / (count - 1);
  return Array.from({ length: count }, (_unused, group) => start + group * groupStep);
}

function uniformRollerArrayPositions(entry, count, start, end) {
  const array = entry && entry.array || {};
  const spacingMode = Number(array.spacingMode);
  const perGroup = Math.max(1, Math.round(Number(array.perGroup) || 1));
  if (
    entry.kind !== 'roller' ||
    spacingMode !== 0 ||
    perGroup !== 1 ||
    count <= 1 ||
    !Number.isFinite(start) ||
    !Number.isFinite(end)
  ) return null;
  const spacingM = Math.max(0, Number(array.spacingM) || 0);
  if (!Number.isFinite(spacingM) || spacingM <= 0) return null;

  // Return rollers in Sprocket Uniform mode are authored from the first roller
  // station plus the explicit spacing. Treating the array length endpoint as
  // the second station stretches short roller arrays to the sprocket/idler
  // extremes and can put valid vehicles outside their track envelope.
  const direction = 1;
  return Array.from({ length: count }, (_unused, group) =>
    start + direction * group * spacingM
  );
}

function isCompactPairedRoadwheelMount(entry) {
  const array = entry && entry.array || {};
  const spacingMode = Number(array.spacingMode);
  const perGroup = Math.max(1, Math.round(Number(array.perGroup) || 1));
  const diameterM = Math.max(0, Number(entry && entry.diameterM) || 0);
  const spacingM = Math.max(0, Number(array.spacingM) || 0);
  const mountScale = Math.max(0, Number(entry && entry.mountScale) || 0);
  const mountAssemblyLengthM = Math.max(0, Number(entry && entry.mountAssemblyLengthM) || 0);
  const wheelAxleStepM = diameterM + spacingM;
  const mountVisualStepM = mountAssemblyLengthM * mountScale;
  return Boolean(entry) &&
    entry.kind === 'roadwheel' &&
    String(entry.suspensionKind || '').toLowerCase() === 'generic' &&
    spacingMode === 0 &&
    perGroup > 1 &&
    Number.isFinite(wheelAxleStepM) &&
    wheelAxleStepM > 0 &&
    Number.isFinite(mountVisualStepM) &&
    mountVisualStepM > wheelAxleStepM * 1.25;
}

function compactPairedRoadwheelAxleStepM(entry) {
  if (!isCompactPairedRoadwheelMount(entry)) return null;
  const array = entry && entry.array || {};
  const spacingMode = Number(array.spacingMode);
  const perGroup = Math.max(1, Math.round(Number(array.perGroup) || 1));
  if (spacingMode !== 0 || perGroup <= 1) return null;
  const diameterM = Math.max(0, Number(entry.diameterM) || 0);
  const spacingM = Math.max(0, Number(array.spacingM) || 0);
  const axleStepM = diameterM + spacingM;
  return Number.isFinite(axleStepM) && axleStepM > 0 ? axleStepM : null;
}

function genericPairedRoadwheelGroupPositions(entry, count, start, end) {
  const array = entry && entry.array || {};
  const suspensionKind = String(entry && entry.suspensionKind || '').toLowerCase();
  const spacingMode = Number(array.spacingMode);
  const perGroup = Math.max(1, Math.round(Number(array.perGroup) || 1));
  const origin = Number(array.xOriginM);
  const length = Number(array.lengthM);
  if (
    entry.kind !== 'roadwheel' ||
    suspensionKind !== 'generic' ||
    spacingMode !== 0 ||
    perGroup <= 1 ||
    count <= 1 ||
    !Number.isFinite(origin) ||
    !Number.isFinite(length)
  ) return null;

  const mountScale = Math.max(0, Number(entry.mountScale) || 0);
  const mountAssemblyLengthM = Math.max(0, Number(entry.mountAssemblyLengthM) || 0);
  if (mountScale <= 0 || mountAssemblyLengthM <= 0) return null;
  const axleStepM = compactPairedRoadwheelAxleStepM(entry) || mountAssemblyLengthM * mountScale;
  if (!Number.isFinite(axleStepM) || axleStepM <= 0) return null;

  // Generic paired Uniform mounts are compact bogie blocks.
  // Stretching their group centres over the full authored span places the
  // first/last wheel directly at the sprocket/idler extremes and deforms the
  // track contour. Keep the Sprocket-authored bogie size, add the authored
  // group spacing, then centre the resulting block inside the array span.
  const direction = Math.sign(end - start) || 1;
  const span = Math.abs(end - start);
  const groupSpacingM = Math.max(0, Number(array.groupSpacingM) || 0);
  const groupStepM = axleStepM + groupSpacingM;
  const blockLengthM = axleStepM + Math.max(0, count - 1) * groupStepM;
  if (!Number.isFinite(blockLengthM) || blockLengthM <= 0 || blockLengthM > span + 1e-9) return null;

  const arrayCenter = (start + end) / 2;
  const firstGroupCenter = arrayCenter - direction * ((count - 1) * groupStepM / 2);
  return Array.from({ length: count }, (_unused, group) =>
    firstGroupCenter + direction * group * groupStepM
  );
}

function lssRoadwheelGroupPositions(entry, count, start, end) {
  const array = entry && entry.array || {};
  const suspensionKind = String(entry && entry.suspensionKind || '').toLowerCase();
  const spacingMode = Number(array.spacingMode);
  const perGroup = Math.max(1, Math.round(Number(array.perGroup) || 1));
  if (
    entry.kind !== 'roadwheel' ||
    suspensionKind !== 'lss' ||
    ![0, 1, 2].includes(spacingMode) ||
    count <= 1
  ) return null;

  const mountScale = Math.max(0, Number(entry.mountScale) || 0);
  const mountAssemblyLengthM = Math.max(0, Number(entry.mountAssemblyLengthM) || 0);
  const spacingM = Math.max(0, Number(array.spacingM) || 0);
  const groupSpacingM = Math.max(0, Number(array.groupSpacingM) || 0);
  const unitStepM = wheelArrayElementStepM(entry);
  if (![mountScale, mountAssemblyLengthM, unitStepM, start, end].every(Number.isFinite) ||
    mountScale <= 0 ||
    mountAssemblyLengthM <= 0 ||
    unitStepM <= 0
  ) return null;

  if (spacingMode === 2) return groupedArrayPositions(entry, count, start, end, unitStepM);
  if (spacingMode === 1) return interleavedArrayPositions(entry, count, start, end);

  // LSS is a leaf-spring suspension unit array. The exact visual span comes
  // from Sprocket's leafSpringSuspensionPart bogie+axle transform chain; the
  // blueprint spacing is then applied between those complete LSS units.  Do not
  // derive LSS unit spacing from roadwheel diameter, which collapses the
  // suspension into a flat global wheel array.
  const direction = Math.sign(end - start) || 1;
  const arrayCenter = (start + end) / 2;
  const offsets = [];
  let cursor = 0;
  for (let index = 0; index < count; index += 1) {
    if (index > 0) {
      cursor += unitStepM;
      if (perGroup > 0 && index % perGroup === 0) cursor += groupSpacingM;
    }
    offsets.push(cursor);
  }
  const blockLengthM = offsets[offsets.length - 1] || 0;
  if (!Number.isFinite(blockLengthM)) return null;
  if (Math.abs(end - start) + 1e-9 < blockLengthM) {
    // Some valid Sprocket LSS vehicles author a short wheel-array length while
    // the actual leaf-spring units still advance from the first station using
    // their real assembly spacing. Centering a block that physically cannot fit
    // in that short span flips the second unit behind the sprocket/idler
    // envelope. Keep the authored first station and advance by the real LSS
    // offsets instead of clamping the invalid result.
    return offsets.map((offset) => start + offset);
  }
  const firstUnitCenter = arrayCenter - direction * (blockLengthM / 2);
  return offsets.map((offset) => firstUnitCenter + direction * offset);
}

function torsionBarRoadwheelGroupPositions(entry, count, start, end) {
  const array = entry && entry.array || {};
  const suspensionKind = String(entry && entry.suspensionKind || '').toLowerCase();
  const spacingMode = Number(array.spacingMode);
  if (
    entry.kind !== 'roadwheel' ||
    suspensionKind !== 'torsion_bar' ||
    ![0, 1, 2].includes(spacingMode) ||
    count <= 1 ||
    !Number.isFinite(Number(array.xOriginM)) ||
    !Number.isFinite(Number(array.lengthM))
  ) return null;

  if (spacingMode === 0) {
    const perGroup = Math.max(1, Math.round(Number(array.perGroup) || 1));
    const spacingM = Math.max(0, Number(array.spacingM) || 0);
    const groupSpacingM = Math.max(0, Number(array.groupSpacingM) || 0);
    const groupStepM = perGroup * spacingM + groupSpacingM;
    if (perGroup > 1 && groupStepM > 0) {
      // Torsion-bar Uniform grouped arrays use Sprocket's authored compact
      // pattern. The transform Z is the first wheel position of that pattern;
      // stretching group centres over the full track length creates extra
      // stations beyond the sprocket/idler envelope on vehicles such as
      // 38M Toldi I. Keep the intra-group spacing and inter-group spacing
      // exactly as authored, then return suspension-unit centres for the
      // downstream perGroup expansion.
      const direction = Math.sign(end - start) || 1;
      const firstGroupCenter = start + direction * ((perGroup - 1) * spacingM / 2);
      return Array.from({ length: count }, (_unused, group) =>
        firstGroupCenter + direction * group * groupStepM
      );
    }
  }

  if (spacingMode === 2) {
    const grouped = groupedArrayPositions(entry, count, start, end, Math.max(0, Number(array.spacingM) || 0));
    if (grouped) return grouped;
  }

  // Non-VVSS torsion-bar arrays are authored directly by the Sprocket wheel
  // array. For Uniform/Interleaved, keep the active span instead of applying
  // VVSS/HVSS compact-bogie assumptions.
  const groupStep = (end - start) / (count - 1);
  return Array.from({ length: count }, (_unused, group) => start + group * groupStep);
}

function expandedArrayPositions(entry, contactLengthM) {
  if (!entry || !entry.array) return [];
  const count = Math.max(1, Math.round(Number(entry.array.count) || 1));
  const start = Number(entry.transform.positionM[2]);
  const offset = Number(entry.array.xOffsetM);
  const arrayLength = Number(entry.array.lengthM) || Number(contactLengthM);
  const legacyEnd = Number.isFinite(offset) && Number.isFinite(arrayLength)
    ? (arrayLength / 2) - offset
    : -start;
  const centeredHvssRoadwheelGroups = centeredHvssRoadwheelGroupPositions(entry, count, start, legacyEnd);
  if (centeredHvssRoadwheelGroups) return centeredHvssRoadwheelGroups;
  const uniformRoadwheelGroups = uniformRoadwheelGroupPositions(entry, count, start, legacyEnd);
  if (uniformRoadwheelGroups) return uniformRoadwheelGroups;
  const lssRoadwheelGroups = lssRoadwheelGroupPositions(entry, count, start, legacyEnd);
  if (lssRoadwheelGroups) return lssRoadwheelGroups;
  const genericPairedRoadwheelGroups = genericPairedRoadwheelGroupPositions(
    entry,
    count,
    start,
    authoredArrayEnd(entry, legacyEnd)
  );
  if (genericPairedRoadwheelGroups) return genericPairedRoadwheelGroups;
  const torsionBarRoadwheelGroups = torsionBarRoadwheelGroupPositions(entry, count, start, authoredArrayEnd(entry, legacyEnd));
  if (torsionBarRoadwheelGroups) return torsionBarRoadwheelGroups;
  const uniformRollerGroups = uniformRollerArrayPositions(entry, count, start, legacyEnd);
  if (uniformRollerGroups) return uniformRollerGroups;
  const groupedWheelArrayGroups = groupedArrayPositions(
    entry,
    count,
    start,
    legacyEnd,
    null,
    { groupStepMultiplier: String(entry.suspensionKind || '').toLowerCase() === 'torsion_bar' ? undefined : 1 }
  );
  if (groupedWheelArrayGroups) return groupedWheelArrayGroups;
  const interleavedWheelArrayGroups = interleavedArrayPositions(entry, count, start, legacyEnd);
  if (interleavedWheelArrayGroups) return interleavedWheelArrayGroups;
  const groupStep = count > 1 ? (legacyEnd - start) / (count - 1) : 0;
  const positions = [];
  for (let group = 0; group < count; group += 1) {
    positions.push(start + group * groupStep);
  }
  return positions;
}

function appendRunningGear(mesh, ir, scale) {
  const gear = ir.mobility && ir.mobility.runningGear;
  const track = ir.mobility && ir.mobility.tracks && ir.mobility.tracks[0];
  const belt = ir.mobility && ir.mobility.trackBelts && ir.mobility.trackBelts[0];
  if (!gear || !track || !belt || !gear.trackSides.length) {
    return { trackRuns: 0, wheels: 0, triangles: 0 };
  }
  const sourceToGem = (point) => sprocketToGem(point, scale);
  const beforeTriangles = mesh.indices.length / 3;
  const sideCenters = gear.trackSides.map((side) => Number(side.transform.positionM[0]));
  const referenceSide = sideCenters.find((value) => value > 0) || Math.abs(sideCenters[0]);
  const reference = {
    sprocket: gear.sprockets[0] || null,
    idler: gear.idlers[0] || null,
    roller: gear.rollers[0] || null,
    roadwheel: gear.roadwheels[0] || null
  };
  const rearZ = reference.sprocket ? Number(reference.sprocket.transform.positionM[2]) : -track.contactLengthM / 2;
  const frontZ = reference.idler ? Number(reference.idler.transform.positionM[2]) : track.contactLengthM / 2;
  const rearY = reference.sprocket ? Number(reference.sprocket.transform.positionM[1]) : 0.4;
  const frontY = reference.idler ? Number(reference.idler.transform.positionM[1]) : 0.4;
  const rearRadius = reference.sprocket ? reference.sprocket.diameterM / 2 : 0.4;
  const frontRadius = reference.idler ? reference.idler.diameterM / 2 : 0.3;
  let trackRuns = 0;
  let wheels = 0;
  for (const sideCenter of sideCenters) {
    const sideSign = sideCenter < 0 ? -1 : 1;
    const mirroredX = (entry) => sideCenter + sideSign * Math.abs(Number(entry.transform.positionM[0]) || 0);
    const runs = [
      [[rearY - rearRadius, rearZ], [frontY - frontRadius, frontZ]],
      [[rearY + rearRadius, rearZ], [frontY + frontRadius, frontZ]],
      [[rearY - rearRadius, rearZ], [rearY + rearRadius, rearZ]],
      [[frontY - frontRadius, frontZ], [frontY + frontRadius, frontZ]]
    ];
    for (const [start, end] of runs) {
      appendTrackRun(mesh, sourceToGem, sideCenter, belt.widthM, start, end, belt.heightM);
      trackRuns += 1;
    }
    for (const entry of [reference.sprocket, reference.idler]) {
      if (!entry) continue;
      appendWidthCylinder(mesh, sourceToGem, [
        mirroredX(entry),
        Number(entry.transform.positionM[1]),
        Number(entry.transform.positionM[2])
      ], entry.diameterM / 2, entry.widthM);
      wheels += 1;
    }
    for (const entry of [reference.roller, reference.roadwheel]) {
      if (!entry) continue;
      for (const z of expandedArrayPositions(entry, track.contactLengthM)) {
        appendWidthCylinder(mesh, sourceToGem, [
          sideCenter + sideSign * Math.abs(Number(entry.transform.positionM[0]) || 0),
          Number(entry.transform.positionM[1]),
          z
        ], entry.diameterM / 2, entry.widthM);
        wheels += 1;
      }
    }
  }
  return {
    trackRuns,
    wheels,
    triangles: (mesh.indices.length / 3) - beforeTriangles,
    referenceSide
  };
}

function appendCannons(mesh, ir, scale, options = {}) {
  const nodesById = new Map(ir.scene.nodes.map((node) => [node.objectVuid, node]));
  const beforeTriangles = mesh.indices.length / 3;
  let cannons = 0;
  let segments = 0;
  let muzzleDevices = 0;
  let muzzleDeviceTriangles = 0;
  const muzzles = [];
  for (const weapon of ir.weapons || []) {
    if (!Number.isInteger(weapon.objectVuid)) continue;
    const definitions = Array.isArray(weapon.barrelSegments) && weapon.barrelSegments.length
      ? weapon.barrelSegments
      : [{ lengthMm: weapon.barrelLengthMm, wallStartMm: null, wallEndMm: null }];
    const origin = applyWorldTransform([0, 0, 0], weapon.objectVuid, nodesById);
    const axes = [
      applyWorldTransform([1, 0, 0], weapon.objectVuid, nodesById),
      applyWorldTransform([0, 1, 0], weapon.objectVuid, nodesById),
      applyWorldTransform([0, 0, 1], weapon.objectVuid, nodesById)
    ].map((point, axis) => normalize(point.map((value, index) => value - origin[index])) ||
      [0, 1, 2].map((index) => index === axis ? 1 : 0));
    const localToWorldWithoutScale = (point) => origin.map((value, axis) =>
      value + axes[0][axis] * point[0] + axes[1][axis] * point[1] + axes[2][axis] * point[2]
    );
    const localToGem = (point) => sprocketToGem(
      options.ignoreHierarchyScale
        ? localToWorldWithoutScale(point)
        : applyWorldTransform(point, weapon.objectVuid, nodesById),
      scale
    );
    let startZ = 0;
    let lastRadius = null;
    let caliberRadiusM = null;
    for (const segment of definitions) {
      const lengthM = Number(segment.lengthMm) / 1000;
      if (!Number.isFinite(lengthM) || lengthM <= 0) continue;
      caliberRadiusM = Number(weapon.caliberMm) / 2000;
      const fallbackRadius = Number.isFinite(caliberRadiusM) ? caliberRadiusM * 1.35 : 0.05;
      const startWallM = Number(segment.wallStartMm) / 1000;
      const endWallM = Number(segment.wallEndMm) / 1000;
      const startRadius = Number.isFinite(startWallM) && Number.isFinite(caliberRadiusM)
        ? caliberRadiusM + startWallM
        : fallbackRadius;
      const endRadius = Number.isFinite(endWallM) && Number.isFinite(caliberRadiusM)
        ? caliberRadiusM + endWallM
        : fallbackRadius;
      appendLocalFrustum(mesh, localToGem, startZ, startZ + lengthM, startRadius, endRadius);
      startZ += lengthM;
      lastRadius = endRadius;
      segments += 1;
    }
    if (startZ > 0) {
      let muzzleDevice = options.includeMuzzleDevice === false
        ? null
        : sprocketMuzzleDescriptor(weapon);
      let addedMuzzleTriangles = 0;
      if (muzzleDevice && typeof options.muzzleMeshProvider === 'function') {
        const exact = options.muzzleMeshProvider(weapon, {
          mesh,
          localToGem,
          muzzleZ: startZ,
          caliberRadiusM,
          barrelRadiusM: lastRadius,
          descriptor: muzzleDevice
        });
        if (exact && Number(exact.triangles) > 0) {
          addedMuzzleTriangles = Number(exact.triangles);
          muzzleDevice = {
            ...muzzleDevice,
            geometrySource: 'exact_sprocket_part_mesh',
            exactMesh: exact.profile || null
          };
        } else if (exact && exact.error) {
          muzzleDevice = {
            ...muzzleDevice,
            geometrySource: 'exact_sprocket_part_mesh_failed',
            exactMeshError: exact.error
          };
        }
      }
      const allowProceduralMuzzle = options.includeMuzzleDevice !== false &&
        options.includeProceduralMuzzleDevice !== false;
      if (muzzleDevice && addedMuzzleTriangles <= 0 && allowProceduralMuzzle) {
        const addedMuzzleTriangles = appendSprocketMuzzleDevice(
          mesh,
          localToGem,
          startZ,
          caliberRadiusM,
          lastRadius,
          muzzleDevice
        );
        if (addedMuzzleTriangles > 0) {
          muzzleDevice = {
            ...muzzleDevice,
            geometrySource: 'procedural_profile_fallback'
          };
          muzzleDevices += 1;
          muzzleDeviceTriangles += addedMuzzleTriangles;
        }
      }
      if (addedMuzzleTriangles > 0) {
        muzzleDevices += 1;
        muzzleDeviceTriangles += addedMuzzleTriangles;
      }
      muzzles.push({
        objectVuid: weapon.objectVuid,
        muzzleGuid: weapon.muzzleGuid || null,
        muzzleMassKg: Number.isFinite(Number(weapon.muzzleMassKg)) ? Number(weapon.muzzleMassKg) : null,
        muzzleDevice,
        positionGem: localToGem([0, 0, startZ])
      });
    }
    cannons += 1;
  }
  return {
    cannons,
    segments,
    muzzleDevices,
    muzzleDeviceTriangles,
    triangles: (mesh.indices.length / 3) - beforeTriangles,
    muzzles
  };
}

function appendProceduralParts(mesh, ir) {
  const runningGear = appendRunningGear(mesh, ir, mesh.statistics.scale);
  const cannons = appendCannons(mesh, ir, mesh.statistics.scale);
  if (mesh.vertices.length > 65535) {
    throw new Error(`Vehicle procedural mesh has ${mesh.vertices.length} vertices; mesh splitting is required.`);
  }
  const unalignedBounds = calculateBounds(mesh.vertices.map((vertex) => vertex.position));
  const groundOffsetGem = -unalignedBounds.min[2];
  if (Math.abs(groundOffsetGem) > 1e-9) {
    for (const vertex of mesh.vertices) vertex.position[2] += groundOffsetGem;
  }
  mesh.statistics.vertexCount = mesh.vertices.length;
  mesh.statistics.triangleCount = mesh.indices.length / 3;
  mesh.statistics.bounds = calculateBounds(mesh.vertices.map((vertex) => vertex.position));
  mesh.statistics.procedural = { runningGear, cannons, groundOffsetGem };
  return mesh.statistics.procedural;
}

module.exports = {
  expandedArrayPositions,
  compactPairedRoadwheelAxleStepM,
  appendTrackRun,
  appendWidthCylinder,
  appendLocalFrustum,
  sprocketMuzzleDescriptor,
  appendSprocketMuzzleDevice,
  appendRunningGear,
  appendCannons,
  appendProceduralParts
};
