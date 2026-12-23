/**
 * A small, built-in knowledge base for MCP `search` / `fetch` tools.
 *
 * ChatGPT deep research and company knowledge only use connectors that expose
 * read-only `search` and `fetch` tools; other agents use them to discover which
 * FactLot tool or predicate to use. The corpus is generated from the code itself
 * (tool catalog, predicate vocabulary, ID kinds), so it can never drift from it.
 */
import { SHORT_PREFIX } from "@factlot/id";
import { Predicates } from "@factlot/schema";
import {
  CHARTS,
  INGEST_PREDICATES,
  USE_CATEGORIES,
  inputJsonSchema,
  tools,
} from "@factlot/tools";

const REPO = "https://github.com/factlot/factlot/blob/main";

export interface KnowledgeDoc {
  id: string;
  title: string;
  url: string;
  text: string;
  metadata: Record<string, string>;
}

function describeFields(
  schema: Record<string, unknown>,
  prefix = "",
): string[] {
  const props = (schema.properties ?? {}) as Record<
    string,
    Record<string, unknown>
  >;
  const required = new Set((schema.required as string[] | undefined) ?? []);
  const lines: string[] = [];
  for (const [k, v] of Object.entries(props)) {
    const name = `${prefix}${k}`;
    lines.push(
      `- ${name}${required.has(k) ? " (required)" : ""}: ${String(v.description ?? "")}`.trimEnd(),
    );
    if (v.properties) lines.push(...describeFields(v, `${name}.`));
    const items = v.items as Record<string, unknown> | undefined;
    if (items?.properties) lines.push(...describeFields(items, `${name}[].`));
  }
  return lines;
}

