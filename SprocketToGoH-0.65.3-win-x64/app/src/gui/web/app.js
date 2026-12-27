'use strict';

const I18N = {
  en: {
    brandEyebrow: 'Native converter',
    brandName: 'Sprocket → GoH',
    navSetup: 'Setup',
    navVehicle: 'Vehicle',
    navLoadout: 'Loadout',
    navPreview: 'Preview',
    navExport: 'Export',
    navLogs: 'Logs / Tools',
    workflowTitle: 'Workflow',
    workflowSetup: 'Detect paths',
    workflowVehicle: 'Select vehicle',
    workflowConfigure: 'Configure loadout',
    workflowConvert: 'Convert and install',
    appTitle: 'Sprocket to Gates of Hell Converter',
    noVehicleSelected: 'No vehicle selected',
    initializing: 'Initializing',
    language: 'Language',
    setupTitle: 'Setup',
    detectPaths: 'Detect paths',
    sprocket: 'Sprocket',
    goh: 'Gates of Hell',
    blueprints: 'Blueprints',
    editPaths: 'Edit installation paths',
    sprocketPath: 'Sprocket path',
    gohPath: 'Gates of Hell path',
    factionsPath: 'Sprocket factions path',
    vehicleTitle: 'Vehicle',
    loading: 'Loading…',
    blueprint: 'Blueprint',
    chooseVehicle: 'Choose a vehicle…',
    selectedVehicle: 'Selected vehicle',
    none: 'None',
    faction: 'Faction',
    vehicleType: 'Vehicle type',
    blueprintState: 'Blueprint',
    modName: 'Mod name',
    scale: 'GEM scale',
    autoSprocket: 'Auto Sprocket',
    exportDestination: 'Export destination',
    destinationHelp: 'Default destination is resolved from the Sprocket faction. Advanced settings can override it.',
    advancedSettings: 'Advanced settings',
    vehicleFolder: 'Folder under -vehicle',
    vehicleFolderPlaceholder: 'example: s2g/hungary/tank_light',
    localModPath: 'Existing local mod',
    localModPathPlaceholder: 'example: E:\\SteamLibrary\\steamapps\\common\\Call to Arms - Gates of Hell\\mods\\my_local_mod',
    convertVehicle: 'Convert vehicle',
    cancel: 'Cancel',
    loadoutTitle: 'Loadout',
    analysis: 'Analysis',
    loadoutSummaryIdle: 'Analyze a blueprint to configure armament, crew, ammunition and audio.',
    tabArmament: 'Armament',
    tabMgs: 'Machine guns',
    tabCrew: 'Crew',
    tabEngine: 'Engine / Audio',
    cannonsAmmo: 'Cannons and ammunition',
    mgPositions: '3D MG positions',
    mgHelp: 'Each MG uses the Sprocket decoration position, orientation and calculated movement limits.',
    visibleCrew: 'Visible crew',
    crewHelp: 'Visible crew can be seen and exposed outside the vehicle. Required crew operates the vehicle; unchecked crew becomes passenger transport capacity.',
    requiredCrew: 'Required crew',
    engineSound: 'Engine sound',
    engineHelp: 'Auto keeps the current behavior. You can force a vanilla GoH engine profile.',
    engineProfile: 'Engine profile',
    previewTitle: '3D Preview',
    noConversionLoaded: 'No conversion loaded',
    previewIdle: 'Convert the vehicle to inspect the generated GoH mesh before installation.',
    exportTitle: 'Export',
    reviewTitle: 'Final review',
    reviewHeading: 'Ready to convert',
    reviewHelp: 'Check the selected configuration before generating the Gates of Hell files.',
    reviewVehicle: 'Vehicle',
    reviewFaction: 'Faction',
    reviewTargetMod: 'Target mod',
    reviewDestination: 'Destination',
    reviewCannon: 'Cannon',
    reviewAmmo: 'Ammunition',
    reviewMgs: 'MGs',
    reviewCrew: 'Visible crew',
    reviewEngine: 'Engine',
    noCannonSelected: 'No cannon selected',
    noMgSelected: 'No active MG',
    ready: 'Ready',
    selectBlueprintStart: 'Select a blueprint to begin.',
    openPreview: 'Open preview',
    installToGoh: 'Install to Gates of Hell',
    alreadyLocalMod: 'Already in local mod',
    maintenance: 'Maintenance',
    uninstall: 'Uninstall',
    restoreBackup: 'Restore backup',
    clearCache: 'Clear managed cache',
    logsTitle: 'Logs and tools',
    clearDisplay: 'Clear display',
    noOperation: 'No operation running.',
    detected: 'Detected',
    missing: 'Missing',
    incomplete: 'Incomplete',
    detecting: 'Detecting…',
    pathsDetected: 'Installations detected',
    pathsIncomplete: 'Paths incomplete',
    serverUnavailable: 'Server unavailable',
    searching: 'Searching…',
    invalidPath: 'Invalid path',
    blueprintCount: '{count} blueprint{plural}',
    selected: 'Selected',
    autoDestination: 'Auto after analysis',
    customDestination: 'Manual override',
    destinationTemplate: '{mod} → resource/entity/-vehicle.pak/{folder}',
    optionalShells: 'Optional: edit multiple shell types. Every enabled shell is saved, not only the open one.',
    editShell: 'Edit {type}',
    penetrationLabel: 'Penetration 0 / 100 / 500 / 1000 / 1500 m (mm)',
    modifiedType: 'Modified type',
    velocity: 'Velocity (m/s)',
    mass: 'Mass (kg)',
    explosiveFiller: 'Explosive filler (kg)',
    shellInvalid: 'Invalid values or no shell of this type in inventory.',
    crewNone: 'No occupied crew position found in the blueprint.',
    visibleOutside: 'Visible outside',
    crewSeatSummary: '{visible} visible, {optional} passenger(s)',
    unknownPlace: 'unknown place',
    driver: 'Driver',
    gunner: 'Gunner',
    commander: 'Commander',
    loader: 'Loader',
    radio: 'Radio',
    machine_gunner: 'Machine gunner',
    crew: 'Crew',
    auto: 'Auto',
    recommended: 'Recommended · ',
    otherEngineSounds: '──────── other sounds ────────',
    engineOptionCount: '{count} engine option(s)',
    unknownCaliber: 'unknown caliber',
    autoGun: 'auto gun',
    match: 'match',
    capacity: 'capacity',
    sharedInventory: 'Inventory shared with cannon {index}. Firing remains independent.',
    linkedFireGroup: 'Linked fire group',
    linkedFireGroupHelp: 'Same non-empty group name assigns those weapons to one gunner.',
    linkedGroupPlaceholder: 'optional group',
    noCompatibleAmmo: 'No compatible shell type detected.',
    capacityExceeded: 'Quantity exceeds the Sprocket rack capacity.',
    gohGunTop5: 'GoH gun or MG',
    disabled: 'Disabled',
    mgReserveTitle: 'MG reserve ammunition',
    leftDeg: 'Left °',
    rightDeg: 'Right °',
    upDeg: 'Up °',
    downDeg: 'Down °',
    mgAnglesHelp: 'MG angles: default values keep current movement; you can only reduce them.',
    mgAngleInvalid: 'MG angle outside calculated limits.',
    noMgs: 'No compatible 3D MG part found on this vehicle.',
    visibleCount: '{count} visible',
    shellsLoaded: '{count} shells loaded',
    mgRounds: '{count} reserve rounds',
    analyzing: 'analyzing…',
    analyzingDetails: 'Reading racks, GoH shells and 3D MG positions…',
    error: 'error',
    crewSummary: '{crew} crew, {cannons} cannon(s), {mgs} 3D MG position(s).{issues}',
    diagnostics: ' Diagnostics: {issues}.',
    webglUnavailable: 'WebGL is unavailable in this browser.',
    shaderCompileFailed: 'Shader compilation failed.',
    shaderLinkFailed: 'Shader link failed.',
    previewLoading: 'Loading…',
    previewReading: 'Reading generated GoH meshes in the staging folder.',
    previewUnavailable: 'Preview unavailable',
    previewMeta: '{meshCount} mesh(es), {triangleCount} triangles',
    previewDetails: '{vehicleName} — preview from {entity}{limited}. Mouse wheel = zoom, left click = rotate.',
    triangleLimit: ' — triangle limit reached',
    generatedEntity: 'generated entity',
    conversionComplete: 'Conversion complete.',
    operationComplete: 'Operation complete.',
    conversionCancelled: 'Conversion cancelled.',
    operationFailed: 'Operation failed. Check logs.',
    starting: 'Starting…',
    selectBlueprint: 'Select a blueprint.',
    displayCleared: 'Display cleared.',
    light_tank: 'Light tank',
    medium_tank: 'Medium tank',
    heavy_tank: 'Heavy tank',
    btr: 'BTR / armored car',
    tank_destroyer: 'Tank destroyer',
    spg: 'SPG / assault gun'
  },
  fr: {
    brandEyebrow: 'Convertisseur natif',
    brandName: 'Sprocket → GoH',
    navSetup: 'Configuration',
    navVehicle: 'Véhicule',
    navLoadout: 'Armement',
    navPreview: 'Aperçu',
    navExport: 'Export',
    navLogs: 'Logs / Outils',
    workflowTitle: 'Flux',
    workflowSetup: 'Détecter les chemins',
    workflowVehicle: 'Choisir le véhicule',
    workflowConfigure: 'Configurer',
    workflowConvert: 'Convertir et installer',
    appTitle: 'Convertisseur Sprocket vers Gates of Hell',
    noVehicleSelected: 'Aucun véhicule sélectionné',
    initializing: 'Initialisation',
    language: 'Langue',
    setupTitle: 'Configuration',
    detectPaths: 'Détecter les chemins',
    sprocket: 'Sprocket',
    goh: 'Gates of Hell',
    blueprints: 'Blueprints',
    editPaths: 'Modifier les chemins',
    sprocketPath: 'Chemin Sprocket',
    gohPath: 'Chemin Gates of Hell',
    factionsPath: 'Chemin factions Sprocket',
    vehicleTitle: 'Véhicule',
    loading: 'Chargement…',
    blueprint: 'Blueprint',
    chooseVehicle: 'Choisir un véhicule…',
    selectedVehicle: 'Véhicule sélectionné',
    none: 'Aucun',
    faction: 'Faction',
    vehicleType: 'Type de véhicule',
    blueprintState: 'Blueprint',
    modName: 'Nom du mod',
    scale: 'Échelle GEM',
    autoSprocket: 'Auto Sprocket',
    exportDestination: 'Destination export',
    destinationHelp: 'La destination par défaut vient de la faction Sprocket. Les réglages avancés peuvent la remplacer.',
    advancedSettings: 'Réglages avancés',
    vehicleFolder: 'Dossier sous -vehicle',
    vehicleFolderPlaceholder: 'exemple : s2g/hungary/tank_light',
    localModPath: 'Mod local existant',
    localModPathPlaceholder: 'exemple : E:\\SteamLibrary\\steamapps\\common\\Call to Arms - Gates of Hell\\mods\\mon_mod_local',
    convertVehicle: 'Convertir le véhicule',
    cancel: 'Annuler',
    loadoutTitle: 'Armement',
    analysis: 'Analyse',
    loadoutSummaryIdle: 'Analyse un blueprint pour configurer armement, équipage, munitions et audio.',
    tabArmament: 'Armement',
    tabMgs: 'Mitrailleuses',
    tabCrew: 'Équipage',
    tabEngine: 'Moteur / Audio',
    cannonsAmmo: 'Canons et munitions',
    mgPositions: 'Positions MG 3D',
    mgHelp: 'Chaque MG utilise la position, l’orientation et les limites calculées de la décoration Sprocket.',
    visibleCrew: 'Équipage visible',
    requiredCrew: 'Equipage obligatoire',
    crewHelp: 'L equipage visible est expose dehors. L equipage obligatoire sert le vehicule ; decoche, le poste devient une place de transport.',
    engineSound: 'Son moteur',
    engineHelp: 'Auto conserve le comportement actuel. Tu peux forcer un profil moteur vanilla GoH.',
    engineProfile: 'Profil moteur',
    previewTitle: 'Aperçu 3D',
    noConversionLoaded: 'Aucune conversion chargée',
    previewIdle: 'Convertis le véhicule pour inspecter le mesh GoH généré avant installation.',
    exportTitle: 'Export',
    reviewTitle: 'Vérification finale',
    reviewHeading: 'Prêt à convertir',
    reviewHelp: 'Vérifie la configuration sélectionnée avant de générer les fichiers Gates of Hell.',
    reviewVehicle: 'Véhicule',
    reviewFaction: 'Faction',
    reviewTargetMod: 'Mod cible',
    reviewDestination: 'Destination',
    reviewCannon: 'Canon',
    reviewAmmo: 'Munitions',
    reviewMgs: 'MG',
    reviewCrew: 'Équipage visible',
    reviewEngine: 'Moteur',
    noCannonSelected: 'Aucun canon sélectionné',
    noMgSelected: 'Aucune MG active',
    ready: 'Prêt',
    selectBlueprintStart: 'Sélectionne un blueprint pour commencer.',
    openPreview: 'Ouvrir l’aperçu',
    installToGoh: 'Installer dans Gates of Hell',
    alreadyLocalMod: 'Déjà dans le mod local',
    maintenance: 'Maintenance',
    uninstall: 'Désinstaller',
    restoreBackup: 'Restaurer la sauvegarde',
    clearCache: 'Vider le cache géré',
    logsTitle: 'Logs et outils',
    clearDisplay: 'Effacer l’affichage',
    noOperation: 'Aucune opération en cours.',
    detected: 'Détecté',
    missing: 'Manquant',
    incomplete: 'Incomplet',
    detecting: 'Détection…',
    pathsDetected: 'Installations détectées',
    pathsIncomplete: 'Chemins incomplets',
    serverUnavailable: 'Serveur indisponible',
    searching: 'Recherche…',
    invalidPath: 'Chemin invalide',
    blueprintCount: '{count} blueprint{plural}',
    selected: 'Sélectionné',
    autoDestination: 'Auto après analyse',
    customDestination: 'Remplacement manuel',
    destinationTemplate: '{mod} → resource/entity/-vehicle.pak/{folder}',
    optionalShells: 'Optionnel : modifie plusieurs types d’obus. Chaque obus coché est sauvegardé, pas seulement celui ouvert.',
    editShell: 'Modifier {type}',
    penetrationLabel: 'Pénétration 0 / 100 / 500 / 1000 / 1500 m (mm)',
    modifiedType: 'Type modifié',
    velocity: 'Vitesse (m/s)',
    mass: 'Masse (kg)',
    explosiveFiller: 'Charge explosive (kg)',
    shellInvalid: 'Valeurs invalides ou aucun obus de ce type dans l’inventaire.',
    crewNone: 'Aucun poste équipage occupé trouvé dans le blueprint.',
    visibleOutside: 'Visible dehors',
    crewSeatSummary: '{visible} visible(s), {optional} passager(s)',
    unknownPlace: 'place inconnue',
    driver: 'Conducteur',
    gunner: 'Tireur',
    commander: 'Chef de char',
    loader: 'Chargeur',
    radio: 'Radio',
    machine_gunner: 'Mitrailleur',
    crew: 'Équipage',
    auto: 'Auto',
    recommended: 'Recommandé · ',
    otherEngineSounds: '──────── autres sons ────────',
    engineOptionCount: '{count} option(s) moteur',
    unknownCaliber: 'calibre inconnu',
    autoGun: 'canon auto',
    match: 'correspondance',
    capacity: 'capacité',
    sharedInventory: 'Inventaire partagé avec le canon {index}. Le tir reste indépendant.',
    linkedFireGroup: 'Groupe de tir lie',
    linkedFireGroupHelp: 'Le meme nom non vide affecte ces armes au meme tireur.',
    linkedGroupPlaceholder: 'groupe optionnel',
    noCompatibleAmmo: 'Aucun type d’obus compatible détecté.',
    capacityExceeded: 'La quantité dépasse la capacité du rack Sprocket.',
    gohGunTop5: 'Canon ou mitrailleuse GoH',
    disabled: 'Désactivée',
    mgReserveTitle: 'Munitions MG en réserve',
    leftDeg: 'Gauche °',
    rightDeg: 'Droite °',
    upDeg: 'Haut °',
    downDeg: 'Bas °',
    mgAnglesHelp: 'Angles MG : valeurs par défaut = mouvement actuel ; tu peux seulement réduire.',
    mgAngleInvalid: 'Angle MG hors limites calculées.',
    noMgs: 'Aucune pièce MG 3D compatible trouvée sur ce véhicule.',
    visibleCount: '{count} visible(s)',
    shellsLoaded: '{count} obus chargés',
    mgRounds: '{count} cartouches en réserve',
    analyzing: 'analyse…',
    analyzingDetails: 'Lecture des racks, des obus GoH et des positions MG 3D…',
    error: 'erreur',
    crewSummary: '{crew} équipier(s), {cannons} canon(s), {mgs} position(s) MG 3D.{issues}',
    diagnostics: ' Diagnostic : {issues}.',
    webglUnavailable: 'WebGL indisponible dans ce navigateur.',
    shaderCompileFailed: 'Compilation shader impossible.',
    shaderLinkFailed: 'Link shader impossible.',
    previewLoading: 'Chargement…',
    previewReading: 'Lecture des meshes GoH générés dans le dossier de staging.',
    previewUnavailable: 'Preview indisponible',
    previewMeta: '{meshCount} mesh(es), {triangleCount} triangles',
    previewDetails: '{vehicleName} — preview depuis {entity}{limited}. Molette = zoom, clic gauche = rotation.',
    triangleLimit: ' — limite triangle atteinte',
    generatedEntity: 'entité visuelle',
    conversionComplete: 'Conversion terminée.',
    operationComplete: 'Opération terminée.',
    conversionCancelled: 'Conversion annulée.',
    operationFailed: 'L’opération a échoué. Consulte le journal.',
    starting: 'Démarrage…',
    selectBlueprint: 'Sélectionne un blueprint.',
    displayCleared: 'Affichage effacé.',
    light_tank: 'Char léger',
    medium_tank: 'Char moyen',
    heavy_tank: 'Char lourd',
    btr: 'BTR / blindé léger',
    tank_destroyer: 'Chasseur de chars',
    spg: 'SPG / canon d’assaut'
  }
};

