<template>
  <div class="page">
    <div class="page-head">
      <div>
        <h1>产品参数字典</h1>
        <p>每个参数作为独立原子定义（含类型、单位、枚举与校验规则）；结构化产品仅引用这些参数而不重复拥有字段。</p>
      </div>
      <div v-if="auth.can('catalog:manage')" class="actions">
        <button class="ghost" type="button" @click="reset">恢复默认字典</button>
        <button class="solid" type="button" data-testid="new-param" @click="create">+ 新增参数</button>
      </div>
    </div>

    <div class="dictionary">
      <aside class="group-rail">
        <button type="button" :class="{on: group === ''}" @click="group = ''">
          <span>全部分组</span><span>{{ catalog.params.length }}</span>
        </button>
        <button
          v-for="(label, key) in GROUP_LABEL"
          :key="key"
          type="button"
          :class="{on: group === key}"
          @click="group = key"
        >
          <span>{{ label }}</span><span>{{ countGroup(key) }}</span>
        </button>
      </aside>
      <div class="dict-main">
        <input v-model="keyword" class="search" placeholder="搜索参数名称或 Key（如 strike / coupon / barrier）" />
        <button
          v-for="row in rows"
          :key="row.id"
          type="button"
          class="entry"
          :class="{active: open && draft.id === row.id}"
          @click="edit(row)"
        >
          <span>
            <strong>{{ row.title }}</strong>
            <em>{{ GROUP_LABEL[row.group] }}</em>
          </span>
          <span class="key">{{ row.key }}</span>
          <span class="chip teal">{{ row.valueType }}<template v-if="row.suffix"> · {{ row.suffix }}</template></span>
          <span class="chips">
            <span v-for="option in row.options.slice(0, 4)" :key="option.value" class="chip">{{ option.label }}</span>
            <span v-if="row.options.length > 4" class="chip">+{{ row.options.length - 4 }}</span>
            <span v-if="row.custom" class="chip custom">自定义</span>
            <span v-if="!row.options.length && row.defaultValue" class="chip">默认 {{ row.defaultValue }}</span>
          </span>
        </button>
        <div v-if="!rows.length" class="card-panel empty">未找到匹配的参数定义</div>
      </div>
    </div>

    <div v-if="open" class="sheet-backdrop" @click="open = false"></div>
    <aside v-if="open" class="sheet">
      <h2>{{ draft.id ? (canManage ? '编辑参数定义' : '查看参数定义') : '新增参数定义' }}</h2>
      <label class="field"><span>显示名称</span><el-input v-model="draft.title" :disabled="!canManage" data-testid="param-title" /></label>
      <label class="field"><span>参数 Key</span><el-input v-model="draft.key" :disabled="!canManage" data-testid="param-key" /></label>
      <label class="field"><span>后端映射字段</span><el-input v-model="draft.backendKey" :disabled="!canManage" /></label>
      <div class="form-grid-2">
        <label class="field">
          <span>所属分组</span>
          <el-select v-model="draft.group" :disabled="!canManage" style="width: 100%">
            <el-option v-for="(label, key) in GROUP_LABEL" :key="key" :label="label" :value="key" />
          </el-select>
        </label>
        <label class="field">
          <span>值类型</span>
          <el-select v-model="draft.valueType" :disabled="!canManage" style="width: 100%">
            <el-option v-for="item in valueTypes" :key="item" :label="item" :value="item" />
          </el-select>
        </label>
      </div>
      <div class="form-grid-2">
        <label class="field"><span>单位后缀</span><el-input v-model="draft.suffix" :disabled="!canManage" placeholder="% / m / bp" /></label>
        <label class="field">
          <span>校验格式</span>
          <el-select v-model="draft.pattern" :disabled="!canManage" clearable placeholder="不限制" style="width: 100%">
            <el-option label="两位小数 (float2)" value="float2" />
            <el-option label="整数 (int)" value="int" />
            <el-option label="日期 (date)" value="date" />
          </el-select>
        </label>
      </div>
      <label class="field"><span>默认值</span><el-input v-model="draft.defaultValue" :disabled="!canManage" /></label>
      <div class="field">
        <span>枚举选项</span>
        <div v-for="(option, index) in draft.options" :key="index" class="enum-row">
          <el-input v-model="option.value" :disabled="!canManage" placeholder="值" />
          <el-input v-model="option.label" :disabled="!canManage" placeholder="显示文本" />
          <button v-if="canManage" class="text-btn danger" type="button" @click="draft.options.splice(index, 1)">删除</button>
        </div>
        <button v-if="canManage" class="ghost btn-sm" type="button" data-testid="add-enum" @click="draft.options.push({value: '', label: ''})">
          + 添加枚举项
        </button>
      </div>
      <div class="sheet-actions">
        <button v-if="draft.id && canManage" class="text-btn danger" type="button" @click="remove">删除参数</button>
        <span v-else></span>
        <div class="actions">
          <button class="ghost" type="button" @click="open = false">关闭</button>
          <button v-if="canManage" class="solid" type="button" data-testid="save-param" @click="save">保存参数</button>
        </div>
      </div>
    </aside>
  </div>
