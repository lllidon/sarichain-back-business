# Sarichain Business Backend — Architecture

## 1. Service boundaries

Sarichain Core remains the source of truth for identity, approved business membership, tenant routing and the public marketplace catalog. Business Backend owns tenant-local operational records: customers, local categories/products/brands, prices, units, warehouses, stock movements, carts, invoices, payments and business users.

Business Backend never connects directly to the Core MongoDB database. It calls authenticated internal Core APIs.

## 2. Core integration contract

The current Core repository exposes:
- `POST /api/internal/business-tenants/resolve`: validates a Core marketplace access token when supplied, checks the approved seller/business state, and returns a trusted tenant descriptor.
- `GET /api/internal/business-catalog/:collection` and `GET /api/internal/business-catalog/:collection/:id`: read active Core products, categories and brands.

Both endpoints require `x-internal-service-token`. Configure the same strong secret as `CORE_SERVICE_TOKEN` in Business Backend and `BUSINESS_INTERNAL_TOKEN` in Core. Do not expose this token to a browser or mobile client.

The Core token is exchanged at `POST /api/auth/core-session`. The Business API then issues its own short-lived access JWT and rotating opaque refresh token. Internal staff sign in through `POST /api/auth/login`. Refresh-token secrets are stored only as hashes; sessions can be revoked, and password changes increment tokenVersion and revoke sessions.

## 3. Tenant isolation

The Core Tenant Registry returns tenantId, businessId, clusterId and databaseName. The client cannot choose any of these values. The Business API validates the descriptor and resolves a Mongoose connection through TenantConnectionManager. Tenant data is accessed only through the connection attached to the authenticated request.

Initial hosting uses a separate database per business on one configured MongoDB cluster. Credentials are abstracted behind TenantClusterCredentialsProvider so a secret-manager-backed multi-cluster implementation can replace it later.

## 4. Roles and permissions

Built-in roles:
- owner
- management
- sales
- inventory
- finance
- procurement
- cashier

Controllers use explicit permission metadata and BusinessPermissionsGuard. The role-to-permission matrix is centralized in `src/modules/auth/access.ts`. Internal user creation cannot grant the owner role; the owner identity is provisioned only after Core validates the business owner.

## 5. Domain model

- Customers: person/company records, contact details, unique customer code/contact constraints and soft archive.
- Catalog: imported Core references or tenant-local categories, brands and products. Local category trees allow a root plus two child levels.
- Products: SKU/barcode, images, category/brand, base and secondary unit conversion, purchase cost and up to three price tiers.
- Units: standard units provisioned per tenant and custom units; conversion is represented as an integer numerator/denominator to avoid floating conversion factors.
- Inventory: warehouse balances plus an append-only movement ledger. Receipts, adjustments and transfers are idempotent. A recoverable pending/applied protocol and balance lock are used because initial deployments may use standalone MongoDB.
- Sales: open carts with item-level price/tax snapshots; conversion creates a draft invoice with customer/item snapshots. Issuance posts stock movements and balanced accounting journals. Payments are applied with idempotency keys and journaled.
- Accounting: double-entry journal entries, chart of accounts, trial balance and customer receivable balances. System accounts are seeded on tenant bootstrap.

Money values are stored as safe integer minor units with an explicit currency code. Quantity conversion is kept separate from monetary rounding.

## 6. MongoDB consistency model

The initial deployment must not require replica-set transactions. Single-document atomic updates, optimistic concurrency, unique idempotency indexes, pending/applied state transitions and reconciliation are used for workflows that span documents.

This does not provide the same guarantees as a multi-document ACID transaction. If a workflow requires stronger atomicity in a later phase, its deployment requirement must be explicit and must not silently make basic service startup depend on a replica set.

## 7. Module activation

Active HTTP modules are registered in `src/app.module.ts`: auth, customers, catalog, units, inventory/warehouses, sales, accounting and business users. Health remains independent of tenant MongoDB.

Branches, suppliers, procurement, reports, audit, integrations, settings and the standalone business-profile module are reserved boundaries; they are not yet complete operational workflows and must not be presented as finished features.

## 8. Reference implementation

The private `lllidon/sample` repository was reviewed for its legacy customer, product, category, brand, warehouse, unit, cart, invoice and stock workflows. Those domain cases informed the current design, but its Express route handlers and loosely typed Mongoose models were not copied. The current service uses NestJS modules, DTO validation, tenant-scoped models, explicit permissions and domain services.

## 9. Remaining production-readiness work

Before production use:
1. Add automated unit and MongoDB integration tests for tenant isolation, refresh rotation, cart conversion races, invoice issue/retry, payment retries, stock movement recovery and balanced journals.
2. Add a reconciliation/reporting path for pending inventory movements and invoices whose stock/journal posting was interrupted.
3. Add financial periods, configurable chart-of-accounts hierarchy, manual journal workflow, reversals, tax settings and full financial statements.
4. Add supplier/procurement workflows and branch-level scoping.
5. Add audit event persistence, backup/restore drills, rate-limit policy, monitoring and operational runbooks.
