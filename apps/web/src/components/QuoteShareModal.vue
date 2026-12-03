<template>
  <el-dialog
    :model-value="open"
    width="min(1040px, 95vw)"
    top="3vh"
    class="quote-share-dialog"
    destroy-on-close
    @update:model-value="emit('update:open', $event)"
  >
    <template #header>
      <div class="qs-head">
        <div>
          <div class="qs-title">生成对客报价图片</div>
          <div class="qs-sub">
            2x Retina 高清报价单 · 仅输出对客价（系统自动屏蔽内部裸价与加点），可直接复制粘贴发送给客户
          </div>
        </div>
        <span class="qs-safe-pill">对客安全模式 · 零内部价泄露</span>
      </div>
    </template>

    <div class="qs-layout">
      <!-- 左侧：配置面板 -->
      <div class="qs-controls">
        <div class="qs-sec" v-if="rfq && releasedQuotes.length > 0">
          <div class="qs-sec-title">
            选择纳入图片的报价（{{ selectedQuoteIds.length }}/{{ releasedQuotes.length }}）
          </div>
          <div class="qs-quote-checks">
            <label
              v-for="(q, idx) in releasedQuotes"
              :key="q.id"
              class="qs-q-item"
              :class="{active: selectedQuoteIds.includes(q.id)}"
            >
              <input
                type="checkbox"
                :checked="selectedQuoteIds.includes(q.id)"
                @change="toggleQuote(q.id)"
              />
              <div class="qs-q-body">
                <div class="qs-q-top">
                  <strong>{{ hideIssuerName ? `发行商 ${String.fromCharCode(65 + idx)}` : saas.issuerLabel(q.issuerOrgId, q.issuerName) }}</strong>
                  <span class="qs-q-price mono">{{ q.clientPrice }}{{ rfq.solveSuffix }}</span>
                </div>
                <div class="qs-q-meta">
                  <span v-if="q.validUntil">有效至 {{ q.validUntil }}</span>
                  <span v-if="q.contractMode">{{ q.contractMode === 'own' ? '直签通道' : '平台通道' }}</span>
                </div>
              </div>
            </label>
          </div>
        </div>

        <div class="qs-sec">
          <div class="qs-sec-title">卡片视觉主题</div>
          <div class="qs-theme-row">
            <button
              type="button"
              class="qs-theme-btn"
              :class="{active: theme === 'light'}"
              @click="theme = 'light'"
            >
              <span class="qs-swatch light"></span>
              <span>私行典雅浅色</span>
            </button>
            <button
              type="button"
              class="qs-theme-btn"
              :class="{active: theme === 'dark'}"
              @click="theme = 'dark'"
            >
              <span class="qs-swatch dark"></span>
              <span>投行尊享暗黑</span>
            </button>
          </div>
        </div>

        <div class="qs-sec">
          <div class="qs-sec-title">隐私脱敏设置</div>
          <div class="qs-switches">
            <label class="qs-switch-row">
              <span>隐藏发行商名称（匿名显示 发行商 A/B）</span>
              <el-switch v-model="hideIssuerName" size="small" />
            </label>
            <label class="qs-switch-row">
              <span>隐藏终端客户名（适合通用渠道转发）</span>
              <el-switch v-model="hideClientName" size="small" />
            </label>
            <label class="qs-switch-row">
              <span>展示市场参考免责声明</span>
              <el-switch v-model="showDisclaimer" size="small" />
            </label>
          </div>
        </div>

        <div class="qs-sec">
          <div class="qs-sec-title">定制抬头与备注</div>
          <div class="qs-form-grid">
            <div>
              <div class="qs-lbl">机构品牌抬头</div>
              <el-input v-model="brandTitle" size="small" placeholder="例如：Helvetia Private Wealth" />
            </div>
            <div>
              <div class="qs-lbl">客户称呼（可选）</div>
              <el-input v-model="greeting" size="small" placeholder="例如：尊敬的张先生，以下为最新结构化参考报价" />
            </div>
            <div>
              <div class="qs-lbl">投顾补充说明（可选）</div>
              <el-input
                v-model="remark"
                type="textarea"
                :rows="2"
                size="small"
                placeholder="例如：以上报价为指示性参考价格，确认下单前以市场实时刷新为准。"
              />
            </div>
          </div>
        </div>
      </div>

      <!-- 右侧：实时高清 Canvas 预览 -->
      <div class="qs-preview-pane">
        <div class="qs-preview-bar">
          <span>实时预览（2x Retina 高清输出 · {{ canvasLogicalW }} × {{ canvasLogicalH }}px）</span>
          <span class="qs-hint">右键图片也可另存为</span>
        </div>
        <div class="qs-canvas-stage">
          <canvas ref="canvasRef" class="qs-canvas" />
        </div>
      </div>
    </div>

    <template #footer>
      <div class="qs-footer">
        <el-button @click="copyTextSummary">复制纯文本报价</el-button>
        <div class="qs-footer-right">
          <el-button @click="emit('update:open', false)">关闭</el-button>
          <el-button @click="downloadPng">下载高清 PNG</el-button>
          <el-button type="primary" :loading="copying" @click="copyImageToClipboard">
            一键复制图片（可直接粘贴发送）
          </el-button>
        </div>
      </div>
    </template>
  </el-dialog>