const elements = Object.fromEntries([
  'connection', 'languageSelect', 'detectPaths', 'sprocketPath', 'gohPath', 'factionsPath',
  'sprocketStatus', 'gohStatus', 'factionsStatus', 'currentVehicle',
  'setupScreen', 'vehicleScreen', 'exportScreen', 'logsScreen',
  'vehicleSelect', 'vehicleCount', 'modName', 'scale', 'vehicleType', 'vehicleFolder', 'localModPath', 'convertButton',
  'selectedVehicleName', 'selectedVehicleFaction', 'selectedVehicleType', 'selectedBlueprintState', 'exportDestination',
  'cancelButton', 'previewButton', 'installButton', 'uninstallButton', 'restoreButton',
  'cacheButton', 'progressPercent', 'progressBar', 'progressStage',
  'progressMessage', 'log', 'clearLog', 'toast', 'loadoutPanel',
  'previewPanel', 'previewStatus', 'previewCanvas', 'previewMeta',
  'auditStatus', 'loadoutSummary', 'crewEditor', 'crewTotal',
  'engineSound', 'engineSoundHint', 'cannonEditor', 'mgEditor', 'ammoTotal', 'mgTotal',
  'reviewVehicle', 'reviewFaction', 'reviewMod', 'reviewDestination', 'reviewCannon',
  'reviewAmmo', 'reviewMgs', 'reviewCrew', 'reviewEngine'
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
  logKeys: new Set(),
  language: I18N[window.localStorage.getItem('s2g-language')] ? window.localStorage.getItem('s2g-language') : 'en'
};

function t(key, params = {}) {
  const table = I18N[state.language] || I18N.en;
  const template = table[key] || I18N.en[key] || key;
  return String(template).replace(/\{(\w+)\}/g, (_match, name) =>
    params[name] === undefined ? '' : String(params[name])
  );
}

function locale() {
  return state.language === 'fr' ? 'fr-FR' : 'en-US';
}

function translateStatic() {
  document.documentElement.lang = state.language;
  if (elements.languageSelect) elements.languageSelect.value = state.language;
  for (const node of document.querySelectorAll('[data-i18n]')) {
    node.textContent = t(node.dataset.i18n);
  }
  for (const node of document.querySelectorAll('[data-i18n-placeholder]')) {
    node.setAttribute('placeholder', t(node.dataset.i18nPlaceholder));
  }
}

function setLanguage(language) {
  state.language = I18N[language] ? language : 'en';
  window.localStorage.setItem('s2g-language', state.language);
  translateStatic();
  updatePathStatuses();
  updateVehicleSummary();
  updateDestination();
  updateControls(state.currentJob);
}

function slugify(value) {
  return String(value || '')
    .normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9_]+/g, '_').replace(/_+/g, '_').replace(/^_+|_+$/g, '').toLowerCase() || 's2g';
}

