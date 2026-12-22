import assert from "node:assert/strict";
import test from "node:test";

import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";

import {
  GENERAL_INSTRUCTIONS,
  PROMPT_ARGS,
  SERVER_INSTRUCTIONS,
  TX_PACKET_INSTRUCTIONS,
  createServer,
} from "./index.ts";

async function connect(): Promise<Client> {
  const [clientTransport, serverTransport] =
    InMemoryTransport.createLinkedPair();
  await createServer().connect(serverTransport);
  const client = new Client({ name: "test", version: "0.0.0" });
  await client.connect(clientTransport);
  return client;
}

test("initialize instructions give the Texas packet order and the general rules", async () => {
  const client = await connect();
  const text = client.getInstructions() ?? "";
  assert.equal(text, SERVER_INSTRUCTIONS);
  assert.ok(text.includes(TX_PACKET_INSTRUCTIONS));
  assert.ok(text.includes(GENERAL_INSTRUCTIONS));
  assert.ok(
    TX_PACKET_INSTRUCTIONS.length <= 900,
    `Texas section is ${TX_PACKET_INSTRUCTIONS.length} characters`,
  );
  // The steps appear in order.
  const order = [
    "1 registry_resolve_parcel",
    "2 registry_get",
    "3 registry_tx_equity_candidates",
    "4 calc_tx_unequal_appraisal",
    "5 rules_tx_property_tax_protest_deadline",
    "6 report_create kind tx_unequal_appraisal",
  ].map((step) => TX_PACKET_INSTRUCTIONS.indexOf(step));
  assert.ok(
    order.every((i) => i >= 0),
    "every step is named",
  );
  assert.deepEqual(
    order,
    [...order].sort((a, b) => a - b),
  );
  for (const phrase of ["ai_use", "redistribution", "account_usage", "free"]) {
    assert.ok(GENERAL_INSTRUCTIONS.includes(phrase), phrase);
  }
});

test("every tool the instructions name exists in the catalog or the hosted extras", async () => {
  const client = await connect();
  const { tools } = await client.listTools();
  const listed = new Set(tools.map((t) => t.name));
  // report_create and account_usage are hosted-only tools added by the Worker, not this server;
  // calc_args is a result field of registry_tx_equity_candidates, not a tool.
  const hostedOnly = new Set(["report_create", "account_usage", "calc_args"]);
  const named = SERVER_INSTRUCTIONS.match(
    /\b(?:calc|rules|registry|doc|fact|id|lease)_[a-z0-9_]+/g,
  );
  for (const name of new Set(named ?? [])) {
    if (hostedOnly.has(name)) continue;
    // The instructions also name the prompts (lease_abstract_check), which are not tools.
    if (name in PROMPT_ARGS) continue;
    // registry tools are listed only when a registry is configured; the name must still exist.
    if (name.startsWith("registry_")) continue;
    assert.ok(listed.has(name), `${name} is not a listed tool`);
  }
});

type ToolResult = {
  isError?: boolean;
  structuredContent?: Record<string, unknown>;
  content: unknown;
};

test("lists calculator, ID, and schema tools", async () => {
  const client = await connect();
  const { tools } = await client.listTools();
  const names = tools.map((t) => t.name).sort();
  for (const expected of [
    "calc_cam_reconciliation",
    "calc_debt_sizing",
    "calc_irr",
    "calc_net_effective_rent",
    "calc_npv",
    "calc_rent_schedule",
    "calc_walt",
    "fact_validate",
    "id_document",
    "id_entity",
    "id_parcel",
    "id_parse",
    "id_space",
    "schema_get",
    "search",
    "fetch",
    "calc_compare_proposals",
    "calc_lease_vs_own",
    "calc_renew_vs_relocate",
    "calc_hotel_metrics",
  ]) {
    assert.ok(names.includes(expected), `missing ${expected}`);
  }
  const cam = tools.find((t) => t.name === "calc_cam_reconciliation");
  const capProps = (cam?.inputSchema.properties?.cap ?? {}) as {
    description?: string;
  };
  assert.match(
    capProps.description ?? "",
    /cap/i,
    "field descriptions reach agents",
  );
  const debt = tools.find((t) => t.name === "calc_debt_sizing");
  assert.equal(debt?.inputSchema.type, "object");
  assert.ok(
    debt?.inputSchema.properties && "noi" in debt.inputSchema.properties,
  );
  await client.close();
});