</template>

<script setup lang="ts">
import {computed, nextTick, ref, watch} from 'vue';
import {ElMessage} from 'element-plus';
import type {DailyQuoteItem, IssuerQuote, RfqRequest} from '@ec-desk/shared';
import {useAuthStore} from '../stores/auth';
import {useSaasStore} from '../stores/saas';

const props = defineProps<{
  open: boolean;
  rfq?: RfqRequest | null;
  initialQuoteId?: string;
  dailyQuote?: DailyQuoteItem | null;
}>();

const emit = defineEmits<{
  (e: 'update:open', val: boolean): void;
}>();

const auth = useAuthStore();
const saas = useSaasStore();
const canvasRef = ref<HTMLCanvasElement | null>(null);

const theme = ref<'light' | 'dark'>('light');
const hideIssuerName = ref(false);
const hideClientName = ref(false);
const showDisclaimer = ref(true);
const brandTitle = ref('');
const greeting = ref('');
const remark = ref('');
const selectedQuoteIds = ref<string[]>([]);
const copying = ref(false);

const canvasLogicalW = 720;
const canvasLogicalH = ref(760);

const releasedQuotes = computed<IssuerQuote[]>(() => {
  if (!props.rfq) return [];
  return props.rfq.issuerQuotes.filter((q) => q.status === 'released' && q.clientPrice != null);
});

const activeQuotes = computed<IssuerQuote[]>(() => {
  const map = new Set(selectedQuoteIds.value);
  return releasedQuotes.value.filter((q) => map.has(q.id));
});

function initState() {
  const defaultBrand =
    auth.user?.side === 'buyer'
      ? props.rfq?.buyerOrgName || saas.currentBuyerOrg?.name || 'Structured Products Desk'
      : 'S&P Worker Private Wealth Desk';
  brandTitle.value = defaultBrand;
  if (props.rfq) {
    const rawClient = (props.rfq.endClientName || '').trim();
    const isPlaceholderClient = !rawClient || /未指定|待分配|暂未|匿名/.test(rawClient);
    greeting.value = !isPlaceholderClient
      ? `致 ${rawClient} · 结构化票据参考报价单`
      : '结构化票据最新参考报价单';
    if (props.initialQuoteId && releasedQuotes.value.some((q) => q.id === props.initialQuoteId)) {
      selectedQuoteIds.value = [props.initialQuoteId];
    } else {
      selectedQuoteIds.value = releasedQuotes.value.map((q) => q.id);
    }
  } else if (props.dailyQuote) {
    greeting.value = '每日精选结构化票据参考报价';
    selectedQuoteIds.value = [];
  }
  remark.value = '';
}

