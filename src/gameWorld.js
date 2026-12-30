import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js';
import { sfx } from './sound.js';

/**
 * Easy drop-in asset paths: replace with external Quaternius/KayKit GLBs anytime!
 */
const ENTITY_ASSETS = {
  akira: './asset/neon-samurai-mecha-akira-small.glb',
  villager: './asset/custom/npc_villager.glb',
  dog: './asset/custom/animal_dog.glb',
  cat: './asset/custom/animal_cat.glb',
};

const LANTERN_SPOTS = [
  { id: 1, label: '중앙 시장 노점 옆', pos: [10.8, 0.0, -1.8] },
  { id: 2, label: '황금 참나무 선술집 2층 발코니', pos: [15.0, 3.0, -1.0] },
  { id: 3, label: '강철 대장간 화덕 앞', pos: [-23.0, 0.0, -7.2] },
  { id: 4, label: '오븐 빵집 진열대 앞', pos: [22.0, 0.0, 18.6] },
  { id: 5, label: '서쪽 장인 안뜰', pos: [-28.8, 0.0, 11.4] },
  { id: 6, label: '상층 성채 광장 중앙', pos: [0.0, 3.0, -26.5] },
  { id: 7, label: '세인트 올든 예배당 제단 앞', pos: [18.0, 3.0, -33.6] },
  { id: 8, label: '왕립 길드 회관 내부', pos: [-17.6, 3.0, -32.0] },
  { id: 9, label: '남쪽 성문 다리 전망대', pos: [0.0, 3.0, 39.0] },
  { id: 10, label: '성벽 밖 남쪽 초원', pos: [0.0, 0.0, 54.0] },
];

function shortestAngle(a, b) {
  let d = ((b - a + Math.PI) % (Math.PI * 2)) - Math.PI;
  if (d < -Math.PI) d += Math.PI * 2;
  return d;
}

export class VillageGame {
  constructor(scene, world, playerCharacter) {
    this.scene = scene;
    this.world = world;
    this.playerCharacter = playerCharacter;

    this.root = new THREE.Group();
    this.root.name = 'VillageGameEntities';
    this.scene.add(this.root);

    this.npcs = [];
    this.animals = [];
    this.lanterns = [];
    this.bursts = [];

    this.collectedCount = 0;
    this.totalLanterns = LANTERN_SPOTS.length;
    this.pettedAnimals = new Set();
    this.talkedNPCs = new Set();
    this.startTime = performance.now();
    this.completed = false;
    this.completionSeconds = 0;

    this.nearestInteractable = null;
    this.activeDialogue = null; // { speaker, role, text, color, until }

    this._loader = new GLTFLoader();
    const draco = new DRACOLoader();
    draco.setDecoderPath('./draco/');
    this._loader.setDRACOLoader(draco);

    this._templates = {};
  }

  async load() {
    // Load Akira, Villager, Dog, and Cat GLBs in parallel
    await Promise.all(
      Object.entries(ENTITY_ASSETS).map(
        ([key, url]) =>
          new Promise((resolve) => {
            this._loader.load(
              url,
              (gltf) => {
                gltf.scene.traverse((o) => {
                  if (o.isMesh) {
                    o.castShadow = true;
                    o.receiveShadow = true;
                    o.frustumCulled = false;
                  }
                });
                this._templates[key] = gltf.scene;
                resolve();
              },
              undefined,
              (err) => {
                console.warn(`Optional entity asset ${url} failed:`, err);
                resolve();
              }
            );
          })
      )
    );

    this._spawnNPCs();
    this._spawnAnimals();
    this._spawnLanterns();
  }

