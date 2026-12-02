import { Body, Controller, Get, Headers, Post, Req, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { ThrottlerGuard } from '@nestjs/throttler';
import { TenantRequest } from '../../common/tenant-request';
import { AuthService } from './auth.service';
import { BusinessLoginDto, ChangeBusinessPasswordDto, RefreshSessionDto } from './auth.dto';
import { TenantAccessGuard } from './tenant-access.guard';

@ApiTags('auth')
@Controller('auth')
export class AuthController {
  constructor(private readonly auth: AuthService) {}

  @Post('login')
  @UseGuards(ThrottlerGuard)
  @ApiOperation({ summary: 'ورود کاربر داخلی کسب‌وکار' })
  login(@Body() input: BusinessLoginDto, @Headers('user-agent') userAgent?: string) {
    return this.auth.login(input, userAgent);
  }

  @Post('core-session')
  @UseGuards(ThrottlerGuard)
  @ApiOperation({ summary: 'ورود مدیر کسب‌وکار با حساب تأییدشده دهات' })
  coreSession(
    @Headers('authorization') authorization?: string,
    @Headers('user-agent') userAgent?: string,
  ) {
    return this.auth.coreSession(authorization, userAgent);
  }

  @Post('refresh')
  @UseGuards(ThrottlerGuard)
  refresh(@Body() input: RefreshSessionDto, @Headers('user-agent') userAgent?: string) {
    return this.auth.refresh(input.refreshToken, userAgent);
  }

  @Get('me')
  @ApiBearerAuth()
  @UseGuards(TenantAccessGuard)
  me(@Req() request: TenantRequest) {
    return this.auth.me(request.actor);
  }

  @Post('logout')
  @ApiBearerAuth()
  @UseGuards(TenantAccessGuard)
  logout(@Req() request: TenantRequest) {
    return this.auth.logout(request);
  }

  @Post('change-password')
  @ApiBearerAuth()
  @UseGuards(TenantAccessGuard)
  changePassword(@Req() request: TenantRequest, @Body() input: ChangeBusinessPasswordDto) {
    return this.auth.changePassword(request, input);
  }
}
