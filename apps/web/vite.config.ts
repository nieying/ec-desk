import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath, URL} from 'node:url';
import {defineConfig, type Plugin} from 'vite';
import vue from '@vitejs/plugin-vue';

const rootDir = path.dirname(fileURLToPath(import.meta.url));
const docsRoot = path.resolve(rootDir, '../../docs');

/** 仅开发态把仓库 docs/ 挂到 /docs，供登录页调试入口打开 */
function serveDocsInDev(): Plugin {
  const mime: Record<string, string> = {
    '.html': 'text/html; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
    '.js': 'text/javascript; charset=utf-8',
    '.svg': 'image/svg+xml',
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.webp': 'image/webp',
    '.json': 'application/json',
  };

  return {
    name: 'ec-desk-serve-docs',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        if (!req.url?.startsWith('/docs')) return next();

        let urlPath = decodeURIComponent(req.url.split('?')[0] || '');
        if (urlPath === '/docs' || urlPath === '/docs/') urlPath = '/docs/index.html';

        const rel = urlPath.replace(/^\/docs\/?/, '');
        const filePath = path.resolve(docsRoot, rel);
        if (!filePath.startsWith(docsRoot) || !fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
          res.statusCode = 404;
          res.end('docs not found');
          return;
        }

        const ext = path.extname(filePath).toLowerCase();
        res.setHeader('Content-Type', mime[ext] || 'application/octet-stream');
        fs.createReadStream(filePath).pipe(res);
      });
    },
  };
}

export default defineConfig({
  plugins: [vue(), serveDocsInDev()],
  resolve: {
    alias: {'@': fileURLToPath(new URL('./src', import.meta.url))},
  },
  server: {
    port: 5173,
    host: '0.0.0.0',
    fs: {
      allow: [rootDir, docsRoot, path.resolve(rootDir, '../..')],
    },
    proxy: {
      '/api': {
        target: process.env.EC_API_PROXY_TARGET || 'http://127.0.0.1:3001',
        changeOrigin: true,
      },
    },
  },
  build: {
    rollupOptions: {
      output: {
        /**
         * 首包拆分策略：
         * - vendor-vue：Vue 运行时 + Router + Pinia
         * - vendor-element：Element Plus（体积最大）
         * - shared：跨边领域类型与纯函数
         * 业务视图已由 router 动态 import 按边拆 chunk
         */
        manualChunks(id) {
          if (id.includes('node_modules')) {
            if (id.includes('element-plus') || id.includes('@element-plus')) {
              return 'vendor-element';
            }
            if (
              id.includes('/vue/') ||
              id.includes('/vue-router/') ||
              id.includes('/pinia/') ||
              id.includes('@vue/')
            ) {
              return 'vendor-vue';
            }
            return 'vendor';
          }
          if (id.includes('packages/shared') || id.includes('@ec-desk/shared')) {
            return 'shared';
          }
          if (id.includes('/views/buyer/')) return 'side-buyer';
          if (id.includes('/views/desk/')) return 'side-desk';
          if (id.includes('/views/issuer/')) return 'side-issuer';
          if (id.includes('/views/admin/') || id.includes('/views/auth/')) return 'side-common';
        },
      },
    },
    chunkSizeWarningLimit: 900,
  },
});
