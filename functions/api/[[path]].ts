/**
 * Cloudflare Pages Function: routes every /api/* request to the Hono app.
 * Static pages are served by Cloudflare Pages from ./dist (SPA fallback is built in).
 */
import app from '../../worker/index'
import type { Env } from '../../worker/env'

export const onRequest: PagesFunction<Env> = (ctx) => {
  const executionCtx = {
    waitUntil: (p: Promise<unknown>) => ctx.waitUntil(p),
    passThroughOnException: () => ctx.passThroughOnException(),
    props: {},
  } as unknown as ExecutionContext
  return app.fetch(ctx.request, ctx.env, executionCtx)
}
