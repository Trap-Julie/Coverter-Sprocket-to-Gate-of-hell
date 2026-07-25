'use strict';

const fs = require('fs');
const http = require('http');
const path = require('path');
const crypto = require('crypto');
const { spawn } = require('child_process');
const { discoverGamePaths } = require('../s2g/path-discovery');
const { analyzeBlueprint } = require('../s2g/sprocket');
const { buildLoadoutAnalysis } = require('../s2g/loadout-editor');
const { classificationProfile, normalizeVehicleType } = require('../s2g/goh/playable-vehicle');
const { buildPreviewScene } = require('./preview');

const PROJECT_ROOT = path.resolve(__dirname, '..', '..');
const STATIC_ROOT = path.resolve(__dirname, 'web');
const CLI_PATH = path.join(PROJECT_ROOT, 'src', 's2g', 'cli.js');
const DEFAULT_OUTPUT_ROOT = path.join(PROJECT_ROOT, 'out', 'mods');
const DEFAULT_LOG_ROOT = path.join(PROJECT_ROOT, 'out', 'logs');
const DEFAULT_JOB_ROOT = path.join(PROJECT_ROOT, 'out', 'jobs');
const DEFAULT_APPLICATION_LOG_ROOT = process.env.S2G_APP_LOG_DIR
  ? path.resolve(process.env.S2G_APP_LOG_DIR)
  : DEFAULT_LOG_ROOT;
const DEFAULT_APPLICATION_TEXT_LOG = path.join(DEFAULT_APPLICATION_LOG_ROOT, 'converter.log');
const MAX_BODY_BYTES = 64 * 1024;
const jobs = new Map();

function slugify(value) {
  const digitWords = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine'];
  const slug = String(value || '')
    .replace(/\d/g, (digit) => `_${digitWords[Number(digit)]}_`)
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9_]+/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_+|_+$/g, '')
    .toLowerCase();
  return slug || 'vehicle';
}

function factionFromBlueprint(source, factionsRoot) {
  const relative = path.relative(path.resolve(factionsRoot), path.resolve(source));
  const first = relative.split(path.sep).find((segment) => segment && segment !== '.' && segment !== '..');
  return first || 's2g';
}

function defaultVehicleFolderForFaction(faction, vehicleType) {
  const factionSegment = slugify(faction || 's2g');
  const profile = classificationProfile(normalizeVehicleType(vehicleType));
  return ['s2g', factionSegment, profile.directory].join('/');
}

function isPathInside(root, candidate) {
  const relative = path.relative(path.resolve(root), path.resolve(candidate));
  return relative === '' || (!relative.startsWith('..') && !path.isAbsolute(relative));
}

function isDirectLocalModPath(goh, candidate) {
  const modsRoot = path.resolve(path.resolve(goh), 'mods');
  const resolved = path.resolve(candidate);
  return isPathInside(modsRoot, resolved) && path.dirname(resolved).toLowerCase() === modsRoot.toLowerCase();
}

function requireDirectory(candidate, label) {
  const resolved = path.resolve(String(candidate || ''));
  let stat;
  try { stat = fs.statSync(resolved); } catch { stat = null; }
  if (!stat || !stat.isDirectory()) {
    const error = new Error(`${label} est introuvable : ${resolved}`);
    error.code = 'DIRECTORY_NOT_FOUND';
    throw error;
  }
  return resolved;
}

function requireBlueprint(candidate, factionsRoot) {
  const resolved = path.resolve(String(candidate || ''));
  if (path.extname(resolved).toLowerCase() !== '.blueprint') {
    const error = new Error('Le fichier source doit avoir l’extension .blueprint.');
    error.code = 'INVALID_BLUEPRINT';
    throw error;
  }
  if (factionsRoot && !isPathInside(factionsRoot, resolved)) {
    const error = new Error('Le blueprint sélectionné se trouve hors du dossier Factions.');
    error.code = 'BLUEPRINT_OUTSIDE_FACTIONS';
    throw error;
  }
  let stat;
  try { stat = fs.statSync(resolved); } catch { stat = null; }
  if (!stat || !stat.isFile()) {
    const error = new Error(`Blueprint introuvable : ${resolved}`);
    error.code = 'BLUEPRINT_NOT_FOUND';
    throw error;
  }
  return resolved;
}

