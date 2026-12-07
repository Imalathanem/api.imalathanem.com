import { Body, Controller, Get, Patch, UseGuards } from '@nestjs/common';
import { ObjectId } from 'mongodb';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { OwnerGuard } from '../auth/guards/owner.guard';
import { AuthenticatedUser } from '../auth/types/auth.types';
import { UpdateBillingDto } from './dto/update-billing.dto';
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

  @Patch('me/billing')
  @UseGuards(OwnerGuard)
  async updateBilling(
    @CurrentUser() authUser: AuthenticatedUser,
    @Body() dto: UpdateBillingDto,
  ) {
    const organization = await this.organizationsService.updateBilling(
      new ObjectId(authUser.organizationId),
      {
        legalName: dto.legalName.trim(),
        taxNumber: dto.taxNumber,
        taxOffice: dto.taxOffice.trim(),
        address: dto.address.trim(),
        district: dto.district.trim(),
        city: dto.city.trim(),
        phone: dto.phone.trim(),
        email: dto.email.trim(),
        iban: dto.iban || null,
        invoiceSeries: dto.invoiceSeries,
      },
    );

    return this.organizationsService.toResponse(organization);
  }
}
