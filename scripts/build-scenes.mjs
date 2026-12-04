/**
 * Fetch and adapt the Fable-Kawaii-3D-ThreeJS scenes this plugin ships.
 *
 * Every scene in that dataset is a self-contained HTML page whose only remote
 * dependency is three.js from cdnjs. This script downloads the chosen scenes,
 * pins three.js locally, and injects a tiny ambient-mode hook so the chat
 * background can pause the render loop (frozen frame) without knowing anything
 * about a scene's own animation code.
 *
 * Run from the package root: node scripts/build-scenes.mjs
 */
import { mkdirSync, writeFileSync, readFileSync, existsSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const outDir = join(root, 'scenes')
const DATASET_REPO = 'liumindmind/Fable-Kawaii-3D-ThreeJS'
const DATASET_REVISION = 'main'
const THREE_VERSION = '0.160.0'
const THREE_URL = `https://cdnjs.cloudflare.com/ajax/libs/three.js/${THREE_VERSION}/three.module.min.js`

/** Four scenes for each of the eight dataset domains; the title comes from the page itself. */
const SCENES = [
  // D1 - nature and terrain
  { id: 'L3_171_D1_Nature_Terrain', domain: 'D1' },
  { id: 'L5_2090_D1_Nature_Terrain', domain: 'D1' },
  { id: 'L4_179_D1_Nature_Terrain', domain: 'D1' },
  { id: 'L3_2464_D1_Nature_Terrain', domain: 'D1' },
  // D2 - waterside and hot springs
  { id: 'L3_1356_D2_Waterside_HotSprings', domain: 'D2' },
  { id: 'L5_1297_D2_Waterside_HotSprings', domain: 'D2' },
  { id: 'L3_3241_D2_Waterside_HotSprings', domain: 'D2' },
  { id: 'L4_3186_D2_Waterside_HotSprings', domain: 'D2' },
  // D3 - towns and plazas
  { id: 'L3_2869_D3_Towns_Plazas', domain: 'D3' },
  { id: 'L2_2529_D3_Towns_Plazas', domain: 'D3' },
  { id: 'L4_2585_D3_Towns_Plazas', domain: 'D3' },
  { id: 'L3_2559_D3_Towns_Plazas', domain: 'D3' },
  // D4 - travel and transit
  { id: 'L3_1966_D4_Travel_Transit', domain: 'D4' },
  { id: 'L5_3999_D4_Travel_Transit', domain: 'D4' },
  { id: 'L3_3557_D4_Travel_Transit', domain: 'D4' },
  { id: 'L4_3679_D4_Travel_Transit', domain: 'D4' },
  // D5 - markets and shops
  { id: 'L3_6184_D5_Markets_Shops', domain: 'D5' },
  { id: 'L2_6206_D5_Markets_Shops', domain: 'D5' },
  { id: 'L3_6122_D5_Markets_Shops', domain: 'D5' },
  { id: 'L3_6362_D5_Markets_Shops', domain: 'D5' },
  // D6 - courtyards and gardens
  { id: 'L3_6656_D6_Courtyards_Gardens', domain: 'D6' },
  { id: 'L2_6834_D6_Courtyards_Gardens', domain: 'D6' },
  { id: 'L5_6993_D6_Courtyards_Gardens', domain: 'D6' },
  { id: 'L3_6754_D6_Courtyards_Gardens', domain: 'D6' },
  // D7 - night sky and deep sea
  { id: 'L5_7365_D7_NightSky_DeepSea', domain: 'D7' },
  { id: 'L2_7180_D7_NightSky_DeepSea', domain: 'D7' },
  { id: 'L5_7381_D7_NightSky_DeepSea', domain: 'D7' },
  { id: 'L4_7283_D7_NightSky_DeepSea', domain: 'D7' },
  // D8 - interiors and workshops
  { id: 'L4_7733_D8_Interiors_Workshops', domain: 'D8' },
  { id: 'L5_7874_D8_Interiors_Workshops', domain: 'D8' },
  { id: 'L5_7993_D8_Interiors_Workshops', domain: 'D8' },
  { id: 'L4_7698_D8_Interiors_Workshops', domain: 'D8' },
]

/**
 * Injected before the scene module so the parent can freeze the frame.
 * The scene keeps calling requestAnimationFrame; while paused we hold the
 * callbacks and drain them on resume, so nothing in the scene notices.
 */
const AMBIENT_HOOK = `<style>
/* Background chrome: the dioramas ship drag hints, toolbars and a station
   readout for standalone use; as a backdrop they would float over chat text. */
aside, nav, header, section.line, button { display: none !important; }
</style>
<script>
(function () {
  var nativeRaf = window.requestAnimationFrame.bind(window);
  var nativeCancel = window.cancelAnimationFrame.bind(window);
  var paused = false;
  var nextId = 1e9;
  var held = new Map();
  window.requestAnimationFrame = function (callback) {
    if (!paused) return nativeRaf(callback);
    var id = nextId++;
    held.set(id, callback);
    return id;
  };
  window.cancelAnimationFrame = function (id) {
    if (held.delete(id)) return;
    nativeCancel(id);
  };
  function drain() {
    var queued = held;
    held = new Map();
    queued.forEach(function (callback) {
      nativeRaf(function (time) { callback(time); });
    });
  }
  window.addEventListener('message', function (event) {
    var data = event.data;
    if (data === null || typeof data !== 'object' || data.__nookScene !== true) return;
    if (data.action === 'pause') {
      paused = true;
    } else if (data.action === 'resume' && paused) {
      paused = false;
      drain();
    }
  });
})();
</script>
`

function fail(message) {
  throw new Error(message)
}

async function download(url) {
  const response = await fetch(url, { redirect: 'follow' })
  if (!response.ok) fail(`${response.status} ${response.statusText} for ${url}`)
  return Buffer.from(await response.arrayBuffer())
}

function sceneUrl(id) {
  return `https://huggingface.co/datasets/${DATASET_REPO}/resolve/${DATASET_REVISION}/html_3822/${id.slice(0, 2)}/${id}.html`
}

function titleOf(html, id) {
  const match = /<title>([^<]*)<\/title>/u.exec(html)
  if (match === null) fail(`scene ${id} has no <title>`)
  return match[1].trim()
}

function adapt(id, source) {
  // Some scenes import three statically, later levels import it dynamically.
  const importTarget = /https:\/\/cdnjs\.cloudflare\.com\/ajax\/libs\/three\.js\/[\d.]+\/three\.module(?:\.min)?\.js/u
  if (!importTarget.test(source)) fail(`scene ${id} does not import three.js from the expected cdnjs URL`)
  let html = source.replace(new RegExp(importTarget.source, 'gu'), './three.module.min.js')
  // Three pages inline \`export * from "<three>"\` into a Blob module and import
  // it by object URL. An absolute CDN specifier survives that, but a blob:
  // module has no base URL, so the local relative specifier would fail to
  // resolve. Import the local module directly from the document instead.
  if (html.includes('id="three-runtime"')) {
    const blobImport = /const\s+moduleText\s*=\s*document\.querySelector\(\s*["']#three-runtime["']\s*\)\.textContent;\s*\n?\s*const\s+moduleUrl\s*=\s*URL\.createObjectURL\([^;]*\);\s*\n?\s*const\s+(\w+)\s*=\s*await\s+import\(\s*moduleUrl\s*\)(?:\.finally\([^;]*\))?;/u
    if (!blobImport.test(html)) fail(`scene ${id} inlines a three runtime but its blob import shape is unknown`)
    html = html.replace(blobImport, (_, name) => `const ${name} = await import('./three.module.min.js');`)
  }

  // Some pages omit </head> entirely, so anchor on the first script instead:
  // this block must be parsed before the scene module starts running.
  const scriptAt = html.indexOf('<script')
  if (scriptAt === -1) fail(`scene ${id} has no script element`)
  html = `${html.slice(0, scriptAt)}${AMBIENT_HOOK}${html.slice(scriptAt)}`
  const leftover = [...html.matchAll(/https?:\/\/[^'"\s)<]+/gu)]
    .map(match => match[0])
    .filter(url => !url.startsWith('http://www.w3.org/'))
  if (leftover.length > 0) fail(`scene ${id} still references remote resources: ${leftover.join(', ')}`)
  return html
}

mkdirSync(outDir, { recursive: true })

const threeTarget = join(outDir, 'three.module.min.js')
if (existsSync(threeTarget)) {
  console.log(`keep scenes/three.module.min.js (${readFileSync(threeTarget).length} bytes)`)
} else {
  const three = await download(THREE_URL)
  writeFileSync(threeTarget, three)
  console.log(`wrote scenes/three.module.min.js (${three.length} bytes)`)
}

const catalog = []
for (const scene of SCENES) {
  const source = (await download(sceneUrl(scene.id))).toString('utf8')
  const title = titleOf(source, scene.id)
  const html = adapt(scene.id, source)
  writeFileSync(join(outDir, `${scene.id}.html`), html)
  catalog.push({ id: scene.id, file: `${scene.id}.html`, title, domain: scene.domain })
  console.log(`${String(html.length).padStart(7)}  ${scene.id}  ${title}`)
}

writeFileSync(join(outDir, 'catalog.json'), `${JSON.stringify({ threeVersion: THREE_VERSION, scenes: catalog }, null, 2)}\n`)
console.log(`\n${catalog.length} scenes -> scenes/catalog.json`)