import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { createFountainWater } from './fountainWater.js';

const CUSTOM_GLB_ASSETS = {
  Custom_Fountain: './asset/custom/medieval_fountain.glb',
  Custom_OakTree: './asset/custom/medieval_oak_tree.glb?v=2',
  Custom_PineTree: './asset/custom/medieval_pine_tree.glb?v=2',
  Custom_LampPost: './asset/custom/medieval_lamp_post.glb',
  Prop_TavernTable: './asset/custom/prop_tavern_table.glb',
  Prop_TavernBar: './asset/custom/prop_tavern_bar.glb?v=2',
  Prop_BarrelCluster: './asset/custom/prop_barrel_cluster.glb',
  Prop_MedievalBed: './asset/custom/prop_medieval_bed.glb',
  Prop_Bookshelf: './asset/custom/prop_bookshelf.glb',
  Prop_BlacksmithForge: './asset/custom/prop_blacksmith_forge.glb',
  Prop_ChapelAltar: './asset/custom/prop_chapel_altar.glb',
  Prop_ChapelPew: './asset/custom/prop_chapel_pew.glb',
  Prop_BakerySet: './asset/custom/prop_bakery_set.glb',
  Prop_BenchPlanter: './asset/custom/prop_bench_planter.glb',
};

/**
 * Modular asset catalog from asset/MedievalVillage (Quaternius Medieval Village MegaKit).
 * Grid: 2m x 2m horizontal tiles, 3m vertical story height, 1m exterior stair rise.
 */
const ASSET_NAMES = [
  // Floors (2x2)
  'Floor_Brick',
  'Floor_RedBrick',
  'Floor_UnevenBrick',
  'Floor_WoodDark',
  'Floor_WoodLight',
  // Walls (2w x 3h, exterior faces +Z)
  'Wall_Plaster_Straight',
  'Wall_Plaster_Straight_Base',
  'Wall_Plaster_Straight_L',
  'Wall_Plaster_Straight_R',
  'Wall_Plaster_WoodGrid',
  'Wall_Plaster_Door_Flat',
  'Wall_Plaster_Door_Round',
  'Wall_Plaster_Window_Wide_Flat',
  'Wall_Plaster_Window_Wide_Round',
  'Wall_Plaster_Window_Thin_Round',
  'Wall_UnevenBrick_Straight',
  'Wall_UnevenBrick_Door_Flat',
  'Wall_UnevenBrick_Door_Round',
  'Wall_UnevenBrick_Window_Wide_Flat',
  'Wall_UnevenBrick_Window_Wide_Round',
  'Wall_UnevenBrick_Window_Thin_Round',
  'Wall_Arch',
  // Corners
  'Corner_Exterior_Wood',
  'Corner_ExteriorWide_Wood',
  'Corner_Exterior_Brick',
  'Corner_ExteriorWide_Brick',
  // Doors, Frames, Windows, Shutters
  'DoorFrame_Flat_WoodDark',
  'DoorFrame_Round_Brick',
  'Door_1_Flat',
  'Door_1_Round',
  'Door_2_Flat',
  'Window_Wide_Flat1',
  'Window_Wide_Round1',
  'Window_Thin_Round1',
  'WindowShutters_Wide_Flat_Open',
  'WindowShutters_Wide_Round_Open',
  'WindowShutters_Thin_Round_Open',
  // Roofs
  'Roof_RoundTiles_4x4',
  'Roof_RoundTiles_4x6',
  'Roof_RoundTiles_4x8',
  'Roof_RoundTiles_6x6',
  'Roof_RoundTiles_6x8',
  'Roof_RoundTiles_6x10',
  'Roof_RoundTiles_8x8',
  'Roof_RoundTiles_8x10',
  'Roof_RoundTiles_8x12',
  'Roof_Front_Brick4',
  'Roof_Front_Brick6',
  'Roof_Front_Brick8',
  'Roof_Tower_RoundTiles',
  'Roof_Dormer_RoundTile',
  'Roof_Wooden_2x1',
  'Roof_Wooden_2x1_L',
  'Roof_Wooden_2x1_R',
  // Balconies & Stairs
  'Balcony_Cross_Straight',
  'Balcony_Cross_Corner',
  'Balcony_Simple_Straight',
  'Balcony_Simple_Corner',
  'Stairs_Exterior_Straight',
  'Stairs_Exterior_Straight_Center',
  'Stairs_Exterior_Straight_L',
  'Stairs_Exterior_Straight_R',
  'Stairs_Exterior_Platform',
  'Stair_Interior_Solid',
  'Stair_Interior_Rails',
  // Props
  'Prop_Wagon',
  'Prop_Crate',
  'Prop_Chimney',
  'Prop_Chimney2',
  'Prop_WoodenFence_Single',
  'Prop_WoodenFence_Extension1',
  'Prop_MetalFence_Ornament',
  'Prop_MetalFence_Simple',
  'Prop_ExteriorBorder_Straight1',
  'Prop_Vine1',
  'Prop_Vine2',
  'Prop_Vine4',
  'Prop_Vine5',
  'Prop_Support',
];

// Deterministic PRNG so the city is rich & organic yet identical every reload
function createRng(seed = 4217) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

export class MedievalCityBuilder {
  constructor() {
    this.loader = new GLTFLoader();
    this.templates = new Map();
    this.root = new THREE.Group();
    this.root.name = 'MedievalCityRoot';

    this.walkableMeshes = [];
    this.wallMeshes = [];
    this.solidBoxes = []; // Exact world-space Box3 colliders for furniture (pews, tables, beds, bars, etc.)
    this.buildingsMeta = []; // For minimap footprints & labels
    this.landmarks = [];
    this.animatedObjects = []; // Fountain water, lantern flicker, floating birds/clouds
    this.rng = createRng(1337);
  }

  async loadAssets(onProgress) {
    let loaded = 0;
    const customEntries = Object.entries(CUSTOM_GLB_ASSETS);
    const total = ASSET_NAMES.length + customEntries.length;

    const prepareTemplate = (scene, isCustomFoliage = false) => {
      scene.traverse((obj) => {
        if (obj.isMesh && obj.geometry) {
          if (!obj.geometry.boundsTree) {
            obj.geometry.computeBoundsTree();
          }
          obj.castShadow = true;
          obj.receiveShadow = true;
          if (obj.material) {
            const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
            for (const m of mats) {
              if (m.roughness !== undefined && !isCustomFoliage) {
                m.roughness = Math.max(0.55, m.roughness);
              }
              if (isCustomFoliage && /canopy|foliage|leaf|bough/i.test(obj.name + (m.name || ''))) {
                // Crisp opaque alpha-cutout foliage with full depth-buffer writing
                // (prevents terrain/hills or other trees from overwriting leaves!)
                m.alphaTest = 0.45;
                m.transparent = false;
                m.depthWrite = true;
                m.depthTest = true;
                m.side = THREE.DoubleSide;
                m.needsUpdate = true;
              }
            }
          }
        }
      });
    };

    // Load modular MedievalVillage kit in batches of 10
    const batchSize = 10;
    for (let i = 0; i < ASSET_NAMES.length; i += batchSize) {
      const slice = ASSET_NAMES.slice(i, i + batchSize);
      await Promise.all(
        slice.map(
          (name) =>
            new Promise((resolve, reject) => {
              this.loader.load(
                `./asset/MedievalVillage/${name}.gltf`,
                (gltf) => {
                  prepareTemplate(gltf.scene, false);
                  this.templates.set(name, gltf.scene);
                  loaded++;
                  if (onProgress) onProgress(loaded / total);
                  resolve();
                },
                undefined,
                (err) => reject(new Error(`Failed to load ${name}.gltf: ${err?.message || err}`))
              );
            })
        )
      );
    }

    // Load custom high-quality Blender GLB assets (fountain, oak tree, pine tree, lamp post)
    await Promise.all(
      customEntries.map(
        ([key, url]) =>
          new Promise((resolve, reject) => {
            this.loader.load(
              url,
              (gltf) => {
                const isTree = key.includes('Tree');
                prepareTemplate(gltf.scene, isTree);
                this.templates.set(key, gltf.scene);
                loaded++;
                if (onProgress) onProgress(loaded / total);
                resolve();
              },
              undefined,
              (err) => reject(new Error(`Failed to load ${url}: ${err?.message || err}`))
            );
          })
      )
    );
  }

