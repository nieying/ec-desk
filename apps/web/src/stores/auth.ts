import {defineStore} from 'pinia';
import {
  defaultHomeRouteForUser,
  hasAnyPermission,
  hasPermission,
  type AuthUser,
  type LoginResponse,
  type Permission,
} from '@ec-desk/shared';
import {api, setAccessToken} from '@/api/client';

interface AuthState {
  user: AuthUser | null;
  initialized: boolean;
  loading: boolean;
}

let initPromise: Promise<void> | null = null;

export const useAuthStore = defineStore('auth', {
  state: (): AuthState => ({
    user: null,
    initialized: false,
    loading: false,
  }),
  getters: {
    isAuthenticated: (state) => Boolean(state.user),
    homeRoute: (state) => (state.user ? defaultHomeRouteForUser(state.user) : '/login'),
  },
  actions: {
    can(perm: Permission): boolean {
      return hasPermission(this.user, perm);
    },
    canAny(perms: Permission[]): boolean {
      return hasAnyPermission(this.user, perms);
    },

    /** 页面刷新时静默使用 HttpOnly Refresh Cookie 恢复会话 */
    async init() {
      if (this.initialized) return;
      if (!initPromise) {
        initPromise = (async () => {
          this.loading = true;
          try {
            const data = await api.refresh();
            setAccessToken(data.accessToken);
            this.user = data.user;
          } catch {
            setAccessToken(null);
            this.user = null;
          } finally {
            this.initialized = true;
            this.loading = false;
            initPromise = null;
          }
        })();
      }
      await initPromise;
    },

    async login(body: {
      email: string;
      password?: string;
      totpCode?: string;
      challengeToken?: string;
    }): Promise<LoginResponse> {
      const res = await api.login(body);
      if (res.status === 'authenticated' && res.accessToken && res.user) {
        setAccessToken(res.accessToken);
        this.user = res.user;
        this.initialized = true;
      }
      return res;
    },

    setUser(user: AuthUser) {
      this.user = user;
    },

    clearAuth() {
      setAccessToken(null);
      this.user = null;
    },

    async logout() {
      try {
        await api.logout();
      } finally {
        this.clearAuth();
      }
    },
  },
});
