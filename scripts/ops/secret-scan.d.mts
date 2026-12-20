export interface SecretScanFinding {
  path: string;
  line: number;
  rule: string;
}
export function scanText(path: string, text: string): SecretScanFinding[];
export function trackedFiles(cwd?: string): string[];
export function scanTracked(cwd?: string): SecretScanFinding[];
