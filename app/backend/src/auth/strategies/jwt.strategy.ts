import { Injectable, UnauthorizedException } from '@nestjs/common';
import { PassportStrategy } from '@nestjs/passport';
import { ExtractJwt, Strategy } from 'passport-jwt';
import type { Request } from 'express';
import { PrismaService } from '../../prisma/prisma.service';
import { JwtPayload } from '../jwt-payload.interface';
import { getRequiredEnv } from '../../common/env';

export interface AuthenticatedUser {
  userId: string;
  role: JwtPayload['role'];
}

/**
 * Az `<img>`/`<video>`/`<audio>` elemek (és a letöltési linkek) nem tudnak egyéni
 * `Authorization` fejlécet küldeni, ezért a `MediaModule` streamelési/miniatűr-
 * végpontjaihoz és a fájlletöltéshez a kliens (9. fejezet) az access tokent
 * `?access_token=`-ként, query-paraméterben adja át. Ez csak az `Authorization`
 * fejléc hiányában kerül figyelembevételre, és — mivel az access token
 * élettartama mindössze 15 perc (7.3 alfejezet) — a query-string-ben való
 * megjelenés (pl. szerver-naplókban) korlátozott, tudatosan vállalt kockázat.
 */
function extractFromQuery(req: Request): string | null {
  const token = req.query?.access_token;
  return typeof token === 'string' ? token : null;
}

@Injectable()
export class JwtStrategy extends PassportStrategy(Strategy) {
  constructor(private readonly prisma: PrismaService) {
    super({
      jwtFromRequest: ExtractJwt.fromExtractors([
        ExtractJwt.fromAuthHeaderAsBearerToken(),
        extractFromQuery,
      ]),
      ignoreExpiration: false,
      secretOrKey: getRequiredEnv('JWT_ACCESS_SECRET'),
    });
  }

  // A validate() minden hitelesített kérésnél lefut, így egy admin általi letiltás
  // (User.isActive = false) a következő kérésnél azonnal érvényesül - nem kell
  // megvárni az access token lejáratát.
  async validate(payload: JwtPayload): Promise<AuthenticatedUser> {
    const user = await this.prisma.user.findUnique({
      where: { id: payload.sub },
    });
    if (!user || !user.isActive) {
      throw new UnauthorizedException('A felhasználói fiók nem érhető el.');
    }
    return { userId: user.id, role: user.role };
  }
}
