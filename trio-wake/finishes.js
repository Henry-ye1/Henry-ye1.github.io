import * as THREE from 'three';
import {toCreasedNormals} from 'three/addons/utils/BufferGeometryUtils.js';

function linearColor(hex) {
  const {r, g, b} = new THREE.Color(hex);
  return `vec3(${r.toFixed(6)}, ${g.toFixed(6)}, ${b.toFixed(6)})`;
}

const woodSurface = `
  uniform vec3 finishGrain;
  varying vec3 finishPosition;

  float finishHash(vec3 point) {
    vec3 p = fract(point * vec3(.1031,.1030,.0973));
    p += dot(p, p.yzx + 33.33);
    return fract((p.x + p.y) * p.z);
  }

  float finishNoise(vec3 point) {
    vec3 cell = floor(point);
    vec3 f = fract(point);
    vec3 t = f*f*(3.0-2.0*f);
    vec4 front = vec4(finishHash(cell), finishHash(cell+vec3(1.,0.,0.)),
      finishHash(cell+vec3(0.,1.,0.)), finishHash(cell+vec3(1.,1.,0.)));
    vec4 back = vec4(finishHash(cell+vec3(0.,0.,1.)), finishHash(cell+vec3(1.,0.,1.)),
      finishHash(cell+vec3(0.,1.,1.)), finishHash(cell+vec3(1.,1.,1.)));
    vec4 corners = mix(front, back, t.z);
    return mix(mix(corners.x,corners.y,t.x), mix(corners.z,corners.w,t.x), t.y);
  }

  vec2 woodTexture(vec3 p) {
    float seed = finishGrain.z;
    float drift = finishNoise(p*vec3(3.0, 1.5, 3.6)+seed);
    vec3 tree = p + vec3(-.57, 0., .73) + vec3(.025, 0., .041)*(drift-.5);
    float growth = length(tree.xz) * finishGrain.y * .61;
    float latewood = smoothstep(.26,.82,finishNoise(vec3(growth+seed, p.y*1.2, tree.z*.87)));
    vec3 fibreUV = tree*vec3(3.6*finishGrain.y, 6.6, 3.6*finishGrain.y) + seed;
    float fibres = mix(.5,finishNoise(fibreUV),1.0-smoothstep(.5,1.55,length(fwidth(fibreUV))));
    vec3 poreUV = tree*vec3(9.7*finishGrain.y, 38.0, 9.7*finishGrain.y) + seed;
    float pores = smoothstep(.72,.94,finishNoise(poreUV))
      * (1.0-smoothstep(.58,1.48,length(fwidth(poreUV))));
    float mottling = finishNoise(p*vec3(24., 21., 27.)+seed);
    float tone = -.13*(latewood-.5) + .16*(fibres-.5) + .037*(mottling-.5) - .091*pores;
    return vec2(tone, .49*(fibres-.5) + .28*(mottling-.5) - .35*pores);
  }

  vec3 grainNormal(vec3 point, vec3 n, float height, float faceSign) {
    vec3 dx = dFdx(point);
    vec3 dy = dFdy(point);
    vec3 a = cross(dy, n);
    vec3 b = cross(n, dx);
    float det = dot(dx, a) * faceSign;
    vec3 grad = sign(det) * (dFdx(height)*a + dFdy(height)*b);
    return normalize(max(abs(det), 1e-10) * n - grad);
  }

  float softOval(vec2 point, vec2 centre, vec2 radii) {
    return 1.0 - smoothstep(.90, 1.06, length((point - centre) / radii));
  }
`;

// The finish follows each part in mesh space as it moves.
function woodFinish(color, {paint = '', roughness = .89, grain = 1, spacing = 13, axis = 'y', seed = 0} = {}) {
  const material = new THREE.MeshPhysicalMaterial({
    color, roughness, specularIntensity: .32, side: THREE.DoubleSide,
  });
  const grainCoordinates = {x: 'p.yxz', y: 'p', z: 'p.zxy', xy: 'vec3(.80*p.x+.60*p.y, -.60*p.x+.80*p.y, p.z)'}[axis];
  material.onBeforeCompile = shader => {
    shader.uniforms.finishGrain = {value: new THREE.Vector3(grain, spacing, seed)};
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 finishPosition;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nfinishPosition = position;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${woodSurface}`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        vec3 p = finishPosition;
        ${paint}
        vec2 wood = woodTexture(${grainCoordinates}) * finishGrain.x;
        diffuseColor.rgb *= 1.0 + wood.x;
      `)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
        roughnessFactor = clamp(roughnessFactor - .26*wood.x, 0.74, 1.0);
      `)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        normal = grainNormal(-vViewPosition, normal, .00063*wood.y, faceDirection);
      `);
  };
  material.customProgramCacheKey = () => `trio-wood:${axis}:${paint}`;
  return material;
}

