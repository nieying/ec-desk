<template>
  <router-view v-if="isPublicRoute" />

  <div v-else class="workspace-shell">
    <!-- 桌面端左侧分组导航栏 -->
    <aside class="sidebar">
      <router-link :to="auth.homeRoute" class="mark">
        <BrandLogo :size="36" />
        <span class="mark-copy">
          <strong>S<span class="mark-amp">&amp;</span>P Worker</strong>
          <em>结构化票据工作台</em>
        </span>
      </router-link>

      <nav class="side-nav-groups" aria-label="主导航">
        <div v-for="group in groupedNav" :key="group.title">
          <div class="side-nav-group-label">{{ group.title }}</div>
          <div class="side-nav-list">
            <router-link
              v-for="item in group.items"
              :key="item.to"
              :to="item.to"
              class="side-nav-item"
              :class="{on: isRouteActive(item.to)}"
            >
              <span class="side-nav-lead">
                <ActionIcon :name="item.icon" :size="15" class="side-nav-ico" />
                <span class="side-nav-text">{{ item.label }}</span>
              </span>
              <span v-if="item.badgeCount && item.badgeCount > 0" class="badge" :class="item.badgeTone || ''">
                {{ item.badgeCount }}
              </span>
            </router-link>
          </div>
        </div>
      </nav>

      <div v-if="auth.user" class="sidebar-footer">
        <div class="sidebar-account-card">
          <div class="account-head">
            <span class="account-avatar" :class="auth.user.side" aria-hidden="true">
              {{ userInitials }}
            </span>
            <div class="account-identity">
              <strong class="account-name" :title="auth.user.displayName">{{ cleanDisplayName }}</strong>
              <span class="account-org" :title="auth.user.orgName">
                <svg class="account-ico" viewBox="0 0 16 16" fill="none" aria-hidden="true">
                  <path
                    d="M2.5 13.5h11M3.5 13.5V4.2c0-.4.3-.7.7-.7h5.6c.4 0 .7.3.7.7v9.3M10.5 7h1.8c.4 0 .7.3.7.7v5.8M6 6.2h1.2M6 8.6h1.2M6 11h1.2"
                    stroke="currentColor"
                    stroke-width="1.3"
                    stroke-linecap="round"
                    stroke-linejoin="round"
                  />
                </svg>
                <span>{{ auth.user.orgName }}</span>
              </span>
            </div>
          </div>

          <div class="account-meta">
            <span class="account-role-pill" :title="`${auth.user.roleName} · 数据范围：${scopeShort}`">
              {{ auth.user.roleName }}
            </span>
            <router-link
              to="/security"
              class="account-2fa-pill"
              :class="auth.user.totpEnabled ? 'is-on' : 'is-off'"
              :title="auth.user.totpEnabled ? '已开启 TOTP 两步验证' : '尚未开启 2FA，点击前往账号安全设置'"
            >
              <span class="pill-dot" />
              <span>{{ auth.user.totpEnabled ? '2FA' : '未开2FA' }}</span>
            </router-link>
          </div>

          <div class="account-actions">
            <router-link
              to="/security"
              class="account-act-btn"
              :class="{on: route.path === '/security'}"
            >
              <svg class="account-ico" viewBox="0 0 16 16" fill="none" aria-hidden="true">
                <path
                  d="M8 1.8L3.2 3.8v3.9c0 3.1 2 5.6 4.8 6.5 2.8-.9 4.8-3.4 4.8-6.5V3.8L8 1.8z"
                  stroke="currentColor"
                  stroke-width="1.35"
                  stroke-linejoin="round"
                />
                <path
                  d="M6.1 8l1.3 1.3 2.6-2.7"
                  stroke="currentColor"
                  stroke-width="1.35"
                  stroke-linecap="round"
                  stroke-linejoin="round"
                />
              </svg>
              <span>账号安全</span>
            </router-link>
            <span class="account-act-divider" aria-hidden="true" />
            <button
              class="account-act-btn is-logout"
              type="button"
              data-testid="btn-logout"
              @click="doLogout"
            >
              <svg class="account-ico" viewBox="0 0 16 16" fill="none" aria-hidden="true">
                <path
                  d="M6.2 2.5H3.8c-.7 0-1.3.6-1.3 1.3v8.4c0 .7.6 1.3 1.3 1.3h2.4M10.5 11.2L13.7 8l-3.2-3.2M13.5 8H6.2"
                  stroke="currentColor"
                  stroke-width="1.35"
                  stroke-linecap="round"
                  stroke-linejoin="round"
                />
              </svg>
              <span>安全退出</span>
            </button>
          </div>
        </div>
      </div>
    </aside>

    <!-- 右侧主内容区 -->
    <div class="workspace-main">
      <header class="topbar">
        <div class="topbar-left">
          <router-link :to="auth.homeRoute" class="mark mobile-mark">
            <BrandLogo :size="28" />
            <span class="mark-copy">
              <strong>S<span class="mark-amp">&amp;</span>P Worker</strong>
              <em>{{ auth.user?.orgName }}</em>
            </span>
          </router-link>
          <div class="topbar-crumb">
            <span class="badge" :class="sideBadgeClass">{{ sideLabel }}</span>
            <strong class="topbar-title">{{ currentTitle }}</strong>

            <!-- 页面说明与数据隔离：点击感叹号弹出，不占用工作台首屏空间 -->
            <el-popover
              placement="bottom-start"
              :width="360"
              trigger="click"
              popper-class="spw-info-popover"
              @show="markIntroSeen"
            >
              <template #reference>
                <button
                  type="button"
                  class="topbar-info-btn"
                  :class="{'has-pulse': !introSeen}"
                  aria-label="查看当前页面说明与数据权限范围"
                  title="页面说明与数据权限范围"
                >
                  <ActionIcon name="info" :size="15" />
                </button>
              </template>

              <div class="info-pop-body">
                <div class="info-pop-head">
                  <strong>{{ currentTitle }}</strong>
                  <span class="badge mono" :class="sideBadgeClass">{{ scopeShort }}</span>
                </div>
                <p class="info-pop-desc">{{ currentRouteDesc }}</p>
                <div v-if="auth.user" class="info-pop-iso" :class="auth.user.side">
                  <div class="info-pop-iso-title">
                    <ActionIcon name="shield" :size="13" />
                    <span>{{ bannerTitle }}</span>
                  </div>
                  <p>{{ bannerText }}</p>
                </div>
              </div>
            </el-popover>
          </div>
        </div>

        <div class="topbar-right">
          <!-- 仅在后端异常离线时提示，正常连接保持界面纯粹 -->
          <span
            v-if="!saas.backend.connected && !saas.backend.loading"
            class="badge amber conn-badge"
            title="后端服务连接异常，请检查网络或稍后重试"
          >
            <span class="conn-dot" />
            <span class="conn-text">服务离线</span>
          </span>

          <button
            class="theme-toggle-btn"
            type="button"
            data-testid="theme-toggle"
            :aria-label="theme.isDark ? '切换到浅色主题' : '切换到暗黑主题'"
            @click="theme.toggle()"
          >
            <span aria-hidden="true">{{ theme.isDark ? '☀' : '☾' }}</span>
            <span class="theme-text">{{ theme.isDark ? '浅色' : '暗黑' }}</span>
          </button>

          <button
            v-if="auth.can('system:reset') && saas.backend.demoFeatures"
            class="ghost btn-sm"
            type="button"
            data-testid="btn-reset-demo-db"
            @click="resetAll"
          >
            重置库
          </button>

          <!-- 移动端查看页面与权限说明 -->
          <el-popover
            placement="bottom-end"
            :width="310"
            trigger="click"
            popper-class="spw-info-popover"
            @show="markIntroSeen"
          >
            <template #reference>
              <button
                type="button"
                class="topbar-info-btn mobile-only"
                :class="{'has-pulse': !introSeen}"
                aria-label="查看页面说明"
              >
                <ActionIcon name="info" :size="15" />
              </button>
            </template>
            <div class="info-pop-body">
              <div class="info-pop-head">
                <strong>{{ currentTitle }}</strong>
                <span class="badge mono" :class="sideBadgeClass">{{ scopeShort }}</span>
              </div>
              <p class="info-pop-desc">{{ currentRouteDesc }}</p>
              <div v-if="auth.user" class="info-pop-iso" :class="auth.user.side">
                <div class="info-pop-iso-title">
                  <ActionIcon name="shield" :size="13" />
                  <span>{{ bannerTitle }}</span>
                </div>
                <p>{{ bannerText }}</p>
              </div>
            </div>
          </el-popover>

          <!-- 移动端快速账号安全/退出按钮 -->
          <router-link to="/security" class="ghost btn-sm mobile-only">安全</router-link>
          <button class="ghost btn-sm mobile-only" type="button" data-testid="btn-logout-mobile" @click="doLogout">退出</button>
        </div>
      </header>

      <!-- 移动端横向导航栏（吸顶常驻 + 角标提醒） -->
      <nav v-if="flatNav.length" class="mobile-nav-bar" aria-label="移动端导航">
        <router-link
          v-for="item in flatNav"
          :key="item.to"
          :to="item.to"
          :class="{on: isRouteActive(item.to)}"
        >
          <ActionIcon :name="item.icon" :size="13" />
          <span>{{ item.label }}</span>
          <span v-if="item.badgeCount && item.badgeCount > 0" class="m-nav-badge">{{ item.badgeCount }}</span>
        </router-link>
      </nav>

      <!-- 路由内容区（带轻量淡入上滑切换动效） -->
      <div class="route-stage">
        <router-view v-slot="{Component, route: activeRoute}">
          <Transition name="page-fade" mode="out-in">
            <component :is="Component" :key="activeRoute.path" />
          </Transition>
        </router-view>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import {computed, ref, watch} from 'vue';
