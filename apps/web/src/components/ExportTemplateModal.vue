<template>
  <el-dialog
    :model-value="open"
    width="min(980px, 95vw)"
    top="3vh"
    destroy-on-close
    @update:model-value="emit('update:open', $event)"
  >
    <template #header>
      <div class="et-head">
        <div>
          <div class="et-title">自定义模板导出 · {{ module === 'rfq' ? '询价报价台账' : '交易订单台账' }}</div>
          <div class="et-sub">
            自由勾选导出字段、鼠标拖拽排序、自定义表头名称，并保存为个人或机构共享模板（Excel / CSV）
          </div>
        </div>
        <span class="et-scope-pill">
          {{ exportScope === 'selected' ? `将导出已勾选 ${selectedCount} 条` : `将导出当前筛选 ${totalFilteredCount ?? '全部'} 条` }}
        </span>
      </div>
    </template>

    <div v-loading="loading" class="et-body">
      <!-- 顶部：模板管理 + 导出范围与格式 -->
      <div class="et-toolbar">
        <div class="et-tpl-bar">
          <span class="et-bar-lbl">导出模板</span>
          <el-select
            v-model="activeTemplateKey"
            size="small"
            class="et-tpl-select"
            placeholder="选择内置预设或已保存模板"
            @change="applySelectedTemplate"
          >
            <el-option-group v-if="savedTemplates.length" label="已保存模板（个人 / 机构共享）">
              <el-option
                v-for="tpl in savedTemplates"
                :key="tpl.id"
                :label="`${tpl.name}${tpl.isDefault ? ' ★默认' : ''}${tpl.scope === 'org' ? ' [机构]' : ' [个人]'}`"
                :value="`saved:${tpl.id}`"
              />
            </el-option-group>
            <el-option-group label="系统推荐预设">
              <el-option
                v-for="preset in presets"
                :key="preset.id"
                :label="`${preset.name}（系统预设 · ${preset.columns.length} 列）`"
                :value="`preset:${preset.id}`"
              />
            </el-option-group>
          </el-select>

          <el-button size="small" @click="openSaveDialog(false)">
            {{ activeSavedTemplate ? '更新当前模板' : '保存为新模板' }}
          </el-button>
          <el-button v-if="activeSavedTemplate" size="small" @click="openSaveDialog(true)">另存为</el-button>
          <el-button
            v-if="activeSavedTemplate && !activeSavedTemplate.isDefault"
            size="small"
            @click="setAsDefaultTemplate"
          >
            设为默认
          </el-button>
          <el-button
            v-if="activeSavedTemplate"
            size="small"
            type="danger"
            plain
            @click="deleteCurrentTemplate"
          >
            删除
          </el-button>
        </div>

        <div class="et-format-bar">
          <div class="et-seg">
            <span class="et-bar-lbl">导出范围</span>
            <el-radio-group v-model="exportScope" size="small">
              <el-radio-button value="filtered">
                当前筛选全部{{ totalFilteredCount !== undefined ? ` (${totalFilteredCount})` : '' }}
              </el-radio-button>
              <el-radio-button value="selected" :disabled="selectedCount === 0">
                仅勾选 ({{ selectedCount }})
              </el-radio-button>
            </el-radio-group>
          </div>
          <div class="et-seg">
            <span class="et-bar-lbl">文件格式</span>
            <el-radio-group v-model="format" size="small">
              <el-radio-button value="xlsx">Excel (.xlsx)</el-radio-button>
              <el-radio-button value="csv">CSV (.csv)</el-radio-button>
            </el-radio-group>
          </div>
        </div>
      </div>

      <!-- 双栏：左字段池 / 右拖拽排序已选列 -->
      <div class="et-dual">
        <!-- 左栏：可用字段池 -->
        <div class="et-panel">
          <div class="et-panel-head">
            <strong>可选字段池（{{ filteredAvailableFields.length }}）</strong>
            <div class="et-pool-actions">
              <el-button size="small" link type="primary" @click="selectAllFiltered">全选当前</el-button>
              <el-button size="small" link @click="clearAllColumns">清空已选</el-button>
            </div>
          </div>

          <div class="et-pool-filters">
            <el-input
              v-model="fieldSearch"
              size="small"
              clearable
              placeholder="搜索字段名或分组…"
            />
            <div class="et-group-chips">
              <button
                type="button"
                class="et-chip"
                :class="{active: activeGroup === 'all'}"
                @click="activeGroup = 'all'"
              >
                全部
              </button>
              <button
                v-for="g in fieldGroups"
                :key="g"
                type="button"
                class="et-chip"
                :class="{active: activeGroup === g}"
                @click="activeGroup = g"
              >
                {{ g }}
              </button>
            </div>
          </div>

          <div class="et-field-list">
            <div
              v-for="f in filteredAvailableFields"
              :key="f.key"
              class="et-field-item"
              :class="{selected: isSelected(f.key)}"
              @click="toggleField(f)"
            >
              <div class="et-field-left">
                <span class="et-checkbox" :class="{checked: isSelected(f.key)}">
                  {{ isSelected(f.key) ? '✓' : '' }}
                </span>
                <div>
                  <div class="et-field-name">{{ f.label }}</div>
                  <div class="et-field-meta">{{ f.group }} · <code>{{ f.key }}</code></div>
                </div>
              </div>
              <span v-if="f.requiresInternalPrice" class="et-internal-tag">内部价</span>
            </div>
          </div>
        </div>

        <!-- 右栏：已选字段（支持拖拽排序 + 自定义表头） -->
        <div class="et-panel">
          <div class="et-panel-head">
            <strong>已选导出列（{{ selectedColumns.length }} 列 · 按住拖拽排序）</strong>
            <span class="et-drag-tip">↕ 拖拽调整列顺序</span>
          </div>

          <div v-if="selectedColumns.length === 0" class="et-empty">
            请从左侧字段池勾选至少 1 个字段
          </div>

          <div v-else class="et-selected-list">
            <div
              v-for="(col, idx) in selectedColumns"
              :key="col.key"
              class="et-selected-row"
              :class="{
                dragging: dragIndex === idx,
                'drag-over': dragOverIndex === idx && dragIndex !== idx,
              }"
              draggable="true"
              @dragstart="onDragStart(idx, $event)"
              @dragover.prevent="onDragOver(idx)"
              @dragleave="onDragLeave(idx)"
              @drop.prevent="onDrop(idx)"
              @dragend="onDragEnd"
            >
              <span class="et-drag-handle" title="按住上下拖动排序">⋮⋮</span>
              <span class="et-col-idx">{{ idx + 1 }}</span>
              <div class="et-col-main">
                <el-input
                  v-model="col.label"
                  size="small"
                  :placeholder="fieldLabelByKey(col.key)"
                  class="et-col-input"
                />
                <span class="et-col-orig">{{ fieldLabelByKey(col.key) }}</span>
              </div>
              <div class="et-col-ops">
                <button
                  type="button"
                  class="et-op-btn"
                  :disabled="idx === 0"
                  title="上移一列"
                  @click="moveColumn(idx, -1)"
                >
                  ↑
                </button>
                <button
                  type="button"
                  class="et-op-btn"
                  :disabled="idx === selectedColumns.length - 1"
                  title="下移一列"
                  @click="moveColumn(idx, 1)"
                >
                  ↓
                </button>
                <button
                  type="button"
                  class="et-op-btn danger"
                  title="移除该列"
                  @click="removeColumn(idx)"
                >
                  ×
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>

      <!-- 底部导出列头顺序预览 -->
      <div class="et-preview-strip">
        <div class="et-preview-lbl">导出表头预览（从左到右）：</div>
        <div class="et-preview-cols">
          <span v-for="(col, idx) in selectedColumns" :key="col.key" class="et-preview-pill">
            {{ idx + 1 }}. {{ (col.label || '').trim() || fieldLabelByKey(col.key) }}
          </span>
        </div>
      </div>
    </div>

    <template #footer>
      <div class="et-footer">
        <span class="et-footer-hint">
          导出受机构三边权限保护并自动记入审计日志（AuditLog）
        </span>
        <div class="et-footer-btns">
          <el-button @click="emit('update:open', false)">取消</el-button>
          <el-button
            type="primary"
            :loading="exporting"
            :disabled="selectedColumns.length === 0"
            @click="handleExport"
          >
            导出 {{ format === 'xlsx' ? 'Excel (.xlsx)' : 'CSV (.csv)' }}
          </el-button>
        </div>
      </div>
    </template>

    <!-- 保存/另存为模板小弹窗 -->
    <el-dialog
      v-model="saveDialogVisible"
      :title="saveAsNew || !activeSavedTemplate ? '保存为新导出模板' : '更新当前导出模板'"
      width="min(420px, 92vw)"
      append-to-body
    >
      <div class="et-save-form">
        <div>
          <div class="et-save-lbl">模板名称 *</div>
          <el-input v-model="saveForm.name" placeholder="例如：每日期末对客对账模板" />
        </div>
        <div>
          <div class="et-save-lbl">模板可见范围</div>
          <el-radio-group v-model="saveForm.scope">
            <el-radio value="personal">仅我个人可见</el-radio>
            <el-radio value="org">本机构全员共享</el-radio>
          </el-radio-group>
        </div>
        <div>
          <el-checkbox v-model="saveForm.isDefault">设为本模块默认模板（下次打开自动加载）</el-checkbox>
        </div>
      </div>
      <template #footer>
        <el-button @click="saveDialogVisible = false">取消</el-button>
        <el-button type="primary" :loading="savingTemplate" @click="confirmSaveTemplate">保存模板</el-button>
      </template>
    </el-dialog>
  </el-dialog>