export const camColors = {exterior: '#987658', diagram: '#4b7459'};

export function lowerFinish(index) {
  if ([2, 3, 4, 79].includes(index)) {
    return new THREE.MeshStandardMaterial({color: '#747872', roughness: .39, metalness: .64});
  }
  const grain = {axis: 'z', seed: (index % 11) * .77};
  if ([33, 34, 42].includes(index)) return woodFinish(camColors.exterior, {...grain, axis: index === 42 ? 'x' : 'z', spacing: 23});
  if ([38, 43].includes(index)) {
    return woodFinish('#b58f60', {...grain, axis: index === 38 ? 'x' : 'z', roughness: .83});
  }
  if (index === 10) return woodFinish('#c5a681', {...grain, axis: 'xy', spacing: 25});
  if ([36, 37, 44, 46].includes(index)) return woodFinish('#8c6d50', {...grain, axis: index === 36 ? 'x' : index === 46 ? 'z' : 'y'});
  if ([0, 39].includes(index)) return woodFinish('#ac8865', grain);
  if (index === 77) return woodFinish('#b99474', {...grain, grain: 1.22, spacing: 19});
  if (index === 81) return woodFinish('#9e7c60', {...grain, grain: 1.07, spacing: 19});
  if ([71, 78, 80].includes(index)) return woodFinish('#a68669', {...grain, axis: 'y', spacing: 22});
  return woodFinish('#a68166', {...grain, grain: 1.12, spacing: 18});
}

// Round the corners of the original block-shaped carvings without moving their joints.
function softenBlock(mesh, radius) {
  const previous = mesh.geometry;
  previous.computeBoundingBox();
  const size = previous.boundingBox.getSize(new THREE.Vector3());
  const center = previous.boundingBox.getCenter(new THREE.Vector3());
  const flat = size.multiplyScalar(.5).addScalar(-radius);
  const segments = 7;
  const geometry = new THREE.BoxGeometry(1, 1, 1, segments, segments, segments);
  const positions = geometry.getAttribute('position');
  const normals = geometry.getAttribute('normal');
  const vertex = new THREE.Vector3();
  const normal = new THREE.Vector3();
  const halfCell = .5 / segments;

  for (let i = 0; i < positions.count; i++) {
    vertex.fromBufferAttribute(positions, i);
    const signX = Math.sign(vertex.x);
    const signY = Math.sign(vertex.y);
    const signZ = Math.sign(vertex.z);
    normal.set(
      vertex.x - signX * halfCell,
      vertex.y - signY * halfCell,
      vertex.z - signZ * halfCell
    ).normalize();
    const mark = Math.sin(9.2*vertex.x + 14.1*vertex.y + 11.3*vertex.z);
    const cut = 1 + .022*mark;
    positions.setXYZ(i,
      center.x + signX * flat.x + normal.x * radius * cut,
      center.y + signY * flat.y + normal.y * radius * cut,
      center.z + signZ * flat.z + normal.z * radius * cut
    );
    normals.setXYZ(i, normal.x, normal.y, normal.z);
  }
  mesh.geometry = geometry;
}

function addDetail(parent, detail, name, position) {
  detail.name = name;
  detail.position.set(...position);
  detail.traverse(object => {
    if (object.isMesh) {
      object.castShadow = true;
      object.receiveShadow = true;
    }
  });
  parent.add(detail);
}

function makeBow(material) {
  const outline = new THREE.Shape();
  outline.moveTo(0, .015);
  outline.quadraticCurveTo(.058, .020, .107, .053);
  outline.quadraticCurveTo(.132, .058, .135, .031);
  outline.lineTo(.135, -.033);
  outline.quadraticCurveTo(.130, -.058, .103, -.047);
  outline.quadraticCurveTo(.057, -.021, 0, -.015);
  outline.closePath();
  const geometry = new THREE.ExtrudeGeometry(outline, {
    depth: .016, bevelThickness: .009, bevelSize: .008, bevelSegments: 3, steps: 1,
  });
  const bow = new THREE.Group();
  const left = new THREE.Mesh(geometry, material);
  left.scale.x = -1;
  const knot = new THREE.Mesh(new THREE.SphereGeometry(1, 18, 12), material);
  knot.scale.set(.031, .033, .024);
  knot.position.z = .018;
  bow.add(left, new THREE.Mesh(geometry, material), knot);
  return bow;
}