function typeDirectory(value) {
  const normalized = String(value || '').trim();
  if (normalized === 'light_tank') return 'tank_light';
  if (normalized === 'heavy_tank') return 'tank_heavy';
  if (normalized === 'btr') return 'btr';
  if (normalized === 'tank_destroyer') return 'tank_destroyer';
  if (normalized === 'spg') return 'spg';
  return 'tank_medium';
}

function selectedVehicleOption() {
  return elements.vehicleSelect && elements.vehicleSelect.selectedOptions
    ? elements.vehicleSelect.selectedOptions[0] || null
    : null;
}

function selectedOptionText() {
  const option = selectedVehicleOption();
  return option && option.value ? option.textContent || '' : '';
}

function updatePathStatuses(paths = null) {
  const sprocket = paths ? paths.sprocket : elements.sprocketPath && elements.sprocketPath.value;
  const goh = paths ? paths.goh : elements.gohPath && elements.gohPath.value;
  const factions = paths ? paths.factions : elements.factionsPath && elements.factionsPath.value;
  if (elements.sprocketStatus) elements.sprocketStatus.textContent = sprocket ? t('detected') : t('missing');
  if (elements.gohStatus) elements.gohStatus.textContent = goh ? t('detected') : t('missing');
  if (elements.factionsStatus) elements.factionsStatus.textContent = factions ? t('detected') : t('missing');
}

