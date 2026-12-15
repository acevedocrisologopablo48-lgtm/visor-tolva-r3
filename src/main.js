import './styles.css';
import { createViewer } from './viewer.js';
import { brakeSample, approachSample, BUCKET_SWEEP_MM, BUCKET_WIDTH_M, emptySample, loadCoalStart, loadLot, STROKE_MM } from './maniobras.js';

const ui = Object.fromEntries([
  'viewport', 'viewportCard', 'viewerStatus', 'viewportFallback', 'edges', 'cut', 'fullscreen', 'copyLink',
  'scenario', 'phase', 'clock', 'seek', 'play', 'reset', 'telemetry', 'scenarioFootnote',
  'openingGauge', 'openingValue', 'meterLabel',
  'assembly', 'assemblyPanel', 'backStep', 'nextStep', 'assemblyStep', 'assemblyLabel',
  'explode', 'hideGuards', 'foundation', 'explodePanel', 'separation', 'separationValue',
].map(id => [id, document.getElementById(id)]));
const numbers = new Intl.NumberFormat('es-ES', {maximumFractionDigits: 0, useGrouping: 'always'});
const seconds = new Intl.NumberFormat('es-ES', {minimumFractionDigits: 1, maximumFractionDigits: 1,useGrouping:'always'});
const metres = new Intl.NumberFormat('es-ES', {minimumFractionDigits: 2, maximumFractionDigits: 2});

const lots = new Map();
const starts = new Map();
const readouts = Array.from({length: 2}, () => {
  const block = document.createElement('div');
  const label = document.createElement('dt');
  const value = document.createElement('dd');
  block.append(label, value);
  ui.telemetry.append(block);
  return {label, value};
});

let viewer, sampler, lastState;
let selection = 'empty', elapsed = 0, previousTime = 0, playback = 0;
let assemblyStage = 0;
let exploded = false, guardsHidden = false, restoreCut = false;
ui.scenario.value = selection;

function update() {
  if (!sampler) return;
  const state = sampler(elapsed);
  lastState = state;
  ui.seek.max = state.duration;
  ui.seek.value = state.time;
  ui.clock.textContent = state.channels ? Math.round(state.elapsedMs)+' ms · ×0,05' : seconds.format(state.time) + ' / ' + seconds.format(state.duration) + ' s';
  ui.phase.textContent = state.phase.charAt(0).toUpperCase() + state.phase.slice(1);
  const approach = selection === 'approach';
  const meter = Math.round(state.channels ? state.dropMm : approach ? state.angle : state.travelMm);
  const max = state.channels ? 110 : approach ? 18 : STROKE_MM;
  const meterName = state.channels ? 'Descenso de la hoja' : approach ? 'Giro del cucharón' : 'Carrera de la compuerta';
  ui.meterLabel.textContent = meterName;
  ui.openingGauge.setAttribute('aria-label', meterName);
  ui.openingGauge.setAttribute('aria-valuemax', String(max));
  ui.openingGauge.setAttribute('aria-valuenow', String(meter));
  ui.openingGauge.style.setProperty('--progress', (meter / max * 180) + 'deg');
  ui.openingValue.textContent = numbers.format(meter) + (approach ? '°' : ' mm');
  const kg = weight => numbers.format(weight) + ' kg';
  const readings = state.channels
    ? [['Frenos activos', String(state.channels)+' de 2'], ['Descenso', metres.format(state.dropMm)+' mm']]
    : approach
    ? [['Ancho del cucharón', metres.format(BUCKET_WIDTH_M) + ' m'], ['Holgura', '≥' + BUCKET_SWEEP_MM + ' mm']]
    : state.coalStart
      ? [[state.coalStart.loadLabel ?? 'Carga simulada', kg(state.coalStart.massKg)],
        state.torqueNm !== undefined ? ['Demanda del tramo',seconds.format(state.torqueNm)+' N·m'] : ['Pico de par R22', metres.format(state.coalStart.peakTorqueKnM) + ' kN·m']]
      : state.grains
        ? [['Carga de la tanda', kg(state.initialKg)], ['En el cucharón', kg(state.bucketKg)]]
        : [['Velocidad del motor', numbers.format(state.motorRpm) + ' rpm'], ['Velocidad de la hoja', seconds.format(state.speedMmS) + ' mm/s']];
  readings.forEach(([label, value], i) => {
    readouts[i].label.textContent = label;
    readouts[i].value.textContent = value;
  });
  viewer?.update(state);
}

