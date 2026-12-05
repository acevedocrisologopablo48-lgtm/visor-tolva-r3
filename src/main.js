import './styles.css';
import { createViewer } from './viewer.js';
import { scenarios, sampleScenario } from './simulation.js';
import { FULL_CYCLE_META, fullCycleSummary, sampleFullCycle } from './cycle.js';
import { GRANULAR_STUDY, R4_STUDY, R5_STUDY, R5_HIGH_LOAD, R6_STUDY, R6_HIGH_LOAD, R7_STUDY, R9_STUDY, isR5Study, isR6Granular, isR7Study, isR9Study, loadGranularStudy } from './granular.js';
import { closingStudies, isClosingStudy, loadClosingStudy } from './closing.js';

const byId = (id)=>document.getElementById(id);
const ui = Object.fromEntries([
  'viewport','viewportCard','viewerStatus','viewportFallback','edges','cut','fullscreen','copyLink',
  'scenario','sourceTag','scenarioDescription','volumeOptions','timing','flowCase','phase','clock','seek',
  'play','reset','telemetry','scenarioFootnote','openingGauge','openingValue',
  'cycleOptions','feedRate','cycleNavigation','playbackSpeed','cycleMarks','gateInterlock','cycleSummary',
].map(id=>[id,byId(id)]));
const fmt=new Intl.NumberFormat('es-PE',{maximumFractionDigits:2});
const timeFmt=new Intl.NumberFormat('es-PE',{maximumFractionDigits:1,minimumFractionDigits:1});
const integer=new Intl.NumberFormat('es-PE',{maximumFractionDigits:0});
const fullId='full-cycle';
const r4Id=R4_STUDY.id;
const r5Id=R5_STUDY.id;
const studies=[R9_STUDY,R7_STUDY,R6_STUDY,R6_HIGH_LOAD,...closingStudies,R5_STUDY,R5_HIGH_LOAD,R4_STUDY,FULL_CYCLE_META,GRANULAR_STUDY,...scenarios];
const isGranular=(id)=>id==='granular'||id===r4Id||isR5Study(id)||isR6Granular(id)||isR7Study(id)||isR9Study(id);
const usesTrajectories=(id)=>isGranular(id)||isClosingStudy(id);
let choice=R9_STUDY.id, elapsed=0, last=0, playing=false, viewer=null, frameRequest=0, lastState=null;
let stageButtons=[], cycleResult=null;
const granularSamplers=new Map(), granularRequests=new Map(), granularUnavailable=new Set();

