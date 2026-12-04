import { BadRequestException, Body, Controller, Delete, Get, Headers, Param, Patch, Post, Query, Req, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { TenantRequest } from '../../common/tenant-request';
import { RequirePermissions } from '../auth/access';
import { BusinessPermissionsGuard } from '../auth/business-permissions.guard';
import { TenantAccessGuard } from '../auth/tenant-access.guard';
import { CartItemDto, CreateCartDto, InvoicePaymentDto, UpdateCartItemDto } from './sales.dto';
import { SalesService } from './sales.service';

@ApiTags('sales')
@ApiBearerAuth()
@Controller()
@UseGuards(TenantAccessGuard, BusinessPermissionsGuard)
export class SalesController {
  constructor(private readonly sales: SalesService) {}

  @Post('carts')
  @RequirePermissions('carts.manage')
  createCart(@Req() request: TenantRequest, @Body() input: CreateCartDto) {
    return this.sales.createCart(request, input);
  }

  @Get('carts/:id')
  @RequirePermissions('carts.manage')
  getCart(@Req() request: TenantRequest, @Param('id') id: string) {
    return this.sales.getCart(request, id);
  }

  @Post('carts/:id/items')
  @RequirePermissions('carts.manage')
  addItem(@Req() request: TenantRequest, @Param('id') id: string, @Body() input: CartItemDto) {
    return this.sales.addCartItem(request, id, input);
  }

  @Patch('carts/:id/items/:itemId')
  @RequirePermissions('carts.manage')
  updateItem(@Req() request: TenantRequest, @Param('id') id: string, @Param('itemId') itemId: string, @Body() input: UpdateCartItemDto) {
    return this.sales.updateCartItem(request, id, itemId, input);
  }

  @Delete('carts/:id/items/:itemId')
  @RequirePermissions('carts.manage')
  removeItem(@Req() request: TenantRequest, @Param('id') id: string, @Param('itemId') itemId: string) {
    return this.sales.removeCartItem(request, id, itemId);
  }

  @Post('carts/:id/convert')
  @RequirePermissions('invoices.create')
  convertCart(@Req() request: TenantRequest, @Param('id') id: string, @Headers('idempotency-key') key?: string) {
    return this.sales.convertCart(request, id, key ?? '');
  }

  @Get('marketplace-orders/diagnostics')
  @RequirePermissions('invoices.read')
  marketplaceOrderDiagnostics(@Req() request: TenantRequest, @Query('orderNumber') orderNumber?: string) {
    const value = orderNumber?.trim();
    if (value && !/^[a-zA-Z0-9-]{1,80}$/.test(value)) {
      throw new BadRequestException('شماره سفارش برای ردیابی معتبر نیست.');
    }
    return this.sales.marketplaceOrderDiagnostics(request, value);
  }

  @Patch('marketplace-orders/:orderId/fulfillment')
  @RequirePermissions('invoices.issue')
  updateMarketplaceFulfillment(
    @Req() request: TenantRequest,
    @Param('orderId') orderId: string,
    @Body() input: { status?: 'accepted' | 'preparing' | 'ready'; loadingDate?: string; loadingSlot?: string },
  ) {
    const status = input?.status;
    if (!['accepted', 'preparing', 'ready'].includes(String(status))) {
      throw new BadRequestException('مرحله پردازش سفارش معتبر نیست.');
    }
    const loadingDate = String(input?.loadingDate ?? '').trim();
    const loadingSlot = String(input?.loadingSlot ?? '').trim();
    if (status === 'accepted') {
      const parsedDate = new Date(loadingDate + 'T00:00:00Z');
      if (!/^\d{4}-\d{2}-\d{2}$/.test(loadingDate) ||
          Number.isNaN(parsedDate.getTime()) || parsedDate.toISOString().slice(0, 10) !== loadingDate) {
        throw new BadRequestException('تاریخ بارگیری معتبر نیست.');
      }
      if (!['morning', 'afternoon', 'evening'].includes(loadingSlot)) {
        throw new BadRequestException('بازه زمانی بارگیری معتبر نیست.');
      }
    }
    return this.sales.updateMarketplaceFulfillment(request, orderId, status!, status === 'accepted' ? { loadingDate, loadingSlot } : undefined);
  }

  @Get('invoices')
  @RequirePermissions('invoices.read')
  invoices(@Req() request: TenantRequest, @Query('page') page?: string, @Query('limit') limit?: string, @Query('status') status?: string, @Query('search') search?: string) {
    return this.sales.listInvoices(request, Number(page) || 1, Number(limit) || 25, status, search);
  }

  @Get('invoices/:id')
  @RequirePermissions('invoices.read')
  invoice(@Req() request: TenantRequest, @Param('id') id: string) {
    return this.sales.getInvoice(request, id);
  }

  @Post('invoices/:id/issue')
  @RequirePermissions('invoices.issue')
  issue(@Req() request: TenantRequest, @Param('id') id: string) {
    return this.sales.issueInvoice(request, id);
  }

  @Post('invoices/:id/payments')
  @RequirePermissions('payments.create')
  addPayment(@Req() request: TenantRequest, @Param('id') id: string, @Body() input: InvoicePaymentDto) {
    return this.sales.addPayment(request, id, input);
  }

  @Post('invoices/:id/void')
  @RequirePermissions('invoices.issue')
  void(@Req() request: TenantRequest, @Param('id') id: string) {
    return this.sales.voidInvoice(request, id);
  }
}
