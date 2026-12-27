'use strict';
require('./structure-transform');
require('./suspension-fallback');
const fs=require('fs'),path=require('path'),assert=require('node:assert/strict');
const {parseEply}=require('../src/s2g/goh/eply');
const {image,encodeDDS,toGemNormal}=require('../src/s2g/geometry/gem-dds');
const {anchor,unwrap}=require('../src/s2g/geometry/plate-atlas');
const {sweep}=require('../src/s2g/geometry/track-belt');
function checkDDS(raw) {
  assert.equal(raw.toString('ascii',0,4),'DDS ');
  const fmt=raw.toString('ascii',84,88);
  assert(['DXT1','DXT5'].includes(fmt));
  let w=raw.readUInt32LE(16),h=raw.readUInt32LE(12),n=0,size=128;
  assert(w>0&&h>0);
  for(;;){
    n++;size+=Math.ceil(w/4)*Math.ceil(h/4)*(fmt==='DXT1'?8:16);
    if(w===1&&h===1)break;
    w=Math.max(w>>1,1);h=Math.max(h>>1,1);
  }
  assert.equal(n,raw.readUInt32LE(28));assert.equal(size,raw.length);
}
for(const [w,h] of [[4,4],[32,16],[13,7],[1,1]])for(const kind of ['normal','alpha','opaque'])checkDDS(encodeDDS(image(w,h),kind));
for(const pixel of [[128,128,255,255],[255,128,128,128]]){
  const n=toGemNormal({width:1,height:1,rgba:Buffer.from(pixel)});
  assert.deepEqual([...n.rgba],[0,128,255,128]);
}
const original=[[0,0,0],[1,0,0],[1,1,0],[0,1,0]];
for(const faceOffset of [1,2,-1,-2]){
 const p=anchor({original},{u:.2,v:.5,w:.3,faceOffset});
 assert(p.every(v=>v>=0&&v<=1));
}
assert.equal(anchor({original},{u:0,v:0,w:1,faceOffset:8}),null);
const mesh={statistics:{scale:20},panels:[],vertices:[]};
for(let i=0;i<100;i++){
 mesh.panels.push({points:original,normal:[0,0,1],start:mesh.vertices.length,back:false});
 mesh.vertices.push(...original.map(position=>({position})));
}
unwrap(mesh);
for(const v of mesh.vertices)assert(v.uv.every(c=>c>=0&&c<=1));
for(const [i,p] of mesh.panels.entries())for(const q of mesh.panels.slice(i+1)){
 const a=p.rect,b=q.rect;
 assert(a.x+a.w<=b.x||b.x+b.w<=a.x||a.y+a.h<=b.y||b.y+b.h<=a.y);
}
const belt=sweep({vertices:[{position:[-.5,0,-.5]},{position:[.5,.1,.5]}]},
 {width:.4,thickness:1,length:.1},20,'test.mtl',48,Math.PI/24,
 x=>({point:[Math.cos(x),Math.sin(x)],tangent:[-Math.sin(x),Math.cos(x)],outward:[Math.cos(x),Math.sin(x)]}),
 ()=>({skinWeight:1,boneIndices:[1,0,0,0],kind:'body'}));
assert.equal(belt.chunks[0].indices.length,48*16*3);
assert.deepEqual(belt.chunks[0].vertices[0].position,belt.chunks[0].vertices.at(-8).position);
// The test circle reaches its lower point at ring 72, upper at ring 24.
function assertScroll(vertices) {
  for(let i=8;i<vertices.length;i++){
    const a=vertices[i-8],b=vertices[i];
    assert.equal(b.uv[1]-a.uv[1],-.5,'expected one negative V repeat per pitch');
    assert.equal(a.uv[0],b.uv[0]);
  }
}
assertScroll(belt.chunks[0].vertices);
for(const [ring,sign] of [[72,-1],[24,1]]){
  const v=belt.chunks[0].vertices,a=v[8*(ring-1)],b=v[8*(ring+1)];
  assert.equal(Math.sign((b.uv[1]-a.uv[1])/(b.position[0]-a.position[0])),sign);
}
console.log('PASS GEM belt scroll direction and pitch');
console.log('PASS DDS, GEM normals, barycentric anchors, UV isolation, belt closure');

