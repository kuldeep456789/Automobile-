import {
  BadRequestException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { PrismaService } from '../database/prisma.service';
import { UsersService } from '../users/users.service';
import { AddCartItemDto } from './dto/add-cart-item.dto';

@Injectable()
export class CartService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly jwtService: JwtService,
    private readonly usersService: UsersService,
  ) {}

  async getCart(token: string) {
    const user = await this.resolveUser(token);
    const cart = await this.getOrCreateCart(user.id);
    return { cart: this.toResponse(cart) };
  }

  async addItem(token: string, dto: AddCartItemDto) {
    if (!dto.productId || !dto.quantity || dto.quantity < 1) {
      throw new BadRequestException('productId and quantity are required');
    }

    const user = await this.resolveUser(token);
    const cart = await this.getOrCreateCart(user.id);

    await this.prisma.cartItem.upsert({
      where: {
        cartId_productId: {
          cartId: cart.id,
          productId: dto.productId,
        },
      },
      create: {
        cartId: cart.id,
        productId: dto.productId,
        quantity: dto.quantity,
      },
      update: {
        quantity: { increment: dto.quantity },
      },
    });

    const updated = await this.findCartById(cart.id);
    return { cart: this.toResponse(updated) };
  }

  async removeItem(token: string, productId: string) {
    if (!productId) {
      throw new BadRequestException('productId is required');
    }

    const user = await this.resolveUser(token);
    const cart = await this.getOrCreateCart(user.id);

    await this.prisma.cartItem.deleteMany({
      where: {
        cartId: cart.id,
        productId,
      },
    });

    const updated = await this.findCartById(cart.id);
    return { cart: this.toResponse(updated) };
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

  private async getOrCreateCart(userId: string) {
    const existing = await this.prisma.cart.findUnique({
      where: { userId },
      include: { items: true },
    });

    if (existing) return existing;

    return this.prisma.cart.create({
      data: { userId },
      include: { items: true },
    });
  }

  private async findCartById(id: string) {
    const cart = await this.prisma.cart.findUnique({
      where: { id },
      include: { items: true },
    });

    if (!cart) {
      throw new UnauthorizedException('Invalid or expired token');
    }

    return cart;
  }

  private toResponse(cart: {
    id: string;
    userId: string;
    createdAt: Date;
    updatedAt: Date;
    items?: Array<{ productId: string; quantity: number }>;
  }) {
    return {
      _id: cart.id,
      userId: cart.userId,
      items: (cart.items ?? []).map((item) => ({
        productId: item.productId,
        quantity: item.quantity,
      })),
      createdAt: cart.createdAt,
      updatedAt: cart.updatedAt,
    };
  }
}
