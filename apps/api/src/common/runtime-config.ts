import {ForbiddenException} from '@nestjs/common';

/** 是否生产环境（NODE_ENV=production） */
export function isProductionEnv(): boolean {
  return process.env.NODE_ENV === 'production';
}

/**
 * 演示/破坏性能力开关：自动灌种、重置库、模拟报价、模拟投行回执等。
 * - EC_DEMO_FEATURES=1/true → 强制开启
 * - EC_DEMO_FEATURES=0/false → 强制关闭
 * - 缺省：生产关闭，开发/测试开启
 */
export function isDemoFeaturesEnabled(): boolean {
  const raw = (process.env.EC_DEMO_FEATURES || '').trim().toLowerCase();
  if (raw === '1' || raw === 'true' || raw === 'on' || raw === 'yes') return true;
  if (raw === '0' || raw === 'false' || raw === 'off' || raw === 'no') return false;
  return !isProductionEnv();
}

/** 写接口守卫：生产未开演示开关时拒绝 */
export function assertDemoFeaturesEnabled(action = '该演示操作'): void {
  if (isDemoFeaturesEnabled()) return;
  throw new ForbiddenException(`${action}仅在演示/开发环境可用（需 EC_DEMO_FEATURES=true）`);
}

/**
 * 启动时校验生产密钥与必需配置。
 * 开发环境允许缺省 JWT（仅本地），生产必须显式强密钥。
 */
export function assertRuntimeConfig(): void {
  if (!process.env.DATABASE_URL?.trim()) {
    throw new Error('DATABASE_URL is required');
  }

  if (!isProductionEnv()) return;

  const jwt = process.env.JWT_SECRET?.trim() || '';
  if (!jwt || jwt.length < 32 || /dev-jwt|change-in-production|easyconnect/i.test(jwt)) {
    throw new Error(
      'JWT_SECRET must be set in production to a strong value (≥32 chars, not the dev default)',
    );
  }

  const cors = process.env.CORS_ORIGINS?.trim();
  if (!cors) {
    throw new Error('CORS_ORIGINS is required in production (comma-separated allowlist)');
  }
}

export function resolveListenHost(): string {
  if (process.env.HOST?.trim()) return process.env.HOST.trim();
  return isProductionEnv() ? '0.0.0.0' : '127.0.0.1';
}

export function resolveCorsOrigin(): boolean | string[] {
  const raw = process.env.CORS_ORIGINS?.trim();
  if (raw) {
    return raw
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
  }
  // 开发缺省放行任意 Origin（含 credentials）
  return true;
}
