import {createRouter, createWebHistory} from 'vue-router';
import {ElMessage} from 'element-plus';
import {defaultHomeRouteForUser, hasAnyPermission, type Permission, type Side} from '@ec-desk/shared';
import {useAuthStore} from '@/stores/auth';
import LoginView from './views/auth/LoginView.vue';
import SecurityView from './views/auth/SecurityView.vue';
import UsersRolesView from './views/admin/UsersRolesView.vue';
import ParamList from './views/desk/catalog/ParamList.vue';
import ProductList from './views/desk/catalog/ProductList.vue';
import ProductEditor from './views/desk/catalog/ProductEditor.vue';
import BuyerRfqView from './views/buyer/BuyerRfqView.vue';
import BuyerMarketplaceView from './views/buyer/BuyerMarketplaceView.vue';
import BuyerOrdersView from './views/buyer/BuyerOrdersView.vue';
import BuyerPositionsView from './views/buyer/BuyerPositionsView.vue';
import BuyerClientsView from './views/buyer/BuyerClientsView.vue';
import BuyerContractsView from './views/buyer/BuyerContractsView.vue';
import DeskRfqView from './views/desk/DeskRfqView.vue';
import DeskMarketplaceView from './views/desk/DeskMarketplaceView.vue';
import DeskOrdersView from './views/desk/DeskOrdersView.vue';
import DeskLifecycleView from './views/desk/DeskLifecycleView.vue';
import DeskRevenueView from './views/desk/DeskRevenueView.vue';
import DeskOrgsView from './views/desk/DeskOrgsView.vue';
import DeskIssuersView from './views/desk/DeskIssuersView.vue';
import DeskCustodiansView from './views/desk/DeskCustodiansView.vue';
import IssuerRfqView from './views/issuer/IssuerRfqView.vue';
import IssuerOrdersView from './views/issuer/IssuerOrdersView.vue';
import IssuerLifecycleView from './views/issuer/IssuerLifecycleView.vue';

declare module 'vue-router' {
  interface RouteMeta {
    public?: boolean;
    side?: Side;
    permissions?: Permission[];
  }
}

export const router = createRouter({
  history: createWebHistory(),
  routes: [
    {path: '/login', component: LoginView, meta: {public: true}},
    {path: '/', redirect: '/login'},

    // 账号安全（所有登录用户可访问）
    {path: '/security', component: SecurityView},

    // 用户、岗位与审计管理（三边管理员 + 分销台合规审计）
    {path: '/admin/users', component: UsersRolesView, meta: {permissions: ['user:read', 'user:manage', 'audit:read']}},

    // 买方工作台
    {path: '/buyer/rfq', component: BuyerRfqView, meta: {side: 'buyer', permissions: ['rfq:read', 'daily:read']}},
    {path: '/buyer/marketplace', component: BuyerMarketplaceView, meta: {side: 'buyer', permissions: ['marketplace:read']}},
    {path: '/buyer/orders', component: BuyerOrdersView, meta: {side: 'buyer', permissions: ['order:read']}},
    {path: '/buyer/positions', component: BuyerPositionsView, meta: {side: 'buyer', permissions: ['lifecycle:read']}},
    {path: '/buyer/clients', component: BuyerClientsView, meta: {side: 'buyer', permissions: ['client:read']}},
    {path: '/buyer/contracts', component: BuyerContractsView, meta: {side: 'buyer', permissions: ['contract:read', 'contract:manage']}},

    // 分销台工作台（含产品与参数引擎）
    {path: '/desk/rfq', component: DeskRfqView, meta: {side: 'desk', permissions: ['rfq:read', 'daily:read']}},
    {path: '/desk/marketplace', component: DeskMarketplaceView, meta: {side: 'desk', permissions: ['marketplace:read']}},
    {path: '/desk/orders', component: DeskOrdersView, meta: {side: 'desk', permissions: ['order:read']}},
    {path: '/desk/lifecycle', component: DeskLifecycleView, meta: {side: 'desk', permissions: ['lifecycle:read']}},
    {path: '/desk/revenue', component: DeskRevenueView, meta: {side: 'desk', permissions: ['finance:read']}},
    {path: '/desk/orgs', component: DeskOrgsView, meta: {side: 'desk', permissions: ['org:read', 'org:manage']}},
    {path: '/desk/issuers', component: DeskIssuersView, meta: {side: 'desk', permissions: ['org:read', 'org:manage']}},
    {path: '/desk/custodians', component: DeskCustodiansView, meta: {side: 'desk', permissions: ['org:read', 'org:manage']}},
    {path: '/params', component: ParamList, meta: {side: 'desk', permissions: ['catalog:read', 'catalog:manage']}},
    {path: '/products', component: ProductList, meta: {side: 'desk', permissions: ['catalog:read', 'catalog:manage']}},
    {path: '/products/:id', component: ProductEditor, meta: {side: 'desk', permissions: ['catalog:read', 'catalog:manage']}},

    // 发行商工作台
    {path: '/issuer/rfq', component: IssuerRfqView, meta: {side: 'issuer', permissions: ['rfq:read']}},
    {path: '/issuer/orders', component: IssuerOrdersView, meta: {side: 'issuer', permissions: ['order:read']}},
    {path: '/issuer/lifecycle', component: IssuerLifecycleView, meta: {side: 'issuer', permissions: ['lifecycle:read']}},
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

  return true;
});
