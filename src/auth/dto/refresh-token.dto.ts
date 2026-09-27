import { IsOptional, IsString, MaxLength } from 'class-validator';

/** Yalnizca mobil istemci govdede gonderir; tarayici cerez kullanir. */
export class RefreshTokenDto {
  @IsOptional()
  @IsString()
  @MaxLength(200)
  refreshToken?: string;
}
