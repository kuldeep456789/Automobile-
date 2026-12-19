import { Module } from '@nestjs/common';
import { CjController } from './cj.controller';
import { CjService } from './cj.service';
import { CjCronService } from './cj.cron.service';
import { RedisModule } from '../redis/redis.module';

import { CjClient } from './cj.client';

import { SearchModule } from '../search/search.module';

@Module({
  imports: [
    RedisModule,
    SearchModule,
  ],
  controllers: [CjController],
  providers: [CjClient, CjService, CjCronService],
  exports: [CjService],
})
export class CjModule {}
