<template>
  <div class="page">
    <div class="page-head">
      <div>
        <h1>账号安全与双因素认证（2FA）</h1>
        <p>管理您的登录密码与 TOTP 动态口令（兼容 Google Authenticator / 1Password / Microsoft Authenticator）。</p>
      </div>
    </div>

    <div v-if="auth.user?.mustChangePassword" class="alert-banner">
      <strong>需要修改初始密码：</strong>当前账号由管理员开户或刚完成密码重置，请先设置新的强密码后继续使用业务功能。
    </div>

    <div class="security-grid">
      <!-- 左侧：修改密码 -->
      <section class="card-panel">
        <div class="panel-head">
          <h2 class="panel-title">修改登录密码</h2>
          <span class="badge mono">{{ auth.user?.email }}</span>
        </div>

        <form class="list-stack" @submit.prevent="submitPassword">
          <label class="field">
            <span>当前密码</span>
            <el-input v-model="pwdForm.oldPassword" type="password" show-password data-testid="pwd-old" />
          </label>
          <label class="field">
            <span>新密码（至少 8 位，需同时包含字母和数字）</span>
            <el-input v-model="pwdForm.newPassword" type="password" show-password data-testid="pwd-new" />
          </label>
          <label class="field">
            <span>确认新密码</span>
            <el-input v-model="pwdForm.confirmPassword" type="password" show-password data-testid="pwd-confirm" />
          </label>
          <div class="actions" style="justify-content: flex-end">
            <button class="solid" type="submit" :disabled="savingPwd" data-testid="pwd-submit">
              {{ savingPwd ? '提交中…' : '保存新密码' }}
            </button>
          </div>
        </form>
      </section>

      <!-- 右侧：TOTP 2FA 管理 -->
      <section class="card-panel">
        <div class="panel-head">
          <h2 class="panel-title">TOTP 双因素认证（2FA）</h2>
          <span class="badge" :class="auth.user?.totpEnabled ? 'teal' : 'amber'">
            {{ auth.user?.totpEnabled ? '已启用保护' : '未启用' }}
          </span>
        </div>

        <template v-if="!auth.user?.totpEnabled">
          <p class="hint">
            启用后，每次密码登录均需输入身份验证器（Authenticator App）生成的 6 位动态验证码，有效防止凭据泄露。
          </p>

          <div v-if="!totpSetup" style="margin-top: 16px">
            <button class="teal-btn" type="button" data-testid="btn-setup-2fa" @click="startSetupTotp">
              生成 2FA 绑定密钥
            </button>
          </div>

          <div v-else class="totp-box">
            <div class="field">
              <span>1. 在 Authenticator 应用中手动输入以下 Base32 密钥（或复制 otpauth URI）：</span>
              <div class="secret-line mono" data-testid="totp-secret">{{ totpSetup.secret }}</div>
              <div class="hint mono" style="word-break: break-all; font-size: 11px; margin-top: 6px">
                {{ totpSetup.otpauthUrl }}
              </div>
            </div>

            <div class="field" style="margin-top: 14px; margin-bottom: 0">
              <span>2. 输入验证器当前显示的 6 位动态验证码完成绑定：</span>
              <div class="actions">
                <el-input
                  v-model="enableCode"
                  maxlength="6"
                  placeholder="6 位验证码"
                  style="width: 180px"
                  data-testid="input-enable-totp"
                />
                <button class="solid" type="button" data-testid="btn-enable-2fa" @click="confirmEnableTotp">
                  验证并启用 2FA
                </button>
              </div>
            </div>
          </div>
        </template>

        <template v-else>
          <p class="hint">
            您的账号已受 TOTP 双因素认证保护。如需解绑更换设备，请输入当前登录密码及 6 位动态验证码。
          </p>

          <div class="list-stack" style="margin-top: 14px">
            <label class="field">
              <span>登录密码</span>
              <el-input v-model="disableForm.password" type="password" show-password />
            </label>
            <label class="field">
              <span>6 位动态验证码</span>
              <el-input v-model="disableForm.code" maxlength="6" placeholder="000000" />
            </label>
            <div class="actions" style="justify-content: flex-end">
              <button class="ghost danger" type="button" @click="confirmDisableTotp">关闭 2FA 保护</button>
            </div>
          </div>
        </template>
      </section>
    </div>
  </div>
