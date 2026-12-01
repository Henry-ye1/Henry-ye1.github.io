import * as THREE from 'three';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {OrbitControls} from 'three/addons/controls/OrbitControls.js';
import {RoomEnvironment} from 'three/addons/environments/RoomEnvironment.js';
import {TAU,wrapDelta,sample,fraction,advance} from './kinematics.js';
import {applyFigureFinishes,camColors,lowerFinish} from './finishes.js';
import {bindTeaLinkage} from './tea-linkage.js';

const $=s=>document.querySelector(s),$$=s=>[...document.querySelectorAll(s)];
const stage=$('#model-stage'),hit=$('#crank-hit'),host=$('#canvas-host');
const gripLabel=hit.querySelector('.grip-label');
const cycleBadge=$('#cycle-badge');
const reduced=matchMedia('(prefers-reduced-motion: reduce)');
const angles={dog:0,tea:0};
const state={side:'dog',view:'exterior',observe:false,demo:false,autoCycle:true,ready:false,part:null};

let scene,camera,renderer,controls,law,crankDog,crankTea,headRig,cupRig,teaLinkage,rockerRig,springRig;
let followers={},parts=new Map(),bodyMeshes=[],allMeshes=[],drag=null,raf=0,lastTime=0,transition=null;
let visible=true,lastPose={};

// Smooth Exterior <-> Interior cutaway transition & rhythmic auto-cycle
const BOX_IDS=[35,48,77,71,78];
const CAM_IDS=[33,34,42];
const CYCLE_INTERVAL=4.6; // seconds per phase (Exterior <-> Interior)
const FADE_DURATION=0.95; // smooth cross-fade seconds
let cutawayCurrent=0, cutawayTarget=0, cycleElapsed=0;
const exteriorCamColor=new THREE.Color(camColors.exterior);
const diagramCamColor=new THREE.Color(camColors.diagram);
const blendCamColor=new THREE.Color();

const raycaster=new THREE.Raycaster(),pointer=new THREE.Vector2();
const cameraElevation=THREE.MathUtils.degToRad(20);
const cameraAzimuth=THREE.MathUtils.degToRad(35);
const horizontal=Math.cos(cameraElevation);
const sideView=new THREE.Vector3(
  -horizontal*Math.sin(cameraAzimuth),
  Math.sin(cameraElevation),
  horizontal*Math.cos(cameraAzimuth)
);
const defaultViewDirections={
  dog:new THREE.Vector3(sideView.x,sideView.y,-sideView.z),
  tea:sideView
};
const viewUp=new THREE.Vector3(0,1,0);
const axes={
  dog:{origin:new THREE.Vector3(-.8705,.49365,-.2569),normal:new THREE.Vector3(1,0,0),u:new THREE.Vector3(0,0,-1),v:new THREE.Vector3(0,1,0),radius:.219},
  tea:{origin:new THREE.Vector3(.2199,.49365,1.1641),normal:new THREE.Vector3(0,0,1),u:new THREE.Vector3(1,0,0),v:new THREE.Vector3(0,1,0),radius:.197}
};
const crankSides=new Map([[37,'dog'],[38,'dog'],[43,'tea'],[44,'tea']]);
const W=(x,y,z)=>new THREE.Vector3(x*.01,z*.01,-y*.01);
const rockPivot=W(-8.13879,-45.972,20.52832);
const spring0=W(6.5,-49.6,27.4),spring1=W(35,-49.6,17.7);

const sideCopy={
  dog:[
    'Nod & Lift the Cup',
    'Dual cams on one shaft drive a sleepy nod and a slow lift of the teacup. Drag the crank anytime to take over manually.'
  ],
  tea:[
    'Steady Tapping Rhythm',
    'A cam-driven rocker and angled rod pass through the top slot, lifting one forearm above the wooden laptop.'
  ]
};

