import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from "vitest";
import { fileURLToPath } from "node:url";
import { Pool } from "pg";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { sql } from "drizzle-orm";

// ---------------------------------------------------------------------------
// The MCP route end to end: the real route handler, the real MCP SDK
// (createMcpHandler, JSON-RPC, zod → JSON Schema), the real auth seam, the
// real tools and services, on real Postgres. Only `next/server`'s `after` is
// replaced, because it needs a Next request scope.
//
// This is the test that lets a major bump of the MCP SDK, zod, drizzle or pg
// merge on green CI: every other MCP test mocks the SDK or the services.
// The inputSchema snapshot pins what agents see; update it (`-u`) only for an
// intended contract change, and say so in the PR.
//
// Auto-skipped unless HUTCH_TEST_DATABASE_URL is set (required in CI, see
// vitest.integration-guard.ts).
// ---------------------------------------------------------------------------

const { afterMock } = vi.hoisted(() => ({ afterMock: vi.fn() }));
vi.mock("next/server", () => ({ after: afterMock }));

const TEST_DB_URL = process.env.HUTCH_TEST_DATABASE_URL;
const API_KEY = "e2e-test-key";

// Tools registered with readOnlyHint: true in src/lib/mcp/server.ts.
const READ_ONLY_TOOLS = [
  "hutch_list_collections",
  "hutch_get_collection",
  "hutch_describe_collection",
  "hutch_query_records",
  "hutch_search",
  "hutch_collection_stats",
  "hutch_export_records",
];
const EXPECTED_TOOL_COUNT = 20;

type JsonRpcMessage = {
  jsonrpc: string;
  id?: number | string | null;
  result?: Record<string, unknown>;
  error?: { code: number; message: string };
};

type Tool = {
  name: string;
  title?: string;
  inputSchema?: unknown;
  annotations?: { readOnlyHint?: boolean };
};

type ToolCallResult = { content?: { type: string; text?: string }[]; isError?: boolean };

/** A JSON-RPC body that arrived as plain JSON or as an SSE stream. */
async function readJsonRpc(res: Response): Promise<JsonRpcMessage> {
  const text = await res.text();
  if ((res.headers.get("content-type") ?? "").includes("text/event-stream")) {
    for (const line of text.split(/\r?\n/)) {
      if (!line.startsWith("data:")) continue;
      const msg = JSON.parse(line.slice(5).trim()) as JsonRpcMessage;
      if (msg.id !== undefined && msg.id !== null) return msg;
    }
    throw new Error(`SSE response had no JSON-RPC message: ${text.slice(0, 200)}`);
  }
  return JSON.parse(text) as JsonRpcMessage;
}

