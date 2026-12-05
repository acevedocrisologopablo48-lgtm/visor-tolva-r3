import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

const relativeAsset = (name) => new URL('assets/model/' + name, document.baseURI).href;
const clamp = (x, min, max) => Math.min(max, Math.max(min,x));
const colors = { ink: 0x132b3d, coal: 0x34383b };
const fade = new THREE.Plane(new THREE.Vector3(-1,0,0), 0.035);

const poses = {
  iso: {direction:[7.3,4.6,8.5], target:[0,.8,.33], distance:9.7},
  front: {direction:[0,.65,9.0], target:[0,.92,.45], distance:9.3},
  side: {direction:[9,1.7,0], target:[0,.82,.32], distance:9.7},
  outlet: {direction:[4.3,7.0,4.8], target:[0,.83,.28], distance:9.7},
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
  controls.minDistance = 2.55;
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

  let preset = 'iso', cut = false;
  let moving = null;
  function adjust(reset = false) {
    const w=Math.max(parent.clientWidth,1),h=Math.max(parent.clientHeight,1);
    camera.aspect=w/h;
    camera.updateProjectionMatrix();
    renderer.setSize(w,h,false);
    if(reset) setCamera(preset,true);
  }
  function setCamera(name, immediate = false) {
    const cfg=poses[name] || poses.iso;
    preset=name;
    const target=new THREE.Vector3(...cfg.target);
    const aspectFactor=camera.aspect<1.16 ? Math.min(1.65,1.16/camera.aspect) : 1;
    const end=new THREE.Vector3(...cfg.direction).normalize().multiplyScalar(cfg.distance*aspectFactor).add(target);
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
    models = await Promise.all(['tolva-r11.glb','cucharon-r5.glb','carbon.glb']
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
        if(!hasBuiltEdges && node.geometry) generated.push(node);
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
  setup(hopper);
  setup(bucket,.82);
  scene.add(hopper,bucket);
  const gates=['hoja_superior','hoja_inferior'].map(name=>hopper.getObjectByName(name));
  const stone=coal.getObjectByProperty('isMesh',true);
  if(gates.some(gate=>!gate)||!stone) {
    renderer.setAnimationLoop(null);
    renderer.dispose();
    observer.disconnect();
    renderer.domElement.remove();
    throw new Error('Faltan geometrías para reproducir el ciclo');
  }
  const resting=gates.map(gate=>gate.position.y);
  const material=new THREE.MeshStandardMaterial({color:colors.coal,roughness:.89,metalness:.05,side:THREE.DoubleSide});
  clipMaterials.add(material);
  let bed=null;
  const pebble=new THREE.Object3D();

  function update(state) {
    gates[0].position.y=resting[0]+state.upperMm/1000;
    gates[1].position.y=resting[1]+state.lowerMm/1000;
    if(!state.grains){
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
  function setCut(enabled) {
    cut=enabled;
    for(const material of clipMaterials) {
      material.clippingPlanes = cut ? [fade] : null;
      material.needsUpdate=true;
    }
    if (cut) setCamera('side');
  }

  return {update,setCamera,setCut,setEdges,resize:adjust};
}
