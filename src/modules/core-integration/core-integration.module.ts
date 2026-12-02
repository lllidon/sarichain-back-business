import { Module } from '@nestjs/common';

/**
 * Trusted integration boundary for Sarichain Core.
 * The Core API client, token validation, business-membership authorization
 * and Tenant Registry resolver will be implemented here against an agreed
 * internal Core API contract. Never connect this service to the Core MongoDB.
 */
@Module({})
export class CoreIntegrationModule {}
