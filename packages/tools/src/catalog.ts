/**
 * The FactLot tool catalog: one list of tools, with identical names, inputs, and
 * outputs on every surface (MCP, REST, OpenAPI, and each AI provider's function calling).
 */
import { AsyncLocalStorage } from "node:async_hooks";

import { ATTESTED_TOOLS, attestResult } from "./attestation.ts";
import { CalcInputError, IsoDate, calculators, rulePacks } from "@factlot/calc";
import {
  FactLotIdError,
  buildingId,
  documentId,
  entityId,
  parcelId,
  parse,
  shortId,
  spaceId,
} from "@factlot/id";
import { z } from "zod";

import { LeaseCompValidateInput, validateLeaseComp } from "./comps.ts";
import { LeaseCompSearchInput, searchLeaseComps } from "./comps_search.ts";
import {
  AbstractLeaseInput,
  CompareInput,
  ToolInputError,
  VerifyClaimInput,
  VerifyFactsInput,
  abstractLease,
  compare,
  validateFact,
  verifyClaim,
  verifyFacts,
} from "./documents.ts";
import { AuditExpenseStatementInput, auditExpenseStatement } from "./audit.ts";
import {
  AuditExpensePortfolioInput,
  attestPortfolio,
  auditExpensePortfolio,
} from "./audit_portfolio.ts";
import { EstoppelPrepareInput, estoppelPrepare } from "./estoppel.ts";
import { RentRollCertifyInput, rentRollCertify } from "./rentroll.ts";
import {
  FactPackageCreateInput,
  FactPackageVerifyInput,
  createFactPackage,
  verifyFactPackage,
} from "./packages.ts";
import { DocPredicatesInput, docPredicates } from "./predicates.ts";
import { SpreadStatementInput, spreadStatement } from "./statements.ts";
import { UseConflictInput, checkUseConflict } from "./uses.ts";
import {
  LOOKUP_BATCH_MAX_ITEMS,
  lookupBatchSync,
  type LookupItem,
} from "./lookup_batch.ts";

import {
  RegistryUnavailableError,
  registryCoverage,
  RECORDED_CURSOR_HELP,
  RECORDED_PAGE_DEFAULT,
  RECORDED_PAGE_MAX,
  RECORDED_PREDICATES,
  capRecordedFacts,
  registryFacts,
  registryRecordedFacts,
  registryGet,
  registryOwnedByResult,
  registryPath,
  registryRecordMiss,
  registryResolveExternalResult,
  registryResolveParcelResult,
  registrySearchAddressResult,
  addressWhereIssues,
  addressWhereOf,
  type AddressWhere,
  registrySearchEntitiesResult,
  registryTxEquityCandidates,
  texasOnly,
  TEXAS_FIPS,
  TX_EQUITY_DEFAULTS,
  TX_EQUITY_LIMIT_MAX,
  TX_EQUITY_NOTICE,
  TX_EQUITY_RULE,
  TX_EQUITY_USE_CODES_MAX,
  TX_EQUITY_WHICH_PARCEL,
  txEquityWithheld,
  txEquitySubjectUrn,
  withTxEquityCalcArgs,
} from "./registry.ts";
import {
  ExchangeUnavailableError,
  FactPackageSendInput,
  FactPackageStatusInput,
  factPackageStatus,
  sendFactPackage,
} from "./exchange.ts";
import {
  INPUT_LIMITS,
  appliesUnitPolicy,
  inputShapeIssue,
  unitSlipIssues,
  unknownFields,
  withoutNulls,
  withRateHints,
} from "./limits.ts";

export const CATALOG_VERSION = "0.10.1";

export interface ToolSpec {
  name: string;
  title: string;
  description: string;
  input: z.ZodType;
  /** Runs the tool on already-shaped input; throws CalcInputError/FactLotIdError on domain errors. */
  run: (input: never) => unknown;
  /** REST path under the API root, e.g. "/v1/calc/rent_schedule". */
  path: string;
  /** Formula identity for calculators. */
  formula?: { id: string; version: number };
  /** Set for tools that need a FactLot Registry database (hosted, or FACTLOT_REGISTRY_DB). */
  requires?: "registry";
  /** Set for tools whose run returns a Promise (WebCrypto); call them through runToolAsync. */
  async?: true;
  /**
   * Set for tools that parse their own input (the calculators): run receives the arguments as
   * sent, after the checks, so a tool can tell an omitted field from its schema default (as
   * Python's run_tool does).
   */
  rawInput?: true;
}

export interface ToolError {
  error:
    | "CalcInputError"
    | "FactLotIdError"
    | "InputError"
    | "UnknownTool"
    | "RegistryUnavailable"
    | "NotFound"
    | "ExchangeUnavailable";
  message: string;
  issues: { path: string; message: string }[];
  /** On a registry NotFound: whether the region or registry asked about is loaded in this file. */
  coverage?: unknown;
}

export type ToolOutcome =
  { ok: true; result: unknown } | { ok: false; error: ToolError };

const PRODUCER = { name: "@factlot/tools", version: CATALOG_VERSION };

const calcTools: ToolSpec[] = Object.entries(calculators).map(([name, c]) => ({
  name: `calc_${name}`,
  title: c.title,
  description: `${c.description} Deterministic: the same inputs always give the same result, with formula ID ${c.id}@${c.version}, every step, and any warnings.`,
  input: c.input,
  path: `/v1/calc/${name}`,
  formula: { id: c.id, version: c.version },
  rawInput: true,
  run: (input: never) => {
    const result = (
      c.run as (i: unknown) => { formula: { id: string; version: number } }
    )(input);
    return {
      ...result,
      provenance: {
        method: "computed",
        formula: `${result.formula.id}@${result.formula.version}`,
        producer: PRODUCER,
        sources: [],
      },
    };
  },
}));

const ruleTools: ToolSpec[] = Object.entries(rulePacks).map(([name, r]) => ({
  name: `rules_${name}`,
  title: r.title,
  description: `${r.description} Verification status: ${r.verification.status}. The answer carries rule ${r.id}@${r.version} and the statutes it rests on.`,
  input: r.input,
  path: "path" in r ? r.path : `/v1/rules/${name}`,
  formula: { id: r.id, version: r.version },
  run: (input: never) => {
    const result = (
      r.run as (i: unknown) => { formula: { id: string; version: number } }
    )(input);
    return {
      ...result,
      provenance: {
        method: "computed",
        formula: `${result.formula.id}@${result.formula.version}`,
        producer: PRODUCER,
        sources: [],
      },
    };
  },
}));

const ParcelInput = z.object({
  state_fips: z
    .string()
    .max(16)
    .describe('2-digit state FIPS code, e.g. "06" for California.'),
  county_fips: z
    .string()
    .max(16)
    .describe('3-digit county FIPS code, e.g. "037" for Los Angeles County.'),
  apn: z
    .string()
    .max(200)
    .describe(
      "Assessor's parcel number exactly as the county prints it. Letter case and the separator characters are normalized; where a separator falls is kept, except in counties with a documented fixed-width format (NYC BBL, Los Angeles AIN, Cook County PIN, DC SSL).",
    ),
});
const EntityInput = z.object({
  jurisdiction: z
    .string()
    .max(64)
    .describe(
      'Registry jurisdiction, e.g. "us-de" for Delaware, or "lei" for a Legal Entity Identifier.',
    ),
  registry_number: z
    .string()
    .max(200)
    .describe(
      "File number issued by that registry, or the 20-character LEI (its ISO 17442 check digits are verified).",
    ),
});
const SpaceInput = z.object({
  building_urn: z
    .string()
    .max(500)
    .describe(
      "FactLot building URN from id_building, e.g. fl:building:us-11001:20002:208-massachusetts-ave-ne (a minted fl:building:<26-character token> also works).",
    ),
  suite: z
    .string()
    .max(200)
    .describe(
      'Suite or unit as written ("Suite 400", "STE 400", "#400", "3rd Floor" all normalize).',
    ),
});
const BuildingInput = z.object({
  state_fips: z
    .string()
    .max(16)
    .describe(
      '2-digit state FIPS code, e.g. "11" for the District of Columbia.',
    ),
  county_fips: z
    .string()
    .max(16)
    .describe('3-digit county FIPS code, e.g. "001".'),
  zip: z
    .string()
    .max(16)
    .describe(
      '5-digit ZIP code of the address, e.g. "20002" (ZIP+4 accepted).',
    ),
  street: z
    .string()
    .max(300)
    .describe(
      'Street line: house number and street, e.g. "208 Massachusetts Ave NE". A suite, unit or floor is ignored, and so is anything after a comma (city, state).',
    ),
});
const DocumentInput = z
  .object({
    content_base64: z
      .string()
      .optional()
      .describe(
        "Base64 of the exact file bytes (preferred: every party gets the same ID).",
      ),
    text: z
      .string()
      .optional()
      .describe(
        "Document text, UTF-8 encoded before hashing. Use only when bytes are unavailable.",
      ),
  })
  .refine((v) => (v.content_base64 === undefined) !== (v.text === undefined), {
    message: "provide exactly one of content_base64 or text",
  });
const ParseInput = z.object({
  urn: z
    .string()
    .max(500)
    .describe("A FactLot URN to validate, e.g. fl:parcel:us-06037:5432001012."),
});
const FactValidateInput = z.object({
  fact: z
    .record(z.string(), z.unknown())
    .describe(
      "A FactLot fact: subject, predicate, value, as_of, provenance (with sources), optional rights.",
    ),
});

