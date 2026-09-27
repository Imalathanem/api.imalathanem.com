import {
  ForbiddenException,
  HttpException,
  HttpStatus,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import * as argon2 from 'argon2';
import { ObjectId } from 'mongodb';
import { OrganizationsService } from '../organizations/organizations.service';
import { SessionsService } from '../sessions/sessions.service';
import { UserDocument } from '../users/types/user.types';
import { UsersService } from '../users/users.service';
import { AuthService } from './auth.service';

/**
 * Giris akisi bilgi sizdirmamali: kayitli olmayan e-posta ile yanlis sifre
 * ayni yaniti ve benzer sureyi almali, hesap durumu yalnizca dogru sifreden
 * sonra soylenmeli, art arda hatali deneme hesabi gecici kilitlemeli.
 */
describe('AuthService giris', () => {
  jest.setTimeout(30_000);

  const PASSWORD = 'Dogru1234';
  const meta = { userAgent: 'jest', ip: '127.0.0.1' };
  let passwordHash: string;

  let usersService: jest.Mocked<
    Pick<
      UsersService,
      'findByEmail' | 'toResponse' | 'recordFailedLogin' | 'resetFailedLogins'
    >
  >;
  let service: AuthService;

  const buildUser = (overrides: Partial<UserDocument> = {}): UserDocument => ({
    _id: new ObjectId(),
    organizationId: new ObjectId(),
    email: 'ali@ornek.com',
    passwordHash,
    name: 'Ali',
    phone: '5551112233',
    role: 'owner',
    status: 'active',
    failedLoginCount: 0,
    lockedUntil: null,
    createdAt: new Date(),
    updatedAt: new Date(),
    ...overrides,
  });

  beforeAll(async () => {
    passwordHash = await argon2.hash(PASSWORD);
  });

  beforeEach(() => {
    usersService = {
      findByEmail: jest.fn(),
      toResponse: jest.fn().mockReturnValue({}),
      recordFailedLogin: jest.fn().mockResolvedValue(undefined),
      resetFailedLogins: jest.fn().mockResolvedValue(undefined),
    };

    const organizationsService = {
      findById: jest.fn().mockResolvedValue({ status: 'active' }),
      toResponse: jest.fn().mockReturnValue({}),
    };

    service = new AuthService(
      new ConfigService({ JWT_ACCESS_SECRET: 'test-secret' }),
      new JwtService(),
      usersService as unknown as UsersService,
      organizationsService as unknown as OrganizationsService,
      {
        create: jest.fn().mockResolvedValue({
          session: { _id: new ObjectId() },
          token: 'sid.secret',
        }),
      } as unknown as SessionsService,
    );
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('kayitsiz e-postada da sifre dogrulamasi calisir', async () => {
    usersService.findByEmail.mockResolvedValue(null);
    const verify = jest.spyOn(argon2, 'verify');

    await expect(
      service.login({ email: 'yok@ornek.com', password: PASSWORD }, meta),
    ).rejects.toBeInstanceOf(UnauthorizedException);
    expect(verify).toHaveBeenCalledTimes(1);
  });

  it('pasif hesap yanlis sifrede durumunu belli etmez', async () => {
    usersService.findByEmail.mockResolvedValue(
      buildUser({ status: 'disabled' }),
    );

    await expect(
      service.login({ email: 'ali@ornek.com', password: 'Yanlis1234' }, meta),
    ).rejects.toBeInstanceOf(UnauthorizedException);
  });

  it('pasif hesap dogru sifrede devre disi yaniti alir', async () => {
    usersService.findByEmail.mockResolvedValue(
      buildUser({ status: 'disabled' }),
    );

    await expect(
      service.login({ email: 'ali@ornek.com', password: PASSWORD }, meta),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('yanlis sifre hatali denemeyi kaydeder', async () => {
    const user = buildUser();
    usersService.findByEmail.mockResolvedValue(user);

    await expect(
      service.login({ email: 'ali@ornek.com', password: 'Yanlis1234' }, meta),
    ).rejects.toBeInstanceOf(UnauthorizedException);
    expect(usersService.recordFailedLogin).toHaveBeenCalledWith(user._id);
  });

  it('kilitli hesap dogru sifreyle de 429 alir', async () => {
    usersService.findByEmail.mockResolvedValue(
      buildUser({ lockedUntil: new Date(Date.now() + 60_000) }),
    );
    const verify = jest.spyOn(argon2, 'verify');

    const error = await service
      .login({ email: 'ali@ornek.com', password: PASSWORD }, meta)
      .catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(HttpException);
    expect((error as HttpException).getStatus()).toBe(
      HttpStatus.TOO_MANY_REQUESTS,
    );
    expect(verify).not.toHaveBeenCalled();
  });

  it('suresi dolan kilit girisi engellemez', async () => {
    usersService.findByEmail.mockResolvedValue(
      buildUser({ lockedUntil: new Date(Date.now() - 1_000) }),
    );

    await expect(
      service.login({ email: 'ali@ornek.com', password: PASSWORD }, meta),
    ).resolves.toHaveProperty('accessToken');
  });

  it('basarili giris hatali deneme sayacini sifirlar', async () => {
    const user = buildUser({ failedLoginCount: 3 });
    usersService.findByEmail.mockResolvedValue(user);

    await service.login({ email: 'ali@ornek.com', password: PASSWORD }, meta);

    expect(usersService.resetFailedLogins).toHaveBeenCalledWith(user._id);
  });
});
