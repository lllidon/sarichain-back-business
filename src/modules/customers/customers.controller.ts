import { Body, Controller, Delete, Get, Param, Patch, Post, Query, Req, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { TenantRequest } from '../../common/tenant-request';
import { RequirePermissions } from '../auth/access';
import { BusinessPermissionsGuard } from '../auth/business-permissions.guard';
import { TenantAccessGuard } from '../auth/tenant-access.guard';
import { CustomerDto } from './customers.dto';
import { CustomersService } from './customers.service';

@ApiTags('customers')
@ApiBearerAuth()
@Controller('customers')
@UseGuards(TenantAccessGuard, BusinessPermissionsGuard)
export class CustomersController {
  constructor(private readonly customers: CustomersService) {}

  @Get()
  @RequirePermissions('customers.read')
  list(
    @Req() request: TenantRequest,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
    @Query('search') search?: string,
    @Query('includeInactive') includeInactive?: string,
  ) {
    return this.customers.list(request, Number(page) || 1, Number(limit) || 25, search, includeInactive === 'true');
  }

  @Get(':id')
  @RequirePermissions('customers.read')
  getOne(@Req() request: TenantRequest, @Param('id') id: string) {
    return this.customers.getOne(request, id);
  }

  @Post()
  @RequirePermissions('customers.write')
  create(@Req() request: TenantRequest, @Body() input: CustomerDto) {
    return this.customers.create(request, input);
  }

  @Patch(':id')
  @RequirePermissions('customers.write')
  update(@Req() request: TenantRequest, @Param('id') id: string, @Body() input: Partial<CustomerDto>) {
    return this.customers.update(request, id, input);
  }

  @Delete(':id')
  @RequirePermissions('customers.write')
  archive(@Req() request: TenantRequest, @Param('id') id: string) {
    return this.customers.archive(request, id);
  }
}
