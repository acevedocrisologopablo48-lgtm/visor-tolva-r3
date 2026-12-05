import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { isR5Study, isR6Granular, isR7Study, isR9Study } from './granular.js';
import { isClosingStudy } from './closing.js';

const relativeAsset = (name) => new URL('assets/model/' + name, document.baseURI).href;
const clamp = (x, min, max) => Math.min(max, Math.max(min,x));
const colors = { ink: 0x132b3d, coal: 0x34383b };
const fade = new THREE.Plane(new THREE.Vector3(-1,0,0), 0.035);

const poses = {
  iso: {direction:[7.3,4.6,8.5], target:[0,.8,.33], distance:9.7},
  front: {direction:[0,.65,9.0], target:[0,.92,.45], distance:9.3},
  side: {direction:[9,1.7,0], target:[0,.82,.32], distance:9.7},
  outlet: {direction:[3.3,2.25,5.4], target:[0,.70,1.36], distance:6.7},
};

function makeFill(positions, triangles, material) {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions,3));
  geometry.setIndex(triangles);
  const mesh = new THREE.Mesh(geometry,material);
  mesh.visible = false;
  mesh.frustumCulled = false;
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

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
    models = await Promise.all(['tolva-r3.glb','tolva-r4.glb','tolva-r5.glb','tolva-r6.glb','tolva-r7.glb','equipo-r7.glb',
      'tolva-r10.glb','equipo-r9.glb','refuerzo-r9.glb','contencion-r9.glb','cucharon.glb','cucharon-r5.glb','carbon.glb']
      .map(n=>loader.loadAsync(relativeAsset(n))));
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
  const [tolva,tolvaR4,tolvaR5,tolvaR6,tolvaR7,equipoR7,tolvaR10,equipoR9,refuerzoR9,contencionR9,cucharon,cucharonPlano,carbon]=models.map(model=>model.scene);
  const hoppers=[tolva,tolvaR4,tolvaR5,tolvaR6,tolvaR7,tolvaR10];
  hoppers.forEach(model=>setup(model));
  [equipoR7,equipoR9,refuerzoR9,contencionR9].forEach(model=>setup(model));
  [cucharon,cucharonPlano].forEach(model=>setup(model,.82));
  setup(carbon,.62);
  tolva.visible=tolvaR4.visible=tolvaR5.visible=tolvaR6.visible=tolvaR7.visible=equipoR7.visible=cucharon.visible=false;
  scene.add(...hoppers,equipoR7,equipoR9,refuerzoR9,contencionR9,cucharon,cucharonPlano);
  const driveMotion=new THREE.Group();
  const flightShape=new THREE.BoxGeometry(2.64,.17,.072);
  const flightMaterial=new THREE.MeshStandardMaterial({color:0xaa7036,roughness:.54,metalness:.24});
  const movingFlights=Array.from({length:5},()=>{
    const flight=new THREE.Mesh(flightShape,flightMaterial);
    driveMotion.add(flight);
    return flight;
  });
  setup(driveMotion,.85);
  scene.add(driveMotion);
  function moveDrive(time,equipment){
    const moving=time>=10.72&&time<51.975;
    driveMotion.visible=moving;
    for(const name of ['listones_aparcados','rastra_aparcada']){
      const part=equipment.getObjectByName(name);
      if(part)part.visible=!moving;
    }
    if(!moving)return;
    const floor=(z)=>z<0?.45-.775*z:z<.145?.45:.422-(z-.145)*.252/.640;
    for(let i=0;i<4;i++){
      const phase=(i*.34+(Math.min(time,43)-10.72)*.42)%1.282;
      const z=-1.292+phase, lift=Math.min(1,phase/.13,(.942-phase)/.17);
      const bar=movingFlights[i];
      bar.visible=phase<.942;
      bar.position.set(0,floor(z)+.17*lift-.085,z);
      bar.rotation.x=Math.atan(.775);
    }
    const rake=movingFlights[4], elapsed=time-10.72, q=elapsed%5.4;
    const park=elapsed>=Math.ceil((43-10.72)/5.4)*5.4+8.68;
    let z,y;
    if(park){z=.88;y=.95;}
    else if(q<.4){z=-.25;y=floor(z)+.085+.40*(1-q/.4);}
    else if(q<3){z=-.25+1.13*(q-.4)/2.6;y=floor(z)+.085;}
    else if(q<3.45){z=.88;y=floor(z)+.085+.58*(q-3)/.45;}
    else {z=.88-1.13*(q-3.45)/1.95;y=floor(z)+.085+.46;}
    rake.position.set(0,y,z);
  }
  const bucketHome=cucharon.position.z;
  const gates=hoppers.map(model=>[model.getObjectByName('hoja_superior'),model.getObjectByName('hoja_inferior')]);
  if(gates.some(pair=>pair.some(gate=>!gate))) {
    renderer.setAnimationLoop(null);
    renderer.dispose();
    observer.disconnect();
    renderer.domElement.remove();
    throw new Error('Faltan grupos móviles del modelo CAD');
  }
  const resting=gates.map(pair=>pair.map(gate=>gate.position.y));
  const stones=Array.from({length:5},()=>{
    const stone=carbon.clone(true);
    scene.add(stone);
    stone.visible=false;
    stone.traverse(n=>{if(n.isLineSegments)edgeLines.push(n);});
    return stone;
  });
  const stream=Array.from({length:14},(_,i)=>{
    const stone=carbon.clone(true);
    scene.add(stone);
    stone.visible=false;
    stone.scale.setScalar(.58+.13*(i%4));
    stone.traverse(n=>{if(n.isLineSegments)edgeLines.push(n);});
    return stone;
  });
  const incoming=carbon.clone(true);
  incoming.visible=false;
  scene.add(incoming);
  incoming.traverse(node=>{if(node.isLineSegments)edgeLines.push(node);});

  const coalMaterial=new THREE.MeshStandardMaterial({color:colors.coal,roughness:.89,metalness:.05,side:THREE.DoubleSide});
  clipMaterials.add(coalMaterial);
  const fill=makeFill(new Array(18).fill(0),
    [0,1,3,0,3,2,0,2,4,0,4,1,1,4,5,1,5,3,2,3,5,2,5,4],coalMaterial);
  const heap=makeFill(new Array(15).fill(0),
    [0,1,4,1,2,4,2,3,4,3,0,4,0,3,2,0,2,1],coalMaterial);
  scene.add(fill,heap);
  // A shallow layer of faceted rocks makes the bulk surface legible from above.
  const surfaceCount=160;
  const stoneShell=carbon.getObjectByProperty('isMesh',true);
  const surface=stoneShell ? new THREE.InstancedMesh(stoneShell.geometry,coalMaterial,surfaceCount) : null;
  const granularBed=stoneShell ? new THREE.InstancedMesh(stoneShell.geometry,coalMaterial,583) : null;
  const pebble=new THREE.Object3D();
  let previousHeight=-1;
  if(surface){
    surface.visible=false;
    surface.frustumCulled=false;
    surface.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    for(let i=0;i<surfaceCount;i++)surface.setColorAt(i,new THREE.Color().setScalar(.75+(i%9)*.043));
    scene.add(surface);
  }
  if(granularBed){
    granularBed.visible=false;
    granularBed.frustumCulled=false;
    granularBed.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    granularBed.castShadow=true;
    granularBed.receiveShadow=true;
    for(let i=0;i<granularBed.count;i++)granularBed.setColorAt(i,new THREE.Color().setScalar(.70+(i%13)*.037));
    scene.add(granularBed);
  }

  function update(state) {
    const revision=isR9Study(state.id)?5:isR7Study(state.id)?4:(isClosingStudy(state.id)||isR6Granular(state.id))?3:isR5Study(state.id)?2:state.id==='r4'?1:0;
    hoppers.forEach((model,i)=>{model.visible=i===revision;});
    gates[revision][0].position.y=resting[revision][0]+state.upperMm/1000;
    gates[revision][1].position.y=resting[revision][1]+state.lowerMm/1000;
    cucharon.visible=revision<2;
    cucharonPlano.visible=revision>=2;
    equipoR7.visible=revision===4;
    equipoR9.visible=refuerzoR9.visible=contencionR9.visible=revision===5;
    driveMotion.visible=false;
    if(revision>=4)moveDrive(state.time,revision===5?equipoR9:equipoR7);
    if(granularBed){
      granularBed.visible=Boolean(state.grainPositions);
      if(granularBed.visible){
        granularBed.count=state.grainPositions.length/3;
        for(let i=0;i<granularBed.count;i++){
          pebble.position.fromArray(state.grainPositions,i*3);
          pebble.rotation.set(0,2.39996*i,0);
          pebble.scale.setScalar(1);
          pebble.updateMatrix();
          granularBed.setMatrixAt(i,pebble.matrix);
        }
        granularBed.instanceMatrix.needsUpdate=true;
      }
    }
    for(let i=0;i<stones.length;i++){
      const rock=state.stones[i], target=stones[i];
      target.visible=Boolean(rock);
      if(rock) {
        target.position.fromArray(rock.position);
        if(rock.quaternion)target.quaternion.fromArray(rock.quaternion);
        else target.rotation.set(.32*i+.5*state.time,.82*i+.25*state.time,.19*i);
      }
    }
    const h=clamp(state.fillHeightM ?? 0,0,1.55);
    const full=state.id==='full-cycle';
    const bulk=state.id==='volume'||full;
    const transfer=state.changeProgress;
    const movingBucket=full&&transfer!=null;
    const movement=movingBucket?Math.sin(Math.PI*clamp(transfer,0,1))*3:0;
    cucharon.position.z=bucketHome+movement-(revision===1 ? .220 : 0);
    const feedPeriod=state.feedCadenceS ?? 1;
    const fallTime=Math.sqrt(5/9.81);
    const impactAge=state.time%feedPeriod;
    incoming.visible=full&&state.feedEnabled&&impactAge<fallTime;
    if(incoming.visible){
      const impactY=Math.max(.45+.775*.69,.45+h);
      incoming.position.set(.08*Math.sin(Math.floor(state.time/feedPeriod)*2.6),impactY+2.5-4.905*impactAge**2,-.69);
      incoming.rotation.set(state.time*1.1,.5,state.time*1.4);
    }
    fill.visible=bulk&&h>.015;
    if(fill.visible){
      const width=1.9+.85*h/1.55-.026, y=.448+h, depth=-h/.775+.009;
      const p=fill.geometry.getAttribute('position');
      p.array.set([-1.875,.46,.002,1.875,.46,.002,-width,y,.002,width,y,.002,-width,y,depth,width,y,depth]);
      p.needsUpdate=true;
      fill.geometry.computeVertexNormals();
    }
    if(surface){
      surface.visible=bulk&&h>.18;
      if(surface.visible&&Math.abs(previousHeight-h)>.006){
        previousHeight=h;
        const availableDepth=h/.775-.185;
        const availableWidth=1.9+.85*h/1.55-.14;
        surface.count=Math.min(surfaceCount,Math.ceil(35+55*availableDepth));
        for(let i=0;i<surface.count;i++){
          const px=(i*.61803398875)%1, pz=(i*.41421356237)%1;
          pebble.position.set((px*2-1)*availableWidth,.428+h,-.085-pz*availableDepth);
          pebble.rotation.set(.3*i,.9*i,.65*i);
          pebble.scale.setScalar(.58+(i%7)*.07);
          pebble.updateMatrix();
          surface.setMatrixAt(i,pebble.matrix);
        }
        surface.instanceMatrix.needsUpdate=true;
      }
    }
    const v=movingBucket&&transfer>=.5?0:(state.bucketM3 ?? 0);
    heap.visible=bulk&&v>.05;
    heap.position.z=movement;
    if(heap.visible){
      const peak=.20+Math.pow(v/5,.85)*.92, x=.56+Math.sqrt(v/5)*.94;
      const p=heap.geometry.getAttribute('position');
      p.array.set([-x,.115,1.27,x,.115,1.27,x,.115,2.49,-x,.115,2.49,.15,peak,2.04]);
      p.needsUpdate=true;
      heap.geometry.computeVertexNormals();
    }
    for(let i=0;i<stream.length;i++){
      const rock=stream[i];
      const amount=Math.max(state.flowM3s ?? 0,(state.inFlightM3 ?? 0)*2);
      rock.visible=bulk&&i<Math.ceil(clamp(amount*13,0,14));
      if(rock.visible) {
        const q=(state.time*2.3+i*.167)%1;
        const x=Math.sin((i+1)*93.4)*1.25;
        rock.position.set(x,.465+.075*(i%3)-.34*q*q,.91+.60*q);
        rock.rotation.set(q*3+x,i*.4,q*6);
      }
    }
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
