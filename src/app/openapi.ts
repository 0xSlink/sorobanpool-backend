import { Controller, Get, Inject, RequestMethod } from '@nestjs/common';
import { METHOD_METADATA, PATH_METADATA } from '@nestjs/common/constants.js';
import { PUBLIC_KEY, Public, ROLES_KEY } from './http.js';
import { OPENAPI_EXAMPLES } from './openapi-examples.js';
import { API_SCHEMAS, OPERATION_BODIES } from './openapi-schemas.js';

type Ctor = abstract new (...args: never[]) => object;

const METHODS: Record<number, string> = {
  [RequestMethod.GET]: 'get', [RequestMethod.POST]: 'post', [RequestMethod.PUT]: 'put', [RequestMethod.DELETE]: 'delete', [RequestMethod.PATCH]: 'patch',
};

const join = (...p: string[]) => '/' + p.map((s) => s.replace(/^\/+|\/+$/g, '')).filter(Boolean).join('/');

/** Nest default verbs when no @Get/@Post/etc. decorator is present. */
const DEFAULT_METHODS = ['get', 'post', 'put', 'delete', 'patch', 'options', 'head'] as const;

/** Normalize a path the same way Nest/Express matches it: collapse slashes, drop trailing slash, keep leading slash. */
export function normalizePath(path: string): string {
  const n = '/' + path.replace(/\/+/g, '/').replace(/^\/+|\/+$/g, '');
  return n === '' ? '/' : n;
}

/**
 * Describes a registered HTTP route in the running server. `path` is the full Express path (e.g. `/v1/pools/:id`).
 */
export interface RegisteredRoute {
  method: string;
  path: string;
}