import {useRoute, useRouter} from 'vue-router';
import {ElMessage} from 'element-plus';
import {hasAnyPermission, orgCanAccessBuyerRoute, type Permission, type Side} from '@ec-desk/shared';
import {useAuthStore} from '@/stores/auth';
import {useSaasStore} from '@/stores/saas';
import {useThemeStore} from '@/stores/theme';
import BrandLogo from '@/components/BrandLogo.vue';
import ActionIcon, {type ActionIconName} from '@/components/ActionIcon.vue';

const route = useRoute();
const router = useRouter();
const auth = useAuthStore();
const saas = useSaasStore();
const theme = useThemeStore();

const isPublicRoute = computed(() => Boolean(route.meta.public));

interface NavItem {
  label: string;
  to: string;
  group: string;
  icon: ActionIconName;
  permissions: Permission[];
  requiresInternalPrice?: boolean;
  badgeCount?: number;
  badgeTone?: string;
}

const NAV_MAP = computed<Record<Side, NavItem[]>>(() => {
  const badges = saas.workspaceSummary?.badges;
  const pendingBuyerOrders =
    badges?.pendingBuyerOrders ??
    saas.visibleOrders.filter((o) => o.status === 'pending_approval' || o.status === 'repriced').length;
  const pendingDeskRfqs =
    badges?.pendingDeskRfqs ??
    saas.rfqs.filter((r) => r.status === 'submitted' || r.status === 'inquiring').length;
  const pendingDeskOrders =
    badges?.pendingDeskOrders ??
    saas.orders.filter((o) => o.status === 'confirmed' || o.status === 'pending_approval').length;
  const pendingIssuerRfqs =
    badges?.pendingIssuerRfqs ??
    saas.visibleRfqs.filter((r) => r.issuerQuotes[0]?.status === 'pending').length;
  const pendingIssuerOrders =
    badges?.pendingIssuerOrders ??
    saas.visibleOrders.filter((o) => o.status === 'pending_last_look' || o.status === 'confirmed').length;

  return {
    buyer: [
      {label: '询价与每日报价', to: '/buyer/rfq', group: '交易与市场', icon: 'nav-rfq', permissions: ['rfq:read', 'daily:read']},
      {label: 'Tap-on 拼单市场', to: '/buyer/marketplace', group: '交易与市场', icon: 'nav-marketplace', permissions: ['marketplace:read']},
      {
        label: '订单与审批',
        to: '/buyer/orders',
        group: '交易与市场',
        icon: 'nav-orders',
        permissions: ['order:read'],
        badgeCount: pendingBuyerOrders,
        badgeTone: 'amber',
      },
      {label: '存续持仓', to: '/buyer/positions', group: '持仓与客户', icon: 'nav-lifecycle', permissions: ['lifecycle:read']},
      {label: '终端客户', to: '/buyer/clients', group: '持仓与客户', icon: 'nav-clients', permissions: ['client:read']},
      {label: '机构合约', to: '/buyer/contracts', group: '机构管理', icon: 'nav-contracts', permissions: ['contract:read', 'contract:manage']},
      {label: '机构用户', to: '/admin/users', group: '机构管理', icon: 'nav-users', permissions: ['user:read', 'user:manage']},
    ],
    desk: [
      {
        label: '询价交易台',
        to: '/desk/rfq',
        group: '交易与市场',
        icon: 'nav-rfq',
        permissions: ['rfq:read', 'daily:read'],
        badgeCount: pendingDeskRfqs,
        badgeTone: 'amber',
      },
      {label: 'Tap-on 拼单管理', to: '/desk/marketplace', group: '交易与市场', icon: 'nav-marketplace', permissions: ['marketplace:read']},
      {
        label: '订单风控',
        to: '/desk/orders',
        group: '交易与市场',
        icon: 'nav-orders',
        permissions: ['order:read'],
        badgeCount: pendingDeskOrders,
        badgeTone: 'teal',
      },
      {label: '存续观察', to: '/desk/lifecycle', group: '交易与市场', icon: 'nav-lifecycle', permissions: ['lifecycle:read']},
      {label: '收入返佣', to: '/desk/revenue', group: '财务与产品', icon: 'nav-revenue', permissions: ['finance:read'], requiresInternalPrice: true},
      {label: '参数字典', to: '/params', group: '财务与产品', icon: 'nav-params', permissions: ['catalog:read', 'catalog:manage']},
      {label: '产品定义', to: '/products', group: '财务与产品', icon: 'nav-products', permissions: ['catalog:read', 'catalog:manage']},
      {label: '机构准入', to: '/desk/orgs', group: '治理与审计', icon: 'nav-orgs', permissions: ['org:read', 'org:manage']},
      {label: '发行商管理', to: '/desk/issuers', group: '治理与审计', icon: 'nav-issuers', permissions: ['org:read', 'org:manage']},
      {label: '托管行管理', to: '/desk/custodians', group: '治理与审计', icon: 'nav-custodians', permissions: ['org:read', 'org:manage']},
      {label: '用户与审计', to: '/admin/users', group: '治理与审计', icon: 'nav-users', permissions: ['user:read', 'user:manage', 'audit:read']},
    ],
    issuer: [
      {
        label: '报价收件箱',
        to: '/issuer/rfq',
        group: '发行商工作台',
        icon: 'nav-rfq',
        permissions: ['rfq:read'],
        badgeCount: pendingIssuerRfqs,
        badgeTone: 'amber',
      },
      {
        label: 'Last Look 与发行',
        to: '/issuer/orders',
        group: '发行商工作台',
        icon: 'nav-orders',
        permissions: ['order:read'],
        badgeCount: pendingIssuerOrders,
        badgeTone: 'teal',
      },
      {label: '计算代理存续', to: '/issuer/lifecycle', group: '发行商工作台', icon: 'nav-lifecycle', permissions: ['lifecycle:read']},
      {label: '本行用户', to: '/admin/users', group: '机构管理', icon: 'nav-users', permissions: ['user:read', 'user:manage']},
    ],
  };
});

