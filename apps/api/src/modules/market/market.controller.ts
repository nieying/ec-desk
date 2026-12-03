import {Controller, Get, Inject, Query} from '@nestjs/common';
import {MarketService} from './market.service';

@Controller('market')
export class MarketController {
  constructor(@Inject(MarketService) private readonly market: MarketService) {}

  @Get('search')
  search(@Query('q') q?: string) {
    return this.market.searchStocks(q || '');
  }

  @Get('quotes')
  quotes(@Query('symbols') symbols?: string) {
    const list = (symbols || '')
      .split(/[,，\s]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    return this.market.getQuotes(list);
  }

  @Get('holidays')
  holidays(@Query('markets') markets?: string, @Query('year') year?: string) {
    const y = year ? Number(year) : undefined;
    return this.market.getHolidays(markets, Number.isFinite(y) ? y : undefined);
  }
}