const {nativeCrewPlacementProfile}=require('../src/s2g/goh/playable-vehicle');
const occupant=overrides=>nativeCrewPlacementProfile(
 {assignments:[{objectVuid:2,gohPlace:'commander'}]},
 {crewSeatBones:{seats:[{objectVuid:2,bone:'commander'}]}},overrides);
assert.deepEqual(occupant({}).visiblePlaces,[]);
assert.deepEqual(occupant({crewVisibility:[{objectVuid:2,visible:true}]}).visiblePlaces,['commander']);
assert.deepEqual(occupant({crewVisibility:[{place:'commander',visible:false}]}).visiblePlaces,[]);
const {wheelGuidedTrackPath,lowerBeltWeights}=require('../src/s2g/geometry/sprocket-running-gear');
const circles=[{kind:'sprocket',center:[-2,.6],radius:.4},{kind:'roadwheel',center:[2.908,.025],radius:.175},{kind:'idler',center:[3.23,.835],radius:.48}];
const route=wheelGuidedTrackPath(circles);
assert(route.length>3);
for(let i=1;i<route.length;i++){
 const [x,y]=route[i-1],dx=route[i][0]-x,dy=route[i][1]-y;
 if(y>.835||x<2||dx<=0)continue;
 for(const {center:[cx,cy],radius} of circles){
   const t=Math.max(0,Math.min(1,((cx-x)*dx+(cy-y)*dy)/(dx*dx+dy*dy)));
   assert(Math.hypot(x+t*dx-cx,y+t*dy-cy)>=radius-.0001,'belt cuts into wheel');
 }
}
const weight=lowerBeltWeights([[{sourcePosition:[0,0,2.908]}]],circles);
assert.deepEqual(weight([3.069,0],[1,0]).boneIndices,[2,1,0,0]);
assert(Math.abs(weight([3.069,0],[1,0]).skinWeight-.5)<1e-6);
assert.equal(weight([3.069,1],[-1,0]).kind,'body');
const temp=fs.mkdtempSync(path.join(require('os').tmpdir(),'s2g-uv-'));
const sample=path.join(temp,'sample.obj');
try{
 fs.writeFileSync(sample,'v 0 0 0\nv 1 0 0\nv 0 1 0\nvt 0.125 0.25\nf 1/1 2/1 3/1\n');
 assert.deepEqual(require('../src/s2g/geometry/obj-mesh').parseObjFile(sample).vertices[0].uv,[.125,.75]);
}finally{fs.unlinkSync(sample);fs.rmdirSync(temp);}
console.log('PASS hidden crew, optional visible seat, track tangency, suspension interpolation, OBJ V');
function coverage(b){
 const w=b.readUInt32LE(16),h=b.readUInt32LE(12);
 const counts=[];
 for(const [x0,x1] of [[4,444],[452,892],[900,956],[964,1020]]){
 let n=0;
 for(let y=0;y<h;y++)for(let x=x0;x<x1;x++){
 const i=128+16*((y>>2)*(w/4)+(x>>2)),a=b[i],c=b[i+1];
 const t=Math.floor(b.readUIntLE(i+2,6)/2**(3*((y%4)*4+x%4)))%8;
 const A=t<2?b[i+t]:a>c?((8-t)*a+(t-1)*c)/7:t<6?((6-t)*a+(t-1)*c)/5:t===6?0:255;
 if(A<128)n++;
 }
 counts.push(n/((x1-x0)*h));
 }return counts;
}
// Confirm the sign on both runs from slope dV/dX, including mirrored meshes.
function checkGemDirection(vertices) {
  // The tread notch changes radius on alternate rings. Measure direction
  // on the centreline instead of mistaking deep teeth for belt slope.
  const rings=[];
  for(let i=0;i<vertices.length;i+=8){
    const row=vertices.slice(i,i+8);
    assert.equal(row.length,8);
    rings.push({position:[0,1,2].map(k=>row.reduce((sum,v)=>sum+v.position[k]/8,0)),uv:row[0].uv});
  }
  const z=rings.map(v=>v.position[2]),lo=Math.min(...z),hi=Math.max(...z);
  let lower=0,upper=0;
  for(let i=1;i<rings.length;i++){
    const a=rings[i-1],b=rings[i];
    const dx=b.position[0]-a.position[0],dz=b.position[2]-a.position[2];
    if(Math.abs(dx)<1e-5||Math.abs(dz)>.15*Math.abs(dx))continue;
    const sign=Math.sign((b.uv[1]-a.uv[1])/dx);
    if(a.position[2]<lo+.15*(hi-lo)){assert.equal(sign,-1);lower++;}
    if(a.position[2]>hi-.15*(hi-lo)){assert.equal(sign,1);upper++;}
  }
  assert(lower>0&&upper>0,'missing upper or lower track run');
}
const {resolveLateralPlacement,verticalPlacement,runningGearWheelPositionGem}=require('../src/s2g/geometry/sprocket-running-gear');
const near=(x,y)=>assert(Math.abs(x-y)<1e-6,x+' != '+y);
function placement(side,width){
  const mount={transform:{positionM:[-.1,0,0]},mountOffsetM:[0,0,0]};
  return resolveLateralPlacement({mobility:{
    tracks:[{separationM:2*side}],trackBelts:[{widthM:width}],
    runningGear:{trackSides:[-side,side].map(x=>({transform:{positionM:[x,0,0]}})),sprockets:[mount],idlers:[mount]}
  }},1.168,.02,[]);
}
const tp=placement(.7455,.3);
near(tp.trackCenterM,.9955);
near(tp.innerEdgeM,.8455);
near(placement(.7455,.45).innerEdgeM,tp.innerEdgeM);
near(placement(.95,.3).trackCenterM,1.2);
for(const sign of [-1,1]){
 const wheel={side:sign<0?'left':'right',kind:'sprocket',sourcePosition:[sign*.9385,.45,2.0675],widthM:.129,perAxle:1};
 const point=runningGearWheelPositionGem(wheel,tp,20,3.76);
 near(point[1],-sign*1.003*20);near(point[2],.638*20);
}
const tr=verticalPlacement([{kind:'roadwheel',center:[0,-.09713],radius:.1104},
  {kind:'roller',center:[1,.68],radius:.1}],.04,.188);
