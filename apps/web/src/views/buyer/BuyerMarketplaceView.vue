<template>
  <div class="page">
    <div class="page-head">
      <div>
        <h1>Marketplace 拼单市场</h1>
        <p>单笔金额低于发行门槛时，按面额整数倍写下拼单、锁定当时对客票面价，凑满最小发行额后由分销台确认成单。</p>
      </div>
    </div>

    <div class="list-stack">
      <div v-for="item in saas.listings" :key="item.id" class="card-panel">
        <div class="row-top">
          <div>
            <span class="mono">{{ item.code }}</span> · <strong>{{ item.productName }} · {{ item.underlying }}</strong>
            <div class="hint">发行商 {{ item.issuerName }} · 发起方 {{ item.initiatorName }} · 截止 {{ item.deadline }}</div>
          </div>
          <span class="badge" :class="listingStatusClass(item.status)">{{ listingStatusText(item.status) }}</span>
        </div>

        <div class="price-box">
          <div class="metric">
            <small>当前对客票面价</small>
            <strong class="teal">{{ item.clientNotePrice }}%</strong>
          </div>
          <div class="metric">
            <small>每张面额</small>
            <strong>{{ item.denomination.toLocaleString() }} {{ item.currency }}</strong>
          </div>
          <div class="metric">
            <small>已募集（待审 + 已接受）</small>
            <strong>{{ progress(item).raisedAmount.toLocaleString() }} / {{ item.minSize.toLocaleString() }}</strong>
          </div>
          <div class="metric">
            <small>剩余可拼额度（Max {{ item.maxSize.toLocaleString() }}）</small>
            <strong class="amber">{{ progress(item).remainingMax.toLocaleString() }}</strong>
          </div>
        </div>

        <div class="progress-track">
          <div
            class="progress-fill"
            :style="{width: `${Math.min(100, Math.round((progress(item).raisedAmount / item.minSize) * 100))}%`}"
          ></div>
        </div>

        <div v-if="item.status === 'delisted'" class="hint danger" style="margin-top: 6px">
          下架原因：{{ delistReasonText(item.delistReason) }}
          <template v-if="showNote(item.delistReason) && item.delistNote">（备注：{{ item.delistNote }}）</template>
        </div>

        <div class="actions" style="margin-top: 12px; justify-content: space-between">
          <div class="chips">
            <span v-for="(val, key) in item.terms" :key="key" class="chip">{{ key }} {{ val }}</span>
          </div>
          <button
            v-if="item.status !== 'delisted'"
            class="teal-btn"
            type="button"
            :disabled="progress(item).remainingMax < item.denomination"
            @click="openJoin(item)"
          >
            我要拼单
          </button>
        </div>

        <!-- 本买方机构的拼单记录 -->
        <div v-if="myJoins(item).length" class="table-wrap" style="margin-top: 12px">
          <table class="data-table">
            <thead>
              <tr>
                <th>终端客户</th>
                <th>拼单金额（张数）</th>
                <th>锁定对客价</th>
                <th>状态</th>
                <th>说明</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="j in myJoins(item)" :key="j.id">
                <td>{{ j.endClientName || '-' }}</td>
                <td class="mono">{{ j.amount.toLocaleString() }} ({{ j.units }} 张)</td>
                <td class="mono">{{ j.lockedNotePrice }}%</td>
                <td><span class="badge" :class="joinClass(j.status)">{{ joinText(j.status) }}</span></td>
                <td>
                  <span v-if="j.status === 'rejected'" class="hint danger">
                    {{ j.rejectReasonType === 'price_changed' ? '票面价已变动' : j.rejectNote || '被拒绝' }}
                  </span>
                  <span v-else-if="j.orderId" class="hint">已生成订单</span>
                  <span v-else class="hint">-</span>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>
    </div>

    <!-- 拼单抽屉 -->
    <div v-if="activeListing" class="sheet-backdrop" @click="activeListing = null"></div>
    <aside v-if="activeListing" class="sheet">
      <h2>提交拼单 · {{ activeListing.code }}</h2>
      <p class="hint">
        金额必须是面额 {{ activeListing.denomination.toLocaleString() }} 的整数倍，且不超过剩余最大募集额
        {{ progress(activeListing).remainingMax.toLocaleString() }}。
      </p>
      <label class="field" style="margin-top: 12px">
        <span>终端客户</span>
        <el-select v-model="joinClientId" style="width: 100%">
          <el-option v-for="c in saas.visibleEndClients" :key="c.id" :label="c.name" :value="c.id" />
        </el-select>
      </label>
      <label class="field">
        <span>申购金额（{{ activeListing.currency }}）</span>
        <el-input v-model.number="joinAmount" type="number" :step="activeListing.denomination" />
        <small class="hint">
          对应张数：{{ joinAmount % activeListing.denomination === 0 ? `${joinAmount / activeListing.denomination} 张` : '必须为面额整数倍' }}
        </small>
      </label>
      <label class="field">
        <span>锁定对客票面价</span>
        <el-input :model-value="`${activeListing.clientNotePrice}%`" disabled />
      </label>
      <div class="sheet-actions">
        <button class="ghost" type="button" @click="activeListing = null">取消</button>
        <button class="teal-btn" type="button" @click="submitJoin">确认写下拼单</button>
      </div>
    </aside>
  </div>
