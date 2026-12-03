# Business tenant provisioning and configurable roles

## Tenant provisioning

Core sends a signed server-to-server request to POST /internal/tenants/provision. The endpoint is protected by CORE_PROVISIONING_TOKEN and accepts only matching tenant/business IDs and database names in the form dehaat_CODE. The Business API resolves the cluster through its configured tenant cluster provider; it never accepts a MongoDB URI from the request.

Tenant bootstrap is idempotent and creates the standard units, default warehouse, chart of accounts, product attributes, business settings, and system roles. It uses standard MongoDB collection/index operations and supports standalone MongoDB.

## Login

- Staff login: POST /auth/login with businessCode, username, and password.
- Owner login: POST /auth/core-session with the owner's Core credentials and optional businessCode. The code is required when the Core account owns multiple businesses.
- Legacy businessId login remains accepted for existing installations.
- Business lookup accepts a three-letter code, legacy ObjectId, or exact legacy business name.

The code is a public tenant selector only. Authentication still requires the employee's username/password or the owner's Core credentials. Tenant database names and cluster URIs are never trusted from browser input.

## Role model

The tenant database stores roles in business_roles and users in business_users. A user's role field contains a role code. System roles (owner, management, sales, inventory, finance, procurement, cashier) are seeded idempotently; custom roles receive generated immutable codes.

The permission catalogue is centralized in auth/access.ts. API controllers enforce permissions with TenantAccessGuard and BusinessPermissionsGuard. The UI menu is filtered by the same permission list, but it is not the security boundary.

## Role endpoints

- GET /roles returns role definitions and the permission catalogue.
- POST /roles creates a custom role.
- PATCH /roles/:code updates a custom role.
- DELETE /roles/:code removes an unused custom role.

System roles cannot be edited or deleted. Owner cannot be assigned through the employee user API. A user cannot grant permissions beyond their own permissions. Role changes increment a user's token version; permission changes are read from the database on each authenticated request.

## Environment

Set CORE_PROVISIONING_TOKEN to the same random secret as Core's BUSINESS_PROVISIONING_TOKEN. Keep both server-side and use at least 32 random bytes. Set TENANT_DEFAULT_CLUSTER_ID to the same cluster ID configured by Core's BUSINESS_TENANT_CLUSTER_ID.
