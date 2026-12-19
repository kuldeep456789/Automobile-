import { Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';

import { CjModule } from '../cj/cj.module';
import { RedisModule } from '../redis/redis.module';
import { UsersModule } from '../users/users.module';

import { ProductsController } from './products.controller';
import { CollectionsController } from './collections.controller';
import { ProductsService } from './products.service';

import { SearchModule } from '../search/search.module';

@Module({
  imports: [
    CjModule,
    RedisModule,
    UsersModule,
    SearchModule,

    JwtModule.register({
      secret: process.env.JWT_SECRET || 'development-jwt-secret',
      signOptions: {
        expiresIn: '7d',
      },
    }),
  ],

  controllers: [ProductsController, CollectionsController],

  providers: [ProductsService],

  exports: [ProductsService],
})
export class ProductsModule {}
