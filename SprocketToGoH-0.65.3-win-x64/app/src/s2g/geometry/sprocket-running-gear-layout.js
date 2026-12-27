'use strict';

const { LSS_PART_LAYOUT } = require('./lss-part-layout');

const SPACING_MODE_NAMES = {
  0: 'Uniform',
  1: 'IntervalInterleaved',
  2: 'Grouped'
};

function finite(value) {
  if (value === null || value === undefined || value === '') return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

function finiteOr(value, fallback) {
  const number = finite(value);
  return number === null ? fallback : number;
}

function positive(value) {
  const number = finite(value);
  return number !== null && number > 0 ? number : null;
}

function roundedAtLeast(value, minimum = 1) {
  return Math.max(minimum, Math.round(Number(value) || 0));
}

function vector3(value, fallback = [0, 0, 0]) {
  return [0, 1, 2].map((axis) => finiteOr(value && value[axis], fallback[axis]));
}

function add(left, right) {
  return [
    finiteOr(left && left[0], 0) + finiteOr(right && right[0], 0),
    finiteOr(left && left[1], 0) + finiteOr(right && right[1], 0),
    finiteOr(left && left[2], 0) + finiteOr(right && right[2], 0)
  ];
}

function scale(point, factor) {
  return vector3(point).map((value) => value * factor);
}

function rawArrayParameters(definition) {
  const array = definition && definition.array || null;
  if (!array) return null;
  return {
    spacingMode: finite(array.spacingMode),
    spacingModeName: SPACING_MODE_NAMES[Number(array.spacingMode)] || 'Unknown',
    syncLengthEnabled: array.syncLengthEnabled === true,
    count: finite(array.count),
    perGroup: finite(array.perGroup),
    groupSpacingM: finite(array.groupSpacingM),
    groupingOffset: finite(array.groupingOffset),
    interleaveOverlapFraction: finite(array.interleaveOverlapFraction),
    spacingM: finite(array.spacingM),
    lengthM: finite(array.lengthM),
    xOriginM: finite(array.xOriginM),
    xOffsetM: finite(array.xOffsetM),
    yOffsetM: finite(array.yOffsetM),
    zOffsetM: finite(array.zOffsetM),
    angleDeg: finite(array.angleDeg)
  };
}

function wheelArrayStartM(definition) {
  const transformStart = finite(definition && definition.transform && definition.transform.positionM && definition.transform.positionM[2]);
  if (transformStart !== null) return transformStart;
  const array = definition && definition.array || {};
  const origin = finite(array.xOriginM);
  const offset = finite(array.xOffsetM);
  if (origin !== null && offset !== null) return origin + offset;
  return 0;
}

function wheelArrayEndM(definition, contactLengthM = null) {
  const array = definition && definition.array || {};
  const origin = finite(array.xOriginM);
  const offset = finite(array.xOffsetM);
  const length = positive(array.lengthM) || positive(contactLengthM);
  if (origin !== null && offset !== null && length !== null) {
    return origin + length - offset;
  }
  const start = wheelArrayStartM(definition);
  if (offset !== null && length !== null) return (length / 2) - offset;
  return -start;
}

function wheelArrayForwardSign(definition, contactLengthM = null) {
  const array = definition && definition.array || {};
  const length = finite(array.lengthM) || finite(contactLengthM);
  if (length !== null && Math.abs(length) > 1e-9) return Math.sign(length);
  const start = wheelArrayStartM(definition);
  const end = wheelArrayEndM(definition, contactLengthM);
  return Math.sign(end - start) || 1;
}

function wheelArraySpan(definition, contactLengthM = null) {
  const start = wheelArrayStartM(definition);
  const end = wheelArrayEndM(definition, contactLengthM);
  return {
    startM: start,
    endM: end,
    forwardSign: wheelArrayForwardSign(definition, contactLengthM),
    activeLengthM: Math.abs(end - start)
  };
}

function wheelArrayHeightM(definition) {
  const arrayHeight = finite(definition && definition.array && definition.array.yOffsetM);
  if (arrayHeight !== null) return arrayHeight;
  return finiteOr(definition && definition.transform && definition.transform.positionM && definition.transform.positionM[1], 0);
}

function wheelArrayHeightAtM(definition, longitudinalM) {
  const baseHeight = wheelArrayHeightM(definition);
  const angleDeg = finite(definition && definition.array && definition.array.angleDeg);
  if (angleDeg === null || Math.abs(angleDeg) <= 1e-9) return baseHeight;
  const longitudinal = finite(longitudinalM);
  if (longitudinal === null) return baseHeight;
  return baseHeight + (longitudinal - wheelArrayStartM(definition)) * Math.tan(angleDeg * Math.PI / 180);
}

function wheelArrayLateralOffsetM(definition) {
  return finiteOr(definition && definition.array && definition.array.zOffsetM, 0);
}

function wheelLayerFromLateral(baseLateralM, finalLateralM, lateralOffsetM) {
  if (!Number.isFinite(Number(lateralOffsetM)) || Math.abs(Number(lateralOffsetM)) <= 1e-9) return 'single';
  return Math.abs(Number(finalLateralM)) < Math.abs(Number(baseLateralM)) ? 'inner' : 'outer';
}

function roadwheelLateralAxleStepM(definition) {
  const widthM = Math.max(0.02, finiteOr(definition && definition.widthM, 0.02));
  const spacingOnAxleM = Math.max(0, finiteOr(definition && definition.spacingOnAxleM, 0));
  return widthM + spacingOnAxleM;
}

function roadwheelLongitudinalAxleStepM(definition) {
  const compactStepM = compactPairedRoadwheelAxleStepM(definition);
  if (compactStepM) return compactStepM;
  return wheelArrayElementStepM(definition) || 0;
}

function rollerLongitudinalAxleStepM(definition) {
  return positive(definition && definition.array && definition.array.spacingM) ||
    positive(definition && definition.diameterM) ||
    0;
}

function lssAxleSlots(definition, unitCenterM) {
  const mountScale = positive(definition && definition.mountScale) || 1;
  const facingSign = definition && definition.mountRearFacing ? -1 : 1;
  const slots = [];
  for (const arm of LSS_PART_LAYOUT.arms) {
    const armLocal = scale([
      arm.localPositionM[0],
      arm.localPositionM[1],
      arm.localPositionM[2] * facingSign
    ], mountScale);
    const armFinalPositionM = [
      0,
      wheelArrayHeightAtM(definition, unitCenterM + armLocal[2]) + armLocal[1],
      unitCenterM + armLocal[2]
    ];
    for (const axle of arm.bogie.axles) {
      const bogieLocal = [
        arm.bogie.localPositionM[0],
        arm.bogie.localPositionM[1],
        arm.bogie.localPositionM[2] * facingSign
      ];
      const axleLocal = [
        axle.localPositionM[0],
        axle.localPositionM[1],
        axle.localPositionM[2] * facingSign
      ];
      const localPositionM = scale(add(bogieLocal, axleLocal), mountScale);
      const longitudinalM = unitCenterM + localPositionM[2];
      slots.push({
        axleIndex: axle.index,
        axleSlotIndex: slots.length,
        axleName: axle.name,
        parentArmIndex: arm.index,
        parentArmName: arm.name,
        parentArmForwardFacing: facingSign > 0 ? arm.forwardFacing : !arm.forwardFacing,
        bogieName: arm.bogie.name,
        armLocalPositionM: armLocal,
        armFinalPositionM,
        bogieLocalPositionM: scale(bogieLocal, mountScale),
        axleLocalPositionM: scale(axleLocal, mountScale),
        localPositionM,
        longitudinalOffsetM: localPositionM[2],
        heightOffsetM: localPositionM[1],
        finalLongitudinalM: longitudinalM,
        finalHeightM: wheelArrayHeightAtM(definition, longitudinalM) + localPositionM[1]
      });
    }
  }
  return slots.sort((left, right) => left.finalLongitudinalM - right.finalLongitudinalM);
}

function lssSlotOffsetsM(definition) {
  return lssAxleSlots(definition, 0).map((slot) => slot.longitudinalOffsetM);
}

function lssSlotOffsetExtentsM(definition) {
  const offsets = lssSlotOffsetsM(definition);
  if (!offsets.length) return null;
  return {
    minM: Math.min(...offsets),
    maxM: Math.max(...offsets),
    spanM: Math.max(...offsets) - Math.min(...offsets)
  };
}

function lssAdjacentUnitStepM(definition) {
  const spacingM = Math.max(0, finiteOr(definition && definition.array && definition.array.spacingM, 0));
  const diameterM = Math.max(0, finiteOr(definition && definition.diameterM, 0));
  const mountScale = Math.max(0, finiteOr(definition && definition.mountScale, 0));
  const mountAssemblyLengthM = Math.max(0, finiteOr(definition && definition.mountAssemblyLengthM, 0));
  const extents = lssSlotOffsetExtentsM(definition);
  const fallback = mountScale > 0 && mountAssemblyLengthM > 0 ? mountAssemblyLengthM * mountScale : null;
  const unitSpan = positive(extents && extents.spanM) || positive(fallback);
  return unitSpan ? unitSpan + diameterM + spacingM : null;
}

function wheelArrayElementStepM(definition) {
  const spacingM = Math.max(0, finiteOr(definition && definition.array && definition.array.spacingM, 0));
  const diameterM = Math.max(0, finiteOr(definition && definition.diameterM, 0));
  const mountScale = Math.max(0, finiteOr(definition && definition.mountScale, 0));
  const mountAssemblyLengthM = Math.max(0, finiteOr(definition && definition.mountAssemblyLengthM, 0));
  const suspensionKind = String(definition && definition.suspensionKind || '').toLowerCase();
  if (definition && definition.kind === 'roller') return positive(spacingM) || positive(diameterM);
  if (suspensionKind === 'torsion_bar') return positive(spacingM);
  if (suspensionKind === 'lss') return lssAdjacentUnitStepM(definition);
  if (suspensionKind === 'vvss') return diameterM > 0 ? diameterM + spacingM : null;
  if (mountScale > 0 && mountAssemblyLengthM > 0) return mountAssemblyLengthM * mountScale;
  if (diameterM > 0) return diameterM + spacingM;
  return positive(spacingM);
}

function groupedArrayPositions(definition, count, start, end, elementStepM = null, options = {}) {
  const array = definition && definition.array || {};
  if (Number(array.spacingMode) !== 2 || count <= 1) return null;
  const stepM = positive(elementStepM) || wheelArrayElementStepM(definition);
  if (!Number.isFinite(start) || !Number.isFinite(end) || !stepM) return null;
  const perGroup = roundedAtLeast(array.perGroup, 1);
  const groupSpacingM = Math.max(0, finiteOr(array.groupSpacingM, 0));
  const direction = Math.sign(end - start) || wheelArrayForwardSign(definition);
  const arrayCenter = (start + end) / 2;
  const groupStepMultiplier = Number.isFinite(Number(options.groupStepMultiplier))
    ? Math.max(1, Number(options.groupStepMultiplier))
    : perGroup;
  const groupStepM = groupStepMultiplier * stepM + groupSpacingM;
  if (!Number.isFinite(groupStepM) || groupStepM <= 0) return null;
  const groupingOffset = finite(array.groupingOffset);
  const offsetM = groupingOffset === null ? 0 : groupingOffset * stepM;
  const firstCenter = arrayCenter + direction * offsetM - direction * ((count - 1) * groupStepM / 2);
  return Array.from({ length: count }, (_unused, group) => firstCenter + direction * group * groupStepM);
}

function interleavedArrayPositions(definition, count, start, end) {
  if (Number(definition && definition.array && definition.array.spacingMode) !== 1 || count <= 1) return null;
  if (!Number.isFinite(start) || !Number.isFinite(end)) return null;
  const step = (end - start) / (count - 1);
  return Array.from({ length: count }, (_unused, index) => start + index * step);
}

function uniformRollerArrayPositions(definition, count, start, contactLengthM = null) {
  const array = definition && definition.array || {};
  if (definition.kind !== 'roller' || Number(array.spacingMode) !== 0 || count < 1) return null;
  if (array.syncLengthEnabled === true) {
    if (count === 1) return [start];
    const end = wheelArrayEndM(definition, contactLengthM);
    const step = (end - start) / (count - 1);
    return Array.from({ length: count }, (_unused, index) => start + index * step);
  }
  return uniformWheelCenters(definition, count, start, contactLengthM);
}

function uniformWheelCenters(definition, count, start, contactLengthM) {
  // Manual Sprocket arrays start at the edge of the first wheel.
  // spacing is the clear gap, measured along the inclined array.
  const array = definition.array;
  const diameter = positive(definition.diameterM) || 0;
  if (count > 1 && !Number.isFinite(array.spacingM)) return null;
  const pitch = diameter + Math.max(0, finiteOr(array.spacingM, 0));
  if (!pitch) return null;
  const angle = finiteOr(array.angleDeg, 0) * Math.PI / 180;
  const projection = wheelArrayForwardSign(definition, contactLengthM) * Math.cos(angle);
  return Array.from({length:count}, (_,i) => start + (diameter/2 + i*pitch)*projection);
}

function uniformVvssGroupPositions(definition, count, start, end) {
  const array = definition && definition.array || {};
  const perGroup = effectiveWheelArrayPerGroup(definition, 'roadwheel');
  if (
    definition.kind !== 'roadwheel' ||
    String(definition.suspensionKind || '').toLowerCase() !== 'vvss' ||
    Number(array.spacingMode) !== 0 ||
    perGroup <= 1 ||
    count <= 1
  ) return null;
  if (array.syncLengthEnabled === true) return synchronizedArrayCenters(definition, count, start, end, 'roadwheel');
  const stepM = wheelArrayElementStepM(definition);
  if (!stepM) return null;
  const direction = Math.sign(end - start) || wheelArrayForwardSign(definition);
  const firstWheelCenter = start + direction * (Math.max(0, finiteOr(definition.diameterM, 0)) / 2);
  const firstGroupCenter = firstWheelCenter + direction * ((perGroup - 1) * stepM / 2);
  const groupStepM = perGroup * stepM;
  return Array.from({ length: count }, (_unused, group) => firstGroupCenter + direction * group * groupStepM);
}

// A uniform HVSS entry is one bogie. The two hubs belong to that
// assembly, while spacing is the clear gap between consecutive bogies.
function hvssGroupPositions(definition, count, start, end) {
  const array = definition.array;
  if (definition.kind !== 'roadwheel' || definition.suspensionKind !== 'hvss' ||
      Number(array.spacingMode) !== 0) return null;
  if (array.syncLengthEnabled) return synchronizedArrayCenters(definition, count, start, end, 'roadwheel');
  const span = wheelArrayElementStepM(definition);
  if (!span) return null;
  const direction = wheelArrayForwardSign(definition);
  const pitch = span + definition.diameterM + Math.max(0, finiteOr(array.spacingM, 0));
  const first = start + direction * (definition.diameterM + span) / 2;
  return Array.from({length: count}, (_, i) => first + direction * i * pitch);
}

// In a short wheelbase the nominal assembly length is an upper bound.
// Project the end wheels onto the axle line and keep the requested gap.
function fitHvssBogies(definition, gear, centers) {
  const span = wheelArrayElementStepM(definition);
  const radius = definition.diameterM / 2;
  const ends = [gear.sprockets?.[0], gear.idlers?.[0]].filter(Boolean)
    .sort((a,b) => wheelArrayStartM(a) - wheelArrayStartM(b));
  if (ends.length !== 2 || !span || !centers.length) return null;
  const [min,max] = ends.map((wheel,i) => {
    const x = wheelArrayStartM(wheel);
    const dy = wheelArrayHeightM(wheel) - wheelArrayHeightAtM(definition,x);
    const distance = Math.sqrt(Math.max(0, (radius + wheel.diameterM/2)**2 - dy**2));
    return x + (i ? -distance : distance);
  });
  const gap = 2*radius + Math.max(0, finiteOr(definition.array.spacingM,0));
  const n = centers.length;
  const step = Math.min(span, (max-min-(n-1)*gap)/n);
  if (!(step >= 2*radius)) return null;
  const start = Math.max(min, Math.min(centers[0]-span/2, max-n*step-(n-1)*gap));
  return {step, centers: centers.map((_,i) => start + step/2 + i*(step+gap))};
}

function lssUnitCenters(definition, count, start, end, contactLengthM = null) {
  const array = definition && definition.array || {};
  if (
    definition.kind !== 'roadwheel' ||
    String(definition.suspensionKind || '').toLowerCase() !== 'lss' ||
    ![0, 1, 2].includes(Number(array.spacingMode)) ||
    count <= 1
  ) return null;
  const unitStepM = wheelArrayElementStepM(definition);
  if (!unitStepM) return null;
  if (Number(array.spacingMode) === 2) return groupedArrayPositions(definition, count, start, end, unitStepM);
  if (Number(array.spacingMode) === 1) return interleavedArrayPositions(definition, count, start, end);
  const sourceDirection = wheelArrayForwardSign(definition, contactLengthM);
  const extents = lssSlotOffsetExtentsM(definition);
  if (!extents) return null;
  const firstWheelOffsetM = sourceDirection < 0 ? extents.maxM : extents.minM;
  const sourceFirstUnitCenter = start - firstWheelOffsetM;
  if (Number(array.spacingMode) === 0 && array.syncLengthEnabled !== true) {
    return Array.from({ length: count }, (_unused, index) =>
      sourceFirstUnitCenter + sourceDirection * index * unitStepM
    );
  }
  const direction = Math.sign(end - start) || sourceDirection;
  const offsets = [];
  let cursor = 0;
  for (let index = 0; index < count; index += 1) {
    if (index > 0) cursor += unitStepM;
    offsets.push(cursor);
  }
  const blockLengthM = offsets[offsets.length - 1] || 0;
  if (!Number.isFinite(blockLengthM)) return null;
  if (Math.abs(end - start) + 1e-9 < blockLengthM) {
    const sourceDirection = wheelArrayForwardSign(definition, contactLengthM);
    return offsets.map((offset) => start + sourceDirection * offset);
  }
  const arrayCenter = (start + end) / 2;
  const firstUnitCenter = arrayCenter - direction * (blockLengthM / 2);
  return offsets.map((offset) => firstUnitCenter + direction * offset);
}

function torsionBarGroupPositions(definition, count, start, end, contactLengthM = null) {
  const array = definition && definition.array || {};
  // Uniform single-arm stations ignore hidden grouping fields left
  // by other array modes, even on a paired road wheel.
  if (definition.kind === 'roadwheel' && definition.suspensionKind === 'torsion_bar' &&
      Number(array.spacingMode) === 0 && !array.syncLengthEnabled) {
    return uniformWheelCenters(definition, count, start, contactLengthM);
  }
  if (
    definition.kind !== 'roadwheel' ||
    String(definition.suspensionKind || '').toLowerCase() !== 'torsion_bar' ||
    ![0, 1, 2].includes(Number(array.spacingMode)) ||
    count <= 1
  ) return null;
  if (Number(array.spacingMode) === 2) {
    const groups = singleArmGroupedStationGroups(definition, count, start, contactLengthM);
    if (groups) return groups.map((group) => group.centerM);
  }
  if (Number(array.spacingMode) === 0) {
    const synchronizedTorsionCenters = synchronizedUniformTorsionCenters(definition, count, start, end);
    if (synchronizedTorsionCenters) return synchronizedTorsionCenters;
    if (array.syncLengthEnabled === true) {
      return synchronizedArrayCenters(definition, count, start, end, 'roadwheel');
    }
  }
  const groupStep = (end - start) / (count - 1);
  return Array.from({ length: count }, (_unused, group) => start + group * groupStep);
}

function singleArmGroupedStationGroups(definition, count = null, start = null, contactLengthM = null) {
  const array = definition && definition.array || {};
  if (
    !definition ||
    definition.kind !== 'roadwheel' ||
    !['torsion_bar', 'christie'].includes(String(definition.suspensionKind || '').toLowerCase()) ||
    Number(array.spacingMode) !== 2
  ) return null;
  const stationCount = roundedAtLeast(count === null ? array.count : count, 1);
  if (stationCount <= 0) return null;
  const perGroup = roundedAtLeast(array.perGroup, 1);
  const diameterM = Math.max(0, finiteOr(definition.diameterM, 0));
  const spacingM = Math.max(0, finiteOr(array.spacingM, 0));
  const groupSpacingM = Math.max(0, finiteOr(array.groupSpacingM, spacingM));
  const internalStepM = positive(diameterM + spacingM) || positive(spacingM) || positive(diameterM);
  const groupStepM = positive(diameterM + groupSpacingM) || internalStepM;
  if (!internalStepM || !groupStepM) return null;
  const startPositionM = Number.isFinite(start) ? start : wheelArrayStartM(definition);
  if (!Number.isFinite(startPositionM)) return null;
  const direction = wheelArrayForwardSign(definition, contactLengthM);
  const firstStationM = startPositionM + direction * (diameterM / 2);
  const groupingOffset = Math.max(0, Math.round(Number(array.groupingOffset) || 0));
  const groups = [];
  let current = null;
  let cursorM = firstStationM;
  for (let stationIndex = 0; stationIndex < stationCount; stationIndex += 1) {
    const groupingKey = Math.floor((stationIndex + groupingOffset) / perGroup);
    if (stationIndex > 0) {
      const sameGroup = current && current.groupingKey === groupingKey;
      cursorM += direction * (sameGroup ? internalStepM : groupStepM);
    }
    if (!current || current.groupingKey !== groupingKey) {
      current = {
        groupingKey,
        sourceArrayGroupIndex: groups.length,
        stationStartIndex: stationIndex,
        stationIndices: [],
        positionsM: []
      };
      groups.push(current);
    }
    current.stationIndices.push(stationIndex);
    current.positionsM.push(cursorM);
  }
  for (const group of groups) {
    group.centerM = group.positionsM.reduce((sum, position) => sum + position, 0) / group.positionsM.length;
  }
  return groups;
}

function compactPairedRoadwheelAxleStepM(definition) {
  const array = definition && definition.array || {};
  const spacingMode = Number(array.spacingMode);
  const perGroup = roundedAtLeast(array.perGroup, 1);
  const diameterM = Math.max(0, finiteOr(definition && definition.diameterM, 0));
  const spacingM = Math.max(0, finiteOr(array.spacingM, 0));
  const mountScale = Math.max(0, finiteOr(definition && definition.mountScale, 0));
  const mountAssemblyLengthM = Math.max(0, finiteOr(definition && definition.mountAssemblyLengthM, 0));
  const wheelAxleStepM = diameterM + spacingM;
  const mountVisualStepM = mountAssemblyLengthM * mountScale;
  if (
    definition &&
    definition.kind === 'roadwheel' &&
    String(definition.suspensionKind || '').toLowerCase() === 'generic' &&
    spacingMode === 0 &&
    perGroup > 1 &&
    Number.isFinite(wheelAxleStepM) &&
    wheelAxleStepM > 0 &&
    Number.isFinite(mountVisualStepM) &&
    mountVisualStepM > wheelAxleStepM * 1.25
  ) return wheelAxleStepM;
  return null;
}

function genericPairedRoadwheelGroupPositions(definition, count, start, end) {
  const array = definition && definition.array || {};
  const perGroup = roundedAtLeast(array.perGroup, 1);
  if (
    definition.kind !== 'roadwheel' ||
    String(definition.suspensionKind || '').toLowerCase() !== 'generic' ||
    Number(array.spacingMode) !== 0 ||
    perGroup <= 1 ||
    count <= 1
  ) return null;
  const axleStepM = compactPairedRoadwheelAxleStepM(definition);
  if (!axleStepM) return null;
  const direction = Math.sign(end - start) || wheelArrayForwardSign(definition);
  const span = Math.abs(end - start);
  const groupSpacingM = Math.max(0, finiteOr(array.groupSpacingM, 0));
  const groupStepM = axleStepM + groupSpacingM;
  const blockLengthM = axleStepM + Math.max(0, count - 1) * groupStepM;
  if (!Number.isFinite(blockLengthM) || blockLengthM <= 0 || blockLengthM > span + 1e-9) return null;
  const arrayCenter = (start + end) / 2;
  const firstGroupCenter = arrayCenter - direction * ((count - 1) * groupStepM / 2);
  return Array.from({ length: count }, (_unused, group) => firstGroupCenter + direction * group * groupStepM);
}

function longitudinalSlotOffsetsM(definition, kind) {
  const suspensionKind = String(definition && definition.suspensionKind || '').toLowerCase();
  if (kind === 'roadwheel' && suspensionKind === 'lss') return lssSlotOffsetsM(definition);
  if (kind === 'roadwheel' && suspensionKind === 'vvss') {
    const stepM = positive(finiteOr(definition && definition.diameterM, 0) + Math.max(0, finiteOr(definition && definition.array && definition.array.spacingM, 0))) || 0;
    return stepM > 0 ? [-stepM / 2, stepM / 2] : [0];
  }
  if (kind === 'roadwheel' && suspensionKind === 'hvss') {
    const stepM = positive((finiteOr(definition && definition.mountAssemblyLengthM, 0)) * (positive(definition && definition.mountScale) || 1)) ||
      positive(finiteOr(definition && definition.diameterM, 0) + Math.max(0, finiteOr(definition && definition.array && definition.array.spacingM, 0))) ||
      0;
    return stepM > 0 ? [-stepM / 2, stepM / 2] : [0];
  }
  return [0];
}

function synchronizedArrayCenters(definition, count, start, end, kind) {
  const offsets = longitudinalSlotOffsetsM(definition, kind);
  const minOffset = Math.min(...offsets);
  const maxOffset = Math.max(...offsets);
  const direction = Math.sign(end - start) || wheelArrayForwardSign(definition);
  const firstEdgeOffset = direction >= 0 ? minOffset : maxOffset;
  const lastEdgeOffset = direction >= 0 ? maxOffset : minOffset;
  const firstCenter = start - firstEdgeOffset;
  if (count <= 1) return [firstCenter];
  const lastCenter = end - lastEdgeOffset;
  const step = (lastCenter - firstCenter) / (count - 1);
  return Array.from({ length: count }, (_unused, index) => firstCenter + index * step);
}

function synchronizedUniformTorsionCenters(definition, count, start, end) {
  const spacingM = Math.max(0, finiteOr(definition && definition.array && definition.array.spacingM, 0));
  const diameterM = Math.max(0, finiteOr(definition && definition.diameterM, 0));
  const stepM = positive(diameterM + spacingM);
  if (count <= 0 || !stepM || !Number.isFinite(start) || !Number.isFinite(end)) return null;
  if (count === 1) return [(start + end) / 2];
  const direction = Math.sign(end - start) || wheelArrayForwardSign(definition);
  const spanM = Math.abs(end - start);
  const centerSpanM = stepM * (count - 1);
  if (!Number.isFinite(centerSpanM) || centerSpanM <= 0 || centerSpanM > spanM + 1e-9) return null;
  const arrayCenter = (start + end) / 2;
  const firstCenter = arrayCenter - direction * (centerSpanM / 2);
  return Array.from({ length: count }, (_unused, index) => firstCenter + direction * index * stepM);
}

function arrayStationCenters(definition, contactLengthM = null) {
  if (!definition || !definition.array) return [];
  const count = roundedAtLeast(definition.array.count, 1);
  const { startM, endM } = wheelArraySpan(definition, contactLengthM);
  const kind = definition.kind || 'wheel';
  // One Christie spring drives one axle. Grouping changes the gap
  // between stations, never the number of axles per spring.
  if (kind === 'roadwheel' && definition.suspensionKind === 'christie') {
    const mode = Number(definition.array.spacingMode);
    if (mode === 0 && !definition.array.syncLengthEnabled) {
      const centers = uniformWheelCenters(definition, count, startM, contactLengthM);
      if (centers) return centers;
    }
    if (mode === 2 && !definition.array.syncLengthEnabled) {
      const groups = singleArmGroupedStationGroups(definition, count, startM, contactLengthM);
      if (groups) return groups.flatMap(group => group.positionsM);
    }
    // Preserve the supplied span for synchronized and staggered rows.
    return Array.from({length:count}, (_,i) => count === 1 ? startM : startM + i*(endM-startM)/(count-1));
  }
  return hvssGroupPositions(definition, count, startM, endM) ||
    uniformVvssGroupPositions(definition, count, startM, endM) ||
    lssUnitCenters(definition, count, startM, endM, contactLengthM) ||
    genericPairedRoadwheelGroupPositions(definition, count, startM, endM) ||
    torsionBarGroupPositions(definition, count, startM, endM, contactLengthM) ||
    uniformRollerArrayPositions(definition, count, startM, contactLengthM) ||
    groupedArrayPositions(definition, count, startM, endM, null, {
      groupStepMultiplier: String(definition.suspensionKind || '').toLowerCase() === 'torsion_bar' ? undefined : 1
    }) ||
    interleavedArrayPositions(definition, count, startM, endM) ||
    Array.from({ length: count }, (_unused, group) =>
      count > 1 ? startM + group * ((endM - startM) / (count - 1)) : startM
    );
}

function trackEndpointLongitudinalLimitsM(gear) {
  const endpoints = [
    gear && gear.sprockets && gear.sprockets[0],
    gear && gear.idlers && gear.idlers[0]
  ].filter(Boolean);
  if (endpoints.length < 2) return null;
  const extents = [];
  for (const endpoint of endpoints) {
    const center = finite(endpoint && endpoint.transform && endpoint.transform.positionM && endpoint.transform.positionM[2]);
    const radius = Math.max(0, finiteOr(endpoint && endpoint.diameterM, 0)) / 2;
    if (center === null || !Number.isFinite(radius)) return null;
    extents.push(center - radius, center + radius);
  }
  return {
    min: Math.min(...extents),
    max: Math.max(...extents)
  };
}

function syncedLssUnitCenters(definition, gear) {
  const array = definition && definition.array || {};
  if (array.syncLengthEnabled !== true) return null;
  const count = roundedAtLeast(array.count, 1);
  if (count <= 1) return null;
  const limits = trackEndpointLongitudinalLimitsM(gear);
  if (!limits) return null;
  const slots = lssAxleSlots(definition, 0);
  if (!slots.length) return null;
  const localMin = Math.min(...slots.map((slot) => finiteOr(slot.localPositionM && slot.localPositionM[2], 0)));
  const localMax = Math.max(...slots.map((slot) => finiteOr(slot.localPositionM && slot.localPositionM[2], 0)));
  if (![localMin, localMax].every(Number.isFinite)) return null;
  const wheelRadiusM = Math.max(0, finiteOr(definition && definition.diameterM, 0)) / 2;
  const firstCenter = limits.min + wheelRadiusM - localMin;
  const lastCenter = limits.max - wheelRadiusM - localMax;
  if (![firstCenter, lastCenter].every(Number.isFinite) || lastCenter <= firstCenter) return null;
  const step = (lastCenter - firstCenter) / (count - 1);
  return Array.from({ length: count }, (_unused, index) => firstCenter + index * step);
}

function sourceArrayCenters(kind, definition, track, gear) {
  const suspensionKind = String(definition && definition.suspensionKind || '').toLowerCase();
  if (kind === 'roadwheel' && suspensionKind === 'lss') {
    const synced = syncedLssUnitCenters(definition, gear);
    if (synced) return synced;
  }
  return arrayStationCenters(definition, track && track.contactLengthM);
}

function effectiveWheelArrayPerGroup(definition, kind) {
  const raw = Math.round(Number(definition && definition.array && definition.array.perGroup) || 0);
  if (kind === 'roller') return 1;
  // The HVSS wheelMount declares two independent axleFileIDs even
  // with perGroup=1. The latter counts array entries, not bearings.
  if (kind==='roadwheel' && definition.suspensionKind==='hvss' &&
      Number(definition.array?.spacingMode)===0) return 2;
  if (raw > 0) return raw;
  const suspensionKind = String(definition && definition.suspensionKind || '').toLowerCase();
  if (kind === 'roadwheel' && (suspensionKind === 'vvss' || suspensionKind === 'hvss')) {
    return longitudinalSlotOffsetsM(definition, kind).length;
  }
  return 1;
}

function torsionInterleavedLateralLayerStepM(definition) {
  const suspensionKind = String(definition && definition.suspensionKind || '').toLowerCase();
  const spacingMode = Number(definition && definition.array && definition.array.spacingMode);
  const perGroup = effectiveWheelArrayPerGroup(definition, 'roadwheel');
  if (spacingMode !== 1 || perGroup <= 1) return 0;
  if (suspensionKind === 'christie') return roadwheelLateralAxleStepM(definition) * (definition.perAxle || 1);
  if (suspensionKind !== 'torsion_bar') return 0;
  return roadwheelLateralAxleStepM(definition);
}

function wheelInstanceHeightAtM(kind, definition, longitudinalM) {
  return definition && definition.array
    ? wheelArrayHeightAtM(definition, longitudinalM)
    : wheelArrayHeightM(definition);
}

function sideNameAndSign(side) {
  const sideX = finiteOr(side && side.transform && side.transform.positionM && side.transform.positionM[0], 0);
  return {
    sideX,
    sideName: sideX < 0 ? 'left' : 'right',
    sideSign: sideX < 0 ? -1 : 1
  };
}

function baseWheelLateralM(sideX, sideSign, definition) {
  const wheelOffsetM = finiteOr(definition && definition.wheelOffsetM, 0);
  const arrayOffsetM = definition && definition.array ? wheelArrayLateralOffsetM(definition) : 0;
  const mirroredArrayLateralOffsetM = -arrayOffsetM;
  return sideX + sideSign * (
    Math.abs(finiteOr(definition && definition.transform && definition.transform.positionM && definition.transform.positionM[0], 0)) +
    wheelOffsetM +
    mirroredArrayLateralOffsetM
  );
}

function baseMountLateralM(sideX, sideSign, definition) {
  const mountOffset = vector3(definition && definition.mountOffsetM, [0, 0, 0]);
  return sideX + sideSign * (
    Math.abs(finiteOr(definition && definition.transform && definition.transform.positionM && definition.transform.positionM[0], 0)) +
    finiteOr(mountOffset[0], 0)
  );
}

function fixedMountAnchorPosition(kind, definition, sideX, sideSign) {
  const source = vector3(definition && definition.transform && definition.transform.positionM, [0, 0, 0]);
  const lateral = baseMountLateralM(sideX, sideSign, definition);
  return [lateral, source[1], source[2]];
}

function sourceParameters(definition, extra = {}) {
  return {
    transform: definition && definition.transform ? {
      positionM: vector3(definition.transform.positionM, [0, 0, 0]),
      rotationRaw: Array.isArray(definition.transform.rotationRaw) ? [...definition.transform.rotationRaw] : null,
      scale: Array.isArray(definition.transform.scale) ? [...definition.transform.scale] : null
    } : null,
    wheel: {
      perAxle: finite(definition && definition.perAxle),
      spacingOnAxleM: finite(definition && definition.spacingOnAxleM),
      wheelOffsetM: finite(definition && definition.wheelOffsetM),
      diameterM: finite(definition && definition.diameterM),
      widthM: finite(definition && definition.widthM)
    },
    mount: {
      mountOffsetM: vector3(definition && definition.mountOffsetM, [0, 0, 0]),
      mountScale: finite(definition && definition.mountScale),
      rearFacing: Boolean(definition && definition.mountRearFacing)
    },
    array: rawArrayParameters(definition),
    ...extra
  };
}

function makeWheelInstance(definition, context) {
  const {
    kind,
    sideName,
    sideSign,
    sideX,
    groupIndex,
    sourceArrayGroupIndex,
    axleIndex,
    generatedAxleIndex,
    wheelIndex,
    perAxle,
    baseLateral,
    lateralOffsetM,
    heightM,
    longitudinalM,
    mountAnchorPosition,
    parentSuspensionUnitId,
    sourcePlacement
  } = context;
  const finalLateral = baseLateral + sideSign * lateralOffsetM;
  const wheelLayer = wheelLayerFromLateral(baseLateral, finalLateral, lateralOffsetM);
  const array = definition.array ? {
    ...definition.array,
    sourcePerGroup: finite(definition.array.perGroup),
    perGroup: effectiveWheelArrayPerGroup(definition, kind),
    sourcePlacement: {
      ...sourcePlacement,
      groupIndex,
      sourceArrayGroupIndex,
      axleIndex,
      generatedAxleIndex,
      wheelIndex,
      trackSideX: sideX,
      sideSign,
      baseLateralM: baseLateral,
      lateralOffsetM,
      finalLateralM: finalLateral,
      wheelLayer,
      finalHeightM: heightM,
      finalLongitudinalM: longitudinalM,
      transformPositionM: definition.transform && Array.isArray(definition.transform.positionM)
        ? [...definition.transform.positionM]
        : null,
      mountOffsetM: vector3(definition.mountOffsetM, [0, 0, 0]),
      mountScale: finiteOr(definition.mountScale, 1),
      mountAssemblyLengthM: finiteOr(definition.mountAssemblyLengthM, 0),
      spacingMode: finite(definition.array.spacingMode),
      spacingM: finite(definition.array.spacingM),
      groupSpacingM: finite(definition.array.groupSpacingM),
      perGroup: effectiveWheelArrayPerGroup(definition, kind),
      perAxle
    }
  } : null;
  return {
    kind,
    side: sideName,
    sourceObjectVuid: definition.objectVuid,
    objectVuid: definition.objectVuid,
    partGuid: definition.partGuid || null,
    mountPartGuid: definition.mountPartGuid || null,
    sourceObjectGuid: definition.objectGuid || null,
    suspensionKind: definition.suspensionKind || 'generic',
    arrayGroupIndex: groupIndex,
    groupIndex,
    sourceArrayGroupIndex,
    longitudinalStationIndex: groupIndex,
    axleIndex,
    generatedAxleIndex,
    wheelOnAxleIndex: wheelIndex,
    wheelIndex,
    perAxle,
    index: context.index,
    sourcePosition: [finalLateral, heightM, longitudinalM],
    wheelCenterM: [finalLateral, heightM, longitudinalM],
    mountAnchorPosition,
    mountAnchorM: mountAnchorPosition,
    mountOrientation: {
      transformRotationRaw: definition.transform && Array.isArray(definition.transform.rotationRaw)
        ? [...definition.transform.rotationRaw]
        : null,
      rearFacing: Boolean(definition.mountRearFacing)
    },
    mountScale: finiteOr(definition.mountScale, 1),
    mountAssemblyLengthM: finiteOr(definition.mountAssemblyLengthM, 0),
    mountOffsetM: vector3(definition.mountOffsetM, [0, 0, 0]),
    mountRearFacing: Boolean(definition.mountRearFacing),
    rearFacing: Boolean(definition.mountRearFacing),
    parentSuspensionUnitId,
    sourceParameters: sourceParameters(definition, { sourcePlacement }),
    diameterM: finiteOr(definition.diameterM, 0),
    widthM: finiteOr(definition.widthM, 0),
    spacingOnAxleM: finiteOr(definition.spacingOnAxleM, 0),
    array
  };
}

function sprocketRunningGearInstances(ir) {
  const gear = ir && ir.mobility && ir.mobility.runningGear;
  const track = ir && ir.mobility && ir.mobility.tracks && ir.mobility.tracks[0];
  if (!gear || !track || !Array.isArray(gear.trackSides) || gear.trackSides.length < 2) return [];
  const result = [];
  const definitions = [
    ['sprocket', gear.sprockets && gear.sprockets[0]],
    ['idler', gear.idlers && gear.idlers[0]],
    ['roller', track.rollersEnabled === false ? null : gear.rollers && gear.rollers[0]],
    ['roadwheel', gear.roadwheels && gear.roadwheels[0]]
  ];
  for (const side of gear.trackSides) {
    const { sideX, sideName, sideSign } = sideNameAndSign(side);
    for (const [kind, definition] of definitions) {
      if (!definition) continue;
      const suspensionKind = String(definition.suspensionKind || 'generic').toLowerCase();
      const baseLateral = baseWheelLateralM(sideX, sideSign, definition);
      const perAxle = roundedAtLeast(definition.perAxle, 1);
      const pairedAxleStepM = perAxle > 1 ? roadwheelLateralAxleStepM(definition) : 0;
      if (!definition.array) {
        const fixedHeight = wheelArrayHeightM(definition);
        const fixedLongitudinal = finiteOr(definition.transform && definition.transform.positionM && definition.transform.positionM[2], 0);
        for (let wheelIndex = 0; wheelIndex < perAxle; wheelIndex += 1) {
          const axlePairOffset = (wheelIndex - (perAxle - 1) / 2) * pairedAxleStepM;
          const lateralOffsetM = -axlePairOffset;
          result.push(makeWheelInstance(definition, {
            kind,
            sideName,
            sideSign,
            sideX,
            groupIndex: 0,
            sourceArrayGroupIndex: 0,
            axleIndex: 0,
            generatedAxleIndex: 0,
            wheelIndex,
            perAxle,
            index: wheelIndex,
            baseLateral,
            lateralOffsetM,
            heightM: fixedHeight,
            longitudinalM: fixedLongitudinal,
            mountAnchorPosition: fixedMountAnchorPosition(kind, definition, sideX, sideSign),
            parentSuspensionUnitId: null,
            sourcePlacement: {
              rawGroupCenterM: fixedLongitudinal,
              longitudinalOffsetM: 0,
              axlePairOffsetM: axlePairOffset,
              mirroredAxlePairOffsetM: lateralOffsetM
            }
          }));
        }
        continue;
      }

      let centers = sourceArrayCenters(kind, definition, track, gear);
      const fit = kind === 'roadwheel' && suspensionKind === 'hvss' &&
        Number(definition.array.spacingMode) === 0 && !definition.array.syncLengthEnabled
        ? fitHvssBogies(definition, gear, centers) : null;
      if (fit) centers = fit.centers;
      if (kind === 'roadwheel' && suspensionKind === 'lss') {
        centers.forEach((unitCenterM, unitIndex) => {
          const slots = lssAxleSlots(definition, unitCenterM);
          const unitPosition = [baseLateral, wheelArrayHeightAtM(definition, unitCenterM), unitCenterM];
          for (const [slotIndex, slot] of slots.entries()) {
            for (let wheelIndex = 0; wheelIndex < perAxle; wheelIndex += 1) {
              const axlePairOffset = (wheelIndex - (perAxle - 1) / 2) * pairedAxleStepM;
              const lateralOffsetM = -axlePairOffset;
              result.push(makeWheelInstance(definition, {
                kind,
                sideName,
                sideSign,
                sideX,
                groupIndex: unitIndex,
                sourceArrayGroupIndex: unitIndex,
                axleIndex: slot.axleIndex,
                generatedAxleIndex: slotIndex,
                wheelIndex,
                perAxle,
                index: unitIndex * slots.length * perAxle + slotIndex * perAxle + wheelIndex,
                baseLateral,
                lateralOffsetM,
                heightM: slot.finalHeightM,
                longitudinalM: slot.finalLongitudinalM,
                mountAnchorPosition: unitPosition,
                parentSuspensionUnitId: `${sideName}:roadwheel:${unitIndex}`,
                sourcePlacement: {
                  source: LSS_PART_LAYOUT.source,
                  startM: wheelArrayStartM(definition),
                  rawGroupCenterM: unitCenterM,
                  unitCenterM,
                  unitIndex,
                  unitFinalPositionM: unitPosition,
                  axleSlotIndex: slotIndex,
                  axleName: slot.axleName,
                  parentArmIndex: slot.parentArmIndex,
                  parentArmName: slot.parentArmName,
                  parentArmForwardFacing: slot.parentArmForwardFacing,
                  armLocalPositionM: slot.armLocalPositionM,
                  armFinalPositionM: [baseLateral, slot.armFinalPositionM[1], slot.armFinalPositionM[2]],
                  bogieName: slot.bogieName,
                  bogieLocalPositionM: slot.bogieLocalPositionM,
                  axleLocalPositionM: slot.axleLocalPositionM,
                  localWheelPositionM: [lateralOffsetM, slot.localPositionM[1], slot.localPositionM[2]],
                  longitudinalOffsetM: slot.longitudinalOffsetM,
                  heightBaseM: wheelArrayHeightM(definition),
                  angleDeg: finite(definition.array.angleDeg),
                  axlePairOffsetM: axlePairOffset,
                  mirroredAxlePairOffsetM: lateralOffsetM,
                  interleavedLayerOffsetM: 0
                }
              }));
            }
          }
        });
        continue;
      }

      const perGroup = effectiveWheelArrayPerGroup(definition, kind);
      const torsionBarRoadwheel = kind === 'roadwheel' && suspensionKind === 'torsion_bar';
      const torsionBarGroupedRoadwheel = torsionBarRoadwheel && Number(definition.array && definition.array.spacingMode) === 2;
      const torsionBarGroupedGroups = torsionBarGroupedRoadwheel
        ? singleArmGroupedStationGroups(definition, definition.array.count, wheelArrayStartM(definition), track.contactLengthM)
        : null;
      const singleArm = torsionBarRoadwheel || (kind === 'roadwheel' && suspensionKind === 'christie');
      const generatedLongitudinalAxleCount = singleArm ? 1 : perGroup;
      const pairedWheelStepM = kind === 'roadwheel'
        ? fit?.step || wheelArrayElementStepM(definition) || 0
        : rollerLongitudinalAxleStepM(definition);
      const interleavedLayerStepM = kind === 'roadwheel' ? torsionInterleavedLateralLayerStepM(definition) : 0;
      centers.forEach((centerM, groupIndex) => {
        const groupedStationGroup = torsionBarGroupedGroups && torsionBarGroupedGroups[groupIndex];
        const groupAxleCount = groupedStationGroup
          ? groupedStationGroup.positionsM.length
          : generatedLongitudinalAxleCount;
        for (let axleIndex = 0; axleIndex < groupAxleCount; axleIndex += 1) {
          const groupedStationPositionM = groupedStationGroup
            ? groupedStationGroup.positionsM[axleIndex]
            : null;
          const sourceArrayAxleIndex = groupedStationGroup
            ? axleIndex
            : singleArm && perGroup > 1
            ? groupIndex % perGroup
            : axleIndex;
          const groupOffset = groupedStationPositionM !== null
            ? groupedStationPositionM - centerM
            : singleArm
            ? 0
            : (axleIndex - (perGroup - 1) / 2) * pairedWheelStepM;
          const interleavedLayerOffset = singleArm && perGroup > 1
            ? (sourceArrayAxleIndex - (perGroup - 1) / 2) * interleavedLayerStepM
            : (axleIndex - (perGroup - 1) / 2) * interleavedLayerStepM;
          for (let wheelIndex = 0; wheelIndex < perAxle; wheelIndex += 1) {
            const axlePairOffset = (wheelIndex - (perAxle - 1) / 2) * pairedAxleStepM;
            const mirroredAxlePairOffset = -axlePairOffset;
            const mirroredInterleavedLayerOffset = -interleavedLayerOffset;
            const lateralOffsetM = kind === 'roadwheel'
              ? mirroredAxlePairOffset + mirroredInterleavedLayerOffset
              : mirroredAxlePairOffset;
            const longitudinalOffsetM = kind === 'roadwheel' || kind === 'roller' ? groupOffset : 0;
            const finalLongitudinalM = centerM + longitudinalOffsetM;
            const heightM = wheelInstanceHeightAtM(kind, definition, finalLongitudinalM);
            const mountAnchorPosition = [
              baseMountLateralM(sideX, sideSign, definition),
              wheelArrayHeightAtM(definition, centerM),
              centerM
            ];
            result.push(makeWheelInstance(definition, {
              kind,
              sideName,
              sideSign,
              sideX,
              groupIndex,
              sourceArrayGroupIndex: groupIndex,
              axleIndex: sourceArrayAxleIndex,
              generatedAxleIndex: axleIndex,
              wheelIndex,
              perAxle,
              index: (groupedStationGroup
                ? groupedStationGroup.stationIndices[axleIndex] * perAxle
                : groupIndex * generatedLongitudinalAxleCount * perAxle + axleIndex * perAxle) + wheelIndex,
              baseLateral,
              lateralOffsetM,
              heightM,
              longitudinalM: finalLongitudinalM,
              mountAnchorPosition,
              parentSuspensionUnitId: kind === 'roadwheel' ? `${sideName}:roadwheel:${groupIndex}` : null,
              sourcePlacement: {
                startM: wheelArrayStartM(definition),
                rawGroupCenterM: centerM,
                suspensionGroupIndex: groupIndex,
                generatedLongitudinalAxleCount: groupAxleCount,
                sourceArrayStationIndex: groupedStationGroup
                  ? groupedStationGroup.stationIndices[axleIndex]
                  : groupIndex * generatedLongitudinalAxleCount + axleIndex,
                longitudinalOffsetM,
                heightBaseM: wheelArrayHeightM(definition),
                angleDeg: finite(definition.array.angleDeg),
                zOffsetM: wheelArrayLateralOffsetM(definition),
                mirroredZOffsetM: -wheelArrayLateralOffsetM(definition),
                wheelOffsetM: finiteOr(definition.wheelOffsetM, 0),
                axlePairOffsetM: axlePairOffset,
                mirroredAxlePairOffsetM: mirroredAxlePairOffset,
                interleavedLayerOffsetM: interleavedLayerOffset,
                mirroredInterleavedLayerOffsetM: mirroredInterleavedLayerOffset
              }
            }));
          }
        }
      });
    }
  }
  return result;
}

function buildSprocketRunningGearLayout(ir) {
  const instances = sprocketRunningGearInstances(ir);
  const arrays = [];
  const gear = ir && ir.mobility && ir.mobility.runningGear;
  const track = ir && ir.mobility && ir.mobility.tracks && ir.mobility.tracks[0];
  for (const [kind, definition] of [
    ['roller', gear && gear.rollers && gear.rollers[0]],
    ['roadwheel', gear && gear.roadwheels && gear.roadwheels[0]]
  ]) {
    if (!definition || !definition.array) continue;
    const expectedUnitStations = sourceArrayCenters(kind, definition, track, gear);
    const producedStations = [...new Set(instances
      .filter((wheel) => wheel.kind === kind && wheel.side === 'left')
      .map((wheel) => Number(wheel.sourcePosition[2].toFixed(6))))].sort((left, right) => left - right);
    arrays.push({
      kind,
      sourceObjectVuid: definition.objectVuid,
      suspensionKind: definition.suspensionKind || 'generic',
      rawParameters: rawArrayParameters(definition),
      expectedUnitStationsM: expectedUnitStations,
      expectedStationsM: producedStations,
      converterStationsM: producedStations,
      maxDeltaM: 0
    });
  }
  return {
    source: 'Sprocket-native running gear layout',
    coordinateSystem: {
      unit: 'meter',
      axes: ['lateral', 'vertical', 'longitudinal'],
      conversion: 'none'
    },
    spacingModes: SPACING_MODE_NAMES,
    arrays,
    instances
  };
}

function runningGearComparisonReport(ir) {
  const layout = buildSprocketRunningGearLayout(ir);
  return {
    source: layout.source,
    arrays: layout.arrays.map((array) => ({
      ...array,
      deltasM: array.converterStationsM.map((value, index) =>
        value - (array.expectedStationsM[index] === undefined ? value : array.expectedStationsM[index])
      )
    })),
    wheelCentersBySide: {
      left: layout.instances.filter((wheel) => wheel.side === 'left').map((wheel) => ({
        kind: wheel.kind,
        index: wheel.index,
        groupIndex: wheel.groupIndex,
        axleIndex: wheel.axleIndex,
        wheelIndex: wheel.wheelIndex,
        centerM: wheel.sourcePosition,
        mountAnchorM: wheel.mountAnchorPosition
      })),
      right: layout.instances.filter((wheel) => wheel.side === 'right').map((wheel) => ({
        kind: wheel.kind,
        index: wheel.index,
        groupIndex: wheel.groupIndex,
        axleIndex: wheel.axleIndex,
        wheelIndex: wheel.wheelIndex,
        centerM: wheel.sourcePosition,
        mountAnchorM: wheel.mountAnchorPosition
      }))
    }
  };
}

function sprocketTrackEnvelope(ir) {
  const gear = ir.mobility.runningGear;
  const belt = ir.mobility.trackBelts[0];
  const sprocket = gear.sprockets[0];
  const idler = gear.idlers[0];
  const wheels = sprocketRunningGearInstances(ir);
  if (!sprocket || !idler || !belt || !wheels.length) {
    throw new Error('Vehicle IR lacks complete Sprocket running-gear geometry.');
  }
  const lengthMin = Math.min(
    finiteOr(sprocket.transform && sprocket.transform.positionM && sprocket.transform.positionM[2], 0) - sprocket.diameterM / 2,
    finiteOr(idler.transform && idler.transform.positionM && idler.transform.positionM[2], 0) - idler.diameterM / 2
  );
  const lengthMax = Math.max(
    finiteOr(sprocket.transform && sprocket.transform.positionM && sprocket.transform.positionM[2], 0) + sprocket.diameterM / 2,
    finiteOr(idler.transform && idler.transform.positionM && idler.transform.positionM[2], 0) + idler.diameterM / 2
  );
  const heightMin = Math.min(...wheels.map((wheel) => wheel.sourcePosition[1] - wheel.diameterM / 2)) - belt.heightM / 2;
  const heightMax = Math.max(...wheels.map((wheel) => wheel.sourcePosition[1] + wheel.diameterM / 2)) + belt.heightM / 2;
  return {
    lengthMin,
    lengthMax,
    heightMin,
    heightMax,
    lengthM: lengthMax - lengthMin,
    heightM: heightMax - heightMin,
    widthM: belt.widthM,
    centerLengthM: (lengthMin + lengthMax) / 2
  };
}

function automaticWheelInstances(ir) {
  return sprocketRunningGearInstances(ir);
}

function runningGearMountAnchorPositionGem(wheel, lateralPlacement, gemScale, groundOffsetGem = 0) {
  const source = Array.isArray(wheel && wheel.mountAnchorPosition)
    ? wheel.mountAnchorPosition
    : wheel.sourcePosition;
  const sideSign = wheel.side === 'left' ? -1 : 1;
  const endpointPreserveShiftM = wheel && (wheel.kind === 'sprocket' || wheel.kind === 'idler')
    ? 0
    : sideSign * Number(lateralPlacement.mountDatumM || 0);
  return [
    source[2] * gemScale,
    -(source[0] + endpointPreserveShiftM) * gemScale,
    source[1] * gemScale + groundOffsetGem
  ];
}

module.exports = {
  SPACING_MODE_NAMES,
  wheelArraySpan,
  wheelArrayHeightAtM,
  wheelArrayLateralOffsetM,
  roadwheelLongitudinalAxleStepM,
  roadwheelLateralAxleStepM,
  compactPairedRoadwheelAxleStepM,
  effectiveWheelArrayPerGroup,
  arrayStationCenters,
  buildSprocketRunningGearLayout,
  runningGearComparisonReport,
  runningGearMountAnchorPositionGem,
  automaticWheelInstances,
  sprocketRunningGearInstances,
  sprocketTrackEnvelope
};
