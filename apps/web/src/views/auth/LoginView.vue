<template>
  <div class="login-shell">
    <!-- 左侧：科技 AI 感深空动态画布 -->
    <div class="login-brand" ref="brandRef" @mousemove="handlePointerMove" @mouseleave="handlePointerLeave">
      <canvas ref="canvasRef" class="neural-canvas" aria-hidden="true" />
      <div class="aurora aurora-a" aria-hidden="true" />
      <div class="aurora aurora-b" aria-hidden="true" />
      <div class="tech-grid" aria-hidden="true" />

      <div class="brand-content">
        <div class="login-brand-top">
          <BrandLogo :size="40" />
          <div>
            <strong>S<span class="brand-amp">&amp;</span>P Worker</strong>
            <span class="brand-sub">结构化票据工作台 · Structured Products Desk</span>
          </div>
        </div>

        <div class="login-hero">
          <div class="ai-kicker">
            <span class="ai-pulse" />
            <span class="mono">AI-ASSISTED STRUCTURED PRODUCTS ENGINE</span>
          </div>

          <h1>
            智能三边结构化票据<br />
            <span class="hero-gradient">机构分销工作台</span>
          </h1>

          <p>
            面向买方机构（EAM / 私行 / 券商 / 家办）、分销交易台与出票发行商的下一代机构工作台。
            多行比价、对客报价出图、风控审批与存续追踪全链路实时协同。
          </p>

          <!-- 科技感实时结构化收益曲线视觉卡片 -->
          <div class="payoff-preview" aria-hidden="true">
            <div class="payoff-head">
              <span class="mono payoff-tag">LIVE PRICING · FCN / AQ / ELN</span>
              <span class="payoff-live"><i /> 实时隔离引擎</span>
            </div>
            <svg class="payoff-svg" viewBox="0 0 360 72" fill="none">
              <defs>
                <linearGradient id="pf-area" x1="0" y1="0" x2="0" y2="72" gradientUnits="userSpaceOnUse">
                  <stop offset="0%" stop-color="#2DD4BF" stop-opacity="0.32" />
                  <stop offset="100%" stop-color="#2DD4BF" stop-opacity="0" />
                </linearGradient>
                <linearGradient id="pf-line" x1="0" y1="0" x2="360" y2="0" gradientUnits="userSpaceOnUse">
                  <stop offset="0%" stop-color="#38BDF8" />
                  <stop offset="55%" stop-color="#2DD4BF" />
                  <stop offset="100%" stop-color="#F5B041" />
                </linearGradient>
              </defs>
              <line x1="0" y1="22" x2="360" y2="22" stroke="rgba(94,234,212,0.18)" stroke-dasharray="4 4" />
              <line x1="0" y1="54" x2="360" y2="54" stroke="rgba(148,163,184,0.14)" stroke-dasharray="2 4" />
              <path
                d="M0 58 C 40 56, 62 46, 98 44 C 134 42, 154 28, 196 29 C 232 30, 260 18, 298 15 C 324 13, 342 18, 360 11 L 360 72 L 0 72 Z"
                fill="url(#pf-area)"
              />
              <path
                class="payoff-path"
                d="M0 58 C 40 56, 62 46, 98 44 C 134 42, 154 28, 196 29 C 232 30, 260 18, 298 15 C 324 13, 342 18, 360 11"
                stroke="url(#pf-line)"
                stroke-width="2.2"
                stroke-linecap="round"
              />
              <circle cx="196" cy="29" r="3.2" fill="#2DD4BF" />
              <circle cx="298" cy="15" r="4" fill="#F5B041" />
              <circle cx="298" cy="15" r="9" fill="rgba(245,176,65,0.22)" class="payoff-ping" />
            </svg>
          </div>

          <div class="login-feature-grid">
            <div class="feature-glass">
              <strong>三边硬隔离</strong>
              <span>买方仅见对客价与授权客户，发行商不见竞对与点差</span>
            </div>
            <div class="feature-glass">
              <strong>全链路协同</strong>
              <span>询价比价 → 报价出图 → 风控审批 → 存续观察闭环</span>
            </div>
            <div class="feature-glass">
              <strong>金融级安全</strong>
              <span>托管会话刷新 · TOTP 2FA · 错密锁定与不可篡改审计</span>
            </div>
          </div>
        </div>

        <div class="login-foot mono">
          <span>S&amp;P Worker · Institutional Workspace</span>
          <span>B2B 管理员开户制</span>
        </div>
      </div>
    </div>

    <!-- 右侧：极简科技感登录面板 -->
    <div class="login-panel-wrap">
      <div class="panel-bg-mesh" aria-hidden="true" />
      <div class="login-top-util">
        <button
          class="theme-toggle-btn"
          type="button"
          data-testid="theme-toggle"
          @click="theme.toggle()"
        >
          <span aria-hidden="true">{{ theme.isDark ? '☀' : '☾' }}</span>
          <span>{{ theme.isDark ? '浅色主题' : '暗黑主题' }}</span>
        </button>
      </div>

      <div class="login-card">
        <div class="login-card-badge">
          <ActionIcon name="sparkle" :size="13" />
          <span>安全身份认证中心</span>
        </div>

        <template v-if="step === 'password'">
          <h2>欢迎回到 S&amp;P Worker</h2>
          <p class="hint">请使用管理员开通的机构工作邮箱登录工作台。</p>

          <form class="login-form" @submit.prevent="handlePasswordLogin">
            <label class="field">
              <span>工作邮箱</span>
              <el-input
                v-model="email"
                type="email"
                placeholder="name@institution.com"
                autocomplete="username"
                size="large"
                data-testid="login-email"
              />
            </label>

            <label class="field">
              <span>登录密码</span>
              <el-input
                v-model="password"
                type="password"
                show-password
                placeholder="请输入登录密码"
                autocomplete="current-password"
                size="large"
                data-testid="login-password"
              />
            </label>

            <p v-if="errorMsg" class="login-error" role="alert">{{ errorMsg }}</p>

            <button
              class="login-submit"
              type="submit"
              :disabled="submitting"
              data-testid="login-submit"
            >
              <span>{{ submitting ? '验证身份中…' : '安全登录工作台' }}</span>
              <span class="submit-arrow" aria-hidden="true">→</span>
            </button>
          </form>
        </template>

        <template v-else>
          <h2>两步验证（TOTP 2FA）</h2>
          <p class="hint">
            账号 <strong>{{ email }}</strong> 已开启双因素认证，请输入 Authenticator 应用中的 6 位动态验证码。
          </p>

          <form class="login-form" @submit.prevent="handleTotpLogin">
            <label class="field">
              <span>6 位动态验证码</span>
              <el-input
                v-model="totpCode"
                maxlength="6"
                placeholder="000000"
                autocomplete="one-time-code"
                size="large"
                data-testid="login-totp"
              />
            </label>

            <p v-if="errorMsg" class="login-error" role="alert">{{ errorMsg }}</p>

            <div class="actions" style="justify-content: space-between; margin-top: 8px">
              <button class="ghost" type="button" @click="backToPassword">返回重输账号</button>
              <button class="teal-btn" type="submit" :disabled="submitting" data-testid="login-totp-submit">
                {{ submitting ? '校验中…' : '验证并进入工作台' }}
              </button>
            </div>
          </form>
        </template>

        <div class="login-notice">
          本系统采用机构管理员开户制，不开放公开注册。如需开通账号或重置密码 / 2FA，请联系本机构或平台管理员。
        </div>

        <!-- 仅本地开发模式（import.meta.env.DEV）可见，vite build 生产包自动剔除 -->
        <details v-if="isDev" class="dev-accounts">
          <summary>本地开发调试（仅 DEV 模式可见）</summary>
          <p class="hint" style="margin: 6px 0 8px">
            所有预置测试账号初始密码均为 <code class="mono">EasyConnect#2026</code>
          </p>
          <div class="dev-doc-links">
            <a class="dev-doc-link" href="/docs/index.html" target="_blank" rel="noopener">
              <strong>知识库</strong>
              <span>业务事实：角色 / 询价 / 订单 / 存续</span>
            </a>
            <a class="dev-doc-link" href="/docs/design/01-architecture.html" target="_blank" rel="noopener">
              <strong>设计文档</strong>
              <span>工作台架构 · 数据与实时</span>
            </a>
          </div>
          <div class="dev-account-grid">
            <button
              v-for="acc in devAccounts"
              :key="acc.email"
              type="button"
              class="dev-acc-btn"
              @click="fillDevAccount(acc.email)"
            >
              <strong>{{ acc.label }}</strong>
              <span class="mono">{{ acc.email }}</span>
            </button>
          </div>
        </details>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import {onBeforeUnmount, onMounted, ref} from 'vue';
