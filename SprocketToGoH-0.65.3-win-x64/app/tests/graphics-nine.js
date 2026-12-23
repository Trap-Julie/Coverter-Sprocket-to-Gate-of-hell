'use strict';
const assert = require('node:assert/strict');
const {arrayStationCenters} = require('../src/s2g/geometry/sprocket-running-gear-layout');
const {mirrorSprocketRunningGearMountModelSide: mirror} = require('../src/s2g/geometry/sprocket-running-gear');
const {matchGun} = require('../src/s2g/balance/gun-matcher');
const game = require('../src/s2g/goh/playable-vehicle');
const bogie = {kind:'roadwheel', suspensionKind:'hvss', diameterM:.48, mountScale:.6,
  mountAssemblyLengthM:1.3243, transform:{positionM:[0,0,.051]},
  array:{count:2, perGroup:2, groupSpacingM:.25, spacingMode:0, spacingM:.001, lengthM:6}};
const [a,b] = arrayStationCenters(bogie);
assert(Math.abs(b-a-.6*1.3243-.481)<1e-8);
assert(Math.abs(a-.051-(.6*1.3243+.48)/2)<1e-8);
assert.equal(mirror('left',bogie),false);
assert.equal(mirror('right',bogie),true);
assert.equal(arrayStationCenters({...bogie,array:{...bogie.array,count:1}}).length,1);
const ir = {weapons:[{caliberMm:8},{caliberMm:8}]};
const choices = matchGun(ir.weapons[0],{guns:[]}).matches;
assert.equal(choices[0].reference.caliberMm,7.92);
assert.equal(new Set(choices.map(c=>c.gunId)).size,13);
for(const c of choices) {
  const profile = game.playableGunProfileFromMatch(c);
  const am = game.sprocketMainAmmunitionProfile(ir,profile);
  assert(am.operable && am.machineGun && am.beltRounds>0 && am.totalRounds>0);
  const def = game.cannonWeaponDefinition([{place:'gun',gunId:c.gunId,ammunition:am,foresightBone:'foresight1'}]);
  assert(def.includes(am.initialItem ? '"'+am.initialItem+'" '+am.beltRounds+'}' : 'filled}'));
  assert(game.vehicleAmmoInventory([am,am],null).includes('"'+am.loadout[0].item+'" '+2*am.totalRounds+'}'));
}
const gun = {matchedGunId:'auto',matchedGun:{shellIds:['pool.ap'],ammunitionTypes:['ap'],filling:'pool',magazineRounds:60}};
const spare = game.sprocketMainAmmunitionProfile({weapons:[{caliberMm:76},{caliberMm:20}]},gun,1);
assert.equal(spare.totalRounds,60);
assert.equal(spare.initialItem,'pool ap');
console.log('PASS HVSS spacing/orientation, small breeches, 13 MG belts, combined inventory, magazine fallback');
