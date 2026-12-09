import {Global, Module} from '@nestjs/common';
import {AuditService} from '../common/audit.service';
import {EventsService} from './events.service';
import {PrismaService} from './prisma.service';
import {RedisService} from './redis.service';

@Global()
@Module({
  providers: [PrismaService, RedisService, AuditService, EventsService],
  exports: [PrismaService, RedisService, AuditService, EventsService],
})
export class InfraModule {}
