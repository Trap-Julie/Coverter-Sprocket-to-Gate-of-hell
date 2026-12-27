'use strict';

const fs = require('fs');
const path = require('path');
const { calculateBounds } = require('../sprocket/geometry');
const { compileSuspension, mean:meanPoint, sub:relativeTo } = require('./suspension');
const { encodeEply } = require('../goh/eply');
const { loadSprocketCatalog } = require('../sprocket/addressables-catalog');
const { loadPartRegistry, requirePart, sprocketDataDirectory } = require('../sprocket/part-registry');
const { extractAddressableMesh } = require('../sprocket/assetstudio-extractor');
const { parseObjFile, normalize, ensureGemWinding } = require('./obj-mesh');
const {
  automaticWheelInstances,
  runningGearMountAnchorPositionGem,
  buildSprocketRunningGearLayout,
  runningGearComparisonReport
} = require('./sprocket-running-gear-layout');
const {
  collectPartModels,
  transformPartModelMesh,
  mergePartModelMeshes
} = require('./sprocket-part-models');
const { exportSprocketPartMaterial } = require('./sprocket-materials');
const { addMeshTangents } = require('./mesh-tangents');

function supportTrackPath(circles, sampleCount = 1440) {
  if (!Array.isArray(circles) || circles.length < 2) {
    throw new Error('Sprocket track path requires at least two wheels.');
  }
  const points = [];
  for (let index = 0; index < sampleCount; index += 1) {
    const angle = (index / sampleCount) * Math.PI * 2;
    const normal = [Math.cos(angle), Math.sin(angle)];
    let selected = circles[0];
    let support = -Infinity;
    for (const circle of circles) {
      const value = circle.center[0] * normal[0] + circle.center[1] * normal[1] + circle.radius;
      if (value > support) {
        selected = circle;
        support = value;
      }
    }
    const point = [
      selected.center[0] + selected.radius * normal[0],
      selected.center[1] + selected.radius * normal[1]
    ];
    const previous = points[points.length - 1];
    if (!previous || Math.hypot(point[0] - previous[0], point[1] - previous[1]) > 1e-7) points.push(point);
  }
  if (points.length < 3) throw new Error('Sprocket track path is degenerate.');
  return points;
}

function appendUniquePoint(points, point, epsilon = 1e-7) {
  const previous = points[points.length - 1];
  if (!previous || Math.hypot(point[0] - previous[0], point[1] - previous[1]) > epsilon) {
    points.push(point);
  }
}

function arcPoints(circle, startAngle, endAngle, steps) {
  return Array.from({ length: steps + 1 }, (_unused, index) => {
    const fraction = index / steps;
    const angle = startAngle + (endAngle - startAngle) * fraction;
    return [
      circle.center[0] + circle.radius * Math.cos(angle),
      circle.center[1] + circle.radius * Math.sin(angle)
    ];
  });
}

