// Ambient declarations so the Next.js typecheck can follow the literal dynamic
// import of the Deno-only Youth Republic link module (needed for the Supabase
// edge bundler to include it). Runtime types come from Deno itself.
declare const Deno: {
  env: { get(key: string): string | undefined };
  [key: string]: unknown;
};

declare module "https://deno.land/x/djwt@v3.0.2/mod.ts" {
  export function create(...args: any[]): Promise<string>;
  export function verify(...args: any[]): Promise<any>;
  export function getNumericDate(exp: number | Date): number;
}
