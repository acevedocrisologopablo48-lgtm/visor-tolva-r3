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

const baseUrl='./assets/documentos/';
export async function loadGranularStudy(id='granular') {
  const r4=id===R4_STUDY.id;
  const [pos,report]=await Promise.all(
    (r4?['trayectorias-r4.json','resultado-granular-r4.json']:
      ['trayectorias-ensayo-granular.json','resultado-ensayo-granular.json']).map(async file=>{
      const response=await fetch(baseUrl+file);
      if(!response.ok)throw new Error('No se pudo leer '+file);
      return response.json();
    })
  );
  const frames=pos.frames, count=report.particles, duration=report.final.t;
  if(frames.length<2||frames.some(frame=>frame.xyz.length!==count*3))throw new Error('Trayectorias incompletas.');
  const buffer=new Float32Array(count*3);
  return function sampleGranular(t) {
    const time=Math.max(0,Math.min(duration,t));
    let i=Math.floor(time/pos.frameDt);
    i=Math.min(i,frames.length-2);
    const [a,b]=[frames[i],frames[i+1]];
    const factor=Math.max(0,Math.min(1,(time-a.t)/(b.t-a.t)));
    for(let k=0;k<buffer.length;k++)buffer[k]=(a.xyz[k]+(b.xyz[k]-a.xyz[k])*factor)/1000;
    const accounting=report.times[Math.min(report.times.length-1,Math.floor(time+1e-8))];
    const progress=Math.min(time/10.72,1);
    return {
      id,time,duration,phase:time===0?'closed':time<10.72?'opening':time>=duration?'retained':'holding',
      upperMm:470*progress,lowerMm:940*progress,openingMm:Math.max(0,Math.min(900,940*progress-25)),
      stones:[],grainPositions:buffer,
      grainTotal:count,grainHopper:accounting.hopper.n,grainChannel:accounting.channel.n,
      grainBucket:accounting.bucketBelowStrike.n+accounting.bucketHeap.n,grainOutside:accounting.outside.n,
    };
  };
}
