// The web app compiles against Node types only — bun's own types are installed for the
// packages, not for this app, and its tsconfig is shared. The pure modules under lib/ are
// still worth testing with `bun test`, so this declares the slice of the runner they use.
// Delete this file the day `@types/bun` is added to @dex/web.
declare module "bun:test" {
  interface Matchers {
    toBe(expected: unknown): void;
    toEqual(expected: unknown): void;
    toHaveLength(length: number): void;
    toContain(expected: unknown): void;
    toBeLessThan(expected: number): void;
    toBeGreaterThan(expected: number): void;
  }

  export function describe(label: string, body: () => void): void;
  export function test(label: string, body: () => void | Promise<void>): void;
  export function expect(value: unknown): Matchers;
}