/** The JSON part of a tool's text response (some lead with a summary line). */
function toolJson(result: ToolCallResult): Record<string, unknown> {
  expect(result.isError, result.content?.[0]?.text).toBeFalsy();
  const text = result.content?.find((c) => c.type === "text")?.text ?? "";
  return JSON.parse(text.slice(text.search(/[[{]/)));
}

describe.skipIf(!TEST_DB_URL)("POST /api/mcp end to end (real SDK, tools and Postgres)", () => {
  let testPool: Pool;
  let appPool: Pool | undefined;
  let POST: (req: Request) => Promise<Response>;
  let rpcId = 0;
  const savedUrl = process.env.HUTCH_DATABASE_URL;
  const savedKey = process.env.HUTCH_API_KEY;

  function request(method: string, params?: Record<string, unknown>, bearer: string | null = API_KEY): Request {
    return new Request("http://localhost/api/mcp", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        accept: "application/json, text/event-stream",
        "mcp-protocol-version": "2025-06-18",
        ...(bearer ? { authorization: `Bearer ${bearer}` } : {}),
      },
      body: JSON.stringify({ jsonrpc: "2.0", id: ++rpcId, method, ...(params ? { params } : {}) }),
    });
  }

  async function rpc(method: string, params?: Record<string, unknown>): Promise<Record<string, unknown>> {
    const res = await POST(request(method, params));
    expect(res.status, `${method} HTTP status`).toBe(200);
    const msg = await readJsonRpc(res);
    expect(msg.error, `${method} JSON-RPC error`).toBeUndefined();
    return msg.result!;
  }

  const callTool = async (name: string, args: Record<string, unknown>) =>
    (await rpc("tools/call", { name, arguments: args })) as ToolCallResult;

  beforeAll(async () => {
    process.env.HUTCH_DATABASE_URL = TEST_DB_URL;
    process.env.HUTCH_API_KEY = API_KEY;
    testPool = new Pool({ connectionString: TEST_DB_URL });
    const testDb = drizzle(testPool);
    await migrate(testDb, { migrationsFolder: fileURLToPath(new URL("../../../../drizzle", import.meta.url)) });
    await testDb.execute(sql`TRUNCATE collections RESTART IDENTITY CASCADE`);
    const tables = await testDb.execute(sql`SELECT tablename FROM pg_tables WHERE schemaname = current_schema() AND tablename LIKE 'hc\_%'`);
    for (const row of tables.rows as { tablename: string }[]) {
      await testDb.execute(sql`DROP TABLE IF EXISTS ${sql.identifier(row.tablename)} CASCADE`);
    }
    ({ POST } = await import("./route"));
    appPool = (await import("@/lib/db")).pool;
  });

  afterEach(() => {
    process.env.HUTCH_API_KEY = API_KEY;
  });

  afterAll(async () => {
    await appPool?.end();
    await testPool?.end();
    if (savedUrl === undefined) delete process.env.HUTCH_DATABASE_URL;
    else process.env.HUTCH_DATABASE_URL = savedUrl;
    if (savedKey === undefined) delete process.env.HUTCH_API_KEY;
    else process.env.HUTCH_API_KEY = savedKey;
  });

  it("initialize returns a protocol version and server info", async () => {
    const init = await rpc("initialize", {
      protocolVersion: "2025-06-18",
      capabilities: {},
      clientInfo: { name: "route-e2e", version: "1.0.0" },
    });
    expect(typeof init.protocolVersion).toBe("string");
    expect(init.serverInfo).toMatchObject({ name: expect.any(String) });
  });

  it("tools/list serves every tool with a title and the right readOnlyHint", async () => {
    const tools = (await rpc("tools/list")).tools as Tool[];
    expect(tools).toHaveLength(EXPECTED_TOOL_COUNT);
    for (const tool of tools) {
      expect(tool.title, `${tool.name} title`).toEqual(expect.stringMatching(/\S/));
      expect(tool.annotations?.readOnlyHint, `${tool.name} readOnlyHint`).toBe(READ_ONLY_TOOLS.includes(tool.name));
    }
    expect(tools.filter((t) => t.annotations?.readOnlyHint).map((t) => t.name).sort()).toEqual([...READ_ONLY_TOOLS].sort());
  });

  it("tools/list input schemas match the pinned snapshot", async () => {
    const tools = (await rpc("tools/list")).tools as Tool[];
    const schemas = Object.fromEntries([...tools].sort((a, b) => a.name.localeCompare(b.name)).map((t) => [t.name, t.inputSchema]));
    expect(schemas).toMatchSnapshot();
  });

  it("store_records then query_records with $gte round-trips through Postgres", async () => {
    const stored = toolJson(await callTool("hutch_store_records", {
      collection: "E2E Scores",
      records: [{ item: "aa", n: 1 }, { item: "bb", n: 2 }, { item: "cc", n: 3 }],
    }));
    expect(stored.count).toBe(3);
    const slug = (stored.collection as { slug: string }).slug;
    expect(slug).toEqual(expect.any(String));

    const queried = toolJson(await callTool("hutch_query_records", { slug, filter: { n: { $gte: 2 } }, sort: "n" }));
    expect(queried.total).toBe(2);
    const records = queried.records as { data: { item: string; n: number } }[];
    expect(records.map((r) => r.data)).toEqual([{ item: "bb", n: 2 }, { item: "cc", n: 3 }]);
  });

  it("a bad argument comes back as a tool error, not an HTTP 500", async () => {
    const res = await POST(request("tools/call", { name: "hutch_query_records", arguments: { slug: 42, limit: "lots" } }));
    expect(res.status).toBe(200);
    const msg = await readJsonRpc(res);
    // A tool result with isError (not a JSON-RPC error), so the agent reads
    // which arguments were wrong and can retry.
    expect(msg.error).toBeUndefined();
    const result = msg.result as ToolCallResult;
    expect(result.isError).toBe(true);
    const text = result.content?.[0]?.text ?? "";
    expect(text).toMatch(/slug/);
    expect(text).toMatch(/limit/);
  });

  it("an unknown collection is a tool error, not an HTTP 500", async () => {
    const result = await callTool("hutch_query_records", { slug: "no-such-collection" });
    expect(result.isError).toBe(true);
  });

  it("with HUTCH_API_KEY set, a missing or wrong bearer gets 401 and runs no tool", async () => {
    for (const bearer of [null, "wrong-key"]) {
      const res = await POST(request("tools/call", {
        name: "hutch_store_records",
        arguments: { collection: "E2E Unauthorized", records: [{ a: 1 }] },
      }, bearer));
      expect(res.status).toBe(401);
      expect(res.headers.get("www-authenticate")).toBeNull();
    }
    const listed = toolJson(await callTool("hutch_list_collections", {}));
    expect(JSON.stringify(listed)).not.toContain("E2E Unauthorized");
  });
});