const idTools: ToolSpec[] = [
  {
    name: "id_parcel",
    title: "FactLot parcel ID",
    description:
      'Deterministic FactLot ID for a parcel from state FIPS, county FIPS, and the assessor\'s parcel number (APN). The same parcel always yields the same ID, offline. It serves as the join key across systems. APNs that differ only in where a separator falls ("12-34", "1-234") get different IDs; in a county with a documented fixed-width format the variants of one APN converge (NYC BBL "3-1234-56" = "3012340056").',
    input: ParcelInput,
    path: "/v1/id/parcel",
    run: (i: never) => {
      const v = i as z.output<typeof ParcelInput>;
      return parcelId({
        stateFips: v.state_fips,
        countyFips: v.county_fips,
        apn: v.apn,
      });
    },
  },
  {
    name: "id_entity",
    title: "FactLot legal-entity ID",
    description:
      "Deterministic FactLot ID for a legal entity (LLC, LP, corporation, trust) from its registry jurisdiction and file number, or from its LEI (an LEI whose ISO 17442 check digits do not match is rejected).",
    input: EntityInput,
    path: "/v1/id/entity",
    run: (i: never) => {
      const v = i as z.output<typeof EntityInput>;
      return entityId({
        jurisdiction: v.jurisdiction,
        registryNumber: v.registry_number,
      });
    },
  },
  {
    name: "id_space",
    title: "FactLot space (suite) ID",
    description:
      'FactLot ID for a suite or unit within a building, given the building\'s FactLot URN (from id_building). Suite designators are normalized: "Suite 100", "Ste 100" and "#100" agree, while "1-20" and "120" stay distinct.',
    input: SpaceInput,
    path: "/v1/id/space",
    run: (i: never) => {
      const v = i as z.output<typeof SpaceInput>;
      return spaceId(v.building_urn, v.suite);
    },
  },
  {
    name: "id_building",
    title: "FactLot building ID",
    description:
      "Deterministic FactLot ID for a building from its street address: county FIPS, ZIP code, and street line. Every condominium unit, suite, and floor at the address gets the same building ID, offline. id_space takes it for a suite, and registry_get shows the building's parcels.",
    input: BuildingInput,
    path: "/v1/id/building",
    run: (i: never) => {
      const v = i as z.output<typeof BuildingInput>;
      return buildingId({
        stateFips: v.state_fips,
        countyFips: v.county_fips,
        zip: v.zip,
        street: v.street,
      });
    },
  },
  {
    name: "id_document",
    title: "FactLot document ID",
    description:
      "Content-addressed FactLot ID (SHA-256) for a document such as a lease, amendment, or estoppel.",
    input: DocumentInput,
    path: "/v1/id/document",
    run: (i: never) => {
      const v = i as z.output<typeof DocumentInput>;
      return documentId(
        v.content_base64 !== undefined
          ? Buffer.from(v.content_base64, "base64")
          : (v.text ?? ""),
      );
    },
  },
  {
    name: "id_parse",
    title: "Parse a FactLot ID",
    description:
      "Validate a FactLot URN and return its kind, components, and short ID.",
    input: ParseInput,
    path: "/v1/id/parse",
    run: (i: never) => {
      const { urn } = i as z.output<typeof ParseInput>;
      return { ...parse(urn), urn, short: shortId(urn) };
    },
  },
  {
    name: "fact_validate",
    title: "Validate a FactLot fact",
    description:
      "Check one FactLot fact against the published fact schema (spec/schemas/fact.json): subject URN, dotted predicate, as_of date, provenance, optional rights; unknown fields are rejected at every level. Rules: every fact except a computed one cites at least one source (an inferred fact cites the evidence it was inferred from); a computed fact names its formula or cites a source; valid_from is not after valid_to; a source span does not end before it starts. For Ingest predicates (lease.expiration_date, lease.rentable_area_sf, lease.base_rent_schedule, ...) the value must have the predicate's shape and every source quote must state the value, by the same written-form rules as doc_verify_facts (a quote saying \"2,500 square feet\" does not support 1000). Not checked: that the quote is in the document, that the document or sha256 exists, that supersedes IDs exist, and quotes for other predicates; doc_verify_facts with the document's pages checks the quote. Returns { valid, issues }. Meant for checking facts before they are stored or shared.",
    input: FactValidateInput,
    path: "/v1/facts/validate",
    run: (i: never) =>
      validateFact((i as z.output<typeof FactValidateInput>).fact),
  },
];

const docTools: ToolSpec[] = [
  {
    name: "doc_verify_facts",
    title: "Verify extracted document facts",
    description:
      'Check values YOU extracted from a document against its text, deterministically; FactLot runs no model. Send the pages as text and one candidate per value: {predicate, value, quote, page}. Each candidate is checked in order: (1) the value\'s shape (Ingest predicates such as lease.expiration_date YYYY-MM-DD, lease.pro_rata_share in (0, 1], ordered lease.base_rent_schedule steps; any other dotted predicate needs a non-empty value); (2) the quote, at least 12 characters, is on the cited page, where only whitespace, line breaks, letter case and typographic quotes and dashes may differ (a word hyphenated across a line must keep its hyphen; a quote found on exactly one other page is accepted with the page corrected); (3) every number, date and party name in the value is written in the quote, in any common form: 1250000 matches "$1,250,000.00", 0.03 matches "3%" or "three percent", 2031-06-30 matches "June 30, 2031" or "6/30/2031"; text the lease states as written (a prohibited use, a carve-out, a protected use) is written in it as words, ignoring case, punctuation and line breaks; (4) a confidence you give below 0.8 holds it for review; (5) every other part of the value must be confirmed by the quote too: a true/false value, an enum or a summary not written in the quote holds the candidate for review, named in the reason. Verified means every part of the value was found in the quote. Returns verified (FactLot facts: method extracted, citing document_id, page, quote and character span, plus which value parts were checked and as what), needs_review (the quote is on the page but does not state the value: check consistency; low confidence: confidence; a part FactLot cannot confirm from the quote, such as a boolean: coverage) and rejected (wrong shape; quote missing, too short, or on several pages), each with a reason to act on. Not checked: meaning (a quote stating the number in another context passes), and whether the pages came from the file whose sha256 you give.',
    input: VerifyFactsInput,
    path: "/v1/doc/verify_facts",
    run: (i: never) =>
      verifyFacts(i as z.output<typeof VerifyFactsInput>, PRODUCER),
  },
  {
    name: "doc_abstract_lease",
    title: "Lease abstract with amendments",
    description:
      "Current-state lease abstract from a lease and its amendments, with amendment precedence, as of as_of. Give each document's pages with the candidates you extracted (checked exactly as doc_verify_facts checks them), or the facts doc_verify_facts already returned for it (without pages only the value against its quote is rechecked, marked quote_on_page: false). Documents may come in any order: give the lease role original and each amendment role amendment with its effective_date (without a role the lease is inferred only when that is unambiguous, otherwise it is an input error; two or more amendments need effective dates). The original applies first, then amendments by effective_date; a later document's value for a predicate controls, and the earlier one moves to history and is linked through supersedes. An amendment effective after as_of is pending: its values are listed under pending and pending_facts with a warning and do not control. A rent schedule restated from a later date keeps the earlier steps before it (carried_forward). Each field gives its value, the controlling document, page, quote and fact, the superseded history, conflicts (two different values from one document, or from two documents of the same rank), pending values and open_items (a candidate for that predicate in the controlling or a later document that needs review or was rejected, so the value may not be final). FactLot only orders what you extracted: it does not find terms you missed, and an amendment that changes a term without restating it (\"extended by 24 months\") needs the resulting value extracted with that sentence as its quote, which the quote check will hold for review if the date is not written there.",
    input: AbstractLeaseInput,
    path: "/v1/doc/abstract_lease",
    run: (i: never) =>
      abstractLease(i as z.output<typeof AbstractLeaseInput>, PRODUCER),
  },
  {
    name: "doc_compare",
    title: "Compare asserted values with a lease",
    description:
      "Compare values another document asserts (an estoppel, rent roll or offering memo, mapped by you to predicates) with verified lease facts from doc_abstract_lease or doc_verify_facts. Each asserted value comes back match, mismatch (with the differing fields), not_in_lease, or ambiguous_in_lease (two current lease facts disagree), with the controlling lease citation (document, page, quote). Values compare exactly as JSON: numbers by value, strings exactly (a name written differently is a mismatch), and for an object only the fields you assert. Facts another fact supersedes are ignored. When the lease fact is an extracted fact whose quote does not confirm part of its value (a true/false value, an enum), the result lists those parts in lease_not_checked. The lease facts must pass fact_validate; FactLot does not re-read the lease, so pass the facts its document tools returned.",
    input: CompareInput,
    path: "/v1/doc/compare",
    run: (i: never) => compare(i as z.output<typeof CompareInput>),
  },
  {
    name: "doc_verify_claim",
    title: "Verify a claim against a document",
    description:
      "Check one claim against a document page: {predicate, value} (anything doc_verify_facts accepts) or a short claim sentence ({text} or a bare string), plus the verbatim quote and page it rests on. Returns supported (the quote is on the page and every checked number, date and name in the claim is written in it), contradicted (the quote is on the page and states other numbers or dates of the same kind, listed in quote_states), or unverifiable (the quote is not on the page, nothing in the claim can be checked, or the quote states no value of that kind), with the evidence (document_id, page, quote, span) and each part checked. Textual, not semantic: for a sentence only its numbers and dates are compared, never its meaning, and a quote that mentions the right number for a different term still supports it.",
    input: VerifyClaimInput,
    path: "/v1/doc/verify_claim",
    run: (i: never) => verifyClaim(i as z.output<typeof VerifyClaimInput>),
  },
  {
    name: "doc_spread_statement",
    title: "Spread an operating statement",
    description:
      "Spread a T-12, operating statement, budget or rent roll summary YOU read, onto FactLot's published chart of accounts (multifamily, commercial, or hotel after the USALI summary), deterministically; FactLot runs no model. Send the pages as text and one line per item: {label, amount, quote, page}, optionally your category, a period column, and for a subtotal the indexes of the lines it sums; give the statement's own totals (effective_gross_income, total_operating_expenses, net_operating_income, ebitda, ...) as lines with that total as category. Each line is checked: the quote is on the page (a quote under 12 characters, such as a short row, only where it stands as whole words), the amount (as a number, any common written form; (1,200) and -1,200 read as negative) and the label are written in it; a line that fails is excluded with the reason, and a stated total that does not foot names the lines left out. The label is mapped to the chart by keywords: your category is used when it is in the chart, and an exception flags it for review when the dictionary maps the label elsewhere; an ambiguous or unknown label without a category is excluded. Vacancy, concessions, credit loss and other contra lines are always subtracted. Returns per period the sections, the computed totals (EGI, operating expenses, NOI, capital items, net cash flow; for hotels departmental profit, GOP, EBITDA and NOI after the replacement reserve), whether each total and subtotal the statement states foots (within 0.5 per line added, or your tolerance), every line with its citation (document, page, quote, span) and status, statistics (units, occupancy, ADR), and exceptions to review. Not checked: whether the agent missed lines, and meaning beyond the written amount and label.",
    input: SpreadStatementInput,
    path: "/v1/doc/spread_statement",
    run: (i: never) =>
      spreadStatement(i as z.output<typeof SpreadStatementInput>),
  },
  {
    name: "doc_check_use_conflict",
    title: "Check a proposed use against exclusives",
    description:
      "Check a proposed use (a description, plus an optional use category or 2022 NAICS code) against a center's verified lease.exclusive_use and lease.prohibited_uses facts (from doc_verify_facts or doc_abstract_lease; each must pass fact_validate). Deterministic and textual: a restriction is a potential conflict when it shares a use category with the proposed use (FactLot's published use-category vocabulary, matched on keywords, the category given and NAICS codes) or shares words with it (two or more, or every significant word of the restriction). Each hit is labelled \"potential conflict — needs human review\" and returns the controlling quote and citation, the categories and words that matched, and the exclusive's carve-outs, flagging those that mention the proposed use. FactLot does not interpret the lease, decide whether a carve-out applies, or give legal conclusions; an empty result does not mean there is no conflict. Superseded facts are ignored.",
    input: UseConflictInput,
    path: "/v1/doc/check_use_conflict",
    run: (i: never) => checkUseConflict(i as z.output<typeof UseConflictInput>),
  },
  {
    name: "doc_predicates",
    title: "Lease predicate catalog",
    description:
      "Look up the lease predicates doc_verify_facts and doc_abstract_lease know (lease.expiration_date, lease.base_rent_schedule, lease.go_dark, ...) before extracting: for each, its value shape as JSON Schema, one valid example with a quote that states it (and whether that example verifies), which parts of the value are checked against the quote and how (number, ratio, date, verbatim name, as-written words, a worded enum, a number inside free text), which count as checked only when the quote writes them out (summaries, some enums), and which always need review (true/false values and enums no wording confirms, such as a CAM cap method or a kick-out party) unless a person confirms them. Generated from the same tables the checks use. Give predicate for one, prefix (e.g. lease.renewal) for a group, or neither for all. Also returns notes on statuses, paths, human confirmation and the generic rules for any other dotted predicate. Reads no document.",
    input: DocPredicatesInput,
    path: "/v1/doc/predicates",
    run: (i: never) => docPredicates(i as z.output<typeof DocPredicatesInput>),
  },
];

