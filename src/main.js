import './styles.css';
import { createViewer } from './viewer.js';
import { scenarios, sampleScenario } from './simulation.js';

const byId = (id)=>document.getElementById(id);
const ui = Object.fromEntries([
  'viewport','viewportCard','viewerStatus','viewportFallback','edges','cut','fullscreen','copyLink',
  'scenario','sourceTag','scenarioDescription','volumeOptions','timing','flowCase','phase','clock','seek',
  'play','reset','telemetry','scenarioFootnote','openingGauge','openingValue',
].map(id=>[id,byId(id)]));
const fmt=new Intl.NumberFormat('es-PE',{maximumFractionDigits:2});
const timeFmt=new Intl.NumberFormat('es-PE',{maximumFractionDigits:1,minimumFractionDigits:1});
const integer=new Intl.NumberFormat('es-PE',{maximumFractionDigits:0});
let choice='sample', elapsed=0, last=0, playing=false, viewer=null, frameRequest=0, lastState=null;

for(const meta of scenarios) {
  const option=document.createElement('option');
  option.value=meta.id;
  option.textContent=meta.title;
  ui.scenario.append(option);
}
ui.scenario.value=choice;
const options=()=>({timing:ui.timing.value,flowCase:ui.flowCase.value});
const sourceNotes={
  sample:'Movimiento básico de SolidWorks. Se interpolan los centros medidos para reproducir la muestra en la web.',
  empty:'Recorrido de las hojas en SolidWorks. Valores intermedios del perfil de mando.',
  volume:'Modelo de volumen y caudal. Los trozos animados ilustran el flujo.',
};
const v=(n)=>fmt.format(n ?? 0)+' m³';
const mm=(n)=>integer.format(n ?? 0)+' mm';
const phaseLabels={
  opening:'Abriendo', holding:'Descargando', braking:'Orden de cierre', closing:'Cerrando',
  settling:'Material en tránsito', change:'Cambio de cucharón', done:'Ciclo terminado',
  closed:'Cerrada', open:'Apertura completa', ready:'Preparada',
};
function stats(state){
  if(state.id==='volume') return [
    ['Carbón en tolva',v(state.fillVolumeM3)],['En cucharón '+state.bucketIndex,v(state.bucketM3)],
    ['Derrame acumulado',v(state.overflowM3)],['Caudal',fmt.format(state.flowM3s ?? 0)+' m³/s'],
  ];
  if (state.id==='sample') return [
    ['Trozos de ensayo',integer.format(state.stones.length)], ['Masa de la muestra','40 kg'],
    ['Hoja superior',mm(state.upperMm)],['Hoja inferior',mm(state.lowerMm)],
  ];
  return [
    ['Hoja superior',mm(state.upperMm)],['Hoja inferior',mm(state.lowerMm)],
    ['Carrera superior','470 mm'],['Carrera inferior','940 mm'],
  ];
}
const tele = Array.from({length:4},()=>{
  const face=document.createElement('div'), label=document.createElement('dt'), number=document.createElement('dd');
  face.append(label,number);ui.telemetry.append(face);
  return {label,number};
});
function refresh() {
  const state=sampleScenario(choice,elapsed,options());
  lastState=state;
  ui.seek.max=state.duration;
  ui.seek.value=state.time;
  ui.clock.textContent=timeFmt.format(state.time)+' / '+timeFmt.format(state.duration)+' s';
  ui.phase.textContent=phaseLabels[state.phase] || state.phase;
  ui.openingValue.textContent=mm(state.openingMm);
  const ratio=Math.max(0,Math.min(1,state.openingMm/900));
  ui.openingGauge.style.setProperty('--progress',(ratio*180)+'deg');
  ui.openingGauge.setAttribute('aria-valuenow',Math.round(state.openingMm));
  for(const [i,[label,number]] of stats(state).entries()){
    tele[i].label.textContent=label;
    tele[i].number.textContent=number;
  }
  if(viewer)viewer.update(state);
  return state;
}
function setPlaying(value) {
  playing=value;
  ui.play.querySelector('span').textContent=playing?'Ⅱ':'▶';
  ui.play.lastChild.textContent=playing?' Pausar':' Reproducir';
  ui.play.setAttribute('aria-pressed',String(playing));
  if(!playing){cancelAnimationFrame(frameRequest);frameRequest=0;return;}
  last=performance.now();
  if(!frameRequest)frameRequest=requestAnimationFrame(step);
}
function step(now){
  elapsed+=Math.min((now-last)/1000,.15);
  last=now;
  const state=refresh();
  if(state.time>=state.duration){elapsed=state.duration;setPlaying(false);return;}
  frameRequest=requestAnimationFrame(step);
}
function choose(){
  setPlaying(false);
  choice=ui.scenario.value;
  elapsed=0;
  const meta=scenarios.find(s=>s.id===choice);
  ui.volumeOptions.hidden=choice!=='volume';
  ui.sourceTag.textContent=choice==='volume'?'MODELO VOLUMÉTRICO':'SOLIDWORKS';
  ui.scenarioDescription.textContent=meta.description;
  ui.scenarioFootnote.textContent=sourceNotes[choice];
  refresh();
}
ui.scenario.addEventListener('change',choose);
ui.timing.addEventListener('change',choose);
ui.flowCase.addEventListener('change',choose);
ui.seek.addEventListener('input',()=>{
  setPlaying(false);
  elapsed=Number(ui.seek.value);
  refresh();
});
ui.play.addEventListener('click',()=>{
  if(playing){setPlaying(false);return;}
  if(elapsed>=lastState.duration-.005)elapsed=0;
  setPlaying(true);
});
ui.reset.addEventListener('click',()=>{setPlaying(false);elapsed=0;refresh();});
const cameraButtons=[...document.querySelectorAll('[data-camera]')];
function highlightCamera(name){
  for(const button of cameraButtons)button.setAttribute('aria-pressed',String(button.dataset.camera===name));
}
cameraButtons.forEach(button=>button.addEventListener('click',()=>{
  const name=button.dataset.camera;
  viewer?.setCamera(name);
  highlightCamera(name);
}));
ui.edges.addEventListener('change',()=>viewer?.setEdges(ui.edges.checked));
ui.cut.addEventListener('change',()=>{
  viewer?.setCut(ui.cut.checked);
  if(ui.cut.checked)highlightCamera('side');
});
ui.fullscreen.addEventListener('click',async()=>{
  try{
    if(document.fullscreenElement)await document.exitFullscreen();
    else await ui.viewportCard.requestFullscreen();
  }catch{
    ui.viewerStatus.textContent='La pantalla completa no está disponible en este navegador';
  }
});
if(!document.fullscreenEnabled)ui.fullscreen.hidden=true;
ui.copyLink.addEventListener('click',async()=>{
  try {
    await navigator.clipboard.writeText(location.href.split('#')[0]);
    ui.copyLink.textContent='Enlace copiado';
    setTimeout(()=>{ui.copyLink.textContent='Copiar enlace';},1700);
  } catch { ui.copyLink.textContent='Enlace en la barra del navegador'; }
});
choose();
try{
  viewer=await createViewer(ui.viewport);
  viewer.setEdges(ui.edges.checked);
  viewer.setCut(ui.cut.checked);
  refresh();
  ui.viewerStatus.textContent='Geometría CAD exportada de SolidWorks';
  ui.viewportCard.dataset.ready='true';
} catch(error){
  console.error(error);
  ui.viewportFallback.hidden=false;
  ui.viewerStatus.textContent='Vista de SolidWorks · controles disponibles';
  ui.viewportCard.dataset.ready='false';
  for(const button of cameraButtons)button.disabled=true;
  ui.edges.disabled=true;
  ui.cut.disabled=true;
}
