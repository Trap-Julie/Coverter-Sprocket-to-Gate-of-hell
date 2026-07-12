'use strict';

const fs = require('fs');
const path = require('path');
const { PakArchive } = require('./pak-reader');
const { entitySlug } = require('./proxy-generator');

function clampNumber(value, minimum, maximum, label) {
  const number = Number(value);
  if (!Number.isFinite(number) || number < minimum || number > maximum) {
    const error = new Error(`${label} must be between ${minimum} and ${maximum}.`);
    error.code = 'S2G_CUSTOM_SHELL_VALUE_INVALID';
    throw error;
  }
  return number;
}

function validateCustomShell(source, availableTypes, weaponIndex) {
  if (!source || source.enabled !== true) return null;
  const type = String(source.type || '').toLowerCase();
  if (!/^[a-z0-9_]+$/.test(type) || !availableTypes.includes(type)) {
    const error = new Error(`Custom shell type ${type || '<empty>'} is unavailable for cannon ${weaponIndex + 1}.`);
    error.code = 'S2G_CUSTOM_SHELL_TYPE_INVALID';
    throw error;
  }
  const penetrationMm = (source.penetrationMm || []).map((value, index) =>
    clampNumber(value, 0, 2000, `Penetration point ${index + 1}`)
  );
  if (penetrationMm.length !== 5) {
    const error = new Error('Custom AP penetration requires five distance values.');
    error.code = 'S2G_CUSTOM_SHELL_PENETRATION_INVALID';
    throw error;
  }
  for (let index = 1; index < penetrationMm.length; index += 1) {
    if (penetrationMm[index] > penetrationMm[index - 1]) {
      const error = new Error('Custom shell penetration must not increase with distance.');
      error.code = 'S2G_CUSTOM_SHELL_PENETRATION_INVALID';
      throw error;
    }
  }
  const massKg = clampNumber(source.massKg, 0.01, 200, 'Shell mass');
  const fillerKg = clampNumber(source.fillerKg == null ? 0 : source.fillerKg, 0, 50, 'Explosive filler');
  if (fillerKg > massKg) {
    const error = new Error('Explosive filler cannot exceed total shell mass.');
    error.code = 'S2G_CUSTOM_SHELL_VALUE_INVALID';
    throw error;
  }
  return {
    enabled: true,
    type,
    velocityMps: clampNumber(source.velocityMps, 50, 2000, 'Muzzle velocity'),
    massKg,
    fillerKg,
    penetrationMm
  };
}

function asCustomShellList(custom) {
  return (Array.isArray(custom) ? custom : [custom]).filter((entry) => entry && entry.enabled === true);
}

function patchGunDefinition(raw, filling, custom) {
  const customs = asCustomShellList(custom);
  if (!customs.length) return String(raw).endsWith('\n') ? String(raw) : `${raw}\n`;
  const lines = String(raw).split(/\r?\n/);
  let fillingPatched = false;
  let velocityPatched = false;
  const penetrationPatched = new Set();
  for (let index = 0; index < lines.length; index += 1) {
    if (/\{filling\s+"[^"]+"\}/.test(lines[index])) {
      lines[index] = lines[index].replace(/\{filling\s+"[^"]+"\}/, `{filling "${filling}"}`);
      fillingPatched = true;
    }
    if (/\("velocity m\/s"/.test(lines[index])) {
      for (const customShell of customs) {
        const typeExpression = new RegExp(`\\b${customShell.type}\\([^)]*\\)`);
        lines[index] = typeExpression.test(lines[index])
          ? lines[index].replace(typeExpression, `${customShell.type}(${customShell.velocityMps})`)
          : lines[index].replace(/\)\s*$/, ` ${customShell.type}(${customShell.velocityMps}))`);
      }
      velocityPatched = true;
    }
    if (/\("penetration_/.test(lines[index])) {
      for (const customShell of customs) {
        if (!new RegExp(`\\bshell\\(${customShell.type}\\)`).test(lines[index])) continue;
        for (const [name, value] of ['a', 'b', 'c', 'd', 'e'].map((name, point) => [name, customShell.penetrationMm[point]])) {
          const valueExpression = new RegExp(`\\b${name}\\([^)]*\\)`);
          lines[index] = valueExpression.test(lines[index])
            ? lines[index].replace(valueExpression, `${name}(${value})`)
            : lines[index].replace(/\)\s*$/, ` ${name}(${value}))`);
        }
        penetrationPatched.add(customShell.type);
      }
    }
    if (/\("armor health custom"/.test(lines[index])) {
      for (const customShell of customs) {
        if (!new RegExp(`\\bshell\\(${customShell.type}\\)`).test(lines[index])) continue;
        lines[index] = lines[index].replace(/\bvelocity\([^)]*\)/, `velocity(${customShell.velocityMps})`);
        lines[index] = lines[index].replace(/\bfiller\([^)]*\)/, `filler(${customShell.fillerKg})`);
      }
    }
  }
  if (!fillingPatched || !velocityPatched) {
    const error = new Error('Matched GoH gun cannot be patched safely for custom ammunition.');
    error.code = 'S2G_CUSTOM_GUN_TEMPLATE_UNSUPPORTED';
    throw error;
  }
  const closeIndex = lines.map((line) => line.trim()).lastIndexOf('}');
  let insertionIndex = closeIndex < 0 ? lines.length : closeIndex;
  for (const customShell of customs) {
    if (penetrationPatched.has(customShell.type) || !customShell.penetrationMm.some((value) => value > 0)) continue;
    const insertion = `\t("penetration_medium" shell(${customShell.type}) range(170) a(${customShell.penetrationMm[0]}) b(${customShell.penetrationMm[1]}) c(${customShell.penetrationMm[2]}) d(${customShell.penetrationMm[3]}) e(${customShell.penetrationMm[4]}))`;
    lines.splice(insertionIndex, 0, insertion);
    insertionIndex += 1;
  }
  return `${lines.join('\n')}\n`;
}

