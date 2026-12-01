import {Body, Controller, Inject, Param, Post} from '@nestjs/common';
import type {EndClient} from '@ec-desk/shared';
import {RequirePermissions} from '../../common/auth.decorators';
import {SessionCtx, type AuthenticatedSession} from '../../common/session';
import {OrgService} from './org.service';

@Controller()
export class OrgController {
  constructor(@Inject(OrgService) private readonly org: OrgService) {}

  @Post('orgs/:id/toggle-product')
  @RequirePermissions('org:manage')
  toggleOrgProduct(
    @SessionCtx() session: AuthenticatedSession,
    @Param('id') id: string,
    @Body() body: {productCode: string},
  ) {
    return this.org.toggleOrgProduct(session, id, body.productCode);
  }

  @Post('clients')
  @RequirePermissions('client:manage')
  addClient(@SessionCtx() session: AuthenticatedSession, @Body() body: Omit<EndClient, 'id'>) {
    return this.org.addEndClient(session, body);
  }
}
