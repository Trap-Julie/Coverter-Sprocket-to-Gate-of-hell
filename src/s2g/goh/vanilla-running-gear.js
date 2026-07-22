'use strict';

const path = require('path');
const { PakArchive } = require('./pak-reader');
const {
  expandedArrayPositions,
  compactPairedRoadwheelAxleStepM
} = require('../geometry/procedural-parts');
const { LSS_PART_LAYOUT } = require('../geometry/lss-part-layout');

const AUTOMATIC_RUNNING_GEAR_PROFILES = {
  t35auto: {
    id: 't35auto',
    archiveRelativePath: path.join('resource', 'entity', '-vehicle.pak'),
    sourceDirectory: '-vehicle/ussr/tank_heavy/t35',
    trackFiles: { left: 'trackl.ply', right: 'trackr.ply' },
    wheelFiles: {
      sprocket: { left: 'wheell1.ply', right: 'wheelr1.ply' },
      idler: { left: 'wheell17.ply', right: 'wheelr17.ply' },
      roller: { left: 'wheell11.ply', right: 'wheelr11.ply' },
      roadwheel: { left: 'wheell3.ply', right: 'wheelr3.ply' }
    }
  }
};

const RUNNING_GEAR_PROFILES = {
  t35: {
    id: 't35',
    archiveRelativePath: path.join('resource', 'entity', '-vehicle.pak'),
    sourceDirectory: '-vehicle/ussr/tank_heavy/t35',
    modelFile: 't35.mdl',
    // Aligns the T-35 track bounds to z=0 and centers their 190-unit length.
    rootPosition: [0.7512, 0, 24.3893],
    trackBounds: {
      size: [190.15, 9.79, 34.54]
    },
    directWheelNames: [1, 2, 11, 12, 13, 14, 15, 16, 17],
    outboardOffset: 0
  },
  t35wide8: {
    id: 't35wide8',
    archiveRelativePath: path.join('resource', 'entity', '-vehicle.pak'),
    sourceDirectory: '-vehicle/ussr/tank_heavy/t35',
    modelFile: 't35.mdl',
    rootPosition: [0.7512, 0, 24.3893],
    trackBounds: {
      size: [190.15, 9.79, 34.54]
    },
    directWheelNames: [1, 2, 11, 12, 13, 14, 15, 16, 17],
    outboardOffset: 8
  }
};

function extractBraceBlock(source, startIndex) {
  const start = source.indexOf('{', startIndex);
  if (start < 0) throw new Error('SDL block opening brace not found.');
  let depth = 0;
  let quoted = false;
  let escaped = false;
  for (let index = start; index < source.length; index += 1) {
    const character = source[index];
    if (quoted) {
      if (escaped) escaped = false;
      else if (character === '\\') escaped = true;
      else if (character === '"') quoted = false;
      continue;
    }
    if (character === '"') {
      quoted = true;
      continue;
    }
    if (character === '{') depth += 1;
    else if (character === '}') {
      depth -= 1;
      if (depth === 0) return source.slice(start, index + 1);
    }
  }
  throw new Error('Unterminated SDL brace block.');
}

function extractNamedBone(source, name) {
  const escapedName = String(name).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const expression = new RegExp(`\\{bone(?:\\s+[a-zA-Z_]+)?\\s+"${escapedName}"`, 'i');
  const match = expression.exec(source);
  if (!match) throw new Error(`Vanilla running-gear bone not found: ${name}`);
  return extractBraceBlock(source, match.index);
}

function indent(source, prefix) {
  return source.split(/\r?\n/).map((line) => `${prefix}${line}`).join('\n');
}

function absoluteVolumeViews(block, sourceDirectory) {
  return block.replace(/\{VolumeView\s+"([^"]+)"\}/g, (_match, fileName) =>
    `{VolumeView "/entity/${sourceDirectory}/${fileName}"}`
  );
}

function referencedVolumeViews(fragment) {
  const result = [];
  const expression = /\{VolumeView\s+"\/entity\/([^"]+)"\}/g;
  let match;
  while ((match = expression.exec(fragment))) result.push(match[1]);
  return result;
}

function readBounds(archive, entry) {
  const buffer = archive.read(entry);
  if (buffer.length < 32 || buffer.toString('ascii', 0, 8) !== 'EPLYBNDS') {
    throw new Error(`Invalid vanilla EPLY bounds: ${entry}`);
  }
  const min = [buffer.readFloatLE(8), buffer.readFloatLE(12), buffer.readFloatLE(16)];
  const max = [buffer.readFloatLE(20), buffer.readFloatLE(24), buffer.readFloatLE(28)];
  return { min, max, size: max.map((value, axis) => value - min[axis]) };
}

function matrix34(rows, position) {
  return [
    '{matrix34',
    `  ${rows[0].join(' ')}`,
    `  ${rows[1].join(' ')}`,
    `  ${rows[2].join(' ')}`,
    `  ${position.join(' ')}`,
    '}'
  ].join('\n');
}

