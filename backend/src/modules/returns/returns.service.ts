import {
  BadRequestException,
  ConflictException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import type {
  Prisma,
  ReturnItem as PrismaReturnItem,
  ReturnRequest as PrismaReturnRequest,
  ReturnStatus,
} from '../../../generated/prisma/client.js';
import { PrismaService } from '../database/prisma.service';
import { UsersService } from '../users/users.service';
import { CreateReturnDto } from './dto/create-return.dto';

type ReturnWithItems = PrismaReturnRequest & {
  items: PrismaReturnItem[];
};

type PopulatedUser = {
  id: string;
  name: string;
  email: string;
};

type ReturnWithItemsAndUser = ReturnWithItems & {
  user?: PopulatedUser | null;
};

@Injectable()
export class ReturnsService {

  private readonly ACTIVE_STATUSES: ReturnStatus[] = [
    'requested',
    'approved',
    'item_received',
  ];

  constructor(
    private readonly prisma: PrismaService,
    private readonly jwtService: JwtService,
    private readonly usersService: UsersService,
  ) { }

  async create(token: string, dto: CreateReturnDto) {
    const user = await this.resolveUser(token);
    if (!dto.orderId || !dto.reason) {
      throw new BadRequestException('orderId and reason are required');
    }
    if (!dto.items || dto.items.length === 0) {
      throw new BadRequestException('At least one item is required');
    }

    const cleanOrderId = dto.orderId
      .replace(/^(ORDER-|DF-)/i, '')
      .replace(/[^a-zA-Z0-9]/g, '');

    // Find the order
    let order;
    if (/^[0-9a-fA-F]{24}$/.test(cleanOrderId)) {
      order = await this.prisma.order.findFirst({
        where: { id: cleanOrderId, userId: user.id },
      });
    } else {
      const orders = await this.prisma.order.findMany({
        where: { userId: user.id },
        orderBy: { createdAt: 'desc' },
        take: 100,
      });
      order =
        orders.find((o) =>
          o.id.toUpperCase().endsWith(cleanOrderId.toUpperCase()),
        ) ?? null;
    }

    if (!order) {
      throw new BadRequestException(
        'Order not found or does not belong to you',
      );
    }

    if (order.status !== 'delivered') {
      throw new BadRequestException(
        'You can only return orders that have been delivered',
      );
    }

    const activeReturnsForOrder = await this.prisma.returnRequest.findMany({
      where: {
        userId: user.id,
        orderId: order.id,
        status: { in: this.ACTIVE_STATUSES },
      },
      include: { items: true },
    });

    if (activeReturnsForOrder.length > 0) {
      const incomingProductIds = new Set(
        dto.items.map((item) => item.productId),
      );

      const alreadyRequestedProductIds = new Set<string>();
      for (const activeReturn of activeReturnsForOrder) {
        for (const item of activeReturn.items || []) {
          if (incomingProductIds.has(item.productId)) {
            alreadyRequestedProductIds.add(item.productId);
          }
        }
      }

      if (alreadyRequestedProductIds.size > 0) {
        throw new ConflictException(
          `A return request is already in progress for: ${Array.from(
            alreadyRequestedProductIds,
          ).join(', ')}`,
        );
      }
    }

    console.log('DTO =====================');
    console.log(JSON.stringify(dto, null, 2));

    console.log('CREATE OBJECT =====================');

    const payload = {
      userId: user.id,
      orderId: order.id,
      items: dto.items,
      totalItems: dto.items.length,
      totalReturnAmount: dto.items.reduce(
        (sum, item) => sum + ((item.price || 0) * item.quantity),
        0,
      ),
      reason: dto.reason,
      description: dto.description,
      images: dto.images || [],
      exchangeSize: dto.exchangeSize,
      pickupAddress: dto.pickupAddress,
    };

    console.log(JSON.stringify(payload, null, 2));

    const ret = await this.prisma.returnRequest.create({
      data: {
        userId: user.id,
        orderId: order.id,
        items: {
          create: dto.items.map((item) => ({
            productId: item.productId,
            productName: item.productName,
            productImage: item.productImage ?? undefined,
            productSize: item.productSize ?? undefined,
            productColor: item.productColor ?? undefined,
            quantity: item.quantity ?? 1,
            price: item.price ?? undefined,
            sku: item.sku ?? undefined,
            variantId: item.variantId ?? undefined,
          })),
        },
        totalItems: dto.items.length,
        totalReturnAmount: dto.items.reduce(
          (sum, item) => sum + ((item.price || 0) * item.quantity),
          0,
        ),
        reason: dto.reason,
        description: dto.description ?? undefined,
        images: dto.images || [],
        exchangeSize: dto.exchangeSize ?? undefined,
        pickupAddress: dto.pickupAddress
          ? (dto.pickupAddress as Prisma.InputJsonValue)
          : undefined,
      },
      include: { items: true },
    });
    return { return: this.toReturnResponse(ret) };
  }

  async getMyReturns(token: string) {
    const user = await this.resolveUser(token);
    const records = await this.prisma.returnRequest.findMany({
      where: { userId: user.id },
      orderBy: { createdAt: 'desc' },
      include: { items: true },
    });
    return { returns: records.map((ret) => this.toReturnResponse(ret)) };
  }

  async getById(token: string, id: string) {
    const user = await this.resolveUser(token);
    const ret = await this.prisma.returnRequest.findFirst({
      where: { id, userId: user.id },
      include: { items: true },
    });
    if (!ret) throw new BadRequestException('Return request not found');
    return { return: this.toReturnResponse(ret) };
  }

  async getAll(token: string) {
    const user = await this.resolveUser(token);
    if (user.role !== 'admin') {
      throw new UnauthorizedException('Admin access required');
    }
    const records = await this.prisma.returnRequest.findMany({
      orderBy: { createdAt: 'desc' },
      include: {
        items: true,
        user: { select: { id: true, name: true, email: true } },
      },
    });

    return {
      returns: records.map((ret) => this.toReturnResponse(ret, true)),
    };
  }

  async updateStatus(
    token: string,
    id: string,
    body: { status: string; adminRemarks?: string },
  ) {
    const user = await this.resolveUser(token);
    if (user.role !== 'admin') {
      throw new UnauthorizedException('Admin access required');
    }
    const existing = await this.prisma.returnRequest.findUnique({
      where: { id },
      include: { items: true },
    });
    if (!existing) throw new BadRequestException('Return request not found');

    const ret = await this.prisma.returnRequest.update({
      where: { id },
      data: {
        status: body.status as ReturnStatus,
        ...(body.adminRemarks ? { adminRemarks: body.adminRemarks } : {}),
      },
      include: { items: true },
    });
    return { return: this.toReturnResponse(ret) };
  }

  private toReturnResponse(ret: ReturnWithItemsAndUser, populateUser = false) {
    const populatedUser = populateUser ? ret.user : undefined;
    return {
      _id: ret.id,
      userId: populatedUser
        ? {
            _id: populatedUser.id,
            name: populatedUser.name,
            email: populatedUser.email,
          }
        : ret.userId,
      orderId: ret.orderId,
      items: ret.items.map((item) => ({
        productId: item.productId,
        productName: item.productName,
        productImage: item.productImage ?? undefined,
        productSize: item.productSize ?? undefined,
        productColor: item.productColor ?? undefined,
        quantity: item.quantity,
        price: item.price ?? undefined,
        sku: item.sku ?? undefined,
        variantId: item.variantId ?? undefined,
      })),
      reason: ret.reason,
      description: ret.description ?? undefined,
      images: ret.images,
      status: ret.status,
      pickupDate: ret.pickupDate ?? undefined,
      refundAmount: ret.refundAmount,
      refundStatus: ret.refundStatus,
      exchangeSize: ret.exchangeSize ?? undefined,
      pickupAddress: ret.pickupAddress ?? undefined,
      adminRemarks: ret.adminRemarks ?? undefined,
      totalItems: ret.totalItems,
      totalReturnAmount: ret.totalReturnAmount,
      approvedBy: ret.approvedBy ?? undefined,
      approvedAt: ret.approvedAt ?? undefined,
      rejectedAt: ret.rejectedAt ?? undefined,
      refundTransactionId: ret.refundTransactionId ?? undefined,
      pickupTrackingId: ret.pickupTrackingId ?? undefined,
      isExchange: ret.isExchange,
      exchangeOrderId: ret.exchangeOrderId ?? undefined,
      createdAt: ret.createdAt,
      updatedAt: ret.updatedAt,
    };
  }

  private async resolveUser(token: string) {
    try {
      const payload = await this.jwtService.verifyAsync<{ sub: string }>(token);
      const user = await this.usersService.findById(payload.sub);
      if (!user) throw new UnauthorizedException('User no longer exists');
      return user;
    } catch {
      throw new UnauthorizedException('Invalid or expired token');
    }
  }
}
