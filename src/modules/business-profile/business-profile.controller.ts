import { Body, Controller, Get, Patch, Req, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { TenantRequest } from '../../common/tenant-request';
import { RequirePermissions } from '../auth/access';
import { BusinessPermissionsGuard } from '../auth/business-permissions.guard';
import { TenantAccessGuard } from '../auth/tenant-access.guard';
import { UpdateBusinessProfileDto } from './business-profile.dto';
import { BusinessProfileService } from './business-profile.service';

@ApiTags('business-profile')
@ApiBearerAuth()
@Controller('business-profile')
@UseGuards(TenantAccessGuard, BusinessPermissionsGuard)
@RequirePermissions('users.manage')
export class BusinessProfileController {
  constructor(private readonly profile: BusinessProfileService) {}

  @Get()
  get(@Req() request: TenantRequest) {
    return this.profile.get(request);
  }

  @Patch()
  update(@Req() request: TenantRequest, @Body() input: UpdateBusinessProfileDto) {
    return this.profile.update(request, input);
  }
}
