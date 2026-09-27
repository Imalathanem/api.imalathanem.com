import { Controller, Get, ServiceUnavailableException } from '@nestjs/common';
import { SkipThrottle } from '@nestjs/throttler';
import { DatabaseService } from '../database/database.service';

/**
 * Yuk dengeleyici ve uptime izleme icin. Veritabanina ulasilamiyorsa 503:
 * sunucu ayakta ama is goremiyor demektir.
 */
@Controller('health')
@SkipThrottle()
export class HealthController {
  constructor(private readonly databaseService: DatabaseService) {}

  @Get()
  async check() {
    try {
      await this.databaseService.getCatalogDb().command({ ping: 1 });
    } catch {
      throw new ServiceUnavailableException({ status: 'error', db: 'down' });
    }

    return { status: 'ok', db: 'up' };
  }
}
