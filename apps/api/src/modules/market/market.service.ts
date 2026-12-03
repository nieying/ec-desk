import {Injectable, Logger} from '@nestjs/common';
import {
  getHolidaysForMarkets,
  parseUnderlyingTicker,
  round2,
  type EquityMarket,
  type MarketHolidayItem,
  type StockQuote,
  type StockSearchItem,
} from '@ec-desk/shared';

interface CatalogEquity {
  symbol: string;
  yahooSymbol: string;
  name: string;
  zhName: string;
  market: EquityMarket;
  exchange: string;
  currency: string;
  fallbackPrice: number;
}

const POPULAR_EQUITIES: CatalogEquity[] = [
  // 美股 US
  {symbol: 'NVDA.US', yahooSymbol: 'NVDA', name: 'NVIDIA Corporation', zhName: '英伟达', market: 'US', exchange: 'NASDAQ', currency: 'USD', fallbackPrice: 156.67},
  {symbol: 'AAPL.US', yahooSymbol: 'AAPL', name: 'Apple Inc.', zhName: '苹果', market: 'US', exchange: 'NASDAQ', currency: 'USD', fallbackPrice: 228.5},
  {symbol: 'MSFT.US', yahooSymbol: 'MSFT', name: 'Microsoft Corporation', zhName: '微软', market: 'US', exchange: 'NASDAQ', currency: 'USD', fallbackPrice: 425.2},
  {symbol: 'TSLA.US', yahooSymbol: 'TSLA', name: 'Tesla, Inc.', zhName: '特斯拉', market: 'US', exchange: 'NASDAQ', currency: 'USD', fallbackPrice: 345.0},
  {symbol: 'META.US', yahooSymbol: 'META', name: 'Meta Platforms, Inc.', zhName: 'Meta / 脸书', market: 'US', exchange: 'NASDAQ', currency: 'USD', fallbackPrice: 590.4},
  {symbol: 'AMZN.US', yahooSymbol: 'AMZN', name: 'Amazon.com, Inc.', zhName: '亚马逊', market: 'US', exchange: 'NASDAQ', currency: 'USD', fallbackPrice: 210.8},
  {symbol: 'GOOGL.US', yahooSymbol: 'GOOGL', name: 'Alphabet Inc.', zhName: '谷歌', market: 'US', exchange: 'NASDAQ', currency: 'USD', fallbackPrice: 178.3},
  {symbol: 'AMD.US', yahooSymbol: 'AMD', name: 'Advanced Micro Devices', zhName: '超威半导体 / AMD', market: 'US', exchange: 'NASDAQ', currency: 'USD', fallbackPrice: 142.6},
  {symbol: 'AVGO.US', yahooSymbol: 'AVGO', name: 'Broadcom Inc.', zhName: '博通', market: 'US', exchange: 'NASDAQ', currency: 'USD', fallbackPrice: 176.0},
  {symbol: 'TSM.US', yahooSymbol: 'TSM', name: 'Taiwan Semiconductor ADR', zhName: '台积电 ADR', market: 'US', exchange: 'NYSE', currency: 'USD', fallbackPrice: 192.4},
  {symbol: 'NFLX.US', yahooSymbol: 'NFLX', name: 'Netflix, Inc.', zhName: '奈飞', market: 'US', exchange: 'NASDAQ', currency: 'USD', fallbackPrice: 880.0},
  {symbol: 'JPM.US', yahooSymbol: 'JPM', name: 'JPMorgan Chase & Co.', zhName: '摩根大通', market: 'US', exchange: 'NYSE', currency: 'USD', fallbackPrice: 242.0},
  {symbol: 'COIN.US', yahooSymbol: 'COIN', name: 'Coinbase Global, Inc.', zhName: 'Coinbase', market: 'US', exchange: 'NASDAQ', currency: 'USD', fallbackPrice: 295.0},
  {symbol: 'PLTR.US', yahooSymbol: 'PLTR', name: 'Palantir Technologies', zhName: 'Palantir', market: 'US', exchange: 'NASDAQ', currency: 'USD', fallbackPrice: 66.5},
  {symbol: 'BABA.US', yahooSymbol: 'BABA', name: 'Alibaba Group ADR', zhName: '阿里巴巴 ADR', market: 'US', exchange: 'NYSE', currency: 'USD', fallbackPrice: 92.5},
  {symbol: 'PDD.US', yahooSymbol: 'PDD', name: 'PDD Holdings Inc.', zhName: '拼多多', market: 'US', exchange: 'NASDAQ', currency: 'USD', fallbackPrice: 112.0},
  {symbol: 'SPY.US', yahooSymbol: 'SPY', name: 'SPDR S&P 500 ETF', zhName: '标普500 ETF', market: 'US', exchange: 'NYSE ARCA', currency: 'USD', fallbackPrice: 598.0},
  {symbol: 'QQQ.US', yahooSymbol: 'QQQ', name: 'Invesco QQQ Trust', zhName: '纳斯达克100 ETF', market: 'US', exchange: 'NASDAQ', currency: 'USD', fallbackPrice: 512.0},
  // 港股 HK
  {symbol: '0700.HK', yahooSymbol: '0700.HK', name: 'Tencent Holdings Limited', zhName: '腾讯控股', market: 'HK', exchange: 'HKEX', currency: 'HKD', fallbackPrice: 345.0},
  {symbol: '9988.HK', yahooSymbol: '9988.HK', name: 'Alibaba Group Holding', zhName: '阿里巴巴-W', market: 'HK', exchange: 'HKEX', currency: 'HKD', fallbackPrice: 88.2},
  {symbol: '3690.HK', yahooSymbol: '3690.HK', name: 'Meituan', zhName: '美团-W', market: 'HK', exchange: 'HKEX', currency: 'HKD', fallbackPrice: 168.4},
  {symbol: '1810.HK', yahooSymbol: '1810.HK', name: 'Xiaomi Corporation', zhName: '小米集团-W', market: 'HK', exchange: 'HKEX', currency: 'HKD', fallbackPrice: 28.9},
  {symbol: '1211.HK', yahooSymbol: '1211.HK', name: 'BYD Company Limited', zhName: '比亚迪股份', market: 'HK', exchange: 'HKEX', currency: 'HKD', fallbackPrice: 272.0},
  {symbol: '1299.HK', yahooSymbol: '1299.HK', name: 'AIA Group Limited', zhName: '友邦保险', market: 'HK', exchange: 'HKEX', currency: 'HKD', fallbackPrice: 62.1},
  {symbol: '0005.HK', yahooSymbol: '0005.HK', name: 'HSBC Holdings plc', zhName: '汇丰控股', market: 'HK', exchange: 'HKEX', currency: 'HKD', fallbackPrice: 72.5},
  {symbol: '0388.HK', yahooSymbol: '0388.HK', name: 'Hong Kong Exchanges and Clearing', zhName: '香港交易所', market: 'HK', exchange: 'HKEX', currency: 'HKD', fallbackPrice: 306.0},
  {symbol: '9618.HK', yahooSymbol: '9618.HK', name: 'JD.com, Inc.', zhName: '京东集团-SW', market: 'HK', exchange: 'HKEX', currency: 'HKD', fallbackPrice: 146.5},
  {symbol: '9999.HK', yahooSymbol: '9999.HK', name: 'NetEase, Inc.', zhName: '网易-S', market: 'HK', exchange: 'HKEX', currency: 'HKD', fallbackPrice: 138.0},
  {symbol: '0941.HK', yahooSymbol: '0941.HK', name: 'China Mobile Limited', zhName: '中国移动', market: 'HK', exchange: 'HKEX', currency: 'HKD', fallbackPrice: 73.8},
  {symbol: '2800.HK', yahooSymbol: '2800.HK', name: 'Tracker Fund of Hong Kong', zhName: '盈富基金', market: 'HK', exchange: 'HKEX', currency: 'HKD', fallbackPrice: 20.4},
  // A股 / 陆股通 CN
  {symbol: '600519.SS', yahooSymbol: '600519.SS', name: 'Kweichow Moutai Co., Ltd.', zhName: '贵州茅台', market: 'CN', exchange: 'SSE', currency: 'CNH', fallbackPrice: 1520.0},
  {symbol: '300750.SZ', yahooSymbol: '300750.SZ', name: 'CATL', zhName: '宁德时代', market: 'CN', exchange: 'SZSE', currency: 'CNH', fallbackPrice: 256.0},
  {symbol: '601318.SS', yahooSymbol: '601318.SS', name: 'Ping An Insurance', zhName: '中国平安', market: 'CN', exchange: 'SSE', currency: 'CNH', fallbackPrice: 54.8},
  {symbol: '000858.SZ', yahooSymbol: '000858.SZ', name: 'Wuliangye Yibin', zhName: '五粮液', market: 'CN', exchange: 'SZSE', currency: 'CNH', fallbackPrice: 145.0},
  // 日股 JP
  {symbol: '9984.JP', yahooSymbol: '9984.T', name: 'SoftBank Group Corp.', zhName: '软银集团', market: 'JP', exchange: 'TSE', currency: 'JPY', fallbackPrice: 9200},
  {symbol: '7203.JP', yahooSymbol: '7203.T', name: 'Toyota Motor Corporation', zhName: '丰田汽车', market: 'JP', exchange: 'TSE', currency: 'JPY', fallbackPrice: 2750},
  {symbol: '6758.JP', yahooSymbol: '6758.T', name: 'Sony Group Corporation', zhName: '索尼', market: 'JP', exchange: 'TSE', currency: 'JPY', fallbackPrice: 3120},
  // 欧股 EU
  {symbol: 'ASML.AS', yahooSymbol: 'ASML.AS', name: 'ASML Holding N.V.', zhName: '阿斯麦', market: 'EU', exchange: 'Euronext', currency: 'EUR', fallbackPrice: 665.0},
  {symbol: 'MC.PA', yahooSymbol: 'MC.PA', name: 'LVMH Moet Hennessy', zhName: '路威酩轩 / LVMH', market: 'EU', exchange: 'Euronext', currency: 'EUR', fallbackPrice: 618.0},
];

