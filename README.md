# Nook · 角落小窝

[![npm](https://img.shields.io/npm/v/dsh-nook?color=8fbf9f)](https://www.npmjs.com/package/dsh-nook)

**在对话的角落，安放一处安静的微缩风景。**
*A quiet little world in the corner of your conversation.*

![Nook 场景示例：灯会列车环岛](https://raw.githubusercontent.com/FreemanHsu/dsh-nook/main/assets/hero.jpg)

Nook 把一张治愈系 3D 微缩沙盘放在 DeepSeek Harness 对话面板的右下角。它不占正文的布局空间，四周用面板自己的底色做渐变，像一小块风景从白底里悄悄浮现。想细看就点一下——它 zoom out 铺满对话区；光标回到输入框，它自己缩回角落。

- **安静**：场景永远在文字下面，点一下才铺满，聚焦输入框就自动收回。
- **可换**：32 个场景（自然 / 水畔 / 城镇 / 旅途 / 集市 / 庭院 / 夜空 / 室内各 4 个），随机或指定，选择会记住。
- **可调**：画面浓度 35%–100%，淡到只剩一层颜色也行。
- **离线**：场景与 three.js 全部随包分发，运行时不联网。

## 安装

```bash
dsh plugin --profile web add dsh-nook
```

或在 **插件 → 添加插件** 里输入 `dsh-nook`。入口在输入框工具行、模型选择器左侧。

## 场景

![三个场景示例：月球标本盒、暮色吊桥、竹篱小院](https://raw.githubusercontent.com/FreemanHsu/dsh-nook/main/assets/gallery.jpg)

菜单里按题材分组，点一下就固定下来，刷新也还在。

## 配置

`cordis.patch.yml` 里 `nook` 这一行的 `config`，改完重新激活插件生效：

| key | 默认 | 说明 |
| --- | --- | --- |
| `enabled` | `true` | 默认是否显示 |
| `scene` | `random` | `random` 或 `scenes/catalog.json` 里的场景 id |
| `opacity` | `1` | 画面浓度，0.35–1 |
| `rotateSeconds` | `0` | 每隔 N 秒随机换一个，0 为关闭 |

在界面里做过的选择优先于配置，存在浏览器本地。

## 权限 / Access

场景路由 `/nook-scenes` 和其它 DSH Web 路由同级：每个请求都先交给宿主的 `connection` 做准入校验（Host/Origin 围栏 + 登录 cookie），未登录、跨站或没有会话 cookie 的请求直接拿到 401/403，拿不到任何场景文件。

## 致谢 / Thanks

- 场景素材全部来自 **[Fable-Kawaii-3D-ThreeJS](https://huggingface.co/datasets/liumindmind/Fable-Kawaii-3D-ThreeJS)**（作者 [liumindmind](https://huggingface.co/liumindmind)，MIT 许可）。谢谢作者把这些安静又可爱的微缩世界开源出来——这个插件做的事情只是把它们放进对话的角落，并努力不打扰人。README 里的示例图也来自该数据集的官方预览图。
- [three.js](https://github.com/mrdoob/three.js) r160（MIT），随场景一起本地分发。
- 每个场景页只做了三处改动：three.js 指向本地副本、注入一个「定格/恢复」钩子、隐藏场景自带的说明浮层。

## 开发

```bash
node scripts/build-scenes.mjs                              # 重新抓取并生成场景
node --experimental-vm-modules scripts/check-scenes.mjs    # 32 个场景构建自检
```

发布：改 `version` → `git tag v<version> && git push origin v<version>`，GitHub Actions 会先跑场景自检再 `npm publish --provenance`。

## English

**Nook** keeps one kawaii 3D diorama in the bottom-right corner of the DSH conversation. It takes no layout space and no clicks; its rim melts into the panel fill, so it reads as a small landscape surfacing out of the page. Click it to fill the conversation, focus the composer and it settles back on its own. 32 scenes, randomly picked or chosen by hand, with an adjustable presence; everything is vendored, so it never touches the network.

Scenes come from [Fable-Kawaii-3D-ThreeJS](https://huggingface.co/datasets/liumindmind/Fable-Kawaii-3D-ThreeJS) by liumindmind (MIT) — with thanks.

## License

MIT · scenes and preview images © the Fable-Kawaii-3D-ThreeJS authors (MIT) · three.js © three.js authors (MIT). See [LICENSE](LICENSE).