import {createApp} from 'vue';
import {createPinia} from 'pinia';
import ElementPlus from 'element-plus';
import zhCn from 'element-plus/es/locale/lang/zh-cn';
import 'element-plus/dist/index.css';
import 'element-plus/theme-chalk/dark/css-vars.css';
import App from './App.vue';
import {router} from './router';
import {registerUnauthorizedHandler} from './api/client';
import {useAuthStore} from './stores/auth';
import {useSaasStore} from './stores/saas';
import {useThemeStore} from './stores/theme';
import './styles.css';

const pinia = createPinia();
const app = createApp(App);
app.use(pinia).use(router).use(ElementPlus, {locale: zhCn});

// 挂载前即同步暗黑/浅色主题，避免闪烁
useThemeStore(pinia).init();

registerUnauthorizedHandler(() => {
  const auth = useAuthStore(pinia);
  const saas = useSaasStore(pinia);
  auth.clearAuth();
  saas.clearData();
  if (router.currentRoute.value.path !== '/login') {
    router.replace({path: '/login', query: {redirect: router.currentRoute.value.fullPath}});
  }
});

app.mount('#app');
