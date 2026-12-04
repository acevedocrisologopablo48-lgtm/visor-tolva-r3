const CAD = Object.freeze({
  upperStrokeM: 0.470,
  lowerStrokeM: 0.940,
  nominalClearOpeningM: 0.900,
  sillOverlapM: 0.025,
  rockDiameterM: 0.254,
});

const EMPTY = Object.freeze({
  start: 0.75,
  open: 11.45,
  closeStart: 14.45,
  closeEnd: 25.35,
  end: 26.0,
  ramp: 0.65,
});

// Only these two endpoint readings were exported from the native empty study.
export const nativeEmptyObservations = Object.freeze([
  Object.freeze({time:13.5,upperMm:470,lowerMm:940,observation:"apertura completa"}),
  Object.freeze({time:26,upperMm:0,lowerMm:0,observation:"cierre completo"})
]);

// Measured centers from "Trayectorias con carbon.csv". CAD axes: X transverse,
// +Y up and +Z in the direction of the discharge and receiver.
export const nativeStoneMeasurements = Object.freeze([
  Object.freeze({time:0.000000,positions:Object.freeze([Object.freeze([-0.750000,1.020500,-0.420000]),Object.freeze([0.000000,1.206500,-0.660000]),Object.freeze([0.750000,1.338250,-0.830000]),Object.freeze([-0.330000,1.570750,-1.130000]),Object.freeze([0.340000,1.756750,-1.370000])])}),
  Object.freeze({time:0.875000,positions:Object.freeze([Object.freeze([-0.791653,0.527774,0.796998]),Object.freeze([-0.056303,0.531748,0.912435]),Object.freeze([0.655586,0.517755,1.032147]),Object.freeze([-0.450230,0.544335,0.979981]),Object.freeze([0.202086,0.549505,0.985579])])}),
  Object.freeze({time:1.166667,positions:Object.freeze([Object.freeze([-0.820526,0.236452,1.309417]),Object.freeze([-0.105931,0.147389,1.606783]),Object.freeze([0.599237,0.153065,2.082039]),Object.freeze([-0.606021,0.157108,1.929799]),Object.freeze([0.077816,0.139938,2.182616])])}),
  Object.freeze({time:1.416667,positions:Object.freeze([Object.freeze([-0.869176,0.156524,1.720506]),Object.freeze([-0.152194,0.140095,1.881142]),Object.freeze([0.601693,0.147110,2.378980]),Object.freeze([-0.655154,0.163840,2.198349]),Object.freeze([0.063193,0.198328,2.455359])])}),
  Object.freeze({time:2.791667,positions:Object.freeze([Object.freeze([-1.286715,0.128602,2.292053]),Object.freeze([-0.516043,0.136934,2.260551]),Object.freeze([0.592842,0.127548,1.756609]),Object.freeze([-0.995005,0.127547,2.158848]),Object.freeze([-0.127714,0.128389,1.610391])])}),
  Object.freeze({time:4.625000,positions:Object.freeze([Object.freeze([-1.501056,0.127545,1.882493]),Object.freeze([-0.555139,0.135054,1.753246]),Object.freeze([0.416982,0.134753,1.314610]),Object.freeze([-1.035073,0.128976,1.280528]),Object.freeze([-0.300904,0.128389,1.568540])])})
]);

const BUCKET_CAPACITY_M3 = 5;
const BUCKET_TARGET_M3 = 4.5;
const FORECAST_MARGIN_M3 = 0.10;
const ASSUMED_HEEL_M3 = 0.30;
const HEIGHT_M = 1.55;
const DEPTH_M = 2;
const TOE_M = 3.8;
const TOP_M = 5.5;
const OUTLET_WIDTH_M = 2.8;
const DT = 0.025;
const BRAKE_STEPS = 8;
const FLIGHT_STEPS = 12;
const BUCKET_CHANGE_SECONDS = 6;
const CLOSE_MPS = CAD.lowerStrokeM / 10.9;
const OPEN_MPS = CAD.lowerStrokeM / 10.7;
const FLOW_CASES = Object.freeze({
  slow: [0.30, 2],
  base: [0.48, 1.5],
  fast: [0.55, 1],
});

function clamp(x, a, b) {
  return Math.max(a, Math.min(b, x));
}

function lerp(a, b, ratio) {
  return a + (b - a) * ratio;
}

function boundedTime(time, duration) {
  const numeric = Number(time);
  return Number.isNaN(numeric) ? 0 : clamp(numeric, 0, duration);
}

function apertureM(lowerM) {
  return clamp(lowerM - CAD.sillOverlapM, 0, CAD.nominalClearOpeningM);
}