function boneWithVolume(name, matrix, volumePath, parameters = null) {
  return [
    `{bone${parameters ? ' revolute' : ''} "${name}"`,
    parameters ? `  {parameters "${parameters}"}` : null,
    indent(matrix, '  '),
    `  {VolumeView "${volumePath}"}`,
    '}'
  ].filter(Boolean).join('\n');
}

function roadwheelLongitudinalAxleStepM(definition) {
  const diameterM = Math.max(0, Number(definition && definition.diameterM) || 0);
  const spacingM = Math.max(0, Number(definition && definition.array && definition.array.spacingM) || 0);
  const mountScale = Math.max(0, Number(definition && definition.mountScale) || 0);
  const mountAssemblyLengthM = Math.max(0, Number(definition && definition.mountAssemblyLengthM) || 0);
  const suspensionKind = String(definition && definition.suspensionKind || '').toLowerCase();
  const spacingMode = Number(definition && definition.array && definition.array.spacingMode);
  if (suspensionKind === 'torsion_bar' && [0, 1, 2].includes(spacingMode) && spacingM > 0) {
    return spacingM;
  }
  if (suspensionKind === 'vvss' && spacingMode === 0 && diameterM > 0) {
    return diameterM + spacingM;
  }
  if (suspensionKind === 'lss' && spacingMode === 0 && diameterM > 0) {
    return diameterM + spacingM;
  }
  const compactPairedStepM = compactPairedRoadwheelAxleStepM(definition);
  if (compactPairedStepM) return compactPairedStepM;
  if (mountScale > 0 && mountAssemblyLengthM > 0) {
    return mountAssemblyLengthM * mountScale;
  }
  return diameterM + spacingM;
}

function roadwheelLateralAxleStepM(definition) {
  const widthM = Math.max(0.02, Number(definition && definition.widthM) || 0.02);
  const spacingOnAxleM = Math.max(0, Number(definition && definition.spacingOnAxleM) || 0);
  return widthM + spacingOnAxleM;
}

function rollerLongitudinalAxleStepM(definition) {
  const spacingM = Math.max(0, Number(definition && definition.array && definition.array.spacingM) || 0);
  if (spacingM > 0) return spacingM;
  const diameterM = Math.max(0, Number(definition && definition.diameterM) || 0);
  return diameterM;
}

function effectiveWheelArrayPerGroup(definition, kind) {
  const raw = Math.round(Number(definition && definition.array && definition.array.perGroup) || 0);
  if (kind === 'roller') return 1;
  if (raw > 0) return raw;
  const suspensionKind = String(definition && definition.suspensionKind || '').toLowerCase();
  const perAxle = Math.max(1, Math.round(Number(definition && definition.perAxle) || 1));
  const count = Math.max(1, Math.round(Number(definition && definition.array && definition.array.count) || 1));
  if (kind === 'roadwheel' && suspensionKind === 'vvss' && perAxle > 1 && count > 1) return 2;
  return 1;
}

function isSyncedVvssUngroupedArray(definition, kind) {
  const suspensionKind = String(definition && definition.suspensionKind || '').toLowerCase();
  const array = definition && definition.array || null;
  const rawPerGroup = Math.round(Number(array && array.perGroup) || 0);
  const count = Math.max(1, Math.round(Number(array && array.count) || 1));
  return kind === 'roadwheel' &&
    suspensionKind === 'vvss' &&
    array &&
    array.syncLengthEnabled === true &&
    rawPerGroup <= 0 &&
    count > 1;
}

function syncedArrayStartEnd(definition, contactLengthM) {
  const array = definition && definition.array || {};
  const start = Number(definition && definition.transform && definition.transform.positionM[2]);
  const offset = Number(array.xOffsetM);
  const length = Number(array.lengthM) || Number(contactLengthM);
  const end = Number.isFinite(offset) && Number.isFinite(length)
    ? (length / 2) - offset
    : -start;
  return { start, end };
}

function syncedVvssUngroupedSlotStepM(definition, contactLengthM, perGroup) {
  const axleStepM = roadwheelLongitudinalAxleStepM(definition);
  if (Number.isFinite(axleStepM) && axleStepM > 0) return axleStepM;
  const array = definition && definition.array || {};
  const count = Math.max(1, Math.round(Number(array.count) || 1));
  const totalSlots = count * Math.max(1, Number(perGroup) || 1);
  const { start, end } = syncedArrayStartEnd(definition, contactLengthM);
  if (totalSlots <= 1 || !Number.isFinite(start) || !Number.isFinite(end)) return 0;
  return Math.abs(end - start) / (totalSlots - 1);
}

