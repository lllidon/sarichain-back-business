import { Body, Controller, Delete, Get, Param, Patch, Post, Query, Req, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { TenantRequest } from '../../common/tenant-request';
import { RequirePermissions } from '../auth/access';
import { BusinessPermissionsGuard } from '../auth/business-permissions.guard';
import { TenantAccessGuard } from '../auth/tenant-access.guard';
import { BrandDto, CategoryDto, ProductAttributeDefinitionDto, ProductDto, UpdateBrandDto, UpdateCategoryDto, UpdateProductAttributeDefinitionDto, UpdateProductDto } from './catalog.dto';
import { CatalogService } from './catalog.service';

@ApiTags('business-catalog')
@ApiBearerAuth()
@Controller('catalog')
@UseGuards(TenantAccessGuard, BusinessPermissionsGuard)
export class CatalogController {
  constructor(private readonly catalog: CatalogService) {}

  @Get('core/:collection')
  @RequirePermissions('catalog.read')
  listCore(
    @Param('collection') collection: string,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
    @Query('search') search?: string,
  ) {
    return this.catalog.listCore(collection, Number(page) || 1, Number(limit) || 25, search);
  }

  @Get('categories')
  @RequirePermissions('catalog.read')
  categories(@Req() request: TenantRequest, @Query('page') page?: string, @Query('limit') limit?: string, @Query('search') search?: string) {
    return this.catalog.listCategories(request, Number(page) || 1, Number(limit) || 100, search);
  }

  @Post('categories')
  @RequirePermissions('catalog.write')
  createCategory(@Req() request: TenantRequest, @Body() input: CategoryDto) {
    return this.catalog.createCategory(request, input);
  }

  @Post('categories/import-core/:id')
  @RequirePermissions('catalog.write')
  importCategory(@Req() request: TenantRequest, @Param('id') id: string) {
    return this.catalog.importCoreCategory(request, id);
  }

  @Patch('categories/:id')
  @RequirePermissions('catalog.write')
  updateCategory(@Req() request: TenantRequest, @Param('id') id: string, @Body() input: UpdateCategoryDto) {
    return this.catalog.updateCategory(request, id, input);
  }

  @Delete('categories/:id')
  @RequirePermissions('catalog.write')
  archiveCategory(@Req() request: TenantRequest, @Param('id') id: string) {
    return this.catalog.archiveCategory(request, id);
  }

  @Get('attributes')
  @RequirePermissions('catalog.read')
  attributes(@Req() request: TenantRequest) {
    return this.catalog.listAttributes(request);
  }

  @Post('attributes')
  @RequirePermissions('catalog.write')
  createAttribute(@Req() request: TenantRequest, @Body() input: ProductAttributeDefinitionDto) {
    return this.catalog.createAttribute(request, input);
  }

  @Patch('attributes/:id')
  @RequirePermissions('catalog.write')
  updateAttribute(@Req() request: TenantRequest, @Param('id') id: string, @Body() input: UpdateProductAttributeDefinitionDto) {
    return this.catalog.updateAttribute(request, id, input);
  }

  @Delete('attributes/:id')
  @RequirePermissions('catalog.write')
  archiveAttribute(@Req() request: TenantRequest, @Param('id') id: string) {
    return this.catalog.archiveAttribute(request, id);
  }

  @Get('brands')
  @RequirePermissions('catalog.read')
  brands(@Req() request: TenantRequest, @Query('page') page?: string, @Query('limit') limit?: string, @Query('search') search?: string) {
    return this.catalog.listBrands(request, Number(page) || 1, Number(limit) || 100, search);
  }

  @Post('brands')
  @RequirePermissions('catalog.write')
  createBrand(@Req() request: TenantRequest, @Body() input: BrandDto) {
    return this.catalog.createBrand(request, input);
  }

  @Post('brands/import-core/:id')
  @RequirePermissions('catalog.write')
  importBrand(@Req() request: TenantRequest, @Param('id') id: string) {
    return this.catalog.importCoreBrand(request, id);
  }

  @Patch('brands/:id')
  @RequirePermissions('catalog.write')
  updateBrand(@Req() request: TenantRequest, @Param('id') id: string, @Body() input: UpdateBrandDto) {
    return this.catalog.updateBrand(request, id, input);
  }

  @Delete('brands/:id')
  @RequirePermissions('catalog.write')
  archiveBrand(@Req() request: TenantRequest, @Param('id') id: string) {
    return this.catalog.archiveBrand(request, id);
  }

  @Get('products')
  @RequirePermissions('catalog.read')
  products(
    @Req() request: TenantRequest,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
    @Query('search') search?: string,
    @Query('categoryId') categoryId?: string,
    @Query('brandId') brandId?: string,
  ) {
    return this.catalog.listProducts(request, Number(page) || 1, Number(limit) || 25, search, categoryId, brandId);
  }

  @Post('products')
  @RequirePermissions('catalog.write')
  createProduct(@Req() request: TenantRequest, @Body() input: ProductDto) {
    return this.catalog.createProduct(request, input);
  }

  @Post('products/import-core/:id')
  @RequirePermissions('catalog.write')
  importProduct(@Req() request: TenantRequest, @Param('id') id: string, @Body() overrides: Partial<ProductDto>) {
    return this.catalog.importCoreProduct(request, id, overrides);
  }

  @Patch('products/:id')
  @RequirePermissions('catalog.write')
  updateProduct(@Req() request: TenantRequest, @Param('id') id: string, @Body() input: UpdateProductDto) {
    return this.catalog.updateProduct(request, id, input);
  }

  @Delete('products/:id')
  @RequirePermissions('catalog.write')
  archiveProduct(@Req() request: TenantRequest, @Param('id') id: string) {
    return this.catalog.archiveProduct(request, id);
  }
}