test("calc tool returns value, trace, and computed provenance", async () => {
  const client = await connect();
  const r = (await client.callTool({
    name: "calc_debt_sizing",
    arguments: {
      noi: 1_000_000,
      value: 15_000_000,
      rate_annual: 0.06,
      amortization_years: 30,
      max_ltv: 0.65,
      min_dscr: 1.25,
    },
  })) as ToolResult;
  assert.notEqual(r.isError, true);
  const sc = r.structuredContent as {
    value: { max_loan: number };
    provenance: { formula: string };
    steps: unknown[];
  };
  assert.equal(sc.value.max_loan, 9_750_000);
  assert.equal(sc.provenance.formula, "calc.debt_sizing@4");
  assert.ok(sc.steps.length > 0);
  await client.close();
});

test("calc tool reports domain errors as tool errors", async () => {
  const client = await connect();
  const r = (await client.callTool({
    name: "calc_rent_schedule",
    arguments: {
      commencement_date: "2026-01-01",
      term_months: 12,
      area_sf: 1000,
      starting_rent_psf_annual: 20,
      abated_months: [24],
    },
  })) as ToolResult;
  assert.equal(r.isError, true);
  await client.close();
});

test("id tools are deterministic", async () => {
  const client = await connect();
  const call = async (apn: string) =>
    (
      (await client.callTool({
        name: "id_parcel",
        arguments: { state_fips: "06", county_fips: "037", apn },
      })) as ToolResult
    ).structuredContent;
  assert.deepEqual(await call("5432-001-012"), await call("5432 001 012"));
  const parsed = (await client.callTool({
    name: "id_parse",
    arguments: { urn: "fl:parcel:us-06037:5432001012" },
  })) as ToolResult;
  assert.equal(parsed.structuredContent?.kind, "parcel");
  const bad = (await client.callTool({
    name: "id_parse",
    arguments: { urn: "nope" },
  })) as ToolResult;
  assert.equal(bad.isError, true);
  await client.close();
});

test("fact_validate flags uncited facts", async () => {
  const client = await connect();
  const r = (await client.callTool({
    name: "fact_validate",
    arguments: {
      fact: {
        subject: "fl:parcel:us-06037:5432001012",
        predicate: "parcel.zoning_district",
        value: "M2",
        as_of: "2026-11-02",
        provenance: { method: "extracted", sources: [] },
      },
    },
  })) as ToolResult;
  assert.equal(r.structuredContent?.valid, false);
  await client.close();
});

test("search and fetch follow the ChatGPT deep research contract", async () => {
  const client = await connect();
  const s = (await client.callTool({
    name: "search",
    arguments: { query: "CAM cap non-cumulative" },
  })) as {
    content: { type: string; text: string }[];
  };
  const { results } = JSON.parse(s.content[0]?.text ?? "{}") as {
    results: { id: string; title: string; url: string }[];
  };
  assert.ok(results.length > 0);
  assert.ok(results.some((r) => r.id === "tool:calc_cam_reconciliation"));
  for (const r of results)
    assert.ok(r.id && r.title && r.url.startsWith("https://"));
  const f = (await client.callTool({
    name: "fetch",
    arguments: { id: "tool:calc_cam_reconciliation" },
  })) as {
    content: { type: string; text: string }[];
  };
  const doc = JSON.parse(f.content[0]?.text ?? "{}") as {
    id: string;
    text: string;
    url: string;
    metadata: Record<string, string>;
  };
  assert.equal(doc.id, "tool:calc_cam_reconciliation");
  assert.match(doc.text, /year_over_year/);
  assert.equal(doc.metadata.formula, "calc.cam_reconciliation@2");
  const missing = (await client.callTool({
    name: "fetch",
    arguments: { id: "nope" },
  })) as { isError?: boolean };
  assert.equal(missing.isError, true);
  await client.close();
});

