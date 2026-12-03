import {defineConfig} from 'vitest/config';
import fs from 'node:fs';
import path from 'node:path';

const envPath = path.resolve(__dirname, '.env');
if (fs.existsSync(envPath)) {
  const lines = fs.readFileSync(envPath, 'utf8').split('\n');
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eq = trimmed.indexOf('=');
    if (eq === -1) continue;
    const key = trimmed.slice(0, eq).trim();
    const val = trimmed.slice(eq + 1).trim().replace(/^"|"$/g, '');
    if (!process.env[key]) process.env[key] = val;
  }
}

// 强制测试使用独立的 PostgreSQL 测试库与 Redis DB 1，严禁污染开发库数据
function deriveTestDatabaseUrl(rawUrl?: string): string {
  if (process.env.TEST_DATABASE_URL) return process.env.TEST_DATABASE_URL;
  if (!rawUrl) return 'postgresql://simple@127.0.0.1:5432/ec_desk_test?schema=public';
  try {
    const u = new URL(rawUrl);
    const dbName = u.pathname.replace(/^\//, '');
    if (dbName && !dbName.endsWith('_test')) {
      u.pathname = `/${dbName}_test`;
    }
    return u.toString();
  } catch {
    return rawUrl.replace(/\/ec_desk(\?|$)/, '/ec_desk_test$1');
  }
}

function deriveTestRedisUrl(rawUrl?: string): string {
  if (process.env.TEST_REDIS_URL) return process.env.TEST_REDIS_URL;
  const base = rawUrl || 'redis://127.0.0.1:6379';
  return base.replace(/\/\d+$/, '') + '/1';
}

process.env.DATABASE_URL = deriveTestDatabaseUrl(process.env.DATABASE_URL);
process.env.REDIS_URL = deriveTestRedisUrl(process.env.REDIS_URL);

export default defineConfig({
  test: {
    include: ['src/**/*.spec.ts'],
    testTimeout: 20000,
  },
});