const packageTools: ToolSpec[] = [
  {
    name: "fact_package_create",
    title: "Create a fact package",
    description:
      "Bundle FactLot facts (each must pass fact_validate) into a fact package a counterparty can verify: canonical JSON (RFC 8785) of every fact, an RFC 6962 Merkle tree over the facts, the source documents the facts cite with their sha256 where known, and a digest over all of it. Returns the unsigned package, its digest, and signing_message, the exact text to sign. FactLot never holds private keys: to sign, the holder signs signing_message with their own Ed25519 key on their own machine (factlot.sign_fact_package in Python, signFactPackage in @factlot/tools, or fact_package_sign in the local MCP server). Deterministic: no clock time is added (pass created_at), and the same facts always give the same digest.",
    input: FactPackageCreateInput,
    path: "/v1/facts/package",
    run: (i: never) =>
      createFactPackage(i as z.output<typeof FactPackageCreateInput>),
  },
  {
    name: "fact_package_verify",
    title: "Verify a fact package",
    description:
      "Verify a fact package from fact_package_create: recompute every fact's hash, the Merkle root and the digest from the content (any changed fact, title, date or document list shows as a mismatch); check each fact against fact_validate; check the Ed25519 signature, against the public_key you pass (base64url, the signer's key you trust) or, without one, only against the key inside the package (which proves nothing about who signed); and, given the source documents' pages, check every quote is on its cited page. Returns valid plus each check's details, checks_run and checks_not_run (what was and was not checked), and values_not_checked: the parts of extracted facts' values that their quotes do not confirm (a true/false value, an enum, a summary), which do not change valid. Not checked: that the pages you pass are the original files (pass sha256 to tie them to the file hash), or what the facts mean.",
    input: FactPackageVerifyInput,
    path: "/v1/facts/package/verify",
    async: true,
    run: (i: never) =>
      verifyFactPackage(i as z.output<typeof FactPackageVerifyInput>),
  },
  {
    name: "audit_expense_statement",
    title: "Audit a landlord's expense statement against the lease",
    description:
      "Audit a landlord's operating-expense (CAM) statement for a tenant, from verified facts only. Give the lease's facts (doc_abstract_lease or doc_verify_facts: pro-rata share, cap, base year or stop, admin fee, gross-up, excluded categories, capital-item treatment, audit right) and the statement's facts (each billed line, share applied, fee, gross-up, cap applied, totals, estimates, the date the tenant received it), each with its quote and page and passing fact_validate; optionally the prior year's lines. Returns findings, each with a stable code, the landlord's figure, the figure the lease yields, the dollar difference, the lease and statement fact ids with the quotes and pages, the calculation steps, a confidence class (follows_from_terms: the arithmetic follows from a quoted term and the statement's own numbers; depends_on_reading: it depends on how the lease sentence is read; question_to_ask: a question, never an overcharge) and what a person must confirm; totals; the last day to dispute or invoke the audit right with the notice form the lease requires; whether the difference crosses the lease's cost-shifting threshold; package_items ready for fact_package_send (state_ours with the landlord's figure as their_value for each finding, accept_theirs for lines with no finding); and checks_not_run with the reason (a missing lease term is never guessed). Twelve checks: management fee, cap, capital items, gross-up, pro-rata share, excluded categories, duplicates, base year or stop, arithmetic, year over year, deadlines, cost-shifting. Deterministic and no model: a finding without a verified lease fact behind it is never produced; same inputs, same findings; as_of is an input. Findings are differences against quoted terms, not legal conclusions: each finding carries its quote, for a person to review before anything is sent. On the hosted API the whole answer also carries attestation, the service's signature over the items, grades and figures that fact_package_send carries, so the FactLot record can show them as computed by FactLot and unchanged since; a service without a signing key returns none and says so. On the hosted API, callers without a Pro or Team key get the summary only (finding count, total difference, deadlines, checks not run) and the answer says what is withheld. Each free, email-verified account (an fl_free_ key) gets one whole document in total across audit_expense_statement, estoppel_prepare and rent_roll_certify: that answer says so, and the report built from the same arguments is included for 24 hours; Pro and Team include every document with the monthly allowance.",
    input: AuditExpenseStatementInput,
    path: "/v1/audit/expense-statement",
    run: (i: never) =>
      auditExpenseStatement(i as z.output<typeof AuditExpenseStatementInput>),
  },
  {
    name: "audit_expense_portfolio",
    title: "Audit many expense statements at once",
    description:
      "Audit many landlord operating-expense (CAM) statements at once, for a tenant with many locations or for a lease audit firm or tenant-rep broker acting for one. Takes up to 50 audits, each the input audit_expense_statement takes (the lease's verified facts, the statement's verified facts, optionally the prior year's lines) plus a label and optionally the landlord, and one as_of date for all. Runs audit_expense_statement on each location (the same function, not a second implementation). Returns, per location, the audit's summary (findings by class, dollars at stake by class, the dispute deadline, the checks that could not run), its findings in short form with lease and statement pages, a reference to its full result (digests of its input and result; include_results returns the whole result) and its own package_items for fact_package_send; across the portfolio, totals by finding class and by check, dollars at stake in total and by landlord, the locations ranked by dollars at stake, dispute deadlines in date order with days remaining counted from as_of, repeated issues (the same check failing at several locations, or in several statement years for one landlord) and the locations whose input failed validation, each with its issues (the other locations are still audited). Deterministic and no model: same inputs, same answer, no clock. Findings are differences against quoted terms, not legal conclusions. On the hosted API the answer carries, for each location, its own attestation (the one audit_expense_statement returns for that location's input), so each location's package is sent to its own landlord and checked on its own through fact_package_send; a service without a signing key returns none and says so. On the hosted API, callers without a Pro or Team key get the summary only (counts and totals); the one free full document of an email-verified account covers a single audit (audit_expense_statement), not a portfolio, and the answer says so. Metering: the portfolio report (report_create kind expense_audit_portfolio) counts one unit of the monthly report allowance for each location audited in full (report_units); this tool call is not counted, as audit_expense_statement is not.",
    input: AuditExpensePortfolioInput,
    path: "/v1/audit/expense-portfolio",
    run: (i: never) =>
      auditExpensePortfolio(i as z.output<typeof AuditExpensePortfolioInput>),
  },
  {
    name: "estoppel_prepare",
    title: "Prepare the statements of a tenant estoppel certificate",
    description:
      "Prepare the standard statements of a tenant estoppel certificate from verified lease facts, for a lender or buyer who wants the tenant to confirm the lease. Give the lease's facts (doc_abstract_lease or doc_verify_facts, each with its quote and page and passing fact_validate: parties, commencement and expiration, rentable area, base rent schedule, security deposit, free rent, TI allowance, renewal, expansion, termination and purchase options and their notice deadlines), the lease and amendment documents, the premises and as_of, and optionally what the landlord's own records say (rent paid through, deposit held). Returns numbered statements: the lease and amendment list with document fingerprints, commencement, expiration, premises, current base rent and the next step (annual and monthly, worked and shown), security deposit, free rent, TI allowance, each option, each carrying the source quote and page, with a superseded sentence shown as superseded when an amendment changed it; and statements only the tenant can know (no other agreements, deposit paid, rent paid through, no rent paid more than one month ahead, landlord obligations outstanding, no other options, no landlord default, no tenant default, no assignment or sublease), marked tenant to confirm with no lease source. Flags every gap (a term the facts do not supply) and every conflict between the lease and an amendment, and withholds that statement rather than guess. Also returns key figures, totals, package_facts and package_items ready for fact_package_send kind estoppel. Deterministic and no model: same facts, same statements; as_of is an input. These are facts and arithmetic, not legal advice, and the tenant's signature, not FactLot, is what makes a certificate an estoppel. Each statement carries its quote, for a person to review before anything is sent. On the hosted API the whole answer also carries attestation, the service's signature over the items, grades and figures that fact_package_send carries, so the FactLot record can show them as computed by FactLot and unchanged since; a service without a signing key returns none and says so. On the hosted API, callers without a Pro or Team key get the summary only (counts, statement titles and status, gaps and conflicts) and the answer says what is withheld. Each free, email-verified account (an fl_free_ key) gets one whole document in total across audit_expense_statement, estoppel_prepare and rent_roll_certify: that answer says so, and the report built from the same arguments is included for 24 hours; Pro and Team include every document with the monthly allowance.",
    input: EstoppelPrepareInput,
    path: "/v1/estoppel/prepare",
    run: (i: never) =>
      estoppelPrepare(i as z.output<typeof EstoppelPrepareInput>),
  },
  {
    name: "rent_roll_certify",
    title: "Certify a rent roll against the leases, line by line",
    description:
      "Certify a commercial rent roll for a lender or buyer: check each line of the roll, given as verified facts (each value with its verbatim quote and page from the rent roll document), against the leases' verified facts (and, where there is one, the answers of a confirmed estoppel), and grade it. Compares per line the tenant name, suite, rentable area, lease start and expiration, current base rent (per year, per month and per SF, the lease's worked from its rent schedule and area), next rent step, security deposit, free rent outstanding, renewal options and recoveries structure, wherever both the roll and a lease fact state it. Each line is graded: matches lease; matches lease and confirmed by tenant (the tenant agreed the premises, expiration and base rent statements of an estoppel); differs (both figures, the dollar difference and the quotes); no lease supplied; or not checkable, with the reason. A field no lease fact covers is not checked, never assumed. Totals: occupied and vacant area, occupancy, annual base rent as stated against as the leases yield and the difference, WALT (calc_walt, by area and by rent), rollover by year and top-tenant concentration. Flags: leases expiring within 12 months, tenants on the roll with no lease, leases with no roll line, rent on the roll above the lease, the roll's own arithmetic. Returns package_items and package_calculation for fact_package_send kind rent_roll. Deterministic, no model, no clock (as_of is an input). Facts and arithmetic, not legal, appraisal or lending advice: the certifying party's certification, not FactLot, is what the lender or buyer relies on, and FactLot checked the roll against the documents supplied only. On the hosted API the whole answer also carries attestation, the service's signature over the items, grades and figures that fact_package_send carries, so the FactLot record can show them as computed by FactLot and unchanged since; a service without a signing key returns none and says so. On the hosted API, callers without a Pro or Team key get the summary only (totals, key figures, grade counts, flags) and the answer says what is withheld. Each free, email-verified account (an fl_free_ key) gets one whole document in total across audit_expense_statement, estoppel_prepare and rent_roll_certify: that answer says so, and the report built from the same arguments is included for 24 hours; Pro and Team include every document with the monthly allowance.",
    input: RentRollCertifyInput,
    path: "/v1/rent-roll/certify",
    run: (i: never) =>
      rentRollCertify(i as z.output<typeof RentRollCertifyInput>),
  },
  {
    name: "fact_package_send",
    title: "Send a fact package to a counterparty for confirmation",
    description:
      "Send a fact package to another firm for confirmation through the FactLot record, and get back a link for them. For an expense (CAM) reconciliation: the tenant's facts (lease terms and the landlord's statement figures, each with its quote and page, from doc_verify_facts or doc_abstract_lease) go in a package from fact_package_create, the arithmetic is calc_cam_reconciliation's output as calculation, and each line is an item: accept_theirs where the sender accepts the counterparty's figure, state_ours where the lease gives a different figure and the counterparty is asked to agree or dispute it. The counterparty opens the link on a plain web page (no account needed), sees every item with both figures, the quote, page and document fingerprint, and agrees or disputes each. Every accepted or agreed item is recorded as a reliance, citing the package digest. The FactLot record keeps each fact, its quote, the page and each document's SHA-256, never the documents. A send goes to an outside party and cannot be recalled. Refuses without approved_by, the full name of the person who reviewed every item, and approval_confirmed: true. Refuses a package that fails fact_package_verify's integrity checks, and an item whose fact_ids are not in the package. Real or test: a package is sent for real only through the hosted FactLot API with the subscription's own FactLot key (paid, or an email-confirmed free key) or a connection signed in with one; a real send records reliances between the named organisations at once. Every other call is a test (no key, a free connection without a key, a guest key, or a local or self-hosted FactLot): the counterparty can still open the link and answer, but nothing is recorded as a reliance or counted in the FactLot record's measure. The answer says which happened (recorded_as, test_mode, and message with the reason). Returns the package id, digest, link_for_counterparty, status_link_for_sender (private to the sender) and what was recorded. For a tenant estoppel (kind estoppel) the items are the statements from estoppel_prepare package_items, every one state_ours: the tenant confirms each, or states its own version, on the same page; the tenant gives the signer's full name and title and signs electronically on the same page (a consent statement ticked and the name typed): the FactLot record keeps the signer, the time in UTC, the consent wording's version and a SHA-256 over the answered statements, and no IP address. relying_parties gives a lender or buyer its own view link (links_for_relying_parties), which shows the statements, the tenant's answers, the signature and the document fingerprints and lets that firm record its own reliance, one per confirmed statement and never on a disputed one, and only after the tenant has signed; where any statement is disputed, the page lists each with the tenant's own version and the firm must acknowledge them first, and the reliance stores which statements were confirmed and which disputed at that moment. The relying firm must differ from the sender and the tenant. With attestation (from audit_expense_statement, estoppel_prepare or rent_roll_certify on the hosted API) the FactLot record checks the service's signature and that the items, grades, figures and facts are the ones the service computed, and records the package as attested; a package with none is recorded as unattested, and a package with an attestation that does not verify is refused. Where the FactLot record requires it, a real package of kind expense_reconciliation, estoppel or rent_roll must be attested; test packages need not be. The answer says which (attestation.status and its line). fact_package_status reads the answers and the reliers later.",
    input: FactPackageSendInput,
    path: "/v1/facts/package/send",
    async: true,
    run: (i: never) =>
      sendFactPackage(i as z.output<typeof FactPackageSendInput>),
  },
  {
    name: "fact_package_status",
    title: "Read a sent fact package's status and answers",
    description:
      "Read the status of a package sent with fact_package_send: for each item, whether the counterparty agreed or disputed it (with their reason and who answered), which items the sender accepted, the reliances recorded, and the package's integrity. For an estoppel it also gives the statement number and text, the tenant's own version where it gave one, the signer's name and title with the electronic signature record (time in UTC, consent wording version and text, SHA-256 of the signed statements, and whether they are unchanged), reliers (each lender or buyer that recorded reliance, its role, the statements and when), and for each relying-party link the first and last time it was opened and how many times, with the name, firm and role given once reliance is recorded and the statements confirmed and disputed at that moment. Give the sender's private status_link (or package_id with token). Needs no account and costs nothing; it reads only your own package, and the counterparty's link cannot read it. The answer also gives attestation (attested or unattested, with the line the pages show: computed by FactLot and unchanged since, or not verified) and package_signature (the outcome of checking the signature fact_package_create's holder made, when there is one). The answer says whether the package was sent in test mode (test_mode true: it does not count in the FactLot record's measure) or for real.",
    input: FactPackageStatusInput,
    path: "/v1/facts/package/status",
    async: true,
    run: (i: never) =>
      factPackageStatus(i as z.output<typeof FactPackageStatusInput>),
  },
];

