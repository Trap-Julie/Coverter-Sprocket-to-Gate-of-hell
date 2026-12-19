'use strict';

const fs = require('fs');
const path = require('path');

function cancellationError(stage) {
  const error = new Error(`Conversion cancelled before stage: ${stage}.`);
  error.code = 'S2G_CONVERSION_CANCELLED';
  error.stage = stage;
  return error;
}

function createOperationReporter(options = {}) {
  const startedAt = Date.now();
  const events = [];
  const logPath = options.logPath ? path.resolve(options.logPath) : null;
  if (logPath) fs.mkdirSync(path.dirname(logPath), { recursive: true });

  const emit = (stage, status, percent, message, details = null) => {
    const event = {
      type: 's2g-progress',
      timestamp: new Date().toISOString(),
      elapsedMs: Date.now() - startedAt,
      stage,
      status,
      percent: Math.max(0, Math.min(100, Math.round(Number(percent) || 0))),
      message,
      ...(details ? { details } : {})
    };
    events.push(event);
    if (logPath) fs.appendFileSync(logPath, `${JSON.stringify(event)}\n`, 'utf8');
    if (typeof options.onProgress === 'function') options.onProgress(event);
    return event;
  };

  const cancelled = () => Boolean(
    options.signal && options.signal.aborted ||
    typeof options.cancelCheck === 'function' && options.cancelCheck() ||
    options.cancelFile && fs.existsSync(path.resolve(options.cancelFile))
  );

  const checkpoint = (stage, percent, message) => {
    if (cancelled()) {
      emit(stage, 'cancelled', percent, `Annulation avant ${stage}`);
      throw cancellationError(stage);
    }
    return emit(stage, 'running', percent, message);
  };

  return { emit, checkpoint, cancelled, events, logPath, startedAt };
}

module.exports = { cancellationError, createOperationReporter };
