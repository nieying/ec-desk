import {describe, expect, it} from 'vitest';
import {
  buildOtpAuthUri,
  generateTotpCode,
  generateTotpSecret,
  hashPassword,
  signJwt,
  validatePasswordStrength,
  verifyJwt,
  verifyPassword,
  verifyTotpCode,
} from './crypto.util';

describe('安全加密、JWT 与 TOTP 2FA 工具', () => {
  it('scrypt 密码加盐哈希校验正确且防碰撞', () => {
    const h1 = hashPassword('EasyConnect#2026');
    const h2 = hashPassword('EasyConnect#2026');
    expect(h1).not.toBe(h2);
    expect(verifyPassword('EasyConnect#2026', h1)).toBe(true);
    expect(verifyPassword('WrongPassword1', h1)).toBe(false);
    expect(verifyPassword('EasyConnect#2026', 'invalid-format')).toBe(false);
  });

  it('密码强度校验拦截弱密码', () => {
    expect(validatePasswordStrength('1234567')).toBeTruthy();
    expect(validatePasswordStrength('abcdefgh')).toBeTruthy();
    expect(validatePasswordStrength('12345678')).toBeTruthy();
    expect(validatePasswordStrength('Secure2026!')).toBeNull();
  });

  it('HS256 JWT 签发、验签、篡改拦截与过期检查', () => {
    const secret = 'test-jwt-secret-key';
    const token = signJwt(
      {sub: 'u1', sid: 's1', typ: 'access', orgId: 'org-desk', side: 'desk', roleCode: 'desk_admin'},
      secret,
      60,
      1000,
    );
    const claims = verifyJwt(token, secret, 1030);
    expect(claims?.sub).toBe('u1');
    expect(claims?.roleCode).toBe('desk_admin');

    // 过期拒绝
    expect(verifyJwt(token, secret, 1061)).toBeNull();
    // 秘钥不匹配拒绝
    expect(verifyJwt(token, 'wrong-secret', 1030)).toBeNull();
    // 负载被篡改拒绝
    const parts = token.split('.');
    const tampered = `${parts[0]}.${Buffer.from('{"sub":"u2","typ":"access","exp":9999}').toString('base64url')}.${parts[2]}`;
    expect(verifyJwt(tampered, secret, 1030)).toBeNull();
  });

  it('RFC 6238 TOTP 生成、±30s 漂移容错与错码拦截', () => {
    const secret = generateTotpSecret();
    expect(secret.length).toBeGreaterThanOrEqual(32);
    const now = 1_764_580_000_000;
    const code = generateTotpCode(secret, now);
    expect(code).toMatch(/^\d{6}$/);

    // 当前窗口及 ±1 窗口通过
    expect(verifyTotpCode(secret, code, now)).toBe(true);
    expect(verifyTotpCode(secret, code, now + 30_000)).toBe(true);
    expect(verifyTotpCode(secret, code, now - 30_000)).toBe(true);
    // 超过漂移窗口拒绝
    expect(verifyTotpCode(secret, code, now + 95_000)).toBe(false);
    // 错码或非法格式拒绝
    expect(verifyTotpCode(secret, '000000', now)).toBe(false);
    expect(verifyTotpCode(secret, 'abcdef', now)).toBe(false);

    const uri = buildOtpAuthUri('admin@easyconnect.io', secret);
    expect(uri).toContain(`secret=${secret}`);
    expect(uri).toContain(`issuer=${encodeURIComponent('S&P')}`);
  });
});