function listBlueprints(factionsRoot, limit = 5000) {
  const root = requireDirectory(factionsRoot, 'Dossier Factions');
  const results = [];
  const pending = [root];
  while (pending.length && results.length < limit) {
    const current = pending.pop();
    let entries = [];
    try { entries = fs.readdirSync(current, { withFileTypes: true }); } catch { continue; }
    entries.sort((left, right) => left.name.localeCompare(right.name, 'fr'));
    for (const entry of entries) {
      const fullPath = path.join(current, entry.name);
      if (entry.isDirectory()) pending.push(fullPath);
      else if (entry.isFile() && entry.name.toLowerCase().endsWith('.blueprint')) {
        const relative = path.relative(root, fullPath);
        const segments = relative.split(path.sep);
        const lowerSegments = segments.map((segment) => segment.toLowerCase());
        const blueprintIndex = lowerSegments.indexOf('blueprints');
        if (blueprintIndex < 0 || lowerSegments[blueprintIndex + 1] !== 'vehicles') continue;
        results.push({
          path: fullPath,
          name: path.basename(entry.name, path.extname(entry.name)),
          faction: segments.length > 1 ? segments[0] : 'Sans faction',
          relative
        });
        if (results.length >= limit) break;
      }
    }
  }
  return results.sort((left, right) => {
    const faction = left.faction.localeCompare(right.faction, 'fr');
    return faction || left.name.localeCompare(right.name, 'fr');
  });
}

function publicJob(job) {
  return {
    id: job.id,
    kind: job.kind,
    status: job.status,
    progress: job.progress,
    stage: job.stage,
    message: job.message,
    output: job.output || null,
    modName: job.modName || null,
    directLocalMod: Boolean(job.directLocalMod),
    startedAt: job.startedAt,
    finishedAt: job.finishedAt || null,
    exitCode: job.exitCode,
    logs: job.logs.slice(-300)
  };
}

function jobTextLogLabel(job) {
  return [job && job.kind || 'job', job && job.id || 'unknown', job && job.modName || null]
    .filter(Boolean)
    .join(' ');
}

function writeJobTextLog(job, stream, text, at = new Date().toISOString()) {
  const logPath = job && job.applicationTextLogPath || DEFAULT_APPLICATION_TEXT_LOG;
  if (!logPath) return;
  const safeText = String(text || '').replace(/\r?\n/g, ' ').trim();
  if (!safeText) return;
  try {
    fs.mkdirSync(path.dirname(logPath), { recursive: true });
    fs.appendFileSync(logPath, `${at} [${jobTextLogLabel(job)}] ${stream}: ${safeText}\n`, 'utf8');
  } catch (error) {
    if (job) job.applicationTextLogError = error.message;
  }
}

function progressEventText(event) {
  const percent = Number.isFinite(Number(event && event.percent))
    ? `${Math.max(0, Math.min(100, Number(event.percent))).toFixed(0)}%`
    : 'progress';
  const state = [event && event.stage, event && event.status].filter(Boolean).join('/');
  return [percent, state, event && event.message].filter(Boolean).join(' ');
}

function appendJobLog(job, stream, value) {
  job.streamBuffers = job.streamBuffers || { stdout: '', stderr: '' };
  const combined = `${job.streamBuffers[stream]}${String(value).replace(/\r/g, '')}`;
  const lines = combined.split('\n');
  job.streamBuffers[stream] = lines.pop() || '';
  for (const line of lines) {
    if (!line) continue;
    let event = null;
    if (stream === 'stdout' && line.startsWith('{')) {
      try { event = JSON.parse(line); } catch { event = null; }
    }
    if (event && Number.isFinite(event.percent)) {
      job.progress = Math.max(0, Math.min(100, event.percent));
      job.stage = event.stage || job.stage;
      job.message = event.message || job.message;
      writeJobTextLog(job, 'progress', progressEventText(event));
    } else {
      const entry = { at: new Date().toISOString(), stream, text: line };
      job.logs.push(entry);
      writeJobTextLog(job, stream, line, entry.at);
    }
  }
}