function updateVehicleSummary() {
  const option = selectedVehicleOption();
  const hasVehicle = Boolean(option && option.value);
  const name = hasVehicle ? option.dataset.name || option.textContent : t('none');
  const faction = hasVehicle ? option.dataset.faction || 's2g' : '—';
  const analysisVehicle = state.loadoutAnalysis && state.loadoutAnalysis.vehicle || {};
  const resolvedType = elements.vehicleType && elements.vehicleType.value
    ? t(elements.vehicleType.value)
    : analysisVehicle.classification
      ? t(String(analysisVehicle.classification))
      : t('autoSprocket');
  if (elements.currentVehicle) elements.currentVehicle.textContent = hasVehicle ? `${name} · ${faction}` : t('noVehicleSelected');
  if (elements.selectedVehicleName) elements.selectedVehicleName.textContent = name;
  if (elements.selectedVehicleFaction) elements.selectedVehicleFaction.textContent = faction;
  if (elements.selectedVehicleType) elements.selectedVehicleType.textContent = hasVehicle ? resolvedType : '—';
  if (elements.selectedBlueprintState) elements.selectedBlueprintState.textContent = hasVehicle ? t('selected') : '—';
  updateReviewSummary();
}

function updateDestination() {
  if (!elements.exportDestination) return;
  const manual = elements.vehicleFolder && elements.vehicleFolder.value.trim();
  const option = selectedVehicleOption();
  const faction = option && option.dataset.faction || state.loadoutAnalysis && state.loadoutAnalysis.destination && state.loadoutAnalysis.destination.faction;
  const analyzedFolder = state.loadoutAnalysis && state.loadoutAnalysis.destination && state.loadoutAnalysis.destination.vehicleFolder;
  const fallbackFolder = faction
    ? `s2g/${slugify(faction)}/${typeDirectory(elements.vehicleType && elements.vehicleType.value)}`
    : '';
  const folder = manual || analyzedFolder || fallbackFolder;
  if (!folder) {
    elements.exportDestination.textContent = t('autoDestination');
    updateReviewSummary();
    return;
  }
  elements.exportDestination.textContent = `${manual ? t('customDestination') : t('exportDestination')}: ${t('destinationTemplate', {
    mod: makeModName(elements.modName && elements.modName.value || state.modName || 'sprocket_vehicle'),
    folder
  })}`;
  updateReviewSummary();
}

