# API design

Conventions shared by every endpoint. The full endpoint list is in [API_DOCUMENTATION.md](API_DOCUMENTATION.md);
the live schema is at `/api/docs`.

## Shape

- Base path `/api/v1`, JSON in and out, `snake_case` fields.
- Resources are nouns (`/businesses`, `/reports/{id}`); actions that are not CRUD are sub-resources with a verb
  (`/businesses/{id}/verify`, `/approvals/{id}/approve`, `/ml/activity/train`).
- Long-running work returns at once with an id, and the client polls the resource
  (`/agents/runs/{id}`, `/pipelines/runs/{id}`).

## Authentication

```mermaid
sequenceDiagram
  participant B as Browser
  participant A as API
  B->>A: POST /auth/login {email, password}
  A->>A: rate limit (10 / 5 min per email+IP), Argon2id verify
  A-->>B: 200 + Set-Cookie mm_session (httpOnly, SameSite=Lax)
  B->>A: GET /auth/me (cookie)
  A-->>B: user, role
  B->>A: POST /businesses (cookie + x-mm-csrf: 1)
  A->>A: JWT signature, expiry, token_version, role check
  A-->>B: 201
  B->>A: POST /auth/logout
  A->>A: token_version += 1 (revokes every session of the user)
```

Scripts may send `Authorization: Bearer <token>` instead of the cookie; the CSRF header is then not required.

## Roles

| Role | Can |
| --- | --- |
| viewer | Read everything except administration and audit logs |
| analyst | Viewer, plus create and edit businesses, research, SWOT, feasibility, reports, documents, agent runs, model training, pipeline runs |
| admin | Analyst, plus users, audit log, hard delete of archived records, approving or rejecting database changes |

Enforced on the server by `require_role("viewer" | "analyst" | "admin")`. The UI hides what a role cannot do, but
never relies on that.

## Errors

Every error has one shape:

```json
{"error": {"code": "validation_error", "message": "Some fields need attention.",
           "details": [{"field": "name", "message": "Value error, Too short"}], "request_id": "a1b2c3d4e5f6"}}
```

| Status | `code` | When |
| --- | --- | --- |
| 400 | `bad_request`, `invalid_file`, `unsupported_type`, `no_text`, `missing_param`, `irregular_series`, `duplicate_document`, `busy`, `approval_required` | Request cannot be processed as sent; the message says what to change |
| 401 | `unauthorized` | Missing, expired or revoked session |
| 403 | `forbidden`, `csrf` | Role too low, or a cookie write without `x-mm-csrf` |
| 404 | `not_found` | No such record |
| 409 | `possible_duplicate`, `conflict`, `archive_first` | Likely duplicate business (candidates in `details`), integrity conflict, hard delete of an active record |
| 413 | `too_large` | Upload over the size limit |
| 422 | `validation_error`, `insufficient_data` | Field errors; not enough data to train or forecast honestly |
| 429 | `rate_limited` | Too many sign-in attempts |
| 500 | `internal_error` | Unexpected; details are logged with the request id, never returned |
| any | `http_error` | Framework-level errors such as an unknown route (404) or wrong method (405) |

Every response carries `x-request-id` (taken from the request if supplied), which also appears in the structured
JSON logs.

## Lists

`GET /businesses?q=&industry=&category=&city=&verification=&status=active&sort=name&order=asc&page=1&page_size=25`

```json
{"items": [...], "total": 568, "page": 1, "page_size": 25}
```

`page_size` is capped at 100. Sorting is limited to an allow-list of columns, so it can never be used for injection.

## Provenance in responses

Outputs that mix sources carry their own labels: `evidence_type` on research sections and SWOT points,
`provenance` and `formulas` on feasibility results, `limitations` and `metrics` on models, `citations` on assistant
answers, and `caveats` on location analysis. Clients should display them, not drop them.

## Versioning

Breaking changes get a new prefix (`/api/v2`). Additive fields can appear in `v1` at any time, so clients must ignore
unknown fields.
