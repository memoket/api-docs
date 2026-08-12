#!/usr/bin/env node

import process from "node:process";

const url = "https://api.memoket.ai/.well-known/oauth-authorization-server";
const response = await fetch(url, { headers: { Accept: "application/json" } });
if (!response.ok) {
  console.error(`Public contract returned HTTP ${response.status}`);
  process.exit(1);
}
const metadata = await response.json();
const expected = {
  issuer: "https://api.memoket.ai",
  authorization_endpoint: "https://api.memoket.ai/oauth/authorize",
  token_endpoint: "https://api.memoket.ai/oauth/token",
  registration_endpoint: "https://api.memoket.ai/oauth/register",
};
for (const [field, value] of Object.entries(expected)) {
  if (metadata[field] !== value) {
    console.error(`${field} changed: expected ${value}, received ${metadata[field]}`);
    process.exit(1);
  }
}
if (!metadata.scopes_supported?.includes("mcp:connect")) {
  console.error("mcp:connect is missing from scopes_supported");
  process.exit(1);
}
if (!metadata.code_challenge_methods_supported?.includes("S256")) {
  console.error("S256 is missing from code_challenge_methods_supported");
  process.exit(1);
}
console.log("Public OAuth contract passed.");