  /**
   * Instantiates a modular piece at (x, y, z) rotated by rotY around Y.
   * collisionMode: 'walkable' | 'wall' | 'both' | 'none'
   */
  place(name, x, y, z, rotY = 0, collisionMode = 'wall', scale = 1, parent = this.root) {
    const tpl = this.templates.get(name);
    if (!tpl) return null;

    const inst = tpl.clone(true);
    inst.position.set(x, y, z);
    inst.rotation.y = rotY;
    if (scale !== 1) inst.scale.setScalar(scale);
    parent.add(inst);

    if (collisionMode !== 'none') {
      inst.traverse((obj) => {
        if (!obj.isMesh) return;
        if (collisionMode === 'walkable' || collisionMode === 'both') {
          this.walkableMeshes.push(obj);
        }
        if (collisionMode === 'wall' || collisionMode === 'both') {
          this.wallMeshes.push(obj);
        }
      });
    }
    return inst;
  }

  /**
   * Places a custom furniture prop with BOTH mesh raycast collision AND a rock-solid AABB collider
   * (prevents tunneling through thin chair backs, pew seats, or low benches at any speed).
   */
  placePropSolid(name, x, y, z, rotY = 0, scale = 1, parent = this.root) {
    const inst = this.place(name, x, y, z, rotY, 'wall', scale, parent);
    if (!inst) return null;
    inst.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(inst);
    if (!box.isEmpty()) {
      this.solidBoxes.push(box);
    }
    return inst;
  }

  /**
   * Fills a rectangular paved floor area using 2x2 tiles on the exact grid.
   * x0..x1 and z0..z1 are inclusive tile center coordinates stepped by 2.
   */
  fillFloor(xMin, xMax, zMin, zMax, y, picker, parent = this.root) {
    for (let x = xMin; x <= xMax; x += 2) {
      for (let z = zMin; z <= zMax; z += 2) {
        const tile = typeof picker === 'function' ? picker(x, z) : picker;
        if (!tile) continue;
        const rot = ((Math.abs(x * 7 + z * 13) % 4) * Math.PI) / 2;
        this.place(tile, x, y, z, rot, 'walkable', 1, parent);
      }
    }
  }

