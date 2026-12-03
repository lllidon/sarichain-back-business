import { Body, Controller, Get, Param, Post, Query, Req, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { TenantRequest } from '../../common/tenant-request';
import { RequirePermissions } from '../auth/access';
import { BusinessPermissionsGuard } from '../auth/business-permissions.guard';
import { TenantAccessGuard } from '../auth/tenant-access.guard';
import { CreatePurchaseInvoiceDto } from './procurement.dto';
import { ProcurementService } from './procurement.service';

@ApiTags('procurement')
@ApiBearerAuth()
@Controller('procurement')
@UseGuards(TenantAccessGuard, BusinessPermissionsGuard)
export class ProcurementController {
  constructor(private readonly procurement: ProcurementService) {}

  @Get('purchase-invoices')
  @RequirePermissions('procurement.manage')
  listPurchaseInvoices(
    @Req() request: TenantRequest,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
    @Query('status') status?: string,
    @Query('search') search?: string,
  ) {
    return this.procurement.listPurchaseInvoices(request, Number(page) || 1, Number(limit) || 25, status, search);
  }

  @Get('purchase-invoices/:id')
  @RequirePermissions('procurement.manage')
  getPurchaseInvoice(@Req() request: TenantRequest, @Param('id') id: string) {
    return this.procurement.getPurchaseInvoice(request, id);
  }

  @Post('purchase-invoices')
  @RequirePermissions('procurement.manage')
  createPurchaseInvoice(@Req() request: TenantRequest, @Body() input: CreatePurchaseInvoiceDto) {
    return this.procurement.createPurchaseInvoice(request, input);
  }

  @Post('purchase-invoices/:id/receive')
  @RequirePermissions('procurement.manage', 'inventory.write')
  receivePurchaseInvoice(@Req() request: TenantRequest, @Param('id') id: string) {
    return this.procurement.receivePurchaseInvoice(request, id);
  }
}
