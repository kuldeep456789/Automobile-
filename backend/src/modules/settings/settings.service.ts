import { Injectable, Logger } from '@nestjs/common';
import type {
  Prisma,
  Settings as PrismaSettings,
} from '../../../generated/prisma/client.js';
import { UpdateSettingsDto } from './dto/update-settings.dto';
import { PrismaService } from '../database/prisma.service';
import { RedisService } from '../redis/redis.service';

type SettingsResponse = Omit<
  PrismaSettings,
  'id' | 'logoUrl' | 'faviconUrl'
> & {
  _id: string;
  logoUrl?: string;
  faviconUrl?: string;
};

@Injectable()
export class SettingsService {
  private readonly logger = new Logger(SettingsService.name);
  private readonly CACHE_KEY = 'global:settings';

  constructor(
    private readonly prisma: PrismaService,
    private readonly redisService: RedisService,
  ) {}

  async getSettings(): Promise<SettingsResponse> {
    // Try cache first
    const cached = await this.redisService.getJson<SettingsResponse>(
      this.CACHE_KEY,
    );
    if (
      cached &&
      cached.adminSecretCode &&
      cached.currencyRateUSD !== undefined
    ) {
      return cached;
    }

    // Fetch from DB
    let settings = await this.prisma.settings.findFirst();

    // Create default if not exists
    if (!settings) {
      settings = await this.prisma.settings.create({
        data: {
          currencyRateUSD: 0.012,
          currencyRateEUR: 0.011,
          currencyRateINR: 1,
          gstPercentage: 18,
          adminSecretCode: process.env.ADMIN_SECRET_CODE || 'secret_admin_123',
          heroBannerImages: [],
        },
      });
    } else {
      const patch: Prisma.SettingsUpdateInput = {};
      const current = settings as any;
      if (current.currencyRateUSD === undefined) {
        patch.currencyRateUSD = 0.012;
      }
      if (current.currencyRateEUR === undefined) {
        patch.currencyRateEUR = 0.011;
      }
      if (current.currencyRateINR === undefined) {
        patch.currencyRateINR = 1;
      }
      if (current.gstPercentage === undefined) {
        patch.gstPercentage = 18;
      }
      if (!current.adminSecretCode) {
        patch.adminSecretCode =
          process.env.ADMIN_SECRET_CODE || 'secret_admin_123';
      }
      if (Object.keys(patch).length > 0) {
        settings = await this.prisma.settings.update({
          where: { id: settings.id },
          data: patch,
        });
      }
    }

    // Cache it
    const response = this.toResponse(settings);
    await this.redisService.setJson(this.CACHE_KEY, response, 86400); // 1 day

    return response;
  }

  async updateSettings(dto: UpdateSettingsDto): Promise<SettingsResponse> {
    const data: Prisma.SettingsCreateInput = {};

    if (dto.currencyRateUSD !== undefined) {
      data.currencyRateUSD = dto.currencyRateUSD;
    }
    if (dto.currencyRateEUR !== undefined) {
      data.currencyRateEUR = dto.currencyRateEUR;
    }
    if (dto.currencyRateINR !== undefined) {
      data.currencyRateINR = dto.currencyRateINR;
    }
    if (dto.gstPercentage !== undefined) {
      data.gstPercentage = dto.gstPercentage;
    }
    if (dto.adminSecretCode !== undefined) {
      data.adminSecretCode = dto.adminSecretCode;
    }
    if (dto.defaultDiscountPct !== undefined) {
      data.defaultDiscountPct = dto.defaultDiscountPct;
    }
    if (dto.storeName !== undefined) {
      data.storeName = dto.storeName;
    }
    if (dto.storeEmail !== undefined) {
      data.storeEmail = dto.storeEmail;
    }
    if (dto.currency !== undefined) {
      data.currency = dto.currency;
    }
    if (dto.gstRate !== undefined) {
      data.gstRate = dto.gstRate;
    }
    if (dto.commissionRate !== undefined) {
      data.commissionRate = dto.commissionRate;
    }

    let settings = await this.prisma.settings.findFirst();

    if (!settings) {
      settings = await this.prisma.settings.create({
        data: { ...data, heroBannerImages: [] },
      });
    } else {
      settings = await this.prisma.settings.update({
        where: { id: settings.id },
        data,
      });
    }

    // Update cache
    const response = this.toResponse(settings);
    await this.redisService.setJson(this.CACHE_KEY, response, 86400);

    return response;
  }

  private toResponse(settings: PrismaSettings): SettingsResponse {
    return {
      _id: settings.id,
      storeName: settings.storeName,
      storeEmail: settings.storeEmail,
      currency: settings.currency,
      heroBannerImages: settings.heroBannerImages ?? [],
      maintenanceMode: settings.maintenanceMode,
      freeShippingThreshold: settings.freeShippingThreshold,
      socialLinks: settings.socialLinks,
      ...(settings.logoUrl != null ? { logoUrl: settings.logoUrl } : {}),
      ...(settings.faviconUrl != null
        ? { faviconUrl: settings.faviconUrl }
        : {}),
      gstRate: settings.gstRate,
      commissionRate: settings.commissionRate,
      gatewayFeePercent: settings.gatewayFeePercent,
      gatewayFixedFee: settings.gatewayFixedFee,
      settlementCycleDays: settings.settlementCycleDays,
      currencyRateUSD: settings.currencyRateUSD,
      currencyRateEUR: settings.currencyRateEUR,
      currencyRateINR: settings.currencyRateINR,
      gstPercentage: settings.gstPercentage,
      adminSecretCode: settings.adminSecretCode,
      defaultDiscountPct: settings.defaultDiscountPct,
      createdAt: settings.createdAt,
      updatedAt: settings.updatedAt,
    };
  }
}
