export interface ApiParameterSpec {
  name: string;
  in: "query" | "header";
  required: boolean;
  type: string;
  defaultValue?: string;
  description: string;
  enumValues?: string[];
}

export interface ApiErrorExample {
  status: number;
  label: string;
  when: string;
  body: Record<string, unknown>;
}

export interface ApiEndpointSpec {
  id: string;
  method: "GET";
  path: string;
  title: string;
  resource?: "summary" | "inventory" | "sales" | "customers";
  category: "REST API v1";
  summary: string;
  requiredScope: string;
  auth: string;
  rateLimit: string;
  parameters: ApiParameterSpec[];
  responseFields: { name: string; type: string; description: string }[];
  successExample: Record<string, unknown>;
  errors: ApiErrorExample[];
  implemented: true;
}

export interface WebhookEventDoc {
  event: string;
  description: string;
  dispatchStatus: "selectable_manual_test_only" | "active_test_ping";
  notes: string;
}

export const PEGIERP_API_BASE_URL = "https://pegierp.vercel.app";
export const PEGIERP_API_VERSION = "v1";

export const SHARED_V1_ERRORS: ApiErrorExample[] = [
  {
    status: 400,
    label: "Bad Request",
    when: "The `resource` query parameter is missing from the allowed list.",
    body: {
      error:
        "Invalid resource parameter. Use summary, inventory, sales, or customers.",
    },
  },
  {
    status: 401,
    label: "Unauthorized",
    when: "Missing Authorization header, malformed Bearer prefix/key, unknown key, revoked key, or expired key.",
    body: {
      error:
        "Missing or invalid Bearer API key (expected Authorization: Bearer pgk_live_...).",
    },
  },
  {
    status: 403,
    label: "Forbidden",
    when: "The API key lacks the required scope (`read:summary`, `read:inventory`, `read:sales`, `read:customers`, or `read:*`), or the tenant workspace is suspended.",
    body: {
      error: "API key is missing required scope read:inventory.",
    },
  },
  {
    status: 429,
    label: "Too Many Requests",
    when: "Exceeded 60 requests per 60 seconds in bucket `public-v1-api`. Includes `Retry-After` header.",
    body: {
      error: "Too many requests. Please wait a moment and try again.",
      retryAfterSeconds: 42,
    },
  },
  {
    status: 500,
    label: "Internal Server Error",
    when: "Unexpected error verifying the API key or reading the workspace snapshot from PostgreSQL.",
    body: {
      error: "Unable to verify API key or fetch workspace resource.",
    },
  },
  {
    status: 503,
    label: "Service Unavailable",
    when: "The server deployment does not currently have `SUPABASE_SERVICE_ROLE_KEY` configured for external API key lookups.",
    body: {
      error:
        "External API gateway requires server service-role configuration (SUPABASE_SERVICE_ROLE_KEY).",
    },
  },
];