import {useRoute, useRouter} from 'vue-router';
import {ElMessage} from 'element-plus';
import {defaultHomeRouteForUser} from '@ec-desk/shared';
import {useAuthStore} from '@/stores/auth';
import {useSaasStore} from '@/stores/saas';
import {useThemeStore} from '@/stores/theme';
import BrandLogo from '@/components/BrandLogo.vue';
import ActionIcon from '@/components/ActionIcon.vue';

const isDev = import.meta.env.DEV;
const route = useRoute();
const router = useRouter();
const auth = useAuthStore();
const saas = useSaasStore();
const theme = useThemeStore();

const step = ref<'password' | 'totp'>('password');
const email = ref('');
const password = ref('');
const totpCode = ref('');
const challengeToken = ref('');
const submitting = ref(false);
const errorMsg = ref('');

const brandRef = ref<HTMLElement | null>(null);
const canvasRef = ref<HTMLCanvasElement | null>(null);
let rafId = 0;
let resizeObserver: ResizeObserver | null = null;
const pointer = {x: -999, y: -999, active: false};

function handlePointerMove(e: MouseEvent) {
  const el = brandRef.value;
  if (!el) return;
  const rect = el.getBoundingClientRect();
  pointer.x = e.clientX - rect.left;
  pointer.y = e.clientY - rect.top;
  pointer.active = true;
}

