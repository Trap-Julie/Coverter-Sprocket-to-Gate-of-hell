'use strict';

const elements = Object.fromEntries([
  'connection', 'detectPaths', 'sprocketPath', 'gohPath', 'factionsPath',
  'vehicleSelect', 'vehicleCount', 'modName', 'scale', 'vehicleType', 'vehicleFolder', 'convertButton',
  'cancelButton', 'installButton', 'uninstallButton', 'restoreButton',
  'cacheButton', 'progressPercent', 'progressBar', 'progressStage',
  'progressMessage', 'log', 'clearLog', 'toast', 'loadoutPanel',
  'auditStatus', 'loadoutSummary', 'cannonEditor', 'mgEditor', 'ammoTotal', 'mgTotal'
].map((id) => [id, document.getElementById(id)]));

const state = {
  currentJob: null,
  output: null,
  modName: null,
  conversionReady: false,
  managementReady: false,
  loadoutAnalysis: null,
  loadoutValid: false,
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
  elements.convertButton.disabled = Boolean(running) || !elements.vehicleSelect.value || !state.loadoutAnalysis || !state.loadoutValid || blocked;
  elements.cancelButton.disabled = !running || job.kind !== 'convert';
  elements.installButton.disabled = running || !state.output || !state.conversionReady;
  elements.uninstallButton.disabled = running || !state.modName || !state.managementReady;
  elements.restoreButton.disabled = running || !state.modName || !state.managementReady;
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

function fillCustomDefaults(card, cannon, type) {
  const defaults = cannon.customDefaults.find((entry) => entry.type === type) || cannon.customDefaults[0];
  if (!defaults) return;
  card.querySelector('.custom-velocity').value = String(defaults.velocityMps);
  card.querySelector('.custom-mass').value = String(defaults.massKg);
  card.querySelector('.custom-filler').value = String(defaults.fillerKg);
  const penetration = card.querySelectorAll('.custom-penetration');
  defaults.penetrationMm.forEach((value, index) => { if (penetration[index]) penetration[index].value = String(value); });
  refreshInventorySummary();
}

function appendCustomShellEditor(card, cannon) {
  if (!cannon.customDefaults || !cannon.customDefaults.length) return;
  const section = createElement('div', 'custom-shell');
  const toggleLabel = createElement('label', 'custom-toggle');
  const toggle = document.createElement('input');
  toggle.type = 'checkbox';
  toggle.className = 'custom-enable';
  toggleLabel.append(toggle, document.createTextNode(' Modifier un obus pour ce canon'));
  const fields = createElement('div', 'custom-fields hidden');
  const typeSelect = document.createElement('select');
  typeSelect.className = 'custom-type';
  for (const defaults of cannon.customDefaults) typeSelect.append(new Option(defaults.type.toUpperCase(), defaults.type));
  const velocity = numberField('custom-velocity', 600, 50, 2000);
  const mass = numberField('custom-mass', 1, 0.01, 200, '0.01');
  const filler = numberField('custom-filler', 0, 0, 50, '0.001');
  const penetrationWrap = createElement('div', 'full');
  penetrationWrap.append(createElement('label', '', 'Pénétration 0 / 100 / 500 / 1000 / 1500 m (mm)'));
  const penetrationGrid = createElement('div', 'penetration-grid');
  for (let index = 0; index < 5; index += 1) {
    penetrationGrid.append(numberField('custom-penetration', 0, 0, 2000));
  }
  penetrationWrap.append(penetrationGrid);
  fields.append(
    labeledField('Type modifié', typeSelect, 'full'),
    labeledField('Vitesse (m/s)', velocity),
    labeledField('Masse (kg)', mass),
    labeledField('Charge explosive (kg)', filler),
    penetrationWrap,
    createElement('p', 'custom-error', 'Valeurs invalides, pénétration croissante ou aucun obus de ce type dans l’inventaire.')
  );
  toggle.addEventListener('change', () => {
    fields.classList.toggle('hidden', !toggle.checked);
    if (toggle.checked) fillCustomDefaults(card, cannon, typeSelect.value);
    refreshInventorySummary();
  });
  typeSelect.addEventListener('change', () => fillCustomDefaults(card, cannon, typeSelect.value));
  section.append(toggleLabel, fields);
  card.append(section);
  fillCustomDefaults(card, cannon, typeSelect.value);
}

function renderLoadout(analysis) {
  elements.loadoutPanel.classList.remove('hidden');
  elements.auditStatus.textContent = analysis.audit.status;
  elements.auditStatus.className = `audit-badge ${analysis.audit.status}`;
  const issues = (analysis.audit.issues || []).map((issue) => issue.code).join(', ');
  elements.loadoutSummary.textContent = `${analysis.vehicle.crewCount} équipier(s), ${analysis.cannons.length} canon(s), ${analysis.machineGuns.length} position(s) MG 3D.${issues ? ` Diagnostic : ${issues}.` : ''}`;
  elements.cannonEditor.textContent = '';
  for (const cannon of analysis.cannons) {
    const card = createElement('article', 'editor-card cannon-card');
    card.dataset.weaponIndex = String(cannon.weaponIndex);
    card.dataset.capacity = String(cannon.capacity);
    card.append(
      createElement('h4', '', `${cannon.name} · ${Number(cannon.caliberMm).toLocaleString('fr-FR')} mm`),
      createElement('p', 'meta', `${cannon.selectedGunId} · correspondance ${Math.round(cannon.matchScore * 100)} % · capacité ${cannon.capacity}`)
    );
    if (cannon.sharedPoolWeaponIndex !== undefined) {
      card.append(createElement('p', 'editor-help', `Inventaire partagé avec le canon ${cannon.sharedPoolWeaponIndex + 1}. Le tir reste indépendant.`));
    } else if (!cannon.ammunition.length) {
      card.append(createElement('p', 'editor-help', 'Aucun type d’obus compatible détecté.'));
    } else {
      for (const ammunition of cannon.ammunition) {
        const row = createElement('div', 'ammo-row');
        const label = createElement('label', '', ammunition.type);
        const input = document.createElement('input');
        input.type = 'number';
        input.min = '0';
        input.max = String(cannon.capacity);
        input.step = '1';
        input.value = String(ammunition.rounds);
        input.className = 'ammo-rounds';
        input.dataset.ammoType = ammunition.type;
        input.addEventListener('input', refreshInventorySummary);
        row.append(label, input);
        card.append(row);
      }
      card.append(createElement('p', 'capacity-error', 'La quantité dépasse la capacité du rack Sprocket.'));
      appendCustomShellEditor(card, cannon);
    }
    elements.cannonEditor.append(card);
  }
  elements.mgEditor.textContent = '';
  for (const weapon of analysis.machineGuns) {
    const card = createElement('article', 'editor-card mg-card');
    card.dataset.objectVuid = String(weapon.sourceObjectVuid);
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
    card.append(fields);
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
    const customEnabled = card.querySelector('.custom-enable');
    let customValid = true;
    if (customEnabled && customEnabled.checked) {
      const type = card.querySelector('.custom-type').value;
      const typeRounds = [...card.querySelectorAll('.ammo-rounds')]
        .filter((input) => input.dataset.ammoType === type)
        .reduce((sum, input) => sum + Math.max(0, Math.floor(Number(input.value) || 0)), 0);
      const velocity = Number(card.querySelector('.custom-velocity').value);
      const mass = Number(card.querySelector('.custom-mass').value);
      const filler = Number(card.querySelector('.custom-filler').value);
      const penetration = [...card.querySelectorAll('.custom-penetration')].map((input) => Number(input.value));
      customValid = typeRounds > 0 && velocity >= 50 && velocity <= 2000 && mass >= 0.01 && mass <= 200 &&
        filler >= 0 && filler <= 50 && filler <= mass && penetration.length === 5 &&
        penetration.every((value) => Number.isFinite(value) && value >= 0 && value <= 2000) &&
        penetration.every((value, index) => index === 0 || value <= penetration[index - 1]);
    }
    card.classList.toggle('custom-invalid', !customValid);
    if (!customValid) valid = false;
  }
  let mgRounds = 0;
  for (const card of elements.mgEditor.querySelectorAll('.mg-card')) {
    if (card.querySelector('.mg-kind').value === 'disabled') continue;
    mgRounds += Math.max(0, Math.floor(Number(card.querySelector('.mg-reserve').value) || 0));
  }
  elements.ammoTotal.textContent = `${cannonRounds} obus chargés`;
  elements.mgTotal.textContent = `${mgRounds} cartouches en réserve`;
  state.loadoutValid = valid;
  updateControls(state.currentJob);
}

function serializeLoadout() {
  return {
    schemaVersion: '1.0.0',
    cannons: [...elements.cannonEditor.querySelectorAll('.cannon-card')]
      .filter((card) => card.querySelector('.ammo-rounds'))
      .map((card) => ({
        weaponIndex: Number(card.dataset.weaponIndex),
        ammunition: [...card.querySelectorAll('.ammo-rounds')].map((input) => ({
          type: input.dataset.ammoType,
          rounds: Math.max(0, Math.floor(Number(input.value) || 0))
        })),
        customShell: card.querySelector('.custom-enable') && card.querySelector('.custom-enable').checked ? {
          enabled: true,
          type: card.querySelector('.custom-type').value,
          velocityMps: Number(card.querySelector('.custom-velocity').value),
          massKg: Number(card.querySelector('.custom-mass').value),
          fillerKg: Number(card.querySelector('.custom-filler').value),
          penetrationMm: [...card.querySelectorAll('.custom-penetration')].map((input) => Number(input.value))
        } : { enabled: false }
      })),
    machineGuns: [...elements.mgEditor.querySelectorAll('.mg-card')].map((card) => ({
      sourceObjectVuid: Number(card.dataset.objectVuid),
      kind: card.querySelector('.mg-kind').value,
      reserveRounds: Math.max(0, Math.floor(Number(card.querySelector('.mg-reserve').value) || 0))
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
  elements.cannonEditor.textContent = '';
  elements.mgEditor.textContent = '';
  updateControls(state.currentJob);
  try {
    const analysis = await api('/api/loadout/analyze', { method: 'POST', body: JSON.stringify({
      source,
      factions: elements.factionsPath.value,
      sprocket: elements.sprocketPath.value,
      goh: elements.gohPath.value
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
      if (job.kind === 'convert') state.conversionReady = true;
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
    loadout: serializeLoadout()
  });
});
elements.cancelButton.addEventListener('click', async () => {
  if (!state.currentJob) return;
  try { renderJob(await api(`/api/jobs/${state.currentJob.id}/cancel`, { method: 'POST', body: '{}' })); }
  catch (error) { toast(error.message, true); }
});
elements.installButton.addEventListener('click', () => startJob('/api/jobs/install', { output: state.output, goh: elements.gohPath.value }));
elements.uninstallButton.addEventListener('click', () => startJob('/api/jobs/uninstall', { modName: state.modName, goh: elements.gohPath.value }));
elements.restoreButton.addEventListener('click', () => startJob('/api/jobs/restore', { modName: state.modName, goh: elements.gohPath.value }));
elements.cacheButton.addEventListener('click', () => startJob('/api/jobs/clear-cache', {}));
elements.clearLog.addEventListener('click', () => { elements.log.innerHTML = '<p class="muted">Affichage effacé.</p>'; state.logKeys.clear(); });

detectPaths();
