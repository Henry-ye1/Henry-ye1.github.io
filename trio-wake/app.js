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
const reduced=matchMedia('(prefers-reduced-motion: reduce)');
const angles={dog:0,tea:0};
const state={side:'dog',view:'exterior',observe:false,demo:false,ready:false,part:null};
let scene,camera,renderer,controls,law,crankDog,crankTea,headRig,cupRig,teaLinkage,rockerRig,springRig;
let followers={},parts=new Map(),bodyMeshes=[],allMeshes=[],drag=null,raf=0,lastTime=0,transition=null;
let visible=true,lastPose={};
const raycaster=new THREE.Raycaster(),pointer=new THREE.Vector2();
const cameraElevation = THREE.MathUtils.degToRad(20);
const cameraAzimuth = THREE.MathUtils.degToRad(35);
const horizontal = Math.cos(cameraElevation);
const sideView = new THREE.Vector3(
 -horizontal * Math.sin(cameraAzimuth),
 Math.sin(cameraElevation),
 horizontal * Math.cos(cameraAzimuth)
);
const defaultViewDirections = {
 dog: new THREE.Vector3(sideView.x, sideView.y, -sideView.z),
 tea: sideView
};
const viewUp=new THREE.Vector3(0,1,0);
const axes={dog:{origin:new THREE.Vector3(-.8705,.49365,-.2569),normal:new THREE.Vector3(1,0,0),u:new THREE.Vector3(0,0,-1),v:new THREE.Vector3(0,1,0),radius:.219},tea:{origin:new THREE.Vector3(.2199,.49365,1.1641),normal:new THREE.Vector3(0,0,1),u:new THREE.Vector3(1,0,0),v:new THREE.Vector3(0,1,0),radius:.197}};
const crankSides = new Map([[37, 'dog'], [38, 'dog'], [43, 'tea'], [44, 'tea']]);
const W=(x,y,z)=>new THREE.Vector3(x*.01,z*.01,-y*.01);
const rockPivot=W(-8.13879,-45.972,20.52832);
const spring0=W(6.5,-49.6,27.4),spring1=W(35,-49.6,17.7);
const sideCopy={dog:['点头、举杯。','按住画面里的手柄，绕着轴心转动。转得慢，就看得更仔细。'],tea:['一只手，小幅敲动。','木杆穿过顶板的槽口，带动一只前臂在键盘上方反复抬落。']};
const partDefs={dog:[{key:'cam',name:'凸轮',ids:[33,34],copy:'原 CAD 中，两只凸轮随同一根输入轴转动，把转动变为从动盘的起伏。',photo:'dog-real.webp'},{key:'follower',name:'从动盘',ids:[0,39],copy:'从动盘沿原凸轮的几何接触轮廓上下移动。不同轮廓带来不同的动作节奏。',photo:'dog-real.webp'},{key:'output',name:'输出杆',ids:[40,41],copy:'两根竖直杆分别向上输出位移。人物关节是后补重建，尚未完成实物相位与幅度标定。',photo:'dog-real.webp'}],tea:[{key:'cam',name:'凸轮',ids:[42],copy:'原模型中的带凸起轮廓是凸轮，随手柄和输入轴一起转动，推抵摆杆。',photo:'tea-slot.webp'},{key:'rocker',name:'摆杆',ids:[80,79,82],copy:'摆杆围绕下方轴销摆动。此处用原轮廓计算几何接触，未模拟摩擦与弹簧力。',photo:'tea-slot.webp'},{key:'link',name:'斜连杆',ids:[10],copy:'下端随摆杆移动，上端穿过顶板槽口，接在手的前端下方。网页按原 CAD 和实拍重建了连接；动作幅度为示意。',photo:'tea-elbow.webp'},{key:'spring',name:'弹簧',ids:[2,3,4],copy:'弹簧为摆杆提供回位。网页只展示连接与长度变化，不表示实测弹力或回位性能。',photo:'tea-slot.webp'}]};

function pivotGroup(name,position,meshes){const g=new THREE.Group();g.name=name;g.position.copy(position);scene.add(g);scene.updateMatrixWorld(true);for(const m of meshes)g.attach(m);return g;}
function basisFor(vector){const x=vector.clone().normalize(),z=new THREE.Vector3(0,0,1),y=new THREE.Vector3().crossVectors(z,x).normalize();z.crossVectors(x,y).normalize();return new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(x,y,z));}

