#!/usr/bin/env node
/**
 * CI bundle budget：主入口 gzip 体积不得超过阈值（KB）。
 * 用法：先 vite build，再 node scripts/check-bundle-budget.mjs
 */
import {readdirSync, readFileSync, statSync} from 'node:fs';
import {join} from 'node:path';
import {gzipSync} from 'node:zlib';

const DIST = join(process.cwd(), 'dist/assets');
const BUDGETS = {
  /** 首包 index-*.js gzip 上限 */
  entryJsGzipKb: 40,
  /** vendor-element gzip 上限（Element Plus 本身较大） */
  vendorElementGzipKb: 320,
};

function gzipKb(filePath) {
  const buf = readFileSync(filePath);
  return gzipSync(buf).length / 1024;
}

const files = readdirSync(DIST).filter((f) => f.endsWith('.js'));
const entry = files.find((f) => f.startsWith('index-'));
const element = files.find((f) => f.startsWith('vendor-element-'));

if (!entry) {
  console.error('找不到 dist/assets/index-*.js，请先执行 vite build');
  process.exit(1);
}

const entrySize = gzipKb(join(DIST, entry));
const elementSize = element ? gzipKb(join(DIST, element)) : 0;

console.log(`entry ${entry}: ${entrySize.toFixed(1)} KB gzip (budget ${BUDGETS.entryJsGzipKb})`);
if (element) {
  console.log(`vendor-element: ${elementSize.toFixed(1)} KB gzip (budget ${BUDGETS.vendorElementGzipKb})`);
}

let failed = false;
if (entrySize > BUDGETS.entryJsGzipKb) {
  console.error(`FAIL: entry gzip ${entrySize.toFixed(1)} KB > ${BUDGETS.entryJsGzipKb} KB`);
  failed = true;
}
if (element && elementSize > BUDGETS.vendorElementGzipKb) {
  console.error(`FAIL: vendor-element gzip ${elementSize.toFixed(1)} KB > ${BUDGETS.vendorElementGzipKb} KB`);
  failed = true;
}

if (failed) process.exit(1);
console.log('bundle budget OK');
