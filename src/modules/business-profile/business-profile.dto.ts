import { ApiProperty } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsString, Length, Matches } from 'class-validator';

export class UpdateBusinessProfileDto {
  @ApiProperty({ minLength: 2, maxLength: 6, example: 'DEK', description: '۲ تا ۶ حرف یا رقم لاتین بزرگ' })
  @Transform(({ value }) => String(value ?? '').trim().toUpperCase())
  @IsString()
  @Length(2, 6)
  @Matches(/^[A-Z0-9]{2,6}$/)
  storeCode!: string;
}