function stop() {
  if (playback) cancelAnimationFrame(playback);
  playback = 0;
  ui.play.setAttribute('aria-pressed', 'false');
  ui.play.textContent = '▶ Reproducir';
}

function syncPlaybackControls() {
  ui.scenario.disabled = exploded || !!assemblyStage;
  ui.play.disabled = ui.seek.disabled = ui.reset.disabled = exploded || !!assemblyStage || !sampler;
}

function step(now) {
  elapsed += Math.min((now - previousTime) / 1000, .15);
  previousTime = now;
  update();
  if (lastState.time >= lastState.duration) stop();
  else playback = requestAnimationFrame(step);
}

async function choose() {
  stop();
  selection = ui.scenario.value;
  const active = selection;
  sampler = null;
  syncPlaybackControls();
  elapsed = 0;
  ui.scenarioFootnote.textContent = active === 'approach' ? 'El giro empieza en la posición de recepción.'
    : active === 'empty' ? 'Carrera en vacío con rampas de 3 s.' : 'Descarga granular R17 · reproducción del ensayo original.';
  if (active === 'empty') sampler = emptySample;
  else if (active.startsWith('brake-')) {
    sampler=brakeSample(+active.at(-1));
    ui.scenarioFootnote.textContent='Cálculo a cámara lenta · 820 kg y 10 kN descendentes en total. Respuesta supuesta de 80 ms y juego de 2,5 mm. Pendiente de ensayo.';
    if (viewer) {
      setGuardsHidden(true);
      ui.cut.checked=false;
      viewer.setCut(false);
      viewer.setCamera('brakes');
      highlight('brakes');
    }
  }
  else if (active === 'approach') sampler = approachSample;
  else {
    const startup = active.startsWith('start-');
    const id = Number(active.split('-')[1]);
    ui.phase.textContent = 'Cargando ensayo';
    try {
      if (startup) {
        if (!starts.has(active)) starts.set(active, loadCoalStart(active));
      } else if (!lots.has(id)) lots.set(id, loadLot(id));
      const result = await (startup ? starts.get(active) : lots.get(id));
      if (active !== selection) return;
      sampler = result;
      if (startup) ui.scenarioFootnote.textContent = active==='start-coal' ? 'Reproducción del ensayo R22 con la masa y el par de esa versión.' : result.footnote;
    } catch (error) {
      if (startup) starts.delete(active);
      else lots.delete(id);
      if (active === selection) ui.phase.textContent = 'Ensayo no disponible';
      console.error(error);
      return;
    }
  }
  syncPlaybackControls();
  update();
}

ui.scenario.addEventListener('change', choose);
ui.play.addEventListener('click', () => {
  if (playback) { stop(); return; }
  if (elapsed >= lastState.duration - .005) elapsed = 0;
  ui.play.setAttribute('aria-pressed', 'true');
  ui.play.textContent = 'Ⅱ Pausar';
  previousTime = performance.now();
  playback = requestAnimationFrame(step);
});
ui.seek.addEventListener('input', () => {
  stop();
  elapsed = Number(ui.seek.value);
  if (+ui.seek.max-elapsed < .01001) elapsed=+ui.seek.max;
  update();
});
ui.reset.addEventListener('click', () => {
  stop();
  elapsed = 0;
  update();
});

const cameras = [...document.querySelectorAll('[data-camera]')];
function highlight(name) {
  cameras.forEach(button => button.setAttribute('aria-pressed', String(button.dataset.camera === name)));
}
cameras.forEach(button => button.addEventListener('click', () => {
  if (!assemblyStage && ['drive','brakes','joint'].includes(button.dataset.camera) && viewer) {
    setGuardsHidden(true);
    ui.cut.checked = false;
    viewer.setCut(false);
  }
  viewer?.setCamera(button.dataset.camera);
  highlight(button.dataset.camera);
}));
ui.edges.addEventListener('change', () => viewer?.setEdges(ui.edges.checked));
ui.cut.addEventListener('change', () => {
  viewer?.setCut(ui.cut.checked);
  if (ui.cut.checked) highlight('side');
});
function setSeparation() {
  const amount = Number(ui.separation.value);
  const label = amount + ' %';
  ui.separationValue.value = label;
  ui.separation.setAttribute('aria-valuetext', label);
  viewer.setExplosion(exploded, amount/100);
}