const CATALOG_BY_SYMBOL = new Map(POPULAR_EQUITIES.map((e) => [e.symbol.toUpperCase(), e]));
const CATALOG_BY_YAHOO = new Map(POPULAR_EQUITIES.map((e) => [e.yahooSymbol.toUpperCase(), e]));

interface CacheEntry<T> {
  value: T;
  expiresAt: number;
}

@Injectable()
export class MarketService {
  private readonly logger = new Logger(MarketService.name);
  private readonly quoteCache = new Map<string, CacheEntry<StockQuote>>();
  private readonly searchCache = new Map<string, CacheEntry<StockSearchItem[]>>();
  private readonly historyCache = new Map<string, CacheEntry<Array<{date: string; close: number; high: number}>>>();

  private get isTestEnv(): boolean {
    return process.env.NODE_ENV === 'test' || Boolean(process.env.VITEST);
  }

  toStandardSymbol(raw: string): string {
    const clean = String(raw || '').trim().toUpperCase();
    if (!clean) return 'NVDA.US';
    const byCatalog = CATALOG_BY_SYMBOL.get(clean) ?? CATALOG_BY_YAHOO.get(clean);
    if (byCatalog) return byCatalog.symbol;
    if (clean.endsWith('.T')) return `${clean.slice(0, -2)}.JP`;
    if (clean.endsWith('.SH')) return `${clean.slice(0, -3)}.SS`;
    if (/^\d{4,5}$/.test(clean)) return `${clean.padStart(4, '0')}.HK`;
    if (!clean.includes('.')) return `${clean}.US`;
    return clean;
  }