function toggleQuote(id: string) {
  const idx = selectedQuoteIds.value.indexOf(id);
  if (idx >= 0) {
    if (selectedQuoteIds.value.length === 1) {
      ElMessage.warning('至少保留 1 条报价用于生成图片');
      return;
    }
    selectedQuoteIds.value = selectedQuoteIds.value.filter((item) => item !== id);
  } else {
    selectedQuoteIds.value = [...selectedQuoteIds.value, id];
  }
}

function getStructuredItems(): Array<{label: string; value: string}> {
  const items: Array<{label: string; value: string}> = [];
  if (props.rfq) {
    const t = props.rfq.terms || {};
    const solveKey = props.rfq.solveKey;
    const isAqDq = ['AQ', 'DQ'].includes(props.rfq.productCode);
    const isPhysical = String(t.settlementType) === '1' || String(t.settlementType) === 'Physical';
    items.push({label: '产品结构', value: `${props.rfq.productName} (${props.rfq.productCode})`});
    items.push({label: '挂钩标的', value: String(t.underlying || '—')});
    if (isAqDq && isPhysical) {
      items.push({label: '意向接股数', value: `${Number(props.rfq.notional || 0).toLocaleString()} 股/日 (${props.rfq.currency})`});
    } else if (props.rfq.productCode === 'VAN' && isPhysical) {
      items.push({label: '意向总股数', value: `${Number(props.rfq.notional || 0).toLocaleString()} 股 (${props.rfq.currency})`});
    } else {
      items.push({
        label: '名义本金',
        value: `${props.rfq.currency} ${Number(props.rfq.notional || 0).toLocaleString()}`,
      });
    }
    const tenor = t.tenor ? `${t.tenor}${/^\d+$/.test(String(t.tenor)) ? ' 个月' : ''}` : '—';
    items.push({label: '产品期限', value: tenor});
    if (t.strike && solveKey !== 'strike') items.push({label: '执行价 (Strike)', value: `${t.strike}%`});
    if (t.ki && t.kiType && t.kiType !== 'NONE') items.push({label: `敲入障碍 (${t.kiType})`, value: `${t.ki}%`});
    if (t.ko && solveKey !== 'ko') items.push({label: '敲出障碍 (KO)', value: `${t.ko}%`});
    if (t.coupon && solveKey !== 'couponPA') items.push({label: '目标票息', value: `${t.coupon}% p.a.`});
    if (t.issuePrice && solveKey !== 'notePrice') items.push({label: '发行价', value: `${t.issuePrice}%`});
    if (t.participation && solveKey !== 'participation') items.push({label: '参与率', value: `${t.participation}%`});
    if (t.cap) items.push({label: '收益封顶', value: `${t.cap}%`});
    if (t.protection) items.push({label: '到期保本率', value: `${t.protection}%`});
    if (t.obsFreq) items.push({label: '观察频率', value: `${t.obsFreq}${/^\d+$/.test(String(t.obsFreq)) ? ' 个月' : ''}`});
    if (t.settlementType) {
      items.push({label: '交割方式', value: isPhysical ? '实物交割' : '现金交割'});
    }
    const rawClient = (props.rfq.endClientName || '').trim();
    const isPlaceholderClient = !rawClient || /未指定|待分配|暂未|匿名/.test(rawClient);
    if (!hideClientName.value && !isPlaceholderClient) {
      items.push({label: '指定客户', value: rawClient});
    }
    items.push({label: '询价单号', value: props.rfq.code});
  } else if (props.dailyQuote) {
    const d = props.dailyQuote;
    const t = d.terms || {};
    items.push({label: '产品结构', value: `${d.productName} (${d.productCode})`});
    items.push({label: '挂钩标的', value: d.underlying});
    items.push({label: '产品期限', value: `${d.tenor} 个月`});
    items.push({label: '币种', value: d.currency});
    if (t.strike) items.push({label: '执行价 (Strike)', value: `${t.strike}%`});
    if (t.ki) items.push({label: '敲入障碍 (KI)', value: `${t.ki}%`});
    if (t.ko) items.push({label: '敲出障碍 (KO)', value: `${t.ko}%`});
    if (t.obsFreq) items.push({label: '观察频率', value: String(t.obsFreq)});
    items.push({label: '有效日期', value: d.validDate});
  }
  return items;
}

