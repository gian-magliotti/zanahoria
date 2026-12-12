// JSON with bigint support for the dev chain bridge: bigints travel as
// {"$bigint": "123"} and come back as bigint. DTOs use plain strings instead.
export const toWire = (value: unknown): string =>
  JSON.stringify(value, (_k, v: unknown) => (typeof v === "bigint" ? { $bigint: v.toString() } : v));

export const fromWire = <T = unknown>(text: string): T =>
  JSON.parse(text, (_k, v: unknown) => {
    if (v && typeof v === "object" && !Array.isArray(v)) {
      const o = v as Record<string, unknown>;
      const keys = Object.keys(o);
      if (keys.length === 1 && keys[0] === "$bigint" && typeof o.$bigint === "string" && /^-?\d+$/.test(o.$bigint)) {
        return BigInt(o.$bigint);
      }
    }
    return v;
  }) as T;

/** Re-hydrate a value that went through JSON.parse already (e.g. a Nest body). */
export const reviveBigints = <T = unknown>(value: unknown): T => fromWire<T>(JSON.stringify(value));