const partDefs={
  dog:[
    {key:'cam',name:'Cams',ids:[33,34],copy:'Two wooden cams share the input shaft, converting circular crank motion into distinct vertical rhythms.'},
    {key:'follower',name:'Followers',ids:[0,39],copy:'Flat disc followers ride along each cam profile so the head and arm move on separate beats.'},
    {key:'output',name:'Output Rods',ids:[40,41],copy:'Two vertical rods pass through the top plate to drive the beagle’s head nod and teacup lift.'}
  ],
  tea:[
    {key:'cam',name:'Cam',ids:[42],copy:'The lobed cam rotates with the crank shaft and pushes against the pivoted wooden rocker.'},
    {key:'rocker',name:'Rocker',ids:[80,79,82],copy:'Pivoting on a lower pin, the rocker translates cam lift into an angled stroke.'},
    {key:'link',name:'Linkage',ids:[10],copy:'An angled rod rises through the top slot to gently lift and drop the typing forearm.'},
    {key:'spring',name:'Return Spring',ids:[2,3,4],copy:'Provides steady return tension so the rocker stays seated against the cam profile.'}
  ]
};

function pivotGroup(name,position,meshes){
  const g=new THREE.Group();g.name=name;g.position.copy(position);
  scene.add(g);scene.updateMatrixWorld(true);
  for(const m of meshes)g.attach(m);
  return g;
}
function basisFor(vector){
  const x=vector.clone().normalize(),z=new THREE.Vector3(0,0,1),y=new THREE.Vector3().crossVectors(z,x).normalize();
  z.crossVectors(x,y).normalize();
  return new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(x,y,z));
}

function lightScene(){
  const pmrem=new THREE.PMREMGenerator(renderer);
  const room=new RoomEnvironment();
  scene.environment=pmrem.fromScene(room,.04).texture;
  scene.environmentIntensity=.38;
  room.dispose();
  pmrem.dispose();
  scene.add(new THREE.HemisphereLight('#f8faf9','#d9cbbd',1.02));

  const key=new THREE.DirectionalLight('#fff4e7',2.92);
  key.position.set(-5.6,5.7,-1.4);
  key.castShadow=true;
  key.shadow.mapSize.set(1536,1536);
  Object.assign(key.shadow.camera,{left:-2.9,right:2.9,top:2.8,bottom:-2.4,near:.1,far:16});
  key.shadow.normalBias=.0035;
  key.shadow.bias=-.00009;
  key.shadow.radius=13;

  const rim=new THREE.DirectionalLight('#eef3f4',.72);
  rim.position.set(3.8,3.9,1.6);
  scene.add(key,rim);

  const openings=[
    {sourceZ:-2.7,targetZ:-.31,intensity:8.2},
    {sourceZ:2.85,targetZ:.49,intensity:8.7}
  ];
  for(const opening of openings){
    const fill=new THREE.SpotLight('#f6f3ec',opening.intensity,5.1,.38,.84,2);
    fill.position.set(-.26,.89,opening.sourceZ);
    fill.target.position.set(.07,.62,opening.targetZ);
    scene.add(fill,fill.target);
  }

  const floor=new THREE.Mesh(
    new THREE.PlaneGeometry(200,200),
    new THREE.ShadowMaterial({color:'#584c3e',opacity:.08})
  );
  floor.rotation.x=-Math.PI/2;
  floor.position.y=-.002;
  floor.receiveShadow=true;
  scene.add(floor);
}

function applyCutawayAmount(t){
  const ease=t<.5?4*t*t*t:1-Math.pow(-2*t+2,3)/2;
  blendCamColor.copy(exteriorCamColor).lerp(diagramCamColor,ease);
  for(const i of CAM_IDS){
    const o=parts.get(i);
    if(o)o.material.color.copy(blendCamColor);
  }
  const isTransparent=ease>0.01;
  for(const i of BOX_IDS){
    const o=parts.get(i);
    if(!o)continue;
    const minOpacity=i===77?.12:.09;
    o.material.transparent=isTransparent;
    o.material.opacity=THREE.MathUtils.lerp(1,minOpacity,ease);
    o.material.depthWrite=!isTransparent;
    o.castShadow=ease<0.35;
  }
}

