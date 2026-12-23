'use strict';
const assert=require('node:assert/strict');
const {compileSuspension}=require('../src/s2g/geometry/suspension');
function part(type) {
  const vertices=[[0,0,0],[.5,0,.2],[1,0,0]].map(position=>({
    position,normal:[0,-1,0],uv:[position[0],position[2]]
  }));
  return {
    mesh:{vertices,pivotGem:[0,0,0],material:'ok.mtl',indices:[0,1,2]},
    model:{fileId:type,drivenBy:[{type}]},
    detail:{targetLengthM:1,bounds:{min:[0,0,0],max:[1,0,.2]}}
  };
}
function side(letter) {
  return {parts:['wheelMount','suspensionArm','axleRod'].map(part),
    stations:[{id:0,center:[0,0,0],hubs:[{position:[0,0,0],slot:2}]}],
    bones:['body','suspension_'+letter+'1']};
}
const input={family:'torsionBarSuspension',scale:1,profile:{targetAngleDeg:0},
  sides:{left:side('l'),right:side('r')}};
const good=compileSuspension(input);
assert.equal(good.level,2,good.reason);
for(const mutate of [
  m=>m.sides.right.parts.pop(),
  m=>m.sides.left.bones=Array(255).fill('body'),
  m=>m.family='unknown',
  m=>m.sides.right.parts[1].detail.targetLengthM=0,
  m=>m.sides.right.stations=[]
]) {
  const m=structuredClone(input);
  mutate(m);
  const original=structuredClone(m);
  const result=compileSuspension(m);
  assert.equal(result.level,1);
  assert.equal(result.mode,'rigid');
  assert(result.reason);
  assert.equal(result.built,undefined);
  assert.deepEqual(m,original);
}
console.log('PASS suspension, five atomic fallbacks and source mesh preservation');