function startCliJob(kind, args, metadata = {}) {
  const id = crypto.randomBytes(8).toString('hex');
  const job = {
    id,
    kind,
    status: 'running',
    progress: kind === 'convert' ? 0 : 10,
    stage: kind === 'convert' ? 'queued' : kind,
    message: 'Démarrage…',
    logs: [],
    startedAt: new Date().toISOString(),
    applicationTextLogPath: DEFAULT_APPLICATION_TEXT_LOG,
    ...metadata
  };
  jobs.set(id, job);
  writeJobTextLog(job, 'start', [kind, ...args].join(' '), job.startedAt);
  const child = spawn(process.execPath, [CLI_PATH, ...args], {
    cwd: PROJECT_ROOT,
    windowsHide: true,
    shell: false,
    stdio: ['ignore', 'pipe', 'pipe']
  });
  job.child = child;
  child.stdout.setEncoding('utf8');
  child.stderr.setEncoding('utf8');
  child.stdout.on('data', (chunk) => appendJobLog(job, 'stdout', chunk));
  child.stderr.on('data', (chunk) => appendJobLog(job, 'stderr', chunk));
  child.on('error', (error) => {
    job.status = 'failed';
    job.message = error.message;
    job.finishedAt = new Date().toISOString();
    job.logs.push({ at: job.finishedAt, stream: 'stderr', text: error.message });
    writeJobTextLog(job, 'stderr', error.message, job.finishedAt);
  });
  child.on('close', (code) => {
    for (const stream of ['stdout', 'stderr']) {
      const trailing = job.streamBuffers && job.streamBuffers[stream];
      if (trailing) {
        const entry = { at: new Date().toISOString(), stream, text: trailing };
        job.logs.push(entry);
        writeJobTextLog(job, stream, trailing, entry.at);
        job.streamBuffers[stream] = '';
      }
    }
    job.exitCode = code;
    job.finishedAt = new Date().toISOString();
    if (job.cancelRequested) {
      job.status = 'cancelled';
      job.message = 'Opération annulée.';
    } else if (code === 0) {
      job.status = 'completed';
      job.progress = 100;
      job.stage = 'complete';
      job.message = kind === 'convert' ? 'Conversion terminée et validée.' : 'Opération terminée.';
    } else {
      job.status = 'failed';
      job.message = 'L’opération a échoué. Consultez le journal.';
    }
    writeJobTextLog(job, 'status', `${job.status}: ${job.message}`, job.finishedAt);
    delete job.child;
  });
  return publicJob(job);
}