  /**
   * Builds a modular medieval house/building on exact 2m grid with roofs, gables, windows,
   * shutters, corner posts, chimneys, vines, and optional enterable interior + 2nd floor!
   *
   * @param {Object} cfg
   *  - name: Korean/English landmark label
   *  - cx, baseY, cz: center position
   *  - cols: width in 2m units (2 => 4m, 3 => 6m, 4 => 8m)
   *  - rows: depth in 2m units (2..6 => 4m..12m)
   *  - stories: 1 | 2 | 3
   *  - rotY: whole building orientation (0, PI/2, PI, -PI/2)
   *  - doorSide: 'south' | 'north' | 'east' | 'west' (in local building space)
   *  - enterable: boolean (leaves door open + builds interior floor, light, optional 2nd floor stair & balcony)
   *  - hasStairs: boolean (adds interior wooden staircase to 2nd floor + exterior balcony)
   *  - balconySide: 'south' | 'north' | 'east' | 'west' | null
   *  - groundStyle: 'brick' | 'plaster'
   *  - upperStyle: 'plaster' | 'brick' | 'woodgrid'
   *  - isTower: boolean (uses Roof_Tower_RoundTiles spire for 2x2 towers)
   *  - hasDormer: boolean
   *  - hasChimney: boolean
   *  - hasVines: boolean
   */
  buildBuilding(cfg) {
    const {
      name,
      cx,
      baseY = 0,
      cz,
      cols = 3,
      rows = 4,
      stories = 2,
      rotY = 0,
      doorSide = 'south',
      enterable = false,
      hasStairs = false,
      balconySide = null,
      groundStyle = 'brick',
      upperStyle = 'plaster',
      isTower = false,
      hasDormer = false,
      hasChimney = true,
      hasVines = true,
      landmark = false,
    } = cfg;

    const W = cols * 2;
    const D = rows * 2;
    const group = new THREE.Group();
    group.name = name || 'Building';
    group.position.set(cx, baseY, cz);
    group.rotation.y = rotY;
    this.root.add(group);

    // 1. Ground floor interior wood flooring (slightly above street y+0.03 to avoid z-fighting)
    for (let ix = 0; ix < cols; ix++) {
      for (let iz = 0; iz < rows; iz++) {
        const lx = -W / 2 + 1 + ix * 2;
        const lz = -D / 2 + 1 + iz * 2;
        this.place('Floor_WoodDark', lx, 0.03, lz, 0, 'walkable', 1, group);
      }
    }

    // 2. Build each story's perimeter walls, doors, windows, shutters, and corner timbers
    const doorColIdx = Math.floor(cols / 2);
    const doorRowIdx = Math.floor(rows / 2);

    for (let s = 0; s < stories; s++) {
      const sy = s * 3;
      const isGround = s === 0;
      const style = isGround ? groundStyle : upperStyle;

      const placeSegment = (side, idx, count, lx, lz, segRot) => {
        const isDoorSlot = isGround && side === doorSide && idx === doorColIdx && (side === 'south' || side === 'north');
        const isSideDoorSlot = isGround && side === doorSide && idx === doorRowIdx && (side === 'east' || side === 'west');
        const isBalconyDoor = s === 1 && balconySide && side === balconySide && idx === Math.floor(count / 2);

        if (isDoorSlot || isSideDoorSlot || isBalconyDoor) {
          const isBrick = style === 'brick';
          const wallPiece = isBrick ? 'Wall_UnevenBrick_Door_Round' : 'Wall_Plaster_Door_Flat';
          this.place(wallPiece, lx, sy, lz, segRot, 'wall', 1, group);

          // Decorative door frame (non-blocking so Pippa never snags)
          const framePiece = isBrick ? 'DoorFrame_Round_Brick' : 'DoorFrame_Flat_WoodDark';
          this.place(framePiece, lx, sy, lz, segRot, 'none', 1, group);

          if (enterable || isBalconyDoor) {
            // Swing door cleanly INWARD against the inside wall & give it solid collision!
            const doorPiece = isBrick ? 'Door_1_Round' : 'Door_1_Flat';
            const hingeLocal = new THREE.Vector3(-0.54, sy, -0.14);
            hingeLocal.applyAxisAngle(new THREE.Vector3(0, 1, 0), segRot);
            const doorInst = this.place(
              doorPiece,
              lx + hingeLocal.x,
              sy,
              lz + hingeLocal.z,
              segRot + 2.15,
              'wall',
              1,
              group
            );
            if (doorInst) {
              doorInst.traverse((o) => {
                if (o.isMesh && o.material) {
                  const ms = Array.isArray(o.material) ? o.material : [o.material];
                  ms.forEach((m) => {
                    m.side = THREE.DoubleSide;
                  });
                }
              });
            }
          } else {
            // Closed door for non-enterable background houses
            const doorPiece = isBrick ? 'Door_1_Round' : 'Door_1_Flat';
            const off = new THREE.Vector3(-0.52, 0, -0.05).applyAxisAngle(
              new THREE.Vector3(0, 1, 0),
              segRot
            );
            this.place(doorPiece, lx + off.x, sy, lz + off.z, segRot, 'wall', 1, group);
          }
          return;
        }

        // Decide window vs plain wall with nice medieval architectural rhythm
        const wantWindow =
          isTower
            ? s >= 1 && idx === 0
            : (count >= 3 && (idx === 0 || idx === count - 1) && (s >= 1 || this.rng() > 0.35)) ||
              (count === 2 && s >= 1 && idx === 0) ||
              (idx % 2 === 1 && s >= 1);

        if (wantWindow) {
          const roundWin = isTower || style === 'brick' || this.rng() > 0.5;
          const thinWin = isTower || (style === 'brick' && this.rng() > 0.6);

          if (thinWin) {
            const wp =
              style === 'brick'
                ? 'Wall_UnevenBrick_Window_Thin_Round'
                : 'Wall_Plaster_Window_Thin_Round';
            this.place(wp, lx, sy, lz, segRot, 'wall', 1, group);
            this.place('Window_Thin_Round1', lx, sy, lz, segRot, 'none', 1, group);
            if (!isTower && this.rng() > 0.35) {
              this.place('WindowShutters_Thin_Round_Open', lx, sy, lz, segRot, 'none', 1, group);
            }
          } else if (roundWin) {
            const wp =
              style === 'brick'
                ? 'Wall_UnevenBrick_Window_Wide_Round'
                : 'Wall_Plaster_Window_Wide_Round';
            this.place(wp, lx, sy, lz, segRot, 'wall', 1, group);
            this.place('Window_Wide_Round1', lx, sy, lz, segRot, 'none', 1, group);
            if (this.rng() > 0.25) {
              this.place('WindowShutters_Wide_Round_Open', lx, sy, lz, segRot, 'none', 1, group);
            }
          } else {
            const wp =
              style === 'brick'
                ? 'Wall_UnevenBrick_Window_Wide_Flat'
                : 'Wall_Plaster_Window_Wide_Flat';
            this.place(wp, lx, sy, lz, segRot, 'wall', 1, group);
            this.place('Window_Wide_Flat1', lx, sy, lz, segRot, 'none', 1, group);
            if (this.rng() > 0.25) {
              this.place('WindowShutters_Wide_Flat_Open', lx, sy, lz, segRot, 'none', 1, group);
            }
          }
        } else {
          // Solid wall
          let wp = 'Wall_Plaster_Straight';
          if (style === 'brick') {
            wp = 'Wall_UnevenBrick_Straight';
          } else if (style === 'woodgrid' || (s >= 1 && this.rng() > 0.45)) {
            wp = 'Wall_Plaster_WoodGrid';
          } else if (isGround) {
            wp = 'Wall_Plaster_Straight_Base';
          }
          this.place(wp, lx, sy, lz, segRot, 'wall', 1, group);
        }
      };

      // South (+Z, rotY=0) & North (-Z, rotY=PI)
      for (let ix = 0; ix < cols; ix++) {
        const lx = -W / 2 + 1 + ix * 2;
        placeSegment('south', ix, cols, lx, D / 2, 0);
        placeSegment('north', ix, cols, lx, -D / 2, Math.PI);
      }
      // East (+X, rotY=+PI/2) & West (-X, rotY=-PI/2)
      for (let iz = 0; iz < rows; iz++) {
        const lz = -D / 2 + 1 + iz * 2;
        placeSegment('east', iz, rows, W / 2, lz, Math.PI / 2);
        placeSegment('west', iz, rows, -W / 2, lz, -Math.PI / 2);
      }

      // Corner timber or stone quoins at all 4 corners (solid wall collision so Pippa never clips corners!)
      const cornerPiece =
        style === 'brick' ? 'Corner_Exterior_Brick' : 'Corner_ExteriorWide_Wood';
      this.place(cornerPiece, W / 2, sy, D / 2, 0, 'wall', 1, group);
      this.place(cornerPiece, -W / 2, sy, D / 2, -Math.PI / 2, 'wall', 1, group);
      this.place(cornerPiece, -W / 2, sy, -D / 2, Math.PI, 'wall', 1, group);
      this.place(cornerPiece, W / 2, sy, -D / 2, Math.PI / 2, 'wall', 1, group);
    }

    // 3. Enterable interior details (2nd floor deck, interior stairs, warm lighting)
    if (enterable) {
      // Warm glowing interior lamp
      const warmLight = new THREE.PointLight(0xffb454, 14, 13, 1.8);
      warmLight.position.set(0, 2.55, 0);
      group.add(warmLight);

      // Only build a 2nd-floor deck when the building actually has stairs to reach it (e.g. Tavern).
      // Other 2-story interiors (Chapel, Guild Hall, Towers) remain soaring vaulted halls!
      if (stories >= 2 && hasStairs) {
        // Reserve stairwell opening on East-North strip
        for (let ix = 0; ix < cols; ix++) {
          for (let iz = 0; iz < rows; iz++) {
            const lx = -W / 2 + 1 + ix * 2;
            const lz = -D / 2 + 1 + iz * 2;
            // Stairwell opening at ix === cols - 1, iz === 1..2 (runs from z=+1 to z=-3)
            if (ix === cols - 1 && (iz === 1 || iz === 2)) {
              continue;
            }
            this.place('Floor_WoodLight', lx, 3.0, lz, 0, 'walkable', 1, group);
          }
        }

        // Pair Stair_Interior_Solid (walkable wooden steps!) + Stair_Interior_Rails (handrails!)
        // Both climb +3m from local z=+2.0 to z=-2.3 along local -Z
        const stairX = W / 2 - 1.0;
        const stairZ = 2.0;
        this.place('Stair_Interior_Solid', stairX, 0.03, stairZ, 0, 'walkable', 1, group);
        this.place('Stair_Interior_Rails', stairX, 0.03, stairZ, 0, 'none', 1, group);

        // Invisible solid collider along the wooden side panel of the staircase so Pippa never clips into it
        const stairSideGeo = new THREE.BoxGeometry(0.18, 3.0, 4.4);
        stairSideGeo.computeBoundsTree();
        const stairSideMat = new THREE.MeshBasicMaterial({
          colorWrite: false,
          depthWrite: false,
          transparent: true,
          opacity: 0,
        });
        const stairSideCollider = new THREE.Mesh(stairSideGeo, stairSideMat);
        stairSideCollider.position.set(stairX - 0.92, 1.5, stairZ - 2.15);
        group.add(stairSideCollider);
        this.wallMeshes.push(stairSideCollider);

        // Safety railing along the 2nd-floor stairwell opening (iz=1,2 => lz=-2,0)
        this.place('Balcony_Simple_Straight', W / 2 - 3.0, 3.0, 0, Math.PI / 2, 'wall', 1, group);
        this.place('Balcony_Simple_Straight', W / 2 - 3.0, 3.0, -2, Math.PI / 2, 'wall', 1, group);

        // Second floor warm glow
        const upperLight = new THREE.PointLight(0xffc36b, 12, 12, 1.8);
        upperLight.position.set(0, 5.5, 0);
        group.add(upperLight);
      }
    }

    // 4. Exterior Balcony on 2nd floor (walkable!)
    if (balconySide && stories >= 2) {
      const bY = 3.0;
      if (balconySide === 'south') {
        for (let ix = 0; ix < cols; ix++) {
          const lx = -W / 2 + 1 + ix * 2;
          this.place('Floor_WoodDark', lx, bY, D / 2 + 1, 0, 'walkable', 1, group);
          this.place('Balcony_Cross_Straight', lx, bY, D / 2 + 1, 0, 'wall', 1, group);
          // Never place a diagonal support beam across the ground-floor doorway!
          if (!(doorSide === 'south' && ix === doorColIdx)) {
            this.place('Prop_Support', lx, 0, D / 2 + 0.1, 0, 'none', 1, group);
          }
        }
        // End railings
        this.place('Balcony_Simple_Straight', -W / 2 + 1, bY, D / 2 + 1, -Math.PI / 2, 'wall', 1, group);
        this.place('Balcony_Simple_Straight', W / 2 - 1, bY, D / 2 + 1, Math.PI / 2, 'wall', 1, group);
      } else if (balconySide === 'west') {
        for (let iz = 1; iz < rows - 1; iz++) {
          const lz = -D / 2 + 1 + iz * 2;
          this.place('Floor_WoodDark', -W / 2 - 1, bY, lz, 0, 'walkable', 1, group);
          this.place('Balcony_Cross_Straight', -W / 2 - 1, bY, lz, -Math.PI / 2, 'wall', 1, group);
          // Skip diagonal support directly above the ground-floor doorway so entrance is 100% clear!
          if (!(doorSide === 'west' && iz === doorRowIdx)) {
            this.place('Prop_Support', -W / 2 - 0.1, 0, lz, -Math.PI / 2, 'none', 1, group);
          }
        }
        const zStart = -D / 2 + 3;
        const zEnd = D / 2 - 3;
        this.place('Balcony_Simple_Straight', -W / 2 - 1, bY, zStart, Math.PI, 'wall', 1, group);
        this.place('Balcony_Simple_Straight', -W / 2 - 1, bY, zEnd, 0, 'wall', 1, group);
      }
    }

    // 5. Roof + Gable Front/Back + Chimney + Dormer
    const roofY = stories * 3;
    if (isTower && cols === 2 && rows === 2) {
      this.place('Roof_Tower_RoundTiles', 0, roofY, 0, 0, 'walkable', 1, group);
    } else {
      const roofKey = `Roof_RoundTiles_${W}x${D}`;
      if (this.templates.has(roofKey)) {
        this.place(roofKey, 0, roofY, 0, 0, 'walkable', 1, group);
      } else {
        // Fallback to closest width
        this.place('Roof_RoundTiles_6x8', 0, roofY, 0, 0, 'walkable', 1, group);
      }

      const frontKey = `Roof_Front_Brick${W}`;
      if (this.templates.has(frontKey)) {
        this.place(frontKey, 0, roofY, D / 2, 0, 'none', 1, group);
        this.place(frontKey, 0, roofY, -D / 2, Math.PI, 'none', 1, group);
      }

      if (hasChimney) {
        const chName = this.rng() > 0.5 ? 'Prop_Chimney' : 'Prop_Chimney2';
        this.place(chName, W * 0.24, roofY + 1.5, -D * 0.22, 0, 'none', 1, group);
      }

      if (hasDormer && D >= 6) {
        this.place('Roof_Dormer_RoundTile', W / 2 - 1.5, roofY + 0.65, 0, 0, 'none', 1, group);
      }
    }

    // 6. Climbing ivy vines for lived-in medieval charm
    if (hasVines) {
      const vinePick = this.rng() > 0.5 ? 'Prop_Vine1' : 'Prop_Vine2';
      this.place(vinePick, -W / 2 + 1.2, 2.35, D / 2 + 0.12, 0, 'none', 1, group);
      if (stories >= 2 && this.rng() > 0.35) {
        this.place('Prop_Vine4', W / 2 + 0.12, 4.3, -D / 2 + 1.4, Math.PI / 2, 'none', 1, group);
      }
    }

    // Record footprint for minimap & nearest-landmark HUD
    const halfW = rotY % Math.PI === 0 ? W / 2 : D / 2;
    const halfD = rotY % Math.PI === 0 ? D / 2 : W / 2;
    this.buildingsMeta.push({
      name: name || '중세 주택',
      minX: cx - halfW,
      maxX: cx + halfW,
      minZ: cz - halfD,
      maxZ: cz + halfD,
      centerX: cx,
      centerZ: cz,
      enterable,
      isTower,
    });
    if (landmark || enterable || isTower) {
      this.landmarks.push({
        name: name || '중세 건물',
        x: cx,
        y: baseY,
        z: cz,
        kind: isTower ? 'tower' : enterable ? 'enterable' : 'landmark',
      });
    }

    return group;
  }