  toYahooSymbol(standardSymbol: string): string {
    const std = this.toStandardSymbol(standardSymbol);
    const byCatalog = CATALOG_BY_SYMBOL.get(std);
    if (byCatalog) return byCatalog.yahooSymbol;
    if (std.endsWith('.US')) return std.slice(0, -3);
    if (std.endsWith('.JP')) return `${std.slice(0, -3)}.T`;
    return std;
  }

  private mapYahooMarket(yahooSymbol: string, exchange?: string): {market: EquityMarket; currency: string; stdSymbol: string} {
    const up = yahooSymbol.toUpperCase();
    const byCat = CATALOG_BY_YAHOO.get(up);
    if (byCat) {
      return {market: byCat.market, currency: byCat.currency, stdSymbol: byCat.symbol};
    }
    if (up.endsWith('.HK')) return {market: 'HK', currency: 'HKD', stdSymbol: up};
    if (up.endsWith('.SS') || up.endsWith('.SZ')) return {market: 'CN', currency: 'CNH', stdSymbol: up};
    if (up.endsWith('.T')) return {market: 'JP', currency: 'JPY', stdSymbol: `${up.slice(0, -2)}.JP`};
    if (/\.(PA|AS|DE|L|SW|MI|MC)$/.test(up)) return {market: 'EU', currency: 'EUR', stdSymbol: up};
    if (!up.includes('.')) return {market: 'US', currency: 'USD', stdSymbol: `${up}.US`};
    const ex = String(exchange || '').toUpperCase();
    if (ex.includes('HK')) return {market: 'HK', currency: 'HKD', stdSymbol: up};
    return {market: 'OTHER', currency: 'USD', stdSymbol: up};
  }

