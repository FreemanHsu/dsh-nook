/* dsh-nook — Client half.
 *
 * Renders one kawaii 3D diorama from the Fable-Kawaii-3D-ThreeJS dataset as the
 * backdrop of the conversation body (behind the transcript, above the panel
 * fill) and offers a compact picker in the composer tool row.
 *
 * The scene is a self-contained WebGL document, so it runs in its own iframe.
 * The frame sits at z-index 0 inside an isolated wrapper and the conversation
 * body rides z-index 1 above it, which keeps every host control and message
 * clickable while the diorama animates underneath.
 */
window.__ModuleLoader__.load({
  id: 'dsh-nook',
  factory(require) {
    const React = require('react')
    const ReactDOM = require('react-dom')
    const h = React.createElement

    const ROUTE = 'nook-scenes'
    const NAMESPACE = 'nook'
    const STORAGE_KEY = 'dsh.nook.v1'
    /** Older builds stored the same choice under the pre-rename key. */
    const LEGACY_STORAGE_KEY = 'dsh.fable-scene-bg.v2'
    const PRESENCE_MIN = 0.35
    const PRESENCE_MAX = 1
    const PRESENCE_STEP = 0.15
    const MANIFEST_TIMEOUT_MS = 15000
    const REDUCED_MOTION_FREEZE_MS = 1600

    const DICT_EN = {
      trigger: 'Scene background',
      title: 'Scene background',
      enabled: 'Diorama in the corner',
      shuffle: 'Another scene',
      scenes: 'Scenes',
      presence: 'Presence',
      unavailable: 'Scene background could not load',
      decrease: 'Fainter',
      increase: 'Stronger',
      'domain.D1': 'Nature',
      'domain.D2': 'Waterside',
      'domain.D3': 'Towns',
      'domain.D4': 'Transit',
      'domain.D5': 'Markets',
      'domain.D6': 'Gardens',
      'domain.D7': 'Night sky',
      'domain.D8': 'Interiors',
      expand: 'Fill the panel',
      collapse: 'Back to the corner',
      reload: 'Reload scene',
    }

    const DICT_ZH = {
      trigger: '场景背景',
      title: '场景背景',
      enabled: '右下角摆放 3D 微缩沙盘',
      shuffle: '换一个场景',
      scenes: '场景',
      presence: '画面浓度',
      unavailable: '场景背景加载失败',
      decrease: '更淡一些',
      increase: '更浓一些',
      'domain.D1': '自然地貌',
      'domain.D2': '水畔温泉',
      'domain.D3': '城镇广场',
      'domain.D4': '旅途交通',
      'domain.D5': '集市小店',
      'domain.D6': '庭院花园',
      'domain.D7': '夜空深海',
      'domain.D8': '室内工坊',
      expand: '放大到全屏',
      collapse: '收回右下角',
      reload: '重新加载场景',
    }

    const DICT_JA = {
      trigger: 'シーン背景',
      title: 'シーン背景',
      enabled: '右下に 3D ジオラマを置く',
      shuffle: '別のシーン',
      scenes: 'シーン',
      presence: '濃さ',
      unavailable: 'シーン背景を読み込めませんでした',
      decrease: '薄く',
      increase: '濃く',
      'domain.D1': '自然',
      'domain.D2': '水辺',
      'domain.D3': '街',
      'domain.D4': '移動',
      'domain.D5': '市場',
      'domain.D6': '庭',
      'domain.D7': '夜空',
      'domain.D8': '室内',
      expand: 'パネルいっぱいに表示',
      collapse: '右下に戻す',
      reload: 'シーンを再読み込み',
    }

    /**
     * The stack is one stacking context at the conversation body's own level:
     * isolating it keeps the diorama (z-index 0) under the transcript
     * (z-index 1) without lifting either above the host's positioned siblings,
     * such as the conversation-width drag handles that live in the same box.
     */
    const STACK_STYLE = {
      position: 'relative',
      isolation: 'isolate',
      display: 'flex',
      flexDirection: 'column',
      flex: '1 1 auto',
      minHeight: 0,
      minWidth: 0,
    }

    /**
     * Edge melt, painted with the panel's own fill instead of an alpha mask:
     * an inscribed ellipse of the diorama fades out through the exact
     * `--dsw-alias-bg-base` the conversation panel paints, so the window has no
     * visible boundary in either theme and no color cast of its own at the
     * rim. Coming from the panel's own token is what makes the white (or dark)
     * background read as a continuous gradient rather than a vignette.
     */
    const FADE_IMAGE = 'radial-gradient(ellipse 53% 53% at 50% 50%, transparent 70%, var(--dsw-alias-bg-base) 94%)'

    /**
     * One feathered diorama window in the free band right of the transcript.
     *
     * `--dsh-chat-content-width` is the live transcript column width published
     * on the Conversation body, which this stack inherits, so the window is
     * exactly the empty gutter beside the text and follows the column when the
     * conversation width changes. Below the comfortable minimum (narrow
     * windows, where there is no gutter at all) it falls back to that minimum
     * instead of disappearing. `bottom` clears a one-line composer card.
     */
    const CARD_STYLE = {
      position: 'absolute',
      right: 10,
      bottom: 108,
      width: 'clamp(180px, calc((100% - var(--dsh-chat-content-width, 920px)) / 2 - 24px), 560px)',
      aspectRatio: '5 / 4',
      zIndex: 0,
      overflow: 'hidden',
      pointerEvents: 'none',
    }

    /**
     * The click target for the corner window. It repeats the window's geometry
     * one layer above the transcript, so the picture itself can stay under the
     * text (readable where they overlap) while a click on it still reaches us.
     */
    const HIT_STYLE = {
      ...CARD_STYLE,
      zIndex: 2,
      pointerEvents: 'auto',
      cursor: 'zoom-in',
      background: 'transparent',
    }

    const IFRAME_STYLE = {
      position: 'absolute',
      inset: 0,
      width: '100%',
      height: '100%',
      border: 0,
      display: 'block',
      pointerEvents: 'none',
      transition: 'opacity 700ms ease',
    }

    /**
     * Immersive state: the diorama fills the conversation body outright, from
     * the header edge to just above the composer, and its lower edge melts into
     * the panel fill so the composer never meets a hard line. No mask here: the
     * same panel-color wash used in the corner keeps both states on one
     * compositing path, so switching between them cannot flicker.
     */
    const EXPANDED_FADE_IMAGE = 'linear-gradient(to bottom, transparent calc(100% - 72px), var(--dsw-alias-bg-base) 100%)'

    const EXPANDED_STYLE = {
      position: 'absolute',
      top: 0,
      right: 0,
      bottom: 108,
      left: 0,
      zIndex: 2,
      overflow: 'hidden',
      pointerEvents: 'auto',
    }

    /** Paints the panel fill back over the diorama's rim, above the faded frame. */
    const FADE_STYLE = {
      position: 'absolute',
      inset: 0,
      pointerEvents: 'none',
      background: FADE_IMAGE,
    }

    /** Conversation body keeps its own flex behaviour above the scene. */
    const CONTENT_STYLE = {
      position: 'relative',
      zIndex: 1,
      display: 'flex',
      flexDirection: 'column',
      flex: '1 1 auto',
      minHeight: 0,
      minWidth: 0,
    }

    const CSS = `
.nook-trigger{display:inline-flex;align-items:center;justify-content:center;width:28px;height:28px;padding:0;border:0;border-radius:var(--dsw-radius-md,8px);background:transparent;color:var(--dsw-alias-label-secondary);cursor:pointer;transition:background 120ms ease,color 120ms ease}
.nook-trigger:hover,.nook-trigger[aria-expanded="true"]{background:color-mix(in srgb,var(--dsw-alias-label-primary) 10%,transparent);color:var(--dsw-alias-label-primary)}
.nook-trigger:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:1px}
.nook-trigger svg{width:17px;height:17px;display:block}
.nook-hit:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:-3px}
.nook-min{position:absolute;z-index:3;display:inline-flex;align-items:center;justify-content:center;width:32px;height:32px;padding:0;border:0;border-radius:10px;background:color-mix(in srgb,var(--dsw-alias-bg-base) 74%,transparent);color:var(--dsw-alias-label-primary);cursor:pointer;box-shadow:0 6px 18px -6px rgba(0,0,0,.35);transition:opacity 160ms ease,background 140ms ease}
.nook-min:hover{background:color-mix(in srgb,var(--dsw-alias-bg-base) 92%,transparent)}
.nook-min:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:2px}
.nook-min svg{width:16px;height:16px;display:block}
.nook-retry{position:absolute;right:10px;bottom:10px;z-index:2;padding:5px 10px;border:1px solid var(--dsw-alias-border-l2);border-radius:8px;background:color-mix(in srgb,var(--dsw-alias-bg-base) 84%,transparent);color:var(--dsw-alias-label-primary);font:inherit;font-size:12px;line-height:18px;cursor:pointer;pointer-events:auto}
.nook-retry:hover{background:color-mix(in srgb,var(--dsw-alias-bg-base) 96%,transparent)}
.nook-retry:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:2px}
.nook-menu{position:fixed;z-index:2147483000;width:312px;max-width:calc(100vw - 24px);max-height:calc(100dvh - 24px);overflow-y:auto;box-sizing:border-box;padding:8px;border-radius:var(--dsw-radius-lg,14px);border:1px solid var(--dsw-alias-border-l2);background:var(--dsw-alias-bg-overlay);box-shadow:0 18px 48px -12px rgba(0,0,0,.42);color:var(--dsw-alias-label-primary);font-size:13px;line-height:20px;display:flex;flex-direction:column;gap:2px}
.nook-caption{padding:4px 8px 6px;font-size:12px;color:var(--dsw-alias-label-secondary)}
.nook-row{display:flex;align-items:center;gap:8px;width:100%;box-sizing:border-box;padding:7px 8px;border:0;border-radius:var(--dsw-radius-md,8px);background:transparent;color:inherit;text-align:left;font:inherit;cursor:pointer}
.nook-row:hover{background:color-mix(in srgb,var(--dsw-alias-label-primary) 9%,transparent)}
.nook-row:focus-visible,.nook-item:focus-visible,.nook-step:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:-1px}
.nook-row svg{width:15px;height:15px;flex:none;color:var(--dsw-alias-label-secondary)}
.nook-switch{position:relative;flex:none;width:34px;height:20px;margin-left:auto;border-radius:999px;background:color-mix(in srgb,var(--dsw-alias-label-primary) 20%,transparent);transition:background 140ms ease}
.nook-switch::after{content:"";position:absolute;top:2px;left:2px;width:16px;height:16px;border-radius:50%;background:var(--dsw-alias-bg-base);transition:transform 140ms ease}
.nook-row[aria-checked="true"] .nook-switch{background:var(--dsw-alias-brand-primary)}
.nook-row[aria-checked="true"] .nook-switch::after{transform:translateX(14px)}
.nook-sections{margin-top:2px;padding-top:4px;border-top:1px solid var(--dsw-alias-border-l1)}
.nook-list{display:flex;flex-direction:column;gap:1px;max-height:min(252px,32vh);overflow-y:auto;padding:2px 0}
.nook-group{padding:6px 8px 2px;font-size:11px;color:var(--dsw-alias-label-secondary)}
.nook-item{display:flex;align-items:center;gap:8px;width:100%;box-sizing:border-box;padding:6px 8px;border:0;border-radius:var(--dsw-radius-md,8px);background:transparent;color:inherit;text-align:left;font:inherit;cursor:pointer}
.nook-item:hover{background:color-mix(in srgb,var(--dsw-alias-label-primary) 9%,transparent)}
.nook-item[data-active="true"]{background:color-mix(in srgb,var(--dsw-alias-brand-primary) 14%,transparent)}
.nook-check{flex:none;width:14px;height:14px;color:var(--dsw-alias-brand-primary);opacity:0}
.nook-item[data-active="true"] .nook-check{opacity:1}
.nook-item-title{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.nook-item-domain{flex:none;margin-left:auto;font-size:11px;color:var(--dsw-alias-label-secondary)}
.nook-presence{display:flex;align-items:center;gap:6px;padding:6px 8px 4px;margin-top:2px;border-top:1px solid var(--dsw-alias-border-l1)}
.nook-presence-label{font-size:12px;color:var(--dsw-alias-label-secondary)}
.nook-presence-value{margin-left:auto;font-size:12px;font-variant-numeric:tabular-nums;color:var(--dsw-alias-label-secondary)}
.nook-step{flex:none;width:24px;height:24px;padding:0;border:1px solid var(--dsw-alias-border-l2);border-radius:var(--dsw-radius-sm,6px);background:transparent;color:var(--dsw-alias-label-primary);font:inherit;line-height:1;cursor:pointer}
.nook-step:hover:not(:disabled){background:color-mix(in srgb,var(--dsw-alias-label-primary) 9%,transparent)}
.nook-step:disabled{opacity:.4;cursor:default}
@media (prefers-reduced-motion: reduce){.nook-switch,.nook-switch::after,.nook-trigger{transition:none}}
`

    function iconTrigger() {
      return h('svg', {
        viewBox: '0 0 24 24',
        fill: 'none',
        stroke: 'currentColor',
        strokeWidth: 1.6,
        strokeLinecap: 'round',
        strokeLinejoin: 'round',
        'aria-hidden': true,
      },
        h('rect', { x: 3, y: 4.5, width: 18, height: 15, rx: 3 }),
        h('path', { d: 'M3.5 16.2l4.6-4.4 3.4 3.2 3-2.4 5 4.2' }),
        h('circle', { cx: 8.4, cy: 9.4, r: 1.3, fill: 'currentColor', stroke: 'none' }),
      )
    }

    function iconShuffle() {
      return h('svg', {
        viewBox: '0 0 24 24',
        fill: 'none',
        stroke: 'currentColor',
        strokeWidth: 1.7,
        strokeLinecap: 'round',
        strokeLinejoin: 'round',
        'aria-hidden': true,
      },
        h('path', { d: 'M20.5 11.2a8.5 8.5 0 1 0-2.6 6' }),
        h('path', { d: 'M20.5 5.2v6h-6' }),
      )
    }

    function iconCollapse() {
      return h('svg', {
        viewBox: '0 0 24 24',
        fill: 'none',
        stroke: 'currentColor',
        strokeWidth: 1.8,
        strokeLinecap: 'round',
        strokeLinejoin: 'round',
        'aria-hidden': true,
      },
        h('path', { d: 'M6 6.5 16.5 17' }),
        h('path', { d: 'M16.5 9.5V17H9' }),
      )
    }

    function iconCheck() {
      return h('svg', {
        className: 'nook-check',
        viewBox: '0 0 24 24',
        fill: 'none',
        stroke: 'currentColor',
        strokeWidth: 2.2,
        strokeLinecap: 'round',
        strokeLinejoin: 'round',
        'aria-hidden': true,
      }, h('path', { d: 'M5 12.6l4.4 4.4L19 7.2' }))
    }

    function clampPresence(value) {
      const number = Number(value)
      if (!Number.isFinite(number)) return PRESENCE_MAX
      return Math.min(PRESENCE_MAX, Math.max(PRESENCE_MIN, Math.round(number * 100) / 100))
    }

    function readSaved() {
      for (const key of [STORAGE_KEY, LEGACY_STORAGE_KEY]) {
        try {
          const raw = window.localStorage.getItem(key)
          if (raw === null) continue
          const parsed = JSON.parse(raw)
          if (parsed !== null && typeof parsed === 'object') return parsed
        } catch {
          /* unreadable entry: fall through to the next key */
        }
      }
      return {}
    }

    function writeSaved(value) {
      try {
        window.localStorage.setItem(STORAGE_KEY, JSON.stringify(value))
      } catch {
        /* private mode or a full quota: the session keeps working in memory */
      }
    }

    function pickRandomId(scenes, excludeId) {
      if (scenes.length === 0) return null
      if (scenes.length === 1) return scenes[0].id
      for (let attempt = 0; attempt < 16; attempt += 1) {
        const candidate = scenes[Math.floor(Math.random() * scenes.length)]
        if (candidate.id !== excludeId) return candidate.id
      }
      const other = scenes.find(scene => scene.id !== excludeId)
      return other === undefined ? scenes[0].id : other.id
    }

    function imageOf(store) {
      const snapshot = store.get()
      const scenes = snapshot.scenes
      const current = scenes.find(scene => scene.id === snapshot.currentId)
      return { snapshot, current: current === undefined ? null : current }
    }

    return {
      inject: ['slots', 'locale'],
      apply(ctx) {
        /** One tiny external store shared by the backdrop and the picker. */
        let snapshot = {
          status: 'idle',
          scenes: [],
          config: null,
          enabled: true,
          fixedId: null,
          currentId: null,
          presence: PRESENCE_MAX,
          rotateSeconds: 0,
          reloads: 0,
          expanded: false,
          controls: 0,
          localeRevision: 0,
        }
        const listeners = new Set()
        const emit = () => {
          for (const listener of Array.from(listeners)) listener()
        }
        const store = {
          get: () => snapshot,
          patch(next) {
            let changed = false
            for (const key of Object.keys(next)) {
              if (snapshot[key] !== next[key]) changed = true
            }
            if (!changed) return
            snapshot = { ...snapshot, ...next }
            emit()
          },
          subscribe(listener) {
            listeners.add(listener)
            return () => listeners.delete(listener)
          },
        }

        const t = ctx.locale.bind(NAMESPACE)

        let manifestUrl = null
        let loading = null
        const ensureLoaded = () => {
          if (loading !== null) return loading
          manifestUrl = new URL(`${ROUTE}/manifest.json`, document.baseURI).href
          const controller = typeof AbortController === 'function' ? new AbortController() : null
          const timer = controller === null
            ? null
            : window.setTimeout(() => controller.abort(), MANIFEST_TIMEOUT_MS)
          loading = fetch(manifestUrl, {
            credentials: 'same-origin',
            cache: 'no-store',
            signal: controller === null ? undefined : controller.signal,
          })
            .then(response => {
              if (!response.ok) throw new Error(`scene manifest answered ${response.status}`)
              return response.json()
            })
            .then(manifest => {
              const scenes = Array.isArray(manifest?.scenes)
                ? manifest.scenes.filter(scene => typeof scene?.id === 'string'
                  && typeof scene?.file === 'string'
                  && typeof scene?.title === 'string')
                : []
              if (scenes.length === 0) throw new Error('scene manifest lists no scenes')
              const config = manifest !== null && typeof manifest.config === 'object' && manifest.config !== null
                ? manifest.config
                : {}
              const saved = readSaved()
              const enabled = typeof saved.enabled === 'boolean' ? saved.enabled : config.enabled !== false
              const presence = clampPresence(typeof saved.presence === 'number' ? saved.presence : config.opacity)
              const requested = typeof saved.sceneId === 'string' && saved.sceneId !== ''
                ? saved.sceneId
                : (typeof config.scene === 'string' ? config.scene : 'random')
              const fixedId = requested !== 'random' && scenes.some(scene => scene.id === requested)
                ? requested
                : null
              store.patch({
                status: 'ready',
                scenes,
                config,
                enabled,
                fixedId,
                currentId: fixedId === null ? pickRandomId(scenes, null) : fixedId,
                presence,
                rotateSeconds: Number.isFinite(Number(config.rotateSeconds)) ? Math.max(0, Number(config.rotateSeconds)) : 0,
              })
              return scenes
            })
            .catch(error => {
              store.patch({ status: 'error' })
              console.warn(`[${NAMESPACE}] ${String(error && error.message ? error.message : error)}`)
              loading = null
              return []
            })
            .finally(() => {
              if (timer !== null) window.clearTimeout(timer)
            })
          return loading
        }

        const persist = () => {
          const current = store.get()
          writeSaved({
            enabled: current.enabled,
            presence: current.presence,
            sceneId: current.fixedId === null ? 'random' : current.fixedId,
          })
        }

        const sceneUrlOf = scene => new URL(scene.file, manifestUrl).href

        const useSnapshot = () => {
          if (typeof React.useSyncExternalStore === 'function') {
            return React.useSyncExternalStore(store.subscribe, store.get, store.get)
          }
          const [value, setValue] = React.useState(store.get)
          React.useEffect(() => store.subscribe(() => setValue(store.get())), [])
          return value
        }

        function SceneFrame(props) {
          const state = useSnapshot()
          const [hovered, setHovered] = React.useState(false)
          const [minimizerFocused, setMinimizerFocused] = React.useState(false)
          const [failed, setFailed] = React.useState(false)
          const cardRef = React.useRef(null)
          const hitRef = React.useRef(null)
          const minimizeRef = React.useRef(null)
          /** Rect measured before a state change, replayed as a FLIP transform. */
          const flipFrom = React.useRef(null)
          const previousExpanded = React.useRef(state.expanded)
          const skipFocusRestore = React.useRef(false)

          React.useEffect(() => {
            ensureLoaded()
          }, [])

          // A scene that reported its own failure stays that way until another
          // attempt (reload, or a different scene) replaces it.
          React.useEffect(() => {
            setFailed(false)
          }, [state.currentId, state.reloads])

          const current = state.scenes.find(scene => scene.id === state.currentId)
          // A decoration with no way to switch it off is a trap: paint only
          // while a picker is mounted (the cold home renders no composer
          // controls, so the diorama stays away there too).
          const live = state.status === 'ready'
            && state.enabled
            && state.controls > 0
            && current !== undefined

          React.useEffect(() => {
            const seconds = state.rotateSeconds
            if (!live || !(seconds > 0) || state.fixedId !== null || state.scenes.length < 2) return undefined
            const timer = window.setInterval(() => {
              const now = store.get()
              store.patch({ currentId: pickRandomId(now.scenes, now.currentId) })
            }, Math.round(seconds * 1000))
            return () => window.clearInterval(timer)
          }, [live, state.rotateSeconds, state.fixedId, state.scenes])

          /**
           * Every expand/collapse goes through here: the rect is measured while
           * the card still has its old geometry, and the layout effect below
           * replays the difference. Measuring only on the transition (never on
           * unrelated renders, where a card mid-animation reports a transformed
           * rect) is what keeps the zoom from firing twice.
           */
          const changeExpanded = next => {
            if (store.get().expanded === next) return
            const element = cardRef.current
            flipFrom.current = element === null ? null : element.getBoundingClientRect()
            store.patch({ expanded: next })
          }

          // The immersive state cannot outlive the diorama it belongs to.
          React.useEffect(() => {
            if (!live && store.get().expanded) changeExpanded(false)
          }, [live])

          React.useEffect(() => {
            if (!state.expanded) return undefined
            const onKeyDown = event => {
              if (event.key === 'Escape') changeExpanded(false)
            }
            document.addEventListener('keydown', onKeyDown)
            return () => document.removeEventListener('keydown', onKeyDown)
          }, [state.expanded])

          // Hand focus to the control the new state exposes, except when the
          // user just went back to the composer: that focus must stay put.
          React.useEffect(() => {
            if (previousExpanded.current === state.expanded) return
            previousExpanded.current = state.expanded
            if (!state.expanded && skipFocusRestore.current) {
              skipFocusRestore.current = false
              return
            }
            const target = state.expanded ? minimizeRef.current : hitRef.current
            if (target !== null) target.focus({ preventScroll: true })
          }, [state.expanded])

          /**
           * FLIP: the card keeps one element across both states, so replaying
           * the pre-swap rect as a transform gives the zoom between the corner
           * window and the immersive view without animating layout properties.
           */
          React.useLayoutEffect(() => {
            const from = flipFrom.current
            flipFrom.current = null
            const element = cardRef.current
            if (from === null || element === null) return
            const next = element.getBoundingClientRect()
            if (from.width === 0 || next.width === 0 || next.height === 0) return
            const dx = from.left - next.left
            const dy = from.top - next.top
            const scaleX = from.width / next.width
            const scaleY = from.height / next.height
            if (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5
              && Math.abs(scaleX - 1) < 0.005 && Math.abs(scaleY - 1) < 0.005) return
            if (typeof element.animate !== 'function') return
            if (typeof window.matchMedia === 'function'
              && window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
            element.animate([
              { transformOrigin: 'top left', transform: `translate(${dx}px, ${dy}px) scale(${scaleX}, ${scaleY})` },
              { transformOrigin: 'top left', transform: 'none' },
            ], { duration: 320, easing: 'cubic-bezier(.22,.61,.36,1)' })
          }, [state.expanded])

          return h('div', {
            style: STACK_STYLE,
            onPointerEnter: () => setHovered(true),
            onPointerLeave: () => setHovered(false),
            onFocus: event => {
              if (!state.expanded) return
              const button = minimizeRef.current
              if (button !== null && (event.target === button || button.contains(event.target))) return
              // Focusing the composer means the user is going back to the
              // conversation, so the immersive view gets out of the way on its
              // own instead of asking for a second click.
              skipFocusRestore.current = true
              changeExpanded(false)
            },
          },
            h('style', null, CSS),
            live
              ? h('div', {
                ref: cardRef,
                key: 'card',
                style: state.expanded ? EXPANDED_STYLE : CARD_STYLE,
                'data-nook-bg': current.id,
                'data-expanded': state.expanded ? 'true' : 'false',
              },
                h(SceneDocument, {
                  key: `${current.id}:${state.reloads}`,
                  url: sceneUrlOf(current),
                  presence: state.presence,
                  onFail: () => setFailed(true),
                }),
                failed
                  ? h('button', {
                    key: 'retry',
                    type: 'button',
                    className: 'nook-retry',
                    onClick: () => {
                      setFailed(false)
                      store.patch({ reloads: store.get().reloads + 1 })
                    },
                  }, t('reload'))
                  : null,
                h('div', {
                  key: 'fade',
                  style: state.expanded ? { ...FADE_STYLE, background: EXPANDED_FADE_IMAGE } : FADE_STYLE,
                }),
              )
              : null,
            live && !state.expanded && !failed
              ? h('div', {
                key: 'hit',
                ref: hitRef,
                className: 'nook-hit',
                role: 'button',
                tabIndex: 0,
                'aria-label': t('expand'),
                title: t('expand'),
                style: HIT_STYLE,
                'data-nook-expand': '',
                onClick: () => changeExpanded(true),
                onKeyDown: event => {
                  if (event.key === 'Enter' || event.key === ' ') {
                    event.preventDefault()
                    changeExpanded(true)
                  }
                },
              })
              : null,
            state.expanded
              ? h('button', {
                key: 'minimize',
                ref: minimizeRef,
                type: 'button',
                className: 'nook-min',
                'aria-label': t('collapse'),
                title: t('collapse'),
                style: {
                  top: 22,
                  right: 22,
                  opacity: hovered || minimizerFocused ? 1 : 0,
                  pointerEvents: hovered || minimizerFocused ? 'auto' : 'none',
                },
                'data-nook-collapse': '',
                onFocus: () => setMinimizerFocused(true),
                onBlur: () => setMinimizerFocused(false),
                onClick: () => changeExpanded(false),
              }, iconCollapse())
              : null,
            h('div', { key: 'content', style: CONTENT_STYLE }, props.children),
          )
        }

        /**
         * Drop the scene's WebGL context before its iframe leaves the document.
         * Browsers cap live contexts per page (Chrome: ~16) and reclaim them
         * only after a garbage collection, so clicking through scenes could
         * exhaust the pool and make the next scene report a WebGL failure.
         */
        function releaseFrame(frame) {
          if (frame === null) return
          let sceneDocument = null
          try {
            sceneDocument = frame.contentDocument
          } catch {
            return
          }
          if (sceneDocument === null) return
          for (const canvas of sceneDocument.querySelectorAll('canvas')) {
            let context = null
            try {
              context = canvas.getContext('webgl2') ?? canvas.getContext('webgl')
            } catch {
              continue
            }
            const lose = context === null ? null : context.getExtension('WEBGL_lose_context')
            if (lose !== null && lose !== undefined) lose.loseContext()
          }
        }

        function SceneDocument(props) {
          const frameRef = React.useRef(null)
          /** Held separately because React clears `frameRef` before unmount cleanup. */
          const sceneFrame = React.useRef(null)
          const [painted, setPainted] = React.useState(false)

          React.useEffect(() => {
            sceneFrame.current = frameRef.current
          }, [])
          React.useEffect(() => () => {
            releaseFrame(sceneFrame.current)
            sceneFrame.current = null
          }, [])

          /**
           * The vendored pages catch their own start-up failures and unhide an
           * error box (`#error`, `#fault`, `#notice` or `[role="alert"]`). One
           * look after the load tells us whether the diorama actually started,
           * so the card can offer a retry instead of showing a dead picture.
           */
          React.useEffect(() => {
            if (!painted) return undefined
            const timer = window.setTimeout(() => {
              const frame = frameRef.current
              if (frame === null) return
              let sceneDocument = null
              try {
                sceneDocument = frame.contentDocument
              } catch {
                return
              }
              if (sceneDocument === null) return
              const failure = sceneDocument.querySelector(
                '[role="alert"]:not([hidden]), #error:not([hidden]), #fault:not([hidden]), #notice:not([hidden])',
              )
              if (failure !== null) props.onFail()
            }, 1400)
            return () => window.clearTimeout(timer)
          }, [painted, props.url])

          React.useEffect(() => {
            const element = frameRef.current
            if (element === null) return undefined
            const media = typeof window.matchMedia === 'function'
              ? window.matchMedia('(prefers-reduced-motion: reduce)')
              : null
            if (media === null || !media.matches) return undefined
            const timer = window.setTimeout(() => {
              try {
                const target = element.contentWindow
                if (target !== null) target.postMessage({ __nookScene: true, action: 'pause' }, '*')
              } catch {
                /* a disposed frame: nothing to freeze */
              }
            }, REDUCED_MOTION_FREEZE_MS)
            return () => window.clearTimeout(timer)
          }, [props.url])

          return h('iframe', {
            ref: frameRef,
            src: props.url,
            title: '',
            tabIndex: -1,
            scrolling: 'no',
            referrerPolicy: 'no-referrer',
            'aria-hidden': 'true',
            'data-nook-doc': '',
            style: { ...IFRAME_STYLE, opacity: painted ? props.presence : 0 },
            onLoad: () => setPainted(true),
          })
        }

        function SceneControl() {
          const state = useSnapshot()
          const [open, setOpen] = React.useState(false)
          const [anchor, setAnchor] = React.useState(null)
          const triggerRef = React.useRef(null)
          const menuRef = React.useRef(null)

          React.useEffect(() => {
            ensureLoaded()
            store.patch({ controls: store.get().controls + 1 })
            return () => store.patch({ controls: Math.max(0, store.get().controls - 1) })
          }, [])

          const place = React.useCallback(() => {
            const element = triggerRef.current
            if (element === null) return
            const rect = element.getBoundingClientRect()
            setAnchor({
              right: Math.max(8, window.innerWidth - rect.right),
              bottom: Math.max(8, window.innerHeight - rect.top + 8),
            })
          }, [])

          React.useEffect(() => {
            if (!open) return undefined
            place()
            const onPointerDown = event => {
              const menu = menuRef.current
              const trigger = triggerRef.current
              if (menu !== null && menu.contains(event.target)) return
              if (trigger !== null && trigger.contains(event.target)) return
              setOpen(false)
            }
            const onKeyDown = event => {
              if (event.key === 'Escape') {
                setOpen(false)
                if (triggerRef.current !== null) triggerRef.current.focus()
              }
            }
            const onResize = () => place()
            document.addEventListener('pointerdown', onPointerDown, true)
            document.addEventListener('keydown', onKeyDown, true)
            window.addEventListener('resize', onResize)
            return () => {
              document.removeEventListener('pointerdown', onPointerDown, true)
              document.removeEventListener('keydown', onKeyDown, true)
              window.removeEventListener('resize', onResize)
            }
          }, [open, place])

          React.useEffect(() => {
            if (!open) return
            const menu = menuRef.current
            if (menu !== null) menu.focus()
          }, [open, anchor])

          if (state.status === 'error') {
            return h(React.Fragment, null,
              h('style', null, CSS),
              h('button', {
                type: 'button',
                className: 'nook-trigger',
                'aria-label': t('unavailable'),
                title: t('unavailable'),
                disabled: true,
                style: { opacity: 0.45, cursor: 'default' },
                'data-nook-control': '',
              }, iconTrigger()),
            )
          }

          if (state.status !== 'ready') return null

          const image = imageOf(store)
          const titleOfCurrent = image.current === null ? t('trigger') : image.current.title
          const toggle = () => {
            store.patch({ enabled: !store.get().enabled })
            persist()
          }
          const shuffle = () => {
            const now = store.get()
            store.patch({ fixedId: null, currentId: pickRandomId(now.scenes, now.currentId), enabled: true })
            persist()
            // The menu hangs over the corner window, so close it to show the
            // scene it just picked.
            setOpen(false)
          }
          const choose = id => {
            const same = store.get().currentId === id
            store.patch({
              fixedId: id,
              currentId: id,
              enabled: true,
              // Picking the scene that is already showing reloads it, which is
              // the retry path for a scene that failed to start.
              reloads: same ? store.get().reloads + 1 : store.get().reloads,
            })
            persist()
            setOpen(false)
          }
          const stepPresence = delta => {
            const next = clampPresence(Math.round((store.get().presence + delta) * 100) / 100)
            if (next === store.get().presence) return
            store.patch({ presence: next })
            persist()
          }

          const menu = open && anchor !== null
            ? ReactDOM.createPortal(
              h('div', {
                ref: menuRef,
                className: 'nook-menu',
                role: 'dialog',
                'aria-label': t('title'),
                tabIndex: -1,
                style: { right: anchor.right, bottom: anchor.bottom },
              },
                h('div', { className: 'nook-caption' }, t('title')),
                h('button', {
                  type: 'button',
                  className: 'nook-row',
                  role: 'switch',
                  'aria-checked': state.enabled,
                  onClick: toggle,
                },
                  h('span', null, t('enabled')),
                  h('span', { className: 'nook-switch', 'aria-hidden': 'true' })),
                h('button', { type: 'button', className: 'nook-row', onClick: shuffle },
                  iconShuffle(),
                  h('span', null, t('shuffle'))),
                h('button', {
                  type: 'button',
                  className: 'nook-row',
                  onClick: () => {
                    store.patch({ reloads: store.get().reloads + 1 })
                    setOpen(false)
                  },
                },
                  iconShuffle(),
                  h('span', null, t('reload'))),
                h('div', { className: 'nook-sections' },
                  h('div', { className: 'nook-caption' }, t('scenes')),
                  h('div', { className: 'nook-list', role: 'radiogroup', 'aria-label': t('scenes') },
                    state.scenes.map((scene, index) => {
                      const previous = index === 0 ? null : state.scenes[index - 1]
                      const startsGroup = previous === null || previous.domain !== scene.domain
                      return h(React.Fragment, { key: scene.id },
                        startsGroup ? h('div', { className: 'nook-group' }, t(`domain.${scene.domain}`)) : null,
                        h('button', {
                          type: 'button',
                          className: 'nook-item',
                          role: 'radio',
                          'aria-checked': scene.id === state.currentId,
                          'data-active': scene.id === state.currentId,
                          onClick: () => choose(scene.id),
                        },
                          iconCheck(),
                          h('span', { className: 'nook-item-title' }, scene.title),
                        ))
                    })),
                ),
                h('div', { className: 'nook-presence' },
                  h('span', { className: 'nook-presence-label' }, t('presence')),
                  h('button', {
                    type: 'button',
                    className: 'nook-step',
                    'aria-label': t('decrease'),
                    title: t('decrease'),
                    disabled: state.presence <= PRESENCE_MIN,
                    onClick: () => stepPresence(-PRESENCE_STEP),
                  }, '\u2212'),
                  h('span', { className: 'nook-presence-value' }, `${Math.round(state.presence * 100)}%`),
                  h('button', {
                    type: 'button',
                    className: 'nook-step',
                    'aria-label': t('increase'),
                    title: t('increase'),
                    disabled: state.presence >= PRESENCE_MAX,
                    onClick: () => stepPresence(PRESENCE_STEP),
                  }, '+')),
              ),
              document.body,
            )
            : null

          return h(React.Fragment, null,
            h('style', null, CSS),
            h('button', {
              ref: triggerRef,
              type: 'button',
              className: 'nook-trigger',
              'aria-haspopup': 'dialog',
              'aria-expanded': open,
              'aria-label': t('trigger'),
              title: `${t('trigger')} · ${titleOfCurrent}`,
              'data-nook-control': '',
              onClick: () => {
                if (!open) place()
                setOpen(!open)
              },
            }, iconTrigger()),
            menu,
          )
        }

        ctx.effect(() => ctx.locale.register(NAMESPACE, 'en', DICT_EN), 'nook: locale en')
        ctx.effect(() => ctx.locale.register(NAMESPACE, 'zh', DICT_ZH), 'nook: locale zh')
        ctx.effect(() => ctx.locale.register(NAMESPACE, 'ja', DICT_JA), 'nook: locale ja')
        ctx.effect(() => ctx.locale.subscribe(() => {
          store.patch({ localeRevision: store.get().localeRevision + 1 })
        }), 'nook: locale revision')

        ctx.slots.inject('conversation.hero.frame', () => ctx.slots.register({
          name: 'conversation.hero.frame',
          id: 'nook',
          order: 10,
        }, SceneFrame))

        ctx.slots.inject('conversation.input.right', () => ctx.slots.register({
          name: 'conversation.input.right',
          id: 'nook',
          order: 20,
        }, SceneControl))
      },
    }
  },
})