const flatNav = computed(() => {
  const user = auth.user;
  if (!user) return [];
  const buyerOrg = user.side === 'buyer' ? saas.currentBuyerOrg : undefined;
  return NAV_MAP.value[user.side].filter((item) => {
    if (!hasAnyPermission(user, item.permissions)) return false;
    if (item.requiresInternalPrice && !user.canViewInternalPrice) return false;
    if (user.side === 'buyer' && !orgCanAccessBuyerRoute(buyerOrg, item.to)) return false;
    return true;
  });
});

const groupedNav = computed(() => {
  const groups: Array<{title: string; items: NavItem[]}> = [];
  for (const item of flatNav.value) {
    let g = groups.find((x) => x.title === item.group);
    if (!g) {
      g = {title: item.group, items: []};
      groups.push(g);
    }
    g.items.push(item);
  }
  return groups;
});

const sideLabel = computed(() => {
  const s = auth.user?.side;
  return s === 'buyer' ? '买方 Buyer' : s === 'issuer' ? '发行商 Issuer' : '分销台 Desk';
});

const sideBadgeClass = computed(() => {
  const s = auth.user?.side;
  return s === 'buyer' ? 'teal' : s === 'issuer' ? 'indigo' : 'amber';
});

const currentTitle = computed(() => {
  if (route.path === '/security') return '账号安全与 2FA';
  if (route.path.startsWith('/products/')) return '产品条款编排';
  const hit = flatNav.value.find((item) => isRouteActive(item.to));
  return hit?.label || '工作台';
});

