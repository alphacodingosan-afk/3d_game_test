import { defineConfig } from 'vite';
import fs from 'node:fs';
import path from 'node:path';

/**
 * Copies runtime GLB/GLTF/animation folders into dist/ during production builds
 * so GitHub Pages and static hosts serve the full 3D game cleanly.
 */
function copyGameAssetsPlugin() {
  return {
    name: 'copy-game-assets',
    closeBundle() {
      const rootDir = process.cwd();
      const distDir = path.resolve(rootDir, 'dist');
      for (const folder of ['asset', 'animations']) {
        const src = path.resolve(rootDir, folder);
        const dest = path.resolve(distDir, folder);
        if (fs.existsSync(src)) {
          fs.cpSync(src, dest, {
            recursive: true,
            filter: (p) => !p.endsWith('map.glb') && !p.includes(`${path.sep}models${path.sep}`),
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
