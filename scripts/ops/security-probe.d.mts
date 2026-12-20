export interface ProbeResultItem {
  status: "PASS" | "WARN" | "FAIL";
  check: string;
  detail: string;
}
export interface ProbeOptions {
  targets?: Record<string, string>;
  fetchFn?: (
    input: string | URL | Request,
    init?: RequestInit,
  ) => Promise<Response>;
  tlsFn?: (
    hostname: string,
    port?: number,
    timeoutMs?: number,
  ) => Promise<{ ok: boolean; protocol: string; daysRemaining: number }>;
  strict?: boolean;
  timeoutMs?: number;
}
export function runMultiOriginSecurityProbe(opts?: ProbeOptions): Promise<{
  ok: boolean;
  results: ProbeResultItem[];
  failedCount: number;
}>;
