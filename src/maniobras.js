export const STROKE_MM = 1019;
export const BUCKET_WIDTH_M = 3.3;
export const BUCKET_SWEEP_MM = 50;
const DRIVE_RPM = 1750 / 324;
const MOTOR_RPM = DRIVE_RPM * 45 / 19 * 126.91;
const SPEED_MM_S = DRIVE_RPM * 2 * Math.PI * 80 / 60;
const RAMP = 3;
const LEG = STROKE_MM / SPEED_MM_S + RAMP;
const clamp = (value, minimum, maximum) => Math.min(maximum, Math.max(minimum, value));
const fraction = (time, start, duration) => clamp((time - start) / duration, 0, 1);

function rampMotion(requestedTime, ramp = RAMP) {
  const time = clamp(requestedTime, 0, LEG);
  if (time < ramp) return [SPEED_MM_S * time ** 2 / (2 * ramp), time / ramp];
  if (time > LEG - ramp) {
    const remaining = LEG - time;
    return [STROKE_MM - SPEED_MM_S * remaining ** 2 / (2 * ramp), remaining / ramp];
  }
  return [SPEED_MM_S * (time - ramp / 2), 1];
}

export function emptySample(requestedTime) {
  const closeStart = 1 + LEG + 3;
  const duration = closeStart + LEG + 1;
  const time = clamp(requestedTime, 0, duration);
  const closing = time > closeStart;
  const [travel, speed] = rampMotion(time - (closing ? closeStart : 1));
  const phase = time <= 1 || time >= closeStart + LEG ? 'Cerrada'
    : time < 1 + LEG ? 'Abriendo' : closing ? 'Cerrando' : 'Abierta';
  return {time, duration, phase, travelMm: closing ? STROKE_MM - travel : travel,
    motorRpm: MOTOR_RPM * speed, speedMmS: SPEED_MM_S * speed, angle: 0, advanceM: 0};
}

export async function loadCoalStart(scenario = 'start-coal') {
  const nominal = scenario !== 'start-coal';
  const name = nominal ? 'arranque-r26.json' : 'arranque-r22.json';
  const response = await fetch(new URL('assets/documentos/' + name, document.baseURI));
  if (!response.ok) throw new Error('Arranque con carbón no disponible');
  const test = await response.json();
  const profile = nominal ? test.tests[scenario.slice(6)] : null;
  if(nominal) test.note=profile.note;
  const frames = test.frames;
  const grains = frames ? new Float32Array(frames[0].xyz.length) : undefined;
  const ramp = nominal ? RAMP : 1.5;
  const duration = profile?.stop ? Math.sqrt(2 * ramp * 50 / SPEED_MM_S) : test.travelMm / SPEED_MM_S + ramp / 2;
  return Object.assign(requestedTime => {
    const time = clamp(requestedTime, 0, duration);
    const [travelMm] = rampMotion(time, ramp);
    const stopped = profile?.stop && time >= duration;
    const bin = time === 0 ? 0 : travelMm < 25 ? 1 : travelMm < 50 && !stopped ? 2 : 3;
    if (frames) {
      const i = frameBefore(frames, time);
      const from = frames[i], to = frames[i + 1];
      const mix = fraction(time, from.time, to.time - from.time);
      for (let j = 0; j < grains.length; j++) {
        grains[j] = (from.xyz[j] + (to.xyz[j] - from.xyz[j]) * mix) / 1000;
      }
    }
    return {time, duration, phase: stopped ? 'Inhibida por par' : time === 0 ? 'Cerrada' : time >= duration-.000001 ? 'Fin del recorrido' : 'Arranque',
      travelMm, angle: 0, advanceM: 0, coalStart: test, torqueNm: nominal ? profile.torque[bin] : undefined, grains};
  }, {footnote: test.note});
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

// Suelta desde media carrera en descenso. Reloj a escala 1:20. Fuerza mínima en barra seca.
export function brakeSample(channels) {
  const g=10000/820, v0=.04525, free=.08*v0+.0032*g+.0025, v=Math.sqrt(v0*v0+2*g*free);
  const onset=(v-v0)/g, decel=channels*20000/820-g, duration=onset+v/decel;
  return elapsed=>{
    const time=clamp(elapsed/20,0,duration);
    const dt=Math.max(0,time-onset);
    const dropMm=1000*(time<onset ? v0*time+.5*g*time*time : free+v*dt-.5*decel*dt*dt);
    return {time:time*20, duration:20*duration, phase:time>=duration?'Detenida':time<onset?'Descenso libre':'Frenando',
      dropMm, channels, elapsedMs:time*1000, angle:0,advanceM:0,travelMm:509.5-dropMm};
  };
}
