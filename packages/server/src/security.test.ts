import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import type { IncomingMessage, ServerResponse } from "node:http";
import { Readable } from "node:stream";
import { describe, it } from "node:test";

import {
  MAX_TOOL_KEYS_PER_BUCKET,
  UsageMeter,
  createHandler,
  defaultBindHost,
  type FactLotServerOptions,
} from "./index.ts";

interface MockRequestInit {
  method?: string;
  url?: string;
  headers?: Record<string, string>;
  body?: string;
  remoteAddress?: string;
}

interface MockResult {
  status: number;
  headers: Map<string, string>;
  text: string;
  json: () => unknown;
}

/** Invoke createHandler directly in-process without binding a loopback TCP socket. */
async function invokeHandler(
  handler: ReturnType<typeof createHandler>,
  init: MockRequestInit = {},
): Promise<MockResult> {
  const rawHeaders: Record<string, string> = {};
  for (const [k, v] of Object.entries(init.headers ?? {}))
    rawHeaders[k.toLowerCase()] = v;
  const bodyBuf =
    init.body !== undefined ? Buffer.from(init.body, "utf8") : undefined;
  if (bodyBuf && rawHeaders["content-length"] === undefined)
    rawHeaders["content-length"] = String(bodyBuf.byteLength);

  const stream = Readable.from(bodyBuf ? [bodyBuf] : []);
  const req = Object.assign(stream, {
    method: init.method ?? "GET",
    url: init.url ?? "/health",
    headers: rawHeaders,
    rawHeaders: Object.entries(rawHeaders).flat(),
    httpVersion: "1.1",
    httpVersionMajor: 1,
    httpVersionMinor: 1,
    socket: { remoteAddress: init.remoteAddress ?? "127.0.0.1" },
  }) as unknown as IncomingMessage;

  const headers = new Map<string, string>();
  const chunks: Buffer[] = [];
  const emitter = new EventEmitter();
  let statusCode = 200;
  let headersSent = false;
  let ended = false;

  const normalizeValue = (val: unknown): string =>
    Array.isArray(val) ? val.map(String).join(", ") : String(val);

  const res = Object.assign(emitter, {
    get statusCode() {
      return statusCode;
    },
    set statusCode(code: number) {
      statusCode = code;
    },
    get headersSent() {
      return headersSent;
    },
    get writableEnded() {
      return ended;
    },
    setHeader(name: string, value: unknown) {
      headers.set(name.toLowerCase(), normalizeValue(value));
      return res;
    },
    getHeader(name: string) {
      return headers.get(name.toLowerCase());
    },
    getHeaders() {
      return Object.fromEntries(headers);
    },
    hasHeader(name: string) {
      return headers.has(name.toLowerCase());
    },
    removeHeader(name: string) {
      headers.delete(name.toLowerCase());
    },
    writeHead(
      code: number,
      arg1?: string | Record<string, unknown>,
      arg2?: Record<string, unknown>,
    ) {
      statusCode = code;
      headersSent = true;
      const hdrs = typeof arg1 === "object" && arg1 !== null ? arg1 : arg2;
      if (hdrs) {
        for (const [k, v] of Object.entries(hdrs))
          if (v !== undefined) headers.set(k.toLowerCase(), normalizeValue(v));
      }
      return res;
    },
    write(chunk: Buffer | string) {
      headersSent = true;
      chunks.push(
        Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk), "utf8"),
      );
      return true;
    },
    end(chunk?: Buffer | string) {
      if (chunk !== undefined) res.write(chunk);
      headersSent = true;
      ended = true;
      emitter.emit("finish");
      emitter.emit("close");
      return res;
    },
    flushHeaders() {
      headersSent = true;
    },
  }) as unknown as ServerResponse;

  await handler(req, res);
  if (!ended) res.end();
  const text = Buffer.concat(chunks).toString("utf8");
  return {
    status: statusCode,
    headers,
    text,
    json: () => JSON.parse(text),
  };
}