  /**
   * Builds a wooden medieval market stall with slanted timber awning & trade crates.
   */
  buildMarketStall(x, y, z, rotY = 0, clothColor = 0xb91c1c) {
    const g = new THREE.Group();
    g.position.set(x, y, z);
    g.rotation.y = rotY;
    this.root.add(g);

    // Awning roof using modular wooden canopies
    this.place('Roof_Wooden_2x1_L', -1, 2.15, -0.4, 0, 'walkable', 1, g);
    this.place('Roof_Wooden_2x1_R', 1, 2.15, -0.4, 0, 'walkable', 1, g);

    // Wooden posts & counter table (clean procedural timber matching kit palette)
    const woodMat = new THREE.MeshStandardMaterial({ color: 0x5c3d24, roughness: 0.85 });
    const counterMat = new THREE.MeshStandardMaterial({ color: 0x7c5333, roughness: 0.82 });
    const clothMat = new THREE.MeshStandardMaterial({ color: clothColor, roughness: 0.9 });

    const postGeo = new THREE.BoxGeometry(0.14, 2.45, 0.14);
    for (const [px, pz] of [
      [-1.85, -0.35],
      [1.85, -0.35],
      [-1.85, 0.95],
      [1.85, 0.95],
    ]) {
      const post = new THREE.Mesh(postGeo, woodMat);
      post.position.set(px, 1.22, pz);
      post.castShadow = true;
      post.receiveShadow = true;
      g.add(post);
      this.wallMeshes.push(post);
    }

    const counter = new THREE.Mesh(new THREE.BoxGeometry(3.6, 0.92, 0.95), counterMat);
    counter.position.set(0, 0.46, 0.35);
    counter.castShadow = true;
    counter.receiveShadow = true;
    g.add(counter);
    this.wallMeshes.push(counter);
    this.walkableMeshes.push(counter);

    // Colored fabric runner banner across front of counter
    const banner = new THREE.Mesh(new THREE.BoxGeometry(3.4, 0.55, 0.06), clothMat);
    banner.position.set(0, 0.55, 0.85);
    banner.castShadow = true;
    g.add(banner);

    // Stacked goods crates beside & on stall
    this.place('Prop_Crate', -1.2, 0.92, 0.3, 0.2, 'none', 0.48, g);
    this.place('Prop_Crate', 1.15, 0.92, 0.25, -0.3, 'none', 0.42, g);
    this.place('Prop_Crate', 2.45, 0, 0.2, 0.4, 'wall', 0.78, g);
  }

  /**
   * Places the Blender-sculpted hollowed medieval stone fountain + 4-layer GLSL water system.
   */
  buildFountain(x, y, z) {
    const g = new THREE.Group();
    g.name = 'MedievalFountainComplete';
    g.position.set(x, y, z);
    this.root.add(g);

    const stoneTpl = this.templates.get('Custom_Fountain');
    if (stoneTpl) {
      const stoneInst = stoneTpl.clone(true);
      g.add(stoneInst);
      stoneInst.traverse((obj) => {
        if (!obj.isMesh) return;
        // Steps are walkable; main basin & central pedestal are solid + climbable by jumping!
        if (/StepBase/i.test(obj.name)) {
          this.walkableMeshes.push(obj);
        } else if (/MainBasin|CentralTier|CornerPost/i.test(obj.name)) {
          this.wallMeshes.push(obj);
          this.walkableMeshes.push(obj);
        }
      });
    }

    // Attach 4-layer GLSL water (rippling Fresnel water surfaces, parabolic arcs, waterfall curtains, 360 splash particles)
    const water = createFountainWater();
    g.add(water.group);
    this.animatedObjects.push((elapsed) => water.update(elapsed));

    // Soft cool aquatic bounce light inside the basin
    const waterGlow = new THREE.PointLight(0x7dd3fc, 4.5, 9, 2.0);
    waterGlow.position.set(0, 1.35, 0);
    g.add(waterGlow);

    this.landmarks.push({ name: '중앙 분수 광장', x, y, z, kind: 'fountain' });
  }

  /**
   * Places the Blender-crafted ornate wrought-iron street lantern post.
   */
  buildLampPost(x, y, z, withLight = false) {
    const g = new THREE.Group();
    g.position.set(x, y, z);
    // Point lantern arm gently toward the street center
    g.rotation.y = x > 0 ? Math.PI : 0;
    this.root.add(g);

    const lampTpl = this.templates.get('Custom_LampPost');
    if (lampTpl) {
      const inst = lampTpl.clone(true);
      g.add(inst);
      inst.traverse((obj) => {
        if (obj.isMesh && /Plinth|Pole/i.test(obj.name)) {
          this.wallMeshes.push(obj);
        }
      });
    }

    if (withLight) {
      const pt = new THREE.PointLight(0xffb85c, 10, 15, 1.8);
      pt.position.set(0.72, 2.9, 0);
      g.add(pt);
    }
  }

  /**
   * Places a Blender-crafted high-quality stylized oak or pine tree with organic bark & leafy cards.
   */
  buildTree(x, y, z, style = 'oak', scale = 1) {
    const key = style === 'pine' ? 'Custom_PineTree' : 'Custom_OakTree';
    const tpl = this.templates.get(key);
    if (!tpl) return;

    const inst = tpl.clone(true);
    inst.position.set(x, y, z);
    inst.rotation.y = this.rng() * Math.PI * 2;
    // Slight organic height/width variation so every tree feels unique
    const sy = scale * (0.92 + this.rng() * 0.18);
    const sxz = scale * (0.90 + this.rng() * 0.20);
    inst.scale.set(sxz, sy, sxz);
    this.root.add(inst);

    // Only collide with trunk so Pippa can walk naturally beneath lush canopy branches
    inst.traverse((obj) => {
      if (obj.isMesh && /Trunk/i.test(obj.name)) {
        this.wallMeshes.push(obj);
      }
    });
  }