function syncedVvssUngroupedCenters(definition, contactLengthM, perGroup) {
  const array = definition && definition.array || {};
  const count = Math.max(1, Math.round(Number(array.count) || 1));
  const { start, end } = syncedArrayStartEnd(definition, contactLengthM);
  if (![start, end].every(Number.isFinite)) return null;
  const direction = Math.sign(end - start) || 1;
  const slotStep = syncedVvssUngroupedSlotStepM(definition, contactLengthM, perGroup);
  const groupSpan = Math.max(0, Math.max(1, Number(perGroup) || 1) - 1) * slotStep;
  if (!Number.isFinite(groupSpan)) return null;
  const firstCenter = start + direction * (groupSpan / 2);
  if (count <= 1) return [firstCenter];
  const lastCenter = end - direction * (groupSpan / 2);
  const groupStep = (lastCenter - firstCenter) / (count - 1);
  return Array.from({ length: count }, (_unused, group) =>
    firstCenter + group * groupStep
  );
}

function torsionInterleavedLateralLayerStepM(definition) {
  const suspensionKind = String(definition && definition.suspensionKind || '').toLowerCase();
  const spacingMode = Number(definition && definition.array && definition.array.spacingMode);
  const perGroup = effectiveWheelArrayPerGroup(definition, 'roadwheel');
  if (suspensionKind !== 'torsion_bar' || spacingMode !== 1 || perGroup <= 1) return 0;
  return roadwheelLateralAxleStepM(definition);
}

function wheelArrayHeightM(definition) {
  if (definition && definition.array && definition.array.yOffsetM !== null && definition.array.yOffsetM !== undefined) {
    const arrayHeight = Number(definition.array.yOffsetM);
    if (Number.isFinite(arrayHeight)) return arrayHeight;
  }
  return Number(definition && definition.transform && definition.transform.positionM[1]);
}

function wheelArrayStartM(definition) {
  const start = Number(definition && definition.transform && definition.transform.positionM[2]);
  return Number.isFinite(start) ? start : 0;
}

function wheelArrayHeightAtM(definition, longitudinalM) {
  const baseHeight = wheelArrayHeightM(definition);
  const angleDeg = Number(definition && definition.array && definition.array.angleDeg);
  if (!definition || !definition.array || !Number.isFinite(angleDeg) || Math.abs(angleDeg) <= 1e-9) {
    return baseHeight;
  }
  const longitudinal = Number(longitudinalM);
  if (!Number.isFinite(longitudinal)) return baseHeight;
  const angleRad = angleDeg * Math.PI / 180;
  return baseHeight + (longitudinal - wheelArrayStartM(definition)) * Math.tan(angleRad);
}

function wheelInstanceHeightAtM(kind, definition, longitudinalM) {
  const height = definition && definition.array
    ? wheelArrayHeightAtM(definition, longitudinalM)
    : wheelArrayHeightM(definition);
  if (kind !== 'roller' || !definition || !definition.array) return height;
  const radius = Math.max(0, Number(definition.diameterM) || 0) / 2;
  return height + radius;
}

function wheelArrayLateralOffsetM(definition) {
  const lateralOffset = Number(definition && definition.array && definition.array.zOffsetM);
  return Number.isFinite(lateralOffset) ? lateralOffset : 0;
}

function wheelLayerFromLateral(baseLateralM, finalLateralM, lateralOffsetM) {
  if (!Number.isFinite(Number(lateralOffsetM)) || Math.abs(Number(lateralOffsetM)) <= 1e-9) return 'single';
  return Math.abs(Number(finalLateralM)) < Math.abs(Number(baseLateralM)) ? 'inner' : 'outer';
}

function addScaledPosition(left, right, scale = 1) {
  return [
    Number(left[0] || 0) + Number(right[0] || 0) * scale,
    Number(left[1] || 0) + Number(right[1] || 0) * scale,
    Number(left[2] || 0) + Number(right[2] || 0) * scale
  ];
}

function scaledPosition(position, scale = 1) {
  return [
    Number(position && position[0] || 0) * scale,
    Number(position && position[1] || 0) * scale,
    Number(position && position[2] || 0) * scale
  ];
}

function lssArmFinalPosition(definition, unitCenterM, arm, facingSign, mountScale) {
  const local = scaledPosition([
    arm.localPositionM[0],
    arm.localPositionM[1],
    arm.localPositionM[2] * facingSign
  ], mountScale);
  const longitudinal = unitCenterM + local[2];
  return [
    0,
    wheelArrayHeightAtM(definition, longitudinal) + local[1],
    longitudinal
  ];
}

