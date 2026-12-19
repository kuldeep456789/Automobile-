import {
  BadRequestException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { PrismaService } from '../database/prisma.service';
import { UsersService } from '../users/users.service';
import { AddWishlistItemDto } from './dto/add-wishlist-item.dto';

@Injectable()
export class WishlistService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly jwtService: JwtService,
    private readonly usersService: UsersService,
  ) {}

  async getWishlist(token: string) {
    const user = await this.resolveUser(token);
    const wishlist = await this.getOrCreateWishlist(user.id);
    return { wishlist: this.toResponse(wishlist) };
  }

  async addItem(token: string, dto: AddWishlistItemDto) {
    if (!dto.productId) {
      throw new BadRequestException('productId is required');
    }

    const user = await this.resolveUser(token);
    const wishlist = await this.getOrCreateWishlist(user.id);

    await this.prisma.wishlistItem.upsert({
      where: {
        wishlistId_productId: {
          wishlistId: wishlist.id,
          productId: dto.productId,
        },
      },
      create: {
        wishlistId: wishlist.id,
        productId: dto.productId,
      },
      update: {},
    });

    const updated = await this.findWishlistById(wishlist.id);
    return { wishlist: this.toResponse(updated) };
  }

  async removeItem(token: string, productId: string) {
    if (!productId) {
      throw new BadRequestException('productId is required');
    }

    const user = await this.resolveUser(token);
    const wishlist = await this.getOrCreateWishlist(user.id);

    await this.prisma.wishlistItem.deleteMany({
      where: {
        wishlistId: wishlist.id,
        productId,
      },
    });

    const updated = await this.findWishlistById(wishlist.id);
    return { wishlist: this.toResponse(updated) };
  }

  private async resolveUser(token: string) {
    try {
      const payload = await this.jwtService.verifyAsync<{ sub: string }>(token);
      const user = await this.usersService.findById(payload.sub);

      if (!user) {
        throw new UnauthorizedException('User no longer exists');
      }

      return user;
    } catch {
      throw new UnauthorizedException('Invalid or expired token');
    }
  }

  private async getOrCreateWishlist(userId: string) {
    return (
      (await this.prisma.wishlist.findUnique({
        where: { userId },
        include: { items: true },
      })) ??
      (await this.prisma.wishlist.create({
        data: {
          userId,
          items: { create: [] },
        },
        include: { items: true },
      }))
    );
  }

  private async findWishlistById(id: string) {
    const wishlist = await this.prisma.wishlist.findUnique({
      where: { id },
      include: { items: true },
    });

    if (!wishlist) {
      throw new UnauthorizedException('Invalid or expired token');
    }

    return wishlist;
  }

  private toResponse(wishlist: {
    id: string;
    userId: string;
    createdAt: Date;
    updatedAt: Date;
    items?: Array<{ productId: string }>;
  }) {
    const items = wishlist.items ?? [];

    return {
      id: wishlist.id,
      userId: wishlist.userId,
      productIds: items.map((item) => item.productId),
      createdAt: wishlist.createdAt,
      updatedAt: wishlist.updatedAt,
    };
  }
}
