// Zod validation for every route (EC-L4-01). Each handler argument that comes
// from the request is declared with @ZBody / @ZParams / @ZQuery, which parse it
// with a Zod schema and answer 400 with the issues. Handlers without input say
// so explicitly with @NoInput(). The coverage test fails on any route that
// declares neither.
import { BadRequestException, createParamDecorator, type ExecutionContext } from "@nestjs/common";
import "reflect-metadata";
import type { ZodType } from "zod";

export const ZOD_ROUTE = "carrot:zod-route";

type Source = "body" | "params" | "query";

function mark(target: object, key: string | symbol | undefined) {
  if (key === undefined) return;
  const fn = (target as Record<string | symbol, unknown>)[key];
  if (typeof fn === "function") Reflect.defineMetadata(ZOD_ROUTE, true, fn);
}

export function parseOrThrow<T>(schema: ZodType<T>, value: unknown): T {
  const r = schema.safeParse(value);
  if (r.success) return r.data;
  throw new BadRequestException({
    statusCode: 400,
    error: "Bad Request",
    message: "validation failed",
    issues: r.error.issues.map((i) => ({ path: i.path.map(String).join("."), message: i.message })),
  });
}

const fromRequest = createParamDecorator((data: { source: Source; schema: ZodType }, ctx: ExecutionContext) => {
  const req = ctx.switchToHttp().getRequest<Record<Source, unknown>>();
  const raw = req[data.source] ?? {};
  return parseOrThrow(data.schema, data.source === "body" ? raw : { ...(raw as object) });
});

const zodParam =
  (source: Source) =>
  (schema: ZodType): ParameterDecorator =>
  (target, key, index) => {
    mark(target, key);
    fromRequest({ source, schema })(target, key, index);
  };

export const ZBody = zodParam("body");
export const ZParams = zodParam("params");
export const ZQuery = zodParam("query");

/** Declares that the route takes no body, params or query. */
export const NoInput = (): MethodDecorator => (target, key) => mark(target, key);