const cream = linearColor('#d9c2a1');
const espresso = linearColor('#342b23');
const pine = linearColor('#25483b');

export function applyFigureFinishes(figures) {
  const suit = woodFinish('#333631', {grain: 1.08, seed: 4});
  const natural = woodFinish('#ceb294', {grain: 1.34, spacing: 20});
  const ears = woodFinish('#a57854', {grain: 1.23, spacing: 18, seed: 2});
  const red = woodFinish('#9a4f39', {grain: .85});
  const green = woodFinish('#427767', {grain: .94});
  const brass = woodFinish('#bd913e', {grain: .82});
  const darkerBrass = woodFinish('#a36d29', {grain: .52});
  const displayStand = new THREE.MeshStandardMaterial({color: '#797c70', roughness: .54, metalness: .34});
  const keycap = new THREE.MeshStandardMaterial({color: '#504d44', roughness: .72, metalness: .10});
  const cup = new THREE.MeshStandardMaterial({
    color: '#ebe5d5', transparent: true, opacity: .76, depthWrite: false,
    roughness: .38, side: THREE.DoubleSide,
  });

  const dogTorso = woodFinish('#333631', {grain: 1.13, paint: `
    float collarWidth = mix(.029, .185, smoothstep(-.38, .37, p.y));
    float shirt = (1.0-smoothstep(collarWidth, collarWidth+.010, abs(p.x)))
      * smoothstep(.170,.225,p.z) * smoothstep(-.38,-.35,p.y);
    diffuseColor.rgb = mix(diffuseColor.rgb, ${cream}, shirt);
  `});
  const dogHead = woodFinish('#c08f61', {grain: 1.27, spacing: 17, paint: `
    float front = smoothstep(.13,.215,p.z);
    float blazeWidth = mix(.175,.020,smoothstep(1.31,1.99,p.y));
    float blaze = (1.0-smoothstep(blazeWidth,blazeWidth+.016,abs(p.x+.016*sin(p.y*9.0))))
      * (1.0-smoothstep(1.975,2.02,p.y)) * front;
    diffuseColor.rgb = mix(diffuseColor.rgb,${cream},blaze*.88);

    float eyeX = abs(p.x)-.239;
    float eyeY = p.y-1.793+.19*eyeX;
    vec2 eye = vec2(eyeX,eyeY);
    float shade = softOval(eye,vec2(0.,-.030),vec2(.150,.050));
    float lid = softOval(eye,vec2(0.,.015),vec2(.158,.038));
    float white = softOval(eye,vec2(0.,-.009),vec2(.130,.028));
    float pupil = softOval(eye,vec2(-.008,-.011),vec2(.059,.046));
    diffuseColor.rgb = mix(diffuseColor.rgb,${linearColor('#845533')},front*shade*.45);
    diffuseColor.rgb = mix(diffuseColor.rgb,${espresso},front*lid);
    diffuseColor.rgb = mix(diffuseColor.rgb,${cream},front*white*.95);
    diffuseColor.rgb = mix(diffuseColor.rgb,${espresso},front*white*pupil);
  `});

  const teaTorso = woodFinish('#ceb395', {grain: 1.22, spacing: 20, paint: `
    float front = smoothstep(.15,.221,p.z);
    float back = smoothstep(.130,.194,-p.z);
    float bib = (1.0-smoothstep(.259,.274,abs(p.x))) * (1.0-smoothstep(.642,.667,p.y));
    float strapCentre = mix(.209,.144,smoothstep(.60,.97,p.y));
    float straps = (1.0-smoothstep(.045,.060,abs(abs(p.x)-strapCentre)))
      * smoothstep(.565,.645,p.y);
    float apron = max(front*max(bib,straps),back*(1.0-smoothstep(.257,.276,abs(p.x))));
    diffuseColor.rgb = mix(diffuseColor.rgb,${linearColor('#457e70')},apron);
  `});
  const teaHead = woodFinish('#4e8b78', {grain: 1.26, spacing: 17, paint: `
    float front = smoothstep(.105,.231,p.z);
    float face = softOval(p.xy,vec2(.012,1.711),vec2(.338,.362))*front;
    diffuseColor.rgb = mix(diffuseColor.rgb,${cream},face);
    float eyeX = abs(p.x-.006)-.145;
    vec2 eye = vec2(eyeX,p.y-1.797);
    float dark = softOval(eye,vec2(0.,0.),vec2(.052,.083));
    float glint = softOval(eye,vec2(-.014,.027),vec2(.016,.019));
    float blush = softOval(vec2(abs(p.x-.006),p.y),vec2(.221,1.679),vec2(.061,.029));
    diffuseColor.rgb = mix(diffuseColor.rgb,${linearColor('#bd784b')},face*blush*.66);
    diffuseColor.rgb = mix(diffuseColor.rgb,${pine},face*dark);
    diffuseColor.rgb = mix(diffuseColor.rgb,${linearColor('#eddbb7')},face*dark*glint);
    float stem = .030 + .22*(p.y-1.8)*(p.y-1.8) - .065*sin(p.y*2.7);
    float stroke = 1.0-smoothstep(.013,.028,abs(p.x-stem));
    float leafHeight = smoothstep(1.41,1.60,p.y) * (1.0-smoothstep(2.21,2.36,p.y));
    float back = smoothstep(.04,.135,-p.z);
    float vein = stroke * leafHeight * back;
    diffuseColor.rgb = mix(diffuseColor.rgb,${linearColor('#83a37b')},vein*.66);
  `});

  const display = woodFinish('#9a9788', {grain: .36, roughness: .83, paint: `
    float screen = smoothstep(.013,.024,-p.z) *
      (1.0-smoothstep(.296,.310,abs(p.x))) * (1.0-smoothstep(.150,.161,abs(p.y)));
    diffuseColor.rgb = mix(diffuseColor.rgb,${linearColor('#363f38')},screen);
  `});

  const meshes = new Map();
  figures.traverse(object => { if (object.isMesh) meshes.set(object.name, object); });
  const materials = new Map([
    ['DOG_00', dogTorso], ['DOG_02', dogHead], ['DOG_03', ears], ['DOG_04', ears],
    ['DOG_05', suit], ['DOG_07', suit], ['DOG_08', suit], ['DOG_10', cup],
    ['DOG_11', suit], ['DOG_12', suit], ['TEA_00', teaTorso], ['TEA_02', teaHead],
    ['TEA_03', brass], ['TEA_04', darkerBrass], ['TEA_11', display],
    ['TEA_34', displayStand], ['TEA_35', displayStand], ['TEA_36', display],
  ]);
  for (const [name, mesh] of meshes) {
    const source = mesh.userData.sourceObject;
    mesh.material = materials.get(name) ?? (source.startsWith('Key block') || source === 'Space bar' ? keycap : natural);
  }

  const bevels = {
    DOG_00: .035, DOG_07: .026, DOG_08: .033, DOG_09: .044,
    DOG_11: .026, DOG_12: .033, DOG_13: .044,
    TEA_05: .026, TEA_06: .025, TEA_07: .032, TEA_08: .027,
    TEA_09: .026, TEA_10: .033, TEA_11: .012, TEA_36: .014,
  };
  for (const [name, radius] of Object.entries(bevels)) softenBlock(meshes.get(name), radius);
  for (const name of ['DOG_02','DOG_03','DOG_04','TEA_02']) {
    const mesh = meshes.get(name);
    mesh.geometry = toCreasedNormals(mesh.geometry, THREE.MathUtils.degToRad(35));
  }

  addDetail(meshes.get('DOG_00'), makeBow(red), 'Red bow tie', [0, .249, .229]);
  addDetail(meshes.get('TEA_00'), makeBow(green), 'Green bow tie', [0, .751, .240]);
  const tearGeometry = new THREE.SphereGeometry(1, 20, 14);
  const points = tearGeometry.getAttribute('position');
  for (let i = 0; i < points.count; i++) {
    const height = points.getY(i);
    points.setX(i, points.getX(i) * (1 - .43*height) - .20*height);
    points.setZ(i, points.getZ(i) * (1 - .31*height));
  }
  tearGeometry.computeVertexNormals();
  const tear = new THREE.Mesh(tearGeometry, woodFinish('#597e8a', {roughness: .52, grain: .26}));
  tear.scale.set(.038, .068, .021);
  addDetail(meshes.get('DOG_02'), tear, 'Blue tear', [.199, 1.328, .264]);

  // Shift the miniature monitor clear of the typing hand in the default view.
  const screen = meshes.get('TEA_36');
  screen.scale.x *= .85;
  screen.scale.y *= .79;
  screen.position.y -= .016;
  for (const name of ['TEA_34', 'TEA_35', 'TEA_36']) meshes.get(name).position.x -= .095;
}
