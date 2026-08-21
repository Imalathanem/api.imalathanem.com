import { Body, Controller, Get, Patch, UseGuards } from '@nestjs/common';
import { ObjectId } from 'mongodb';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { OwnerGuard } from '../auth/guards/owner.guard';
import { AuthenticatedUser } from '../auth/types/auth.types';
import { UpdateProcessStepsDto } from './dto/update-process-steps.dto';
import { OrganizationsService } from './organizations.service';

@Controller('organizations')
@UseGuards(JwtAuthGuard)
export class OrganizationsController {
  constructor(private readonly organizationsService: OrganizationsService) {}

  @Get('me')
  async getMe(@CurrentUser() authUser: AuthenticatedUser) {
    const organization = await this.organizationsService.findById(
      new ObjectId(authUser.organizationId),
    );

    return this.organizationsService.toResponse(organization);
  }

  @Patch('me/process-steps')
  @UseGuards(OwnerGuard)
  async updateProcessSteps(
    @CurrentUser() authUser: AuthenticatedUser,
    @Body() dto: UpdateProcessStepsDto,
  ) {
    const organization = await this.organizationsService.updateProcessSteps(
      new ObjectId(authUser.organizationId),
      dto.steps,
    );

    return this.organizationsService.toResponse(organization);
  }
}
