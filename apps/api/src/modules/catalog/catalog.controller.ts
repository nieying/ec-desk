import {Body, Controller, Delete, Inject, Param, Post} from '@nestjs/common';
import type {ParamAtom, ProductDef} from '@ec-desk/shared';
import {RequirePermissions} from '../../common/auth.decorators';
import {SessionCtx, type AuthenticatedSession} from '../../common/session';
import {CatalogService} from './catalog.service';

@Controller('catalog')
@RequirePermissions('catalog:manage')
export class CatalogController {
  constructor(@Inject(CatalogService) private readonly catalog: CatalogService) {}

  @Post('params')
  saveParam(@SessionCtx() session: AuthenticatedSession, @Body() body: ParamAtom) {
    return this.catalog.saveParam(session, body);
  }

  @Delete('params/:id')
  removeParam(@SessionCtx() session: AuthenticatedSession, @Param('id') id: string) {
    return this.catalog.removeParam(session, id);
  }

  @Post('params/reset')
  resetCatalog(@SessionCtx() session: AuthenticatedSession) {
    return this.catalog.resetCatalog(session);
  }

  @Post('products')
  saveProduct(@SessionCtx() session: AuthenticatedSession, @Body() body: ProductDef) {
    return this.catalog.saveProduct(session, body);
  }

  @Delete('products/:id')
  removeProduct(@SessionCtx() session: AuthenticatedSession, @Param('id') id: string) {
    return this.catalog.removeProduct(session, id);
  }
}
