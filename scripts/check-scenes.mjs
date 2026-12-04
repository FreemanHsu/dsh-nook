/**
 * Build check for the vendored scenes: execute each page's build code with the
 * real three.js and a headless DOM/renderer stub, so a scene that would fail
 * in the browser (a bad import specifier, a missing variable, a thrown error
 * the page swallows into its own notice) fails here instead.
 *
 * Run from the package root:
 *   node --experimental-vm-modules scripts/check-scenes.mjs [scene.html ...]
 *
 * No GPU is involved: `WebGLRenderer` is a stub, so shader/driver problems are
 * out of scope and this only proves the scene's JavaScript gets to the point of
 * driving a renderer.
 */
import { readFileSync, readdirSync } from 'node:fs'
import vm from 'node:vm'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const scenesDir = join(root, 'scenes')
const THREE_SOURCE = readFileSync(join(scenesDir, 'three.module.min.js'), 'utf8')

/** Any property, any call, any construction: keeps stubs from throwing. */
function hole(label = 'stub') {
  const fn = function () {}
  const proxy = new Proxy(fn, {
    get(target, property) {
      if (property === Symbol.toPrimitive) return () => 0
      if (property === 'then') return undefined
      if (property === 'toString') return () => label
      return proxy
    },
    set() { return true },
    has() { return true },
    apply() { return proxy },
    construct() { return proxy },
  })
  return proxy
}

function makeElement(tagName) {
  const element = {
    tagName: String(tagName).toUpperCase(),
    nodeType: 1,
    style: hole('style'),
    dataset: {},
    classList: { add() {}, remove() {}, toggle() {}, contains() { return false } },
    children: [],
    width: 512,
    height: 512,
    clientWidth: 640,
    clientHeight: 480,
    offsetWidth: 640,
    offsetHeight: 480,
    textContent: '',
    innerHTML: '',
    hidden: false,
    appendChild(child) { element.children.push(child); return child },
    append(...nodes) { element.children.push(...nodes) },
    prepend(...nodes) { element.children.unshift(...nodes) },
    insertBefore(child) { element.children.push(child); return child },
    removeChild(child) { return child },
    remove() {},
    setAttribute() {},
    getAttribute() { return null },
    hasAttribute() { return false },
    removeAttribute() {},
    addEventListener() {},
    removeEventListener() {},
    dispatchEvent() { return true },
    getBoundingClientRect() {
      return { x: 0, y: 0, left: 0, top: 0, right: 640, bottom: 480, width: 640, height: 480 }
    },
    getContext() { return hole('2d') },
    focus() {},
    blur() {},
    querySelector() { return makeElement('div') },
    querySelectorAll() { return [] },
  }
  return element
}

function makeEnvironment() {
  const documentElement = makeElement('html')
  const body = makeElement('body')
  /** One stub per selector, so a scene's "show the error" write survives to inspection. */
  const errors = []
  const consoleStub = {
    log() {}, info() {}, debug() {}, warn() {}, trace() {},
    error(...args) {
      errors.push(args.map(arg => {
        if (arg && typeof arg === 'object' && typeof arg.stack === 'string') return String(arg.stack).split('\n').slice(0, 3).join(' / ')
        if (typeof arg === 'string') return arg
        try { return JSON.stringify(arg) } catch { return String(arg) }
      }).join(' ').slice(0, 300))
    },
  }
  const nodes = new Map()
  const nodeFor = selector => {
    if (!nodes.has(selector)) nodes.set(selector, makeElement('div'))
    return nodes.get(selector)
  }
  const document = {
    documentElement,
    body,
    head: makeElement('head'),
    hidden: false,
    readyState: 'loading',
    createElement: tag => makeElement(tag),
    createElementNS: (_ns, tag) => makeElement(tag),
    createTextNode: text => ({ nodeType: 3, textContent: String(text) }),
    querySelector: selector => nodeFor(String(selector)),
    querySelectorAll: () => [],
    getElementById: id => nodeFor(`#${id}`),
    addEventListener() {},
    removeEventListener() {},
    fonts: { ready: Promise.resolve(), add() {} },
  }
  const sandbox = {
    document,
    window: null,
    navigator: { userAgent: 'node', platform: 'linux', language: 'zh-CN', maxTouchPoints: 0 },
    devicePixelRatio: 2,
    innerWidth: 640,
    innerHeight: 480,
    scrollX: 0,
    scrollY: 0,
    requestAnimationFrame: () => 1,
    cancelAnimationFrame() {},
    setTimeout: () => 1,
    clearTimeout() {},
    setInterval: () => 1,
    clearInterval() {},
    addEventListener() {},
    removeEventListener() {},
    dispatchEvent() { return true },
    matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {}, addListener() {} }),
    getComputedStyle: () => ({ getPropertyValue: () => '' }),
    ResizeObserver: class { observe() {} disconnect() {} },
    IntersectionObserver: class { observe() {} disconnect() {} },
    performance: { now: () => 1 },
    location: { href: 'http://localhost/fable-scenes/', origin: 'http://localhost', pathname: '/fable-scenes/', search: '', hash: '', protocol: 'http:', host: 'localhost' },
    history: { replaceState() {}, pushState() {} },
    console: consoleStub,
    Math,
    Date,
    JSON,
    Promise,
    Map,
    Set,
    WeakMap,
    Symbol,
    URL,
    URLSearchParams,
    TextEncoder,
    TextDecoder,
    Blob,
    Image: class { constructor() { this.width = 1; this.height = 1 } },
    HTMLElement: class {},
    HTMLCanvasElement: class {},
    MouseEvent: class {},
    PointerEvent: class {},
    Event: class {},
    CustomEvent: class {},
    queueMicrotask,
    structuredClone,
    fetch: () => Promise.reject(new Error('network disabled in scene runner')),
  }
  sandbox.window = sandbox
  sandbox.globalThis = sandbox
  sandbox.self = sandbox
  const context = vm.createContext(sandbox, { name: 'scene' })
  return { context, nodes, errors }
}

