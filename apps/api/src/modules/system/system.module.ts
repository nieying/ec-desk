import {Module} from '@nestjs/common';
import {SeedService} from './seed.service';
import {SystemController} from './system.controller';
import {SystemService} from './system.service';

@Module({
  controllers: [SystemController],
  providers: [SeedService, SystemService],
  exports: [SeedService],
})
export class SystemModule {}
