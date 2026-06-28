'use strict';

const PROXY_PROFILES = Object.freeze([
  {
    id: 'medium_tank_75mm_m3',
    vehicleTypes: ['medium_tank'],
    gunIds: ['75mm_m3'],
    archiveRelativePath: 'resource/entity/-vehicle.pak',
    sourceDirectory: '-vehicle/ussr/tank_medium/m4a2_75_early_rus',
    sourceEntity: 'm4a2_75_early_rus',
    referencePowerHp: 410,
    referenceMassKg: 31842,
    notes: 'M4A2 proxy selected because its primary weapon is the matched 75mm_m3.'
  }
]);

function selectProxyProfile(vehicleType, gunId) {
  return PROXY_PROFILES.find((profile) =>
    profile.vehicleTypes.includes(vehicleType) && profile.gunIds.includes(gunId)
  ) || null;
}

module.exports = { PROXY_PROFILES, selectProxyProfile };

