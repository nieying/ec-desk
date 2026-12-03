<template>
  <div class="page">
    <div class="page-head">
      <div>
        <button class="text-btn" type="button" @click="router.push('/products')">← 返回产品列表</button>
        <h1>{{ isNew ? '新建结构化产品' : form.name || '未命名产品' }}</h1>
        <p>在左侧勾选参数原子，中栏拖拽调整条款顺序并标记常用/进阶/可求解项，右侧实时预览买方询价单。</p>
      </div>
      <div v-if="canManage" class="actions">
        <button v-if="!isNew" class="text-btn danger" type="button" @click="remove">删除产品</button>
        <button class="solid" type="button" data-testid="save-product" @click="save">保存产品</button>
      </div>
    </div>

    <div class="identity">
      <label class="field"><span>产品代码</span><el-input v-model="form.code" :disabled="!canManage" data-testid="product-code" /></label>
      <label class="field"><span>产品名称</span><el-input v-model="form.name" :disabled="!canManage" data-testid="product-name" /></label>
      <label class="field">
        <span>产品分类</span>
        <el-select v-model="form.category" :disabled="!canManage" style="width: 100%">
          <el-option v-for="item in CATEGORIES" :key="item" :label="item" :value="item" />
        </el-select>
      </label>
    </div>

    <div class="studio">
      <aside class="palette">
        <h3>参数库</h3>
        <p class="hint">点击添加参数，再次点击移除。</p>
        <input v-model="keyword" class="search" placeholder="搜索参数…" />
        <div v-for="(label, key) in GROUP_LABEL" :key="key">
          <template v-if="grouped(key).length">
            <div class="group-label">{{ label }}</div>
            <div class="atom-cloud">
              <button
                v-for="param in grouped(key)"
                :key="param.id"
                type="button"
                class="atom"
                :class="{on: form.paramIds.includes(param.id)}"
                :disabled="!canManage"
                @click="toggle(param.id, !form.paramIds.includes(param.id))"
              >
                {{ param.title }}
              </button>
            </div>
          </template>
        </div>
      </aside>

      <section class="canvas">
        <h3>条款编排</h3>
        <p class="hint">已选 {{ selected.length }} 项 · 常用 {{ commonParams.length }} · 进阶 {{ advancedParams.length }}</p>
        <div
          v-for="(param, index) in selected"
          :key="param.id"
          class="clause"
          :class="{dragging: dragFrom === index, 'drop-target': dragOver === index && dragFrom !== index}"
          :data-testid="`clause-${param.key}`"
          @dragover.prevent="onDragOver(index)"
          @drop="onDrop(index)"
        >
          <span
            class="drag-handle"
            role="button"
            tabindex="0"
            :draggable="canManage"
            :aria-label="`拖拽 ${param.title}`"
            @dragstart="onDragStart(index, $event)"
            @dragend="onDragEnd"
          >⋮⋮</span>
          <div>
            <div class="clause-top">
              <div>
                <strong>{{ param.title }}</strong>
                <div class="key">{{ param.key }}<template v-if="param.suffix"> · {{ param.suffix }}</template></div>
              </div>
              <button
                type="button"
                class="solve-pill"
                :class="{on: form.quote.solveFor.includes(param.id)}"
                :disabled="!canManage"
                @click="toggleSolve(param.id, !form.quote.solveFor.includes(param.id))"
              >
                可求解
              </button>
            </div>
            <div class="role-switch">
              <button type="button" :disabled="!canManage" :class="{on: roleOf(param.id) === 'common'}" @click="setRole(param.id, 'common')">常用字段</button>
              <button type="button" :disabled="!canManage" :class="{on: roleOf(param.id) === 'advanced'}" @click="setRole(param.id, 'advanced')">进阶条款</button>
              <button type="button" :disabled="!canManage" :class="{on: roleOf(param.id) === 'none'}" @click="setRole(param.id, 'none')">不上询价单</button>
            </div>
          </div>
        </div>
        <div v-if="!selected.length" class="empty">尚未选择任何参数，请从左侧参数库点击添加。</div>
      </section>

      <aside class="ticket" data-testid="quote-preview">
        <h2>询价单实时预览</h2>
        <p class="hint">买方每次询价仅勾选一个求解项，由发行商回传该值。</p>
        <div class="solve-row">
          <button
            v-for="param in solveParams"
            :key="param.id"
            type="button"
            :class="{on: solvePick === param.id}"
            :data-testid="param.id === solveParams[0]?.id ? 'solve-for' : undefined"
            @click="solvePick = param.id"
          >
            {{ labelOf(param) }}
          </button>
        </div>
        <QuoteField
          v-for="param in commonParams"
          :key="param.id"
          :param="param"
          :label="labelOf(param)"
          :placeholder="placeholderOf(param)"
          :hint="hintOf(param)"
          :disabled="param.id === solvePick"
          :required="param.id !== solvePick"
          v-model="preview[param.id]"
          v-model:bool="boolPreview[param.id]"
        />
        <details v-if="advancedParams.length" class="advanced-block">
          <summary>进阶条款 ({{ advancedParams.length }})</summary>
          <QuoteField
            v-for="param in advancedParams"
            :key="param.id"
            :param="param"
            :label="labelOf(param)"
            :placeholder="placeholderOf(param)"
            :hint="hintOf(param)"
            :disabled="param.id === solvePick"
            :required="false"
            v-model="preview[param.id]"
            v-model:bool="boolPreview[param.id]"
          />
        </details>
        <div v-if="!commonParams.length && !solveParams.length" class="empty">尚未配置询价单字段。</div>
      </aside>
    </div>
  </div>