function lightScene() {
  const pmrem = new THREE.PMREMGenerator(renderer);
  const room = new RoomEnvironment();
  scene.environment = pmrem.fromScene(room, .04).texture;
  scene.environmentIntensity = .38;
  room.dispose();
  pmrem.dispose();
  scene.add(new THREE.HemisphereLight('#f8faf9', '#d9cbbd', 1.02));

  const key = new THREE.DirectionalLight('#fff4e7', 2.92);
  key.position.set(-5.6, 5.7, -1.4);
  key.castShadow = true;
  key.shadow.mapSize.set(1536, 1536);
  Object.assign(key.shadow.camera, {left: -2.9, right: 2.9, top: 2.8, bottom: -2.4, near: .1, far: 16});
  key.shadow.normalBias = .0035;
  key.shadow.bias = -.00009;
  key.shadow.radius = 13;

  const rim = new THREE.DirectionalLight('#eef3f4', .72);
  rim.position.set(3.8, 3.9, 1.6);
  scene.add(key, rim);

  // Fill the open ends from near table level so the mechanisms stay legible.
  const openings = [
    {sourceZ: -2.7, targetZ: -.31, intensity: 8.2},
    {sourceZ: 2.85, targetZ: .49, intensity: 8.7},
  ];
  for (const opening of openings) {
    const fill = new THREE.SpotLight('#f6f3ec', opening.intensity, 5.1, .38, .84, 2);
    fill.position.set(-.26, .89, opening.sourceZ);
    fill.target.position.set(.07, .62, opening.targetZ);
    scene.add(fill, fill.target);
  }

  const floor = new THREE.Mesh(
    new THREE.PlaneGeometry(200, 200),
    new THREE.ShadowMaterial({color: '#584c3e', opacity: .08})
  );
  floor.rotation.x = -Math.PI / 2;
  floor.position.y = -.002;
  floor.receiveShadow = true;
  scene.add(floor);
}

async function init(){
 try{
  renderer=new THREE.WebGLRenderer({antialias:true,alpha:true,powerPreference:'high-performance'});renderer.setPixelRatio(Math.min(devicePixelRatio,2));renderer.outputColorSpace=THREE.SRGBColorSpace;renderer.toneMapping=THREE.ACESFilmicToneMapping;renderer.toneMappingExposure=1.0;renderer.shadowMap.enabled=true;renderer.shadowMap.type=THREE.PCFShadowMap;renderer.localClippingEnabled=true;host.append(renderer.domElement);
  scene=new THREE.Scene();camera=new THREE.OrthographicCamera(-2,2,2,-2,.02,70);camera.position.set(-4,5,-4);
  controls=new OrbitControls(camera,renderer.domElement);controls.target.set(0,1.04,0);controls.enabled=false;controls.enablePan=false;controls.enableDamping=false;controls.minZoom=.67;controls.maxZoom=2.4;controls.maxPolarAngle=Math.PI*.49;controls.update();renderer.domElement.style.touchAction='pan-y';controls.addEventListener('change',requestRender);
  lightScene();
  const loader=new GLTFLoader();const [lower,upper,data]=await Promise.all([loader.loadAsync('assets/trio-lower.glb'),loader.loadAsync('assets/trio-figures.glb'),fetch('assets/motion-law.json').then(r=>{if(!r.ok)throw new Error('motion data');return r.json();})]);law=data;
  if(law.tea.failed_samples||law.tea.no_contact_samples)throw new Error('contact derivation incomplete');
  scene.add(lower.scene,upper.scene);scene.updateMatrixWorld(true);
  lower.scene.traverse(o=>{if(!o.isMesh)return;const i=o.userData.cadIndex;if(i===undefined)return;parts.set(i,o);allMeshes.push(o);o.castShadow=true;o.receiveShadow=true;
   o.material=lowerFinish(i);
   if([30,32].includes(i))o.visible=false;
   if([40,41].includes(i)){o.material.clippingPlanes=[new THREE.Plane(new THREE.Vector3(0,-1,0),1.105)];o.material.clipShadows=true;}
  });
  const groups={dogHead:[],dogCup:[],teaHand:[]};
  upper.scene.traverse(o=>{if(!o.isMesh)return;allMeshes.push(o);bodyMeshes.push(o);o.castShadow=true;o.receiveShadow=true;if(groups[o.userData.articulation])groups[o.userData.articulation].push(o);});
  applyFigureFinishes(upper.scene);
  crankDog=pivotGroup('dog-input',W(0,25.69,49.365),[36,37,38,33,34].map(i=>parts.get(i)));
  crankTea=pivotGroup('tea-input',W(21.99,-45.73,49.365),[46,43,44,42].map(i=>parts.get(i)));
  followers[33]=pivotGroup('dog-output-cup',new THREE.Vector3(),[39,40].map(i=>parts.get(i)));
  followers[34]=pivotGroup('dog-output-head',new THREE.Vector3(),[0,41].map(i=>parts.get(i)));
  rockerRig=pivotGroup('tea-rocker',rockPivot,[80,2].map(i=>parts.get(i)));
  teaLinkage=bindTeaLinkage(scene,bodyMeshes,groups.teaHand,rockerRig,parts.get(10),parts.get(77),law.tea.rocker_contact_degrees);
  springRig=new THREE.Group();springRig.position.copy(spring0);springRig.quaternion.copy(basisFor(spring1.clone().sub(spring0)));scene.add(springRig);scene.updateMatrixWorld(true);springRig.attach(parts.get(3));
  headRig=pivotGroup('dog-head-reconstruction',W(-1.57,51.652,150.947),groups.dogHead);
  cupRig=pivotGroup('dog-cup-reconstruction',W(21.11,57.49,132.967),groups.dogCup);
  state.ready=true;stage.classList.add('ready');hit.disabled=false;
  updatePose();resize();setView(state.view);
  new ResizeObserver(resize).observe(stage);
  window.trioReady=true;
 }catch(e){state.ready=false;window.trioReady=false;stage.classList.remove('ready');hit.disabled=true;console.error('TRIO load failed:',e);$('#load-status').textContent='交互模型未能载入。仍可查看实物录像和制作记录。';$('#load-status').setAttribute('role','alert');hit.hidden=true;}
}

