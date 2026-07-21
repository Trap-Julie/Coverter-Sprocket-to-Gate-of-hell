'use strict';

const elements = Object.fromEntries([
  'connection', 'detectPaths', 'sprocketPath', 'gohPath', 'factionsPath',
  'vehicleSelect', 'vehicleCount', 'modName', 'scale', 'vehicleType', 'vehicleFolder', 'localModPath', 'convertButton',
  'cancelButton', 'previewButton', 'installButton', 'uninstallButton', 'restoreButton',
  'cacheButton', 'progressPercent', 'progressBar', 'progressStage',
  'progressMessage', 'log', 'clearLog', 'toast', 'loadoutPanel',
  'previewPanel', 'previewStatus', 'previewCanvas', 'previewMeta',
  'auditStatus', 'loadoutSummary', 'crewEditor', 'crewTotal',
  'engineSound', 'engineSoundHint', 'cannonEditor', 'mgEditor', 'ammoTotal', 'mgTotal'
].map((id) => [id, document.getElementById(id)]));

const state = {
  currentJob: null,
  output: null,
  modName: null,
  conversionReady: false,
  managementReady: false,
  loadoutAnalysis: null,
  loadoutValid: false,
  preview: null,
  previewRenderer: null,
  directLocalMod: false,
  polling: null,
  logKeys: new Set()
};

async function api(url, options = {}) {
  const response = await fetch(url, {
    ...options,
    headers: { 'Content-Type': 'application/json', ...(options.headers || {}) }
  });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || `Erreur HTTP ${response.status}`);
  return data;
}

function toast(message, error = false) {
  elements.toast.textContent = message;
  elements.toast.className = `toast visible${error ? ' error' : ''}`;
  window.clearTimeout(toast.timer);
  toast.timer = window.setTimeout(() => { elements.toast.className = 'toast'; }, 3500);
}

function setConnection(text, status) {
  elements.connection.textContent = '';
  const dot = document.createElement('i');
  elements.connection.append(dot, document.createTextNode(` ${text}`));
  elements.connection.className = `status-pill ${status}`;
}

function makeModName(value) {
  const digitWords = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine'];
  return String(value || '')
    .replace(/\d/g, (digit) => `_${digitWords[Number(digit)]}_`)
    .normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9_]+/g, '_').replace(/_+/g, '_').replace(/^_+|_+$/g, '').toLowerCase() || 'vehicle';
}

async function detectPaths() {
  setConnection('Détection…', 'waiting');
  try {
    const paths = await api('/api/paths');
    elements.sprocketPath.value = paths.sprocket || '';
    elements.gohPath.value = paths.goh || '';
    elements.factionsPath.value = paths.factions || '';
    setConnection(paths.complete ? 'Installations détectées' : 'Chemins incomplets', paths.complete ? 'ready' : 'error');
    if (paths.factions) await loadVehicles();
  } catch (error) {
    setConnection('Serveur indisponible', 'error');
    toast(error.message, true);
  }
}

async function loadVehicles() {
  state.loadoutAnalysis = null;
  state.loadoutValid = false;
  elements.loadoutPanel.classList.add('hidden');
  elements.vehicleSelect.disabled = true;
  elements.vehicleCount.textContent = 'Recherche…';
  try {
    const data = await api(`/api/vehicles?factions=${encodeURIComponent(elements.factionsPath.value)}`);
    elements.vehicleSelect.replaceChildren(new Option('Choisir un véhicule…', ''));
    for (const vehicle of data.vehicles) {
      elements.vehicleSelect.append(new Option(`${vehicle.faction} — ${vehicle.name}`, vehicle.path));
    }
    elements.vehicleCount.textContent = `${data.vehicles.length} blueprint${data.vehicles.length > 1 ? 's' : ''}`;
  } catch (error) {
    elements.vehicleCount.textContent = 'Chemin invalide';
    toast(error.message, true);
  } finally {
    elements.vehicleSelect.disabled = false;
  }
}

function updateControls(job) {
  const running = job && job.status === 'running';
  const blocked = state.loadoutAnalysis && state.loadoutAnalysis.audit.status === 'blocked';
  const directLocalMod = Boolean(elements.localModPath.value.trim() || state.directLocalMod);
  elements.convertButton.disabled = Boolean(running) || !elements.vehicleSelect.value || !state.loadoutAnalysis || !state.loadoutValid || blocked;
  elements.cancelButton.disabled = !running || job.kind !== 'convert';
  elements.previewButton.disabled = running || !state.output || !state.conversionReady;
  elements.installButton.disabled = directLocalMod || running || !state.output || !state.conversionReady;
  elements.installButton.textContent = directLocalMod ? 'Déjà dans le mod local' : 'Installer dans GoH';
  elements.uninstallButton.disabled = directLocalMod || running || !state.modName || !state.managementReady;
  elements.restoreButton.disabled = directLocalMod || running || !state.modName || !state.managementReady;
}

function createElement(tag, className, text) {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (text !== undefined) element.textContent = text;
  return element;
}

function numberField(className, value, minimum, maximum, step = '1') {
  const input = document.createElement('input');
  input.type = 'number';
  input.className = className;
  input.value = String(value);
  input.min = String(minimum);
  input.max = String(maximum);
  input.step = step;
  input.addEventListener('input', refreshInventorySummary);
  return input;
}

function labeledField(labelText, input, className = '') {
  const label = createElement('label', className, labelText);
  label.append(input);
  return label;
}

