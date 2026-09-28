import {
  Body,
  Controller,
  Delete,
  HttpCode,
  Put,
  UseGuards,
} from '@nestjs/common';
import { ObjectId } from 'mongodb';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { AuthenticatedUser } from '../auth/types/auth.types';
import { SessionsService } from '../sessions/sessions.service';
import { PushTokenDto } from './dto/push-token.dto';

/** Mobil cihazin bildirim anahtari; mevcut oturuma baglanir. */
@Controller('devices')
@UseGuards(JwtAuthGuard)
export class DevicesController {
  constructor(private readonly sessionsService: SessionsService) {}

  @Put('push-token')
  @HttpCode(204)
  async setPushToken(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: PushTokenDto,
  ): Promise<void> {
    await this.sessionsService.setPushToken(
      new ObjectId(user.sessionId),
      new ObjectId(user.userId),
      dto.token,
      dto.platform,
    );
  }

  @Delete('push-token')
  @HttpCode(204)
  async clearPushToken(@CurrentUser() user: AuthenticatedUser): Promise<void> {
    await this.sessionsService.clearPushToken(
      new ObjectId(user.sessionId),
      new ObjectId(user.userId),
    );
  }
}
