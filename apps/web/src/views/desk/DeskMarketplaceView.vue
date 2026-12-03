<template>
  <div class="page">
    <div class="page-head">
      <div>
        <h1>分销台 Marketplace 跟单与拼单审核</h1>
        <p>逐笔接受或拒绝拼单；达到最小发行额且清空待处理后可确认成单；成单前支持改价及仅调小面额。</p>
      </div>
    </div>

    <TableSkeleton v-if="saas.backend.loading && !saas.listings.length" mode="cards" :rows="3" />
    <div v-else class="list-stack">
      <div v-for="item in saas.listings" :key="item.id" class="card-panel">
        <div class="row-top">
          <div>
            <span class="mono">{{ item.code }}</span> · <strong>{{ item.productName }} · {{ item.underlying }}</strong>
            <div class="hint">
              发行商 {{ saas.issuerLabel(item.issuerOrgId, item.issuerName) }} · 当前对客票面价 {{ item.clientNotePrice }}% · 面额 {{ item.denomination.toLocaleString() }}
            </div>
          </div>
          <div class="actions">
            <span class="badge" :class="item.status === 'confirmed' ? 'teal' : item.status === 'pending_confirm' ? 'amber' : item.status === 'delisted' ? 'danger' : 'ink'">
              {{ statusText(item.status) }}
            </span>
            <button
              v-if="auth.can('marketplace:manage') && item.status === 'pending_confirm'"
              class="teal-btn btn-sm"
              type="button"
              data-testid="btn-confirm-listing-deal"
              @click="confirmDeal(item.id)"
            >
              确认成单
            </button>
            <button
              v-if="auth.can('marketplace:manage') && item.status !== 'delisted'"
              class="ghost btn-sm"
              type="button"
              @click="openManage(item)"
            >
              改价 / 调面额 / 下架
            </button>
          </div>
        </div>

        <div class="mkt-hero-grid">
          <div class="mkt-price-pair">
            <div class="metric">
              <small>当前对客票面价</small>
              <strong class="teal mono">{{ item.clientNotePrice }}%</strong>
            </div>
            <div class="metric">
              <small>每张面额</small>
              <strong class="mono">{{ item.denomination.toLocaleString() }} {{ item.currency }}</strong>
            </div>
          </div>

          <RaiseProgressWidget
            :accepted-amount="prog(item).acceptedAmount"
            :pending-amount="prog(item).pendingAmount"
            :min-size="item.minSize"
            :max-size="item.maxSize"
            :currency="item.currency"
            :delisted="item.status === 'delisted'"
          />
        </div>

        <div v-if="termChips(item).length" class="chips" style="margin-top: 10px">
          <span v-for="chip in termChips(item)" :key="chip.key" class="chip">
            {{ chip.label }} · <strong>{{ chip.value }}</strong>
          </span>
        </div>

        <div class="table-wrap" style="margin-top: 12px">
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
                <td><span class="badge" :class="joinClass(j.status)">{{ joinText(j.status) }}</span></td>
                <td>
                  <div v-if="auth.can('marketplace:manage') && j.status === 'pending' && item.status !== 'delisted'" class="actions">
                    <button
                      class="teal-btn btn-sm"
                      type="button"
                      data-testid="btn-accept-join"
                      @click="review(item.id, j.id, 'accept')"
                    >
                      接受并生成订单
                    </button>
                    <button class="ghost danger btn-sm" type="button" @click="review(item.id, j.id, 'reject')">
                      拒绝(价格变动)
                    </button>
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

      <div v-if="!saas.listings.length" class="card-panel empty">暂无 Marketplace 跟单记录</div>
    </div>

    <!-- 跟单治理抽屉：调面额 / 改价 / 6种原因下架 -->
    <div v-if="manageTarget" class="sheet-backdrop" @click="manageTargetId = ''"></div>
    <aside v-if="manageTarget" class="sheet">
      <h2>管理跟单 · {{ manageTarget.code }}</h2>
      <p class="hint">
        当前票面价 <strong class="mono">{{ manageTarget.clientNotePrice }}%</strong> ·
        面额 <strong class="mono">{{ manageTarget.denomination.toLocaleString() }}</strong>
      </p>

      <div class="field" style="margin-top: 12px">
        <span>修改最新对客票面价（%）— 已写下拼单不追溯</span>
        <div class="actions">
          <el-input v-model.number="newPrice" type="number" step="0.1" style="width: 150px" />
          <button class="ghost btn-sm" type="button" @click="savePrice">更新票面价</button>
        </div>
      </div>

      <div class="field" style="margin-top: 14px">
        <span>修改每张面额（成单前有拼单时仅可改小且须整除）</span>
        <div class="actions">
          <el-input v-model.number="newDenom" type="number" style="width: 150px" />
          <button class="ghost btn-sm" type="button" @click="saveDenom">修改面额并重算张数</button>
        </div>
      </div>

      <div class="field" style="margin-top: 20px; border-top: 1px dashed var(--line); padding-top: 14px">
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
        <div style="margin-top: 10px">
          <button class="solid btn-sm" type="button" @click="doDelist">执行下架</button>
        </div>
      </div>

      <div class="sheet-actions">
        <span></span>
        <button class="ghost" type="button" @click="manageTargetId = ''">关闭</button>
      </div>
    </aside>
  </div>
</template>

<script setup lang="ts">
import {computed, ref} from 'vue';
import {ElMessage} from 'element-plus';
import {
  calcListingProgress,
  type DelistReason,
  type JoinOrderStatus,
  type ListingStatus,
  type MarketplaceListing,
} from '@ec-desk/shared';
import {useAuthStore} from '@/stores/auth';
import {useCatalog} from '@/stores/catalog';
import {useSaasStore} from '@/stores/saas';
import {formatTermChips} from '@/utils/formatTerms';
import RaiseProgressWidget from '@/components/RaiseProgressWidget.vue';
import TableSkeleton from '@/components/TableSkeleton.vue';

const auth = useAuthStore();
const saas = useSaasStore();
const catalog = useCatalog();
const manageTargetId = ref('');
const newPrice = ref(99);
const newDenom = ref(50_000);
const delistReason = ref<DelistReason>('manual_withdraw');
const delistNote = ref('');

const manageTarget = computed(() => saas.listings.find((l) => l.id === manageTargetId.value) ?? null);

function prog(item: MarketplaceListing) {
  return calcListingProgress(item);
}

function termChips(item: MarketplaceListing) {
  return formatTermChips(item.terms, item.productCode, catalog.products, catalog.params);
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
  manageTargetId.value = item.id;
  newPrice.value = item.clientNotePrice;
  newDenom.value = item.denomination;
  delistNote.value = '';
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
    manageTargetId.value = '';
  } catch (err) {
    ElMessage.error(err instanceof Error ? err.message : '下架失败');
  }
}

function statusText(s: ListingStatus) {
  return {active: '拼单中', pending_confirm: '待成单', confirmed: '已成单', delisted: '已下架'}[s];
}

function joinText(s: JoinOrderStatus) {
  return {
    pending: '待审核',
    accepted: '已接受',
    rejected: '已拒绝',
    closed: '已关闭',
    invalidated: '已失效',
    expired: '已过期',
  }[s];
}

function joinClass(s: JoinOrderStatus) {
  if (s === 'accepted') return 'teal';
  if (s === 'pending') return 'amber';
  return 'danger';
}
</script>