const compTools: ToolSpec[] = [
  {
    name: "lease_comp_validate",
    title: "Validate a lease comp and derive its NER",
    description:
      "Check a lease comparable one firm shares with others, as a FactLot fact with predicate lease.comp, and derive its net effective rent. The fact goes through fact_validate (schema, citations, rights), then the comp's own rules: shape (spec/schemas/fact.json LeaseComp: area, commencement, term or expiration, starting or current rent, escalation, free rent, TI, leasing commissions, expense basis, confirming party, verification), an expiration after commencement, a term that matches the dates, free rent within the term, no email, phone or ID number in the text. A comp names no person or company. With the default share profile it also needs the deal's starting rent, escalations, free rent, TI, property type, an expense basis other than unknown, and stated rights. When valid and a starting rent is given, ner.fact is a computed lease.net_effective_rent fact (formula calc.net_effective_rent@1, straight-line and discounted at discount_rate_annual, on the comp's own expense basis; no conversion between full service and net). Returns { valid, issues, warnings, ner }. Meant for checking a comp before it is shared.",
    input: LeaseCompValidateInput,
    path: "/v1/comps/validate",
    run: (i: never) =>
      validateLeaseComp(i as z.output<typeof LeaseCompValidateInput>, PRODUCER),
  },
  {
    name: "lease_comp_search",
    title: "Search GSA lease comps (federal tenant)",
    description:
      "Search the 6,994 lease comps from the U.S. General Services Administration's Lease Inventory (October 2026 file, FactLot release lease-comps-gsa-2026-11-04), bundled with FactLot: works offline and on the hosted API, no registry needed. Caveat: the tenant in every one of these leases is the federal government (GSA, for an agency); they are not market comps for private tenants, and the rent is the current annual rent in GSA's file divided by the rentable SF, not the starting rent (no escalations, free rent, TI or commissions are known). Filter by state, 5-digit county FIPS, city, ZIP, a radius around a latitude/longitude (GSA's own coordinates; nothing is geocoded), rentable SF, commencement date, rent per SF, property type (office, industrial, other) and expense basis; sort; limit (default 25, at most 200). Each comp gives its FactLot lease ID, GSA lease number, address, county FIPS, building ID, landlord (organisations only; individuals are never stored), rentable SF, commencement, expiration, term, early-termination date, annual rent, rent per SF per year, property type, expense basis and the row of the GSA file it comes from. summary gives the count and the median, quartiles and range of rent per SF over every match, labelled as statistics of GSA leases. Every answer carries the caveat and the citation (GSA file URL, SHA-256 document ID, as-of and retrieval dates, licence: public domain). These are statistics of GSA leases, kept apart from market comps.",
    input: LeaseCompSearchInput,
    path: "/v1/comps/search",
    run: (i: never) =>
      searchLeaseComps(i as z.output<typeof LeaseCompSearchInput>, PRODUCER),
  },
];

class NotFoundError extends Error {
  override name = "NotFoundError";
  coverage: unknown;
  constructor(message: string, coverage?: unknown) {
    super(message);
    this.coverage = coverage;
  }
}

const REGISTRY_NOTE =
  " Requires a FactLot Registry (public-record facts about commercial property, each cited to the source file and record).";
const Limit = z
  .number()
  .int()
  .min(1)
  .max(100)
  .default(20)
  .describe("Maximum results (1–100).");

/** The subject fields of registry_tx_equity_candidates (and of each batch subject). */
const TxEquitySubjectFields = {
  urn: z
    .string()
    .max(500)
    .optional()
    .describe(
      "FactLot parcel URN of the subject, e.g. fl:parcel:us-48201:0011440000001. Give this, or county_fips and apn.",
    ),
  state_fips: z
    .string()
    .max(16)
    .optional()
    .describe('With county_fips and apn: "48" (Texas), the only state served.'),
  county_fips: z
    .string()
    .max(16)
    .optional()
    .describe('3-digit Texas county FIPS, e.g. "201" for Harris County.'),
  apn: z
    .string()
    .max(200)
    .optional()
    .describe("Appraisal district account number as the district prints it."),
};