function setReviewText(element, value) {
  if (element) element.textContent = value && String(value).trim() ? String(value).trim() : '—';
}

function summarizeSelectedCannons() {
  const cards = elements.cannonEditor ? [...elements.cannonEditor.querySelectorAll('.cannon-card')] : [];
  if (!state.loadoutAnalysis) return '—';
  if (!cards.length) return t('noCannonSelected');
  const labels = cards.map((card) => {
    const select = card.querySelector('.gun-choice');
    if (select && select.selectedOptions[0]) return select.selectedOptions[0].textContent;
    const title = card.querySelector('h4');
    return title ? title.textContent : card.dataset.selectedGunId || t('autoGun');
  }).filter(Boolean);
  if (labels.length <= 2) return labels.join(' · ');
  return `${labels.slice(0, 2).join(' · ')} · +${labels.length - 2}`;
}

function summarizeMgs() {
  if (!state.loadoutAnalysis) return '—';
  const cards = elements.mgEditor ? [...elements.mgEditor.querySelectorAll('.mg-card')] : [];
  const active = cards.filter((card) => card.querySelector('.mg-kind') && card.querySelector('.mg-kind').value !== 'disabled').length;
  if (!active) return t('noMgSelected');
  const rounds = elements.mgTotal && elements.mgTotal.textContent ? elements.mgTotal.textContent : t('mgRounds', { count: 0 });
  return `${active}/${cards.length} · ${rounds}`;
}

function summarizeEngine() {
  if (!state.loadoutAnalysis) return '—';
  const selected = elements.engineSound && elements.engineSound.selectedOptions
    ? elements.engineSound.selectedOptions[0]
    : null;
  return selected && selected.value ? selected.textContent : t('auto');
}

function updateReviewSummary() {
  const option = selectedVehicleOption();
  const hasVehicle = Boolean(option && option.value);
  const vehicle = hasVehicle ? option.dataset.name || option.textContent : '—';
  const faction = hasVehicle ? option.dataset.faction || 's2g' : '—';
  const mod = makeModName(elements.modName && elements.modName.value || state.modName || 'sprocket_vehicle');
  setReviewText(elements.reviewVehicle, vehicle);
  setReviewText(elements.reviewFaction, faction);
  setReviewText(elements.reviewMod, mod);
  setReviewText(elements.reviewDestination, elements.exportDestination && elements.exportDestination.textContent || '—');
  setReviewText(elements.reviewCannon, summarizeSelectedCannons());
  setReviewText(elements.reviewAmmo, state.loadoutAnalysis && elements.ammoTotal && elements.ammoTotal.textContent
    ? elements.ammoTotal.textContent
    : '—');
  setReviewText(elements.reviewMgs, summarizeMgs());
  setReviewText(elements.reviewCrew, state.loadoutAnalysis && elements.crewTotal && elements.crewTotal.textContent
    ? elements.crewTotal.textContent
    : '—');
  setReviewText(elements.reviewEngine, summarizeEngine());
}

async function api(url, options = {}) {
  const response = await fetch(url, {
    ...options,
    headers: { 'Content-Type': 'application/json', ...(options.headers || {}) }
  });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || `HTTP error ${response.status}`);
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
  setConnection(t('detecting'), 'waiting');
  try {
    const paths = await api('/api/paths');
    elements.sprocketPath.value = paths.sprocket || '';
    elements.gohPath.value = paths.goh || '';
    elements.factionsPath.value = paths.factions || '';
    updatePathStatuses(paths);
    setConnection(paths.complete ? t('pathsDetected') : t('pathsIncomplete'), paths.complete ? 'ready' : 'error');
    if (paths.factions) await loadVehicles();
  } catch (error) {
    setConnection(t('serverUnavailable'), 'error');
    toast(error.message, true);
  }
}