// Matches the command profile used to create the native empty study.
// This is the prescribed curve. It is not a dense trace of measured travel.
function smoothTravel(time, duration) {
  if (time <= 0) return 0;
  if (time >= duration) return 1;
  if (time < EMPTY.ramp) {
    return time * time / (2 * EMPTY.ramp * (duration - EMPTY.ramp));
  }
  if (time > duration - EMPTY.ramp) {
    return 1 - smoothTravel(duration - time, duration);
  }
  return (time - EMPTY.ramp / 2) / (duration - EMPTY.ramp);
}

function emptyTravel(time) {
  if (time < EMPTY.open) return smoothTravel(time - EMPTY.start, EMPTY.open - EMPTY.start);
  if (time < EMPTY.closeStart) return 1;
  return 1 - smoothTravel(time - EMPTY.closeStart, EMPTY.closeEnd - EMPTY.closeStart);
}

function emptyPhase(time) {
  if (time < EMPTY.start) return 'closed';
  if (time < EMPTY.open) return 'opening';
  if (time < EMPTY.closeStart) return 'holding';
  if (time < EMPTY.closeEnd) return 'closing';
  return 'closed';
}

function volumeAt(height) {
  return DEPTH_M / HEIGHT_M *
    (TOE_M * height * height / 2 + (TOP_M - TOE_M) / HEIGHT_M * height ** 3 / 3);
}

const FULL_VOLUME_M3 = volumeAt(HEIGHT_M);
const LEVELS = Array.from({ length: 521 }, (_, i) => volumeAt(HEIGHT_M * i / 520));

function level(volume) {
  let lower = 0;
  let upper = LEVELS.length - 1;
  while (upper - lower > 1) {
    const middle = (lower + upper) >> 1;
    if (volume < LEVELS[middle]) upper = middle;
    else lower = middle;
  }
  const fraction = clamp((volume - LEVELS[lower]) / (LEVELS[upper] - LEVELS[lower]), 0, 1);
  return HEIGHT_M * (lower + fraction) / 520;
}

export function fillLevelForVolume(volumeM3) {
  return level(clamp(volumeM3, 0, FULL_VOLUME_M3));
}

function scenarioOptions(options) {
  const { timing = 'prior', flowCase = 'base' } = options ?? {};
  if (timing !== 'prior' && timing !== 'late') throw new RangeError('Momento de cierre desconocido.');
  if (!Object.hasOwn(FLOW_CASES, flowCase)) throw new RangeError('Rango de caudal desconocido.');
  return { timing, flowCase };
}

const volumeCache = new Map();