function fillCustomDefaults(section, defaults) {
  if (!defaults) return;
  section.querySelector('.custom-velocity').value = String(defaults.velocityMps);
  section.querySelector('.custom-mass').value = String(defaults.massKg);
  section.querySelector('.custom-filler').value = String(defaults.fillerKg);
  const penetration = section.querySelectorAll('.custom-penetration');
  defaults.penetrationMm.forEach((value, index) => { if (penetration[index]) penetration[index].value = String(value); });
}

function appendCustomShellEditor(card, cannon) {
  if (!cannon.customDefaults || !cannon.customDefaults.length) return;
  const wrapper = createElement('div', 'custom-shells');
  wrapper.append(createElement('p', 'editor-help', 'Optionnel: modifie plusieurs types d obus. Chaque obus coche est sauvegarde, pas seulement celui ouvert.'));
  for (const defaults of cannon.customDefaults) {
    const section = createElement('div', 'custom-shell');
    section.dataset.customType = defaults.type;
    const toggleLabel = createElement('label', 'custom-toggle');
    const toggle = document.createElement('input');
    toggle.type = 'checkbox';
    toggle.className = 'custom-enable';
    toggleLabel.append(toggle, document.createTextNode(` Modifier ${String(defaults.type).toUpperCase()}`));
    const fields = createElement('div', 'custom-fields hidden');
    const type = document.createElement('input');
    type.className = 'custom-type';
    type.value = defaults.type;
    type.readOnly = true;
    const velocity = numberField('custom-velocity', defaults.velocityMps, 50, 2000);
    const mass = numberField('custom-mass', defaults.massKg, 0.01, 200, '0.01');
    const filler = numberField('custom-filler', defaults.fillerKg, 0, 50, '0.001');
    const penetrationWrap = createElement('div', 'full');
    penetrationWrap.append(createElement('label', '', 'Penetration 0 / 100 / 500 / 1000 / 1500 m (mm)'));
    const penetrationGrid = createElement('div', 'penetration-grid');
    for (let index = 0; index < 5; index += 1) {
      penetrationGrid.append(numberField('custom-penetration', defaults.penetrationMm[index] || 0, 0, 2000));
    }
    penetrationWrap.append(penetrationGrid);
    fields.append(
      labeledField('Type modifie', type, 'full'),
      labeledField('Vitesse (m/s)', velocity),
      labeledField('Masse (kg)', mass),
      labeledField('Charge explosive (kg)', filler),
      penetrationWrap,
      createElement('p', 'custom-error', 'Valeurs invalides ou aucun obus de ce type dans l inventaire.')
    );
    toggle.addEventListener('change', () => {
      fields.classList.toggle('hidden', !toggle.checked);
      if (toggle.checked) fillCustomDefaults(section, defaults);
      refreshInventorySummary();
    });
    section.append(toggleLabel, fields);
    wrapper.append(section);
  }
  card.append(wrapper);
}

function roleLabel(role) {
  const labels = {
    driver: 'Conducteur',
    gunner: 'Tireur',
    commander: 'Chef de char',
    loader: 'Chargeur',
    radio: 'Radio',
    machine_gunner: 'Mitrailleur'
  };
  return labels[String(role || '').toLowerCase()] || role || 'Equipage';
}

function renderCrewVisibility(crew) {
  elements.crewEditor.textContent = '';
  if (!crew.length) {
    elements.crewEditor.append(createElement('p', 'editor-help', 'Aucun poste equipage occupe trouve dans le blueprint.'));
    return;
  }
  for (const member of crew) {
    const card = createElement('article', 'editor-card crew-card');
    card.dataset.objectVuid = String(member.objectVuid);
    card.dataset.place = member.gohPlace || '';
    const visible = document.createElement('input');
    visible.type = 'checkbox';
    visible.className = 'crew-visible';
    visible.checked = member.defaultVisible === true;
    visible.addEventListener('change', refreshInventorySummary);
    const toggle = createElement('label', 'crew-toggle');
    toggle.append(visible, document.createTextNode(' Visible dehors'));
    const position = member.positionM || [0, 0, 0];
    card.append(
      createElement('h4', '', `${roleLabel(member.sourceRole)} #${member.objectVuid}`),
      createElement('p', 'meta', `${member.gohPlace || 'place inconnue'} - X ${Number(position[0]).toFixed(2)} - Y ${Number(position[1]).toFixed(2)} - Z ${Number(position[2]).toFixed(2)} m`),
      toggle
    );
    elements.crewEditor.append(card);
  }
}

function renderEngineSound(analysis) {
  const profile = analysis.engineSound || {};
  const options = Array.isArray(profile.options) ? profile.options : [];
  elements.engineSound.replaceChildren();
  const autoLabel = profile.defaultMacro
    ? `Auto (${profile.defaultLabel || profile.defaultMacro} - ${profile.defaultMacro})`
    : 'Auto';
  elements.engineSound.append(new Option(autoLabel, ''));
  const recommended = options.filter((entry) => entry.recommended);
  const others = options.filter((entry) => !entry.recommended);
  const addOption = (entry, prefix = '') => {
    elements.engineSound.append(new Option(`${prefix}${entry.label || entry.macro} - ${entry.macro}`, entry.macro));
  };
  for (const entry of recommended) addOption(entry, 'Recommandé · ');
  if (recommended.length && others.length) {
    const separator = new Option('──────── autres sons ────────', '__separator');
    separator.disabled = true;
    elements.engineSound.append(separator);
  }
  for (const entry of others) addOption(entry);
  elements.engineSound.value = '';
  elements.engineSoundHint.textContent = `${recommended.length || options.length} option(s) moteur`;
}

