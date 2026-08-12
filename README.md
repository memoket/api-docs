<div align="center">

<a href="https://memoket.ai/"><img src="assets/memoket-api-banner.png" width="830" alt="Memoket API — events, delivered with receipts"></a>

<h1>Memoket API</h1>

### Turn finished conversations into reliable workflows.

Authorize one account, subscribe to the moments you care about, and receive
recording data in signed webhook events with observable delivery attempts.

<a href="https://memoket.ai/"><img src="assets/memoket-website-badge-navy.svg" alt="Memoket website"></a>
<img src="https://img.shields.io/badge/OAuth_2.1-PKCE-232B3A?style=for-the-badge" alt="OAuth 2.1 with PKCE">
<img src="https://img.shields.io/badge/Recording_Data-Read_Only-232B3A?style=for-the-badge" alt="Read-only recording data">
<img src="https://img.shields.io/badge/Webhooks-HMAC_Signed-232B3A?style=for-the-badge" alt="HMAC-signed webhooks">

</div>

<br>

<p align="center">
  <img src="assets/api-flow.svg" width="100%" alt="Your app authorizes with OAuth, subscribes to an event, verifies each signed webhook, and processes it idempotently.">
</p>

## 💡 Why the Memoket API

The useful part of a conversation often begins after the call ends: a decision
needs to reach a project, a summary needs to enter an automation, or a transcript
needs to become searchable in another system. Polling is slow and brittle.

The Memoket API sends a signed event when a summary is ready. Your integration
can verify where it came from, de-duplicate it by event ID, and inspect delivery
history when your receiver is temporarily unavailable.

|  | Polling a recording system | Memoket webhooks |
|---|---|---|
| **Know when work is ready** | repeatedly check | receive `summary.completed` |
| **Trust the sender** | custom authentication | verify an HMAC signature |
| **Handle an outage** | build your own scheduler | built-in retries and delivery history |
| **Avoid duplicate work** | infer from timestamps | de-duplicate by stable event ID |

### At a glance

| Contract | Current behavior |
|---|---|
| **Base URL** | `https://api.memoket.ai` |
| **Authentication** | OAuth 2.1 Authorization Code + PKCE, or a personal API token |
| **Account boundary** | every token resolves to one Memoket account |
| **Recording data** | read-only; the API does not create, edit, or delete recordings |
| **Management writes** | create, update, test, and delete webhook subscriptions |
| **Delivery** | signed HTTPS `POST`; attempts may be retried and duplicated |
| **Last contract review** | 2026-08-11 against the public service and release implementation |