/** The rule parameters of registry_tx_equity_candidates, shared by every subject of a batch. */
const TxEquityParamFields = {
  area_band: z
    .number()
    .gt(0)
    .max(1)
    .default(TX_EQUITY_DEFAULTS.area_band)
    .describe(
      "Improvement area band as a share of the subject's (0.35: within ±35%).",
    ),
  year_band: z
    .number()
    .int()
    .min(0)
    .max(100)
    .default(TX_EQUITY_DEFAULTS.year_band)
    .describe(
      "Year-built band in years, applied when both the subject's and the candidate's are known.",
    ),
  min_matches: z
    .number()
    .int()
    .min(1)
    .max(200)
    .default(TX_EQUITY_DEFAULTS.min_matches)
    .describe(
      "Widen from the neighborhood and ZIP code tiers to the whole county when they hold fewer than this.",
    ),
  limit: z
    .number()
    .int()
    .min(1)
    .max(TX_EQUITY_LIMIT_MAX)
    .default(TX_EQUITY_DEFAULTS.limit)
    .describe(
      "Maximum candidates returned (1–200; a larger value is refused). Fewer are returned when fewer meet the rule, or when the neighborhood and ZIP code tiers hold at least min_matches, because the rest of the county is then not included; a warning gives the counts.",
    ),
  tax_year: z
    .number()
    .int()
    .min(1900)
    .max(2100)
    .optional()
    .describe(
      "Roll year to compare in: the subject and every candidate are read from that year's roll files only (building class also from that year's buildings file, named in selection.building_class_sources); selection.compared_files lists the files the compared values are cited from. Default: the newest tax year whose roll gives the subject a positive value. A year whose files hold values but no category code or improvement area gives no candidates, with a warning naming the missing facts. On the hosted API, tax_year needs a Pro or Team key.",
    ),
  same_building_class: z
    .boolean()
    .default(false)
    .describe(
      "Only parcels whose building class (from the compared roll year) is exactly the subject's. Not applied, with a warning, when the subject has none. Default false: building class is not compared.",
    ),
  same_local_use_code: z
    .boolean()
    .default(false)
    .describe(
      "Only parcels whose local use code (the district's own use or class code) is exactly the subject's. Not applied, with a warning, when the subject has none or local_use_codes is given. Default false.",
    ),
  local_use_codes: z
    .array(z.string().min(1).max(64))
    .min(1)
    .max(TX_EQUITY_USE_CODES_MAX)
    .optional()
    .describe(
      "Only parcels whose local use code is one of these, compared exactly as the roll prints them (1–50 codes). Default: no use-code test.",
    ),
};

/** Most subjects in one registry_tx_equity_candidates_batch call. */
export const TX_EQUITY_BATCH_MAX_SUBJECTS = 50;

interface TxEquityCall {
  urn?: string;
  state_fips?: string;
  county_fips?: string;
  apn?: string;
  area_band: number;
  year_band: number;
  min_matches: number;
  limit: number;
  tax_year?: number;
  same_building_class?: boolean;
  same_local_use_code?: boolean;
  local_use_codes?: string[];
}

/**
 * registry_tx_equity_candidates for one subject after schema validation: the which-parcel, Texas-only
 * and withheld-county checks, then the candidates. Throws the tool's errors.
 */
function txEquityCandidatesFor(v: TxEquityCall): Record<string, unknown> {
  const byApn =
    v.state_fips !== undefined ||
    v.county_fips !== undefined ||
    v.apn !== undefined;
  if (
    (v.urn !== undefined) === byApn ||
    (byApn && (v.county_fips === undefined || v.apn === undefined))
  )
    throw new ToolInputError([{ path: "", message: TX_EQUITY_WHICH_PARCEL }]);
  let urn: string;
  if (v.urn !== undefined) {
    const { kind, parts } = parse(v.urn);
    if (kind !== "parcel")
      throw new FactLotIdError(
        `"${v.urn}" is a ${kind} URN; registry_tx_equity_candidates needs a parcel URN`,
      );
    const state = (parts[0] ?? "").slice(3, 5);
    if (state !== TEXAS_FIPS)
      throw new ToolInputError([{ path: "urn", message: texasOnly(state) }]);
    const withheld = txEquityWithheld((parts[0] ?? "").slice(5, 8));
    if (withheld)
      throw new ToolInputError([{ path: "urn", message: withheld }]);
    urn = v.urn;
  } else {
    const state = v.state_fips ?? TEXAS_FIPS;
    if (state !== TEXAS_FIPS)
      throw new ToolInputError([
        { path: "state_fips", message: texasOnly(state) },
      ]);
    const withheld = txEquityWithheld(v.county_fips!);
    if (withheld)
      throw new ToolInputError([{ path: "county_fips", message: withheld }]);
    urn = txEquitySubjectUrn(state, v.county_fips!, v.apn!);
  }
  const result = registryTxEquityCandidates(urn, {
    area_band: v.area_band,
    year_band: v.year_band,
    min_matches: v.min_matches,
    limit: v.limit,
    ...(v.tax_year === undefined ? {} : { tax_year: v.tax_year }),
    same_building_class: v.same_building_class ?? false,
    same_local_use_code: v.same_local_use_code ?? false,
    ...(v.local_use_codes === undefined
      ? {}
      : { local_use_codes: v.local_use_codes }),
  });
  if (!result) {
    const coverage = registryRecordMiss(urn);
    throw new NotFoundError(
      `no registry record for ${urn}: ${String(coverage.message)}`,
      coverage,
    );
  }
  return result;
}