function updatePose(){if(!state.ready)return;
 crankDog.quaternion.setFromAxisAngle(new THREE.Vector3(1,0,0),angles.dog);crankTea.quaternion.setFromAxisAngle(new THREE.Vector3(0,0,1),angles.tea);
 for(const i of [33,34]){const l=law.dog[i];followers[i].position.y=(sample(l.support_height_mm,angles.dog)-l.support_height_mm[0])*.01;}
 const cup=1-fraction(sample(law.dog[33].support_height_mm,angles.dog),law.dog[33].range_mm),head=fraction(sample(law.dog[34].support_height_mm,angles.dog),law.dog[34].range_mm);
 headRig.quaternion.setFromAxisAngle(new THREE.Vector3(-1,0,0),THREE.MathUtils.degToRad(-9*(1-head)));
 cupRig.quaternion.setFromAxisAngle(new THREE.Vector3(1,0,-.28).normalize(),THREE.MathUtils.degToRad(44*cup));
 const rockDeg=sample(law.tea.rocker_contact_degrees,angles.tea),phi=THREE.MathUtils.degToRad(rockDeg);rockerRig.quaternion.setFromAxisAngle(new THREE.Vector3(0,0,1),phi);
 const handLift=teaLinkage.pose();
 const p=spring0.clone().sub(rockPivot).applyAxisAngle(new THREE.Vector3(0,0,1),phi).add(rockPivot),springVector=spring1.clone().sub(p);springRig.position.copy(p);springRig.quaternion.copy(basisFor(springVector));springRig.scale.set(springVector.length()/spring0.distanceTo(spring1),1,1);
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
function tick(t){raf=0;const dt=lastTime?Math.min((t-lastTime)/1000,.05):0;lastTime=t;
 if(state.demo&&visible&&state.ready){advance(angles,state.side,dt*.82);updatePose();}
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
  if(f===1){transition=null;hit.disabled=false;}else requestRender();
 }
 if(renderer&&state.ready){
  scene.updateMatrixWorld(true);
  camera.updateMatrixWorld();
  updateHit();
  renderer.render(scene,camera);
 }
 if(state.demo&&visible)requestRender();
}
function worldToStage(v){const p=v.clone().project(camera),r=stage.getBoundingClientRect();return {x:(p.x*.5+.5)*r.width,y:(-.5*p.y+.5)*r.height,visible:p.z<1};}
function gripWorld(side=state.side){const i=side==='dog'?38:43,o=parts.get(i);if(!o)return new THREE.Vector3();if(!o.geometry.boundingBox)o.geometry.computeBoundingBox();return o.localToWorld(o.geometry.boundingBox.getCenter(new THREE.Vector3()));}
function updateHit(){const p=worldToStage(gripWorld());hit.style.left=p.x+'px';hit.style.top=p.y+'px';hit.style.visibility=p.visible?'visible':'hidden';
}
function inputAngle(event){const rect=stage.getBoundingClientRect();pointer.set((event.clientX-rect.left)/rect.width*2-1,-(event.clientY-rect.top)/rect.height*2+1);raycaster.setFromCamera(pointer,camera);const a=axes[state.side],plane=new THREE.Plane().setFromNormalAndCoplanarPoint(a.normal,a.origin),p=raycaster.ray.intersectPlane(plane,new THREE.Vector3());if(!p)return null;p.sub(a.origin);const u=p.dot(a.u),v=p.dot(a.v);return u*u+v*v<.0009?null:Math.atan2(v,u);}
function stopDrag(){if(!drag)return;const id=drag.id;drag=null;stage.classList.remove('dragging');if(hit.hasPointerCapture(id))hit.releasePointerCapture(id);}
hit.addEventListener('pointerdown',e=>{if(!state.ready||state.observe||transition||drag||e.button!==0)return;e.preventDefault();setDemo(false);drag={id:e.pointerId,last:inputAngle(e)};hit.setPointerCapture(e.pointerId);hit.focus({preventScroll:true});stage.classList.add('dragging');});
hit.addEventListener('pointermove',e=>{if(!drag||e.pointerId!==drag.id)return;const a=inputAngle(e);if(a===null){drag.last=null;return;}if(drag.last!==null){advance(angles,state.side,wrapDelta(a-drag.last));updatePose();}drag.last=a;});
for(const name of ['pointerup','pointercancel','lostpointercapture'])hit.addEventListener(name,e=>{if(drag&&drag.id===e.pointerId)stopDrag();});
hit.addEventListener('keydown',e=>{if(!state.ready)return;if(e.key==='ArrowRight'||e.key==='ArrowLeft'){e.preventDefault();setDemo(false);advance(angles,state.side,(e.key==='ArrowRight'?1:-1)*(e.shiftKey?15:4)*Math.PI/180);updatePose();}if(e.key==='Escape')stopDrag();});
function setDemo(on){if(!state.ready&&on)return;state.demo=!!on;$('#demo-toggle').setAttribute('aria-pressed',state.demo);$('#demo-toggle').textContent=state.demo?'暂停演示':'自动演示';lastTime=0;requestRender();}
$('#demo-toggle').addEventListener('click',()=>setDemo(!state.demo));
function expandCrankTravel(bounds, point, axis, right, up) {
  const offset = point.clone().sub(axis.origin);
  const centre = axis.origin.clone().addScaledVector(axis.normal, offset.dot(axis.normal));
  const radius = point.distanceTo(centre);
  const x = centre.dot(right);
  const y = centre.dot(up);
  const radiusX = radius * Math.hypot(right.dot(axis.u), right.dot(axis.v));
  const radiusY = radius * Math.hypot(up.dot(axis.u), up.dot(axis.v));
  bounds.min.x = Math.min(bounds.min.x, x - radiusX);
  bounds.max.x = Math.max(bounds.max.x, x + radiusX);
  bounds.min.y = Math.min(bounds.min.y, y - radiusY);
  bounds.max.y = Math.max(bounds.max.y, y + radiusY);
}

