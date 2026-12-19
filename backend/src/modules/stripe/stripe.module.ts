import { Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { UsersModule } from '../users/users.module';
import { CjModule } from '../cj/cj.module';
import { RedisModule } from '../redis/redis.module';
import { StripeController } from './stripe.controller';
import { StripeService } from './stripe.service';

@Module({
  imports: [
    UsersModule,
    CjModule,
    RedisModule,
    JwtModule.registerAsync({
      useFactory: () => ({
        secret: process.env.JWT_SECRET ?? 'development-jwt-secret',
      }),
    }),
  ],
  controllers: [StripeController],
  providers: [StripeService],
})
export class StripeModule {}