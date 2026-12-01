<template>
  <div class="page">
    <div class="page-head">
      <div>
        <h1>三边机构与准入白名单管理</h1>
        <p>平台管理员在此管理买方机构、发行商、托管行与 IB，并决定每家买方机构能开通哪些产品（买方管理员不可越权开启）。</p>
      </div>
    </div>

    <div class="list-stack">
      <div v-for="org in saas.orgs" :key="org.id" class="card-panel">
        <div class="row-top">
          <div>
            <strong>{{ org.name }}</strong>
            <div class="hint">{{ org.roleType.toUpperCase() }} {{ org.buyerType ? `· ${org.buyerType}` : '' }} · {{ org.contactEmail }}</div>
          </div>
          <span class="badge teal">{{ org.status }}</span>
        </div>

        <div v-if="org.creditLimitUsd" class="hint" style="margin: 6px 0">
          信用额度：已用 {{ (org.usedCreditUsd || 0).toLocaleString() }} / 上限 {{ org.creditLimitUsd.toLocaleString() }} USD
        </div>

        <div v-if="org.roleType === 'buyer'" style="margin-top: 10px">
          <div class="hint" style="margin-bottom: 6px">已开通产品白名单（点击切换，买方询价单实时同步）：</div>
          <div class="chips">
            <button
              v-for="prod in catalog.products"
              :key="prod.id"
              type="button"
              class="atom"
              :class="{on: org.allowedProducts?.includes(prod.code)}"
              @click="saas.toggleOrgProduct(org.id, prod.code)"
            >
              {{ prod.name }}
            </button>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import {useCatalog} from '@/stores/catalog';
import {useSaasStore} from '@/stores/saas';

const catalog = useCatalog();
const saas = useSaasStore();
</script>
