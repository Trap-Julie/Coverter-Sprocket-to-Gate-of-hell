'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');

function parseSteamLibraryFolders(source) {
  const libraries = [];
  const expression = /"path"\s+"([^"]+)"/gi;
  let match;
  while ((match = expression.exec(String(source || '')))) {
    libraries.push(match[1].replace(/\\\\/g, '\\'));
  }
  return [...new Set(libraries.map((entry) => path.resolve(entry)))];
}

function existingDirectories(candidates) {
  return [...new Set(candidates.filter(Boolean).map((entry) => path.resolve(entry)))]
    .filter((entry) => {
      try { return fs.statSync(entry).isDirectory(); } catch { return false; }
    });
}

function defaultSteamRoots() {
  const roots = [
    process.env['ProgramFiles(x86)'] && path.join(process.env['ProgramFiles(x86)'], 'Steam'),
    process.env.ProgramFiles && path.join(process.env.ProgramFiles, 'Steam'),
    'C:\\Program Files (x86)\\Steam',
    'C:\\Program Files\\Steam'
  ];
  if (process.platform === 'win32') {
    for (let code = 'C'.charCodeAt(0); code <= 'Z'.charCodeAt(0); code += 1) {
      const drive = `${String.fromCharCode(code)}:\\`;
      roots.push(path.join(drive, 'SteamLibrary'), path.join(drive, 'Steam'));
    }
  }
  return existingDirectories(roots);
}

function discoverSteamLibraries(steamRoots = defaultSteamRoots()) {
  const libraries = [...steamRoots];
  for (const root of steamRoots) {
    const vdf = path.join(root, 'steamapps', 'libraryfolders.vdf');
    if (!fs.existsSync(vdf)) continue;
    try { libraries.push(...parseSteamLibraryFolders(fs.readFileSync(vdf, 'utf8'))); } catch { /* diagnostic below */ }
  }
  return existingDirectories(libraries);
}

function firstExisting(candidates) {
  return existingDirectories(candidates)[0] || null;
}

function discoverGamePaths(options = {}) {
  const steamRoots = existingDirectories(options.steamRoots || defaultSteamRoots());
  const libraries = discoverSteamLibraries(steamRoots);
  const commonDirectories = libraries.map((library) => path.join(library, 'steamapps', 'common'));
  const home = path.resolve(options.home || os.homedir());
  const sprocket = firstExisting(commonDirectories.map((directory) => path.join(directory, 'Sprocket')));
  const goh = firstExisting(commonDirectories.map((directory) => path.join(directory, 'Call to Arms - Gates of Hell')));
  const documentRoots = [
    path.join(home, 'Documents', 'My Games', 'Sprocket', 'Factions'),
    path.join(home, 'OneDrive', 'Documents', 'My Games', 'Sprocket', 'Factions')
  ];
  if (process.platform === 'win32' && !options.home) {
    for (let code = 'C'.charCodeAt(0); code <= 'Z'.charCodeAt(0); code += 1) {
      documentRoots.push(path.join(`${String.fromCharCode(code)}:\\`, 'Documents', 'My Games', 'Sprocket', 'Factions'));
    }
  }
  const factions = firstExisting(documentRoots);
  const result = {
    detectedAt: new Date().toISOString(),
    steamRoots,
    steamLibraries: libraries,
    sprocket,
    goh,
    factions,
    complete: Boolean(sprocket && goh && factions)
  };
  result.missing = ['sprocket', 'goh', 'factions'].filter((key) => !result[key]);
  return result;
}

module.exports = {
  parseSteamLibraryFolders,
  defaultSteamRoots,
  discoverSteamLibraries,
  discoverGamePaths
};
