export const GRANULAR_STUDY = Object.freeze({
  id:'granular',
  title:'Ensayo granular · 583 trozos',
  description:'583 trozos rígidos tras asentamiento con la compuerta cerrada. Compara lo que llega al cucharón con lo que se acumula en la garganta y el canal.',
});

export const R4_STUDY = Object.freeze({
  id:'r4',
  title:'R4 · descarga con transferencia inclinada',
  description:'Cucharón frontal de 3,30 m y transferencia corta. La prueba muestra el paso de los trozos y la retención que sigue en la garganta.',
});

export const R5_STUDY = Object.freeze({
  id:'r5',
  title:'R5 · nueva rampa · 454 trozos',
  description:'Carga parcial de 3.635 kg asentada con la compuerta cerrada. Las piedras que cruzan la rampa caen al cucharón plano de 3,30 m.',
});

export const R5_HIGH_LOAD = Object.freeze({
  id:'r5-583',
  title:'R5 · carga mayor · 583 trozos',
  description:'Carga parcial de 4.663 kg. Permite comparar el llenado y la retención con el ensayo de 454 trozos.',
});

export const isR5Study=(id)=>id===R5_STUDY.id||id===R5_HIGH_LOAD.id;

export const R6_STUDY=Object.freeze({
  id:'r6',
  title:'R6 · garganta con guías · 454 trozos',
  description:'La R6 dirige el carbón hacia el centro y limita la salida por los costados de la rampa. El ciclo conserva las carreras de ambas hojas.',
});
export const R6_HIGH_LOAD=Object.freeze({
  id:'r6-583',
  title:'R6 · garganta con guías · 583 trozos',
  description:'Carga de 4.663 kg para comparar la retención con la revisión anterior. La tolva arranca con el lecho asentado y las hojas cerradas.',
});
export const isR6Granular=(id)=>id===R6_STUDY.id||id===R6_HIGH_LOAD.id;

export const R7_STUDY=Object.freeze({
  id:'r7',
  title:'R7 · cassette interior y cierre · 454 piedras',
  description:'Lecho asentado con la compuerta cerrada. El cassette alimenta la garganta, la rastra despeja la salida y las hojas cierran cuando dejan de caer piedras.',
});
export const isR7Study=(id)=>id===R7_STUDY.id;
export const R9_STUDY=Object.freeze({
  id:'r9',
  title:'R9 · contención y cierre · 454 piedras',
  description:'La simulación muestra la llegada al cucharón, el material que queda en la tolva y la respuesta de la compuerta al terminar la purga.',
});
export const isR9Study=(id)=>id===R9_STUDY.id;

const baseUrl='./assets/documentos/';
const files={
  granular:['trayectorias-ensayo-granular.json','resultado-ensayo-granular.json'],
  r4:['trayectorias-r4.json','resultado-granular-r4.json'],
  r5:['trayectorias-r5.json','resultado-granular-r5.json'],
  'r5-583':['trayectorias-r5-583.json','resultado-granular-r5-583.json'],
  r6:['trayectorias-r6.json','resultado-granular-r6.json'],
  'r6-583':['trayectorias-r6-583.json','resultado-granular-r6-583.json'],
  r7:['trayectorias-r7.json','resultado-granular-r7.json'],
  r9:['trayectorias-r9.json','resultado-granular-r9.json'],
};
export async function loadGranularStudy(id='granular') {
  const [pos,report]=await Promise.all(
    files[id].map(async file=>{
      const response=await fetch(baseUrl+file);
      if(!response.ok)throw new Error('No se pudo leer '+file);
      return response.json();
    })
  );
  const frames=pos.frames, count=report.particles, duration=report.final.t;
  const assisted=isR7Study(id)||isR9Study(id), proof=report.drivenProof;
  const blockageTime=report.control?.blockage?.timeS ?? Infinity;
  if(frames.length<2||frames.some(frame=>frame.xyz.length!==count*3))throw new Error('Trayectorias incompletas.');
  const buffer=new Float32Array(count*3);
  function previousSample(samples,time) {
    let lo=0, hi=samples.length;
    while(lo+1<hi){
      const middle=(lo+hi)>>1;
      if(samples[middle].t<=time+1e-8)lo=middle;
      else hi=middle;
    }
    return lo;
  }
  return function sampleGranular(t) {
    const time=Math.max(0,Math.min(duration,t));
    const i=Math.min(previousSample(frames,time),frames.length-2);
    const [a,b]=[frames[i],frames[i+1]];
    const factor=Math.max(0,Math.min(1,(time-a.t)/(b.t-a.t)));
    for(let k=0;k<buffer.length;k++)buffer[k]=(a.xyz[k]+(b.xyz[k]-a.xyz[k])*factor)/1000;
    const frameIndex=previousSample(report.times,time);
    const accounting=report.times[frameIndex];
    const sampled=report.times[Math.min(report.times.length-1,frameIndex+1)];
    const interval=sampled.t-accounting.t;
    const alpha=interval>0?Math.min(1,(time-accounting.t)/interval):0;
    const progress=accounting.opening+(sampled.opening-accounting.opening)*alpha;
    const blocked=time>=blockageTime;
    let phase=time===0?'closed':blocked?'blocked':progress<.9999?'opening':time>=duration?'retained':'holding';
    if(assisted){
      const phaseEvent=proof.controlLog?.filter((event)=>event.t<=time).at(-1)?.state;
      if(time===0)phase='closed';
      else if(time<10.72)phase='opening';
      else if(proof.confirmedAt!=null&&time>=proof.confirmedAt)phase='cerrado-confirmado';
      else if(phaseEvent==='blocked'||(time===duration&&proof.heldByClearance?.length))phase='bloqueo-enclavado';
      else if(phaseEvent==='reverse')phase='revirtiendo';
      else if(phaseEvent==='retryWait')phase='esperando';
      else if(proof.started!=null&&time>=proof.started)phase='closing';
      else if(time>=proof.stoppedFlightsAt)phase='esperando';
      else if(time>=43)phase='purging';
      else phase='holding';
    }
    return {
      id,time,duration,phase,
      upperMm:470*progress,lowerMm:940*progress,openingMm:Math.max(0,Math.min(900,940*progress-25)),
      stones:[],grainPositions:buffer,
      grainTotal:count,grainHopper:accounting.hopper.n,grainChannel:accounting.channel.n,
      grainBucket:accounting.bucketBelowStrike.n+accounting.bucketHeap.n,grainOutside:accounting.outside.n,
      grainBucketKg:accounting.bucketBelowStrike.kg+accounting.bucketHeap.kg,
    };
  };
}