async function init(){
  try{
    renderer=new THREE.WebGLRenderer({antialias:true,alpha:true,powerPreference:'high-performance'});
    renderer.setPixelRatio(Math.min(devicePixelRatio,2));
    renderer.outputColorSpace=THREE.SRGBColorSpace;
    renderer.toneMapping=THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure=1.0;
    renderer.shadowMap.enabled=true;
    renderer.shadowMap.type=THREE.PCFShadowMap;
    renderer.localClippingEnabled=true;
    host.append(renderer.domElement);

    scene=new THREE.Scene();
    camera=new THREE.OrthographicCamera(-2,2,2,-2,.02,70);
    camera.position.set(-4,5,-4);
    controls=new OrbitControls(camera,renderer.domElement);
    controls.target.set(0,1.04,0);
    controls.enabled=false;
    controls.enablePan=false;
    controls.enableDamping=false;
    controls.minZoom=.67;
    controls.maxZoom=2.4;
    controls.maxPolarAngle=Math.PI*.49;
    controls.update();
    renderer.domElement.style.touchAction='pan-y';
    controls.addEventListener('change',requestRender);

    lightScene();

    const loader=new GLTFLoader();
    const [lower,upper,data]=await Promise.all([
      loader.loadAsync('assets/trio-lower.glb'),
      loader.loadAsync('assets/trio-figures.glb'),
      fetch('assets/motion-law.json').then(r=>{if(!r.ok)throw new Error('motion data');return r.json();})
    ]);
    law=data;
    if(law.tea.failed_samples||law.tea.no_contact_samples)throw new Error('contact derivation incomplete');

    scene.add(lower.scene,upper.scene);
    scene.updateMatrixWorld(true);

    lower.scene.traverse(o=>{
      if(!o.isMesh)return;
      const i=o.userData.cadIndex;
      if(i===undefined)return;
      parts.set(i,o);
      allMeshes.push(o);
      o.castShadow=true;
      o.receiveShadow=true;
      o.material=lowerFinish(i);
      if([30,32].includes(i))o.visible=false;
      if([40,41].includes(i)){
        o.material.clippingPlanes=[new THREE.Plane(new THREE.Vector3(0,-1,0),1.105)];
        o.material.clipShadows=true;
      }
    });

    const groups={dogHead:[],dogCup:[],teaHand:[]};
    upper.scene.traverse(o=>{
      if(!o.isMesh)return;
      allMeshes.push(o);
      bodyMeshes.push(o);
      o.castShadow=true;
      o.receiveShadow=true;
      if(groups[o.userData.articulation])groups[o.userData.articulation].push(o);
    });
    applyFigureFinishes(upper.scene);

    crankDog=pivotGroup('dog-input',W(0,25.69,49.365),[36,37,38,33,34].map(i=>parts.get(i)));
    crankTea=pivotGroup('tea-input',W(21.99,-45.73,49.365),[46,43,44,42].map(i=>parts.get(i)));
    followers[33]=pivotGroup('dog-output-cup',new THREE.Vector3(),[39,40].map(i=>parts.get(i)));
    followers[34]=pivotGroup('dog-output-head',new THREE.Vector3(),[0,41].map(i=>parts.get(i)));
    rockerRig=pivotGroup('tea-rocker',rockPivot,[80,2].map(i=>parts.get(i)));
    teaLinkage=bindTeaLinkage(scene,bodyMeshes,groups.teaHand,rockerRig,parts.get(10),parts.get(77),law.tea.rocker_contact_degrees);
    springRig=new THREE.Group();
    springRig.position.copy(spring0);
    springRig.quaternion.copy(basisFor(spring1.clone().sub(spring0)));
    scene.add(springRig);
    scene.updateMatrixWorld(true);
    springRig.attach(parts.get(3));
    headRig=pivotGroup('dog-head-reconstruction',W(-1.57,51.652,150.947),groups.dogHead);
    cupRig=pivotGroup('dog-cup-reconstruction',W(21.11,57.49,132.967),groups.dogCup);

    state.ready=true;
    stage.classList.add('ready');
    hit.disabled=false;
    updatePose();
    resize();
    applyCutawayAmount(0);
    setView('exterior',{fromAuto:true,immediate:true});
    new ResizeObserver(resize).observe(stage);
    window.trioReady=true;

    // Default ON: auto-crank + rhythmic Exterior <-> Interior cutaway cycle
    if(!reduced.matches){
      state.autoCycle=true;
      setDemo(true);
    }else{
      setDemo(false);
    }
  }catch(e){
    state.ready=false;
    window.trioReady=false;
    stage.classList.remove('ready');
    hit.disabled=true;
    console.error('TRIO load failed:',e);
    $('#load-status').textContent='3D model could not be loaded in this browser.';
    $('#load-status').setAttribute('role','alert');
    hit.hidden=true;
  }
}

