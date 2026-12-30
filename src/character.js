import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js';

const CORE_PACKS = ['idle', 'locomotion', 'parkour'];
const RANDOM_ACTION_CATEGORIES = [
  'emote',
  'dance',
  'parkour',
  'martial_arts',
  'magic',
  'sword',
  'ranged',
  'reaction',
];
const EXCLUDED_RANDOM_CLIPS = new Set(['falling_idle', 'jump', 'running_jump']);

export class Character {
  constructor(scene) {
    this.scene = scene;
    this.root = new THREE.Group();
    this.root.name = 'PlayerCharacterRoot';
    this.scene.add(this.root);

    this.model = null;
    this.mixer = null;
    this.restHipsPos = new THREE.Vector3(0, 0, -0.998);

    this.manifest = null;
    this.categoryMap = new Map();
    this.metaByName = new Map();
    this.clips = new Map(); // clipName -> THREE.AnimationClip
    this.actions = new Map(); // clipName -> THREE.AnimationAction
    this.loadedPacks = new Set();
    this.loadingPacks = new Map();

    this.currentAction = null;
    this.currentClipName = null;
    this.activeRandomInfo = null; // { meta, category, action, duration }
    this.recentRandomHistory = [];

    this._onRandomActionEnd = null;
    this._onPackProgress = null;

    this._loader = new GLTFLoader();
    const dracoLoader = new DRACOLoader();
    dracoLoader.setDecoderPath('./draco/');
    this._loader.setDRACOLoader(dracoLoader);
  }

  async load(onProgress) {
    // 1. Load character model and animation manifest in parallel
    const [gltf, manifestRes] = await Promise.all([
      new Promise((resolve, reject) => {
        this._loader.load(
          './asset/pippa-kilpatrick-small.glb',
          resolve,
          (xhr) => {
            if (onProgress && xhr.lengthComputable) {
              onProgress(0.5 * (xhr.loaded / xhr.total));
            }
          },
          reject
        );
      }),
      fetch('./animations/manifest.json').then((r) => r.json()),
    ]);

    this.manifest = manifestRes;
    for (const cat of this.manifest.categories) {
      this.categoryMap.set(cat.id, cat);
    }
    for (const anim of this.manifest.animations) {
      this.metaByName.set(anim.name, anim);
    }

    this.model = gltf.scene;
    this.model.traverse((obj) => {
      if (obj.isMesh) {
        obj.castShadow = true;
        obj.receiveShadow = true;
        obj.frustumCulled = false; // Prevent SkinnedMesh culling glitches
      }
      if (/hips$/i.test(obj.name)) {
        this.restHipsPos.copy(obj.position);
      }
    });

    this.root.add(this.model);
    this.mixer = new THREE.AnimationMixer(this.model);

    this.mixer.addEventListener('finished', (e) => {
      if (this.activeRandomInfo && e.action === this.activeRandomInfo.action) {
        this.activeRandomInfo = null;
        if (this._onRandomActionEnd) {
          this._onRandomActionEnd();
        }
      }
    });

    // 2. Preload core movement packs (idle, locomotion, parkour)
    let done = 0;
    await Promise.all(
      CORE_PACKS.map(async (packId) => {
        await this.loadPack(packId);
        done++;
        if (onProgress) {
          onProgress(0.5 + 0.5 * (done / CORE_PACKS.length));
        }
      })
    );

    // Start in smooth breathing idle
    this.playState('idle', 0.01);
  }

  /**
   * Streams all remaining action packs in the background so E has all 130+ actions ready.
   */
  preloadAllActionPacks(onPackProgress) {
    this._onPackProgress = onPackProgress;
    const remaining = this.manifest.categories
      .map((c) => c.id)
      .filter((id) => !this.loadedPacks.has(id));

    if (this._onPackProgress) {
      this._onPackProgress(this.loadedPacks.size, this.manifest.categories.length);
    }

    // Load sequentially/lightly in pairs to avoid saturating main thread during gameplay
    const queue = [...remaining];
    const worker = async () => {
      while (queue.length > 0) {
        const nextId = queue.shift();
        try {
          await this.loadPack(nextId);
        } catch (err) {
          console.warn(`Failed to load animation pack ${nextId}:`, err);
        }
        if (this._onPackProgress) {
          this._onPackProgress(this.loadedPacks.size, this.manifest.categories.length);
        }
      }
    };

    worker();
    worker();
  }

  async loadPack(categoryId) {
    if (this.loadedPacks.has(categoryId)) return;
    if (this.loadingPacks.has(categoryId)) {
      return this.loadingPacks.get(categoryId);
    }

    const cat = this.categoryMap.get(categoryId);
    if (!cat) return;

    const promise = new Promise((resolve, reject) => {
      this._loader.load(
        './' + cat.packFile,
        (gltf) => {
          for (const rawClip of gltf.animations) {
            const clip = this._sanitizeClip(rawClip);
            this.clips.set(clip.name, clip);
          }
          this.loadedPacks.add(categoryId);
          this.loadingPacks.delete(categoryId);
          resolve();
        },
        undefined,
        (err) => {
          this.loadingPacks.delete(categoryId);
          reject(err);
        }
      );
    });

    this.loadingPacks.set(categoryId, promise);
    return promise;
  }