  /**
   * Builds rolling sunlit countryside terrain surrounding the walled town.
   * Flat at y = -0.04 inside the city footprint so cobblestones sit seamlessly on top,
   * rising into gentle picturesque hills outside the city walls.
   */
  buildCountrysideTerrain() {
    const size = 320;
    const segs = 128;
    const geo = new THREE.PlaneGeometry(size, size, segs, segs);
    geo.rotateX(-Math.PI / 2);

    const pos = geo.attributes.position;
    const colors = new Float32Array(pos.count * 3);
    // Keep meadow tint near bright neutral white so the rich painterly grass texture shines,
    // blending to warm earthy ochre on the South dirt road and slightly deeper shade on tall hills.
    const colMeadow = new THREE.Color(0xf4f7ec);
    const colHill = new THREE.Color(0xd9e3c8);
    const colDirt = new THREE.Color(0xd8b484);
    const tmpCol = new THREE.Color();

    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const z = pos.getZ(i);

      // Keep the entire town core + South road flat at y = -0.04
      const cityDistX = Math.max(0, Math.abs(x) - 48);
      const cityDistZ = Math.max(0, Math.abs(z - 2) - 52);
      const distOutside = Math.hypot(cityDistX, cityDistZ);

      // Keep South approach road flat out to z=+110
      const onSouthRoad = Math.abs(x) < 6 && z > 36 && z < 115;
      const roadFade = onSouthRoad ? 0 : Math.min(1, distOutside / 22);

      const hills =
        (Math.sin(x * 0.032) * Math.cos(z * 0.028) * 6.5 +
          Math.sin(x * 0.075 + 1.2) * Math.sin(z * 0.065) * 2.4 +
          Math.max(0, (distOutside - 45) * 0.18)) *
        roadFade;

      const y = -0.04 + Math.max(0, hills);
      pos.setY(i, y);

      if (onSouthRoad) {
        tmpCol.copy(colDirt);
      } else {
        const hMix = THREE.MathUtils.clamp(y / 10, 0, 1);
        tmpCol.copy(colMeadow).lerp(colHill, hMix);
        const n = 0.93 + 0.12 * (Math.sin(x * 0.13) * Math.cos(z * 0.15) * 0.5 + 0.5);
        tmpCol.multiplyScalar(n);
      }
      colors[i * 3] = tmpCol.r;
      colors[i * 3 + 1] = tmpCol.g;
      colors[i * 3 + 2] = tmpCol.b;
    }

    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    geo.computeVertexNormals();
    geo.computeBoundsTree();

    // Load seamless painterly meadow grass texture + subtle grass-blade bump map
    const texLoader = new THREE.TextureLoader();
    const grassTex = texLoader.load('./asset/custom/meadow_grass.png?v=2');
    grassTex.wrapS = THREE.RepeatWrapping;
    grassTex.wrapT = THREE.RepeatWrapping;
    grassTex.repeat.set(46, 46);
    grassTex.colorSpace = THREE.SRGBColorSpace;
    grassTex.anisotropy = 8;

    const grassBump = texLoader.load('./asset/custom/meadow_grass_bump.png?v=2');
    grassBump.wrapS = THREE.RepeatWrapping;
    grassBump.wrapT = THREE.RepeatWrapping;
    grassBump.repeat.set(46, 46);

    const mat = new THREE.MeshStandardMaterial({
      map: grassTex,
      bumpMap: grassBump,
      bumpScale: 0.08,
      vertexColors: true,
      roughness: 0.94,
      metalness: 0.0,
    });

