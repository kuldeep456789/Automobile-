import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import type { Prisma } from '../../../generated/prisma/client.js';
import {
  EventType,
  RegistrationStatus,
  VerificationStatus,
} from '../../../generated/prisma/client.js';
import { PrismaService } from '../database/prisma.service';

export interface LogEventParams {
  userId?: string | { toString(): string };
  userName?: string;
  email: string;
  eventType: EventType;
  verificationStatus?: VerificationStatus;
  registrationStatus?: RegistrationStatus;
  ipAddress?: string;
  userAgent?: string;
  metadata?: Record<string, any>;
}

@Injectable()
export class UserActivityLogService {
  private readonly logger = new Logger(UserActivityLogService.name);

  constructor(private readonly prisma: PrismaService) {}

  async logEvent(params: LogEventParams): Promise<void> {
    try {
      const updateData = {
        userId: params.userId ? String(params.userId) : null,
        userName: params.userName,
        email: params.email,
        eventType: params.eventType,
        verificationStatus: params.verificationStatus ?? VerificationStatus.n_a,
        registrationStatus:
          params.registrationStatus ?? RegistrationStatus.completed,
        ipAddress: params.ipAddress,
        userAgent: params.userAgent,
        metadata: (params.metadata || {}) as Prisma.InputJsonValue,
      };

      await this.prisma.userActivityLog.create({ data: updateData });
    } catch (error: any) {
      this.logger.error(
        `Failed to log user activity event: ${params.eventType} for ${params.email}`,
        error?.stack || error,
      );
    }
  }

  // Cron job to run every 15 minutes to flag abandoned registrations
  @Cron('0 */15 * * * *')
  async markAbandonedRegistrations() {
    try {
      const ttlMs = 24 * 60 * 60 * 1000; // 24 hours TTL for verification
      const cutoffDate = new Date(Date.now() - ttlMs);

      // Find 'registration_started' events older than 24 hours
      // that are still 'in_progress'
      const startedLogs = await this.prisma.userActivityLog.findMany({
        where: {
          eventType: EventType.registration_started,
          registrationStatus: RegistrationStatus.in_progress,
          createdAt: { lte: cutoffDate },
        },
      });

      if (!startedLogs.length) return;

      for (const log of startedLogs) {
        // Check if there is an 'account_created' event for this email after the started log
        const hasCompleted = await this.prisma.userActivityLog.findFirst({
          where: {
            email: log.email,
            eventType: EventType.account_created,
            createdAt: { gt: log.createdAt },
          },
          select: { id: true },
        });

        if (!hasCompleted) {
          // Log an abandoned event
          await this.logEvent({
            email: log.email,
            userName: log.userName ?? undefined,
            eventType: EventType.registration_abandoned,
            verificationStatus: VerificationStatus.expired,
            registrationStatus: RegistrationStatus.abandoned,
            ipAddress: log.ipAddress ?? undefined,
            userAgent: log.userAgent ?? undefined,
            metadata: { originalLogId: log.id },
          });

          // Mark the original log as abandoned so we don't process it again
          await this.prisma.userActivityLog.update({
            where: { id: log.id },
            data: { registrationStatus: RegistrationStatus.abandoned },
          });
        } else {
          // If completed, update the old log so we don't process again
          await this.prisma.userActivityLog.update({
            where: { id: log.id },
            data: { registrationStatus: RegistrationStatus.completed },
          });
        }
      }
    } catch (error: any) {
      this.logger.error(
        'Error in markAbandonedRegistrations cron job',
        error?.stack || error,
      );
    }
  }
}
