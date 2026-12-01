<template>
  <div class="page">
    <div class="page-head">
      <div>
        <h1>分销台 Marketplace 跟单与拼单审核</h1>
        <p>逐笔接受或拒绝拼单；达到最小发行额且清空待处理后可确认成单；成单前支持改价及仅调小面额。</p>
      </div>
    </div>

    <div class="list-stack">
      <div v-for="item in saas.listings" :key="item.id" class="card-panel">
        <div class="row-top">
          <div>
            <span class="mono">{{ item.code }}</span> · <strong>{{ item.productName }} · {{ item.underlying }}</strong>
            <div class="hint">
              发行商 {{ item.issuerName }} · 当前对客票面价 {{ item.clientNotePrice }}% · 面额 {{ item.denomination.toLocaleString() }}
            </div>
          </div>
          <div class="actions">
            <span class="badge" :class="item.status === 'confirmed' ? 'teal' : item.status === 'pending_confirm' ? 'amber' : item.status === 'delisted' ? 'danger' : 'ink'">
              {{ statusText(item.status) }}
            </span>
            <button
              v-if="item.status === 'pending_confirm'"
              class="teal-btn"
              type="button"
              @click="confirmDeal(item.id)"
            >
              确认成单
            </button>
            <button v-if="item.status !== 'delisted'" class="ghost" type="button" @click="openManage(item)">
              改价 / 调面额 / 下架
            </button>
          </div>
        </div>

        <div class="price-box">
          <div class="metric">
            <small>待处理金额</small>
            <strong class="amber">{{ prog(item).pendingAmount.toLocaleString() }}</strong>
          </div>
          <div class="metric">
            <small>已接受金额</small>
            <strong class="teal">{{ prog(item).acceptedAmount.toLocaleString() }}</strong>
          </div>
          <div class="metric">
            <small>募集进度 / 最小发行额</small>
            <strong>{{ prog(item).raisedAmount.toLocaleString() }} / {{ item.minSize.toLocaleString() }}</strong>
          </div>
          <div class="metric">
            <small>最大募集上限</small>
            <strong>{{ item.maxSize.toLocaleString() }}</strong>
          </div>
        </div>

        <div class="table-wrap">
          <table class="data-table">
            <thead>
              <tr>
                <th>参与买方 & 终端客户</th>
                <th>金额（张数）</th>
                <th>锁定对客价</th>
                <th>状态</th>
                <th>操作</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="j in item.joins" :key="j.id">
                <td>
                  <strong>{{ j.buyerOrgName }}</strong>
                  <div class="hint">{{ j.endClientName || '待定客户' }}</div>
                </td>
                <td class="mono">{{ j.amount.toLocaleString() }} ({{ j.units }} 张)</td>
                <td class="mono">{{ j.lockedNotePrice }}%</td>
                <td><span class="badge" :class="j.status === 'accepted' ? 'teal' : j.status === 'pending' ? 'amber' : 'danger'">{{ j.status }}</span></td>
                <td>
                  <div v-if="j.status === 'pending' && item.status !== 'delisted'" class="actions">
                    <button class="teal-btn" type="button" @click="review(item.id, j.id, 'accept')">接受并生成订单</button>
                    <button class="ghost danger" type="button" @click="review(item.id, j.id, 'reject')">拒绝(价格变动)</button>
                  </div>
                  <span v-else class="hint">{{ j.orderId ? '已生成订单' : j.rejectNote || '-' }}</span>
                </td>
              </tr>
              <tr v-if="!item.joins.length">
                <td colspan="5" class="empty">暂无买方拼单</td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>
    </div>

    <!-- 跟单治理抽屉：调面额 / 改价 / 6种原因下架 -->
    <div v-if="manageTarget" class="sheet-backdrop" @click="manageTarget = null"></div>
    <aside v-if="manageTarget" class="sheet">
      <h2>管理跟单 · {{ manageTarget.code }}</h2>

      <div class="field">
        <span>修改最新对客票面价（%）— 已写下拼单不追溯</span>
        <div class="actions">
          <el-input v-model.number="newPrice" type="number" step="0.1" style="width: 140px" />
          <button class="ghost" type="button" @click="savePrice">更新票面价</button>
        </div>
      </div>

      <div class="field" style="margin-top: 16px">
        <span>修改每张面额（成单前有拼单时仅可改小且须整除）</span>
        <div class="actions">
          <el-input v-model.number="newDenom" type="number" style="width: 140px" />
          <button class="ghost" type="button" @click="saveDenom">修改面额并重算张数</button>
        </div>
      </div>

      <div class="field" style="margin-top: 22px; border-top: 1px dashed var(--line); padding-top: 14px">
        <span>下架跟单（关闭待处理拼单）</span>
        <el-select v-model="delistReason" style="width: 100%">
          <el-option label="主动撤回（备注不外展）" value="manual_withdraw" />
          <el-option label="参数填错（备注不外展）" value="wrong_params" />
          <el-option label="发行商拒单（备注不外展）" value="issuer_rejected" />
          <el-option label="其他（原因与备注一起外展）" value="other" />
          <el-option label="价格召回（已成单则不改状态）" value="price_recalled" />
          <el-option label="已过期（已成单则不改状态）" value="expired" />
        </el-select>
        <el-input v-model="delistNote" placeholder="下架备注" style="margin-top: 8px" />
        <button class="solid" style="margin-top: 10px" type="button" @click="doDelist">执行下架</button>
      </div>
    </aside>
  </div>
