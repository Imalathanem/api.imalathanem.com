import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Post,
  Req,
  Res,
  ServiceUnavailableException,
  UnauthorizedException,
  UseGuards,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Throttle } from '@nestjs/throttler';
import { IsString, MaxLength } from 'class-validator';
import type { Request, Response } from 'express';
import { OpsAccessGuard } from './ops-access.guard';
import { OpsAuditService } from './ops-audit.service';
import { isValidOpsKey } from './ops-key';
import { OpsSessionService } from './ops-session.service';

class StartSessionDto {
  @IsString()
  @MaxLength(128)
  key!: string;
}

@Controller('ops/session')
export class OpsSessionController {
  constructor(
    private readonly config: ConfigService,
    private readonly session: OpsSessionService,
    private readonly audit: OpsAuditService,
  ) {}

  /** Anahtar tahmini için sıkı sınır: 15 dakikada 10 deneme. */
  @Post()
  @HttpCode(200)
  @Throttle({ default: { limit: 10, ttl: 15 * 60_000 } })
  async start(
    @Body() dto: StartSessionDto,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ) {
    const ip = request.ip ?? '';
    if (!isValidOpsKey(this.config, dto.key.trim())) {
      await this.audit.record({
        action: 'login_failed',
        targetType: 'session',
        targetId: null,
        summary: 'Hatalı operasyon anahtarı',
        ip,
      });
      throw new UnauthorizedException('Operasyon anahtarı geçersiz');
    }
    if (!this.session.start(response)) {
      throw new ServiceUnavailableException('OPS_SESSION_SECRET tanımlı değil');
    }
    await this.audit.record({
      action: 'login',
      targetType: 'session',
      targetId: null,
      summary: 'Ops girişi',
      ip,
    });
    return { authenticated: true };
  }

  @Get()
  @UseGuards(OpsAccessGuard)
  status() {
    return { authenticated: true };
  }

  @Delete()
  @HttpCode(204)
  end(@Res({ passthrough: true }) response: Response) {
    this.session.end(response);
  }
}
