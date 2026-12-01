import * as THREE from 'three';

const xAxis = new THREE.Vector3(1, 0, 0);
const yAxis = new THREE.Vector3(0, 1, 0);
const zAxis = new THREE.Vector3(0, 0, 1);
const rodBottom = new THREE.Vector3(-.00247, .72785, .45972);
const rodTop = new THREE.Vector3(-.34633, 1.18813, .45972);
const rodRadius = .015;

export function bindTeaLinkage(scene, figures, movingHand, rocker, rod, deck, rockerAngles) {
  const mesh = name => figures.find(part => part.name === name);
  const figureShift = new THREE.Vector3(-.2056, 0, -.010);
  for (let i = 0; i <= 10; i++) {
    mesh(`TEA_${String(i).padStart(2, '0')}`).position.add(figureShift);
  }
  const palm = mesh('TEA_10');
  palm.scale.z *= 1.36;
  const keyboardShift = new THREE.Vector3(-.180, -.0235, .105);
  for (let i = 11; i <= 33; i++) {
    mesh(`TEA_${i}`).position.add(keyboardShift);
  }
  for (const name of ['TEA_34', 'TEA_35', 'TEA_36']) mesh(name).position.x += .19;

  const elbow = new THREE.Group();
  elbow.name = 'Tea forearm hinge';
  elbow.position.set(-.2142, 1.30867, .2697).add(figureShift);
  scene.add(elbow);
  for (const part of movingHand) elbow.attach(part);

  // The actual fastening is obscured in the footage. The web model seats
  // the CAD rod inside the underside of the front of the reconstructed hand.
  const palmSocket = new THREE.Vector3(0, -.047, .0615);
  const socketOffset = palm.localToWorld(palmSocket.clone()).sub(elbow.position);
  const lowerOffset = rodBottom.clone().sub(rocker.position);
  const restAngle = THREE.MathUtils.degToRad(6);
  const loweredSocket = socketOffset.clone().applyAxisAngle(xAxis, restAngle).add(elbow.position);
  const lower = new THREE.Vector3();
  const upper = new THREE.Vector3();
  const direction = new THREE.Vector3();
  const rodLength = Math.max(...rockerAngles.map(degrees => lower
    .copy(lowerOffset).applyAxisAngle(zAxis, THREE.MathUtils.degToRad(degrees))
    .add(rocker.position).distanceTo(loweredSocket)));

  const sourceLength = rodBottom.distanceTo(rodTop);
  const sourceDirection = rodTop.clone().sub(rodBottom).normalize();
  const seatDepth = .022;
  // Extend just the hidden end of the rod into the rocker socket.
  const positions = rod.geometry.getAttribute('position');
  const point = new THREE.Vector3();
  for (let i = 0; i < positions.count; i++) {
    point.fromBufferAttribute(positions, i);
    if (point.sub(rodBottom).dot(sourceDirection) >= sourceLength / 2) continue;
    point.add(rodBottom).addScaledVector(sourceDirection, -seatDepth);
    positions.setXYZ(i, point.x, point.y, point.z);
  }
  positions.needsUpdate = true;
  rod.geometry.computeBoundingBox();
  rod.geometry.computeBoundingSphere();

  const link = new THREE.Group();
  link.name = 'Inclined wooden link';
  link.position.copy(rodBottom);
  link.quaternion.setFromUnitVectors(yAxis, sourceDirection);
  scene.add(link);
  link.attach(rod);
  link.scale.y = rodLength / sourceLength;
  const desk = [deck, ...figures.filter(part => /^TEA_(1[1-9]|2\d|3[0-3])$/.test(part.name))];

  function pose() {
    lower.copy(lowerOffset).applyQuaternion(rocker.quaternion).add(rocker.position);
    // The crank determines the lower pivot. Find the forearm angle at which
    // the distance between the two pivots equals the length of the rigid link.
    let raised = restAngle - THREE.MathUtils.degToRad(24);
    let lowered = restAngle;
    for (let i = 0; i < 24; i++) {
      const angle = (raised + lowered) / 2;
      upper.copy(socketOffset).applyAxisAngle(xAxis, angle).add(elbow.position);
      if (upper.distanceToSquared(lower) > rodLength * rodLength) raised = angle;
      else lowered = angle;
    }
    const angle = (raised + lowered) / 2;
    elbow.quaternion.setFromAxisAngle(xAxis, angle);
    upper.copy(socketOffset).applyQuaternion(elbow.quaternion).add(elbow.position);
    link.position.copy(lower);
    link.quaternion.setFromUnitVectors(yAxis, direction.subVectors(upper, lower).normalize());
    return restAngle - angle;
  }

  function inspect() {
    scene.updateMatrixWorld(true);
    const bottom = rod.localToWorld(rodBottom.clone());
    const top = rod.localToWorld(rodTop.clone());
    const vector = top.clone().sub(bottom).normalize();
    const tangent = new THREE.Vector3().crossVectors(vector, zAxis).normalize();
    const bitangent = new THREE.Vector3().crossVectors(vector, tangent);
    const ray = new THREE.Raycaster(bottom.clone(), vector, 0, bottom.distanceTo(top));
    const hits = ray.intersectObjects(desk, false);
    const seatedInPalm = ray.intersectObject(palm, false).length > 0;
    const insertion = seatDepth * link.scale.y;
    ray.ray.origin.copy(bottom).addScaledVector(vector, -insertion);
    ray.far = insertion;
    const seatedInRocker = ray.intersectObjects(rocker.children, false).length > 0;
    ray.far = bottom.distanceTo(top);
    for (let i = 0; i < 16; i++) {
      const angle = i * Math.PI / 8;
      ray.ray.origin.copy(bottom)
        .addScaledVector(tangent, Math.cos(angle) * rodRadius)
        .addScaledVector(bitangent, Math.sin(angle) * rodRadius);
      hits.push(...ray.intersectObjects(desk, false));
    }
    return {
      lowerGap: bottom.distanceTo(rocker.localToWorld(lowerOffset.clone())),
      upperGap: top.distanceTo(palm.localToWorld(palmSocket.clone())),
      rodLength: bottom.distanceTo(top),
      palmHeight: top.y,
      collisions: [...new Set(hits.map(hit => hit.object.name))],
      seatedInPalm,
      seatedInRocker,
    };
  }

  return {elbow, pose, inspect};
}
