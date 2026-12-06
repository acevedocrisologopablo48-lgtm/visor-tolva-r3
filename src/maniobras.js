export const STROKE_MM = 1019;
export const BUCKET_WIDTH_M = 3.3;
export const BUCKET_SWEEP_MM = 50;
const clamp = (value, minimum, maximum) => Math.min(maximum, Math.max(minimum, value));
const fraction = (time, start, duration) => clamp((time - start) / duration, 0, 1);

export function emptySample(requestedTime) {
  const duration = 52;
  const time = clamp(requestedTime, 0, duration);
  const opening = fraction(time, 1, 23.24) - fraction(time, 27.4, 23.60);
  const phase = time <= 1 || time >= 51 ? 'Cerrada'
    : time < 24.24 ? 'Abriendo' : time <= 27.4 ? 'Abierta' : 'Cerrando';
  return {time, duration, phase, travelMm: opening * STROKE_MM, angle: 0, advanceM: 0};
}

export function approachSample(requestedTime) {
  const duration = 12;
  const time = clamp(requestedTime, 0, duration);
  const advanceM = 1.65 * (1 - fraction(time, 0, 7));
  const angle = 18 * fraction(time, 8, 4);
  const phase = time < 7 ? 'Aproximación plana' : time < 8 ? 'En recepción' : time < 12 ? 'Giro' : 'En posición';
  return {time, duration, phase, travelMm: 0, angle, advanceM};
}

function frameBefore(frames, time) {
  let first = 0, last = frames.length - 1;
  while (first + 1 < last) {
    const middle = Math.floor((first + last) / 2);
    if (frames[middle].time <= time) first = middle;
    else last = middle;
  }
  return first;
}

export async function loadLot(lot) {
  const response = await fetch(new URL('assets/documentos/descarga-tanda-' + lot + '.json', document.baseURI));
  if (!response.ok) throw new Error('Tanda no disponible');
  const test = await response.json();
  const {frames, strokeMm, liftM, bucketAngle, initialKg, particleCount} = test;
  const grains = new Float32Array(particleCount * 3);
  const duration = frames.at(-1).time;
  return requestedTime => {
    const time = clamp(requestedTime, 0, duration);
    const before = frameBefore(frames, time);
    const from = frames[before], to = frames[before + 1];
    const mix = fraction(time, from.time, to.time - from.time);
    const detail = mix < 1 ? from : to;
    for (let i = 0; i < grains.length; i++) {
      grains[i] = (from.xyz[i] + (to.xyz[i] - from.xyz[i]) * mix) / 1000;
      if (i % 3 === 1) grains[i] += liftM;
    }
    const travelMm = (from.openFraction + (to.openFraction - from.openFraction) * mix) * strokeMm;
    const phase = time === 0 ? 'Cerrada' : detail.phase;
    return {time, duration, phase, travelMm, angle: bucketAngle, advanceM: 0, grains,
      initialKg, bucketKg: detail.bucketKg, hopperKg: detail.hopperKg};
  };
}