const registryTools: ToolSpec[] = [
  {
    name: "registry_get",
    title: "Get a registry record",
    description:
      "Everything the FactLot Registry knows about a parcel, legal entity, or building: status, current cited facts (owner of record, situs address, property category, areas, values), ownership links, external IDs, and for a parcel the building it belongs to (condominium units roll up into one building). value_history (parcels) lists market and appraised value by tax year from every snapshot, newest first, each value cited; a tax year two snapshots value differently appears once per value. as_of gives the facts as they stood on a date. A parcel's recorded sales and documents (transaction.sale, transaction.deed, debt.mortgage_recorded, debt.mortgage_satisfaction_recorded; one fact each, newest first) are kept to the newest 50 in facts and in history; when there are more, recorded_facts_truncated gives what was kept and the totals by predicate with the years left out, and registry_recorded_facts reads them all. warnings flags area facts that look wrong (building area above 40 times the land area, a land area of 0); the facts themselves are as the source publishes them. A building record can carry debt.cmbs_loan facts (one per CMBS trust holding a note of its loan: balance, rate, maturity, payment status, servicer, special-servicing dates, NOI, DSCR) and an entity record can carry entity.parent facts (the SEC registrant that lists it as a subsidiary in Exhibit 21), each cited to its SEC filing. A miss says whether the county or entity registry is loaded. On the hosted API, a call without a Pro or Team key gets the current roll year only in value_history and history, and of a parcel's recorded sales and documents only the newest sale or deed, with the count and years of the rest (the answer says so); a Pro or Team key gets every year and the newest 50 recorded facts." +
      REGISTRY_NOTE,
    input: z.object({
      urn: z
        .string()
        .max(500)
        .describe(
          "FactLot URN of a parcel, entity, or building, e.g. fl:parcel:us-48201:0011440000001 (Harris County, Texas) or fl:parcel:us-36061:1000020002 (Manhattan: a New York City borough-block-lot).",
        ),
      include_history: z
        .boolean()
        .default(false)
        .describe(
          "Also return every fact from every snapshot, superseded ones included (history lists current facts too; a source loaded once has no superseded facts).",
        ),
      as_of: IsoDate.optional().describe(
        "Date (YYYY-MM-DD): return the facts and ownership links current on that date, from the snapshots dated on or before it, instead of the latest. With include_history, history stops at that date. On the hosted API a dated lookup needs a Pro or Team key.",
      ),
    }),
    path: "/v1/registry/get",
    requires: "registry",
    run: (i: never) => {
      const { urn, include_history, as_of } = i as {
        urn: string;
        include_history: boolean;
        as_of?: string;
      };
      const record = registryGet(urn, as_of);
      if (!record) {
        const coverage = registryRecordMiss(urn);
        throw new NotFoundError(
          `no registry record for ${urn}: ${String(coverage.message)}`,
          coverage,
        );
      }
      return include_history
        ? {
            ...record,
            history: capRecordedFacts(registryFacts(urn, true, as_of)).facts,
          }
        : record;
    },
  },
  {
    name: "registry_resolve_parcel",
    title: "Resolve a parcel in the registry",
    description:
      "Find a parcel's FactLot URN from state FIPS, county FIPS, and APN, if the registry holds it. A miss returns urn null with coverage: whether that county is loaded in this registry." +
      REGISTRY_NOTE,
    input: z.object({
      state_fips: z
        .string()
        .max(16)
        .describe(
          '2-digit state FIPS, e.g. "48" for Texas, "36" for New York.',
        ),
      county_fips: z
        .string()
        .max(16)
        .describe(
          '3-digit county FIPS, e.g. "201" for Harris County, Texas, or "061" for New York County (Manhattan).',
        ),
      apn: z
        .string()
        .max(200)
        .describe(
          "Parcel or account number as the county prints it: an appraisal district account number in Texas, a borough-block-lot (e.g. 1000020002) in New York City, an AIN in Los Angeles County, a parcel number in San Francisco, a PID in Boston, a schedule number in Denver, the CAMA link in Connecticut.",
        ),
    }),
    path: "/v1/registry/resolve_parcel",
    requires: "registry",
    run: (i: never) => {
      const v = i as { state_fips: string; county_fips: string; apn: string };
      return registryResolveParcelResult(v.state_fips, v.county_fips, v.apn);
    },
  },
  {
    name: "registry_resolve_external",
    title: "Resolve an external ID",
    description:
      'Find the FactLot URN for an ID from another system, e.g. system "sdat_account" (a Maryland SDAT account number), "hcad_account" (a Harris CAD account number), "nyc_bbl" (a New York City borough-block-lot), "la_ain" (a Los Angeles County Assessor ID number), "sf_parcel", "boston_pid", "denver_schednum" or "ct_cama_link". registry_coverage lists the systems a registry holds.' +
      REGISTRY_NOTE,
    input: z.object({
      system: z
        .string()
        .max(100)
        .describe(
          'Crosswalk system name, e.g. "sdat_account" (Maryland), "hcad_account" (Harris County, Texas) or "nyc_bbl" (New York City).',
        ),
      external_id: z.string().max(200).describe("The ID in that system."),
    }),
    path: "/v1/registry/resolve_external",
    requires: "registry",
    run: (i: never) => {
      const v = i as { system: string; external_id: string };
      return registryResolveExternalResult(v.system, v.external_id);
    },
  },
  {
    name: "registry_search_address",
    title: "Search parcels by address",
    description:
      "Find commercial parcels by situs address. Matches whole words of the street line (the part before the first comma), normalized: 'Street' = 'St', 'Northwest' = 'N.W.' = 'NW'; a suite, unit, '#' or floor is ignored. A numbered street matches however it is written ('Fifth Avenue' = '5th Ave' = '5 Avenue', 'Forty-Second St' = '42nd St'), and a house number matches a lot whose address is a range holding it ('350 5th Ave' finds '338-350 5 AVENUE'): a range whose ends are both odd or both even holds only the numbers of that parity, one side of the street, and one whose ends differ holds every number between. Give a house number ('1200 Main', '1200 Main St NW') or a street name with its type ('Main St'); a city or a part of a word alone matches nothing. Give the place after the first comma ('1200 Main St, Houston, TX 77002') or as state, city, postal_code and county_fips: a state named after a city (or given as state) keeps the answer to that state, and county_fips to that county, before the limit is applied; the ZIP code and the city only order the matches (same ZIP code first, then same city, then the rest) and never filter; a bare state with no city in the query, and suite, floor or box text, are ignored. Within each place group, matches of the street as written come first, then other spellings, then house-number ranges, an exact address first, then the parcel whose label names the unit the query names (a unit never filters), then by label; parcels sharing one label come largest improvement area first (a parcel the roll gives no improvement area after those it gives one), those the roll records as land only last, then in URN order. Each result carries what tells parcels at one address apart: the district's account or lot number, property category, use code, improvement area, land_only (true when the roll records an improvement area of 0, false when it records an improvement, null when it records neither), and the unit its label names; never an owner. When the query names a city or ZIP code, a result whose own label does not name it and whose county is outside every county that place lies in, in the result's state (from the US Census Bureau's city and ZIP code tables and the registry's own labels; a place the tables do not know there is not judged), carries place_differs: true, and when every result does, note says the matches are outside the counties the place lies in and place_counties lists them. No match returns coverage: what this registry holds (in the named state when there is one), and in reason and message why (a city or ZIP code that lies wholly in counties the registry does not hold is said first, with those counties and the ones held in that state; a city or ZIP code never filters, so that search still covered every county held): the state or county is not loaded, the street is not held, the house number is held but not with the query's other words, or the street is held but not that house number (with the nearest numbers held on it)." +
      REGISTRY_NOTE,
    input: z
      .object({
        query: z
          .string()
          .min(1)
          .max(500)
          .optional()
          .describe(
            "Street address ('1200 Main St, Houston, TX 77002'), or a house number and street words, or a street name with its type; the city, state and ZIP code after the first comma narrow and order the matches. Give query or address, not both.",
          ),
        address: z
          .string()
          .min(1)
          .max(500)
          .optional()
          .describe("The same as query (give one of the two)."),
        state: z
          .string()
          .min(2)
          .max(40)
          .optional()
          .describe(
            "State, two letters or full name ('TX', 'Texas'): keeps the answer to that state, as a state after the city in the query does; it replaces one named there.",
          ),
        city: z
          .string()
          .min(1)
          .max(100)
          .optional()
          .describe(
            "City ('Houston'): matches in it come first; it never filters. Replaces a city named in the query.",
          ),
        postal_code: z
          .string()
          .min(5)
          .max(10)
          .optional()
          .describe(
            "5-digit ZIP code (or ZIP+4): matches with it come first; it never filters, since some rolls write ZIP codes wrongly. Replaces one named in the query.",
          ),
        county_fips: z
          .string()
          .min(3)
          .max(5)
          .optional()
          .describe(
            "County FIPS code, 5 digits ('48201') or 3 with state ('201'): keeps the answer to that county, read from each parcel's URN.",
          ),
        limit: Limit,
      })
      .superRefine((v, ctx) => {
        if ((v.query === undefined) === (v.address === undefined))
          ctx.addIssue({
            code: "custom",
            path: [],
            message: "provide exactly one of query or address",
          });
        for (const issue of addressWhereIssues(v))
          ctx.addIssue({
            code: "custom",
            path: [issue.path],
            message: issue.message,
          });
      }),
    path: "/v1/registry/search_address",
    requires: "registry",
    run: (i: never) => {
      const v = i as {
        query?: string;
        address?: string;
        limit: number;
      } & AddressWhere;
      return registrySearchAddressResult(
        (v.query ?? v.address)!,
        v.limit,
        addressWhereOf(v),
      );
    },
  },
  {
    name: "registry_search_entities",
    title: "Search legal entities by name",
    description:
      "Find registered business entities (LLCs, LPs, corporations) by name. Natural persons are not searchable." +
      REGISTRY_NOTE,
    input: z.object({
      query: z.string().min(1).max(500).describe("Entity name or part of one."),
      limit: Limit,
    }),
    path: "/v1/registry/search_entities",
    requires: "registry",
    run: (i: never) => {
      const v = i as { query: string; limit: number };
      return registrySearchEntitiesResult(v.query, v.limit);
    },
  },
  {
    name: "registry_owned_by",
    title: "Parcels owned by an entity",
    description:
      "Commercial parcels currently linked to a legal entity as owner of record (inferred links carry a confidence), each with the building it belongs to, plus a per-building summary so condominium units count once per building. On the hosted API, a call without a Pro or Team key gets the first three parcels, with every row of each and their buildings (the answer says how many were left out in portfolio_withheld and portfolio_note); a Pro or Team key gets every parcel." +
      REGISTRY_NOTE,
    input: z.object({
      entity_urn: z
        .string()
        .max(500)
        .describe("FactLot entity URN, e.g. fl:entity:us-tx:0801111111."),
    }),
    path: "/v1/registry/owned_by",
    requires: "registry",
    run: (i: never) =>
      registryOwnedByResult((i as { entity_urn: string }).entity_urn),
  },
  {
    name: "registry_recorded_facts",
    title: "Recorded sales and documents of a parcel",
    description:
      "Every recorded sale and document of a parcel (transaction.sale, transaction.deed, debt.mortgage_recorded, debt.mortgage_satisfaction_recorded), newest first in registry_get's order, each a whole fact with its citation, a page at a time. registry_get keeps the newest 50 of them (on the hosted API without a Pro or Team key, the newest sale or deed only); when it holds more, its recorded_facts_truncated gives the totals, and this tool reads the rest. predicate limits the page to one of the four. Pass next_cursor back as cursor for the next page; next_cursor is null on the last. totals counts each predicate's facts. A price or amount is as recorded, zero or nominal included; the sources do not say whether a sale was at arm's length. Parties are organisations only. On the hosted API this tool needs a Pro or Team key." +
      REGISTRY_NOTE,
    input: z.object({
      urn: z
        .string()
        .max(500)
        .describe("FactLot parcel URN, e.g. fl:parcel:us-36061:1012920015."),
      predicate: z
        .enum(RECORDED_PREDICATES)
        .optional()
        .describe("Only this predicate's facts."),
      cursor: z
        .string()
        .max(64)
        .optional()
        .describe(
          "next_cursor from the previous page; omit for the first page.",
        ),
      limit: z
        .number()
        .int()
        .min(1)
        .max(RECORDED_PAGE_MAX)
        .default(RECORDED_PAGE_DEFAULT)
        .describe(`Facts per page (1 to ${RECORDED_PAGE_MAX}).`),
    }),
    path: "/v1/registry/recorded_facts",
    requires: "registry",
    run: (i: never) => {
      const { urn, predicate, cursor, limit } = i as {
        urn: string;
        predicate?: string;
        cursor?: string;
        limit: number;
      };
      const page = registryRecordedFacts(urn, predicate, cursor, limit);
      if (page === "cursor")
        throw new ToolInputError([
          { path: "cursor", message: RECORDED_CURSOR_HELP },
        ]);
      if (!page) {
        const coverage = registryRecordMiss(urn);
        throw new NotFoundError(
          `no registry record for ${urn}: ${String(coverage.message)}`,
          coverage,
        );
      }
      return page;
    },
  },
  {
    name: "registry_coverage",
    title: "What the registry holds",
    description:
      "The counties (with parcel and building counts), entity registries, and crosswalk systems this FactLot Registry file holds, each with its sources and as-of dates. A miss outside these regions means not loaded, not absent." +
      REGISTRY_NOTE,
    input: z.object({
      fields: z
        .boolean()
        .optional()
        .describe(
          "true: each county also carries fields, the share of its parcels with each fact group it holds and its roll years with their value types.",
        ),
    }),
    path: "/v1/registry/coverage",
    requires: "registry",
    run: (i: never) =>
      registryCoverage((i as { fields?: boolean }).fields === true),
  },
  {
    name: "registry_tx_equity_candidates",
    title: "Texas unequal-appraisal candidates",
    description:
      "Houston (Harris County HCAD) & Texas commercial property unequal-appraisal comparable candidates (Tax Code §41.43(b)(3)), from one tax year of the subject's appraisal district roll (the newest year whose roll gives the subject a value, or tax_year), with every field of the subject and the candidates read from that year's roll only: same county and tax year, the same state property category code, improvement area within area_band of the subject's, year built within year_band years when both are known; parcels sharing the subject's neighborhood code first (when the roll gives one), then its ZIP code, then the rest of the county if fewer than min_matches. Optional narrowing, off by default: same_building_class, same_local_use_code, local_use_codes. Each candidate and the subject carry their roll fields: id, apn (the district's account number), value and value_basis, value_per_sf (that value divided by the improvement area, to the cent: the roll's figures and one division, not an opinion of value), market and appraised value, improvement and land area, year built, state property category, local use code, neighborhood code, building class, situs address, tax year, and the citation of the value fact; the subject adds its value history by tax year. Separate land and improvement values are not returned. calc_args gives the same subject and candidates with exactly calc_tx_unequal_appraisal's input fields (tax_year, subject, comparables; id = the FactLot URN, label = the situs address, nulls left out, no adjustments): the candidate list under the default rule, not a selection by FactLot, for the caller to review and edit (remove, add or adjust comparables, each adjustment with a reason) before passing it to calc_tx_unequal_appraisal. Order of operations: registry_tx_equity_candidates, then the person's review, then calc_tx_unequal_appraisal with the reviewed calc_args, then report_create. selection echoes the rule, the effective parameters, the tax year and roll sources used, the files the compared values come from (compared_files: as-of date, and whether the file is dated before July 25 of the tax year, the certification date in Tax Code §26.01(a)), the subject's category, class, use code and area (subject_summary), each narrowing parameter and whether it was applied, how many parcels each step of the rule left (steps), the candidates counted by building class and by local use code with the subject's own beside them (class_counts, use_code_counts), and which tier each candidate came from; selection_rule restates the parameters used (tax year, category, area band and year band with their bounds, the subject summary, the narrowing applied, the step counts, counts per tier) with a notice that the list is the default rule's output (the default rule with the narrowing listed, when a narrowing was applied). Each candidate's citation.document_id names its entry in sources, which gives that snapshot's license, attribution, ai_use and redistribution, which apply to that candidate. Candidates under FactLot's default rule, a design choice, not a legal standard; a person decides which, if any, to use. For evidence calculations only: FactLot does not represent property owners, file protests, or advise whether to protest. Not an appraisal or an opinion of value (Tex. Occ. Code §1103.003(1)); not legal or tax advice and not a substitute for the advice of an attorney. Never returns owner names, mailing addresses, or ownership facts: ownership is outside this comparison and is not needed for it. Texas parcels only. Tarrant County is not served by the hosted registry while the publisher's terms for AI use are unclear. On the hosted API, a call without a Pro or Team key gets the current roll year only in the subject's value_history (the answer says so); the candidates are unchanged." +
      REGISTRY_NOTE,
    input: z.object({ ...TxEquitySubjectFields, ...TxEquityParamFields }),
    path: "/v1/registry/tx_equity_candidates",
    requires: "registry",
    run: (i: never) => txEquityCandidatesFor(i as TxEquityCall),
  },
  {
    name: "registry_tx_equity_candidates_batch",
    title: "Texas unequal-appraisal candidates (batch)",
    description:
      "registry_tx_equity_candidates for many subjects in one call (1–50, e.g. a consultant's client parcels): each subject's id (your label, echoed back) and its urn, or county_fips and apn, plus the rule parameters once for every subject (area_band, year_band, min_matches, limit, tax_year, same_building_class, same_local_use_code, local_use_codes). Each entry of results is that subject's answer from registry_tx_equity_candidates (subject, candidates, calc_args, selection, selection_rule, sources, warnings) or that subject's error (error, message, issues, and coverage on a miss), so one subject outside Texas, in Tarrant County, or not in the registry does not fail the others; the Texas-only and Tarrant checks apply to each subject. The selection rule and the notice appear once at the top (rule, notice) instead of in every answer; summary counts subjects, answered and errors. Candidates per subject only: this tool never runs calc_tx_unequal_appraisal and never picks comparables; a person decides, for each subject, which candidates (if any) to use, and only those go to calc_tx_unequal_appraisal (each subject's calc_args is its candidate list in that tool's input shape, for review and editing first). Each candidate's source rights are in that subject's sources. For evidence calculations only: FactLot does not represent property owners, file protests, or advise whether to protest. Not an appraisal or an opinion of value (Tex. Occ. Code §1103.003(1)); not legal or tax advice and not a substitute for the advice of an attorney. Never returns owner names, mailing addresses, or ownership facts: ownership is outside this comparison. On the hosted API each answered subject counts as one registry lookup, and subjects with an error are given back (a subject not in the registry inside loaded coverage as an answer that finds nothing, not counted up to an hourly limit and counted past it); this batch tool needs a Pro or Team key; registry_tx_equity_candidates, one subject per call, stays within the free daily lookups." +
      REGISTRY_NOTE,
    input: z
      .object({
        subjects: z
          .array(
            z.object({
              id: z
                .string()
                .min(1)
                .max(200)
                .describe(
                  "Your label for this subject (a client or account), echoed back with its answer. Unique within the batch.",
                ),
              ...TxEquitySubjectFields,
            }),
          )
          .min(1)
          .max(TX_EQUITY_BATCH_MAX_SUBJECTS)
          .describe(
            "The subject parcels (1–50): each one's id and its urn, or county_fips and apn (with state_fips 48, or none).",
          ),
        ...TxEquityParamFields,
      })
      .superRefine((v, ctx) => {
        const ids = new Set<string>();
        v.subjects.forEach((s, i) => {
          if (ids.has(s.id))
            ctx.addIssue({
              code: "custom",
              path: ["subjects", i, "id"],
              message: `duplicate id "${s.id}"`,
            });
          ids.add(s.id);
        });
      }),
    path: "/v1/registry/tx_equity_candidates/batch",
    requires: "registry",
    run: (i: never) => {
      const { subjects, ...params } = i as Omit<
        TxEquityCall,
        "urn" | "state_fips" | "county_fips" | "apn"
      > & {
        subjects: ({ id: string } & Pick<
          TxEquityCall,
          "urn" | "state_fips" | "county_fips" | "apn"
        >)[];
      };
      const results = subjects.map(({ id, ...subject }) => {
        let answer: Record<string, unknown>;
        try {
          answer = txEquityCandidatesFor({ ...subject, ...params });
        } catch (err) {
          // No registry is no answer for any subject: the whole call fails, as the single tool does.
          if (err instanceof RegistryUnavailableError) throw err;
          const outcome = errorOutcome(err);
          if (outcome.ok) throw err;
          return { id, error: outcome.error };
        }
        const { notice: _notice, selection, ...rest } = answer;
        const { rule: _rule, ...perSubject } = selection as Record<
          string,
          unknown
        >;
        void _notice;
        void _rule;
        return { id, ...rest, selection: perSubject };
      });
      const errors = results.filter((r) => "error" in r).length;
      return {
        results,
        summary: {
          subjects: results.length,
          answered: results.length - errors,
          errors,
        },
        rule: TX_EQUITY_RULE,
        notice: TX_EQUITY_NOTICE,
      };
    },
  },
  {
    name: "registry_lookup_batch",
    title: "Look up many parcels (batch)",
    description:
      "Up to 50 parcels in any loaded state in one call (a loan tape, a broker's list, a client's accounts), each item naming one parcel by exactly one of: urn (a FactLot parcel URN); apn with state_fips and county_fips (3 digits), or with a 5-digit county_fips alone (as registry_resolve_parcel takes them); or address with the optional place fields registry_search_address takes (state, city, postal_code, county_fips). ref, your own row id, is echoed back. Each item is answered as the single tools answer it: registry_get for a URN, registry_resolve_parcel for an account, registry_search_address (20 results) for an address, then registry_get on the URN found. results lists one entry per item in input order (index, ref, by: urn, account or address, status): found gives parcel, a compact row: urn, label, record_status, account, property_category, use_code, improvement_area_sf, year_built, value (the newest roll year's entry of registry_get's value_history: tax_year, market and appraised value, as_of, value types, file and each value's citation), owner_of_record (the owner of record fact exactly as registry_get gives it, with the entity linked to it, or null; organisations only, natural persons are never stored), citations (each field's fact id, document id, locator and as-of date), sources (each cited document with its title, URI, read date, licence, ai_use and redistribution) and warnings; an address item also gives match (exact, and how many parcels the search returned). not_found gives message and coverage exactly as the single tool's miss gives them (the reason: county or state not loaded, street or house number not held); a URN not in the registry also carries registry_get's NotFound as error, with the same coverage registry_resolve_parcel gives for that county. An address is found when exactly one search result is exact, or when the search returned one parcel and it is in the place the address names; exact means the same street address and unit (the label's street line, normalized as the address index normalizes it, 'Street' = 'St', is the query's, a unit written as a bare number after the street counting as the unit, and both name the same unit or neither does) in the place the address names (when it names a city or ZIP code, in its text or the city and postal_code fields, the label has that ZIP code or city). Otherwise it is ambiguous, with reason: several_places (the address names no city or ZIP code and the results are in more than one county; a parcel is never picked across counties), same_address (several parcels have the address exactly: separate accounts at one address), place_differs (the one parcel found is not shown in the place named) or no_exact_match; candidates lists up to 5 of the search's result cards (the exact ones first; never an owner), with matches and a message. error gives the item's own error, so it does not fail the others: a wrong combination of fields (two of urn, apn and address, a field another mode takes, a missing county), a malformed or non-parcel URN, or an item the registry could not answer (RegistryUnavailable; after 5 such items the rest are not sent and say not attempted, and when no item at all is answered the whole call fails with RegistryUnavailable). An item whose fields fail the input schema (a wrong type, an unknown field, an empty ref, a URN over 500 characters) fails the whole call with InputError, uncharged. summary counts items, found, not_found, ambiguous and errors. On the hosted API this batch tool needs a Pro or Team key, and each item counts as the one call that identifies its parcel would count on its own (registry_resolve_parcel for an account or a URN, registry_search_address for an address): a found or ambiguous item counts one registry lookup; an item that finds nothing inside loaded coverage, a URN not in the registry included, is an answer that finds nothing (not counted up to an hourly limit, counted past it); a miss outside loaded coverage and an item with an error count none; the call needs one lookup per item left in the allowance to run, and one MCP request may make at most 500 registry service calls (an item counts 2), so a batch call past that is refused whole, uncharged. Facts as the sources publish them: not an appraisal, a valuation opinion or advice." +
      REGISTRY_NOTE,
    input: z.object({
      items: z
        .array(
          z.object({
            ref: z
              .string()
              .min(1)
              .max(200)
              .optional()
              .describe(
                "Your own id for this row (a loan number, a client account), echoed back with its answer.",
              ),
            urn: z
              .string()
              .max(500)
              .optional()
              .describe(
                "FactLot parcel URN, e.g. fl:parcel:us-48201:0011440000001.",
              ),
            apn: z
              .string()
              .max(200)
              .optional()
              .describe(
                "Parcel or account number as the county prints it (see registry_resolve_parcel), with state_fips and county_fips.",
              ),
            state_fips: z
              .string()
              .max(16)
              .optional()
              .describe('With apn: 2-digit state FIPS, e.g. "48".'),
            county_fips: z
              .string()
              .max(16)
              .optional()
              .describe(
                'With apn: 3-digit county FIPS with state_fips, or 5 digits alone ("48201"). With address: keeps the search to that county (5 digits, or 3 with state).',
              ),
            address: z
              .string()
              .max(500)
              .optional()
              .describe(
                "Street address, e.g. '1200 Main St, Houston, TX 77002', searched as registry_search_address searches it.",
              ),
            state: z
              .string()
              .max(40)
              .optional()
              .describe(
                "With address: state, two letters or full name; keeps the search to that state.",
              ),
            city: z
              .string()
              .max(100)
              .optional()
              .describe(
                "With address: city; orders the matches, never filters.",
              ),
            postal_code: z
              .string()
              .max(10)
              .optional()
              .describe(
                "With address: ZIP code; orders the matches, never filters.",
              ),
          }),
        )
        .min(1)
        .max(LOOKUP_BATCH_MAX_ITEMS)
        .describe(
          "The parcels (1–50), each by exactly one of urn, apn (with its county) or address.",
        ),
    }),
    path: "/v1/registry/lookup/batch",
    requires: "registry",
    run: (i: never) => {
      const outcome = lookupBatchSync(
        (i as { items: LookupItem[] }).items,
        (tool, input) => runTool(tool, input),
      );
      if (outcome.ok) return outcome.result;
      // No registry is no answer for any item: the whole call fails, as the single tools do.
      throw new RegistryUnavailableError(outcome.error.message);
    },
  },
];