export const V1_ENDPOINTS: ApiEndpointSpec[] = [
  {
    id: "get-summary",
    method: "GET",
    path: "/api/v1/workspace?resource=summary",
    resource: "summary",
    title: "Workspace Summary",
    category: "REST API v1",
    summary:
      "Returns high-level workspace KPI counts (products, customers, sales orders) and open invoice totals for the tenant tied to the API key.",
    requiredScope: "read:summary (or read:*)",
    auth: "Authorization: Bearer pgk_live_...",
    rateLimit: "60 requests / 60 seconds (IP-scoped sliding window)",
    parameters: [
      {
        name: "Authorization",
        in: "header",
        required: true,
        type: "string",
        description: "Bearer token using a workspace key starting with `pgk_live_`.",
      },
      {
        name: "resource",
        in: "query",
        required: false,
        type: "string",
        defaultValue: "summary",
        enumValues: ["summary"],
        description: "Resource snapshot selector. Defaults to `summary` when omitted.",
      },
    ],
    responseFields: [
      { name: "ok", type: "boolean", description: "Always `true` on HTTP 200." },
      { name: "tenant.slug", type: "string", description: "Unique workspace slug." },
      { name: "tenant.name", type: "string", description: "Workspace display name." },
      { name: "tenant.currency", type: "string", description: "Workspace ISO currency code (e.g. `INR`)." },
      { name: "tenant.planTier", type: "string", description: "Current plan tier (`trial`, `starter`, `professional`, `business`, `enterprise`)." },
      { name: "data.productsCount", type: "number", description: "Total rows in `products` for the tenant." },
      { name: "data.customersCount", type: "number", description: "Total rows in `customers` for the tenant." },
      { name: "data.salesOrdersCount", type: "number", description: "Total rows in `sales_orders` for the tenant." },
      { name: "data.openInvoicesTotal", type: "number", description: "Sum of `total_amount` for orders in `confirmed` or `invoiced` status." },
    ],
    successExample: {
      ok: true,
      tenant: {
        slug: "urban-threads",
        name: "Urban Threads Pvt Ltd",
        currency: "INR",
        planTier: "professional",
      },
      resource: "summary",
      data: {
        productsCount: 142,
        customersCount: 68,
        salesOrdersCount: 319,
        openInvoicesTotal: 284500.5,
      },
    },
    errors: SHARED_V1_ERRORS,
    implemented: true,
  },
  {
    id: "get-inventory",
    method: "GET",
    path: "/api/v1/workspace?resource=inventory",
    resource: "inventory",
    title: "List Inventory Products",
    category: "REST API v1",
    summary:
      "Returns up to 100 products sorted alphabetically by `name` with SKU, stock quantity, reorder level, selling price, and unit.",
    requiredScope: "read:inventory (or read:*)",
    auth: "Authorization: Bearer pgk_live_...",
    rateLimit: "60 requests / 60 seconds (IP-scoped sliding window)",
    parameters: [
      {
        name: "Authorization",
        in: "header",
        required: true,
        type: "string",
        description: "Bearer token using a workspace key starting with `pgk_live_`.",
      },
      {
        name: "resource",
        in: "query",
        required: true,
        type: "string",
        enumValues: ["inventory"],
        description: "Must be `inventory`.",
      },
    ],
    responseFields: [
      { name: "data[].id", type: "uuid", description: "Product primary identifier." },
      { name: "data[].sku", type: "string", description: "Unique SKU within the tenant." },
      { name: "data[].name", type: "string", description: "Product display name." },
      { name: "data[].category", type: "string", description: "Product category label." },
      { name: "data[].stock_quantity", type: "integer", description: "Current on-hand stock quantity." },
      { name: "data[].reorder_level", type: "integer", description: "Configured low-stock reorder threshold." },
      { name: "data[].selling_price", type: "number", description: "Selling price per unit." },
      { name: "data[].unit", type: "string", description: "Unit of measure (e.g. `pcs`, `kg`, `m`)." },
    ],
    successExample: {
      ok: true,
      tenant: {
        slug: "urban-threads",
        name: "Urban Threads Pvt Ltd",
        currency: "INR",
        planTier: "professional",
      },
      resource: "inventory",
      data: [
        {
          id: "8b9c1f2e-3a4b-4c5d-8e9f-0a1b2c3d4e5f",
          sku: "YRN-40S",
          name: "Cotton Yarn 40s",
          category: "Raw Materials",
          stock_quantity: 120,
          reorder_level: 40,
          selling_price: 450,
          unit: "kg",
        },
      ],
    },
    errors: SHARED_V1_ERRORS,
    implemented: true,
  },
  {
    id: "get-sales",
    method: "GET",
    path: "/api/v1/workspace?resource=sales",
    resource: "sales",
    title: "List Sales Orders",
    category: "REST API v1",
    summary:
      "Returns the 100 most recent sales orders ordered by `created_at` descending, including invoice numbers, statuses, and total amounts.",
    requiredScope: "read:sales (or read:*)",
    auth: "Authorization: Bearer pgk_live_...",
    rateLimit: "60 requests / 60 seconds (IP-scoped sliding window)",
    parameters: [
      {
        name: "Authorization",
        in: "header",
        required: true,
        type: "string",
        description: "Bearer token using a workspace key starting with `pgk_live_`.",
      },
      {
        name: "resource",
        in: "query",
        required: true,
        type: "string",
        enumValues: ["sales"],
        description: "Must be `sales`.",
      },
    ],
    responseFields: [
      { name: "data[].id", type: "uuid", description: "Sales order ID." },
      { name: "data[].order_number", type: "string", description: "Human-readable order code." },
      { name: "data[].invoice_number", type: "string | null", description: "Issued invoice code when invoiced." },
      { name: "data[].customer_name", type: "string", description: "Customer display name recorded on the order." },
      { name: "data[].status", type: "string", description: "Order status (`draft`, `confirmed`, `invoiced`, `paid`, `cancelled`)." },
      { name: "data[].total_amount", type: "number", description: "Order total amount." },
      { name: "data[].created_at", type: "ISO-8601 timestamp", description: "Creation timestamp (UTC)." },
    ],
    successExample: {
      ok: true,
      tenant: {
        slug: "urban-threads",
        name: "Urban Threads Pvt Ltd",
        currency: "INR",
        planTier: "professional",
      },
      resource: "sales",
      data: [
        {
          id: "2d3e4f5a-6b7c-4d8e-9f0a-1b2c3d4e5f6a",
          order_number: "SO-2026-0412",
          invoice_number: "INV-2026-0412",
          customer_name: "Mehta Garments",
          status: "invoiced",
          total_amount: 42500,
          created_at: "2026-12-18T09:15:22.000Z",
        },
      ],
    },
    errors: SHARED_V1_ERRORS,
    implemented: true,
  },
  {
    id: "get-customers",
    method: "GET",
    path: "/api/v1/workspace?resource=customers",
    resource: "customers",
    title: "List Customers",
    category: "REST API v1",
    summary:
      "Returns up to 100 customer records ordered alphabetically by `name`.",
    requiredScope: "read:customers (or read:*)",
    auth: "Authorization: Bearer pgk_live_...",
    rateLimit: "60 requests / 60 seconds (IP-scoped sliding window)",
    parameters: [
      {
        name: "Authorization",
        in: "header",
        required: true,
        type: "string",
        description: "Bearer token using a workspace key starting with `pgk_live_`.",
      },
      {
        name: "resource",
        in: "query",
        required: true,
        type: "string",
        enumValues: ["customers"],
        description: "Must be `customers`.",
      },
    ],
    responseFields: [
      { name: "data[].id", type: "uuid", description: "Customer primary identifier." },
      { name: "data[].name", type: "string", description: "Customer display name." },
      { name: "data[].category", type: "string", description: "Segment or category label." },
      { name: "data[].email", type: "string", description: "Email address (empty string if unset)." },
      { name: "data[].phone", type: "string", description: "Phone number (empty string if unset)." },
      { name: "data[].city", type: "string", description: "City name (empty string if unset)." },
      { name: "data[].created_at", type: "ISO-8601 timestamp", description: "Creation timestamp (UTC)." },
    ],
    successExample: {
      ok: true,
      tenant: {
        slug: "urban-threads",
        name: "Urban Threads Pvt Ltd",
        currency: "INR",
        planTier: "professional",
      },
      resource: "customers",
      data: [
        {
          id: "9a8b7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d",
          name: "Mehta Garments",
          category: "Wholesale",
          email: "accounts@example.com",
          phone: "+91 98765 00000",
          city: "Surat",
          created_at: "2026-12-10T11:20:00.000Z",
        },
      ],
    },
    errors: SHARED_V1_ERRORS,
    implemented: true,
  },
];