for(const meta of studies) {
  const option=document.createElement('option');
  option.value=meta.id;
  option.textContent=isGranular(meta.id)&&meta.id!=='granular'||isClosingStudy(meta.id)?meta.title:meta.title+' · R3';
  ui.scenario.append(option);
}
ui.scenario.value=choice;
const options=()=>({timing:ui.timing.value,flowCase:ui.flowCase.value});
const cycleOptions=()=>({feedCadenceS:Number(ui.feedRate.value),flowCase:'base'});
const sourceNotes={
  [fullId]:'Balance volumétrico estimado. El ensayo granular mostró retención. Para operar, quedan por comprobar el caudal y el cierre bajo carga.',
  granular:'Rapier3D, 35 s de descarga, contactos sin calibrar. El visor interpola posiciones cada 0,5 s. Cuatro centros quedaron sobre la boca después del asentamiento inicial.',
  [r4Id]:'Ensayo parcial de partículas rígidas, con gravedad y fricción estimada. La animación interpola las posiciones calculadas cada 0,5 s.',
  [r5Id]:'Fricción estimada. Al detectar el bloqueo, el control simulado inhibe la alimentación y mantiene la compuerta abierta.',
  [R5_HIGH_LOAD.id]:'Fricción estimada. Se interrumpe el ciclo por bloqueo con carbón en la cuba. El cierre bajo carga queda por verificar.',
  [R6_STUDY.id]:'Rapier3D, carga parcial y fricción estimada. Los balances comparan el flujo sin atribuir fuerzas al actuador.',
  [R6_HIGH_LOAD.id]:'Rapier3D, carga parcial y fricción estimada. Si se detiene el flujo, la lógica conserva la apertura e inhibe la alimentación.',
  [R7_STUDY.id]:'Ensayo parcial iniciado con lecho asentado. Rapier3D usa fricción estimada y cinemática prescrita del arrastre. El cierre se mide desde la primera orden de apertura.',
  [R9_STUDY.id]:'Trayectorias del ensayo R9 sobre la geometría R10. Fricción estimada y carga parcial. La dosificación de 5 m³ tiene su propio cálculo.',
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
  loading:'Llenando con compuerta cerrada', 'feed-stopped':'Cinta detenida',
  retained:'Material retenido al final',
  blocked:'Flujo detenido · carbón retenido',
  estabilizando:'Asentando la muestra', cerrando:'Cerrando',
  verificando:'Confirmando posición', 'cerrado-confirmado':'Cierre confirmado',
  revirtiendo:'Retroceso por obstrucción', esperando:'Comprobando zona de caída',
  reintentando:'Reintentando el cierre', 'bloqueo-enclavado':'Bloqueo · cierre sin confirmar',
  'revirtiendo-a-bloqueo':'Retroceso antes de enclavar',
  purging:'Purga de la transferencia',
};
function showTime(time){
  if(time<60)return timeFmt.format(time)+' s';
  const seconds=Math.floor(time);
  return Math.floor(seconds/60)+':'+String(seconds%60).padStart(2,'0');
}
function updateCycleReview(summary){
  const values=summary.buckets.map((bucket,index)=>['Cucharón '+(index+1),v(bucket.bucketM3)]);
  values.push(['En tolva al terminar',v(summary.remainingM3)],['Derrame calculado',v(summary.overflowM3)]);
  ui.cycleSummary.replaceChildren(...values.map(([label,value])=>{
    const item=document.createElement('div');
    const title=document.createElement('dt');
    const stat=document.createElement('dd');
    title.textContent=label;stat.textContent=value;item.append(title,stat);
    return item;
  }));
}
function stats(state){
  if(isClosingStudy(state.id))return [
    ['Hoja superior',mm(state.upperMm)],['Hoja inferior',mm(state.lowerMm)],
    ['Zona de caída',state.fallZoneClear?'Libre':'Ocupada'],
    ['Alimentación',state.feedEnabled?'Habilitada':'Inhibida'],
  ];
  if(isGranular(state.id)) return [
    ['Trozos en la cuba',integer.format(state.grainHopper)],
    ['En el canal',integer.format(state.grainChannel)],
    ['En el cucharón',state.id!=='granular'&&state.id!==r4Id?integer.format(state.grainBucket)+' · '+integer.format(state.grainBucketKg)+' kg':integer.format(state.grainBucket)],
    ['Fuera del conjunto',integer.format(state.grainOutside)],
  ];
  if(state.id===fullId) return [
    ['Carbón en tolva',v(state.fillVolumeM3)],['En cucharón '+state.bucketIndex,v(state.bucketM3)],
    [state.feedEnabled?'Trozos alimentados':'Material en tránsito',state.feedEnabled?integer.format(state.loadedPieces)+' / '+integer.format(state.totalPieces):v(state.inFlightM3)],
    ['Derrame calculado',v(state.overflowM3)],
  ];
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
  const state=choice===fullId?sampleFullCycle(elapsed,cycleOptions()):
    usesTrajectories(choice)?granularSamplers.get(choice)(elapsed):sampleScenario(choice,elapsed,options());
  lastState=state;
  ui.seek.step=isClosingStudy(state.id)?'0.001':'0.01';
  ui.seek.max=state.duration;
  ui.seek.value=state.time;
  ui.clock.textContent=showTime(state.time)+' / '+showTime(state.duration);
  ui.phase.textContent=phaseLabels[state.phase] || state.phase;
  if(choice===fullId){
    ui.gateInterlock.textContent=state.feedEnabled?'Cinta activa · descarga cerrada':state.canChangeBucket?'Compuerta cerrada · retirada habilitada en el modelo':state.gateClosed?'Compuerta cerrada':'Cucharón posicionado · mantener en su sitio';
    for(const button of stageButtons)button.setAttribute('aria-current',String(button.dataset.stage===state.stage));
  }
  ui.openingValue.textContent=mm(state.openingMm);
  const ratio=Math.max(0,Math.min(1,state.openingMm/900));
  ui.openingGauge.style.setProperty('--progress',(ratio*180)+'deg');
  ui.openingGauge.setAttribute('aria-valuenow',Math.round(state.openingMm));
  for(const [i,[label,number]] of stats(state).entries()){
    tele[i].label.textContent=label;
    tele[i].number.textContent=number;
  }
  if(viewer){
    viewer.update(state);
    ui.viewerStatus.textContent=isR9Study(choice)?'Geometría SolidWorks R10 · ensayo R9':isR7Study(choice)?'R7 · conjunto con cassette y rastra de purga':isR6Granular(choice)||isClosingStudy(choice)?'R6 · garganta con guías y compuerta deslizante':isR5Study(choice)?'R5 · cucharón a ras y descenso de 30°':choice===r4Id?'R4 · transferencia frontal corta':'R3 · geometría CAD de referencia';
  }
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
  const delta=Math.min((now-last)/1000,.15);
  const setting=choice===fullId?ui.playbackSpeed.value:'1';
  if(setting==='auto'){
    const fast=Math.min(delta,Math.max(0,cycleResult.loadingDuration-elapsed)/60);
    elapsed+=fast*60+delta-fast;
  }else elapsed+=delta*Number(setting);
  last=now;
  const state=refresh();
  if(state.time>=state.duration){elapsed=state.duration;setPlaying(false);return;}
  frameRequest=requestAnimationFrame(step);
}
function choose(){
  setPlaying(false);
  choice=ui.scenario.value;
  elapsed=0;
  const meta=studies.find(s=>s.id===choice);
  ui.volumeOptions.hidden=choice!=='volume';
  ui.cycleOptions.hidden=choice!==fullId;
  ui.cycleNavigation.hidden=choice!==fullId;
  ui.sourceTag.textContent=isClosingStudy(choice)?'ENSAYO DE CIERRE':isGranular(choice)?'ENSAYO GRANULAR':choice==='volume'||choice===fullId?'MODELO VOLUMÉTRICO':'SOLIDWORKS';
  ui.scenarioDescription.textContent=meta.description;
  ui.scenarioFootnote.textContent=isClosingStudy(choice)?'Señales ideales de contacto y posición en Rapier3D. La presión hidráulica y la respuesta de sensores en polvo quedan por medir.':sourceNotes[choice];
  if(usesTrajectories(choice)&&!granularSamplers.has(choice)){
    const selected=choice;
    ui.phase.textContent=granularUnavailable.has(selected)?'Ensayo no disponible':'Cargando trayectorias';
    if(!granularRequests.has(selected)&&!granularUnavailable.has(selected)){
      const load=isClosingStudy(selected)?loadClosingStudy:loadGranularStudy;
      granularRequests.set(selected,load(selected).then(sampler=>{
        granularSamplers.set(selected,sampler);
        if(choice===selected)choose();
      }).catch(error=>{
        console.error(error);
        granularUnavailable.add(selected);
        if(choice===selected)choose();
      }));
    }
    ui.play.disabled=ui.seek.disabled=ui.reset.disabled=true;
    return;
  }
  ui.play.disabled=ui.seek.disabled=ui.reset.disabled=false;
  if(choice===fullId){
    cycleResult=fullCycleSummary(cycleOptions());
    stageButtons=cycleResult.stages.map(stage=>{
      const button=document.createElement('button');
      button.type='button';
      button.textContent=stage.label;
      button.dataset.stage=stage.id;
      button.addEventListener('click',()=>{setPlaying(false);elapsed=stage.startS;refresh();});
      return button;
    });
    ui.cycleMarks.replaceChildren(...stageButtons);
    updateCycleReview(cycleResult);
  }
  refresh();
}
ui.scenario.addEventListener('change',choose);
ui.timing.addEventListener('change',choose);
ui.flowCase.addEventListener('change',choose);
ui.feedRate.addEventListener('change',choose);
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
updateCycleReview(fullCycleSummary());
choose();
try{
  viewer=await createViewer(ui.viewport);
  viewer.setEdges(ui.edges.checked);
  viewer.setCut(ui.cut.checked);
  if(!usesTrajectories(choice)||granularSamplers.has(choice))refresh();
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