/** Every FactLot tool, in a stable order. */
export const tools: readonly ToolSpec[] = [
  ...calcTools,
  ...ruleTools,
  ...idTools,
  ...docTools,
  ...packageTools,
  ...compTools,
  ...registryTools,
];

export function getTool(name: string): ToolSpec | undefined {
  return tools.find((t) => t.name === name);
}

type Checked =
  { tool: ToolSpec; data: unknown; args: unknown } | { error: ToolOutcome };

const inputFor = (c: {
  tool: ToolSpec;
  data: unknown;
  args: unknown;
}): unknown => (c.tool.rawInput ? c.args : c.data);

/**
 * Structural caps, unknown fields, whole-number percents and schema validation, in that order
 * (runTool, runToolAsync).
 */
function checkInput(name: string, args: unknown): Checked {
  const tool = getTool(name);
  if (!tool) {
    return {
      error: {
        ok: false,
        error: {
          error: "UnknownTool",
          message: `no FactLot tool named "${name}"`,
          issues: [],
        },
      },
    };
  }
  const kind =
    name.startsWith("calc_") || name.startsWith("rules_")
      ? "CalcInputError"
      : "InputError";
  // Structural caps first: an agent can send any JSON, and schema validation of a huge or
  // deeply nested value is itself the cost to avoid.
  const shape = inputShapeIssue(args ?? {});
  if (shape) {
    return {
      error: {
        ok: false,
        error: {
          error: kind,
          message: `invalid input: ${shape.path || "(root)"}: ${shape.message}`,
          issues: [shape],
        },
      },
    };
  }
  // A null for a named field is the field left out (agent frameworks send null for skipped
  // optionals); every later check, and the tool itself, sees the input without it.
  args = withoutNulls(schemaOf(tool), args ?? {});
  // Unknown fields next: validation would drop them silently, so a misspelled optional field
  // would change the answer with no sign.
  const unknown = unknownFields(schemaOf(tool), args).slice(
    0,
    INPUT_LIMITS.maxIssues,
  );
  if (unknown.length) {
    return {
      error: {
        ok: false,
        error: {
          error: kind,
          message: `invalid input: ${unknown.map((i) => `${i.path}: ${i.message}`).join("; ")}`,
          issues: unknown,
        },
      },
    };
  }
  // Whole-number percents next: a rate above 1 (8 for 8%) or a min_dscr above 10 is a unit slip
  // that some schemas bound and some do not, so one check covers every calculator.
  if (appliesUnitPolicy(name)) {
    const slips = unitSlipIssues(args, "", schemaOf(tool)).slice(
      0,
      INPUT_LIMITS.maxIssues,
    );
    if (slips.length)
      return {
        error: {
          ok: false,
          error: {
            error: kind,
            message: `invalid input: ${slips.map((i) => `${i.path}: ${i.message}`).join("; ")}`,
            issues: slips,
          },
        },
      };
  }
  const parsed = tool.input.safeParse(args);
  if (!parsed.success) {
    const all = parsed.error.issues;
    const issues = withRateHints(
      args,
      all.slice(0, INPUT_LIMITS.maxIssues).map((i) => ({
        path: i.path.join("."),
        message: i.message,
      })),
    );
    const more =
      all.length > issues.length
        ? `; and ${all.length - issues.length} more`
        : "";
    return {
      error: {
        ok: false,
        error: {
          error: kind,
          message: `invalid input: ${issues.map((i) => `${i.path || "(root)"}: ${i.message}`).join("; ")}${more}`,
          issues,
        },
      },
    };
  }
  return { tool, data: parsed.data, args };
}

