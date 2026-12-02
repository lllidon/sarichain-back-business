import { Body, Controller, Delete, Get, Param, Patch, Post, Req, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { TenantRequest } from '../../common/tenant-request';
import { RequirePermissions } from '../auth/access';
import { BusinessPermissionsGuard } from '../auth/business-permissions.guard';
import { TenantAccessGuard } from '../auth/tenant-access.guard';
import { UnitDto } from './units.dto';
import { UnitsService } from './units.service';

@ApiTags('units')
@ApiBearerAuth()
@Controller('units')
@UseGuards(TenantAccessGuard, BusinessPermissionsGuard)
export class UnitsController {
  constructor(private readonly units: UnitsService) {}

  @Get()
  @RequirePermissions('catalog.read')
  list(@Req() request: TenantRequest) {
    return this.units.list(request);
  }

  @Post()
  @RequirePermissions('catalog.write')
  create(@Req() request: TenantRequest, @Body() input: UnitDto) {
    return this.units.create(request, input);
  }

  @Patch(':code')
  @RequirePermissions('catalog.write')
  update(@Req() request: TenantRequest, @Param('code') code: string, @Body() input: Partial<UnitDto>) {
    return this.units.update(request, code, input);
  }

  @Delete(':code')
  @RequirePermissions('catalog.write')
  deactivate(@Req() request: TenantRequest, @Param('code') code: string) {
    return this.units.deactivate(request, code);
  }
}
