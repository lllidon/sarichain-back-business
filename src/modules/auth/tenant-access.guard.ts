import {
  CanActivate,
  ExecutionContext,
  Injectable,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { isObjectIdOrHexString } from 'mongoose';
import { tenantModel } from '../../common/tenant-model';
import { TenantRequest } from '../../common/tenant-request';
import { CoreIntegrationService } from '../core-integration/core-integration.service';
import { TenantConnectionManager } from '../tenancy/services/tenant-connection.manager';
import { BusinessRoleSchema, BusinessSessionSchema, BusinessUserSchema } from './business-auth.schemas';
import { businessRoles, permissionsForRole } from './access';

interface BusinessTokenClaims {
  sub?: unknown;
  businessId?: unknown;
  sid?: unknown;
  ver?: unknown;
}

@Injectable()
export class TenantAccessGuard implements CanActivate {
  constructor(
    private readonly jwt: JwtService,
    private readonly config: ConfigService,
    private readonly core: CoreIntegrationService,
    private readonly connections: TenantConnectionManager,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<TenantRequest>();
    const token = /^Bearer ([^\s]+)$/i.exec(request.headers.authorization ?? '')?.[1];
    const secret = this.config.get<string>('BUSINESS_JWT_SECRET');
    if (!secret) throw new ServiceUnavailableException('کلید احراز هویت پنل کسب‌وکار تنظیم نشده است.');
    if (!token) throw new UnauthorizedException('توکن دسترسی ارسال نشده است.');

    let claims: BusinessTokenClaims;
    try {
      claims = await this.jwt.verifyAsync<BusinessTokenClaims>(token, { secret, algorithms: ['HS256'] });
    } catch {
      throw new UnauthorizedException('توکن دسترسی معتبر نیست یا منقضی شده است.');
    }

    if (
      typeof claims.sub !== 'string' || !isObjectIdOrHexString(claims.sub) ||
      typeof claims.businessId !== 'string' || !isObjectIdOrHexString(claims.businessId) ||
      typeof claims.sid !== 'string' || !isObjectIdOrHexString(claims.sid) ||
      typeof claims.ver !== 'number'
    ) {
      throw new UnauthorizedException('ساختار توکن دسترسی معتبر نیست.');
    }

    const tenant = await this.core.resolveTenant({ businessId: claims.businessId });
    const connection = await this.connections.getTenantConnection(tenant);
    const users = tenantModel<any>(connection, 'BusinessUser', BusinessUserSchema, 'business_users');
    const sessions = tenantModel<any>(connection, 'BusinessSession', BusinessSessionSchema, 'business_sessions');

    const [user, session] = await Promise.all([
      users.findOne({ _id: claims.sub, isActive: true }).lean().exec(),
      sessions.findOne({
        _id: claims.sid,
        userId: claims.sub,
        revokedAt: null,
        expiresAt: { $gt: new Date() },
      }).lean().exec(),
    ]);

    if (!user || !session || Number(user.tokenVersion ?? 0) !== claims.ver) {
      throw new UnauthorizedException('نشست کاربری معتبر نیست یا لغو شده است.');
    }

    const roles = tenantModel<any>(connection, 'BusinessRole', BusinessRoleSchema, 'business_roles');
    const role = String(user.role ?? '');
    const roleDefinition = await roles.findOne({ code: role, isActive: true }).lean().exec();
    const permissions = roleDefinition
      ? (roleDefinition.permissions ?? [])
      : businessRoles.includes(role as any) ? permissionsForRole(role) : [];

    request.tenant = tenant;
    request.tenantConnection = connection;
    request.actor = {
      id: String(user._id),
      name: String(user.name ?? ''),
      username: String(user.username ?? ''),
      role,
      roleName: roleDefinition?.name ?? role,
      permissions: [...permissions],
      sessionId: String(session._id),
    };
    return true;
  }
}