test("input errors come back as the REST error object, not plain text", async () => {
  const client = await connect();
  for (const [name, args, path] of [
    ["calc_npv", { rate: "x", cash_flows: [1] }, "rate"],
    ["id_parcel", { state_fips: "06", county_fips: "037" }, "apn"],
    ["id_parcel", { state_fips: "06", county_fips: "037", apn: 7 }, "apn"],
    ["search", { query: 5 }, "query"],
    ["fetch", {}, "id"],
  ] as const) {
    const r = (await client.callTool({ name, arguments: args })) as {
      isError?: boolean;
      content: { type: string; text: string }[];
    };
    assert.equal(r.isError, true, name);
    const text = r.content[0]?.text ?? "";
    assert.doesNotMatch(text, /MCP error|-32602/, name);
    const error = JSON.parse(text) as {
      error: string;
      message: string;
      issues: { path: string; message: string }[];
    };
    assert.match(error.error, /InputError/, name);
    assert.match(error.message, /^invalid input: /, name);
    assert.ok(
      error.issues.some((i) => i.path === path),
      `${name}: ${JSON.stringify(error.issues)}`,
    );
  }
  // A domain error keeps its shape too.
  const lei = (await client.callTool({
    name: "id_entity",
    arguments: { jurisdiction: "lei", registry_number: "5493001KJTIIGC8Y1R13" },
  })) as { isError?: boolean; content: { text: string }[] };
  assert.equal(lei.isError, true);
  assert.equal(
    (JSON.parse(lei.content[0]?.text ?? "{}") as { error: string }).error,
    "FactLotIdError",
  );
  const unknown = (await client.callTool({
    name: "no_such_tool",
    arguments: {},
  })) as { isError?: boolean; content: { text: string }[] };
  assert.equal(unknown.isError, true);
  assert.equal(
    (JSON.parse(unknown.content[0]?.text ?? "{}") as { error: string }).error,
    "UnknownTool",
  );
  await client.close();
});

test("search says so when nothing matches, and fetch explains a document ID without a registry", async () => {
  const client = await connect();
  const s = (await client.callTool({
    name: "search",
    arguments: { query: "how to bake a sourdough cake" },
  })) as { content: { text: string }[] };
  const body = JSON.parse(s.content[0]?.text ?? "{}") as {
    results: unknown[];
    note?: string;
  };
  assert.deepEqual(body.results, []);
  assert.match(body.note ?? "", /No FactLot knowledge document matches/);
  const f = (await client.callTool({
    name: "fetch",
    arguments: { id: `fl:document:sha256-${"a".repeat(64)}` },
  })) as { isError?: boolean; content: { text: string }[] };
  assert.equal(f.isError, true);
  const error = JSON.parse(f.content[0]?.text ?? "{}") as {
    error: string;
    message: string;
  };
  assert.equal(error.error, "RegistryUnavailable");
  assert.match(error.message, /no FactLot Registry|has none/);
  await client.close();
});

test("search and fetch return structuredContent, declare an outputSchema, and repeat the JSON as text", async () => {
  const client = await connect();
  const { tools } = await client.listTools();
  for (const name of ["search", "fetch"]) {
    const t = tools.find((x) => x.name === name);
    assert.equal(t?.outputSchema?.type, "object", name);
    assert.equal(t?.annotations?.readOnlyHint, true, name);
  }
  // The SDK client checks structuredContent against the declared outputSchema on every call.
  for (const [name, args] of [
    ["search", { query: "loan sizing DSCR" }],
    ["search", { query: "how to bake a sourdough cake" }],
    ["fetch", { id: "tool:calc_debt_sizing" }],
  ] as const) {
    const r = (await client.callTool({ name, arguments: args })) as {
      content: { type: string; text: string }[];
      structuredContent?: Record<string, unknown>;
    };
    assert.ok(r.structuredContent, name);
    assert.equal(r.content.length, 1);
    assert.deepEqual(JSON.parse(r.content[0]!.text), r.structuredContent);
  }
  await client.close();
});