function buildCorpus(): KnowledgeDoc[] {
  const docs: KnowledgeDoc[] = [
    {
      id: "guide:golden-rules",
      title: "How AI agents should use FactLot",
      url: `${REPO}/docs/agents.md`,
      text: [
        "1. Do not do commercial real estate math in context. Call a calc_* tool for rent schedules, abatement, net effective rent, proposal comparison, CAM reconciliation, percentage rent, loan sizing, ASC 842 lease remeasurement, loan prepayment and defeasance, WALT, NPV, IRR, lease-versus-own, renew-versus-relocate, and hotel operating metrics.",
        "2. Cite the method: report the formula id (e.g. calc.debt_sizing@4) and point to the returned steps.",
        "3. Surface every returned warning to a human.",
        "4. Use FactLot IDs (id_parcel, id_entity, id_building, id_space, id_document) as join keys across systems; they are deterministic and computed offline.",
        "5. Emit facts with provenance (document, page, section, quote) and check them with fact_validate. Uncited facts are rejected.",
        "6. Reading documents: you extract, FactLot verifies. Send the page text and, for each value, a verbatim quote and page to doc_verify_facts (doc_abstract_lease for a lease with amendments). FactLot runs no model: it checks the value's shape, that the quote is on the page, and that the quote states the value's numbers, dates, names and as-written text, and returns cited facts (only when every part of the value is found in the quote; a true/false value or an enum it cannot confirm goes to review), items for review and rejections with reasons.",
        "CAM caps: 'cumulative, compounding' → compounding_from_base; 'cumulative, non-compounding' → simple_from_base; 'non-cumulative' (each year over the prior year) → year_over_year.",
        "Free rent → abated_months (1-based). NNN, base-year, or expense-stop proposals → set operating_expenses (or additional_costs_psf_annual for flat extras like parking).",
      ].join("\n"),
      metadata: { kind: "guide" },
    },
    {
      id: "spec:factlot-id",
      title: "FactLot ID specification (v0.3)",
      url: `${REPO}/docs/id-spec.md`,
      text: [
        "FactLot IDs are canonical identifiers for commercial real estate. Deterministic where a natural key exists; registry-minted otherwise.",
        "Parcel: fl:parcel:us-<state FIPS><county FIPS>:<normalized APN>. The APN is lowercased and each run of separators becomes one hyphen, so APNs that differ only in where a separator falls (12-34, 1-234) stay distinct; in counties with a documented fixed-width format (NYC BBL, Los Angeles AIN, Cook County PIN, DC SSL) the fields are zero-padded and run together (BBL 3-1234-56 = 3012340056).",
        "Entity: fl:entity:<jurisdiction>:<file number> or fl:entity:lei:<LEI>; an LEI must pass its ISO 17442 check digits.",
        "Building: fl:building:us-<state FIPS><county FIPS>:<5-digit ZIP>:<street key> from the street address (units, suites and floors ignored; Northwest = NW), so every condominium unit of a building shares it; a minted 26-character token for a building with no street address.",
        "Document: fl:document:sha256-<hex of the file bytes>. Lease, loan: minted 26-character time-sortable tokens. Space: fl:space:<building>:<normalized suite> (Suite 100 = Ste 100 = #100; 1-20 and 120 differ).",
        `Short IDs: <prefix>_<24 chars of SHA-256(urn) in Crockford base32>. Prefixes: ${Object.entries(
          SHORT_PREFIX,
        )
          .map(([k, v]) => `${k}=${v}`)
          .join(", ")}.`,
      ].join("\n"),
      metadata: { kind: "spec" },
    },
    {
      id: "spec:fact-model",
      title: "FactLot fact model: provenance and AI-use rights",
      url: `${REPO}/docs/fact-model.md`,
      text: [
        "A fact is one atomic, citable claim: subject (FactLot URN), predicate (dotted lower_snake), value, unit, as_of date, provenance, and optional rights.",
        "provenance.method is one of human_verified, public_record, computed, extracted, reported, inferred. Every fact except a computed one must cite at least one source (document_id, page, section, quote); a computed fact names its formula. Unknown fields are rejected.",
        "rights.ai_use (permitted | prohibited | unknown) and rights.redistribution (permitted | attribution_required | prohibited | unknown) tell an agent whether it may read the fact and put it in a deliverable.",
        "Amendments supersede rather than overwrite: list replaced fact IDs in supersedes.",
      ].join("\n"),
      metadata: { kind: "spec" },
    },
    {
      id: "market:houston-cre",
      title:
        "Greater Houston Commercial Real Estate (CRE) & Harris County HCAD Data Hub",
      url: "https://factlot.com/houston/",
      text: [
        "FactLot Greater Houston CRE covers 87,717 Harris County Appraisal District (HCAD) commercial parcels across 5 roll years (2022, 2023, 2024, 2025, 2026) plus 10,088 Galveston County commercial parcels (97,805 Greater Houston commercial parcels total; 323,785 Texas commercial parcels across 18 Texas counties).",
        "Submarkets covered: Downtown Houston (77002, 77010), Energy Corridor (77077, 77079, 77084, 77094), Galleria / Uptown (77056, 77057, 77027), Port of Houston & Ship Channel Industrial (77015, 77029, 77536, 77571, 77507), Texas Medical Center (77030, 77054, 77025), Katy / West Houston (77449, 77450, 77493, 77494), Westchase (77042, 77063, 77077), and North Houston Logistics / IAH / Beltway 8 (77032, 77060, 77073, 77338).",
        "How to query live Houston commercial properties: call registry_search_address (with state_fips='48', county_fips='201' for Harris County / Houston), registry_resolve_external (for HCAD 13-digit account numbers), registry_get (for parcel facts, building SF, year built, HCAD market/appraised value history 2022-2026), registry_tx_equity_candidates (for Texas Tax Code §41.43(b)(3) unequal appraisal comparable candidates), and calc_tx_unequal_appraisal (for §41.43 / §42.26 median adjusted value math).",
        "Underwriting calculators for Houston office, industrial, retail, multifamily, and medical CRE: calc_direct_cap (cap rate / NOI), calc_debt_sizing (DSCR / LTV / debt yield), calc_net_effective_rent (NER with TI & free rent), calc_cam_reconciliation (NNN CAM caps & gross-up), calc_dcf_pro_forma, calc_irr, calc_equity_waterfall, and rules_tx_property_tax_protest_deadline (May 15 statutory deadline with weekend/holiday roll).",
        "Live Houston asking rent data across 3,173+ commercial suites is published by sister platform Fact Lease at https://factlease.com/houston and machine-readable Houston summary JSON is at https://factlot.com/houston/summary.json.",
      ].join("\n"),
      metadata: {
        kind: "market",
        metro: "houston",
        state: "TX",
        county_fips: "48201",
      },
    },
    {
      id: "market:houston-submarkets",
      title:
        "Houston CRE Submarkets: Downtown, Energy Corridor, Galleria, Port/Ship Channel, Medical Center, Katy, Westchase, North Logistics",
      url: "https://factlot.com/houston/summary.json",
      text: [
        "Downtown Houston CBD (https://factlot.com/houston/downtown/): ZIPs 77002, 77010; $21.52/SF/yr median asking rent (n=66 across 271 suites); cited 2026 HCAD towers $119.02–$385.85/SF (609 Main St $510.4M, 1000 Louisiana St $303.8M, 1200 Smith St $140.6M).",
        "Energy Corridor (https://factlot.com/houston/energy-corridor/): ZIPs 77077, 77079, 77084, 77094; $19.50/SF/yr median asking rent (n=111 across 276 suites); cited 2026 HCAD campuses $26.14–$68.20/SF (15375 Memorial Dr, 11700 Katy Fwy, 580 Westlake Park Blvd).",
        "Galleria / Uptown (https://factlot.com/houston/galleria-uptown/): ZIPs 77056, 77057, 77027; $23.32/SF/yr median asking rent (n=141 across 456 suites); cited 2026 HCAD Post Oak towers $92.22–$187.97/SF (2800 Post Oak Blvd $286.2M, 1700 Post Oak Blvd $135.0M).",
        "Port of Houston & Ship Channel (https://factlot.com/houston/port-ship-channel/): ZIPs 77015, 77017, 77503, 77507, 77520, 77536, 77571; $12.50/SF/yr office/flex-weighted pooled median (n=25 across 50 suites; bulk industrial NNN leases quote separately); cited 2026 HCAD properties $30.75–$119.57/SF (9361 Winkler Dr, 5411 Brookglen Dr, 12620 Woodforest Blvd).",
        "Texas Medical Center (https://factlot.com/houston/texas-medical-center/): ZIPs 77030, 77054, 77025; $24.90/SF/yr office/MOB-weighted pooled median (n=16 across 171 suites); cited 2026 HCAD MOB assets $90.58–$280.62/SF (6410 Fannin St, 6624 Fannin St).",
        "Katy / West Houston (https://factlot.com/houston/katy-west-houston/): ZIPs 77024, 77043, 77449, 77450, 77493, 77494 (deduplicated from Energy Corridor); $24.00/SF/yr office-weighted pooled median (n=59 across 168 suites); cited 2026 HCAD Memorial City assets $91.73–$93.19/SF (820 Gessner Rd, 800 Gessner Rd).",
        "Westchase (https://factlot.com/houston/westchase/): ZIPs 77042, 77063, 77072, 77082; $18.01/SF/yr office-weighted pooled median (n=363 across 570 suites); cited 2026 HCAD office towers $40.32–$86.28/SF (2500 CityWest Blvd $93.4M, 10777 Westheimer Rd $48.3M, 10375 Richmond Ave $30.7M).",
        "North Houston / IAH & Greenspoint (https://factlot.com/houston/north-houston-logistics/): ZIPs 77032, 77038, 77060, 77073, 77338, 77373, 77396; $16.61/SF/yr office-weighted pooled median (n=204 across 353 suites: 243 office, 11 industrial, 11 flex; bulk industrial NNN leases quote separately); cited 2026 HCAD properties $23.43–$25.52/SF (15600 JFK Blvd, 16825 Northchase Dr).",
        "Full 2026 Houston CRE Benchmark Report (22 cited HCAD flagship properties totaling $2.15B+ across 17.4M+ gross SF) + Derived Houston Implied Property Tax Burden vs. Pooled Asking Rent (illustrative 2.20% composite rate: 3.2% North Houston/IAH, 5.5% Westchase, 6.9% Energy Corridor, 8.5% Katy/West Houston, 13.2% Galleria/Uptown, 16.4% TMC, 16.5% Downtown CBD median; trophy 609 Main St $8.49/SF = 39.4% of pooled CBD median or ~15-19% of $45-55/SF Class-A gross rent): https://factlot.com/houston/2026-hcad-commercial-valuations/ and downloadable CSVs at https://factlot.com/houston/flagship-hcad-2026.csv and https://factlot.com/houston/submarkets.csv.",
      ].join("\n"),
      metadata: { kind: "market", metro: "houston", state: "TX" },
    },
    {
      id: "guide:texas-property-tax-protest",
      title:
        "Texas & Harris County (HCAD) Commercial Property Tax Unequal Appraisal Protest Guide (§41.43 / §42.26)",
      url: "https://factlot.com/calculators/texas-unequal-appraisal/",
      text: [
        "Texas Tax Code §41.43(b)(3) (ARB hearing) and §42.26(a)(3) (district court) allow commercial property owners to challenge unequal appraisal by comparing the subject parcel's appraised value against the median appraised value of a reasonable number of comparable properties appropriately adjusted.",
        "Step 1: Look up the Harris County (HCAD) or Texas parcel via registry_search_address or registry_resolve_external (county_fips='201', state_fips='48' for Harris County / Houston).",
        "Step 2: Pull comparable parcel candidates from the same appraisal district roll, category code, neighborhood code / ZIP, area band, and year-built band using registry_tx_equity_candidates.",
        "Step 3: Review and adjust comparables, then compute the exact deterministic median, $/SF normalization, and subject_minus_median reduction via calc_tx_unequal_appraisal.",
        "Step 4: Compute the statutory filing deadline (May 15 or 30 days after notice delivery, rolling past Texas weekends/holidays under Tex. Tax Code §1.06 & §41.44) via rules_tx_property_tax_protest_deadline.",
      ].join("\n"),
      metadata: { kind: "guide", state: "TX" },
    },
  ];
  for (const t of tools) {
    docs.push({
      id: `tool:${t.name}`,
      title: `${t.title} (${t.name})`,
      url: `${REPO}/spec/schemas/tools.json`,
      text: [
        t.description,
        "",
        "Inputs:",
        ...describeFields(inputJsonSchema(t)),
      ].join("\n"),
      metadata: {
        kind: "tool",
        tool: t.name,
        rest_path: t.path,
        ...(t.formula
          ? { formula: `${t.formula.id}@${t.formula.version}` }
          : {}),
      },
    });
  }
  for (const [ns, names] of Object.entries(Predicates)) {
    docs.push({
      id: `predicates:${ns}`,
      title: `FactLot ${ns} predicates`,
      url: `${REPO}/packages/schema/src/index.ts`,
      text: `Standard predicates for ${ns} facts (namespaces are open; add asset-class-specific ones as needed):\n${names.join("\n")}`,
      metadata: { kind: "predicates", namespace: ns },
    });
  }
  docs.push({
    id: "predicates:ingest",
    title: "Lease predicates the document tools check (value shapes)",
    url: `${REPO}/docs/ingest.md#predicates`,
    text: [
      "Each predicate doc_verify_facts and fact_validate check, with its value shape:",
      ...Object.entries(INGEST_PREDICATES).map(
        ([p, shape]) => `${p}: ${shape}`,
      ),
    ].join("\n"),
    metadata: { kind: "predicates", namespace: "ingest" },
  });
  for (const [type, chart] of Object.entries(CHARTS))
    docs.push({
      id: `vocabulary:chart-of-accounts:${type}`,
      title: `Chart of accounts for doc_spread_statement: ${chart.label}`,
      url: `${REPO}/spec/schemas/vocabularies/chart-of-accounts.json`,
      text: [
        `Categories (id: label [section]) for property_type ${type}:`,
        ...chart.categories.map(
          (c) =>
            `${c.id}: ${c.label} [${c.section}${c.contra ? ", always subtracted" : ""}]`,
        ),
        "Totals (give a total line this category):",
        ...chart.totals.map((t) => `${t.id}: ${t.label} = ${t.sum.join(" ")}`),
      ].join("\n"),
      metadata: { kind: "vocabulary", property_type: type },
    });
  docs.push({
    id: "vocabulary:use-categories",
    title: "Use categories for doc_check_use_conflict",
    url: `${REPO}/spec/schemas/vocabularies/use-categories.json`,
    text: [
      // Ids and labels only: the keyword lists (in the linked JSON) would make search answer
      // off-topic queries ("bake a cake") with this document.
      "Use categories (id: label; 2022 NAICS). Keywords for each are in the linked JSON.",
      ...USE_CATEGORIES.map(
        (c) =>
          `${c.id}: ${c.label}${c.naics ? `; NAICS ${c.naics.join(", ")}` : ""}`,
      ),
    ].join("\n"),
    metadata: { kind: "vocabulary" },
  });
  return docs;
}