function updatePose(){
  if(!state.ready)return;
  crankDog.quaternion.setFromAxisAngle(new THREE.Vector3(1,0,0),angles.dog);
  crankTea.quaternion.setFromAxisAngle(new THREE.Vector3(0,0,1),angles.tea);
  for(const i of [33,34]){
    const l=law.dog[i];
    followers[i].position.y=(sample(l.support_height_mm,angles.dog)-l.support_height_mm[0])*.01;
  }
  const cup=1-fraction(sample(law.dog[33].support_height_mm,angles.dog),law.dog[33].range_mm);
  const head=fraction(sample(law.dog[34].support_height_mm,angles.dog),law.dog[34].range_mm);
  headRig.quaternion.setFromAxisAngle(new THREE.Vector3(-1,0,0),THREE.MathUtils.degToRad(-9*(1-head)));
  cupRig.quaternion.setFromAxisAngle(new THREE.Vector3(1,0,-.28).normalize(),THREE.MathUtils.degToRad(44*cup));
  const rockDeg=sample(law.tea.rocker_contact_degrees,angles.tea),phi=THREE.MathUtils.degToRad(rockDeg);
  rockerRig.quaternion.setFromAxisAngle(new THREE.Vector3(0,0,1),phi);
  const handLift=teaLinkage.pose();
  const p=spring0.clone().sub(rockPivot).applyAxisAngle(new THREE.Vector3(0,0,1),phi).add(rockPivot);
  const springVector=spring1.clone().sub(p);
  springRig.position.copy(p);
  springRig.quaternion.copy(basisFor(springVector));
  springRig.scale.set(springVector.length()/spring0.distanceTo(spring1),1,1);
  stage.dataset.angles=JSON.stringify(angles);
  lastPose={dogCupProgress:cup,dogHeadProgress:head,teaHandLiftDegrees:THREE.MathUtils.radToDeg(handLift),rockerDegrees:rockDeg,rodDisplacements:[followers[33].position.y,followers[34].position.y]};
  stage.dataset.pose=JSON.stringify(lastPose);
  requestRender();
}

function resize(){
  if(!renderer)return;
  const {width,height}=stage.getBoundingClientRect();
  if(!width||!height)return;
  stopDrag();
  renderer.setSize(width,height,false);
  if(state.ready&&(!state.observe||transition))applyView(fittedView(state.side),false);
  else setFrustum(camera.top,width/height);
  requestRender();
}

function requestRender(){if(!raf)raf=requestAnimationFrame(tick);}

