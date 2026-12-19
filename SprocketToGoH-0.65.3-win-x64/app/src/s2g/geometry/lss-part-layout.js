'use strict';

// Sprocket authoritative source:
// Sprocket_Data/StreamingAssets/Parts/leafSpringSuspensionPart.json
//
// The bogie objects are root-level suspension objects, while each axle object
// is parented to its bogie object.  Wheel centres therefore use:
//   unit centre + bogie local Z + axle local Z
// Arm local positions are used for the visible arm meshes, not for the wheel
// centre chain.
const LSS_PART_LAYOUT = {
  source: 'Sprocket_Data/StreamingAssets/Parts/leafSpringSuspensionPart.json',
  arms: [
    {
      index: 0,
      name: 'rearArm',
      forwardFacing: false,
      localPositionM: [0, 0, -0.115],
      bogie: {
        name: 'rearBogie',
        localPositionM: [0, -0.086419, -0.393],
        axles: [
          { index: 0, name: 'rearBogieRearAxle', localPositionM: [0, -0.090581, -0.198297] },
          { index: 1, name: 'rearBogieFrontAxle', localPositionM: [0, -0.090581, 0.198297] }
        ]
      }
    },
    {
      index: 1,
      name: 'frontArm',
      forwardFacing: true,
      localPositionM: [0, 0, 0.115],
      bogie: {
        name: 'frontBogie',
        localPositionM: [0, -0.086419, 0.393],
        axles: [
          { index: 2, name: 'frontBogieRearAxle', localPositionM: [0, -0.090581, -0.198297] },
          { index: 3, name: 'frontBogieFrontAxle', localPositionM: [0, -0.090581, 0.198297] }
        ]
      }
    }
  ]
};

function lssAxleLongitudinalOffsetsM(options = {}) {
  const mountScale = Math.max(0, Number(options.mountScale) || 1);
  const facingSign = options.mountRearFacing ? -1 : 1;
  const offsets = [];
  for (const arm of LSS_PART_LAYOUT.arms) {
    const bogieZ = Number(arm.bogie.localPositionM[2]) * facingSign;
    for (const axle of arm.bogie.axles) {
      offsets.push((bogieZ + Number(axle.localPositionM[2]) * facingSign) * mountScale);
    }
  }
  return offsets.sort((left, right) => left - right);
}

function lssAxleLongitudinalExtentsM(options = {}) {
  const offsets = lssAxleLongitudinalOffsetsM(options);
  if (!offsets.length) return null;
  const minM = offsets[0];
  const maxM = offsets[offsets.length - 1];
  return {
    source: LSS_PART_LAYOUT.source,
    minM,
    maxM,
    spanM: maxM - minM,
    offsetsM: offsets
  };
}

module.exports = {
  LSS_PART_LAYOUT,
  lssAxleLongitudinalOffsetsM,
  lssAxleLongitudinalExtentsM
};