  _spawnNPCs() {
    // 1. Akira — Village Guardian Knight by the Fountain (uses real skeletal animations!)
    if (this._templates.akira) {
      const akiraRoot = new THREE.Group();
      akiraRoot.position.set(-4.2, 0.02, 5.2);
      akiraRoot.rotation.y = 0.55;
      // Use the SkinnedMesh scene directly (never Object3D.clone on a SkinnedMesh!) so skeleton animations bind cleanly
      const model = this._templates.akira;
      akiraRoot.add(model);
      this.root.add(akiraRoot);

      const mixer = new THREE.AnimationMixer(model);
      const actions = {};
      const bindClip = (clipName) => {
        const clip = this.playerCharacter.clips.get(clipName);
        if (!clip) return null;
        const act = mixer.clipAction(clip);
        actions[clipName] = act;
        return act;
      };

      const idleAct = bindClip('standing_idle') || bindClip('breathing_idle');
      if (idleAct) {
        idleAct.play();
      }

      this.npcs.push({
        id: 'akira',
        name: '아키라',
        role: '마을 수호 기사',
        color: '#38bdf8',
        radius: 0.48,
        height: 1.9,
        root: akiraRoot,
        position: akiraRoot.position,
        baseYaw: 0.55,
        mixer,
        actions,
        currentAction: idleAct,
        isAkira: true,
        greetLines: [
          '안녕, 피파! 오늘 밤 올더브룩 축제를 앞두고 황금 등불 10개가 마을 곳곳으로 흩어졌어.',
          '선술집 2층 발코니, 대장간, 예배당, 성문 다리 위, 성벽 밖 초원까지 둘러보며 등불을 모아줄래?',
          '광장의 강아지 보리를 쓰다듬어(F) 주면 신나서 너를 따라다닐 거야! E키로 춤도 춰봐!',
        ],
        lineIdx: 0,
        reactTimer: 0,
      });
    }

    // 2. Stylized Medieval Villagers at their iconic shops
    const villagerDefs = [
      {
        id: 'marta',
        name: '마르타',
        role: '황금 참나무 선술집 주인',
        color: '#fb923c',
        tunicHex: 0xb93b32,
        pos: [14.2, 0.02, -3.2],
        yaw: -1.1,
        lines: [
          '어서 와, 피파! 선술집 2층 계단을 새로 고쳐뒀어. 2층 발코니에 황금 등불 하나가 빛나고 있단다!',
          '안에서 따뜻한 에일 향기가 나지? 2층 객실도 구경하고 가!',
        ],
      },
      {
        id: 'torin',
        name: '토린',
        role: '강철 대장장이',
        color: '#f87171',
        tunicHex: 0x3f4654,
        pos: [-20.4, 0.02, -3.8],
        yaw: 0.35,
        lines: [
          '하하, 피파 왔구나! 내 대장간 화덕 옆에도 반짝이는 축제 등불이 떨어져 있더라구.',
          '서쪽 안뜰 벤치 옆에도 하나 보였으니 챙겨가게!',
        ],
      },
      {
        id: 'ella',
        name: '엘라',
        role: '오븐 빵집 제빵사',
        color: '#facc15',
        tunicHex: 0xd98a2b,
        pos: [24.2, 0.02, 14.8],
        yaw: -0.7,
        lines: [
          '갓 구운 빵 냄새가 솔솔 나지? 빵집 안쪽 진열대 앞에도 황금 등불이 숨어 있어!',
          '근처 고양이 치즈한테도 인사해 줘. 쓰다듬어 주면 아주 좋아해!',
        ],
      },
      {
        id: 'oliver',
        name: '올리버',
        role: '상층 광장 학자',
        color: '#c084fc',
        tunicHex: 0x5b3a82,
        pos: [-4.6, 3.02, -23.0],
        yaw: 0.4,
        lines: [
          '대계단을 멋지게 올라왔구나! 여기 상층 광장에는 예배당과 길드 회관 안에 등불이 하나씩 있단다.',
          '남쪽 성문 계단을 올라가면 성문 다리 위에서도 등불을 찾을 수 있을 거야!',
        ],
      },
    ];

    if (this._templates.villager) {
      for (const def of villagerDefs) {
        const g = new THREE.Group();
        g.position.set(def.pos[0], def.pos[1], def.pos[2]);
        g.rotation.y = def.yaw;

        const inst = this._templates.villager.clone(true);
        // Tint villager tunic distinctly per role
        inst.traverse((o) => {
          if (o.isMesh && /Tunic|Skirt|Shoulder|Sleeve/i.test(o.name)) {
            o.material = o.material.clone();
            o.material.color.setHex(def.tunicHex);
          }
        });
        g.add(inst);
        this.root.add(g);

        const bodyPivot = inst.getObjectByName('BodyPivot');
        const headPivot = inst.getObjectByName('HeadPivot');
        const armR = inst.getObjectByName('Arm_R');
        const armL = inst.getObjectByName('Arm_L');

        this.npcs.push({
          id: def.id,
          name: def.name,
          role: def.role,
          color: def.color,
          radius: 0.44,
          height: 1.75,
          root: g,
          position: g.position,
          baseYaw: def.yaw,
          bodyPivot,
          headPivot,
          armR,
          armL,
          isAkira: false,
          greetLines: def.lines,
          lineIdx: 0,
          reactTimer: 0,
        });
      }
    }
  }

