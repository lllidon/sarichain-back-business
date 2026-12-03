import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsIn, IsOptional, IsString, Length, Matches } from 'class-validator';

const dimensions = ['count', 'mass', 'volume', 'length', 'area', 'time', 'package', 'other'] as const;

export class UnitDto {
  @ApiProperty({ example: 'crate' })
  @IsString()
  @Length(1, 30)
  @Matches(/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,29}$/)
  code!: string;

  @ApiProperty({ example: 'سبد' })
  @IsString()
  @Length(1, 60)
  name!: string;

  @ApiProperty({ enum: dimensions })
  @IsIn(dimensions)
  dimension!: typeof dimensions[number];

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @Length(1, 12)
  symbol?: string;
}