function fitViewAxis(min, max, gripMin, gripMax, pixels, padding, startInset, endInset) {
  // Leave the side with the turning handle as much room as it needs.
  const scale = Math.min(
    (pixels - 2 * padding) / (max - min),
    (pixels - startInset - endInset) / (gripMax - gripMin),
    (pixels - padding - endInset) / (gripMax - min),
    (pixels - startInset - padding) / (max - gripMin)
  );
  return {
    scale,
    centreAt(scale) {
      const first = Math.max(max - (pixels / 2 - padding) / scale, gripMax - (pixels / 2 - endInset) / scale);
      const last = Math.min(min + (pixels / 2 - padding) / scale, gripMin + (pixels / 2 - startInset) / scale);
      return THREE.MathUtils.clamp((min + max) / 2, first, last);
    }
  };
}

function fittedView(side) {
  scene.updateMatrixWorld(true);
  const direction = defaultViewDirections[side];
  const right = new THREE.Vector3().crossVectors(viewUp, direction).normalize();
  const up = new THREE.Vector3().crossVectors(direction, right);
  const projected = new THREE.Box2();
  const point = new THREE.Vector3();
  const viewPoint = new THREE.Vector2();
  for (const mesh of allMeshes) {
    if (!mesh.visible) continue;
    if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox();
    const {min, max} = mesh.geometry.boundingBox;
    const crankSide = crankSides.get(mesh.userData.cadIndex);
    for (const x of [min.x, max.x]) for (const y of [min.y, max.y]) for (const z of [min.z, max.z]) {
      point.set(x, y, z).applyMatrix4(mesh.matrixWorld);
      if (crankSide) expandCrankTravel(projected, point, axes[crankSide], right, up);
      else projected.expandByPoint(viewPoint.set(point.dot(right), point.dot(up)));
    }
  }
  const travel = new THREE.Box2();
  expandCrankTravel(travel, gripWorld(side), axes[side], right, up);

  const {width, height} = stage.getBoundingClientRect();
  const gripInset = parseFloat(getComputedStyle(hit).width) / 2 + 4;
  const labelWidth = gripLabel.offsetWidth;
  const labelHeight = gripLabel.offsetHeight;
  const sideInset = Math.max(gripInset, labelWidth / 2 + 4);
  const labelInset = gripInset + Math.max(0, labelHeight - 2);
  const horizontal = fitViewAxis(projected.min.x, projected.max.x, travel.min.x, travel.max.x, width,
    Math.min(24, width * .026), sideInset, sideInset);
  const vertical = fitViewAxis(projected.min.y, projected.max.y, travel.min.y, travel.max.y, height,
    Math.min(26, height * .031), labelInset, gripInset);
  const scale = Math.min(horizontal.scale, vertical.scale);
  const target = new THREE.Vector3()
    .addScaledVector(right, horizontal.centreAt(scale))
    .addScaledVector(up, vertical.centreAt(scale));
  return {target, to: target.clone().addScaledVector(direction, 7), halfHeight: height / (2 * scale), aspect: width / height};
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
  transition={...fit,fromTarget,fromOrbit,toOrbit,yawDelta:wrapDelta(toOrbit.theta-fromOrbit.theta),
   fromHeight:camera.top/camera.zoom,started:performance.now()};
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
function setSide(side,animate=true){if(!['dog','tea'].includes(side))return;stopDrag();setDemo(false);state.side=side;state.part=null;$$('[data-side]').forEach(b=>b.setAttribute('aria-pressed',b.dataset.side===side));$('#action-title').textContent=sideCopy[side][0];$('#action-copy').textContent=sideCopy[side][1];$('#status-live').textContent=side==='dog'?'已切换到比格犬一面；两侧手柄独立。':'已切换到茶叶人一面；仅一只前臂上下运动。';
 if(state.ready)applyView(fittedView(side),animate);
 updatePartButtons();updatePartInfo();highlight();
}
$$('[data-side]').forEach(b=>b.addEventListener('click',()=>setSide(b.dataset.side)));$('#flip-side').addEventListener('click',()=>setSide(state.side==='dog'?'tea':'dog'));
function setView(view){if(!['exterior','interior','connection'].includes(view))return;state.view=view;state.part=null;$$('[data-view]').forEach(b=>b.setAttribute('aria-pressed',b.dataset.view===view));
 for(const i of [33,34,42])parts.get(i)?.material.color.set(view==='exterior'?camColors.exterior:camColors.diagram);
 for(const i of [35,48,77,71,78]){const o=parts.get(i);if(!o)continue;o.material.transparent=view!=='exterior';o.material.opacity=view==='exterior'?1:(i===77?.12:.09);o.material.depthWrite=view==='exterior';o.castShadow=view==='exterior';}
 $('#part-buttons').hidden=view==='exterior';$('#side-info').hidden=view!=='exterior';$('#part-info').hidden=view==='exterior';updatePartButtons();updatePartInfo();highlight();requestRender();
}
$$('[data-view]').forEach(b=>b.addEventListener('click',()=>setView(b.dataset.view)));
function updatePartButtons(){const p=$('#part-buttons');p.innerHTML='';for(const d of partDefs[state.side]){const b=document.createElement('button');b.type='button';b.textContent=d.name;b.dataset.part=d.key;b.setAttribute('aria-pressed',state.part===d.key);b.addEventListener('click',()=>{state.part=d.key;updatePartInfo();highlight();});p.append(b);}p.hidden=state.view==='exterior';}
function updatePartInfo(){if(state.view==='exterior'){return;}const d=partDefs[state.side].find(x=>x.key===state.part)||partDefs[state.side][0];$('#part-title').textContent=d.name;$('#part-copy').textContent=d.copy;$('#part-photo').hidden=state.view!=='connection';if(state.view==='connection'){$('#part-photo').src='assets/'+d.photo;$('#part-photo').alt='真实连接与原型记录，静态实拍对照。';$('#part-credit').textContent='静态实拍对照 · 不随交互模型变形';}else $('#part-credit').textContent='点击部件名称，也可以直接点模型中的机构。';$$('[data-part]').forEach(b=>b.setAttribute('aria-pressed',b.dataset.part===d.key));}
function highlight(){if(!state.ready)return;const d=partDefs[state.side].find(x=>x.key===state.part),ids=d?.ids||[];for(const [i,o]of parts){o.material.emissive?.set(ids.includes(i)?'#2e4a27':'#000000');o.material.emissiveIntensity=ids.includes(i)?.3:0;}requestRender();}
$('#orbit-toggle').addEventListener('click',()=>{if(!state.ready)return;stopDrag();setDemo(false);if(transition)applyView(transition,false);state.observe=!state.observe;controls.enabled=state.observe;renderer.domElement.style.touchAction=state.observe?'none':'pan-y';stage.classList.toggle('observing',state.observe);$('#orbit-toggle').setAttribute('aria-pressed',state.observe);$('#orbit-toggle').textContent=state.observe?'返回手摇':'自由观察';if(!state.observe)setSide(state.side);requestRender();});
stage.addEventListener('click',e=>{if(!state.ready||state.view==='exterior'||e.target!==renderer.domElement||state.observe)return;const r=stage.getBoundingClientRect();pointer.set((e.clientX-r.left)/r.width*2-1,-(e.clientY-r.top)/r.height*2+1);raycaster.setFromCamera(pointer,camera);const hitPart=raycaster.intersectObjects([...parts.values()]).find(h=>!h.object.material.transparent);if(!hitPart)return;const def=partDefs[state.side].find(d=>d.ids.includes(hitPart.object.userData.cadIndex));if(def){state.part=def.key;updatePartInfo();highlight();}});
document.addEventListener('visibilitychange',()=>{visible=!document.hidden;if(!visible){stopDrag();setDemo(false);}else requestRender();});
reduced.addEventListener('change',()=>{if(reduced.matches){setDemo(false);if(transition)applyView(transition,false);requestRender();}});

const dialog=$('#media-dialog'),video=$('#real-video'),lightbox=$('#lightbox-image');let dialogTrigger=null;
function showVideo(){setDemo(false);dialogTrigger=document.activeElement;$('#dialog-title').textContent=state.side==='dog'?'比格犬 · 实物运行记录':'茶叶人 · 实物运行记录';lightbox.hidden=true;video.hidden=false;video.preload='metadata';video.poster='assets/'+(state.side==='dog'?'dog-real.webp':'whole.webp');video.src='assets/'+(state.side==='dog'?'dog-real.mp4':'tea-real.mp4');video.load();$('#dialog-caption').textContent='原始速度的实拍片段。录像与交互重建分开呈现；茶叶人动作幅度较小，录像中的遮挡会影响观察。';dialog.showModal();$('#dialog-close').focus();}
$('#video-open').addEventListener('click',showVideo);
$('#dialog-close').addEventListener('click',()=>dialog.close());dialog.addEventListener('close',()=>{video.pause();video.removeAttribute('src');video.load();lightbox.hidden=true;dialogTrigger?.focus({preventScroll:true});});dialog.addEventListener('click',e=>{if(e.target===dialog){const r=dialog.getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)dialog.close();}});
$$('[data-lightbox]').forEach(b=>b.addEventListener('click',()=>{dialogTrigger=b;video.hidden=true;lightbox.hidden=false;lightbox.src=b.dataset.lightbox;lightbox.alt=b.dataset.caption;$('#dialog-title').textContent='项目图像';$('#dialog-caption').textContent=b.dataset.caption;dialog.showModal();$('#dialog-close').focus();}));
$$('[data-venue]').forEach(b=>b.addEventListener('click',()=>{const mixc=b.dataset.venue==='mixc';$('#venue-detail').hidden=!mixc;$$('[data-venue]').forEach(x=>x.setAttribute('aria-pressed',x===b));$('#venue-photo').src='assets/'+(mixc?'mixc-wide.webp':'kucun.webp');$('#venue-photo').alt=mixc?'温州滨江万象城中庭的真实展览环境。':'三杯醒木实物与项目展板在库村青年共创基地陈列。';$('#venue-photo-button').dataset.lightbox=$('#venue-photo').getAttribute('src');$('#venue-photo-button').dataset.caption=mixc?'温州滨江万象城真实展出：原始影像中的现场画面。':'泰顺库村青年共创基地真实展出，图源：乐活库村。';$('#venue-credit').textContent=mixc?'真实展出记录 · 原始影像画面':'真实展出记录 · 乐活库村公众号图片';$('#venue-title').textContent=mixc?'温州 · 滨江万象城':'库村 · 青年共创基地';$('#venue-copy').textContent=mixc?'作品随后进入温州滨江万象城展出，让地方文化与手工机械在城市商业空间中被公众看见。':'温州肯恩大学产品设计工作室与南浦溪镇的校地合作，以机关木偶演绎泰顺地方文化。《三杯醒木》作为课程成果，在库村青年共创基地展出。';$('#venue-secondary').textContent=mixc?'从地方村落到城市商业空间，同一件手摇木偶面向不同环境中的公众展出。':'作品回到故事的来源地，与其他机械木偶共同呈现当地文化。';}));

