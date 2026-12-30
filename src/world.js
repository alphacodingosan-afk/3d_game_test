import * as THREE from 'three';
import {
  computeBoundsTree,
  disposeBoundsTree,
  acceleratedRaycast,
} from 'three-mesh-bvh';
import { MedievalCityBuilder } from './medievalCity.js';

// Patch Three.js prototypes once for fast BVH raycasting across modular city meshes
THREE.BufferGeometry.prototype.computeBoundsTree = computeBoundsTree;
THREE.BufferGeometry.prototype.disposeBoundsTree = disposeBoundsTree;
THREE.Mesh.prototype.raycast = acceleratedRaycast;

const GRID_CELL_SIZE = 10;

class SpatialHashGrid {
  constructor(cellSize = GRID_CELL_SIZE) {
    this.cellSize = cellSize;
    this.cells = new Map();
    this.largeMeshes = [];
  }

  insert(mesh) {
    const box = new THREE.Box3().setFromObject(mesh);
    if (box.isEmpty()) return;
    const spanX = box.max.x - box.min.x;
    const spanZ = box.max.z - box.min.z;

    // Very large meshes (like countryside terrain) always participate
    if (spanX > 60 || spanZ > 60) {
      this.largeMeshes.push(mesh);
      return;
    }

    const minCx = Math.floor(box.min.x / this.cellSize);
    const maxCx = Math.floor(box.max.x / this.cellSize);
    const minCz = Math.floor(box.min.z / this.cellSize);
    const maxCz = Math.floor(box.max.z / this.cellSize);

    for (let cx = minCx; cx <= maxCx; cx++) {
      for (let cz = minCz; cz <= maxCz; cz++) {
        const key = `${cx},${cz}`;
        let list = this.cells.get(key);
        if (!list) {
          list = [];
          this.cells.set(key, list);
        }
        list.push(mesh);
      }
    }
  }

  query(x, z, radius = 1) {
    const minCx = Math.floor((x - radius) / this.cellSize);
    const maxCx = Math.floor((x + radius) / this.cellSize);
    const minCz = Math.floor((z - radius) / this.cellSize);
    const maxCz = Math.floor((z + radius) / this.cellSize);

    const out = this.largeMeshes.slice();
    const seen = new Set(out);

    for (let cx = minCx; cx <= maxCx; cx++) {
      for (let cz = minCz; cz <= maxCz; cz++) {
        const list = this.cells.get(`${cx},${cz}`);
        if (!list) continue;
        for (let i = 0; i < list.length; i++) {
          const m = list[i];
          if (!seen.has(m)) {
            seen.add(m);
            out.push(m);
          }
        }
      }
    }
    return out;
  }
}

export class World {
  constructor(scene) {
    this.scene = scene;
    this.cityRoot = null;
    this.walkableGrid = new SpatialHashGrid(10);
    this.wallGrid = new SpatialHashGrid(10);
    this.solidBoxes = [];
    this.buildingEntries = [];
    this.landmarks = [];
    this.animatedObjects = [];
    this.clouds = [];

    this.worldBounds = {
      minX: -120,
      maxX: 120,
      minZ: -120,
      maxZ: 120,
    };
    this.spawnPoint = new THREE.Vector3(0, 0.02, 10);

    this._raycaster = new THREE.Raycaster();
    this._raycaster.firstHitOnly = false;
    this._camRaycaster = new THREE.Raycaster();
    this._camRaycaster.firstHitOnly = true;

    this._downDir = new THREE.Vector3(0, -1, 0);
    this._tmpOrigin = new THREE.Vector3();
    this._tmpDir = new THREE.Vector3();
    this._sunOffset = new THREE.Vector3(52, 78, 42);

    this._setupEnvironment();
  }