function selectedCannonChoice(cannon, gunId) {
  const choices = Array.isArray(cannon.choices) ? cannon.choices : [];
  return choices.find((choice) => String(choice.gunId) === String(gunId)) ||
    choices.find((choice) => String(choice.gunId) === String(cannon.selectedGunId)) ||
    choices[0] || null;
}

function cannonChoiceLabel(choice) {
  if (!choice) return 'Auto';
  const caliber = Number.isFinite(Number(choice.caliberMm)) ? `${Number(choice.caliberMm).toFixed(0)} mm` : 'calibre inconnu';
  const length = Number.isFinite(Number(choice.barrelLengthInCalibers))
    ? ` L/${Number(choice.barrelLengthInCalibers).toFixed(1)}`
    : '';
  const score = Number.isFinite(Number(choice.score)) ? ` - ${Math.round(Number(choice.score) * 100)} %` : '';
  return `${choice.rank}. ${choice.name || choice.gunId} - ${caliber}${length}${score}`;
}

function renderCannonLoadoutFields(card, cannon, choice) {
  const body = card.querySelector('.cannon-loadout-body');
  const meta = card.querySelector('.cannon-match-meta');
  if (!body || !meta) return;
  const selected = choice || selectedCannonChoice(cannon, cannon.selectedGunId);
  const selectedGunId = selected && selected.gunId || cannon.selectedGunId;
  const selectedScore = selected && Number.isFinite(Number(selected.score))
    ? Number(selected.score)
    : Number(cannon.matchScore);
  card.dataset.selectedGunId = selectedGunId || '';
  meta.textContent = `${selectedGunId || 'canon auto'} - correspondance ${Math.round((selectedScore || 0) * 100)} % - capacite ${cannon.capacity}`;
  body.textContent = '';
  if (selected && Array.isArray(selected.differences) && selected.differences.length) {
    body.append(createElement('p', 'editor-help', selected.differences.join(' ')));
  }
  if (cannon.sharedPoolWeaponIndex !== undefined) {
    body.append(createElement('p', 'editor-help', `Inventaire partage avec le canon ${cannon.sharedPoolWeaponIndex + 1}. Le tir reste independant.`));
    return;
  }
  const ammunition = selected && Array.isArray(selected.ammunition) && selected.ammunition.length
    ? selected.ammunition
    : cannon.ammunition || [];
  const customDefaults = selected && Array.isArray(selected.customDefaults)
    ? selected.customDefaults
    : cannon.customDefaults || [];
  if (!ammunition.length) {
    body.append(createElement('p', 'editor-help', 'Aucun type d obus compatible detecte.'));
    return;
  }
  for (const ammo of ammunition) {
    const row = createElement('div', 'ammo-row');
    const label = createElement('label', '', ammo.type);
    const input = document.createElement('input');
    input.type = 'number';
    input.min = '0';
    input.max = String(cannon.capacity);
    input.step = '1';
    input.value = String(ammo.rounds);
    input.className = 'ammo-rounds';
    input.dataset.ammoType = ammo.type;
    input.addEventListener('input', refreshInventorySummary);
    row.append(label, input);
    body.append(row);
  }
  body.append(createElement('p', 'capacity-error', 'La quantite depasse la capacite du rack Sprocket.'));
  appendCustomShellEditor(body, { ...cannon, customDefaults });
}

function movementLimitsForMg(card) {
  const analysis = state.loadoutAnalysis || {};
  const kind = card.querySelector('.mg-kind') && card.querySelector('.mg-kind').value;
  const role = card.dataset.rigRole || 'turret';
  const weapon = (analysis.machineGuns || []).find((entry) =>
    String(entry.sourceObjectVuid) === String(card.dataset.objectVuid)
  );
  const fallback = weapon && weapon.movementLimitsDeg || { leftDeg: 10, rightDeg: 10, upDeg: 12, downDeg: 8 };
  const catalog = (analysis.machineGunCatalog || []).find((entry) => entry.kind === kind);
  return catalog && catalog.movementLimitsByRigRole && catalog.movementLimitsByRigRole[role] || fallback;
}

function clampAngleInput(input, maximum) {
  const max = Math.max(0, Number(maximum) || 0);
  input.max = String(max);
  const value = Number(input.value);
  if (!Number.isFinite(value) || value < 0) input.value = '0';
  else if (value > max) input.value = String(max);
}

function updateMgAngleLimits(card, resetToMaximum = false) {
  const limits = movementLimitsForMg(card);
  for (const [name, selector] of [
    ['leftDeg', '.mg-left'],
    ['rightDeg', '.mg-right'],
    ['upDeg', '.mg-up'],
    ['downDeg', '.mg-down']
  ]) {
    const input = card.querySelector(selector);
    if (!input) continue;
    if (resetToMaximum) input.value = String(limits[name]);
    clampAngleInput(input, limits[name]);
  }
}

