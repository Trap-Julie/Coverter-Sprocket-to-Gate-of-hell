'use strict';
const assert=require('node:assert/strict');
const {arrayStationCenters,wheelArrayHeightAtM}=require('../src/s2g/geometry/sprocket-running-gear-layout');
const roller={kind:'roller',diameterM:.27,transform:{positionM:[0,.841,-2.397]},
 array:{spacingMode:0,spacingM:.686,count:6,angleDeg:3.04727173,yOffsetM:.841,
 lengthM:6,xOriginM:-3,xOffsetM:.603,syncLengthEnabled:false}};
const xs=arrayStationCenters(roller);
assert.equal(xs.length,6);
// SAB-5A side cutout centres measured independently on the hull.
[-2.25,-1.298,-.35,.613,1.562,2.52].forEach((x,i)=>assert(Math.abs(xs[i]-x)<.015));
for(let i=1;i<xs.length;i++) {
 const dy=wheelArrayHeightAtM(roller,xs[i])-wheelArrayHeightAtM(roller,xs[i-1]);
 assert(Math.abs(Math.hypot(xs[i]-xs[i-1],dy)-.956)<1e-8);
}
const at=opts=>arrayStationCenters({...roller,array:{...roller.array,...opts}});
assert.deepEqual(at({count:1}),[xs[0]]);
at({angleDeg:0,count:2,spacingM:0}).forEach((x,i)=>assert(Math.abs(x-(-2.262+i*.27))<1e-8));
assert(Math.abs(at({syncLengthEnabled:true})[5]-2.397)<1e-8);
console.log('PASS return roller gap, slope, single, zero and synchronized spacing');

const torsion={kind:'roadwheel',suspensionKind:'torsion_bar',diameterM:.55,
 transform:{positionM:[0,.025,-1.389]},
 array:{spacingMode:0,count:5,spacingM:.181,groupSpacingM:.001,perGroup:2,syncLengthEnabled:false}};
const hubs=arrayStationCenters(torsion);
assert.equal(hubs.length,5);
hubs.forEach((v,i)=>assert(Math.abs(v-(-1.114+i*.731))<1e-7));
assert.deepEqual(arrayStationCenters({...torsion,array:{...torsion.array,perGroup:1,groupSpacingM:.4}}),hubs);
console.log('PASS uniform torsion stations ignore stale group settings');