export const WEBHOOK_EVENTS_DOC: WebhookEventDoc[] = [
  {
    event: "saas.webhook_test",
    description:
      "Sent on demand when a workspace owner clicks 'Send Test Ping' in SaaS & Billing → Webhooks.",
    dispatchStatus: "active_test_ping",
    notes: "Fully implemented with HMAC-SHA256 signing, 5s timeout, and delivery logging.",
  },
  {
    event: "sales.order_created",
    description: "Subscribed event key selectable during webhook registration.",
    dispatchStatus: "selectable_manual_test_only",
    notes:
      "Stored in `tenant_webhooks.events`, but automatic firing inside the sales transaction handler is NOT yet implemented.",
  },
  {
    event: "sales.invoice_issued",
    description: "Subscribed event key selectable during webhook registration.",
    dispatchStatus: "selectable_manual_test_only",
    notes:
      "Stored in `tenant_webhooks.events`, but automatic dispatch on invoice issuance is NOT yet implemented.",
  },
  {
    event: "inventory.low_stock",
    description: "Subscribed event key selectable during webhook registration.",
    dispatchStatus: "selectable_manual_test_only",
    notes:
      "Stored in `tenant_webhooks.events`, but automatic webhook dispatch on stock reorder breach is NOT yet implemented.",
  },
  {
    event: "purchases.po_approved",
    description: "Subscribed event key selectable during webhook registration.",
    dispatchStatus: "selectable_manual_test_only",
    notes:
      "Stored in `tenant_webhooks.events`, but automatic dispatch on PO approval is NOT yet implemented.",
  },
  {
    event: "saas.plan_changed",
    description: "Subscribed event key selectable during webhook registration.",
    dispatchStatus: "selectable_manual_test_only",
    notes:
      "Stored in `tenant_webhooks.events`, but automatic dispatch on plan changes is NOT yet implemented.",
  },
];