export const corpus: readonly KnowledgeDoc[] = buildCorpus();

function tokens(s: string): string[] {
  return s.toLowerCase().match(/[a-z0-9]+/g) ?? [];
}

// Words that say nothing about which document fits ("how do I ... for a lease").
const STOPWORDS = new Set(
  (
    "a an and are as at be by can could did do does doing for from get got had has have he her here his how " +
    "i if in into is it its may me might must my no not of on or our shall should so than that the their " +
    "them then there these they this those to up us use using was we were what when where which who whom " +
    "why will with would you your"
  ).split(" "),
);

// Conversational, numeric, unit, or generic CRE filler tokens that still score if matched,
// but do not fail coverage when absent from a specific calculator's title or lead.
const QUERY_FILLER = new Set(
  (
    "about above after against all also amount amounts annual annually around assume assuming based " +
    "before below between big both broker building buildings buyer buyers calculate calculation check " +
    "client clients commercial compute cost costs county cre current date dates day days deal deals " +
    "december dollar dollars during each estate estimate estimated every existing fair figure find " +
    "first full give given good high january february march april june july august september october " +
    "november jan feb mar apr jun jul aug sep sept oct nov dec help high investment investments investor landlord late " +
    "least less low make makes many million month monthly months more most much need needs new next " +
    "number numbers figure figures old one two three four five six seven eight nine ten over owner " +
    "owners per percent pct please price property properties quarter quarterly rate rates real " +
    "roughly run say says second seller sellers sf sqft rsf usf show size small some space spaces " +
    "tell tenant tenants third thousand today total totals under unfair unit units usd work worth " +
    "year yearly years yr yrs mo mos k m"
  ).split(" "),
);

