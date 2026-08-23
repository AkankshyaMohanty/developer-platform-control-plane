# Security Notes

ForgeFlow v0.1 is a portfolio implementation, not a production identity system.

Implemented controls include:

- password hashes rather than plaintext passwords
- JWT authentication
- role-based authorization
- team/resource scoping
- Redis-backed rate limiting
- audit records
- server-side policy checks
- no cloud credentials in the browser

Production improvements should include:

- OIDC/SSO and MFA
- short-lived sessions and refresh-token strategy
- managed secret storage and rotation
- schema validation and canonicalization
- authorization tests for every resource path
- security headers and hardened CORS policy
- centralized audit retention and tamper resistance
- tenant-isolation testing
- dependency/SBOM/provenance scanning
- webhook signature verification