</template>

<script setup lang="ts">
import {computed, reactive, ref, watch} from 'vue';
import {useRoute, useRouter} from 'vue-router';
import {ElMessage} from 'element-plus';
import QuoteField from '@/components/QuoteField.vue';
import {useAuthStore} from '@/stores/auth';
import {useCatalog} from '@/stores/catalog';
import {CATEGORIES, emptyQuote, GROUP_LABEL, type ParamAtom, type ParamGroup, type ProductDef} from '@ec-desk/shared';

const route = useRoute();
const router = useRouter();
const auth = useAuthStore();
const catalog = useCatalog();
const canManage = computed(() => auth.can('catalog:manage'));
const keyword = ref('');
const solvePick = ref('');
const dragFrom = ref<number | null>(null);
const dragOver = ref<number | null>(null);
const preview = reactive<Record<string, string>>({});
const boolPreview = reactive<Record<string, boolean>>({});

const isNew = computed(() => route.params.id === 'new');
const form = reactive<ProductDef>({
  id: '',
  code: '',
  name: '',
  category: 'Notes',
  paramIds: [],
  quote: emptyQuote(),
  custom: true,
});

const selected = computed(() =>
  form.paramIds
    .map((id) => catalog.params.find((item) => item.id === id))
    .filter((item): item is ParamAtom => !!item),
);

function paramsOf(ids: string[]) {
  return selected.value.filter((item) => ids.includes(item.id));
}

const commonParams = computed(() => paramsOf(form.quote.common));
const advancedParams = computed(() => paramsOf(form.quote.advanced));
const solveParams = computed(() => paramsOf(form.quote.solveFor));

function roleOf(id: string) {
  if (form.quote.common.includes(id)) return 'common';
  if (form.quote.advanced.includes(id)) return 'advanced';
  return 'none';
}

function setRole(id: string, role: string | number | boolean | undefined) {
  if (!canManage.value) return;
  form.quote.common = form.quote.common.filter((item) => item !== id);
  form.quote.advanced = form.quote.advanced.filter((item) => item !== id);
  if (role === 'common') form.quote.common.push(id);
  if (role === 'advanced') form.quote.advanced.push(id);
  if (role === 'none') form.quote.solveFor = form.quote.solveFor.filter((item) => item !== id);
}

function toggleSolve(id: string, checked: boolean) {
  if (!canManage.value) return;
  if (checked) {
    if (!form.quote.solveFor.includes(id)) form.quote.solveFor.push(id);
    if (roleOf(id) === 'none') setRole(id, 'common');
  } else {
    form.quote.solveFor = form.quote.solveFor.filter((item) => item !== id);
  }
}

