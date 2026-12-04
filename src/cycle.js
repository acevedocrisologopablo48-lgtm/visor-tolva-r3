import { fillLevelForVolume, sampleScenario, volumeSummary } from './simulation.js';

const PIECE_MASS_KG = 8;
const DESIGN_DENSITY_KG_M3 = 1200;
const STOP_CONFIRMATION_SECONDS = 2;
const DEFAULT_FEED_CADENCE_S = 1;
const VOLUME_TOLERANCE_M3 = 1e-8;

export const fullCycleStages = Object.freeze([
  Object.freeze({ id: 'loading', label: 'Carga con compuerta cerrada' }),
  Object.freeze({ id: 'feed-stopped', label: 'Alimentación detenida' }),
  Object.freeze({ id: 'bucket-1', label: 'Descarga al primer cucharón' }),
  Object.freeze({ id: 'bucket-change', label: 'Cambio de cucharón' }),
  Object.freeze({ id: 'bucket-2', label: 'Descarga al segundo cucharón' }),
  Object.freeze({ id: 'completed', label: 'Ciclo terminado con remanente' }),
]);

export const FULL_CYCLE_META = Object.freeze({
  id: 'full-cycle',
  title: 'Ciclo completo · carga y dos cucharones',
  source: 'Cálculo volumétrico',
  description: 'Carga los 7,65 m³ nominales con la compuerta cerrada y sigue la descarga estimada por tandas a dos cucharones.',
  defaultFeedCadenceS: DEFAULT_FEED_CADENCE_S,
  minFeedCadenceS: 0.75,
  maxFeedCadenceS: 3,
  pieceMassKg: PIECE_MASS_KG,
  designDensityKgM3: DESIGN_DENSITY_KG_M3,
  stopConfirmationS: STOP_CONFIRMATION_SECONDS,
  stageIds: Object.freeze(fullCycleStages.map(({ id }) => id)),
});

const cachedModels = new Map();

function getOptions(options) {
  const { feedCadenceS = DEFAULT_FEED_CADENCE_S, flowCase = 'base' } = options ?? {};
  const cadence = Number(feedCadenceS);
  if (!Number.isFinite(cadence) || cadence < FULL_CYCLE_META.minFeedCadenceS ||
      cadence > FULL_CYCLE_META.maxFeedCadenceS) {
    throw new RangeError('La cadencia estimada debe estar entre 0,75 y 3 s por trozo.');
  }
  return { feedCadenceS: cadence, flowCase };
}

function makeStage(index, startS, endS, balance) {
  return { ...fullCycleStages[index], startS, endS, ...balance };
}

function bucketRecords(discharge, dischargeStartS) {
  return discharge.bucketEndings.map((ending, index) => {
    const start = discharge.bucketStarts[index];
    const before = discharge.bucketEndings[index - 1];
    const order = discharge.closeOrders.find(({ bucketIndex }) => bucketIndex === ending.bucketIndex);
    const fillBeforeM3 = before?.fillVolumeM3 ?? discharge.initialVolumeM3;
    const time = dischargeStartS + ending.time;
    return {
      bucketIndex: ending.bucketIndex,
      bucketM3: ending.bucketM3,
      time,
      startS: dischargeStartS + start.time,
      endS: time,
      fillBeforeM3,
      fillVolumeM3: ending.fillVolumeM3,
      releasedM3: fillBeforeM3 - ending.fillVolumeM3,
      overflowM3: ending.overflowM3 - (before?.overflowM3 ?? 0),
      gateClosed: ending.gateClosed,
      verifiedClosedS: dischargeStartS + ending.gateClosedSinceS,
      inFlightM3: ending.inFlightM3,
      closeOrderS: order ? dischargeStartS + order.time : null,
      closeReason: order?.reason ?? null,
      bucketAtCloseOrderM3: order?.bucketM3 ?? null,
      inFlightAtCloseOrderM3: order?.inFlightM3 ?? null,
      receivedAfterCloseOrderM3: order ? ending.bucketM3 - order.bucketM3 : null,
      bucketMassKg: ending.bucketM3 * DESIGN_DENSITY_KG_M3,
      estimatedPieces: Math.round(ending.bucketM3 * DESIGN_DENSITY_KG_M3 / PIECE_MASS_KG),
    };
  });
}

