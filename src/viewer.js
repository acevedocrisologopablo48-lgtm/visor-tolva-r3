import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { STROKE_MM } from './maniobras.js';
import { createChain, driveRatios } from './transmision.js';

const relativeAsset = (name) => new URL('assets/model/' + name, document.baseURI).href;
const clamp = (x, min, max) => Math.min(max, Math.max(min,x));
const colors = { ink: 0x132b3d, coal: 0x34383b };
const fade = new THREE.Plane(new THREE.Vector3(-1,0,0), 0.035);
const worldUp = new THREE.Vector3(0,1,0);
const linerOffset = [0,2.05,-.52];
const anchorOffset = [0,-.46,0];
// Desplazamientos en metros que mantienen cerca la tornillería de su conjunto.
const assemblyOffsets = {
  1:[0,-.32,-.37], 2:[0,-.33,-.37], 3:linerOffset, 4:[.63,.23,.15], 5:[1.05,.14,-.27],
  6:[0,-.10,1.95], 7:[1,.29,.34], 8:[.92,.48,1.36], 9:[.73,.44,.87],
  10:[1.37,1.2,.12], 11:[-1.37,1.2,.12], 12:[1.73,-.11,1.04], 13:[1.69,.96,1.25],
  14:[1.94,1.29,.12], 15:[-1.94,1.29,.12], 16:[.50,1.24,.12],
  17:[1.22,.03,.60], 18:[1.34,.61,1.17], 19:[2.36,1.21,.12], 20:[-2.36,1.21,.12],
  21:[1.01,.58,.76], 22:[-1.01,.58,.76], 23:[1.82,-.10,.79], 24:[-1.82,-.10,.79],
  25:[1.82,.73,.79], 26:[-1.82,.73,.79], 27:[2.58,.40,.81], 28:[2.76,.49,.98],
  29:linerOffset, 30:anchorOffset, 31:anchorOffset, 32:linerOffset, 33:linerOffset,
  34:linerOffset, 35:anchorOffset, 36:[1.21,.42,-.32],
  37:[.47,.42,0], 38:[.52,.65,.40], 39:[.79,-.12,.75], 40:[.65,-.36,-.35],
  41:[.28,-.28,-.28], 42:[1.42,.11,.90], 43:[.84,.38,1.36],
  44:[.68,.57,.24], 45:[.68,.31,.74], 46:[1.1,.2,.79],
  47:[.50,.18,.42], 48:[.03,-.17,0], 49:[0,-.75,0],
  50:[1.10,.28,.79], 51:[0,-.75,0],
  52:[1.03,.23,.22], 53:[.60,.30,-.30], 56:[.72,.06,.54],
};

function separationVector({module, section, side}) {
  if (module === 2 && section === 'cuba') return new THREE.Vector3(0,.96,-.35);
  if (module === 27 && side === 0) return new THREE.Vector3(-1.05,1.55,3.45);
  const [x,y,z] = assemblyOffsets[module] ?? [0,0,0];
  return new THREE.Vector3(x*(side || 1),y,z);
}

function fitDistance(box, target, direction, camera) {
  const vertical = Math.tan(THREE.MathUtils.degToRad(camera.fov/2));
  const horizontal = vertical*camera.aspect;
  const right = new THREE.Vector3().crossVectors(worldUp,direction).normalize();
  const up = new THREE.Vector3().crossVectors(direction,right);
  let distance=0;
  for (const x of [box.min.x,box.max.x]) {
    for (const y of [box.min.y,box.max.y]) {
      for (const z of [box.min.z,box.max.z]) {
        const delta = new THREE.Vector3(x,y,z).sub(target);
        const padding = Math.max(Math.abs(delta.dot(right))/horizontal, Math.abs(delta.dot(up))/vertical);
        distance=Math.max(distance, delta.dot(direction)+1.13*padding);
      }
    }
  }
  return distance;
}

const poses = {
  iso: {direction:[7.3,5.2,8.5], target:[0,1.77,.30], distance:11.8},
  front: {direction:[0,.75,9.0], target:[0,1.77,.38], distance:11.5},
  side: {direction:[9,1.7,0], target:[0,1.72,.48], distance:11.9},
  outlet: {direction:[3.4,8.0,6.3], target:[0,1.77,.27], distance:11.9},
  drive: {direction:[8,2.1,4.0], target:[2.67,1.83,.70], distance:5.1},
  frame: {direction:[-7,2,-7], target:[0,1.05,-.62], distance:10.2},
  joint: {direction:[-1.3,3.2,8], target:[-1.57,2.10,.45], distance:.89},
  brakes: {direction:[-8,1.3,-1.5], target:[-1.91,2.46,.51], distance:3.8},
};

