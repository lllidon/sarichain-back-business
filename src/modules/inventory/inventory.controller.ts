import { Body, Controller, Delete, Get, Param, Patch, Post, Query, Req, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { TenantRequest } from '../../common/tenant-request';
import { RequirePermissions } from '../auth/access';
import { BusinessPermissionsGuard } from '../auth/business-permissions.guard';
import { TenantAccessGuard } from '../auth/tenant-access.guard';
import { InventoryAdjustmentDto, InventoryReceiptDto, InventoryTransferDto, WarehouseDto } from './inventory.dto';
import { InventoryService } from './inventory.service';

@ApiTags('inventory')
@ApiBearerAuth()
@Controller()
@UseGuards(TenantAccessGuard, BusinessPermissionsGuard)
export class InventoryController {
  constructor(private readonly inventory: InventoryService) {}

  @Get('warehouses')
  @RequirePermissions('warehouses.read')
  warehouses(@Req() request: TenantRequest) {
    return this.inventory.listWarehouses(request);
  }

  @Post('warehouses')
  @RequirePermissions('warehouses.manage')
  createWarehouse(@Req() request: TenantRequest, @Body() input: WarehouseDto) {
    return this.inventory.createWarehouse(request, input);
  }

  @Patch('warehouses/:id')
  @RequirePermissions('warehouses.manage')
  updateWarehouse(@Req() request: TenantRequest, @Param('id') id: string, @Body() input: Partial<WarehouseDto>) {
    return this.inventory.updateWarehouse(request, id, input);
  }

  @Delete('warehouses/:id')
  @RequirePermissions('warehouses.manage')
  archiveWarehouse(@Req() request: TenantRequest, @Param('id') id: string) {
    return this.inventory.archiveWarehouse(request, id);
  }

  @Post('inventory/marketplace-sync/ensure')
  @RequirePermissions('inventory.read')
  ensureMarketplaceSync(@Req() request: TenantRequest) {
    return this.inventory.ensureMarketplaceSync(request);
  }

  @Post('inventory/marketplace-sync/run')
  @RequirePermissions('inventory.read')
  runMarketplaceSync(@Req() request: TenantRequest) {
    return this.inventory.ensureMarketplaceSync(request, 'manual');
  }

  @Get('inventory/marketplace-sync/status')
  @RequirePermissions('inventory.read')
  marketplaceSyncStatus(@Req() request: TenantRequest, @Query('productId') productId?: string) {
    return this.inventory.listMarketplaceSyncStatuses(request, productId);
  }

  @Get('inventory/balances')
  @RequirePermissions('inventory.read')
  balances(@Req() request: TenantRequest, @Query('warehouseId') warehouseId?: string, @Query('productId') productId?: string) {
    return this.inventory.listBalances(request, warehouseId, productId);
  }

  @Get('inventory/movements')
  @RequirePermissions('inventory.read')
  movements(
    @Req() request: TenantRequest,
    @Query('productId') productId?: string,
    @Query('warehouseId') warehouseId?: string,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
  ) {
    return this.inventory.listMovements(request, productId, warehouseId, Number(page) || 1, Number(limit) || 50);
  }

  @Post('inventory/receipts')
  @RequirePermissions('inventory.write')
  receive(@Req() request: TenantRequest, @Body() input: InventoryReceiptDto) {
    return this.inventory.receive(request, input);
  }

  @Post('inventory/adjustments')
  @RequirePermissions('inventory.write')
  adjust(@Req() request: TenantRequest, @Body() input: InventoryAdjustmentDto) {
    return this.inventory.adjust(request, input);
  }

  @Post('inventory/transfers')
  @RequirePermissions('inventory.write')
  transfer(@Req() request: TenantRequest, @Body() input: InventoryTransferDto) {
    return this.inventory.transfer(request, input);
  }
}
