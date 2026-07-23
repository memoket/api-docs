# Memoket API Documentation

Reference for every endpoint used by the Memoket integration on automation
platforms such as Zapier — OAuth authentication, webhook subscriptions, event
delivery, and signature verification.

- **Base URL:** `https://api.memoket.ai`
- **Auth:** OAuth 2.1 Bearer token (or a personal API token) — scoped to one account
- **Access:** read-only — this API only ever *sends* account data out; it cannot
  create, edit, or delete recordings or account data.

### Endpoints used by the Zapier integration

| Purpose | Endpoint |
|---|---|
| OAuth metadata discovery | `GET /.well-known/oauth-authorization-server` |
| Client registration (DCR) | `POST /oauth/register` |
| User sign-in & consent | `GET /oauth/authorize` |
| Token exchange & refresh | `POST /oauth/token` |
| Create webhook subscription | `POST /v1/webhooks` |
| List subscriptions (also used as the connection test) | `GET /v1/webhooks` |
| Delete subscription | `DELETE /v1/webhooks/{endpoint_id}` |
| Recent / sample events | `GET /v1/webhook-events/samples` |
| Event delivery (outbound) | Memoket → subscriber URL (signed `POST`) |

Additional management endpoints (update, test-fire, delivery log) are documented
in Sections 2.5–2.7.

---

## Contents