function patchShellDefinition(raw, custom) {
  let result = String(raw);
  if (/\{mass\s+[^}]+\}/.test(result)) {
    result = result.replace(/\{mass\s+[^}]+\}/, `{mass ${custom.massKg}}`);
  } else {
    result = result.replace(/\n\}/, `\n\t{mass ${custom.massKg}}\n}`);
  }
  if (/\bfiller\([^)]*\)/.test(result)) {
    result = result.replace(/\bfiller\([^)]*\)/g, `filler(${custom.fillerKg})`);
  }
  return result.endsWith('\n') ? result : `${result}\n`;
}

function sourceShellEntry(archive, filling, type) {
  return archive.list(`set/stuff/shell/${filling}`)
    .filter((entry) => !entry.isDirectory && entry.name.endsWith(`.${type}.ammo`))
    .sort((left, right) => left.name.length - right.name.length || left.name.localeCompare(right.name))[0] || null;
}

function selectedAmmunitionTypes(cannonOverride) {
  return [...new Set((cannonOverride.ammunition || [])
    .filter((entry) => Number(entry.rounds) > 0)
    .map((entry) => String(entry.type || '').toLowerCase()))];
}

function enabledCustomShellOverrides(cannonOverride, availableTypes, weaponIndex) {
  if (!cannonOverride) return [];
  const raw = Array.isArray(cannonOverride.customShells)
    ? cannonOverride.customShells
    : [cannonOverride.customShell].filter(Boolean);
  const byType = new Map();
  for (const entry of raw) {
    const validated = validateCustomShell(entry, availableTypes, weaponIndex);
    if (!validated) continue;
    byType.set(validated.type, validated);
  }
  return [...byType.values()];
}

function sharesSourceAmmunition(ir, sourceIndex, candidateIndex) {
  const sourceWeapon = ir.weapons[sourceIndex] || {};
  const candidateWeapon = ir.weapons[candidateIndex] || {};
  const sourceShellId = sourceWeapon.shell && sourceWeapon.shell.blueprintId;
  const candidateShellId = candidateWeapon.shell && candidateWeapon.shell.blueprintId;
  const exactSharedShell = sourceShellId !== null && sourceShellId !== undefined &&
    Number(candidateShellId) === Number(sourceShellId);
  const candidateHasOwnRacks = (ir.ammunition && ir.ammunition.racks || []).some((rack) =>
    Number(rack.shellBlueprintId) === Number(candidateShellId)
  );
  const caliberSharedFallback = !candidateHasOwnRacks &&
    Number(candidateWeapon.caliberMm) === Number(sourceWeapon.caliberMm);
  return exactSharedShell || caliberSharedFallback;
}

