import { IsEmail, Matches, MaxLength, ValidateIf } from 'class-validator';

export const MOBILE_PHONE = /^(?:\+90|0)?5\d{9}$/;

export function normalizeMobilePhone(phone: string): string {
  return `+90${phone.slice(-10)}`;
}

export class ForgotPasswordDto {
  @ValidateIf((dto, value) => dto.phone === undefined || value !== undefined)
  @IsEmail({}, { message: 'Geçerli bir e-posta adresi girin' })
  @MaxLength(254)
  email?: string;

  @ValidateIf((_, value) => value !== undefined)
  @Matches(MOBILE_PHONE, { message: 'Geçerli bir cep telefonu numarası girin' })
  phone?: string;
}