function grouped(group: ParamGroup) {
  return catalog.params.filter((item) => {
    if (item.group !== group) return false;
    const text = `${item.title} ${item.key}`.toLowerCase();
    return !keyword.value || text.includes(keyword.value.toLowerCase());
  });
}

function toggle(id: string, checked: boolean | string | number) {
  if (!canManage.value) return;
  if (checked) {
    if (!form.paramIds.includes(id)) form.paramIds.push(id);
  } else {
    form.paramIds = form.paramIds.filter((item) => item !== id);
    setRole(id, 'none');
  }
}

function onDragStart(index: number, event: DragEvent) {
  if (!canManage.value) return;
  dragFrom.value = index;
  event.dataTransfer?.setData('text/plain', String(index));
  if (event.dataTransfer) event.dataTransfer.effectAllowed = 'move';
}

function onDragOver(index: number) {
  if (dragFrom.value === null) return;
  dragOver.value = index;
}

function onDrop(index: number) {
  const from = dragFrom.value;
  if (from === null || from === index) {
    onDragEnd();
    return;
  }
  const [item] = form.paramIds.splice(from, 1);
  if (item) form.paramIds.splice(index, 0, item);
  onDragEnd();
}

function onDragEnd() {
  dragFrom.value = null;
  dragOver.value = null;
}

function labelOf(param: ParamAtom) {
  return param.suffix ? `${param.title} (${param.suffix})` : param.title;
}

function placeholderOf(param: ParamAtom) {
  if (param.id === solvePick.value) return '待发行商报价';
  if (param.valueType === 'array') return '多个标的用逗号分隔';
  return '';
}

function hintOf(param: ParamAtom) {
  if (param.key === 'ki') return '当 KI Type 为 AKI 或 EKI 时必填';
  if (param.key === 'leverage') return '仅杠杆结构填写';
  if (param.key === 'upperBarrier') return '适用于 Bullish / TwinWin';
  if (param.key === 'lowerBarrier') return '适用于 Bearish / TwinWin';
  if (param.key === 'floorCoupon') return '当保底票息为 Yes 时填写';
  if (param.key === 'fixedRatePA') return '适用于固定利率结构';
  if (param.key === 'spreadPA') return '适用于浮动利率结构';
  return '';
}

function blankProduct(): ProductDef {
  return {id: '', code: '', name: '', category: 'Notes', paramIds: [], quote: emptyQuote(), custom: true};
}

function load() {
  solvePick.value = '';
  if (isNew.value) {
    Object.assign(form, blankProduct());
    return;
  }
  const current = catalog.products.find((item) => item.id === route.params.id);
  if (!current) {
    router.replace('/products');
    return;
  }
  const copy = JSON.parse(JSON.stringify(current)) as ProductDef;
  if (!copy.quote) copy.quote = emptyQuote();
  Object.assign(form, copy);
  selected.value.forEach((param) => {
    preview[param.id] = param.defaultValue;
    boolPreview[param.id] = param.defaultValue === 'yes';
  });
  solvePick.value = form.quote.solveFor[0] ?? '';
}

async function save() {
  if (!form.code.trim() || !form.name.trim()) {
    ElMessage.error('产品代码和名称为必填项');
    return;
  }
  if (!form.paramIds.length) {
    ElMessage.error('请至少选择一个参数');
    return;
  }
  if (!form.id) form.id = `custom-prod-${Date.now()}`;
  try {
    await catalog.saveProduct(JSON.parse(JSON.stringify(form)));
    ElMessage.success('产品定义已保存');
    router.push(`/products/${form.id}`);
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : '保存失败');
  }
}

async function remove() {
  try {
    await catalog.removeProduct(form.id);
    ElMessage.success('产品已删除');
    router.push('/products');
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : '删除失败');
  }
}

watch(() => route.params.id, load, {immediate: true});
watch(
  () => form.quote.solveFor.join(','),
  () => {
    if (!form.quote.solveFor.includes(solvePick.value)) solvePick.value = form.quote.solveFor[0] ?? '';
  },
);
</script>
