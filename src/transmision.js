import * as THREE from 'three';

const pitch = .0254;
const links = 104;
const teeth = [45,19];
const radii = teeth.map(n => pitch/(2*Math.sin(Math.PI/n)));
const centres = [2.6352,1.72688];
const depth = .770;

export const driveRatios = {
  'pinon-motriz':45/19,
  'polea-reductor':45/19*90,
  'polea-motor':45/19*90*190/125,
};

export function chainPath() {
  const [upper,lower] = centres;
  const [large,small] = radii;
  const tangent = Math.acos(-(large-small)/(upper-lower));
  const points = [];
  for (const [centre,radius,start,end] of [[upper,large,-tangent,tangent],[lower,small,tangent,2*Math.PI-tangent]]) {
    for (let i=0;i<=56;i++) {
      const a=start+(end-start)*i/56;
      points.push(new THREE.Vector3(2.560,centre+radius*Math.cos(a),depth+radius*Math.sin(a)));
    }
  }
  return createPath(points);
}

function createPath(points) {
  const path = new THREE.CurvePath();
  points.forEach((p,i)=>path.add(new THREE.LineCurve3(p,points[(i+1)%points.length])));
  return path;
}

export function createChain() {
  const path=chainPath();
  const total=path.getLength();
  const group=new THREE.Group();
  group.name='Cadena dúplex ANSI 80';
  const steel=new THREE.MeshStandardMaterial({color:0x344252,metalness:.42,roughness:.38,clipShadows:true});
  const pins=new THREE.MeshStandardMaterial({color:0x9ba7ac,metalness:.55,roughness:.42,clipShadows:true});
  const plates=new THREE.InstancedMesh(new THREE.BoxGeometry(.0034,.023,.013),steel,4*links);
  const rollers=new THREE.InstancedMesh(new THREE.CylinderGeometry(.00794,.00794,.014,10).rotateZ(Math.PI/2),pins,2*links);
  for(const mesh of [plates,rollers]) {
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    mesh.frustumCulled=false;
    mesh.castShadow=true;
    mesh.receiveShadow=true;
    group.add(mesh);
  }
  const target=new THREE.Object3D();
  const xAxis=new THREE.Vector3(1,0,0);
  const point=new THREE.Vector3(), next=new THREE.Vector3();
  const fraction=x=>((x%1)+1)%1;
  const plateRows=[-.023,-.006,.006,.023];
  function update(angle) {
    const travel=angle*teeth[0]*pitch/(2*Math.PI);
    for(let i=0;i<links;i++) {
      const start=fraction(i/links+travel/total);
      point.copy(path.getPoint(start));
      next.copy(path.getPoint(fraction(start+1/links)));
      target.quaternion.identity();
      for(let j=0;j<2;j++) {
        target.position.copy(point);
        target.position.x+=j===0?-.01465:.01465;
        target.updateMatrix();
        rollers.setMatrixAt(i*2+j,target.matrix);
      }
      target.quaternion.setFromAxisAngle(xAxis,Math.atan2(next.z-point.z,next.y-point.y));
      for(let j=0;j<4;j++) {
        target.position.copy(point).lerp(next,.5);
        target.position.x+=plateRows[j];
        target.updateMatrix();
        plates.setMatrixAt(i*4+j,target.matrix);
      }
    }
    plates.instanceMatrix.needsUpdate=rollers.instanceMatrix.needsUpdate=true;
  }
  update(0);
  return {group,update,materials:[steel,pins]};
}