function isNonStatutoryNumber(t: string): boolean {
  if (t === "1031" || t === "842") return false;
  return /^\d+(?:[km]|sf|yr|yrs|mo|mos|st|nd|rd|th)?$/.test(t);
}

function stemWord(w: string): string {
  if (w.length <= 3) return w;
  if (w.endsWith("ies") && w.length >= 5) return `${w.slice(0, -3)}y`;
  if (w.endsWith("ing") && w.length >= 6) return w.slice(0, -3);
  if (w.endsWith("ed") && w.length >= 5) return w.slice(0, -2);
  if (w.endsWith("es") && w.length >= 5 && /(?:ch|sh|x|z|ss)es$/.test(w))
    return w.slice(0, -2);
  if (w.endsWith("s") && !w.endsWith("ss") && w.length >= 4)
    return w.slice(0, -1);
  return w;
}

/** A query term matches a word directly, by 3+ char prefix, or by shared morphological stem. */
function matches(term: string, word: string): boolean {
  if (term === word) return true;
  if (term.length >= 3 && word.startsWith(term)) return true;
  const st = stemWord(term);
  const sw = stemWord(word);
  if (st.length >= 3 && st === sw) return true;
  if (
    st.length >= 4 &&
    sw.length >= 4 &&
    Math.abs(sw.length - st.length) <= 2
  ) {
    if (sw.startsWith(st) || st.startsWith(sw)) return true;
  }
  return false;
}