function conversionRequest(body) {
  const factions = requireDirectory(body.factions, 'Dossier Factions');
  const sprocket = requireDirectory(body.sprocket, 'Installation Sprocket');
  const goh = requireDirectory(body.goh, 'Installation Gates of Hell');
  const source = requireBlueprint(body.source, factions);
  const scale = Number(body.scale == null ? 20 : body.scale);
  if (!Number.isFinite(scale) || scale < 5 || scale > 100) {
    const error = new Error('L’échelle doit être comprise entre 5 et 100.');
    error.code = 'INVALID_SCALE';
    throw error;
  }
  const modName = slugify(body.modName || path.basename(source, path.extname(source)));
  const localModPath = String(body.localModPath || '').trim();
  const directLocalMod = Boolean(localModPath);
  const output = directLocalMod
    ? requireDirectory(localModPath, 'Mod local existant')
    : path.resolve(DEFAULT_OUTPUT_ROOT, modName);
  if (directLocalMod && !isDirectLocalModPath(goh, output)) {
    const error = new Error('Le mod local doit etre un dossier direct dans Gates of Hell/mods, pas un mod Workshop.');
    error.code = 'INVALID_LOCAL_MOD_TARGET';
    throw error;
  }
  if (!directLocalMod && !isPathInside(DEFAULT_OUTPUT_ROOT, output)) throw new Error('Dossier de sortie non autorisé.');
  fs.mkdirSync(DEFAULT_LOG_ROOT, { recursive: true });
  fs.mkdirSync(DEFAULT_JOB_ROOT, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const log = path.join(DEFAULT_LOG_ROOT, `${modName}-${stamp}.jsonl`);
  const cancelFile = path.join(DEFAULT_JOB_ROOT, `${modName}-${stamp}.cancel`);
  const loadoutFile = body.loadout && typeof body.loadout === 'object'
    ? path.join(DEFAULT_JOB_ROOT, `${modName}-${stamp}.loadout.json`)
    : null;
  if (loadoutFile) fs.writeFileSync(loadoutFile, `${JSON.stringify(body.loadout, null, 2)}\n`, 'utf8');
  const requestedVehicleType = body.vehicleType == null ? '' : String(body.vehicleType).trim();
  const sourceFaction = factionFromBlueprint(source, factions);
  const analyzed = requestedVehicleType ? null : analyzeBlueprint(source);
  const resolvedVehicleType = requestedVehicleType || analyzed.classification.type;
  const manualVehicleFolder = body.vehicleFolder == null ? '' : String(body.vehicleFolder).trim();
  const vehicleFolder = manualVehicleFolder || defaultVehicleFolderForFaction(sourceFaction, resolvedVehicleType);
  const args = [
    'convert', source,
    '--sprocket', sprocket,
    '--goh', goh,
    '--output', output,
    '--scale', String(scale),
    '--log', log,
    '--cancel-file', cancelFile,
    '--progress-json'
  ];
  if (directLocalMod) args.push('--merge-local-mod');
  if (requestedVehicleType) args.push('--vehicle-type', requestedVehicleType);
  if (vehicleFolder) args.push('--vehicle-folder', vehicleFolder);
  if (loadoutFile) args.push('--loadout', loadoutFile);
  return {
    args,
    metadata: {
      output,
      modName: directLocalMod ? path.basename(output) : modName,
      cancelFile,
      loadoutFile,
      goh,
      vehicleType: requestedVehicleType || null,
      vehicleFolder: vehicleFolder || null,
      sourceFaction,
      automaticVehicleFolder: !manualVehicleFolder,
      directLocalMod
    }
  };
}

function parseJsonBody(request) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let bytes = 0;
    request.on('data', (chunk) => {
      bytes += chunk.length;
      if (bytes > MAX_BODY_BYTES) {
        const error = new Error('Requête trop volumineuse.');
        error.code = 'BODY_TOO_LARGE';
        reject(error);
        request.destroy();
        return;
      }
      chunks.push(chunk);
    });
    request.on('end', () => {
      if (!chunks.length) return resolve({});
      try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8'))); }
      catch { reject(Object.assign(new Error('Corps JSON invalide.'), { code: 'INVALID_JSON' })); }
    });
    request.on('error', reject);
  });
}

function sendJson(response, status, data) {
  const body = Buffer.from(JSON.stringify(data));
  response.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': body.length,
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff'
  });
  response.end(body);
}

function sendStatic(response, pathname) {
  const names = { '/': 'index.html', '/app.js': 'app.js', '/styles.css': 'styles.css' };
  const name = names[pathname];
  if (!name) return false;
  const filePath = path.join(STATIC_ROOT, name);
  const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8' };
  const body = fs.readFileSync(filePath);
  response.writeHead(200, {
    'Content-Type': types[path.extname(name)],
    'Content-Length': body.length,
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    'Content-Security-Policy': "default-src 'self'; style-src 'self'; script-src 'self'; connect-src 'self'; img-src 'self' data:"
  });
  response.end(body);
  return true;
}

function cancelRunningJobs() {
  const cancelled = [];
  for (const job of jobs.values()) {
    if (job.status !== 'running') continue;
    if (job.cancelFile) {
      fs.mkdirSync(path.dirname(job.cancelFile), { recursive: true });
      fs.writeFileSync(job.cancelFile, `${new Date().toISOString()}\n`, 'utf8');
    }
    job.cancelRequested = true;
    job.message = 'Arrêt de l’application demandé…';
    cancelled.push(job.id);
  }
  return cancelled;
}

