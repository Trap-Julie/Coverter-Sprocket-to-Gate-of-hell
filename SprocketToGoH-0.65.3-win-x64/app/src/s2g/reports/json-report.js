'use strict';

function serializeVehicleIR(ir) {
  return `${JSON.stringify(ir, null, 2)}\n`;
}

module.exports = { serializeVehicleIR };