</template>

<script setup lang="ts">
import {computed, reactive, ref} from 'vue';
import {ElMessage} from 'element-plus';
import {useAuthStore} from '@/stores/auth';
import {useCatalog} from '@/stores/catalog';
import {GROUP_LABEL, type ParamAtom, type ParamGroup, type ParamValueType} from '@ec-desk/shared';

const auth = useAuthStore();
const catalog = useCatalog();
const canManage = computed(() => auth.can('catalog:manage'));
const keyword = ref('');
const group = ref<ParamGroup | ''>('');
const open = ref(false);
const valueTypes: ParamValueType[] = ['string', 'number', 'date', 'array', 'boolean'];

const empty = (): ParamAtom => ({
  id: '',
  key: '',
  backendKey: '',
  title: '',
  group: 'price',
  valueType: 'string',
  options: [],
  suffix: '',
  pattern: '',
  defaultValue: '',
  custom: true,
});

const draft = reactive<ParamAtom>(empty());
let ignoreRowClick = false;
const rows = computed(() =>
  catalog.params.filter((item) => {
    const text = `${item.title} ${item.key}`.toLowerCase();
    const matchText = !keyword.value || text.includes(keyword.value.toLowerCase());
    const matchGroup = !group.value || item.group === group.value;
    return matchText && matchGroup;
  }),
);

function countGroup(key: ParamGroup) {
  return catalog.params.filter((item) => item.group === key).length;
}

function fill(source: ParamAtom) {
  Object.assign(draft, JSON.parse(JSON.stringify(source)));
}

function create() {
  fill(empty());
  open.value = true;
}

function edit(row: ParamAtom) {
  if (ignoreRowClick) return;
  fill(row);
  open.value = true;
}

async function save() {
  if (!draft.title.trim() || !draft.key.trim()) {
    ElMessage.error('参数名称和 Key 为必填项');
    return;
  }
  draft.options = draft.options.filter((item) => item.value && item.label);
  if (!draft.backendKey) draft.backendKey = draft.key;
  if (!draft.id) draft.id = `custom-${Date.now()}`;
  try {
    await catalog.saveParam(JSON.parse(JSON.stringify(draft)));
    ignoreRowClick = true;
    open.value = false;
    window.setTimeout(() => {
      ignoreRowClick = false;
    }, 400);
    ElMessage.success('参数定义已保存');
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : '保存失败');
  }
}

async function remove() {
  try {
    await catalog.removeParam(draft.id);
    open.value = false;
    ElMessage.success('参数已删除');
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : '删除失败');
  }
}

async function reset() {
  try {
    await catalog.reset();
    ElMessage.success('已恢复默认参数字典');
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : '恢复失败');
  }
}
</script>