  _spawnAnimals() {
    const animalDefs = [
      {
        id: 'dog_bori',
        kind: 'dog',
        name: '보리 (마을 강아지)',
        color: '#f59e0b',
        home: new THREE.Vector3(4.5, 0.02, 7.2),
        roamRadius: 8.5,
        speed: 3.1,
        canFollow: true,
        petLines: ['멍멍! 꼬리가 프로펠러처럼 흔들려요! 이제 보리가 피파를 따라다닙니다!', '멍! 보리가 제자리에서 피파를 기다립니다!'],
      },
      {
        id: 'dog_mungchi',
        kind: 'dog',
        name: '뭉치 (성문 강아지)',
        color: '#fb923c',
        home: new THREE.Vector3(-4.2, 0.02, 31.0),
        roamRadius: 6.5,
        speed: 2.8,
        canFollow: true,
        petLines: ['왈왈! 뭉치가 신나서 피파 뒤를 졸졸 따라옵니다!', '멍~ 뭉치가 성문 앞에서 쉬기로 했어요!'],
      },
      {
        id: 'cat_nabi',
        kind: 'cat',
        name: '나비 (예배당 고양이)',
        color: '#f472b6',
        home: new THREE.Vector3(11.5, 3.02, -29.0),
        roamRadius: 5.5,
        speed: 2.2,
        canFollow: false,
        petLines: ['야옹~ 나비가 기분 좋게 가르랑거리며 깡충 뛰었어요!', '그르릉~ 나비가 따뜻한 햇볕 아래서 기지개를 켭니다.'],
      },
      {
        id: 'cat_cheese',
        kind: 'cat',
        name: '치즈 (빵집 고양이)',
        color: '#fbbf24',
        home: new THREE.Vector3(21.5, 0.02, 12.2),
        roamRadius: 5.5,
        speed: 2.1,
        canFollow: false,
        petLines: ['야옹! 치즈가 빵 냄새를 맡으며 피파 발치에 부비적거려요!', '냐앙~ 치즈가 꼬리를 살랑살랑 흔듭니다.'],
      },
    ];

    for (const def of animalDefs) {
      const tpl = this._templates[def.kind];
      if (!tpl) continue;

      const g = new THREE.Group();
      g.position.copy(def.home);
      const inst = tpl.clone(true);
      // Slight scale/fur variety for second dog/cat
      if (def.id === 'dog_mungchi') inst.scale.setScalar(0.92);
      if (def.id === 'cat_cheese') inst.scale.setScalar(1.08);
      g.add(inst);
      this.root.add(g);

      this.animals.push({
        ...def,
        radius: def.kind === 'dog' ? 0.44 : 0.34,
        height: def.kind === 'dog' ? 0.78 : 0.55,
        root: g,
        position: g.position,
        yaw: Math.random() * Math.PI * 2,
        target: def.home.clone(),
        waitTimer: 1 + Math.random() * 2,
        following: false,
        happyTimer: 0,
        walkPhase: Math.random() * Math.PI * 2,
        curSpeed: 0,
        avoidSign: Math.random() > 0.5 ? 1 : -1,
        avoidLockTimer: 0,
        stuckTimer: 0,
        lastCheckPos: def.home.clone(),
        bodyPivot: inst.getObjectByName('BodyPivot'),
        headPivot: inst.getObjectByName('HeadPivot'),
        tailPivot: inst.getObjectByName('TailPivot'),
        legs: [
          inst.getObjectByName('Leg_FL'),
          inst.getObjectByName('Leg_FR'),
          inst.getObjectByName('Leg_BL'),
          inst.getObjectByName('Leg_BR'),
        ],
      });
    }
  }

  _spawnLanterns() {
    const coreGeo = new THREE.OctahedronGeometry(0.32, 0);
    const coreMat = new THREE.MeshStandardMaterial({
      color: 0xfef08a,
      emissive: 0xf59e0b,
      emissiveIntensity: 1.6,
      roughness: 0.2,
      metalness: 0.3,
    });
    const ringGeo = new THREE.TorusGeometry(0.56, 0.045, 8, 24);
    const ringMat = new THREE.MeshBasicMaterial({
      color: 0xfde047,
      transparent: true,
      opacity: 0.72,
    });
    const capGeo = new THREE.CylinderGeometry(0.14, 0.26, 0.14, 6);
    const capMat = new THREE.MeshStandardMaterial({ color: 0xb45309, metalness: 0.8, roughness: 0.3 });

    for (const spot of LANTERN_SPOTS) {
      const g = new THREE.Group();
      const baseY = spot.pos[1] + 1.15;
      g.position.set(spot.pos[0], baseY, spot.pos[2]);

      const core = new THREE.Mesh(coreGeo, coreMat);
      g.add(core);
      const topCap = new THREE.Mesh(capGeo, capMat);
      topCap.position.y = 0.36;
      g.add(topCap);
      const botCap = new THREE.Mesh(capGeo, capMat);
      botCap.rotation.x = Math.PI;
      botCap.position.y = -0.36;
      g.add(botCap);

      const halo = new THREE.Mesh(ringGeo, ringMat);
      halo.rotation.x = Math.PI / 2;
      g.add(halo);

      this.root.add(g);
      this.lanterns.push({
        ...spot,
        group: g,
        halo,
        baseY,
        collected: false,
      });
    }
  }

