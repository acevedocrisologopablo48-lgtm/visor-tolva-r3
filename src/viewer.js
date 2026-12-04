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
    models = await Promise.all(['tolva-r3.glb','cucharon.glb','carbon.glb'].map(n=>loader.loadAsync(relativeAsset(n))));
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
  const [tolva,cucharon,carbon]=models.map(model=>model.scene);
  setup(tolva);
  setup(cucharon,.82);
  setup(carbon,.62);
  scene.add(tolva,cucharon);
  const upper=tolva.getObjectByName('hoja_superior');
  const lower=tolva.getObjectByName('hoja_inferior');
  if(!upper||!lower) {
    renderer.setAnimationLoop(null);
    renderer.dispose();
    observer.disconnect();
    renderer.domElement.remove();
    throw new Error('Faltan grupos móviles del modelo R3');
  }
  const upperY=upper.position.y,lowerY=lower.position.y;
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

  const coalMaterial=new THREE.MeshStandardMaterial({color:colors.coal,roughness:.89,metalness:.05,side:THREE.DoubleSide});
  clipMaterials.add(coalMaterial);
  const fill=makeFill(new Array(18).fill(0),
    [0,1,3,0,3,2,0,2,4,0,4,1,1,4,5,1,5,3,2,3,5,2,5,4],coalMaterial);
  const heap=makeFill(new Array(15).fill(0),
    [0,1,4,1,2,4,2,3,4,3,0,4,0,3,2,0,2,1],coalMaterial);
  scene.add(fill,heap);

  function update(state) {
    upper.position.y=upperY+state.upperMm/1000;
    lower.position.y=lowerY+state.lowerMm/1000;
    for(let i=0;i<stones.length;i++){
      const rock=state.stones[i], target=stones[i];
      target.visible=Boolean(rock);
      if(rock) {
        target.position.fromArray(rock.position);
        target.rotation.set(.32*i+.5*state.time,.82*i+.25*state.time,.19*i);
      }
    }
    const h=clamp(state.fillHeightM ?? 0,0,1.55), open=state.id==='volume';
    fill.visible=open&&h>.015;
    if(fill.visible){
      const width=1.9+.85*h/1.55-.026, y=.452+h, depth=-h/.775+.009;
      const p=fill.geometry.getAttribute('position');
      p.array.set([-1.875,.46,.002,1.875,.46,.002,-width,y,.002,width,y,.002,-width,y,depth,width,y,depth]);
      p.needsUpdate=true;
      fill.geometry.computeVertexNormals();
    }
    const v=state.bucketM3 ?? 0;
    heap.visible=open&&v>.05;
    if(heap.visible){
      const peak=.20+Math.pow(v/5,.85)*.92, x=.56+Math.sqrt(v/5)*.94;
      const p=heap.geometry.getAttribute('position');
      p.array.set([-x,.115,1.27,x,.115,1.27,x,.115,2.49,-x,.115,2.49,.15,peak,2.04]);
      p.needsUpdate=true;
      heap.geometry.computeVertexNormals();
    }
    for(let i=0;i<stream.length;i++){
      const rock=stream[i];
      rock.visible=open&&i<Math.ceil(clamp((state.flowM3s ?? 0)*13,0,14));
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
