import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { CreateMemberDto } from '../users/dto/create-member.dto';
import { CreateStepMemberDto } from '../work-orders/dto/create-step-member.dto';
import { LoginDto } from './dto/login.dto';
import { RegisterDto } from './dto/register.dto';

/**
 * Sifre alanlarinin ust siniri: sinirsiz uzunluk argon2'yi CPU'da
 * yorar (hash maliyeti girdiyle buyur). 128 karakter yeterli.
 */
describe('sifre uzunluk siniri', () => {
  const tooLong = `A1${'a'.repeat(127)}`;

  const passwordErrors = async (
    dto: new () => object,
    body: Record<string, unknown>,
  ) => {
    const errors = await validate(plainToInstance(dto, body));
    return errors.filter((error) => error.property === 'password');
  };

  it.each([
    ['LoginDto', LoginDto, { email: 'a@b.com' }],
    [
      'RegisterDto',
      RegisterDto,
      {
        organizationName: 'X',
        name: 'Y',
        email: 'a@b.com',
        phone: '5551112233',
      },
    ],
    [
      'CreateMemberDto',
      CreateMemberDto,
      { name: 'Y', email: 'a@b.com', phone: '5551112233', role: 'usta' },
    ],
    [
      'CreateStepMemberDto',
      CreateStepMemberDto,
      { name: 'Y', email: 'a@b.com', phone: '5551112233' },
    ],
  ])('%s 128 karakterden uzun sifreyi reddeder', async (_name, dto, body) => {
    expect(
      await passwordErrors(dto as new () => object, {
        ...body,
        password: tooLong,
      }),
    ).not.toHaveLength(0);
  });

  it('128 karakterlik sifre kabul edilir', async () => {
    expect(
      await passwordErrors(LoginDto, {
        email: 'a@b.com',
        password: tooLong.slice(0, 128),
      }),
    ).toHaveLength(0);
  });
});