  _setupEnvironment() {
    // Warm sunlit golden-afternoon medieval atmosphere
    this.scene.fog = new THREE.FogExp2(0xd8e8f5, 0.0042);
    this.scene.background = new THREE.Color(0x9ac8eb);

    // Gradient sky dome with warm golden horizon, sun halo & soft painterly drifting GLSL clouds
    const skyGeo = new THREE.SphereGeometry(520, 40, 24);
    this.skyMat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      uniforms: {
        uTime: { value: 0 },
        uSunDir: { value: this._sunOffset.clone().normalize() },
        topColor: { value: new THREE.Color(0x2e78d2) },
        midColor: { value: new THREE.Color(0x7db7ea) },
        horizonColor: { value: new THREE.Color(0xfde6c4) },
        bottomColor: { value: new THREE.Color(0x88a96b) },
      },
      vertexShader: `
        varying vec3 vLocalDir;
        void main() {
          vLocalDir = normalize(position);
          vec4 worldPosition = modelMatrix * vec4(position, 1.0);
          gl_Position = projectionMatrix * viewMatrix * worldPosition;
        }
      `,
      fragmentShader: `
        uniform float uTime;
        uniform vec3 uSunDir;
        uniform vec3 topColor;
        uniform vec3 midColor;
        uniform vec3 horizonColor;
        uniform vec3 bottomColor;
        varying vec3 vLocalDir;

        float hash(vec2 p) {
          return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
        }

        float noise2(vec2 p) {
          vec2 i = floor(p);
          vec2 f = fract(p);
          vec2 u = f * f * (3.0 - 2.0 * f);
          return mix(
            mix(hash(i + vec2(0.0, 0.0)), hash(i + vec2(1.0, 0.0)), u.x),
            mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x),
            u.y
          );
        }

        float fbm(vec2 p) {
          float v = 0.0;
          float a = 0.5;
          mat2 rot = mat2(0.8, 0.6, -0.6, 0.8);
          for (int i = 0; i < 5; i++) {
            v += a * noise2(p);
            p = rot * p * 2.04 + vec2(1.7, 9.2);
            a *= 0.5;
          }
          return v;
        }

        void main() {
          vec3 d = normalize(vLocalDir);
          float h = d.y;

          // Rich sunlit sky gradient
          vec3 skyCol;
          if (h >= 0.0) {
            vec3 lower = mix(horizonColor, midColor, smoothstep(0.0, 0.28, h));
            skyCol = mix(lower, topColor, smoothstep(0.18, 0.85, h));
          } else {
            skyCol = mix(horizonColor, bottomColor, clamp(-h * 3.0, 0.0, 1.0));
          }

          // Soft golden sun disc & atmospheric glow
          float sunDot = max(dot(d, uSunDir), 0.0);
          skyCol += vec3(1.0, 0.90, 0.70) * pow(sunDot, 10.0) * 0.35;
          skyCol += vec3(1.0, 0.97, 0.88) * smoothstep(0.996, 0.9995, sunDot) * 0.9;

          // Soft volumetric painterly cumulus clouds projected onto curved sky plane
          if (h > 0.025) {
            vec2 cloudUV = d.xz / (h + 0.18) * 0.78;
            vec2 wind = vec2(uTime * 0.012, uTime * 0.005);
            float base = fbm(cloudUV + wind);
            float detail = fbm(cloudUV * 2.4 - wind * 1.4);
            float density = smoothstep(0.49, 0.74, base * 0.78 + detail * 0.26);

            // Sample slightly toward sun for soft self-shadowing (warm sunlit tops, cool lavender-blue undersides)
            float litSample = fbm(cloudUV + wind + uSunDir.xz * 0.11);
            float lightDiff = clamp((base - litSample) * 2.6 + 0.58, 0.0, 1.0);

            vec3 cloudShadow = vec3(0.75, 0.80, 0.90);
            vec3 cloudLit = vec3(1.0, 0.98, 0.94);
            vec3 cloudCol = mix(cloudShadow, cloudLit, lightDiff);
            // Warm golden rim near sun
            cloudCol += vec3(0.18, 0.12, 0.05) * pow(sunDot, 4.0);

            // Fade smoothly into horizon mist so clouds never clip sharply
            float horizonFade = smoothstep(0.03, 0.22, h);
            skyCol = mix(skyCol, cloudCol, density * horizonFade * 0.88);
          }

          gl_FragColor = vec4(skyCol, 1.0);
        }
      `,
    });
    this.skyDome = new THREE.Mesh(skyGeo, this.skyMat);
    this.scene.add(this.skyDome);

    // Sky/ground hemisphere bounce light
    const hemiLight = new THREE.HemisphereLight(0xdbeafe, 0x8a7254, 1.0);
    hemiLight.position.set(0, 80, 0);
    this.scene.add(hemiLight);

    // Warm golden directional sun light with tight player-following shadow frustum
    this.sunLight = new THREE.DirectionalLight(0xfff1d6, 2.25);
    this.sunLight.castShadow = true;
    this.sunLight.shadow.mapSize.set(2048, 2048);
    const d = 48;
    this.sunLight.shadow.camera.left = -d;
    this.sunLight.shadow.camera.right = d;
    this.sunLight.shadow.camera.top = d;
    this.sunLight.shadow.camera.bottom = -d;
    this.sunLight.shadow.camera.near = 10;
    this.sunLight.shadow.camera.far = 220;
    this.sunLight.shadow.bias = -0.0004;
    this.sunLight.shadow.normalBias = 0.035;
    this.scene.add(this.sunLight);
    this.scene.add(this.sunLight.target);

    // Cool sky fill light from opposite direction for rich architectural depth
    const fillLight = new THREE.DirectionalLight(0x93c5fd, 0.55);
    fillLight.position.set(-60, 45, -55);
    this.scene.add(fillLight);
  }

  async load(onProgress) {
    const builder = new MedievalCityBuilder();
    await builder.loadAssets((p) => {
      if (onProgress) onProgress(p * 0.85);
    });

    if (onProgress) onProgress(0.9);
    const city = builder.buildCity();

    this.cityRoot = city.root;
    this.scene.add(this.cityRoot);

    for (const m of city.walkableMeshes) {
      this.walkableGrid.insert(m);
    }
    for (const m of city.wallMeshes) {
      this.wallGrid.insert(m);
    }
    this.solidBoxes = city.solidBoxes || [];

    this.buildingEntries = city.buildingsMeta.map((b) => ({
      ...b,
      box: new THREE.Box3(
        new THREE.Vector3(b.minX, 0, b.minZ),
        new THREE.Vector3(b.maxX, 8, b.maxZ)
      ),
    }));
    this.landmarks = city.landmarks;
    this.animatedObjects = city.animatedObjects;
    this.worldBounds = city.worldBounds;
    this.spawnPoint = city.spawnPoint;

    if (onProgress) onProgress(1.0);
    this.updateFocus(this.spawnPoint, 0);
    return this.spawnPoint;
  }

  /**
   * Finds the highest walkable surface at (x, z) at or below maxY.
   */
  sampleGround(x, z, maxY) {
    this._tmpOrigin.set(x, maxY, z);
    this._raycaster.set(this._tmpOrigin, this._downDir);
    this._raycaster.near = 0;
    this._raycaster.far = 45;

    const candidates = this.walkableGrid.query(x, z, 1.5);
    if (candidates.length === 0) return null;

    const hits = this._raycaster.intersectObjects(candidates, false);
    if (hits.length === 0) return null;

    for (let i = 0; i < hits.length; i++) {
      const h = hits[i];
      // Ensure hit is truly walkable (not vertical underside)
      if (!h.face || h.face.normal.y > 0.25) {
        return {
          y: h.point.y,
          normalY: h.face ? h.face.normal.y : 1,
          object: h.object,
        };
      }
    }

    return {
      y: hits[0].point.y,
      normalY: 1,
      object: hits[0].object,
    };
  }

  /**
   * Resolves horizontal movement against walls, doors, corners, fences, and solid furniture boxes.
   * Combines 5-height x 16-angle BVH raycasting + unbreakable circle-vs-AABB furniture collision!
   */
  resolveHorizontalCollision(position, radius = 0.44) {
    // 1. Solid furniture AABB push-out (pews, tables, benches, beds, bars, forges, altars)
    const playerBottom = position.y + 0.15;
    const playerTop = position.y + 1.72;
    for (let i = 0; i < this.solidBoxes.length; i++) {
      const b = this.solidBoxes[i];
      if (playerTop <= b.min.y || playerBottom >= b.max.y) continue;

      const closestX = THREE.MathUtils.clamp(position.x, b.min.x, b.max.x);
      const closestZ = THREE.MathUtils.clamp(position.z, b.min.z, b.max.z);
      const dx = position.x - closestX;
      const dz = position.z - closestZ;
      const distSq = dx * dx + dz * dz;

      if (distSq < radius * radius) {
        if (distSq > 1e-6) {
          const dist = Math.sqrt(distSq);
          const push = radius - dist + 0.008;
          position.x += (dx / dist) * push;
          position.z += (dz / dist) * push;
        } else {
          // Inside box: push out along shallowest axis
          const penL = Math.abs(position.x - b.min.x);
          const penR = Math.abs(b.max.x - position.x);
          const penN = Math.abs(position.z - b.min.z);
          const penS = Math.abs(b.max.z - position.z);
          const m = Math.min(penL, penR, penN, penS);
          if (m === penL) position.x = b.min.x - radius;
          else if (m === penR) position.x = b.max.x + radius;
          else if (m === penN) position.z = b.min.z - radius;
          else position.z = b.max.z + radius;
        }
      }
    }

    // 2. BVH mesh raycast collision across 5 body heights x 16 angles (zero blind spots!)
    const nearby = this.wallGrid.query(position.x, position.z, radius + 1.6);
    if (nearby.length === 0) return;

    const rayHeights = [0.28, 0.48, 0.78, 1.12, 1.48];
    if (!this._radialDirs) {
      this._radialDirs = [];
      for (let i = 0; i < 16; i++) {
        const a = (i / 16) * Math.PI * 2;
        this._radialDirs.push([Math.cos(a), Math.sin(a)]);
      }
    }
    const dirs = this._radialDirs;

    this._camRaycaster.near = 0;
    this._camRaycaster.far = radius;

    for (let iter = 0; iter < 3; iter++) {
      let pushed = false;
      for (let hIdx = 0; hIdx < rayHeights.length; hIdx++) {
        const ry = position.y + rayHeights[hIdx];
        for (let dIdx = 0; dIdx < dirs.length; dIdx++) {
          const [dx, dz] = dirs[dIdx];
          this._tmpOrigin.set(position.x, ry, position.z);
          this._tmpDir.set(dx, 0, dz);
          this._camRaycaster.set(this._tmpOrigin, this._tmpDir);

          const hits = this._camRaycaster.intersectObjects(nearby, false);
          if (hits.length > 0 && hits[0].distance < radius) {
            const push = radius - hits[0].distance + 0.012;
            position.x -= dx * push;
            position.z -= dz * push;
            pushed = true;
          }
        }
      }
      if (!pushed) break;
    }
  }

  /**
   * Prevents the third-person camera from clipping through walls, ceilings, or terrain
   * WITHOUT ever snapping the camera upward onto an overhead 2nd floor!
   */
  clampCameraPosition(pivot, desiredPos) {
    const safePos = desiredPos.clone();

    // 1. Keep camera slightly above the ground directly below it,
    //    starting the probe NO HIGHER than pivot.y + 0.35 so overhead ceilings/2nd floors are never hit!
    const maxGroundProbeY = Math.min(pivot.y + 0.35, safePos.y + 0.45);
    const ground = this.sampleGround(safePos.x, safePos.z, maxGroundProbeY);
    if (ground && safePos.y < ground.y + 0.38) {
      safePos.y = ground.y + 0.38;
    }

    // 2. Raycast from player head pivot to desired camera position so walls, doorways & ceilings
    //    always pull the camera cleanly inward in front of the obstacle (keeping Pippa visible!)
    const dir = this._tmpDir.subVectors(safePos, pivot);
    const dist = dir.length();
    if (dist < 0.01) return safePos;
    dir.divideScalar(dist);

    this._camRaycaster.set(pivot, dir);
    this._camRaycaster.near = 0.15;
    this._camRaycaster.far = dist;

    const midX = (pivot.x + safePos.x) * 0.5;
    const midZ = (pivot.z + safePos.z) * 0.5;
    const walls = this.wallGrid.query(midX, midZ, dist * 0.55 + 2);
    const floors = this.walkableGrid.query(midX, midZ, dist * 0.55 + 2);
    const candidates = [...walls, ...floors];

    const hits = this._camRaycaster.intersectObjects(candidates, false);
    if (hits.length > 0) {
      const safeDist = Math.max(0.75, hits[0].distance - 0.32);
      return pivot.clone().addScaledVector(dir, safeDist);
    }

    return safePos;
  }

  /**
   * Fast look-ahead obstacle check for smart Animal/NPC steering (checks walls, fountain & solidBoxes).
   */
  hasObstacleAhead(pos, dirX, dirZ, lookDist = 1.6, clearance = 0.4) {
    // 1. Check solid furniture / stair side boxes along probe midpoint & tip
    const checkBottom = pos.y + 0.15;
    const checkTop = pos.y + 1.0;
    for (const frac of [0.5, 1.0]) {
      const px = pos.x + dirX * lookDist * frac;
      const pz = pos.z + dirZ * lookDist * frac;
      // Keep animals comfortably outside the Central Fountain's stepped plinth (0, 2, r=4.15m)
      if (pos.y < 1.8 && Math.hypot(px - 0, pz - 2) < 4.15) {
        return true;
      }
      for (let i = 0; i < this.solidBoxes.length; i++) {
        const b = this.solidBoxes[i];
        if (checkTop <= b.min.y || checkBottom >= b.max.y) continue;
        if (
          px >= b.min.x - clearance &&
          px <= b.max.x + clearance &&
          pz >= b.min.z - clearance &&
          pz <= b.max.z + clearance
        ) {
          return true;
        }
      }
    }

    // 2. BVH raycast against nearby walls/stalls/fountain/trees
    const midX = pos.x + dirX * lookDist * 0.5;
    const midZ = pos.z + dirZ * lookDist * 0.5;
    const nearby = this.wallGrid.query(midX, midZ, lookDist * 0.6 + 1.2);
    if (nearby.length === 0) return false;

    this._tmpOrigin.set(pos.x, pos.y + 0.45, pos.z);
    this._tmpDir.set(dirX, 0, dirZ);
    this._camRaycaster.set(this._tmpOrigin, this._tmpDir);
    this._camRaycaster.near = 0.05;
    this._camRaycaster.far = lookDist;
    return this._camRaycaster.intersectObjects(nearby, false).length > 0;
  }

  /**
   * Returns true if a candidate roam waypoint (x, y, z) is clear of the fountain, buildings & solid furniture.
   */
  isPointClear(x, y, z, clearance = 0.75) {
    if (x < this.worldBounds.minX + 4 || x > this.worldBounds.maxX - 4) return false;
    if (z < this.worldBounds.minZ + 4 || z > this.worldBounds.maxZ - 4) return false;
    // Avoid Central Fountain basin & steps
    if (y < 1.8 && Math.hypot(x - 0, z - 2) < 4.55) return false;

    for (let i = 0; i < this.buildingEntries.length; i++) {
      const b = this.buildingEntries[i];
      if (
        x >= b.minX - clearance &&
        x <= b.maxX + clearance &&
        z >= b.minZ - clearance &&
        z <= b.maxZ + clearance
      ) {
        return false;
      }
    }
    for (let i = 0; i < this.solidBoxes.length; i++) {
      const b = this.solidBoxes[i];
      if (y + 0.9 <= b.min.y || y + 0.1 >= b.max.y) continue;
      if (
        x >= b.min.x - clearance &&
        x <= b.max.x + clearance &&
        z >= b.min.z - clearance &&
        z <= b.max.z + clearance
      ) {
        return false;
      }
    }
    return true;
  }

  clampToWorldBounds(position) {
    position.x = THREE.MathUtils.clamp(position.x, this.worldBounds.minX, this.worldBounds.maxX);
    position.z = THREE.MathUtils.clamp(position.z, this.worldBounds.minZ, this.worldBounds.maxZ);
  }

  getNearestLandmark(x, z) {
    let best = null;
    let bestDistSq = Infinity;

    for (let i = 0; i < this.landmarks.length; i++) {
      const lm = this.landmarks[i];
      const dx = lm.x - x;
      const dz = lm.z - z;
      const d2 = dx * dx + dz * dz;
      if (d2 < bestDistSq) {
        bestDistSq = d2;
        best = lm;
      }
    }

    for (let i = 0; i < this.buildingEntries.length; i++) {
      const b = this.buildingEntries[i];
      const dx = b.centerX - x;
      const dz = b.centerZ - z;
      const d2 = dx * dx + dz * dz;
      if (d2 < 225 && d2 < bestDistSq) {
        bestDistSq = d2;
        best = { name: b.name, x: b.centerX, z: b.centerZ };
      }
    }

    if (!best) return { name: '올더브룩 초원', distance: 0 };
    return {
      name: best.name,
      distance: Math.round(Math.sqrt(bestDistSq)),
    };
  }

  updateFocus(playerPos, elapsed = 0) {
    this.skyDome.position.set(playerPos.x, 0, playerPos.z);
    this.sunLight.position.copy(playerPos).add(this._sunOffset);
    this.sunLight.target.position.copy(playerPos);
    this.sunLight.target.updateMatrixWorld();

    // Update animated sky clouds & world props (fountain water)
    if (this.skyMat) {
      this.skyMat.uniforms.uTime.value = elapsed;
    }
    for (let i = 0; i < this.animatedObjects.length; i++) {
      this.animatedObjects[i](elapsed);
    }
  }
}