</template>

<script setup lang="ts">
import {computed, reactive, ref, watch} from 'vue';
import {ElMessage, ElMessageBox} from 'element-plus';
import type {
  ExportColumnConfig,
  ExportFieldDef,
  ExportFormat,
  ExportModule,
  ExportTemplateRecord,
  ExportTemplateScope,
} from '@ec-desk/shared';
import {api} from '../api/client';

const props = defineProps<{
  open: boolean;
  module: ExportModule;
  selectedIds?: string[];
  filters?: Record<string, unknown>;
  totalFilteredCount?: number;
}>();

const emit = defineEmits<{
  (e: 'update:open', val: boolean): void;
}>();

const loading = ref(false);
const exporting = ref(false);
const savingTemplate = ref(false);

const fields = ref<ExportFieldDef[]>([]);
const presets = ref<ExportTemplateRecord[]>([]);
const savedTemplates = ref<ExportTemplateRecord[]>([]);

const activeTemplateKey = ref('');
const exportScope = ref<'filtered' | 'selected'>('filtered');
const format = ref<ExportFormat>('xlsx');
const fieldSearch = ref('');
const activeGroup = ref('all');

const selectedColumns = ref<Array<{key: string; label: string}>>([]);

// 拖拽状态
const dragIndex = ref<number | null>(null);
const dragOverIndex = ref<number | null>(null);

