import { Module } from '@nestjs/common';
import { SessionsModule } from '../sessions/sessions.module';
import { DevicesController } from './devices.controller';

@Module({
  imports: [SessionsModule],
  controllers: [DevicesController],
})
export class DevicesModule {}