describe("[H-2] @factlot/server UsageMeter prototype safety, bucket cap, and MCP method/tool allowlisting", () => {
  it("caps distinct tool keys per hourly bucket and prevents __proto__/constructor pollution", () => {
    const t0 = Date.UTC(2026, 11, 19, 15, 0, 0);
    const meter = new UsageMeter();

    for (const special of ["__proto__", "constructor", "toString", "valueOf"]) {
      meter.record({
        time: t0,
        key: special,
        tool: special,
        surface: "mcp",
        status: 200,
        durationMs: 1,
      });
    }

    for (let i = 0; i < MAX_TOOL_KEYS_PER_BUCKET + 40; i++) {
      meter.record({
        time: t0,
        key: "anonymous",
        tool: `synthetic_tool_${i}`,
        surface: "mcp",
        status: 200,
        durationMs: 1,
      });
    }

    const report = meter.report(t0 + 10);
    assert.equal(
      ({} as Record<string, unknown>).calls,
      undefined,
      "Object.prototype must not be polluted",
    );
    const keysMap = report.hour.keys as Record<
      string,
      { calls: number; tools: Record<string, { calls: number }> }
    >;
    assert.equal(keysMap["__proto__"]?.calls, 1);
    assert.equal(keysMap["__proto__"]?.tools["__proto__"]?.calls, 1);
    assert.equal(keysMap["constructor"]?.calls, 1);
    assert.equal(keysMap["toString"]?.calls, 1);

    const anonTools = Object.keys(report.hour.keys.anonymous!.tools);
    assert.equal(anonTools.length, MAX_TOOL_KEYS_PER_BUCKET + 1); // 256 + "other"
    assert.equal(report.hour.keys.anonymous!.tools.other?.calls, 40);
  });

  it("maps unknown MCP tool names and methods to tool:unknown / mcp:unknown before metering", async () => {
    const t0 = Date.UTC(2026, 11, 19, 16, 0, 0);
    const usage = new UsageMeter();
    const handler = createHandler({ usage, now: () => t0 });

    const batch = [
      {
        jsonrpc: "2.0",
        id: 1,
        method: "tools/call",
        params: {
          name: "calc_npv",
          arguments: { rate: 0.1, cash_flows: [-100, 120] },
        },
      },
      {
        jsonrpc: "2.0",
        id: 2,
        method: "tools/call",
        params: { name: "search", arguments: { query: "cap rate" } },
      },
      {
        jsonrpc: "2.0",
        id: 3,
        method: "tools/call",
        params: { name: "unregistered_attacker_tool_999", arguments: {} },
      },
      {
        jsonrpc: "2.0",
        id: 4,
        method: "tools/list",
        params: {},
      },
      {
        jsonrpc: "2.0",
        id: 5,
        method: "attacker/arbitrary_method_xyz",
        params: {},
      },
    ];

    const res = await invokeHandler(handler, {
      method: "POST",
      url: "/mcp",
      headers: {
        host: "127.0.0.1:8787",
        "content-type": "application/json",
        accept: "application/json, text/event-stream",
      },
      body: JSON.stringify(batch),
    });
    assert.equal(res.status, 200);

    const tools = usage.report(t0).hour.keys.anonymous?.tools ?? {};
    assert.equal(tools.calc_npv?.calls, 1);
    assert.equal(tools.search?.calls, 1);
    assert.equal(tools["tool:unknown"]?.calls, 1);
    assert.equal(tools["mcp:tools/list"]?.calls, 1);
    assert.equal(tools["mcp:unknown"]?.calls, 1);
    assert.equal(tools.unregistered_attacker_tool_999, undefined);
    assert.equal(tools["mcp:attacker/arbitrary_method_xyz"], undefined);
  });
});

describe("[H-3] Default loopback bind, DNS-rebinding Host check, and Origin protection in open local mode", () => {
  it("defaults HOST to 127.0.0.1 when no API keys are configured and 0.0.0.0 when keys exist", () => {
    assert.equal(defaultBindHost({}, {}), "127.0.0.1");
    assert.equal(defaultBindHost({ apiKeys: [] }, {}), "127.0.0.1");
    assert.equal(defaultBindHost({ apiKey: "k-secret" }, {}), "0.0.0.0");
    assert.equal(
      defaultBindHost({ apiKeys: [{ key: "k", name: "default" }] }, {}),
      "0.0.0.0",
    );
    assert.equal(defaultBindHost({}, { HOST: "0.0.0.0" }), "0.0.0.0");
  });

  it("blocks non-loopback Host headers (DNS rebinding) in unauthenticated local mode", async () => {
    const handler = createHandler();

    for (const goodHost of [
      "localhost",
      "localhost:8787",
      "127.0.0.1",
      "127.0.0.1:8787",
      "[::1]:8787",
    ]) {
      const ok = await invokeHandler(handler, {
        url: "/health",
        headers: { host: goodHost },
      });
      assert.equal(ok.status, 200, goodHost);
    }

    for (const rebindHost of [
      "evil.attacker.example",
      "evil.attacker.example:8787",
      "localhost.evil.example:8787",
      "127.0.0.1.nip.io:8787",
      "192.168.1.25:8787",
    ]) {
      const blocked = await invokeHandler(handler, {
        url: "/health",
        headers: { host: rebindHost },
      });
      assert.equal(blocked.status, 403, rebindHost);
      assert.equal(
        blocked.headers.get("access-control-allow-origin"),
        undefined,
      );
    }
  });

  it("blocks non-loopback Origin headers (including Origin: null) without wildcard CORS in local mode", async () => {
    const handler = createHandler();

    for (const badOrigin of [
      "https://evil.example",
      "http://evil.example:8080",
      "null",
      "http://localhost.evil.example",
    ]) {
      const preflight = await invokeHandler(handler, {
        method: "OPTIONS",
        url: "/mcp",
        headers: { host: "localhost:8787", origin: badOrigin },
      });
      assert.equal(preflight.status, 403, `OPTIONS ${badOrigin}`);
      assert.equal(
        preflight.headers.get("access-control-allow-origin"),
        undefined,
      );

      const post = await invokeHandler(handler, {
        method: "POST",
        url: "/v1/calc/npv",
        headers: {
          host: "localhost:8787",
          origin: badOrigin,
          "content-type": "application/json",
        },
        body: JSON.stringify({ rate: 0.1, cash_flows: [-100, 110] }),
      });
      assert.equal(post.status, 403, `POST ${badOrigin}`);
      assert.equal(post.headers.get("access-control-allow-origin"), undefined);
    }

    const localOrigin = await invokeHandler(handler, {
      url: "/health",
      headers: { host: "localhost:8787", origin: "http://localhost:3000" },
    });
    assert.equal(localOrigin.status, 200);
    assert.equal(
      localOrigin.headers.get("access-control-allow-origin"),
      "http://localhost:3000",
    );

    // Configured deployments (apiKey, publicUrl, or hosted) accept public Host and Origin headers.
    for (const opts of [
      { apiKey: "fl_test_secret_key_0123456789" },
      { publicUrl: "https://api.example.com" },
      { hosted: true },
    ] satisfies FactLotServerOptions[]) {
      const publicHandler = createHandler(opts);
      const res = await invokeHandler(publicHandler, {
        url: "/health",
        headers: {
          host: "api.example.com",
          origin: "https://app.example.com",
        },
      });
      assert.equal(res.status, 200);
      assert.equal(res.headers.get("access-control-allow-origin"), "*");
    }
  });
});
