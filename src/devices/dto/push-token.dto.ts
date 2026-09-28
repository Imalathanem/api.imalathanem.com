import { IsIn, IsString, Matches, MaxLength } from 'class-validator';

export const PUSH_PLATFORMS = ['ios', 'android'] as const;
export type PushPlatform = (typeof PUSH_PLATFORMS)[number];

export class PushTokenDto {
  @IsString()
  @MaxLength(200)
  @Matches(/^ExponentPushToken\[[\w-]+\]$/, {
    message: 'Geçersiz bildirim anahtarı',
  })
  token!: string;

  @IsIn(PUSH_PLATFORMS, { message: 'Geçersiz platform' })
  platform!: PushPlatform;
}
