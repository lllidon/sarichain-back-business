import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsIn, IsInt, IsMongoId, IsNumber, IsOptional, IsString, Length, Max, Min } from 'class-validator';

export class CreateCartDto {
  @ApiProperty()
  @IsMongoId()
  customerId!: string;

  @ApiProperty()
  @IsMongoId()
  warehouseId!: string;

  @ApiPropertyOptional({ minimum: 0, maximum: 2000, default: 0, description: 'Tax percentage in basis points; 100 bps = 1%.' })
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(2000)
  taxRateBps?: number;
}

export class CartItemDto {
  @ApiProperty()
  @IsMongoId()
  productId!: string;

  @ApiProperty({ minimum: 0.000001 })
  @IsNumber({ maxDecimalPlaces: 6 })
  @Min(0.000001)
  @Max(1_000_000_000)
  quantity!: number;

  @ApiProperty({ example: 'piece' })
  @IsString()
  @Length(1, 30)
  unitCode!: string;

  @ApiPropertyOptional({ enum: ['retail', 'wholesale', 'contract'], default: 'retail' })
  @IsOptional()
  @IsIn(['retail', 'wholesale', 'contract'])
  priceTierCode?: 'retail' | 'wholesale' | 'contract';

  @ApiPropertyOptional({ minimum: 0 })
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(Number.MAX_SAFE_INTEGER)
  discountMinor?: number;
}

export class UpdateCartItemDto {
  @ApiPropertyOptional({ minimum: 0.000001 })
  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 6 })
  @Min(0.000001)
  @Max(1_000_000_000)
  quantity?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @Length(1, 30)
  unitCode?: string;

  @ApiPropertyOptional({ enum: ['retail', 'wholesale', 'contract'] })
  @IsOptional()
  @IsIn(['retail', 'wholesale', 'contract'])
  priceTierCode?: 'retail' | 'wholesale' | 'contract';

  @ApiPropertyOptional({ minimum: 0 })
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(Number.MAX_SAFE_INTEGER)
  discountMinor?: number;
}

export class InvoicePaymentDto {
  @ApiProperty({ minimum: 1 })
  @IsInt()
  @Min(1)
  @Max(Number.MAX_SAFE_INTEGER)
  amountMinor!: number;

  @ApiProperty({ enum: ['cash', 'bank_transfer', 'card', 'cheque', 'other'] })
  @IsIn(['cash', 'bank_transfer', 'card', 'cheque', 'other'])
  method!: 'cash' | 'bank_transfer' | 'card' | 'cheque' | 'other';

  @ApiProperty()
  @IsString()
  @Length(8, 180)
  idempotencyKey!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @Length(1, 120)
  reference?: string;
}
