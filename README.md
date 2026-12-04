# Nook / 角落小窝

把 [Fable-Kawaii-3D-ThreeJS](https://huggingface.co/datasets/liumindmind/Fable-Kawaii-3D-ThreeJS) 里的一张治愈系 3D 微缩沙盘放在对话面板右下角、正文右侧的空白里。它不占正文的布局空间、不接收点击；四周用面板自己的底色（`--dsw-alias-bg-base`）做径向渐变，所以白色主题下就是一整片从白底里浮现的风景，没有一圈看得见的窗口边框。每个场景是一个自带 three.js 的 WebGL 页面，在 iframe 里持续渲染。

One kawaii 3D diorama from the same dataset sits in the conversation panel's bottom-right, in the empty band right of the transcript. It takes no layout space and no pointer events; its rim melts into the panel's own fill (`--dsw-alias-bg-base`) through a radial gradient, so in the light theme the scene surfaces out of the same white with no visible window border. Every scene is a self-contained three.js page running in an iframe.

## 安装 / Install

```bash
dsh plugin --profile web add dsh-nook
```

或在 **插件 → 添加插件** 里输入 `dsh-nook`。npm：[dsh-nook](https://www.npmjs.com/package/dsh-nook)。

## 用法 / Usage

场景按钮在输入框工具行里、模型选择器左边。悬停显示当前场景名，点开是：

The diorama button sits in the composer tool row, just left of the model selector. Its tooltip shows the current scene; it opens:

- **点一下沙盘**：放大铺满对话区（正文让位给它），右上方出现「收回」按钮；点它或按 `Esc` 缩回右下角。**只要把光标点进输入框（聚焦对话框），沙盘就自动收回**——回去接着对话时少一步操作。放大态下正文暂时被盖住，输入框仍然可用。
- **开关**：菜单第一项控制这块场景是否显示。
- **换一个场景**：随机换一个（会跳过当前这个），菜单随即收起，好让你看到新场景。
- **场景列表**：32 个场景按题材分组，点选后固定使用这个场景（刷新也保持），选中后菜单收起。
- **画面浓度**：`−` / `+` 调节浓淡（35%–100%），越淡越像背景里晕开的一层颜色。

- **Click the diorama** to fill the conversation with it. A collapse control sits in the top-right corner, and `Esc` works too; **focusing the composer collapses it automatically**, because focusing the input means the conversation is about to continue.
- **Switch** turns the corner diorama on or off.
- **Another scene** shuffles to a different diorama and closes the menu so the result is visible.
- **Scene list** is grouped by theme; picking one pins it across reloads and closes the menu.
- **Presence** (`−` / `+`) fades the diorama (35%–100%); fainter reads as a tint in the corner.

选择保存在当前浏览器的 `localStorage`（键 `dsh.nook.v1`，会从旧的 `dsh.fable-scene-bg.v2` 迁移一次）。关掉插件后，面板立即恢复成原来的样子。

The choice is stored in this browser under `dsh.nook.v1` (migrated once from `dsh.fable-scene-bg.v2`). Turning the bundle off restores the plain panel immediately.

## 配置 / Configuration

`cordis.patch.yml` 里 `nook` 这一行的 `config`（Host 半在激活时读取一次，改动后需要重新激活）：

| key | 默认 | 说明 |
| --- | --- | --- |
| `enabled` | `true` | 默认是否显示场景 |
| `scene` | `random` | `random` 或 `scenes/catalog.json` 里的某个场景 id |
| `opacity` | `1` | 场景浓度，0.35–1 |
| `rotateSeconds` | `0` | 每隔 N 秒随机换一个场景，0 为关闭；固定了某个场景时不轮换 |

浏览器里用选择器做过的选择优先生效；配置只影响没有本地选择时的默认值。

## 尺寸 / Geometry

场景窗宽度跟着正文两侧的留白走：

```css
width: clamp(180px, calc((100% - var(--dsh-chat-content-width, 920px)) / 2 - 24px), 560px);
aspect-ratio: 5 / 4;
right: 10px; bottom: 108px;
```

`--dsh-chat-content-width` 是对话面板实时公布的正文栏宽，所以拖动会话宽度时场景窗会跟着变；窗口够宽时它基本填满右侧留白，太窄没有留白时退回 180px 的最小尺寸。底部 108px 让出约一行输入框的高度。

## 场景 / Scenes

32 个场景，八个题材各四个（自然地貌、水畔温泉、城镇广场、旅途交通、集市小店、庭院花园、夜空深海、室内工坊），清单和标题见 `scenes/catalog.json`。

## 已知限制 / Limitations

- 每个场景是独立的 WebGL 页面，首次切换要等它渲染出来（约几百毫秒），切换时淡入。切换时会显式释放上一个场景的 WebGL 上下文（浏览器同时只允许十几个），所以连续翻场景不会把上下文用光。
- L3_1356 / L3_1966 / L3_2869 三个场景原本把 three.js 塞进一个 blob 模块再 `import()`；blob 模块没有基准 URL，所以本地化的相对路径解析不了，构建脚本已改成直接从页面 `import('./three.module.min.js')`。
- 某个场景如果自己起不来（场景页在画面里显示它的报错），沙盘右下角会出现「重新加载场景」按钮；菜单里也有同一项，重新点一次列表里当前这个场景同样会重新加载。
- 场景画在正文下面（`z-index` 更低），文字和控件始终在场景之上；窄窗口下羽化区和正文右缘会略微重叠。
- 输入框展开成多行时会盖住场景已经淡化的下缘；放大态下场景在输入框之上，草稿超过约一行时输入框顶部会被淡化后的场景压住一点。
- 没有会话的冷启动首页不渲染输入框工具行，因此那里也不显示场景（装饰必须留一个关闭入口）。
- 对话面板有多处（例如右侧栏的对话），它们共用同一份设置，各自一份 iframe。
- 场景页面与主页面同源（同源才能加载 ES module）；页面都是本地内置、构建时抓取并检查过没有外部请求的静态 HTML。
- 图形完全本地内置（`scenes/`），运行时不联网；`scripts/build-scenes.mjs` 可以重新抓取并生成同一批场景。
- 系统开启「减少动态效果」时，场景渲染约 1.6 秒后定格，画面保留但停止运动。

## 重新生成场景 / Rebuilding

```bash
node scripts/build-scenes.mjs
```

脚本会：下载 `SCENES` 列表里的场景 → 把 three.js 0.160.0 从 cdnjs 改指向本地 `scenes/three.module.min.js` → 注入「定格/恢复」消息钩子、隐藏场景自带的说明浮层 → 校验没有残留外链 → 重新生成 `scenes/catalog.json`（标题取自每个页面自己的 `<title>`）。

## 自检 / Scene check

```bash
node --experimental-vm-modules scripts/check-scenes.mjs
```

用真实 three.js + 一个 `WebGLRenderer` 空壳和一个无头 DOM，把每个场景自身的构建代码真正跑一遍：语法/引用错误、被场景 `try/catch` 吞掉后写进错误框的异常，都会在这里暴露。它不涉及 GPU，所以着色器、驱动、上下文数量这类问题不在覆盖范围内。

## 许可 / License

插件代码 MIT。`scenes/` 里的 HTML 来自 `liumindmind/Fable-Kawaii-3D-ThreeJS`（MIT 许可），three.js 来自 three.js 项目（MIT）。详见 `LICENSE`。