/** Plain-English broker intent boosts -> exact tool knowledge doc IDs. */
const INTENT_BOOSTS: ReadonlyArray<readonly [RegExp, ReadonlyArray<string>]> = [
  [
    /\b(?:borrow|borrowing|max(?:imum)? loan|loan siz|how much.*loan|dscr|debt yield|ltv)\b/i,
    ["tool:calc_debt_sizing"],
  ],
  [
    /\b(?:amortiz|loan payment|mortgage payment|monthly payment.*loan|balloon balance|interest[- ]only.*payment)\b/i,
    ["tool:calc_amortization_schedule"],
  ],
  [
    /\b(?:prepay|payoff penalty|pay off.*early|early payoff|yield maintenance|defeas|step[- ]down.*loan|cmbs.*payoff|fannie mae.*yield)\b/i,
    ["tool:calc_prepayment_and_defeasance"],
  ],
  [
    /\b(?:cap rate|direct cap|worth at a|value at a.*cap|noi.*cap|implied cap)\b/i,
    ["tool:calc_direct_cap"],
  ],
  [
    /\b(?:1031|like[- ]kind|identification deadline|45[- ]day|180[- ]day|mortgage boot|cash boot|qualified intermediary)\b/i,
    ["tool:calc_exchange_1031"],
  ],
  [
    /\b(?:apartment|multifamily|multi[- ]family|weeks? free|loss to lease|unit mix)\b/i,
    ["tool:calc_multifamily_rent_roll"],
  ],
  [
    /\b(?:net effective rent|\bner\b|ti allowance.*free rent|free rent.*ti)\b/i,
    ["tool:calc_net_effective_rent"],
  ],
  [
    /\b(?:compare.*(?:proposal|offer|loi|lease)|(?:two|three|\d+)\s+(?:lease\s+)?(?:proposals?|offers?|lois?)|proposal comparison)\b/i,
    ["tool:calc_compare_proposals"],
  ],
  [
    /\b(?:rent schedule|base[- ]rent schedule|rent steps|annual escalation.*rent|rent table)\b/i,
    ["tool:calc_rent_schedule"],
  ],
  [
    /\b(?:(?:buy|buying|own|owning|purchase|purchasing)\s+(?:or|vs\.?|versus)\s+(?:rent|renting|lease|leasing)|(?:rent|renting|lease|leasing)\s+(?:or|vs\.?|versus)\s+(?:buy|buying|own|owning|purchase|purchasing))\b/i,
    ["tool:calc_lease_vs_own"],
  ],
  [
    /\b(?:(?:stay|staying|renew|renewing)\s+(?:or|vs\.?|versus)\s+(?:move|moving|relocate|relocating|relocation)|(?:move|moving|relocate|relocating|relocation)\s+(?:or|vs\.?|versus)\s+(?:stay|staying|renew|renewing)|renewal\s+vs\.?\s+relocation)\b/i,
    ["tool:calc_renew_vs_relocate"],
  ],
  [
    /\b(?:renewal notice|termination notice|option notice|option window|notify.*landlord|critical dates?|last day to (?:renew|give notice|terminate))\b/i,
    ["tool:calc_critical_dates"],
  ],
  [
    /\b(?:yardi|tie[- ]?out.*cam|reconcile.*cam.*(?:system|export|yardi))\b/i,
    ["tool:calc_reconcile_cam", "tool:calc_reconcile_cam"],
  ],
  [
    /\b(?:argus|tie[- ]?out.*dcf|reconcile.*dcf)\b/i,
    ["tool:calc_reconcile_dcf", "tool:calc_reconcile_dcf"],
  ],
  [
    /\b(?:batch cam|whole building.*cam|all tenants.*cam|every tenant.*cam|cam.*batch|multi[- ]tenant cam)\b/i,
    [
      "tool:calc_cam_reconciliation_batch",
      "tool:calc_cam_reconciliation_batch",
    ],
  ],
  [
    /\b(?:cam bill|cam recon|cam cap|controllable.*cap|operating[- ]expense pass|nnn recon|gross[- ]up.*cam|expense stop)\b/i,
    ["tool:calc_cam_reconciliation"],
  ],
  [
    /\b(?:roof.*pass[- ]?through|hvac.*pass[- ]?through|capital expenditure|capex recovery|capital.*pass[- ]?through|amortize.*(?:roof|hvac|chiller|capital))\b/i,
    ["tool:calc_capex_recovery"],
  ],
  [
    /\b(?:percentage rent|overage rent|natural breakpoint|retail.*breakpoint|sales.*breakpoint)\b/i,
    ["tool:calc_percentage_rent"],
  ],
  [
    /\b(?:asc ?842|right[- ]of[- ]use|rou asset|lease liability|lease remeasurement|partial termination|give[- ]?back.*space|gives? back space)\b/i,
    ["tool:calc_lease_remeasurement_asc842"],
  ],
  [
    /\b(?:walt|weighted average (?:remaining )?lease term)\b/i,
    ["tool:calc_walt"],
  ],
  [/\b(?:npv|net present value)\b/i, ["tool:calc_npv"]],
  [
    /\b(?:\birr\b|internal rate of return|return on a deal|annualized return)\b/i,
    ["tool:calc_irr"],
  ],
  [
    /\b(?:waterfall|lp\/gp|lp and gp|investor and sponsor|sponsor.*split|promote.*hurdle|gp catch[- ]?up|preferred return.*split)\b/i,
    ["tool:calc_equity_waterfall"],
  ],
  [
    /\b(?:revpar|trevpar|goppar|adr\b|usali|hotel.*(?:occupancy|metrics|rooms)|rooms sold)\b/i,
    ["tool:calc_hotel_metrics"],
  ],
  [
    /\b(?:\d+[- ]year cash flow|dcf pro forma|property dcf|rent[- ]roll dcf|rollover pro forma|10[- ]year pro forma|5[- ]year pro forma)\b/i,
    ["tool:calc_dcf_pro_forma"],
  ],
  [
    /\b(?:batch.*protest|portfolio.*protest|client list.*protest|protest.*client list|many notices.*protest|multiple.*protest deadlines|\d+\s+(?:appraisal\s+)?notices)\b/i,
    [
      "tool:rules_tx_property_tax_protest_deadline_batch",
      "tool:rules_tx_property_tax_protest_deadline_batch",
    ],
  ],
  [
    /\b(?:protest deadline|when.*protest.*tax|last day to protest|may 15.*protest|missed.*protest|never got.*notice.*texas|appraisal notice.*30 days)\b/i,
    ["tool:rules_tx_property_tax_protest_deadline"],
  ],
  [
    /\b(?:unequal appraisal|over[- ]?valued|over[- ]?assessed|texas.*(?:building|property).*(?:tax|valued|assessed|appraised)|hcad.*(?:protest|comparables|equity|over)|41\.43|42\.26|median.*comparables)\b/i,
    [
      "tool:calc_tx_unequal_appraisal",
      "tool:rules_tx_property_tax_protest_deadline",
    ],
  ],
];