near(tr.roadLiftM,.24753);
near(tr.circles[1].center[1]+tr.roadLiftM,.868);
console.log('PASS track spacing, wheel spans, hull-relative and ground-relative heights');
function audit(root){
 const json=f=>JSON.parse(fs.readFileSync(path.join(root,f+'.json'),'utf8'));
 const visual=json('s2g-vehicle-visual'),g=visual.sprocketRunningGear;
 const result={name:visual.vehicle.name||visual.vehicle,links:g.track.linkCountPerSide,v:0,t:0,trackV:0,trackT:0,tex:0,bytes:0,materials:0};
 assert.equal(json('s2g-conversion-manifest').status,'ready');
 const modern=!!g.track.optimization;
 let dir;
 for(const f of fs.readdirSync(root,{recursive:true})){
   const full=path.join(root,f),info=fs.statSync(full);
   if(!info.isFile())continue;
   result.bytes+=info.size;
   if(path.basename(f)==='s2g_track_left_0.ply')dir=path.dirname(full);
   if(f.includes('runtime')&&/\.(tga|dds)$/i.test(f)){
     result.tex+=info.size;
     if(modern)checkDDS(fs.readFileSync(full));
   }
 }
 const read=f=>fs.readFileSync(path.join(dir,f));
 const mdl=fs.readdirSync(dir).find(f=>/\.mdl$/i.test(f)&&!/_xx?\.mdl$/.test(f));
 const used=Array.from(read(mdl).toString().matchAll(/"([^"]+\.ply)"/gi),m=>m[1]);
 assert(used.includes('body.ply'));
 if(g.rigidOffsetGem!==undefined){
   const lat=g.lateralPlacement;
   near(lat.trackCenterM,lat.trackSideDatumM+lat.mountDatumM+lat.beltHalfWidthM);
   for(const [side,sign] of [['l',1],['r',-1]]){
     const bone=read(mdl).toString().split('{bone "track'+side+'"')[1];
     const pos=bone.match(/\{Position\s+0\s+(\S+)\s+0\}/);
     near(Number(pos[1])/g.gemScale,sign*lat.trackCenterM);
   }
   result.trackSpacingM=2*lat.trackCenterM;
   result.rigidLiftM=g.rigidOffsetGem/g.gemScale;
 }
 const cache=new Map();
 for(const f of used){
   if(!cache.has(f))cache.set(f,parseEply(read(f)));
   const m=cache.get(f);
   result.t+=m.indexCount/3;result.v+=m.vertexCount;
   assert(m.vertexCount<65536);
   for(const mat of m.materials)assert(fs.existsSync(path.join(dir,mat.name)),mat.name);
   if(f.startsWith('s2g_track_')){
     result.trackV+=m.vertexCount;result.trackT+=m.indexCount/3;
     assert(m.skin);
     if(modern){
       for(const v of m.vertices)assert(v.uv.every(Number.isFinite)&&v.skinWeight>=0&&v.skinWeight<=1);
       assert(m.vertices.some(v=>v.boneIndices[0]===1));
       assertScroll(m.vertices);
       if(g.track.chunkCountPerSide===1)checkGemDirection(m.vertices);
       if(g.track.chunkCountPerSide===1)for(let k=0;k<8;k++){
         const a=m.vertices[k],b=m.vertices.at(k-8);
         assert.deepEqual(a.position,b.position);assert.deepEqual(a.boneIndices,b.boneIndices);
         assert.equal(b.uv[1]-a.uv[1],-result.links);
       }
     }
   }
   if(modern&&m.materials[0].name==='s2g_vehicle.mtl')assert(m.vertices.every(v=>v.uv.every(x=>x>=0&&x<=1)));
 }
 for(const f of fs.readdirSync(dir).filter(x=>x.endsWith('.mtl'))){
   result.materials++;
   for(const match of read(f).toString().matchAll(/\{(?:diffuse|bump|specular)\s+"([^"]+)"/g)){
     const ref=match[1];assert(['.tga','.dds'].some(ext=>fs.existsSync(path.join(dir,ref+ext))),ref);
   }
 }
 if(modern){
   assert.equal(result.trackT,32*result.links);
   const tex=read('textures/runtime/s2g_powertrain_track_diffuse.dds');
   assert.equal(tex.toString('ascii',84,88),'DXT5');
   result.transparent=coverage(tex).map(c=>+c.toFixed(4));
   if(result.name==='SAB - 5A' && fs.existsSync(path.join(dir,'s2g_barrel.mtl'))){
     assert(result.transparent.every(x=>x>.1&&x<.5));
     // Reference capture, original SAB-5A layout only. Distances in metres.
     if(g.track.skinGroups.some(a=>Math.abs(a.centerZM-.025)<1e-4&&Math.abs(a.radiusM-.175)<1e-4)&&result.links===96){
       const rings=cache.get('s2g_track_left_0.ply').vertices.filter((v,i)=>i%8===2)
         .map(v=>[v.position[0]/g.gemScale,(v.position[2]-g.groundOffsetGem)/g.gemScale,
           v.boneIndices[0]===6?v.skinWeight:v.boneIndices[1]===6?1-v.skinWeight:0])
         .filter(([x,z])=>x>2.65&&z<.6);
       const samples=rings.slice(1).map(([x,y,w],i)=>{
         const [a,b,t]=rings[i],dx=x-a,dy=y-b;
         const k=Math.max(0,Math.min(1,((2.908-a)*dx+(.025-b)*dy)/(dx*dx+dy*dy)));
         return [1000*(.175-Math.hypot(a+k*dx-2.908,b+k*dy-.025)),Math.abs(w-t)];
       });
       assert(samples.length>3);
       assert(Math.max(...samples.map(s=>s[0]))<5);
       assert(Math.max(...samples.map(s=>s[1]))<.25);
     }
     assert.match(read('s2g_powertrain_track.mtl').toString(),/\{blend test\}/);
     for(const suffix of ['','_x','_xx']){
       const tube=parseEply(read('s2g_cannons'+suffix+'.ply'));
       assert.equal(tube.materials[0].name,'s2g_barrel'+suffix+'.mtl');
       assert(tube.vertices.every(v=>v.uv.every(c=>c>=0&&c<=1)));
     }
     assert.match(parseEply(read('s2g_internal_gun_1.ply')).materials[0].name,/accessory/);
   }
   const surf=visual.sprocketTextures.textureMetadata.surface;
   assert(surf.panels>0);result.rivets=surf.heads;result.skip=surf.skippedNodes;
   result.decals=visual.sprocketTextures.decalCount;
   result.missing=visual.sprocketTextures.unresolved;
 }
 return result;
}
for(const folder of process.argv.slice(2))console.log(JSON.stringify(audit(folder)));

