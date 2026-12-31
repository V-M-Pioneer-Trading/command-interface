// The few Node calls a test needs to run a browser (`map/mapTextWidth.test.tsx`). The app has no `@types/node`.
declare module "node:child_process" {
  export function execFileSync(file: string, args: readonly string[], options: { encoding: "utf8"; timeout: number; stdio: ["ignore", "pipe", "ignore"]; maxBuffer?: number }): string;
}
declare module "node:fs" {
  export function existsSync(path: string): boolean;
  export function mkdtempSync(prefix: string): string;
  export function rmSync(path: string, options: { recursive: true; force: true; maxRetries: number }): void;
  export function writeFileSync(path: string, data: string): void;
}
declare module "node:os" {
  export function tmpdir(): string;
}
declare module "node:url" {
  export function pathToFileURL(path: string): { href: string };
}
declare const process: { env: Record<string, string | undefined> };