function renderLoadout(analysis) {
  elements.loadoutPanel.classList.remove('hidden');
  elements.auditStatus.textContent = analysis.audit.status;
  elements.auditStatus.className = `audit-badge ${analysis.audit.status}`;
  const issues = (analysis.audit.issues || []).map((issue) => issue.code).join(', ');
  elements.loadoutSummary.textContent = `${analysis.vehicle.crewCount} équipier(s), ${analysis.cannons.length} canon(s), ${analysis.machineGuns.length} position(s) MG 3D.${issues ? ` Diagnostic : ${issues}.` : ''}`;
  renderEngineSound(analysis);
  renderCrewVisibility(analysis.crew || []);
  elements.cannonEditor.textContent = '';
  for (const cannon of analysis.cannons) {
    const card = createElement('article', 'editor-card cannon-card');
    card.dataset.weaponIndex = String(cannon.weaponIndex);
    card.dataset.capacity = String(cannon.capacity);
    card.dataset.selectedGunId = cannon.selectedGunId || '';
    card.append(
      createElement('h4', '', `${cannon.name} · ${Number(cannon.caliberMm).toLocaleString('fr-FR')} mm`),
      createElement('p', 'meta cannon-match-meta', '')
    );
    if (Array.isArray(cannon.choices) && cannon.choices.length) {
      const select = document.createElement('select');
      select.className = 'gun-choice';
      for (const choice of cannon.choices) select.append(new Option(cannonChoiceLabel(choice), choice.gunId));
      select.value = cannon.selectedGunId || cannon.choices[0].gunId;
      select.addEventListener('change', () => {
        renderCannonLoadoutFields(card, cannon, selectedCannonChoice(cannon, select.value));
        refreshInventorySummary();
      });
      card.append(labeledField('Canon GoH (TOP 5)', select, 'full'));
    }
    card.append(createElement('div', 'cannon-loadout-body'));
    renderCannonLoadoutFields(card, cannon, selectedCannonChoice(cannon, cannon.selectedGunId));
    elements.cannonEditor.append(card);
  }
  elements.mgEditor.textContent = '';
  for (const weapon of analysis.machineGuns) {
    const card = createElement('article', 'editor-card mg-card');
    card.dataset.objectVuid = String(weapon.sourceObjectVuid);
    card.dataset.rigRole = weapon.rigRole || 'turret';
    card.append(
      createElement('h4', '', `${weapon.partName} · position #${weapon.sourceObjectVuid}`),
      createElement('p', 'meta', `${weapon.mount} · X ${weapon.positionM[0].toFixed(2)} · Y ${weapon.positionM[1].toFixed(2)} · Z ${weapon.positionM[2].toFixed(2)} m`)
    );
    const fields = createElement('div', 'mg-fields');
    const select = document.createElement('select');
    select.className = 'mg-kind';
    select.append(new Option('Désactivée', 'disabled'));
    for (const candidate of analysis.machineGunCatalog) {
      select.append(new Option(candidate.label, candidate.kind));
    }
    select.value = weapon.defaultKind;
    select.addEventListener('change', () => {
      const selected = analysis.machineGunCatalog.find((entry) => entry.kind === select.value);
      if (selected) reserve.value = String(selected.reserveRounds);
      updateMgAngleLimits(card, true);
      refreshInventorySummary();
    });
    const reserve = document.createElement('input');
    reserve.type = 'number';
    reserve.min = '0';
    reserve.max = '100000';
    reserve.step = '1';
    reserve.value = String(weapon.defaultReserveRounds);
    reserve.title = 'Munitions MG en réserve';
    reserve.className = 'mg-reserve';
    reserve.addEventListener('input', refreshInventorySummary);
    fields.append(select, reserve);
    const limits = weapon.movementLimitsDeg || { leftDeg: 10, rightDeg: 10, upDeg: 12, downDeg: 8 };
    const angles = createElement('div', 'mg-angle-grid');
    for (const [label, className, value] of [
      ['Gauche °', 'mg-left', limits.leftDeg],
      ['Droite °', 'mg-right', limits.rightDeg],
      ['Haut °', 'mg-up', limits.upDeg],
      ['Bas °', 'mg-down', limits.downDeg]
    ]) {
      const input = document.createElement('input');
      input.type = 'number';
      input.min = '0';
      input.step = '0.5';
      input.value = String(value);
      input.className = className;
      input.addEventListener('input', () => {
        updateMgAngleLimits(card, false);
        refreshInventorySummary();
      });
      angles.append(labeledField(label, input));
    }
    const angleError = createElement('p', 'mg-angle-error', 'Angle MG hors limites calculees.');
    card.append(fields, createElement('p', 'editor-help', 'Angles MG: valeurs par defaut = mouvement actuel; tu peux seulement reduire.'), angles, angleError);
    updateMgAngleLimits(card, false);
    elements.mgEditor.append(card);
  }
  if (!analysis.machineGuns.length) {
    elements.mgEditor.append(createElement('p', 'editor-help', 'Aucune pièce MG 3D compatible trouvée sur ce véhicule.'));
  }
  refreshInventorySummary();
}