function getQuoteRows(): Array<{issuer: string; price: string; validUntil: string; tag: string}> {
  if (props.rfq) {
    const suffix = props.rfq.solveSuffix || '';
    return activeQuotes.value.map((q, idx) => ({
      issuer: hideIssuerName.value
        ? `发行商 ${String.fromCharCode(65 + idx)}`
        : saas.issuerLabel(q.issuerOrgId, q.issuerName),
      price: q.clientPrice != null ? `${q.clientPrice}${suffix}` : '—',
      validUntil: q.validUntil || '以实时刷新为准',
      tag: q.contractMode === 'own' ? '机构直签' : '平台通道',
    }));
  }
  if (props.dailyQuote) {
    return [
      {
        issuer: hideIssuerName.value
          ? '发行商 A'
          : saas.issuerLabel(props.dailyQuote.issuerOrgId, props.dailyQuote.issuerName),
        price: `${props.dailyQuote.clientPrice}%`,
        validUntil: `${props.dailyQuote.validDate} 当日参考`,
        tag: `晨间精选 · ${props.dailyQuote.solveTitle}`,
      },
    ];
  }
  return [];
}

function roundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function wrapLines(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string[] {
  if (!text) return [];
  const paragraphs = text.split('\n');
  const lines: string[] = [];
  for (const p of paragraphs) {
    let cur = '';
    for (const ch of p) {
      const test = cur + ch;
      if (ctx.measureText(test).width > maxWidth && cur) {
        lines.push(cur);
        cur = ch;
      } else {
        cur = test;
      }
    }
    if (cur) lines.push(cur);
  }
  return lines;
}

function drawQuoteCard() {
  const canvas = canvasRef.value;
  if (!canvas) return;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const isDark = theme.value === 'dark';
  const palette = isDark
    ? {
        bgOuter: '#0b1220',
        cardBg: '#111b2e',
        cardBorder: '#243554',
        headerGradA: '#132442',
        headerGradB: '#1d3766',
        accent: '#e3b341',
        accentSoft: 'rgba(227, 179, 65, 0.16)',
        textPrimary: '#f8fafc',
        textSecondary: '#cbd5e1',
        textMuted: '#8da2c0',
        boxBg: '#17233a',
        boxBorder: '#253759',
        rowHover: '#192842',
        priceColor: '#fbbf24',
        divider: '#223352',
      }
    : {
        bgOuter: '#eef2f7',
        cardBg: '#ffffff',
        cardBorder: '#dbe3ef',
        headerGradA: '#102a56',
        headerGradB: '#1d4ed8',
        accent: '#1d4ed8',
        accentSoft: '#eff6ff',
        textPrimary: '#0f172a',
        textSecondary: '#334155',
        textMuted: '#64748b',
        boxBg: '#f8fafc',
        boxBorder: '#e2e8f0',
        rowHover: '#f8fbff',
        priceColor: '#1d4ed8',
        divider: '#e2e8f0',
      };

  const termItems = getStructuredItems();
  const quoteRows = getQuoteRows();

  // 先预估总高度
  const W = canvasLogicalW;
  const pad = 28;
  const cardX = pad;
  const cardW = W - pad * 2;
  const headerH = 128;
  const termRowCount = Math.ceil(termItems.length / 2);
  const termBlockH = 44 + termRowCount * 46 + 14;
  const quoteBlockH = 54 + Math.max(quoteRows.length, 1) * 58 + 14;

  // 临时测备注行数
  ctx.font = '13px -apple-system, BlinkMacSystemFont, "PingFang SC", "Helvetica Neue", sans-serif';
  const remarkLines = remark.value.trim() ? wrapLines(ctx, remark.value.trim(), cardW - 64) : [];
  const remarkBlockH = remarkLines.length ? 36 + remarkLines.length * 20 + 16 : 0;
  const disclaimerH = showDisclaimer.value ? 72 : 24;

  const totalH = pad + headerH + 20 + quoteBlockH + 18 + termBlockH + (remarkBlockH ? remarkBlockH + 16 : 0) + disclaimerH + pad;
  canvasLogicalH.value = Math.max(560, Math.ceil(totalH));

  const dpr = 2;
  canvas.width = W * dpr;
  canvas.height = canvasLogicalH.value * dpr;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

  // 背景
  ctx.fillStyle = palette.bgOuter;
  ctx.fillRect(0, 0, W, canvasLogicalH.value);

  // 主卡片阴影 + 底板
  const cardH = canvasLogicalH.value - pad * 2;
  ctx.save();
  ctx.shadowColor = isDark ? 'rgba(0,0,0,0.45)' : 'rgba(15,23,42,0.10)';
  ctx.shadowBlur = 24;
  ctx.shadowOffsetY = 8;
  roundRect(ctx, cardX, pad, cardW, cardH, 16);
  ctx.fillStyle = palette.cardBg;
  ctx.fill();
  ctx.restore();

  roundRect(ctx, cardX, pad, cardW, cardH, 16);
  ctx.strokeStyle = palette.cardBorder;
  ctx.lineWidth = 1;
  ctx.stroke();

  // 顶部渐变 Banner
  ctx.save();
  roundRect(ctx, cardX, pad, cardW, headerH, 16);
  ctx.clip();
  const grad = ctx.createLinearGradient(cardX, pad, cardX + cardW, pad + headerH);
  grad.addColorStop(0, palette.headerGradA);
  grad.addColorStop(1, palette.headerGradB);
  ctx.fillStyle = grad;
  ctx.fillRect(cardX, pad, cardW, headerH);
  // 底部补直边
  ctx.fillRect(cardX, pad + headerH - 18, cardW, 18);
  // 装饰微光圆
  ctx.fillStyle = isDark ? 'rgba(227,179,65,0.09)' : 'rgba(255,255,255,0.08)';
  ctx.beginPath();
  ctx.arc(cardX + cardW - 40, pad + 26, 92, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // Banner 文字
  const innerX = cardX + 28;
  const innerW = cardW - 56;
  ctx.fillStyle = isDark ? '#e3b341' : 'rgba(255,255,255,0.82)';
  ctx.font = '600 12px -apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif';
  ctx.fillText((brandTitle.value || 'S&P PRIVATE WEALTH').toUpperCase(), innerX, pad + 34);

  const nowStr = new Date().toLocaleString('zh-CN', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
  ctx.fillStyle = 'rgba(255,255,255,0.72)';
  ctx.font = '12px -apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif';
  const timeW = ctx.measureText(nowStr).width;
  ctx.fillText(nowStr, cardX + cardW - 28 - timeW, pad + 34);

  const headline = props.rfq
    ? `${props.rfq.productName} · ${props.rfq.terms?.underlying || ''}`
    : props.dailyQuote
      ? `${props.dailyQuote.productName} · ${props.dailyQuote.underlying}`
      : '结构化票据参考报价';
  ctx.fillStyle = '#ffffff';
  ctx.font = '700 22px -apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif';
  ctx.fillText(headline.slice(0, 42), innerX, pad + 72);

  ctx.fillStyle = 'rgba(255,255,255,0.86)';
  ctx.font = '13px -apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif';
  ctx.fillText((greeting.value || '结构化票据指示性对客报价单').slice(0, 56), innerX, pad + 102);

  let y = pad + headerH + 20;

  // 报价高亮区块
  ctx.fillStyle = palette.textPrimary;
  ctx.font = '700 14px -apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif';
  const solveLabel = props.rfq?.solveTitle
    ? `（求解目标：${props.rfq.solveTitle}）`
    : props.dailyQuote?.solveTitle
      ? `（求解目标：${props.dailyQuote.solveTitle}）`
      : '';
  ctx.fillText(`对客参考报价${solveLabel}`, innerX, y + 18);

  y += 32;
  if (quoteRows.length === 0) {
    roundRect(ctx, innerX, y, innerW, 56, 10);
    ctx.fillStyle = palette.boxBg;
    ctx.fill();
    ctx.fillStyle = palette.textMuted;
    ctx.font = '13px -apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif';
    ctx.fillText('暂无已释放的对客报价', innerX + 18, y + 33);
    y += 70;
  } else {
    quoteRows.forEach((row, idx) => {
      roundRect(ctx, innerX, y, innerW, 52, 10);
      ctx.fillStyle = idx === 0 ? palette.accentSoft : palette.boxBg;
      ctx.fill();
      ctx.strokeStyle = idx === 0 ? palette.accent : palette.boxBorder;
      ctx.lineWidth = idx === 0 ? 1.4 : 1;
      ctx.stroke();

      // 发行商名 + 标签
      ctx.fillStyle = palette.textPrimary;
      ctx.font = '700 15px -apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif';
      ctx.fillText(row.issuer, innerX + 16, y + 24);

      ctx.fillStyle = palette.textMuted;
      ctx.font = '12px -apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif';
      ctx.fillText(`${row.tag} · 有效至 ${row.validUntil}`, innerX + 16, y + 42);

      // 右侧对客价大字
      ctx.fillStyle = palette.priceColor;
      ctx.font = '700 20px "SF Mono", Menlo, Monaco, Consolas, monospace';
      const pW = ctx.measureText(row.price).width;
      ctx.fillText(row.price, innerX + innerW - 18 - pW, y + 33);

      y += 58;
    });
    y += 10;
  }

  // 核心条款网格（2 列）
  ctx.fillStyle = palette.textPrimary;
  ctx.font = '700 14px -apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif';
  ctx.fillText('核心产品条款摘要', innerX, y + 16);
  y += 28;

  const colGap = 12;
  const colW = (innerW - colGap) / 2;
  termItems.forEach((item, idx) => {
    const col = idx % 2;
    const row = Math.floor(idx / 2);
    const bx = innerX + col * (colW + colGap);
    const by = y + row * 46;

    roundRect(ctx, bx, by, colW, 38, 8);
    ctx.fillStyle = palette.boxBg;
    ctx.fill();
    ctx.strokeStyle = palette.boxBorder;
    ctx.lineWidth = 1;
    ctx.stroke();

    ctx.fillStyle = palette.textMuted;
    ctx.font = '12px -apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif';
    ctx.fillText(item.label, bx + 12, by + 23);

    ctx.fillStyle = palette.textPrimary;
    ctx.font = '600 13px -apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif';
    const valStr = item.value.length > 22 ? `${item.value.slice(0, 21)}…` : item.value;
    const vW = ctx.measureText(valStr).width;
    ctx.fillText(valStr, bx + colW - 12 - vW, by + 23);
  });

  y += termRowCount * 46 + 14;

  // 投顾补充说明
  if (remarkLines.length > 0) {
    const rH = 30 + remarkLines.length * 20;
    roundRect(ctx, innerX, y, innerW, rH, 8);
    ctx.fillStyle = palette.boxBg;
    ctx.fill();
    ctx.strokeStyle = palette.boxBorder;
    ctx.lineWidth = 1;
    ctx.stroke();

    ctx.fillStyle = palette.textMuted;
    ctx.font = '600 11px -apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif';
    ctx.fillText('补充说明', innerX + 12, y + 18);

    ctx.fillStyle = palette.textSecondary;
    ctx.font = '13px -apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif';
    remarkLines.forEach((line, idx) => {
      ctx.fillText(line, innerX + 12, y + 38 + idx * 20);
    });
    y += rH + 16;
  }

  // 底部合规声明
  if (showDisclaimer.value) {
    ctx.strokeStyle = palette.divider;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(innerX, y);
    ctx.lineTo(innerX + innerW, y);
    ctx.stroke();

    ctx.fillStyle = palette.textMuted;
    ctx.font = '11px -apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif';
    ctx.fillText(
      '风险提示与声明：本报价单仅作指示性参考，不构成正式要约或投资建议；最终成交价格与条款以',
      innerX,
      y + 22,
    );
    ctx.fillText(
      '发行商实际执行回执及最终条款书 (Final Term Sheet) 为准。结构化票据存在本金亏损风险。',
      innerX,
      y + 40,
    );
  }
}

async function copyImageToClipboard() {
  const canvas = canvasRef.value;
  if (!canvas) return;
  copying.value = true;
  try {
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
    if (!blob) throw new Error('图片生成失败');
    if (navigator.clipboard && 'ClipboardItem' in window) {
      await navigator.clipboard.write([new ClipboardItem({'image/png': blob})]);
      ElMessage.success('高清报价图片已复制到剪贴板，可直接 Ctrl/Cmd+V 粘贴到微信或邮件');
    } else {
      downloadPng();
      ElMessage.info('当前浏览器不支持剪贴板写入图片，已自动为您下载 PNG 文件');
    }
  } catch (err) {
    downloadPng();
    ElMessage.warning(`剪贴板权限受限，已改为自动下载 PNG（${(err as Error).message}）`);
  } finally {
    copying.value = false;
  }
}

function downloadPng() {
  const canvas = canvasRef.value;
  if (!canvas) return;
  const code = props.rfq?.code || props.dailyQuote?.productCode || 'quote';
  const a = document.createElement('a');
  a.href = canvas.toDataURL('image/png');
  a.download = `报价单_${code}_${new Date().toISOString().slice(0, 10)}.png`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  ElMessage.success('高清 PNG 报价图已下载');
}

async function copyTextSummary() {
  const items = getStructuredItems();
  const rows = getQuoteRows();
  const lines = [
    `【${brandTitle.value || '结构化票据参考报价'}】`,
    greeting.value,
    '',
    '▶ 对客参考报价：',
    ...rows.map((r) => `  - ${r.issuer}：${r.price}（有效至 ${r.validUntil}）`),
    '',
    '▶ 产品核心条款：',
    ...items.map((it) => `  - ${it.label}：${it.value}`),
  ];
  if (remark.value.trim()) {
    lines.push('', `▶ 补充说明：${remark.value.trim()}`);
  }
  lines.push('', '（指示性报价，最终以成交确认书为准）');
  try {
    await navigator.clipboard.writeText(lines.join('\n'));
    ElMessage.success('纯文本报价摘要已复制到剪贴板');
  } catch {
    ElMessage.warning('剪贴板复制失败，请手动复制');
  }
}

watch(
  () => [props.open, props.rfq?.id, props.initialQuoteId, props.dailyQuote?.id],
  async ([isOpen]) => {
    if (isOpen) {
      initState();
      await nextTick();
      drawQuoteCard();
    }
  },
  {immediate: true},
);

watch(
  [theme, hideIssuerName, hideClientName, showDisclaimer, brandTitle, greeting, remark, selectedQuoteIds],
  () => {
    if (props.open) drawQuoteCard();
  },
  {deep: true},
);
</script>

<style scoped>
.qs-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  flex-wrap: wrap;
}
.qs-title {
  font-size: 16px;
  font-weight: 700;
  color: var(--ink);
}
.qs-sub {
  font-size: 12px;
  color: var(--muted);
  margin-top: 2px;
}
.qs-safe-pill {
  font-size: 11px;
  font-weight: 600;
  color: var(--teal);
  background: var(--teal-soft);
  border: 1px solid color-mix(in srgb, var(--teal) 35%, transparent);
  padding: 4px 10px;
  border-radius: 999px;
}
.qs-layout {
  display: grid;
  grid-template-columns: 330px minmax(0, 1fr);
  gap: 20px;
  align-items: start;
}
.qs-controls {
  display: flex;
  flex-direction: column;
  gap: 14px;
  max-height: 70vh;
  overflow-y: auto;
  padding-right: 4px;
}
.qs-sec {
  background: var(--surface-2);
  border: 1px solid var(--line);
  border-radius: 10px;
  padding: 12px;
}
.qs-sec-title {
  font-size: 12px;
  font-weight: 700;
  color: var(--ink);
  margin-bottom: 10px;
}
.qs-quote-checks {
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.qs-q-item {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  padding: 8px 10px;
  border: 1px solid var(--line);
  border-radius: 8px;
  background: var(--surface-1);
  color: var(--ink);
  cursor: pointer;
  transition: border-color 0.15s ease, background 0.15s ease;
}
.qs-q-item.active {
  border-color: var(--teal);
  background: var(--teal-soft);
}
.qs-q-body {
  flex: 1;
  min-width: 0;
}
.qs-q-top {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 8px;
  font-size: 13px;
}
.qs-q-price {
  color: var(--teal);
  font-weight: 700;
}
.qs-q-meta {
  display: flex;
  gap: 8px;
  font-size: 11px;
  color: var(--muted);
  margin-top: 2px;
}
.qs-theme-row {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 8px;
}
.qs-theme-btn {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 8px 10px;
  border: 1px solid var(--line);
  border-radius: 8px;
  background: var(--surface-1);
  font-size: 12px;
  font-weight: 600;
  color: var(--ink);
  cursor: pointer;
}
.qs-theme-btn.active {
  border-color: var(--teal);
  color: var(--teal);
  background: var(--teal-soft);
}
.qs-swatch {
  width: 16px;
  height: 16px;
  border-radius: 4px;
  border: 1px solid var(--line);
}
.qs-swatch.light {
  background: linear-gradient(135deg, #1d4ed8 45%, #ffffff 45%);
}
.qs-swatch.dark {
  background: linear-gradient(135deg, #0b1220 50%, #e3b341 50%);
}
.qs-switches {
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.qs-switch-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  font-size: 12px;
  color: var(--ink);
}
.qs-form-grid {
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.qs-lbl {
  font-size: 11px;
  color: var(--muted);
  margin-bottom: 4px;
}
.qs-preview-pane {
  display: flex;
  flex-direction: column;
  background: var(--surface-2);
  border: 1px solid var(--line);
  border-radius: 12px;
  overflow: hidden;
}
.qs-preview-bar {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 8px 14px;
  font-size: 12px;
  color: var(--muted);
  background: var(--surface-1);
  border-bottom: 1px solid var(--line);
}
.qs-hint {
  color: var(--muted);
  font-size: 11px;
}
.qs-canvas-stage {
  padding: 16px;
  max-height: 66vh;
  overflow: auto;
  display: flex;
  justify-content: center;
  align-items: flex-start;
}
.qs-canvas {
  width: 100%;
  max-width: 600px;
  height: auto;
  border-radius: 10px;
  display: block;
}
.qs-footer {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 12px;
  flex-wrap: wrap;
}
.qs-footer-right {
  display: flex;
  gap: 8px;
  flex-wrap: wrap;
}
.mono {
  font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
}

@media (max-width: 900px) {
  .qs-layout {
    grid-template-columns: 1fr;
    gap: 14px;
  }
  .qs-preview-pane {
    order: -1;
  }
  .qs-hint {
    display: none;
  }
  .qs-canvas-stage {
    padding: 10px;
    max-height: 40vh;
  }
  .qs-controls {
    max-height: none;
    overflow: visible;
    padding-right: 0;
  }
  .qs-footer {
    flex-direction: column;
    align-items: stretch;
  }
  .qs-footer-right {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 8px;
  }
  .qs-footer-right .el-button:last-child {
    grid-column: 1 / -1;
    margin-left: 0;
  }
  .qs-footer-right .el-button {
    margin-left: 0;
  }
}
</style>
