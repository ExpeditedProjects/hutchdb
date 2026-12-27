# HutchDB

**Give your AI agents a shared database.**

HutchDB is **app memory for AI agents**. Ask your AI to save a lead, a project task or a research finding. Other agents and scheduled jobs can query and update the same record after the chat ends.

[Run Core locally](#quick-start) · [Connect to Cloud](https://hutchdb.com/docs#connect) · [Core vs Cloud](#hutchdb-core-vs-hutchdb-cloud) · [Ask your AI where HutchDB could help](https://hutchdb.com)

## Try a handoff between agents

Connect both agents to the same HutchDB database. You can also try this in two separate chats with one agent.

**In Claude Code**, save a fictional lead.

```text
Save a lead in HutchDB in a collection called Demo Leads.
Sarah at Acme needs a quote by Friday. Mark the follow-up as open.
```

**In a new Codex session**, check your follow-ups.

```text
Check Demo Leads in HutchDB. Who needs a follow-up on Friday, and what do I owe them?
```

Codex should tell you that Sarah at Acme needs a quote. It can find that detail in HutchDB without access to your Claude Code chat.

Once you send the quote, update the lead.

```text
Mark Sarah's follow-up as done in Demo Leads. Keep the other fields.
Show me which Friday follow-ups are still open.
```

Sarah's follow-up should disappear from the open list. Ask for all leads to confirm her record still exists.

To get a follow-up list each morning, schedule this prompt in your agent or automation tool.

```text
Check Demo Leads in HutchDB for open follow-ups due today.
Group them by company and tell me what I promised each person.
```

## Quick start

This repository contains **HutchDB Core**, an open-source, single-user database server. It runs on your machine and connects to agents over the [Model Context Protocol (MCP)](https://modelcontextprotocol.io/).

For a hosted database you can share with teammates, [connect an agent to HutchDB Cloud](https://hutchdb.com/docs#connect). Choose **Read + write** to try the handoff.

### Install with a coding agent

Give this prompt to an agent that can run terminal commands on your computer.

```text
Help me run HutchDB Core locally using https://github.com/ExpeditedProjects/hutchdb.
Read the README and check for Node.js, npm and PostgreSQL.
Ask before installing anything or creating a database. Use a new database.
Keep the server on 127.0.0.1 and keep credentials out of chat.
Help me connect this agent over MCP. Preserve my other MCP servers.
Verify the connection by calling hutch_list_collections.
```

### Install manually

Use the [Node.js version in this repo](.tool-versions), npm and a running PostgreSQL server. You need the `createdb` command and permission to create a database.

> The [Dockerfile](Dockerfile) references a missing script, `scripts/docker-seed.js`. Use Node.js for now.

```bash
git clone https://github.com/ExpeditedProjects/hutchdb
cd hutchdb
npm ci
createdb hutch_demo
cp .env.local.example .env.local
```

Set `HUTCH_DATABASE_URL` in `.env.local` to the connection string for your new database. If PostgreSQL accepts your local username over TCP, use `postgresql://localhost/hutch_demo`.

> Without an API key, anyone who can reach Core can read and change your data. The command below binds the server to your computer's loopback address.

To require a bearer token, generate one with `openssl rand -hex 32`. Set `HUTCH_API_KEY` in `.env.local` before starting Core.

```bash
npm run db:migrate
npm run dev -- --hostname 127.0.0.1
```

Leave the server running. Core creates your user and personal organization on the first authorized request. You don't need to seed the database.

### Connect your agent

For a local server without an API key, run the command for your client in a second terminal.

**Claude Code**

Run this in the project where you plan to use HutchDB.

```bash
claude mcp add --transport http hutch-local http://127.0.0.1:3111/api/mcp
```

**Codex**

```bash
codex mcp add hutch-local --url http://127.0.0.1:3111/api/mcp
```

For Cursor, VS Code or another local MCP client, add `http://127.0.0.1:3111/api/mcp` as a Streamable HTTP server. If you set an API key, configure the `Authorization` header as `Bearer <your key>` in your client's private settings.

Start a new session and ask your agent to run `hutch_list_collections`. A fresh database returns an empty list. Then [try the handoff](#try-a-handoff-between-agents).

<details>
<summary>Verify the server from a terminal</summary>

If you set `HUTCH_API_KEY`, export the same value as `MCP_API_KEY` for the CLI. Run this command in the repository directory.

```bash
MCP_URL=http://127.0.0.1:3111/api/mcp npx tsx scripts/mcp-cli.mts list --names
```

Look for `hutch_store_records` and `hutch_query_records`.

</details>

## When to use HutchDB

| What you want to keep | Where to keep it | Example |
| --- | --- | --- |
| A preference for future chats | Your assistant's built-in memory, if available | "Use British spelling." |
| Notes that belong with your code | A Markdown file in the repo | "Document why we chose this API." |
| Records that several agents need to query and update | A HutchDB collection | "Which leads still need a quote this week?" |

A collection groups related records. Your agent can save the first record without writing SQL or defining a schema. HutchDB creates the collection on that first write.

## What you can build

| Workflow | What to save | What to ask next |
| --- | --- | --- |
| Project tracker | Task, owner, deadline and blocker | "What can we finish before launch if the design slips a week?" |
| Customer research | Interview date, quote and product area | "Which onboarding problems came up in at least three interviews?" |
| Newsletter queue | URL, topic and publication date | "Which links about pricing have we saved but never published?" |
| Competitor monitoring | A dated snapshot of each plan and price | "Which plans changed price since last month?" |
| Website performance | Page, load time and deploy ID | "Which pages got slower after yesterday's deploy?" |

For historical comparisons, save a new record on each run. For a task tracker, update the same record as the work progresses.

## HutchDB Core vs HutchDB Cloud

| | Core (this repository) | [Cloud](https://app.hutchdb.com) |
| --- | --- | --- |
| Hosting | Your own server and PostgreSQL database | Managed by HutchDB |
| Access | One user with multiple agents | People and agents in shared organizations |
| Authentication | Optional static bearer token | Social login and OAuth 2.1 with read-only or read and write access |
| Collections, records, schemas and view definitions | MCP tools | MCP tools and a web dashboard |
| Sharing | Connect your own agents to the same server | Invite teammates or publish selected views |
| Claude on the web | Requires an external OAuth setup | [Connect Claude](https://hutchdb.com/claude-desktop) |

## Architecture

Core uses the Next.js App Router and Drizzle. Each collection has its own PostgreSQL table of JSONB records. HutchDB can index frequently queried fields automatically.

- `/api/mcp` handles collection statistics, records, schema validation and views. `GET /api/v1/collections` lists collections.
- `hutch_query_records` supports field selection, full-text search and filters such as `$gt`, `$gte`, `$lt`, `$lte`, `$ne`, `$in`, `$nin`, `$exists` and `$contains`. Aggregates include count, min, max, distinct, sum and average.
- `hutch_update_record` replaces all the data in a record. Read the latest record first and include every field you want to keep. Two agents editing the same record can overwrite each other's changes.
- Use the MCP tools to transform records, change their status, infer a schema or import and export CSV and JSON.
- [Authentication](src/lib/auth/seam.ts) checks the bearer token. [Account setup](src/lib/auth/singleton.ts) creates the single user and personal organization.

Before you upgrade a database that uses the shared `records` table, back it up. Run `npm run db:migrate`, then `npm run storage:cutover` once. The [cutover script](scripts/storage-cutover.ts) requires `pg_dump`.

## Contributing

[Open an issue](https://github.com/ExpeditedProjects/hutchdb/issues) to suggest a feature or report a bug. Include steps to reproduce a bug.

See the [contributing guide](CONTRIBUTING.md). Please sign the [contributor license agreement](CLA.md) before the maintainer merges your first pull request. The agreement lets the maintainer dual-license contributions for HutchDB Cloud.

Run `npm test` for the Vitest suite. Integration tests require a separate, disposable database. Set `HUTCH_TEST_DATABASE_URL` to its connection string.

For an end-to-end check, leave Core running and start the smoke test in another terminal. The full test creates and removes a temporary collection. If you use a bearer token, provide it as `SMOKE_API_KEY`.

```bash
SMOKE_BASE_URL=http://127.0.0.1:3111 SMOKE_FULL=1 npm run smoke
```

Breaking changes can land on `main`. Pin a commit if you need a stable version.

## License

[GNU Affero General Public License v3](LICENSE)
