/**
 * Host half of dsh-nook.
 *
 * The only thing the Host owns is delivery: a read-only route that serves the
 * vendored kawaii diorama pages (plus three.js and the catalog) to the browser
 * half, and the conversation-background settings the browser reads once at
 * startup.
 *
 * Why a route instead of the client bundle: each scene is a self-contained
 * WebGL document of its own, so it has to render in its own browsing context.
 * The route serves exactly three extensions below `<package>/scenes`, with no
 * directory traversal, no writes, and no user-supplied path join.
 *
 * Every request goes through the composition's `connection` admission first:
 * `webServer` alone answers whoever reaches the port, while `connection` owns
 * the Host/Origin fence and the owner's browser cookie. Asking it per request
 * puts this route at the same trust level as the rest of the Web app — a
 * cross-site page, or anything without the session cookie, gets the fence's
 * 401/403 instead of a diorama. The browser half only embeds these pages from
 * the same origin, so its own requests carry the cookie and pass.
 */
import { readFile, stat } from 'node:fs/promises'
import { dirname, join, relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

/** Cordis function-plugin name. */
export const name = 'nook'

/** The route carrier; everything else is package-local file reading. */
export const inject = ['webServer']

/** Route prefix the browser half resolves scene documents against. */
const ROUTE_PREFIX = '/nook-scenes'

/** Extensions the route answers; anything else is a 404. */
const MEDIA_TYPES = new Map([
  ['.html', 'text/html; charset=utf-8'],
  ['.js', 'text/javascript; charset=utf-8'],
  ['.json', 'application/json; charset=utf-8'],
])

/** Settings served with the catalog; the browser half treats them as defaults. */
const DEFAULTS = Object.freeze({
  enabled: true,
  scene: 'random',
  opacity: 1,
  rotateSeconds: 0,
})

const packageDir = dirname(fileURLToPath(import.meta.url))
const scenesDir = join(packageDir, 'scenes')

/** Coerce the row's raw config into the exact shape the browser half expects. */
function normalizeConfig(raw) {
  const source = raw !== null && typeof raw === 'object' ? raw : {}
  const opacity = Number(source.opacity)
  const rotateSeconds = Number(source.rotateSeconds)
  const scene = typeof source.scene === 'string' ? source.scene.trim() : ''
  return {
    enabled: source.enabled === undefined ? DEFAULTS.enabled : source.enabled !== false,
    scene: scene === '' ? DEFAULTS.scene : scene,
    opacity: Number.isFinite(opacity) ? Math.min(1, Math.max(0.35, opacity)) : DEFAULTS.opacity,
    rotateSeconds: Number.isFinite(rotateSeconds)
      ? Math.min(3600, Math.max(0, Math.round(rotateSeconds)))
      : DEFAULTS.rotateSeconds,
  }
}

/**
 * Read and validate the build-time scene catalog.
 *
 * It is read per manifest request rather than cached for the plugin's life, so
 * regenerating `scenes/` (a data change, not a code change) reaches an already
 * running Host on the next page load instead of needing a restart.
 */
async function loadCatalog(logger) {
  try {
    const text = await readFile(join(scenesDir, 'catalog.json'), 'utf8')
    const parsed = JSON.parse(text)
    const scenes = Array.isArray(parsed?.scenes) ? parsed.scenes : []
    const valid = scenes.filter(scene => typeof scene?.id === 'string'
      && typeof scene?.file === 'string'
      && typeof scene?.title === 'string'
      && typeof scene?.domain === 'string')
    if (valid.length !== scenes.length) {
      logger?.warn?.(`nook: dropped ${scenes.length - valid.length} malformed catalog entries`)
    }
    return valid
  } catch (error) {
    logger?.warn?.(`nook: no usable scenes/catalog.json (${error instanceof Error ? error.message : String(error)})`)
    return []
  }
}

/** Resolve one request-relative path inside the scenes directory, or null. */
function resolveScenePath(relativePath) {
  let decoded
  try {
    decoded = decodeURIComponent(relativePath)
  } catch {
    return null
  }
  if (decoded === '' || decoded.includes('\0')) return null
  const target = resolve(scenesDir, decoded)
  const inside = relative(scenesDir, target)
  if (inside === '' || inside.startsWith('..') || inside.startsWith(`..${sep}`)) return null
  return target
}

/** Media type of a resolved path, or undefined when the extension is not served. */
function mediaTypeOf(path) {
  const dot = path.lastIndexOf('.')
  return dot === -1 ? undefined : MEDIA_TYPES.get(path.slice(dot).toLowerCase())
}

function notFound() {
  return new Response('not found', { status: 404, headers: { 'content-type': 'text/plain; charset=utf-8' } })
}

/**
 * Ask the composition's connection fence about one request.
 *
 * The service is optional: a composition without it has no browser surface to
 * serve, so the route answers and nothing can reach it anyway.
 *
 * @param ctx - the plugin context.
 * @param request - the incoming Fetch request.
 * @returns 401 or 403 when the request must not be answered, 503 when the fence
 *   itself failed, otherwise undefined.
 */
function rejectionOf(ctx, request) {
  const connection = ctx.get('connection')
  if (connection === undefined || typeof connection.requestRejection !== 'function') return undefined
  try {
    return connection.requestRejection({ headers: Object.fromEntries(request.headers) })
  } catch (error) {
    ctx.logger?.warn?.(`nook: connection admission failed: ${error instanceof Error ? error.message : String(error)}`)
    return 503
  }
}

/**
 * Mount the route.
 * @param ctx - the plugin context.
 * @param rawConfig - the row config from `cordis.patch.yml`.
 */
export function apply(ctx, rawConfig) {
  const config = normalizeConfig(rawConfig)
  const logger = ctx.logger

  const respond = async request => {
    const rejection = rejectionOf(ctx, request)
    if (rejection !== undefined) {
      return new Response(rejection === 503 ? 'scene route unavailable' : 'scene route requires the DSH session', {
        status: rejection,
        headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' },
      })
    }

    const url = new URL(request.url)
    const relativePath = url.pathname.slice(ROUTE_PREFIX.length).replace(/^\/+/u, '')

    if (relativePath === 'manifest.json') {
      const scenes = await loadCatalog(logger)
      const payload = JSON.stringify({
        version: 1,
        scenes: scenes.map(scene => ({ id: scene.id, file: scene.file, title: scene.title, domain: scene.domain })),
        config,
      })
      return new Response(payload, {
        headers: {
          'content-type': 'application/json; charset=utf-8',
          'cache-control': 'no-store',
        },
      })
    }

    const path = resolveScenePath(relativePath)
    if (path === null) return notFound()
    const type = mediaTypeOf(path)
    if (type === undefined) return notFound()

    let info
    try {
      info = await stat(path)
    } catch {
      return notFound()
    }
    if (!info.isFile()) return notFound()

    const etag = `"${info.size.toString(16)}-${Math.floor(info.mtimeMs).toString(16)}"`
    const headers = {
      'content-type': type,
      'cache-control': 'public, max-age=0, must-revalidate',
      etag,
    }
    if (request.headers.get('if-none-match') === etag) {
      return new Response(null, { status: 304, headers })
    }

    try {
      const body = await readFile(path)
      return new Response(body, { headers })
    } catch {
      return notFound()
    }
  }

  ctx.effect(() => ctx.webServer.register({
    kind: 'prefix',
    path: ROUTE_PREFIX,
    resource: async request => {
      try {
        return await respond(request)
      } catch (error) {
        logger?.warn?.(error instanceof Error ? error : new Error(String(error)))
        return new Response('scene route failed', { status: 500, headers: { 'content-type': 'text/plain; charset=utf-8' } })
      }
    },
  }), 'nook: scene route')

  logger?.info?.(`nook: ${ROUTE_PREFIX} serves scenes from ${scenesDir}`)
}