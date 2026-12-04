import { Controller, Get, Query, Req, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { TenantRequest } from '../../common/tenant-request';
import { RequirePermissions } from '../auth/access';
import { BusinessPermissionsGuard } from '../auth/business-permissions.guard';
import { TenantAccessGuard } from '../auth/tenant-access.guard';
import { AccountingService } from './accounting.service';

@ApiTags('accounting')
@ApiBearerAuth()
@Controller('accounting')
@UseGuards(TenantAccessGuard, BusinessPermissionsGuard)
export class AccountingController {
  constructor(private readonly accounting: AccountingService) {}

  @Get('financial-summary')
  @RequirePermissions('accounting.read')
  financialSummary(@Req() request: TenantRequest) {
    return this.accounting.financialSummary(request);
  }

  @Get('accounts')
  @RequirePermissions('accounting.read')
  accounts(@Req() request: TenantRequest) {
    return this.accounting.accounts(request);
  }

  @Get('journals')
  @RequirePermissions('accounting.read')
  journals(@Req() request: TenantRequest, @Query('page') page?: string, @Query('limit') limit?: string) {
    return this.accounting.journals(request, Number(page) || 1, Number(limit) || 50);
  }

  @Get('trial-balance')
  @RequirePermissions('accounting.read')
  trialBalance(@Req() request: TenantRequest) {
    return this.accounting.trialBalance(request);
  }

  @Get('customer-balances')
  @RequirePermissions('accounting.read')
  customerBalances(@Req() request: TenantRequest) {
    return this.accounting.customerBalances(request);
  }
}