window.trioDebug={
 getState:()=>({
  angles:{...angles},...state,dragging:!!drag,pose:{...lastPose},
  handQuaternion:teaLinkage?.elbow.quaternion.toArray(),
  fixedHand:bodyMeshes.find(m=>m.name==='TEA_07')?.matrixWorld.toArray(),
  camera:camera?.position.toArray(),
  projection:camera?.type,
  viewDirection:camera&&controls?camera.position.clone().sub(controls.target).normalize().toArray():null,
 }),
 setSide:s=>setSide(s,false),
 setView,
 setDemo,
 step:delta=>{advance(angles,state.side,delta);updatePose();},
 inspectTeaLink:()=>teaLinkage.inspect(),
 track:()=>{
  scene.updateMatrixWorld(true);
  const axis=axes[state.side],grip=gripWorld().sub(axis.origin);
  const start=Math.atan2(grip.dot(axis.v),grip.dot(axis.u));
  const rect=stage.getBoundingClientRect();
  return Array.from({length:73},(_,i)=>{
   const angle=start+TAU*i/72;
   const point=axis.origin.clone().addScaledVector(axis.u,Math.cos(angle)*axis.radius)
    .addScaledVector(axis.v,Math.sin(angle)*axis.radius);
   const screen=worldToStage(point);
   return {x:screen.x+rect.left,y:screen.y+rect.top};
  });
 },
 sourceCounts:()=>({cad:parts.size,figures:bodyMeshes.length}),
};
init();

$$('[data-sketch]').forEach(b=>b.addEventListener('click',()=>{const tea=b.dataset.sketch==='tea',src='assets/'+(tea?'tea-concept.webp':'concept.webp');$$('[data-sketch]').forEach(x=>x.setAttribute('aria-pressed',x===b));$('#sketch-image').src=src;$('#sketch-image').alt=tea?'茶叶人的原始构思：打字动作、凸轮与回位弹簧。':'比格犬的原始构思：点头、喝茶与凸轮。';$('#sketch-lightbox').dataset.lightbox=src;$('#sketch-lightbox').dataset.caption='原始构思草图：'+(tea?'打字一侧':'举杯一侧')+'。不是实物动作测试。';}));