</template>

<script setup lang="ts">
import {ref} from 'vue';
import {ElMessage} from 'element-plus';
import {calcListingProgress, type DelistReason, type ListingStatus, type MarketplaceListing} from '@ec-desk/shared';
import {useSaasStore} from '@/stores/saas';

const saas = useSaasStore();
const manageTarget = ref<MarketplaceListing | null>(null);
const newPrice = ref(99);
const newDenom = ref(50_000);
const delistReason = ref<DelistReason>('manual_withdraw');
const delistNote = ref('');

function prog(item: MarketplaceListing) {
  return calcListingProgress(item);
}

async function review(listingId: string, joinId: string, decision: 'accept' | 'reject') {
  try {
    await saas.reviewJoin(
      listingId,
      joinId,
      decision,
      decision === 'reject' ? {reasonType: 'price_changed', note: '票面价变动'} : undefined,
    );
    ElMessage.success(decision === 'accept' ? '已接受拼单并生成订单' : '已拒绝该笔拼单并重算募集额');
  } catch (err) {
    ElMessage.error(err instanceof Error ? err.message : '操作失败');
  }
}

async function confirmDeal(listingId: string) {
  try {
    await saas.confirmListing(listingId);
    ElMessage.success('跟单已确认成单');
  } catch (err) {
    ElMessage.error(err instanceof Error ? err.message : '无法确认成单');
  }
}

function openManage(item: MarketplaceListing) {
  manageTarget.value = item;
  newPrice.value = item.clientNotePrice;
  newDenom.value = item.denomination;
}

async function savePrice() {
  if (!manageTarget.value) return;
  try {
    await saas.changeListingPrice(manageTarget.value.id, newPrice.value);
    ElMessage.success('已更新后续新拼单的对客票面价');
  } catch (err) {
    ElMessage.error(err instanceof Error ? err.message : '更新价格失败');
  }
}

async function saveDenom() {
  if (!manageTarget.value) return;
  try {
    await saas.changeListingDenomination(manageTarget.value.id, newDenom.value);
    ElMessage.success('面额已调小并重算各笔拼单张数');
  } catch (err) {
    ElMessage.error(err instanceof Error ? err.message : '修改面额失败');
  }
}

async function doDelist() {
  if (!manageTarget.value) return;
  try {
    await saas.delistListing(manageTarget.value.id, delistReason.value, delistNote.value);
    ElMessage.success('已处理下架指令');
    manageTarget.value = null;
  } catch (err) {
    ElMessage.error(err instanceof Error ? err.message : '下架失败');
  }
}

function statusText(s: ListingStatus) {
  return {active: '拼单中', pending_confirm: '待成单', confirmed: '已成单', delisted: '已下架'}[s];
}
</script>
