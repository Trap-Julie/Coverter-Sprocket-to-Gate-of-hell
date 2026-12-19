'use strict';

const { BlueprintLoadError, loadBlueprint } = require('./loader');
const { convertV2 } = require('./adapters/v2');

class UnsupportedBlueprintVersionError extends Error {
  constructor(version) {
    super(`Unsupported Sprocket blueprint format: ${version || '<missing>'}`);
    this.name = 'UnsupportedBlueprintVersionError';
    this.code = 'SPROCKET_FORMAT_UNSUPPORTED';
    this.version = version || null;
  }
}

function analyzeBlueprint(filePath) {
  const { absolutePath, document } = loadBlueprint(filePath);
  if (typeof document.v === 'string' && document.v.startsWith('2.')) {
    return convertV2(document, absolutePath);
  }
  throw new UnsupportedBlueprintVersionError(document.v);
}

module.exports = {
  BlueprintLoadError,
  UnsupportedBlueprintVersionError,
  analyzeBlueprint
};

