'use strict';
// Check the single-turret exports used in the regression suite. Pass one
// blueprint and the matching mod directory. No source game files are written.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {parseEply} = require('../src/s2g/goh/eply');
const {ADDON_GUID} = require('../src/s2g/geometry/structure-transform');
const read = f => JSON.parse(fs.readFileSync(f,'utf8').replace(/^\uFEFF/,''));
const [file, mod] = process.argv.slice(2);
const bp = read(file);
const meta = read(path.join(mod,'s2g-vehicle-visual.json'));
const objects = new Map(bp.objects.map(o=>[o.vuid,o]));
const files = fs.readdirSync(mod,{recursive:true});
const rig = meta.riggedVisual.primaryRig;
assert(rig && !rig.casemate && meta.riggedVisual.weaponRigPlan.profile === 'SINGLE_TURRET');
function rotate(v,i,j,degrees) {
  const rad=degrees*Math.PI/180, c=Math.cos(rad), s=Math.sin(rad);
  const x=v[i],y=v[j];
  v[i]=c*x-s*y;
  v[j]=s*x+c*y;
}
// Independent Euler rotations on raw blueprint data. These fixtures have
// single-axis mechanical ancestors, with visual scale only on mantlets/racks.
function world(o,p) {
  let anchor=false, offset=[0,0,0];
  const visited = new Set();
  while(o) {
    assert(!visited.has(o.vuid));
    visited.add(o.vuid);
    if(o.guid!==ADDON_GUID) anchor=true;
    const {scale,rot,pos}=o.transform;
    for(const v of [p,offset]) {
      for(let i=0;i<3;i++) v[i]*=v===p && ('mantlet' in o || 'ammoRack' in o)
        ? Math.sign(scale[i]) : scale[i];
      rotate(v,0,1,rot[2]);
      rotate(v,1,2,rot[0]);
      rotate(v,2,0,rot[1]);
    }
    const target=anchor?offset:p;
    for(let i=0;i<3;i++) target[i]+=pos[i];
    o=objects.get(o.pvuid);
  }
  return p.map((x,i)=>x+offset[i]);
}
let count=0, points=0, maxError=0;
for(const part of meta.riggedVisual.parts) {
  const ply = parseEply(fs.readFileSync(path.join(mod,files.find(f=>path.basename(f)===part.fileName))));
  let start=0;
  for(const s of meta.structures.filter(s=>part.objectVuids.includes(s.objectVuid))) {
    const block=ply.vertices.slice(start,start+s.vertexCount);
    start+=s.vertexCount;
    const o=objects.get(s.objectVuid);
    if(o.guid!==ADDON_GUID) continue;
    const src=bp.blueprints.find(b=>b.id===o.structureBlueprintVuid).blueprint;
    const flat=bp.meshes.find(m=>m.vuid===src.bodyMeshVuid).meshData.mesh.vertices;
    const original=[];
    for(let i=0;i<flat.length;i+=3) original.push(world(o,flat.slice(i,i+3)));
    for(const {position:[x,y,z]} of block) {
      let gem=[x,y,z];
      if(part.id==='turret') gem=[x,-y,z].map((v,i)=>v+rig.turretPivotGem[i]);
      if(part.id==='gun_mount') gem=[x,z,y].map((v,i)=>v+rig.gunPivotGem[i]);
      const [a,b,c]=gem.map(v=>v/meta.sprocketRunningGear.gemScale);
      const err=Math.min(...original.map(p=>Math.hypot((s.mirrored?b:-b)-p[0],c-p[1],a-p[2])));
      assert(err<1e-5,'VUID '+o.vuid+' error (m) '+err);
      maxError=Math.max(maxError,err);
      points++;
    }
    count++;
  }
  assert.equal(start,ply.vertexCount);
}
assert(count>0 && points>0);
console.log(path.basename(mod),{count,points,maxErrorM:maxError});

