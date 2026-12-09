import {Module} from '@nestjs/common';
import {APP_GUARD} from '@nestjs/core';
import {JwtAuthGuard} from './common/auth.guard';
import {PermissionsGuard} from './common/permissions.guard';
import {InfraModule} from './infra/infra.module';
import {AuthModule} from './modules/auth/auth.module';
import {CatalogModule} from './modules/catalog/catalog.module';
import {ExportModule} from './modules/export/export.module';
import {FinanceModule} from './modules/finance/finance.module';
import {LifecycleModule} from './modules/lifecycle/lifecycle.module';
import {MarketModule} from './modules/market/market.module';
import {MarketplaceModule} from './modules/marketplace/marketplace.module';
import {OrderModule} from './modules/order/order.module';
import {OrgModule} from './modules/org/org.module';
import {RfqModule} from './modules/rfq/rfq.module';
import {SystemModule} from './modules/system/system.module';
import {UsersModule} from './modules/users/users.module';

@Module({
  imports: [
    InfraModule,
    AuthModule,
    UsersModule,
    SystemModule,
    CatalogModule,
    OrgModule,
    MarketModule,
    RfqModule,
    MarketplaceModule,
    OrderModule,
    LifecycleModule,
    ExportModule,
    FinanceModule,
  ],
  providers: [
    {provide: APP_GUARD, useClass: JwtAuthGuard},
    {provide: APP_GUARD, useClass: PermissionsGuard},
  ],
})
export class AppModule {}
