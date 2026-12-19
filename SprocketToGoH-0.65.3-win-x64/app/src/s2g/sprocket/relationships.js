'use strict';

function asInteger(value) {
  const parsed = Number(value);
  return Number.isInteger(parsed) ? parsed : null;
}

class BlueprintGraph {
  constructor(document) {
    this.document = document;
    this.blueprintsById = new Map();
    this.objectsByVuid = new Map();
    this.childrenByParent = new Map();
    this.meshesByVuid = new Map();

    for (const entry of document.blueprints || []) {
      const id = asInteger(entry && entry.id);
      if (id !== null && !this.blueprintsById.has(id)) {
        this.blueprintsById.set(id, entry);
      }
    }

    for (const object of document.objects || []) {
      const vuid = asInteger(object && object.vuid);
      const parent = asInteger(object && object.pvuid);
      if (vuid === null) continue;
      if (!this.objectsByVuid.has(vuid)) this.objectsByVuid.set(vuid, object);
      if (parent !== null) {
        if (!this.childrenByParent.has(parent)) this.childrenByParent.set(parent, []);
        this.childrenByParent.get(parent).push(object);
      }
    }

    for (const mesh of document.meshes || []) {
      const vuid = asInteger(mesh && mesh.vuid);
      if (vuid !== null && !this.meshesByVuid.has(vuid)) {
        this.meshesByVuid.set(vuid, mesh);
      }
    }
  }

  getBlueprint(id) {
    return this.blueprintsById.get(asInteger(id)) || null;
  }

  getObject(vuid) {
    return this.objectsByVuid.get(asInteger(vuid)) || null;
  }

  getMesh(vuid) {
    return this.meshesByVuid.get(asInteger(vuid)) || null;
  }

  children(vuid) {
    return this.childrenByParent.get(asInteger(vuid)) || [];
  }

  ancestors(vuid, includeSelf = false) {
    const result = [];
    const visited = new Set();
    let current = includeSelf ? this.getObject(vuid) : null;

    if (!current) {
      const object = this.getObject(vuid);
      current = object ? this.getObject(object.pvuid) : null;
    }

    while (current) {
      const currentId = asInteger(current.vuid);
      if (currentId === null || visited.has(currentId)) break;
      visited.add(currentId);
      result.push(current);
      current = this.getObject(current.pvuid);
    }
    return result;
  }

  descendants(vuid) {
    const result = [];
    const queue = [...this.children(vuid)];
    const visited = new Set();
    while (queue.length > 0) {
      const object = queue.shift();
      const id = asInteger(object.vuid);
      if (id === null || visited.has(id)) continue;
      visited.add(id);
      result.push(object);
      queue.push(...this.children(id));
    }
    return result;
  }

  hasKeyInAncestry(vuid, key) {
    return this.ancestors(vuid, true).some((object) =>
      Object.prototype.hasOwnProperty.call(object, key)
    );
  }

  nearestRelatedObject(vuid, predicate) {
    const sourcePath = this.ancestors(vuid, true);
    const sourceDistances = new Map(sourcePath.map((object, index) => [object.vuid, index]));
    let best = null;
    let bestDistance = Number.POSITIVE_INFINITY;

    for (const candidate of this.objectsByVuid.values()) {
      if (!predicate(candidate)) continue;
      const candidatePath = this.ancestors(candidate.vuid, true);
      for (let index = 0; index < candidatePath.length; index += 1) {
        const common = candidatePath[index];
        if (!sourceDistances.has(common.vuid)) continue;
        const distance = index + sourceDistances.get(common.vuid);
        if (distance < bestDistance) {
          best = candidate;
          bestDistance = distance;
        }
        break;
      }
    }
    return best;
  }
}

module.exports = { BlueprintGraph, asInteger };
