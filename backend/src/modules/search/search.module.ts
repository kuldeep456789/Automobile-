import { Module } from '@nestjs/common';
import { RedisModule } from '../redis/redis.module';
import { SearchIndexService } from './search-index.service';
import { SearchRepository } from './search.repository';
import { SearchService } from './search.service';

@Module({
  imports: [RedisModule],
  providers: [SearchIndexService, SearchRepository, SearchService],
  exports: [SearchIndexService, SearchRepository, SearchService],
})
export class SearchModule {}
