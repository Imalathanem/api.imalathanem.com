import { Controller, Get, Query, UseGuards } from '@nestjs/common';
import { IsMongoId, IsOptional, IsString, MaxLength } from 'class-validator';
import { OpsAccessGuard } from './ops-access.guard';
import { OpsInsightsService } from './ops-insights.service';

class ActivityDto {
  @IsOptional()
  @IsMongoId()
  organizationId?: string;

  @IsOptional()
  @IsString()
  @MaxLength(32)
  entity?: string;

  @IsOptional()
  @IsMongoId()
  before?: string;
}

@Controller('ops')
@UseGuards(OpsAccessGuard)
export class OpsInsightsController {
  constructor(private readonly insights: OpsInsightsService) {}

  @Get('overview')
  overview() {
    return this.insights.overview();
  }

  @Get('system')
  system() {
    return this.insights.system();
  }

  @Get('live')
  live() {
    return this.insights.live();
  }

  @Get('activity')
  activity(@Query() query: ActivityDto) {
    return this.insights.activity(query);
  }
}