function volumeCycle(options) {
  const { timing, flowCase } = scenarioOptions(options);
  const key = timing + '/' + flowCase;
  if (volumeCache.has(key)) return volumeCache.get(key);

  const [coefficient, correction] = FLOW_CASES[flowCase];
  const threshold = correction * CAD.rockDiameterM;
  const terminal = Math.max(ASSUMED_HEEL_M3, volumeAt(threshold));
  function flow(travel, volume) {
    return coefficient * Math.sqrt(9.81) * (OUTLET_WIDTH_M - threshold) *
      Math.max(0, Math.min(apertureM(travel), level(volume)) - threshold) ** 1.5;
  }
  function released(travel, volume) {
    return Math.min(Math.max(0, volume - terminal), flow(travel, volume) * DT);
  }
  function predictedTail(travel, remaining, stillOpening) {
    const initial = remaining;
    for (let i = 0; i < BRAKE_STEPS; i++) {
      if (stillOpening) travel = Math.min(CAD.lowerStrokeM, travel + OPEN_MPS * DT);
      remaining -= released(travel, remaining);
    }
    while (travel > 0 && remaining > terminal + 1e-8) {
      travel = Math.max(0, travel - CLOSE_MPS * DT);
      remaining -= released(travel, remaining);
    }
    return initial - remaining;
  }

  // This volumetric sensitivity model mirrors "simulacion-descarga-tolva.html".
  // Its coefficients, transport delay and settling criterion are assumptions.
  const transit = new Float64Array(FLIGHT_STEPS);
  const frames = [];
  const bucketEndings = [];
  const bucketStarts = [{ time: 0, bucketIndex: 1 }];
  const closeOrders = [];
  let remaining = FULL_VOLUME_M3;
  let current = 0;
  let overflow = 0;
  let captured = 0;
  let inFlight = 0;
  let travel = 0;
  let state = 'opening';
  let phaseStarted = 0;
  let brakeSteps = 0;
  let keepOpening = false;
  let bucketIndex = 1;
  let lowFlowTime = 0;
  let firstClose = null;
  let done = false;
  let lastStoredState;

  for (let i = 0; i < 11000 && !done; i++) {
    const time = i * DT;
    const runningFlow = remaining > terminal + 1e-8 ? flow(travel, remaining) : 0;

    if (state === 'opening' || state === 'holding') {
      if (state === 'opening' && travel >= CAD.lowerStrokeM - 1e-8) {
        state = 'holding';
        phaseStarted = time;
      }
      const anticipate = timing === 'prior' &&
        current + inFlight + predictedTail(travel, remaining, state === 'opening') >=
        BUCKET_TARGET_M3 - FORECAST_MARGIN_M3;
      const late = timing === 'late' && current >= BUCKET_TARGET_M3;
      lowFlowTime = state === 'holding' && runningFlow < 0.014 ? lowFlowTime + DT : 0;
      const depleted = state === 'holding' && lowFlowTime > 2;

      if (anticipate || late || depleted) {
        const reason = anticipate ? 'forecast' : late ? 'target-reached' : 'low-flow';
        closeOrders.push({
          time, bucketIndex, reason, bucketM3: current, inFlightM3: Math.max(0, inFlight),
          openingMm: apertureM(travel) * 1000, fillVolumeM3: remaining,
        });
        if (firstClose === null) {
          firstClose = { time, bucketM3: current, openingMm: apertureM(travel) * 1000,
            fillVolumeM3: remaining };
        }
        keepOpening = state === 'opening';
        state = 'braking';
        brakeSteps = BRAKE_STEPS;
      }
    }

    switch (state) {
      case 'opening':
        travel = Math.min(CAD.lowerStrokeM, travel + OPEN_MPS * DT);
        break;
      case 'braking':
        if (keepOpening) travel = Math.min(CAD.lowerStrokeM, travel + OPEN_MPS * DT);
        brakeSteps--;
        if (brakeSteps <= 0) state = 'closing';
        break;
      case 'closing':
        travel = Math.max(0, travel - CLOSE_MPS * DT);
        if (travel === 0) {
          state = 'settling';
          phaseStarted = time;
        }
        break;
      case 'settling':
        if (time - phaseStarted >= 0.55 && travel === 0 && inFlight <= 1e-8) {
          bucketEndings.push({ time, bucketIndex, bucketM3: current, fillVolumeM3: remaining,
            overflowM3: overflow, gateClosed: true, gateClosedSinceS: phaseStarted,
            inFlightM3: Math.max(0, inFlight) });
          if (bucketIndex === 1 && remaining > terminal + 0.015 && current >= BUCKET_TARGET_M3 - 0.18) {
            state = 'change';
            phaseStarted = time;
          } else {
            state = 'done';
            done = true;
          }
        }
        break;
      case 'change':
        if (time - phaseStarted >= BUCKET_CHANGE_SECONDS) {
          bucketIndex++;
          current = 0;
          lowFlowTime = 0;
          state = 'opening';
          bucketStarts.push({ time, bucketIndex });
        }
        break;
      default:
        break;
    }

    const release = released(travel, remaining);
    remaining -= release;
    const slot = i % FLIGHT_STEPS;
    const received = transit[slot];
    transit[slot] = release;
    inFlight += release - received;
    if (received > 0) {
      const fits = Math.min(BUCKET_CAPACITY_M3 - current, received);
      current += fits;
      captured += fits;
      overflow += received - fits;
    }

    if (i % 4 === 0 || done || state !== lastStoredState) {
      frames.push({ time, travel, remaining, current, overflow, captured, inFlight,
        bucketIndex, state, flow: release / DT });
      lastStoredState = state;
    }
  }

  const data = {
    frames,
    bucketEndings,
    bucketStarts,
    closeOrders,
    firstClose,
    remaining,
    captured,
    overflow,
    inFlight,
    terminal,
    duration: frames.at(-1).time,
    discrepancy: FULL_VOLUME_M3 - remaining - captured - overflow - inFlight,
    finished: done,
  };
  volumeCache.set(key, data);
  return data;
}

export function volumeSummary(options = {}) {
  const data = volumeCycle(options);
  return {
    duration: data.duration,
    initialVolumeM3: FULL_VOLUME_M3,
    remainingM3: data.remaining,
    dischargedM3: FULL_VOLUME_M3 - data.remaining,
    overflowM3: data.overflow,
    capturedM3: data.captured,
    inFlightM3: Math.max(0, data.inFlight),
    cutoffVolumeM3: data.terminal,
    bucketCapacityM3: BUCKET_CAPACITY_M3,
    bucketTargetM3: BUCKET_TARGET_M3,
    firstClose: data.firstClose ? { ...data.firstClose } : null,
    bucketEndings: data.bucketEndings.map((row) => ({ ...row })),
    bucketStarts: data.bucketStarts.map((row) => ({ ...row })),
    closeOrders: data.closeOrders.map((row) => ({ ...row })),
    massBalanceErrorM3: data.discrepancy,
    finished: data.finished,
  };
}

