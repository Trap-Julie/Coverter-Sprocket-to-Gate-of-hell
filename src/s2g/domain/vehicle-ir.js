'use strict';

const IR_SCHEMA_VERSION = '0.3.0';

function createVehicleIR(source) {
  return {
    schemaVersion: IR_SCHEMA_VERSION,
    source,
    identity: {
      name: 'Unnamed vehicle',
      description: '',
      creationDate: null
    },
    physical: {
      massKg: null,
      dimensionsM: {
        length: null,
        width: null,
        height: null,
        groundClearance: null
      },
      meshBoundsM: null
    },
    scene: {
      coordinateSystem: {
        unit: 'meter',
        axes: ['width', 'height', 'length']
      },
      nodes: []
    },
    structures: [],
    weapons: [],
    ammunition: {
      racks: [],
      totalRackCount: 0
    },
    appearance: {
      paintJobs: [],
      decals: []
    },
    crew: {
      seats: [],
      occupiedSeatCount: 0,
      roleCounts: {},
      roleInference: null
    },
    mobility: {
      engine: null,
      transmission: null,
      fuelTanks: [],
      tracks: [],
      trackBelts: [],
      suspension: null,
      runningGear: {
        trackSides: [],
        sprockets: [],
        idlers: [],
        rollers: [],
        roadwheels: []
      }
    },
    economy: {
      sprocketCost: null,
      productionComplexity: null
    },
    classification: {
      type: 'experimental',
      confidence: 0,
      reasons: []
    },
    statistics: {
      blueprintCount: 0,
      objectCount: 0,
      meshCount: 0
    },
    provenance: {},
    confidence: {
      overall: 0,
      geometry: 0,
      gameplay: 0
    },
    diagnostics: []
  };
}

module.exports = { IR_SCHEMA_VERSION, createVehicleIR };