function handlePointerLeave() {
  pointer.active = false;
}

function initNeuralCanvas() {
  const canvas = canvasRef.value;
  const host = brandRef.value;
  if (!canvas || !host) return;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

  interface Node {
    x: number;
    y: number;
    vx: number;
    vy: number;
    r: number;
    accent: boolean;
    phase: number;
  }

  let width = 0;
  let height = 0;
  let nodes: Node[] = [];

  const setupSize = () => {
    const rect = host.getBoundingClientRect();
    width = Math.max(320, Math.floor(rect.width));
    height = Math.max(360, Math.floor(rect.height));
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.floor(width * dpr);
    canvas.height = Math.floor(height * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const count = Math.min(48, Math.max(24, Math.floor((width * height) / 14000)));
    nodes = Array.from({length: count}, (_, i) => ({
      x: Math.random() * width,
      y: Math.random() * height,
      vx: (Math.random() - 0.5) * 0.42,
      vy: (Math.random() - 0.5) * 0.42,
      r: i % 7 === 0 ? 2.4 : 1.3 + Math.random() * 1.1,
      accent: i % 9 === 0,
      phase: Math.random() * Math.PI * 2,
    }));
  };

  setupSize();
  resizeObserver = new ResizeObserver(() => setupSize());
  resizeObserver.observe(host);

  let tick = 0;
  const draw = () => {
    tick += 0.016;
    ctx.clearRect(0, 0, width, height);

    const maxDist = 138;
    for (let i = 0; i < nodes.length; i++) {
      const n = nodes[i];
      if (!reducedMotion) {
        n.x += n.vx;
        n.y += n.vy;
        if (n.x < 0 || n.x > width) n.vx *= -1;
        if (n.y < 0 || n.y > height) n.vy *= -1;

        if (pointer.active) {
          const dx = pointer.x - n.x;
          const dy = pointer.y - n.y;
          const distSq = dx * dx + dy * dy;
          if (distSq > 400 && distSq < 26000) {
            n.x += dx * 0.0022;
            n.y += dy * 0.0022;
          }
        }
      }

      for (let j = i + 1; j < nodes.length; j++) {
        const m = nodes[j];
        const dx = n.x - m.x;
        const dy = n.y - m.y;
        const dist = Math.hypot(dx, dy);
        if (dist < maxDist) {
          const alpha = (1 - dist / maxDist) * 0.24;
          ctx.strokeStyle = n.accent || m.accent
            ? `rgba(245, 176, 65, ${alpha * 0.85})`
            : `rgba(45, 212, 191, ${alpha})`;
          ctx.lineWidth = 0.9;
          ctx.beginPath();
          ctx.moveTo(n.x, n.y);
          ctx.lineTo(m.x, m.y);
          ctx.stroke();
        }
      }
    }

    for (const n of nodes) {
      const pulse = 0.65 + 0.35 * Math.sin(tick * 2 + n.phase);
      ctx.beginPath();
      ctx.arc(n.x, n.y, n.r, 0, Math.PI * 2);
      ctx.fillStyle = n.accent
        ? `rgba(245, 176, 65, ${0.55 + pulse * 0.38})`
        : `rgba(94, 234, 212, ${0.38 + pulse * 0.42})`;
      ctx.fill();
    }

    if (!reducedMotion) {
      rafId = requestAnimationFrame(draw);
    }
  };

  draw();
}

onMounted(() => {
  initNeuralCanvas();
});

onBeforeUnmount(() => {
  if (rafId) cancelAnimationFrame(rafId);
  resizeObserver?.disconnect();
});

const devAccounts = [
  {label: '分销台 · 平台管理员', email: 'admin@easyconnect.io'},
  {label: '分销台 · 交易台', email: 'trader@easyconnect.io'},
  {label: '买方 · 机构管理员 (Helvetia)', email: 'admin@helvetia-eam.ch'},
  {label: '买方 · 投顾 Alice', email: 'alice.pm@helvetia-eam.ch'},
  {label: '买方 · 终端客户自主下单 (Zhang Trust)', email: 'zhang@familytrust.hk'},
  {label: '买方 · 机构管理员 (Cathay PB)', email: 'admin@cathaypb.hk'},
  {label: '发行商 · JPM', email: 'quoter@jpmorgan.com'},
];

function fillDevAccount(addr: string) {
  step.value = 'password';
  email.value = addr;
  password.value = 'EasyConnect#2026';
  errorMsg.value = '';
}

function backToPassword() {
  step.value = 'password';
  totpCode.value = '';
  challengeToken.value = '';
  errorMsg.value = '';
}

async function finishLogin() {
  const user = auth.user;
  if (!user) return;
  await saas.bootstrap();
  if (user.mustChangePassword) {
    ElMessage.warning('首次登录或密码已重置，请先修改您的登录密码');
    await router.replace('/security');
    return;
  }
  const redirect = typeof route.query.redirect === 'string' ? route.query.redirect : '';
  const target = redirect && redirect !== '/login' ? redirect : defaultHomeRouteForUser(user);
  await router.replace(target);
}

async function handlePasswordLogin() {
  errorMsg.value = '';
  if (!email.value.trim() || !password.value) {
    errorMsg.value = '请输入工作邮箱和登录密码';
    return;
  }
  submitting.value = true;
  try {
    const res = await auth.login({email: email.value.trim(), password: password.value});
    if (res.status === 'totp_required' && res.challengeToken) {
      challengeToken.value = res.challengeToken;
      step.value = 'totp';
      totpCode.value = '';
      return;
    }
    await finishLogin();
  } catch (err) {
    errorMsg.value = err instanceof Error ? err.message : '登录失败';
  } finally {
    submitting.value = false;
  }
}

async function handleTotpLogin() {
  errorMsg.value = '';
  if (!totpCode.value.trim()) {
    errorMsg.value = '请输入 6 位动态验证码';
    return;
  }
  submitting.value = true;
  try {
    await auth.login({
      email: email.value.trim(),
      challengeToken: challengeToken.value,
      totpCode: totpCode.value.trim(),
    });
    await finishLogin();
  } catch (err) {
    errorMsg.value = err instanceof Error ? err.message : '动态验证码校验失败';
  } finally {
    submitting.value = false;
  }
}
</script>

<style scoped>
.login-shell {
  min-height: 100vh;
  display: grid;
  grid-template-columns: minmax(380px, 1.08fr) minmax(360px, 1fr);
  background: var(--paper);
  overflow: hidden;
}

/* ==================== 左侧：科技 AI 深空动态视窗 ==================== */
.login-brand {
  position: relative;
  background:
    radial-gradient(circle at 18% 16%, rgba(16, 86, 78, 0.36), transparent 46%),
    radial-gradient(circle at 86% 84%, rgba(30, 64, 175, 0.28), transparent 48%),
    linear-gradient(155deg, #060b11 0%, #09131d 52%, #071419 100%);
  color: #edf3f9;
  padding: 36px 46px;
  display: flex;
  flex-direction: column;
  border-right: 1px solid rgba(94, 234, 212, 0.14);
  overflow: hidden;
}

.neural-canvas {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  pointer-events: none;
  z-index: 1;
}

.tech-grid {
  position: absolute;
  inset: 0;
  background-image:
    linear-gradient(rgba(94, 234, 212, 0.045) 1px, transparent 1px),
    linear-gradient(90deg, rgba(94, 234, 212, 0.045) 1px, transparent 1px);
  background-size: 38px 38px;
  mask-image: radial-gradient(circle at 48% 45%, black 32%, transparent 86%);
  pointer-events: none;
  z-index: 1;
}

.aurora {
  position: absolute;
  border-radius: 50%;
  filter: blur(76px);
  pointer-events: none;
  z-index: 0;
  opacity: 0.48;
}

.aurora-a {
  width: 360px;
  height: 360px;
  top: -80px;
  left: -60px;
  background: radial-gradient(circle, rgba(45, 212, 191, 0.42), transparent 70%);
  animation: auroraFloatA 14s ease-in-out infinite alternate;
}

.aurora-b {
  width: 380px;
  height: 380px;
  bottom: -100px;
  right: -70px;
  background: radial-gradient(circle, rgba(56, 189, 248, 0.34), rgba(129, 140, 248, 0.2), transparent 70%);
  animation: auroraFloatB 16s ease-in-out infinite alternate;
}

@keyframes auroraFloatA {
  0% { transform: translate(0, 0) scale(1); }
  100% { transform: translate(48px, 34px) scale(1.12); }
}

@keyframes auroraFloatB {
  0% { transform: translate(0, 0) scale(1); }
  100% { transform: translate(-44px, -32px) scale(1.1); }
}

.brand-content {
  position: relative;
  z-index: 2;
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  gap: 28px;
  flex: 1;
}

.login-brand-top {
  display: flex;
  align-items: center;
  gap: 12px;
}

.login-brand-top strong {
  display: block;
  font-size: 18px;
  font-weight: 700;
  letter-spacing: -0.02em;
  color: #ffffff;
}

.brand-amp {
  color: #2dd4bf;
  font-weight: 600;
  margin: 0 0.5px;
}

.brand-sub {
  font-size: 12px;
  color: #93a7be;
}

.ai-kicker {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  padding: 5px 12px;
  border-radius: 999px;
  background: rgba(45, 212, 191, 0.1);
  border: 1px solid rgba(45, 212, 191, 0.26);
  color: #5eead4;
  font-size: 11px;
  letter-spacing: 0.08em;
  margin-bottom: 18px;
  backdrop-filter: blur(8px);
}

.ai-pulse {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: #2dd4bf;
  box-shadow: 0 0 0 0 rgba(45, 212, 191, 0.7);
  animation: pulseRing 2.2s infinite;
}

@keyframes pulseRing {
  0% { box-shadow: 0 0 0 0 rgba(45, 212, 191, 0.7); }
  70% { box-shadow: 0 0 0 8px rgba(45, 212, 191, 0); }
  100% { box-shadow: 0 0 0 0 rgba(45, 212, 191, 0); }
}

.login-hero h1 {
  font-family: 'Avenir Next', 'PingFang SC', -apple-system, sans-serif;
  font-size: 36px;
  font-weight: 700;
  line-height: 1.24;
  letter-spacing: -0.025em;
  margin: 0 0 14px;
  color: #ffffff;
}

.hero-gradient {
  background: linear-gradient(92deg, #5eead4 0%, #38bdf8 55%, #fde68a 100%);
  -webkit-background-clip: text;
  background-clip: text;
  color: transparent;
}

.login-hero p {
  font-size: 14px;
  line-height: 1.7;
  color: #b4c4d8;
  max-width: 510px;
  margin: 0;
}

/* 实时结构化收益曲线视觉微卡片 */
.payoff-preview {
  margin-top: 22px;
  padding: 13px 16px 10px;
  border-radius: 14px;
  background: rgba(15, 23, 35, 0.62);
  border: 1px solid rgba(94, 234, 212, 0.2);
  backdrop-filter: blur(12px);
  box-shadow: 0 12px 32px rgba(0, 0, 0, 0.26);
  max-width: 490px;
}

.payoff-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 6px;
  font-size: 11px;
}

.payoff-tag {
  color: #7dd3fc;
  letter-spacing: 0.04em;
}

.payoff-live {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  color: #5eead4;
}

.payoff-live i {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: #2dd4bf;
  display: inline-block;
}

.payoff-svg {
  width: 100%;
  height: 66px;
  display: block;
}

.payoff-path {
  stroke-dasharray: 420;
  stroke-dashoffset: 420;
  animation: drawLine 2.2s cubic-bezier(0.22, 1, 0.36, 1) forwards;
}

.payoff-ping {
  transform-origin: 298px 15px;
  animation: pingNode 2.4s ease-in-out infinite;
}

@keyframes drawLine {
  to { stroke-dashoffset: 0; }
}

@keyframes pingNode {
  0%, 100% { opacity: 0.2; transform: scale(0.85); }
  50% { opacity: 0.7; transform: scale(1.25); }
}

.login-feature-grid {
  margin-top: 16px;
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 10px;
  max-width: 530px;
}

.feature-glass {
  padding: 11px 12px;
  border-radius: 12px;
  background: rgba(255, 255, 255, 0.045);
  border: 1px solid rgba(255, 255, 255, 0.08);
  backdrop-filter: blur(10px);
  transition: border-color 0.2s ease, transform 0.2s ease;
}

.feature-glass:hover {
  border-color: rgba(45, 212, 191, 0.35);
  transform: translateY(-2px);
}

.feature-glass strong {
  display: block;
  font-size: 12.5px;
  color: #f0f6fc;
  margin-bottom: 4px;
}

.feature-glass span {
  display: block;
  font-size: 11.5px;
  line-height: 1.45;
  color: #93a7be;
}

.login-foot {
  display: flex;
  justify-content: space-between;
  gap: 12px;
  font-size: 11.5px;
  color: #7c91aa;
  border-top: 1px solid rgba(255, 255, 255, 0.08);
  padding-top: 14px;
}

/* ==================== 右侧：登录表单区 ==================== */
.login-panel-wrap {
  position: relative;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  padding: 56px 24px 32px;
  overflow: hidden;
}

.panel-bg-mesh {
  position: absolute;
  inset: 0;
  background:
    radial-gradient(circle at 82% 14%, var(--teal-soft), transparent 44%),
    radial-gradient(circle at 18% 88%, var(--indigo-soft), transparent 46%);
  opacity: 0.72;
  pointer-events: none;
}

.login-top-util {
  position: absolute;
  top: 20px;
  right: 24px;
  z-index: 2;
}

.login-card {
  position: relative;
  z-index: 2;
  width: 100%;
  max-width: 452px;
  background: var(--card);
  border: 1px solid var(--line);
  border-radius: 20px;
  padding: 30px 32px;
  box-shadow:
    0 20px 50px rgba(15, 23, 42, 0.08),
    0 0 0 1px rgba(45, 212, 191, 0.08);
  animation: loginCardIn 0.42s cubic-bezier(0.22, 1, 0.36, 1) both;
}

@keyframes loginCardIn {
  from {
    opacity: 0;
    transform: translateY(14px) scale(0.985);
  }
  to {
    opacity: 1;
    transform: translateY(0) scale(1);
  }
}

.login-card-badge {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 4px 10px;
  border-radius: 999px;
  background: var(--teal-soft);
  color: var(--teal);
  font-size: 11.5px;
  font-weight: 600;
  margin-bottom: 12px;
}

.login-card h2 {
  margin: 0 0 6px;
  font-size: 24px;
  font-weight: 700;
  letter-spacing: -0.02em;
  color: var(--ink);
}

.login-form {
  margin-top: 20px;
  display: flex;
  flex-direction: column;
  gap: 13px;
}

.login-submit {
  position: relative;
  overflow: hidden;
  width: 100%;
  padding: 12px 18px;
  margin-top: 6px;
  border: 0;
  border-radius: 12px;
  background: linear-gradient(135deg, #0e6b5c 0%, #0b4f45 100%);
  color: #ffffff;
  font-size: 14px;
  font-weight: 600;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  cursor: pointer;
  box-shadow: 0 8px 20px rgba(14, 107, 92, 0.28);
  transition: transform 0.16s ease, box-shadow 0.2s ease, filter 0.2s ease;
}

html.dark .login-submit {
  background: linear-gradient(135deg, #2dd4bf 0%, #14b8a6 100%);
  color: #05201c;
  box-shadow: 0 8px 24px rgba(45, 212, 191, 0.26);
}

.login-submit:hover:not(:disabled) {
  transform: translateY(-1px);
  filter: brightness(1.06);
  box-shadow: 0 12px 26px rgba(14, 107, 92, 0.34);
}

.login-submit:active:not(:disabled) {
  transform: scale(0.985);
}

.login-submit:disabled {
  opacity: 0.55;
  cursor: not-allowed;
}

.submit-arrow {
  transition: transform 0.18s ease;
}

.login-submit:hover .submit-arrow {
  transform: translateX(3px);
}

.login-error {
  margin: 0;
  padding: 9px 12px;
  border-radius: 10px;
  background: var(--danger-soft);
  border: 1px solid var(--danger);
  color: var(--danger);
  font-size: 13px;
}

.login-notice {
  margin-top: 20px;
  padding-top: 14px;
  border-top: 1px solid var(--line);
  font-size: 12px;
  color: var(--muted);
  line-height: 1.55;
}

.dev-accounts {
  margin-top: 14px;
  padding: 11px 12px;
  border-radius: 12px;
  border: 1px dashed var(--line);
  background: var(--surface-2);
  font-size: 12px;
}

.dev-accounts summary {
  cursor: pointer;
  font-weight: 600;
  color: var(--ink);
}

.dev-doc-links {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 6px;
  margin: 0 0 10px;
}

.dev-doc-link {
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding: 8px 10px;
  border-radius: 8px;
  border: 1px solid var(--line);
  background: var(--card);
  color: var(--ink);
  text-decoration: none;
  font-size: 11.5px;
  transition: border-color 0.15s ease, background-color 0.15s ease, transform 0.12s ease;
}

.dev-doc-link:hover {
  border-color: var(--teal);
  background: var(--teal-soft);
  transform: translateY(-1px);
}

.dev-doc-link span {
  font-size: 10.5px;
  color: var(--muted);
  line-height: 1.35;
}

.dev-account-grid {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 6px;
}

.dev-acc-btn {
  text-align: left;
  padding: 7px 9px;
  border-radius: 8px;
  border: 1px solid var(--line);
  background: var(--card);
  cursor: pointer;
  display: flex;
  flex-direction: column;
  gap: 2px;
  font-size: 11.5px;
  color: var(--ink);
  transition: border-color 0.15s ease, background-color 0.15s ease, transform 0.12s ease;
}

.dev-acc-btn:hover {
  border-color: var(--teal);
  background: var(--teal-soft);
  transform: translateY(-1px);
}

.dev-acc-btn span {
  font-size: 10.5px;
  color: var(--muted);
  word-break: break-all;
}

@media (max-width: 960px) {
  .login-shell {
    grid-template-columns: 1fr;
    align-content: start;
  }
  .login-brand {
    padding: 20px 18px 18px;
    border-right: 0;
    border-bottom: 1px solid rgba(94, 234, 212, 0.16);
  }
  .brand-content {
    gap: 14px;
  }
  .ai-kicker {
    margin-bottom: 10px;
    font-size: 10px;
    padding: 4px 10px;
  }
  .login-hero h1 {
    font-size: 22px;
    margin-bottom: 0;
  }
  .login-hero p,
  .payoff-preview,
  .login-feature-grid,
  .login-foot {
    display: none;
  }
  .login-panel-wrap {
    padding: 16px 14px 28px;
    justify-content: flex-start;
  }
  .login-top-util {
    position: static;
    width: 100%;
    max-width: 452px;
    display: flex;
    justify-content: flex-end;
    margin-bottom: 10px;
  }
  .login-card {
    padding: 22px 18px;
  }
  .dev-doc-links,
  .dev-account-grid {
    grid-template-columns: 1fr;
  }
}
</style>
