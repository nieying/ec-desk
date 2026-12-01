import {Module} from '@nestjs/common';
import {SystemModule} from '../system/system.module';
import {CatalogController} from './catalog.controller';
import {CatalogService} from './catalog.service';

@Module({
  imports: [SystemModule],
  controllers: [CatalogController],
  providers: [CatalogService],
})
export class CatalogModule {}