// 保存模板子弹窗
const saveDialogVisible = ref(false);
const saveAsNew = ref(false);
const saveForm = reactive<{name: string; scope: ExportTemplateScope; isDefault: boolean}>({
  name: '',
  scope: 'personal',
  isDefault: false,
});

const selectedCount = computed(() => props.selectedIds?.length || 0);

const activeSavedTemplate = computed<ExportTemplateRecord | null>(() => {
  if (!activeTemplateKey.value.startsWith('saved:')) return null;
  const id = activeTemplateKey.value.slice('saved:'.length);
  return savedTemplates.value.find((t) => t.id === id) || null;
});

const fieldGroups = computed(() => {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const f of fields.value) {
    if (!seen.has(f.group)) {
      seen.add(f.group);
      out.push(f.group);
    }
  }
  return out;
});

const filteredAvailableFields = computed(() => {
  const q = fieldSearch.value.trim().toLowerCase();
  return fields.value.filter((f) => {
    if (activeGroup.value !== 'all' && f.group !== activeGroup.value) return false;
    if (!q) return true;
    return (
      f.label.toLowerCase().includes(q) ||
      f.key.toLowerCase().includes(q) ||
      f.group.toLowerCase().includes(q)
    );
  });
});

function fieldLabelByKey(key: string): string {
  return fields.value.find((f) => f.key === key)?.label || key;
}