export async function createViewer(parent) {
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(36,1,.065,80);
  const renderer = new THREE.WebGLRenderer({antialias:true,alpha:true});
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1,1.65));
  renderer.setClearColor(0xcedeea,0);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.25;
  renderer.localClippingEnabled = true;
  parent.append(renderer.domElement);

  const controls = new OrbitControls(camera,renderer.domElement);
  controls.enableDamping = true;
  controls.dampingFactor = .08;
  controls.minDistance = .45;
  controls.maxDistance = 25;
  controls.maxPolarAngle = Math.PI * .51;
  controls.zoomSpeed = .90;
  controls.enablePan = true;
  controls.panSpeed = .75;

  const ambient = new THREE.HemisphereLight(0xf0f7ff,0x6b7d90,2.05);
  const main = new THREE.DirectionalLight(0xfff6e6,2.75);
  main.position.set(-5.4,9.8,6);
  main.castShadow = true;
  main.shadow.mapSize.set(1536,1536);
  Object.assign(main.shadow.camera,{near:.25,far:27,left:-6,right:6,top:6,bottom:-6});
  main.shadow.normalBias = .026;
  main.shadow.bias = -.00021;
  main.shadow.radius = 3;
  const rim = new THREE.DirectionalLight(0xcfe8ff,1.05);
  rim.position.set(3,4,-6);
  scene.add(ambient,main,rim);

  const shadowFloor = new THREE.Mesh(new THREE.PlaneGeometry(58,58),new THREE.ShadowMaterial({opacity:.23}));
  shadowFloor.rotation.x=-Math.PI/2;
  shadowFloor.position.y=-.012;
  shadowFloor.receiveShadow=true;
  scene.add(shadowFloor);
  const grid = new THREE.GridHelper(42,84,0x658299,0x87a6bb);
  grid.position.y=-.010;
  grid.material.transparent = true;
  grid.material.opacity=.30;
  scene.add(grid);

  let preset = 'iso', exploded = false;
  const explodedBounds = new THREE.Box3();
  let moving = null;
  function adjust(reset = false) {
    const w=Math.max(parent.clientWidth,1),h=Math.max(parent.clientHeight,1);
    camera.aspect=w/h;
    camera.updateProjectionMatrix();
    renderer.setSize(w,h,false);
    if(reset || exploded) setCamera(preset,true);
  }
  function setCamera(name, immediate = false) {
    const cfg=poses[name] || poses.iso;
    preset=name;
    const direction = new THREE.Vector3(...cfg.direction).normalize();
    const target=exploded ? explodedBounds.getCenter(new THREE.Vector3()) : new THREE.Vector3(...cfg.target);
    if(name==='joint' && !exploded) {
      jointOffset=gates[0]?.position.y || 0;
      target.y+=jointOffset;
    }
    const aspectFactor=camera.aspect<1.16 ? Math.min(1.65,1.16/camera.aspect) : 1;
    const distance=exploded ? fitDistance(explodedBounds,target,direction,camera) : cfg.distance*aspectFactor;
    controls.maxDistance=Math.max(25,distance*1.3);
    const end=direction.multiplyScalar(distance).add(target);
    if(immediate){ camera.position.copy(end);controls.target.copy(target);controls.update();moving=null;return;}
    moving={from:camera.position.clone(),fromTarget:controls.target.clone(),end,target,begin:performance.now()};
  }
  function frame(now) {
    if (moving) {
      const raw=clamp((now-moving.begin)/380,0,1), t=raw*raw*(3-2*raw);
      camera.position.lerpVectors(moving.from,moving.end,t);
      controls.target.lerpVectors(moving.fromTarget,moving.target,t);
      if(raw>=1)moving=null;
    }
    controls.update();
    renderer.render(scene,camera);
  }
  controls.addEventListener('start',()=>{moving=null;});
  const observer = new ResizeObserver(()=>adjust(false));
  observer.observe(parent);
  adjust(true);
  renderer.setAnimationLoop(frame);

  const loader = new GLTFLoader();
  let models;
  try {
    models = await Promise.all(['tolva-r25.glb?v=taller','cucharon-r20-00.glb','carbon.glb']
      .map(name=>loader.loadAsync(relativeAsset(name))));
  } catch(error) {
    renderer.setAnimationLoop(null);
    renderer.dispose();
    observer.disconnect();
    renderer.domElement.remove();
    throw error;
  }

  const clipMaterials = new Set();
  const edgeLines = [];
  function surfaceMaterial(material) {
    material.roughness = Math.max(material.roughness ?? .58,.48);
    material.metalness = Math.min(material.metalness ?? .18,.34);
    material.polygonOffset=true;
    material.polygonOffsetFactor=1;
    material.polygonOffsetUnits=1;
    material.clipShadows=true;
    clipMaterials.add(material);
  }
  function setup(model, opacity=.85) {
    const hasBuiltEdges = Boolean(model.getObjectByProperty('isLineSegments',true));
    const generated=[];
    model.traverse(node=>{
      if(node.isMesh){
        node.castShadow=true;
        node.receiveShadow=true;
        (Array.isArray(node.material)?node.material:[node.material]).forEach(surfaceMaterial);
        if(!hasBuiltEdges && node.geometry && node.userData.outlines!==false) generated.push(node);
      }
      if(node.isLineSegments || node.userData.cadEdges){
        if(node.material){
          node.material.color.setHex(colors.ink);
          node.material.transparent=true;
          node.material.opacity=opacity;
          clipMaterials.add(node.material);
        }
        edgeLines.push(node);
      }
    });
    for(const node of generated){
      const material=new THREE.LineBasicMaterial({color:colors.ink,transparent:true,opacity});
      const lines=new THREE.LineSegments(new THREE.EdgesGeometry(node.geometry,24),material);
      node.add(lines);
      lines.name='Aristas';
      edgeLines.push(lines);
      clipMaterials.add(material);
    }
  }
  const [hopper,bucket,coal]=models.map(model=>model.scene);
  const driven=hopper.children.filter(mesh=>mesh.userData.role==='driven');
  const marks=new THREE.MeshStandardMaterial({color:0xffb646,roughness:.5});
  for(const mesh of driven.filter(node=>node.userData.drive==='salida-motorreductor')) {
    const mark=new THREE.Mesh(new THREE.BoxGeometry(.004,.024,.009),marks);
    mark.position.set(2.997,.104,0);
    mesh.add(mark);
  }
  setup(hopper);
  setup(bucket,.82);
  const bucketMesh=bucket.getObjectByProperty('isMesh',true);
  const pivot=new THREE.Vector3(0,.045,1.40);
  bucketMesh.position.sub(pivot);
  const receiver=new THREE.Group();
  receiver.add(bucket);
  scene.add(hopper,receiver);
  const gates=hopper.children.filter(mesh=>mesh.userData.role==='moving');
  const bufferTips=hopper.children.filter(mesh=>mesh.userData.role==='buffer');
  const transmission=hopper.children.filter(mesh=>mesh.userData.role==='rotating');
  const chain=createChain();
  chain.materials.forEach(material=>clipMaterials.add(material));
  hopper.add(chain.group);
  chain.group.userData.module=38;
  const parts = [...hopper.children].map(mesh=>{
    const offset = separationVector(mesh.userData.cover ? {...mesh.userData,module:42} : mesh.userData);
    const bounds = new THREE.Box3().setFromObject(mesh);
    if (mesh.userData.role==='moving') bounds.max.y+=STROKE_MM/1000;
    if (mesh.userData.role==='rotating') bounds.expandByScalar(.055);
    const foundation = [49,51].includes(mesh.userData.module);
    if (!foundation) explodedBounds.union(bounds).union(bounds.clone().translate(offset));
    const carrier = new THREE.Group();
    hopper.add(carrier);
    carrier.add(mesh);
    if (foundation) carrier.visible = false;
    const id = mesh.userData.module;
    const guard = Boolean(mesh.userData.cover) || [27,28,42,43].includes(id);
    const stage = guard ? 6 : [31,35,48,49,51].includes(id) ? 1
      : [1,2,36,41].includes(id) ? 2 : [3,29,32,33,34].includes(id) ? 3
      : [4,5,6,7,8,18,21,22,44,45,46,47,50].includes(id) ? 4 : 5;
    return {carrier, offset, foundation, guard, stage};
  });
  const stone=coal.getObjectByProperty('isMesh',true);
  if(gates.length===0||transmission.length===0||!stone) {
    renderer.setAnimationLoop(null);
    renderer.dispose();
    observer.disconnect();
    renderer.domElement.remove();
    throw new Error('Faltan geometrías para reproducir el ciclo');
  }
  const material=new THREE.MeshStandardMaterial({color:colors.coal,roughness:.89,metalness:.05,side:THREE.DoubleSide});
  clipMaterials.add(material);
  let bed=null;
  let nominalFill=null;
  const pebble=new THREE.Object3D();
  const bucketVertices=bucketMesh.geometry.getAttribute('position');

  function moveBucket(degrees, advanceM) {
    const angle=THREE.MathUtils.degToRad(degrees);
    const sine=Math.sin(angle),cosine=Math.cos(angle);
    let lowest=Infinity;
    for(let i=0;i<bucketVertices.count;i++) {
      const depth=cosine*(bucketVertices.getY(i)-pivot.y)-sine*(bucketVertices.getZ(i)-pivot.z);
      lowest=Math.min(lowest,depth);
    }
    receiver.rotation.x=angle;
    receiver.position.set(0,-lowest,pivot.z+advanceM);
  }

  let jointOffset = 0;
  function update(state) {
    const travel=state.travelMm/1000;
    if (preset === 'joint' && !exploded && !moving) {
      controls.target.y+=travel-jointOffset;
      camera.position.y+=travel-jointOffset;
      jointOffset=travel;
    }
    const theta=travel/.080;
    gates.forEach(gate=>{gate.position.y=travel;});
    bufferTips.forEach(tip=>{tip.position.y=Math.min(.0486,travel);});
    transmission.forEach(group=>{group.rotation.x=theta;});
    driven.forEach(node=>{node.rotation.x=theta*driveRatios[node.userData.drive];});
    chain.update(theta);
    moveBucket(state.angle,state.advanceM);
    const fill = state.coalStart?.fillMesh;
    if (fill && !nominalFill) {
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute('position',new THREE.Float32BufferAttribute(fill.xyz,3));
      geometry.setIndex(fill.tris);
      geometry.computeVertexNormals();
      nominalFill = new THREE.Mesh(geometry,material);
      nominalFill.castShadow = nominalFill.receiveShadow = true;
      scene.add(nominalFill);
    }
    if (nominalFill) nominalFill.visible = Boolean(fill) && !exploded;
    if(!state.grains || exploded){
      if(bed)bed.visible=false;
      return;
    }
    const count=state.grains.length/3;
    if(!bed||bed.count!==count){
      if(bed){scene.remove(bed);bed.dispose();}
      bed=new THREE.InstancedMesh(stone.geometry,material,count);
      bed.frustumCulled=false;
      bed.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      bed.castShadow=true;
      bed.receiveShadow=true;
      for(let i=0;i<count;i++)bed.setColorAt(i,new THREE.Color().setScalar(.70+(i%13)*.037));
      scene.add(bed);
    }
    bed.visible=true;
    for(let i=0;i<count;i++){
      pebble.position.fromArray(state.grains,3*i);
      pebble.rotation.set(0,2.39996*i,0);
      pebble.updateMatrix();
      bed.setMatrixAt(i,pebble.matrix);
    }
    bed.instanceMatrix.needsUpdate=true;
  }

  function setEdges(visible) { for(const lines of edgeLines)lines.visible=visible; }
  function setCut(enabled, focus = true) {
    for(const material of clipMaterials) {
      material.clippingPlanes = enabled ? [fade] : null;
      material.needsUpdate=true;
    }
    if (enabled && focus) setCamera('side');
  }

  function setExplosion(enabled, amount) {
    for (const {carrier,offset} of parts) carrier.position.copy(offset).multiplyScalar(enabled ? amount : 0);
    if (enabled === exploded) return;
    exploded=enabled;
    receiver.visible=!enabled;
    shadowFloor.visible=!enabled;
    if (enabled && bed) bed.visible=false;
    if (enabled && nominalFill) nominalFill.visible=false;
    setCamera(preset);
  }

  function showAssembly(stage, showGuards, showBase) {
    receiver.visible = !stage;
    shadowFloor.visible = !stage;
    if (stage && bed) bed.visible=false;
    if (stage && nominalFill) nominalFill.visible=false;
    for (const part of parts) {
      part.carrier.visible = stage ? part.stage <= stage :
        part.guard ? showGuards : part.foundation ? showBase : true;
    }
  }
  function setGuards(visible) {
    for (const {carrier,guard} of parts) if (guard) carrier.visible=visible;
  }

  function setFoundation(visible) {
    for (const {carrier,foundation} of parts) if (foundation) carrier.visible=visible;
  }

  return {update,setCamera,setCut,setEdges,setExplosion,setGuards,setFoundation,showAssembly,resize:adjust};
}
