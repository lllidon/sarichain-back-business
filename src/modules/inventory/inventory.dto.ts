import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsMongoId, IsNumber, IsOptional, IsString, Length, Matches, Max, Min } from 'class-validator';

export class WarehouseDto {
  @ApiProperty({ example: 'BRANCH-01' })
  @IsString()
  @Length(2, 24)
  code!: string;

  @ApiProperty({ example: 'انبار مرکزی' })
  @IsString()
  @Length(2, 120)
  name!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @Length(1, 1000)
  address?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @Length(1, 1000)
  description?: string;

  @ApiPropertyOptional({ maxLength: 100 })
  @IsOptional()
  @IsString()
  @Length(1, 100)
  province?: string;

  @ApiPropertyOptional({ maxLength: 10 })
  @IsOptional()
  @IsString()
  @Length(1, 10)
  @Matches(/^\\d{1,10}$/)
  provinceCode?: string;

  @ApiPropertyOptional({ maxLength: 100 })
  @IsOptional()
  @IsString()
  @Length(1, 100)
  city?: string;

  @ApiPropertyOptional({ maxLength: 10 })
  @IsOptional()
  @IsString()
  @Length(1, 10)
  @Matches(/^\\d{1,10}$/)
  cityCode?: string;

  @ApiPropertyOptional({ minimum: -90, maximum: 90, description: 'Latitude in decimal degrees.' })
  @IsOptional()
  @IsNumber()
  @Min(-90)
  @Max(90)
  latitude?: number | null;

  @ApiPropertyOptional({ minimum: -180, maximum: 180, description: 'Longitude in decimal degrees.' })
  @IsOptional()
  @IsNumber()
  @Min(-180)
  @Max(180)
  longitude?: number | null;
}

export class InventoryReceiptDto {
  @ApiProperty()
  @IsMongoId()
  productId!: string;

  @ApiProperty()
  @IsMongoId()
  warehouseId!: string;

  @ApiProperty({ minimum: 0.000001 })
  @IsNumber({ maxDecimalPlaces: 6 })
  @Min(0.000001)
  @Max(1_000_000_000)
  quantity!: number;

  @ApiProperty({ example: 'piece' })
  @IsString()
  @Length(1, 30)
  unitCode!: string;

  @ApiProperty({ minimum: 0, description: 'Purchase cost per selected unit, in the tenant currency unit.' })
  @IsNumber({ maxDecimalPlaces: 0 })
  @Min(0)
  @Max(Number.MAX_SAFE_INTEGER)
  unitCostMinor!: number;

  @ApiProperty()
  @IsString()
  @Length(8, 180)
  idempotencyKey!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @Length(1, 500)
  reason?: string;
}

export class InventoryAdjustmentDto {
  @ApiProperty()
  @IsMongoId()
  productId!: string;

  @ApiProperty()
  @IsMongoId()
  warehouseId!: string;

  @ApiProperty({ description: 'Signed quantity in the selected unit.' })
  @IsNumber({ maxDecimalPlaces: 6 })
  @Min(-1_000_000_000)
  @Max(1_000_000_000)
  quantityDelta!: number;

  @ApiProperty()
  @IsString()
  @Length(1, 30)
  unitCode!: string;

  @ApiProperty()
  @IsString()
  @Length(3, 500)
  reason!: string;

  @ApiProperty()
  @IsString()
  @Length(8, 180)
  idempotencyKey!: string;
}

export class InventoryTransferDto {
  @ApiProperty()
  @IsMongoId()
  productId!: string;

  @ApiProperty()
  @IsMongoId()
  fromWarehouseId!: string;

  @ApiProperty()
  @IsMongoId()
  toWarehouseId!: string;

  @ApiProperty({ minimum: 0.000001 })
  @IsNumber({ maxDecimalPlaces: 6 })
  @Min(0.000001)
  @Max(1_000_000_000)
  quantity!: number;

  @ApiProperty()
  @IsString()
  @Length(1, 30)
  unitCode!: string;

  @ApiProperty()
  @IsString()
  @Length(8, 180)
  idempotencyKey!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @Length(1, 500)
  reason?: string;
}