test("tools/list input schemas carry no numeric exclusive bounds (Copilot Studio)", async () => {
  const client = await connect();
  const { tools } = await client.listTools();
  const found: string[] = [];
  const walk = (s: unknown, where: string) => {
    if (Array.isArray(s)) s.forEach((x, i) => walk(x, `${where}/${i}`));
    else if (s && typeof s === "object")
      for (const [k, v] of Object.entries(s)) {
        if (
          (k === "exclusiveMinimum" || k === "exclusiveMaximum") &&
          typeof v === "number"
        )
          found.push(`${where}/${k}`);
        walk(v, `${where}/${k}`);
      }
  };
  for (const t of tools) walk(t.inputSchema, t.name);
  assert.deepEqual(found, []);
  // An integer "greater than 0" is the same rule as "at least 1".
  const rent = tools.find((t) => t.name === "calc_rent_schedule")!;
  const term = (rent.inputSchema.properties as Record<string, object>)
    .term_months as Record<string, unknown>;
  assert.equal(term.type, "integer");
  assert.equal(term.minimum, 1);
  await client.close();
});

test("annotations: fact_package_send is the one write tool; every other tool is read-only", async () => {
  const client = await connect();
  const { tools } = await client.listTools();
  const send = tools.find((t) => t.name === "fact_package_send");
  assert.equal(send?.annotations?.readOnlyHint, false);
  assert.equal(send?.annotations?.destructiveHint, false);
  assert.equal(send?.annotations?.openWorldHint, true);
  const status = tools.find((t) => t.name === "fact_package_status");
  assert.equal(status?.annotations?.readOnlyHint, true);
  assert.equal(status?.annotations?.openWorldHint, true);
  for (const t of tools) {
    if (t.name === "fact_package_send") continue;
    assert.equal(t.annotations?.readOnlyHint, true, t.name);
    assert.equal(t.annotations?.destructiveHint, false, t.name);
  }
  await client.close();
});

test("tool descriptions state what a tool does and never instruct the model", async () => {
  const client = await connect();
  const { tools } = await client.listTools();
  // Wording that tells the model how to behave, as opposed to what the tool does or refuses.
  const instructing =
    /\bCall (it )?before\b|READ THE|\b[Rr]elay (them|each|that|this)\b|\bCite rule\b|[Ss]how (every|the) [a-z ]+ to the person|never your own|\bOCR it first\b|ask for the full name|wait for them to say/;
  for (const t of tools) {
    const texts = [t.description ?? "", JSON.stringify(t.inputSchema)];
    for (const text of texts)
      assert.doesNotMatch(text, instructing, `${t.name} instructs the model`);
  }
  await client.close();
});

test("everyday-language search queries rank the right calculator #1", async () => {
  const client = await connect();
  const expectedTop: ReadonlyArray<readonly [string, string]> = [
    ["borrowing amount", "tool:calc_debt_sizing"],
    ["renewal notice", "tool:calc_critical_dates"],
    ["investor and sponsor split", "tool:calc_equity_waterfall"],
    ["CAM bill", "tool:calc_cam_reconciliation"],
    ["buy or rent", "tool:calc_lease_vs_own"],
    ["stay or move", "tool:calc_renew_vs_relocate"],
    ["return on a deal", "tool:calc_irr"],
    ["CMBS payoff penalty", "tool:calc_prepayment_and_defeasance"],
    ["roof pass-through", "tool:calc_capex_recovery"],
    ["apartment loss to lease", "tool:calc_multifamily_rent_roll"],
    ["10-year cash flow", "tool:calc_dcf_pro_forma"],
  ];
  for (const [query, expectedId] of expectedTop) {
    const s = (await client.callTool({
      name: "search",
      arguments: { query },
    })) as { content: { type: string; text: string }[] };
    const { results } = JSON.parse(s.content[0]?.text ?? "{}") as {
      results: { id: string }[];
    };
    assert.equal(
      results[0]?.id,
      expectedId,
      `query "${query}" returned ${results[0]?.id ?? "(empty)"} instead of ${expectedId}`,
    );
  }
  await client.close();
});