function lssAxleSlots(definition, unitCenterM) {
  const mountScale = Math.max(0, Number(definition && definition.mountScale) || 1);
  const facingSign = definition && definition.mountRearFacing ? -1 : 1;
  const slots = [];
  for (const arm of LSS_PART_LAYOUT.arms) {
    const armFinalPositionM = lssArmFinalPosition(definition, unitCenterM, arm, facingSign, mountScale);
    for (const axle of arm.bogie.axles) {
      const localBogie = [
        arm.bogie.localPositionM[0],
        arm.bogie.localPositionM[1],
        arm.bogie.localPositionM[2] * facingSign
      ];
      const localAxle = [
        axle.localPositionM[0],
        axle.localPositionM[1],
        axle.localPositionM[2] * facingSign
      ];
      const localPositionM = scaledPosition(addScaledPosition(localBogie, localAxle, 1), mountScale);
      const finalLongitudinalM = unitCenterM + localPositionM[2];
      slots.push({
        armIndex: arm.index,
        armName: arm.name,
        armForwardFacing: facingSign > 0 ? arm.forwardFacing : !arm.forwardFacing,
        armLocalPositionM: scaledPosition([
          arm.localPositionM[0],
          arm.localPositionM[1],
          arm.localPositionM[2] * facingSign
        ], mountScale),
        armFinalPositionM,
        bogieName: arm.bogie.name,
        bogieLocalPositionM: scaledPosition(localBogie, mountScale),
        axleIndex: axle.index,
        axleName: axle.name,
        axleLocalPositionM: scaledPosition(localAxle, mountScale),
        localPositionM,
        finalLongitudinalM,
        finalHeightM: wheelArrayHeightAtM(definition, finalLongitudinalM) + localPositionM[1]
      });
    }
  }
  return slots.sort((left, right) => left.finalLongitudinalM - right.finalLongitudinalM);
}

