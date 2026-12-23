import { z } from "zod";

import {
  CalcInputError,
  Trace,
  fmtNum,
  fmtPct,
  parseInput,
  powInt,
  round,
  warnHighRate,
} from "./core.ts";
import type { CalcResult } from "./core.ts";

/** Cash-flow caps: 10,000 periods for NPV (linear cost), 1,200 for IRR (100 years monthly; the
 * root scan evaluates the NPV about 1,100 times plus bisection, so cost grows with the count). */
export const MAX_NPV_CASH_FLOWS = 10_000;
export const MAX_IRR_CASH_FLOWS = 1_200;

const cashFlows = (max: number) =>
  z
    .array(z.number().finite())
    .min(2)
    .max(max)
    .describe(
      `Periodic cash flows at t = 0, 1, 2, …; negative for outflows (e.g. purchase price at t = 0). At most ${max}.`,
    );

export const NpvInput = z.strictObject({
  /** Cash flows at t = 0, 1, 2, ... periods. */
  cash_flows: cashFlows(MAX_NPV_CASH_FLOWS),
  rate: z
    .number()
    .finite()
    .gt(-1)
    .lte(1)
    .describe(
      "Discount rate per period as a decimal between -1 (exclusive) and 1, e.g. 0.08 for 8%. Match the cash-flow period: for monthly flows pass the monthly rate (e.g. 0.06 ÷ 12 = 0.005).",
    ),
});
export type NpvInput = z.input<typeof NpvInput>;

/** Σ CF_t ÷ (1 + r)^t for t = 0, 1, 2, …, summed in order. Shared by every discounting calculator. */
export function npvAt(flows: number[], r: number): number {
  return flows.reduce((acc, cf, t) => acc + cf / powInt(1 + r, t), 0);
}

export function npv(raw: NpvInput): CalcResult<{ npv: number }> {
  const input = parseInput(NpvInput, raw);
  const t = new Trace();
  const rawVal = npvAt(input.cash_flows, input.rate);
  if (!Number.isFinite(rawVal))
    throw new CalcInputError(
      "cash flows overflow floating-point range at this discount rate",
    );
  const v = t.step(
    "NPV",
    round(rawVal, 2),
    `Σ CF_t ÷ (1 + ${fmtNum(input.rate)})^t`,
  );
  if (Math.abs(rawVal) >= 1e-8 && v === 0)
    t.warn(
      `Unrounded NPV (${fmtNum(rawVal, 8)}) is smaller than half a cent and rounds to $0.00.`,
    );
  warnHighRate(t, "rate", input.rate, 0.35);
  return t.result("calc.npv", 1, { npv: v });
}

export const IrrInput = z.strictObject({
  cash_flows: cashFlows(MAX_IRR_CASH_FLOWS),
  periods_per_year: z
    .number()
    .int()
    .positive()
    .max(366)
    .default(1)
    .describe(
      "Cash-flow periods per year, used only to annualize the result: 1 for annual flows, 4 for quarterly, 12 for monthly.",
    ),
});
export type IrrInput = z.input<typeof IrrInput>;

/** Σ |CF_t| ÷ (1 + r)^t for t = 0, 1, 2, …, condition-number scale of npvAt(flows, r). */
function absNpvAt(flows: number[], r: number): number {
  return flows.reduce((acc, cf, t) => acc + Math.abs(cf) / powInt(1 + r, t), 0);
}

/** d(NPV)/dr = −Σ t × CF_t ÷ (1 + r)^(t + 1), summed in order using powInt for cross-SDK determinism. */
function npvDerivAt(flows: number[], r: number): number {
  return flows.reduce(
    (acc, cf, t) => (t === 0 ? acc : acc - (t * cf) / powInt(1 + r, t + 1)),
    0,
  );
}

/**
 * IRR, solved deterministically: scan per-period rates from -99.99% to 1000% (0.1% steps
 * across -50%..150% and 1% outside, plus derivative critical-point subdivision and stationary
 * tangential-root detection on non-conventional series so close double-roots and exact even-
 * multiplicity roots are found), bisect each bracket to 1e-12, and return the root nearest zero.
 */
