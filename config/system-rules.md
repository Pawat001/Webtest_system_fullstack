# System operating rules

This file is the runtime policy source for account access and evaluation limits.
The application reads the JSON block below at startup. Edit the values in that
block only, keep the required keys, and restart the server to apply changes.
Invalid or missing settings stop startup instead of silently falling back.

## Enforced behavior

- Users sign in with an email and password belonging to an active database account.
- Passwords are stored as scrypt hashes; the raw password is never saved or returned.
- The selected login role must match the role assigned to the account.
- Account-management endpoints are restricted to Admin accounts.
- Admins cannot disable/demote themselves, and the final active Admin is protected.
- Email uniqueness and final-Admin protection are mandatory security invariants; keep both values true.
- A user submits at least the configured number of topics, with scores within the configured range.
- Clearing all evaluations requires the exact configured confirmation phrase.
- Topic approval, audit logging, and role-based API access remain enforced by the server.

```json
{
  "authentication": {
    "passwordMinLength": 8,
    "passwordMaxLength": 128,
    "sessionHours": 12
  },
  "accounts": {
    "roles": ["user", "admin"],
    "requireUniqueEmail": true,
    "protectLastActiveAdmin": true
  },
  "evaluation": {
    "minTopics": 1,
    "minScore": 1,
    "maxScore": 5,
    "resetConfirmation": "RESET"
  }
}
```