function refreshInventorySummary() {
  let cannonRounds = 0;
  let valid = true;
  for (const card of elements.cannonEditor.querySelectorAll('.cannon-card')) {
    const capacity = Number(card.dataset.capacity);
    const total = [...card.querySelectorAll('.ammo-rounds')]
      .reduce((sum, input) => sum + Math.max(0, Math.floor(Number(input.value) || 0)), 0);
    cannonRounds += total;
    card.classList.toggle('invalid', total > capacity);
    if (total > capacity) valid = false;
    let customValid = true;
    for (const section of card.querySelectorAll('.custom-shell')) {
      const customEnabled = section.querySelector('.custom-enable');
      let sectionValid = true;
      if (customEnabled && customEnabled.checked) {
        const type = section.dataset.customType || section.querySelector('.custom-type').value;
      const typeRounds = [...card.querySelectorAll('.ammo-rounds')]
        .filter((input) => input.dataset.ammoType === type)
        .reduce((sum, input) => sum + Math.max(0, Math.floor(Number(input.value) || 0)), 0);
        const velocity = Number(section.querySelector('.custom-velocity').value);
        const mass = Number(section.querySelector('.custom-mass').value);
        const filler = Number(section.querySelector('.custom-filler').value);
        const penetration = [...section.querySelectorAll('.custom-penetration')].map((input) => Number(input.value));
        sectionValid = typeRounds > 0 && velocity >= 50 && velocity <= 2000 && mass >= 0.01 && mass <= 200 &&
        filler >= 0 && filler <= 50 && filler <= mass && penetration.length === 5 &&
        penetration.every((value) => Number.isFinite(value) && value >= 0 && value <= 2000) &&
        penetration.every((value, index) => index === 0 || value <= penetration[index - 1]);
      }
      section.classList.toggle('custom-invalid', !sectionValid);
      if (!sectionValid) customValid = false;
    }
    card.classList.toggle('custom-invalid', !customValid);
    if (!customValid) valid = false;
  }
  let mgRounds = 0;
  for (const card of elements.mgEditor.querySelectorAll('.mg-card')) {
    if (card.querySelector('.mg-kind').value === 'disabled') continue;
    mgRounds += Math.max(0, Math.floor(Number(card.querySelector('.mg-reserve').value) || 0));
    updateMgAngleLimits(card, false);
    const limits = movementLimitsForMg(card);
    const angleValid = [
      ['.mg-left', limits.leftDeg],
      ['.mg-right', limits.rightDeg],
      ['.mg-up', limits.upDeg],
      ['.mg-down', limits.downDeg]
    ].every(([selector, maximum]) => {
      const input = card.querySelector(selector);
      const value = Number(input && input.value);
      return Number.isFinite(value) && value >= 0 && value <= Number(maximum);
    });
    card.classList.toggle('mg-angle-invalid', !angleValid);
    if (!angleValid) valid = false;
  }
  const visibleCrew = [...elements.crewEditor.querySelectorAll('.crew-visible')]
    .filter((input) => input.checked).length;
  elements.crewTotal.textContent = `${visibleCrew} visible(s)`;
  elements.ammoTotal.textContent = `${cannonRounds} obus chargés`;
  elements.mgTotal.textContent = `${mgRounds} cartouches en réserve`;
  state.loadoutValid = valid;
  updateControls(state.currentJob);
}

function customShellPayloads(card) {
  return [...card.querySelectorAll('.custom-shell')].map((section) => ({
    enabled: section.querySelector('.custom-enable') && section.querySelector('.custom-enable').checked === true,
    type: section.dataset.customType || section.querySelector('.custom-type').value,
    velocityMps: Number(section.querySelector('.custom-velocity').value),
    massKg: Number(section.querySelector('.custom-mass').value),
    fillerKg: Number(section.querySelector('.custom-filler').value),
    penetrationMm: [...section.querySelectorAll('.custom-penetration')].map((input) => Number(input.value))
  }));
}

function serializeLoadout() {
  return {
    schemaVersion: '1.0.0',
    engineSound: elements.engineSound.value ? { macro: elements.engineSound.value } : null,
    cannons: [...elements.cannonEditor.querySelectorAll('.cannon-card')]
      .map((card) => {
        const customShells = customShellPayloads(card);
        return {
          weaponIndex: Number(card.dataset.weaponIndex),
          selectedGunId: card.querySelector('.gun-choice')
            ? card.querySelector('.gun-choice').value
            : card.dataset.selectedGunId || undefined,
          ammunition: [...card.querySelectorAll('.ammo-rounds')].map((input) => ({
            type: input.dataset.ammoType,
            rounds: Math.max(0, Math.floor(Number(input.value) || 0))
          })),
          customShells,
          customShell: customShells.find((entry) => entry.enabled) || { enabled: false }
        };
      }),
    machineGuns: [...elements.mgEditor.querySelectorAll('.mg-card')].map((card) => ({
      sourceObjectVuid: Number(card.dataset.objectVuid),
      kind: card.querySelector('.mg-kind').value,
      reserveRounds: Math.max(0, Math.floor(Number(card.querySelector('.mg-reserve').value) || 0)),
      movementLimitsDeg: {
        leftDeg: Number(card.querySelector('.mg-left').value),
        rightDeg: Number(card.querySelector('.mg-right').value),
        upDeg: Number(card.querySelector('.mg-up').value),
        downDeg: Number(card.querySelector('.mg-down').value)
      }
    })),
    crewVisibility: [...elements.crewEditor.querySelectorAll('.crew-card')].map((card) => ({
      objectVuid: Number(card.dataset.objectVuid),
      place: card.dataset.place || undefined,
      visible: card.querySelector('.crew-visible').checked === true
    }))
  };
}

