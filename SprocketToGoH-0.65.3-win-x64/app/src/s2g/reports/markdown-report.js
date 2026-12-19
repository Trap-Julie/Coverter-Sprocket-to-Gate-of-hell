'use strict';

const { summarizeDiagnostics } = require('../domain/diagnostics');

function displayNumber(value, digits = 2, suffix = '') {
  return Number.isFinite(value) ? `${value.toFixed(digits)}${suffix}` : 'inconnu';
}

function escapeCell(value) {
  return String(value === null || value === undefined ? '' : value).replace(/\|/g, '\\|');
}

function renderMarkdownReport(ir) {
  const lines = [];
  const dimensions = ir.physical.dimensionsM;
  const diagnosticSummary = summarizeDiagnostics(ir.diagnostics);

  lines.push(`# Analyse — ${ir.identity.name}`, '');
  lines.push(`- Source : \`${ir.source.path}\``);
  lines.push(`- Format Sprocket : \`${ir.source.formatVersion || 'inconnu'}\``);
  lines.push(`- Version du jeu : \`${ir.source.gameVersion || 'inconnue'}\``);
  lines.push(`- Confiance globale : ${displayNumber(ir.confidence.overall * 100, 1, ' %')}`);
  lines.push('');

  lines.push('## Résumé', '');
  lines.push('| Champ | Valeur |', '|---|---|');
  const massT = ir.physical.massKg === null ? null : ir.physical.massKg / 1000;
  lines.push(`| Masse | ${displayNumber(massT, 3, ' t')} |`);
  lines.push(`| Longueur châssis | ${displayNumber(dimensions.length, 3, ' m')} |`);
  lines.push(`| Largeur châssis | ${displayNumber(dimensions.width, 3, ' m')} |`);
  lines.push(`| Garde au sol | ${displayNumber(dimensions.groundClearance, 3, ' m')} |`);
  lines.push(`| Classe estimée | ${escapeCell(ir.classification.type)} |`);
  lines.push(`| Équipage occupé | ${ir.crew.occupiedSeatCount} |`);
  lines.push(`| Structures | ${ir.structures.length} |`);
  lines.push(`| Armes | ${ir.weapons.length} |`);
  lines.push(`| Racks de munitions | ${ir.ammunition.totalRackCount} |`);
  lines.push('');

  lines.push('## Classification', '');
  lines.push(`Type : **${ir.classification.type}** (${displayNumber(ir.classification.confidence * 100, 1, ' %')})`, '');
  for (const reason of ir.classification.reasons) lines.push(`- ${reason}`);
  lines.push('');

  lines.push('## Armement', '');
  if (!ir.weapons.length) {
    lines.push('Aucun canon détecté.', '');
  } else {
    lines.push('| Nom | Profil | Calibre | Longueur | Débattement vertical |', '|---|---|---:|---:|---:|');
    for (const weapon of ir.weapons) {
      const elevation = weapon.layingDrive && weapon.layingDrive.elevationDeg;
      const limits = elevation
        ? `${displayNumber(elevation.min, 1, '°')} / ${displayNumber(elevation.max, 1, '°')}`
        : 'inconnu';
      lines.push(`| ${escapeCell(weapon.name)} | ${weapon.mountProfile} | ${displayNumber(weapon.caliberMm, 0, ' mm')} | ${displayNumber(weapon.barrelLengthMm, 0, ' mm')} | ${limits} |`);
    }
    lines.push('');
  }

  lines.push('## Équipage', '');
  if (!ir.crew.seats.length) {
    lines.push('Aucun siège détecté.', '');
  } else {
    lines.push('| Objet | Parent | Occupé | Rôle | Source | Composants pilotés | Position locale Sprocket |', '|---:|---:|---|---|---|---|---|');
    for (const seat of ir.crew.seats) {
      const position = seat.transform.positionM
        .map((value) => displayNumber(value, 3))
        .join(', ');
      lines.push(`| ${seat.objectVuid} | ${seat.parentVuid} | ${seat.occupied ? 'oui' : 'non'} | ${seat.role} | ${escapeCell(seat.roleSource)} | ${escapeCell((seat.operatedComponents || []).join(', '))} | ${position} |`);
    }
    lines.push('', `> Rôles déduits par : ${ir.crew.roleInference && ir.crew.roleInference.method || 'fallback par nombre de sièges'}.`, '');
  }

  lines.push('## Mobilité source', '');
  const engine = ir.mobility.engine;
  const transmission = ir.mobility.transmission;
  lines.push('| Champ | Valeur |', '|---|---|');
  lines.push(`| Cylindres | ${engine ? displayNumber(engine.cylinders, 0) : 'inconnu'} |`);
  lines.push(`| Plage moteur cible | ${engine ? `${displayNumber(engine.targetMinRpm, 0)}–${displayNumber(engine.targetMaxRpm, 0)} tr/min` : 'inconnue'} |`);
  lines.push(`| Transmission | ${transmission && transmission.type ? transmission.type : 'inconnue'} |`);
  lines.push(`| Rapports avant/arrière | ${transmission ? `${transmission.forwardRatios.length}/${transmission.reverseRatios.length}` : 'inconnus'} |`);
  lines.push(`| Séparation des chenilles | ${ir.mobility.tracks.length ? displayNumber(ir.mobility.tracks[0].separationM, 3, ' m') : 'inconnue'} |`);
  lines.push(`| Largeur de chenille | ${ir.mobility.trackBelts.length ? displayNumber(ir.mobility.trackBelts[0].widthM, 3, ' m') : 'inconnue'} |`);
  lines.push('', '> Le générateur jouable combine ces données avec le barbotin, la masse et la surface de contact pour produire la puissance, les vitesses et le comportement terrain GoH.', '');

  lines.push('## Munitions', '');
  if (!ir.ammunition.racks.length) {
    lines.push('Aucun rack détecté.', '');
  } else {
    lines.push('| Objet | Parent | Calibre | Longueur obus | Dimensions du rack | Capacité |', '|---:|---:|---:|---:|---|---:|');
    for (const rack of ir.ammunition.racks) {
      const size = [rack.dimensionsMm.x, rack.dimensionsMm.y, rack.dimensionsMm.z]
        .map((value) => displayNumber(value, 0))
        .join(' × ');
      lines.push(`| ${rack.objectVuid} | ${rack.parentVuid} | ${displayNumber(rack.caliberMm, 0, ' mm')} | ${displayNumber(rack.shellLengthMm, 0, ' mm')} | ${size} mm | ${displayNumber(rack.roundCapacity, 0, ' coups')} |`);
    }
    lines.push('');
  }

  lines.push('## Structures et blindage', '');
  lines.push('| Objet | Rôle | Mesh | Sommets | Faces | Blindage min/max |', '|---:|---|---:|---:|---:|---:|');
  for (const structure of ir.structures) {
    const armor = structure.geometry.armor;
    const armorText = armor
      ? `${displayNumber(armor.minMm, 1)} / ${displayNumber(armor.maxMm, 1)} mm`
      : 'inconnu';
    lines.push(`| ${structure.objectVuid} | ${structure.role} | ${structure.meshVuid} | ${structure.geometry.vertexCount} | ${structure.geometry.faceCount} | ${armorText} |`);
  }
  lines.push('');

  lines.push('## Diagnostics', '');
  lines.push(`Erreurs : ${diagnosticSummary.error} — avertissements : ${diagnosticSummary.warning} — informations : ${diagnosticSummary.info}`, '');
  if (!ir.diagnostics.length) {
    lines.push('Aucun diagnostic.', '');
  } else {
    for (const item of ir.diagnostics) {
      lines.push(`- **${item.severity.toUpperCase()} ${item.code}** — ${item.message}`);
    }
    lines.push('');
  }
  return `${lines.join('\n')}\n`;
}

module.exports = { renderMarkdownReport };
