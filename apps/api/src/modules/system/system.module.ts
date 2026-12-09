import {Module} from '@nestjs/common';
import {AuthModule} from '../auth/auth.module';
import {EventsController} from './events.controller';
import {SeedService} from './seed.service';
import {SystemController} from './system.controller';
import {SystemService} from './system.service';

@Module({
  imports: [AuthModule],
  controllers: [SystemController, EventsController],
  providers: [SeedService, SystemService],
  exports: [SeedService],
})
export class SystemModule {}