async function analyzeLoadout() {
  const source = elements.vehicleSelect.value;
  if (!source) return;
  state.loadoutAnalysis = null;
  state.loadoutValid = false;
  elements.loadoutPanel.classList.remove('hidden');
  elements.auditStatus.textContent = 'analyse…';
  elements.auditStatus.className = 'audit-badge';
  elements.loadoutSummary.textContent = 'Lecture des racks, des obus GoH et des positions MG 3D…';
  elements.crewEditor.textContent = '';
  elements.crewTotal.textContent = '';
  elements.engineSound.replaceChildren();
  elements.engineSoundHint.textContent = '';
  elements.cannonEditor.textContent = '';
  elements.mgEditor.textContent = '';
  updateControls(state.currentJob);
  try {
    const analysis = await api('/api/loadout/analyze', { method: 'POST', body: JSON.stringify({
      source,
      factions: elements.factionsPath.value,
      sprocket: elements.sprocketPath.value,
      goh: elements.gohPath.value,
      vehicleType: elements.vehicleType.value || null
    }) });
    if (elements.vehicleSelect.value !== source) return;
    state.loadoutAnalysis = analysis;
    renderLoadout(analysis);
  } catch (error) {
    elements.auditStatus.textContent = 'erreur';
    elements.auditStatus.className = 'audit-badge blocked';
    elements.loadoutSummary.textContent = error.message;
    toast(error.message, true);
  }
}

function vectorSubtract(left, right) {
  return [left[0] - right[0], left[1] - right[1], left[2] - right[2]];
}

function vectorDot(left, right) {
  return left[0] * right[0] + left[1] * right[1] + left[2] * right[2];
}

function vectorCross(left, right) {
  return [
    left[1] * right[2] - left[2] * right[1],
    left[2] * right[0] - left[0] * right[2],
    left[0] * right[1] - left[1] * right[0]
  ];
}

function vectorNormalize(value) {
  const length = Math.hypot(value[0], value[1], value[2]) || 1;
  return [value[0] / length, value[1] / length, value[2] / length];
}

function perspectiveMatrix(fovy, aspect, near, far) {
  const f = 1 / Math.tan(fovy / 2);
  const nf = 1 / (near - far);
  return new Float32Array([
    f / aspect, 0, 0, 0,
    0, f, 0, 0,
    0, 0, (far + near) * nf, -1,
    0, 0, 2 * far * near * nf, 0
  ]);
}

function lookAtMatrix(eye, target, up) {
  const z = vectorNormalize(vectorSubtract(eye, target));
  const x = vectorNormalize(vectorCross(up, z));
  const y = vectorCross(z, x);
  return new Float32Array([
    x[0], y[0], z[0], 0,
    x[1], y[1], z[1], 0,
    x[2], y[2], z[2], 0,
    -vectorDot(x, eye), -vectorDot(y, eye), -vectorDot(z, eye), 1
  ]);
}

function compileShader(gl, type, source) {
  const shader = gl.createShader(type);
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    throw new Error(gl.getShaderInfoLog(shader) || 'Compilation shader impossible.');
  }
  return shader;
}

function createPreviewProgram(gl) {
  const vertex = compileShader(gl, gl.VERTEX_SHADER, `
attribute vec3 aPosition;
attribute vec3 aNormal;
uniform mat4 uProjection;
uniform mat4 uView;
varying float vLight;
void main() {
  vec3 n = normalize(aNormal);
  float diffuse = max(dot(n, normalize(vec3(0.35, 0.8, 0.45))), 0.0);
  vLight = 0.28 + diffuse * 0.72;
  gl_Position = uProjection * uView * vec4(aPosition, 1.0);
}`);
  const fragment = compileShader(gl, gl.FRAGMENT_SHADER, `
precision mediump float;
uniform vec4 uColor;
varying float vLight;
void main() {
  gl_FragColor = vec4(uColor.rgb * vLight, uColor.a);
}`);
  const program = gl.createProgram();
  gl.attachShader(program, vertex);
  gl.attachShader(program, fragment);
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    throw new Error(gl.getProgramInfoLog(program) || 'Link shader impossible.');
  }
  return {
    program,
    attributes: {
      position: gl.getAttribLocation(program, 'aPosition'),
      normal: gl.getAttribLocation(program, 'aNormal')
    },
    uniforms: {
      projection: gl.getUniformLocation(program, 'uProjection'),
      view: gl.getUniformLocation(program, 'uView'),
      color: gl.getUniformLocation(program, 'uColor')
    }
  };
}

function previewCenter(bounds) {
  return bounds.min.map((value, index) => (Number(value) + Number(bounds.max[index])) / 2);
}

function previewRadius(bounds) {
  return Math.max(1, Math.hypot(
    Number(bounds.max[0]) - Number(bounds.min[0]),
    Number(bounds.max[1]) - Number(bounds.min[1]),
    Number(bounds.max[2]) - Number(bounds.min[2])
  ) / 2);
}

