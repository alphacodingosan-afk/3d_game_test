import * as THREE from 'three';

export class CameraRig {
  constructor(camera, domElement, world) {
    this.camera = camera;
    this.domElement = domElement;
    this.world = world;

    this.yaw = 0; // Camera behind Pippa (+Z) looking North (-Z) toward Fountain & Bell Tower
    this.pitch = 0.28;
    this.distance = 5.4;
    this.minDistance = 2.4;
    this.maxDistance = 16.0;
    this.minPitch = -0.25;
    this.maxPitch = 1.15;

    this.isDragging = false;
    this.lastX = 0;
    this.lastY = 0;

    this._pivot = new THREE.Vector3();
    this._smoothPivot = new THREE.Vector3();
    this._desiredPos = new THREE.Vector3();
    this._initialized = false;

    this._bindEvents();
  }

  _bindEvents() {
    this.domElement.addEventListener('pointerdown', (e) => {
      if (e.button === 0 || e.button === 2) {
        this.isDragging = true;
        this.lastX = e.clientX;
        this.lastY = e.clientY;
        this.domElement.setPointerCapture?.(e.pointerId);
      }
    });

    window.addEventListener('pointermove', (e) => {
      if (document.pointerLockElement === this.domElement) {
        this.yaw -= e.movementX * 0.0042;
        this.pitch = THREE.MathUtils.clamp(
          this.pitch + e.movementY * 0.0036,
          this.minPitch,
          this.maxPitch
        );
        return;
      }

      if (!this.isDragging) return;
      const dx = e.clientX - this.lastX;
      const dy = e.clientY - this.lastY;
      this.lastX = e.clientX;
      this.lastY = e.clientY;

      this.yaw -= dx * 0.0055;
      this.pitch = THREE.MathUtils.clamp(
        this.pitch + dy * 0.0045,
        this.minPitch,
        this.maxPitch
      );
    });

    window.addEventListener('pointerup', () => {
      this.isDragging = false;
    });

    this.domElement.addEventListener('contextmenu', (e) => e.preventDefault());

    this.domElement.addEventListener(
      'wheel',
      (e) => {
        e.preventDefault();
        this.distance = THREE.MathUtils.clamp(
          this.distance + e.deltaY * 0.0045,
          this.minDistance,
          this.maxDistance
        );
      },
      { passive: false }
    );
  }

  update(dt, targetPos) {
    this._pivot.set(targetPos.x, targetPos.y + 1.48, targetPos.z);

    if (!this._initialized) {
      this._smoothPivot.copy(this._pivot);
      this._initialized = true;
    } else {
      const followBlend = 1 - Math.exp(-14 * Math.min(dt, 0.05));
      this._smoothPivot.lerp(this._pivot, followBlend);
    }

    const horizDist = this.distance * Math.cos(this.pitch);
    const vertDist = this.distance * Math.sin(this.pitch);

    this._desiredPos.set(
      this._smoothPivot.x + Math.sin(this.yaw) * horizDist,
      this._smoothPivot.y + vertDist,
      this._smoothPivot.z + Math.cos(this.yaw) * horizDist
    );

    const safePos = this.world.clampCameraPosition(this._smoothPivot, this._desiredPos);
    this.camera.position.copy(safePos);
    this.camera.lookAt(this._smoothPivot);
  }
}