</template>

<script setup lang="ts">
import {reactive, ref} from 'vue';
import {useRouter} from 'vue-router';
import {ElMessage} from 'element-plus';
import {defaultHomeRouteForUser, type TotpSetupResponse} from '@ec-desk/shared';
import {api} from '@/api/client';
import {useAuthStore} from '@/stores/auth';

const router = useRouter();
const auth = useAuthStore();

const savingPwd = ref(false);
const pwdForm = reactive({oldPassword: '', newPassword: '', confirmPassword: ''});

const totpSetup = ref<TotpSetupResponse | null>(null);
const enableCode = ref('');
const disableForm = reactive({password: '', code: ''});

async function submitPassword() {
  if (!pwdForm.oldPassword || !pwdForm.newPassword) {
    ElMessage.error('请填写完整密码信息');
    return;
  }
  if (pwdForm.newPassword !== pwdForm.confirmPassword) {
    ElMessage.error('两次输入的新密码不一致');
    return;
  }
  savingPwd.value = true;
  try {
    const wasForced = Boolean(auth.user?.mustChangePassword);
    const res = await api.changePassword(pwdForm.oldPassword, pwdForm.newPassword);
    auth.setUser(res.user);
    pwdForm.oldPassword = '';
    pwdForm.newPassword = '';
    pwdForm.confirmPassword = '';
    ElMessage.success('密码修改成功');
    if (wasForced) {
      router.replace(defaultHomeRouteForUser(res.user));
    }
  } catch (err) {
    ElMessage.error(err instanceof Error ? err.message : '修改密码失败');
  } finally {
    savingPwd.value = false;
  }
}

async function startSetupTotp() {
  try {
    totpSetup.value = await api.setupTotp();
    enableCode.value = '';
  } catch (err) {
    ElMessage.error(err instanceof Error ? err.message : '生成密钥失败');
  }
}

async function confirmEnableTotp() {
  try {
    const res = await api.enableTotp(enableCode.value.trim());
    auth.setUser(res.user);
    totpSetup.value = null;
    enableCode.value = '';
    ElMessage.success('已成功开启 TOTP 2FA 双因素认证');
  } catch (err) {
    ElMessage.error(err instanceof Error ? err.message : '验证码校验失败');
  }
}

async function confirmDisableTotp() {
  try {
    const res = await api.disableTotp(disableForm.password, disableForm.code.trim());
    auth.setUser(res.user);
    disableForm.password = '';
    disableForm.code = '';
    ElMessage.success('已关闭 2FA 双因素认证');
  } catch (err) {
    ElMessage.error(err instanceof Error ? err.message : '关闭失败');
  }
}
</script>

<style scoped>
.security-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 18px;
  align-items: start;
}

.alert-banner {
  margin-bottom: 16px;
  padding: 12px 16px;
  border-radius: 12px;
  background: var(--amber-soft);
  border: 1px solid var(--amber);
  color: var(--amber);
  font-size: 13.5px;
}

.totp-box {
  margin-top: 14px;
  padding: 14px;
  border-radius: 12px;
  background: var(--surface-2);
  border: 1px solid var(--line);
}

.secret-line {
  padding: 10px 12px;
  border-radius: 8px;
  background: var(--code-bg);
  color: var(--code-ink);
  font-size: 14px;
  letter-spacing: 0.12em;
  word-break: break-all;
}

@media (max-width: 900px) {
  .security-grid {
    grid-template-columns: 1fr;
  }
}
</style>
