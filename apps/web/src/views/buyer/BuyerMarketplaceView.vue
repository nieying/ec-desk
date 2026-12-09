<template>
  <div class="page">
    <div class="page-head">
      <div>
        <h1>Tap-on / Marketplace 拼单市场</h1>
        <p>单笔金额低于发行门槛时，发起或参与 Tap-on 拼单，按面额整数倍锁定当时对客票面价；已成单后在剩余额度内仍可继续 Tap-on 增发跟单。</p>
      </div>
      <div class="actions">
        <button
          v-if="canCreateListing"
          class="solid"
          type="button"
          data-testid="btn-open-create-tapon"
          @click="openCreateTapon"
        >
          <ActionIcon name="plus" />
          <span>发起新 Tap-on</span>
        </button>
      </div>
    </div>

    <TableSkeleton v-if="saas.backend.loading && !saas.listings.length" mode="cards" :rows="3" />
    <div v-else class="list-stack">
      <div v-for="item in saas.listings" :key="item.id" class="card-panel">
        <div class="row-top">
          <div>
            <span class="mono">{{ item.code }}</span> · <strong>{{ item.productName }} · {{ item.underlying }}</strong>
            <div class="hint">发行商 {{ saas.issuerLabel(item.issuerOrgId, item.issuerName) }} · 发起方 {{ item.initiatorName }} · 截止 {{ item.deadline }}</div>
          </div>
          <span class="badge" :class="listingStatusClass(item.status)">{{ listingStatusText(item.status) }}</span>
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
            :accepted-amount="progress(item).acceptedAmount"
            :pending-amount="progress(item).pendingAmount"
            :min-size="item.minSize"
            :max-size="item.maxSize"
            :currency="item.currency"
            :delisted="item.status === 'delisted'"
          />
        </div>

        <div v-if="item.status === 'delisted'" class="hint danger" style="margin-top: 8px">
          下架原因：{{ delistReasonText(item.delistReason) }}
          <template v-if="showNote(item.delistReason) && item.delistNote">（备注：{{ item.delistNote }}）</template>
        </div>

        <div class="actions" style="margin-top: 12px; justify-content: space-between">
          <div class="chips">
            <span v-for="chip in termChips(item)" :key="chip.key" class="chip">
              {{ chip.label }} · <strong>{{ chip.value }}</strong>
            </span>
          </div>
          <button
            v-if="canJoinListing && item.status !== 'delisted'"
            class="teal-btn btn-sm"
            type="button"
            data-testid="btn-open-join"
            :disabled="progress(item).remainingMax < item.denomination"
            @click="openJoin(item)"
          >
            {{ item.status === 'confirmed' ? 'Tap-on 再拼一笔' : '我要 Tap-on 拼单' }}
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

      <div v-if="!saas.listings.length" class="card-panel empty">当前暂无可参与的 Tap-on 拼单</div>
    </div>

    <!-- 发起新 Tap-on 抽屉 -->
    <div v-if="createOpen" class="sheet-backdrop" @click="createOpen = false"></div>
    <aside v-if="createOpen" class="sheet">
      <h2>发起新 Tap-on 拼单募集</h2>
      <p class="hint">从已释放对客价的询价单或已确认的订单条款挂出 Tap-on，邀请多方按面额整数倍共同拼单。</p>

      <div class="sub-tabs" style="margin-top: 12px">
        <button type="button" :class="{on: createForm.sourceType === 'rfq'}" @click="switchSourceType('rfq')">
          基于已释放询价 ({{ releasedRfqs.length }})
        </button>
        <button type="button" :class="{on: createForm.sourceType === 'order'}" @click="switchSourceType('order')">
          基于已有订单 ({{ tapableOrders.length }})
        </button>
      </div>

      <label v-if="createForm.sourceType === 'rfq'" class="field">
        <span>选择已释放对客价的询价单</span>
        <el-select v-model="createForm.sourceId" placeholder="请选择询价单" style="width: 100%">
          <el-option
            v-for="r in releasedRfqs"
            :key="r.id"
            :label="`${r.code} · ${r.productName} · ${r.terms.underlying || '-'} (${r.currency})`"
            :value="r.id"
          />
        </el-select>
      </label>

      <label v-else class="field">
        <span>选择已有条款的订单</span>
        <el-select v-model="createForm.sourceId" placeholder="请选择订单" style="width: 100%">
          <el-option
            v-for="o in tapableOrders"
            :key="o.id"
            :label="`${o.code} · ${o.productName} · ${o.terms.underlying || '-'} (${saas.issuerLabel(o.issuerOrgId, o.issuerName)})`"
            :value="o.id"
          />
        </el-select>
      </label>

      <div class="field-row">
        <label class="field">
          <span>对客票面价（%）</span>
          <el-input v-model.number="createForm.clientNotePrice" type="number" step="0.1" />
        </label>
        <label class="field">
          <span>每张面额（Denomination）</span>
          <el-input v-model.number="createForm.denomination" type="number" step="10000" />
        </label>
      </div>

      <div class="field-row">
        <label class="field">
          <span>最小发行额（Min Size）</span>
          <el-input v-model.number="createForm.minSize" type="number" step="100000" />
        </label>
        <label class="field">
          <span>最大募集额（Max Size）</span>
          <el-input v-model.number="createForm.maxSize" type="number" step="100000" />
        </label>
      </div>

      <label class="field">
        <span>募集截止时间</span>
        <el-input v-model="createForm.deadline" placeholder="2026-12-05 16:00" />
      </label>

      <div class="sheet-actions">
        <button class="ghost" type="button" @click="createOpen = false">取消</button>
        <button
          class="solid"
          type="button"
          data-testid="btn-submit-create-tapon"
          :disabled="!createForm.sourceId"
          @click="submitCreateTapon"
        >
          发布 Tap-on 募集
        </button>
      </div>
    </aside>

    <!-- 拼单抽屉 -->
    <div v-if="activeListing" class="sheet-backdrop" @click="activeListing = null"></div>
    <aside v-if="activeListing" class="sheet">
      <h2>提交 Tap-on 拼单 · {{ activeListing.code }}</h2>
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
        <small class="hint" :class="{danger: joinAmount <= 0 || joinAmount % activeListing.denomination !== 0}">
          对应张数：{{ joinAmount > 0 && joinAmount % activeListing.denomination === 0 ? `${joinAmount / activeListing.denomination} 张` : '必须为面额正整数倍' }}
        </small>
      </label>
      <label class="field">
        <span>锁定对客票面价</span>
        <el-input :model-value="`${activeListing.clientNotePrice}%`" disabled />
      </label>
      <div class="sheet-actions">
        <button class="ghost" type="button" @click="activeListing = null">取消</button>
        <button
          class="teal-btn"
          type="button"
          data-testid="btn-submit-join"
          :disabled="!joinClientId || joinAmount <= 0 || joinAmount % activeListing.denomination !== 0"
          @click="submitJoin"
        >
          确认写下 Tap-on 拼单
        </button>
      </div>
    </aside>
  </div>