function createModel({ feedCadenceS, flowCase }) {
  const dischargeOptions = { timing: 'prior', flowCase };
  const discharge = volumeSummary(dischargeOptions);
  const fullVolumeM3 = discharge.initialVolumeM3;
  const fullMassKg = fullVolumeM3 * DESIGN_DENSITY_KG_M3;
  const totalPieces = Math.ceil(fullMassKg / PIECE_MASS_KG - VOLUME_TOLERANCE_M3);
  const loadingDuration = totalPieces * feedCadenceS;
  const dischargeStartS = loadingDuration + STOP_CONFIRMATION_SECONDS;
  const duration = dischargeStartS + discharge.duration;
  const buckets = bucketRecords(discharge, dischargeStartS);
  if (!discharge.finished || buckets.length !== 2) {
    throw new Error('El escenario no verificó dos descargas completas con compuerta cerrada.');
  }
  const [first, second] = buckets;
  const announcedChange = first.gateClosed && first.inFlightM3 <= VOLUME_TOLERANCE_M3 &&
    first.verifiedClosedS <= first.endS && second.startS > first.endS;
  const residualM3 = discharge.remainingM3;

  const stages = [
    makeStage(0, 0, loadingDuration, { fillBeforeM3: 0, remainingM3: fullVolumeM3,
      fedVolumeM3: fullVolumeM3, releasedM3: 0 }),
    makeStage(1, loadingDuration, dischargeStartS, { fillBeforeM3: fullVolumeM3,
      remainingM3: fullVolumeM3, fedVolumeM3: 0, releasedM3: 0 }),
    makeStage(2, first.startS, first.endS, { fillBeforeM3: first.fillBeforeM3,
      remainingM3: first.fillVolumeM3, fedVolumeM3: 0, releasedM3: first.releasedM3,
      bucketM3: first.bucketM3, overflowM3: first.overflowM3 }),
    makeStage(3, first.endS, second.startS, { fillBeforeM3: first.fillVolumeM3,
      remainingM3: first.fillVolumeM3, fedVolumeM3: 0, releasedM3: 0 }),
    makeStage(4, second.startS, second.endS, { fillBeforeM3: second.fillBeforeM3,
      remainingM3: second.fillVolumeM3, fedVolumeM3: 0, releasedM3: second.releasedM3,
      bucketM3: second.bucketM3, overflowM3: second.overflowM3 }),
    makeStage(5, second.endS, duration, { fillBeforeM3: residualM3, remainingM3: residualM3,
      fedVolumeM3: 0, releasedM3: 0 }),
  ];

  const balanceByBucketM3 = buckets.map((bucket) =>
    bucket.releasedM3 - bucket.bucketM3 - bucket.overflowM3 - bucket.inFlightM3);
  const forecastBeforeTarget = first.closeReason === 'forecast' &&
    first.bucketAtCloseOrderM3 < discharge.bucketTargetM3;
  const checks = {
    noDischargeDuringLoading: stages[0].releasedM3 === 0 && stages[1].releasedM3 === 0 &&
      dischargeStartS > loadingDuration,
    closedAndSettledBeforeSwap: announcedChange,
    bothBucketsSettled: buckets.every((bucket) => bucket.gateClosed &&
      bucket.inFlightM3 <= VOLUME_TOLERANCE_M3),
    firstCloseAnticipatesTarget: forecastBeforeTarget,
    twoBucketCycles: buckets.length === 2,
    noOverflow: discharge.overflowM3 <= VOLUME_TOLERANCE_M3,
    residualReported: residualM3 > VOLUME_TOLERANCE_M3,
    massBalanceMaxErrorM3: Math.max(
      Math.abs(discharge.massBalanceErrorM3),
      ...balanceByBucketM3.map(Math.abs),
    ),
  };
  if (!checks.closedAndSettledBeforeSwap || !checks.bothBucketsSettled ||
      !checks.firstCloseAnticipatesTarget || !checks.residualReported ||
      checks.massBalanceMaxErrorM3 > VOLUME_TOLERANCE_M3) {
    throw new Error('El ciclo calculado perdió una condición de secuencia o el balance de material.');
  }

  const summary = {
    duration,
    loadingDuration,
    dischargeStartS,
    feedCadenceS,
    flowCase,
    estimatedFeedRateTph: 3.6 * PIECE_MASS_KG / feedCadenceS,
    densityKgM3: DESIGN_DENSITY_KG_M3,
    pieceMassKg: PIECE_MASS_KG,
    totalPieces,
    filledVolumeM3: fullVolumeM3,
    initialVolumeM3: 0,
    fedVolumeM3: fullVolumeM3,
    fedMassKg: fullMassKg,
    remainingM3: residualM3,
    remainingMassKg: residualM3 * DESIGN_DENSITY_KG_M3,
    estimatedRemainingPieces: Math.round(residualM3 * DESIGN_DENSITY_KG_M3 / PIECE_MASS_KG),
    dischargedM3: discharge.dischargedM3,
    capturedM3: discharge.capturedM3,
    overflowM3: discharge.overflowM3,
    inFlightM3: discharge.inFlightM3,
    bucketCapacityM3: discharge.bucketCapacityM3,
    bucketTargetM3: discharge.bucketTargetM3,
    emptyConfirmed: false,
    buckets,
    stages,
    checks,
  };
  // Snap the operational transitions after translating the timeline, so
  // subtraction of the long loading interval cannot shift an event by a tick.
  const dischargeEvents = [0, discharge.duration];
  for (const order of discharge.closeOrders) dischargeEvents.push(order.time);
  for (const start of discharge.bucketStarts) dischargeEvents.push(start.time);
  for (const end of discharge.bucketEndings) dischargeEvents.push(end.gateClosedSinceS, end.time);
  return { summary, dischargeOptions, dischargeEvents };
}

