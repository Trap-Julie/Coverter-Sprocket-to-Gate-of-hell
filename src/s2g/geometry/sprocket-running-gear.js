'use strict';

const fs = require('fs');
const path = require('path');
const { calculateBounds } = require('../sprocket/geometry');
const { encodeEply } = require('../goh/eply');
const { loadCatalog } = require('../sprocket/addressables-catalog');
const { loadPartRegistry, requirePart, sprocketDataDirectory } = require('../sprocket/part-registry');
const { extractAddressableMesh } = require('../sprocket/assetstudio-extractor');
const { parseObjFile, normalize, ensureGemWinding } = require('./obj-mesh');
const { automaticWheelInstances } = require('../goh/vanilla-running-gear');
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

function wheelMeshFromObj(source, wheel, partInfo, gemScale, material) {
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
        -(vertex.position[2] - widthCenter) * widthScale * gemScale,
        vertex.position[1] * radialScale * gemScale
      ];
      const bodyNormal = normalize([
        vertex.normal[0] / radialScale,
        -vertex.normal[2] / widthScale,
        vertex.normal[1] / radialScale
      ]);
      return {
        // GoH revolute bones rotate around local Z. This basis maps local Z to
        // the vehicle's transverse Y axis while preserving the static pose.
        position: [bodyPosition[0], -bodyPosition[2], bodyPosition[1]],
        normal: normalize([bodyNormal[0], -bodyNormal[2], bodyNormal[1]]),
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
    const wheels = instances.filter((wheel) => wheel.side === side && wheel.kind === 'roadwheel');
    const perGroup = Math.max(1, Number(wheels[0] && wheels[0].array && wheels[0].array.perGroup || 1));
    const perAxle = Math.max(1, Number(wheels[0] && wheels[0].perAxle || 1));
    const wheelsPerSuspension = perGroup * perAxle;
    for (let start = 0; start < wheels.length; start += wheelsPerSuspension) {
      result[side].push(wheels.slice(start, start + wheelsPerSuspension));
    }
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
    damperRaw: hasDamper ? damperRaw : null,
    upTravelLimitRaw: Number.isFinite(Number(source && source.upTravelLimitRaw))
      ? Number(source.upTravelLimitRaw)
      : null,
    limitsM: [-travelM, travelM],
    responseSpeed,
    mapping: {
      grouping: 'roadwheel array perGroup * perAxle',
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
    const targetLengthM = Math.max(
      0.04,
      Number(suspension && suspension.torsionBarLengthM) ||
      Number(torsionBar.info && torsionBar.info.modelLength) / 1000 ||
      Number(wheel && wheel.widthM) ||
      0
    );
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
      role: 'scaled_torsion_bar',
      targetLengthM,
      targetDiameterM,
      sourceModelLengthRaw: Number(torsionBar.info && torsionBar.info.modelLength),
      sourceModelDiameterRaw: Number(torsionBar.info && torsionBar.info.modelDiameter)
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

function roadwheelSuspensionVisualOffsetGem(model, wheel, gemScale, partMaximumRadiusM = null) {
  if (!model || !wheel || wheel.kind !== 'roadwheel') return { offset: 0, reason: null };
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

function trackSkinInfluence(pointM, groups, pitchM) {
  const body = { skinWeight: 1, boneIndices: [1, 0, 0, 0], kind: 'body', groupIndex: null };
  if (!groups.length) return body;
  const [x, z] = pointM.map(Number);
  const candidates = groups.map((group) => ({
    group,
    outsideDistanceM: x < group.minXM ? group.minXM - x : x > group.maxXM ? x - group.maxXM : 0
  }));
  candidates.sort((left, right) => left.outsideDistanceM - right.outsideDistanceM ||
    Math.abs(x - left.group.centerXM) - Math.abs(x - right.group.centerXM));
  const { group, outsideDistanceM } = candidates[0];
  // Vanilla GoH tracks bind the upper run and the sprocket/idler arcs to body.
  // Only the lower contact patches under the roadwheels follow prismatic bones.
  if (z > group.centerZM - group.radiusM * 0.2) return body;
  const fadeWidthM = Math.max(Number(pitchM) * 1.5, group.radiusM * 0.3);
  if (outsideDistanceM >= fadeWidthM) return body;
  const weight = outsideDistanceM <= 1e-9 ? 1 : 1 - outsideDistanceM / fadeWidthM;
  const boneIndex = group.index + 2;
  if (weight >= 0.999) {
    return { skinWeight: 1, boneIndices: [boneIndex, 0, 0, 0], kind: 'suspension', groupIndex: group.index };
  }
  return {
    skinWeight: weight,
    boneIndices: [boneIndex, 1, 0, 0],
    kind: 'blend',
    groupIndex: group.index
  };
}

function trackMeshesFromObj(source, belt, partInfo, circles, gemScale, material, roadwheelGroups = []) {
  const scales = {
    width: Number(belt.widthM) / (Number(partInfo.width) / 1000),
    thickness: Number(belt.heightM) / (Number(partInfo.thickness) / 1000),
    length: Number(belt.depthM) / (Number(partInfo.length) / 1000)
  };
  const pathPoints = supportTrackPath(circles);
  const metrics = closedPolylineMetrics(pathPoints);
  const requestedPitchM = Number(belt.pitchM);
  const linkCount = Math.max(8, Math.round(metrics.perimeter / requestedPitchM));
  const appliedPitchM = metrics.perimeter / linkCount;
  const links = Array.from({ length: linkCount }, (_unused, index) =>
    transformedTrackLink(source, sampleClosedPolyline(metrics, index * appliedPitchM), scales, gemScale, material)
  );
  const minimumZ = Math.min(...links.flatMap((mesh) => mesh.vertices.map((vertex) => vertex.position[2])));
  const groundOffsetGem = -minimumZ;
  const skinGroups = trackSkinGroups(roadwheelGroups);
  const skinStatistics = { bodyLinks: 0, suspensionLinks: 0, blendedLinks: 0 };
  for (const link of links) {
    const influence = trackSkinInfluence(link.trackPointM, skinGroups, appliedPitchM);
    if (influence.kind === 'body') skinStatistics.bodyLinks += 1;
    else if (influence.kind === 'suspension') skinStatistics.suspensionLinks += 1;
    else skinStatistics.blendedLinks += 1;
    for (const vertex of link.vertices) {
      vertex.skinWeight = influence.skinWeight;
      vertex.boneIndices = [...influence.boneIndices];
    }
  }
  const maxLinksPerMesh = Math.max(1, Math.floor(65000 / source.vertices.length));
  const chunks = [];
  for (let start = 0; start < links.length; start += maxLinksPerMesh) {
    chunks.push(addMeshTangents(mergeMeshes(
      links.slice(start, start + maxLinksPerMesh),
      material,
      groundOffsetGem
    )));
  }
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
    linkCount,
    requestedPitchM,
    appliedPitchM,
    perimeterM: metrics.perimeter,
    scales,
    circles,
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
  const sidePositions = ir.mobility.runningGear.trackSides.map((side) =>
    Math.abs(Number(side.transform.positionM[0]))
  );
  const trackSideDatumM = Math.max(...sidePositions);
  const separationHalfM = Number.isFinite(Number(ir.mobility.tracks && ir.mobility.tracks[0] && ir.mobility.tracks[0].separationM))
    ? Number(ir.mobility.tracks[0].separationM) / 2
    : trackSideDatumM;
  const innerEdgeDatumM = Math.max(trackSideDatumM, separationHalfM);
  const wheelTrackCenterM = representativeWheelTrackCenterM(
    wheelInstances || automaticWheelInstances(ir)
  );
  const beltHalfWidthM = Number(ir.mobility.trackBelts[0].widthM) / 2;
  const torsionBarRoadwheel = (ir.mobility.runningGear.roadwheels || []).some((wheel) =>
    String(wheel && wheel.suspensionKind || '').toLowerCase() === 'torsion_bar'
  );
  const visualOutwardClearanceM = torsionBarRoadwheel ? 0.085 : 0.055;
  const measuredHullHalfWidthM = Number.isFinite(Number(hullHalfWidthM))
    ? Number(hullHalfWidthM)
    : Number(ir.physical.dimensionsM.width) / 2;
  const minimumOutsideCenterM = measuredHullHalfWidthM + beltHalfWidthM + Number(clearanceM);
  // Sprocket's track separation controls the distance from the chassis/centre
  // to the inner side of the belt. The rendered belt bone must therefore sit
  // half a belt width outboard of that datum. A fixed wheel offset works only
  // for belts that happen to be 0.20 m wide; wide tracks otherwise remain
  // visibly sunk into the hull/fenders.
  const trackCenterM = innerEdgeDatumM + beltHalfWidthM + visualOutwardClearanceM;
  const innerEdgeM = innerEdgeDatumM;
  const hullOverlapM = Math.max(0, measuredHullHalfWidthM - innerEdgeM);
  // Wheel definitions in Sprocket are authored relative to the track-side
  // datum.  When the belt is moved from the inner-edge datum to the rendered
  // belt centre, every wheel must receive the same datum correction.  Using a
  // median/representative wheel centre breaks two-wheels-per-bogie layouts:
  // the inner wheel keeps too much of its original offset and sinks into the
  // hull while the outer wheel appears correctly on the track.
  const wheelCenterDatumM = trackSideDatumM;
  const outwardShiftM = trackCenterM - wheelCenterDatumM;
  const trackOutwardCorrectionM = trackCenterM - trackSideDatumM;
  return {
    sourceTrackCenterM: trackSideDatumM,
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
    placementMethod: torsionBarRoadwheel
      ? 'Sprocket track separation is treated as the belt inner-edge datum; torsion-bar running gear receives extra outboard visual clearance to avoid wheel/chassis clipping'
      : 'Sprocket track separation is treated as the belt inner-edge datum; wheels/suspensions keep their local offsets and receive the same datum-to-belt-centre correction',
    innerEdgeM,
    hullOverlapM,
    possibleHullIntersection: hullOverlapM > Number(clearanceM),
    suggestedOutsideCenterM: minimumOutsideCenterM
  };
}

function buildSprocketRunningGearAssets(ir, entityDirectory, options) {
  const sprocketInstall = options.sprocketInstall;
  const gemScale = Number(options.gemScale);
  const dataDirectory = sprocketDataDirectory(sprocketInstall);
  const catalog = loadCatalog(path.join(dataDirectory, 'StreamingAssets', 'aa', 'catalog.json'));
  const registry = loadPartRegistry(sprocketInstall);
  const cacheDirectory = path.resolve(options.cacheDirectory || path.join('out', 'cache', 'sprocket-addressables'));
  const powertrainPaint = (ir.appearance && ir.appearance.paintJobs || []).find((paint) =>
    String(paint.name || '').toLowerCase() === 'powertrain'
  ) || (ir.appearance && ir.appearance.paintJobs || [])[1] || null;
  const instances = automaticWheelInstances(ir);
  if (!instances.length) throw new Error('Sprocket blueprint has no convertible running gear.');
  const leftInstances = instances.filter((wheel) => wheel.side === 'left');
  const suspensionGroups = groupRoadwheelsForSuspension(instances);
  const circles = circlesFromWheelInstances(leftInstances);
  const lateralPlacement = resolveLateralPlacement(
    ir,
    Number(options.hullHalfWidthM),
    options.hullTrackClearanceM === undefined ? 0.02 : options.hullTrackClearanceM,
    instances
  );
  const wheelAssets = {};
  const mountAssets = {};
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
    const converted = wheelMeshFromObj(source, wheel, info, gemScale, materialAsset.materialName);
    const fileName = `s2g_${kind}.ply`;
    fs.writeFileSync(path.join(entityDirectory, fileName), encodeEply(converted.mesh));
    wheelAssets[kind] = {
      fileName,
      partGuid: part.guid,
      partName: part.name,
      meshGuid: info.meshGuid,
      material: materialAsset,
      ...converted
    };
    extraction.push({ kind, partGuid: part.guid, meshGuid: info.meshGuid, bundleName: extracted.bundleName, objPath: extracted.objPath });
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
    const partMaximumRadiusM = Math.max(0, ...models
      .map(wheelMountMaximumRadiusM)
      .filter((value) => Number.isFinite(Number(value)) && Number(value) > 0));
    for (const side of ['left', 'right']) {
      const meshes = [];
      const modelDetails = [];
      for (const model of models) {
        const extracted = extractAddressableMesh(sprocketInstall, model.meshGuid, cacheDirectory, { catalog });
        const source = parseObjFile(extracted.objPath, wheelMaterialName);
        const sourceBounds = calculateBounds(source.vertices.map((vertex) => vertex.position));
        const dynamicScale = wheelMountSourceAxisScale(model, sourceBounds, wheel, ir.mobility && ir.mobility.suspension);
        const endpointSupport = model.type === 'wheelMountModel';
        const sourceAxisConvention = dynamicScale.role === 'scaled_axle_rod' ||
          (model.drivenBy || []).some((driver) => driver.type === 'torsionBar')
          ? 'assetstudio_lateral_driver'
          : 'unity';
        const sourceAxisScale = [...dynamicScale.scale];
        // The leading endpoint can reuse a rear-facing support mesh, but the
        // reflection must be longitudinal. Reflecting the source vertical axis
        // makes visible suspension plates appear upside-down in GEM.
        if (endpointSupport && wheel.kind === 'idler' && !wheel.mountRearFacing) {
          const longitudinalSourceAxis = sourceAxisConvention === 'unity' ? 2 : 0;
          sourceAxisScale[longitudinalSourceAxis] *= -1;
        }
        const gemOffset = [0, 0, 0];
        const visualOffset = roadwheelSuspensionVisualOffsetGem(model, wheel, gemScale, partMaximumRadiusM);
        gemOffset[2] = visualOffset.offset;
        const hvssRoadwheelMount = wheel.kind === 'roadwheel' && wheel.suspensionKind === 'hvss';
        const transformed = transformPartModelMesh(source, model, {
          gemScale,
          partScale: wheel.mountScale || 1,
          rearFacing: hvssRoadwheelMount ? false : wheel.mountRearFacing,
          rearFacingAxis: 'vertical',
          mirrorLateral: side === 'right',
          material: wheelMaterialName,
          sourceBounds,
          sourceAxisScale,
          sourceAxisConvention,
          gemOffset
        });
        const torsionBarRoadwheelModel = wheel.kind === 'roadwheel' && wheel.suspensionKind === 'torsion_bar';
        const perModelAlignment = modelHasDriverType(model, 'axleRod') ||
          (torsionBarRoadwheelModel && modelHasDriverType(model, 'torsionBar'))
          ? alignAxleRodInward(transformed, side)
          : null;
        meshes.push(transformed);
        modelDetails.push({
          fileId: model.fileId,
          objectFileId: model.objectFileId,
          meshGuid: model.meshGuid,
          role: dynamicScale.role,
          endpointOrientation: endpointSupport
            ? hvssRoadwheelMount
              ? 'HVSS support keeps non-mirrored Sprocket side orientation'
              : wheel.kind === 'idler' && !wheel.mountRearFacing
              ? 'upright front support, longitudinally reflected around model centre'
              : 'upright rear support, reversed around vehicle vertical axis'
            : hvssRoadwheelMount
              ? 'HVSS suspension component keeps non-mirrored Sprocket side orientation'
              : 'suspension component reversed around vehicle vertical axis to preserve top/bottom orientation',
          sourceAxisConvention,
          sourceAxisScale,
          gemOffset,
          perModelAlignment,
          visualOffsetGem: visualOffset.offset,
          visualOffsetReason: visualOffset.reason,
          targetLengthM: dynamicScale.targetLengthM || null,
          targetDiameterM: dynamicScale.targetDiameterM || null,
          alignment: hvssRoadwheelMount
            ? 'HVSS component keeps non-mirrored Sprocket side orientation; assembled mount is aligned once after merge'
            : 'component keeps Sprocket-relative lateral offset; assembled mount is aligned once after merge',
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
          meshGuid: model.meshGuid,
          bundleName: extracted.bundleName,
          objPath: extracted.objPath
        });
      }
      const mesh = mergePartModelMeshes(meshes, wheelMaterialName);
      const torsionBarRoadwheelMount = kind === 'roadwheel' && mountHasDriverType(models, 'torsionBar');
      const pairedRoadwheelMount = kind === 'roadwheel' && Number(wheel.perAxle || 1) > 1 && !torsionBarRoadwheelMount;
      const visibleRoadwheelSuspensionMount = kind === 'roadwheel' && !torsionBarRoadwheelMount && mountHasVisibleSuspension(models);
      const mountAlignment = torsionBarRoadwheelMount
        ? keepAuthoredMountAlignment(mesh)
        : pairedRoadwheelMount
        ? centerMountBetweenPairedRoadwheels(mesh)
        : visibleRoadwheelSuspensionMount
          ? centerMountBetweenPairedRoadwheels(mesh)
        : alignAxleRodInward(mesh, side);
      addMeshTangents(mesh);
      const fileName = `s2g_${kind}_mount_${side}.ply`;
      fs.writeFileSync(path.join(entityDirectory, fileName), encodeEply(mesh));
      mountAssets[kind][side] = {
        fileName,
        partGuid: part.guid,
        partName: part.name,
        modelCount: models.length,
        models: modelDetails,
        assemblyLateralOffsetGem: mountAlignment.lateralOffsetGem,
        alignment: torsionBarRoadwheelMount
          ? 'torsion-bar mount keeps authored arm layout; torsion-bar model is scaled from Sprocket length/diameter and pushed inside the hull'
          : pairedRoadwheelMount
          ? 'merged VVSS mount centered between inner and outer paired roadwheels'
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
  const tracks = trackMeshesFromObj(
    beltSource,
    belt,
    beltInfo,
    circles,
    gemScale,
    trackMaterialName,
    suspensionGroups.left
  );
  const trackLocalBounds = calculateBounds(tracks.chunks.flatMap((mesh) =>
    mesh.vertices.map((vertex) => vertex.position)
  ));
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
  const suspensionProfile = sprocketSuspensionProfile(ir);
  const wheelPosition = (wheel) => {
    const sideSign = wheel.side === 'left' ? -1 : 1;
    return [
      wheel.sourcePosition[2] * gemScale,
      -(wheel.sourcePosition[0] + sideSign * lateralPlacement.outwardShiftM) * gemScale,
      wheel.sourcePosition[1] * gemScale + tracks.groundOffsetGem
    ];
  };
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
      `  {VolumeView "${wheelAssets[wheel.kind].fileName}"}`,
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
      `  {VolumeView "${asset.fileName}"}`,
      '}'
    ].join('\n');
  };
  const rigidMountCounters = new Map();
  for (const wheel of instances.filter((entry) => entry.kind !== 'roadwheel')) {
    const position = wheelPosition(wheel);
    const mountKey = `${wheel.kind}_${wheel.side}`;
    const mountIndex = (rigidMountCounters.get(mountKey) || 0) + 1;
    rigidMountCounters.set(mountKey, mountIndex);
    const mount = mountBlock(wheel, `s2g_${wheel.kind}_mount_${wheel.side}_${mountIndex}`, position);
    if (mount) blocks.push(mount);
    blocks.push(wheelBlock(wheel, position).block);
  }
  for (const side of ['left', 'right']) {
    for (const [groupIndex, group] of suspensionGroups[side].entries()) {
      const positions = group.map(wheelPosition);
      const center = [0, 1, 2].map((axis) =>
        positions.reduce((sum, position) => sum + position[axis], 0) / positions.length
      );
      const suspensionName = `suspension_${side === 'left' ? 'l' : 'r'}${groupIndex + 1}`;
      const children = group.map((wheel, index) => {
        const relative = positions[index].map((value, axis) => value - center[axis]);
        return wheelBlock(wheel, relative);
      });
      const mount = mountBlock(group[0], `${suspensionName}_geometry`, [0, 0, 0]);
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
        geometry: mountAssets.roadwheel && mountAssets.roadwheel[side] || null,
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
      ...Object.values(wheelAssets).map((asset) => asset.fileName),
      ...Object.values(mountAssets).flatMap((sides) => Object.values(sides).map((asset) => asset.fileName)),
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
        groupCount: suspensionMetadata.length,
        sourceProfile: suspensionProfile,
        groups: suspensionMetadata
      },
      rollersEnabled: Boolean(ir.mobility.tracks[0].rollersEnabled),
      lateralPlacement,
      track: {
        segmentPartGuid: beltPart.guid,
        segmentPartName: beltPart.name,
        linkCountPerSide: tracks.linkCount,
        perimeterM: tracks.perimeterM,
        requestedPitchM: tracks.requestedPitchM,
        appliedPitchM: tracks.appliedPitchM,
        chunkCountPerSide: tracks.chunks.length,
        files: trackFiles,
        localBounds: trackLocalBounds,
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
  closedPolylineMetrics,
  sampleClosedPolyline,
  circlesFromWheelInstances,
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
  trackSkinInfluence,
  addMeshTangents,
  resolveLateralPlacement,
  buildSprocketRunningGearAssets
};
