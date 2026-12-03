import { Type } from 'class-transformer';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { ArrayMinSize, IsArray, IsInt, IsMongoId, IsNumber, IsOptional, IsString, Length, Max, Min, ValidateNested } from 'class-validator';

export class PurchaseInvoiceItemDto {
  @ApiProperty()
  @IsMongoId()
  productId!: string;

  @ApiProperty({ minimum: 0.000001, maximum: 1_000_000_000 })
  @IsNumber({ maxDecimalPlaces: 6 })
  @Min(0.000001)
  @Max(1_000_000_000)
  quantity!: number;

  @ApiProperty({ example: 'piece' })
  @IsString()
  @Length(1, 30)
  unitCode!: string;

  @ApiPropertyOptional({ minimum: 1, description: 'Optional purchase cost per selected unit, in tenant currency.' })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(Number.MAX_SAFE_INTEGER)
  unitCostMinor?: number;
}

export class CreatePurchaseInvoiceDto {
  @ApiProperty({ example: 'تأمین‌کننده نمونه' })
  @IsString()
  @Length(2, 160)
  supplierName!: string;

  @ApiPropertyOptional({ example: 'SUP-1405-001' })
  @IsOptional()
  @IsString()
  @Length(1, 80)
  supplierInvoiceNumber?: string;

  @ApiProperty()
  @IsMongoId()
  warehouseId!: string;

  @ApiProperty({ type: [PurchaseInvoiceItemDto], minItems: 1 })
  @IsArray()
  @ArrayMinSize(1)
  @ValidateNested({ each: true })
  @Type(() => PurchaseInvoiceItemDto)
  items!: PurchaseInvoiceItemDto[];

  @ApiProperty()
  @IsString()
  @Length(8, 180)
  idempotencyKey!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @Length(1, 2000)
  notes?: string;
}