function tick(t){
  raf=0;
  const dt=lastTime?Math.min((t-lastTime)/1000,.05):0;
  lastTime=t;

  let needsMore=false;

  if(state.demo&&visible&&state.ready){
    advance(angles,state.side,dt*.95);
    updatePose();
    needsMore=true;

    if(state.autoCycle&&!drag){
      cycleElapsed+=dt;
      if(cycleElapsed>=CYCLE_INTERVAL){
        cycleElapsed=0;
        setView(state.view==='exterior'?'interior':'exterior',{fromAuto:true});
      }
    }
  }

  if(Math.abs(cutawayCurrent-cutawayTarget)>0.001){
    const step=dt/FADE_DURATION;
    if(cutawayCurrent<cutawayTarget)cutawayCurrent=Math.min(cutawayTarget,cutawayCurrent+step);
    else cutawayCurrent=Math.max(cutawayTarget,cutawayCurrent-step);
    applyCutawayAmount(cutawayCurrent);
    needsMore=true;
  }

  if(transition){
    const f=Math.min(1,(t-transition.started)/420),e=1-Math.pow(1-f,3);
    controls.target.lerpVectors(transition.fromTarget,transition.target,e);
    const offset=new THREE.Spherical(
      THREE.MathUtils.lerp(transition.fromOrbit.radius,transition.toOrbit.radius,e),
      THREE.MathUtils.lerp(transition.fromOrbit.phi,transition.toOrbit.phi,e),
      transition.fromOrbit.theta+transition.yawDelta*e
    );
    camera.position.setFromSpherical(offset).add(controls.target);
    setFrustum(THREE.MathUtils.lerp(transition.fromHeight,transition.halfHeight,e),transition.aspect);
    controls.update();
    if(f===1){transition=null;hit.disabled=false;}
    else needsMore=true;
  }

  if(renderer&&state.ready){
    scene.updateMatrixWorld(true);
    camera.updateMatrixWorld();
    updateHit();
    renderer.render(scene,camera);
  }

  if(needsMore&&visible)requestRender();
}

function worldToStage(v){
  const p=v.clone().project(camera),r=stage.getBoundingClientRect();
  return {x:(p.x*.5+.5)*r.width,y:(-.5*p.y+.5)*r.height,visible:p.z<1};
}
function gripWorld(side=state.side){
  const i=side==='dog'?38:43,o=parts.get(i);
  if(!o)return new THREE.Vector3();
  if(!o.geometry.boundingBox)o.geometry.computeBoundingBox();
  return o.localToWorld(o.geometry.boundingBox.getCenter(new THREE.Vector3()));
}
function updateHit(){
  const p=worldToStage(gripWorld());
  hit.style.left=p.x+'px';
  hit.style.top=p.y+'px';
  hit.style.visibility=p.visible?'visible':'hidden';
}

function inputAngle(event){
  const rect=stage.getBoundingClientRect();
  pointer.set((event.clientX-rect.left)/rect.width*2-1,-(event.clientY-rect.top)/rect.height*2+1);
  raycaster.setFromCamera(pointer,camera);
  const a=axes[state.side],plane=new THREE.Plane().setFromNormalAndCoplanarPoint(a.normal,a.origin);
  const p=raycaster.ray.intersectPlane(plane,new THREE.Vector3());
  if(!p)return null;
  p.sub(a.origin);
  const u=p.dot(a.u),v=p.dot(a.v);
  return u*u+v*v<.0009?null:Math.atan2(v,u);
}

function stopDrag(){
  if(!drag)return;
  const id=drag.id;
  drag=null;
  stage.classList.remove('dragging');
  if(hit.hasPointerCapture(id))hit.releasePointerCapture(id);
}