export function irr(
  raw: IrrInput,
): CalcResult<{ irr_periodic: number; irr_annual: number; roots: number[] }> {
  const input = parseInput(IrrInput, raw);
  const t = new Trace();
  const flows = input.cash_flows;
  if (!flows.some((c) => c > 0) || !flows.some((c) => c < 0)) {
    throw new CalcInputError(
      "IRR needs at least one positive and one negative cash flow",
    );
  }

  let signChanges = 0;
  let prevSign = 0;
  for (const c of flows) {
    const s = Math.sign(c);
    if (s !== 0) {
      if (prevSign !== 0 && s !== prevSign) signChanges++;
      prevSign = s;
    }
  }

  const grid = [-0.9999];
  for (let i = -99; i <= -51; i++) grid.push(i / 100);
  for (let i = -500; i <= 1500; i++) grid.push(i / 1000);
  for (let i = 151; i <= 1000; i++) grid.push(i / 100);

  const isTangentialZero = (r: number): boolean => {
    const f = npvAt(flows, r);
    const scale = absNpvAt(flows, r);
    const df = npvDerivAt(flows, r);
    return (
      Number.isFinite(f) &&
      Number.isFinite(scale) &&
      Number.isFinite(df) &&
      scale > 0 &&
      Math.abs(f) <= 1e-11 * scale &&
      Math.abs(df) <= 1e-7 * scale
    );
  };

  const rawRoots: number[] = [];
  for (let i = 1; i < grid.length; i++) {
    const a = grid[i - 1] as number;
    const b = grid[i] as number;
    const fA = npvAt(flows, a);
    const fB = npvAt(flows, b);
    // Near -100% a long series underflows (1 + r)^t to 0 and the NPV is ±Infinity or NaN: no
    // sign to bracket, so no root is reported there (calc.irr@2+; @1 reported spurious roots).
    if (!Number.isFinite(fA) || !Number.isFinite(fB)) continue;

    let segments: [number, number][] = [[a, b]];
    if (signChanges > 1) {
      let dLo = a;
      let dHi = b;
      let dA = npvDerivAt(flows, dLo);
      const dB = npvDerivAt(flows, dHi);
      if (Number.isFinite(dA) && Number.isFinite(dB)) {
        if (dA === 0 && isTangentialZero(a)) rawRoots.push(round(a, 10));
        if (dB === 0 && b === 10 && isTangentialZero(b))
          rawRoots.push(round(b, 10));
        if (dA !== 0 && dB !== 0 && Math.sign(dA) !== Math.sign(dB)) {
          for (let k = 0; k < 80; k++) {
            const mid = (dLo + dHi) / 2;
            const dMid = npvDerivAt(flows, mid);
            if (!Number.isFinite(dMid) || dMid === 0) {
              dLo = mid;
              dHi = mid;
              break;
            }
            if (Math.sign(dMid) === Math.sign(dA)) {
              dLo = mid;
              dA = dMid;
            } else {
              dHi = mid;
            }
          }
          const c = (dLo + dHi) / 2;
          if (isTangentialZero(c)) rawRoots.push(round(c, 10));
          if (c > a && c < b && Number.isFinite(npvAt(flows, c)))
            segments = [
              [a, c],
              [c, b],
            ];
        }
      }
    }

    for (const [segLo, segHi] of segments) {
      let lo = segLo;
      let hi = segHi;
      let fLo = npvAt(flows, lo);
      const fHi = npvAt(flows, hi);
      if (!Number.isFinite(fLo) || !Number.isFinite(fHi)) continue;
      if (fLo === 0) {
        rawRoots.push(round(lo, 10));
        const nudge = lo + (hi - lo) * 1e-6;
        const fNudge = npvAt(flows, nudge);
        if (
          !Number.isFinite(fNudge) ||
          fHi === 0 ||
          Math.sign(fNudge) === Math.sign(fHi)
        )
          continue;
        lo = nudge;
        fLo = fNudge;
      }
      if (fHi === 0) {
        if (hi === 10) rawRoots.push(round(hi, 10));
        continue;
      }
      if (Math.sign(fLo) === Math.sign(fHi)) continue;
      for (let k = 0; k < 200 && hi - lo > 1e-12; k++) {
        const mid = (lo + hi) / 2;
        const fMid = npvAt(flows, mid);
        if (fMid === 0) {
          lo = mid;
          hi = mid;
          break;
        }
        if (Math.sign(fMid) === Math.sign(fLo)) {
          lo = mid;
          fLo = fMid;
        } else {
          hi = mid;
        }
      }
      rawRoots.push(round((lo + hi) / 2, 10));
    }
  }
  rawRoots.sort((x, y) => x - y);
  const unique: number[] = [];
  for (const r of rawRoots) {
    const prev = unique.at(-1);
    if (prev === undefined) {
      unique.push(r);
      continue;
    }
    const tangential = isTangentialZero(r) || isTangentialZero(prev);
    if (r - prev > (tangential ? 1e-6 : 1e-7)) {
      unique.push(r);
    } else if (tangential) {
      if (Math.abs(npvDerivAt(flows, r)) < Math.abs(npvDerivAt(flows, prev))) {
        unique[unique.length - 1] = r;
      }
    } else if (Math.abs(npvAt(flows, r)) < Math.abs(npvAt(flows, prev))) {
      unique[unique.length - 1] = r;
    }
  }
  if (unique.length === 0)
    throw new CalcInputError(
      "no IRR found between -99.99% and 1000% per period",
    );
  const periodic = unique.reduce((a, b) => (Math.abs(b) < Math.abs(a) ? b : a));
  if (unique.length > 1) {
    t.warn(
      `Multiple IRRs exist (${unique.map((r) => fmtPct(r, 4)).join(", ")}); returned the one nearest 0%.`,
    );
  } else if (signChanges > 1) {
    t.warn(
      `Cash flows change sign ${signChanges} times (non-conventional series); only one IRR was found between -99.99% and 1000% per period, though additional roots may exist outside that range.`,
    );
  }
  const annual = powInt(1 + periodic, input.periods_per_year) - 1;
  if (!Number.isFinite(annual))
    throw new CalcInputError("annualized IRR overflows floating-point range");
  t.step(
    "Periodic IRR",
    round(periodic, 8),
    "r such that Σ CF_t ÷ (1 + r)^t = 0",
  );
  t.step(
    "NPV at periodic IRR",
    round(npvAt(flows, periodic), 2),
    "Σ CF_t ÷ (1 + r)^t at solved periodic IRR",
    "USD",
  );
  t.step(
    "Annualized IRR",
    round(annual, 8),
    `(1 + r)^${input.periods_per_year} − 1 = ${fmtPct(annual, 3)}`,
  );
  return t.result("calc.irr", 4, {
    irr_periodic: round(periodic, 8),
    irr_annual: round(annual, 8),
    roots: unique.map((r) => round(r, 8)),
  });
}
