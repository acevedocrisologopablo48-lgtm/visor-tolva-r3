const caseIds=['empty','free-center','free-left','held-center'];
const titles=['En vacío','Piedra libre en el centro','Piedra próxima al lateral','Bloqueo persistente'];
export const closingStudies=caseIds.map((id,i)=>({
  id:'closing-'+id,
  title:'R6 · cierre · '+titles[i],
  description:'Último tramo del descenso de las hojas. El control simulado comprueba la zona de caída antes de reintentar.',
}));
export const isClosingStudy=(id)=>id.startsWith('closing-');

let dataset;
export async function loadClosingStudy(id){
  dataset??=fetch('./assets/documentos/animacion-cierre-r6.json').then(response=>{
    if(!response.ok)throw Error('Trayectorias R6 no disponibles');
    return response.json();
  }).catch(error=>{dataset=null;throw error;});
  const data=await dataset;
  const {frames,durationS}=data.scenarios.find(s=>s.id===id.slice(8));
  return (t)=>{
    const time=Math.min(Math.max(0,t),durationS);
    const i=Math.min(Math.floor(time*data.sampleHz),frames.length-2);
    const a=frames[i],b=frames[i+1];
    const ratio=Math.min(1,Math.max(0,(time-a.t)/(b.t-a.t)));
    const frame=time>=durationS?frames.at(-1):a;
    const gap=Math.max(0,1000*((time>=durationS?frame.lowerEdgeY:a.lowerEdgeY+(b.lowerEdgeY-a.lowerEdgeY)*ratio)-.422));
    return {
      id,time,duration:durationS,phase:frame.state,
      openingMm:gap,lowerMm:gap,upperMm:gap/2,
      fallZoneClear:frame.fallZoneClear,feedEnabled:frame.feedPermit,
      stones:a.stones.map(([point,quaternion],j)=>({
        position:point.map((v,k)=>v+(b.stones[j][0][k]-v)*ratio),
        quaternion:ratio<.5?quaternion:b.stones[j][1],
      })),
    };
  };
}