hit.addEventListener('pointerdown',e=>{
  if(!state.ready||state.observe||transition||drag||e.button!==0)return;
  e.preventDefault();
  setDemo(false);
  drag={id:e.pointerId,last:inputAngle(e)};
  hit.setPointerCapture(e.pointerId);
  hit.focus({preventScroll:true});
  stage.classList.add('dragging');
});
hit.addEventListener('pointermove',e=>{
  if(!drag||e.pointerId!==drag.id)return;
  const a=inputAngle(e);
  if(a===null){drag.last=null;return;}
  if(drag.last!==null){
    advance(angles,state.side,wrapDelta(a-drag.last));
    updatePose();
  }
  drag.last=a;
});
for(const name of ['pointerup','pointercancel','lostpointercapture']){
  hit.addEventListener(name,e=>{if(drag&&drag.id===e.pointerId)stopDrag();});
}
hit.addEventListener('keydown',e=>{
  if(!state.ready)return;
  if(e.key==='ArrowRight'||e.key==='ArrowLeft'){
    e.preventDefault();
    setDemo(false);
    advance(angles,state.side,(e.key==='ArrowRight'?1:-1)*(e.shiftKey?15:4)*Math.PI/180);
    updatePose();
  }
  if(e.key==='Escape')stopDrag();
});

function updateCycleBadge(){
  const active=state.demo&&state.autoCycle;
  cycleBadge.hidden=!active;
  const help=$('#crank-help');
  if(active){
    help.innerHTML='Auto-demo active · Exterior &amp; Interior cycle automatically<span>Drag the crank handle or use ← → keys anytime to turn manually</span>';
  }else if(state.demo){
    help.innerHTML='Auto-demo active · View locked on '+ (state.view==='exterior'?'Exterior':'Interior') +'<span>Drag the crank handle anytime to turn manually</span>';
  }else{
    help.innerHTML='Manual control · Drag handle around axis to turn<span>Click Auto Demo to resume continuous motion &amp; cutaway cycle</span>';
  }
}

function setDemo(on,{resumeCycle=false}={}){
  if(!state.ready&&on)return;
  state.demo=!!on;
  if(resumeCycle&&state.demo)state.autoCycle=true;
  $('#demo-toggle').setAttribute('aria-pressed',state.demo);
  $('#demo-toggle').textContent=state.demo?'Pause Demo':'Auto Demo';
  lastTime=0;
  cycleElapsed=0;
  updateCycleBadge();
  requestRender();
}
$('#demo-toggle').addEventListener('click',()=>setDemo(!state.demo,{resumeCycle:true}));

function expandCrankTravel(bounds,point,axis,right,up){
  const offset=point.clone().sub(axis.origin);
  const centre=axis.origin.clone().addScaledVector(axis.normal,offset.dot(axis.normal));
  const radius=point.distanceTo(centre);
  const x=centre.dot(right),y=centre.dot(up);
  const radiusX=radius*Math.hypot(right.dot(axis.u),right.dot(axis.v));
  const radiusY=radius*Math.hypot(up.dot(axis.u),up.dot(axis.v));
  bounds.min.x=Math.min(bounds.min.x,x-radiusX);
  bounds.max.x=Math.max(bounds.max.x,x+radiusX);
  bounds.min.y=Math.min(bounds.min.y,y-radiusY);
  bounds.max.y=Math.max(bounds.max.y,y+radiusY);
}

function fitViewAxis(min,max,gripMin,gripMax,pixels,padding,startInset,endInset){
  const scale=Math.min(
    (pixels-2*padding)/(max-min),
    (pixels-startInset-endInset)/(gripMax-gripMin),
    (pixels-padding-endInset)/(gripMax-min),
    (pixels-startInset-padding)/(max-gripMin)
  );
  return {
    scale,
    centreAt(scale){
      const first=Math.max(max-(pixels/2-padding)/scale,gripMax-(pixels/2-endInset)/scale);
      const last=Math.min(min+(pixels/2-padding)/scale,gripMin+(pixels/2-startInset)/scale);
      return THREE.MathUtils.clamp((min+max)/2,first,last);
    }
  };
}

