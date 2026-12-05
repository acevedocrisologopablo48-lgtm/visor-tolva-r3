import './styles.css';
import { createViewer } from './viewer.js';
import { sampleScenario } from './simulation.js';
import { loadGravityStudy } from './gravedad.js';

const ui=Object.fromEntries([
  'viewport','viewportCard','viewerStatus','viewportFallback','edges','cut','fullscreen','copyLink',
  'scenario','sourceTag','scenarioDescription','phase','clock','seek','play','reset','telemetry',
  'scenarioFootnote','openingGauge','openingValue','gravitySummary',
].map(id=>[id,document.getElementById(id)]));
const numbers=new Intl.NumberFormat('es-PE',{maximumFractionDigits:0});
const seconds=new Intl.NumberFormat('es-PE',{minimumFractionDigits:1,maximumFractionDigits:1});
const phases={
  opening:'Abriendo', holding:'Compuerta abierta', closing:'Cerrando', closed:'Cerrada', open:'Apertura completa',
  ready:'Preparada', done:'Ciclo terminado', settling:'Esperando fin de caída', retained:'Flujo detenido · carbón retenido',
  'cerrado-confirmado':'Cierre confirmado', 'bloqueo-enclavado':'Bloqueo · cierre sin confirmar',
  revirtiendo:'Retroceso por obstrucción', esperando:'Comprobando la descarga',
};
const studies={
  empty:{description:'Subida y bajada de las dos hojas, con el cucharón en posición.', footnote:'Recorrido de referencia. La hoja superior sube 470 mm y la inferior 940 mm.'},
  gravity:{description:'Ensayo de caída libre y retención cerca de la compuerta.', footnote:'Fricción estimada. El resultado depende del carbón y del estado de las superficies.'},
};
const readouts=Array.from({length:4},()=>{
  const reading=document.createElement('div'), label=document.createElement('dt'), value=document.createElement('dd');
  reading.append(label,value);
  ui.telemetry.append(reading);
  return {label,value};
});
let viewer, sampler, lastState, gravityLoad;
let selection='empty', elapsed=0, previousTime=0, playback=0;
ui.scenario.value=selection;