  async searchStocks(query: string): Promise<StockSearchItem[]> {
    const q = String(query || '').trim();
    const cacheKey = q.toLowerCase();
    const cached = this.searchCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      return cached.value;
    }

    // 1. 无关键字返回热门常用标的
    if (!q) {
      const defaults: StockSearchItem[] = POPULAR_EQUITIES.slice(0, 14).map((e) => ({
        symbol: e.symbol,
        yahooSymbol: e.yahooSymbol,
        name: e.name,
        zhName: e.zhName,
        market: e.market,
        exchange: e.exchange,
        currency: e.currency,
        price: this.quoteCache.get(e.symbol)?.value.price ?? e.fallbackPrice,
        changePct: this.quoteCache.get(e.symbol)?.value.changePct,
        source: 'catalog',
      }));
      return defaults;
    }

    // 2. 本地主数据（支持中文简称 + 代码 + 英文名模糊搜索）
    const qLower = q.toLowerCase();
    const localHits: StockSearchItem[] = POPULAR_EQUITIES.filter(
      (e) =>
        e.symbol.toLowerCase().includes(qLower) ||
        e.yahooSymbol.toLowerCase().includes(qLower) ||
        e.name.toLowerCase().includes(qLower) ||
        e.zhName.toLowerCase().includes(qLower),
    ).map((e) => ({
      symbol: e.symbol,
      yahooSymbol: e.yahooSymbol,
      name: e.name,
      zhName: e.zhName,
      market: e.market,
      exchange: e.exchange,
      currency: e.currency,
      price: this.quoteCache.get(e.symbol)?.value.price ?? e.fallbackPrice,
      changePct: this.quoteCache.get(e.symbol)?.value.changePct,
      source: 'catalog',
    }));

