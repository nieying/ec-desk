<template>
  <div class="stock-picker" data-testid="underlying-stock-picker">
    <el-select
      v-model="selectedSymbols"
      multiple
      filterable
      remote
      reserve-keyword
      allow-create
      default-first-option
      :disabled="disabled"
      :remote-method="handleSearch"
      :loading="loading"
      placeholder="输入股票代码、英文名或中文名搜索（如 NVDA / 英伟达 / 腾讯 / 0700）"
      style="width: 100%"
      @focus="onFocus"
    >
      <el-option
        v-for="item in options"
        :key="item.symbol"
        :label="item.symbol"
        :value="item.symbol"
      >
        <div class="stock-option-row">
          <div class="stock-option-left">
            <strong class="mono">{{ item.symbol }}</strong>
            <span class="stock-option-name">{{ item.zhName ? `${item.zhName} · ${item.name}` : item.name }}</span>
          </div>
          <div class="stock-option-right">
            <span class="badge" style="font-size: 10px">{{ item.exchange }}</span>
            <span v-if="item.price != null" class="mono" style="font-size: 12px; color: var(--teal)">
              {{ item.price }} {{ item.currency }}
            </span>
          </div>
        </div>
      </el-option>
    </el-select>

    <div v-if="selectedQuotes.length" class="stock-quote-strip">
      <span v-for="q in selectedQuotes" :key="q.symbol" class="stock-quote-pill">
        <strong class="mono">{{ q.symbol }}</strong>
        <span v-if="q.zhName" class="hint">{{ q.zhName }}</span>
        <span class="mono">{{ q.price }} {{ q.currency }}</span>
        <span
          v-if="q.changePct !== 0"
          class="mono"
          :style="{color: q.changePct > 0 ? '#0e6b5c' : '#b42318'}"
        >
          {{ q.changePct > 0 ? '+' : '' }}{{ q.changePct }}%
        </span>
      </span>
    </div>
  </div>
</template>

<script setup lang="ts">
import {computed, onMounted, ref, watch} from 'vue';
import type {StockQuote, StockSearchItem} from '@ec-desk/shared';
import {api} from '@/api/client';

const props = defineProps<{
  modelValue: string;
  disabled?: boolean;
}>();

const emit = defineEmits<{
  'update:modelValue': [value: string];
}>();

const loading = ref(false);
const options = ref<StockSearchItem[]>([]);
const quoteMap = ref<Record<string, StockQuote>>({});
let searchTimer: ReturnType<typeof setTimeout> | null = null;

function parseSymbols(raw: string): string[] {
  return String(raw || '')
    .split(/[,，;\s]+/)
    .map((s) => s.trim().toUpperCase())
    .filter(Boolean);
}

const selectedSymbols = computed<string[]>({
  get: () => parseSymbols(props.modelValue),
  set: (arr) => {
    const cleaned = Array.from(new Set(arr.map((s) => s.trim().toUpperCase()).filter(Boolean)));
    emit('update:modelValue', cleaned.join(', '));
  },
});

const selectedQuotes = computed(() =>
  selectedSymbols.value
    .map((sym) => quoteMap.value[sym])
    .filter((q): q is StockQuote => Boolean(q)),
);

async function fetchQuotesForSelected(syms: string[]) {
  const missing = syms.filter((s) => !quoteMap.value[s]);
  if (!missing.length) return;
  try {
    const res = await api.getMarketQuotes(missing);
    quoteMap.value = {...quoteMap.value, ...res};
  } catch {
    // ignore transient quote error
  }
}

async function runSearch(query: string) {
  loading.value = true;
  try {
    options.value = await api.searchStocks(query);
  } catch {
    options.value = [];
  } finally {
    loading.value = false;
  }
}

function handleSearch(query: string) {
  if (searchTimer) clearTimeout(searchTimer);
  searchTimer = setTimeout(() => {
    void runSearch(query);
  }, 200);
}

function onFocus() {
  if (!options.value.length) {
    void runSearch('');
  }
}

watch(
  selectedSymbols,
  (syms) => {
    if (syms.length) void fetchQuotesForSelected(syms);
  },
  {immediate: true},
);

onMounted(() => {
  void runSearch('');
});
</script>

<style scoped>
.stock-picker {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.stock-option-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  width: 100%;
}

.stock-option-left {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
}

.stock-option-name {
  font-size: 12px;
  color: var(--muted);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  max-width: 240px;
}

.stock-option-right {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-shrink: 0;
}

.stock-quote-strip {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.stock-quote-pill {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 2px 8px;
  border-radius: 999px;
  border: 1px solid var(--line);
  background: var(--bg-soft, rgba(148, 134, 114, 0.08));
  font-size: 11px;
}
</style>
