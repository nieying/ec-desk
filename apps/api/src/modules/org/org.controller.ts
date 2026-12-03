import {Body, Controller, Delete, Get, Inject, Param, Patch, Post, Query} from '@nestjs/common';
import type {BatchOrgContractInput, EndClient, OrgContractInput} from '@ec-desk/shared';
import {RequirePermissions} from '../../common/auth.decorators';
import {SessionCtx, type AuthenticatedSession} from '../../common/session';
import {type CreateOrgInput, OrgService, type UpdateOrgInput} from './org.service';

@Controller()
export class OrgController {
  constructor(@Inject(OrgService) private readonly org: OrgService) {}

  @Post('orgs')
  @RequirePermissions('org:manage')
  createOrganization(@SessionCtx() session: AuthenticatedSession, @Body() body: CreateOrgInput) {
    return this.org.createOrganization(session, body);
  }

  @Patch('orgs/:id')
  @RequirePermissions('org:manage')
  updateOrganization(
    @SessionCtx() session: AuthenticatedSession,
    @Param('id') id: string,
    @Body() body: UpdateOrgInput,
  ) {
    return this.org.updateOrganization(session, id, body);
  }

  @Post('orgs/:id/toggle-product')
  @RequirePermissions('org:manage')
  toggleOrgProduct(
    @SessionCtx() session: AuthenticatedSession,
    @Param('id') id: string,
    @Body() body: {productCode: string},
  ) {
    return this.org.toggleOrgProduct(session, id, body.productCode);
  }

  @Post('orgs/:id/toggle-issuer')
  @RequirePermissions('org:manage')
  toggleOrgIssuer(
    @SessionCtx() session: AuthenticatedSession,
    @Param('id') id: string,
    @Body() body: {issuerOrgId: string},
  ) {
    return this.org.toggleOrgIssuer(session, id, body.issuerOrgId);
  }

  @Get('contracts')
  @RequirePermissions('contract:read', 'contract:manage')
  listContracts(@SessionCtx() session: AuthenticatedSession, @Query('orgId') orgId?: string) {
    return this.org.listContracts(session, orgId);
  }

  @Post('contracts')
  @RequirePermissions('contract:manage')
  createContract(@SessionCtx() session: AuthenticatedSession, @Body() body: OrgContractInput) {
    return this.org.createContract(session, body);
  }

  @Post('contracts/batch')
  @RequirePermissions('contract:manage')
  batchUpsertContracts(@SessionCtx() session: AuthenticatedSession, @Body() body: BatchOrgContractInput) {
    return this.org.batchUpsertContracts(session, body);
  }

  @Patch('contracts/:id')
  @RequirePermissions('contract:manage')
  updateContract(
    @SessionCtx() session: AuthenticatedSession,
    @Param('id') id: string,
    @Body() body: Partial<OrgContractInput>,
  ) {
    return this.org.updateContract(session, id, body);
  }

  @Delete('contracts/:id')
  @RequirePermissions('contract:manage')
  deleteContract(@SessionCtx() session: AuthenticatedSession, @Param('id') id: string) {
    return this.org.deleteContract(session, id);
  }

  @Post('clients')
  @RequirePermissions('client:manage')
  addClient(@SessionCtx() session: AuthenticatedSession, @Body() body: Omit<EndClient, 'id'>) {
    return this.org.addEndClient(session, body);
  }
}
