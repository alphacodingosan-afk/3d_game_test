import * as THREE from 'three';
import { World } from './world.js';
import { Character } from './character.js';
import { CameraRig } from './camera.js';
import { PlayerController } from './player.js';
import { HUD } from './hud.js';
import { VillageGame } from './gameWorld.js';

async function bootstrap() {
  const canvas = document.getElementById('game-canvas');
  const hud = new HUD();

  const renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: true,
    powerPreference: 'high-performance',
  });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.08;
  renderer.outputColorSpace = THREE.SRGBColorSpace;

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(
    55,
    window.innerWidth / window.innerHeight,
    0.1,
    1800
  );

  const world = new World(scene);
  const character = new Character(scene);

  let mapProgress = 0;
  let charProgress = 0;
  const updateCombinedProgress = (label) => {
    const total = mapProgress * 0.72 + charProgress * 0.28;
    hud.setLoading(total, label);
  };

  try {
    hud.setLoading(0.02, '맵과 캐릭터를 불러오는 중...');
    await Promise.all([
      world.load((p) => {
        mapProgress = p;
        updateCombinedProgress(
          p < 0.85
            ? `중세 마을 모듈 로딩 중... (${Math.round((p / 0.85) * 100)}%)`
            : '중세 도시 조립 및 충돌 지형 초기화 중...'
        );
      }),
      character.load((p) => {
        charProgress = p;
        updateCombinedProgress('Pippa 캐릭터 및 기본 모션 로딩 중...');
      }),
    ]);

    hud.setLoading(0.95, '마을 주민과 동물 친구들 초대 중...');
    const villageGame = new VillageGame(scene, world, character);
    await villageGame.load();

    hud.setLoading(1.0, '탐험 준비 완료!');
    hud.bakeMinimap(world);
    hud.questResetBtn.addEventListener('click', () => villageGame.resetQuest());

    const cameraRig = new CameraRig(camera, canvas, world);
    const player = new PlayerController(character, world, cameraRig, hud, villageGame);

    // Expose tiny debug handle for quick inspection if needed
    window.__GAME__ = { scene, camera, world, character, player, cameraRig, villageGame };

    // Stream remaining action packs (dance, emote, magic, sword, etc.) in background
    character.preloadAllActionPacks((loaded, total) => {
      hud.setPackProgress(loaded, total);
    });

    hud.showGameHUD();

    window.addEventListener('resize', () => {
      camera.aspect = window.innerWidth / window.innerHeight;
      camera.updateProjectionMatrix();
      renderer.setSize(window.innerWidth, window.innerHeight);
    });

    const clock = new THREE.Clock();
    let elapsed = 0;
    function animate() {
      requestAnimationFrame(animate);
      const dt = clock.getDelta();
      elapsed += dt;
      const now = performance.now();

      player.update(dt);
      character.update(dt);
      villageGame.update(dt, elapsed, player.position);
      world.updateFocus(player.position, elapsed);
      cameraRig.update(dt, player.position);
      hud.update(now, player.position, player.yaw, world, villageGame);

      renderer.render(scene, camera);
    }
    animate();
  } catch (err) {
    console.error('Game initialization failed:', err);
    hud.setLoading(0, `로딩 오류: ${err.message}`);
  }
}

bootstrap();
