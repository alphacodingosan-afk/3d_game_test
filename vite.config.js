import { defineConfig } from 'vite';
import fs from 'node:fs';
import path from 'node:path';

/**
 * Reads ASSET_NAMES from src/medievalCity.js so production builds only ship
 * the exact MedievalVillage modules used by the city (plus all WebP textures).
 */
function getUsedVillageAssets(rootDir) {
  const srcPath = path.resolve(rootDir, 'src', 'medievalCity.js');
  if (!fs.existsSync(srcPath)) return null;
  const src = fs.readFileSync(srcPath, 'utf-8');
  const m = src.match(/const ASSET_NAMES = \[([\s\S]*?)\];/);
  if (!m) return null;
  const names = new Set();
  for (const hit of m[1].matchAll(/'([^']+)'/g)) {
    names.add(hit[1]);
  }
  return names;
}

/**
 * Copies runtime GLB/GLTF/animation folders into dist/ during production builds
 * so GitHub Pages and static hosts serve a lean, fast-loading 3D game.
 */
function copyGameAssetsPlugin() {
  return {
    name: 'copy-game-assets',
    closeBundle() {
      const rootDir = process.cwd();
      const distDir = path.resolve(rootDir, 'dist');
      const usedVillage = getUsedVillageAssets(rootDir);
      const villageMarker = `${path.sep}MedievalVillage${path.sep}`;

      for (const folder of ['asset', 'animations']) {
        const src = path.resolve(rootDir, folder);
        const dest = path.resolve(distDir, folder);
        if (fs.existsSync(src)) {
          fs.cpSync(src, dest, {
            recursive: true,
            filter: (p) => {
              if (p.endsWith('map.glb') || p.includes(`${path.sep}models${path.sep}`)) {
                return false;
              }
              // Filter unused MedievalVillage .gltf/.bin modules out of dist/
              if (usedVillage && p.includes(villageMarker)) {
                const ext = path.extname(p).toLowerCase();
                if (ext === '.gltf' || ext === '.bin') {
                  const base = path.basename(p, ext);
                  return usedVillage.has(base);
                }
              }
              return true;
            },
          });
        }
      }
    },
  };
}

export default defineConfig({
  base: './',
  server: {
    port: 5173,
    open: false,
  },
  assetsInclude: ['**/*.glb', '**/*.gltf'],
  plugins: [copyGameAssetsPlugin()],
});