function createPreviewRenderer(scene) {
  const canvas = elements.previewCanvas;
  const gl = canvas.getContext('webgl', { antialias: true });
  if (!gl) throw new Error('WebGL indisponible dans ce navigateur.');
  const shader = createPreviewProgram(gl);
  const buffers = scene.meshes.map((mesh) => {
    const vertexData = new Float32Array(mesh.positions.length + mesh.normals.length);
    for (let index = 0, vertex = 0; index < mesh.positions.length; index += 3, vertex += 6) {
      vertexData[vertex] = mesh.positions[index];
      vertexData[vertex + 1] = mesh.positions[index + 1];
      vertexData[vertex + 2] = mesh.positions[index + 2];
      vertexData[vertex + 3] = mesh.normals[index] || 0;
      vertexData[vertex + 4] = mesh.normals[index + 1] || 1;
      vertexData[vertex + 5] = mesh.normals[index + 2] || 0;
    }
    const vertices = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, vertices);
    gl.bufferData(gl.ARRAY_BUFFER, vertexData, gl.STATIC_DRAW);
    const indices = gl.createBuffer();
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, indices);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(mesh.indices), gl.STATIC_DRAW);
    return { vertices, indices, count: mesh.indices.length, color: new Float32Array(mesh.color) };
  });
  const target = previewCenter(scene.bounds);
  const radius = previewRadius(scene.bounds);
  const view = {
    yaw: -0.85,
    pitch: 0.32,
    distance: radius * 2.7,
    target
  };
  let dragging = false;
  let lastX = 0;
  let lastY = 0;

  function resize() {
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const width = Math.max(1, Math.floor(canvas.clientWidth * dpr));
    const height = Math.max(1, Math.floor(canvas.clientHeight * dpr));
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
    }
  }

  function draw() {
    resize();
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.clearColor(0.025, 0.032, 0.035, 1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.enable(gl.DEPTH_TEST);
    gl.disable(gl.CULL_FACE);
    gl.useProgram(shader.program);
    const aspect = canvas.width / Math.max(1, canvas.height);
    const projection = perspectiveMatrix(Math.PI / 4, aspect, 0.1, Math.max(2000, view.distance * 8));
    const cp = Math.cos(view.pitch);
    const eye = [
      view.target[0] + view.distance * cp * Math.sin(view.yaw),
      view.target[1] + view.distance * Math.sin(view.pitch),
      view.target[2] + view.distance * cp * Math.cos(view.yaw)
    ];
    const camera = lookAtMatrix(eye, view.target, [0, 1, 0]);
    gl.uniformMatrix4fv(shader.uniforms.projection, false, projection);
    gl.uniformMatrix4fv(shader.uniforms.view, false, camera);
    for (const buffer of buffers) {
      gl.bindBuffer(gl.ARRAY_BUFFER, buffer.vertices);
      gl.enableVertexAttribArray(shader.attributes.position);
      gl.vertexAttribPointer(shader.attributes.position, 3, gl.FLOAT, false, 24, 0);
      gl.enableVertexAttribArray(shader.attributes.normal);
      gl.vertexAttribPointer(shader.attributes.normal, 3, gl.FLOAT, false, 24, 12);
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, buffer.indices);
      gl.uniform4fv(shader.uniforms.color, buffer.color);
      gl.drawElements(gl.TRIANGLES, buffer.count, gl.UNSIGNED_SHORT, 0);
    }
  }

  function onPointerDown(event) {
    dragging = true;
    lastX = event.clientX;
    lastY = event.clientY;
    canvas.classList.add('dragging');
    canvas.setPointerCapture(event.pointerId);
  }
  function onPointerMove(event) {
    if (!dragging) return;
    const dx = event.clientX - lastX;
    const dy = event.clientY - lastY;
    lastX = event.clientX;
    lastY = event.clientY;
    view.yaw += dx * 0.008;
    view.pitch = Math.max(-1.35, Math.min(1.35, view.pitch + dy * 0.006));
    draw();
  }
  function onPointerUp(event) {
    dragging = false;
    canvas.classList.remove('dragging');
    try { canvas.releasePointerCapture(event.pointerId); } catch (_error) {}
  }
  function onWheel(event) {
    event.preventDefault();
    view.distance = Math.max(radius * 0.25, Math.min(radius * 10, view.distance * Math.exp(event.deltaY * 0.001)));
    draw();
  }
  canvas.addEventListener('pointerdown', onPointerDown);
  canvas.addEventListener('pointermove', onPointerMove);
  canvas.addEventListener('pointerup', onPointerUp);
  canvas.addEventListener('pointercancel', onPointerUp);
  canvas.addEventListener('wheel', onWheel, { passive: false });
  window.addEventListener('resize', draw);
  draw();
  return {
    draw,
    dispose() {
      canvas.removeEventListener('pointerdown', onPointerDown);
      canvas.removeEventListener('pointermove', onPointerMove);
      canvas.removeEventListener('pointerup', onPointerUp);
      canvas.removeEventListener('pointercancel', onPointerUp);
      canvas.removeEventListener('wheel', onWheel);
      window.removeEventListener('resize', draw);
      for (const buffer of buffers) {
        gl.deleteBuffer(buffer.vertices);
        gl.deleteBuffer(buffer.indices);
      }
    }
  };
}

async function loadPreview() {
  if (!state.output) return;
  elements.previewPanel.classList.remove('hidden');
  elements.previewStatus.textContent = 'Chargement...';
  elements.previewMeta.textContent = 'Lecture des meshes GoH generes dans le dossier de staging.';
  try {
    const scene = await api(`/api/preview?output=${encodeURIComponent(state.output)}&goh=${encodeURIComponent(elements.gohPath.value)}`);
    if (state.previewRenderer) state.previewRenderer.dispose();
    state.preview = scene;
    state.previewRenderer = createPreviewRenderer(scene);
    elements.previewStatus.textContent = `${scene.meshCount} mesh(es), ${scene.triangleCount} triangles`;
    elements.previewMeta.textContent = `${scene.vehicleName} - preview depuis ${scene.entityId || 'entite visuelle'}${scene.limited ? ' - limite triangle atteinte' : ''}. Molette = zoom, clic gauche = rotation.`;
  } catch (error) {
    elements.previewStatus.textContent = 'Preview indisponible';
    elements.previewMeta.textContent = error.message;
    toast(error.message, true);
  }
}

