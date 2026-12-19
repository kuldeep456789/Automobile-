import { Test, TestingModule } from '@nestjs/testing';
import { UserActivityLogService } from './user-activity-log.service';
import { PrismaService } from '../database/prisma.service';
import {
  EventType,
  RegistrationStatus,
  VerificationStatus,
} from '../../../generated/prisma/client.js';

describe('UserActivityLogService', () => {
  let service: UserActivityLogService;
  let prisma: {
    userActivityLog: {
      create: jest.Mock;
      findMany: jest.Mock;
      findFirst: jest.Mock;
      update: jest.Mock;
    };
  };

  beforeEach(async () => {
    prisma = {
      userActivityLog: {
        create: jest.fn(),
        findMany: jest.fn(),
        findFirst: jest.fn(),
        update: jest.fn(),
      },
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        UserActivityLogService,
        { provide: PrismaService, useValue: prisma },
      ],
    }).compile();

    service = module.get<UserActivityLogService>(UserActivityLogService);
  });

  afterEach(() => {
    jest.clearAllMocks();
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  describe('logEvent', () => {
    it('should successfully save a log event', async () => {
      prisma.userActivityLog.create.mockResolvedValueOnce({});

      await service.logEvent({
        email: 'test@example.com',
        eventType: EventType.login_success,
      });

      expect(prisma.userActivityLog.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          email: 'test@example.com',
          eventType: EventType.login_success,
          verificationStatus: VerificationStatus.n_a,
          registrationStatus: RegistrationStatus.completed,
        }),
      });
    });

    it('should handle errors silently and log them', async () => {
      prisma.userActivityLog.create.mockRejectedValueOnce(new Error('DB Error'));
      const loggerSpy = jest
        .spyOn((service as any).logger, 'error')
        .mockImplementation(() => {});

      await service.logEvent({
        email: 'test@example.com',
        eventType: EventType.login_success,
      });

      expect(loggerSpy).toHaveBeenCalledWith(
        expect.stringContaining(
          'Failed to log user activity event: login_success for test@example.com',
        ),
        expect.any(String),
      );
    });
  });

  describe('markAbandonedRegistrations', () => {
    it('should do nothing if there are no started logs', async () => {
      prisma.userActivityLog.findMany.mockResolvedValueOnce([]);

      await service.markAbandonedRegistrations();

      expect(prisma.userActivityLog.findFirst).not.toHaveBeenCalled();
      expect(prisma.userActivityLog.update).not.toHaveBeenCalled();
    });

    it('should mark logs as abandoned if no account was created', async () => {
      const mockStartedLog = {
        id: 'log123',
        email: 'test@example.com',
        userName: 'Test User',
        createdAt: new Date('2023-01-01'),
      };

      prisma.userActivityLog.findMany.mockResolvedValueOnce([mockStartedLog]);
      prisma.userActivityLog.findFirst.mockResolvedValueOnce(null);
      prisma.userActivityLog.create.mockResolvedValue({});
      prisma.userActivityLog.update.mockResolvedValue({});

      const logEventSpy = jest
        .spyOn(service, 'logEvent')
        .mockResolvedValueOnce(undefined);

      await service.markAbandonedRegistrations();

      expect(prisma.userActivityLog.findFirst).toHaveBeenCalledWith({
        where: {
          email: 'test@example.com',
          eventType: EventType.account_created,
          createdAt: { gt: mockStartedLog.createdAt },
        },
        select: { id: true },
      });

      expect(logEventSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          eventType: EventType.registration_abandoned,
          email: 'test@example.com',
        }),
      );

      expect(prisma.userActivityLog.update).toHaveBeenCalledWith({
        where: { id: 'log123' },
        data: { registrationStatus: RegistrationStatus.abandoned },
      });
    });

    it('should mark logs as completed if an account was created later', async () => {
      const mockStartedLog = {
        id: 'log123',
        email: 'test@example.com',
        createdAt: new Date('2023-01-01'),
      };

      prisma.userActivityLog.findMany.mockResolvedValueOnce([mockStartedLog]);
      prisma.userActivityLog.findFirst.mockResolvedValueOnce({ id: 'created' });
      prisma.userActivityLog.update.mockResolvedValue({});

      const logEventSpy = jest.spyOn(service, 'logEvent');

      await service.markAbandonedRegistrations();

      expect(logEventSpy).not.toHaveBeenCalled();

      expect(prisma.userActivityLog.update).toHaveBeenCalledWith({
        where: { id: 'log123' },
        data: { registrationStatus: RegistrationStatus.completed },
      });
    });
  });
});