  _spawnSparkleBurst(pos, colorHex = 0xfde047, count = 24) {
    const geo = new THREE.SphereGeometry(0.08, 6, 6);
    const mat = new THREE.MeshBasicMaterial({ color: colorHex, transparent: true, opacity: 1 });
    const pieces = [];
    for (let i = 0; i < count; i++) {
      const m = new THREE.Mesh(geo, mat.clone());
      m.position.copy(pos);
      const a = Math.random() * Math.PI * 2;
      const spd = 1.4 + Math.random() * 2.8;
      this.root.add(m);
      pieces.push({
        mesh: m,
        vx: Math.cos(a) * spd,
        vy: 2.2 + Math.random() * 3.2,
        vz: Math.sin(a) * spd,
      });
    }
    this.bursts.push({ pieces, age: 0, life: 1.0 });
  }

  /**
   * Called when player presses F to talk to nearest NPC or pet nearest animal.
   */
  interact() {
    if (!this.nearestInteractable) return null;
    const item = this.nearestInteractable;

    if (item.type === 'npc') {
      const npc = item.entity;
      this.talkedNPCs.add(npc.id);
      npc.reactTimer = 2.6;
      sfx.playTalk();

      // Dynamic hint if quest is still running, or celebration if complete!
      let text;
      if (this.completed) {
        text = `정말 대단해, 피파! 황금 등불 10개를 모두 모아서 올더브룩 축제가 환하게 빛나고 있어!`;
      } else {
        const remaining = this.lanterns.find((l) => !l.collected);
        if (npc.id === 'akira' && this.collectedCount > 0 && remaining) {
          text = `벌써 등불 ${this.collectedCount}개를 찾았구나! 아직 '${remaining.label}' 쪽에 빛이 남아 있는 것 같아!`;
        } else {
          text = npc.greetLines[npc.lineIdx % npc.greetLines.length];
          npc.lineIdx++;
        }
      }

      if (npc.isAkira) {
        this._playAkiraAnim(npc, 'waving');
      }

      this.activeDialogue = {
        speaker: npc.name,
        role: npc.role,
        text,
        color: npc.color,
        until: performance.now() + 5500,
      };
      return this.activeDialogue;
    }

    if (item.type === 'animal') {
      const ani = item.entity;
      this.pettedAnimals.add(ani.id);
      ani.happyTimer = 2.8;

      if (ani.kind === 'dog') sfx.playBark();
      else sfx.playMeow();

      this._spawnSparkleBurst(ani.position.clone().add(new THREE.Vector3(0, 0.7, 0)), 0xf472b6, 14);

      let text;
      if (ani.canFollow) {
        ani.following = !ani.following;
        text = ani.following ? ani.petLines[0] : ani.petLines[1];
      } else {
        text = ani.petLines[Math.floor(Math.random() * ani.petLines.length)];
      }

      this.activeDialogue = {
        speaker: ani.name,
        role: ani.kind === 'dog' ? (ani.following ? '동행 중 🐾' : '마을 친구') : '마을 고양이 🐱',
        text,
        color: ani.color,
        until: performance.now() + 4200,
      };
      return this.activeDialogue;
    }

    return null;
  }

  /**
   * Called whenever Pippa triggers a random action (E key) — nearby NPCs & animals cheer!
   */
  onPlayerEmote(playerPos, actionInfo) {
    const label = actionInfo?.meta?.labelKo || '멋진 동작';
    for (const npc of this.npcs) {
      if (npc.position.distanceTo(playerPos) < 9.5) {
        npc.reactTimer = 3.2;
        if (npc.isAkira) {
          this._playAkiraAnim(npc, Math.random() > 0.5 ? 'cheering' : 'clapping');
        }
        this.activeDialogue = {
          speaker: npc.name,
          role: npc.role,
          text: `우와! '${label}' 정말 멋지다, 피파!! 👏`,
          color: npc.color,
          until: performance.now() + 3600,
        };
        break;
      }
    }
    for (const ani of this.animals) {
      if (ani.position.distanceTo(playerPos) < 9.5) {
        ani.happyTimer = 2.6;
        if (ani.kind === 'dog') sfx.playBark();
        else sfx.playMeow();
      }
    }
  }

