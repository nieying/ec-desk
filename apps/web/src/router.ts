import {createRouter, createWebHistory} from 'vue-router';
import {ElMessage} from 'element-plus';
import {
  defaultHomeRouteForUser,
  hasAnyPermission,
  orgCanAccessBuyerRoute,
  type Permission,
  type Side,
} from '@ec-desk/shared';
import {useAuthStore} from '@/stores/auth';
import {useSaasStore} from '@/stores/saas';

declare module 'vue-router' {
  interface RouteMeta {
    public?: boolean;
    side?: Side;
    permissions?: Permission[];
    requiresInternalPrice?: boolean;
  }
}

/** 按业务边懒加载：买方用户不会下载 Desk/Issuer 视图 chunk */
export const router = createRouter({
  history: createWebHistory(),
  routes: [
    {
      path: '/login',
      component: () => import('./views/auth/LoginView.vue'),
      meta: {public: true},
    },
    {path: '/', redirect: '/login'},

    // 账号安全（所有登录用户可访问）
    {
      path: '/security',
      component: () => import('./views/auth/SecurityView.vue'),
    },

    // 用户、岗位与审计管理（三边管理员 + 分销台合规审计）
    {
      path: '/admin/users',
      component: () => import('./views/admin/UsersRolesView.vue'),
      meta: {permissions: ['user:read', 'user:manage', 'audit:read']},
    },

    // 买方工作台
    {
      path: '/buyer/rfq',
      component: () => import('./views/buyer/BuyerRfqView.vue'),
      meta: {side: 'buyer', permissions: ['rfq:read', 'daily:read']},
    },
    {
      path: '/buyer/marketplace',
      component: () => import('./views/buyer/BuyerMarketplaceView.vue'),
      meta: {side: 'buyer', permissions: ['marketplace:read']},
    },
    {
      path: '/buyer/orders',
      component: () => import('./views/buyer/BuyerOrdersView.vue'),
      meta: {side: 'buyer', permissions: ['order:read']},
    },
    {
      path: '/buyer/positions',
      component: () => import('./views/buyer/BuyerPositionsView.vue'),
      meta: {side: 'buyer', permissions: ['lifecycle:read']},
    },
    {
      path: '/buyer/clients',
      component: () => import('./views/buyer/BuyerClientsView.vue'),
      meta: {side: 'buyer', permissions: ['client:read']},
    },
    {
      path: '/buyer/contracts',
      component: () => import('./views/buyer/BuyerContractsView.vue'),
      meta: {side: 'buyer', permissions: ['contract:read', 'contract:manage']},
    },

    // 分销台工作台（含产品与参数引擎）
    {
      path: '/desk/rfq',
      component: () => import('./views/desk/DeskRfqView.vue'),
      meta: {side: 'desk', permissions: ['rfq:read', 'daily:read']},
    },
    {
      path: '/desk/marketplace',
      component: () => import('./views/desk/DeskMarketplaceView.vue'),
      meta: {side: 'desk', permissions: ['marketplace:read']},
    },
    {
      path: '/desk/orders',
      component: () => import('./views/desk/DeskOrdersView.vue'),
      meta: {side: 'desk', permissions: ['order:read']},
    },
    {
      path: '/desk/lifecycle',
      component: () => import('./views/desk/DeskLifecycleView.vue'),
      meta: {side: 'desk', permissions: ['lifecycle:read']},
    },
    {
      path: '/desk/revenue',
      component: () => import('./views/desk/DeskRevenueView.vue'),
      meta: {side: 'desk', permissions: ['finance:read'], requiresInternalPrice: true},
    },
    {
      path: '/desk/orgs',
      component: () => import('./views/desk/DeskOrgsView.vue'),
      meta: {side: 'desk', permissions: ['org:read', 'org:manage']},
    },
    {
      path: '/desk/issuers',
      component: () => import('./views/desk/DeskIssuersView.vue'),
      meta: {side: 'desk', permissions: ['org:read', 'org:manage']},
    },
    {
      path: '/desk/custodians',
      component: () => import('./views/desk/DeskCustodiansView.vue'),
      meta: {side: 'desk', permissions: ['org:read', 'org:manage']},
    },
    {
      path: '/params',
      component: () => import('./views/desk/catalog/ParamList.vue'),
      meta: {side: 'desk', permissions: ['catalog:read', 'catalog:manage']},
    },
    {
      path: '/products',
      component: () => import('./views/desk/catalog/ProductList.vue'),
      meta: {side: 'desk', permissions: ['catalog:read', 'catalog:manage']},
    },
    {
      path: '/products/:id',
      component: () => import('./views/desk/catalog/ProductEditor.vue'),
      meta: {side: 'desk', permissions: ['catalog:read', 'catalog:manage']},
    },

    // 发行商工作台
    {
      path: '/issuer/rfq',
      component: () => import('./views/issuer/IssuerRfqView.vue'),
      meta: {side: 'issuer', permissions: ['rfq:read']},
    },
    {
      path: '/issuer/orders',
      component: () => import('./views/issuer/IssuerOrdersView.vue'),
      meta: {side: 'issuer', permissions: ['order:read']},
    },
    {
      path: '/issuer/lifecycle',
      component: () => import('./views/issuer/IssuerLifecycleView.vue'),
      meta: {side: 'issuer', permissions: ['lifecycle:read']},
    },
  ],
});

router.beforeEach(async (to) => {
  const auth = useAuthStore();
  if (!auth.initialized) {
    await auth.init();
  }

  if (to.meta.public) {
    if (auth.user && to.path === '/login') {
      return auth.user.mustChangePassword ? '/security' : defaultHomeRouteForUser(auth.user);
    }
    return true;
  }

  if (!auth.user) {
    return {path: '/login', query: to.fullPath && to.fullPath !== '/' ? {redirect: to.fullPath} : undefined};
  }

  // 首次登录或重置密码后强制先改密
  if (auth.user.mustChangePassword && to.path !== '/security') {
    ElMessage.warning('请先修改初始密码后再使用业务功能');
    return '/security';
  }

  // 业务边与岗位权限拦截
  if (to.meta.side && to.meta.side !== auth.user.side) {
    ElMessage.error('无权访问其他业务边工作台');
    return defaultHomeRouteForUser(auth.user);
  }
  if (to.meta.permissions?.length && !hasAnyPermission(auth.user, to.meta.permissions)) {
    ElMessage.error(`当前岗位（${auth.user.roleName}）无权访问该页面`);
    return defaultHomeRouteForUser(auth.user);
  }
  if (to.meta.requiresInternalPrice && !auth.user.canViewInternalPrice) {
    ElMessage.error('查看收入返佣需要内部价格权限');
    return defaultHomeRouteForUser(auth.user);
  }

  if (auth.user.side === 'buyer') {
    const saas = useSaasStore();
    // 直链刷新时 beforeEach 可能早于 App watch 的 bootstrap，先拉齐机构模块配置
    await saas.ensureWorkspaceLoaded();
    const buyerOrg = saas.currentBuyerOrg;
    if (!orgCanAccessBuyerRoute(buyerOrg, to.path)) {
      ElMessage.error('本机构未开通该业务模块');
      return defaultHomeRouteForUser(auth.user, buyerOrg);
    }
  }

  return true;
});