function safeTokenMatch(expected, received) {
  const left = Buffer.from(String(expected || ''), 'utf8');
  const right = Buffer.from(String(received || ''), 'utf8');
  return left.length > 0 && left.length === right.length && crypto.timingSafeEqual(left, right);
}

function createRequestHandler(options = {}) {
  return async (request, response) => {
    const url = new URL(request.url, 'http://127.0.0.1');
    try {
      if (request.method === 'POST' && url.pathname === '/api/shutdown') {
        if (!safeTokenMatch(options.shutdownToken, request.headers['x-s2g-shutdown-token'])) {
          return sendJson(response, 403, { error: 'Arrêt non autorisé.' });
        }
        const cancelledJobs = cancelRunningJobs();
        sendJson(response, 200, { stopping: true, cancelledJobs });
        setImmediate(() => options.shutdown && options.shutdown());
        return;
      }
      if (request.method === 'GET' && sendStatic(response, url.pathname)) return;
      if (request.method === 'GET' && url.pathname === '/api/paths') {
        return sendJson(response, 200, discoverGamePaths());
      }
      if (request.method === 'GET' && url.pathname === '/api/vehicles') {
        return sendJson(response, 200, { vehicles: listBlueprints(url.searchParams.get('factions')) });
      }
      if (request.method === 'GET' && url.pathname === '/api/preview') {
        const output = requireDirectory(url.searchParams.get('output'), 'Mod converti');
        const gohParameter = url.searchParams.get('goh');
        const localGoh = gohParameter ? requireDirectory(gohParameter, 'Installation Gates of Hell') : null;
        const allowedLocalMod = localGoh && isDirectLocalModPath(localGoh, output);
        if (!isPathInside(DEFAULT_OUTPUT_ROOT, output) && !allowedLocalMod) {
          throw Object.assign(new Error('La preview doit provenir du dossier de staging géré.'), { code: 'UNMANAGED_MOD' });
        }
        return sendJson(response, 200, buildPreviewScene(output));
      }
      if (request.method === 'POST' && url.pathname === '/api/loadout/analyze') {
        const body = await parseJsonBody(request);
        const factions = requireDirectory(body.factions, 'Dossier Factions');
        const sprocket = requireDirectory(body.sprocket, 'Installation Sprocket');
        const goh = requireDirectory(body.goh, 'Installation Gates of Hell');
        const source = requireBlueprint(body.source, factions);
        const analysis = buildLoadoutAnalysis(source, {
          sprocketInstall: sprocket,
          gohInstall: goh,
          vehicleType: body.vehicleType || null
        });
        const sourceFaction = factionFromBlueprint(source, factions);
        analysis.vehicle.faction = sourceFaction;
        analysis.destination = {
          faction: sourceFaction,
          vehicleFolder: defaultVehicleFolderForFaction(sourceFaction, analysis.vehicle.classification)
        };
        return sendJson(response, 200, analysis);
      }
      if (request.method === 'GET' && /^\/api\/jobs\/[a-f0-9]+$/.test(url.pathname)) {
        const id = url.pathname.split('/').pop();
        const job = jobs.get(id);
        return job ? sendJson(response, 200, publicJob(job)) : sendJson(response, 404, { error: 'Tâche inconnue.' });
      }
      if (request.method === 'POST' && url.pathname === '/api/jobs/convert') {
        const body = await parseJsonBody(request);
        const conversion = conversionRequest(body);
        return sendJson(response, 202, startCliJob('convert', conversion.args, conversion.metadata));
      }
      if (request.method === 'POST' && /^\/api\/jobs\/[a-f0-9]+\/cancel$/.test(url.pathname)) {
        const id = url.pathname.split('/')[3];
        const job = jobs.get(id);
        if (!job) return sendJson(response, 404, { error: 'Tâche inconnue.' });
        if (job.status === 'running' && job.cancelFile) {
          fs.mkdirSync(path.dirname(job.cancelFile), { recursive: true });
          fs.writeFileSync(job.cancelFile, `${new Date().toISOString()}\n`, 'utf8');
          job.cancelRequested = true;
          job.message = 'Annulation demandée…';
        }
        return sendJson(response, 200, publicJob(job));
      }
      if (request.method === 'POST' && url.pathname === '/api/jobs/install') {
        const body = await parseJsonBody(request);
        const output = requireDirectory(body.output, 'Mod converti');
        if (!isPathInside(DEFAULT_OUTPUT_ROOT, output)) throw Object.assign(new Error('Le mod doit provenir du dossier de staging géré.'), { code: 'UNMANAGED_MOD' });
        const goh = requireDirectory(body.goh, 'Installation Gates of Hell');
        return sendJson(response, 202, startCliJob('install', ['install-mod', output, '--goh', goh], {
          output, modName: path.basename(output), goh
        }));
      }
      if (request.method === 'POST' && (url.pathname === '/api/jobs/uninstall' || url.pathname === '/api/jobs/restore')) {
        const body = await parseJsonBody(request);
        const goh = requireDirectory(body.goh, 'Installation Gates of Hell');
        const modName = slugify(body.modName);
        const command = url.pathname.endsWith('uninstall') ? 'uninstall-mod' : 'restore-mod';
        return sendJson(response, 202, startCliJob(command, [command, modName, '--goh', goh], { modName, goh }));
      }
      if (request.method === 'POST' && url.pathname === '/api/jobs/clear-cache') {
        return sendJson(response, 202, startCliJob('clear-cache', ['clear-cache']));
      }
      sendJson(response, 404, { error: 'Route inconnue.' });
    } catch (error) {
      sendJson(response, error.code === 'BODY_TOO_LARGE' ? 413 : 400, {
        error: error.message,
        code: error.code || 'REQUEST_FAILED'
      });
    }
  };
}