async function loadVehicles() {
  state.loadoutAnalysis = null;
  state.loadoutValid = false;
  elements.loadoutPanel.classList.add('hidden');
  elements.vehicleSelect.disabled = true;
  elements.vehicleCount.textContent = t('searching');
  try {
    const data = await api(`/api/vehicles?factions=${encodeURIComponent(elements.factionsPath.value)}`);
    elements.vehicleSelect.replaceChildren(new Option(t('chooseVehicle'), ''));
    for (const vehicle of data.vehicles) {
      const option = new Option(`${vehicle.faction} — ${vehicle.name}`, vehicle.path);
      option.dataset.faction = vehicle.faction || '';
      option.dataset.name = vehicle.name || '';
      option.dataset.relative = vehicle.relative || '';
      elements.vehicleSelect.append(option);
    }
    elements.vehicleCount.textContent = t('blueprintCount', { count: data.vehicles.length, plural: data.vehicles.length > 1 ? 's' : '' });
  } catch (error) {
    elements.vehicleCount.textContent = t('invalidPath');
    toast(error.message, true);
  } finally {
    elements.vehicleSelect.disabled = false;
    updateVehicleSummary();
    updateDestination();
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
  elements.installButton.textContent = directLocalMod ? t('alreadyLocalMod') : t('installToGoh');
  elements.uninstallButton.disabled = directLocalMod || running || !state.modName || !state.managementReady;
  elements.restoreButton.disabled = directLocalMod || running || !state.modName || !state.managementReady;
  updateDestination();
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

function linkedFireGroupField(className, value = '') {
  const input = document.createElement('input');
  input.type = 'text';
  input.className = className;
  input.placeholder = t('linkedGroupPlaceholder');
  input.maxLength = 40;
  input.value = value || '';
  input.addEventListener('input', refreshInventorySummary);
  const field = labeledField(t('linkedFireGroup'), input, 'full');
  field.append(createElement('span', 'editor-help', t('linkedFireGroupHelp')));
  return field;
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
  wrapper.append(createElement('p', 'editor-help', t('optionalShells')));
  for (const defaults of cannon.customDefaults) {
    const section = createElement('div', 'custom-shell');
    section.dataset.customType = defaults.type;
    const toggleLabel = createElement('label', 'custom-toggle');
    const toggle = document.createElement('input');
    toggle.type = 'checkbox';
    toggle.className = 'custom-enable';
    toggleLabel.append(toggle, document.createTextNode(` ${t('editShell', { type: String(defaults.type).toUpperCase() })}`));
    const fields = createElement('div', 'custom-fields hidden');
    const type = document.createElement('input');
    type.className = 'custom-type';
    type.value = defaults.type;
    type.readOnly = true;
    const velocity = numberField('custom-velocity', defaults.velocityMps, 50, 2000);
    const mass = numberField('custom-mass', defaults.massKg, 0.01, 200, '0.01');
    const filler = numberField('custom-filler', defaults.fillerKg, 0, 50, '0.001');
    const penetrationWrap = createElement('div', 'full');
    penetrationWrap.append(createElement('label', '', t('penetrationLabel')));
    const penetrationGrid = createElement('div', 'penetration-grid');
    for (let index = 0; index < 5; index += 1) {
      penetrationGrid.append(numberField('custom-penetration', defaults.penetrationMm[index] || 0, 0, 2000));
    }
    penetrationWrap.append(penetrationGrid);
    fields.append(
      labeledField(t('modifiedType'), type, 'full'),
      labeledField(t('velocity'), velocity),
      labeledField(t('mass'), mass),
      labeledField(t('explosiveFiller'), filler),
      penetrationWrap,
      createElement('p', 'custom-error', t('shellInvalid'))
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
  const key = String(role || '').toLowerCase();
  return I18N.en[key] ? t(key) : role || t('crew');
}

function renderCrewVisibility(crew) {
  elements.crewEditor.textContent = '';
  if (!crew.length) {
    elements.crewEditor.append(createElement('p', 'editor-help', t('crewNone')));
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
    toggle.append(visible, document.createTextNode(` ${t('visibleOutside')}`));
    const required = document.createElement('input');
    required.type = 'checkbox';
    required.className = 'crew-required';
    required.checked = member.defaultRequired !== false;
    required.addEventListener('change', refreshInventorySummary);
    const requiredToggle = createElement('label', 'crew-toggle');
    requiredToggle.append(required, document.createTextNode(` ${t('requiredCrew')}`));
    const position = member.positionM || [0, 0, 0];
    card.append(
      createElement('h4', '', `${roleLabel(member.sourceRole)} #${member.objectVuid}`),
      createElement('p', 'meta', `${member.gohPlace || t('unknownPlace')} · X ${Number(position[0]).toFixed(2)} · Y ${Number(position[1]).toFixed(2)} · Z ${Number(position[2]).toFixed(2)} m`),
      toggle,
      requiredToggle
    );
    elements.crewEditor.append(card);
  }
}

function renderEngineSound(analysis) {
  const profile = analysis.engineSound || {};
  const options = Array.isArray(profile.options) ? profile.options : [];
  elements.engineSound.replaceChildren();
  const autoLabel = profile.defaultMacro
    ? `${t('auto')} (${profile.defaultLabel || profile.defaultMacro} - ${profile.defaultMacro})`
    : t('auto');
  elements.engineSound.append(new Option(autoLabel, ''));
  const recommended = options.filter((entry) => entry.recommended);
  const others = options.filter((entry) => !entry.recommended);
  const addOption = (entry, prefix = '') => {
    elements.engineSound.append(new Option(`${prefix}${entry.label || entry.macro} - ${entry.macro}`, entry.macro));
  };
  for (const entry of recommended) addOption(entry, t('recommended'));
  if (recommended.length && others.length) {
    const separator = new Option(t('otherEngineSounds'), '__separator');
    separator.disabled = true;
    elements.engineSound.append(separator);
  }
  for (const entry of others) addOption(entry);
  elements.engineSound.value = '';
  elements.engineSoundHint.textContent = t('engineOptionCount', { count: recommended.length || options.length });
}

function selectedCannonChoice(cannon, gunId) {
  const choices = Array.isArray(cannon.choices) ? cannon.choices : [];
  return choices.find((choice) => String(choice.gunId) === String(gunId)) ||
    choices.find((choice) => String(choice.gunId) === String(cannon.selectedGunId)) ||
    choices[0] || null;
}

function cannonChoiceLabel(choice) {
  if (!choice) return t('auto');
  const caliber = Number.isFinite(Number(choice.caliberMm)) ? `${Number(choice.caliberMm).toLocaleString(locale())} mm` : t('unknownCaliber');
  const length = Number.isFinite(Number(choice.barrelLengthInCalibers))
    ? ` L/${Number(choice.barrelLengthInCalibers).toFixed(1)}`
    : '';
  const score = Number.isFinite(Number(choice.score)) ? ` - ${Math.round(Number(choice.score) * 100)} %` : '';
  return `${choice.rank}. ${choice.role === 'machine_gun' ? 'MG ' : ''}${choice.name || choice.gunId} - ${caliber}${length}${score}`;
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
  const shared = cannon.sharedPoolWeaponIndex !== undefined &&
    selectedGunId === elements.cannonEditor.querySelectorAll('.cannon-card')[cannon.sharedPoolWeaponIndex]?.dataset.selectedGunId;
  card.dataset.capacity = String(shared ? 0 : selected?.capacity ?? cannon.capacity);
  card.dataset.mgReserve = String(selected?.reserveRounds || 0);
  meta.textContent = `${selectedGunId || t('autoGun')} · ${t('match')} ${Math.round((selectedScore || 0) * 100)} % · ${t('capacity')} ${card.dataset.capacity}`;
  body.textContent = '';
  if (selected && Array.isArray(selected.differences) && selected.differences.length) {
    body.append(createElement('p', 'editor-help', selected.differences.join(' ')));
  }
  if (selected?.role === 'machine_gun') {
    meta.textContent = `MG · ${selectedGunId} · ${t('capacity')} ${selected.reserveRounds}`;
    body.append(createElement('p', 'editor-help',
      locale().startsWith('fr')
        ? `${selected.filling} · ${selected.beltRounds} cartouches chargées, ${selected.reserveRounds} en réserve`
        : `${selected.filling} · ${selected.beltRounds} loaded, ${selected.reserveRounds} in reserve`));
    return;
  }
  if (shared) {
    body.append(createElement('p', 'editor-help', t('sharedInventory', { index: cannon.sharedPoolWeaponIndex + 1 })));
    return;
  }
  if (selected?.fallbackMagazine) body.append(createElement('p','editor-help',
    locale().startsWith('fr') ? 'Sans râtelier compatible, un chargeur de réserve est prévu.' :
      'No matching rack. One spare magazine is provided.'));
  const ammunition = selected && Array.isArray(selected.ammunition) && selected.ammunition.length
    ? selected.ammunition
    : cannon.ammunition || [];
  const customDefaults = selected && Array.isArray(selected.customDefaults)
    ? selected.customDefaults
    : cannon.customDefaults || [];
  if (!ammunition.length) {
    body.append(createElement('p', 'editor-help', t('noCompatibleAmmo')));
    return;
  }
  for (const ammo of ammunition) {
    const row = createElement('div', 'ammo-row');
    const label = createElement('label', '', ammo.type);
    const input = document.createElement('input');
    input.type = 'number';
    input.min = '0';
    input.max = card.dataset.capacity;
    input.step = '1';
    input.value = String(ammo.rounds);
    input.className = 'ammo-rounds';
    input.dataset.ammoType = ammo.type;
    input.addEventListener('input', refreshInventorySummary);
    row.append(label, input);
    body.append(row);
  }
  body.append(createElement('p', 'capacity-error', t('capacityExceeded')));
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
  document.querySelector('[data-nav-target="loadout"]')?.classList.remove('locked');
  elements.auditStatus.textContent = analysis.audit.status;
  elements.auditStatus.className = `audit-badge ${analysis.audit.status}`;
  const issues = (analysis.audit.issues || []).map((issue) => issue.code).join(', ');
  elements.loadoutSummary.textContent = t('crewSummary', {
    crew: analysis.vehicle.crewCount,
    cannons: analysis.cannons.length,
    mgs: analysis.machineGuns.length,
    issues: issues ? t('diagnostics', { issues }) : ''
  });
  updateVehicleSummary();
  updateDestination();
  renderEngineSound(analysis);
  renderCrewVisibility(analysis.crew || []);
  elements.cannonEditor.textContent = '';
  for (const cannon of analysis.cannons) {
    const card = createElement('article', 'editor-card cannon-card');
    card.dataset.weaponIndex = String(cannon.weaponIndex);
    card.dataset.capacity = String(cannon.capacity);
    card.dataset.selectedGunId = cannon.selectedGunId || '';
    card.append(
      createElement('h4', '', `${cannon.name} · ${Number(cannon.caliberMm).toLocaleString(locale())} mm`),
      createElement('p', 'meta cannon-match-meta', '')
    );
    if (Array.isArray(cannon.choices) && cannon.choices.length) {
      const select = document.createElement('select');
      select.className = 'gun-choice';
      for (const choice of cannon.choices) select.append(new Option(cannonChoiceLabel(choice), choice.gunId));
      select.value = cannon.selectedGunId || cannon.choices[0].gunId;
      select.addEventListener('change', () => {
        renderCannonLoadoutFields(card, cannon, selectedCannonChoice(cannon, select.value));
        for (const other of state.loadoutAnalysis.cannons) {
          if (other.sharedPoolWeaponIndex !== cannon.weaponIndex) continue;
          const companion = elements.cannonEditor.querySelectorAll('.cannon-card')[other.weaponIndex];
          if (companion) renderCannonLoadoutFields(companion,other,selectedCannonChoice(other,companion.dataset.selectedGunId));
        }
        refreshInventorySummary();
      });
      card.append(labeledField(t('gohGunTop5'), select, 'full'));
    }
    card.append(linkedFireGroupField('cannon-fire-group', cannon.linkedFireGroup));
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
    select.append(new Option(t('disabled'), 'disabled'));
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
    reserve.title = t('mgReserveTitle');
    reserve.className = 'mg-reserve';
    reserve.addEventListener('input', refreshInventorySummary);
    fields.append(select, reserve);
    const limits = weapon.movementLimitsDeg || { leftDeg: 10, rightDeg: 10, upDeg: 12, downDeg: 8 };
    const angles = createElement('div', 'mg-angle-grid');
    for (const [label, className, value] of [
      [t('leftDeg'), 'mg-left', limits.leftDeg],
      [t('rightDeg'), 'mg-right', limits.rightDeg],
      [t('upDeg'), 'mg-up', limits.upDeg],
      [t('downDeg'), 'mg-down', limits.downDeg]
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
    const angleError = createElement('p', 'mg-angle-error', t('mgAngleInvalid'));
    card.append(
      fields,
      linkedFireGroupField('mg-fire-group', weapon.linkedFireGroup),
      createElement('p', 'editor-help', t('mgAnglesHelp')),
      angles,
      angleError
    );
    updateMgAngleLimits(card, false);
    elements.mgEditor.append(card);
  }
  if (!analysis.machineGuns.length) {
    elements.mgEditor.append(createElement('p', 'editor-help', t('noMgs')));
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
  let mgRounds = [...elements.cannonEditor.querySelectorAll('.cannon-card')]
    .reduce((sum, card) => sum + Number(card.dataset.mgReserve || 0), 0);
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
  const optionalCrew = [...elements.crewEditor.querySelectorAll('.crew-required')]
    .filter((input) => !input.checked).length;
  elements.crewTotal.textContent = t('crewSeatSummary', { visible: visibleCrew, optional: optionalCrew });
  elements.ammoTotal.textContent = t('shellsLoaded', { count: cannonRounds });
  elements.mgTotal.textContent = t('mgRounds', { count: mgRounds });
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
          linkedFireGroup: card.querySelector('.cannon-fire-group') &&
            card.querySelector('.cannon-fire-group').value.trim() || undefined,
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
      linkedFireGroup: card.querySelector('.mg-fire-group') &&
        card.querySelector('.mg-fire-group').value.trim() || undefined,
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
      visible: card.querySelector('.crew-visible').checked === true,
      required: card.querySelector('.crew-required').checked === true
    }))
  };
}

async function analyzeLoadout() {
  const source = elements.vehicleSelect.value;
  if (!source) return;
  state.loadoutAnalysis = null;
  state.loadoutValid = false;
  elements.loadoutPanel.classList.remove('hidden');
  elements.auditStatus.textContent = t('analyzing');
  elements.auditStatus.className = 'audit-badge';
  elements.loadoutSummary.textContent = t('analyzingDetails');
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
    elements.auditStatus.textContent = t('error');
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
    throw new Error(gl.getShaderInfoLog(shader) || t('shaderCompileFailed'));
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
    throw new Error(gl.getProgramInfoLog(program) || t('shaderLinkFailed'));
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
  if (!gl) throw new Error(t('webglUnavailable'));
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
  showScreen('preview');
  elements.previewStatus.textContent = t('previewLoading');
  elements.previewMeta.textContent = t('previewReading');
  try {
    const scene = await api(`/api/preview?output=${encodeURIComponent(state.output)}&goh=${encodeURIComponent(elements.gohPath.value)}`);
    if (state.previewRenderer) state.previewRenderer.dispose();
    state.preview = scene;
    state.previewRenderer = createPreviewRenderer(scene);
    elements.previewStatus.textContent = t('previewMeta', { meshCount: scene.meshCount, triangleCount: scene.triangleCount });
    elements.previewMeta.textContent = t('previewDetails', {
      vehicleName: scene.vehicleName,
      entity: scene.entityId || t('generatedEntity'),
      limited: scene.limited ? t('triangleLimit') : ''
    });
  } catch (error) {
    elements.previewStatus.textContent = t('previewUnavailable');
    elements.previewMeta.textContent = error.message;
    toast(error.message, true);
  }
}

function showScreen(target) {
  const screen = String(target || 'setup');
  for (const panel of document.querySelectorAll('.app-screen')) {
    panel.classList.toggle('active', panel.dataset.screen === screen);
  }
  for (const button of document.querySelectorAll('.nav-item')) {
    button.classList.toggle('active', button.dataset.navTarget === screen);
  }
}

function showLoadoutTab(target) {
  const tab = String(target || 'armament');
  for (const button of document.querySelectorAll('[data-loadout-tab]')) {
    button.classList.toggle('active', button.dataset.loadoutTab === tab);
  }
  for (const panel of document.querySelectorAll('[data-loadout-panel]')) {
    panel.classList.toggle('active', panel.dataset.loadoutPanel === tab);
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
    time.textContent = new Date(entry.at).toLocaleTimeString(locale());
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
      toast(job.kind === 'convert' ? t('conversionComplete') : t('operationComplete'));
    }
    else if (job.status === 'cancelled') toast(t('conversionCancelled'));
    else toast(t('operationFailed'), true);
  } catch (error) {
    stopPolling();
    toast(error.message, true);
  }
}

async function startJob(route, body) {
  stopPolling();
  state.logKeys.clear();
  elements.log.innerHTML = `<p class="muted">${t('starting')}</p>`;
  try {
    const job = await api(route, { method: 'POST', body: JSON.stringify(body || {}) });
    renderJob(job);
    pollJob(job.id);
  } catch (error) {
    toast(error.message, true);
    updateControls(null);
  }
}

elements.languageSelect.addEventListener('change', () => setLanguage(elements.languageSelect.value));
for (const button of document.querySelectorAll('.nav-item')) {
  button.addEventListener('click', () => showScreen(button.dataset.navTarget));
}
for (const button of document.querySelectorAll('[data-loadout-tab]')) {
  button.addEventListener('click', () => showLoadoutTab(button.dataset.loadoutTab));
}
elements.detectPaths.addEventListener('click', detectPaths);
elements.factionsPath.addEventListener('change', () => {
  updatePathStatuses();
  loadVehicles();
});
for (const input of [elements.sprocketPath, elements.gohPath]) {
  input.addEventListener('change', () => updatePathStatuses());
}
elements.localModPath.addEventListener('input', () => updateControls(state.currentJob));
elements.modName.addEventListener('input', updateDestination);
elements.vehicleFolder.addEventListener('input', updateDestination);
elements.engineSound.addEventListener('change', updateReviewSummary);
elements.vehicleType.addEventListener('change', () => {
  updateVehicleSummary();
  updateDestination();
  if (elements.vehicleSelect.value) analyzeLoadout();
});
elements.vehicleSelect.addEventListener('change', () => {
  const option = elements.vehicleSelect.selectedOptions[0];
  if (option && option.value) {
    const label = option.dataset.name || option.textContent.split(' — ').pop();
    elements.modName.value = makeModName(label);
    updateVehicleSummary();
    updateDestination();
    analyzeLoadout();
  } else {
    state.loadoutAnalysis = null;
    state.loadoutValid = false;
    elements.loadoutPanel.classList.add('hidden');
    updateVehicleSummary();
    updateDestination();
    updateControls(state.currentJob);
  }
});
elements.convertButton.addEventListener('click', () => {
  if (!elements.vehicleSelect.value) return toast(t('selectBlueprint'), true);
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
  showScreen('export');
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
elements.clearLog.addEventListener('click', () => { elements.log.innerHTML = `<p class="muted">${t('displayCleared')}</p>`; state.logKeys.clear(); });

translateStatic();
updatePathStatuses();
updateVehicleSummary();
updateDestination();
detectPaths();
