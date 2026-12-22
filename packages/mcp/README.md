# @factlot/mcp

**The open Commercial Real Estate (CRE) MCP server for Houston (Harris County / HCAD) and US markets.**

Exposes [FactLot](https://factlot.com)'s 26 deterministic CRE calculators, canonical FactLot parcel/entity/building IDs, and fact validation over **Model Context Protocol (MCP)** — locally over stdio (no API key, no network calls) or via FactLot's hosted Streamable HTTP endpoint (`https://api.factlot.com/mcp`, 67 live tools including Harris County HCAD parcel facts and Texas unequal appraisal comps).

- **Website:** [https://factlot.com](https://factlot.com)
- **Greater Houston CRE & HCAD:** [https://factlot.com/houston/](https://factlot.com/houston/)
- **26 Verified CRE Calculators:** [https://factlot.com/calculators/](https://factlot.com/calculators/)
- **Hosted MCP Endpoint (zero install):** `https://api.factlot.com/mcp`
- **Commercial Lease Intelligence:** [https://factlease.com](https://factlease.com)
- **AI Discovery Manifests:** [`llms.txt`](https://factlot.com/llms.txt) · [`llms-full.txt`](https://factlot.com/llms-full.txt) · [`openapi.json`](https://api.factlot.com/openapi.json)

## Quick Start

### Option 1 — Local stdio via `npx` (Claude Desktop, Cursor, Windsurf, VS Code, Gemini CLI)

```bash
npx -y @factlot/mcp
```

Add to your MCP client configuration (`claude_desktop_config.json`, `.cursor/mcp.json`, `.vscode/mcp.json`, or `~/.gemini/settings.json`):

```json
{
  "mcpServers": {
    "factlot": {
      "command": "npx",
      "args": ["-y", "@factlot/mcp"]
    }
  }
}
```

### Option 2 — Hosted Streamable HTTP (includes live Houston / HCAD Registry & 67 Tools)

Connect directly to `https://api.factlot.com/mcp` in Claude Custom Connectors, ChatGPT, Microsoft Copilot Studio, Cursor, VS Code, or Gemini CLI — no local install required. See [factlot.com/connect](https://factlot.com/connect/) for step-by-step setup across every AI platform.

### Option 3 — Docker or Claude Desktop Extension (`.mcpb`)

```bash
docker run --rm -i ghcr.io/factlot/factlot:0.10.0 node packages/mcp/dist/bin.js
```

Or download `factlot-0.10.0.mcpb` from [GitHub Releases](https://github.com/factlot/factlot/releases).

## Greater Houston CRE & Texas Coverage

Built for Houston commercial real estate brokers, appraisers, lenders, owners, and AI agents covering [Greater Houston submarkets](https://factlot.com/houston/):

- [Downtown Houston](https://factlot.com/houston/downtown/) · [Energy Corridor](https://factlot.com/houston/energy-corridor/) · [Galleria / Uptown](https://factlot.com/houston/galleria-uptown/) · [Port & Ship Channel](https://factlot.com/houston/port-ship-channel/)
- [Texas Medical Center](https://factlot.com/houston/texas-medical-center/) · [Katy / West Houston](https://factlot.com/houston/katy-west-houston/) · [Westchase](https://factlot.com/houston/westchase/) · [North Houston Logistics](https://factlot.com/houston/north-houston-logistics/)
- **Texas Property Tax Unequal Appraisal (§41.43 / §42.26):** [Interactive calculator](https://factlot.com/calculators/texas-unequal-appraisal/) and HCAD equity comp lookup via the hosted registry.

## Deterministic CRE Calculators Included

Every calculation returns a verifiable audit trail (`steps`), `warnings`, and a versioned `formula` ID so AI agents never hallucinate lease or loan math:

- **Lease & Occupancy:** Rent schedule, Net Effective Rent (NER), Proposal comparison, Percentage rent, CAM reconciliation (with explicit cap methods), ASC 842 lease remeasurement, WALT, Lease vs. Own, Renew vs. Relocate
- **Valuation & Debt:** NOI, Cap Rate, Loan sizing (DSCR / LTV / Debt Yield), Loan prepayment & defeasance, NPV, IRR, Equity waterfall, Hotel USALI metrics
- **Texas Property Tax:** Texas Tax Code §41.43 / §42.26 unequal appraisal median analysis

## FactLot Package Suite

- `@factlot/mcp` — Local stdio MCP server (this package)
- `@factlot/server` — Streamable HTTP MCP, REST API, and OpenAPI server
- `@factlot/tools` — Native tool definitions for Claude, OpenAI, Gemini, Amazon Bedrock, Mistral, and OpenAPI
- `@factlot/calc` — 26 deterministic, traceable CRE calculators
- `@factlot/id` — Canonical deterministic IDs for parcels (HCAD/APN), buildings, spaces, entities, and leases
- `@factlot/schema` — Open CRE fact, provenance, and rights data model

License: Apache-2.0 — [FactLot](https://factlot.com)