function createGuiServer(options = {}) {
  let server;
  let shuttingDown = false;
  const shutdown = () => {
    if (shuttingDown) return;
    shuttingDown = true;
    cancelRunningJobs();
    server.close();
    if (!options.exitOnShutdown) return;

    const deadline = Date.now() + 5000;
    const finish = () => {
      const running = [...jobs.values()].filter((job) => job.status === 'running' && job.child);
      if (running.length && Date.now() < deadline) {
        const retry = setTimeout(finish, 100);
        if (typeof retry.unref === 'function') retry.unref();
        return;
      }
      for (const job of running) job.child.kill();
      process.exit(0);
    };
    finish();
  };
  server = http.createServer(createRequestHandler({ ...options, shutdown }));
  return server;
}

function startGuiServer(options = {}) {
  const host = options.host || '127.0.0.1';
  const port = Number(options.port == null ? 4317 : options.port);
  const server = createGuiServer(options);
  server.listen(port, host, () => {
    const address = server.address();
    process.stdout.write(`Sprocket → GoH : http://${host}:${address.port}\n`);
  });
  return server;
}

if (require.main === module) {
  const portIndex = process.argv.indexOf('--port');
  const tokenIndex = process.argv.indexOf('--shutdown-token');
  const requestedPort = portIndex >= 0 ? Number(process.argv[portIndex + 1]) : 4317;
  const shutdownToken = tokenIndex >= 0 ? process.argv[tokenIndex + 1] : null;
  startGuiServer({ port: requestedPort, shutdownToken, exitOnShutdown: true });
}

module.exports = {
  PROJECT_ROOT,
  DEFAULT_OUTPUT_ROOT,
  DEFAULT_APPLICATION_TEXT_LOG,
  slugify,
  factionFromBlueprint,
  defaultVehicleFolderForFaction,
  isPathInside,
  listBlueprints,
  conversionRequest,
  appendJobLog,
  writeJobTextLog,
  safeTokenMatch,
  cancelRunningJobs,
  createGuiServer,
  startGuiServer
};
