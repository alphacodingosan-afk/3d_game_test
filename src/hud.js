export class HUD {
  constructor() {
    this.loadingOverlay = document.getElementById('loading-overlay');
    this.loadingStatus = document.getElementById('loading-status');
    this.loadingBar = document.getElementById('loading-bar');
    this.loadingPercent = document.getElementById('loading-percent');

    this.topLeft = document.getElementById('hud-top-left');
    this.minimapPanel = document.getElementById('hud-minimap');
    this.controlsPanel = document.getElementById('hud-controls');

    this.moveModeBadge = document.getElementById('move-mode-badge');
    this.nearestLandmarkEl = document.getElementById('nearest-landmark');
    this.coordsEl = document.getElementById('coords-text');
    this.packStatusEl = document.getElementById('pack-status');

    this.toastEl = document.getElementById('action-toast');
    this.toastCategoryEl = document.getElementById('toast-category');
    this.toastNameKoEl = document.getElementById('toast-name-ko');
    this.toastNameEnEl = document.getElementById('toast-name-en');
    this.toastFillEl = document.getElementById('toast-progress-fill');

    this.questLanternEl = document.getElementById('quest-lantern-count');
    this.questBarEl = document.getElementById('quest-bar-fill');
    this.questAnimalsEl = document.getElementById('quest-animals');
    this.questNpcsEl = document.getElementById('quest-npcs');
    this.questResetBtn = document.getElementById('quest-reset-btn');

    this.interactPromptEl = document.getElementById('interact-prompt');
    this.interactTextEl = document.getElementById('interact-prompt-text');
    this.dialogueBoxEl = document.getElementById('dialogue-box');
    this.dialogueSpeakerEl = document.getElementById('dialogue-speaker');
    this.dialogueRoleEl = document.getElementById('dialogue-role');
    this.dialogueTextEl = document.getElementById('dialogue-text');

    this.minimapCanvas = document.getElementById('minimap-canvas');
    this.minimapCtx = this.minimapCanvas.getContext('2d');
    this._minimapBg = null;
    this._worldBounds = null;
    this._lastLandmarkCheck = 0;
  }

  setLoading(ratio, statusText) {
    const pct = Math.round(Math.max(0, Math.min(1, ratio)) * 100);
    this.loadingBar.style.width = `${pct}%`;
    this.loadingPercent.textContent = `${pct}%`;
    if (statusText) {
      this.loadingStatus.textContent = statusText;
    }
  }

  showGameHUD() {
    this.loadingOverlay.classList.add('hidden');
    this.topLeft.classList.remove('hidden');
    this.minimapPanel.classList.remove('hidden');
    this.controlsPanel.classList.remove('hidden');
    setTimeout(() => {
      this.loadingOverlay.style.display = 'none';
    }, 500);
  }

  setMoveMode(mode) {
    this.moveModeBadge.textContent = mode;
    if (mode === 'SPRINT') {
      this.moveModeBadge.style.background = 'rgba(244, 114, 182, 0.25)';
      this.moveModeBadge.style.color = '#f9a8d4';
      this.moveModeBadge.style.borderColor = 'rgba(244, 114, 182, 0.45)';
    } else if (mode === 'WALK') {
      this.moveModeBadge.style.background = 'rgba(52, 211, 153, 0.22)';
      this.moveModeBadge.style.color = '#6ee7b7';
      this.moveModeBadge.style.borderColor = 'rgba(52, 211, 153, 0.4)';
    } else {
      this.moveModeBadge.style.background = 'rgba(56, 189, 248, 0.22)';
      this.moveModeBadge.style.color = '#7dd3fc';
      this.moveModeBadge.style.borderColor = 'rgba(56, 189, 248, 0.35)';
    }
  }

  setPackProgress(loaded, total) {
    if (loaded >= total) {
      this.packStatusEl.textContent = `동작 168종 준비 완료`;
      this.packStatusEl.style.color = '#6ee7b7';
    } else {
      this.packStatusEl.textContent = `동작 팩 ${loaded}/${total}`;
    }
  }

  showActionToast(info) {
    const { meta, category } = info;
    const color = category?.color || '#38bdf8';
    this.toastCategoryEl.textContent = category ? category.nameKo : meta.category;
    this.toastCategoryEl.style.background = color;
    this.toastFillEl.style.background = color;
    this.toastNameKoEl.textContent = meta.labelKo || meta.name;
    this.toastNameEnEl.textContent = meta.labelEn || '';
    this.toastFillEl.style.width = '0%';
    this.toastEl.classList.remove('hidden');
  }

  updateActionProgress(ratio) {
    this.toastFillEl.style.width = `${Math.round(ratio * 100)}%`;
  }

  hideActionToast() {
    this.toastEl.classList.add('hidden');
  }

  /**
   * Pre-renders the static map layout (buildings & landmarks) onto an offscreen canvas for 60fps minimap.
   */
  bakeMinimap(world) {
    this._worldBounds = world.worldBounds;
    const w = this.minimapCanvas.width;
    const h = this.minimapCanvas.height;

    const off = document.createElement('canvas');
    off.width = w;
    off.height = h;
    const ctx = off.getContext('2d');

    // Terrain backdrop (city core zoomed nicely from -58..+58 for crisp detail)
    ctx.fillStyle = '#1b2e26';
    ctx.fillRect(0, 0, w, h);

    // Subtle town plaza & road overlay
    const viewBounds = { minX: -62, maxX: 62, minZ: -62, maxZ: 62 };
    this._minimapBounds = viewBounds;
    const toMap = (x, z) => {
      const u = (x - viewBounds.minX) / (viewBounds.maxX - viewBounds.minX);
      const v = (z - viewBounds.minZ) / (viewBounds.maxZ - viewBounds.minZ);
      return [6 + u * (w - 12), 6 + v * (h - 12)];
    };

    // Draw paved city core footprint
    ctx.fillStyle = 'rgba(148, 163, 184, 0.22)';
    const [mx1, my1] = toMap(-16, -14);
    const [mx2, my2] = toMap(16, 14);
    ctx.fillRect(mx1, my1, mx2 - mx1, my2 - my1);
    const [ux1, uy1] = toMap(-26, -44);
    const [ux2, uy2] = toMap(26, -20);
    ctx.fillRect(ux1, uy1, ux2 - ux1, uy2 - uy1);
    const [rx1, ry1] = toMap(-6, 14);
    const [rx2, ry2] = toMap(6, 44);
    ctx.fillRect(rx1, ry1, rx2 - rx1, ry2 - ry1);

    // Subtle grid
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.1)';
    ctx.lineWidth = 1;
    for (let i = 1; i < 4; i++) {
      ctx.beginPath();
      ctx.moveTo((w * i) / 4, 0);
      ctx.lineTo((w * i) / 4, h);
      ctx.moveTo(0, (h * i) / 4);
      ctx.lineTo(w, (h * i) / 4);
      ctx.stroke();
    }

    // Draw building footprints (highlight enterable buildings in warm amber!)
    for (const b of world.buildingEntries) {
      const [x1, y1] = toMap(b.box.min.x, b.box.min.z);
      const [x2, y2] = toMap(b.box.max.x, b.box.max.z);
      ctx.fillStyle = b.enterable ? 'rgba(251, 191, 36, 0.72)' : 'rgba(203, 213, 225, 0.55)';
      ctx.fillRect(x1, y1, Math.max(2.5, x2 - x1), Math.max(2.5, y2 - y1));
    }

    // Draw notable landmarks
    for (const lm of world.landmarks) {
      const [mx, my] = toMap(lm.x, lm.z);
      ctx.fillStyle =
        lm.kind === 'fountain'
          ? '#38bdf8'
          : lm.kind === 'tower'
          ? '#f472b6'
          : '#fbbf24';
      ctx.beginPath();
      ctx.arc(mx, my, 2.8, 0, Math.PI * 2);
      ctx.fill();
    }

    this._minimapBg = off;
  }

  update(now, playerPos, playerYaw, world, villageGame = null) {
    this.coordsEl.textContent = `X: ${Math.round(playerPos.x)} · Y: ${playerPos.y.toFixed(1)} · Z: ${Math.round(playerPos.z)}`;

    // Update nearest landmark ~4 times/sec
    if (now - this._lastLandmarkCheck > 250) {
      this._lastLandmarkCheck = now;
      const lm = world.getNearestLandmark(playerPos.x, playerPos.z);
      this.nearestLandmarkEl.textContent = `${lm.name} (${lm.distance}m)`;
    }

    // Update Quest, Interaction Prompt & Dialogue Banner
    if (villageGame) {
      this.questLanternEl.textContent = `${villageGame.collectedCount} / ${villageGame.totalLanterns}`;
      this.questBarEl.style.width = `${Math.round((villageGame.collectedCount / villageGame.totalLanterns) * 100)}%`;
      this.questAnimalsEl.textContent = `🐾 동물 친구 ${villageGame.pettedAnimals.size}/${villageGame.animals.length}`;
      this.questNpcsEl.textContent = `💬 주민 ${villageGame.talkedNPCs.size}/${villageGame.npcs.length}`;
      if (villageGame.completed) {
        this.questResetBtn.classList.remove('hidden');
      } else {
        this.questResetBtn.classList.add('hidden');
      }

      if (villageGame.nearestInteractable) {
        this.interactTextEl.textContent = villageGame.nearestInteractable.prompt;
        this.interactPromptEl.classList.remove('hidden');
      } else {
        this.interactPromptEl.classList.add('hidden');
      }

      if (villageGame.activeDialogue) {
        const d = villageGame.activeDialogue;
        this.dialogueSpeakerEl.textContent = d.speaker;
        this.dialogueRoleEl.textContent = d.role || '';
        this.dialogueTextEl.textContent = d.text;
        this.dialogueBoxEl.style.borderLeftColor = d.color || '#38bdf8';
        this.dialogueBoxEl.classList.remove('hidden');
      } else {
        this.dialogueBoxEl.classList.add('hidden');
      }
    }

    // Render minimap
    if (this._minimapBg && this._minimapBounds) {
      const w = this.minimapCanvas.width;
      const h = this.minimapCanvas.height;
      const ctx = this.minimapCtx;
      ctx.clearRect(0, 0, w, h);
      ctx.drawImage(this._minimapBg, 0, 0);

      const b = this._minimapBounds;
      const toXY = (wx, wz) => [
        6 + Math.max(0, Math.min(1, (wx - b.minX) / (b.maxX - b.minX))) * (w - 12),
        6 + Math.max(0, Math.min(1, (wz - b.minZ) / (b.maxZ - b.minZ))) * (h - 12),
      ];

      // Draw uncollected Golden Festival Lanterns, NPCs & Animals live on minimap!
      if (villageGame) {
        const pulse = 2.6 + Math.sin(now * 0.008) * 0.9;
        for (const l of villageGame.lanterns) {
          if (l.collected) continue;
          const [lx, ly] = toXY(l.pos[0], l.pos[2]);
          ctx.fillStyle = '#fde047';
          ctx.beginPath();
          ctx.arc(lx, ly, pulse, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.fillStyle = '#38bdf8';
        for (const npc of villageGame.npcs) {
          const [nx, ny] = toXY(npc.position.x, npc.position.z);
          ctx.beginPath();
          ctx.arc(nx, ny, 2.3, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.fillStyle = '#f472b6';
        for (const ani of villageGame.animals) {
          const [ax, ay] = toXY(ani.position.x, ani.position.z);
          ctx.beginPath();
          ctx.arc(ax, ay, 2.2, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      const [px, py] = toXY(playerPos.x, playerPos.z);

      // Facing arrow (player yaw: 0 = +Z which is downward on map, +X is right)
      ctx.save();
      ctx.translate(px, py);
      ctx.rotate(-playerYaw + Math.PI);
      ctx.fillStyle = '#f43f5e';
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(0, -6.5);
      ctx.lineTo(4.6, 5.0);
      ctx.lineTo(0, 2.5);
      ctx.lineTo(-4.6, 5.0);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }
  }
}
