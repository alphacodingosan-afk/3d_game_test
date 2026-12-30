import * as THREE from 'three';

const WALK_SPEED = 2.6;
const RUN_SPEED = 6.2;
const SPRINT_SPEED = 11.5;
const ACCEL_GROUND = 28.0;
const ACCEL_AIR = 10.0;
const TURN_SPEED = 12.0;

const GRAVITY = 24.0;
const JUMP_SPEED = 8.8;
const STEP_UP_HEIGHT = 0.72;
const GROUND_SNAP_DIST = 0.55;
const COYOTE_TIME = 0.14;
const JUMP_BUFFER_TIME = 0.14;
const PLAYER_RADIUS = 0.44;

function shortestAngleDiff(from, to) {
  let diff = (to - from + Math.PI) % (Math.PI * 2) - Math.PI;
  if (diff < -Math.PI) diff += Math.PI * 2;
  return diff;
}

export class PlayerController {
  constructor(character, world, cameraRig, hud, villageGame = null) {
    this.character = character;
    this.world = world;
    this.cameraRig = cameraRig;
    this.hud = hud;
    this.villageGame = villageGame;

    this.position = world.spawnPoint.clone();
    this.velocity = new THREE.Vector3();
    this.yaw = Math.PI; // Initial facing North (-Z) toward Fountain & Bell Tower

    this.isGrounded = true;
    this.coyoteTimer = 0;
    this.jumpBufferTimer = 0;
    this.airTime = 0;
    this.walkToggle = false;
    this.moveState = 'idle';

    this.keys = {
      forward: false,
      backward: false,
      left: false,
      right: false,
      sprint: false,
    };

    this._moveDir = new THREE.Vector3();
    this._forward = new THREE.Vector3();
    this._right = new THREE.Vector3();

    this.character.root.position.copy(this.position);
    this._bindEvents();
  }

  _bindEvents() {
    window.addEventListener('keydown', (e) => {
      // Prevent spacebar/arrow scrolling
      if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) {
        e.preventDefault();
      }

      switch (e.code) {
        case 'KeyW':
        case 'ArrowUp':
          this.keys.forward = true;
          break;
        case 'KeyS':
        case 'ArrowDown':
          this.keys.backward = true;
          break;
        case 'KeyA':
        case 'ArrowLeft':
          this.keys.left = true;
          break;
        case 'KeyD':
        case 'ArrowRight':
          this.keys.right = true;
          break;
        case 'ShiftLeft':
        case 'ShiftRight':
          this.keys.sprint = true;
          break;
        case 'KeyC':
          if (!e.repeat) {
            this.walkToggle = !this.walkToggle;
            this.hud.setMoveMode(this.walkToggle ? 'WALK' : 'RUN');
          }
          break;
        case 'Space':
          if (!e.repeat) {
            this.jumpBufferTimer = JUMP_BUFFER_TIME;
          }
          break;
        case 'KeyE':
          if (!e.repeat) {
            this._triggerRandomAction();
          }
          break;
        case 'KeyF':
          if (!e.repeat && this.villageGame) {
            this.villageGame.interact();
          }
          break;
        case 'KeyR':
          if (!e.repeat) {
            this.respawn();
          }
          break;
      }
    });

    window.addEventListener('keyup', (e) => {
      switch (e.code) {
        case 'KeyW':
        case 'ArrowUp':
          this.keys.forward = false;
          break;
        case 'KeyS':
        case 'ArrowDown':
          this.keys.backward = false;
          break;
        case 'KeyA':
        case 'ArrowLeft':
          this.keys.left = false;
          break;
        case 'KeyD':
        case 'ArrowRight':
          this.keys.right = false;
          break;
        case 'ShiftLeft':
        case 'ShiftRight':
          this.keys.sprint = false;
          break;
      }
    });

