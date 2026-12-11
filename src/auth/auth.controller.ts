import { MemberInvitationsService } from '../users/member-invitations.service';
import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Logger,
  NotFoundException,
  Param,
  Post,
  Req,
  Res,
  UnauthorizedException,
  UseGuards,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Throttle } from '@nestjs/throttler';
import { Request, Response } from 'express';
import { ObjectId } from 'mongodb';
import { SessionsService } from '../sessions/sessions.service';
import { AuthService } from './auth.service';
import { CurrentUser } from './decorators/current-user.decorator';
import { ChangePasswordDto } from './dto/change-password.dto';
import { ForgotPasswordDto } from './dto/forgot-password.dto';
import { LoginDto } from './dto/login.dto';
import { RefreshTokenDto } from './dto/refresh-token.dto';
import { RegisterDto } from './dto/register.dto';
import { ResetPasswordDto } from './dto/reset-password.dto';
import { JwtAuthGuard } from './guards/jwt-auth.guard';
import { PasswordResetService } from './password-reset.service';
import {
  clearRefreshCookie,
  readRefreshCookie,
  sessionMetaOf,
  setRefreshCookie,
  wantsBodyTransport,
} from './refresh-cookie';
import { AuthSessionResponse, AuthenticatedUser } from './types/auth.types';

@Controller('auth')
export class AuthController {
  private readonly logger = new Logger(AuthController.name);

  constructor(
    private readonly authService: AuthService,
    private readonly passwordResetService: PasswordResetService,
    private readonly invitations: MemberInvitationsService,
    private readonly sessionsService: SessionsService,
    private readonly configService: ConfigService,
  ) {}

  @Post('register')
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  async register(
    @Body() dto: RegisterDto,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ) {
    const session = await this.authService.register(
      dto,
      sessionMetaOf(request),
    );
    return this.deliver(session, request, response);
  }

  @Post('login')
  @HttpCode(200)
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  async login(
    @Body() dto: LoginDto,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ) {
    const session = await this.authService.login(dto, sessionMetaOf(request));
    return this.deliver(session, request, response);
  }

  @Post('refresh')
  @HttpCode(200)
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  async refresh(
    @Body() dto: RefreshTokenDto,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ) {
    const token = this.tokenOf(dto, request);

    if (!token) {
      throw new UnauthorizedException('Geçersiz veya süresi dolmuş oturum');
    }

    // Hatada cerez silinmez: esi zamanli yenilemeyi kaybeden sekmenin
    // yaniti, kazanan sekmenin yeni cerezini ezmesin. Gecersiz cerez zararsiz.
    const session = await this.authService.refresh(
      token,
      sessionMetaOf(request),
    );
    return this.deliver(session, request, response);
  }

  @Post('logout')
  @HttpCode(204)
  async logout(
    @Body() dto: RefreshTokenDto,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ): Promise<void> {
    await this.authService.logout(this.tokenOf(dto, request));
    clearRefreshCookie(response, this.configService);
  }

  @Get('me')
  @UseGuards(JwtAuthGuard)
  me(@CurrentUser() user: AuthenticatedUser) {
    return this.authService.getProfile(user);
  }

  /**
   * Yanit her zaman 204 ve aninda doner; e-posta arka planda gider.
   * Boylece ne yanittan ne de sureden hesabin varligi anlasilir.
   */
  @Post('forgot-password')
  @HttpCode(204)
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  forgotPassword(@Body() dto: ForgotPasswordDto): void {
    void this.passwordResetService.request(dto).catch(() => {
      this.logger.error('Şifre sıfırlama bağlantısı gönderilemedi');
    });
  }

  @Post('accept-invitation')
  @HttpCode(204)
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  async acceptInvitation(@Body() dto: ResetPasswordDto): Promise<void> {
    await this.invitations.accept(dto.token, dto.newPassword);
  }

  @Post('reset-password')
  @HttpCode(204)
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  async resetPassword(@Body() dto: ResetPasswordDto): Promise<void> {
    await this.passwordResetService.reset(dto.token, dto.newPassword);
  }

  @Post('change-password')
  @HttpCode(204)
  @UseGuards(JwtAuthGuard)
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  async changePassword(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: ChangePasswordDto,
  ): Promise<void> {
    await this.authService.changePassword(
      user,
      dto.currentPassword,
      dto.newPassword,
    );
  }

  /** Kullanicinin acik oturumlari (cihazlari); mevcut olan isaretlenir. */
  @Get('sessions')
  @UseGuards(JwtAuthGuard)
  async sessions(@CurrentUser() user: AuthenticatedUser) {
    const sessions = await this.sessionsService.listActive(
      new ObjectId(user.userId),
    );

    return sessions.map((session) =>
      this.sessionsService.toResponse(session, user.sessionId),
    );
  }

  /** Mevcut oturum disindaki tum cihazlardan cikis. */
  @Post('sessions/revoke-others')
  @HttpCode(204)
  @UseGuards(JwtAuthGuard)
  async revokeOthers(@CurrentUser() user: AuthenticatedUser): Promise<void> {
    await this.sessionsService.revokeAll(
      new ObjectId(user.userId),
      new ObjectId(user.sessionId),
    );
  }

  @Delete('sessions/:id')
  @HttpCode(204)
  @UseGuards(JwtAuthGuard)
  async revokeSession(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
  ): Promise<void> {
    if (!ObjectId.isValid(id)) {
      throw new NotFoundException('Oturum bulunamadı');
    }

    const revoked = await this.sessionsService.revoke(
      new ObjectId(user.userId),
      new ObjectId(id),
    );

    if (!revoked) {
      throw new NotFoundException('Oturum bulunamadı');
    }
  }

  private tokenOf(dto: RefreshTokenDto, request: Request): string | undefined {
    return wantsBodyTransport(request)
      ? dto.refreshToken
      : readRefreshCookie(request);
  }

  /**
   * Tarayicida refresh token yalnizca httpOnly cerezde durur, govdede donmez.
   * Mobil istemci basligi gonderirse govdede alir.
   */
  private deliver(
    session: AuthSessionResponse,
    request: Request,
    response: Response,
  ): Omit<AuthSessionResponse, 'refreshToken'> | AuthSessionResponse {
    if (wantsBodyTransport(request)) {
      return session;
    }

    const { refreshToken, ...rest } = session;
    setRefreshCookie(
      response,
      this.configService,
      refreshToken,
      this.sessionsService.idleMs(),
    );
    return rest;
  }
}