    const terrain = new THREE.Mesh(geo, mat);
    terrain.name = 'CountrysideTerrain';
    terrain.receiveShadow = true;
    this.root.add(terrain);
    this.walkableMeshes.push(terrain);
    return terrain;
  }

  /**
   * Builds the complete multi-level medieval city ("Alderbrook Village").
   */
  buildCity() {
    // 0. Surrounding sunlit rolling green countryside
    this.buildCountrysideTerrain();

    // =========================================================================
    // 1. LOWER TOWN PAVING: Market Square, King's Road, Artisan & Bakery Lanes
    // =========================================================================
    // Central Market Square (-16..+16, -14..+14)
    this.fillFloor(-16, 16, -14, 14, 0, (x, z) => {
      const dist = Math.hypot(x, z - 2);
      if (dist < 5.5) return 'Floor_RedBrick';
      if (Math.abs(x) <= 2 || Math.abs(z - 2) <= 2) return 'Floor_RedBrick';
      return (x + z) % 4 === 0 ? 'Floor_UnevenBrick' : 'Floor_Brick';
    });

    // King's Road South (-6..+6, +16..+44)
    this.fillFloor(-6, 6, 16, 44, 0, (x, z) =>
      Math.abs(x) <= 2 ? 'Floor_RedBrick' : 'Floor_UnevenBrick'
    );

    // West Artisan Avenue (-40..-16, -2..+6) + Courtyard (-34..-20, +8..+20)
    this.fillFloor(-40, -16, -2, 6, 0, (x, z) =>
      Math.abs(z - 2) <= 2 ? 'Floor_RedBrick' : 'Floor_Brick'
    );
    this.fillFloor(-34, -16, 8, 20, 0, (x, z) =>
      (x + z) % 4 === 0 ? 'Floor_UnevenBrick' : 'Floor_Brick'
    );

    // East Residential & Bakery Lane (+16..+40, +6..+14) + Plaza (+26..+36, -6..+4)
    this.fillFloor(16, 40, 6, 14, 0, (x, z) =>
      Math.abs(z - 10) <= 2 ? 'Floor_RedBrick' : 'Floor_Brick'
    );
    this.fillFloor(26, 36, -6, 4, 0, 'Floor_UnevenBrick');

    // Curb borders around Market Square edges
    for (let x = -14; x <= 14; x += 2) {
      if (Math.abs(x) <= 6) continue;
      this.place('Prop_ExteriorBorder_Straight1', x, 0, 14.7, 0, 'none');
    }

    // Centerpiece Fountain + 4 Market Stalls + Merchant Wagons
    this.buildFountain(0, 0, 2);
    this.buildMarketStall(-9, 0, -5, 0.35, 0xb91c1c); // Crimson Spice Stall
    this.buildMarketStall(9, 0, -5, -0.35, 0x1d4ed8); // Royal Cloth Stall
    this.buildMarketStall(-10, 0, 9, Math.PI * 0.68, 0x15803d); // Herbalist Stall
    this.buildMarketStall(10, 0, 9, -Math.PI * 0.68, 0xd97706); // Baker's Market Stall

    this.place('Prop_Wagon', -7.5, 0, 20, 0.25, 'wall');
    this.place('Prop_Wagon', 8.5, 0, 28, -2.75, 'wall');
    // Neatly tucked trade barrels & benches around Market Square (clear sightlines!)
    this.placePropSolid('Prop_BarrelCluster', -12.2, 0, -8.5, 0.3);
    this.placePropSolid('Prop_BarrelCluster', 12.2, 0, -8.5, -0.5);
    this.placePropSolid('Prop_BenchPlanter', -11.5, 0, 12.8, 0);
    this.placePropSolid('Prop_BenchPlanter', 11.5, 0, 12.8, 0);

    // =========================================================================
    // 2. GRAND STONE STAIRCASE & UPPER CITADEL TERRACE (y = 0 -> 1 -> 2 -> 3)
    // =========================================================================
    // 3-step monumental staircase rising North (-Z) from z=-14 (y=0) to z=-18 (y=2->3)
    const buildWideStairRow = (zPos, yPos) => {
      this.place('Stairs_Exterior_Straight_L', -4, yPos, zPos, 0, 'walkable');
      this.place('Stairs_Exterior_Straight_Center', -2, yPos, zPos, 0, 'walkable');
      this.place('Stairs_Exterior_Straight_Center', 0, yPos, zPos, 0, 'walkable');
      this.place('Stairs_Exterior_Straight_Center', 2, yPos, zPos, 0, 'walkable');
      this.place('Stairs_Exterior_Straight_R', 4, yPos, zPos, 0, 'walkable');
      // Solid platform blocks underneath upper steps so nothing floats
      // (collisionMode='none' so hidden base blocks never obstruct climbing the stairs!)
      for (let by = 0; by < yPos; by++) {
        for (let bx = -4; bx <= 4; bx += 2) {
          this.place('Stairs_Exterior_Platform', bx, by, zPos, 0, 'none');
        }
      }
    };
    buildWideStairRow(-14, 0);
    buildWideStairRow(-16, 1);
    buildWideStairRow(-18, 2);

    // Solid side-wall colliders along the West (-5) & East (+5) stone cheeks of the Grand Staircase
    // (blocks walking into the side stone walls without ever obstructing climbing up the steps!)
    for (const [zMin, zMax, maxH] of [
      [-15.0, -13.0, 1.05],
      [-17.0, -15.0, 2.05],
      [-19.0, -17.0, 3.05],
    ]) {
      this.solidBoxes.push(new THREE.Box3(new THREE.Vector3(-5.1, 0, zMin), new THREE.Vector3(-4.92, maxH, zMax)));
      this.solidBoxes.push(new THREE.Box3(new THREE.Vector3(4.92, 0, zMin), new THREE.Vector3(5.1, maxH, zMax)));
    }

    // Upper Citadel Terrace paving at y = 3.0 (x: -26..+26, z: -44..-20)
    this.fillFloor(-26, 26, -44, -20, 3.0, (x, z) => {
      if (Math.abs(x) <= 4 && z >= -36) return 'Floor_RedBrick';
      return (x + z) % 4 === 0 ? 'Floor_UnevenBrick' : 'Floor_Brick';
    });

    // Retaining stone foundation wall along South face of Upper Terrace (y=0..3)
    for (let x = -26; x <= 26; x += 2) {
      if (x >= -4 && x <= 4) continue; // Grand staircase opening
      this.place('Wall_UnevenBrick_Straight', x, 0, -19, 0, 'wall');
      // Overlook balcony railing at y=3 along the terrace edge
      this.place('Balcony_Cross_Straight', x, 3.0, -20, 0, 'wall');
    }
    // East & West retaining foundation walls for Upper Terrace
    for (let z = -44; z <= -20; z += 2) {
      this.place('Wall_UnevenBrick_Straight', -27, 0, z, -Math.PI / 2, 'wall');
      this.place('Wall_UnevenBrick_Straight', 27, 0, z, Math.PI / 2, 'wall');
      if (z > -44 && z < -20) {
        this.place('Prop_MetalFence_Ornament', -26.8, 3.0, z, -Math.PI / 2, 'wall');
        this.place('Prop_MetalFence_Ornament', 26.8, 3.0, z, Math.PI / 2, 'wall');
      }
    }
    for (let x = -26; x <= 26; x += 2) {
      this.place('Wall_UnevenBrick_Straight', x, 0, -45, Math.PI, 'wall');
      this.place('Prop_MetalFence_Ornament', x, 3.0, -44.8, Math.PI, 'wall');
    }

    // =========================================================================
    // 3. UPPER CITADEL LANDMARKS (y = 3.0)
    // =========================================================================
    // Grand Bell Tower (3 stories + spire, enterable base!)
    this.buildBuilding({
      name: '성채 대종탑 (Grand Bell Tower)',
      cx: 0,
      baseY: 3.0,
      cz: -39,
      cols: 2,
      rows: 2,
      stories: 3,
      rotY: 0,
      doorSide: 'south',
      enterable: true,
      groundStyle: 'brick',
      upperStyle: 'plaster',
      isTower: true,
      hasChimney: false,
      landmark: true,
    });

    // Royal Guild Hall (Enterable 2-story grand hall on West Upper Plaza)
    this.buildBuilding({
      name: '왕립 길드 회관 (Royal Guild Hall)',
      cx: -19,
      baseY: 3.0,
      cz: -32,
      cols: 4,
      rows: 6,
      stories: 2,
      rotY: 0,
      doorSide: 'east',
      enterable: true,
      groundStyle: 'brick',
      upperStyle: 'woodgrid',
      hasDormer: true,
      hasChimney: true,
      landmark: true,
    });

    // St. Alden's Chapel (Enterable stone chapel on East Upper Plaza)
    this.buildBuilding({
      name: '세인트 올든 예배당 (St. Alden Chapel)',
      cx: 18,
      baseY: 3.0,
      cz: -32,
      cols: 3,
      rows: 5,
      stories: 2,
      rotY: 0,
      doorSide: 'west',
      enterable: true,
      groundStyle: 'brick',
      upperStyle: 'brick',
      hasDormer: false,
      hasChimney: false,
      landmark: true,
    });

    // Decorative Upper Plaza benches/crates & iron railings
    this.place('Prop_Crate', -7, 3.0, -37, 0.3, 'wall');
    this.place('Prop_Crate', 7, 3.0, -37, -0.4, 'wall');

    // =========================================================================
    // 4. EAST DISTRICT: THE GOLDEN OAK TAVERN (ENTERABLE + STAIRS + BALCONY!)
    // =========================================================================
    this.buildBuilding({
      name: '황금 참나무 선술집 (Golden Oak Tavern)',
      cx: 20,
      baseY: 0,
      cz: -1,
      cols: 4,
      rows: 5,
      stories: 2,
      rotY: 0,
      doorSide: 'west',
      enterable: true,
      hasStairs: true,
      balconySide: 'west',
      groundStyle: 'brick',
      upperStyle: 'woodgrid',
      hasDormer: true,
      hasChimney: true,
      landmark: true,
    });

    // Bakery Cottage (Enterable!) along East Lane
    this.buildBuilding({
      name: '오븐 빵집 (Village Bakery)',
      cx: 22,
      baseY: 0,
      cz: 20,
      cols: 3,
      rows: 4,
      stories: 2,
      rotY: 0,
      doorSide: 'north',
      enterable: true,
      groundStyle: 'plaster',
      upperStyle: 'woodgrid',
      hasChimney: true,
      landmark: true,
    });

    // Alchemist's Spire Tower on far East
    this.buildBuilding({
      name: '연금술사의 탑 (Alchemist Tower)',
      cx: 35,
      baseY: 0,
      cz: -2,
      cols: 2,
      rows: 2,
      stories: 3,
      rotY: 0,
      doorSide: 'west',
      enterable: true,
      groundStyle: 'brick',
      upperStyle: 'plaster',
      isTower: true,
      hasChimney: false,
      landmark: true,
    });

    // Merchant Manor (East-South)
    this.buildBuilding({
      name: '상인 길드 저택 (Merchant Manor)',
      cx: 34,
      baseY: 0,
      cz: 20,
      cols: 3,
      rows: 5,
      stories: 2,
      rotY: 0,
      doorSide: 'north',
      enterable: false,
      balconySide: 'south',
      groundStyle: 'brick',
      upperStyle: 'plaster',
      hasDormer: true,
      hasChimney: true,
    });

    // North-East Townhouse beside Upper Terrace
    this.buildBuilding({
      name: '동쪽 성벽 민가',
      cx: 35,
      baseY: 0,
      cz: -14,
      cols: 3,
      rows: 4,
      stories: 2,
      rotY: Math.PI / 2,
      doorSide: 'south',
      enterable: false,
      groundStyle: 'brick',
      upperStyle: 'woodgrid',
    });

    // =========================================================================
    // 5. WEST DISTRICT: ARTISAN ALLEY, COURTYARD & BLACKSMITH
    // =========================================================================
    // Wide open cobblestone passage from Market Square into Artisan Alley (clean sightline!)

    // Blacksmith Workshop (Enterable!)
    this.buildBuilding({
      name: '강철 대장간 (Blacksmith Forge)',
      cx: -23,
      baseY: 0,
      cz: -8,
      cols: 3,
      rows: 3,
      stories: 1,
      rotY: 0,
      doorSide: 'south',
      enterable: true,
      groundStyle: 'brick',
      hasChimney: true,
      landmark: true,
    });

    // Artisan Townhouse 1 (2-story half-timbered with South balcony)
    this.buildBuilding({
      name: '목수의 집 (Carpenter House)',
      cx: -34,
      baseY: 0,
      cz: -9,
      cols: 3,
      rows: 4,
      stories: 2,
      rotY: 0,
      doorSide: 'south',
      enterable: false,
      balconySide: 'south',
      groundStyle: 'brick',
      upperStyle: 'woodgrid',
      hasDormer: true,
    });

    // Artisan Townhouse 2 (South of Courtyard)
    this.buildBuilding({
      name: '직조공 공방 (Weaver Workshop)',
      cx: -24,
      baseY: 0,
      cz: 25,
      cols: 3,
      rows: 4,
      stories: 2,
      rotY: 0,
      doorSide: 'north',
      enterable: true,
      groundStyle: 'plaster',
      upperStyle: 'plaster',
      landmark: true,
    });

    // Artisan Courtyard Cottage
    this.buildBuilding({
      name: '서쪽 골목 민가',
      cx: -38,
      baseY: 0,
      cz: 14,
      cols: 2,
      rows: 4,
      stories: 2,
      rotY: 0,
      doorSide: 'east',
      enterable: false,
      groundStyle: 'brick',
      upperStyle: 'plaster',
    });

    // Charming Artisan Courtyard seating, flower planter, barrels & merchant wagon
    this.placePropSolid('Prop_BenchPlanter', -32.2, 0, 11.0, -Math.PI / 2);
    this.placePropSolid('Prop_BarrelCluster', -31.5, 0, 16.5, 0.7);
    this.place('Prop_Wagon', -24, 0, 12, 0.9, 'wall');
    this.place('Prop_Crate', -28, 0, 15, 0.2, 'wall');
    this.place('Prop_Crate', -29.2, 0, 15.2, -0.35, 'wall');

    // =========================================================================
    // 6. SOUTH KING'S ROAD & TWIN-TOWER GATEHOUSE (WALKABLE RAMPART!)
    // =========================================================================
    // Cozy Houses framing King's Road
    this.buildBuilding({
      name: '남문 경비대 초소',
      cx: -13,
      baseY: 0,
      cz: 25,
      cols: 2,
      rows: 3,
      stories: 2,
      rotY: 0,
      doorSide: 'east',
      enterable: true,
      groundStyle: 'brick',
      upperStyle: 'woodgrid',
    });

    this.buildBuilding({
      name: '여행자 쉼터',
      cx: 13,
      baseY: 0,
      cz: 25,
      cols: 2,
      rows: 3,
      stories: 2,
      rotY: 0,
      doorSide: 'west',
      enterable: false,
      groundStyle: 'brick',
      upperStyle: 'plaster',
    });

    // Twin South Gate Towers
    this.buildBuilding({
      name: '남쪽 성문 서탑 (South Gate West)',
      cx: -9,
      baseY: 0,
      cz: 39,
      cols: 2,
      rows: 2,
      stories: 2,
      rotY: 0,
      doorSide: 'north',
      enterable: false,
      groundStyle: 'brick',
      upperStyle: 'brick',
      isTower: true,
      hasChimney: false,
      landmark: true,
    });

    this.buildBuilding({
      name: '남쪽 성문 동탑 (South Gate East)',
      cx: 9,
      baseY: 0,
      cz: 39,
      cols: 2,
      rows: 2,
      stories: 2,
      rotY: 0,
      doorSide: 'north',
      enterable: false,
      groundStyle: 'brick',
      upperStyle: 'brick',
      isTower: true,
      hasChimney: false,
      landmark: true,
    });

    // Walkable Gatehouse Bridge spanning King's Road at y = 3.0!
    for (let x = -6; x <= 6; x += 2) {
      this.place('Floor_Brick', x, 3.0, 39, 0, 'walkable');
      this.place('Balcony_Cross_Straight', x, 3.0, 39, 0, 'wall');
      if (x !== 6) {
        // Leave x = 6 open on North edge for stair landing!
        this.place('Balcony_Cross_Straight', x, 3.0, 39, Math.PI, 'wall');
      }
    }
    // Decorative stone corner quoins under Gatehouse Bridge flanking King's Road
    this.place('Corner_ExteriorWide_Brick', -6.8, 0, 39.8, 0, 'none');
    this.place('Corner_ExteriorWide_Brick', 6.8, 0, 39.8, -Math.PI / 2, 'none');
    this.place('Corner_ExteriorWide_Brick', -6.8, 0, 38.2, Math.PI / 2, 'none');
    this.place('Corner_ExteriorWide_Brick', 6.8, 0, 38.2, Math.PI, 'none');

    // Stone stairs on inner East gate wall (aligned at x = 6) so Pippa climbs smoothly onto the Gatehouse Bridge!
    // Under-stair support blocks use 'none' so they never catch Pippa's feet while climbing!
    this.place('Stairs_Exterior_Straight', 6, 0, 33, Math.PI, 'walkable');
    this.place('Stairs_Exterior_Platform', 6, 0, 35, 0, 'none');
    this.place('Stairs_Exterior_Straight', 6, 1, 35, Math.PI, 'walkable');
    this.place('Stairs_Exterior_Platform', 6, 0, 37, 0, 'none');
    this.place('Stairs_Exterior_Platform', 6, 1, 37, 0, 'none');
    this.place('Stairs_Exterior_Straight', 6, 2, 37, Math.PI, 'walkable');

    // Solid stepped side-wall colliders along both flanks (x=5 & x=7) of the South Gatehouse Stairs
    // so Pippa never clips into the exposed stone side masonry while climbing up the center stays 100% smooth!
    for (const [zMin, zMax, maxH] of [
      [32.0, 34.0, 1.05],
      [34.0, 36.0, 2.05],
      [36.0, 38.0, 3.05],
    ]) {
      this.solidBoxes.push(new THREE.Box3(new THREE.Vector3(4.92, 0, zMin), new THREE.Vector3(5.1, maxH, zMax)));
      this.solidBoxes.push(new THREE.Box3(new THREE.Vector3(6.9, 0, zMin), new THREE.Vector3(7.08, maxH, zMax)));
    }

    // =========================================================================
    // 7. CITY PERIMETER WALLS (DOUBLE-SIDED STONE), FENCES & WARM STREET LANTERNS
    // =========================================================================
    // South Curtain Wall: double-sided stone masonry so both inside & outside look authentic!
    for (let x = -42; x <= -12; x += 2) {
      this.place('Wall_UnevenBrick_Straight', x, 0, 39.2, 0, 'wall');
      this.place('Wall_UnevenBrick_Straight', x, 0, 38.7, Math.PI, 'none');
    }
    for (let x = 12; x <= 42; x += 2) {
      this.place('Wall_UnevenBrick_Straight', x, 0, 39.2, 0, 'wall');
      this.place('Wall_UnevenBrick_Straight', x, 0, 38.7, Math.PI, 'none');
    }
    // West & East perimeter wooden/stone village fences (with open country gaps so you can explore the hills!)
    for (let z = -38; z <= 36; z += 2) {
      if (z >= -2 && z <= 6) continue; // Open West country gate!
      this.place('Prop_WoodenFence_Extension1', -44, 0, z, Math.PI / 2, 'wall');
    }
    for (let z = -38; z <= 36; z += 2) {
      if (z >= 6 && z <= 14) continue; // Open East country gate!
      this.place('Prop_WoodenFence_Extension1', 44, 0, z, Math.PI / 2, 'wall');
    }

    // Warm medieval street lanterns illuminating main roads & plazas
    const lamps = [
      [-6, 0, 8, true],
      [6, 0, 8, true],
      [-6, 0, -6, true],
      [6, 0, -6, true],
      [-6, 0, 22, false],
      [6, 0, 22, false],
      [-6, 0, 34, true],
      [3.8, 0, 31.8, true], // Placed neatly beside the bottom of the South Gatehouse stairs!
      [-6, 3.0, -21, true],
      [6, 3.0, -21, true],
      [-6, 3.0, -34, false],
      [6, 3.0, -34, false],
      [-20, 0, 4, true],
      [28, 0, 8, true],
    ];
    for (const [lx, ly, lz, lit] of lamps) {
      this.buildLampPost(lx, ly, lz, lit);
    }

    // =========================================================================
    // 8. RICH INTERIOR FURNISHING FOR ALL 9 ENTERABLE BUILDINGS + UPPER PLAZA
    // =========================================================================
    this._furnishAllInteriors();

    // =========================================================================
    // 9. LUSH TREES INSIDE COURTYARDS & FORESTS AROUND THE CITY WALLS
    // =========================================================================
    // Accent courtyard trees inside the village
    const innerTrees = [
      [-14, 0, -14, 'oak', 0.95],
      [14, 0, -14, 'oak', 0.9],
      [-31, 0, 22, 'oak', 1.05],
      [30, 0, -12, 'pine', 0.95],
      [-17, 0, 34, 'pine', 1.0],
      [20, 0, 33, 'oak', 1.0],
      [-22, 3.0, -42, 'pine', 0.9],
      [22, 3.0, -42, 'pine', 0.95],
    ];
    for (const [tx, ty, tz, st, sc] of innerTrees) {
      this.buildTree(tx, ty, tz, st, sc);
    }

    // Lush forest ring & rolling meadow trees outside the walls
    for (let i = 0; i < 85; i++) {
      const angle = (i / 85) * Math.PI * 2 + (this.rng() - 0.5) * 0.14;
      const dist = 54 + this.rng() * 58;
      const tx = Math.cos(angle) * dist;
      const tz = Math.sin(angle) * dist;
      // Keep South approach road clear
      if (Math.abs(tx) < 10 && tz > 35) continue;
      // Compute matching terrain height
      const cityDistX = Math.max(0, Math.abs(tx) - 48);
      const cityDistZ = Math.max(0, Math.abs(tz - 2) - 52);
      const distOut = Math.hypot(cityDistX, cityDistZ);
      const roadFade = Math.min(1, distOut / 22);
      const hills =
        (Math.sin(tx * 0.032) * Math.cos(tz * 0.028) * 6.5 +
          Math.sin(tx * 0.075 + 1.2) * Math.sin(tz * 0.065) * 2.4 +
          Math.max(0, (distOut - 45) * 0.18)) *
        roadFade;
      const ty = -0.04 + Math.max(0, hills);
      const style = this.rng() > 0.45 ? 'pine' : 'oak';
      const scale = 0.85 + this.rng() * 0.7;
      this.buildTree(tx, ty, tz, style, scale);
    }

    // Update all world matrices once so BVH + Box3 spatial indexing is exact
    this.root.updateMatrixWorld(true);

    return {
      root: this.root,
      walkableMeshes: this.walkableMeshes,
      wallMeshes: this.wallMeshes,
      solidBoxes: this.solidBoxes,
      buildingsMeta: this.buildingsMeta,
      landmarks: this.landmarks,
      animatedObjects: this.animatedObjects,
      spawnPoint: new THREE.Vector3(0, 0.02, 10),
      worldBounds: {
        minX: -120,
        maxX: 120,
        minZ: -120,
        maxZ: 120,
      },
    };
  }

  /**
   * Populates all 9 enterable buildings + Upper Citadel overlook with Blender-crafted medieval furniture
   * and solid AABB + mesh collision so Pippa never clips through pews, tables, beds, bars, or benches.
   */
  _furnishAllInteriors() {
    // 1. 황금 참나무 선술집 (Golden Oak Tavern: x=16..24, z=-6..+4, Door West x=16 z=-1, Stairs East x=23)
    this.placePropSolid('Prop_TavernBar', 19.6, 0.04, -4.5, Math.PI);
    this.placePropSolid('Prop_TavernTable', 19.3, 0.04, 1.5, 0);
    this.placePropSolid('Prop_Bookshelf', 17.5, 0.04, 3.35, 0);
    this.placePropSolid('Prop_BarrelCluster', 22.3, 0.04, 2.75, 0.4);
    // 2nd Floor (y=3.0)
    this.placePropSolid('Prop_MedievalBed', 18.2, 3.04, -4.2, Math.PI);
    this.placePropSolid('Prop_TavernTable', 19.4, 3.04, 1.9, 0);
    this.placePropSolid('Prop_Bookshelf', 21.2, 3.04, -5.3, Math.PI);

    // 2. 강철 대장간 (Blacksmith Forge: x=-26..-20, z=-11..-5, Door South z=-5)
    this.placePropSolid('Prop_BlacksmithForge', -23.0, 0.04, -9.2, Math.PI);
    this.placePropSolid('Prop_BarrelCluster', -24.8, 0.04, -6.4, 0.6);
    const forgeGlow = new THREE.PointLight(0xff6b24, 18, 12, 1.7);
    forgeGlow.position.set(-23.0, 1.45, -8.5);
    this.root.add(forgeGlow);

    // 3. 오븐 빵집 (Village Bakery: x=19..25, z=16..24, Door North z=16)
    this.placePropSolid('Prop_BakerySet', 22.0, 0.04, 21.2, 0);
    this.placePropSolid('Prop_BarrelCluster', 20.2, 0.04, 22.4, -0.3);
    this.placePropSolid('Prop_Bookshelf', 19.7, 0.04, 18.4, -Math.PI / 2, 0.85);
    const ovenGlow = new THREE.PointLight(0xff7e2e, 14, 10, 1.8);
    ovenGlow.position.set(22.0, 1.35, 21.6);
    this.root.add(ovenGlow);

    // 4. 세인트 올든 예배당 (St. Alden Chapel: x=15..21, y=3.0, z=-37..-27, Door West x=15 z=-32)
    this.placePropSolid('Prop_ChapelAltar', 18.0, 3.04, -35.4, Math.PI);
    this.placePropSolid('Prop_ChapelPew', 18.4, 3.04, -32.6, Math.PI);
    this.placePropSolid('Prop_ChapelPew', 18.4, 3.04, -30.5, Math.PI);
    this.placePropSolid('Prop_ChapelPew', 18.4, 3.04, -28.6, Math.PI);
    const altarLight = new THREE.PointLight(0xffd27d, 16, 12, 1.8);
    altarLight.position.set(18.0, 4.9, -35.0);
    this.root.add(altarLight);

    // 5. 왕립 길드 회관 (Royal Guild Hall: x=-23..-15, y=3.0, z=-38..-26, Door East x=-15 z=-32)
    this.placePropSolid('Prop_TavernTable', -19.2, 3.04, -34.6, 0);
    this.placePropSolid('Prop_TavernTable', -19.2, 3.04, -29.4, 0);
    this.placePropSolid('Prop_Bookshelf', -22.2, 3.04, -35.2, -Math.PI / 2);
    this.placePropSolid('Prop_Bookshelf', -22.2, 3.04, -32.0, -Math.PI / 2);
    this.placePropSolid('Prop_Bookshelf', -22.2, 3.04, -28.8, -Math.PI / 2);
    this.placePropSolid('Prop_BarrelCluster', -16.8, 3.04, -36.5, 0.2);

    // 6. 연금술사의 탑 (Alchemist Tower: x=33..37, z=-4..0, Door West x=33 z=-2)
    this.placePropSolid('Prop_Bookshelf', 36.2, 0.04, -2.0, Math.PI / 2);
    this.placePropSolid('Prop_BarrelCluster', 35.6, 0.04, -0.8, 0.9, 0.72);
    const arcaneLight = new THREE.PointLight(0x38e4ff, 12, 9, 1.8);
    arcaneLight.position.set(35.3, 2.2, -2.0);
    this.root.add(arcaneLight);

    // 7. 성채 대종탑 (Grand Bell Tower: x=-2..+2, y=3.0, z=-41..-37, Door South z=-37)
    this.placePropSolid('Prop_Bookshelf', 0.0, 3.04, -40.2, Math.PI);
    this.placePropSolid('Prop_BarrelCluster', -1.1, 3.04, -38.8, 0.3, 0.72);

    // 8. 직조공 공방 (Weaver Workshop: x=-27..-21, z=21..29, Door North z=21)
    this.placePropSolid('Prop_MedievalBed', -25.4, 0.04, 26.8, Math.PI);
    this.placePropSolid('Prop_TavernTable', -22.8, 0.04, 24.4, Math.PI / 2, 0.85);
    this.placePropSolid('Prop_Bookshelf', -22.6, 0.04, 28.2, 0);

    // 9. 남문 경비대 초소 (Guard Post: x=-15..-11, z=22..28, Door East x=-11 z=25)
    this.placePropSolid('Prop_MedievalBed', -13.7, 0.04, 26.4, Math.PI, 0.88);
    this.placePropSolid('Prop_BarrelCluster', -13.6, 0.04, 23.2, -0.4, 0.8);

    // Upper Citadel Terrace scenic benches overlooking the Market Square!
    this.placePropSolid('Prop_BenchPlanter', -11.0, 3.0, -21.2, Math.PI);
    this.placePropSolid('Prop_BenchPlanter', 11.0, 3.0, -21.2, Math.PI);
  }
}