function trackEndpointLongitudinalLimitsM(gear) {
  const endpoints = [
    gear && gear.sprockets && gear.sprockets[0],
    gear && gear.idlers && gear.idlers[0]
  ].filter(Boolean);
  if (endpoints.length < 2) return null;
  const extents = [];
  for (const endpoint of endpoints) {
    const center = Number(endpoint && endpoint.transform && endpoint.transform.positionM[2]);
    const radius = Math.max(0, Number(endpoint && endpoint.diameterM) || 0) / 2;
    if (!Number.isFinite(center) || !Number.isFinite(radius)) return null;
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
  const count = Math.max(1, Math.round(Number(array.count) || 1));
  if (count <= 1) return null;
  const limits = trackEndpointLongitudinalLimitsM(gear);
  if (!limits) return null;
  const slots = lssAxleSlots(definition, 0);
  if (!slots.length) return null;
  const localMin = Math.min(...slots.map((slot) => Number(slot.localPositionM[2])));
  const localMax = Math.max(...slots.map((slot) => Number(slot.localPositionM[2])));
  if (![localMin, localMax].every(Number.isFinite)) return null;
  const wheelRadiusM = Math.max(0, Number(definition && definition.diameterM) || 0) / 2;
  const firstCenter = limits.min + wheelRadiusM - localMin;
  const lastCenter = limits.max - wheelRadiusM - localMax;
  if (![firstCenter, lastCenter].every(Number.isFinite) || lastCenter <= firstCenter) return null;
  const step = (lastCenter - firstCenter) / (count - 1);
  return Array.from({ length: count }, (_unused, index) => firstCenter + index * step);
}

function automaticWheelInstances(ir) {
  const gear = ir.mobility && ir.mobility.runningGear;
  const track = ir.mobility && ir.mobility.tracks && ir.mobility.tracks[0];
  if (!gear || !track || gear.trackSides.length < 2) return [];
  const result = [];
  const definitions = [
    ['sprocket', gear.sprockets[0]],
    ['idler', gear.idlers[0]],
    ['roller', track.rollersEnabled === false ? null : gear.rollers[0]],
    ['roadwheel', gear.roadwheels[0]]
  ];
  for (const side of gear.trackSides) {
    const sideX = Number(side.transform.positionM[0]);
    const sideName = sideX < 0 ? 'left' : 'right';
    const sideSign = sideX < 0 ? -1 : 1;
    for (const [kind, definition] of definitions) {
      if (!definition) continue;
      const suspensionKind = String(definition.suspensionKind || 'generic').toLowerCase();
      const wheelOffsetM = Math.max(0, Number(definition.wheelOffsetM) || 0);
      const arrayLateralOffsetM = definition.array ? wheelArrayLateralOffsetM(definition) : 0;
      // Sprocket's wheel offset moves the whole wheel station away from the
      // hull.  The wheel-array Z offset is authored in the wheel-array local
      // frame, so after left/right track mirroring its positive value points
      // toward the opposite visual layer from the old converter mapping.
      // Keep wheelOffsetM outward, but mirror zOffsetM so inner/outer wheel
      // arrays stay on the same side as in Sprocket.
      const wheelArrayLateralAxisSign = -1;
      const mirroredArrayLateralOffsetM = -arrayLateralOffsetM;
      const width = sideX + sideSign * (
        Math.abs(Number(definition.transform.positionM[0]) || 0) +
        wheelOffsetM +
        mirroredArrayLateralOffsetM
      );
      const fixedHeight = wheelArrayHeightM(definition);
      const perGroup = definition.array
        ? effectiveWheelArrayPerGroup(definition, kind)
        : 1;
      const torsionBarRoadwheel = kind === 'roadwheel' && suspensionKind === 'torsion_bar';
      const generatedLongitudinalAxleCount = torsionBarRoadwheel ? 1 : perGroup;
      const syncedVvssUngrouped = isSyncedVvssUngroupedArray(definition, kind);
      const syncedLss = kind === 'roadwheel' && suspensionKind === 'lss'
        ? syncedLssUnitCenters(definition, gear)
        : null;
      const lengths = definition.array
        ? (syncedLss ||
          (syncedVvssUngrouped
            ? syncedVvssUngroupedCenters(definition, track.contactLengthM, perGroup)
            : expandedArrayPositions(definition, track.contactLengthM)))
        : [Number(definition.transform.positionM[2])];
      const supportsPerAxle = kind === 'roadwheel' ||
        kind === 'roller' ||
        kind === 'sprocket' ||
        kind === 'idler';
      const perAxle = supportsPerAxle
        ? Math.max(1, Math.round(Number(definition.perAxle) || 1))
        : 1;
      const groupSpacing = definition.array ? Number(definition.array.spacingM) || 0 : 0;
      let pairedWheelStepM = groupSpacing;
      if (generatedLongitudinalAxleCount > 1) {
        if (syncedVvssUngrouped) pairedWheelStepM = syncedVvssUngroupedSlotStepM(definition, track.contactLengthM, perGroup);
        else if (kind === 'roadwheel') pairedWheelStepM = roadwheelLongitudinalAxleStepM(definition);
        else if (kind === 'roller') pairedWheelStepM = rollerLongitudinalAxleStepM(definition);
      }
      const interleavedLayerStepM = kind === 'roadwheel'
        ? torsionInterleavedLateralLayerStepM(definition)
        : 0;
      const pairedAxleStepM = supportsPerAxle && perAxle > 1
        ? roadwheelLateralAxleStepM(definition)
        : 0;
      if (kind === 'roadwheel' && suspensionKind === 'lss' && definition.array) {
        lengths.forEach((unitCenterM, unitIndex) => {
          const slots = lssAxleSlots(definition, unitCenterM);
          for (const [slotIndex, slot] of slots.entries()) {
            for (let wheelIndex = 0; wheelIndex < perAxle; wheelIndex += 1) {
              const axlePairOffset = (wheelIndex - (perAxle - 1) / 2) * pairedAxleStepM;
              const lateralOffset = -axlePairOffset;
              const finalLateral = width + sideSign * lateralOffset;
              const wheelLayer = Math.abs(finalLateral) < Math.abs(width) ? 'inner' : 'outer';
              const sourcePosition = [finalLateral, slot.finalHeightM, slot.finalLongitudinalM];
              result.push({
                kind,
                objectVuid: definition.objectVuid,
                partGuid: definition.partGuid || null,
                mountPartGuid: definition.mountPartGuid || null,
                suspensionKind: definition.suspensionKind || 'lss',
                mountScale: Number(definition.mountScale === null ? 1 : definition.mountScale),
                mountAssemblyLengthM: Number(definition.mountAssemblyLengthM || 0),
                mountOffsetM: Array.isArray(definition.mountOffsetM) ? [...definition.mountOffsetM] : [0, 0, 0],
                mountRearFacing: Boolean(definition.mountRearFacing),
                side: sideName,
                index: unitIndex * slots.length * perAxle + slotIndex * perAxle + wheelIndex,
                groupIndex: unitIndex,
                axleIndex: slot.axleIndex,
                wheelIndex,
                perAxle,
                sourcePosition,
                diameterM: Number(definition.diameterM),
                widthM: Number(definition.widthM),
                spacingOnAxleM: Number(definition.spacingOnAxleM || 0),
                array: {
                  ...definition.array,
                  sourcePerGroup: Number(definition.array.perGroup),
                  perGroup,
                  sourcePlacement: {
                    source: LSS_PART_LAYOUT.source,
                    startM: wheelArrayStartM(definition),
                    rawGroupCenterM: unitCenterM,
                    unitCenterM,
                    unitIndex,
                    unitFinalPositionM: [width, wheelArrayHeightAtM(definition, unitCenterM), unitCenterM],
                    groupIndex: unitIndex,
                    axleIndex: slot.axleIndex,
                    axleSlotIndex: slotIndex,
                    axleName: slot.axleName,
                    wheelIndex,
                    parentArmIndex: slot.armIndex,
                    parentArmName: slot.armName,
                    parentArmForwardFacing: slot.armForwardFacing,
                    armLocalPositionM: slot.armLocalPositionM,
                    armFinalPositionM: [width, slot.armFinalPositionM[1], slot.armFinalPositionM[2]],
                    bogieName: slot.bogieName,
                    bogieLocalPositionM: slot.bogieLocalPositionM,
                    axleLocalPositionM: slot.axleLocalPositionM,
                    localWheelPositionM: [
                      lateralOffset,
                      slot.localPositionM[1],
                      slot.localPositionM[2]
                    ],
                    longitudinalOffsetM: slot.localPositionM[2],
                    finalLongitudinalM: slot.finalLongitudinalM,
                    heightBaseM: wheelArrayHeightM(definition),
                    finalHeightM: slot.finalHeightM,
                    angleDeg: Number(definition.array.angleDeg),
                    trackSideX: sideX,
                    sideSign,
                    zOffsetM: arrayLateralOffsetM,
                    mirroredZOffsetM: mirroredArrayLateralOffsetM,
                    wheelOffsetM,
                    baseLateralM: width,
                    axlePairOffsetM: axlePairOffset,
                    mirroredAxlePairOffsetM: lateralOffset,
                    interleavedLayerOffsetM: 0,
                    lateralOffsetM: lateralOffset,
                    finalLateralM: finalLateral,
                    wheelLayer,
                    transformPositionM: Array.isArray(definition.transform && definition.transform.positionM)
                      ? [...definition.transform.positionM]
                      : null,
                    mountOffsetM: Array.isArray(definition.mountOffsetM) ? [...definition.mountOffsetM] : [0, 0, 0],
                    mountScale: Number(definition.mountScale === null ? 1 : definition.mountScale),
                    mountAssemblyLengthM: Number(definition.mountAssemblyLengthM || 0),
                    spacingMode: Number(definition.array.spacingMode),
                    spacingM: Number(definition.array.spacingM),
                    groupSpacingM: Number(definition.array.groupSpacingM),
                    perGroup,
                    perAxle
                  }
                }
              });
            }
          }
        });
        continue;
      }
      lengths.forEach((length, groupIndex) => {
        for (let axleIndex = 0; axleIndex < generatedLongitudinalAxleCount; axleIndex += 1) {
          const sourceArrayAxleIndex = torsionBarRoadwheel && perGroup > 1
            ? groupIndex % perGroup
            : axleIndex;
          const groupOffset = torsionBarRoadwheel
            ? 0
            : (axleIndex - (perGroup - 1) / 2) * pairedWheelStepM;
          const interleavedLayerOffset = torsionBarRoadwheel && perGroup > 1
            ? (sourceArrayAxleIndex - (perGroup - 1) / 2) * interleavedLayerStepM
            : (axleIndex - (perGroup - 1) / 2) * interleavedLayerStepM;
          for (let wheelIndex = 0; wheelIndex < perAxle; wheelIndex += 1) {
            const axlePairOffset = (wheelIndex - (perAxle - 1) / 2) * pairedAxleStepM;
            const mirroredAxlePairOffset = wheelArrayLateralAxisSign * axlePairOffset;
            const mirroredInterleavedLayerOffset = wheelArrayLateralAxisSign * interleavedLayerOffset;
            const lateralOffset = kind === 'roadwheel'
              ? mirroredAxlePairOffset + mirroredInterleavedLayerOffset
              : supportsPerAxle
                ? mirroredAxlePairOffset
                : groupOffset;
            const longitudinalOffset = kind === 'roadwheel' || kind === 'roller' ? groupOffset : 0;
            const finalLongitudinal = length + longitudinalOffset;
            const height = definition.array
              ? wheelInstanceHeightAtM(kind, definition, finalLongitudinal)
              : fixedHeight;
            const finalLateral = width + sideSign * lateralOffset;
            const suspensionGroupIndex = torsionBarRoadwheel
              ? groupIndex
              : groupIndex;
            const wheelLayer = wheelLayerFromLateral(width, finalLateral, lateralOffset);
            result.push({
              kind,
              objectVuid: definition.objectVuid,
              partGuid: definition.partGuid || null,
              mountPartGuid: definition.mountPartGuid || null,
              suspensionKind: definition.suspensionKind || 'generic',
              mountScale: Number(definition.mountScale === null ? 1 : definition.mountScale),
              mountAssemblyLengthM: Number(definition.mountAssemblyLengthM || 0),
              mountOffsetM: Array.isArray(definition.mountOffsetM) ? [...definition.mountOffsetM] : [0, 0, 0],
              mountRearFacing: Boolean(definition.mountRearFacing),
              side: sideName,
              index: groupIndex * generatedLongitudinalAxleCount * perAxle + axleIndex * perAxle + wheelIndex,
              groupIndex: suspensionGroupIndex,
              sourceArrayGroupIndex: groupIndex,
              axleIndex: sourceArrayAxleIndex,
              wheelIndex,
              perAxle,
              sourcePosition: [finalLateral, height, finalLongitudinal],
              diameterM: Number(definition.diameterM),
              widthM: Number(definition.widthM),
              spacingOnAxleM: Number(definition.spacingOnAxleM || 0),
              array: definition.array ? {
                ...definition.array,
                sourcePerGroup: Number(definition.array.perGroup),
                perGroup,
                sourcePlacement: {
                  startM: wheelArrayStartM(definition),
                  rawGroupCenterM: length,
                  groupIndex,
                  suspensionGroupIndex,
                  axleIndex: sourceArrayAxleIndex,
                  generatedAxleIndex: axleIndex,
                  generatedLongitudinalAxleCount,
                  wheelIndex,
                  longitudinalOffsetM: longitudinalOffset,
                  finalLongitudinalM: finalLongitudinal,
                  heightBaseM: wheelArrayHeightM(definition),
                  finalHeightM: height,
                  angleDeg: Number(definition.array.angleDeg),
                  trackSideX: sideX,
                  sideSign,
                  zOffsetM: arrayLateralOffsetM,
                  mirroredZOffsetM: mirroredArrayLateralOffsetM,
                  wheelOffsetM,
                  baseLateralM: width,
                  axlePairOffsetM: axlePairOffset,
                  mirroredAxlePairOffsetM: mirroredAxlePairOffset,
                  interleavedLayerOffsetM: interleavedLayerOffset,
                  mirroredInterleavedLayerOffsetM: mirroredInterleavedLayerOffset,
                  lateralOffsetM: lateralOffset,
                  finalLateralM: finalLateral,
                  wheelLayer,
                  transformPositionM: Array.isArray(definition.transform && definition.transform.positionM)
                    ? [...definition.transform.positionM]
                    : null,
                  mountOffsetM: Array.isArray(definition.mountOffsetM) ? [...definition.mountOffsetM] : [0, 0, 0],
                  mountScale: Number(definition.mountScale === null ? 1 : definition.mountScale),
                  mountAssemblyLengthM: Number(definition.mountAssemblyLengthM || 0),
                  spacingMode: Number(definition.array.spacingMode),
                  spacingM: Number(definition.array.spacingM),
                  groupSpacingM: Number(definition.array.groupSpacingM),
                  perGroup,
                  perAxle
                }
              } : null
            });
          }
        }
      });
    }
  }
  return result;
}

function sprocketTrackEnvelope(ir) {
  const gear = ir.mobility.runningGear;
  const belt = ir.mobility.trackBelts[0];
  const sprocket = gear.sprockets[0];
  const idler = gear.idlers[0];
  const wheels = automaticWheelInstances(ir);
  if (!sprocket || !idler || !belt || !wheels.length) {
    throw new Error('Vehicle IR lacks complete Sprocket running-gear geometry.');
  }
  const lengthMin = Math.min(
    Number(sprocket.transform.positionM[2]) - sprocket.diameterM / 2,
    Number(idler.transform.positionM[2]) - idler.diameterM / 2
  );
  const lengthMax = Math.max(
    Number(sprocket.transform.positionM[2]) + sprocket.diameterM / 2,
    Number(idler.transform.positionM[2]) + idler.diameterM / 2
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

function buildAutomaticVanillaRunningGearFragment(gohInstall, ir, gemScale, profileId = 't35auto') {
  const profile = AUTOMATIC_RUNNING_GEAR_PROFILES[profileId];
  if (!profile) throw new Error(`Unknown automatic running-gear profile: ${profileId}`);
  const archivePath = path.join(path.resolve(gohInstall), profile.archiveRelativePath);
  const archive = new PakArchive(archivePath);
  try {
    const absolute = (fileName) => `/entity/${profile.sourceDirectory}/${fileName}`;
    const entry = (fileName) => `${profile.sourceDirectory}/${fileName}`;
    const envelope = sprocketTrackEnvelope(ir);
    const gear = ir.mobility.runningGear;
    const clearanceM = Number(ir.physical && ir.physical.dimensionsM.groundClearance) || 0;
    const runningGearGroundOffsetM = -envelope.heightMin;
    const hullLiftGem = clearanceM * gemScale;
    const trackTarget = {
      length: envelope.lengthM * gemScale,
      width: envelope.widthM * gemScale,
      height: envelope.heightM * gemScale,
      centerX: envelope.centerLengthM * gemScale,
      centerZ: (envelope.heightM * gemScale) / 2
    };
    const references = [];
    const blocks = [];
    for (const side of gear.trackSides) {
      const sideName = Number(side.transform.positionM[0]) < 0 ? 'left' : 'right';
      const fileName = profile.trackFiles[sideName];
      const sourceBounds = readBounds(archive, entry(fileName));
      const scales = [
        trackTarget.length / sourceBounds.size[0],
        trackTarget.width / sourceBounds.size[1],
        trackTarget.height / sourceBounds.size[2]
      ];
      const centerY = Number(side.transform.positionM[0]) * gemScale;
      blocks.push(boneWithVolume(
        `s2g_track_${sideName}`,
        matrix34([
          [scales[0], 0, 0],
          [0, scales[1], 0],
          [0, 0, scales[2]]
        ], [trackTarget.centerX, centerY, trackTarget.centerZ]),
        absolute(fileName)
      ));
      references.push(entry(fileName));
    }

    const wheelInstances = automaticWheelInstances(ir);
    for (const wheel of wheelInstances) {
      const fileName = profile.wheelFiles[wheel.kind][wheel.side];
      const sourceBounds = readBounds(archive, entry(fileName));
      const targetDiameter = wheel.diameterM * gemScale;
      const targetWidth = wheel.widthM * gemScale;
      const diameterScale = targetDiameter / Math.max(sourceBounds.size[0], sourceBounds.size[1]);
      const widthScale = targetWidth / sourceBounds.size[2];
      const position = [
        wheel.sourcePosition[2] * gemScale,
        wheel.sourcePosition[0] * gemScale,
        (wheel.sourcePosition[1] + runningGearGroundOffsetM) * gemScale
      ];
      blocks.push(boneWithVolume(
        `s2g_${wheel.kind}_${wheel.side}_${wheel.index}`,
        matrix34([
          [diameterScale, 0, 0],
          [0, 0, -widthScale],
          [0, diameterScale, 0]
        ], position),
        absolute(fileName),
        `id=track${wheel.side};`
      ));
      references.push(entry(fileName));
    }
    const missing = [...new Set(references)].filter((reference) => !archive.has(reference));
    if (missing.length) throw new Error(`Missing automatic running-gear asset: ${missing[0]}`);
    return {
      profile: {
        id: profile.id,
        archivePath,
        sourceDirectory: profile.sourceDirectory,
        automaticPlacement: true,
        gemScale,
        groundClearanceM: clearanceM,
        runningGearGroundOffsetM,
        hullLiftGem,
        envelope,
        trackTarget,
        wheelCount: wheelInstances.length
      },
      fragment: [
        '{bone "s2g_automatic_running_gear"',
        ...blocks.map((block) => indent(block, '  ')),
        '}'
      ].join('\n'),
      references,
      hullLiftGem
    };
  } finally {
    archive.close();
  }
}

function buildVanillaRunningGearFragment(gohInstall, profileId = 't35') {
  const profile = RUNNING_GEAR_PROFILES[profileId];
  if (!profile) throw new Error(`Unknown vanilla running-gear profile: ${profileId}`);
  const archivePath = path.join(path.resolve(gohInstall), profile.archiveRelativePath);
  const archive = new PakArchive(archivePath);
  try {
    const modelEntry = `${profile.sourceDirectory}/${profile.modelFile}`;
    const source = archive.readText(modelEntry);
    const blocksBySide = { l: [], r: [] };
    for (const side of ['l', 'r']) {
      for (const number of profile.directWheelNames) {
        blocksBySide[side].push(extractNamedBone(source, `wheel${side}${number}`));
      }
      blocksBySide[side].push(extractNamedBone(source, `wheels${side}`));
    }
    const converted = Object.fromEntries(Object.entries(blocksBySide).map(([side, blocks]) => [
      side,
      blocks.map((block) => absoluteVolumeViews(block, profile.sourceDirectory))
    ]));
    const [x, y, z] = profile.rootPosition;
    const outboard = Number(profile.outboardOffset) || 0;
    const sideFragment = (side, offset) => [
      `  {bone "s2g_vanilla_running_gear_${side === 'l' ? 'left' : 'right'}"`,
      `    {Position 0 ${offset} 0}`,
      ...converted[side].map((block) => indent(block, '    ')),
      '  }'
    ];
    const fragment = [
      '{bone "s2g_vanilla_running_gear"',
      `  {Position ${x} ${y} ${z}}`,
      ...sideFragment('l', outboard),
      ...sideFragment('r', -outboard),
      '}'
    ].join('\n');
    const references = referencedVolumeViews(fragment);
    const missing = references.filter((entry) => !archive.has(entry));
    if (missing.length) throw new Error(`Missing vanilla running-gear asset: ${missing[0]}`);
    return {
      profile: {
        id: profile.id,
        archivePath,
        modelEntry,
        sourceDirectory: profile.sourceDirectory,
        rootPosition: [...profile.rootPosition],
        trackBounds: profile.trackBounds,
        outboardOffset: outboard
      },
      fragment,
      references
    };
  } finally {
    archive.close();
  }
}

module.exports = {
  RUNNING_GEAR_PROFILES,
  AUTOMATIC_RUNNING_GEAR_PROFILES,
  extractBraceBlock,
  extractNamedBone,
  absoluteVolumeViews,
  referencedVolumeViews,
  roadwheelLongitudinalAxleStepM,
  roadwheelLateralAxleStepM,
  wheelArrayHeightAtM,
  wheelArrayLateralOffsetM,
  automaticWheelInstances,
  sprocketTrackEnvelope,
  buildVanillaRunningGearFragment,
  buildAutomaticVanillaRunningGearFragment
};
