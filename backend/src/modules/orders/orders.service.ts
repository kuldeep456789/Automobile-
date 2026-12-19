import {
  BadRequestException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import type {
  Order as PrismaOrder,
  OrderCurrency,
  OrderItem as PrismaOrderItem,
  PaymentStatus,
  ShippingDetails as PrismaShippingDetails,
} from '../../../generated/prisma/client.js';
import { PrismaService } from '../database/prisma.service';
import { UsersService } from '../users/users.service';
import { SearchRepository } from '../search/search.repository';
import { CreateOrderDto } from './dto/create-order.dto';

type OrderWithRelations = PrismaOrder & {
  items: PrismaOrderItem[];
  shippingDetails: PrismaShippingDetails | null;
};

@Injectable()
export class OrdersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly jwtService: JwtService,
    private readonly usersService: UsersService,
    private readonly searchRepository: SearchRepository,
  ) {}

  async getOrders(token: string) {
    const user = await this.resolveUser(token);
    const orderRecords = await this.prisma.order.findMany({
      where: {
        userId: user.id,
        status: { not: 'cancelled' },
      },
      orderBy: { createdAt: 'desc' },
      include: { items: true, shippingDetails: true },
    });
    const orders = orderRecords.map((order) => this.toOrderResponse(order));

    try {
      await this.searchRepository.enrichOrderItemsBatch(orders);
    } catch (e) {
      console.error('[OrdersService] Error hydrating order items', e);
    }

    return { orders };
  }

  async getOrder(token: string | undefined, id: string) {
    if (!token) {
      throw new UnauthorizedException('Bearer token is required');
    }
    const user = await this.resolveUser(token);

    const cleanId = (id || '').trim().replace(/^#/, '');
    let order: OrderWithRelations | null = null;

    if (/^[0-9a-fA-F]{24}$/.test(cleanId)) {
      order = await this.prisma.order.findUnique({
        where: { id: cleanId },
        include: { items: true, shippingDetails: true },
      });
    } else {
      const allOrders = await this.prisma.order.findMany({
        orderBy: { createdAt: 'desc' },
        include: { items: true, shippingDetails: true },
      });
      order =
        allOrders.find(
          (o) =>
            o.id.toUpperCase().endsWith(cleanId.toUpperCase()) ||
            o.id.toUpperCase() === cleanId.toUpperCase(),
        ) ?? null;
    }

    if (!order) {
      throw new BadRequestException('Order not found');
    }

    const orderUserId = order.userId ? order.userId.toString() : '';
    const userId = user.id || (user as any)._id?.toString() || '';

    if (user.role !== 'admin' && orderUserId !== userId) {
      throw new UnauthorizedException(
        'You do not have permission to access this order',
      );
    }

    const orderResponse = this.toOrderResponse(order);
    try {
      await this.searchRepository.enrichOrderItems(orderResponse.items);
    } catch (e) {}

    return { order: orderResponse };
  }

  async createOrder(token: string, dto: CreateOrderDto) {
    const user = await this.resolveUser(token);

    if (!dto.items?.length) {
      throw new BadRequestException('items are required');
    }

    if (dto.totalAmount == null || dto.totalAmount <= 0) {
      throw new BadRequestException('Valid totalAmount is required');
    }

    const paymentMethod = 'Stripe';
    const paymentStatus: PaymentStatus = 'pending';

    const items = await this.resolveItemVids(dto.items);

    const orderRecord = await this.prisma.order.create({
      data: {
        userId: user.id,
        totalAmount: dto.totalAmount,
        currency: (dto.currency || 'INR') as OrderCurrency,
        status: 'pending',
        paymentProvider: paymentMethod,
        paymentStatus,
        items: {
          create: items.map((item) => ({
            productId: item.productId,
            vid: item.vid ?? undefined,
            sku: item.sku ?? undefined,
            color: item.color ?? undefined,
            size: item.size ?? undefined,
            quantity: item.quantity,
          })),
        },
        ...(dto.shippingDetails
          ? {
              shippingDetails: {
                create: {
                  customerName: dto.shippingDetails.customerName ?? undefined,
                  address: dto.shippingDetails.address ?? undefined,
                  city: dto.shippingDetails.city ?? undefined,
                  province: dto.shippingDetails.province ?? undefined,
                  countryCode: dto.shippingDetails.countryCode ?? undefined,
                  country: dto.shippingDetails.country ?? undefined,
                  zip: dto.shippingDetails.zip ?? undefined,
                  phone: dto.shippingDetails.phone ?? undefined,
                },
              },
            }
          : {}),
      },
      include: { items: true, shippingDetails: true },
    });

    return {
      order: this.toOrderResponse(orderRecord),
      payment: {
        provider: paymentMethod,
        status: paymentStatus,
      },
    };
  }

  async cancelOrder(token: string, id: string) {
    const user = await this.resolveUser(token);
    const order = await this.prisma.order.findUnique({
      where: { id },
      include: { items: true, shippingDetails: true },
    });
    if (!order) throw new BadRequestException('Order not found');

    const orderUserId = order.userId ? order.userId.toString() : '';
    const userId = user.id || (user as any)._id?.toString() || '';

    if (user.role !== 'admin' && orderUserId !== userId) {
      throw new UnauthorizedException(
        'You do not have permission to cancel this order',
      );
    }

    if (order.paymentStatus === 'paid') {
      throw new BadRequestException(
        'Cannot cancel paid order directly, please request a return',
      );
    }

    const updated = await this.prisma.order.update({
      where: { id },
      data: { status: 'cancelled' },
      include: { items: true, shippingDetails: true },
    });
    return {
      message: 'Order cancelled successfully',
      order: this.toOrderResponse(updated),
    };
  }

  private toOrderResponse(order: OrderWithRelations) {
    const shippingDetails = order.shippingDetails;
    return {
      _id: order.id,
      userId: order.userId,
      items: order.items.map((item) => ({
        productId: item.productId,
        vid: item.vid ?? undefined,
        sku: item.sku ?? undefined,
        color: item.color ?? undefined,
        size: item.size ?? undefined,
        quantity: item.quantity,
      })),
      totalAmount: order.totalAmount,
      currency: order.currency,
      status: order.status,
      paymentProvider: order.paymentProvider,
      paymentStatus: order.paymentStatus,
      paymentReference: order.paymentReference ?? undefined,
      checkoutSessionId: order.checkoutSessionId ?? undefined,
      paymentIntentId: order.paymentIntentId ?? undefined,
      receiptUrl: order.receiptUrl ?? undefined,
      cjOrderId: order.cjOrderId ?? undefined,
      cjOrderIds: order.cjOrderIds ?? [],
      cjSyncError: order.cjSyncError ?? undefined,
      ...(shippingDetails
        ? {
            shippingDetails: {
              customerName: shippingDetails.customerName ?? undefined,
              address: shippingDetails.address ?? undefined,
              city: shippingDetails.city ?? undefined,
              province: shippingDetails.province ?? undefined,
              countryCode: shippingDetails.countryCode ?? undefined,
              country: shippingDetails.country ?? undefined,
              zip: shippingDetails.zip ?? undefined,
              phone: shippingDetails.phone ?? undefined,
            },
          }
        : {}),
      logisticName: order.logisticName ?? undefined,
      fromCountryCode: order.fromCountryCode ?? undefined,
      createdAt: order.createdAt,
      updatedAt: order.updatedAt,
    };
  }

  private async resolveItemVids(items: any[]) {
    const withVids = items.filter((i) => i.vid);
    const missing = items.filter((i) => !i.vid);

    if (missing.length === 0) return items;

    const pids = [...new Set(missing.map((i) => i.productId))];
    try {
      const products = await this.searchRepository.findProductsByPids(pids);
      const pidMap = new Map<string, any>();
      for (const p of products) {
        if (!p) continue;
        pidMap.set(String(p.pid || p.id || p._id), p);
      }

      return items.map((item) => {
        if (item.vid) return item;
        const prod = pidMap.get(String(item.productId));
        if (!prod) return item;

        let vid = '';
        if (item.color || item.size) {
          const match = (prod.variants || []).find(
            (v: any) =>
              (!item.color ||
                String(v.color).toLowerCase() ===
                  String(item.color).toLowerCase()) &&
              (!item.size ||
                String(v.size).toLowerCase() ===
                  String(item.size).toLowerCase()),
          );
          vid = match?.vid || '';
        }
        if (!vid) vid = prod.variants?.[0]?.vid || prod.vid || '';
        return { ...item, vid };
      });
    } catch (err) {
      console.error('[OrdersService] resolveItemVids error:', err);
      return items;
    }
  }

  private async resolveUser(token: string) {
    try {
      const payload = await this.jwtService.verifyAsync<{ sub: string }>(token);
      const user = await this.usersService.findById(payload.sub);

      if (!user) {
        throw new UnauthorizedException('User no longer exists');
      }

      return user;
    } catch (error) {
      console.error('[OrdersService] resolveUser error:', error);
      throw new UnauthorizedException('Invalid or expired token');
    }
  }
}
