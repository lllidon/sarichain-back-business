import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsEmail, IsInt, IsMongoId, IsOptional, IsString, Length, Matches, Max, Min, ValidateNested } from 'class-validator';

export class ProvisionTenantBusinessDto {
  @ApiProperty() @IsMongoId() coreMemberId!: string;
  @ApiProperty() @IsString() @Length(2, 180) name!: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @Length(8, 24) phone?: string;
  @ApiPropertyOptional() @IsOptional() @IsEmail() email?: string;
}

export class ProvisionTenantDto {
  @ApiProperty() @IsMongoId() tenantId!: string;
  @ApiProperty() @IsMongoId() businessId!: string;
  @ApiProperty({ example: 'DKM' }) @IsString() @Matches(/^[A-Z]{3}$/) businessCode!: string;
  @ApiProperty() @IsString() @Length(1, 80) clusterId!: string;
  @ApiProperty({ example: 'dehaat_DKM' }) @IsString() @Matches(/^dehaat_[A-Z]{3}$/) databaseName!: string;
  @ApiPropertyOptional() @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(1000) schemaVersion?: number;
  @ApiProperty({ type: ProvisionTenantBusinessDto }) @ValidateNested() @Type(() => ProvisionTenantBusinessDto) business!: ProvisionTenantBusinessDto;
}
