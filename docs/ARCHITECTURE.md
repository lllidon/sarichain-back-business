# Sarichain Business Backend — Architecture

## 1. Purpose and service boundaries

This repository is the private operational API for businesses using Sarichain. It is a separate deployable NestJS application, not a second implementation of the marketplace Core.

### Sarichain Core owns
- User identity, login and access-token issuance.
- Business registration and the canonical business directory.
- Membership of users in businesses and platform-level permissions.
- Tenant Registry and the trusted mapping from business/tenant IDs to storage.
- Shared product taxonomy, public marketplace offers and marketplace orders.
- Platform-wide reference data and subscription entitlements.

### Business Backend owns
- Private business workspace and operational preferences.
- Branches, warehouses and business-local locations.
- Private customers and suppliers.
- Local SKUs, packaging, units and mapping to Core catalog identifiers.
- Stock balances, stock movements and reservations.
- Procurement, sales and fulfillment workflows internal to the business.
- Business-local financial documents, receivables and payables.
- Operational audit trail and business reports.

Do not copy Core users or membership records into tenant databases as a second source of truth. Store stable Core IDs as references where needed.

## 2. Integration with the current Core authentication

The current Core implementation issues HS256 access tokens with a sub claim and resolves the user and role against its own database in the Core guard.

Therefore this service must not assume that a decoded token alone proves current user status or business membership. The first integration milestone must define a trusted Core-to-Business authorization contract that:
- validates the presented Core access token;
- confirms the user is still active;
- confirms membership and permissions for the requested business;
- returns a trusted actor/business access context and tenant routing descriptor.

The Business API must not connect directly to the Core MongoDB database. The internal API contract and service credential belong in the core-integration module. Until that contract is implemented, protected business endpoints must not be exposed.

## 3. Tenant isolation and database routing

The initial deployment design is one Business API deployment with a separate MongoDB database per business tenant, hosted on one configured MongoDB cluster. This is a deployment choice behind an abstraction, not a domain-module dependency.

Browser / Business UI
    |
    | Core access token + selected business context
    v
Sarichain Business API
    |
    v
Core Integration (trusted authorization + Tenant Registry)
    |
    v
Tenant Context (actor, business, permissions, tenant descriptor)
    |
    v
Tenant Connection Manager
    |
    +----------+----------+
    |          |          |
    v          v          v
 business_A business_B business_C
  database   database   database

Security requirements:
1. A client-supplied business ID is only a selection hint, never proof of access.
2. The browser must never choose a MongoDB URI, cluster ID or database name.
3. Tenant descriptors are accepted only from the trusted Core integration layer.
4. Every request to a tenant-scoped service must run with a validated Tenant Context.
5. Every repository/model must be obtained from the current tenant connection; do not use a global default Mongoose connection for tenant data.
6. Credentials are resolved server-side and must never be returned to clients or written to logs.

The initial TenantClusterCredentialsProvider supports one configured cluster. It can later be replaced with a secret-manager-backed multi-cluster provider without changing domain modules.

## 4. Request lifecycle (target contract)

1. The user signs in through Sarichain Core and receives a Core access token.
2. The Business API receives the token and selected business context.
3. Core Integration asks Core to validate the token and authorize the user for that business.
4. Core returns the actor, permissions and trusted tenant database descriptor.
5. A Tenant Context is established for the request.
6. Domain services request their Mongoose connection from TenantConnectionManager.
7. All reads and writes are scoped to that tenant context.

Authentication/authorization guards, Core client and tenant-resolution middleware are intentionally not stubbed with insecure local shortcuts. They are the next implementation milestone after the Core API contract is agreed.

## 5. MongoDB compatibility and consistency

The initial implementation must remain usable with MongoDB standalone; it must not require replica-set transactions merely to start or to use basic business features.

Multi-document transactions are not available on standalone MongoDB. Accordingly:
- Keep individual state changes atomic at the document level where possible.
- Use explicit state machines and idempotency keys for multi-step workflows.
- Use Outbox/Inbox for reliable integration events.
- Use compensating actions for cross-service workflows.
- Do not claim atomic consistency across Core and Business databases.

If a future workflow genuinely requires multi-document ACID guarantees, that feature must declare the replica-set/sharded-cluster requirement explicitly rather than silently making the whole service dependent on it.

## 6. Module boundaries

- business-profile: tenant-local operational profile and preferences; canonical registration remains in Core.
- branches: branch records and branch-level configuration.
- customers: private customer directory and contact details.
- suppliers: supplier directory, terms and contacts.
- catalog: local SKU and mapping to shared Core catalog identifiers.
- warehouses: warehouse and storage-location definitions.
- inventory: stock ledger, balances, adjustments and reservations.
- procurement: purchase orders, goods receipt and supplier documents.
- sales: quotes, sales orders, dispatch and delivery records.
- accounting: journals, receivables, payables and financial periods.
- settings: business-local operational policies.
- audit: security-relevant and business-operation audit trail.
- integrations: Outbox, Inbox and external adapters.
- reports: read models and business reporting.

Domain modules must not open MongoDB connections directly. They use the tenancy abstraction and repositories scoped to the current tenant.

## 7. Implementation phases

1. Agree and implement Core token validation, business membership authorization and Tenant Registry contracts.
2. Add authentication/authorization guards and request-scoped Tenant Context.
3. Add tenant-aware schema/repository factory and tenant provisioning/migration lifecycle.
4. Implement business profile, branches, customers, suppliers and catalog mapping.
5. Implement warehouses and inventory ledger.
6. Implement procurement, sales and fulfillment workflows.
7. Implement accounting with immutable ledger principles.
8. Implement Outbox/Inbox and marketplace integration.
9. Add backup/restore, tenant migration, metrics, rate limits and audit controls.
