'use strict';

// Suspension coordinates are GEM body-space offsets, never wheel-local
// coordinates. Slot zero is reserved by EPLY. Slot one is always the body.
const { encodeEply, parseEply } = require('../goh/eply');
const { addMeshTangents } = require('./mesh-tangents');

const clamp = t => Math.max(0, Math.min(1, t));
const add = (a,b) => a.map((v,i)=>v+b[i]);
const sub = (a,b) => a.map((v,i)=>v-b[i]);
const mean = points => [0,1,2].map(i=>points.reduce((s,p)=>s+p[i],0)/points.length);
const driver = (part,type) => part.model.drivenBy.find(d=>d.type===type);
const rigid = index => ({boneIndices:[index,0,0,0],skinWeight:1});
function blend(a,b,t) {
  if (a===b || t<=0) return rigid(a);
  if (t>=1) return rigid(b);
  return {boneIndices:[a,b,0,0],skinWeight:1-t};
}
function rotate(v, angle) {
  const c=Math.cos(angle),s=Math.sin(angle);
  return [v[0]*c-v[2]*s,v[1],v[2]*c+v[0]*s];
}
function hinge(v,from,to) {
  // Linear skinning under vertical sliders approximates the change of
  // pitch. Lock the end bearings, with the transition along the arm.
  const length=to[0]-from[0];
  if (Math.abs(length)<1e-5) throw Error('degenerate lever');
  return clamp((v[0]-from[0])/length);
}
function singleArm(ctx) {
  const {parts,station,scale,profile}=ctx;
  const arm=parts.find(p=>driver(p,'suspensionArm'));
  const length=arm.detail.targetLengthM*scale;
  if (!(length>0 && Number.isFinite(length))) throw Error('missing arm length');
  const source=arm.mesh.pivotGem;
  // Read orientation AFTER Sprocket front/rear and side transforms.
  const sign=Math.sign(mean(arm.mesh.vertices.map(v=>v.position))[0]-source[0]);
  const angle=sign*(profile.targetAngleDeg||0)*Math.PI/180;
  const hub=station.hubs[0];
  const end=hub.position;
  const offset=rotate([sign*length,0,0],angle);
  const pivot=sub(end,offset);
  // Seat the single arm against the hull-facing tyre face, not at
  // the midpoint of the tyres. Both offsets are station-local GEM units.
  const torsion=ctx.family==='torsionBarSuspension' && Number.isFinite(hub.innerFace);
  const christie=ctx.family==='christieSuspension' && Number.isFinite(hub.innerFace);
  const outward=ctx.side==='left'?1:-1;
  if (torsion || christie) {
    const lug=arm.detail.sourceAxleOffsetRaw*ctx.mountScale*scale/1000;
    if (!(lug>0)) throw Error('missing suspension axle offset');
    pivot[1]=hub.innerFace-outward*lug;
  }
  const delta=sub(pivot,source);
  return parts.map(part=>{
    if (torsion && driver(part,'torsionBar')) {
      // The shifted pivot can shorten the available half-width. Preserve
      // the fixed end and stop the bar at the hull centre plane.
      const reach=outward*(pivot[1]+station.center[1]);
      const {min,max}=part.detail.bounds;
      const ratio=Math.min(1,reach/(max[1]-min[1]));
      if (!(ratio>0)) throw Error('invalid torsion pivot');
      return {part,role:'fixed',weights:()=>rigid(1),
        point:v=>{const p=add(v,delta);p[1]=pivot[1]+(p[1]-pivot[1])*ratio;return p;},
        normal:n=>[n[0],n[1]/ratio,n[2]]};
    }
    if (driver(part,'wheelMount') || driver(part,'torsionBar'))
      return {part,role:'fixed',delta,weights:()=>rigid(1)};
    if (part===arm) return {part,role:'arm',from:pivot,to:end,angle,
      point:v=>add(pivot,rotate(sub(v,source),angle)),
      weights:v=>blend(1,hub.slot,hinge(v,pivot,end))};
    if (driver(part,'axleRod')) {
      const rod=axle(part,hub);
      if (torsion || christie) {
        const {min,max}=part.detail.bounds;
        const span=max[1]-min[1];
        if (!(span>0)) throw Error('empty suspension axle');
        const ratio=(end[1]-hub.innerFace)*outward/span;
        rod.point=v=>{
          const p=add(v,rod.delta);
          p[1]=hub.innerFace+(v[1]-(outward>0?min[1]:max[1]))*ratio;
          return p;
        };
        rod.normal=n=>[n[0],n[1]/ratio,n[2]];
      }
      return rod;
    }
    const spring=driver(part,'coilSpring');
    if (spring) {
      // Christie spring offsets are relative to the arm plane, inboard of the tyre.
      const {armVerticalOffset,armHorizontalOffset}=spring.info;
      const unit=ctx.mountScale*scale/1000;
      const lug=add([end[0],pivot[1],end[2]],rotate([0,outward*armHorizontalOffset*unit,
        armVerticalOffset*unit],angle));
      const coil=profile.coil;
      if (!(coil?.lengthM>0 && coil.diameterM>0 && Number.isFinite(coil.angleDeg)))
        throw Error('missing coil dimensions');
      const tilt=-coil.angleDeg*Math.PI/180;
      const z=part.mesh.vertices.map(v=>v.position[2]);
      const low=Math.min(...z), span=Math.max(...z)-low;
      const radiusScale=coil.diameterM*1000/(spring.info.modelDiameter*ctx.mountScale);
      const axial=coil.lengthM*scale/span;
      if (!(span>0 && radiusScale>0)) throw Error('invalid spring');
      const point=v=>add(lug,rotate([v[0]*radiusScale,
        (v[1]-part.mesh.pivotGem[1])*radiusScale,(v[2]-low)*axial],tilt));
      return {part,role:'coil',from:lug,to:add(lug,rotate([0,0,span*axial],tilt)),point,
        normal:n=>rotate([n[0]/radiusScale,n[1]/radiusScale,n[2]/axial],tilt),
        weights:(_,v)=>blend(hub.slot,1,clamp((v[2]-low)/span))};
    }
    throw Error('unknown single-arm component '+part.model.fileId);
  });
}
function axle(part,hub) {
  const {min,max}=part.detail.bounds;
  return {part,role:'axle',delta:[hub.position[0]-(min[0]+max[0])/2,0,
    hub.position[2]-(min[2]+max[2])/2],weights:()=>rigid(hub.slot)};
}
// Opposed arms. Match the distal bearing after reflection: the source
// name 'front' can point to the rear in a reversed VVSS assembly.
function paired(ctx) {
  const {parts,station}=ctx;
  const hubs=station.hubs.slice().sort((a,b)=>a.position[0]-b.position[0]);
  const arms=parts.filter(p=>driver(p,'suspensionArm')).sort((a,b)=>
    a.detail.bounds.min[0]-b.detail.bounds.min[0]);
  const plan=parts.filter(p=>driver(p,'wheelMount')).map(part=>
    ({part,role:'fixed',weights:()=>rigid(1)}));
  if (hubs.length!==2 || arms.length!==2) throw Error('paired axle layout');
  for(const [i,arm] of arms.entries()) {
    const hub=hubs[i], from=arm.mesh.pivotGem, to=hub.position;
    const def=driver(arm,'suspensionArm').info;
    const rod=parts.find(p=>driver(p,'axleRod')?.fileId===def.axleFileID+'Rod');
    if(!rod)throw Error('missing paired axle');
    // Use the rest angle and length supplied with the component. Register
    // its distal bearing to the wheel with a single planar similarity.
    const span=def.modelArmLength*ctx.scale*ctx.mountScale/1000;
    const sign=i===0?-1:1;
    const rest=-sign*def.armPreBendAngle*Math.PI/180;
    const axis=sub(to,from);
    const angle=Math.atan2(sign*axis[2],sign*axis[0])-rest;
    const factor=Math.hypot(axis[0],axis[2])/span;
    if(!(factor>0 && Number.isFinite(factor)))throw Error('invalid arm dimensions');
    const point=v=>{
      const d=sub(v,from);
      return add(from,rotate([factor*d[0],d[1],factor*d[2]],angle));
    };
    plan.push({part:arm,role:'arm',from,to,angle,point,
      weights:p=>blend(1,hub.slot,hinge(p,from,to))},axle(rod,hub));
  }
  if(plan.length!==parts.length)throw Error('unmapped paired component');
  return plan;
}
// Leaf assemblies have two opposed rockers. Preserve the authored at-rest
// mesh, including the paired bogie pivots already baked by transformChain.
function leaf(ctx) {
  const {parts,station}=ctx, hubs=station.hubs.slice().sort((a,b)=>a.position[0]-b.position[0]);
  const sortByX=(a,b)=>a.detail.bounds.min[0]-b.detail.bounds.min[0];
  const rods=parts.filter(p=>driver(p,'axleRod')).sort(sortByX);
  const arms=parts.filter(p=>driver(p,'suspensionArm')).sort(sortByX);
  const bogies=parts.filter(p=>/BogieModel$/i.test(p.model.fileId)).sort(sortByX);
  if(hubs.length!==4 || rods.length!==4 || arms.length!==2 || bogies.length!==2)
    throw Error('leaf assembly does not have four axles');
  const plan=parts.filter(p=>driver(p,'wheelMount')).map(part=>
    ({part,role:'fixed',weights:()=>rigid(1)}));
  hubs.forEach((hub,i)=>plan.push(axle(rods[i],hub)));
  arms.forEach((arm,i)=>{
    const a=hubs[2*i],b=hubs[2*i+1],rocker=bogies[i];
    const from=arm.mesh.pivotGem, to=rocker.mesh.pivotGem;
    plan.push({part:rocker,role:'bogie',from:a.position,to:b.position,
      weights:p=>blend(a.slot,b.slot,hinge(p,a.position,b.position))});
    // Two influences are available in a 56-byte GEM vertex. Blend to the
    // inboard axle, then follow both wheels at the rocker bearing.
    const inner=i===0?b:a,outer=i===0?a:b;
    const knee=hinge(inner.position,from,to);
    if(!(knee>0 && knee<1))throw Error('invalid leaf bearing order');
    plan.push({part:arm,role:'arm',from,to,weights:p=>{
      const t=hinge(p,from,to);
      return t<knee ? blend(1,inner.slot,t/knee)
        : blend(inner.slot,outer.slot,0.5*(t-knee)/(1-knee));
    }});
  });
  if(plan.length!==parts.length)throw Error('unmapped leaf component');
  return plan;
}
function descriptors(ctx) {
  if (['torsionBarSuspension','christieSuspension'].includes(ctx.family) && ctx.station.hubs.length===1)
    return singleArm(ctx);
  if (['vvss','hvss'].includes(ctx.family)) return paired(ctx);
  if (ctx.family==='leafSpringSuspension') return leaf(ctx);
  throw Error('unverified suspension layout');
}
function compileSide(ctx) {
  const {side,stations,bones}=ctx;
  if (!stations.length || bones.length>254) throw Error('unsupported palette');
  if (!ctx.parts?.length) throw Error('missing suspension components');
  const batches=[],active=new Map();
  for (const station of stations) {
    const plan=descriptors({...ctx,station});
    if (!plan.some(p=>p.role==='fixed') || !plan.some(p=>p.role==='arm') ||
        !plan.some(p=>p.role==='axle')) throw Error('incomplete assembly');
    for (const piece of plan) {
      const {part,role,weights,point,delta,angle,from,to}=piece;
      const {material,indices,vertices}=part.mesh;
      let batch=active.get(material);
      if (!batch || batch.vertices.length+vertices.length>65535) {
        batch={material,vertices:[],indices:[],skin:{bones,suspension:true},ranges:[]};
        batches.push(batch);
        active.set(material,batch);
      }
      const start=batch.vertices.length;
      let low=1,high=0;
      for (const vertex of vertices) {
        const p=point?point(vertex.position):add(vertex.position,delta||[0,0,0]);
        const n=piece.normal?piece.normal(vertex.normal):angle?rotate(vertex.normal,angle):vertex.normal;
        const norm=Math.hypot(...n)||1;
        const binding=weights(p,vertex.position);
        const [a,b]=binding.boneIndices;
        const motion=(a>1?binding.skinWeight:0)+(b>1?1-binding.skinWeight:0);
        low=Math.min(low,motion);
        high=Math.max(high,motion);
        batch.vertices.push({position:add(p,station.center),uv:vertex.uv,
          normal:piece.normal?n.map(x=>x/norm):n,...binding});
      }
      if ((role==='fixed' && high!==0) || (role==='axle' && low!==1) ||
          ((role==='arm' || role==='coil') && (low>.05 || high<.95)))
        throw Error('invalid bearing weights on '+part.model.fileId);
      for(const i of indices)batch.indices.push(start+i);
      batch.ranges.push({station:station.id,model:part.model.fileId,role,start,
        count:vertices.length,from:from&&add(from,station.center),to:to&&add(to,station.center)});
    }
  }
  return batches.map((batch,i)=>{
    const data=encodeEply(addMeshTangents(batch));
    const check=parseEply(data);
    if(check.vertexCount!==batch.vertices.length || !check.skin)throw Error('skin readback');
    const file='s2g_susp_'+side+'_'+i+'.ply';
    return {file,data,ranges:batch.ranges,triangles:batch.indices.length/3};
  });
}
function compileSuspension(input) {
  try {
    const built={};
    for (const side of ['left','right']) built[side]=compileSide({...input,...input.sides[side],side});
    return {level:2,family:input.family,mode:'GEM_SKIN',built};
  } catch(error) {
    // All-or-nothing. The original, unmodified meshes are kept until both
    // sides have been encoded and read back successfully.
    return {level:1,family:input.family,mode:'rigid',reason:error.message};
  }
}
module.exports={compileSuspension,blend,mean,sub};
