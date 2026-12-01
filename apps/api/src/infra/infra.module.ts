import {Global, Module} from '@nestjs/common';
import {AuditService} from '../common/audit.service';
import {PrismaService} from './prisma.service';
import {RedisService} from './redis.service';

@Global()
@Module({
  providers: [PrismaService, RedisService, AuditService],
  exports: [PrismaService, RedisService, AuditService],
})
export class InfraModule {}