export const scenarios = Object.freeze([
  Object.freeze({
    id: 'empty',
    title: 'Ciclo en vacío',
    duration: EMPTY.end,
    source: 'SolidWorks · Movimiento básico',
    description: 'La curva de mando se reproduce en el visor. Los dos puntos del CSV son lecturas nativas.',
    file: 'Desplazamientos en vacio.csv',
  }),
  Object.freeze({
    id: 'sample',
    title: 'Cinco trozos con compuerta abierta',
    duration: nativeStoneMeasurements.at(-1).time,
    source: 'SolidWorks · Movimiento básico',
    description: 'Centros registrados en SolidWorks e interpolados linealmente entre las lecturas.',
    file: 'Trayectorias con carbon.csv',
  }),
  Object.freeze({
    id: 'volume',
    title: 'Descarga con la tolva llena',
    duration: volumeSummary().duration,
    source: 'Modelo volumétrico de sensibilidad',
    description: 'Estimación de volumen y llenado del cucharón con hipótesis de caudal y parada.',
    options: Object.freeze({
      timing: Object.freeze(['prior', 'late']),
      flowCase: Object.freeze(['slow', 'base', 'fast']),
    }),
  }),
]);

function surrounding(records, time) {
  if (time <= records[0].time) return [records[0], records[0], 0];
  if (time >= records.at(-1).time) return [records.at(-1), records.at(-1), 0];
  let lo = 0;
  let hi = records.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (records[mid].time <= time) lo = mid;
    else hi = mid;
  }
  const a = records[lo];
  const b = records[hi];
  return [a, b, clamp((time - a.time) / (b.time - a.time), 0, 1)];
}

function baseState(id, time, duration, phase, upperM, lowerM, evidence) {
  return {
    id, time, duration, phase, evidence,
    upperMm: upperM * 1000,
    lowerMm: lowerM * 1000,
    openingMm: apertureM(lowerM) * 1000,
    stones: [],
    fillVolumeM3: null,
    fillHeightM: null,
    bucketM3: null,
    overflowM3: null,
    dischargedM3: null,
    capturedM3: null,
    inFlightM3: null,
    flowM3s: null,
    bucketIndex: null,
  };
}

function sampleEmpty(time) {
  const t = boundedTime(time, EMPTY.end);
  const fraction = emptyTravel(t);
  const measured = nativeEmptyObservations.find((entry) => Math.abs(t - entry.time) < 1e-8);
  return baseState('empty', t, EMPTY.end, emptyPhase(t),
    measured ? measured.upperMm / 1000 : fraction * CAD.upperStrokeM,
    measured ? measured.lowerMm / 1000 : fraction * CAD.lowerStrokeM,
    measured ? 'native-measurement' : 'command-profile');
}

function sampleStones(time) {
  const duration = nativeStoneMeasurements.at(-1).time;
  const t = boundedTime(time, duration);
  const [a, b, progress] = surrounding(nativeStoneMeasurements, t);
  const measured = Math.abs(a.time - t) < 1e-8 || Math.abs(b.time - t) < 1e-8;
  const state = baseState('sample', t, duration, t === duration ? 'done' : 'holding',
    CAD.upperStrokeM, CAD.lowerStrokeM, measured ? 'native-measurement' : 'web-interpolation');
  state.stones = a.positions.map((position, i) => ({
    id: i + 1,
    diameterM: CAD.rockDiameterM,
    position: position.map((value, axis) => lerp(value, b.positions[i][axis], progress)),
  }));
  return state;
}

function sampleVolume(time, options) {
  const data = volumeCycle(options);
  const t = boundedTime(time, data.duration);
  const [a, b, progress] = surrounding(data.frames, t);
  const travel = lerp(a.travel, b.travel, progress);
  const state = baseState('volume', t, data.duration, a.state, travel / 2, travel, 'volume-model');
  state.fillVolumeM3 = lerp(a.remaining, b.remaining, progress);
  state.fillHeightM = level(state.fillVolumeM3);
  state.bucketM3 = a.bucketIndex === b.bucketIndex ? lerp(a.current, b.current, progress) : a.current;
  state.overflowM3 = lerp(a.overflow, b.overflow, progress);
  state.capturedM3 = lerp(a.captured, b.captured, progress);
  state.inFlightM3 = Math.max(0, lerp(a.inFlight, b.inFlight, progress));
  state.dischargedM3 = FULL_VOLUME_M3 - state.fillVolumeM3;
  state.flowM3s = lerp(a.flow, b.flow, progress);
  state.bucketIndex = a.bucketIndex;
  return state;
}

// Times are seconds, leaf strokes and aperture are millimeters, and each
// stone center is [x,y,z] in metres in the native CAD coordinate system.
export function sampleScenario(id, time = 0, options = {}) {
  if (id === 'empty') return sampleEmpty(time);
  if (id === 'sample') return sampleStones(time);
  if (id === 'volume') return sampleVolume(time, options);
  throw new RangeError('Escenario de simulación desconocido: ' + id);
}