const bannerTitle = computed(() => {
  const u = auth.user;
  if (!u) return '';
  const sideText = u.side === 'buyer' ? '买方工作台' : u.side === 'issuer' ? '发行商工作台' : '分销台 Desk';
  return `${sideText} · ${u.orgName}（${u.roleName}）`;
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

const scopeShort = computed(() => {
  const u = auth.user;
  if (!u) return '';
  return {self: '仅名下客户', covered_orgs: '覆盖买方', org: '本机构', all: '全平台'}[u.dataScope];
});

const cleanDisplayName = computed(() => {
  const raw = auth.user?.displayName?.trim() || '';
  if (!raw) return '';
  // 去掉末尾诸如 "(机构管理员)" / "（平台管理员）" 的冗余角色括号，避免在侧边栏重复和截断
  return raw.replace(/\s*[（(][^()（）]+[)）]\s*$/, '').trim() || raw;
});

const userInitials = computed(() => {
  const name = cleanDisplayName.value;
  if (!name) return 'U';
  const parts = name.split(/\s+/).filter(Boolean);
  if (parts.length >= 2 && /^[A-Za-z]/.test(parts[0]) && /^[A-Za-z]/.test(parts[1])) {
    return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  }
  const clean = name.replace(/[^A-Za-z0-9\u4e00-\u9fa5]/g, '');
  if (/[\u4e00-\u9fa5]/.test(clean)) {
    return clean.slice(-2);
  }
  return clean.slice(0, 2).toUpperCase() || 'U';
});

const ROUTE_DESCRIPTIONS: Record<string, string> = {
  '/buyer/rfq': '面向多发行商询价与晨间报价的高密度工作台：支持多维筛选、行内多行比价、一键生成对客报价图片分享及自定义模板导出。',
  '/buyer/marketplace': '浏览分销台开放的 Tap-on 结构化票据拼单窗口，查看剩余额度与对客条款并一键跟单认购。',
  '/buyer/orders': '追踪本机构询价成交与拼单订单：覆盖内部审批、发行商 Last Look、定盘 Fixing、Final Term Sheet 与托管交割全进度。',
  '/buyer/positions': '集中管理存续期票据持仓：查看最新估值、敲入/敲出距离、观察日历、派息记录及提前赎回/到期交割状态。',
  '/buyer/clients': '维护本机构授权范围内的终端客户档案、风险评级与适当性（Suitability）校验记录。',
  '/buyer/contracts': '管理本机构与各出票发行商的自有直签合约及平台分销通道权限配置。',
  '/desk/rfq': '分销交易台核心报价撮合席位：向多发行商分发询价、核算加点与 UF、对比内部裸价并一键向买方释放对客价。',
  '/desk/marketplace': '发起并维护 Tap-on 拼单窗口，实时监控各买方跟单额度、截止时间与成团状态。',
  '/desk/orders': '跨三边订单风控与流转中心：处理通道复核、发行商重报转达、定盘录入、Final TS 与托管交割追踪。',
  '/desk/lifecycle': '跨机构存续期票据统一观察席位：跟踪每日观察事件、派息、敲出提前终止与实物交割。',
  '/desk/revenue': '按机构、发行商、产品结构与周期核算分销点差收入、Upfront Fee（UF）与渠道返佣明细。',
  '/desk/orgs': '管理买方机构准入、机构档案、风控授信额度与分销通道开通状态。',
  '/desk/issuers': '维护合作出票发行商信息、接口状态、授信敞口与支持的产品结构清单。',
  '/desk/custodians': '维护合作交收托管行信息、交割指令模板与对账通道配置。',
  '/params': '统一管理结构化票据参数字典（标的、观察频率、障碍类型、交割方式等），供产品定义复用。',
  '/products': '定义与编排结构化票据产品模板（FCN / AQ / DQ / ELN / Snowball 等）的条款字段与求解规则。',
  '/issuer/rfq': '发行商报价收件箱：查收发往本行的脱敏询价请求并及时提交有竞争力的机构裸价报价。',
  '/issuer/orders': '发行商执行与 Last Look 席位：确认订单成交、触发重报、录入 Fixing 定盘价、回传 ISIN 与 Final Term Sheet。',
  '/issuer/lifecycle': '计算代理人（Calculation Agent）存续维护：更新观察日表现、派息/敲出/敲入事件与到期交割结果。',
  '/admin/users': '管理权限范围内的组织用户、岗位角色、数据范围授权与操作审计日志。',
  '/security': '管理当前账号的登录密码、TOTP 双因素认证（2FA）及活跃会话安全。',
};

const currentRouteDesc = computed(() => {
  if (route.path.startsWith('/products/')) {
    return '可视化编排结构化票据产品模板的字段分组、校验规则、默认参数与求解目标。';
  }
  return ROUTE_DESCRIPTIONS[route.path] || '结构化票据三边分销机构工作台。';
});

const INTRO_STORAGE_KEY = 'spw_intro_seen_v1';
const introSeen = ref(typeof window !== 'undefined' && window.localStorage.getItem(INTRO_STORAGE_KEY) === '1');

function markIntroSeen() {
  if (!introSeen.value) {
    introSeen.value = true;
    try {
      window.localStorage.setItem(INTRO_STORAGE_KEY, '1');
    } catch {
      // ignore storage quota errors
    }
  }
}

const scopeBadge = computed(() => `数据范围: ${scopeShort.value}`);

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
.topbar-crumb {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
}

.topbar-title {
  font-size: 14px;
  color: var(--ink);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.topbar-info-btn {
  position: relative;
  width: 26px;
  height: 26px;
  border-radius: 50%;
  border: 1px solid var(--line);
  background: var(--card);
  color: var(--muted);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  flex-shrink: 0;
  transition: color 0.16s ease, border-color 0.16s ease, background-color 0.16s ease, transform 0.14s ease;
}

.topbar-info-btn:hover {
  color: var(--teal);
  border-color: var(--teal);
  background: var(--teal-soft);
  transform: translateY(-1px);
}

.topbar-info-btn:active {
  transform: scale(0.94);
}

.topbar-info-btn.has-pulse::after {
  content: '';
  position: absolute;
  top: -1px;
  right: -1px;
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: var(--teal);
  box-shadow: 0 0 0 2px var(--topbar-bg);
}

.info-pop-body {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.info-pop-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.info-pop-head strong {
  font-size: 14px;
  color: var(--ink);
}

.info-pop-desc {
  margin: 0;
  font-size: 12.5px;
  line-height: 1.6;
  color: var(--muted);
}

.info-pop-iso {
  padding: 9px 11px;
  border-radius: 10px;
  font-size: 11.5px;
  line-height: 1.5;
  background: var(--surface-2);
  color: var(--muted);
}

.info-pop-iso.buyer { background: var(--banner-buyer-bg); color: var(--banner-buyer-ink); }
.info-pop-iso.desk { background: var(--banner-desk-bg); color: var(--banner-desk-ink); }
.info-pop-iso.issuer { background: var(--banner-issuer-bg); color: var(--banner-issuer-ink); }

.info-pop-iso-title {
  display: flex;
  align-items: center;
  gap: 5px;
  font-weight: 600;
  margin-bottom: 4px;
}

.info-pop-iso p {
  margin: 0;
  opacity: 0.92;
}

.route-stage {
  flex: 1;
  min-width: 0;
}

.mobile-only {
  display: none;
}

@media (max-width: 1080px) {
  .topbar-crumb {
    display: none;
  }
  .mobile-only {
    display: inline-flex;
  }
}
</style>
