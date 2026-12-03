import { Body, Controller, Delete, Get, Param, Patch, Post, Req, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { TenantRequest } from '../../common/tenant-request';
import { BusinessPermissionsGuard } from '../auth/business-permissions.guard';
import { RequirePermissions } from '../auth/access';
import { TenantAccessGuard } from '../auth/tenant-access.guard';
import { CreateBusinessRoleDto, UpdateBusinessRoleDto } from '../auth/auth.dto';
import { BusinessRolesService } from './roles.service';

@ApiTags('business-roles')
@ApiBearerAuth()
@Controller('roles')
@UseGuards(TenantAccessGuard, BusinessPermissionsGuard)
export class BusinessRolesController {
  constructor(private readonly roles: BusinessRolesService) {}

  @Get()
  @RequirePermissions('users.manage')
  list(@Req() request: TenantRequest) {
    return this.roles.list(request);
  }

  @Post()
  @RequirePermissions('roles.manage')
  create(@Req() request: TenantRequest, @Body() input: CreateBusinessRoleDto) {
    return this.roles.create(request, input);
  }

  @Patch(':code')
  @RequirePermissions('roles.manage')
  update(@Req() request: TenantRequest, @Param('code') code: string, @Body() input: UpdateBusinessRoleDto) {
    return this.roles.update(request, code, input);
  }

  @Delete(':code')
  @RequirePermissions('roles.manage')
  remove(@Req() request: TenantRequest, @Param('code') code: string) {
    return this.roles.remove(request, code);
  }
}