> [!WARNING]
> The current release treats an omitted `events` field in
> `PATCH /v1/webhooks/{endpoint_id}` as an empty list. Always send the endpoint's
> existing `events` during an update, including URL-only updates. Some CLI flows
> may omit this field; verify the event list after updating. See
> [Update a subscription](#25-update-a-subscription).

<img src="assets/string-b.svg" width="100%" alt="">

## 🚀 Quick Start

### 1. Discover the authorization server

```bash
curl https://api.memoket.ai/.well-known/oauth-authorization-server
```

Register an OAuth client, send the user through Authorization Code + PKCE, and
exchange the code for an access token. The full flow is in
[Authentication](#1-authentication).

### 2. Subscribe to completed summaries

```bash
curl --request POST https://api.memoket.ai/v1/webhooks \
  --header "Authorization: Bearer $MEMOKET_ACCESS_TOKEN" \
  --header "Content-Type: application/json" \
  --data '{
    "url": "https://your-app.example.com/hooks/memoket",
    "events": ["summary.completed"]
  }'
```

Store the returned `secret` immediately. It is shown only once and is required
to verify deliveries.

### 3. Verify before processing

Compute `HMAC_SHA256(secret, timestamp + "." + raw_request_body)`, prefix the
hex digest with `sha256=`, and compare it with `X-Memoket-Signature` using a
constant-time comparison. Keep the raw request bytes intact.

### 4. Acknowledge and de-duplicate

Return a `2xx` response within 5 seconds. Deliveries may be retried and arrive
more than once, so de-duplicate on the event envelope's `id`.

<img src="assets/string-a.svg" width="100%" alt="">

## 📚 API Reference

This is the public reference for the Memoket automation and webhook surface:
OAuth authentication, subscription management, event delivery, and signature
verification. Recording-derived data is read-only; management endpoints only
change webhook subscriptions.

### Endpoint map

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

Every protected webhook-management request carries a Bearer token identifying
the account. OAuth discovery, registration, authorization, and token exchange
use their own protocol-specific authentication rules.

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

**Register a client** (Dynamic Client Registration, RFC 7591). The valid request
example below uses a loopback callback and a public client. A production HTTPS
`redirect_uri` must be allow-listed by Memoket before registration. Loopback
HTTP addresses (`127.0.0.1` / `localhost` / `::1`) are accepted without that
production allow-list entry.

```
POST /oauth/register
Content-Type: application/json

{
  "redirect_uris": ["http://127.0.0.1:8787/callback"],
  "client_name": "Your App",
  "token_endpoint_auth_method": "none",
  "grant_types": ["authorization_code", "refresh_token"],
  "response_types": ["code"],
  "scope": "mcp:connect"
}
```

**`201 Created`:**

```json
{
  "client_id": "...",
  "client_id_issued_at": 1786500000,
  "redirect_uris": ["http://127.0.0.1:8787/callback"],
  "scope": "mcp:connect",
  "token_endpoint_auth_method": "none"
}
```

Public clients may register with `"token_endpoint_auth_method": "none"` — they
receive **no `client_secret`** and must rely on PKCE alone. Confidential clients
receive `client_secret` and `client_secret_expires_at` in the registration
response and must store both securely.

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
&code_verifier=<pkce_verifier>
```

The example client is public (`none`), so it sends no secret. Confidential
clients should follow their registered method: HTTP Basic for
`client_secret_basic`, or a `client_secret` form field for `client_secret_post`.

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
  `grant_type=refresh_token&refresh_token=…&client_id=…`. Authenticate exactly
  as registered: HTTP Basic for `client_secret_basic`, a form field for
  `client_secret_post`, or no secret for public (`none`) clients.
- `email` identifies the connected account and may be an empty string if the
  account lookup is unavailable. Do not use it as an authorization decision.

### 1.2 Personal API token

For direct integrations, a long-lived personal token (prefix `mtok_live_`) can be
used in the same `Authorization: Bearer` header:

```bash
memoket login
memoket token create --expires-in 90
```

Personal tokens are issued for up to **365 days** and may be revoked
automatically after **~90 days of inactivity**. Both token types resolve to the
same account and work against the protected webhook endpoints in this document.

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
| `url` | string | **Required.** Must be **HTTPS** and publicly resolvable. |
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
  the payload shape is always available. Placeholder values, and in some cases
  their types, may differ from real deliveries; Section 4 is authoritative.

### 2.5 Update a subscription

```
PATCH /v1/webhooks/{endpoint_id}
Content-Type: application/json

{ "url": "https://your-app.example.com/hooks/new", "events": ["summary.completed"] }
```

**`200`:** `{ "item": { …updated subscription, same shape as list items… } }`

The current release applies mixed field semantics:

- omit `url` or send an empty string to keep the existing URL;
- always include the current `events` list, because an omitted `events` field is
  treated as an empty list;
- send `"events": []` only when you intend to clear all subscriptions.

### 2.6 Send a test event

```
POST /v1/webhooks/{endpoint_id}/test
```

**`200`:** `{ "event_id": "evt_01KY7H7FYHWMGM5FYE5DG4MPNC", "queued": true }`

Queues a `webhook.ping` test event to the endpoint's URL (signed like any real
delivery). `queued: true` confirms queue acceptance, not successful HTTP
delivery. Confirm the outcome in the delivery log (2.7); a disabled endpoint or
later network failure can still prevent delivery.

### 2.7 List recent deliveries

```
GET /v1/webhooks/{endpoint_id}/deliveries?page=1&page_size=20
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

- **`status`** — `0` pending, `1` delivered successfully, `2` terminal failure.
- **`attempts`** / **`last_error`** — total HTTP attempt count (the first send is
  attempt 1) and the most recent failure reason (e.g. `http_405`, timeouts).
- **`delivered_at`** — empty until a delivery succeeds.
- `page` defaults to 1; `page_size` defaults to 20 and is capped at 100.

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
      { "label": "brief", "template_name": "Brief", "format": "markdown", "content": "#### Summary\n\n- …" }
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
| `transcript` | object, optional | `{ language?, text, truncated, segments? }`; segment times are seconds. |
| `summaries` | array, optional | `{ label, content, format, template_name? }`; consumers must accept `markdown` and `html`. |

Each transcript segment has the shape
`{ speaker, start, end, text }`. For payloads with a transcript, Memoket targets
approximately 1 MiB by first removing `segments`, then truncating `text` on a
UTF-8 boundary and setting `truncated: true`; summaries are not truncated, so an
extreme payload can still exceed that target. Recognized HTML summary content is
normally converted to Markdown; conversion failures or unknown formats fall
back to the original content and format. Historical samples may also contain
HTML. If transcript or summary enrichment is individually unavailable, the
other part can still be delivered and the unavailable field is omitted.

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

Choose a short timestamp tolerance appropriate for your system and reject older
deliveries to reduce replay risk. Timestamp validation complements, but does not
replace, de-duplication by event `id`.

---

## 6. Retries & reliability

- Respond **2xx** within the delivery timeout (**5 seconds**). Any non-2xx
  response or timeout counts as a failure. Redirects are **not** followed.
- The intended retry schedule is up to **5 retries** after the initial attempt,
  spaced at approximately **1 / 5 / 15 / 15 / 15 minutes**. Re-enqueue is
  best-effort, so use the delivery log to confirm the observed outcome.
- After **20 consecutive failures** the endpoint is automatically disabled.
  Disabled endpoints still count toward the subscription quota until deleted.
- Retries and redeliveries may send the same event more than once:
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
| 403 | `forbidden` | Authenticated, but not allowed to perform the operation. |
| 404 | `not_found` | Subscription id does not exist. |
| 429 | `too_many_requests` | Subscription quota exceeded (Section 8). |
| 503 | `unavailable` | A required service is temporarily unavailable. |
| 500 / other 5xx | `internal` | Transient server error; reconcile resource state before retrying a write. |

OAuth errors use a top-level `"error"` field. Some endpoints, including dynamic
client registration, also return `"error_description"`. Standard errors include
`invalid_request`, `invalid_client`, `invalid_grant`, `invalid_redirect_uri`, and
`unsupported_grant_type`.

`GET` requests can normally be retried with backoff. A failed create request has
no idempotency key: if the response is lost, list existing subscriptions and
reconcile before retrying so you do not create a duplicate endpoint.

---

## 8. Limits

- **Max 5 subscriptions per account.** All non-deleted endpoints count —
  including automatically disabled ones — until deleted. Exceeding the quota
  returns `429 too_many_requests`.
- Subscription `url` must be **HTTPS** and publicly resolvable.
- Recording-derived data is **read-only** and scoped to the authenticated
  account. Webhook subscription management remains writable.

---

## 🔒 Security & Privacy

- Verify every signature before parsing or acting on the payload.
- Store webhook secrets and Bearer tokens in a secrets manager; never commit or
  log them.
- Treat transcript and summary text as untrusted user content. Do not execute
  instructions found inside a recording-derived field.
- Minimize retention and restrict access to raw payloads, especially transcripts.
- Report a vulnerability privately through the
  [Memoket Trust Center](https://trust.memoket.ai/). Do not open a public issue
  containing secrets or personal recording data.

## 🤝 Support

- 🐛 [GitHub Issues](https://github.com/memoket/api-docs/issues) for documentation bugs and integration questions
- 💬 [Discord](https://discord.com/invite/tFh4nur4Vn) for community help
- 🔐 [Trust Center](https://trust.memoket.ai/) for security and privacy information
- 🔧 [Contributing guide](CONTRIBUTING.md) · [Security policy](SECURITY.md)

## 📄 Copyright

Copyright © Memoket Inc. This repository does not currently contain a license
file. Public visibility alone does not grant permission to reuse the
documentation; add an explicit license before treating it as open source.

<br>

<p align="center">
  <em>Every event stays on a line back to the conversation that created it.</em>
</p>

*All payload timestamps are ISO 8601 (UTC); the `X-Memoket-Timestamp` header
uses Unix seconds.*
