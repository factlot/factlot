# FactLot plugin for Claude Code

Commercial real estate skills that call audited, deterministic calculators instead of letting the model do the arithmetic. The plugin registers the free hosted [FactLot MCP server](../../README.md) and adds twelve skills that know which tool to call, what inputs to collect (with units), and how to report the answer: the tool's value, the formula ID, and every warning.

## Claude Code plugin

```text
/plugin marketplace add factlot/factlot
/plugin install factlot@factlot
```

Then restart the session or run `/reload-plugins`. Skills are namespaced, so you can run one directly (for example `/factlot:cre-loan-sizing`) or just describe the task and Claude picks the skill from its description.

From a shell: `claude plugin marketplace add factlot/factlot` then `claude plugin install factlot@factlot`.

## Skills

| Skill                             | Use it for                                                                                                                                                                                                                                                                                                    | Tools                                                                                                     |
| --------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| `cre-loan-sizing`                 | Max loan under LTV, DSCR, and debt yield; amortization schedules                                                                                                                                                                                                                                              | `calc_debt_sizing`, `calc_amortization_schedule`                                                          |
| `lease-economics`                 | Rent schedules, net effective rent, ranking lease proposals                                                                                                                                                                                                                                                   | `calc_rent_schedule`, `calc_net_effective_rent`, `calc_compare_proposals`                                 |
| `cam-reconciliation`              | CAM and opex true-ups with caps, gross-up, base year; percentage rent; batch CAM for every tenant; capital expenditure recovery                                                                                                                                                                               | `calc_cam_reconciliation`, `calc_percentage_rent`, `calc_cam_reconciliation_batch`, `calc_capex_recovery` |
| `multifamily-rent-roll`           | Rent roll GPR, loss to lease, concessions, occupancy, expirations                                                                                                                                                                                                                                             | `calc_multifamily_rent_roll`                                                                              |
| `lease-accounting-asc842`         | Lessee lease remeasurement: liability, ROU asset, amortization                                                                                                                                                                                                                                                | `calc_lease_remeasurement_asc842`                                                                         |
| `lease-vs-own-and-renewals`       | Lease vs buy, renew vs relocate, WALT                                                                                                                                                                                                                                                                         | `calc_lease_vs_own`, `calc_renew_vs_relocate`, `calc_walt`                                                |
| `investment-returns`              | IRR, NPV, prepayment premium, yield maintenance, defeasance                                                                                                                                                                                                                                                   | `calc_irr`, `calc_npv`, `calc_prepayment_and_defeasance`                                                  |
| `cre-valuation`                   | DCF from a rent roll, direct cap, LP/GP waterfall                                                                                                                                                                                                                                                             | `calc_dcf_pro_forma`, `calc_direct_cap`, `calc_equity_waterfall`                                          |
| `exchange-1031`                   | 1031 deadlines, identification rules, boot (not tax advice)                                                                                                                                                                                                                                                   | `calc_exchange_1031`                                                                                      |
| `hotel-metrics`                   | Occupancy, ADR, RevPAR, GOP, EBITDA, NOI (USALI style)                                                                                                                                                                                                                                                        | `calc_hotel_metrics`                                                                                      |
| `tx-property-tax-protest`         | Texas ARB protest filing deadline                                                                                                                                                                                                                                                                             | `rules_tx_property_tax_protest_deadline`                                                                  |
| `tx-unequal-appraisal-arithmetic` | The arithmetic of Tax Code §41.43(b)(3) and §42.26(a)(3) on comparables and adjustments you or your consultant choose, the filing-deadline rule, candidate parcels from the appraisal roll, and a cited workbook. Not an appraisal or an opinion of value, and not a substitute for the advice of an attorney | `calc_tx_unequal_appraisal`, `registry_tx_equity_candidates`, `fact_package_create`                       |

The two Texas skills, `tx-property-tax-protest` and `tx-unequal-appraisal-arithmetic`: FactLot is software. It is not a property tax consultant under Texas Occupations Code chapter 1152, does not prepare, file or advise on protests, and does not represent owners before an appraisal review board. If you provide property tax services to others for compensation, your own registration obligations apply.

