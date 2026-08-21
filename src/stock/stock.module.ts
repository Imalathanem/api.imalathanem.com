import { Module } from '@nestjs/common';
import { UsersModule } from '../users/users.module';
import { StockController } from './stock.controller';
import { StockService } from './stock.service';

@Module({
  imports: [UsersModule],
  controllers: [StockController],
  providers: [StockService],
  exports: [StockService],
})
export class StockModule {}
