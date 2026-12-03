import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { ArrayMaxSize, ArrayUnique, IsArray, IsBoolean, IsEmail, IsMongoId, IsOptional, IsString, Length, Matches, MaxLength } from 'class-validator';

export class BusinessLookupDto {
  @ApiProperty({ description: 'کد سه‌حرفی، شناسه ۲۴ کاراکتری یا نام دقیق کسب‌وکار' })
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

  @ApiPropertyOptional({ example: 'DKM', description: 'در صورت داشتن چند کسب‌وکار، کد کسب‌وکار موردنظر' })
  @IsOptional()
  @IsString()
  @Matches(/^[A-Za-z]{3}$/)
  businessCode?: string;
}

export class BusinessLoginDto {
  @ApiPropertyOptional({ example: '64f000000000000000000001', deprecated: true })
  @IsOptional()
  @IsMongoId()
  businessId?: string;

  @ApiPropertyOptional({ example: 'DKM' })
  @IsOptional()
  @IsString()
  @Matches(/^[A-Za-z]{3}$/)
  businessCode?: string;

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

  @ApiProperty({ description: 'کد نقش فعال در همین کسب‌وکار؛ نقش‌های سیستمی و سفارشی' })
  @IsString()
  @Length(2, 40)
  @Matches(/^[a-z0-9][a-z0-9_-]{1,39}$/i)
  role!: string;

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

  @ApiPropertyOptional({ description: 'کد نقش فعال در همین کسب‌وکار' })
  @IsOptional()
  @IsString()
  @Length(2, 40)
  @Matches(/^[a-z0-9][a-z0-9_-]{1,39}$/i)
  role?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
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

export class CreateBusinessRoleDto {
  @ApiProperty() @IsString() @Length(2, 80) name!: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(300) description?: string;
  @ApiProperty({ type: [String] }) @IsArray() @ArrayMaxSize(80) @ArrayUnique() @IsString({ each: true }) @MaxLength(80, { each: true }) permissions!: string[];
}

export class UpdateBusinessRoleDto {
  @ApiPropertyOptional() @IsOptional() @IsString() @Length(2, 80) name?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(300) description?: string;
  @ApiPropertyOptional({ type: [String] }) @IsOptional() @IsArray() @ArrayMaxSize(80) @ArrayUnique() @IsString({ each: true }) @MaxLength(80, { each: true }) permissions?: string[];
  @ApiPropertyOptional() @IsOptional() @IsBoolean() isActive?: boolean;
}
