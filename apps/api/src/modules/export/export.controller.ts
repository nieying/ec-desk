import {Body, Controller, Delete, Get, Inject, Param, Patch, Post, Query, Res} from '@nestjs/common';
import type {ExportColumnConfig, ExportFormat, ExportModule, ExportTemplateScope} from '@ec-desk/shared';
import {RequirePermissions} from '../../common/auth.decorators';
import {SessionCtx, type AuthenticatedSession} from '../../common/session';
import {ExportService, type QueryListFilters} from './export.service';

interface FileDownloadResponse {
  setHeader(name: string, value: string): unknown;
  send(body: Buffer): unknown;
}

@Controller()
export class ExportController {
  constructor(@Inject(ExportService) private readonly exporter: ExportService) {}

  /** 服务端分页检索询价列表（面向大数据量场景） */
  @Get('rfqs')
  @RequirePermissions('rfq:read')
  async listRfqs(
    @SessionCtx() session: AuthenticatedSession,
    @Query('page') page?: string,
    @Query('pageSize') pageSize?: string,
    @Query('keyword') keyword?: string,
    @Query('status') status?: string,
    @Query('productCode') productCode?: string,
    @Query('dateFrom') dateFrom?: string,
    @Query('dateTo') dateTo?: string,
    @Query('onlyQuotable') onlyQuotable?: string,
  ) {
    const res = await this.exporter.queryRfqs(session, {
      page: page ? Number(page) : 1,
      pageSize: pageSize ? Number(pageSize) : 20,
      keyword,
      status,
      productCode,
      dateFrom,
      dateTo,
      onlyQuotable: onlyQuotable === 'true' || onlyQuotable === '1',
    });
    return {
      items: res.items,
      total: res.total,
      page: res.page,
      pageSize: res.pageSize,
      totalPages: res.totalPages,
      stats: res.stats,
    };
  }

  /** 服务端分页检索订单列表（面向大数据量场景） */
  @Get('orders')
  @RequirePermissions('order:read')
  async listOrders(
    @SessionCtx() session: AuthenticatedSession,
    @Query('page') page?: string,
    @Query('pageSize') pageSize?: string,
    @Query('keyword') keyword?: string,
    @Query('status') status?: string,
    @Query('productCode') productCode?: string,
    @Query('contractMode') contractMode?: string,
    @Query('placedByMode') placedByMode?: string,
    @Query('dateFrom') dateFrom?: string,
    @Query('dateTo') dateTo?: string,
  ) {
    const res = await this.exporter.queryOrders(session, {
      page: page ? Number(page) : 1,
      pageSize: pageSize ? Number(pageSize) : 20,
      keyword,
      status,
      productCode,
      contractMode,
      placedByMode,
      dateFrom,
      dateTo,
    });
    return {
      items: res.items,
      total: res.total,
      page: res.page,
      pageSize: res.pageSize,
      totalPages: res.totalPages,
      stats: res.stats,
    };
  }

  @Get('exports/templates')
  listTemplates(@SessionCtx() session: AuthenticatedSession, @Query('module') module: ExportModule) {
    return this.exporter.listTemplates(session, module);
  }

  @Post('exports/templates')
  createTemplate(
    @SessionCtx() session: AuthenticatedSession,
    @Body()
    body: {
      module: ExportModule;
      name: string;
      scope?: ExportTemplateScope;
      columns: ExportColumnConfig[];
      isDefault?: boolean;
    },
  ) {
    return this.exporter.createTemplate(session, body);
  }

  @Patch('exports/templates/:id')
  updateTemplate(
    @SessionCtx() session: AuthenticatedSession,
    @Param('id') id: string,
    @Body()
    body: {
      name?: string;
      scope?: ExportTemplateScope;
      columns?: ExportColumnConfig[];
      isDefault?: boolean;
    },
  ) {
    return this.exporter.updateTemplate(session, id, body);
  }

  @Delete('exports/templates/:id')
  deleteTemplate(@SessionCtx() session: AuthenticatedSession, @Param('id') id: string) {
    return this.exporter.deleteTemplate(session, id);
  }

  @Post('exports/download')
  async downloadExport(
    @SessionCtx() session: AuthenticatedSession,
    @Body()
    body: {
      module: ExportModule;
      format?: ExportFormat;
      columns: ExportColumnConfig[];
      ids?: string[];
      filters?: QueryListFilters;
      templateName?: string;
    },
    @Res() res: FileDownloadResponse,
  ) {
    const file = await this.exporter.buildExportFile(session, {
      module: body.module,
      format: body.format === 'csv' ? 'csv' : 'xlsx',
      columns: body.columns,
      ids: body.ids,
      filters: body.filters,
      templateName: body.templateName,
    });
    res.setHeader('Content-Type', file.contentType);
    res.setHeader('Content-Disposition', `attachment; filename="${encodeURIComponent(file.filename)}"`);
    res.setHeader('X-Export-Row-Count', String(file.rowCount));
    res.send(file.buffer);
  }
}