function cycleModel(options) {
  const normalized = getOptions(options);
  const key = normalized.feedCadenceS + '/' + normalized.flowCase;
  if (!cachedModels.has(key)) {
    if (cachedModels.size >= 24) cachedModels.delete(cachedModels.keys().next().value);
    cachedModels.set(key, createModel(normalized));
  }
  return cachedModels.get(key);
}

export function fullCycleSummary(options = {}) {
  const { summary } = cycleModel(options);
  return {
    ...summary,
    buckets: summary.buckets.map((bucket) => ({ ...bucket })),
    stages: summary.stages.map((stage) => ({ ...stage })),
    checks: { ...summary.checks },
  };
}

function safeTime(time, duration) {
  const numeric = Number(time);
  return Number.isNaN(numeric) ? 0 : Math.max(0, Math.min(duration, numeric));
}

function loadingState(time, summary) {
  const loadedPieces = Math.min(summary.totalPieces, Math.floor(time / summary.feedCadenceS + 1e-9));
  const fillVolumeM3 = Math.min(summary.fedVolumeM3, loadedPieces * PIECE_MASS_KG / DESIGN_DENSITY_KG_M3);
  return {
    phase: time < summary.loadingDuration ? 'loading' : 'feed-stopped',
    upperMm: 0,
    lowerMm: 0,
    openingMm: 0,
    stones: [],
    fillVolumeM3,
    fillHeightM: fillLevelForVolume(fillVolumeM3),
    bucketM3: 0,
    bucketIndex: 1,
    overflowM3: 0,
    dischargedM3: 0,
    capturedM3: 0,
    inFlightM3: 0,
    flowM3s: 0,
  };
}

function stageAt(time, stages) {
  for (let i = 0; i < stages.length - 1; i++) {
    if (time < stages[i].endS) return stages[i];
  }
  return stages.at(-1);
}

export function sampleFullCycle(time = 0, options = {}) {
  const { summary, dischargeOptions, dischargeEvents } = cycleModel(options);
  const sampleTime = safeTime(time, summary.duration);
  const stage = stageAt(sampleTime, summary.stages);
  let state;
  if (sampleTime < summary.dischargeStartS) {
    state = loadingState(sampleTime, summary);
  } else {
    let relative = sampleTime - summary.dischargeStartS;
    const event = dischargeEvents.find((value) => Math.abs(value - relative) < 1e-9);
    if (event !== undefined) relative = event;
    state = sampleScenario('volume', relative, dischargeOptions);
  }
  const gateClosed = state.lowerMm <= 1e-6 && state.upperMm <= 1e-6;
  const inFlightM3 = state.inFlightM3 <= VOLUME_TOLERANCE_M3 ? 0 : state.inFlightM3;
  const feedEnabled = stage.id === 'loading';
  const changing = stage.id === 'bucket-change';
  const complete = stage.id === 'completed';
  const fedVolumeM3 = sampleTime < summary.dischargeStartS ? state.fillVolumeM3 : summary.fedVolumeM3;
  const loadedPieces = sampleTime >= summary.loadingDuration ? summary.totalPieces :
    Math.floor(sampleTime / summary.feedCadenceS + 1e-9);
  const bucketHistory = summary.buckets.filter((bucket) => bucket.endS <= sampleTime)
    .map((bucket) => ({ ...bucket }));
  const balanceErrorM3 = fedVolumeM3 - state.fillVolumeM3 - state.capturedM3 -
    state.overflowM3 - inFlightM3;

  if ((feedEnabled && !gateClosed) || (changing && (!gateClosed || inFlightM3 > 0)) ||
      Math.abs(balanceErrorM3) > VOLUME_TOLERANCE_M3) {
    throw new Error('El instante calculado viola una condición de secuencia o de balance.');
  }

  return {
    ...state,
    id: 'full-cycle',
    time: sampleTime,
    duration: summary.duration,
    evidence: 'volume-model',
    stage: stage.id,
    stageLabel: stage.label,
    phase: changing ? 'change' : complete ? 'done' : state.phase,
    feedCadenceS: summary.feedCadenceS,
    feedEnabled,
    gateClosed,
    canChangeBucket: changing && gateClosed && inFlightM3 === 0,
    changeProgress: changing ? (sampleTime - stage.startS) / (stage.endS - stage.startS) : null,
    loadedPieces,
    totalPieces: summary.totalPieces,
    fedVolumeM3,
    fedMassKg: fedVolumeM3 * DESIGN_DENSITY_KG_M3,
    fillMassKg: state.fillVolumeM3 * DESIGN_DENSITY_KG_M3,
    residualM3: complete ? state.fillVolumeM3 : null,
    inFlightM3,
    bucketHistory,
    emptyConfirmed: false,
    balanceErrorM3,
  };
}
