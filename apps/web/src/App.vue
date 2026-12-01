<template>
  <router-view v-if="isPublicRoute" />

  <div v-else class="shell">
    <header class="topbar">
      <div class="topbar-left">
        <router-link :to="auth.homeRoute" class="mark">
          <span class="mark-seal">EC</span>
          <span>
            <strong>EasyConnect</strong>
            <em>结构化票据三边分销系统</em>
          </span>
        </router-link>

        <nav class="nav-pills" aria-label="主导航">
          <router-link
            v-for="item in currentNav"
            :key="item.to"
            :to="item.to"
            :class="{on: isRouteActive(item.to)}"
          >
            {{ item.label }}
          </router-link>
        </nav>
      </div>

      <div v-if="auth.user" class="user-bar">
        <div class="user-pill">
          <div class="user-meta">
            <strong>{{ auth.user.displayName }}</strong>
            <span class="hint">{{ auth.user.orgName }} · {{ auth.user.roleName }}</span>
          </div>
          <span class="badge" :class="auth.user.totpEnabled ? 'teal' : 'amber'">
            {{ auth.user.totpEnabled ? '2FA' : '未开2FA' }}
          </span>
        </div>

        <router-link to="/security" class="ghost user-action-btn">账号安全</router-link>
        <button
          v-if="auth.can('system:reset')"
          class="ghost user-action-btn"
          type="button"
          @click="resetAll"
        >
          重置库
        </button>
        <button class="ghost user-action-btn" type="button" data-testid="btn-logout" @click="doLogout">
          安全退出
        </button>
      </div>
    </header>

    <div v-if="auth.user" class="isolation-banner" :class="auth.user.side">
      <span>
        <strong>{{ bannerTitle }}</strong> · {{ bannerText }}
      </span>
      <span class="mono" style="display: inline-flex; gap: 10px; align-items: center; flex-wrap: wrap">
        <span
          class="badge"
          :class="saas.backend.connected ? 'teal' : 'amber'"
          style="font-size: 11px"
        >
          {{ saas.backend.connected ? `PostgreSQL + Redis (${saas.backend.redis})` : saas.backend.loading ? '同步数据中…' : '后端离线' }}
        </span>
        <span>{{ scopeBadge }}</span>
      </span>
    </div>

    <router-view />
  </div>
</template>

<script setup lang="ts">
import {computed, watch} from 'vue';
import {useRoute, useRouter} from 'vue-router';
import {ElMessage} from 'element-plus';
import {hasAnyPermission, type Permission, type Side} from '@ec-desk/shared';
import {useAuthStore} from '@/stores/auth';
import {useSaasStore} from '@/stores/saas';

const route = useRoute();
const router = useRouter();
const auth = useAuthStore();
const saas = useSaasStore();

const isPublicRoute = computed(() => Boolean(route.meta.public));

interface NavItem {
  label: string;
  to: string;
  permissions: Permission[];
}

const NAV_MAP: Record<Side, NavItem[]> = {
  buyer: [
    {label: '询价与每日报价', to: '/buyer/rfq', permissions: ['rfq:read', 'daily:read']},
    {label: 'Marketplace', to: '/buyer/marketplace', permissions: ['marketplace:read']},
    {label: '订单与审批', to: '/buyer/orders', permissions: ['order:read']},
    {label: '存续持仓', to: '/buyer/positions', permissions: ['lifecycle:read']},
    {label: '终端客户', to: '/buyer/clients', permissions: ['client:read']},
    {label: '机构用户', to: '/admin/users', permissions: ['user:read', 'user:manage']},
  ],
  desk: [
    {label: '询价交易台', to: '/desk/rfq', permissions: ['rfq:read', 'daily:read']},
    {label: 'Marketplace', to: '/desk/marketplace', permissions: ['marketplace:read']},
    {label: '订单风控', to: '/desk/orders', permissions: ['order:read']},
    {label: '存续观察', to: '/desk/lifecycle', permissions: ['lifecycle:read']},
    {label: '收入返佣', to: '/desk/revenue', permissions: ['finance:read']},
    {label: '机构准入', to: '/desk/orgs', permissions: ['org:read', 'org:manage']},
    {label: '参数字典', to: '/params', permissions: ['catalog:read', 'catalog:manage']},
    {label: '产品定义', to: '/products', permissions: ['catalog:read', 'catalog:manage']},
    {label: '用户与审计', to: '/admin/users', permissions: ['user:read', 'user:manage', 'audit:read']},
  ],
  issuer: [
    {label: '报价收件箱', to: '/issuer/rfq', permissions: ['rfq:read']},
    {label: 'Last Look 与发行', to: '/issuer/orders', permissions: ['order:read']},
    {label: '计算代理存续', to: '/issuer/lifecycle', permissions: ['lifecycle:read']},
    {label: '本行用户', to: '/admin/users', permissions: ['user:read', 'user:manage']},
  ],
};

