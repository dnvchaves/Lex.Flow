import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'fs';
import path from 'path';
import {defineConfig, type Plugin} from 'vite';

function excludeInternalArtifactsFromPublicBuild(): Plugin {
  return {
    name: 'exclude-internal-aistudio-assets',
    apply: 'build',
    closeBundle() {
      const aistudioOutDir = path.resolve('dist', 'assets', 'aistudio');
      if (fs.existsSync(aistudioOutDir)) {
        fs.rmSync(aistudioOutDir, { recursive: true, force: true });
      }
    },
  };
}

export default defineConfig(() => {
  return {
    plugins: [react(), tailwindcss(), excludeInternalArtifactsFromPublicBuild()],
    resolve: {
      alias: {
        '@': path.resolve('.'),
      },
    },
    server: {
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
