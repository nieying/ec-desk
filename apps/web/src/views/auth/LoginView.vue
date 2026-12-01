<template>
  <div class="login-shell">
    <div class="login-brand">
      <div class="login-brand-top">
        <span class="mark-seal">EC</span>
        <div>
          <strong>EasyConnect</strong>
          <span class="brand-sub">Structured Notes & OTC Distribution</span>
        </div>
      </div>

      <div class="login-hero">
        <h1>三边结构化票据<br />机构分销工作台</h1>
        <p>
          面向买方机构（EAM / 私行 / 券商 / 家办）、分销交易台与出票发行商的生产级分销系统。
          每名自然人严格归属单一机构与岗位，服务端强制执行两档价格与行级数据隔离。
        </p>

        <ul class="login-points">
          <li><strong>三边硬隔离</strong>：买方仅见对客价与授权客户，发行商不见竞对与分销点差</li>
          <li><strong>细粒度 RBAC</strong>：16 个标准业务岗位，支持投顾按客户隔离与覆盖销售按机构隔离</li>
          <li><strong>金融级会话安全</strong>：JWT + Redis 托管刷新会话 + TOTP 2FA + 5 次错密锁定与全链路审计</li>
        </ul>
      </div>

      <div class="login-foot mono">
        <span>EasyConnect Platform · PostgreSQL + Redis</span>
        <span>B2B 管理员开户制</span>
      </div>
    </div>

    <div class="login-panel-wrap">
      <div class="login-card">
        <template v-if="step === 'password'">
          <h2>机构账号登录</h2>
          <p class="hint">请使用管理员为您开通的工作邮箱与密码登录。</p>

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
              class="solid login-submit"
              type="submit"
              :disabled="submitting"
              data-testid="login-submit"
            >
              {{ submitting ? '验证身份中…' : '安全登录' }}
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
              <button class="solid" type="submit" :disabled="submitting" data-testid="login-totp-submit">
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
          <summary>本地开发测试账号一键填入（仅 DEV 模式可见）</summary>
          <p class="hint" style="margin: 6px 0 8px">
            所有预置测试账号初始密码均为 <code class="mono">EasyConnect#2026</code>
          </p>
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
import {ref} from 'vue';
import {useRoute, useRouter} from 'vue-router';
import {ElMessage} from 'element-plus';
import {defaultHomeRouteForUser} from '@ec-desk/shared';
import {useAuthStore} from '@/stores/auth';
import {useSaasStore} from '@/stores/saas';

const isDev = import.meta.env.DEV;
const route = useRoute();
const router = useRouter();
const auth = useAuthStore();
const saas = useSaasStore();

const step = ref<'password' | 'totp'>('password');
const email = ref('');
const password = ref('');
const totpCode = ref('');
const challengeToken = ref('');
const submitting = ref(false);
const errorMsg = ref('');

const devAccounts = [
  {label: '买方 · 投顾 Alice (仅名下客户)', email: 'alice.pm@helvetia-eam.ch'},
  {label: '买方 · CIO 审批人 (全机构)', email: 'cio@helvetia-eam.ch'},
  {label: '买方 · 机构管理员', email: 'admin@helvetia-eam.ch'},
  {label: '分销台 · 交易台 (看内部价)', email: 'trader@easyconnect.io'},
  {label: '分销台 · 覆盖销售 (无内部价)', email: 'sales@easyconnect.io'},
  {label: '分销台 · 收入财务 (只读台账)', email: 'finance@easyconnect.io'},
  {label: '分销台 · 平台管理员', email: 'admin@easyconnect.io'},
  {label: '发行商 · JPM 报价员', email: 'quoter@jpmorgan.com'},
  {label: '发行商 · JPM 发行运营', email: 'ops@jpmorgan.com'},
  {label: '发行商 · JPM 计算代理人', email: 'calc@jpmorgan.com'},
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
  grid-template-columns: minmax(340px, 1.05fr) minmax(360px, 1fr);
  background: var(--bg);
}

.login-brand {
  background: #1c1915;
  color: #f6f1e8;
  padding: 40px 48px;
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  gap: 32px;
}

.login-brand-top {
  display: flex;
  align-items: center;
  gap: 12px;
}

.login-brand-top .mark-seal {
  background: #f6f1e8;
  color: #1c1915;
}

.login-brand-top strong {
  display: block;
  font-size: 16px;
}

.brand-sub {
  font-size: 12px;
  color: #a89880;
}

.login-hero h1 {
  font-family: 'Iowan Old Style', Georgia, serif;
  font-size: 38px;
  line-height: 1.22;
  margin: 0 0 18px;
  color: #fffdf8;
}

.login-hero p {
  font-size: 15px;
  line-height: 1.7;
  color: #d7cdc0;
  max-width: 520px;
}

.login-points {
  list-style: none;
  padding: 0;
  margin: 26px 0 0;
  display: flex;
  flex-direction: column;
  gap: 12px;
  font-size: 13.5px;
  color: #e6ddd0;
}

.login-points li {
  padding-left: 14px;
  border-left: 2px solid #0e6b5c;
}

.login-foot {
  display: flex;
  justify-content: space-between;
  font-size: 12px;
  color: #8f8272;
  border-top: 1px solid #322c25;
  padding-top: 16px;
}

.login-panel-wrap {
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 32px 24px;
}

.login-card {
  width: 100%;
  max-width: 460px;
  background: var(--card);
  border: 1px solid var(--line);
  border-radius: 16px;
  padding: 32px;
  box-shadow: 0 12px 36px rgba(28, 25, 21, 0.06);
}

.login-card h2 {
  margin: 0 0 6px;
  font-size: 24px;
}

.login-form {
  margin-top: 20px;
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.login-submit {
  width: 100%;
  padding: 11px 16px;
  font-size: 14px;
  margin-top: 6px;
}

.login-error {
  margin: 0;
  padding: 8px 12px;
  border-radius: 8px;
  background: #fef2f2;
  border: 1px solid #fecaca;
  color: #b91c1c;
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
  margin-top: 16px;
  padding: 12px;
  border-radius: 10px;
  border: 1px dashed var(--line);
  background: #faf7f0;
  font-size: 12px;
}

.dev-accounts summary {
  cursor: pointer;
  font-weight: 600;
  color: var(--ink);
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
  background: #fff;
  cursor: pointer;
  display: flex;
  flex-direction: column;
  gap: 2px;
  font-size: 11.5px;
  color: var(--ink);
}

.dev-acc-btn:hover {
  border-color: var(--teal);
  background: #f0fdfa;
}

.dev-acc-btn span {
  font-size: 10.5px;
  color: var(--muted);
  word-break: break-all;
}

@media (max-width: 900px) {
  .login-shell {
    grid-template-columns: 1fr;
  }
  .login-brand {
    padding: 28px 20px;
  }
  .login-hero h1 {
    font-size: 28px;
  }
  .dev-account-grid {
    grid-template-columns: 1fr;
  }
}
</style>