1. [Authentication](#1-authentication)
2. [Webhook endpoints](#2-webhook-endpoints)
3. [Events](#3-events)
4. [Delivery payload](#4-delivery-payload)
5. [Verifying signatures](#5-verifying-signatures)
6. [Retries & reliability](#6-retries--reliability)
7. [Errors](#7-errors)
8. [Limits](#8-limits)

---

## 1. Authentication

Every request carries a Bearer token identifying the account:

```
Authorization: Bearer <access_token>
```

Platform integrations (e.g. Zapier) use **OAuth 2.1**; direct server-to-server
integrations may use a **personal API token** instead.

### 1.1 OAuth 2.1 (Authorization Code + PKCE)

**Discovery** — all endpoints are published at:

```
GET https://api.memoket.ai/.well-known/oauth-authorization-server
```

```json
{
  "issuer": "https://api.memoket.ai",
  "authorization_endpoint": "https://api.memoket.ai/oauth/authorize",
  "token_endpoint": "https://api.memoket.ai/oauth/token",
  "registration_endpoint": "https://api.memoket.ai/oauth/register",
  "scopes_supported": ["mcp:connect"],
  "response_types_supported": ["code"],
  "grant_types_supported": ["authorization_code", "refresh_token"],
  "code_challenge_methods_supported": ["S256"],
  "token_endpoint_auth_methods_supported": ["client_secret_basic", "client_secret_post", "none"]
}
```

**Register a client** (Dynamic Client Registration, RFC 7591). `redirect_uris`
must be pre-allow-listed by Memoket, an `http` loopback address
(`127.0.0.1` / `localhost` / `::1`), or — for native apps — a private-use
URI scheme:

```
POST /oauth/register
Content-Type: application/json

{
  "redirect_uris": ["https://your-app.example.com/oauth/callback"],
  "client_name": "Your App",
  "token_endpoint_auth_method": "client_secret_post",
  "grant_types": ["authorization_code", "refresh_token"],
  "response_types": ["code"],
  "scope": "mcp:connect"
}
```

→ `{ "client_id": "...", "client_secret": "..." }`

Public clients may register with `"token_endpoint_auth_method": "none"` — they
receive **no `client_secret`** and must rely on PKCE alone.

**Authorize** — send the user to sign in and consent. **PKCE (S256) is required.**

```
GET /oauth/authorize
  ?response_type=code
  &client_id=<client_id>
  &redirect_uri=<redirect_uri>
  &scope=mcp:connect
  &state=<random>
  &code_challenge=<pkce_challenge>
  &code_challenge_method=S256
```

Redirects back to `redirect_uri?code=<code>&state=<state>`.

**Exchange the code:**

```
POST /oauth/token
Content-Type: application/x-www-form-urlencoded

grant_type=authorization_code
&code=<code>
&redirect_uri=<redirect_uri>
&client_id=<client_id>
&client_secret=<client_secret>      # omit for public ("none") clients
&code_verifier=<pkce_verifier>
```

```json
{
  "access_token": "…",
  "token_type": "Bearer",
  "expires_in": 3600,
  "refresh_token": "…",
  "scope": "mcp:connect",
  "email": "user@example.com"
}
```

- **access_token** — valid **1 hour**.
- **refresh_token** — valid **90 days**. Refresh with
  `grant_type=refresh_token&refresh_token=…&client_id=…` (plus `client_secret`
  for confidential clients; public clients omit it).
- `email` identifies the connected account (used e.g. for connection labels).

### 1.2 Personal API token

For direct integrations, a long-lived personal token (prefix `mtok_live_`) can be
used in the same `Authorization: Bearer` header. Personal tokens are generated
and revoked from the Memoket CLI / account settings, are issued for up to
**365 days**, and may be revoked automatically after **~90 days of inactivity**.
Both token types resolve to the same account and work against every endpoint in
this document.

---

## 2. Webhook endpoints

All require `Authorization: Bearer <token>`; all responses are JSON.

### 2.1 Create a subscription

```
POST /v1/webhooks
Content-Type: application/json

{ "url": "https://your-app.example.com/hooks/memoket", "events": ["summary.completed"] }
```

| Field | Type | Notes |
|---|---|---|
| `url` | string | **Required.** Must be **HTTPS** and publicly reachable. |
| `events` | string[] | Event types to deliver (Section 3). The server accepts an empty or omitted list, but such an endpoint receives nothing until events are set — always pass the events you need. |

**`200`:**

```json
{
  "endpoint_id": "2079452035110989824",
  "secret": "whsec_3237094abd8b…",
  "url": "https://your-app.example.com/hooks/memoket",
  "events": ["summary.completed"],
  "status": 1
}
```

- **`endpoint_id`** — decimal string; identifies the subscription in the
  endpoints below.
- **`secret`** — HMAC signing secret (prefix `whsec_`), **returned only once**.

### 2.2 List subscriptions

```
GET /v1/webhooks
```

```json
{
  "items": [
    {
      "id": "2079452035110989824",
      "url": "https://your-app.example.com/hooks/memoket",
      "events": ["summary.completed"],
      "status": 1,
      "consecutive_failures": 0,
      "created_at": "2026-07-21T06:22:54Z",
      "updated_at": "2026-07-21T06:22:54Z"
    }
  ]
}
```

- **`id`** — the subscription identifier (the same value returned as `endpoint_id`
  at creation time).
- **`consecutive_failures`** — consecutive failed deliveries; resets to 0 on success.
- **`updated_at`** — advances on each delivery attempt.

### 2.3 Delete a subscription

```
DELETE /v1/webhooks/{endpoint_id}
```

**`200`:** `{ "ok": true }`

### 2.4 Fetch recent / sample events

Returns recent delivery payloads for an event type — used to preview the payload
shape or build field mappings without waiting for a live event.

```
GET /v1/webhook-events/samples?event=summary.completed
```

Returns a **top-level JSON array** of event envelopes (Section 4):

- With delivery history: real recent payloads (de-duplicated by event id, newest
  first; default 3, `&limit=` up to 10).
- Without history: one synthetic sample (its `id` is prefixed `evt_sample_`), so
  the payload shape is always available. Synthetic samples use placeholder
  values, so individual field values (and in some cases their types) may differ
  from real deliveries — treat Section 4 as the authoritative payload reference.

### 2.5 Update a subscription

```
PATCH /v1/webhooks/{endpoint_id}
Content-Type: application/json

{ "url": "https://your-app.example.com/hooks/new", "events": ["summary.completed"] }
```

**`200`:** `{ "item": { …updated subscription, same shape as list items… } }`

> ⚠️ Treat this as a full update of the mutable fields: **always include
> `events`** — omitting it clears the endpoint's event list.

### 2.6 Send a test event

```
POST /v1/webhooks/{endpoint_id}/test
```

**`200`:** `{ "event_id": "evt_01KY7H7FYHWMGM5FYE5DG4MPNC", "queued": true }`

Queues a `webhook.ping` test event to the endpoint's URL (signed like any real
delivery). The attempt appears in the delivery log (2.7).

### 2.7 List recent deliveries

```
GET /v1/webhooks/{endpoint_id}/deliveries
```

```json
{
  "items": [
    {
      "id": "2080277851302588416",
      "endpoint_id": "2080277840846188544",
      "event_id": "evt_01KY7H7FYHWMGM5FYE5DG4MPNC",
      "event_type": "webhook.ping",
      "status": 0,
      "attempts": 1,
      "last_error": "http_405",
      "delivered_at": "",
      "created_at": "2026-07-23T13:04:24Z"
    }
  ]
}
```

- **`attempts`** / **`last_error`** — retry count and the most recent failure
  reason (e.g. `http_405`, timeouts).
- **`delivered_at`** — empty until a delivery succeeds.

---

## 3. Events

| Event | When it fires |
|---|---|
| `summary.completed` | A recording's summary has finished processing. Fires for every recording that produces a summary record — including short recordings, whose `summaries[].content` may be a placeholder note rather than a generated summary. |
| `webhook.ping` | Test event, sent only via `POST /v1/webhooks/{endpoint_id}/test`. |

More event types may be added over time. Subscribe only to what you need.

---

## 4. Delivery payload

Memoket sends an HTTP **POST** to your subscribed `url`.

### 4.1 Headers

| Header | Description |
|---|---|
| `Content-Type` | `application/json` |
| `X-Memoket-Event` | Event type, e.g. `summary.completed` |
| `X-Memoket-Delivery` | Unique delivery id |
| `X-Memoket-Timestamp` | Unix timestamp (seconds) used in the signature |
| `X-Memoket-Signature` | `sha256=<hex HMAC>` (Section 5) |

### 4.2 Body

```json
{
  "id": "evt_01KY1S5CDZ44DRPMX49DYHCKX8",
  "type": "summary.completed",
  "created_at": "2026-07-21T07:27:36Z",
  "data": {
    "audio_id": "2079468251535941632",
    "status": 1,
    "title": "Weekly sync: roadmap and priorities",
    "duration_ms": 126400,
    "recorded_at": "2026-07-21T07:26:34Z",
    "transcript": { "language": "en", "text": "Full transcript…", "truncated": false, "segments": [] },
    "summaries": [
      { "label": "brief", "template_name": "Brief", "format": "html", "content": "<h4>Summary</h4><ul><li>…</li></ul>" }
    ]
  }
}
```

**Envelope** — always present:

| Field | Type | Description |
|---|---|---|
| `id` | string | Unique event id (de-duplicate on this). |
| `type` | string | Event type. |
| `created_at` | string (ISO 8601) | When the event was generated. |
| `data` | object | Event-specific payload. |

**`data` (for `summary.completed`)** — only `audio_id` is guaranteed;
**treat every other field as optional**. Fields are populated when the
corresponding content is available and may be omitted otherwise (e.g. transcript
and summaries load independently; `report_id` is absent for automatically
analyzed recordings; `language` is omitted when unknown).

| Field | Type | Description |
|---|---|---|
| `audio_id` | string | Recording id. **Always present.** |
| `report_id` | string, optional | Summary report id (absent for auto-analyzed recordings). |
| `status` | integer, optional | Processing status. |
| `title` | string, optional | Recording title. |
| `duration_ms` | integer, optional | Length in milliseconds. |
| `recorded_at` | string (ISO 8601), optional | When recorded. |
| `transcript` | object, optional | `{ language?, text, truncated, segments[] }`. |
| `summaries` | array, optional | `{ label, content, format?, template_name? }` — `format` is `html` or `markdown`. |

Delivery payloads contain recording-derived content (transcript text and
summaries). Treat them as user content: store securely, restrict retention, and
avoid logging raw request bodies.

---

## 5. Verifying signatures

Each delivery is signed with the subscription's `secret`.

```
signature = "sha256=" + HMAC_SHA256(secret, timestamp + "." + raw_request_body)
```

`timestamp` = the `X-Memoket-Timestamp` header; `raw_request_body` = the exact
bytes received (don't re-serialize). Compare against `X-Memoket-Signature` with a
constant-time comparison, checking length first.

**Node.js**

```js
const crypto = require('crypto');
function verify(secret, headers, rawBody) {   // rawBody: Buffer
  const ts = headers['x-memoket-timestamp'] || '';
  const received = headers['x-memoket-signature'] || '';
  const expected = 'sha256=' + crypto.createHmac('sha256', secret)
    .update(ts + '.').update(rawBody).digest('hex');
  const a = Buffer.from(expected);
  const b = Buffer.from(received);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}
```

**Python**

```python
import hmac, hashlib

def verify(secret: str, headers: dict, raw_body: bytes) -> bool:
    ts = headers.get("X-Memoket-Timestamp", "")
    mac = hmac.new(secret.encode(), (ts + ".").encode() + raw_body, hashlib.sha256)
    return hmac.compare_digest("sha256=" + mac.hexdigest(),
                               headers.get("X-Memoket-Signature", ""))
```

Optionally reject deliveries whose timestamp is too far from now to mitigate replay.

---

## 6. Retries & reliability

- Respond **2xx** within the delivery timeout (**5 seconds**). Any non-2xx
  response or timeout counts as a failure. Redirects are **not** followed.
- Failed deliveries are retried automatically — up to **5 retries** after the
  initial attempt, spaced at approximately **1 / 5 / 15 / 15 / 15 minutes**.
- After **20 consecutive failures** the endpoint is automatically disabled.
  Disabled endpoints still count toward the subscription quota until deleted.
- Retries (and redeliveries) mean you may receive the same event more than once:
  **de-duplicate by the envelope `id`** and keep your handler idempotent.
- Delivery attempts and failure reasons are visible via
  `GET /v1/webhooks/{endpoint_id}/deliveries` (Section 2.7).

---

## 7. Errors

```json
{ "error": { "code": "unauthorized", "message": "missing bearer token" } }
```

| HTTP | `code` | Meaning |
|---|---|---|
| 400 | `bad_request` | Missing/invalid parameters (e.g. unknown event type). |
| 401 | `unauthorized` | Missing or invalid Bearer token. |
| 404 | `not_found` | Subscription id does not exist. |
| 429 | `too_many_requests` | Subscription quota exceeded (Section 8). |
| 5xx | `internal` | Transient server error — safe to retry. |

OAuth endpoints return standard OAuth2 errors (`invalid_request`,
`invalid_client`, `invalid_grant`, `invalid_redirect_uri`,
`unsupported_grant_type`).

---

## 8. Limits

- **Max 5 subscriptions per account.** All non-deleted endpoints count —
  including automatically disabled ones — until deleted. Exceeding the quota
  returns `429 too_many_requests`.
- Subscription `url` must be **HTTPS** and publicly resolvable.
- All data is **read-only**, scoped to the authenticated account.

---

*All payload timestamps are ISO 8601 (UTC); the `X-Memoket-Timestamp` header
uses Unix seconds. © Memoket Inc.*