function fittedView(side){
  scene.updateMatrixWorld(true);
  const direction=defaultViewDirections[side];
  const right=new THREE.Vector3().crossVectors(viewUp,direction).normalize();
  const up=new THREE.Vector3().crossVectors(direction,right);
  const projected=new THREE.Box2(),point=new THREE.Vector3(),viewPoint=new THREE.Vector2();
  for(const mesh of allMeshes){
    if(!mesh.visible)continue;
    if(!mesh.geometry.boundingBox)mesh.geometry.computeBoundingBox();
    const {min,max}=mesh.geometry.boundingBox;
    const crankSide=crankSides.get(mesh.userData.cadIndex);
    for(const x of [min.x,max.x])for(const y of [min.y,max.y])for(const z of [min.z,max.z]){
      point.set(x,y,z).applyMatrix4(mesh.matrixWorld);
      if(crankSide)expandCrankTravel(projected,point,axes[crankSide],right,up);
      else projected.expandByPoint(viewPoint.set(point.dot(right),point.dot(up)));
    }
  }
  const travel=new THREE.Box2();
  expandCrankTravel(travel,gripWorld(side),axes[side],right,up);

  const {width,height}=stage.getBoundingClientRect();
  const gripInset=parseFloat(getComputedStyle(hit).width)/2+4;
  const labelWidth=gripLabel.offsetWidth,labelHeight=gripLabel.offsetHeight;
  const sideInset=Math.max(gripInset,labelWidth/2+4);
  const labelInset=gripInset+Math.max(0,labelHeight-2);
  const horizontal=fitViewAxis(projected.min.x,projected.max.x,travel.min.x,travel.max.x,width,Math.min(24,width*.026),sideInset,sideInset);
  const vertical=fitViewAxis(projected.min.y,projected.max.y,travel.min.y,travel.max.y,height,Math.min(26,height*.031),labelInset,gripInset);
  const scale=Math.min(horizontal.scale,vertical.scale);
  const target=new THREE.Vector3().addScaledVector(right,horizontal.centreAt(scale)).addScaledVector(up,vertical.centreAt(scale));
  return {target,to:target.clone().addScaledVector(direction,7),halfHeight:height/(2*scale),aspect:width/height};
}

function setFrustum(halfHeight,aspect){
  camera.left=-halfHeight*aspect;
  camera.right=halfHeight*aspect;
  camera.top=halfHeight;
  camera.bottom=-halfHeight;
  camera.updateProjectionMatrix();
}

function applyView(fit,animate){
  if(animate&&!reduced.matches){
    const fromTarget=controls.target.clone();
    const fromOrbit=new THREE.Spherical().setFromVector3(camera.position.clone().sub(fromTarget));
    const toOrbit=new THREE.Spherical().setFromVector3(fit.to.clone().sub(fit.target));
    transition={...fit,fromTarget,fromOrbit,toOrbit,yawDelta:wrapDelta(toOrbit.theta-fromOrbit.theta),fromHeight:camera.top/camera.zoom,started:performance.now()};
    camera.zoom=1;
    hit.disabled=true;
  }else{
    transition=null;
    camera.zoom=1;
    camera.position.copy(fit.to);
    controls.target.copy(fit.target);
    setFrustum(fit.halfHeight,fit.aspect);
    controls.update();
    hit.disabled=false;
  }
  requestRender();
}

function setSide(side,animate=true){
  if(!['dog','tea'].includes(side))return;
  stopDrag();
  state.side=side;
  state.part=null;
  $$('[data-side]').forEach(b=>b.setAttribute('aria-pressed',b.dataset.side===side));
  $('#action-title').textContent=sideCopy[side][0];
  $('#action-copy').textContent=sideCopy[side][1];
  $('#status-live').textContent=side==='dog'?'Switched to Sleepy Beagle side.':'Switched to Revived Tea-Leaf side.';
  if(state.ready)applyView(fittedView(side),animate);
  updatePartButtons();
  updatePartInfo();
  highlight();
  requestRender();
}
$$('[data-side]').forEach(b=>b.addEventListener('click',()=>setSide(b.dataset.side)));
$('#flip-side').addEventListener('click',()=>setSide(state.side==='dog'?'tea':'dog'));

