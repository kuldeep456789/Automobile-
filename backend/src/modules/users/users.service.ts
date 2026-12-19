import {
  ConflictException,
  Injectable,
  NotFoundException,
  BadRequestException,
  OnModuleInit,
} from '@nestjs/common';
import * as bcrypt from 'bcrypt';
import type {
  AdminCurrencyPreference,
  User as PrismaUser,
  UserRole,
} from '../../../generated/prisma/client.js';
import { PrismaService } from '../database/prisma.service';
import { UpdateProfileDto } from './dto/update-profile.dto';

export type SafeUser = {
  _id?: string;
  id: string;
  firstName: string;
  lastName: string;
  name: string;
  email: string;
  phone?: string;
  role: string;
  avatar?: string;
  dateOfBirth?: Date;
  isTwoFactorEnabled: boolean;
  adminCurrencyPreference?: string;
};

type UserLike = {
  id?: string | null;
  _id?: { toString(): string } | string;
  name?: string | null;
  email: string;
  phone?: string | null;
  role?: string | null;
  avatar?: string | null;
  dateOfBirth?: Date | null;
  isTwoFactorEnabled?: boolean | null;
  adminCurrencyPreference?: string | null;
};

@Injectable()
export class UsersService implements OnModuleInit {
  constructor(private readonly prisma: PrismaService) { }

  async onModuleInit() {
    try {
      const adminEmail = 't00368258@gmail.com';
      const existing = await this.prisma.user.findUnique({
        where: { email: adminEmail },
      });
      if (!existing) {
        const passwordHash = await bcrypt.hash('password123', 12);
        await this.prisma.user.create({
          data: {
            name: 'System Admin',
            email: adminEmail,
            password: passwordHash,
            role: 'admin',
            phone: '+919999999999',
          },
        });
        console.log(
          '[UsersService] Default Admin user created: admin@autotrade.app / password123',
        );
      } else if (existing.role !== 'admin') {
        await this.prisma.user.update({
          where: { id: existing.id },
          data: { role: 'admin' },
        });
      }
    } catch (err: any) {
      console.warn('[UsersService] Admin seed check error:', err?.message);
    }
  }

  /** Registers a new user account with hashed password. */
  async create(
    name: string,
    email: string,
    password: string,
    phone?: string,
    role: string = 'customer',
  ): Promise<SafeUser> {
    const existingUser = await this.prisma.user.findUnique({
      where: { email },
      select: { id: true },
    });
    if (existingUser) {
      throw new ConflictException('Email is already registered');
    }
    const user = await this.prisma.user.create({
      data: {
        name,
        email,
        password,
        role: role as UserRole,
        ...(phone ? { phone } : {}),
      },
    });
    return this.toSafeUser(user);
  }

  async findByEmailWithPassword(email: string): Promise<PrismaUser | null> {
    return this.prisma.user.findUnique({ where: { email } });
  }

  async findByPhone(phone: string): Promise<PrismaUser | null> {
    return this.prisma.user.findUnique({ where: { phone } });
  }

  async findById(id: string): Promise<SafeUser | null> {
    const user = await this.prisma.user.findUnique({ where: { id } });
    return user ? this.toSafeUser(user) : null;
  }

  async findByEmail(email: string): Promise<SafeUser | null> {
    const user = await this.prisma.user.findUnique({ where: { email } });
    return user ? this.toSafeUser(user) : null;
  }

  async updatePassword(id: string, password: string): Promise<void> {
    const hash = await bcrypt.hash(password, 12);
    await this.prisma.user.update({
      where: { id },
      data: { password: hash },
    });
  }

  toSafeUser(user: UserLike): SafeUser {
    const trimmedName = (user.name || '').trim();
    const parts = trimmedName.split(/\s+/).filter(Boolean);
    let firstName = parts[0] || '';
    let lastName = parts.slice(1).join(' ');

    if (/^\d+$/.test(lastName.trim())) {
      lastName = '';
    }

    if (/^user_\d+$/i.test(firstName)) {
      firstName = 'User';
    }

    const cleanFirstName = firstName || 'User';
    const userId = user.id || user._id?.toString();

    return {
      _id: userId,
      id: userId as string,
      firstName: cleanFirstName,
      lastName: lastName || '',
      name: lastName ? `${cleanFirstName} ${lastName}` : cleanFirstName,
      email: user.email,
      phone: user.phone ?? undefined,
      role: user.role || 'customer',
      avatar: user.avatar ?? undefined,
      dateOfBirth: user.dateOfBirth ?? undefined,
      isTwoFactorEnabled: !!user.isTwoFactorEnabled,
      adminCurrencyPreference: user.adminCurrencyPreference ?? undefined,
    };
  }

  async updateProfile(
    userId: string,
    data: UpdateProfileDto,
  ): Promise<SafeUser> {
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user) throw new NotFoundException('User not found');

    const updateData: {
      name?: string;
      email?: string;
      phone?: string;
      avatar?: string | null;
      dateOfBirth?: Date | null;
    } = {};

    if (data.email && data.email.toLowerCase().trim() !== user.email.toLowerCase().trim()) {
      const normalizedEmail = data.email.toLowerCase().trim();
      const existing = await this.prisma.user.findUnique({
        where: { email: normalizedEmail },
        select: { id: true },
      });
      if (existing && existing.id !== userId) {
        throw new ConflictException('Email is already in use');
      }
      updateData.email = normalizedEmail;
    }

    if (data.name !== undefined) updateData.name = data.name.trim();

    if (data.phone !== undefined) {
      const cleanPhone = data.phone.trim().replace(/\D/g, '');
      if (cleanPhone) {
        if (cleanPhone.length !== 10) {
          throw new BadRequestException('Please enter a valid 10-digit mobile number.');
        }
        const existingPhone = await this.prisma.user.findUnique({
          where: { phone: cleanPhone },
          select: { id: true },
        });
        if (existingPhone && existingPhone.id !== userId) {
          throw new ConflictException('Phone number is already in use');
        }
        updateData.phone = cleanPhone;
      }
    }

    if (data.avatar !== undefined) updateData.avatar = data.avatar || null;
    if (data.dateOfBirth !== undefined) {
      updateData.dateOfBirth = data.dateOfBirth
        ? new Date(data.dateOfBirth)
        : null;
    }

    const updated = await this.prisma.user.update({
      where: { id: userId },
      data: updateData,
    });
    return this.toSafeUser(updated);
  }

  async updateAdminCurrency(id: string, currency: string): Promise<SafeUser> {
    const user = await this.prisma.user.findUnique({ where: { id } });
    if (!user) {
      throw new NotFoundException('User not found');
    }
    const updated = await this.prisma.user.update({
      where: { id },
      data: {
        adminCurrencyPreference: currency as AdminCurrencyPreference,
      },
    });
    return this.toSafeUser(updated);
  }

  async updateTwoFactorAuth(
    id: string,
    secret: string | null,
    isTwoFactorEnabled: boolean,
  ): Promise<void> {
    await this.prisma.user.update({
      where: { id },
      data: {
        twoFactorSecret: secret,
        isTwoFactorEnabled,
      },
    });
  }

  async findByIdWithSecret(id: string): Promise<PrismaUser | null> {
    return this.prisma.user.findUnique({ where: { id } });
  }
}
