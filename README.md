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
must be pre-allow-listed by Memoket, or an `http` loopback address
(`127.0.0.1` / `localhost` / `::1`):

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
&client_secret=<client_secret>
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
  `grant_type=refresh_token&refresh_token=…&client_id=…&client_secret=…`.
- `email` identifies the connected account (used e.g. for connection labels).

### 1.2 Personal API token

For direct integrations, a long-lived personal token (prefix `mtok_live_`) can be
used in the same `Authorization: Bearer` header. Personal tokens are generated
and revoked from the Memoket CLI / account settings. Both token types resolve to
the same account and work against every endpoint in this document.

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
| `events` | string[] | **Required.** Event types (Section 3). |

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

- **`endpoint_id`** — decimal string; used to delete the subscription.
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

---

## 3. Events

| Event | When it fires |
|---|---|
| `summary.completed` | A recording's summary has finished processing. Fires for every recording that produces a summary record — including short recordings, whose `summaries[].content` may be a placeholder note rather than a generated summary. |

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
| `X-Memoket-Timestamp` | Unix timestamp used in the signature |
| `X-Memoket-Signature` | `sha256=<hex HMAC>` (Section 5) |

### 4.2 Body

```json
{
  "id": "evt_01KY1S5CDZ44DRPMX49DYHCKX8",
  "type": "summary.completed",
  "created_at": "2026-07-21T07:27:36Z",
  "data": {
    "audio_id": "2079468251535941632",
    "report_id": "2079468321245294592",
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

**Envelope**

| Field | Type | Description |
|---|---|---|
| `id` | string | Unique event id (de-duplicate on this). |
| `type` | string | Event type. |
| `created_at` | string (ISO 8601) | When generated. |
| `data` | object | Event-specific payload. |

**`data` (for `summary.completed`)**

| Field | Type | Description |
|---|---|---|
| `audio_id` | string | Recording id. |
| `report_id` | string | Summary report id. |
| `status` | integer | Processing status. |
| `title` | string | Recording title. |
| `duration_ms` | integer | Length in milliseconds. |
| `recorded_at` | string (ISO 8601) | When recorded. |
| `transcript` | object | `{ language, text, truncated, segments[] }`. |
| `summaries` | array | `{ label, template_name, format, content }` — `format` is `html` or `markdown`. |

---

## 5. Verifying signatures

Each delivery is signed with the subscription's `secret`.

```
signature = "sha256=" + HMAC_SHA256(secret, timestamp + "." + raw_request_body)
```

`timestamp` = the `X-Memoket-Timestamp` header; `raw_request_body` = the exact
bytes received (don't re-serialize). Compare against `X-Memoket-Signature` with a
constant-time comparison.

**Node.js**

```js
const crypto = require('crypto');
function verify(secret, headers, rawBody) {
  const ts = headers['x-memoket-timestamp'];
  const expected = 'sha256=' +
    crypto.createHmac('sha256', secret).update(ts + '.' + rawBody).digest('hex');
  return crypto.timingSafeEqual(
    Buffer.from(expected), Buffer.from(headers['x-memoket-signature']));
}
```

**Python**

```python
import hmac, hashlib
def verify(secret, headers, raw_body):
    ts = headers["X-Memoket-Timestamp"]
    mac = hmac.new(secret.encode(), (ts + ".").encode() + raw_body, hashlib.sha256)
    return hmac.compare_digest("sha256=" + mac.hexdigest(), headers["X-Memoket-Signature"])
```

Optionally reject deliveries whose timestamp is too far from now to mitigate replay.

---

## 6. Retries & reliability

- Respond **2xx** quickly. Any non-2xx or timeout is a failure.
- Failed deliveries are **retried automatically**; de-duplicate by the envelope
  `id` and keep your handler idempotent.
- Persistent failures increment `consecutive_failures` (visible via `GET /v1/webhooks`).

---

## 7. Errors

```json
{ "error": { "code": "unauthorized", "message": "missing bearer token" } }
```

| HTTP | `code` | Meaning |
|---|---|---|
| 400 | `bad_request` | Missing/invalid parameters. |
| 401 | `unauthorized` | Missing or invalid Bearer token. |
| 404 | `not_found` | Subscription id does not exist. |

OAuth endpoints return standard OAuth2 errors (`invalid_request`,
`invalid_client`, `invalid_grant`, `invalid_redirect_uri`,
`unsupported_grant_type`).

---

## 8. Limits

- **Max 5 active subscriptions per account** (`webhook endpoint limit reached` beyond that).
- Subscription `url` must be **HTTPS** and publicly resolvable.
- All data is **read-only**, scoped to the authenticated account.
- Sensitive values (payment cards, government IDs, credentials, health
  information) are redacted server-side before delivery.

---

*All timestamps are UTC (ISO 8601). © Memoket Inc.*