Every skill follows the same rules: never compute the figures in-context, report the tool's value as returned, cite the formula ID (for example `calc.debt_sizing@4`), and surface every warning. The MCP server also exposes the ID tools (`id_parcel`, `id_entity`, `id_space`, `id_document`, `id_parse`), `fact_validate`, `search`, `fetch`, and `schema_get`.

## How it connects

`.mcp.json` registers one remote server, `factlot`, at `https://api.factlot.com/mcp` (Streamable HTTP). It is free, needs no key, and is limited to 60 requests per minute. In Claude Code its tools appear as `mcp__plugin_factlot_factlot__<tool>`.

### What the server's tools can do (read-only vs. sending external records)

In plain terms, here is every action the hosted MCP server (`https://api.factlot.com/mcp`) can and cannot take:

- **Send (`fact_package_send`):** Can send a verified fact package (a CAM expense audit, tenant estoppel, or rent roll certification) to an external counterparty through the FactLot Record, creating a persistent exchange link that cannot be recalled once sent. It requires explicit confirmation (`confirm: true`) and deletes or overwrites nothing. `fact_package_status` reads counterparty responses from the FactLot Record.
- **Create downloadable files (`report_create`):** Generates a downloadable PDF/Excel workbook report on `api.factlot.com` (counted against the IP/account monthly report quota).
- **Read-only tools (all other tools):** Every calculator (`calc_*`), parcel/entity registry lookup (`registry_*`), ID helper (`id_*`), Texas deadline rule (`rules_*`), lease verification (`doc_*`), lease comp search (`lease_comp_*`), audit/estoppel/rent-roll preparation (`audit_*`, `estoppel_prepare`, `rent_roll_certify`), usage readout (`account_status`, `account_usage`), and reference tool (`search`, `fetch`, `schema_get`) is strictly read-only.
- **No delete, publish, pay, or access-change tools:** No tool on the FactLot MCP server deletes records, publishes public content without your action, charges money or initiates payments, or modifies account permissions, credentials, or API access.

- **Data leaves your machine.** Each tool call sends its arguments (rents, NOI, loan terms, and so on) to `api.factlot.com`. If that is a problem, run the local server instead: `claude mcp add --scope user factlot -- npx -y https://github.com/factlot/factlot/releases/download/v0.11.0/factlot-mcp-standalone-0.11.0.tgz` (Node 22.6 or newer, no network calls), and disable the plugin's hosted server in `/mcp`.
- **No MCP?** The same calculators are plain REST: `POST https://api.factlot.com/v1/calc/<name>`. `GET https://api.factlot.com/v1/tools` lists them with their input schemas.

## Using a paid key

The plugin's server is keyless and cannot carry your key (Claude Code sends an unset `${VAR}` in a plugin's `.mcp.json` header as literal text, so the plugin ships no header). Add your own server under the same name, `factlot`, at user scope:

```bash
claude mcp add --scope user --transport http factlot https://api.factlot.com/mcp --header "Authorization: Bearer <key>"
```

The skills call tools by name (`calc_debt_sizing`, `registry_tx_equity_candidates`, and so on), and your `factlot` server has the same tools, so they work unchanged and the plugin's server is not needed. Claude Code treats a plugin server that points at the same URL as an enabled server of yours as a duplicate and skips it. Run `/mcp` to check: if the plugin's `factlot` server is still listed and connected, turn it off there (the plugin and its skills stay installed). Your tools then appear as `mcp__factlot__<tool>` instead of `mcp__plugin_factlot_factlot__<tool>`.

## Verify the worked examples

Each skill's example arguments come from the repository's conformance vectors in [`spec/vectors`](../../spec/vectors) and were checked against the live API; the figures quoted in the skills match its responses.

## Layout

```text
.claude-plugin/marketplace.json     marketplace "factlot" (repository root)
plugins/factlot/.claude-plugin/plugin.json
plugins/factlot/.mcp.json
plugins/factlot/skills/<name>/SKILL.md
```

Validate with `claude plugin validate .` from the repository root and `claude plugin validate plugins/factlot`.

## License

Apache-2.0, like the rest of the repository.
