'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {arrayStationCenters} = require('../src/s2g/geometry/sprocket-running-gear-layout');
const {mirrorSprocketRunningGearWheelMeshSide: wheelMirror,
  mirrorSprocketRunningGearMountModelSide: mountMirror} = require('../src/s2g/geometry/sprocket-running-gear');
const {parseEply} = require('../src/s2g/goh/eply');
const wheel = {kind:'roadwheel', suspensionKind:'christie', diameterM:.75,
  transform:{positionM:[0,.026,-1.922]}, array:{count:5,spacingMode:0,
    spacingM:.193,lengthM:6,xOriginM:-3,xOffsetM:1.078,perGroup:2,groupSpacingM:.25}};
const centers = opts => arrayStationCenters({...wheel,array:{...wheel.array,...opts}});
const mm = opts => centers(opts).map(x=>Math.round(x*1000));
assert.deepEqual(mm({}),[-1547,-604,339,1282,2225]);
assert.deepEqual(mm({perGroup:1}),mm({}));
assert.deepEqual(mm({count:1}),[-1547]);
assert.deepEqual(mm({spacingMode:2,count:3}),[-1547,-604,396]);
assert.equal(centers({spacingMode:1}).length,5);
for (const side of ['left','right']) {
  assert.equal(wheelMirror(side,wheel),side==='right');
  for (const mountRearFacing of [false,true]) {
    assert.equal(mountMirror(side,{...wheel,mountRearFacing}),mountRearFacing ? side==='left' : side==='right');
  }
}
// Optional native exports: test actual vertex positions on both sides.
for (const dir of process.argv.slice(2)) {
  const g=JSON.parse(fs.readFileSync(path.join(dir,'s2g-vehicle-visual.json'))).sprocketRunningGear;
  const {family,level,batches}=g.suspension.mechanics;
  assert.equal(family,'christieSuspension');
  assert.equal(level,2);
  assert(g.validation.runningGear.ok);
  const files=fs.readdirSync(dir,{recursive:true});
  for (const side of ['left','right']) {
    const groups=g.suspension.groups.filter(x=>x.side===side);
    const sign=side==='left'?1:-1;
    let coils=0;
    for (const b of batches.filter(x=>x.side===side)) {
      const file=files.find(f=>path.basename(f)===b.file);
      const {vertices}=parseEply(fs.readFileSync(path.join(dir,file)));
      for (const r of b.ranges) {
        if (r.role==='coil') coils++;
        if (r.role==='axle') continue;
        const hub=groups[r.station].positionGem[1];
        assert(vertices.slice(r.start,r.start+r.count).every(v=>sign*(v.position[1]-hub)<0),
          b.file+' '+r.model+' must stay inboard of the hub');
      }
    }
    assert(groups.length>0);
    assert.equal(coils,groups.length);
  }
  console.log('PASS',path.basename(dir),g.suspension.groups.length,'Christie stations');
}
console.log('PASS Christie count, spacing, grouping and orientation');