const currentNav = computed(() => {
  const user = auth.user;
  if (!user) return [];
  return NAV_MAP[user.side].filter((item) => hasAnyPermission(user, item.permissions));
});

const bannerTitle = computed(() => {
  const u = auth.user;
  if (!u) return '';
  const sideLabel = u.side === 'buyer' ? '买方工作台' : u.side === 'issuer' ? '发行商工作台' : '分销台 Desk';
  return `${sideLabel} · ${u.orgName}（${u.roleName}）`;
});

const bannerText = computed(() => {
  const u = auth.user;
  if (!u) return '';
  if (u.side === 'buyer') {
    return u.dataScope === 'self'
      ? '仅见您本人负责的 End Client 与已释放对客价；同事客户、发行商裸价与 UF 均在服务端隔离。'
      : '仅见本机构已释放的对客价与本机构数据；发行商裸价、UF 与分销毛利不可见。';
  }
  if (u.side === 'issuer') {
    return '仅见发给本行的询价与本行担任计算代理人的存续；竞对报价、UF 及未披露终端客户不可见。';
  }
  return u.canViewInternalPrice
    ? '内部价已授权：可见发行商裸价、UF、毛利与返佣；所有操作均记入个人审计日志。'
    : '非定价岗位：服务端已屏蔽发行商内部裸价、UF 与分销毛利字段。';
});

const scopeBadge = computed(() => {
  const u = auth.user;
  if (!u) return '';
  const map = {self: '数据范围: 仅名下客户', covered_orgs: '数据范围: 覆盖买方', org: '数据范围: 本机构', all: '数据范围: 全平台'};
  return map[u.dataScope];
});

function isRouteActive(to: string) {
  if (to === '/products') return route.path.startsWith('/products');
  return route.path === to;
}

async function resetAll() {
  try {
    await saas.resetDemo();
    ElMessage.success('数据库已恢复初始种子状态');
  } catch (err) {
    ElMessage.error(err instanceof Error ? err.message : '重置失败');
  }
}

async function doLogout() {
  await auth.logout();
  saas.clearData();
  await router.replace('/login');
  ElMessage.success('已安全退出登录');
}

watch(
  () => auth.user?.id,
  (userId) => {
    if (userId) {
      saas.bootstrap().catch((err) => {
        ElMessage.error(err instanceof Error ? err.message : '加载工作台数据失败');
      });
    }
  },
  {immediate: true},
);
</script>

<style scoped>
.user-bar {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}

.user-pill {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  padding: 4px 10px;
  border-radius: 10px;
  background: #faf7f0;
  border: 1px solid var(--line);
}

.user-meta {
  display: flex;
  flex-direction: column;
  line-height: 1.2;
}

.user-meta strong {
  font-size: 12.5px;
}

.user-meta .hint {
  font-size: 11px;
}

.user-action-btn {
  padding: 6px 10px;
  font-size: 12px;
  text-decoration: none;
  display: inline-flex;
  align-items: center;
}
</style>
