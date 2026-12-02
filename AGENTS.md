<!-- BEGIN:nextjs-agent-rules -->
# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` before writing any code. Heed deprecation notices.
<!-- END:nextjs-agent-rules -->

## Common Misspellings (voice input)
<!-- managed by /dictation -->

| Heard/Typed | Means |
|-------------|-------|
| hudge       | Hutch |
| HUDGE       | HUTCH |
| hudgeDB     | HutchDB |
| hudgdb      | hutchdb |

## Critical flows

Each flow below runs through the real libraries, and the ones marked *built app* run against `next build` output served by `next start`, in the required `test` job (`.github/workflows/test.yml`). A framework or toolchain major can merge on green CI only while every flow here is covered that way. Adding a flow means adding its test first.

| Flow | Covered by |
| --- | --- |
| MCP `initialize` and `tools/list`: 20 tools, each with a title and the right `readOnlyHint` | *built app*: `SMOKE_FULL=1 npm run smoke` step. Real SDK: `src/app/api/mcp/route.e2e.integration.test.ts` |
| Tool input schemas as agents see them (zod → JSON Schema) | `route.e2e.integration.test.ts` snapshot (`__snapshots__/`; update with `-u` only for an intended contract change) |
| Store records, then query with an operator filter (`$gte`) | *built app*: smoke step. `route.e2e.integration.test.ts` |
| Transform (rename a field), export CSV, delete the collection | *built app*: smoke step |
| Bearer auth with `HUTCH_API_KEY`: no key or a wrong key gets 401 with no `WWW-Authenticate`, and runs no tool | *built app*: smoke step (keyed mode). `route.e2e.integration.test.ts` |
| Bad tool arguments come back as a tool error (`isError`), not a 500 | `route.e2e.integration.test.ts` |
| REST `GET /api/v1/collections`: 401 without the key, a list with it | *built app*: smoke step's curl checks |
| Migrations apply to a fresh database | *built app*: smoke step runs `scripts/docker-migrate.js` (the Docker entrypoint's migrator) on an empty `hutch_smoke` |
| Index builds queued by a tool run after the response (`after()` drain) | `src/app/api/mcp/route.sdk.test.ts` (real SDK, mocked builder); `src/lib/storage/builder.integration.test.ts` (real builds) |

The `*.integration.test.ts` tier skips itself without `HUTCH_TEST_DATABASE_URL`, but `vitest.integration-guard.ts` fails the run when `CI` is set and the variable isn't, so CI can't go green with them skipped.