function update() {
  if(!sampler)return;
  const state=sampler(elapsed);
  lastState=state;
  ui.seek.max=state.duration;
  ui.seek.value=state.time;
  ui.clock.textContent=seconds.format(state.time)+' / '+seconds.format(state.duration)+' s';
  ui.phase.textContent=phases[state.phase] ?? state.phase;
  const opening=Math.round(state.openingMm);
  ui.openingValue.textContent=numbers.format(opening)+' mm';
  ui.openingGauge.style.setProperty('--progress',String(opening/5)+'deg');
  ui.openingGauge.setAttribute('aria-valuenow',String(opening));
  const readings=state.grains?[
    ['En la tolva',numbers.format(state.hopper)],['En la rampa',numbers.format(state.channel)],
    ['En el cucharón',numbers.format(state.bucketKg)+' kg'],['Fuera del conjunto',numbers.format(state.outside)],
  ]:[
    ['Hoja superior',numbers.format(state.upperMm)+' mm'],['Hoja inferior',numbers.format(state.lowerMm)+' mm'],
    ['Carrera superior','470 mm'],['Carrera inferior','940 mm'],
  ];
  readings.forEach(([label,value],i)=>{
    readouts[i].label.textContent=label;
    readouts[i].value.textContent=value;
  });
  viewer?.update(state);
}
function stop() {
  if(playback)cancelAnimationFrame(playback);
  playback=0;
  ui.play.setAttribute('aria-pressed','false');
  ui.play.textContent='▶ Reproducir';
}
function step(now) {
  elapsed+=Math.min((now-previousTime)/1000,.15);
  previousTime=now;
  update();
  if(lastState.time>=lastState.duration)stop();
  else playback=requestAnimationFrame(step);
}
function playbackEnabled(enabled) {
  ui.play.disabled=ui.seek.disabled=ui.reset.disabled=!enabled;
}
function showGravityResult(result) {
  const rows=[
    ['Carga ensayada',numbers.format(result.initialKg)+' kg'],
    ['En el cucharón',numbers.format(result.bucketKg)+' kg'],
    ['Trozos fuera',numbers.format(result.outside)],
    ['Resultado del cierre',phases[result.phase] ?? result.phase],
  ];
  ui.gravitySummary.replaceChildren(...rows.map(([label,value])=>{
    const block=document.createElement('div'), term=document.createElement('dt'), reading=document.createElement('dd');
    term.textContent=label;
    reading.textContent=value;
    block.append(term,reading);
    return block;
  }));
}
async function choose() {
  stop();
  selection=ui.scenario.value;
  const active=selection;
  const study=studies[active];
  ui.scenarioDescription.textContent=study.description;
  ui.scenarioFootnote.textContent=study.footnote;
  ui.sourceTag.textContent=active==='empty'?'RECORRIDO CAD':'ENSAYO GRANULAR';
  sampler=null;
  elapsed=0;
  if(active==='empty')sampler=time=>sampleScenario('empty',time);
  else {
    playbackEnabled(false);
    ui.phase.textContent='Cargando ensayo';
    try {
      gravityLoad ??=loadGravityStudy();
      const gravity=await gravityLoad;
      showGravityResult(gravity.result);
      if(selection!==active)return;
      sampler=gravity.sample;
    } catch(error) {
      console.error(error);
      gravityLoad=null;
      if(selection===active)ui.phase.textContent='Ensayo no disponible';
      return;
    }
  }
  playbackEnabled(true);
  update();
}
ui.scenario.addEventListener('change',choose);
ui.play.addEventListener('click',()=>{
  if(playback){stop();return;}
  if(elapsed>=lastState.duration-.005)elapsed=0;
  ui.play.setAttribute('aria-pressed','true');
  ui.play.textContent='Ⅱ Pausar';
  previousTime=performance.now();
  playback=requestAnimationFrame(step);
});
ui.seek.addEventListener('input',()=>{
  stop();
  elapsed=Number(ui.seek.value);
  update();
});
ui.reset.addEventListener('click',()=>{
  stop();elapsed=0;update();
});
const cameras=[...document.querySelectorAll('[data-camera]')];
function highlight(name) {
  cameras.forEach(button=>button.setAttribute('aria-pressed',String(button.dataset.camera===name)));
}
cameras.forEach(button=>button.addEventListener('click',()=>{
  viewer?.setCamera(button.dataset.camera);
  highlight(button.dataset.camera);
}));
ui.edges.addEventListener('change',()=>viewer?.setEdges(ui.edges.checked));
ui.cut.addEventListener('change',()=>{
  viewer?.setCut(ui.cut.checked);
  if(ui.cut.checked)highlight('side');
});
ui.fullscreen.addEventListener('click',async()=>{
  try {
    if(document.fullscreenElement)await document.exitFullscreen();
    else await ui.viewportCard.requestFullscreen();
  } catch {
    ui.viewerStatus.textContent='Pantalla completa no disponible';
  }
});
if(!document.fullscreenEnabled)ui.fullscreen.hidden=true;
ui.copyLink.addEventListener('click',async()=>{
  try {
    await navigator.clipboard.writeText(location.href.split('#')[0]);
    ui.copyLink.textContent='Enlace copiado';
    setTimeout(()=>{ui.copyLink.textContent='Copiar enlace';},1700);
  } catch {
    ui.copyLink.textContent='Enlace en la barra del navegador';
  }
});
await choose();
gravityLoad ??=loadGravityStudy();
gravityLoad.then(({result})=>showGravityResult(result)).catch(()=>{
  gravityLoad=null;
  ui.gravitySummary.textContent='Ensayo no disponible.';
});
try {
  viewer=await createViewer(ui.viewport);
  viewer.setEdges(ui.edges.checked);
  viewer.setCut(ui.cut.checked);
  ui.viewportCard.dataset.ready='true';
  ui.viewerStatus.textContent='Modelo SolidWorks R11';
  update();
} catch(error) {
  console.error(error);
  ui.viewportFallback.hidden=false;
  ui.viewportCard.dataset.ready='false';
  ui.viewerStatus.textContent='Vista de referencia';
  cameras.forEach(button=>button.disabled=true);
  ui.edges.disabled=ui.cut.disabled=true;
}
