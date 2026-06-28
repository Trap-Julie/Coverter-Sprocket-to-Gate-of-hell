'use strict';

const SEVERITIES = Object.freeze({
  INFO: 'info',
  WARNING: 'warning',
  ERROR: 'error'
});

function diagnostic(severity, code, message, path = null, details = null) {
  if (!Object.values(SEVERITIES).includes(severity)) {
    throw new Error(`Unknown diagnostic severity: ${severity}`);
  }

  const result = { severity, code, message };
  if (path) result.path = path;
  if (details !== null && details !== undefined) result.details = details;
  return result;
}

function error(code, message, path = null, details = null) {
  return diagnostic(SEVERITIES.ERROR, code, message, path, details);
}

function warning(code, message, path = null, details = null) {
  return diagnostic(SEVERITIES.WARNING, code, message, path, details);
}

function info(code, message, path = null, details = null) {
  return diagnostic(SEVERITIES.INFO, code, message, path, details);
}

function summarizeDiagnostics(items) {
  const summary = { error: 0, warning: 0, info: 0 };
  for (const item of items) {
    if (Object.prototype.hasOwnProperty.call(summary, item.severity)) {
      summary[item.severity] += 1;
    }
  }
  return summary;
}

module.exports = {
  SEVERITIES,
  diagnostic,
  error,
  warning,
  info,
  summarizeDiagnostics
};