/**
 * A tool's input after runTool's checks and schema defaults, or the outcome refusing it. Lets a
 * runner that answers a batch with single-tool calls elsewhere (the hosted registry service)
 * check each single call exactly as runTool would.
 */
export function checkToolInput(
  name: string,
  args: unknown,
): { ok: true; input: unknown } | (ToolOutcome & { ok: false }) {
  const c = checkInput(name, args);
  if ("error" in c) return c.error as ToolOutcome & { ok: false };
  return { ok: true, input: inputFor(c) };
}

/** A thrown domain error as an outcome; anything else is a bug and is rethrown. */
function errorOutcome(err: unknown): ToolOutcome {
  if (err instanceof CalcInputError) {
    return {
      ok: false,
      error: {
        error: "CalcInputError",
        message: err.message,
        issues: err.issues,
      },
    };
  }
  if (err instanceof FactLotIdError) {
    return {
      ok: false,
      error: { error: "FactLotIdError", message: err.message, issues: [] },
    };
  }
  if (err instanceof RegistryUnavailableError) {
    return {
      ok: false,
      error: {
        error: "RegistryUnavailable",
        message: err.message,
        issues: [],
      },
    };
  }
  if (err instanceof ToolInputError) {
    return {
      ok: false,
      error: {
        error: "InputError",
        message: err.message,
        issues: err.issues,
      },
    };
  }
  if (err instanceof ExchangeUnavailableError) {
    return {
      ok: false,
      error: { error: "ExchangeUnavailable", message: err.message, issues: [] },
    };
  }
  if (err instanceof NotFoundError) {
    const error: ToolError = {
      error: "NotFound",
      message: err.message,
      issues: [],
    };
    if (err.coverage !== undefined) error.coverage = err.coverage;
    return { ok: false, error };
  }
  throw err;
}

/**
 * Validate input and run a tool. Never throws for bad input: returns errors as data agents can act
 * on. Tools marked `async` (fact_package_verify, which checks Ed25519 signatures with WebCrypto)
 * need runToolAsync; every other tool runs here.
 */
export function runTool(name: string, args: unknown): ToolOutcome {
  const c = checkInput(name, args);
  if ("error" in c) return c.error;
  if (c.tool.async)
    return {
      ok: false,
      error: {
        error: "InputError",
        message: `${name} runs asynchronously (it verifies signatures with WebCrypto); call runToolAsync`,
        issues: [],
      },
    };
  try {
    return {
      ok: true,
      result: (c.tool.run as (i: unknown) => unknown)(inputFor(c)),
    };
  } catch (err) {
    return errorOutcome(err);
  }
}

/**
 * Answers a registry tool somewhere else (the hosted API's registry service). It receives the
 * input after the checks and schema defaults, and returns the outcome runTool would return.
 */
export type RegistryRunner = (
  name: string,
  input: unknown,
) => Promise<ToolOutcome>;

let registryRunner: RegistryRunner | undefined;
const registryRunnerStore = new AsyncLocalStorage<{
  runner: RegistryRunner | undefined;
}>();

/** Send registry tools to a runner instead of a local file (undefined: back to the local file). */
export function configureRegistryRunner(
  runner: RegistryRunner | undefined,
): void {
  registryRunner = runner;
}

/** Run `fn` with a request-scoped registry runner, isolated from concurrent requests. */
export function runWithRegistryRunner<T>(
  runner: RegistryRunner | undefined,
  fn: () => T,
): T {
  return registryRunnerStore.run({ runner }, fn);
}

function activeRegistryRunner(): RegistryRunner | undefined {
  const scoped = registryRunnerStore.getStore();
  return scoped !== undefined ? scoped.runner : registryRunner;
}

/** Whether registry tools can answer here: a registry runner, or a registry file. */
export function registryAvailable(): boolean {
  return activeRegistryRunner() !== undefined || registryPath() !== undefined;
}

/**
 * A registry service's candidate answer with `calc_args` and `selection_rule`, built here from the answer's own
 * fields when the service (a registry Worker deployed before they existed) left them out: single answers and each
 * answered subject of a batch. Answers that carry them, and every other outcome, pass through unchanged.
 */
function withCalcArgs(name: string, outcome: ToolOutcome): ToolOutcome {
  if (!outcome.ok) return outcome;
  const result = outcome.result as Record<string, unknown>;
  if (name === "registry_tx_equity_candidates")
    return { ok: true, result: withTxEquityCalcArgs(result) };
  if (
    name === "registry_tx_equity_candidates_batch" &&
    Array.isArray(result.results)
  )
    return {
      ok: true,
      result: {
        ...result,
        results: (result.results as Record<string, unknown>[]).map((r) =>
          "error" in r ? r : withTxEquityCalcArgs(r),
        ),
      },
    };
  return outcome;
}

/** runTool for every tool, including asynchronous ones. The MCP server and REST API use this. */
export async function runToolAsync(
  name: string,
  args: unknown,
): Promise<ToolOutcome> {
  const c = checkInput(name, args);
  if ("error" in c) return c.error;
  const activeRunner = activeRegistryRunner();
  if (c.tool.requires === "registry" && activeRunner) {
    try {
      return withCalcArgs(name, await activeRunner(name, inputFor(c)));
    } catch {
      return {
        ok: false,
        error: {
          error: "RegistryUnavailable",
          message: "the registry service did not answer; retry in a moment",
          issues: [],
        },
      };
    }
  }
  try {
    const args = inputFor(c);
    const result = await (c.tool.run as (i: unknown) => unknown)(args);
    return {
      ok: true,
      // The hosted service signs the result of a tool that computes what fact_package_send carries.
      result:
        name === "audit_expense_portfolio"
          ? await attestPortfolio(
              args as z.output<typeof AuditExpensePortfolioInput>,
              result,
              CATALOG_VERSION,
            )
          : name in ATTESTED_TOOLS
            ? await attestResult(name, args, result, CATALOG_VERSION)
            : result,
    };
  } catch (err) {
    return errorOutcome(err);
  }
}

const schemaCache = new WeakMap<ToolSpec, Record<string, unknown>>();
function schemaOf(tool: ToolSpec): Record<string, unknown> {
  let s = schemaCache.get(tool);
  if (!s) schemaCache.set(tool, (s = inputJsonSchema(tool)));
  return s;
}

/** JSON Schema (draft 2020-12) of a tool's input, without the `$schema` key. */
export function inputJsonSchema(tool: ToolSpec): Record<string, unknown> {
  const schema = z.toJSONSchema(tool.input, {
    io: "input",
    unrepresentable: "any",
  }) as Record<string, unknown>;
  delete schema.$schema;
  return schema;
}