/** Read every registered route from a Nest application (after `init()`). */
export function listRegisteredRoutes(app: { getHttpServer: () => unknown }): RegisteredRoute[] {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const server = app.getHttpServer() as any;
  const stack: any[] = server?._events?.request?._router?.stack ?? server?._router?.stack ?? [];
  const out: RegisteredRoute[] = [];
  const walk = (layers: any[], prefix: string): void => {
    for (const layer of layers) {
      if (layer.route?.path !== undefined) {
        const path = normalizePath(prefix + String(layer.route.path));
        const methods = Object.keys(layer.route.methods ?? {}).filter((m) => layer.route.methods[m]);
        for (const m of methods) out.push({ method: m.toLowerCase(), path });
      } else if (layer.name === 'router' && Array.isArray(layer.handle?.stack)) {
        // Mounted Nest module/router; the regexp carries the mount prefix.
        const src: string = layer.regexp?.source ?? '';
        const m = src.match(/^\\\/\??\\\/?([^\\?]*)/);
        const seg = m?.[1]?.replace(/\\\//g, '/') ?? '';
        walk(layer.handle.stack, prefix + (seg ? `/${seg}` : ''));
      }
    }
  };
  walk(stack, '');
  // de-dup (Nest can register the same method/path twice in edge cases)
  const seen = new Set<string>();
  return out.filter((r) => {
    const k = `${r.method} ${r.path}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

/** Operation keys (`get /v1/health`) derived from the OpenAPI paths object. */
export function listSpecOperations(doc: { paths?: Record<string, Record<string, unknown>> }): Set<string> {
  const out = new Set<string>();
  for (const [path, methods] of Object.entries(doc.paths ?? {})) {
    for (const method of Object.keys(methods)) out.add(`${method.toLowerCase()} ${normalizePath(path)}`);
  }
  return out;
}

/**
 * Routes that exist on the server but are intentionally undocumented in OpenAPI. Keep narrow and justified.
 * `/` is the framework root (no controller); everything else should be documented.
 */
export const OPENAPI_ROUTE_ALLOWLIST: ReadonlySet<string> = new Set<string>([
  // e.g. 'get /v1/internal/debug' — none today
]);

export interface OpenApiDrift {
  missingInSpec: string[];   // live routes with no spec entry
  missingInServer: string[]; // spec entries with no live route
}

/**
 * Compare live registered routes to the spec. Only v1 API routes are considered; OPTIONS/HEAD and the bare root
 * are ignored. An allow-listed live route is not reported as missing.
 */
export function diffOpenApiRoutes(routes: readonly RegisteredRoute[], doc: { paths?: Record<string, Record<string, unknown>> }): OpenApiDrift {
  const spec = listSpecOperations(doc);
  const live = new Set<string>();
  for (const r of routes) {
    if (r.method === 'options' || r.method === 'head') continue;
    const key = `${r.method} ${normalizePath(r.path)}`;
    if (!key.includes(' /v1/')) continue;
    if (OPENAPI_ROUTE_ALLOWLIST.has(key)) continue;
    live.add(key);
  }
  const missingInSpec = [...live].filter((k) => !spec.has(k)).sort();
  const missingInServer = [...spec].filter((k) => k.includes(' /v1/') && !live.has(k) && !OPENAPI_ROUTE_ALLOWLIST.has(k)).sort();
  return { missingInSpec, missingInServer };
}

/**
 * Builds an OpenAPI 3.1 document from controller metadata: paths, methods, auth and role requirements, path parameters.
 * Request/response bodies come from openapi-schemas.ts for the operations listed there (#152); the rest are described
 * in docs/api.md. The most used operations also carry request and response examples (openapi-examples.ts, #178).
 */
export function buildOpenApi(controllers: readonly Ctor[], prefix = '/v1'): Record<string, unknown> {
  const paths: Record<string, Record<string, unknown>> = {};
  for (const c of controllers) {
    const base = String(Reflect.getMetadata(PATH_METADATA, c) ?? '');
    for (const name of Object.getOwnPropertyNames(c.prototype)) {
      if (name === 'constructor') continue;
      // Descriptors, not property reads: some controllers define getters that would run against a missing instance.
      const handler = Object.getOwnPropertyDescriptor(c.prototype, name)?.value as object | undefined;
      if (typeof handler !== 'function') continue;
      const method = Reflect.getMetadata(METHOD_METADATA, handler) as number | undefined;
      if (method === undefined || !(method in METHODS)) continue;
      const sub = String(Reflect.getMetadata(PATH_METADATA, handler) ?? '');
      const express = join(prefix, base, sub);
      const path = express.replace(/:(\w+)/g, '{$1}');
      const isPublic = Reflect.getMetadata(PUBLIC_KEY, handler) === true;
      const roles = (Reflect.getMetadata(ROLES_KEY, handler) as string[] | undefined) ?? [];
      const params = [...express.matchAll(/:(\w+)/g)].map((m) => ({ name: m[1]!, in: 'path', required: true, schema: { type: 'string' } }));
      const operationId = `${c.name}.${name}`;
      const body = OPERATION_BODIES[operationId];
      const ex = OPENAPI_EXAMPLES[operationId];
      // Schema (#152) and example (#178) share one media object when both exist.
      const json = (schema: unknown, example: unknown) => ({
        'application/json': { ...(schema !== undefined ? { schema } : {}), ...(example !== undefined ? { example } : {}) },
      });
      const hasRequest = body?.request !== undefined || ex?.request !== undefined;
      const hasResponse = body?.response !== undefined || ex !== undefined;
      (paths[path] ??= {})[METHODS[method]!] = {
        operationId,
        tags: [c.name.replace(/Controller$/, '')],
        ...(params.length ? { parameters: params } : {}),
        ...(isPublic ? { security: [] } : { security: [{ bearerAuth: [] }] }),
        ...(roles.length ? { 'x-roles': roles } : {}),
        ...(hasRequest ? { requestBody: { required: true, content: json(body?.request, ex?.request) } } : {}),
        responses: {
          '200': hasResponse ? { description: 'Success', content: json(body?.response, ex?.response) } : { description: 'Success' },
          '400': { description: 'Validation error' },
          '429': { description: 'Rate limited' },
        },
      };
    }
  }
  return {
    openapi: '3.1.0',
    info: { title: 'SorobanPool API', version: '1.0.0', description: 'Bearer JWT unless an operation is public. Errors are {error, message}.' },
    components: { securitySchemes: { bearerAuth: { type: 'http', scheme: 'bearer', bearerFormat: 'JWT' } }, schemas: API_SCHEMAS },
    paths: Object.fromEntries(Object.entries(paths).sort(([a], [b]) => a.localeCompare(b))),
  };
}

export const OPENAPI_DOC = Symbol('OPENAPI_DOC');

@Controller('openapi.json')
export class OpenApiController {
  constructor(@Inject(OPENAPI_DOC) private readonly doc: Record<string, unknown>) {}
  @Public() @Get()
  get(): Record<string, unknown> {
    return this.doc;
  }
}
