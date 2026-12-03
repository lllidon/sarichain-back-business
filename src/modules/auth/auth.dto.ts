import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsArray, IsEmail, IsIn, IsMongoId, IsOptional, IsString, Length, Matches, MaxLength } from 'class-validator';
import { businessRoles, BusinessRole } from './access';

export class BusinessLookupDto {
  @ApiProperty({ description: 'شناسه ۲۴ کاراکتری یا نام دقیق کسب‌وکار' })
  @Transform(({ value }) => typeof value === 'string' ? value.trim() : value)
  @IsString()
  @Length(2, 160)
  identifier!: string;
}

export class CoreAccountLoginDto {
  @ApiProperty({ example: '09123456789', description: 'شماره موبایل حساب دهات' })
  @Transform(({ value }) => typeof value === 'string' ? value.trim() : value)
  @IsString()
  @Length(10, 14)
  username!: string;

  @ApiProperty({ format: 'password', minLength: 1, maxLength: 128 })
  @IsString()
  @Length(1, 128)
  password!: string;
}
export class BusinessLoginDto {
  @ApiProperty({ example: '64f000000000000000000001' })
  @IsMongoId()
  businessId!: string;

  @ApiProperty({ example: 'sales.user' })
  @IsString()
  @Length(3, 32)
  username!: string;

  @ApiProperty({ format: 'password', minLength: 8, maxLength: 128 })
  @IsString()
  @Length(8, 128)
  password!: string;
}

export class RefreshSessionDto {
  @ApiProperty({ description: 'Opaque rotating refresh token returned by login.' })
  @IsString()
  @Length(60, 180)
  refreshToken!: string;
}

export class ChangeBusinessPasswordDto {
  @ApiProperty({ format: 'password' })
  @IsString()
  @Length(8, 128)
  currentPassword!: string;

  @ApiProperty({ format: 'password', minLength: 12 })
  @IsString()
  @Length(12, 128)
  newPassword!: string;
}

export class CreateBusinessUserDto {
  @ApiProperty()
  @IsString()
  @Length(3, 32)
  @Matches(/^[a-zA-Z0-9][a-zA-Z0-9._-]{2,31}$/)
  username!: string;

  @ApiProperty()
  @IsString()
  @Length(2, 160)
  name!: string;

  @ApiProperty({ format: 'password', minLength: 12 })
  @IsString()
  @Length(12, 128)
  password!: string;

  @ApiProperty({ enum: businessRoles.filter(role => role !== 'owner') })
  @IsIn(businessRoles.filter(role => role !== 'owner'))
  role!: Exclude<BusinessRole, 'owner'>;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(24)
  phone?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsEmail()
  email?: string;

  @ApiPropertyOptional({ type: [String] })
  @IsOptional()
  @IsArray()
  @IsMongoId({ each: true })
  branchIds?: string[];

  @ApiPropertyOptional({ type: [String] })
  @IsOptional()
  @IsArray()
  @IsMongoId({ each: true })
  warehouseIds?: string[];
}

export class UpdateBusinessUserDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @Length(2, 160)
  name?: string;

  @ApiPropertyOptional({ enum: businessRoles.filter(role => role !== 'owner') })
  @IsOptional()
  @IsIn(businessRoles.filter(role => role !== 'owner'))
  role?: Exclude<BusinessRole, 'owner'>;

  @ApiPropertyOptional()
  @IsOptional()
  isActive?: boolean;

  @ApiPropertyOptional({ type: [String] })
  @IsOptional()
  @IsArray()
  @IsMongoId({ each: true })
  branchIds?: string[];

  @ApiPropertyOptional({ type: [String] })
  @IsOptional()
  @IsArray()
  @IsMongoId({ each: true })
  warehouseIds?: string[];
}
