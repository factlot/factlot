# FactLot

**An open fact layer for commercial real estate AI agents.** Deterministic CRE math with an
audit trail, canonical property IDs, and public-record facts that cite the document they came
from. Free to use hosted, free to run yourself, open source.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/assets/readme-hero-dark.svg">
  <img src="docs/assets/readme-hero-light.svg" width="100%" alt="FactLot: every number has a source. An open fact layer for commercial real estate AI agents. A parcel record from the Harris County worked example, each value with the file and record it was read from.">
</picture>

[![CI](https://github.com/factlot/factlot/actions/workflows/ci.yml/badge.svg)](https://github.com/factlot/factlot/actions/workflows/ci.yml)
[![Release](https://img.shields.io/github/v/release/factlot/factlot?sort=semver)](https://github.com/factlot/factlot/releases/latest)
[![npm](https://img.shields.io/npm/v/%40factlot%2Fmcp?label=%40factlot%2Fmcp)](https://www.npmjs.com/package/@factlot/mcp)
[![MCP Registry](https://img.shields.io/badge/MCP%20Registry-com.factlot%2Ffactlot-blue)](https://registry.modelcontextprotocol.io/v0.1/servers?search=com.factlot/factlot)
[![Hosted MCP](https://img.shields.io/badge/hosted%20MCP-api.factlot.com%2Fmcp-brightgreen)](https://api.factlot.com/)
[![FactLot MCP connector](https://glama.ai/mcp/connectors/io.github.9mp96ygnbk-alt/factlot/badges/score.svg)](https://glama.ai/mcp/connectors/io.github.9mp96ygnbk-alt/factlot)
[![FactLot MCP server](https://glama.ai/mcp/servers/9mp96ygnbk-alt/factlot/badges/score.svg)](https://glama.ai/mcp/servers/9mp96ygnbk-alt/factlot)
[![License](https://img.shields.io/badge/license-Apache--2.0%20%2F%20MIT-lightgrey)](LICENSE)

## Try it in ten seconds

No key, no install:

```bash
curl -s https://api.factlot.com/v1/calc/debt_sizing -H 'content-type: application/json' \
  -d '{"noi":1000000,"value":15000000,"rate_annual":0.065,"amortization_years":30,"max_ltv":0.65,"min_dscr":1.25}'
```

The answer is a $9,750,000 maximum loan, bound by loan-to-value (the coverage test alone would
allow $10.5 million), with every intermediate step, its formula, and the versioned formula ID
`calc.debt_sizing@4` so an agent can cite exactly how the number was made.

Check what your agent read from a lease the same way: it extracts each term with the exact quote
and page, and `doc_verify_facts` confirms the quote is on that page and states the value, then
returns cited facts or the reason it could not
([document verification](docs/document-verification.md)). No model runs on FactLot's side and
nothing is stored.

**Check us against your own spreadsheet:** [eight Excel workbooks](examples/reconciliation/) (office,
industrial, retail, hotel, lender, lease accounting and more) put live Excel formulas beside FactLot's
numbers with a difference column of 0.00 (synthetic inputs; ARGUS parity is untested and not
claimed). What the registry holds, county by county, and the licence and AI-use rights of every
source: [coverage](docs/registry/coverage.md) and [rights](docs/registry/rights.md).

**Lease comps, free:** [6,994 federal (GSA) lease comps](https://github.com/factlot/factlot/releases/tag/lease-comps-gsa-2026-11-04) (5.3 MB, public domain) as cited public-record facts, and an open
format with `lease_comp_validate` so firms can share comps with each other, each with stated rights,
no names, and a derived net effective rent ([lease comps](docs/lease-comps.md)). GSA leases are
government-tenant leases, not market comps for every use. Search them from any agent, hosted, with
`lease_comp_search`.

## Connect your agent

| Client                         | How                                                                                                                                                                                                                                 |
| ------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Claude Code plugin             | `/plugin marketplace add factlot/factlot`, then `/plugin install factlot@factlot`: twelve CRE skills (loan sizing, lease economics, CAM, ASC 842, returns and more) wired to the hosted tools ([plugin](plugins/factlot/README.md)) |
| Claude Code                    | `claude mcp add --transport http factlot https://api.factlot.com/mcp`                                                                                                                                                               |
| Claude (web and Desktop)       | Customize, then Connectors, then + Add, then Add custom connector: `https://api.factlot.com/mcp`. Or open [`factlot-0.10.1.mcpb`](https://github.com/factlot/factlot/releases/download/v0.10.1/factlot-0.10.1.mcpb)                 |
| ChatGPT                        | Developer mode app with `https://api.factlot.com/mcp`, or a Custom GPT Action importing `https://api.factlot.com/openapi-3.0.json`                                                                                                  |
| Cursor, VS Code, other clients | Remote MCP URL `https://api.factlot.com/mcp` ([guides](connectors/README.md))                                                                                                                                                       |
| Any MCP client, run locally    | `npx -y @factlot/mcp` (Node.js 22.6+, published on npm, no network calls)                                                                                                                                                           |
| Python agents                  | `pip install "git+https://github.com/factlot/factlot.git@v0.10.1#subdirectory=python"`                                                                                                                                              |
| Self-hosted REST and MCP       | `docker run -p 8787:8787 ghcr.io/factlot/factlot:0.10.1`                                                                                                                                                                            |

The hosted endpoint is free with no key at 60 requests a minute. The local package, the Desktop extension, the Python install and the Docker image above are release v0.10.1 (`report_create`, the account tools and the model-backed tools are hosted only). It is listed in the
[official MCP Registry](https://registry.modelcontextprotocol.io/v0.1/servers?search=com.factlot/factlot)
as `com.factlot/factlot`. Runnable examples for REST, Python and agent SDKs are in
[`examples/`](examples/).

**Try the registry tools on real data:** the [DC registry sample](https://github.com/factlot/factlot/releases/tag/registry-sample-dc-2026-11-07) (23.5 MB, CC BY 4.0) holds
18,077 District of Columbia commercial parcels, 5,513 owning entities, 7,931 cited ownership links, 396
buildings, zoning districts for 16,648 parcels and the latest recorded sale for 12,594.

```bash
curl -fLO https://github.com/factlot/factlot/releases/download/registry-sample-dc-2026-11-07/factlot-registry-sample-dc-2026-11-07.db.gz && gunzip factlot-registry-sample-dc-2026-11-07.db.gz
FACTLOT_REGISTRY_DB="$PWD/factlot-registry-sample-dc-2026-11-07.db" npx -y @factlot/mcp
```

**Plans:** the hosted endpoint is free with no key: every calculator, ID, fact and rules tool, and every document tool except six, at 60 requests a minute per IP address, 25 registry lookups a day per IP address, and 3 reports a month per IP address. The six: without a Pro or Team key, `audit_expense_statement`, `audit_expense_portfolio`, `estoppel_prepare` and `rent_roll_certify` return a summary (a free key verified by email gets one full document in total across `audit_expense_statement`, `estoppel_prepare` and `rent_roll_certify`), and `doc_extract_lease` and `report_narrative` need a Pro or Team key. An optional free key by email counts requests and registry lookups on its own meter (the free keys used from one IP address share 60 requests a minute and 100 lookups a day), and reports stay counted per IP address too. <!-- plans:paid-only -->Eight things on the hosted API need a Pro or Team key: value history before the current roll year and superseded facts (`registry_get`, and the subject of `registry_tx_equity_candidates`); `registry_get` with `as_of` (a record on an earlier date); `registry_tx_equity_candidates` with `tax_year` (a roll year you name); a parcel's recorded sales, deeds and mortgages beyond the newest sale or deed (`registry_get`), and `registry_recorded_facts`; an owner's parcels beyond the first three (`registry_owned_by`, and `registry_get` on an entity); the registry batch tools `registry_lookup_batch` and `registry_tx_equity_candidates_batch`; the model-backed tools `doc_extract_lease` and `report_narrative`; and the account tools `account_status` and `account_usage`.<!-- /plans:paid-only --> [Pro, $49 a month or $490 a year](https://factlot.com/pricing/): 1 API key, 600 requests a minute, 5,000 registry lookups a month, 50 reports a month, email support. [Team, $599 a month](https://factlot.com/pricing/): up to 5 API keys, 3,000 requests a minute, 100,000 registry lookups a month, 1,000 reports a month, priority support, and a vote on which regions open next. <!-- plans:counted -->A lookup is one call to a `registry_*` tool that finds something: a record, a resolved ID, owners or search results. Not counted: a call that finds nothing (an empty list, urn null or a NotFound inside loaded coverage; up to an hourly limit), `registry_coverage`, input errors, misses outside loaded coverage (county, state, entity registry or ID system not loaded) and calls the registry could not answer.<!-- /plans:counted --> Limits are hard caps with no overage charges; at a cap the call returns HTTP 429 with the reset time. Paid plans renew until cancelled (monthly, or yearly on Pro yearly); cancel any time. Enterprise (private deployment and invoicing) is by quote; a signed data-processing agreement and SSO are not available yet: [contact@factlot.com](mailto:contact@factlot.com?subject=FactLot%20Enterprise). [Terms](https://factlot.com/terms) · [Privacy](https://factlot.com/privacy). Questions and bug reports go in [GitHub Discussions](https://github.com/factlot/factlot/discussions) and Issues.

## Hosted registry

The hosted API at `https://api.factlot.com` answers registry lookups on every plan, including the
free tier with no key (25 registry lookups a day per IP address). These regions are hosted:

<!-- hosted:table -->

| Region                   | Hosted data                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| ------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Maryland                 | All 24 jurisdictions; 109,249 commercial parcels and 2,812 buildings from SDAT data as of 2026-11-05, public domain                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| The District of Columbia | 18,077 commercial parcels, 5,513 registered business entities and 396 buildings, with owners of record that are organisations, zoning and recorded sales; CC BY 4.0                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| 21 counties in Utah      | 67,977 parcels, newest snapshot as of 2026-10-13; CC BY 4.0, "State of Utah, SGID"                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| Eighteen Texas counties  | 323,785 commercial parcels: Harris 87,717 with 3,511 buildings, Dallas 59,645 with 998 buildings, Travis 30,556 with 407 buildings, Collin 18,035 with 656 buildings, Cameron 14,173 with 98 buildings, Bell 13,685, Nueces 13,634 with 493 buildings, Denton 13,304 with 311 buildings, Williamson 11,758 with 402 buildings, Galveston 10,088 with 274 buildings, Jefferson 9,594 with 204 buildings, Brazos 8,252 with 64 buildings, Midland 7,641, Ector 7,036, Grayson 6,613 with 41 buildings, Johnson 4,416, Guadalupe 4,081 with 33 buildings and Kaufman 3,557 with 42 buildings; Denton and Williamson from 2027 preliminary rolls as of 2026-11-07; Midland has no values because its publisher's file has none; value history by tax year, organisation owners only, and the 91,627 Texas Comptroller entities that own a hosted parcel; `registry_tx_equity_candidates` and its batch form answer for these counties; appraisal-district rolls are public record with no licence stated, cited per fact with each source's rights |
| New York City            | All five boroughs; 164,633 commercial parcels and 5,071 buildings from the Department of Finance final assessment roll, with PLUTO zoning and lot facts, condominium units, recorded sales, ACRIS deeds and mortgages (organisation party names only) and Local Law 84 energy benchmarks; newest file as of 2026-09-30; NYC Open Data, no restrictions on use; owners of record that are organisations, and the 66,501 New York Department of State entities that own a hosted parcel                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| Los Angeles County       | 203,179 commercial parcels from the Assessor's parcel data roll as of 2026-10-14; no owner names, which the public file does not carry; the County's open-data terms allow commercial use                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| San Francisco            | 19,048 commercial parcels from the Assessor's secured roll (the 2025 roll year, the latest published; file as of 2026-06-26); no owner names, which the public file does not carry; public domain (PDDL)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| The City of Boston       | The City of Boston only, not Chelsea, Revere or Winthrop, the rest of Suffolk County; 13,296 commercial parcels from the Assessing Department's fiscal-year 2026 file, with values as of 2025-01-01, older than the other regions; public domain (ODC-PDDL)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| Denver                   | 13,539 commercial parcels from the Assessor's file, with Energize Denver energy benchmarks; newest file as of 2026-10-29; CC BY 3.0, "City and County of Denver", and the 6,677 Colorado Secretary of State entities that own a hosted parcel                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| Connecticut              | 43,398 commercial parcels in eight former counties, from the towns' grand lists in the statewide parcel and CAMA layer as of 2026-11-09; CC0, and the 23,747 Connecticut Secretary of the State entities that own a hosted parcel                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| Sacramento County (CA)   | 20,053 commercial parcels as of 2026-11-01                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| DeKalb County (GA)       | 11,357 commercial parcels as of 2026-11-09                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| Marion County (IN)       | 20,626 commercial parcels as of 2026-11-09                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| Oakland County (MI)      | 26,122 commercial parcels as of 2026-11-09                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| Wake County (NC)         | 9,634 commercial parcels as of 2026-05-17                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| Allegheny County (PA)    | 35,302 commercial parcels as of 2026-11-02                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |

<!-- /hosted:table -->

The hosted API serves <!-- hosted:places -->Maryland (all 24 jurisdictions), the District of Columbia, 21 counties in Utah, eighteen Texas counties (Harris, Dallas, Travis, Collin, Cameron, Bell, Nueces, Denton, Williamson, Galveston, Jefferson, Brazos, Midland, Ector, Grayson, Johnson, Guadalupe and Kaufman), New York City (all five boroughs), Los Angeles County, San Francisco, the City of Boston, Denver, Connecticut (statewide, by town), Sacramento County (CA), DeKalb County (GA), Marion County (IN), Oakland County (MI), Wake County (NC), and Allegheny County (PA)<!-- /hosted:places -->: <!-- hosted:totals -->1,099,275 parcels in 87 counties<!-- /hosted:totals -->. Call `registry_coverage` first: it lists exactly what is
hosted, and a lookup outside it returns a coverage miss. Every answer cites its source file and the
licence or attribution that goes with it. The registry is built to keep owners that are organisations and to
exclude natural persons' names (if a record names you as a person, or is wrong, email contact@factlot.com and
we will remove or correct it), and the Maryland, Utah, Los Angeles County and San Francisco files carry no owner names. The DC data is the same as the
downloadable sample registry-sample-dc-2026-11-07.

<!-- texas:rolls -->Texas roll years on the hosted API: Eleven of the eighteen counties hold more than one roll year (Harris 2022 to 2026, Dallas 2022 to 2026, Travis 2022 to 2026, Bell 2024 to 2026, Nueces 2021 to 2026, Galveston 2023 to 2026, Jefferson 2025 to 2026, Brazos 2016 to 2026, Johnson 2024 to 2026, Guadalupe 2025 to 2026, Kaufman 2024 to 2026), six hold one, and Midland has no values because the publisher's file has none.<!-- /texas:rolls -->

The other regions in the project's pipeline are available only on a
self-hosted FactLot with a registry file; more hosted regions open as their terms allow.
Tarrant County is not served by the hosted registry while the publisher's terms for AI use are unclear.

## What FactLot is

Agents doing CRE work get stuck in the same places. They can't trust their own
arithmetic, they can't cite where a number came from, and they can't tell that
"Suite 400, 123 Main LLC" in one system is the same thing as a parcel number in
another.

FactLot gives every agent three things it can use by default:

| Package                              | What it does                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | License    |
| ------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------- |
| [`@factlot/calc`](packages/calc)     | 26 deterministic CRE calculators: rent schedules, net effective rent, proposal comparison, multifamily rent rolls, percentage rent, CAM reconciliation, capex recovery, loan sizing, amortization, ASC 842 lease remeasurement, prepayment and defeasance, WALT, NPV, IRR, DCF and direct capitalization, equity waterfalls, 1031 exchange dates, lease critical dates, lease vs. own, renew vs. relocate, hotel metrics, Texas unequal-appraisal arithmetic and reconciliation checks. Every result includes an audit trail and a versioned formula ID. | Apache-2.0 |
| [`@factlot/id`](packages/id)         | **FactLot ID** gives canonical IDs for parcels, legal entities, buildings, spaces, leases, and documents. IDs are deterministic wherever the world already has a key (parcels, entities, buildings from their street address, spaces, documents), so any agent can compute them offline; leases get minted IDs.                                                                                                                                                                                                                                          | Apache-2.0 |
| [`@factlot/schema`](packages/schema) | The FactLot data model. A fact is one atomic claim with **provenance** (source document, page, clause, method) and **rights** (whether an AI may use or redistribute it).                                                                                                                                                                                                                                                                                                                                                                                | MIT        |
| [`@factlot/tools`](packages/tools)   | The tool catalog, with native tool definitions for Claude, OpenAI, Gemini, Amazon Bedrock, Mistral, and OpenAPI platforms, plus one `runTool` dispatcher.                                                                                                                                                                                                                                                                                                                                                                                                | MIT        |
| [`@factlot/server`](packages/server) | The remote connector: Streamable HTTP MCP at `/mcp`, REST at `/v1`, and OpenAPI. Runs in Docker.                                                                                                                                                                                                                                                                                                                                                                                                                                                         | Apache-2.0 |
| [`@factlot/mcp`](packages/mcp)       | An MCP server that exposes all of the above to Claude and any other MCP-capable agent. It runs locally and needs no API key.                                                                                                                                                                                                                                                                                                                                                                                                                             | Apache-2.0 |

## What FactLot covers today

Be clear about scope before adopting it:

- **Calculators, IDs, and the fact model work anywhere.** They need no data and no API key, and
  they run offline in both SDKs with identical results.
- **The registry covers the largest metros, unevenly, and not all of it is hosted.** The
  project's registry pipeline has built commercial, industrial and multifamily parcels from public-record sources (which are verified is in [coverage](docs/registry/coverage.md)), with registered entities from Texas, New York, Colorado,
  Pennsylvania, DC and Connecticut for owner resolution (counts per county and source in
  [coverage](docs/registry/coverage.md) and on the [coverage map](https://factlot.com/coverage/)): the largest metros (Harris, Dallas, Tarrant (not served by the hosted registry), Travis and Collin in Texas, New
  York City, Los Angeles, Boston, San Francisco, Denver, Charlotte, Minneapolis and DC), the rest of
  the top 100 counties where the licence allows, and statewide files for New York, Maryland,
  Massachusetts, Vermont, Arkansas and Connecticut, most of Utah, 24 Minnesota counties
  and Montana's apartments and industrial parcels
  ([catalog](docs/registry/sources/README.md), [quality report](docs/registry/quality/tier1-2026-11-03.md)).
  **What you can query today** on the hosted API is <!-- hosted:places -->Maryland (all 24 jurisdictions), the District of Columbia, 21 counties in Utah, eighteen Texas counties (Harris, Dallas, Travis, Collin, Cameron, Bell, Nueces, Denton, Williamson, Galveston, Jefferson, Brazos, Midland, Ector, Grayson, Johnson, Guadalupe and Kaufman), New York City (all five boroughs), Los Angeles County, San Francisco, the City of Boston, Denver, Connecticut (statewide, by town), Sacramento County (CA), DeKalb County (GA), Marion County (IN), Oakland County (MI), Wake County (NC), and Allegheny County (PA)<!-- /hosted:places --> (<!-- hosted:totals -->1,099,275 parcels in 87 counties<!-- /hosted:totals -->). <!-- hosted:withheld -->Tarrant County is not served by the hosted registry while the publisher's terms for AI use are unclear.<!-- /hosted:withheld --> Every other region needs a self-hosted FactLot with a registry file. Cook County, Florida, Fulton,
  Maricopa, Wayne, Fairfax, King and much of California wait on a licence decision, a form or a
  purchase. Several public files omit owner names (Maryland, Utah, Los Angeles, San Francisco); zoning, recorded sales, deeds and mortgages,
  energy benchmarks and CMBS loan data only for some metros ([coverage](docs/registry/coverage.md)); no tenant rosters. See
  [the registry](docs/registry/README.md) and the [source catalog](docs/registry/sources/README.md).
- **One rules pack**, the Texas property-tax protest deadline, verified against the official
  statute text. Other jurisdictions follow only after a person verifies them.
- **Lease ingestion is a prototype**: deterministic quote-on-page and value-in-quote checks, OCR
  for scanned pages through a pluggable backend, but no published accuracy number yet.
- **No SOC 2 report yet.** The hosted service keeps no request bodies (see the
  [privacy notice](https://factlot.com/privacy)); for confidential documents, self-host FactLot so
  nothing leaves your network.
- **Hosted, but not yet on npm or PyPI.** The hosted endpoint at `https://api.factlot.com` serves
  the calculators, IDs, fact tools, reports and registry lookups for the regions above (free at 60
  requests a minute); registry regions not hosted need a self-hosted copy with a registry file. To run it yourself, install from the
  [v0.10.1 release](https://github.com/factlot/factlot/releases/tag/v0.10.1), from git, from
  source, or with Docker ([getting started](docs/getting-started.md)).

## Connect FactLot to any AI platform

| Platform                                      | How to connect                                                                                                                                                                                                                                  |
| --------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Claude**                                    | Add a custom connector with `https://api.factlot.com/mcp`, install the one-click Desktop extension (`factlot-0.10.1.mcpb`), use Claude Code, or call it from the Claude API                                                                     |
| **ChatGPT and OpenAI**                        | Create a ChatGPT app in developer mode (`search`/`fetch` make deep research work), import `/openapi-3.0.json` (the curated subset of at most 30 operations) as a Custom GPT Action, use the Responses API's remote MCP, or use function calling |
| **Google Gemini**                             | Use Gemini API function declarations, Gemini CLI over MCP, or Vertex AI                                                                                                                                                                         |
| **Microsoft Copilot**                         | Add an MCP tool in Copilot Studio, use the Power Platform connector, or build a Microsoft 365 API plugin                                                                                                                                        |
| **Amazon Bedrock**                            | Use the Converse API `toolConfig`, or a Bedrock Agents action group backed by the Lambda handler                                                                                                                                                |
| **Mistral, xAI, Llama, DeepSeek, and others** | Use OpenAI-compatible function calling or MCP clients                                                                                                                                                                                           |

Every surface serves the same tools, generated from one catalog. See **[connectors/](connectors/README.md)**.

## Quick start: use FactLot from an agent

`@factlot/mcp` is published on npm (`npx -y @factlot/mcp`, Node.js 22.6+); the Python SDK installs
from git and is not on PyPI yet. You can also run the stdio MCP server from a standalone GitHub
release tarball, from a local clone, or in Docker. On every release tag the release workflows
install each release file the way a user would and test it, and test the Docker image; the last
hand-run pass over every install path was made on version 0.1.0
([install verification](docs/install-verification.md) says what it covered).

```bash
# From npm (live): runs the local stdio MCP server with no network calls
claude mcp add factlot -- npx -y @factlot/mcp

# From a clone
git clone https://github.com/factlot/factlot.git && cd factlot
npm install && npm run build
claude mcp add factlot -- node "$PWD/packages/mcp/dist/bin.js"

# Remote connector (Streamable HTTP MCP at /mcp, REST at /v1, OpenAPI)
docker run --rm -p 8787:8787 ghcr.io/factlot/factlot:0.10.1
```

Claude Desktop users can install `factlot-0.10.1.mcpb` from the
[release](https://github.com/factlot/factlot/releases). For any other MCP client, use the
same command in its config:

```json
{
  "mcpServers": {
    "factlot": {
      "command": "node",
      "args": ["/absolute/path/to/factlot/packages/mcp/dist/bin.js"]
    }
  }
}
```

[Getting started](docs/getting-started.md) has every option, including the TypeScript libraries
as release tarballs.

The server provides these tools:

- **Calculators:** `calc_rent_schedule`, `calc_net_effective_rent`, `calc_compare_proposals`,
  `calc_multifamily_rent_roll`, `calc_percentage_rent`, `calc_cam_reconciliation`,
  `calc_cam_reconciliation_batch`, `calc_capex_recovery`, `calc_debt_sizing`,
  `calc_lease_remeasurement_asc842`, `calc_prepayment_and_defeasance`, `calc_walt`, `calc_npv`,
  `calc_irr`, `calc_lease_vs_own`, `calc_renew_vs_relocate`, `calc_hotel_metrics`,
  `calc_dcf_pro_forma`, `calc_direct_cap`, `calc_amortization_schedule`, `calc_equity_waterfall`,
  `calc_exchange_1031`, `calc_critical_dates`, `calc_reconcile_dcf`, `calc_reconcile_cam`,
  `calc_tx_unequal_appraisal`
- **Rules:** `rules_tx_property_tax_protest_deadline`, `rules_tx_property_tax_protest_deadline_batch`
- **IDs and facts:** `id_parcel`, `id_entity`, `id_space`, `id_building`, `id_document`,
  `id_parse`, `fact_validate`, `fact_package_create`, `fact_package_verify`, `fact_package_send`, `fact_package_status`, `audit_expense_statement`, `audit_expense_portfolio`, `estoppel_prepare`, `rent_roll_certify`, `lease_comp_validate`
- **Documents:** `doc_verify_facts`, `doc_abstract_lease`, `doc_compare`, `doc_verify_claim`,
  `doc_spread_statement`, `doc_check_use_conflict`, `doc_predicates`
- **Reports** (hosted only, every plan: 3 a month free per IP address, 50 on Pro, 1,000 on Team):
  `report_create` builds an XLSX, PDF or ICS file from a tool result, by code with no model, and
  returns a download link that works 24 hours ([docs/reports.md](docs/reports.md))
- **Discovery:** `search`, `fetch`, `schema_get`
- **Registry** (hosted for the regions `registry_coverage` lists, and on a self-hosted FactLot when
  `FACTLOT_REGISTRY_DB` points at a registry file): `registry_get`, `registry_resolve_parcel`,
  `registry_resolve_external`, `registry_search_address`, `registry_search_entities`,
  `registry_owned_by`, `registry_recorded_facts` (every recorded sale and document of a parcel),
  `registry_coverage`, `registry_lookup_batch` (up to 50 parcels by URN,
  account number or address), `registry_tx_equity_candidates`,
  `registry_tx_equity_candidates_batch`
- **MCP resources and prompts** (hosted and local servers;
  no key, no registry lookup): `factlot://coverage`,
  `factlot://sources`, `factlot://markets`, `factlot://schemas/tools`, `factlot://schemas/fact`,
  `factlot://spec/id`, `factlot://plans`; prompts `property_owner`, `owner_portfolio`,
  `parcel_value_history`, `tx_unequal_appraisal_candidates`, `lease_abstract_check`, `expense_statement_audit`, `expense_portfolio_audit`, `estoppel_certificate`, `rent_roll_certification`, `deal_math`
  ([docs/agents.md](docs/agents.md#mcp-resources-and-prompts))

## Quick start: Python agents

```bash
pip install "git+https://github.com/factlot/factlot.git@v0.10.1#subdirectory=python"
```

```python
import factlot

tools = factlot.anthropic_tools()  # or factlot.openai_tools(); pass these to your model
# When the model calls a tool, run it by name with the model's arguments:
result = factlot.run_tool("calc_npv", {"cash_flows": [-1000, 600, 600], "rate": 0.08})
result["value"]["npv"]  # 69.96
```

The Python SDK has no dependencies and passes the same [conformance vectors](spec) as the
TypeScript packages. A differential test runs random inputs through both SDKs in CI and fails on
any difference, down to the last digit. See [python/README.md](python/README.md).

## Quick start: use the libraries

```ts
import { debtSizing } from "@factlot/calc";
import { parcelId } from "@factlot/id";

const loan = debtSizing({
  noi: 1_000_000,
  value: 15_000_000,
  rate_annual: 0.06,
  amortization_years: 30,
  max_ltv: 0.65,
  min_dscr: 1.25,
  min_debt_yield: 0.09,
});
loan.value.max_loan; // 9750000
loan.value.binding_constraint; // "ltv"
loan.steps; // every intermediate value, with formulas
loan.formula; // { id: "calc.debt_sizing", version: 4 }

parcelId({ stateFips: "06", countyFips: "037", apn: "5432-001-012" });
// { kind: "parcel", urn: "fl:parcel:us-06037:5432001012", short: "flp_..." }
```

## Develop

This requires Node.js 22.6 or newer.

```bash
npm install
npm run check   # lint, format check, typecheck, tests, build
```

## Coming soon: the FactLot Platform

This open-source repository is the canonical fact, calculation, ID, and verification backbone
powering the unified **FactLot Platform** (rolling out in Greater Houston):

- **Custom-Domain Brokerage Sites & Deal OS (Houston Preview):** Institutional brokerage websites
  on custom domains backed by physically isolated public views, Kanban deal pipelines, annual
  commission cap waterfalls, and human-approved AI drafts.
- **Commercial Owner Asset OS & Rent Ledger (Houston Preview):** Live county appraisal roll sync,
  certified integer-cent rent rolls, deterministic WALT and CAM reconciliation, Texas Tax Code
  §41.44 protest control, and one-click broker mandate handoff.
- **Wave 2 Roadmap (Coming Soon):** Living Property & Portfolio Brain, Voice-First Mobile Field
  Intake, Instant Lender & Title Reliance APIs, National 50-State AI-Cleared Coverage, and
  Permissioned Off-Market AI Matching.

For Houston early access or brokerage onboarding, email `contact@factlot.com`.

## License

FactLot is open source and fully self-hostable, which matters when leases are confidential.

- **Platform:** calculators, IDs, rules, the MCP server, the remote connector, and the ingest and
  registry code are licensed under [Apache-2.0](LICENSE).
- **Schema and SDKs:** `@factlot/schema`, `@factlot/tools` and the client SDKs are licensed under MIT.
- **Hosted service:** [api.factlot.com](https://api.factlot.com/) runs the same open-source code,
  free at 60 requests a minute, with [paid plans](https://factlot.com/pricing/) for higher limits.

## Docs

- [Getting started](docs/getting-started.md) · [Install verification](docs/install-verification.md)
- [Agent guide: which tool to call when](docs/agents.md) · [llms.txt](llms.txt)
- [Document verification](docs/document-verification.md) · [Lease ingestion](docs/ingest.md) · [Lease comps](docs/lease-comps.md)
- [Rules packs](docs/rules.md) · [Registry](docs/registry/README.md) · [Coverage](docs/registry/coverage.md) · [Rights](docs/registry/rights.md)
- [FactLot ID specification](docs/id-spec.md) · [Fact model: provenance and rights](docs/fact-model.md)
- [Customer documents policy](docs/customer-documents.md) · [Privacy](https://factlot.com/privacy) · [Terms](https://factlot.com/terms)
- [Changelog](CHANGELOG.md) · [Contributing](CONTRIBUTING.md) · [Security](SECURITY.md)

"FactLot" and the FactLot logo are trademarks of their owner. The open-source licenses
cover the code, not the name.
