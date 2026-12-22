# Contributing

Thank you for improving the Memoket API documentation.

Before opening a pull request:

1. Run `node scripts/check-docs.mjs` and, when network access is available,
   `node scripts/check-public-contract.mjs`.
2. Confirm behavior against the live public service. Document only what is available
   today.
3. Keep examples executable with synthetic values. Never commit access tokens,
   webhook secrets, personal recording content, or production identifiers.
4. Document field presence, pagination, idempotency, and error behavior
   explicitly when they affect integration safety.
5. Check local images and Markdown links, then preview the README on GitHub.
6. Explain in the pull request description how you verified the change. Do not include
   credentials, personal data, or details of unreleased features.

For a vulnerability or sensitive data exposure, follow [SECURITY.md](SECURITY.md)
instead of opening a public issue.
