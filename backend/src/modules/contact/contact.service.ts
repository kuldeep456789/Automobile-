import { Injectable, InternalServerErrorException } from '@nestjs/common';
import { MailService } from '../mail/mail.service';
import { PrismaService } from '../database/prisma.service';

@Injectable()
export class ContactService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly mailService: MailService,
  ) {}

  async createContactMessage(data: {
    name: string;
    email: string;
    subject: string;
    message: string;
  }) {
    try {
      const saved = await this.prisma.contact.create({
        data: {
          name: data.name?.trim(),
          email: data.email?.toLowerCase().trim(),
          subject: data.subject?.trim(),
          message: data.message?.trim(),
          status: 'pending',
        },
      });
      console.log(
        '[ContactService] Contact message saved successfully ID:',
        saved.id,
      );

      // Send email alert to admin asynchronously
      this.mailService
        .sendSystemAlert(
          `New Contact Message: ${saved.subject}`,
          `You have received a new contact message from <b>${saved.name}</b> (${saved.email}).<br><br><b>Message:</b><br>${saved.message}`,
        )
        .catch((e) =>
          console.error('[ContactService] Failed to send email alert:', e),
        );

      return {
        success: true,
        message: 'Message sent successfully',
        data: this.toResponse(saved),
      };
    } catch (error: any) {
      console.error(
        '[ContactService] Error saving contact message to database:',
        error,
      );
      throw new InternalServerErrorException(
        error?.message || 'Failed to save contact message',
      );
    }
  }

  async findAll() {
    try {
      const contacts = await this.prisma.contact.findMany({
        orderBy: { createdAt: 'desc' },
      });
      return contacts.map((contact) => this.toResponse(contact));
    } catch (error) {
      throw new InternalServerErrorException(
        'Failed to fetch contact messages',
      );
    }
  }

  async findByEmail(email: string) {
    try {
      const clean = (email || '').trim();
      if (!clean) return [];
      const contacts = await this.prisma.contact.findMany({
        where: {
          email: {
            equals: clean,
            mode: 'insensitive',
          },
        },
        orderBy: { createdAt: 'desc' },
      });
      return contacts.map((contact) => this.toResponse(contact));
    } catch (error) {
      throw new InternalServerErrorException('Failed to fetch user messages');
    }
  }

  async updateStatus(id: string, status: string) {
    try {
      const existing = await this.prisma.contact.findUnique({ where: { id } });
      if (!existing) return null;

      const updated = await this.prisma.contact.update({
        where: { id },
        data: { status: status as any },
      });
      return this.toResponse(updated);
    } catch (error) {
      throw new InternalServerErrorException('Failed to update message status');
    }
  }

  async replyMessage(id: string, adminReply: string, status = 'resolved') {
    try {
      const existing = await this.prisma.contact.findUnique({ where: { id } });
      if (!existing) return null;

      const updated = await this.prisma.contact.update({
        where: { id },
        data: {
          adminReply,
          repliedAt: new Date(),
          status: status as any,
        },
      });
      return this.toResponse(updated);
    } catch (error) {
      throw new InternalServerErrorException('Failed to save reply');
    }
  }

  private toResponse(contact: {
    id: string;
    name: string;
    email: string;
    subject: string;
    message: string;
    status: string;
    adminReply: string | null;
    repliedAt: Date | null;
    createdAt: Date;
    updatedAt: Date;
  }) {
    return {
      _id: contact.id,
      name: contact.name,
      email: contact.email,
      subject: contact.subject,
      message: contact.message,
      status: contact.status,
      ...(contact.adminReply != null ? { adminReply: contact.adminReply } : {}),
      ...(contact.repliedAt ? { repliedAt: contact.repliedAt } : {}),
      createdAt: contact.createdAt,
      updatedAt: contact.updatedAt,
    };
  }
}