function isSelected(key: string): boolean {
  return selectedColumns.value.some((c) => c.key === key);
}

function toggleField(f: ExportFieldDef) {
  const idx = selectedColumns.value.findIndex((c) => c.key === f.key);
  if (idx >= 0) {
    selectedColumns.value.splice(idx, 1);
  } else {
    selectedColumns.value.push({key: f.key, label: f.label});
  }
}

function selectAllFiltered() {
  const existing = new Set(selectedColumns.value.map((c) => c.key));
  for (const f of filteredAvailableFields.value) {
    if (!existing.has(f.key)) {
      selectedColumns.value.push({key: f.key, label: f.label});
      existing.add(f.key);
    }
  }
}

function clearAllColumns() {
  selectedColumns.value = [];
}

function moveColumn(idx: number, delta: number) {
  const target = idx + delta;
  if (target < 0 || target >= selectedColumns.value.length) return;
  const arr = [...selectedColumns.value];
  const [moved] = arr.splice(idx, 1);
  arr.splice(target, 0, moved);
  selectedColumns.value = arr;
}

function removeColumn(idx: number) {
  selectedColumns.value.splice(idx, 1);
}

function onDragStart(idx: number, ev: DragEvent) {
  dragIndex.value = idx;
  if (ev.dataTransfer) {
    ev.dataTransfer.effectAllowed = 'move';
    ev.dataTransfer.setData('text/plain', String(idx));
  }
}

function onDragOver(idx: number) {
  dragOverIndex.value = idx;
}

function onDragLeave(idx: number) {
  if (dragOverIndex.value === idx) {
    dragOverIndex.value = null;
  }
}

function onDrop(targetIdx: number) {
  const fromIdx = dragIndex.value;
  dragIndex.value = null;
  dragOverIndex.value = null;
  if (fromIdx === null || fromIdx === targetIdx) return;
  const arr = [...selectedColumns.value];
  const [moved] = arr.splice(fromIdx, 1);
  arr.splice(targetIdx, 0, moved);
  selectedColumns.value = arr;
}

function onDragEnd() {
  dragIndex.value = null;
  dragOverIndex.value = null;
}

function applyColumns(cols: ExportColumnConfig[]) {
  const allowedKeys = new Set(fields.value.map((f) => f.key));
  selectedColumns.value = cols
    .filter((c) => allowedKeys.has(c.key))
    .map((c) => ({
      key: c.key,
      label: (c.label || '').trim() || fieldLabelByKey(c.key),
    }));
}

function applySelectedTemplate() {
  if (activeTemplateKey.value.startsWith('saved:')) {
    const tpl = activeSavedTemplate.value;
    if (tpl) applyColumns(tpl.columns);
  } else if (activeTemplateKey.value.startsWith('preset:')) {
    const id = activeTemplateKey.value.slice('preset:'.length);
    const preset = presets.value.find((p) => p.id === id);
    if (preset) applyColumns(preset.columns);
  }
}

async function loadTemplates() {
  loading.value = true;
  try {
    const res = await api.listExportTemplates(props.module);
    fields.value = res.fields;
    presets.value = res.presets;
    savedTemplates.value = res.templates;

    // 优先选中默认保存模板，否则选第一个系统预设
    const defaultSaved = res.templates.find((t) => t.isDefault) || res.templates[0];
    if (defaultSaved) {
      activeTemplateKey.value = `saved:${defaultSaved.id}`;
      applyColumns(defaultSaved.columns);
    } else if (res.presets[0]) {
      activeTemplateKey.value = `preset:${res.presets[0].id}`;
      applyColumns(res.presets[0].columns);
    } else {
      selectedColumns.value = res.fields.slice(0, 8).map((f) => ({key: f.key, label: f.label}));
    }
  } catch (err) {
    ElMessage.error((err as Error).message || '加载导出模板失败');
  } finally {
    loading.value = false;
  }
}