  _playAkiraAnim(npc, clipName) {
    const clip = this.playerCharacter.clips.get(clipName);
    if (!clip || !npc.mixer) return;
    let next = npc.actions[clipName];
    if (!next) {
      next = npc.mixer.clipAction(clip);
      npc.actions[clipName] = next;
    }
    next.reset();
    next.setLoop(THREE.LoopOnce, 1);
    next.clampWhenFinished = false;
    if (npc.currentAction && npc.currentAction !== next) {
      next.crossFadeFrom(npc.currentAction, 0.22, false);
    }
    next.play();
    npc.currentAction = next;

    // Smoothly return Akira to standing_idle when emote finishes
    const durMs = (clip.duration || 2.0) * 1000;
    clearTimeout(npc._idleTimer);
    npc._idleTimer = setTimeout(() => {
      const idle = npc.actions['standing_idle'] || npc.actions['breathing_idle'];
      if (idle && npc.currentAction !== idle) {
        idle.reset();
        idle.crossFadeFrom(npc.currentAction, 0.28, false);
        idle.play();
        npc.currentAction = idle;
      }
    }, Math.max(800, durMs - 250));
  }

  resetQuest() {
    this.collectedCount = 0;
    this.completed = false;
    this.startTime = performance.now();
    for (const l of this.lanterns) {
      l.collected = false;
      l.group.visible = true;
    }
    sfx.playTalk();
  }