function addLogs(logs) {
  if (!logs || !logs.length) return;
  if (elements.log.querySelector('.muted')) elements.log.textContent = '';
  for (const entry of logs) {
    const key = `${entry.at}|${entry.stream}|${entry.text}`;
    if (state.logKeys.has(key)) continue;
    state.logKeys.add(key);
    const row = document.createElement('p');
    row.className = entry.stream;
    const time = document.createElement('time');
    time.textContent = new Date(entry.at).toLocaleTimeString('fr-FR');
    row.append(time, document.createTextNode(entry.text));
    elements.log.append(row);
  }
  elements.log.scrollTop = elements.log.scrollHeight;
}

function renderJob(job) {
  state.currentJob = job;
  const percent = Math.round(job.progress || 0);
  elements.progressPercent.textContent = `${percent} %`;
  elements.progressBar.style.width = `${percent}%`;
  elements.progressStage.textContent = job.stage || job.kind;
  elements.progressMessage.textContent = job.message || job.status;
  addLogs(job.logs);
  if (job.output) state.output = job.output;
  if (job.modName) state.modName = job.modName;
  state.directLocalMod = Boolean(job.directLocalMod);
  updateControls(job);
}

function stopPolling() {
  window.clearTimeout(state.polling);
  state.polling = null;
}

async function pollJob(id) {
  try {
    const job = await api(`/api/jobs/${id}`);
    renderJob(job);
    if (job.status === 'running') {
      state.polling = window.setTimeout(() => pollJob(id), 350);
      return;
    }
    stopPolling();
    if (job.status === 'completed') {
      if (job.kind === 'convert') {
        state.conversionReady = true;
        loadPreview();
      }
      if (job.kind === 'install' || job.kind === 'restore-mod') state.managementReady = true;
      if (job.kind === 'uninstall-mod') state.managementReady = true;
      updateControls(job);
      toast(job.kind === 'convert' ? 'Conversion terminée.' : 'Opération terminée.');
    }
    else if (job.status === 'cancelled') toast('Conversion annulée.');
    else toast('L’opération a échoué. Consultez le journal.', true);
  } catch (error) {
    stopPolling();
    toast(error.message, true);
  }
}

async function startJob(route, body) {
  stopPolling();
  state.logKeys.clear();
  elements.log.innerHTML = '<p class="muted">Démarrage…</p>';
  try {
    const job = await api(route, { method: 'POST', body: JSON.stringify(body || {}) });
    renderJob(job);
    pollJob(job.id);
  } catch (error) {
    toast(error.message, true);
    updateControls(null);
  }
}

elements.detectPaths.addEventListener('click', detectPaths);
elements.factionsPath.addEventListener('change', loadVehicles);
elements.localModPath.addEventListener('input', () => updateControls(state.currentJob));
elements.vehicleType.addEventListener('change', () => {
  if (elements.vehicleSelect.value) analyzeLoadout();
});
elements.vehicleSelect.addEventListener('change', () => {
  const option = elements.vehicleSelect.selectedOptions[0];
  if (option && option.value) {
    const label = option.textContent.split(' — ').pop();
    elements.modName.value = makeModName(label);
    analyzeLoadout();
  } else {
    state.loadoutAnalysis = null;
    state.loadoutValid = false;
    elements.loadoutPanel.classList.add('hidden');
    updateControls(state.currentJob);
  }
});
elements.convertButton.addEventListener('click', () => {
  if (!elements.vehicleSelect.value) return toast('Sélectionnez un blueprint.', true);
  elements.modName.value = makeModName(elements.modName.value);
  state.output = null;
  state.conversionReady = false;
  state.managementReady = false;
  state.directLocalMod = Boolean(elements.localModPath.value.trim());
  state.preview = null;
  if (state.previewRenderer) {
    state.previewRenderer.dispose();
    state.previewRenderer = null;
  }
  elements.previewPanel.classList.add('hidden');
  state.modName = makeModName(elements.modName.value);
  startJob('/api/jobs/convert', {
    source: elements.vehicleSelect.value,
    factions: elements.factionsPath.value,
    sprocket: elements.sprocketPath.value,
    goh: elements.gohPath.value,
    modName: state.modName,
    scale: Number(elements.scale.value),
    vehicleType: elements.vehicleType.value || null,
    vehicleFolder: elements.vehicleFolder.value.trim() || null,
    localModPath: elements.localModPath.value.trim() || null,
    loadout: serializeLoadout()
  });
});
elements.cancelButton.addEventListener('click', async () => {
  if (!state.currentJob) return;
  try { renderJob(await api(`/api/jobs/${state.currentJob.id}/cancel`, { method: 'POST', body: '{}' })); }
  catch (error) { toast(error.message, true); }
});
elements.previewButton.addEventListener('click', loadPreview);
elements.installButton.addEventListener('click', () => startJob('/api/jobs/install', { output: state.output, goh: elements.gohPath.value }));
elements.uninstallButton.addEventListener('click', () => startJob('/api/jobs/uninstall', { modName: state.modName, goh: elements.gohPath.value }));
elements.restoreButton.addEventListener('click', () => startJob('/api/jobs/restore', { modName: state.modName, goh: elements.gohPath.value }));
elements.cacheButton.addEventListener('click', () => startJob('/api/jobs/clear-cache', {}));
elements.clearLog.addEventListener('click', () => { elements.log.innerHTML = '<p class="muted">Affichage effacé.</p>'; state.logKeys.clear(); });

detectPaths();