  /**
   * Strips horizontal root-motion drift (Armature-local X & Y, since Armature is rotated +90 deg X)
   * while preserving natural vertical (Armature-local Z) body motion so the character stays anchored
   * to the physics collider without snapping back at clip end.
   */
  _sanitizeClip(rawClip) {
    const clip = rawClip.clone();
    const isPhysicsJump = clip.name === 'jump' || clip.name === 'running_jump';

    for (let i = 0; i < clip.tracks.length; i++) {
      const track = clip.tracks[i];
      if (/hips\.position$/i.test(track.name)) {
        const values = track.values;
        for (let j = 0; j < values.length; j += 3) {
          // Lock horizontal X & Y in Armature-local space to Pippa's rest hip position
          values[j] = this.restHipsPos.x;
          values[j + 1] = this.restHipsPos.y;

          // For physics-driven jumps, dampen vertical hip offset so it doesn't double-jump
          if (isPhysicsJump) {
            const zDelta = values[j + 2] - this.restHipsPos.z;
            values[j + 2] = this.restHipsPos.z + zDelta * 0.35;
          }
        }
      }
    }
    return clip;
  }

  _getOrCreateAction(clipName) {
    if (this.actions.has(clipName)) {
      return this.actions.get(clipName);
    }
    const clip = this.clips.get(clipName);
    if (!clip || !this.mixer) return null;
    const action = this.mixer.clipAction(clip);
    this.actions.set(clipName, action);
    return action;
  }

  playState(state, fadeDuration = 0.18) {
    const stateToClip = {
      idle: 'breathing_idle',
      walk: 'standard_walk',
      run: 'standard_run',
      sprint: 'sprint',
      jump: 'jump',
      running_jump: 'running_jump',
      fall: 'falling_idle',
    };

    const clipName = stateToClip[state] || 'breathing_idle';
    if (this.currentClipName === clipName && !this.activeRandomInfo) {
      return;
    }

    const nextAction = this._getOrCreateAction(clipName);
    if (!nextAction) return;

    const isJump = state === 'jump' || state === 'running_jump';
    this.activeRandomInfo = null;

    nextAction.enabled = true;
    nextAction.reset();

    if (isJump) {
      nextAction.setLoop(THREE.LoopOnce, 1);
      nextAction.clampWhenFinished = true;
      nextAction.timeScale = state === 'jump' ? 1.55 : 1.1;
      if (state === 'jump') {
        // Skip brief initial idle windup so jump feels snappy on Space press
        nextAction.time = 0.18;
      }
    } else {
      nextAction.setLoop(THREE.LoopRepeat, Infinity);
      nextAction.clampWhenFinished = false;
      nextAction.timeScale = 1.0;
    }

    if (this.currentAction && this.currentAction !== nextAction) {
      nextAction.crossFadeFrom(this.currentAction, fadeDuration, false);
    }
    nextAction.play();

    this.currentAction = nextAction;
    this.currentClipName = clipName;
  }

  /**
   * Triggers a random expressive action from loaded animation packs (E key).
   */
  playRandomAction(onEnd) {
    this._onRandomActionEnd = onEnd || null;

    // Gather all loaded candidate clips from expressive categories
    const candidates = [];
    for (const [name, meta] of this.metaByName.entries()) {
      if (
        RANDOM_ACTION_CATEGORIES.includes(meta.category) &&
        !EXCLUDED_RANDOM_CLIPS.has(name) &&
        this.clips.has(name)
      ) {
        candidates.push(meta);
      }
    }

    if (candidates.length === 0) return null;

    // Avoid repeating the last 12 random actions when possible
    let pool = candidates.filter((m) => !this.recentRandomHistory.includes(m.name));
    if (pool.length === 0) {
      pool = candidates;
      this.recentRandomHistory = [];
    }

    const picked = pool[Math.floor(Math.random() * pool.length)];
    this.recentRandomHistory.push(picked.name);
    if (this.recentRandomHistory.length > 14) {
      this.recentRandomHistory.shift();
    }

    const nextAction = this._getOrCreateAction(picked.name);
    if (!nextAction) return null;

    nextAction.enabled = true;
    nextAction.reset();
    nextAction.setLoop(THREE.LoopOnce, 1);
    nextAction.clampWhenFinished = true;
    nextAction.timeScale = 1.0;

    if (this.currentAction && this.currentAction !== nextAction) {
      nextAction.crossFadeFrom(this.currentAction, 0.22, false);
    }
    nextAction.play();

    this.currentAction = nextAction;
    this.currentClipName = picked.name;

    const category = this.categoryMap.get(picked.category);
    this.activeRandomInfo = {
      meta: picked,
      category,
      action: nextAction,
      duration: nextAction.getClip().duration || picked.duration || 2.0,
    };

    return this.activeRandomInfo;
  }

  isPlayingRandomAction() {
    return this.activeRandomInfo !== null;
  }

  getRandomActionProgress() {
    if (!this.activeRandomInfo) return 0;
    const { action, duration } = this.activeRandomInfo;
    return THREE.MathUtils.clamp(action.time / Math.max(duration, 0.01), 0, 1);
  }

  cancelRandomAction() {
    if (!this.activeRandomInfo) return;
    this.activeRandomInfo = null;
  }

  update(dt) {
    if (this.mixer) {
      this.mixer.update(dt);
    }
  }
}