  update(dt, elapsed, playerPos) {
    const safeDt = Math.min(dt, 0.05);

    // 1. Update Golden Festival Lanterns & check pickup
    for (const l of this.lanterns) {
      if (l.collected) continue;
      l.group.rotation.y = elapsed * 1.4 + l.id;
      l.group.position.y = l.baseY + Math.sin(elapsed * 2.6 + l.id) * 0.18;
      const pulse = 0.9 + Math.sin(elapsed * 3.8 + l.id) * 0.14;
      l.halo.scale.set(pulse, pulse, 1);

      const dx = playerPos.x - l.group.position.x;
      const dz = playerPos.z - l.group.position.z;
      const dy = Math.abs(playerPos.y + 0.9 - l.group.position.y);
      if (dx * dx + dz * dz < 1.35 * 1.35 && dy < 1.5) {
        l.collected = true;
        l.group.visible = false;
        this.collectedCount++;
        sfx.playLanternPickup(this.collectedCount);
        this._spawnSparkleBurst(l.group.position, 0xfde047, 26);

        if (this.collectedCount >= this.totalLanterns && !this.completed) {
          this.completed = true;
          this.completionSeconds = (performance.now() - this.startTime) / 1000;
          sfx.playVictory();
          // Celebratory golden fireworks over the Central Fountain!
          this._spawnSparkleBurst(new THREE.Vector3(0, 4.5, 2), 0xfde047, 45);
          this._spawnSparkleBurst(new THREE.Vector3(-2, 5.2, 1), 0x38bdf8, 30);
          this._spawnSparkleBurst(new THREE.Vector3(2, 5.2, 3), 0xf472b6, 30);
          this.activeDialogue = {
            speaker: '🎉 올더브룩 축제 완성!',
            role: `클리어 타임 ${this.completionSeconds.toFixed(1)}초`,
            text: '황금 축제 등불 10개를 모두 찾았습니다! 마을 주민들과 동물들이 환호하고 있어요!',
            color: '#facc15',
            until: performance.now() + 7500,
          };
        } else {
          this.activeDialogue = {
            speaker: `✨ 황금 등불 획득 (${this.collectedCount}/${this.totalLanterns})`,
            role: l.label,
            text:
              this.totalLanterns - this.collectedCount === 1
                ? '마지막 등불 1개만 남았어요! 조금만 더 탐험해 보세요!'
                : `앞으로 ${this.totalLanterns - this.collectedCount}개의 등불이 마을 어딘가에서 빛나고 있어요!`,
            color: '#facc15',
            until: performance.now() + 3400,
          };
        }
      }
    }

    // 2. Update NPCs (face Pippa gently when close, wave arm, update Akira AnimationMixer)
    let bestItem = null;
    let bestDist = 3.8;

    for (const npc of this.npcs) {
      if (npc.mixer) npc.mixer.update(safeDt);
      if (npc.reactTimer > 0) npc.reactTimer = Math.max(0, npc.reactTimer - safeDt);

      const dist = npc.position.distanceTo(playerPos);
      if (dist < bestDist) {
        bestDist = dist;
        bestItem = { type: 'npc', entity: npc, prompt: `[F] ${npc.name} (${npc.role})와 대화` };
      }

      // Gently turn toward Pippa when within 6m
      const targetYaw =
        dist < 6.0
          ? Math.atan2(playerPos.x - npc.position.x, playerPos.z - npc.position.z) +
          (npc.isAkira ? 0 : Math.PI) // Villager GLB faces -Z, Akira faces +Z
          : npc.baseYaw + (npc.isAkira ? 0 : Math.PI);

      npc.root.rotation.y += shortestAngle(npc.root.rotation.y, targetYaw) * Math.min(1, safeDt * 5);

      if (!npc.isAkira && npc.bodyPivot) {
        // Cozy breathing & friendly waving animation for stylized villagers
        npc.bodyPivot.position.y = 0.88 + Math.sin(elapsed * 2.4 + npc.position.x) * 0.015;
        if (npc.armR) {
          const waving = dist < 5.5 || npc.reactTimer > 0;
          const targetZ = waving ? -2.35 + Math.sin(elapsed * 9.0) * 0.35 : 0.0;
          npc.armR.rotation.z += (targetZ - npc.armR.rotation.z) * Math.min(1, safeDt * 8);
        }
      }
    }

    // 3. Update Roaming & Following Animals (Dogs & Cats!)
    for (const ani of this.animals) {
      if (ani.happyTimer > 0) ani.happyTimer = Math.max(0, ani.happyTimer - safeDt);

      const distToPlayer = ani.position.distanceTo(playerPos);
      if (distToPlayer < bestDist) {
        bestDist = distToPlayer;
        const actionVerb = ani.kind === 'dog' ? (ani.following ? '기다리게 하기' : '쓰다듬고 함께 걷기') : '쓰다듬기';
        bestItem = { type: 'animal', entity: ani, prompt: `[F] ${ani.name} ${actionVerb}` };
      }

      // Determine movement target (follow Pippa or pick valid open-ground roam waypoint)
      let desiredSpd = 0;
      if (ani.following) {
        const followDist = Math.hypot(playerPos.x - ani.position.x, playerPos.z - ani.position.z);
        if (followDist > 2.4) {
          ani.target.set(playerPos.x, playerPos.y, playerPos.z);
          desiredSpd = followDist > 6.5 ? 6.6 : ani.speed * 1.25;
        }
        // Teleport gently beside Pippa (never inside fountain or walls!) if far away
        if (followDist > 24) {
          const sx = playerPos.x + 1.8;
          const sz = playerPos.z + 1.8;
          if (this.world.isPointClear(sx, playerPos.y, sz, 0.5)) {
            ani.position.set(sx, playerPos.y, sz);
          } else {
            ani.position.set(playerPos.x - 1.6, playerPos.y, playerPos.z - 1.6);
          }
          ani.stuckTimer = 0;
        }
      } else {
        const toTarget = Math.hypot(ani.target.x - ani.position.x, ani.target.z - ani.position.z);
        if (toTarget < 0.65) {
          ani.waitTimer -= safeDt;
          if (ani.waitTimer <= 0) {
            // Try up to 12 candidate spots and pick only an unobstructed open spot!
            for (let tries = 0; tries < 12; tries++) {
              const a = Math.random() * Math.PI * 2;
              const r = 1.8 + Math.random() * ani.roamRadius;
              const cx = ani.home.x + Math.cos(a) * r;
              const cz = ani.home.z + Math.sin(a) * r;
              if (this.world.isPointClear(cx, ani.home.y, cz, 0.85)) {
                ani.target.set(cx, ani.home.y, cz);
                break;
              }
            }
            ani.waitTimer = 2.0 + Math.random() * 3.2;
            ani.stuckTimer = 0;
          }
        } else {
          desiredSpd = ani.speed;
        }
      }

      // Smooth speed acceleration/deceleration
      ani.curSpeed += (desiredSpd - ani.curSpeed) * Math.min(1, safeDt * 7.5);
      if (ani.avoidLockTimer > 0) ani.avoidLockTimer = Math.max(0, ani.avoidLockTimer - safeDt);

      const moveSpd = ani.curSpeed;
      if (moveSpd > 0.12) {
        const rawDx = ani.target.x - ani.position.x;
        const rawDz = ani.target.z - ani.position.z;
        const rawLen = Math.hypot(rawDx, rawDz) || 1;
        let dirX = rawDx / rawLen;
        let dirZ = rawDz / rawLen;

        // Smart 5-whisker obstacle avoidance: gracefully curve around the fountain, stalls, walls & benches!
        const lookDist = Math.min(2.1, Math.max(1.25, rawLen));
        const blockedCenter = this.world.hasObstacleAhead(ani.position, dirX, dirZ, lookDist, ani.radius);

        if (blockedCenter || ani.avoidLockTimer > 0) {
          const baseAng = Math.atan2(dirZ, dirX);
          const s = ani.avoidSign;
          // Test candidate steering angles prioritizing committed detour side so animal never jitters!
          const offsets = [
            s * 0.55,
            s * 1.05,
            s * 1.55,
            -s * 0.55,
            -s * 1.05,
            -s * 1.55,
            s * 2.2,
          ];
          let chosenAng = null;
          for (let oi = 0; oi < offsets.length; oi++) {
            const ang = baseAng + offsets[oi];
            const tx = Math.cos(ang);
            const tz = Math.sin(ang);
            if (!this.world.hasObstacleAhead(ani.position, tx, tz, 1.45, ani.radius)) {
              chosenAng = ang;
              if (blockedCenter) {
                ani.avoidSign = offsets[oi] >= 0 ? 1 : -1;
                ani.avoidLockTimer = 0.45;
              }
              break;
            }
          }
          if (chosenAng !== null) {
            dirX = Math.cos(chosenAng);
            dirZ = Math.sin(chosenAng);
          } else {
            // Completely boxed in: turn around & re-pick waypoint cleanly
            dirX = -dirX;
            dirZ = -dirZ;
            if (!ani.following) {
              ani.target.copy(ani.position);
              ani.waitTimer = 0.6;
            }
          }
        }

        const step = Math.min(rawLen, moveSpd * safeDt);
        ani.position.x += dirX * step;
        ani.position.z += dirZ * step;
        this.world.resolveHorizontalCollision(ani.position, ani.radius);

        // Hard safety keep-out around the Central Fountain so animal never climbs/clips the basin steps
        if (ani.position.y < 1.8) {
          const fx = ani.position.x - 0;
          const fz = ani.position.z - 2;
          const fd = Math.hypot(fx, fz);
          if (fd < 4.15) {
            const ux = fd > 1e-4 ? fx / fd : 1;
            const uz = fd > 1e-4 ? fz / fd : 0;
            ani.position.x = ux * 4.15;
            ani.position.z = 2 + uz * 4.15;
          }
        }

        const g = this.world.sampleGround(ani.position.x, ani.position.z, ani.position.y + 1.2);
        if (g) ani.position.y = g.y;

        // Smooth heading turn along actual steered direction (animal GLB faces -Z -> +PI)
        const desiredYaw = Math.atan2(dirX, dirZ) + Math.PI;
        ani.yaw += shortestAngle(ani.yaw, desiredYaw) * Math.min(1, safeDt * 8.5);
        ani.walkPhase += safeDt * (moveSpd * 3.4);

        // Stuck detection: if progress over 0.45s is tiny, abandon blocked waypoint or flip detour direction
        ani.stuckTimer += safeDt;
        if (ani.stuckTimer > 0.45) {
          const moved = Math.hypot(
            ani.position.x - ani.lastCheckPos.x,
            ani.position.z - ani.lastCheckPos.z
          );
          ani.lastCheckPos.copy(ani.position);
          ani.stuckTimer = 0;
          if (moved < 0.22) {
            ani.avoidSign *= -1;
            ani.avoidLockTimer = 0.7;
            if (!ani.following) {
              ani.target.copy(ani.position);
              ani.waitTimer = 0.4;
            }
          }
        }
      } else if (distToPlayer < 4.5) {
        // Look up curiously at Pippa when resting nearby
        const lookYaw = Math.atan2(playerPos.x - ani.position.x, playerPos.z - ani.position.z) + Math.PI;
        ani.yaw += shortestAngle(ani.yaw, lookYaw) * Math.min(1, safeDt * 5);
      }

      // Prevent animals from overlapping NPCs or other animals
      for (const npc of this.npcs) {
        if (Math.abs(ani.position.y - npc.position.y) > 1.2) continue;
        const dx = ani.position.x - npc.position.x;
        const dz = ani.position.z - npc.position.z;
        const d = Math.hypot(dx, dz);
        const minD = ani.radius + npc.radius + 0.08;
        if (d < minD) {
          const ux = d > 1e-4 ? dx / d : 1;
          const uz = d > 1e-4 ? dz / d : 0;
          ani.position.x = npc.position.x + ux * minD;
          ani.position.z = npc.position.z + uz * minD;
        }
      }
      for (const other of this.animals) {
        if (other === ani || Math.abs(ani.position.y - other.position.y) > 0.9) continue;
        const dx = ani.position.x - other.position.x;
        const dz = ani.position.z - other.position.z;
        const d = Math.hypot(dx, dz);
        const minD = ani.radius + other.radius + 0.06;
        if (d < minD) {
          const ux = d > 1e-4 ? dx / d : 1;
          const uz = d > 1e-4 ? dz / d : 0;
          const push = (minD - d) * 0.5;
          ani.position.x += ux * push;
          ani.position.z += uz * push;
          other.position.x -= ux * push;
          other.position.z -= uz * push;
        }
      }

      // Keep animal separated from Pippa (gently scoot animal aside if too close!)
      if (Math.abs(ani.position.y - playerPos.y) < 1.1) {
        const dx = ani.position.x - playerPos.x;
        const dz = ani.position.z - playerPos.z;
        const d = Math.hypot(dx, dz);
        const minD = ani.radius + 0.44 + 0.10;
        if (d < minD) {
          const ux = d > 1e-4 ? dx / d : 1;
          const uz = d > 1e-4 ? dz / d : 0;
          ani.position.x = playerPos.x + ux * minD;
          ani.position.z = playerPos.z + uz * minD;
          this.world.resolveHorizontalCollision(ani.position, ani.radius);
          const g = this.world.sampleGround(ani.position.x, ani.position.z, ani.position.y + 1.0);
          if (g) ani.position.y = g.y;
        }
      }

      ani.root.rotation.y = ani.yaw;

      // Lively articulated animal animation (swinging 4 legs, wagging tail, excited hop!)
      const isMoving = moveSpd > 0.05;
      const legAmp = isMoving ? 0.55 : 0.0;
      const swing = Math.sin(ani.walkPhase) * legAmp;
      if (ani.legs[0]) ani.legs[0].rotation.x = swing;
      if (ani.legs[1]) ani.legs[1].rotation.x = -swing;
      if (ani.legs[2]) ani.legs[2].rotation.x = -swing;
      if (ani.legs[3]) ani.legs[3].rotation.x = swing;

      if (ani.tailPivot) {
        const wagFreq = ani.happyTimer > 0 || distToPlayer < 4.0 ? 15.0 : ani.kind === 'dog' ? 7.5 : 3.2;
        const wagAmp = ani.happyTimer > 0 ? 0.65 : ani.kind === 'dog' ? 0.42 : 0.28;
        ani.tailPivot.rotation.z = Math.sin(elapsed * wagFreq + ani.walkPhase) * wagAmp;
      }

      if (ani.bodyPivot) {
        const baseH = ani.kind === 'dog' ? 0.40 : 0.28;
        const hop = ani.happyTimer > 0 ? Math.abs(Math.sin(elapsed * 9.5)) * 0.28 : 0;
        const walkBob = isMoving ? Math.abs(Math.sin(ani.walkPhase)) * 0.04 : 0;
        ani.bodyPivot.position.y = baseH + hop + walkBob;
      }
    }

    this.nearestInteractable = bestItem;

    // 4. Update Sparkle Bursts
    for (let i = this.bursts.length - 1; i >= 0; i--) {
      const b = this.bursts[i];
      b.age += safeDt;
      const t = b.age / b.life;
      if (t >= 1) {
        for (const p of b.pieces) {
          this.root.remove(p.mesh);
          p.mesh.material.dispose();
        }
        this.bursts.splice(i, 1);
        continue;
      }
      for (const p of b.pieces) {
        p.vy -= 7.5 * safeDt;
        p.mesh.position.x += p.vx * safeDt;
        p.mesh.position.y += p.vy * safeDt;
        p.mesh.position.z += p.vz * safeDt;
        p.mesh.scale.setScalar(1 - t * 0.8);
        p.mesh.material.opacity = 1 - t;
      }
    }

    // Expire dialogue toast cleanly
    if (this.activeDialogue && performance.now() > this.activeDialogue.until) {
      this.activeDialogue = null;
    }
  }