function uniqueCircles(circles) {
  const seen = new Set();
  return circles.filter((circle) => {
    const key = [
      circle.kind || 'wheel',
      circle.index === undefined ? '' : circle.index,
      Number(circle.center && circle.center[0]).toFixed(6),
      Number(circle.center && circle.center[1]).toFixed(6),
      Number(circle.radius).toFixed(6)
    ].join(':');
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function wheelGuidedTrackPath(circles, arcSampleCount = 18) {
  const valid = (circles || []).filter((circle) =>
    circle &&
    Array.isArray(circle.center) &&
    circle.center.length >= 2 &&
    circle.center.every((value) => Number.isFinite(Number(value))) &&
    Number.isFinite(Number(circle.radius)) &&
    Number(circle.radius) > 0
  ).map((circle) => ({
    ...circle,
    center: [Number(circle.center[0]), Number(circle.center[1])],
    radius: Number(circle.radius),
    kind: String(circle.kind || '')
  }));
  if (valid.length < 2) return null;
  if (!valid.some((circle) => ['sprocket', 'idler', 'roller', 'roadwheel'].includes(circle.kind))) return null;

  const sortedByLength = [...valid].sort((left, right) => left.center[0] - right.center[0]);
  const rear = sortedByLength[0];
  const front = sortedByLength[sortedByLength.length - 1];
  if (Math.abs(front.center[0] - rear.center[0]) <= 1e-6) return null;

  const roadwheels = valid.filter((circle) => circle.kind === 'roadwheel');
  const rollers = valid.filter((circle) => circle.kind === 'roller');
  const lower = uniqueCircles([rear, ...(roadwheels.length ? roadwheels : []), front])
    .sort((left, right) => left.center[0] - right.center[0]);
  const upper = uniqueCircles([front, ...(rollers.length ? rollers : []), rear])
    .sort((left, right) => right.center[0] - left.center[0]);
  if (lower.length < 2 || upper.length < 2) return null;

  // The lower run is taut. Underneath a raised idler the old route joined
  // the lowest point of each circle, cut through the wheel, then doubled back.
  // Sweep the support direction through the lower half-plane instead. A
  // change of supporting wheel produces the external common tangent.
  const points = [];
  const steps=Math.max(360,arcSampleCount*40);
  for(let i=0;i<=steps;i++){
    const angle=Math.PI*(1+i/steps),nx=Math.cos(angle),nz=Math.sin(angle);
    let best=-Infinity,contact;
    for(const wheel of lower){
      const value=wheel.center[0]*nx+wheel.center[1]*nz+wheel.radius;
      if(value>best){best=value;contact=wheel;}
    }
    appendUniquePoint(points,[contact.center[0]+nx*contact.radius,contact.center[1]+nz*contact.radius]);
  }
  // Keep the original route across the return rollers.
  for(const p of arcPoints(front,0,Math.PI/2,arcSampleCount))appendUniquePoint(points,p);
  for(const circle of upper)appendUniquePoint(points,[circle.center[0],circle.center[1]+circle.radius]);
  for(const p of arcPoints(rear,Math.PI/2,Math.PI,arcSampleCount))appendUniquePoint(points,p);
  const closingDistance = Math.hypot(
    points[0][0] - points[points.length - 1][0],
    points[0][1] - points[points.length - 1][1]
  );
  if (points.length < 4 || closingDistance > Math.max(rear.radius, front.radius) * 0.05) return null;
  return points;
}

function sprocketTrackPath(circles, sampleCount = 1440) {
  return wheelGuidedTrackPath(circles) || supportTrackPath(circles, sampleCount);
}

function closedPolylineMetrics(points) {
  const segments = [];
  let perimeter = 0;
  for (let index = 0; index < points.length; index += 1) {
    const start = points[index];
    const end = points[(index + 1) % points.length];
    const length = Math.hypot(end[0] - start[0], end[1] - start[1]);
    if (length <= 1e-9) continue;
    segments.push({ start, end, length, offset: perimeter });
    perimeter += length;
  }
  return { segments, perimeter };
}

function sampleClosedPolyline(metrics, distance) {
  const normalizedDistance = ((distance % metrics.perimeter) + metrics.perimeter) % metrics.perimeter;
  const segment = metrics.segments.find((candidate) => normalizedDistance <= candidate.offset + candidate.length) ||
    metrics.segments[metrics.segments.length - 1];
  const fraction = Math.max(0, Math.min(1, (normalizedDistance - segment.offset) / segment.length));
  const tangent = normalize([
    segment.end[0] - segment.start[0],
    segment.end[1] - segment.start[1]
  ]);
  return {
    point: [
      segment.start[0] + (segment.end[0] - segment.start[0]) * fraction,
      segment.start[1] + (segment.end[1] - segment.start[1]) * fraction
    ],
    tangent,
    outward: [tangent[1], -tangent[0]]
  };
}

function wheelMeshFromObj(source, wheel, partInfo, gemScale, material, options = {}) {
  const bounds = calculateBounds(source.vertices.map((vertex) => vertex.position));
  const widthCenter = (bounds.min[2] + bounds.max[2]) / 2;
  const radialScale = Number(wheel.diameterM) / (Number(partInfo.diameter) / 1000);
  const widthScale = Number(wheel.widthM) / (Number(partInfo.width) / 1000);
  if (![radialScale, widthScale].every((value) => Number.isFinite(value) && value > 0)) {
    throw new Error(`Invalid Sprocket wheel scaling for ${wheel.kind}.`);
  }
  const mesh = {
    material,
    vertices: source.vertices.map((vertex) => {
      const bodyPosition = [
        vertex.position[0] * radialScale * gemScale,
        // Sprocket wheel meshes are authored with the inner face on the
        // positive local-width side.  Keep that sign before left/right
        // mirroring so the detailed inner face stays towards the chassis on
        // both sides instead of being turned outward.
        (vertex.position[2] - widthCenter) * widthScale * gemScale,
        vertex.position[1] * radialScale * gemScale
      ];
      const bodyNormal = normalize([
        vertex.normal[0] / radialScale,
        vertex.normal[2] / widthScale,
        vertex.normal[1] / radialScale
      ]);
      const localPosition = [bodyPosition[0], -bodyPosition[2], bodyPosition[1]];
      const localNormal = normalize([bodyNormal[0], -bodyNormal[2], bodyNormal[1]]);
      if (options.mirrorLateral) {
        localPosition[2] *= -1;
        localNormal[2] *= -1;
      }
      return {
        // GoH revolute bones rotate around local Z. This basis maps local Z to
        // the vehicle's transverse Y axis while preserving the static pose.
        position: localPosition,
        normal: localNormal,
        uv: [...vertex.uv]
      };
    }),
    indices: [...source.indices]
  };
  ensureGemWinding(mesh);
  addMeshTangents(mesh);
  return { mesh, radialScale, widthScale, sourceBounds: bounds };
}

function groupRoadwheelsForSuspension(instances) {
  const result = { left: [], right: [] };
  for (const side of ['left', 'right']) {
    const groups = new Map();
    const wheels = instances.filter((wheel) => wheel.side === side && wheel.kind === 'roadwheel');
    for (const [fallbackIndex, wheel] of wheels.entries()) {
      const groupIndex = Number.isFinite(Number(wheel.groupIndex))
        ? Number(wheel.groupIndex)
        : fallbackIndex;
      if (!groups.has(groupIndex)) groups.set(groupIndex, []);
      groups.get(groupIndex).push(wheel);
    }
    result[side] = [...groups.entries()]
      .sort(([left], [right]) => left - right)
      .map(([, group]) => group.sort((left, right) =>
        Number(left.axleIndex || 0) - Number(right.axleIndex || 0) ||
        Number(left.wheelIndex || 0) - Number(right.wheelIndex || 0) ||
        Number(left.index || 0) - Number(right.index || 0)
      ));
  }
  return result;
}

function clamp(value, minimum, maximum) {
  return Math.max(minimum, Math.min(maximum, Number(value)));
}

function sprocketSuspensionProfile(ir) {
  const source = ir && ir.mobility && ir.mobility.suspension;
  const targetAngleDeg = Number(source && source.targetAngleDeg);
  const armLengthRaw = Number(source && source.armLengthRaw);
  const damperRaw = Number(source && source.damperRaw);
  const hasArmLength = Number.isFinite(armLengthRaw) && armLengthRaw > 0;
  const hasTargetAngle = Number.isFinite(targetAngleDeg);
  const hasDamper = Number.isFinite(damperRaw) && damperRaw > 0;
  const armLengthM = hasArmLength ? armLengthRaw / 1000 : null;
  const angleRadians = (hasTargetAngle ? targetAngleDeg : 0) * Math.PI / 180;
  const projectedTravelM = hasArmLength
    ? armLengthM * Math.abs(Math.cos(angleRadians))
    : 0.08;
  const travelM = clamp(projectedTravelM, 0.03, 0.16);
  const responseSpeed = hasDamper ? clamp(1500 / damperRaw, 0.05, 0.3) : 0.15;
  return {
    source: source ? 'Sprocket suspension component' : 'safe fallback',
    sourceVersion: source && source.sourceVersion || null,
    targetAngleDeg: hasTargetAngle ? targetAngleDeg : null,
    armLengthRaw: hasArmLength ? armLengthRaw : null,
    armLengthM,
    coil: source?.coil || null,
    damperRaw: hasDamper ? damperRaw : null,
    upTravelLimitRaw: Number.isFinite(Number(source && source.upTravelLimitRaw))
      ? Number(source.upTravelLimitRaw)
      : null,
    limitsM: [-travelM, travelM],
    responseSpeed,
    mapping: {
      grouping: 'Torsion Bar Grouped reconstructs Sprocket station groups; non-Grouped torsion and other suspensions keep their existing expansion policy',
      travel: hasArmLength
        ? 'armLength(mm) / 1000 * abs(cos(targetAngle)), clamped to GoH 0.03..0.16 m'
        : 'fallback 0.08 m',
      response: hasDamper
        ? '1500 / damper, clamped to GoH 0.05..0.30'
        : 'fallback 0.15',
      upTravelLimit: 'preserved only; Sprocket version-dependent raw unit is not applied'
    }
  };
}

function wheelMountSourceAxisScale(model, sourceBounds, wheel, suspension = null) {
  const scale = [1, 1, 1];
  const torsionBar = (model && model.drivenBy || []).find((driver) => driver.type === 'torsionBar');
  if (torsionBar) {
    const sizes = sourceBounds.size.map(Number);
    const lengthAxis = sizes.indexOf(Math.max(...sizes));
    const partScale = Number(wheel && wheel.mountScale || 1);
    const authoredLengthM = Math.max(
      0.04,
      Number(suspension && suspension.torsionBarLengthM) ||
      Number(torsionBar.info && torsionBar.info.modelLength) / 1000 ||
      Number(wheel && wheel.widthM) ||
      0
    );
    const wheelLateralM = Array.isArray(wheel && wheel.sourcePosition)
      ? Math.abs(Number(wheel.sourcePosition[0]))
      : NaN;
    const wheelHalfWidthM = Math.max(0, Number(wheel && wheel.widthM) || 0) / 2;
    // A Sprocket torsion-bar station owns one wheel on one side.  The authored
    // torsionBar.length describes the part data, but the visible GEM mount must
    // not become a full-width axle with an implied wheel at the opposite end.
    // When the wheel side is known, cap the rendered bar to the usable one-side
    // span from the wheel towards the chassis centreline, without touching the
    // already-correct longitudinal wheel placement.
    const singleSideLengthM = Number.isFinite(wheelLateralM) && wheelLateralM > 0
      ? Math.max(0.04, wheelLateralM - wheelHalfWidthM)
      : null;
    const targetLengthM = singleSideLengthM
      ? Math.min(authoredLengthM, singleSideLengthM)
      : authoredLengthM;
    const targetDiameterM = Math.max(
      0.008,
      Number(suspension && suspension.torsionBarDiameterM) ||
      Number(torsionBar.info && torsionBar.info.modelDiameter) / 1000 ||
      Math.min(Number(wheel && wheel.diameterM || 0.2) * 0.08, 0.03)
    );
    sizes.forEach((size, axis) => {
      if (!Number.isFinite(size) || size <= 0) return;
      const target = axis === lengthAxis ? targetLengthM : targetDiameterM;
      scale[axis] = target / (size * partScale);
    });
    return {
      scale,
      role: singleSideLengthM ? 'scaled_torsion_bar_single_side' : 'scaled_torsion_bar',
      targetLengthM,
      authoredLengthM,
      singleSideLengthM,
      targetDiameterM,
      sourceModelLengthRaw: Number(torsionBar.info && torsionBar.info.modelLength),
      sourceModelDiameterRaw: Number(torsionBar.info && torsionBar.info.modelDiameter)
    };
  }
  const suspensionArm = (model && model.drivenBy || []).find((driver) => driver.type === 'suspensionArm');
  if (suspensionArm) {
    if (suspensionArm.info && suspensionArm.info.lockArmScale === true) {
      return {
        scale,
        role: 'locked_suspension_arm',
        sourceScalePivot: null,
        sourceModelArmLengthRaw: Number(suspensionArm.info && suspensionArm.info.modelArmLength),
        sourceAxleOffsetRaw: Number(suspensionArm.info && suspensionArm.info.axleOffset),
        sourceForwardFacing: suspensionArm.info && suspensionArm.info.forwardFacing === true
      };
    }
    const sizes = sourceBounds.size.map(Number);
    const lengthAxis = sizes.indexOf(Math.max(...sizes));
    const partScale = Number(wheel && wheel.mountScale || 1);
    const targetLengthM = Math.max(
      0.02,
      Number(suspension && suspension.armLengthRaw) / 1000 ||
      Number(suspensionArm.info && suspensionArm.info.modelArmLength) / 1000 ||
      0
    );
    const sourceModelArmLengthM =
      Number(suspensionArm.info && suspensionArm.info.modelArmLength) / 1000 ||
      Number(sizes[lengthAxis]);
    if (
      Number.isFinite(sourceModelArmLengthM) &&
      sourceModelArmLengthM > 0 &&
      Number.isFinite(targetLengthM) &&
      targetLengthM > 0
    ) {
      scale[lengthAxis] = targetLengthM / (sourceModelArmLengthM * partScale);
    }
    return {
      scale,
      role: 'scaled_suspension_arm',
      targetLengthM,
      sourceScalePivot: [0, 0, 0],
      sourceModelArmLengthRaw: Number(suspensionArm.info && suspensionArm.info.modelArmLength),
      sourceAxleOffsetRaw: Number(suspensionArm.info && suspensionArm.info.axleOffset),
      sourceForwardFacing: suspensionArm.info && suspensionArm.info.forwardFacing === true
    };
  }
  const axleRod = (model && model.drivenBy || []).find((driver) => driver.type === 'axleRod');
  if (!axleRod) return { scale, role: 'authored_model' };
  const sizes = sourceBounds.size.map(Number);
  const lengthAxis = sizes.indexOf(Math.max(...sizes));
  const partScale = Number(wheel.mountScale || 1);
  const targetLengthM = Math.max(0.04, Number(wheel.widthM));
  const targetDiameterM = Math.max(0.015, Math.min(
    Number(wheel.diameterM) * 0.18,
    Number(wheel.widthM) * 0.2
  ));
  sizes.forEach((size, axis) => {
    if (!Number.isFinite(size) || size <= 0) return;
    const target = axis === lengthAxis ? targetLengthM : targetDiameterM;
    scale[axis] = target / (size * partScale);
  });
  return {
    scale,
    role: 'scaled_axle_rod',
    targetLengthM,
    targetDiameterM,
    sourceModelLengthRaw: Number(axleRod.info && axleRod.info.modelLength),
    sourceModelRadiusRaw: Number(axleRod.info && axleRod.info.modelRadius)
  };
}

function wheelMountMaximumRadiusM(model) {
  const wheelMount = (model && model.drivenBy || []).find((driver) =>
    driver.type === 'wheelMount' && driver.info
  );
  const raw = Number(wheelMount && wheelMount.info && wheelMount.info.maxWheelRadius);
  if (!Number.isFinite(raw) || raw <= 0) return null;
  return raw > 5 ? raw / 1000 : raw;
}

function isRearFacingVvssRoadwheel(wheel) {
  return wheel &&
    String(wheel.kind || '').toLowerCase() === 'roadwheel' &&
    String(wheel.suspensionKind || '').toLowerCase() === 'vvss' &&
    Boolean(wheel.mountRearFacing);
}

function roadwheelSuspensionVisualOffsetGem(model, wheel, gemScale, partMaximumRadiusM = null) {
  if (!model || !wheel || wheel.kind !== 'roadwheel') return { offset: 0, reason: null };
  const suspensionKind = String(wheel.suspensionKind || '').toLowerCase();
  if (suspensionKind === 'lss' || suspensionKind === 'torsion_bar') {
    return {
      offset: 0,
      reason: `${wheel.suspensionKind} keeps authored Sprocket suspension vertical offsets without extra wheel-radius lift`
    };
  }
  const driverTypes = new Set((model.drivenBy || []).map((driver) => driver.type));
  if (!driverTypes.has('wheelMount') && !driverTypes.has('suspensionArm')) {
    return { offset: 0, reason: null };
  }
  const maximumRadiusM = wheelMountMaximumRadiusM(model) ||
    (Number.isFinite(Number(partMaximumRadiusM)) && Number(partMaximumRadiusM) > 0
      ? Number(partMaximumRadiusM)
      : null);
  const mountScale = Number(wheel.mountScale || 1);
  const wheelRadiusM = Number(wheel.diameterM) / 2;
  const offsetM = Math.max(maximumRadiusM ? maximumRadiusM * mountScale : 0, wheelRadiusM);
  if (!Number.isFinite(offsetM) || offsetM <= 0) return { offset: 0, reason: null };
  return {
    offset: offsetM * Number(gemScale),
    reason: `roadwheel ${[...driverTypes].join('+')} lifted by wheelMount.maxWheelRadius`
  };
}

function alignAxleRodInward(mesh, side) {
  const bounds = calculateBounds(mesh.vertices.map((vertex) => vertex.position));
  // After the Unity -> GEM handedness conversion, the vehicle's left side is
  // positive GEM Y. Inward therefore points towards negative Y on the left
  // and positive Y on the right.
  const lateralOffsetGem = side === 'left' ? -bounds.max[1] : -bounds.min[1];
  for (const vertex of mesh.vertices) vertex.position[1] += lateralOffsetGem;
  return { lateralOffsetGem, bounds: calculateBounds(mesh.vertices.map((vertex) => vertex.position)) };
}

function centerMountBetweenPairedRoadwheels(mesh) {
  const bounds = calculateBounds(mesh.vertices.map((vertex) => vertex.position));
  const center = (Number(bounds.min[1]) + Number(bounds.max[1])) / 2;
  const lateralOffsetGem = Number.isFinite(center) ? -center : 0;
  for (const vertex of mesh.vertices) vertex.position[1] += lateralOffsetGem;
  return { lateralOffsetGem, bounds: calculateBounds(mesh.vertices.map((vertex) => vertex.position)) };
}

function mountHasVisibleSuspension(models) {
  return (models || []).some((model) =>
    (model.drivenBy || []).some((driver) => driver.type === 'wheelMount' || driver.type === 'suspensionArm')
  );
}

function modelHasDriverType(model, type) {
  return (model && model.drivenBy || []).some((driver) => driver.type === type);
}

function mountHasDriverType(models, type) {
  return (models || []).some((model) => modelHasDriverType(model, type));
}

function effectiveWheelMountRearFacing(wheel) {
  const kind = String(wheel && wheel.kind || '').toLowerCase();
  const suspensionKind = String(wheel && wheel.suspensionKind || '').toLowerCase();
  if (kind === 'roller') return false;
  if (kind === 'roadwheel') {
    // Torsion supports always face inboard. Rear-facing must never swap the hull and wheel sides.
    if (suspensionKind === 'torsion_bar') return false;
    if (suspensionKind === 'lss') return false;
    if (suspensionKind === 'vvss') return Boolean(wheel && wheel.mountRearFacing);
    if (suspensionKind === 'hvss') return false;
  }
  return Boolean(wheel && wheel.mountRearFacing);
}

function wheelMountRearFacingAxis(model, wheel) {
  const suspensionKind = String(wheel && wheel.suspensionKind || '').toLowerCase();
  if (suspensionKind === 'torsion_bar') return 'lateral';
  if (suspensionKind === 'christie') return 'vertical';
  if (isRearFacingVvssRoadwheel(wheel) && modelHasDriverType(model, 'suspensionArm')) return 'vertical';
  if (modelHasDriverType(model, 'suspensionArm')) {
    return 'axle';
  }
  return 'vertical';
}

function keepAuthoredMountAlignment(mesh) {
  return {
    lateralOffsetGem: 0,
    bounds: calculateBounds(mesh.vertices.map((vertex) => vertex.position))
  };
}

function transformedTrackLink(source, placement, scales, gemScale, material) {
  const { tangent, outward, point } = placement;
  const mesh = {
    material,
    vertices: source.vertices.map((vertex) => {
      const width = -vertex.position[0] * scales.width;
      const outwardDistance = vertex.position[1] * scales.thickness;
      const length = vertex.position[2] * scales.length;
      return {
        position: [
          (point[0] + tangent[0] * length + outward[0] * outwardDistance) * gemScale,
          width * gemScale,
          (point[1] + tangent[1] * length + outward[1] * outwardDistance) * gemScale
        ],
        normal: normalize([
          tangent[0] * (vertex.normal[2] / scales.length) +
            outward[0] * (vertex.normal[1] / scales.thickness),
          -vertex.normal[0] / scales.width,
          tangent[1] * (vertex.normal[2] / scales.length) +
            outward[1] * (vertex.normal[1] / scales.thickness)
        ]),
        uv: [...vertex.uv]
      };
    }),
    indices: [...source.indices]
  };
  mesh.trackPointM = [...point];
  ensureGemWinding(mesh);
  return mesh;
}

function mergeMeshes(meshes, material, zOffset = 0) {
  const vertices = [];
  const indices = [];
  for (const mesh of meshes) {
    const base = vertices.length;
    for (const vertex of mesh.vertices) vertices.push({
      position: [vertex.position[0], vertex.position[1], vertex.position[2] + zOffset],
      normal: [...vertex.normal],
      uv: [...vertex.uv],
      ...(vertex.skinWeight === undefined ? {} : {
        skinWeight: vertex.skinWeight,
        boneIndices: [...vertex.boneIndices]
      })
    });
    for (const index of mesh.indices) indices.push(base + index);
  }
  return { vertices, indices, material };
}

function trackSkinGroups(roadwheelGroups) {
  return roadwheelGroups.map((group, index) => {
    const centers = group.map((wheel) => Number(wheel.sourcePosition[2]));
    const heights = group.map((wheel) => Number(wheel.sourcePosition[1]));
    const radiusM = Math.max(...group.map((wheel) => Number(wheel.diameterM) / 2));
    return {
      index,
      centerXM: centers.reduce((sum, value) => sum + value, 0) / centers.length,
      centerZM: heights.reduce((sum, value) => sum + value, 0) / heights.length,
      minXM: Math.min(...centers) - radiusM * 0.35,
      maxXM: Math.max(...centers) + radiusM * 0.35,
      radiusM
    };
  });
}

function lowerBeltWeights(wheelGroups,circles) {
  // The supports are sorted by position, but the palette uses the original
  // suspension indices. Interpolate directly between neighbouring bogies.
  const fixed=circles.filter(c=>c.kind==='idler'||c.kind==='sprocket');
  const anchors=fixed.map(c=>({x:c.center[0],bone:1}));
  wheelGroups.forEach((group,index)=>{
    for(const w of group)anchors.push({x:Number(w.sourcePosition[2]),bone:index+2});
  });
  anchors.sort((a,b)=>a.x-b.x);
  return (point,tangent)=>trackSkinInfluence(point,anchors,tangent);
}

function trackSkinInfluence(point,anchors,tangent){
  const rigid=bone=>({skinWeight:1,boneIndices:[bone,0,0,0],
    kind:bone===1?'body':'suspension',groupIndex:bone===1?null:bone-2});
  if(!anchors.length||tangent[0]<=0)return rigid(1);
  const x=point[0],idx=anchors.findIndex(a=>a.x>=x);
  if(idx<1)return rigid(1);
  const a=anchors[idx-1],b=anchors[idx];
  if(a.bone===b.bone)return rigid(a.bone);
  const amount=clamp((x-a.x)/Math.max(1e-8,b.x-a.x),0,1);
  if(amount<.0001)return rigid(a.bone);
  if(amount>.9999)return rigid(b.bone);
  return {skinWeight:1-amount,boneIndices:[a.bone,b.bone,0,0],kind:'blend',groupIndex:null};
}

function downsamplePoints(points, maximum = 96) {
  if (!Array.isArray(points) || points.length <= maximum) {
    return (points || []).map((point) => point.map((value) => Number(value.toFixed(6))));
  }
  const step = points.length / maximum;
  return Array.from({ length: maximum }, (_unused, index) => {
    const source = points[Math.min(points.length - 1, Math.floor(index * step))];
    return source.map((value) => Number(value.toFixed(6)));
  });
}

function verticalPlacement(circles,thicknessM,clearanceM) {
  const road=circles.filter(c=>c.kind==='roadwheel');
  const fixed=circles.filter(c=>c.kind!=='roadwheel');
  const lift=items=>Math.max(...items.map(c=>c.radius+thicknessM-c.center[1]));
  const roadLiftM=lift(road.length?road:circles);
  const hullLiftM=Number.isFinite(clearanceM)&&clearanceM>=0 ? clearanceM : roadLiftM;
  const rigidLiftM=Math.max(hullLiftM,lift(fixed));
  return {roadLiftM,rigidLiftM,circles:circles.map(c=>c.kind==='roadwheel'?c:{
    ...c,center:[c.center[0],c.center[1]+(rigidLiftM-roadLiftM)]
  })};
}

function beltPlacement(source, belt, partInfo, circles, clearanceM) {
  const scales = {
    width: Number(belt.widthM) / (Number(partInfo.width) / 1000),
    thickness: Number(belt.heightM) / (Number(partInfo.thickness) / 1000),
    length: Number(belt.depthM) / (Number(partInfo.length) / 1000)
  };
  // Road wheels rest on the belt. Rigid wheels are attached to the hull,
  // whose origin is already lifted by the chassis ground clearance.
  const thicknessM=require('./track-belt').boundsOf(source)[1].max*scales.thickness;
  const placement=verticalPlacement(circles,thicknessM,clearanceM);
  return {scales,placement};
}

function trackMeshesFromObj(source, belt, partInfo, circles, gemScale, material, roadwheelGroups = [], clearanceM = null) {
  const {scales,placement}=beltPlacement(source,belt,partInfo,circles,clearanceM);
  circles=placement.circles;
  const pathPoints = sprocketTrackPath(circles);
  const metrics = closedPolylineMetrics(pathPoints);
  const requestedPitchM = Number(belt.pitchM);
  const linkCount = Math.max(8, Math.round(metrics.perimeter / requestedPitchM));
  const appliedPitchM = metrics.perimeter / linkCount;
  const skinGroups = trackSkinGroups(roadwheelGroups);
  const {chunks, groundOffsetGem, skinStatistics} = require('./track-belt').sweep(
    source, scales, gemScale, material, linkCount, appliedPitchM,
    distance => sampleClosedPolyline(metrics, distance),
    lowerBeltWeights(roadwheelGroups,circles), placement.roadLiftM
  );
  const widthBoundsBeforeCentering = calculateBounds(chunks.flatMap((mesh) =>
    mesh.vertices.map((vertex) => vertex.position)
  ));
  const localWidthCenterGem = (
    Number(widthBoundsBeforeCentering.min[1]) +
    Number(widthBoundsBeforeCentering.max[1])
  ) / 2;
  if (Number.isFinite(localWidthCenterGem) && Math.abs(localWidthCenterGem) > 1e-9) {
    for (const chunk of chunks) {
      for (const vertex of chunk.vertices) vertex.position[1] -= localWidthCenterGem;
    }
  }
  const widthBoundsAfterCentering = calculateBounds(chunks.flatMap((mesh) =>
    mesh.vertices.map((vertex) => vertex.position)
  ));
  return {
    chunks,
    groundOffsetGem,
    rigidOffsetGem: placement.rigidLiftM*gemScale,
    linkCount,
    requestedPitchM,
    appliedPitchM,
    perimeterM: metrics.perimeter,
    scales,
    circles,
    pathPoints: downsamplePoints(pathPoints),
    pathPointCount: pathPoints.length,
    skinGroups,
    skinStatistics,
    widthCentering: {
      localCenterGemBefore: localWidthCenterGem,
      boundsBefore: widthBoundsBeforeCentering,
      boundsAfter: widthBoundsAfterCentering,
      method: 'track segment mesh is recentered so the bone is the true belt centreline'
    }
  };
}

function circlesFromWheelInstances(instances) {
  return instances.map((wheel) => ({
    kind: wheel.kind,
    index: wheel.index,
    center: [wheel.sourcePosition[2], wheel.sourcePosition[1]],
    radius: wheel.diameterM / 2
  }));
}

function wheelLayoutEntry(wheel) {
  return {
    kind: wheel.kind,
    side: wheel.side,
    index: wheel.index,
    groupIndex: Number.isFinite(Number(wheel.groupIndex)) ? Number(wheel.groupIndex) : null,
    axleIndex: Number.isFinite(Number(wheel.axleIndex)) ? Number(wheel.axleIndex) : null,
    wheelIndex: Number.isFinite(Number(wheel.wheelIndex)) ? Number(wheel.wheelIndex) : null,
    suspensionKind: wheel.suspensionKind || 'generic',
    diameterM: Number(wheel.diameterM),
    widthM: Number(wheel.widthM),
    sourcePosition: wheel.sourcePosition.map((value) => Number(Number(value).toFixed(6))),
    array: wheel.array ? {
      spacingMode: Number(wheel.array.spacingMode),
      count: Number(wheel.array.count),
      sourcePerGroup: Number(wheel.array.sourcePerGroup),
      perGroup: Number(wheel.array.perGroup),
      spacingM: Number(wheel.array.spacingM),
      groupSpacingM: Number(wheel.array.groupSpacingM),
      lengthM: Number(wheel.array.lengthM),
      xOffsetM: Number(wheel.array.xOffsetM),
      yOffsetM: Number(wheel.array.yOffsetM),
      zOffsetM: Number(wheel.array.zOffsetM),
      angleDeg: Number(wheel.array.angleDeg),
      sourcePlacement: wheel.array.sourcePlacement || null
    } : null
  };
}

function runningGearLayout(instances) {
  const bySide = {};
  const suspensionGroups = groupRoadwheelsForSuspension(instances || []);
  for (const side of ['left', 'right']) {
    const wheels = (instances || [])
      .filter((wheel) => wheel && wheel.side === side)
      .sort((left, right) =>
        Number(left.sourcePosition && left.sourcePosition[2] || 0) -
        Number(right.sourcePosition && right.sourcePosition[2] || 0) ||
        String(left.kind || '').localeCompare(String(right.kind || '')) ||
        Number(left.index || 0) - Number(right.index || 0)
      );
    const roadwheels = wheels.filter((wheel) => wheel.kind === 'roadwheel');
    const units = (suspensionGroups[side] || []).map((group, index) => {
      const entries = group.map(wheelLayoutEntry);
      const centers = entries.map((wheel) => Number(wheel.sourcePosition[2]));
      const lssPlacement = entries
        .map((entry) => entry.array && entry.array.sourcePlacement)
        .find((placement) => placement && Array.isArray(placement.unitFinalPositionM));
      const unitCenterX = lssPlacement
        ? Number(lssPlacement.unitFinalPositionM[2])
        : centers.reduce((sum, value) => sum + value, 0) / centers.length;
      return {
        index,
        suspensionKind: entries[0] && entries[0].suspensionKind || 'generic',
        centerX: Number(unitCenterX.toFixed(6)),
        sourceUnitPositionM: lssPlacement ? [...lssPlacement.unitFinalPositionM] : null,
        minWheelCenterX: Number(Math.min(...centers).toFixed(6)),
        maxWheelCenterX: Number(Math.max(...centers).toFixed(6)),
        distanceFromPreviousM: null,
        wheelCount: entries.length,
        wheelIndices: entries.map((wheel) => wheel.index),
        wheels: entries
      };
    });
    for (let index = 1; index < units.length; index += 1) {
      units[index].distanceFromPreviousM = Number((units[index].centerX - units[index - 1].centerX).toFixed(6));
    }
    bySide[side] = {
      wheelCount: wheels.length,
      roadwheelCount: roadwheels.length,
      suspensionKinds: [...new Set(wheels.map((wheel) => wheel.suspensionKind || 'generic'))],
      wheelArrays: [...new Map(roadwheels.map((wheel) => [
        `${wheel.suspensionKind || 'generic'}:${wheel.array && wheel.array.spacingMode}:${wheel.array && wheel.array.perGroup}:${wheel.array && wheel.array.count}`,
        {
          suspensionKind: wheel.suspensionKind || 'generic',
          spacingMode: wheel.array ? Number(wheel.array.spacingMode) : null,
          count: wheel.array ? Number(wheel.array.count) : null,
          sourcePerGroup: wheel.array ? Number(wheel.array.sourcePerGroup) : null,
          perGroup: wheel.array ? Number(wheel.array.perGroup) : null,
          spacingM: wheel.array ? Number(wheel.array.spacingM) : null,
          groupSpacingM: wheel.array ? Number(wheel.array.groupSpacingM) : null,
          angleDeg: wheel.array ? Number(wheel.array.angleDeg) : null,
          zOffsetM: wheel.array ? Number(wheel.array.zOffsetM) : null
        }
      ])).values()],
      suspensionUnits: units,
      wheels: wheels.map(wheelLayoutEntry)
    };
  }
  return {
    source: 'Sprocket running gear IR',
    mapping: 'wheel centres are generated from Sprocket wheel arrays before GoH GEM conversion',
    sides: bySide
  };
}

function runningGearLayoutText(layout, suspensionKindFilter = null) {
  const lines = ['RUNNING GEAR LAYOUT'];
  const wanted = suspensionKindFilter ? String(suspensionKindFilter).toLowerCase() : null;
  for (const sideName of ['left', 'right']) {
    const side = layout && layout.sides && layout.sides[sideName];
    if (!side) continue;
    lines.push(`SIDE ${sideName.toUpperCase()}`);
    for (const unit of side.suspensionUnits || []) {
      const kind = String(unit.suspensionKind || 'generic').toLowerCase();
      if (wanted && kind !== wanted) continue;
      const label = `${kind.toUpperCase()} UNIT ${unit.index}`;
      const dist = unit.distanceFromPreviousM === null ? 'n/a' : `${unit.distanceFromPreviousM.toFixed(3)}m`;
      lines.push(`${label}: X=${unit.centerX.toFixed(3)} DIST_PREV=${dist} WHEELS=${unit.wheelCount}`);
      for (const wheel of unit.wheels || []) {
        const wheelX = Number(wheel.sourcePosition && wheel.sourcePosition[2]);
        const localX = wheelX - Number(unit.centerX);
        const placement = wheel.array && wheel.array.sourcePlacement || {};
        const arm = placement.parentArmName
          ? [
              `ARM=${placement.parentArmName}`,
              `ARM_POS=${Array.isArray(placement.armFinalPositionM) ? placement.armFinalPositionM.map((value) => Number(value).toFixed(3)).join(',') : 'n/a'}`,
              `AXLE_NAME=${placement.axleName || 'n/a'}`,
              `WHEEL_LAYER=${placement.wheelLayer || 'n/a'}`
            ].join(' ')
          : null;
        lines.push([
          `  RW${wheel.index}`,
          `X=${wheelX.toFixed(3)}`,
          `LOCAL_X=${localX.toFixed(3)}`,
          `GROUP=${wheel.groupIndex}`,
          `AXLE=${wheel.axleIndex}`,
          `WHEEL=${wheel.wheelIndex}`,
          `RAW_GROUP=${Number(placement.rawGroupCenterM).toFixed(3)}`,
          `LONG_OFF=${Number(placement.longitudinalOffsetM).toFixed(3)}`,
          arm
        ].join(' '));
      }
    }
  }
  return lines.join('\n');
}

function validateRunningGearLayout(layout, tracks = null) {
  const warnings = [];
  const errors = [];
  for (const sideName of ['left', 'right']) {
    const side = layout && layout.sides && layout.sides[sideName];
    if (!side) {
      errors.push(`missing running gear side: ${sideName}`);
      continue;
    }
    const badWheel = side.wheels.find((wheel) =>
      !Array.isArray(wheel.sourcePosition) ||
      wheel.sourcePosition.length !== 3 ||
      wheel.sourcePosition.some((value) => !Number.isFinite(Number(value))) ||
      !Number.isFinite(Number(wheel.diameterM)) ||
      Number(wheel.diameterM) <= 0
    );
    if (badWheel) errors.push(`invalid ${sideName} wheel placement for ${badWheel.kind} ${badWheel.index}`);
    const sortedRoadwheels = side.wheels
      .filter((wheel) => wheel.kind === 'roadwheel')
      .sort((left, right) => Number(left.sourcePosition[2]) - Number(right.sourcePosition[2]));
    for (let index = 1; index < sortedRoadwheels.length; index += 1) {
      const previous = sortedRoadwheels[index - 1];
      const current = sortedRoadwheels[index];
      const dx = Number(current.sourcePosition[2]) - Number(previous.sourcePosition[2]);
      const dz = Math.abs(Number(current.sourcePosition[1]) - Number(previous.sourcePosition[1]));
      const sameLayer = dz < Math.min(Number(previous.diameterM), Number(current.diameterM)) * 0.2;
      const minimumPitch = Math.min(Number(previous.diameterM), Number(current.diameterM)) * 0.35;
      if (sameLayer && dx > 0 && dx < minimumPitch) {
        warnings.push(`${sideName} roadwheels ${previous.index}/${current.index} are very close (${dx.toFixed(3)} m)`);
      }
    }
  }
  if (tracks) {
    if (!Number.isFinite(Number(tracks.perimeterM)) || Number(tracks.perimeterM) <= 0) {
      errors.push('track perimeter is invalid');
    }
    if (!Number.isFinite(Number(tracks.appliedPitchM)) || Number(tracks.appliedPitchM) <= 0) {
      errors.push('track pitch is invalid');
    }
    if (Number(tracks.pathPointCount) < 3) errors.push('track path is degenerate');
  }
  return {
    ok: errors.length === 0,
    errors,
    warnings
  };
}

function boundarySourceArray(wheel) {
  if (!wheel || !wheel.array) return null;
  return {
    suspensionKind: wheel.suspensionKind || 'generic',
    objectVuid: wheel.objectVuid,
    groupIndex: Number.isFinite(Number(wheel.groupIndex)) ? Number(wheel.groupIndex) : null,
    axleIndex: Number.isFinite(Number(wheel.axleIndex)) ? Number(wheel.axleIndex) : null,
    wheelIndex: Number.isFinite(Number(wheel.wheelIndex)) ? Number(wheel.wheelIndex) : null,
    count: Number(wheel.array.count),
    spacingMode: Number(wheel.array.spacingMode),
    spacingM: Number(wheel.array.spacingM),
    perGroup: Number(wheel.array.perGroup),
    sourcePerGroup: Number(wheel.array.sourcePerGroup),
    groupSpacingM: Number(wheel.array.groupSpacingM),
    groupingOffset: Number(wheel.array.groupingOffset),
    interleaveOverlapFraction: Number(wheel.array.interleaveOverlapFraction),
    lengthM: Number(wheel.array.lengthM),
    xOriginM: Number(wheel.array.xOriginM),
    xOffsetM: Number(wheel.array.xOffsetM),
    yOffsetM: Number(wheel.array.yOffsetM),
    zOffsetM: Number(wheel.array.zOffsetM),
    angleDeg: Number(wheel.array.angleDeg),
    sourcePlacement: wheel.array.sourcePlacement || null
  };
}

function boundaryElementFromWheel(wheel, limits, toleranceM = 1e-6) {
  const centerX = Number(wheel && wheel.sourcePosition && wheel.sourcePosition[2]);
  const radius = Number(wheel && wheel.diameterM) / 2;
  const minX = centerX - radius;
  const maxX = centerX + radius;
  const frontExcessM = Number.isFinite(Number(limits && limits.minX)) ? Math.max(0, Number(limits.minX) - minX) : 0;
  const rearExcessM = Number.isFinite(Number(limits && limits.maxX)) ? Math.max(0, maxX - Number(limits.maxX)) : 0;
  const ok = frontExcessM <= toleranceM && rearExcessM <= toleranceM;
  return {
    elementType: wheel.kind === 'roadwheel' ? 'ROAD_WHEEL'
      : wheel.kind === 'roller' ? 'RETURN_ROLLER'
      : wheel.kind === 'sprocket' ? 'DRIVE_SPROCKET'
      : wheel.kind === 'idler' ? 'IDLER'
      : String(wheel.kind || 'WHEEL').toUpperCase(),
    kind: wheel.kind,
    side: wheel.side,
    index: wheel.index,
    groupIndex: Number.isFinite(Number(wheel.groupIndex)) ? Number(wheel.groupIndex) : null,
    axleIndex: Number.isFinite(Number(wheel.axleIndex)) ? Number(wheel.axleIndex) : null,
    wheelIndex: Number.isFinite(Number(wheel.wheelIndex)) ? Number(wheel.wheelIndex) : null,
    suspensionKind: wheel.suspensionKind || 'generic',
    centerX,
    radius,
    minX,
    maxX,
    status: ok ? 'OK' : 'ERROR',
    exceedsFrontLimitM: frontExcessM,
    exceedsRearLimitM: rearExcessM,
    sourceArray: boundarySourceArray(wheel)
  };
}

function boundaryElementFromSuspensionGroup(group, side, index, limits, toleranceM = 1e-6) {
  const wheels = (group || []).map((wheel) => boundaryElementFromWheel(wheel, limits, toleranceM));
  const minX = Math.min(...wheels.map((wheel) => wheel.minX));
  const maxX = Math.max(...wheels.map((wheel) => wheel.maxX));
  const centerX = (minX + maxX) / 2;
  const radius = (maxX - minX) / 2;
  const frontExcessM = Number.isFinite(Number(limits && limits.minX)) ? Math.max(0, Number(limits.minX) - minX) : 0;
  const rearExcessM = Number.isFinite(Number(limits && limits.maxX)) ? Math.max(0, maxX - Number(limits.maxX)) : 0;
  const ok = frontExcessM <= toleranceM && rearExcessM <= toleranceM;
  const suspensionKind = group && group[0] && group[0].suspensionKind || 'generic';
  return {
    elementType: `${String(suspensionKind || 'suspension').toUpperCase()}_SUSPENSION_UNIT`,
    kind: 'suspension_unit',
    side,
    index,
    groupIndex: index,
    suspensionKind,
    centerX,
    radius,
    minX,
    maxX,
    status: ok ? 'OK' : 'ERROR',
    exceedsFrontLimitM: frontExcessM,
    exceedsRearLimitM: rearExcessM,
    wheelIndices: wheels.map((wheel) => wheel.index),
    sourceArrays: [...new Map(wheels
      .filter((wheel) => wheel.sourceArray)
      .map((wheel) => [JSON.stringify(wheel.sourceArray), wheel.sourceArray])
    ).values()]
  };
}

function runningGearBoundaryLimits(sideWheels) {
  const endpoints = (sideWheels || []).filter((wheel) => wheel.kind === 'sprocket' || wheel.kind === 'idler');
  if (endpoints.length < 2) return null;
  const endpointElements = endpoints.map((wheel) => {
    const centerX = Number(wheel.sourcePosition && wheel.sourcePosition[2]);
    const radius = Number(wheel.diameterM) / 2;
    return {
      elementType: wheel.kind === 'sprocket' ? 'DRIVE_SPROCKET' : 'IDLER',
      kind: wheel.kind,
      index: wheel.index,
      centerX,
      radius,
      minX: centerX - radius,
      maxX: centerX + radius,
      status: 'LIMIT'
    };
  });
  return {
    minX: Math.min(...endpointElements.map((element) => element.minX)),
    maxX: Math.max(...endpointElements.map((element) => element.maxX)),
    endpoints: endpointElements
  };
}

function validateRunningGearBoundary(instances, suspensionGroups = null, toleranceM = 0.02) {
  const result = {
    source: 'sprocket/idler full wheel extents',
    rule: 'road wheels, return rollers and suspension units must stay inside drive-sprocket/idler longitudinal extents; coordinates are Sprocket-native metres before GoH conversion',
    toleranceM,
    ok: true,
    sides: {},
    errors: [],
    warnings: []
  };
  const groups = suspensionGroups || groupRoadwheelsForSuspension(instances || []);
  for (const side of ['left', 'right']) {
    const sideWheels = (instances || []).filter((wheel) => wheel.side === side);
    const limits = runningGearBoundaryLimits(sideWheels);
    if (!limits) {
      result.sides[side] = {
        ok: true,
        status: 'SKIPPED',
        reason: 'missing sprocket or idler endpoint',
        runningGearMinX: null,
        runningGearMaxX: null,
        endpoints: [],
        elements: [],
        suspensionUnits: []
      };
      result.warnings.push(`${side}: missing sprocket/idler endpoints for boundary validation`);
      continue;
    }
    const elements = sideWheels
      .filter((wheel) => wheel.kind === 'roadwheel' || wheel.kind === 'roller')
      .map((wheel) => boundaryElementFromWheel(wheel, limits, toleranceM));
    const suspensionUnits = (groups[side] || [])
      .filter((group) => Array.isArray(group) && group.length)
      .map((group, index) => boundaryElementFromSuspensionGroup(group, side, index, limits, toleranceM));
    const sideErrors = [...elements, ...suspensionUnits]
      .filter((element) => element.status === 'ERROR')
      .map((element) => ({
        side,
        elementType: element.elementType,
        index: element.index,
        centerX: element.centerX,
        radius: element.radius,
        minX: element.minX,
        maxX: element.maxX,
        runningGearMinX: limits.minX,
        runningGearMaxX: limits.maxX,
        exceedsFrontLimitM: element.exceedsFrontLimitM,
        exceedsRearLimitM: element.exceedsRearLimitM,
        suspensionKind: element.suspensionKind,
        sourceArray: element.sourceArray || null,
        sourceArrays: element.sourceArrays || null
      }));
    result.sides[side] = {
      ok: sideErrors.length === 0,
      status: sideErrors.length === 0 ? 'OK' : 'ERROR',
      runningGearMinX: limits.minX,
      runningGearMaxX: limits.maxX,
      endpoints: limits.endpoints,
      elements,
      suspensionUnits
    };
    result.errors.push(...sideErrors);
  }
  result.ok = result.errors.length === 0;
  return result;
}

function runningGearBoundaryErrorMessage(validation) {
  const errors = validation && validation.errors || [];
  const lines = errors.slice(0, 8).map((error) => {
    const excess = Math.max(Number(error.exceedsFrontLimitM) || 0, Number(error.exceedsRearLimitM) || 0);
    return `${error.side} ${error.elementType}_${error.index}: centerX=${error.centerX.toFixed(3)} radius=${error.radius.toFixed(3)} minX=${error.minX.toFixed(3)} maxX=${error.maxX.toFixed(3)} limits=[${error.runningGearMinX.toFixed(3)}, ${error.runningGearMaxX.toFixed(3)}] exceeds=${excess.toFixed(3)}m`;
  });
  return [
    'Invalid Sprocket running-gear geometry: wheels/rollers/suspension units exceed sprocket/idler longitudinal limits.',
    'This is not clamped because it indicates an incorrect Sprocket wheel-array reconstruction formula.',
    ...lines,
    errors.length > lines.length ? `... ${errors.length - lines.length} more boundary errors` : null
  ].filter(Boolean).join('\n');
}

function median(values) {
  const finite = values.map(Number).filter(Number.isFinite).sort((left, right) => left - right);
  if (!finite.length) return null;
  const middle = Math.floor(finite.length / 2);
  return finite.length % 2
    ? finite[middle]
    : (finite[middle - 1] + finite[middle]) / 2;
}

function representativeWheelTrackCenterM(instances) {
  const wheels = (instances || []).filter((wheel) =>
    wheel && Array.isArray(wheel.sourcePosition) && Number.isFinite(Number(wheel.sourcePosition[0]))
  );
  if (!wheels.length) return null;
  const preferred = wheels
    .filter((wheel) => wheel.kind === 'sprocket' || wheel.kind === 'idler')
    .map((wheel) => Math.abs(Number(wheel.sourcePosition[0])));
  if (preferred.length) return median(preferred);
  return median(wheels.map((wheel) => Math.abs(Number(wheel.sourcePosition[0]))));
}

function resolveLateralPlacement(ir, hullHalfWidthM, clearanceM = 0.02, wheelInstances = null) {
  const gear=ir.mobility.runningGear;
  const sidePositions=gear.trackSides.map(side=>Math.abs(Number(side.transform.positionM[0]))).filter(Number.isFinite);
  const separationHalfM=Number(ir.mobility.tracks?.[0]?.separationM)/2;
  const trackSideDatumM=sidePositions.length ? Math.max(...sidePositions) : separationHalfM;
  // The generated end mounts locate the belt's inboard edge relative to
  // the side datum. Remove any individual mount adjustment before measuring.
  const mounts=[gear.sprockets?.[0],gear.idlers?.[0]].filter(Boolean);
  const datums=mounts.map(m=>Math.abs(Number(m.transform?.positionM?.[0]))-Number(m.mountOffsetM?.[0]||0))
    .filter(x=>Number.isFinite(x)&&x>=0);
  const mountDatumM=datums.length ? median(datums) : 0;
  const sourceTrackCenterM=trackSideDatumM;
  const requestedOutwardClearanceM=mountDatumM+Number(ir.mobility.trackBelts[0].widthM)/2;
  const trackCenterM=trackSideDatumM+requestedOutwardClearanceM;
  const wheelTrackCenterM = representativeWheelTrackCenterM(
    wheelInstances || automaticWheelInstances(ir)
  );
  const beltHalfWidthM = Number(ir.mobility.trackBelts[0].widthM) / 2;
  const innerEdgeDatumM = trackCenterM - beltHalfWidthM;
  const visualOutwardClearanceM = requestedOutwardClearanceM;
  const measuredHullHalfWidthM = Number.isFinite(Number(hullHalfWidthM))
    ? Number(hullHalfWidthM)
    : Number(ir.physical.dimensionsM.width) / 2;
  const minimumOutsideCenterM = measuredHullHalfWidthM + beltHalfWidthM + Number(clearanceM);
  const innerEdgeM = innerEdgeDatumM;
  const hullOverlapM = Math.max(0, measuredHullHalfWidthM - innerEdgeM);
  // Keep the side datum and effective belt centre separate in the report.
  const wheelCenterDatumM = trackSideDatumM;
  const outwardShiftM = trackCenterM - wheelCenterDatumM;
  const trackOutwardCorrectionM = 0;
  return {
    sourceTrackCenterM,
    mountDatumM,
    trackSideDatumM,
    separationHalfM,
    innerEdgeDatumM,
    wheelTrackCenterM,
    wheelCenterDatumM,
    hullHalfWidthM: measuredHullHalfWidthM,
    beltHalfWidthM,
    visualOutwardClearanceM,
    clearanceM: Number(clearanceM),
    trackCenterM,
    outwardShiftM,
    trackOutwardCorrectionM,
    exactSourcePlacement: Math.abs(outwardShiftM) <= 1e-6,
    placementMethod: 'side datum + end mount datum + half the authored belt width',
    innerEdgeM,
    hullOverlapM,
    possibleHullIntersection: hullOverlapM > Number(clearanceM),
    suggestedOutsideCenterM: minimumOutsideCenterM
  };
}

function wheelCentreShiftM(wheel, placement) {
  // xOffset is measured to the inner face. The layout already distributes
  // individual wheels about the axle midpoint and applies the array offset.
  const count=Math.max(1,Number(wheel.perAxle)||1);
  const halfSpan=(count*wheel.widthM+(count-1)*Math.max(0,Number(wheel.spacingOnAxleM)||0))/2;
  const mountDatum=wheel.array ? placement.mountDatumM : 0;
  return mountDatum+halfSpan;
}

function runningGearWheelPositionGem(wheel, lateralPlacement, gemScale, groundOffsetGem = 0) {
  const sideSign = wheel.side === 'left' ? -1 : 1;
  const endpointPreserveShiftM = sideSign * wheelCentreShiftM(wheel,lateralPlacement);
  return [
    wheel.sourcePosition[2] * gemScale,
    -(wheel.sourcePosition[0] + endpointPreserveShiftM) * gemScale,
    wheel.sourcePosition[1] * gemScale + groundOffsetGem
  ];
}

function mirrorSprocketRunningGearMeshSide(side, wheel = null) {
  const lssRoadwheel = wheel &&
    wheel.kind === 'roadwheel' &&
    String(wheel.suspensionKind || '').toLowerCase() === 'lss';
  if (lssRoadwheel) return side === 'right';
  // After Unity -> GEM handedness conversion the authored Sprocket running-gear
  // mesh must be mirrored on the left side, not the right side.  This keeps
  // the detailed inner wheel/suspension faces turned toward the hull on both
  // vehicle sides without moving the generated wheel-array positions.
  return side === 'left';
}

function mirrorSprocketRunningGearWheelMeshSide(side, wheel = null) {
  const torsionBarRoadwheel = wheel &&
    wheel.kind === 'roadwheel' &&
    String(wheel.suspensionKind || '').toLowerCase() === 'torsion_bar';
  if (torsionBarRoadwheel || (wheel?.kind === 'roadwheel' && wheel.suspensionKind === 'christie')) return side === 'right';
  if (isRearFacingVvssRoadwheel(wheel)) return side === 'right';
  return mirrorSprocketRunningGearMeshSide(side, wheel);
}

function mirrorSprocketRunningGearMountModelSide(side, wheel = null, model = null) {
  const torsionBarModel = wheel &&
    wheel.kind === 'roadwheel' &&
    String(wheel.suspensionKind || '').toLowerCase() === 'torsion_bar';
  if (wheel?.kind === 'roadwheel' && wheel.suspensionKind === 'hvss') return side === 'right';
  // The Christie arm reverses around vertical, flipping lateral too.
  // Compensate that reflection while keeping the spring inboard.
  if (wheel?.kind === 'roadwheel' && wheel.suspensionKind === 'christie')
    return effectiveWheelMountRearFacing(wheel) ? side === 'left' : side === 'right';
  if (torsionBarModel) return mirrorSprocketRunningGearWheelMeshSide(side, wheel);
  return mirrorSprocketRunningGearMeshSide(side, wheel);
}

function buildSprocketRunningGearAssets(ir, entityDirectory, options) {
  const sprocketInstall = options.sprocketInstall;
  const gemScale = Number(options.gemScale);
  const dataDirectory = sprocketDataDirectory(sprocketInstall);
  const catalog = loadSprocketCatalog(dataDirectory);
  const registry = loadPartRegistry(sprocketInstall);
  const cacheDirectory = path.resolve(options.cacheDirectory || path.join('out', 'cache', 'sprocket-addressables'));
  const powertrainPaint = (ir.appearance && ir.appearance.paintJobs || []).find((paint) =>
    String(paint.name || '').toLowerCase() === 'powertrain'
  ) || (ir.appearance && ir.appearance.paintJobs || [])[1] || null;
  const instances = automaticWheelInstances(ir);
  if (!instances.length) throw new Error('Sprocket blueprint has no convertible running gear.');
  const leftInstances = instances.filter((wheel) => wheel.side === 'left');
  let suspensionGroups = groupRoadwheelsForSuspension(instances);
  const boundaryValidation = validateRunningGearBoundary(instances, suspensionGroups);
  if (!boundaryValidation.ok && options.strictRunningGearBoundary === true) {
    throw new Error(runningGearBoundaryErrorMessage(boundaryValidation));
  }
  const circles = circlesFromWheelInstances(leftInstances);
  const lateralPlacement = resolveLateralPlacement(
    ir,
    Number(options.hullHalfWidthM),
    options.hullTrackClearanceM === undefined ? 0.02 : options.hullTrackClearanceM,
    instances
  );
  const wheelAssets = {};
  const mountAssets = {};
  const assemblies = {}, originalMounts = new Map();
  const materialsByGuid = new Map();
  const extraction = [];
  const belt = ir.mobility.trackBelts[0];
  fs.mkdirSync(entityDirectory, { recursive: true });

  const requireMaterial = (materialGuid, id) => {
    const key = String(materialGuid || '');
    if (!key) throw new Error(`Sprocket running-gear material GUID is missing for ${id}.`);
    if (!materialsByGuid.has(key)) {
      materialsByGuid.set(key, exportSprocketPartMaterial({
        id,
        materialGuid: key,
        paintJob: powertrainPaint,
        sprocketInstall,
        entityDirectory,
        cacheDirectory,
        catalog
      }));
    }
    return materialsByGuid.get(key);
  };

  for (const kind of [...new Set(instances.map((wheel) => wheel.kind))]) {
    const wheel = instances.find((candidate) => candidate.kind === kind);
    const { part, info } = requirePart(registry, wheel.partGuid, 'trackWheel');
    const materialAsset = requireMaterial(info.materialGuid, `s2g_powertrain_${kind}`);
    const extracted = extractAddressableMesh(sprocketInstall, info.meshGuid, cacheDirectory, { catalog });
    const source = parseObjFile(extracted.objPath, materialAsset.materialName);
    wheelAssets[kind] = {};
    for (const side of ['left', 'right']) {
      const sideWheel = instances.find((candidate) => candidate.kind === kind && candidate.side === side) || wheel;
      const mirrorLateral = mirrorSprocketRunningGearWheelMeshSide(side, sideWheel);
      const converted = wheelMeshFromObj(source, sideWheel, info, gemScale, materialAsset.materialName, {
        mirrorLateral
      });
      const fileName = `s2g_${kind}_${side}.ply`;
      fs.writeFileSync(path.join(entityDirectory, fileName), encodeEply(converted.mesh));
      wheelAssets[kind][side] = {
        fileName,
        side,
        sideMirrored: mirrorLateral,
        partGuid: part.guid,
        partName: part.name,
        meshGuid: info.meshGuid,
        material: materialAsset,
        ...converted
      };
    }
    wheelAssets[kind].material = materialAsset;
    wheelAssets[kind].partGuid = part.guid;
    wheelAssets[kind].partName = part.name;
    wheelAssets[kind].meshGuid = info.meshGuid;
    extraction.push({
      kind,
      partGuid: part.guid,
      partName: part.name,
      meshGuid: info.meshGuid,
      bundleName: extracted.bundleName,
      objPath: extracted.objPath,
      sideMirroredMeshes: true
    });
  }

  for (const kind of [...new Set(instances.map((wheel) => wheel.kind))]) {
    const wheel = instances.find((candidate) => candidate.kind === kind);
    if (!wheel.mountPartGuid) continue;
    const part = registry.byGuid.get(String(wheel.mountPartGuid));
    if (!part) throw new Error(`Sprocket wheel-mount part is missing: ${wheel.mountPartGuid}`);
    const models = collectPartModels(part);
    if (!models.length) continue;
    mountAssets[kind] = {};
    const wheelMaterialName = wheelAssets[kind].material.materialName;
    const mountMaterials = new Map();
    for (const model of models) {
      const ids = [...new Set((model.materialGuids || []).filter(Boolean))];
      if (!ids.length) continue;
      if (ids.length > 1) {
        extraction.push({kind:kind+'_mount',materialFallback:wheelMaterialName,reason:'multiple slots in a single extracted OBJ'});
        continue;
      }
      try {
        mountMaterials.set(model,requireMaterial(ids[0], 's2g_mount_' + kind + '_' + (mountMaterials.size+1)).materialName);
      } catch (error) {
        extraction.push({kind:kind+'_mount',materialFallback:wheelMaterialName,reason:error.message});
      }
    }
    const partMaximumRadiusM = Math.max(0, ...models
      .map(wheelMountMaximumRadiusM)
      .filter((value) => Number.isFinite(Number(value)) && Number(value) > 0));
    for (const side of ['left', 'right']) {
      const sideWheel = instances.find((candidate) => candidate.kind === kind && candidate.side === side) || wheel;
      const meshes = [];
      const modelDetails = [];
      for (const model of models) {
        const extracted = extractAddressableMesh(sprocketInstall, model.meshGuid, cacheDirectory, { catalog });
        const source = parseObjFile(extracted.objPath, wheelMaterialName);
        const sourceBounds = calculateBounds(source.vertices.map((vertex) => vertex.position));
        const dynamicScale = wheelMountSourceAxisScale(model, sourceBounds, sideWheel, ir.mobility && ir.mobility.suspension);
        const endpointSupport = model.type === 'wheelMountModel';
        const sourceAxisConvention = dynamicScale.role === 'scaled_axle_rod' ||
          (model.drivenBy || []).some((driver) => driver.type === 'torsionBar')
          ? 'assetstudio_lateral_driver'
          : 'unity';
        const sourceAxisScale = [...dynamicScale.scale];
        // The leading endpoint can reuse a rear-facing support mesh, but the
        // reflection must be longitudinal. Reflecting the source vertical axis
        // makes visible suspension plates appear upside-down in GEM.
        const effectiveRearFacing = effectiveWheelMountRearFacing(sideWheel);
        if (endpointSupport && sideWheel.kind === 'idler' && !effectiveRearFacing) {
          const longitudinalSourceAxis = sourceAxisConvention === 'unity' ? 2 : 0;
          sourceAxisScale[longitudinalSourceAxis] *= -1;
        }
        const gemOffset = [0, 0, 0];
        const visualOffset = roadwheelSuspensionVisualOffsetGem(model, sideWheel, gemScale, partMaximumRadiusM);
        gemOffset[2] = visualOffset.offset;
        const hvssRoadwheelMount = sideWheel.kind === 'roadwheel' && sideWheel.suspensionKind === 'hvss';
        const rearFacingAxis = wheelMountRearFacingAxis(model, sideWheel);
        const mirrorLateral = mirrorSprocketRunningGearMountModelSide(side, sideWheel, model);
        const transformed = transformPartModelMesh(source, model, {
          gemScale,
          partScale: sideWheel.mountScale || 1,
          rearFacing: effectiveRearFacing,
          rearFacingAxis,
          mirrorLateral,
          material: wheelMaterialName,
          sourceBounds,
          sourceAxisScale,
          sourceScalePivot: dynamicScale.sourceScalePivot,
          sourceAxisConvention,
          gemOffset
        });
        const torsionBarRoadwheelModel = sideWheel.kind === 'roadwheel' &&
          sideWheel.suspensionKind === 'torsion_bar';
        const alignAxleRodModel = modelHasDriverType(model, 'axleRod');
        const perModelAlignment = alignAxleRodModel ||
          (torsionBarRoadwheelModel && modelHasDriverType(model, 'torsionBar'))
          ? alignAxleRodInward(transformed, side)
          : null;
        transformed.material = mountMaterials.get(model) || wheelMaterialName;
        meshes.push(transformed);
        modelDetails.push({
          fileId: model.fileId,
          objectFileId: model.objectFileId,
          meshGuid: model.meshGuid,
          role: dynamicScale.role,
          endpointOrientation: endpointSupport
            ? hvssRoadwheelMount
              ? 'HVSS support faces inward from the authored pivot'
              : sideWheel.kind === 'idler' && !sideWheel.mountRearFacing
              ? 'upright front support, longitudinally reflected around model centre'
              : 'upright rear support, reversed around vehicle vertical axis'
            : hvssRoadwheelMount
              ? 'HVSS suspension component faces inward from the authored pivot'
              : `suspension component uses Sprocket rearFacing around ${rearFacingAxis} axis`,
          sourceAxisConvention,
          sourceAxisScale,
          sourceScalePivot: dynamicScale.sourceScalePivot || null,
          rearFacingAxis,
          gemOffset,
          perModelAlignment,
          visualOffsetGem: visualOffset.offset,
          visualOffsetReason: visualOffset.reason,
          targetLengthM: dynamicScale.targetLengthM || null,
          authoredLengthM: dynamicScale.authoredLengthM || null,
          singleSideLengthM: dynamicScale.singleSideLengthM || null,
          targetDiameterM: dynamicScale.targetDiameterM || null,
          sourceModelArmLengthRaw: dynamicScale.sourceModelArmLengthRaw || null,
          sourceAxleOffsetRaw: dynamicScale.sourceAxleOffsetRaw || null,
          sourceForwardFacing: dynamicScale.sourceForwardFacing === undefined ? null : dynamicScale.sourceForwardFacing,
          alignment: hvssRoadwheelMount
            ? 'HVSS component faces inward from the authored pivot; preserve axle centerline'
            : 'component keeps Sprocket-relative lateral offset; preserve axle centerline',
          bounds: calculateBounds(transformed.vertices.map((vertex) => vertex.position))
        });
        extraction.push({
          kind: `${kind}_mount`,
          side,
          partGuid: part.guid,
          partName: part.name,
          fileId: model.fileId,
          objectFileId: model.objectFileId,
          role: dynamicScale.role,
          sourceAxisConvention,
          sourceAxisScale,
          gemOffset,
          rearFacingAxis,
          meshGuid: model.meshGuid,
          bundleName: extracted.bundleName,
          objPath: extracted.objPath
        });
      }
      const mesh = mergePartModelMeshes(meshes, wheelMaterialName);
      const torsionBarRoadwheelMount = kind === 'roadwheel' && mountHasDriverType(models, 'torsionBar');
      const lssRoadwheelMount = kind === 'roadwheel' &&
        String(wheel.suspensionKind || '').toLowerCase() === 'lss';
      const pairedRoadwheelMount = kind === 'roadwheel' && Number(wheel.perAxle || 1) > 1 && !torsionBarRoadwheelMount;
      const visibleRoadwheelSuspensionMount = kind === 'roadwheel' && !torsionBarRoadwheelMount && mountHasVisibleSuspension(models);
      const mountAlignment = torsionBarRoadwheelMount || (kind === 'roadwheel' && ['hvss','christie'].includes(wheel.suspensionKind))
        ? keepAuthoredMountAlignment(mesh)
        : lssRoadwheelMount
        ? keepAuthoredMountAlignment(mesh)
        : pairedRoadwheelMount
        ? centerMountBetweenPairedRoadwheels(mesh)
        : visibleRoadwheelSuspensionMount
          ? centerMountBetweenPairedRoadwheels(mesh)
        : alignAxleRodInward(mesh, side);
      // Align the assembly once, then split by material. Merge retains the
      // vertex objects, so the final offsets are identical for every subset.
      if (kind === 'roadwheel') {
        assemblies[side] = meshes.map((mesh,i)=>({mesh,model:models[i],detail:modelDetails[i]}));
      }
      const byMaterial = new Map();
      for (const component of meshes) {
        if (!byMaterial.has(component.material)) byMaterial.set(component.material, []);
        byMaterial.get(component.material).push(component);
      }
      const files = [];
      for (const [material, group] of byMaterial) {
        const partMesh = mergePartModelMeshes(group, material);
        const suffix = files.length ? '_' + (files.length+1) : '';
        const name = ['s2g',kind,'mount',side].join('_') + suffix + '.ply';
        if (kind === 'roadwheel') originalMounts.set(name,partMesh);
        else fs.writeFileSync(path.join(entityDirectory,name),encodeEply(addMeshTangents(partMesh)));
        files.push(name);
      }
      mountAssets[kind][side] = {
        fileName: files[0], files,
        partGuid: part.guid,
        partName: part.name,
        modelCount: models.length,
        models: modelDetails,
        assemblyLateralOffsetGem: mountAlignment.lateralOffsetGem,
        alignment: torsionBarRoadwheelMount
          ? 'torsion-bar mount keeps authored arm layout; torsion-bar model is scaled from Sprocket length/diameter and pushed inside the hull'
          : lssRoadwheelMount
          ? 'LSS mount keeps authored lateral suspension alignment around the paired wheel centreline'
          : pairedRoadwheelMount
          ? 'merged paired roadwheel mount centered between inner and outer wheels'
          : visibleRoadwheelSuspensionMount
            ? 'visible Sprocket roadwheel suspension centered on the wheel centreline instead of hidden inside the hull'
          : 'merged mount anchored once so suspension arms preserve their relative Sprocket layout',
        bounds: mountAlignment.bounds
      };
    }
  }

  const { part: beltPart, info: beltInfo } = requirePart(registry, belt.segmentPartGuid, 'trackBeltSegment');
  const trackMaterialAsset = requireMaterial(beltInfo.materialGuid, 's2g_powertrain_track');
  const trackMaterialName = trackMaterialAsset.materialName;
  const extractedBelt = extractAddressableMesh(sprocketInstall, beltInfo.meshGuid, cacheDirectory, { catalog });
  const beltSource = parseObjFile(extractedBelt.objPath, trackMaterialName);
  // The lift is independent of the final axle palette. Resolve it before
  // skinning so the belt only needs a single sweep, including for bogies.
  const clearance=ir.physical.dimensionsM.groundClearance;
  const {placement}=beltPlacement(beltSource,belt,beltInfo,circles,clearance);
  const suspensionProfile = sprocketSuspensionProfile(ir);
  const wheelPosition = (wheel) => runningGearWheelPositionGem(
    wheel,
    lateralPlacement,
    gemScale,
    (wheel.kind === "roadwheel" ? placement.roadLiftM : placement.rigidLiftM)*gemScale
  );
  const mountPosition = (wheel) => runningGearMountAnchorPositionGem(
    wheel,
    lateralPlacement,
    gemScale,
    (wheel.kind === "roadwheel" ? placement.roadLiftM : placement.rigidLiftM)*gemScale
  );
  function groupCenter(group) {
    const origin=group[0]?.array?.sourcePlacement?.unitFinalPositionM;
    return Array.isArray(origin) ? wheelPosition({...group[0],sourcePosition:origin})
      : meanPoint(group.map(wheelPosition));
  }
  const family = mountAssets.roadwheel?.left?.partName || 'unknown';
  // The blueprint groups describe physical assemblies. GEM needs a
  // separate slider for each longitudinal axle, shared by its paired tyres.
  const sides={}, drives={};
  for (const side of ['left','right']) {
    const groups=suspensionGroups[side], sliders=[];
    const stations=[];
    for (const group of groups) {
      const axles=new Map();
      for (const wheel of group) {
        const key=wheel.axleIndex;
        if(!axles.has(key))axles.set(key,[]);
        axles.get(key).push(wheel);
      }
      const singles=['torsionBarSuspension','christieSuspension'].includes(family);
      const units=singles ? [...axles.values()].map(w=>[w]) : [[...axles.values()]];
      for (const unit of units) {
        const center=groupCenter(unit.flat());
        const hubs=unit.map(wheels=>{
          sliders.push(wheels);
          const position=relativeTo(meanPoint(wheels.map(wheelPosition)),center);
          const hub={position,slot:sliders.length+1};
          if (singles) {
            const sign=side==='left'?1:-1;
            const inner=Math.min(...wheels.map(w=>sign*wheelPosition(w)[1]-w.widthM*gemScale/2));
            hub.innerFace=sign*inner-center[1];
          }
          return hub;
        });
        stations.push({id:stations.length,center,hubs});
      }
    }
    const names=sliders.map((_,i)=>'suspension_'+side[0]+(i+1));
    drives[side]=sliders;
    sides[side]={parts:assemblies[side],mountScale:groups[0]?.[0].mountScale||1,stations,bones:['body',...names]};
  }
  const {built,...mechanics}=compileSuspension({family,sides,profile:suspensionProfile,scale:gemScale});
  if (built) suspensionGroups=drives;
  const tracks = trackMeshesFromObj(
    beltSource,
    belt,
    beltInfo,
    circles,
    gemScale,
    trackMaterialName,
    suspensionGroups.left,
    ir.physical.dimensionsM.groundClearance
  );
  require('./track-belt').bakeLink(beltSource, trackMaterialAsset, entityDirectory);
  const trackLocalBounds = calculateBounds(tracks.chunks.flatMap((mesh) =>
    mesh.vertices.map((vertex) => vertex.position)
  ));
  const layout = runningGearLayout(instances);
  const layoutText = runningGearLayoutText(layout);
  const layoutValidation = validateRunningGearLayout(layout, tracks);
  const trackFiles = { left: [], right: [] };
  for (const sideName of ['left', 'right']) {
    const sideCode = sideName === 'left' ? 'l' : 'r';
    const bones = [
      'body',
      ...suspensionGroups[sideName].map((_group, index) => `suspension_${sideCode}${index + 1}`)
    ];
    tracks.chunks.forEach((mesh, index) => {
      const fileName = `s2g_track_${sideName}_${index}.ply`;
      fs.writeFileSync(path.join(entityDirectory, fileName), encodeEply({ ...mesh, skin: { bones } }));
      trackFiles[sideName].push(fileName);
    });
  }
  const blocks = [];
  for (const side of ir.mobility.runningGear.trackSides) {
    const sideName = Number(side.transform.positionM[0]) < 0 ? 'left' : 'right';
    const lateral = (sideName === 'left' ? 1 : -1) * lateralPlacement.trackCenterM * gemScale;
    const canonicalName = sideName === 'left' ? 'trackl' : 'trackr';
    trackFiles[sideName].forEach((fileName, index) => blocks.push([
      `{bone "${canonicalName}${index ? `_${index}` : ''}"`,
      `  {parameters "id=track${sideName};"}`,
      `  {Position 0 ${lateral} 0}`,
      `  {VolumeView "${fileName}"}`,
      '}'
    ].join('\n')));
  }
  const wheelCounters = { left: 0, right: 0 };
  const suspensionMetadata = [];
  if (built) {
    mechanics.batches=[];
    for (const side of ['left','right']) {
      const asset=mountAssets.roadwheel[side];
      asset.files=built[side].map(b=>b.file);
      asset.fileName=asset.files[0];
      for (const {data,...info} of built[side]) {
        fs.writeFileSync(path.join(entityDirectory,info.file),data);
        mechanics.batches.push({...info,side});
      }
      // GEM treats consecutive VolumeView entries as LOD alternatives.
      // Keep every material visible simultaneously, including the axle rods.
      asset.files.forEach((file,index)=>{
        const name='susp'+side[0]+(index?'_part'+index:'');
        blocks.push(['{bone "'+name+'"','  {parameters "id=body;"}','  {Position 0 0 0}',
          '  {VolumeView "'+file+'"}','}'].join('\n'));
      });
    }
  } else {
    for(const [name,mesh] of originalMounts)fs.writeFileSync(path.join(entityDirectory,name),encodeEply(addMeshTangents(mesh)));
  }
  const wheelBlock = (wheel, position) => {
    wheelCounters[wheel.side] += 1;
    const wheelBoneName = `wheel${wheel.side === 'left' ? 'l' : 'r'}${wheelCounters[wheel.side]}`;
    return {
      name: wheelBoneName,
      source: wheel,
      block: [
      `{bone revolute "${wheelBoneName}"`,
      `  {parameters "id=track${wheel.side};radius=${wheel.diameterM / 2};"}`,
      '  {matrix34',
      '    1 0 0',
      '    0 0 -1',
      '    0 1 0',
      `    ${position.join(' ')}`,
      '  }',
      `  {VolumeView "${wheelAssets[wheel.kind][wheel.side].fileName}"}`,
      '}'
      ].join('\n')
    };
  };
  const mountBlock = (wheel, name, position) => {
    const asset = mountAssets[wheel.kind] && mountAssets[wheel.kind][wheel.side];
    if (!asset) return null;
    return [
      `{bone "${name}"`,
      `  {Position ${position.join(' ')}}`,
      ...asset.files.map(file=>'  {VolumeView "'+file+'"}'),
      '}'
    ].join('\n');
  };
  const rigidMountCounters = new Map();
  for (const wheel of instances.filter((entry) => entry.kind !== 'roadwheel')) {
    const position = wheelPosition(wheel);
    const mountKey = `${wheel.kind}_${wheel.side}`;
    const mountIndex = (rigidMountCounters.get(mountKey) || 0) + 1;
    rigidMountCounters.set(mountKey, mountIndex);
    const mount = mountBlock(wheel, `s2g_${wheel.kind}_mount_${wheel.side}_${mountIndex}`, mountPosition(wheel));
    if (mount) blocks.push(mount);
    blocks.push(wheelBlock(wheel, position).block);
  }
  for (const side of ['left', 'right']) {
    for (const [groupIndex, group] of suspensionGroups[side].entries()) {
      const positions = group.map(wheelPosition);
      const center = built ? meanPoint(positions) : groupCenter(group);
      const suspensionName = `suspension_${side === 'left' ? 'l' : 'r'}${groupIndex + 1}`;
      const children = group.map((wheel, index) => {
        const relative = positions[index].map((value, axis) => value - center[axis]);
        return wheelBlock(wheel, relative);
      });
      const mount = built ? null : mountBlock(group[0], `${suspensionName}_geometry`, [0, 0, 0]);
      blocks.push([
        `{bone prizmatic "${suspensionName}"`,
        `  {limits ${suspensionProfile.limitsM.join(' ')}}`,
        `  {speed ${suspensionProfile.responseSpeed}}`,
        `  {Position ${center.join(' ')}}`,
        ...(mount ? [mount.split(/\r?\n/).map((line) => `  ${line}`).join('\n')] : []),
        ...children.map((child) => child.block.split(/\r?\n/).map((line) => `  ${line}`).join('\n')),
        '}'
      ].join('\n'));
      suspensionMetadata.push({
        name: suspensionName,
        side,
        index: groupIndex,
        positionGem: center,
        travelM: [...suspensionProfile.limitsM],
        responseSpeed: suspensionProfile.responseSpeed,
        geometry: built ? { files: mountAssets.roadwheel[side].files, partName:family } : mountAssets.roadwheel?.[side] || null,
        wheelBones: children.map((child) => child.name),
        wheelObjectVuids: children.map((child) => child.source.objectVuid)
      });
    }
  }
  extraction.push({
    kind: 'track',
    partGuid: beltPart.guid,
    meshGuid: beltInfo.meshGuid,
    bundleName: extractedBelt.bundleName,
    objPath: extractedBelt.objPath
  });
  const hullLiftGem = Number(ir.physical.dimensionsM.groundClearance || 0) * gemScale;
  return {
    fragment: ['{bone "s2g_sprocket_running_gear"', ...blocks.map((block) =>
      block.split(/\r?\n/).map((line) => `  ${line}`).join('\n')
    ), '}'].join('\n'),
    hullLiftGem,
    references: [
      ...trackFiles.left,
      ...trackFiles.right,
      ...Object.values(wheelAssets).flatMap((asset) =>
        ['left', 'right'].map((side) => asset[side] && asset[side].fileName).filter(Boolean)
      ),
      ...Object.values(mountAssets).flatMap((sides) => Object.values(sides).flatMap((asset) => asset.files)),
      ...[...materialsByGuid.values()].flatMap((material) => material.references)
    ],
    profile: {
      id: 'sprocketnative4',
      automaticPlacement: true,
      sourceGeometry: 'Sprocket Addressables LOD0',
      gemScale,
      groundClearanceM: Number(ir.physical.dimensionsM.groundClearance || 0),
      hullLiftGem,
      groundOffsetGem: tracks.groundOffsetGem,
      rigidOffsetGem: tracks.rigidOffsetGem,
      wheelCount: instances.length,
      materials: [...materialsByGuid.values()],
      wheelMounts: mountAssets,
      animation: {
        wheelBones: 'revolute',
        wheelAxis: 'local Z -> vehicle Y',
        radiusSource: 'Sprocket wheel diameter / 2',
        trackDriverIds: ['trackleft', 'trackright'],
        trackBoneNames: ['trackl', 'trackr'],
        wheelBoneNames: {
          left: Array.from({ length: wheelCounters.left }, (_unused, index) => `wheell${index + 1}`),
          right: Array.from({ length: wheelCounters.right }, (_unused, index) => `wheelr${index + 1}`)
        },
        trackMeshSkinning: true,
        skinLayout: 'GoH EPLY SKIN: body plus nearest prismatic suspension, two-bone body blend',
        skinBones: {
          left: ['body', ...suspensionGroups.left.map((_group, index) => `suspension_l${index + 1}`)],
          right: ['body', ...suspensionGroups.right.map((_group, index) => `suspension_r${index + 1}`)]
        },
        skinStatistics: tracks.skinStatistics
      },
      suspension: {
        enabled: true,
        type: 'prizmatic',
        mechanics,
        groupCount: suspensionMetadata.length,
        sourceProfile: suspensionProfile,
        groups: suspensionMetadata
      },
      rollersEnabled: Boolean(ir.mobility.tracks[0].rollersEnabled),
      lateralPlacement,
      sourceLayout: buildSprocketRunningGearLayout(ir),
      runningGearComparison: options.runningGearComparisonReport === true
        ? runningGearComparisonReport(ir)
        : null,
      runningGearLayout: layout,
      runningGearLayoutText: layoutText,
      validation: {
        runningGear: layoutValidation,
        boundary: boundaryValidation
      },
      track: {
        segmentPartGuid: beltPart.guid,
        optimization: { method:'swept skinned belt with projected source tread',
          sourceTrianglesPerPitch: beltSource.indices.length / 3,
          trianglesPerSide: tracks.chunks.reduce((n,m)=>n+m.indices.length/3,0),
          verticesPerSide: tracks.chunks.reduce((n,m)=>n+m.vertices.length,0) },
        segmentPartName: beltPart.name,
        linkCountPerSide: tracks.linkCount,
        perimeterM: tracks.perimeterM,
        requestedPitchM: tracks.requestedPitchM,
        appliedPitchM: tracks.appliedPitchM,
        chunkCountPerSide: tracks.chunks.length,
        files: trackFiles,
        localBounds: trackLocalBounds,
        pathPoints: tracks.pathPoints,
        pathPointCount: tracks.pathPointCount,
        scales: tracks.scales,
        widthCentering: tracks.widthCentering,
        skinGroups: tracks.skinGroups,
        skinStatistics: tracks.skinStatistics
      },
      extraction
    }
  };
}

module.exports = {
  supportTrackPath,
  wheelGuidedTrackPath,
  sprocketTrackPath,
  closedPolylineMetrics,
  sampleClosedPolyline,
  circlesFromWheelInstances,
  runningGearLayout,
  runningGearLayoutText,
  validateRunningGearLayout,
  validateRunningGearBoundary,
  runningGearBoundaryErrorMessage,
  wheelMeshFromObj,
  groupRoadwheelsForSuspension,
  sprocketSuspensionProfile,
  wheelMountSourceAxisScale,
  wheelMountMaximumRadiusM,
  roadwheelSuspensionVisualOffsetGem,
  alignAxleRodInward,
  centerMountBetweenPairedRoadwheels,
  mountHasVisibleSuspension,
  trackMeshesFromObj,
  trackSkinGroups,
  trackSkinInfluence, lowerBeltWeights,
  addMeshTangents,
  resolveLateralPlacement, verticalPlacement,
  runningGearWheelPositionGem,
  mirrorSprocketRunningGearMeshSide,
  mirrorSprocketRunningGearWheelMeshSide,
  mirrorSprocketRunningGearMountModelSide,
  effectiveWheelMountRearFacing,
  wheelMountRearFacingAxis,
  buildSprocketRunningGearAssets
};