function setView(view,{fromAuto=false,immediate=false}={}){
  if(!['exterior','interior'].includes(view))return;
  state.view=view;
  if(!fromAuto){
    state.autoCycle=false;
    updateCycleBadge();
  }
  state.part=null;
  $$('[data-view]').forEach(b=>b.setAttribute('aria-pressed',b.dataset.view===view));
  cutawayTarget=view==='exterior'?0:1;
  if(immediate||reduced.matches){
    cutawayCurrent=cutawayTarget;
    applyCutawayAmount(cutawayCurrent);
  }
  $('#side-info').hidden=view!=='exterior';
  $('#part-info').hidden=view==='exterior';
  updatePartButtons();
  updatePartInfo();
  highlight();
  lastTime=0;
  requestRender();
}
$$('[data-view]').forEach(b=>b.addEventListener('click',()=>setView(b.dataset.view)));

function updatePartButtons(){
  const p=$('#part-buttons');
  p.innerHTML='';
  for(const d of partDefs[state.side]){
    const b=document.createElement('button');
    b.type='button';
    b.textContent=d.name;
    b.dataset.part=d.key;
    b.setAttribute('aria-pressed',state.part===d.key);
    b.addEventListener('click',()=>{
      state.autoCycle=false;
      updateCycleBadge();
      state.part=d.key;
      updatePartInfo();
      highlight();
    });
    p.append(b);
  }
}

function updatePartInfo(){
  if(state.view==='exterior')return;
  const d=partDefs[state.side].find(x=>x.key===state.part)||partDefs[state.side][0];
  $('#part-title').textContent=d.name;
  $('#part-copy').textContent=d.copy;
  $$('[data-part]').forEach(b=>b.setAttribute('aria-pressed',b.dataset.part===d.key));
}

function highlight(){
  if(!state.ready)return;
  const d=partDefs[state.side].find(x=>x.key===state.part),ids=d?.ids||[];
  for(const [i,o] of parts){
    o.material.emissive?.set(ids.includes(i)?'#2e4a27':'#000000');
    o.material.emissiveIntensity=ids.includes(i)?.3:0;
  }
  requestRender();
}

$('#orbit-toggle').addEventListener('click',()=>{
  if(!state.ready)return;
  stopDrag();
  if(transition)applyView(transition,false);
  state.observe=!state.observe;
  controls.enabled=state.observe;
  renderer.domElement.style.touchAction=state.observe?'none':'pan-y';
  stage.classList.toggle('observing',state.observe);
  $('#orbit-toggle').setAttribute('aria-pressed',state.observe);
  $('#orbit-toggle').textContent=state.observe?'Exit Orbit':'Free Orbit';
  if(!state.observe)setSide(state.side);
  requestRender();
});

stage.addEventListener('click',e=>{
  if(!state.ready||state.view==='exterior'||e.target!==renderer.domElement||state.observe)return;
  const r=stage.getBoundingClientRect();
  pointer.set((e.clientX-r.left)/r.width*2-1,-(e.clientY-r.top)/r.height*2+1);
  raycaster.setFromCamera(pointer,camera);
  const hitPart=raycaster.intersectObjects([...parts.values()]).find(h=>!h.object.material.transparent);
  if(!hitPart)return;
  const def=partDefs[state.side].find(d=>d.ids.includes(hitPart.object.userData.cadIndex));
  if(def){
    state.autoCycle=false;
    updateCycleBadge();
    state.part=def.key;
    updatePartInfo();
    highlight();
  }
});

document.addEventListener('visibilitychange',()=>{
  visible=!document.hidden;
  if(!visible){stopDrag();}
  else{lastTime=0;requestRender();}
});

reduced.addEventListener('change',()=>{
  if(reduced.matches){
    setDemo(false);
    if(transition)applyView(transition,false);
    requestRender();
  }
});

window.trioDebug={
  getState:()=>({angles:{...angles},...state,cutawayCurrent,cutawayTarget,dragging:!!drag,pose:{...lastPose}}),
  setSide:s=>setSide(s,false),
  setView,
  setDemo
};

init();
