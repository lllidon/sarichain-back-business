import { ApiProperty, ApiPropertyOptional, PartialType } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { Allow, ArrayMaxSize, IsArray, IsBoolean, IsDefined, IsIn, IsInt, IsMongoId, IsOptional, IsString, Length, Matches, Max, Min, ValidateIf, ValidateNested } from 'class-validator';

export class CategoryDto {
  @ApiProperty()
  @IsString()
  @Length(2, 160)
  name!: string;

  @ApiProperty()
  @IsString()
  @Length(2, 160)
  @Matches(/^[\p{L}\p{M}\p{N}]+(?:-[\p{L}\p{M}\p{N}]+)*$/u)
  slug!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsMongoId()
  parentId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @Length(1, 2048)
  imageUrl?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @Length(1, 2048)
  thumbnailUrl?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @Length(1, 3000)
  description?: string;
}

export class BrandDto {
  @ApiProperty()
  @IsString()
  @Length(2, 160)
  name!: string;

  @ApiProperty()
  @IsString()
  @Length(2, 160)
  @Matches(/^[\p{L}\p{M}\p{N}]+(?:-[\p{L}\p{M}\p{N}]+)*$/u)
  slug!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @Length(1, 2048)
  imageUrl?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @Length(1, 2048)
  thumbnailUrl?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @Length(1, 3000)
  description?: string;
}

export class ProductPriceDto {
  @ApiProperty({ enum: ['retail', 'wholesale', 'contract'] })
  @IsIn(['retail', 'wholesale', 'contract'])
  tierCode!: 'retail' | 'wholesale' | 'contract';

  @ApiProperty({ minimum: 0, description: 'Integer amount in the tenant currency unit, per base unit.' })
  @IsInt()
  @Min(0)
  @Max(Number.MAX_SAFE_INTEGER)
  amountMinor!: number;
}

export class ProductAttributeValueDto {
  @ApiProperty()
  @IsString()
  @Length(1, 80)
  code!: string;

  @ApiProperty()
  @IsDefined()
  @Allow()
  value!: unknown;
}

export class ProductAttributeDefinitionDto {
  @ApiProperty()
  @IsString()
  @Length(2, 100)
  name!: string;

  @ApiProperty({ enum: ['text', 'number', 'select', 'boolean'] })
  @IsIn(['text', 'number', 'select', 'boolean'])
  type!: 'text' | 'number' | 'select' | 'boolean';

  @ApiPropertyOptional({ type: [String], maxItems: 50 })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(50)
  @IsString({ each: true })
  options?: string[];

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @Length(1, 30)
  unit?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  isRequired?: boolean;

  @ApiPropertyOptional()
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(10000)
  sort?: number;
}

export class UpdateProductAttributeDefinitionDto extends PartialType(ProductAttributeDefinitionDto) {}

export class ProductDto {
  @ApiProperty()
  @IsString()
  @Length(2, 180)
  name!: string;

  @ApiProperty()
  @IsMongoId()
  categoryId!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsMongoId()
  brandId?: string;

  @ApiPropertyOptional({ default: 'kg', description: 'Optional; defaults to kilogram (kg).' })
  @ValidateIf((_object, value) => value !== undefined && value !== null && String(value).trim() !== '')
  @IsString()
  @Length(1, 30)
  baseUnitCode?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @Length(1, 30)
  secondaryUnitCode?: string;

  @ApiPropertyOptional({ minimum: 1 })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(Number.MAX_SAFE_INTEGER)
  secondaryToBaseNumerator?: number;

  @ApiPropertyOptional({ minimum: 1 })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(Number.MAX_SAFE_INTEGER)
  secondaryToBaseDenominator?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @Length(1, 64)
  barcode?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @Length(1, 5000)
  description?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @Length(1, 2048)
  imageUrl?: string;

  @ApiPropertyOptional({ type: [String] })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(20)
  gallery?: string[];

  @ApiPropertyOptional({ minimum: 0 })
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(Number.MAX_SAFE_INTEGER)
  purchasePriceMinor?: number;

  @ApiPropertyOptional({ type: [ProductPriceDto], maxItems: 3 })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(3)
  @ValidateNested({ each: true })
  @Type(() => ProductPriceDto)
  prices?: ProductPriceDto[];

  @ApiPropertyOptional({ type: [ProductAttributeValueDto], maxItems: 50 })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(50)
  @ValidateNested({ each: true })
  @Type(() => ProductAttributeValueDto)
  attributes?: ProductAttributeValueDto[];
}

export class UpdateCategoryDto extends PartialType(CategoryDto) {}
export class UpdateBrandDto extends PartialType(BrandDto) {}
export class UpdateProductDto extends PartialType(ProductDto) {}
