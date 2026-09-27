import { applyDecorators } from '@nestjs/common';
import { IsString, Matches, MaxLength, MinLength } from 'class-validator';

/** Argon2 maliyeti girdiyle buyur; sinirsiz uzunluk CPU'yu yorar. */
export const PASSWORD_MAX_LENGTH = 128;

/** Yeni belirlenen her sifre icin tek kural seti (kayit, uye, degisiklik). */
export function IsNewPassword(): PropertyDecorator {
  return applyDecorators(
    IsString(),
    MinLength(8, { message: 'Şifre en az 8 karakter olmalıdır' }),
    MaxLength(PASSWORD_MAX_LENGTH, {
      message: `Şifre en fazla ${PASSWORD_MAX_LENGTH} karakter olabilir`,
    }),
    Matches(/^(?=.*[A-Za-z])(?=.*\d).+$/, {
      message: 'Şifre en az bir harf ve bir rakam içermelidir',
    }),
  );
}
