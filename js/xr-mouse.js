import * as THREE from 'three';

function makeCursor() {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 64;
  const ctx = canvas.getContext('2d');
  ctx.beginPath();
  ctx.arc(32, 32, 20, 0, 2 * Math.PI);
  ctx.strokeStyle = '#17202b';
  ctx.lineWidth = 12;
  ctx.stroke();
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 5;
  ctx.stroke();
  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.arc(32, 32, 3, 0, 2 * Math.PI);
  ctx.fill();
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  const cursor = new THREE.Sprite(new THREE.SpriteMaterial({
    map: texture, depthTest: false, depthWrite: false, toneMapped: false,
  }));
  cursor.name = 'VR mouse cursor';
  cursor.renderOrder = 101;
  cursor.visible = false;
  return cursor;
}

export class XRMousePointer {
  constructor(scene, rig, camera, xr) {
    Object.assign(this, { rig, camera, xr });
    this.cursor = makeCursor();
    this.grip = new THREE.Group();
    scene.add(this.cursor, this.grip);
    this.offset = new THREE.Vector2();
    this.rotation = new THREE.Quaternion();
    this.rigRotation = new THREE.Quaternion();
    this.hide();
  }

  point(event) {
    this.offset.set(
      THREE.MathUtils.clamp(2 * event.clientX / window.innerWidth - 1, -1, 1),
      THREE.MathUtils.clamp(1 - 2 * event.clientY / window.innerHeight, -1, 1),
    );
    this.activeUntil = performance.now() + 2400;
  }

  hide() {
    this.activeUntil = 0;
    this.cursor.visible = false;
  }

  aim(ray) {
    // Eye poses are relative to the rig. Use their midpoint and mean field of view so
    // an ordinary monitor coordinate gives one binocular target, even as the head turns.
    const eyes = this.xr.getCamera().cameras;
    const left = eyes[0] ?? this.camera, right = eyes[1] ?? left;
    ray.origin.copy(left.position).lerp(right.position, 0.5);
    this.rig.localToWorld(ray.origin);
    this.rotation.slerpQuaternions(left.quaternion, right.quaternion, 0.5);
    this.rotation.premultiply(this.rig.getWorldQuaternion(this.rigRotation));
    const l = left.projectionMatrix.elements, r = right.projectionMatrix.elements;
    ray.direction.set(this.offset.x * (1 / l[0] + 1 / r[0]) * 0.5,
      this.offset.y * (1 / l[5] + 1 / r[5]) * 0.5, -1).normalize().applyQuaternion(this.rotation);
    ray.at(0.64, this.grip.position);
    this.grip.quaternion.copy(this.rotation);
    this.grip.updateMatrixWorld();
  }

  display(ray, hit) {
    const distance = hit ? Math.max(0.08, hit.distance - 0.004) : 1.6;
    ray.at(distance, this.cursor.position);
    this.cursor.scale.setScalar(0.024 * distance);
    this.cursor.visible = true;
  }
}
