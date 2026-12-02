import { Body, Controller, Delete, Get, Param, Patch, Post, Query, Req, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { TenantRequest } from '../../common/tenant-request';
import { BusinessPermissionsGuard } from '../auth/business-permissions.guard';
import { RequirePermissions } from '../auth/access';
import { TenantAccessGuard } from '../auth/tenant-access.guard';
import { CreateBusinessUserDto, UpdateBusinessUserDto } from '../auth/auth.dto';
import { BusinessUsersService } from './users.service';

@ApiTags('business-users')
@ApiBearerAuth()
@Controller('users')
@UseGuards(TenantAccessGuard, BusinessPermissionsGuard)
export class BusinessUsersController {
  constructor(private readonly users: BusinessUsersService) {}

  @Get()
  @RequirePermissions('users.manage')
  list(
    @Req() request: TenantRequest,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
    @Query('search') search?: string,
  ) {
    return this.users.list(request, Number(page) || 1, Number(limit) || 25, search);
  }

  @Post()
  @RequirePermissions('users.manage')
  create(@Req() request: TenantRequest, @Body() input: CreateBusinessUserDto) {
    return this.users.create(request, input);
  }

  @Patch(':id')
  @RequirePermissions('users.manage')
  update(@Req() request: TenantRequest, @Param('id') id: string, @Body() input: UpdateBusinessUserDto) {
    return this.users.update(request, id, input);
  }

  @Delete(':id')
  @RequirePermissions('users.manage')
  deactivate(@Req() request: TenantRequest, @Param('id') id: string) {
    return this.users.deactivate(request, id);
  }
}
