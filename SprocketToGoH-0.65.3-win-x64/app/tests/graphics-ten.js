'use strict';
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const {visualEntityId} = require('../src/s2g/goh/vehicle-visual');
const {resolveWeaponRigPlan,withWeaponFrames} = require('../src/s2g/geometry/sprocket-rig');
const {applyWorldTransform} = require('../src/s2g/geometry/coordinate-system');
const {buildPreviewScene} = require('../src/gui/preview');
const id = suffix=>visualEntityId('long_name_'.repeat(12)+suffix,null,false,'native',20);
assert(id('A').length<=24);
assert.notEqual(id('A'),id('B'));
assert.equal(id('A'),id('A'));
const nodes=[],weapons=[];
for (const [i,yaw] of [90,270,42,-126].entries()) {
  const offset=i*10;
  function add(tag,slot,positionM,angle=0,scale=[1,1,1]) {
    nodes.push({tags:[tag],objectVuid:offset+slot,parentVuid:slot===1?-1:offset+slot-1,
      transform:{positionM,rotationRaw:[0,angle,0],scale}});
  }
  add('turretRing',1,[i,0,0],yaw);
  add('mantlet',2,[0,0,.2],0,[.4,.5,.5]);
  add('trunnions',3,[0,0,0]);
  add('cannon',4,[0,.15,-.1]);
  weapons.push({objectVuid:offset+4,turretTraverseDeg:{ringObjectVuid:offset+1}});
}
const ir={scene:{nodes},weapons};
const prepared=withWeaponFrames(ir);
const map=new Map(prepared.scene.nodes.map(n=>[n.objectVuid,n]));
const plan=resolveWeaponRigPlan(ir);
function near(a,b) {assert(Math.abs(a-b)<1e-6,[a,b].join(' != '));}
for(const [i,t] of plan.turrets.entries()) {
  const g=t.guns[0], yaw=nodes[i*4].transform.rotationRaw[1]*Math.PI/180;
  near(g.pivotInTurretGem[0],.2);
  near(g.pivotInTurretGem[1],0);
  near(g.localAxes[0][0],Math.cos(yaw));
  near(g.localAxes[0][1],-Math.sin(yaw));
  const [x,y,z]=applyWorldTransform([0,0,0],g.weaponObjectVuid,map);
  near(x,i+.1*Math.sin(yaw)); near(y,.15); near(z,.1*Math.cos(yaw));
}
assert(!nodes[1].transform.childScale);
console.log('PASS model names, four azimuths, trunnion pivots, independent mantlet scale');
for(const root of process.argv.slice(2)){
  const read = name=>JSON.parse(fs.readFileSync(path.join(root,name),'utf8'));
  const manifest=read('s2g-playable-manifest.json');
  const scene=buildPreviewScene(root);
  assert.equal(scene.transformSource,'mdl_bone_volumeview_instances');
  assert(scene.meshCount>0);
  const model=fs.readFileSync(path.join(scene.entityDirectory,manifest.visual.modelVfs),'utf8');
  for(const c of manifest.weapon.cannons) {
    if(c.gunBone) assert(model.includes('{bone revolute "'+c.gunBone+'"'));
    assert(model.includes('{bone "'+c.foresightBone+'"'));
  }
  if(manifest.entityId==='s2g_pt_93_native_playable'){
    const visual=read('s2g-vehicle-visual.json');
    for(const i of [2,3,4]){
      const mount=scene.meshes.find(m=>m.file==='gun_mount_'+i+'.ply');
      const p=mount.positions.filter((_,k)=>k%3===(i===4?0:2));
      if(i===2) assert(Math.min(...p)<-20);
      if(i===3) assert(Math.max(...p)>20);
      if(i===4) {
        const y=mount.positions.filter((_,k)=>k%3===1);
        assert(Math.max(...y)<29 && Math.min(...y)<25);
      }
      const muzzle=visual.sprocketWeapons.muzzles.find(m=>m.index===i);
      assert.equal(muzzle.placement,'custom_barrel_rim');
      assert(muzzle.positionGem[0]>0);
    }
  }
  console.log('PASS preview and model',manifest.entityId,scene.meshCount,manifest.weapon.cannons.length);
}