  /**
   * Solid cylinder separation between Pippa, all NPCs, and all Animals so characters never overlap!
   */
  resolvePlayerEntityCollision(playerPos, playerRadius = 0.44) {
    // 1. Solid NPC cylinder collision (Pippa slides smoothly around standing NPCs)
    for (let i = 0; i < this.npcs.length; i++) {
      const npc = this.npcs[i];
      if (playerPos.y > npc.position.y + npc.height || playerPos.y + 1.7 < npc.position.y) continue;
      const dx = playerPos.x - npc.position.x;
      const dz = playerPos.z - npc.position.z;
      const d = Math.hypot(dx, dz);
      const minD = playerRadius + npc.radius + 0.04;
      if (d < minD) {
        const ux = d > 1e-4 ? dx / d : 1;
        const uz = d > 1e-4 ? dz / d : 0;
        playerPos.x = npc.position.x + ux * minD;
        playerPos.z = npc.position.z + uz * minD;
      }
    }

    // 2. Mutual Player <-> Animal separation (animal gently yields 65%, player 35% so neither clips or gets corner-trapped!)
    for (let i = 0; i < this.animals.length; i++) {
      const ani = this.animals[i];
      if (playerPos.y > ani.position.y + ani.height + 0.1 || playerPos.y + 1.6 < ani.position.y) continue;
      const dx = playerPos.x - ani.position.x;
      const dz = playerPos.z - ani.position.z;
      const d = Math.hypot(dx, dz);
      const minD = playerRadius + ani.radius + 0.08;
      if (d < minD) {
        const ux = d > 1e-4 ? dx / d : 1;
        const uz = d > 1e-4 ? dz / d : 0;
        const overlap = minD - d;
        playerPos.x += ux * overlap * 0.35;
        playerPos.z += uz * overlap * 0.35;
        ani.position.x -= ux * overlap * 0.65;
        ani.position.z -= uz * overlap * 0.65;
        this.world.resolveHorizontalCollision(ani.position, ani.radius);
      }
    }
  }
}