function generateCustomAmmunition(ir, modRoot, guns, overrides, gohInstall) {
  const cannonOverrides = new Map((overrides && overrides.cannons || [])
    .map((entry) => [Number(entry.weaponIndex), entry]));
  const enabled = guns.some((gun, index) => {
    const override = cannonOverrides.get(index);
    return Boolean(override && (
      override.customShell && override.customShell.enabled === true ||
      (override.customShells || []).some((entry) => entry && entry.enabled === true)
    ));
  });
  if (!enabled) return { guns, manifest: { enabled: false, cannons: [] } };
  const archivePath = path.join(path.resolve(gohInstall), 'resource', 'gamelogic.pak');
  const archive = new PakArchive(archivePath);
  const gunDirectory = path.join(path.resolve(modRoot), 'resource', 'set', 'stuff', 'gun');
  const shellDirectory = path.join(path.resolve(modRoot), 'resource', 'set', 'stuff', 'shell');
  fs.mkdirSync(gunDirectory, { recursive: true });
  fs.mkdirSync(shellDirectory, { recursive: true });
  const manifest = { schemaVersion: '1.0.0', enabled: true, cannons: [] };
  try {
    const resolvedGuns = guns.map((gun, index) => {
      const cannonOverride = cannonOverrides.get(index);
      const availableTypes = (gun.matchedGun.ammunitionTypes || []).map((type) => String(type).toLowerCase());
      const customShells = enabledCustomShellOverrides(cannonOverride, availableTypes, index);
      if (!customShells.length) return gun;
      const customByType = new Map(customShells.map((custom) => [custom.type, custom]));
      const selectedTypes = selectedAmmunitionTypes(cannonOverride);
      const unusedCustom = customShells.find((custom) => !selectedTypes.includes(custom.type));
      if (unusedCustom) {
        const error = new Error(`Custom shell ${unusedCustom.type} has no rounds in cannon ${index + 1} inventory.`);
        error.code = 'S2G_CUSTOM_SHELL_UNUSED';
        throw error;
      }
      const baseGunEntry = `set/stuff/gun/${gun.matchedGunId}`;
      if (!archive.has(baseGunEntry)) throw new Error(`Matched GoH gun source is missing: ${baseGunEntry}`);
      const prefix = `${entitySlug(ir.identity.name)}_gun_${index + 1}`;
      const gunId = `${prefix}_custom`;
      const gunRaw = patchGunDefinition(archive.readText(baseGunEntry), prefix, customShells);
      fs.writeFileSync(path.join(gunDirectory, gunId), gunRaw, 'utf8');
      const shells = [];
      for (const type of selectedTypes) {
        const entry = sourceShellEntry(archive, gun.matchedGun.filling, type);
        if (!entry) {
          const error = new Error(`No installed GoH shell template for ${gun.matchedGun.filling} ${type}.`);
          error.code = 'S2G_CUSTOM_SHELL_TEMPLATE_MISSING';
          throw error;
        }
        const outputName = `${prefix}.${type}.ammo`;
        const sourceRaw = archive.readText(entry.name);
        const outputRaw = customByType.has(type) ? patchShellDefinition(sourceRaw, customByType.get(type)) : sourceRaw;
        fs.writeFileSync(path.join(shellDirectory, outputName), outputRaw, 'utf8');
        shells.push({ type, source: entry.name, output: `set/stuff/shell/${outputName}`, customized: customByType.has(type) });
      }
      manifest.cannons.push({
        weaponIndex: index,
        sourceGunId: gun.matchedGunId,
        gunId,
        filling: prefix,
        custom: customShells[0],
        customShells,
        shells
      });
      return {
        ...gun,
        matchedGunId: gunId,
        matchedGun: {
          ...gun.matchedGun,
          id: gunId,
          filling: prefix,
          ammunitionTypes: selectedTypes,
          shellIds: selectedTypes.map((type) => `${prefix}.${type}`)
        },
        customAmmunition: { enabled: true, shells: customShells }
      };
    });
    for (const generated of manifest.cannons) {
      generated.sharedWeaponIndexes = [];
      for (let index = 0; index < resolvedGuns.length; index += 1) {
        if (index === generated.weaponIndex) continue;
        const ownOverride = cannonOverrides.get(index);
        if (ownOverride && (
          ownOverride.customShell && ownOverride.customShell.enabled === true ||
          (ownOverride.customShells || []).some((entry) => entry && entry.enabled === true)
        )) continue;
        if (!sharesSourceAmmunition(ir, generated.weaponIndex, index)) continue;
        if (guns[index].matchedGunId !== generated.sourceGunId) continue;
        resolvedGuns[index] = {
          ...resolvedGuns[generated.weaponIndex],
          customAmmunition: { ...resolvedGuns[generated.weaponIndex].customAmmunition, sharedFromWeaponIndex: generated.weaponIndex }
        };
        generated.sharedWeaponIndexes.push(index);
      }
    }
    const manifestPath = path.join(path.resolve(modRoot), 's2g-custom-ammunition.json');
    fs.writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');
    return { guns: resolvedGuns, manifest, manifestPath };
  } finally {
    archive.close();
  }
}

module.exports = {
  validateCustomShell,
  patchGunDefinition,
  patchShellDefinition,
  sourceShellEntry,
  selectedAmmunitionTypes,
  sharesSourceAmmunition,
  generateCustomAmmunition
};
