import {onMounted, onScopeDispose, reactive, ref, watch, type Ref} from 'vue';

export type PagedResult<T, S> = {
  items: T[];
  total: number;
  page?: number;
  pageSize?: number;
  stats: S;
};

/**
 * 三边台账共用的服务端分页状态机。
 * 视图只负责提供 queryFn 与筛选依赖，组件层可挂 ServerPaginationBar。
 */
export function useServerPagedList<T, S extends object>(options: {
  initialStats: S;
  pageSize?: number;
  /** 筛选变化时自动重置到第 1 页并重拉 */
  watchSources?: Array<Ref<unknown> | (() => unknown)>;
  queryFn: (params: {page: number; pageSize: number}) => Promise<PagedResult<T, S>>;
  fallbackItems?: () => T[];
}) {
  const loading = ref(false);
  const error = ref('');
  const page = ref(1);
  const pageSize = ref(options.pageSize ?? 20);
  const total = ref(0);
  const items = ref<T[]>([]) as Ref<T[]>;
  const stats = reactive({...options.initialStats}) as S;
  let keywordDebounceTimer: ReturnType<typeof setTimeout> | null = null;
  let version = 0;
  let disposed = false;

  async function fetchPage() {
    if (disposed) return;
    if (clearDebounce()) page.value = 1;
    const request = ++version;
    const pagination = {page: page.value, pageSize: pageSize.value};
    loading.value = true;
    error.value = '';
    try {
      const res = await options.queryFn(pagination);
      if (request !== version) return;
      const nextSize = res.pageSize ?? pagination.pageSize;
      const lastPage = Math.max(1, Math.ceil(res.total / nextSize));
      const resultPage = res.page ?? pagination.page;
      pageSize.value = nextSize;
      if (resultPage > lastPage) {
        page.value = lastPage;
        await fetchPage();
        return;
      }
      page.value = resultPage;
      items.value = res.items;
      total.value = res.total;
      Object.assign(stats, res.stats);
    } catch (reason) {
      if (request !== version) return;
      error.value = reason instanceof Error ? reason.message : '台账加载失败';
      items.value = options.fallbackItems?.() || [];
      total.value = items.value.length;
      Object.assign(stats, options.initialStats);
    } finally {
      if (request === version) loading.value = false;
    }
  }

  function clearDebounce() {
    if (keywordDebounceTimer === null) return false;
    clearTimeout(keywordDebounceTimer);
    keywordDebounceTimer = null;
    return true;
  }

  function resetAndFetch() {
    clearDebounce();
    page.value = 1;
    void fetchPage();
  }

  /** 关键词输入防抖（默认 300ms） */
  function debounceFetch(ms = 300) {
    clearDebounce();
    version++;
    loading.value = true;
    error.value = '';
    keywordDebounceTimer = setTimeout(() => resetAndFetch(), ms);
  }

  if (options.watchSources?.length) {
    watch(options.watchSources, () => resetAndFetch());
  }

  onMounted(() => {
    void fetchPage();
  });
  onScopeDispose(() => {
    disposed = true;
    version++;
    clearDebounce();
  });

  return {
    loading,
    error,
    page,
    pageSize,
    total,
    items,
    stats,
    fetchPage,
    resetAndFetch,
    debounceFetch,
  };
}
