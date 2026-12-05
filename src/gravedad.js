async function json(name) {
  const response=await fetch('./assets/documentos/'+name);
  if(!response.ok)throw new Error('No se pudo leer '+name);
  return response.json();
}
function previous(rows,time) {
  let first=0, last=rows.length;
  while(first+1<last){
    const middle=(first+last)>>1;
    if(rows[middle].t<=time)first=middle;
    else last=middle;
  }
  return Math.min(first,rows.length-2);
}
function interpolate(a,b,t) {
  return a.t===b.t?0:Math.max(0,Math.min(1,(t-a.t)/(b.t-a.t)));
}
export async function loadGravityStudy() {
  const [{frames},report]=await Promise.all([json('trayectorias-r11.json'),json('resultado-gravedad-r11.json')]);
  const {particles,sumMassKg:initialKg,times}=report;
  if(!Array.isArray(frames)||frames.length<2||!Array.isArray(times)||times.length<2||
     !Number.isInteger(particles)||particles<1||frames.some(frame=>frame.xyz.length!==particles*3)){
    throw new Error('Ensayo de gravedad incompleto');
  }
  const duration=times.at(-1).t;
  const grains=new Float32Array(particles*3);
  const blockedAt=report.control?.blockage?.timeS ?? Infinity;
  const confirmedAt=report.verification?.confirmedAt ?? Infinity;
  const states={
    abriendo:'opening', 'descarga gravitatoria':'holding', esperando:'esperando',
    cerrando:'closing', bloqueado:'bloqueo-enclavado', cerrado:'cerrado-confirmado',
    revirtiendo:'revirtiendo',
  };
  function phaseAt(row,time) {
    if(time===0)return 'closed';
    if(time>=confirmedAt)return 'cerrado-confirmado';
    if(time>=blockedAt)return 'bloqueo-enclavado';
    return states[row.controlState] ?? row.controlState;
  }
  const bucketKg=row=>row.bucketBelowStrike.kg+row.bucketHeap.kg;
  const final=times.at(-1);
  const result={phase:phaseAt(final,duration),bucketKg:bucketKg(final),outside:final.outside.n,initialKg};
  function sample(requestedTime) {
    const time=Math.max(0,Math.min(duration,requestedTime));
    const frameIndex=previous(frames,time);
    const a=frames[frameIndex], b=frames[frameIndex+1], fraction=interpolate(a,b,time);
    for(let i=0;i<grains.length;i++)grains[i]=(a.xyz[i]+(b.xyz[i]-a.xyz[i])*fraction)/1000;
    const i=previous(times,time);
    const start=times[i], next=times[i+1];
    const accounting=time>=next.t?next:start;
    const progress=start.opening+(next.opening-start.opening)*interpolate(start,next,time);
    return {
      time,duration,phase:phaseAt(accounting,time),grains,upperMm:470*progress,lowerMm:940*progress,
      openingMm:Math.min(900,Math.max(0,940*progress-25)),
      hopper:accounting.hopper.n,channel:accounting.channel.n,bucketKg:bucketKg(accounting),outside:accounting.outside.n,
    };
  }
  return {result,sample};
}
