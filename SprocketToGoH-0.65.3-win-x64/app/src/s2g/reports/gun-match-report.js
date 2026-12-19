'use strict';

function value(number, digits = 1, suffix = '') {
  return Number.isFinite(Number(number)) ? `${Number(number).toFixed(digits)}${suffix}` : 'inconnu';
}

function penetrationSummary(reference) {
  const curve = (reference.penetrations || []).find((item) =>
    /^ap(?!cr)/i.test(String(item.shell || ''))
  ) || (reference.penetrations || [])[0];
  if (!curve) return 'inconnue';
  const points = ['a', 'b', 'c', 'd', 'e']
    .filter((key) => Number.isFinite(Number(curve[key])))
    .map((key) => `${key}:${Number(curve[key])}`);
  return points.length ? `${curve.shell} (${points.join(', ')})` : String(curve.shell || curve.curve);
}

function renderGunMatchReport(report) {
  const lines = [
    `# Matching des canons — ${report.vehicle.name}`,
    '',
    `- Blueprint : \`${report.vehicle.sourcePath}\``,
    `- Références GoH : \`${report.referenceSource.path}\``,
    `- SHA-256 : \`${report.referenceSource.sha256}\``,
    '',
    '> Le premier résultat est une référence d’équilibrage, pas encore une sélection définitive de gameplay.',
    ''
  ];

  for (const weaponResult of report.weapons) {
    const weapon = weaponResult.weapon;
    lines.push(`## ${weapon.name}`, '');
    lines.push(`Canon Sprocket : ${value(weapon.caliberMm, 0, ' mm')}, ${value(weapon.barrelLengthInCalibers, 1, ' calibres')}, profil \`${weapon.mountProfile}\`.`, '');
    lines.push(`Munitions source : ${weapon.sourceAmmunitionTypes.join(', ') || 'aucune'} ; requises : ${weapon.recommendedAmmunitionTypes.required.join(', ')} ; optionnelles : ${weapon.recommendedAmmunitionTypes.optional.join(', ') || 'aucune'}.`, '');
    lines.push('| Rang | Canon GoH | Score | Calibre | Longueur | Rôle | Reload | Vitesses AP/HE | Pénétration de référence |', '|---:|---|---:|---:|---:|---|---:|---|---|');
    for (const [index, match] of weaponResult.matches.entries()) {
      const reference = match.reference;
      const length = Number.isFinite(Number(reference.barrelLengthInCalibers))
        ? `L/${Number(reference.barrelLengthInCalibers).toFixed(1)}`
        : 'inconnue';
      lines.push(`| ${index + 1} | \`${reference.id}\` | ${value(match.score * 100, 1, ' %')} | ${value(reference.caliberMm, 1, ' mm')} | ${length} | ${reference.role} | ${value(reference.reloadSeconds, 2, ' s')} | ${value(reference.velocitiesMps.ap, 0)} / ${value(reference.velocitiesMps.he, 0)} m/s | ${penetrationSummary(reference)} |`);
    }
    lines.push('');
    if (weaponResult.matches.length) {
      lines.push('Choix proposé :', '');
      for (const reason of weaponResult.matches[0].reasons) lines.push(`- ${reason}`);
      lines.push('');
    }
  }
  return `${lines.join('\n')}\n`;
}

module.exports = { renderGunMatchReport, penetrationSummary };
