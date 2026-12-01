<template>
  <div>
    <div v-if="solveParams.length" class="field">
      <span>选择本次询价求解项（单条条款只能求解 1 个）</span>
      <div class="solve-row" style="margin: 4px 0 6px">
        <button
          v-for="param in solveParams"
          :key="param.id"
          type="button"
          :class="{on: solveKey === param.key}"
          @click="emit('update:solveKey', param.key)"
        >
          {{ labelOf(param) }}
        </button>
      </div>
    </div>

    <template v-for="param in commonParams" :key="param.id">
      <QuoteField
        v-if="stateOf(param.key).visible"
        :param="param"
        :label="labelOf(param)"
        :placeholder="param.key === solveKey ? '留空，由发行商回价' : '请输入或选择'"
        :hint="stateOf(param.key).hint || ''"
        :disabled="param.key === solveKey"
        :required="stateOf(param.key).required"
        :model-value="terms[param.key] ?? ''"
        :bool="(terms[param.key] ?? '') === 'yes'"
        @update:model-value="updateTerm(param.key, $event)"
        @update:bool="updateTerm(param.key, $event ? 'yes' : 'no')"
      />
    </template>

    <details v-if="advancedParams.length" class="advanced-block">
      <summary>进阶条款参数（{{ advancedParams.length }}）</summary>
      <template v-for="param in advancedParams" :key="param.id">
        <QuoteField
          v-if="stateOf(param.key).visible"
          :param="param"
          :label="labelOf(param)"
          :placeholder="param.key === solveKey ? '留空，由发行商回价' : ''"
          :hint="stateOf(param.key).hint || ''"
          :disabled="param.key === solveKey"
          :required="false"
          :model-value="terms[param.key] ?? ''"
          :bool="(terms[param.key] ?? '') === 'yes'"
          @update:model-value="updateTerm(param.key, $event)"
          @update:bool="updateTerm(param.key, $event ? 'yes' : 'no')"
        />
      </template>
    </details>
  </div>
</template>

<script setup lang="ts">
import {computed} from 'vue';
import QuoteField from './QuoteField.vue';
import {evaluateParamState, type ParamAtom, type ProductDef} from '@ec-desk/shared';

const props = defineProps<{
  product: ProductDef;
  allParams: ParamAtom[];
  solveKey: string;
  terms: Record<string, string>;
}>();

const emit = defineEmits<{
  'update:solveKey': [value: string];
  'update:terms': [value: Record<string, string>];
}>();

const selected = computed(() =>
  props.product.paramIds
    .map((id) => props.allParams.find((p) => p.id === id))
    .filter((p): p is ParamAtom => !!p),
);

const solveParams = computed(() =>
  selected.value.filter((p) => props.product.quote.solveFor.includes(p.id)),
);
const commonParams = computed(() =>
  selected.value.filter((p) => props.product.quote.common.includes(p.id) && !['uf', 'userUf'].includes(p.key)),
);
const advancedParams = computed(() =>
  selected.value.filter((p) => props.product.quote.advanced.includes(p.id) && !['uf', 'userUf'].includes(p.key)),
);

function labelOf(param: ParamAtom) {
  return param.suffix ? `${param.title} (${param.suffix})` : param.title;
}

function stateOf(key: string) {
  return evaluateParamState(key, props.terms, key === props.solveKey);
}

function updateTerm(key: string, val: string) {
  emit('update:terms', {...props.terms, [key]: val});
}
</script>
