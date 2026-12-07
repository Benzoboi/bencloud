import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { Role } from '../../generated/prisma/enums';

export interface SafeUser {
  id: string;
  email: string;
  username: string;
  role: Role;
  isActive: boolean;
  createdAt: Date;
}

const SAFE_USER_SELECT = {
  id: true,
  email: true,
  username: true,
  role: true,
  isActive: true,
  createdAt: true,
} as const;

@Injectable()
export class UsersService {
  constructor(private readonly prisma: PrismaService) {}

  async findMe(userId: string): Promise<SafeUser> {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: SAFE_USER_SELECT,
    });
    if (!user) {
      throw new NotFoundException('A felhasználó nem található.');
    }
    return user;
  }

  async findAll(): Promise<SafeUser[]> {
    return this.prisma.user.findMany({
      select: SAFE_USER_SELECT,
      orderBy: { createdAt: 'asc' },
    });
  }

  /**
   * Felhasználó-kereső a megosztás-párbeszéd (FR-5, 12.2 alfejezet) autocomplete
   * mezőjéhez — bármely bejelentkezett felhasználó hívhatja, ezért tudatosan
   * NEM az admin-only `findAll` szűkített változata: kizárólag a
   * felhasználónév/e-mail találatot és annak felhasználónevét adja vissza,
   * sem e-mail címet, sem szerepkört, sem egyéb adatot nem szivárogtat ki.
   */
  async lookup(
    query: string,
    excludeUserId: string,
  ): Promise<{ id: string; username: string }[]> {
    const users = await this.prisma.user.findMany({
      where: {
        id: { not: excludeUserId },
        isActive: true,
        OR: [
          { username: { contains: query, mode: 'insensitive' } },
          { email: { contains: query, mode: 'insensitive' } },
        ],
      },
      select: { id: true, username: true },
      orderBy: { username: 'asc' },
      take: 8,
    });
    return users;
  }

  async updateRole(userId: string, role: Role): Promise<SafeUser> {
    await this.ensureExists(userId);
    return this.prisma.user.update({
      where: { id: userId },
      data: { role },
      select: SAFE_USER_SELECT,
    });
  }

  async updateActive(userId: string, isActive: boolean): Promise<SafeUser> {
    await this.ensureExists(userId);
    return this.prisma.user.update({
      where: { id: userId },
      data: { isActive },
      select: SAFE_USER_SELECT,
    });
  }

  private async ensureExists(userId: string): Promise<void> {
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user) {
      throw new NotFoundException('A felhasználó nem található.');
    }
  }
}
