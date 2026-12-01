import { createHash } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { defineConfig, loadEnv, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { resolveAppMode } from './src/config/app-mode';
import { releaseMetadata } from './config/release-metadata';

// The worker names its cache after the built shell, so a release replaces the previous one.
function serviceWorkerVersion(): Plugin {
  let output = '';
  return {
    name: 'classsync-service-worker-version',
    apply: 'build',
    configResolved(config) {
      output = resolve(config.root, config.build.outDir);
    },
    writeBundle() {
      const worker = join(output, 'sw.js');
      if (!existsSync(worker)) return;
      const hash = createHash('sha256');
      for (const name of ['index.html', 'offline.html', 'offline.css', 'manifest.webmanifest'])
        hash.update(readFileSync(join(output, name)));
      const source = readFileSync(worker, 'utf8');
      writeFileSync(worker, source.replace('__BUILD__', hash.digest('hex').slice(0, 12)));
    },
  };
}

export default defineConfig(({ command, mode }) => {
  const values = { ...loadEnv(mode, process.cwd(), ''), ...process.env };
  const appMode = resolveAppMode({
    command,
    nodeEnv: values.NODE_ENV ?? values.VITE_USER_NODE_ENV,
    mode: values.VITE_CLASSSYNC_MODE,
    rolePreview: values.VITE_ENABLE_ROLE_PREVIEW,
    presentationSample: values.VITE_ENABLE_PRESENTATION_SAMPLE,
    presentationTarget: values.CLASSSYNC_BUILD_TARGET === 'presentation',
  });
  if (command === 'build' && values.CLASSSYNC_BUILD_TARGET === 'connected') {
    if (appMode !== 'institutional' || values.VITE_API_BASE_URL !== '/api/v1') {
      throw new Error('Connected builds require institutional mode and same-origin /api/v1.');
    }
    const required = [
      'VITE_FIREBASE_API_KEY',
      'VITE_FIREBASE_AUTH_DOMAIN',
      'VITE_FIREBASE_PROJECT_ID',
      'VITE_FIREBASE_APP_ID',
    ];
    const missing = required.filter((key) => !values[key]?.trim());
    if (missing.length) throw new Error('Missing connected configuration: ' + missing.join(', '));
    if (
      values.VITE_FIREBASE_PROJECT_ID.startsWith('demo-') ||
      !/^[a-z0-9][a-z0-9.-]*\.[a-z]+$/i.test(values.VITE_FIREBASE_AUTH_DOMAIN) ||
      values.VITE_FIREBASE_AUTH_DOMAIN.toLowerCase().endsWith('.localhost')
    ) {
      throw new Error('Connected builds require a hosted Firebase registration.');
    }
  }
  return {
    define: {
      __CLASSSYNC_APP_MODE__: JSON.stringify(appMode),
      __CLASSSYNC_DEV_SERVER__: JSON.stringify(command === 'serve'),
      // A plain dev launch can display the SaaS entrance without using inherited Auth settings.
      __CLASSSYNC_AUTH_CONFIG_ENABLED__: JSON.stringify(
        command === 'build' || values.VITE_CLASSSYNC_MODE === 'institutional',
      ),
    },
    plugins: [
      react(),
      serviceWorkerVersion(),
      {
        name: 'classsync-local-startup-guidance',
        configureServer(server) {
          if (appMode === 'institutional' && values.VITE_CLASSSYNC_MODE !== 'institutional') {
            server.config.logger.warn(
              '[ClassSync] Frontend-only session. For local authentication and APIs, run npm run dev:connected from this worktree.',
            );
          }
        },
      },
      {
        name: 'classsync-release-metadata',
        apply: 'build',
        generateBundle() {
          this.emitFile({
            type: 'asset',
            fileName: 'release.json',
            source: JSON.stringify(releaseMetadata(appMode), null, 2) + '\n',
          });
        },
      },
    ],
    server: {
      host: '127.0.0.1',
      port: 5173,
      strictPort: true,
      proxy: {
        '/api': {
          target: process.env.CLASSSYNC_GATEWAY_URL ?? 'http://127.0.0.1:8000',
          changeOrigin: true,
        },
      },
    },
    build: {
      // The content policy allows fonts from this origin only, so none may become a data: URI.
      assetsInlineLimit: (file) => (file.endsWith('.woff2') ? false : undefined),
      rollupOptions: {
        output: {
          manualChunks(id) {
            const moduleId = id.replaceAll(String.fromCharCode(92), '/');
            if (
              moduleId.includes('/node_modules/firebase/') ||
              moduleId.includes('/node_modules/@firebase/')
            ) return 'firebase-vendor';
            if (
              moduleId.includes('/node_modules/react/') ||
              moduleId.includes('/node_modules/react-dom/') ||
              moduleId.includes('/node_modules/react-router/') ||
              moduleId.includes('/node_modules/react-router-dom/') ||
              moduleId.includes('/node_modules/@remix-run/')
            ) return 'react-vendor';
            if (
              moduleId.includes('/node_modules/lucide-react/') ||
              moduleId.includes('/node_modules/@tanstack/react-query/')
            ) return 'ui-vendor';
            if (
              moduleId.includes('/node_modules/motion/') ||
              moduleId.includes('/node_modules/framer-motion/') ||
              moduleId.includes('/node_modules/motion-dom/') ||
              moduleId.includes('/node_modules/motion-utils/')
            ) return 'motion-vendor';
          },
        },
      },
    },
  };
});
