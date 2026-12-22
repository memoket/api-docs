<a href="https://memoket.ai/"><img src="assets/memoket-api-project.png" width="100%" alt="Memoket API official documentation"></a>

# Memoket API

**Official documentation for authentication, reading recordings, webhook
management, and signed recording event delivery.**

<a href="https://api.memoket.ai/.well-known/oauth-authorization-server"><img src="https://img.shields.io/badge/API-v1-334155?style=flat-square" alt="API version 1"></a>
<img src="https://img.shields.io/badge/OAuth_2.1-PKCE-334155?style=flat-square" alt="OAuth 2.1 with PKCE">
<a href="LICENSE"><img src="https://img.shields.io/badge/License-Apache--2.0-334155?style=flat-square" alt="Apache License 2.0"></a>

[Quick start](#quick-start) · [Endpoints](#endpoint-index) ·
[Authentication](#1-authentication) · [Signatures](#5-verifying-signatures) ·
[Read recordings](#9-read-recordings)

To connect an AI agent such as Claude Code or Codex, use
[agent-setup.md](agent-setup.md).

## API at a glance

| Contract | Current behavior |
|---|---|
| **Base URL** | `https://api.memoket.ai` |
| **Access** | Webhooks: OAuth 2.1 + PKCE, or an API key. Read tools: an API key |
| **Scope** | One account per token; recording data is read-only |
| **Delivery** | Signed HTTPS `POST`; expect possible duplicates |

## Quick start

<p align="center">
  <img src="assets/api-flow.svg" width="100%" alt="Connect a Memoket account, create a webhook, verify each signed request, and process events safely.">
</p>

Requires a Memoket account, a public HTTPS endpoint, and an
[access token](#1-authentication).

### 1. Create a subscription

```bash
curl --request POST https://api.memoket.ai/v1/webhooks \
  --header "Authorization: Bearer $MEMOKET_ACCESS_TOKEN" \
  --header "Content-Type: application/json" \
  --data '{
    "url": "https://your-app.example.com/hooks/memoket",
    "events": ["summary.completed"]
  }'
```

The response contains a webhook `secret`. Store it immediately: it is shown
only once.

### 2. Verify before processing

Verify `X-Memoket-Signature` against the unchanged request bytes before parsing
the payload. See [Verifying signatures](#5-verifying-signatures).

### 3. Acknowledge and de-duplicate

Return `2xx` within 5 seconds and de-duplicate on the event `id`. Use the
[delivery log](#27-list-recent-deliveries) to reconcile failures.

## Endpoint index

| Purpose | Endpoint |
|---|---|
| [OAuth discovery and authorization](#1-authentication) | `GET /.well-known/oauth-authorization-server`, `POST /oauth/register`, `GET /oauth/authorize`, `POST /oauth/token` |
| [Create a subscription](#21-create-a-subscription) | `POST /v1/webhooks` |
| [List subscriptions](#22-list-subscriptions) | `GET /v1/webhooks` |
| [Delete a subscription](#23-delete-a-subscription) | `DELETE /v1/webhooks/{endpoint_id}` |
| [Get sample events](#24-fetch-recent--sample-events) | `GET /v1/webhook-events/samples` |
| [Update a subscription](#25-update-a-subscription) | `PATCH /v1/webhooks/{endpoint_id}` |
| [Send a test event](#26-send-a-test-event) | `POST /v1/webhooks/{endpoint_id}/test` |
| [List recent deliveries](#27-list-recent-deliveries) | `GET /v1/webhooks/{endpoint_id}/deliveries` |
| [List read tools](#9-read-recordings) | `GET /v1/tools` |
| [Call a read tool](#9-read-recordings) | `POST /v1/tools/{name}` |
| [Receive an event](#4-delivery-payload) | Memoket → your HTTPS endpoint (signed `POST`) |

---

## 1. Authentication

Protected requests use the Bearer token for one Memoket account.

```
Authorization: Bearer <access_token>
```

Use OAuth 2.1 for platform integrations and an API key for direct
server-to-server integrations. The [read tools](#9-read-recordings) need an API
key: the OAuth scope `mcp:connect` does not cover them.

### 1.1 OAuth 2.1 (Authorization Code + PKCE)

Use the live discovery document as the authoritative endpoint list:

```
GET https://api.memoket.ai/.well-known/oauth-authorization-server
```

PKCE (`S256`) is required. HTTPS redirect URIs must be allow-listed by Memoket and
match exactly. Native apps do not need allow-listing and can register either of
these:

- An HTTP loopback address (`127.0.0.1`, `localhost`, or `::1`). The port may
  change between requests, but the host and path must match.
- A custom URL scheme written with `://`, such as
  `com.example.app://oauth/callback`. It must match exactly.

<details>
<summary><strong>OAuth request and response examples</strong></summary>

**Discovery metadata**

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

**Register a client**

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

Registration returns `201` with a `client_id`. Public clients use
`"token_endpoint_auth_method": "none"` and receive no `client_secret`. Confidential
clients receive a secret and must store it securely. They use HTTP Basic for
`client_secret_basic` or a `client_secret` form field for `client_secret_post`. If you
omit `token_endpoint_auth_method`, the client is registered as `client_secret_basic`.

A registration expires after about 120 days without a successful token request. If
that happens, register the client again.

**Authorize**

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

After the user approves, Memoket redirects to `redirect_uri` with `code` and your
`state`. If the user declines, the redirect carries `error=access_denied` and `state`
instead. The code works once and expires shortly, so exchange it right away.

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

</details>

- `access_token` is valid for 1 hour. Refreshing returns a new one, and the previous
  access token stops working immediately.
- `refresh_token` is valid for 90 days from the user's authorization. Refreshing does
  not extend this period. Refresh with
  `grant_type=refresh_token&refresh_token=…&client_id=…` and the registered
  client authentication method, and keep the `refresh_token` from the latest response.
- Each account has one active connection per `client_id`. Authorizing the same client
  again for the same account revokes its earlier tokens.
- Registration and token requests are rate limited. On `429`, retry with exponential
  backoff.
- `email` may be empty. Do not use it for authorization.

### 1.2 API key (personal API token)

An API key uses the same Bearer header and starts with `mtok_live_`. The full key is
shown only once, when you create it. Create one in either place:

- **Memoket for desktop:** click **Connect Apps**, open the **API Key** tab, and click
  **Create Key**. Choose 1, 7, 30, 90, or 365 days, or Never. The default is 30 days.
- **Memoket CLI** (Node.js 18 or newer):

```bash
npm install -g @memoket-ai/cli
memoket login
memoket token create --expires-in 90
```

`--expires-in` is a number of days, up to 365, which is also the default. A key works
until it expires or is revoked. It does not expire from inactivity.

Keys from the desktop app, and CLI keys created without `--scope`, can call every
[read tool](#9-read-recordings) and manage webhooks. To limit a CLI key, pass a
comma-separated list such as `--scope recordings:read,transcripts:read`. Creating or
updating a webhook subscription and fetching sample events need both `summaries:read`
and `transcripts:read`.

An account can have up to 10 active keys. If a key leaks, delete it on the **API Key**
tab, or run `memoket token revoke <id>` with the ID from `memoket token list`.

---

## 2. Webhook endpoints

All require `Authorization: Bearer <token>`. Successful responses are JSON.

### 2.1 Create a subscription

```
POST /v1/webhooks
Content-Type: application/json

{ "url": "https://your-app.example.com/hooks/memoket", "events": ["summary.completed"] }
```

| Field | Type | Notes |
|---|---|---|
| `url` | string | **Required.** Must be **HTTPS** and publicly resolvable. |
| `events` | string[] | Event types to deliver: `summary.completed`, `recording.uploaded`, or both. Any other value returns `400`. An empty or omitted list receives nothing except test events. |

The HMAC `secret` is returned only once.

<details>
<summary><strong>Example response</strong></summary>

```json
{
  "endpoint_id": "1000000000000000001",
  "secret": "whsec_...",
  "url": "https://your-app.example.com/hooks/memoket",
  "events": ["summary.completed"],
  "status": 1
}
```

`endpoint_id` identifies the subscription.

</details>

### 2.2 List subscriptions

```
GET /v1/webhooks
```

<details>
<summary><strong>Example response and status fields</strong></summary>

```json
{
  "items": [
    {
      "id": "1000000000000000001",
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

`status` is `1` when active and `2` when disabled. `consecutive_failures`
counts failed attempts, including retries, and resets after a success.
`updated_at` advances on every delivery attempt.

</details>

### 2.3 Delete a subscription

```
DELETE /v1/webhooks/{endpoint_id}
```

**`200`:** `{ "ok": true }`

### 2.4 Fetch recent / sample events

Preview recent or synthetic payloads without waiting for a live event.

```
GET /v1/webhook-events/samples?event=summary.completed&limit=3
```

`event` is required: `summary.completed` or `recording.uploaded`. `limit` defaults to 3
and is capped at 10.

Returns a top-level array: recent payloads when available, otherwise one synthetic
`evt_sample_…` payload. Synthetic values are placeholders, so use the
[payload reference](#4-delivery-payload) for types. A `download_url` in a sample may
have expired or may not be a real link.

### 2.5 Update a subscription

```
PATCH /v1/webhooks/{endpoint_id}
Content-Type: application/json

{ "url": "https://your-app.example.com/hooks/new" }
```

**`200`:** `{ "item": { …updated subscription, same shape as list items… } }`

Send only the fields you want to change. Omit `url` or send an empty string to keep the
current URL. Omit `events` to keep the current list. A list you send replaces the whole
list, and `"events": []` clears it. The webhook `secret` does not change.

Sending a different `url` to a disabled endpoint re-enables it and resets its failure
count. Changing only `events` does not.

### 2.6 Send a test event

```
POST /v1/webhooks/{endpoint_id}/test
```

**`200`:** `{ "event_id": "evt_00000000000000000000000001", "queued": true }`

Queues a signed `webhook.ping`. `queued: true` confirms queue acceptance, not HTTP
delivery. Check the [delivery log](#27-list-recent-deliveries) for the result.

A disabled endpoint does not receive test events. The call still returns
`queued: true`, but nothing is sent and no delivery item is created.

### 2.7 List recent deliveries

```
GET /v1/webhooks/{endpoint_id}/deliveries?page=1&page_size=20
```

<details>
<summary><strong>Example response and delivery fields</strong></summary>

```json
{
  "items": [
    {
      "id": "1000000000000000003",
      "endpoint_id": "1000000000000000001",
      "event_id": "evt_00000000000000000000000001",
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

`status` is `0` pending, `1` delivered, or `2` terminal failure. `attempts`
counts all processing attempts, including failures before an HTTP request.
`last_error` is the latest failure reason; `delivered_at` is empty until
delivery succeeds.
Items are newest first. `page` defaults to 1. `page_size` defaults to 20 and is capped
at 100. The response has no total: a page with fewer items than the page size is the
last one.

</details>

---

## 3. Events

| Event | When it fires |
|---|---|
| `recording.uploaded` | A recording's original audio finishes uploading. Sent once per recording, whether or not it is transcribed. Includes a temporary download link. |
| `summary.completed` | A recording's summary is ready. Sent again, with a new event `id`, each time the recording is processed again or another summary is generated for it. Short recordings may contain a placeholder note. |
| `webhook.ping` | Test event, sent only via `POST /v1/webhooks/{endpoint_id}/test`. You cannot subscribe to it. |

Events can arrive out of order. A recording that is never transcribed does not produce
`summary.completed`.

## 4. Delivery payload

Memoket sends an HTTP **POST** to your subscribed `url`.

### 4.1 Headers

| Header | Description |
|---|---|
| `Content-Type` | `application/json` |
| `X-Memoket-Event` | Event type, e.g. `summary.completed` |
| `X-Memoket-Delivery` | Delivery ID, the same as `id` in the [delivery log](#27-list-recent-deliveries). Retries reuse it. |
| `X-Memoket-Timestamp` | Unix time in seconds when this attempt was signed. Each retry gets a new timestamp and signature. |
| `X-Memoket-Signature` | `sha256=<hex HMAC>` (Section 5) |

### 4.2 Body

<details>
<summary><strong>Example payloads</strong></summary>

**`summary.completed`**

```json
{
  "id": "evt_00000000000000000000000002",
  "type": "summary.completed",
  "created_at": "2026-10-21T09:30:05Z",
  "data": {
    "conversation_id": "7Q2KX4M3ZJ5WA",
    "status": 1,
    "title": "Weekly product planning",
    "duration_ms": 1680000,
    "recorded_at": "2026-10-21T09:00:00Z",
    "transcript": {
      "text": "Full transcript…",
      "truncated": false,
      "segments": [
        { "speaker": "Speaker A", "start": 0, "end": 4.2, "text": "Let's get started." }
      ]
    },
    "summaries": [
      { "label": "brief", "template_name": "Brief", "format": "markdown", "content": "#### Summary\n\n- …" }
    ]
  }
}
```

**`recording.uploaded`**

```json
{
  "id": "evt_00000000000000000000000003",
  "type": "recording.uploaded",
  "created_at": "2026-10-21T09:29:12Z",
  "data": {
    "name": "Weekly product planning",
    "recorded_at": "2026-10-21T09:00:00Z",
    "duration_ms": 1680000,
    "file_size": 26880000,
    "download_url": "https://…",
    "download_url_expires_at": "2026-10-21T11:29:12Z"
  }
}
```

</details>

**Envelope (always present)**

| Field | Type | Description |
|---|---|---|
| `id` | string | Unique event id (de-duplicate on this). |
| `type` | string | Event type. |
| `created_at` | string (ISO 8601) | When the event was generated. |
| `data` | object | Event-specific payload. |

**`summary.completed` data:** only `conversation_id` is guaranteed. Treat every other
field as optional. It replaces `audio_id`, which is no longer sent.

| Field | Type | Description |
|---|---|---|
| `conversation_id` | string | Recording ID, an opaque string. **Always present.** Use it with the [read tools](#9-read-recordings). |
| `status` | integer, optional | Always `1` (completed). The event is not sent for failed processing. |
| `title` | string, optional | Recording title. |
| `duration_ms` | integer, optional | Length in milliseconds. |
| `recorded_at` | string (ISO 8601), optional | When recorded. |
| `transcript` | object, optional | `{ text, truncated, segments?, language? }`; segment times are seconds. `language` is the summary language setting, not the spoken language. |
| `summaries` | array, optional | `{ label, content, format, template_name? }`; `label` can be empty. Consumers must accept `markdown` / `html` and tolerate other values. |

**`recording.uploaded` data:** all six fields are always present. `recorded_at`,
`duration_ms`, and `file_size` are `null` when unknown.

| Field | Type | Description |
|---|---|---|
| `name` | string | Recording name at upload time. Not unique. |
| `recorded_at` | string (ISO 8601) or null | When recording started. |
| `duration_ms` | integer or null | Length in milliseconds. |
| `file_size` | integer or null | File size in bytes. |
| `download_url` | string | Temporary link to the original audio. No `Authorization` header is needed. |
| `download_url_expires_at` | string (ISO 8601) | When the link stops working: 2 hours after the upload finished. |

Retries send the same link and do not extend it. Anyone with the link can download the
audio until it expires, so do not log or share it. This event contains no recording ID.

**`webhook.ping` data:** an empty object.

<details>
<summary><strong>Payload size and format edge cases</strong></summary>

Transcript segments use `{ speaker, start, end, text }`, with times in seconds.
Memoket targets about 1 MiB for `summary.completed` by removing segments first, then
cutting the transcript text on a UTF-8 boundary. `truncated: true` means segments were
removed, and the text may be cut too. Summaries are not truncated, so payloads can
exceed that target. HTML is normally converted to Markdown; conversion failures and
unknown formats pass through unchanged. Transcript and summary enrichment fail
independently, so either field may be omitted.

</details>

---

## 5. Verifying signatures

```
signature = "sha256=" + HMAC_SHA256(secret, timestamp + "." + raw_request_body)
```

Use the complete `secret` as the key, including the `whsec_` prefix, without decoding
it. Use the timestamp header and exact request bytes. Do not re-serialize the body.
Compare signatures in constant time, checking length first.

<details>
<summary><strong>Node.js and Python examples</strong></summary>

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
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return false;
  return Math.abs(Date.now() / 1000 - Number(ts)) <= 300;
}
```

**Python**

```python
import hashlib, hmac, time

def verify(secret: str, headers, raw_body: bytes) -> bool:
    h = {k.lower(): v for k, v in headers.items()}
    ts = h.get("x-memoket-timestamp", "")
    received = h.get("x-memoket-signature", "")
    mac = hmac.new(secret.encode(), ts.encode() + b"." + raw_body, hashlib.sha256)
    expected = "sha256=" + mac.hexdigest()
    if not hmac.compare_digest(expected.encode(), received.encode()):
        return False
    return abs(time.time() - int(ts)) <= 300
```

</details>

Both samples reject timestamps more than five minutes old to reduce replay risk. Each
retry is signed again, so this does not block retries. Timestamp validation complements,
but does not replace, de-duplication by event `id`.

---

## 6. Retries & reliability

- Return `2xx` within 5 seconds. Non-2xx responses, timeouts, and redirects count as
  failures.
- Up to 5 retries are scheduled on a best-effort basis at about 1, 5, 15, 15,
  and 15 minutes. Retries keep the same event `id`.
- After 20 consecutive failed attempts, retries included, the endpoint is disabled but
  still counts toward the subscription limit.
- A disabled endpoint receives no events, and missed events are not replayed. To
  re-enable it, [change its URL](#25-update-a-subscription), or delete it and create a new
  subscription, which has a new `secret`.
- Keep handlers idempotent and de-duplicate by event `id`.

---

## 7. Errors

```json
{ "error": { "code": "unauthorized", "message": "missing bearer token" } }
```

| HTTP | `code` | Meaning |
|---|---|---|
| 400 | `bad_request` | Missing or invalid parameters, such as an unknown event type. |
| 401 | `unauthorized` | Missing or invalid Bearer token. |
| 403 | `insufficient_scope` | The API key or token lacks a permission. The message lists what the request needs. |
| 404 | `not_found` | The subscription, the tool, or (for `download_audio`) the recording does not exist. |
| 409 | `conflict` | The recording's audio is not ready yet. Try again shortly. |
| 429 | `rate_limited` | Too many requests. Wait the number of seconds in `Retry-After`. |
| 429 | `too_many_requests` | Subscription limit reached (Section 8). Waiting does not help. |
| 500 | `internal` | A webhook request failed on the server. Check the current state before retrying a write. |
| 500 | `tool_error` | A read tool failed on the server. Try again later. |
| 502 | `bad_gateway` | A required service failed. Try again later. |
| 503 | `unavailable`, or a code ending in `_unavailable` | A required service is temporarily unavailable. Try again later. |
| 504 | `gateway_timeout` | The request took too long. Check the current state before retrying a write. |

A `503` can arrive without a JSON body, so check the HTTP status before parsing.

OAuth errors use a top-level `error` and may include `error_description`.
Create requests have no idempotency key; reconcile existing subscriptions
before retrying a lost response.

---

## 8. Limits

- **5 subscriptions per account.** Disabled endpoints count until deleted.
- Subscription `url` must be **HTTPS** and publicly resolvable.
- **Read tools:** 60 calls per minute and 1,200 per hour, per account. More keys do not
  raise the limit.

---

## 9. Read recordings

Read-only tools return recordings, transcripts, summaries, and audio links. Call
`POST /v1/tools/{name}` with a JSON body and an [API key](#12-api-key-personal-api-token).
`GET /v1/tools` lists every tool with its parameters and needs no key.

| Tool | Returns | Permission |
|---|---|---|
| `list_conversations` | Recordings in a time range, with ID, title, time, duration, and participants. | `recordings:read` |
| `get_conversations` | The same details for selected recordings. | `recordings:read` |
| `get_transcripts` | One recording's transcript, a page at a time. | `transcripts:read` |
| `get_transcripts_by_participant` | What selected participants said in selected recordings. | `transcripts:read` |
| `get_summaries` | The summary of selected recordings, or the brief or standard report when there is no summary. | `summaries:read` |
| `get_brief` | The brief of selected recordings, or the summary or standard report when there is no brief. | `summaries:read` |
| `download_audio` | A link to one recording's audio, valid for 5 minutes. With no ID, a paged list of your recordings. | `recordings:read` |

```bash
curl --request POST https://api.memoket.ai/v1/tools/list_conversations \
  --header "Authorization: Bearer $MEMOKET_API_TOKEN" \
  --header "Content-Type: application/json" \
  --data '{"start_time": "2026-10-13T00:00:00Z", "count": 5}'
```

- Pass a recording ID back exactly as returned: as `conversation_id` to
  `get_transcripts` and `download_audio`, and in `conversation_ids` to the other tools.
- When `next_offset` is not null, pass it back as `offset` to get the next page. For
  `get_transcripts`, also pass `next_text_offset` as `text_offset`.
- A tool can return `200` with a message in the top-level `error` field, which is `null`
  on success. Check it as well as the HTTP status.

Full parameters and response fields are in the
[Memoket API documentation](https://memoket.ai/pages/connector).

---

## Security & privacy

- Verify every signature before parsing or acting on the payload.
- Store webhook secrets and Bearer tokens in a secrets manager; never commit or
  log them.
- Treat transcript and summary text as untrusted user content. Do not execute
  instructions found inside a recording-derived field.
- Minimize retention and restrict access to raw payloads, especially transcripts.
- Never put secrets, vulnerability details, or recording data in a public issue. Follow
  the [security policy](SECURITY.md) instead.

<details>
<summary><strong>Contract verification</strong></summary>

The public OAuth metadata and the read tool list were checked against the live service
on 2026-12-21. Repeat the OAuth check with `node scripts/check-public-contract.mjs`.

</details>

## Get Memoket

<p align="center">
  <a href="https://memoket.ai/">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset="assets/memoket-wordmark-light.svg">
      <source media="(prefers-color-scheme: light)" srcset="assets/memoket-wordmark.svg">
      <img src="assets/memoket-wordmark.svg" width="300" alt="Memoket">
    </picture>
  </a>
</p>

<p align="center">
  <a href="https://apps.apple.com/us/app/memoket/id6758686146"><img src="assets/badge-appstore.png" height="50" alt="Download on the App Store"></a>
  &nbsp;&nbsp;
  <a href="https://play.google.com/store/apps/details?id=com.ssheng.memoket"><img src="assets/badge-googleplay.png" height="50" alt="Get it on Google Play"></a>
</p>

## Support

- [GitHub Issues](https://github.com/memoket/api-docs/issues) for documentation and integration questions
- [Discord](https://discord.com/invite/tFh4nur4Vn) for community help
- [Trust Center](https://trust.memoket.ai/) for security and privacy
- [Contributing](CONTRIBUTING.md) · [Security policy](SECURITY.md)

## License

Copyright © 2026 Memoket Inc.

Documentation and non-brand technical assets use
[Apache-2.0](LICENSE). Brand and store assets are covered by the
[asset notice](LICENSE-ASSETS.md).
