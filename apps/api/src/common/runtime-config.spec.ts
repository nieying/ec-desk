import {ForbiddenException} from '@nestjs/common';
import {afterEach, describe, expect, it} from 'vitest';
import {
  assertDemoFeaturesEnabled,
  assertRuntimeConfig,
  isDemoFeaturesEnabled,
  isProductionEnv,
  resolveCorsOrigin,
  resolveListenHost,
} from './runtime-config';

const ORIGINAL = {...process.env};

afterEach(() => {
  process.env = {...ORIGINAL};
});

describe('runtime-config', () => {
  it('生产缺省关闭演示能力，开发开启', () => {
    process.env.NODE_ENV = 'production';
    delete process.env.EC_DEMO_FEATURES;
    expect(isProductionEnv()).toBe(true);
    expect(isDemoFeaturesEnabled()).toBe(false);

    process.env.NODE_ENV = 'development';
    expect(isDemoFeaturesEnabled()).toBe(true);
  });

  it('EC_DEMO_FEATURES 可强制开关', () => {
    process.env.NODE_ENV = 'production';
    process.env.EC_DEMO_FEATURES = 'true';
    expect(isDemoFeaturesEnabled()).toBe(true);
    process.env.EC_DEMO_FEATURES = '0';
    expect(isDemoFeaturesEnabled()).toBe(false);
  });

  it('assertDemoFeaturesEnabled 在关闭时抛 Forbidden', () => {
    process.env.NODE_ENV = 'production';
    delete process.env.EC_DEMO_FEATURES;
    expect(() => assertDemoFeaturesEnabled('重置库')).toThrow(ForbiddenException);
  });

  it('生产启动校验拒绝弱 JWT 与缺 CORS', () => {
    process.env.NODE_ENV = 'production';
    process.env.DATABASE_URL = 'postgresql://localhost/db';
    process.env.JWT_SECRET = 'ec-desk-dev-jwt-secret-change-in-production-2026';
    delete process.env.CORS_ORIGINS;
    expect(() => assertRuntimeConfig()).toThrow(/JWT_SECRET/);

    process.env.JWT_SECRET = 'a'.repeat(40);
    expect(() => assertRuntimeConfig()).toThrow(/CORS_ORIGINS/);

    process.env.CORS_ORIGINS = 'https://app.example.com';
    expect(() => assertRuntimeConfig()).not.toThrow();
  });

  it('监听地址与 CORS 解析', () => {
    process.env.NODE_ENV = 'development';
    delete process.env.HOST;
    expect(resolveListenHost()).toBe('127.0.0.1');
    process.env.NODE_ENV = 'production';
    expect(resolveListenHost()).toBe('0.0.0.0');
    process.env.CORS_ORIGINS = 'https://a.com, https://b.com';
    expect(resolveCorsOrigin()).toEqual(['https://a.com', 'https://b.com']);
  });
});
