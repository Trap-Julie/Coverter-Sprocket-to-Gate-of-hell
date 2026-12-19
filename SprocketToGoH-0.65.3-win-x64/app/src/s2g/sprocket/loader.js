'use strict';

const fs = require('fs');
const path = require('path');

class BlueprintLoadError extends Error {
  constructor(message, code, cause = null) {
    super(message);
    this.name = 'BlueprintLoadError';
    this.code = code;
    this.cause = cause;
  }
}

function loadBlueprint(filePath) {
  const absolutePath = path.resolve(filePath);
  let raw;
  try {
    raw = fs.readFileSync(absolutePath, 'utf8');
  } catch (cause) {
    throw new BlueprintLoadError(
      `Unable to read blueprint: ${absolutePath}`,
      'SPROCKET_FILE_READ_FAILED',
      cause
    );
  }

  let document;
  try {
    document = JSON.parse(raw.replace(/^\uFEFF/, ''));
  } catch (cause) {
    throw new BlueprintLoadError(
      `Blueprint is not valid JSON: ${absolutePath}`,
      'SPROCKET_JSON_INVALID',
      cause
    );
  }

  if (!document || typeof document !== 'object' || Array.isArray(document)) {
    throw new BlueprintLoadError(
      'Blueprint root must be a JSON object.',
      'SPROCKET_ROOT_INVALID'
    );
  }

  return { absolutePath, document };
}

module.exports = { BlueprintLoadError, loadBlueprint };

