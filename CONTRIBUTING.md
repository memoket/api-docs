# Contributing

Thank you for improving the Memoket API documentation.

Before opening a pull request:

1. Run `node scripts/check-docs.mjs` and, when network access is available,
   `node scripts/check-public-contract.mjs`.
2. Confirm behavior against the current public service and the release
   implementation—not only an unreleased development branch.
3. Keep examples executable with synthetic values. Never commit access tokens,
   webhook secrets, personal recording content, or production identifiers.
4. Document field presence, pagination, idempotency, and error behavior
   explicitly when they affect integration safety.
5. Check local images and Markdown links, then preview the README on GitHub.
6. Explain the contract evidence and any release/development difference in the
   pull request description.

For a vulnerability or sensitive data exposure, follow [SECURITY.md](SECURITY.md)
instead of opening a public issue.