</template>

<script setup lang="ts">
import {ref} from 'vue';
import {ElMessage} from 'element-plus';
import {
  calcListingProgress,
  isDelistNoteVisibleToBuyer,
  type DelistReason,
  type JoinOrderStatus,
  type ListingStatus,
  type MarketplaceListing,
} from '@ec-desk/shared';
import {useSaasStore} from '@/stores/saas';

const saas = useSaasStore();
const activeListing = ref<MarketplaceListing | null>(null);
const joinClientId = ref('');
const joinAmount = ref(100_000);

function progress(item: MarketplaceListing) {
  return calcListingProgress(item);
}

function myJoins(item: MarketplaceListing) {
  return item.joins.filter((j) => j.buyerOrgId === saas.session.buyerOrgId);
}

function openJoin(item: MarketplaceListing) {
  activeListing.value = item;
  joinClientId.value = saas.visibleEndClients[0]?.id || '';
  joinAmount.value = item.denomination;
}

async function submitJoin() {
  if (!activeListing.value) return;
  try {
    await saas.submitJoinOrder(activeListing.value.id, joinClientId.value, joinAmount.value);
    ElMessage.success('拼单已提交，当前计入待处理募集额');
    activeListing.value = null;
  } catch (err) {
    ElMessage.error(err instanceof Error ? err.message : '拼单失败');
  }
}

function showNote(reason?: DelistReason) {
  return isDelistNoteVisibleToBuyer(reason);
}

function listingStatusText(status: ListingStatus) {
  return {active: '拼单中', pending_confirm: '待成单', confirmed: '已成单', delisted: '已下架'}[status];
}

function listingStatusClass(status: ListingStatus) {
  if (status === 'confirmed') return 'teal';
  if (status === 'pending_confirm') return 'amber';
  if (status === 'delisted') return 'danger';
  return 'ink';
}

function joinText(status: JoinOrderStatus) {
  return {
    pending: '待处理',
    accepted: '已接受',
    rejected: '已拒绝',
    closed: '已关闭',
    invalidated: '已失效',
    expired: '已过期',
  }[status];
}

function joinClass(status: JoinOrderStatus) {
  if (status === 'accepted') return 'teal';
  if (status === 'rejected' || status === 'closed') return 'danger';
  if (status === 'pending') return 'amber';
  return '';
}

function delistReasonText(reason?: DelistReason) {
  if (!reason) return '未知原因';
  return {
    manual_withdraw: '主动撤回',
    wrong_params: '参数填错',
    issuer_rejected: '发行商拒单',
    other: '其他',
    price_recalled: '价格召回',
    expired: '已过期',
  }[reason];
}
</script>
