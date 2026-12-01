import {Body, Controller, Get, Inject, Post, Req, Res} from '@nestjs/common';
import type {AuthUser} from '@ec-desk/shared';
import {CurrentUser, Public} from '../../common/auth.decorators';
import {AuthService, REFRESH_COOKIE_NAME} from './auth.service';

interface HttpReq {
  headers: Record<string, string | string[] | undefined>;
  ip?: string;
  user?: AuthUser;
}

interface HttpRes {
  setHeader(name: string, value: string): void;
}

function readCookie(header: string | undefined, name: string): string | undefined {
  if (!header) return undefined;
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const k = part.slice(0, idx).trim();
    if (k === name) return decodeURIComponent(part.slice(idx + 1).trim());
  }
  return undefined;
}

function setRefreshCookie(res: HttpRes, token: string) {
  const isProd = process.env.NODE_ENV === 'production';
  const maxAge = 7 * 24 * 3600;
  const parts = [
    `${REFRESH_COOKIE_NAME}=${encodeURIComponent(token)}`,
    'HttpOnly',
    'SameSite=Lax',
    'Path=/api/auth',
    `Max-Age=${maxAge}`,
  ];
  if (isProd) parts.push('Secure');
  res.setHeader('Set-Cookie', parts.join('; '));
}

function clearRefreshCookie(res: HttpRes) {
  res.setHeader(
    'Set-Cookie',
    `${REFRESH_COOKIE_NAME}=; HttpOnly; SameSite=Lax; Path=/api/auth; Max-Age=0`,
  );
}

@Controller('auth')
export class AuthController {
  constructor(@Inject(AuthService) private readonly auth: AuthService) {}

  @Public()
  @Post('login')
  async login(
    @Body() body: {email: string; password?: string; totpCode?: string; challengeToken?: string},
    @Req() req: HttpReq,
    @Res({passthrough: true}) res: HttpRes,
  ) {
    const ua = req.headers['user-agent'];
    const {response, refreshToken} = await this.auth.login(body, {
      userAgent: Array.isArray(ua) ? ua[0] : ua,
      ip: req.ip,
    });
    if (refreshToken) setRefreshCookie(res, refreshToken);
    return response;
  }

  @Public()
  @Post('refresh')
  async refresh(@Req() req: HttpReq, @Res({passthrough: true}) res: HttpRes) {
    const cookieHeader = req.headers.cookie;
    const token = readCookie(Array.isArray(cookieHeader) ? cookieHeader[0] : cookieHeader, REFRESH_COOKIE_NAME);
    const ua = req.headers['user-agent'];
    const result = await this.auth.refresh(token, {
      userAgent: Array.isArray(ua) ? ua[0] : ua,
      ip: req.ip,
    });
    setRefreshCookie(res, result.refreshToken);
    return {accessToken: result.accessToken, user: result.user};
  }

  @Public()
  @Post('logout')
  async logout(@Req() req: HttpReq, @Res({passthrough: true}) res: HttpRes) {
    const cookieHeader = req.headers.cookie;
    const token = readCookie(Array.isArray(cookieHeader) ? cookieHeader[0] : cookieHeader, REFRESH_COOKIE_NAME);
    await this.auth.logout(token, req.user, req.ip);
    clearRefreshCookie(res);
    return {ok: true};
  }

  @Get('me')
  me(@CurrentUser() user: AuthUser) {
    return user;
  }

  @Post('change-password')
  changePassword(
    @CurrentUser() user: AuthUser,
    @Body() body: {oldPassword: string; newPassword: string},
    @Req() req: HttpReq,
  ) {
    return this.auth.changePassword(user, body.oldPassword, body.newPassword, req.ip);
  }

  @Post('2fa/setup')
  setupTotp(@CurrentUser() user: AuthUser) {
    return this.auth.setupTotp(user);
  }

  @Post('2fa/enable')
  enableTotp(
    @CurrentUser() user: AuthUser,
    @Body() body: {code: string},
    @Req() req: HttpReq,
  ) {
    return this.auth.enableTotp(user, body.code, req.ip);
  }

  @Post('2fa/disable')
  disableTotp(
    @CurrentUser() user: AuthUser,
    @Body() body: {password: string; code: string},
    @Req() req: HttpReq,
  ) {
    return this.auth.disableTotp(user, body.password, body.code, req.ip);
  }
}
