import { CanActivate, ExecutionContext, ForbiddenException, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { TenantRequest } from '../../common/tenant-request';
import { businessPermissionKey } from './access';

@Injectable()
export class BusinessPermissionsGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const required = this.reflector.getAllAndOverride<string[]>(businessPermissionKey, [
      context.getHandler(),
      context.getClass(),
    ]) ?? [];
    if (!required.length) return true;

    const request = context.switchToHttp().getRequest<TenantRequest>();
    const granted = request.actor?.permissions ?? [];
    if (granted.includes('*') || required.every(permission => granted.includes(permission))) return true;
    throw new ForbiddenException('برای انجام این عملیات مجوز کافی ندارید.');
  }
}