    // 3. 在线 Yahoo Finance 免费全球股票搜索（非 test 环境）
    const remoteHits: StockSearchItem[] = [];
    if (!this.isTestEnv) {
      try {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 3500);
        const url = `https://query1.finance.yahoo.com/v1/finance/search?q=${encodeURIComponent(q)}&quotesCount=10&newsCount=0`;
        const res = await fetch(url, {
          headers: {'User-Agent': 'Mozilla/5.0'},
          signal: controller.signal,
        });
        clearTimeout(timer);
        if (res.ok) {
          const data = (await res.json()) as {
            quotes?: Array<{
              symbol?: string;
              shortname?: string;
              longname?: string;
              exchDisp?: string;
              exchange?: string;
              quoteType?: string;
            }>;
          };
          for (const item of data.quotes || []) {
            if (!item.symbol) continue;
            const qt = String(item.quoteType || '').toUpperCase();
            if (qt && !['EQUITY', 'ETF', 'INDEX'].includes(qt)) continue;
            const mapped = this.mapYahooMarket(item.symbol, item.exchange);
            const cat = CATALOG_BY_SYMBOL.get(mapped.stdSymbol);
            remoteHits.push({
              symbol: mapped.stdSymbol,
              yahooSymbol: item.symbol,
              name: item.longname || item.shortname || item.symbol,
              zhName: cat?.zhName,
              market: mapped.market,
              exchange: item.exchDisp || item.exchange || mapped.market,
              currency: mapped.currency,
              price: this.quoteCache.get(mapped.stdSymbol)?.value.price ?? cat?.fallbackPrice,
              source: 'yahoo',
            });
          }
        }
      } catch (err) {
        this.logger.warn(`Yahoo search fallback for "${q}": ${err instanceof Error ? err.message : String(err)}`);
      }
    }

    // 4. 合并去重（本地中文匹配优先）
    const merged = new Map<string, StockSearchItem>();
    for (const item of localHits) merged.set(item.symbol, item);
    for (const item of remoteHits) {
      if (!merged.has(item.symbol)) merged.set(item.symbol, item);
    }
    const result = Array.from(merged.values()).slice(0, 15);
    this.searchCache.set(cacheKey, {value: result, expiresAt: Date.now() + 5 * 60_000});
    return result;
  }

  private buildFallbackQuote(rawSymbol: string): StockQuote {
    const std = this.toStandardSymbol(rawSymbol);
    const cat = CATALOG_BY_SYMBOL.get(std);
    const parsed = parseUnderlyingTicker(std);
    const price = cat?.fallbackPrice ?? parsed.defaultSpotPrice ?? 100;
    return {
      symbol: std,
      yahooSymbol: cat?.yahooSymbol ?? this.toYahooSymbol(std),
      name: cat?.name ?? std,
      zhName: cat?.zhName,
      market: cat?.market ?? parsed.market,
      exchange: cat?.exchange ?? parsed.market,
      currency: cat?.currency ?? parsed.quoteCurrency,
      price: round2(price),
      previousClose: round2(price),
      changePct: 0,
      updatedAt: new Date().toISOString().slice(0, 16).replace('T', ' '),
      source: 'fallback',
    };
  }

  async getQuote(rawSymbol: string): Promise<StockQuote> {
    const std = this.toStandardSymbol(rawSymbol);
    const cached = this.quoteCache.get(std);
    if (cached && cached.expiresAt > Date.now()) {
      return cached.value;
    }

    if (this.isTestEnv) {
      const fb = this.buildFallbackQuote(std);
      this.quoteCache.set(std, {value: fb, expiresAt: Date.now() + 60_000});
      return fb;
    }

    const yahooSym = this.toYahooSymbol(std);
    const cat = CATALOG_BY_SYMBOL.get(std);
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 4000);
      const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(yahooSym)}?range=5d&interval=1d`;
      const res = await fetch(url, {
        headers: {'User-Agent': 'Mozilla/5.0'},
        signal: controller.signal,
      });
      clearTimeout(timer);
      if (res.ok) {
        const json = (await res.json()) as {
          chart?: {
            result?: Array<{
              meta?: {
                currency?: string;
                exchangeName?: string;
                fullExchangeName?: string;
                regularMarketPrice?: number;
                chartPreviousClose?: number;
                previousClose?: number;
                regularMarketDayHigh?: number;
                regularMarketDayLow?: number;
                longName?: string;
                shortName?: string;
              };
            }>;
          };
        };
        const meta = json.chart?.result?.[0]?.meta;
        if (meta && typeof meta.regularMarketPrice === 'number' && meta.regularMarketPrice > 0) {
          const prev = meta.previousClose ?? meta.chartPreviousClose ?? meta.regularMarketPrice;
          const changePct = prev > 0 ? round2(((meta.regularMarketPrice - prev) / prev) * 100) : 0;
          const mapped = this.mapYahooMarket(yahooSym, meta.exchangeName);
          const quote: StockQuote = {
            symbol: std,
            yahooSymbol: yahooSym,
            name: meta.longName || meta.shortName || cat?.name || std,
            zhName: cat?.zhName,
            market: cat?.market ?? mapped.market,
            exchange: meta.fullExchangeName || meta.exchangeName || cat?.exchange || mapped.market,
            currency: meta.currency || cat?.currency || mapped.currency,
            price: round2(meta.regularMarketPrice),
            previousClose: round2(prev),
            changePct,
            high: meta.regularMarketDayHigh != null ? round2(meta.regularMarketDayHigh) : undefined,
            low: meta.regularMarketDayLow != null ? round2(meta.regularMarketDayLow) : undefined,
            updatedAt: new Date().toISOString().slice(0, 16).replace('T', ' '),
            source: 'yahoo',
          };
          this.quoteCache.set(std, {value: quote, expiresAt: Date.now() + 60_000});
          return quote;
        }
      }
    } catch (err) {
      this.logger.warn(`Yahoo quote fallback for "${std}": ${err instanceof Error ? err.message : String(err)}`);
    }

    const fallback = this.buildFallbackQuote(std);
    this.quoteCache.set(std, {value: fallback, expiresAt: Date.now() + 30_000});
    return fallback;
  }

  async getQuotes(rawSymbols: string[]): Promise<Record<string, StockQuote>> {
    const uniq = Array.from(new Set(rawSymbols.map((s) => this.toStandardSymbol(s)).filter(Boolean)));
    const entries = await Promise.all(uniq.map(async (sym) => [sym, await this.getQuote(sym)] as const));
    return Object.fromEntries(entries);
  }

  async getHistoricalBar(
    rawSymbol: string,
    targetDate: string,
  ): Promise<{close: number; periodHigh: number; source: 'yahoo' | 'fallback'}> {
    const std = this.toStandardSymbol(rawSymbol);
    const quote = await this.getQuote(std);
    if (this.isTestEnv) {
      return {close: quote.price, periodHigh: quote.high ?? quote.price, source: quote.source};
    }

    let bars = this.historyCache.get(std)?.value;
    if (!bars || (this.historyCache.get(std)?.expiresAt ?? 0) <= Date.now()) {
      bars = [];
      try {
        const yahooSym = this.toYahooSymbol(std);
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 4500);
        const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(yahooSym)}?range=6mo&interval=1d`;
        const res = await fetch(url, {headers: {'User-Agent': 'Mozilla/5.0'}, signal: controller.signal});
        clearTimeout(timer);
        if (res.ok) {
          const json = (await res.json()) as {
            chart?: {
              result?: Array<{
                timestamp?: number[];
                indicators?: {quote?: Array<{close?: Array<number | null>; high?: Array<number | null>}>};
              }>;
            };
          };
          const result = json.chart?.result?.[0];
          const ts = result?.timestamp || [];
          const closes = result?.indicators?.quote?.[0]?.close || [];
          const highs = result?.indicators?.quote?.[0]?.high || [];
          for (let i = 0; i < ts.length; i++) {
            const c = closes[i];
            if (typeof c === 'number' && Number.isFinite(c) && c > 0) {
              const date = new Date(ts[i] * 1000).toISOString().slice(0, 10);
              const h = typeof highs[i] === 'number' && Number.isFinite(highs[i]!) ? highs[i]! : c;
              bars.push({date, close: round2(c), high: round2(h)});
            }
          }
          if (bars.length) {
            this.historyCache.set(std, {value: bars, expiresAt: Date.now() + 15 * 60_000});
          }
        }
      } catch (err) {
        this.logger.warn(`Yahoo history fallback for "${std}": ${err instanceof Error ? err.message : String(err)}`);
      }
    }

    if (!bars.length) {
      return {close: quote.price, periodHigh: quote.high ?? quote.price, source: quote.source};
    }

    // 找 <= targetDate 的最近一根日线
    const eligible = bars.filter((b) => b.date <= targetDate);
    const chosen = eligible.length ? eligible[eligible.length - 1] : bars[bars.length - 1];
    const recentWindow = eligible.slice(-22);
    const periodHigh = recentWindow.length
      ? Math.max(...recentWindow.map((b) => b.high))
      : chosen.high;
    return {close: chosen.close, periodHigh: round2(periodHigh), source: 'yahoo'};
  }

  getHolidays(marketsRaw?: string, year?: number): MarketHolidayItem[] {
    const markets = (marketsRaw || 'US,HK')
      .split(',')
      .map((s) => s.trim().toUpperCase() as EquityMarket)
      .filter(Boolean);
    return getHolidaysForMarkets(markets, year);
  }
}
