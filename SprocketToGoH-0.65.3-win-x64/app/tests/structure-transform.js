'use strict';

const assert = require('node:assert/strict');
const { ADDON_GUID, createStructureTransform } = require('../src/s2g/geometry/structure-transform');
const { sprocketToGem, shouldMirrorImplicitSprocketStructure } = require('../src/s2g/geometry/gem-mesh');
const zero = [0,0,0];
function node(objectVuid, parentVuid, tag, positionM = zero, rotationRaw = zero, scale = [1,1,1]) {
  return { objectVuid, parentVuid, tags:[tag], guid:tag === 'addon' ? ADDON_GUID : tag,
    transform:{ positionM, rotationRaw, scale } };
}
function project(nodes, vertex, role = 'hull_attachment') {
  return createStructureTransform({ ...nodes[0], role }, new Map(nodes.map(n => [n.objectVuid,n])))(vertex);
}
function near(actual, expected) {
  assert(Math.hypot(...actual.map((n,i)=>n-expected[i])) < 1e-8,
    JSON.stringify({actual,expected}));
}
const hull = node(0,-1,'plateStructure');
const centred = node(1,0,'addon');
const shifted = node(1,0,'addon',[1,2,3]);
near(project([centred,hull],zero),zero);
near(project([shifted,hull],zero),[1,2,3]);
near(project([centred,hull],[1,2,3]),[1,2,3]);
near(project([shifted,hull],[0,2,0]),[1,4,3]);
near(project([shifted,hull],[-2,0,0]),[-1,2,3]); // mesh rotated, hinge unchanged
near(project([node(1,0,'addon',[1,0,0],[0,0,90]),hull],[2,0,0]),[1,2,0]);
const turret = node(5,0,'turretRing',[1,2,3],[0,90,0]);
const nested = [node(2,1,'addon',[0,0,2],[90,0,0]),node(1,5,'addon',[0,1,0]),turret,hull];
near(project(nested,[0,3,0],'turret'),[6,3,3]);
near(project([node(1,0,'addon',[1,0,0],[90,90,0],[2,3,4]),hull],[1,1,1]),[4,-4,-2]);
near(project([node(1,0,'addon',zero,[90,90,90]),hull],[1,2,3]),[1,-3,2]);
near(project([centred,node(0,-1,'plateStructure',[0,1,0],zero,[-1,2,1])],[2,3,0]),[-2,7,0]);
const rack = node(0,-1,'ammoRack',[1,0,1],[0,0,90],[.08,.535,.24]);
near(project([shifted,rack],[0,0,-1]),[-1,1,3]);
const support = node(7,8,'trunnions');
const hinge = node(2,7,'addon',[0,0,2.99270749],[90,0,0]);
for(const scale of [[.369,.5,.5],[1,1,1],[2,3,4]]) {
  const chain=[hinge,support,node(8,0,'mantlet',[0,0,1],zero,scale),hull];
  const p=project(chain,[0,-3.33,0],'gun_mount');
  near(p,[0,0,.66270749]);
  near(sprocketToGem(p,20),[13.2541498,0,0]);
  const child=node(3,2,'addon',[0,-2,0]);
  near(project([child,...chain],[0,-1.33,0],'gun_mount'),p);
}
const flags={sourceFlags:4,role:'hull_attachment',transform:{mirrorVuid:-1}};
assert(shouldMirrorImplicitSprocketStructure(flags));
assert(!shouldMirrorImplicitSprocketStructure({...flags,transform:{mirrorVuid:12}}));
console.log('PASS structural hinges, nested transforms, Euler order, scales, mirror and GEM axes');

const { bindSingleTurretAddons } = require('../src/s2g/geometry/sprocket-rig');
const primary = { ringObjectVuid: 5, gunMountStructureVuids:[10] };
const plan = { profile:'SINGLE_TURRET', turrets:[{ ringObjectVuid:5, guns:[{}],
  mounts:[{ virtual:true, gunMountStructureVuids:[11,12] }] }] };
const plates = [{guid:ADDON_GUID,role:'gun_mount',objectVuid:11}];
assert.deepEqual(bindSingleTurretAddons(primary,plan,plates).gunMountStructureVuids,[10,11]);
assert.equal(bindSingleTurretAddons(primary,{...plan,profile:'MULTI_TURRET'},plates),primary);
assert.deepEqual(primary.gunMountStructureVuids,[10]);
console.log('PASS single-turret coaxial addon binding and multi-turret isolation');