function openSaveDialog(asNew: boolean) {
  if (selectedColumns.value.length === 0) {
    ElMessage.warning('请先选择至少 1 个导出字段');
    return;
  }
  saveAsNew.value = asNew;
  const cur = activeSavedTemplate.value;
  if (!asNew && cur) {
    saveForm.name = cur.name;
    saveForm.scope = cur.scope;
    saveForm.isDefault = cur.isDefault;
  } else {
    saveForm.name = cur ? `${cur.name} (副本)` : `${props.module === 'rfq' ? '询价' : '交易'}导出模板`;
    saveForm.scope = 'personal';
    saveForm.isDefault = false;
  }
  saveDialogVisible.value = true;
}

function buildColumnsPayload(): ExportColumnConfig[] {
  return selectedColumns.value.map((c) => {
    const orig = fieldLabelByKey(c.key);
    const trimmed = (c.label || '').trim();
    return trimmed && trimmed !== orig ? {key: c.key, label: trimmed} : {key: c.key};
  });
}

async function confirmSaveTemplate() {
  if (!saveForm.name.trim()) {
    ElMessage.warning('请输入模板名称');
    return;
  }
  savingTemplate.value = true;
  try {
    const columns = buildColumnsPayload();
    let saved: ExportTemplateRecord;
    if (!saveAsNew.value && activeSavedTemplate.value) {
      saved = await api.updateExportTemplate(activeSavedTemplate.value.id, {
        name: saveForm.name.trim(),
        scope: saveForm.scope,
        isDefault: saveForm.isDefault,
        columns,
      });
      ElMessage.success(`模板「${saved.name}」已更新`);
    } else {
      saved = await api.createExportTemplate({
        module: props.module,
        name: saveForm.name.trim(),
        scope: saveForm.scope,
        isDefault: saveForm.isDefault,
        columns,
      });
      ElMessage.success(`模板「${saved.name}」已保存`);
    }
    saveDialogVisible.value = false;
    await loadTemplates();
    activeTemplateKey.value = `saved:${saved.id}`;
    applyColumns(saved.columns);
  } catch (err) {
    ElMessage.error((err as Error).message || '保存模板失败');
  } finally {
    savingTemplate.value = false;
  }
}

async function setAsDefaultTemplate() {
  const cur = activeSavedTemplate.value;
  if (!cur) return;
  try {
    await api.updateExportTemplate(cur.id, {isDefault: true});
    ElMessage.success(`已将「${cur.name}」设为默认模板`);
    await loadTemplates();
    activeTemplateKey.value = `saved:${cur.id}`;
  } catch (err) {
    ElMessage.error((err as Error).message || '设置默认模板失败');
  }
}

async function deleteCurrentTemplate() {
  const cur = activeSavedTemplate.value;
  if (!cur) return;
  try {
    await ElMessageBox.confirm(`确认删除模板「${cur.name}」？此操作不可撤销。`, '删除模板', {
      type: 'warning',
      confirmButtonText: '确认删除',
      cancelButtonText: '取消',
    });
    await api.deleteExportTemplate(cur.id);
    ElMessage.success('模板已删除');
    await loadTemplates();
  } catch (err) {
    if (err !== 'cancel') {
      ElMessage.error((err as Error).message || '删除失败');
    }
  }
}

async function handleExport() {
  if (selectedColumns.value.length === 0) {
    ElMessage.warning('请至少选择 1 列导出字段');
    return;
  }
  exporting.value = true;
  try {
    const tplName = activeSavedTemplate.value?.name || presets.value.find((p) => `preset:${p.id}` === activeTemplateKey.value)?.name;
    const res = await api.downloadExportFile({
      module: props.module,
      format: format.value,
      columns: buildColumnsPayload(),
      ids: exportScope.value === 'selected' ? props.selectedIds : undefined,
      filters: exportScope.value === 'filtered' ? props.filters : undefined,
      templateName: tplName,
    });
    ElMessage.success(`已导出 ${res.rowCount} 条记录：${res.filename}`);
    emit('update:open', false);
  } catch (err) {
    ElMessage.error((err as Error).message || '导出失败');
  } finally {
    exporting.value = false;
  }
}

