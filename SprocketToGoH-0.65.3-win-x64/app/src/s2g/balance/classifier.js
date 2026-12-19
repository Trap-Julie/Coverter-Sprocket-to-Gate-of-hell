'use strict';

function classifyVehicle(ir) {
  const massT = Number(ir.physical.massKg) / 1000;
  const primaryWeapon = ir.weapons[0] || null;
  const hasTurret = ir.weapons.some((weapon) =>
    weapon.mountProfile === 'TURRET_MAIN' || weapon.mountProfile === 'SECONDARY_TURRET'
  );
  const reasons = [];
  let type = 'experimental';
  let confidence = 0.55;

  if (!Number.isFinite(massT) || massT <= 0) {
    reasons.push('La masse est absente ou invalide.');
    return { type, confidence: 0.25, reasons };
  }

  if (!hasTurret && primaryWeapon) {
    const barrelRatio = primaryWeapon.barrelLengthMm && primaryWeapon.caliberMm
      ? primaryWeapon.barrelLengthMm / primaryWeapon.caliberMm
      : null;
    if (barrelRatio !== null && barrelRatio < 30) {
      type = 'assault_gun';
      reasons.push(`Canon court fixe ou en casemate détecté (L/${barrelRatio.toFixed(1)}).`);
    } else {
      type = 'tank_destroyer';
      reasons.push('Canon principal fixe ou en casemate détecté.');
    }
    reasons.push(`Masse : ${massT.toFixed(2)} t.`);
    return { type, confidence: 0.78, reasons };
  }

  if (massT < 15) type = 'light_tank';
  else if (massT < 40) type = 'medium_tank';
  else if (massT < 60) type = 'heavy_tank';
  else type = 'super_heavy_tank';

  reasons.push(`Tranche de masse : ${massT.toFixed(2)} t.`);
  if (hasTurret) {
    reasons.push('Le canon principal appartient à une tourelle rotative.');
    confidence += 0.15;
  }
  if (primaryWeapon && Number.isFinite(primaryWeapon.caliberMm)) {
    reasons.push(`Calibre principal : ${primaryWeapon.caliberMm} mm.`);
    confidence += 0.05;
  }

  return { type, confidence: Math.min(confidence, 0.9), reasons };
}

module.exports = { classifyVehicle };