/** The scene's module script, with the three.js specifier redirected to the shim. */
function sceneModuleSource(html) {
  const matches = [...html.matchAll(/<script type="module">([\s\S]*?)<\/script>/g)]
  if (matches.length === 0) throw new Error('no module script')
  return matches.map(match => match[1]).join('\n')
    .replace(/['"]\.\/three\.module\.min\.js['"]/g, "'three-shim'")
}

const SHIM_SOURCE = `
import * as REAL from 'three-real'
export * from 'three-real'
export class WebGLRenderer {
  constructor(options = {}) {
    this.domElement = (options && options.canvas) || document.createElement('canvas')
    this.shadowMap = { enabled: false, type: 0 }
    this.capabilities = { isWebGL2: true, getMaxAnisotropy: () => 1, maxTextureSize: 8192, precision: 'highp' }
    this.info = { render: { calls: 0, triangles: 0 }, memory: { geometries: 0, textures: 0 }, autoReset: true, reset() {} }
    this.outputColorSpace = 'srgb'
    this.toneMapping = 0
    this.toneMappingExposure = 1
    this.coordinateSystem = 2000
    this.extensions = { has: () => true, get: () => null, init() {} }
    this.xr = { enabled: false, isPresenting: false, addEventListener() {}, removeEventListener() {} }
    this.setPixelRatio = () => this
    this.getPixelRatio = () => 2
    this.setSize = () => this
    this.getSize = target => { if (target && target.set) target.set(innerWidth, innerHeight); return target }
    this.getDrawingBufferSize = target => { if (target && target.set) target.set(innerWidth * 2, innerHeight * 2); return target }
    this.getViewport = target => { if (target && target.set) target.set(0, 0, innerWidth, innerHeight) ; return target }
    this.getScissor = target => { if (target && target.set) target.set(0, 0, innerWidth, innerHeight); return target }
    this.setViewport = () => this
    this.setScissor = () => this
    this.setScissorTest = () => this
    this.setRenderTarget = () => this
    this.getRenderTarget = () => null
    this.setAnimationLoop = () => this
    this.setClearColor = () => this
    this.setClearAlpha = () => this
    this.clear = () => this
    this.render = () => 0
    this.compile = () => 0
    this.dispose = () => this
    this.getContext = () => null
    this.debug = {}
    return new Proxy(this, {
      get(target, property) {
        if (property in target) return target[property]
        if (typeof property === 'string') return () => undefined
        return undefined
      },
      set(target, property, value) { target[property] = value; return true },
    })
  }
}
`

async function runScene(path) {
  const html = readFileSync(path, 'utf8')
  const source = sceneModuleSource(html)
  const { context, nodes, errors } = makeEnvironment()
  const realModule = new vm.SourceTextModule(THREE_SOURCE, { context, identifier: 'three-real' })
  await realModule.link(() => { throw new Error('three has imports') })
  await realModule.evaluate()
  const shim = new vm.SourceTextModule(SHIM_SOURCE, { context, identifier: 'three-shim' })
  const scene = new vm.SourceTextModule(source, {
    context,
    identifier: path,
    importModuleDynamically: async specifier => {
      if (specifier === 'three-shim' || specifier === './three.module.min.js') return shim
      throw new Error(`unexpected dynamic import: ${specifier}`)
    },
  })
  const linker = async specifier => {
    if (specifier === 'three-real') return realModule
    if (specifier === 'three-shim') return shim
    throw new Error(`unexpected module specifier: ${specifier}`)
  }
  await shim.link(linker)
  await scene.link(linker)
  await shim.evaluate()
  await scene.evaluate()
  const notices = []
  for (const [selector, node] of nodes) {
    if (String(node.textContent).trim() !== '' && /error|fault|notice|alert/i.test(selector)) {
      notices.push(`${selector}: ${String(node.textContent).slice(0, 120)}`)
    }
  }
  return { notices, errors }
}

const requested = process.argv.slice(2)
const files = requested.length > 0
  ? requested
  : readdirSync(scenesDir).filter(name => name.endsWith('.html')).sort().map(name => join(scenesDir, name))
for (const file of files) {
  const started = Date.now()
  try {
    const result = await runScene(file)
    if (result.notices.length > 0) {
      console.log(`SHOWED-FAILURE  ${file}  (${Date.now() - started}ms)\n      ${result.notices.join('\n      ')}\n      console: ${result.errors.join(' | ').slice(0, 400)}`)
    } else if (result.errors.length > 0) {
      console.log(`LOGGED-ERROR  ${file}  (${Date.now() - started}ms)\n      ${result.errors.join(' | ').slice(0, 400)}`)
    } else {
      console.log(`OK    ${file}  (${Date.now() - started}ms)`)
    }
  } catch (error) {
    const raw = String(error && (error.stack || error.message) || error)
    const lines = raw.split('\n')
    const head = lines.slice(0, 2).join('\n      ')
    const location = /:(\d+):(\d+)/.exec(lines[1] ?? '')
    let sourceLine = ''
    if (location) {
      try {
        const html = readFileSync(file, 'utf8')
        const extracted = sceneModuleSource(html).split('\n')
        sourceLine = `      ${location[1]}: ${(extracted[Number(location[1]) - 1] ?? '').trim().slice(0, 160)}`
      } catch { /* ignore */ }
    }
    console.log(`FAIL  ${file}  (${Date.now() - started}ms)\n      ${head}${sourceLine ? `\n${sourceLine}` : ''}`)
  }
}