export const API_CAPABILITY_GAPS: { capability: string; status: string; notes: string }[] = [
  {
    capability: "POST / PATCH / DELETE on `/api/v1/*`",
    status: "Not implemented",
    notes: "Current public v1 API is strictly read-only (`GET /api/v1/workspace`).",
  },
  {
    capability: "Pagination (`limit`, `cursor`, `offset`)",
    status: "Not implemented",
    notes: "List resources (`inventory`, `sales`, `customers`) return up to 100 rows max.",
  },
  {
    capability: "Automatic domain-event webhook dispatch",
    status: "UI/Schema only",
    notes: "Only `saas.webhook_test` currently fires an outbound HTTP POST. Event subscriptions are saved for future dispatcher integration.",
  },
  {
    capability: "Automatic webhook retry backoff",
    status: "Not implemented",
    notes: "Test deliveries execute 1 attempt with a 5-second timeout (`AbortSignal.timeout(5000)`).",
  },
  {
    capability: "OpenAPI 3.1 JSON spec endpoint",
    status: "Not implemented",
    notes: "Reference metadata is currently served as TypeScript single-source-of-truth in `/docs/api`.",
  },
  {
    capability: "Background job processing for domain actions",
    status: "Partial",
    notes: "`/api/cron/jobs` & manual Run Queue mark `usage_snapshot`, `scheduled_report`, and `retention_cleanup` jobs completed with telemetry logs.",
  },
  {
    capability: "Dedicated `/api/v1/employees` or `/api/v1/accounting`",
    status: "Not implemented",
    notes: "Internal workspace session APIs exist under `/api/w/[slug]/*` but are not exposed via Bearer API keys.",
  },
];

export const API_CHANGELOG = [
  {
    version: "v1.0.0",
    date: "2026-12-18",
    changes: [
      "Launched `GET /api/v1/workspace` supporting `summary`, `inventory`, `sales`, and `customers` resources.",
      "Added SHA-256 hashed workspace API keys (`pgk_live_...`) with scoped access (`read:summary`, `read:inventory`, `read:sales`, `read:customers`, `read:*`) and optional expiry.",
      "Restricted `public.read_workspace_v1_snapshot` RPC strictly to `service_role`.",
      "Added HTTPS SSRF-validated outbound webhooks (`whsec_...`) with `X-PegiERP-Signature` HMAC-SHA256 verification and `saas.webhook_test` delivery logging.",
      "Added distributed sliding-window rate limiting (`60` requests / `60s` per IP bucket `public-v1-api`).",
    ],
  },
];

export function buildCurlExample(
  baseUrl: string,
  resource: string,
  apiKey = "pgk_live_YOUR_API_KEY"
): string {
  return `curl -X GET "${baseUrl}/api/v1/workspace?resource=${resource}" \\\n  -H "Authorization: Bearer ${apiKey}" \\\n  -H "Accept: application/json"`;
}

export function buildJsFetchExample(
  baseUrl: string,
  resource: string,
  apiKey = "pgk_live_YOUR_API_KEY"
): string {
  return `const res = await fetch(\n  "${baseUrl}/api/v1/workspace?resource=${resource}",\n  {\n    headers: {\n      Authorization: "Bearer ${apiKey}",\n      Accept: "application/json",\n    },\n  }\n);\n\nif (!res.ok) {\n  const err = await res.json();\n  throw new Error(\`HTTP \${res.status}: \${err.error}\`);\n}\n\nconst payload = await res.json();\nconsole.log(payload.data);`;
}

export function buildPythonExample(baseUrl: string, resource: string): string {
  return `import os\nimport requests\n\napi_key = os.environ["PEGIERP_API_KEY"]\nresp = requests.get(\n    "${baseUrl}/api/v1/workspace",\n    params={"resource": "${resource}"},\n    headers={"Authorization": f"Bearer {api_key}"},\n    timeout=10,\n)\nresp.raise_for_status()\nprint(resp.json()["data"])`;
}