    window.addEventListener('blur', () => {
      this.keys.forward = false;
      this.keys.backward = false;
      this.keys.left = false;
      this.keys.right = false;
      this.keys.sprint = false;
    });
  }

  _triggerRandomAction() {
    if (!this.isGrounded) return;
    const info = this.character.playRandomAction(() => {
      this.hud.hideActionToast();
      this.character.playState('idle', 0.22);
      this.moveState = 'idle';
    });

    if (info) {
      this.hud.showActionToast(info);
      if (this.villageGame) {
        this.villageGame.onPlayerEmote(this.position, info);
      }
    }
  }

  respawn() {
    this.position.copy(this.world.spawnPoint);
    this.velocity.set(0, 0, 0);
    this.isGrounded = true;
    this.character.cancelRandomAction();
    this.hud.hideActionToast();
    this.character.playState('idle', 0.12);
  }

  update(dt) {
    const safeDt = Math.min(dt, 0.05);

    // 1. Compute camera-relative input direction
    const inputZ = (this.keys.forward ? 1 : 0) - (this.keys.backward ? 1 : 0);
    const inputX = (this.keys.right ? 1 : 0) - (this.keys.left ? 1 : 0);
    const hasMoveInput = inputX !== 0 || inputZ !== 0;

    // Camera horizontal forward & right
    const camYaw = this.cameraRig.yaw;
    // Camera sits at (+sin(yaw), +cos(yaw)) relative to player, so camera looks toward (-sin(yaw), -cos(yaw))
    this._forward.set(-Math.sin(camYaw), 0, -Math.cos(camYaw));
    this._right.set(Math.cos(camYaw), 0, -Math.sin(camYaw));

    this._moveDir.set(0, 0, 0);
    if (hasMoveInput) {
      this._moveDir
        .addScaledVector(this._forward, inputZ)
        .addScaledVector(this._right, inputX)
        .normalize();

      // Any WASD movement immediately cancels a random action
      if (this.character.isPlayingRandomAction()) {
        this.character.cancelRandomAction();
        this.hud.hideActionToast();
      }
    }

    // Determine target horizontal speed
    let targetSpeed = 0;
    let targetLocomotion = 'idle';
    if (hasMoveInput) {
      if (this.keys.sprint) {
        targetSpeed = SPRINT_SPEED;
        targetLocomotion = 'sprint';
      } else if (this.walkToggle) {
        targetSpeed = WALK_SPEED;
        targetLocomotion = 'walk';
      } else {
        targetSpeed = RUN_SPEED;
        targetLocomotion = 'run';
      }
    }

    // Smooth horizontal velocity acceleration
    const accel = this.isGrounded ? ACCEL_GROUND : ACCEL_AIR;
    const targetVx = this._moveDir.x * targetSpeed;
    const targetVz = this._moveDir.z * targetSpeed;
    const blend = 1 - Math.exp(-accel * safeDt);
    this.velocity.x += (targetVx - this.velocity.x) * blend;
    this.velocity.z += (targetVz - this.velocity.z) * blend;

    // Smoothly turn character toward movement direction
    if (hasMoveInput) {
      const targetYaw = Math.atan2(this._moveDir.x, this._moveDir.z);
      const diff = shortestAngleDiff(this.yaw, targetYaw);
      this.yaw += diff * (1 - Math.exp(-TURN_SPEED * safeDt));
    }

    // 2. Coyote time & jump buffer
    if (this.isGrounded) {
      this.coyoteTimer = COYOTE_TIME;
      this.airTime = 0;
    } else {
      this.coyoteTimer = Math.max(0, this.coyoteTimer - safeDt);
      this.airTime += safeDt;
    }

    if (this.jumpBufferTimer > 0) {
      this.jumpBufferTimer = Math.max(0, this.jumpBufferTimer - safeDt);
    }

    let didJump = false;
    if (this.jumpBufferTimer > 0 && this.coyoteTimer > 0) {
      this.velocity.y = JUMP_SPEED;
      this.isGrounded = false;
      this.coyoteTimer = 0;
      this.jumpBufferTimer = 0;
      this.airTime = 0;
      didJump = true;

      if (this.character.isPlayingRandomAction()) {
        this.character.cancelRandomAction();
        this.hud.hideActionToast();
      }
    }

    // 3. Apply gravity & integrate position
    if (!this.isGrounded) {
      this.velocity.y -= GRAVITY * safeDt;
      if (this.velocity.y < -35) this.velocity.y = -35;
    }

    const prevY = this.position.y;
    this.position.x += this.velocity.x * safeDt;
    this.position.z += this.velocity.z * safeDt;

    // World boundary + NPC/animal separation + building wall sliding
    this.world.clampToWorldBounds(this.position);
    if (this.villageGame) {
      this.villageGame.resolvePlayerEntityCollision(this.position, PLAYER_RADIUS);
    }
    this.world.resolveHorizontalCollision(this.position, PLAYER_RADIUS);

    // Integrate vertical movement & sample ground beneath
    this.position.y += this.velocity.y * safeDt;
    const probeMaxY = Math.max(prevY, this.position.y) + STEP_UP_HEIGHT;
    const ground = this.world.sampleGround(this.position.x, this.position.z, probeMaxY);

    if (ground) {
      const distToGround = this.position.y - ground.y;
      if (this.velocity.y <= 0 && distToGround <= (this.isGrounded ? GROUND_SNAP_DIST : 0.12)) {
        this.position.y = ground.y;
        this.velocity.y = 0;
        this.isGrounded = true;
      } else if (distToGround < 0) {
        // Prevent falling through terrain/floors
        this.position.y = ground.y;
        this.velocity.y = 0;
        this.isGrounded = true;
      } else {
        this.isGrounded = false;
      }
    } else {
      // Safety net if somehow outside terrain triangles
      if (this.position.y < -15) {
        this.respawn();
      } else {
        this.isGrounded = false;
      }
    }

    // 4. Sync character visual transform
    this.character.root.position.copy(this.position);
    this.character.root.rotation.y = this.yaw;

    // 5. Animation state machine
    if (didJump) {
      const horizSpeed = Math.hypot(this.velocity.x, this.velocity.z);
      const jumpAnim = horizSpeed > 1.8 ? 'running_jump' : 'jump';
      this.character.playState(jumpAnim, 0.08);
      this.moveState = jumpAnim;
    } else if (!this.isGrounded) {
      if (this.velocity.y < -3.2 && this.airTime > 0.32 && this.moveState !== 'fall') {
        this.character.playState('fall', 0.18);
        this.moveState = 'fall';
      }
    } else if (!this.character.isPlayingRandomAction()) {
      if (this.moveState !== targetLocomotion) {
        const fade = this.moveState === 'fall' || this.moveState.includes('jump') ? 0.14 : 0.18;
        this.character.playState(targetLocomotion, fade);
        this.moveState = targetLocomotion;
      }
    }

    // Update HUD mode badge & random action progress
    if (this.keys.sprint && hasMoveInput) {
      this.hud.setMoveMode('SPRINT');
    } else {
      this.hud.setMoveMode(this.walkToggle ? 'WALK' : 'RUN');
    }

    if (this.character.isPlayingRandomAction()) {
      this.hud.updateActionProgress(this.character.getRandomActionProgress());
    }
  }
}