watch(
  () => props.open,
  (isOpen) => {
    if (isOpen) {
      exportScope.value = selectedCount.value > 0 ? 'selected' : 'filtered';
      fieldSearch.value = '';
      activeGroup.value = 'all';
      loadTemplates();
    }
  },
);
</script>

<style scoped>
.et-head {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 12px;
  flex-wrap: wrap;
}
.et-title {
  font-size: 16px;
  font-weight: 700;
  color: var(--ink);
}
.et-sub {
  font-size: 12px;
  color: var(--muted);
  margin-top: 2px;
}
.et-scope-pill {
  font-size: 12px;
  font-weight: 600;
  color: var(--teal);
  background: var(--teal-soft);
  border: 1px solid color-mix(in srgb, var(--teal) 35%, transparent);
  padding: 4px 10px;
  border-radius: 999px;
}
.et-body {
  display: flex;
  flex-direction: column;
  gap: 14px;
}
.et-toolbar {
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 12px;
  background: var(--surface-2);
  border: 1px solid var(--line);
  border-radius: 10px;
}
.et-tpl-bar,
.et-format-bar {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}
.et-format-bar {
  justify-content: space-between;
}
.et-seg {
  display: flex;
  align-items: center;
  gap: 8px;
}
.et-bar-lbl {
  font-size: 12px;
  font-weight: 600;
  color: var(--muted);
}
.et-dual {
  display: grid;
  grid-template-columns: 1fr 1.15fr;
  gap: 14px;
}
.et-panel {
  border: 1px solid var(--line);
  border-radius: 10px;
  background: var(--surface-1);
  display: flex;
  flex-direction: column;
  height: 400px;
  overflow: hidden;
}
.et-panel-head {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 10px 12px;
  background: var(--surface-2);
  border-bottom: 1px solid var(--line);
  font-size: 13px;
  color: var(--ink);
}
.et-pool-actions {
  display: flex;
  gap: 8px;
}
.et-drag-tip {
  font-size: 11px;
  color: var(--muted);
}
.et-pool-filters {
  padding: 10px 12px;
  border-bottom: 1px solid var(--line-soft);
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.et-group-chips {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}
.et-chip {
  border: 1px solid var(--line);
  background: var(--surface-2);
  color: var(--muted);
  font-size: 11px;
  padding: 3px 9px;
  border-radius: 999px;
  cursor: pointer;
}
.et-chip:hover {
  color: var(--ink);
  border-color: var(--muted);
}
.et-chip.active {
  background: var(--teal-soft);
  border-color: var(--teal);
  color: var(--teal);
  font-weight: 600;
}
.et-field-list,
.et-selected-list {
  flex: 1;
  overflow-y: auto;
  padding: 8px;
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.et-field-item {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 8px 10px;
  border: 1px solid var(--line-soft);
  border-radius: 8px;
  background: var(--surface-1);
  cursor: pointer;
  transition: background 0.12s ease, border-color 0.12s ease;
}
.et-field-item:hover {
  background: var(--surface-2);
  border-color: var(--line);
}
.et-field-item.selected {
  background: var(--teal-soft);
  border-color: color-mix(in srgb, var(--teal) 45%, transparent);
}
.et-field-left {
  display: flex;
  align-items: center;
  gap: 10px;
}
.et-checkbox {
  width: 16px;
  height: 16px;
  border-radius: 4px;
  border: 1px solid var(--line);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  font-size: 11px;
  font-weight: 700;
  background: var(--surface-2);
  color: transparent;
  flex-shrink: 0;
}
.et-checkbox.checked {
  background: var(--teal);
  border-color: var(--teal);
  color: var(--ink-inverse);
}
.et-field-name {
  font-size: 13px;
  font-weight: 600;
  color: var(--ink);
}
.et-field-meta {
  font-size: 11px;
  color: var(--muted);
}
.et-field-meta code {
  font-size: 10px;
  background: var(--surface-3);
  color: var(--ink);
  padding: 1px 4px;
  border-radius: 3px;
}
.et-internal-tag {
  font-size: 10px;
  color: var(--amber);
  background: var(--amber-soft);
  border: 1px solid color-mix(in srgb, var(--amber) 35%, transparent);
  padding: 2px 6px;
  border-radius: 999px;
}
.et-empty {
  flex: 1;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 13px;
  color: var(--muted);
}
.et-selected-row {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 6px 8px;
  border: 1px solid var(--line);
  border-radius: 8px;
  background: var(--surface-2);
  cursor: grab;
  transition: transform 0.12s ease, border-color 0.12s ease, background 0.12s ease;
}
.et-selected-row:active {
  cursor: grabbing;
}
.et-selected-row.dragging {
  opacity: 0.45;
  border-style: dashed;
}
.et-selected-row.drag-over {
  border-top: 2px solid var(--teal);
  background: var(--teal-soft);
}
.et-drag-handle {
  color: var(--muted);
  font-weight: 700;
  letter-spacing: -1px;
  user-select: none;
  padding: 0 2px;
}
.et-col-idx {
  width: 22px;
  height: 22px;
  border-radius: 6px;
  background: var(--surface-3);
  color: var(--ink);
  font-size: 11px;
  font-weight: 700;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
}
.et-col-main {
  flex: 1;
  min-width: 0;
  display: flex;
  align-items: center;
  gap: 8px;
}
.et-col-input {
  flex: 1;
}
.et-col-orig {
  font-size: 11px;
  color: var(--muted);
  white-space: nowrap;
  max-width: 110px;
  overflow: hidden;
  text-overflow: ellipsis;
}
.et-col-ops {
  display: flex;
  gap: 4px;
}
.et-op-btn {
  width: 24px;
  height: 24px;
  border: 1px solid var(--line);
  border-radius: 6px;
  background: var(--surface-1);
  color: var(--ink);
  font-size: 12px;
  cursor: pointer;
}
.et-op-btn:hover:not(:disabled) {
  border-color: var(--teal);
  color: var(--teal);
}
.et-op-btn:disabled {
  opacity: 0.35;
  cursor: not-allowed;
}
.et-op-btn.danger:hover {
  border-color: var(--danger);
  background: var(--danger-soft);
  color: var(--danger);
}
.et-preview-strip {
  background: var(--surface-2);
  border: 1px solid var(--line);
  border-radius: 8px;
  padding: 8px 12px;
}
.et-preview-lbl {
  font-size: 11px;
  font-weight: 600;
  color: var(--muted);
  margin-bottom: 6px;
}
.et-preview-cols {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}
.et-preview-pill {
  font-size: 11px;
  color: var(--ink);
  background: var(--surface-1);
  border: 1px solid var(--line);
  padding: 2px 8px;
  border-radius: 6px;
}
.et-footer {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 12px;
  flex-wrap: wrap;
}
.et-footer-hint {
  font-size: 12px;
  color: var(--muted);
}
.et-footer-btns {
  display: flex;
  gap: 8px;
}
.et-save-form {
  display: flex;
  flex-direction: column;
  gap: 14px;
}
.et-save-lbl {
  font-size: 12px;
  font-weight: 600;
  color: var(--ink);
  margin-bottom: 6px;
}

.et-tpl-select {
  width: 260px;
}

@media (max-width: 860px) {
  .et-dual {
    grid-template-columns: 1fr;
  }
  .et-panel {
    height: 300px;
  }
  .et-tpl-select {
    width: 100%;
  }
  .et-format-bar {
    flex-direction: column;
    align-items: stretch;
  }
  .et-seg {
    justify-content: space-between;
  }
  .et-col-orig {
    display: none;
  }
  .et-footer {
    flex-direction: column;
    align-items: stretch;
  }
  .et-footer-btns {
    justify-content: flex-end;
  }
}
</style>