</template>

<script setup lang="ts">
import {computed, reactive, ref} from 'vue';
import {ElMessage} from 'element-plus';
import {
  calcListingProgress,
  isDelistNoteVisibleToBuyer,
  type DelistReason,
  type JoinOrderStatus,
  type ListingStatus,
  type MarketplaceListing,
} from '@ec-desk/shared';
import {useAuthStore} from '@/stores/auth';
import {useCatalog} from '@/stores/catalog';
import {useSaasStore} from '@/stores/saas';
import {useBuyerModules} from '@/composables/useBuyerModules';
import {formatTermChips} from '@/utils/formatTerms';
import ActionIcon from '@/components/ActionIcon.vue';
import RaiseProgressWidget from '@/components/RaiseProgressWidget.vue';
import TableSkeleton from '@/components/TableSkeleton.vue';

const auth = useAuthStore();
const saas = useSaasStore();
const catalog = useCatalog();
const {hasFeature} = useBuyerModules();
const canCreateListing = computed(() => auth.can('marketplace:create') && hasFeature('marketplace', 'create'));
const canJoinListing = computed(() => auth.can('marketplace:join') && hasFeature('marketplace', 'join'));
const activeListing = ref<MarketplaceListing | null>(null);
const joinClientId = ref('');
const joinAmount = ref(100_000);

const createOpen = ref(false);
const createForm = reactive({
  sourceType: 'rfq' as 'rfq' | 'order',
  sourceId: '',
  clientNotePrice: 99,
  denomination: 100_000,
  minSize: 500_000,
  maxSize: 1_000_000,
  deadline: '2026-12-05 16:00',
});

const releasedRfqs = computed(() =>
  saas.visibleRfqs.filter((r) => r.status === 'released' && r.issuerQuotes.some((q) => q.status === 'released')),
);

const tapableOrders = computed(() =>
  saas.visibleOrders.filter((o) => o.status === 'confirmed' || o.status === 'settled'),
);

function progress(item: MarketplaceListing) {
  return calcListingProgress(item);
}

function termChips(item: MarketplaceListing) {
  return formatTermChips(item.terms, item.productCode, catalog.products, catalog.params);
}

function myJoins(item: MarketplaceListing) {
  return item.joins.filter((j) => j.buyerOrgId === saas.session.buyerOrgId);
}

function switchSourceType(type: 'rfq' | 'order') {
  createForm.sourceType = type;
  if (type === 'rfq') {
    createForm.sourceId = releasedRfqs.value[0]?.id || '';
  } else {
    createForm.sourceId = tapableOrders.value[0]?.id || '';
  }
}

function openCreateTapon() {
  if (releasedRfqs.value.length) {
    switchSourceType('rfq');
  } else {
    switchSourceType('order');
  }
  createForm.clientNotePrice = 99;
  createForm.denomination = 100_000;
  createForm.minSize = 500_000;
  createForm.maxSize = 1_000_000;
  createForm.deadline = '2026-12-05 16:00';
  createOpen.value = true;
}

async function submitCreateTapon() {
  try {
    if (createForm.sourceType === 'rfq') {
      await saas.launchListingFromRfq(createForm.sourceId, {
        denomination: createForm.denomination,
        minSize: createForm.minSize,
        maxSize: createForm.maxSize,
        deadline: createForm.deadline,
      });
    } else {
      await saas.launchListingFromOrder(createForm.sourceId, {
        denomination: createForm.denomination,
        minSize: createForm.minSize,
        maxSize: createForm.maxSize,
        deadline: createForm.deadline,
        clientNotePrice: createForm.clientNotePrice,
      });
    }
    createOpen.value = false;
    ElMessage.success('已挂出新的 Tap-on 拼单募集');
  } catch (err) {
    ElMessage.error(err instanceof Error ? err.message : '发起 Tap-on 失败');
  }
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
    ElMessage.success('Tap-on 拼单已提交，当前计入待处理募集额');
    activeListing.value = null;
  } catch (err) {
    ElMessage.error(err instanceof Error ? err.message : '拼单失败');
  }
}

function showNote(reason?: DelistReason) {
  return isDelistNoteVisibleToBuyer(reason);
}

function listingStatusText(status: ListingStatus) {
  return {active: '拼单中', pending_confirm: '待成单', confirmed: '已成单（可续拼）', delisted: '已下架'}[status];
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