const assemblySteps = [
  ['Cimentación', 'Anclajes y nivelación'],
  ['Estructura y cuba', 'Montantes, riostras y torre'],
  ['Revestimiento', 'Planchas interiores y fijaciones'],
  ['Compuerta', 'Guías, cremalleras y frenos'],
  ['Transmisión', 'Ejes, motorreductor y cadena'],
  ['Guardas', 'Cubiertas y tapas de acceso']
];
function showStage(number) {
  stop();
  assemblyStage = number;
  const active = number > 0;
  ui.assemblyPanel.hidden = !active;
  ui.assembly.setAttribute('aria-pressed', String(active));
  ui.explode.disabled = ui.hideGuards.disabled = ui.foundation.disabled = active;
  ui.backStep.disabled = number <= 1;
  ui.nextStep.disabled = number >= assemblySteps.length;
  if (active) {
    const [title,detail] = assemblySteps[number - 1];
    ui.assemblyStep.value = number + '/6 · ' + title;
    ui.assemblyLabel.textContent = detail;
    viewer.update(emptySample(0));
  }
  viewer.showAssembly(number,!guardsHidden,ui.foundation.getAttribute('aria-pressed')==='true');
  syncPlaybackControls();
  if (!active) update();
}
ui.assembly.addEventListener('click', () => {
  if (!assemblyStage) {
    ui.cut.checked = false;
    viewer.setCut(false);
    viewer.setCamera('iso');
    highlight('iso');
  }
  showStage(assemblyStage ? 0 : 1);
});
ui.backStep.addEventListener('click', () => showStage(assemblyStage-1));
ui.nextStep.addEventListener('click', () => showStage(assemblyStage+1));
ui.explode.addEventListener('click', () => {
  exploded = !exploded;
  ui.assembly.disabled = exploded;
  stop();
  ui.explode.setAttribute('aria-pressed', String(exploded));
  ui.explodePanel.hidden = !exploded;
  ui.cut.disabled = exploded;
  if (exploded) {
    restoreCut = ui.cut.checked;
    ui.cut.checked = false;
    viewer.setCut(false);
  }
  setSeparation();
  if (!exploded && restoreCut) {
    ui.cut.checked = true;
    viewer.setCut(true);
    highlight('side');
  }
  syncPlaybackControls();
  ui.viewerStatus.textContent = exploded ? 'Maniobra en pausa' : '';
  if (!exploded) update();
});
ui.separation.addEventListener('input', setSeparation);
function setGuardsHidden(hidden) {
  guardsHidden = hidden;
  ui.hideGuards.setAttribute('aria-pressed', String(guardsHidden));
  viewer.setGuards(!guardsHidden);
}
ui.hideGuards.addEventListener('click', () => setGuardsHidden(!guardsHidden));
ui.foundation.addEventListener('click', () => {
  const shown = ui.foundation.getAttribute('aria-pressed') !== 'true';
  ui.foundation.setAttribute('aria-pressed',String(shown));
  viewer.setFoundation(shown);
});
ui.fullscreen.addEventListener('click', async () => {
  try {
    if (document.fullscreenElement) await document.exitFullscreen();
    else await ui.viewportCard.requestFullscreen();
  } catch {
    ui.viewerStatus.textContent = 'Pantalla completa no disponible';
  }
});
if (!document.fullscreenEnabled) ui.fullscreen.hidden = true;
ui.copyLink.addEventListener('click', async () => {
  try {
    await navigator.clipboard.writeText(location.href.split('#')[0]);
    ui.copyLink.textContent = 'Enlace copiado';
    setTimeout(() => { ui.copyLink.textContent = 'Copiar enlace'; }, 1700);
  } catch {
    ui.copyLink.textContent = 'Enlace en la barra del navegador';
  }
});

await choose();
try {
  viewer = await createViewer(ui.viewport);
  viewer.setEdges(ui.edges.checked);
  viewer.setCut(ui.cut.checked);
  ui.assembly.disabled = ui.explode.disabled = ui.hideGuards.disabled = ui.foundation.disabled = false;
  ui.viewportCard.dataset.ready = 'true';
  ui.viewerStatus.textContent = '';
  update();
} catch (error) {
  console.error(error);
  ui.viewportFallback.hidden = false;
  ui.viewportCard.dataset.ready = 'false';
  ui.viewerStatus.textContent = 'Vista isométrica';
  cameras.forEach(button => button.disabled = true);
  ui.edges.disabled = ui.cut.disabled = true;
}