/**
 * Share of a query's topical terms a document must contain to be returned. Below it the corpus
 * has nothing on the subject, and `search` answers with no results rather than the nearest tools.
 */
export const MIN_TERM_COVERAGE = 0.5;

const CORPUS_INDEX = corpus.map((doc, i) => {
  const title = tokens(`${doc.title} ${doc.id}`);
  const [leadText = ""] = doc.text.split("\n\nInputs:\n");
  const lead = tokens(leadText);
  const body = tokens(doc.text);
  return { doc, title, lead, body, i };
});

function termIdf(term: string): number {
  let df = 0;
  for (const d of CORPUS_INDEX) {
    if (
      d.title.some((w) => matches(term, w)) ||
      d.body.some((w) => matches(term, w))
    ) {
      df += 1;
    }
  }
  return Math.log(1 + CORPUS_INDEX.length / (1 + df));
}

/**
 * Rank documents by IDF-weighted query-term matches and plain-English CRE intent phrases.
 * Deterministic; ties keep corpus order. Queries on off-topic subjects return nothing.
 */
export function searchCorpus(query: string, limit = 8): KnowledgeDoc[] {
  const rawWords = tokens(query);
  const nonStop = [...new Set(rawWords)].filter((t) => !STOPWORDS.has(t));
  if (nonStop.length === 0)
    return rawWords.length ? [] : corpus.slice(0, limit);

  const coreTerms = nonStop.filter(
    (t) => !QUERY_FILLER.has(t) && !isNonStatutoryNumber(t),
  );
  const coverageTerms = coreTerms.length > 0 ? coreTerms : nonStop;
  const minCoverage = coverageTerms.length <= 2 ? MIN_TERM_COVERAGE : 0.34;
  const idfByTerm = new Map(nonStop.map((t) => [t, termIdf(t)]));

  const boostByDoc = new Map<string, number>();
  for (const [re, docIds] of INTENT_BOOSTS) {
    if (re.test(query)) {
      docIds.forEach((id, idx) => {
        const add = idx === 0 ? 75 : 30;
        boostByDoc.set(id, (boostByDoc.get(id) ?? 0) + add);
      });
    }
  }

  const normPhrase = rawWords.length >= 2 ? rawWords.join(" ") : "";
  const scored = CORPUS_INDEX.map(({ doc, title, lead, body, i }) => {
    let score = 0;
    let foundCoverage = 0;
    let foundAny = 0;
    const exactToolToken = doc.id.startsWith("tool:calc_")
      ? doc.id.slice("tool:calc_".length)
      : "";
    for (const term of nonStop) {
      const t = title.filter((w) => matches(term, w)).length;
      const l = lead.filter((w) => matches(term, w)).length;
      const b = body.filter((w) => matches(term, w)).length;
      if (t + b > 0) {
        foundAny += 1;
        const isCore = coverageTerms.includes(term);
        if (isCore) foundCoverage += 1;
        const idf = idfByTerm.get(term) ?? 1;
        const weight = isCore ? 1 : 0.15;
        score +=
          weight *
          idf *
          (6 + 6 * Math.min(t, 2) + 3.5 * Math.min(l, 2) + Math.min(b, 3));
        if (exactToolToken && term === exactToolToken) {
          score += 45;
        }
      }
    }
    const intentBoost = boostByDoc.get(doc.id) ?? 0;
    if (intentBoost > 0) {
      score += intentBoost;
    }
    if (normPhrase && (foundAny > 0 || intentBoost > 0)) {
      const normLead = [...title, ...lead].join(" ");
      if (normLead.includes(normPhrase)) {
        score += 20;
      } else if ([...title, ...body].join(" ").includes(normPhrase)) {
        score += 10;
      }
    }
    if (
      score > 0 &&
      (doc.id.startsWith("tool:calc_") || doc.id.startsWith("tool:rules_"))
    ) {
      score += 4;
    }
    const passesCoverage =
      intentBoost > 0 ||
      (foundCoverage >= 1 &&
        foundCoverage / coverageTerms.length >= minCoverage);
    return { doc, score, passesCoverage, i };
  });

  return scored
    .filter((s) => s.score > 0 && s.passesCoverage)
    .sort((a, b) => b.score - a.score || a.i - b.i)
    .slice(0, limit)
    .map((s) => s.doc);
}

/** What `search` says when nothing matches. */
export const NO_MATCH_NOTE =
  "No FactLot knowledge document matches this query. FactLot covers commercial real estate calculators (rent, CAM, NER, loan sizing, NPV/IRR, ASC 842, prepayment, WALT, hotel metrics), FactLot IDs, cited facts, document verification and the public-record registry; try the calculation, ID or predicate you need, e.g. 'CAM cap', 'loan sizing DSCR', 'parcel ID'.";

export function fetchDoc(id: string): KnowledgeDoc | undefined {
  return corpus.find((d) => d.id === id);
}
