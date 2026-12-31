<p align="center">
  <a href="https://pocketta.iiiwonder.me"><img src="docs/media/cover.webp" width="100%" alt="Pocketta，水獭抱着一张卡片。点击试用在线演示"></a>
</p>

<p align="center">
  <img src="assets/icon.svg" width="32" height="32" alt="Pocketta 项目图标"><br>
  把 ChatGPT 的卡片、图表和表格装进口袋：<br>
  导出为 PNG 图片，或文字可编辑的 SVG。
</p>

<p align="center">
  <a href="https://microsoftedge.microsoft.com/addons/detail/pocketta/iafpddlhacnahmfcaapcphphpljfclmo"><img src="https://img.shields.io/badge/Microsoft%20Edge-Add--ons-0078D7" alt="Microsoft Edge Add-ons"></a>
  <a href="https://github.com/novye7/pocketta/actions/workflows/check.yml"><img src="https://github.com/novye7/pocketta/actions/workflows/check.yml/badge.svg?branch=main" alt="Extension checks"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-green" alt="MIT 许可证"></a>
</p>

<p align="center">
  <a href="https://pocketta.iiiwonder.me"><strong>在线试用 ↗</strong></a> ·
  <a href="#安装">安装</a> ·
  <a href="#使用">使用</a> ·
  <a href="#png-还是-svg">PNG 还是 SVG</a> ·
  <a href="#隐私与权限">隐私</a> ·
  <a href="#常见问题">常见问题</a> ·
  <a href="#贡献">贡献</a>
</p>

![Pocketta 导出 ReAct 流程图的两个步骤：① 鼠标移到组件上，点击右上角的悬浮按钮；② 在蓝框上方的工具条选择 PNG 或 SVG，再复制或下载。](docs/media/react-selection.png)

Pocketta 是一个浏览器扩展，适用于 Edge、Chrome 和其他 Chromium 内核的浏览器。ChatGPT 的回复里除了文字，还会出现卡片、图表、表格这样的界面组件（Intelligent UI）。想把其中一块单独留下来，靠截图就得自己对齐裁边，清晰度受屏幕限制，里面的文字和颜色也没法再改。

Pocketta 让你直接选中一个组件，按它本身的边界导出：PNG 适合贴进笔记和聊天，SVG 适合放大展示，或者放进设计工具接着改。整个过程都在你的浏览器里完成。

## 功能

- **悬停即选。** 鼠标移到组件上，右上角会浮出导出按钮，点一下就选中它。
- **范围可大可小。** 可以导出整张卡片，也可以只取里面的一幅图表或某一个区块。
- **PNG 图片。** 1×、2×、3× 三档清晰度，背景可以用页面底色，也可以透明。
- **原生 SVG。** 文字、色块、边框、圆角和渐变都是真正的矢量元素，不是把位图包一层 SVG。文字可以保持可编辑，也可以转成轮廓。
- **复制或下载。** PNG 复制后能直接粘贴到笔记和聊天里，SVG 复制的是源码。文件名取自组件里可见的文字。没有合适的标题时使用 `chatgpt-ui`。
- **不离开键盘。** 换组件、调范围、切格式、复制和下载都有快捷键。
- **只在本地运行。** 不上传内容，没有遥测，也没有第三方依赖。

## 在线试用

打开[互动演示](https://pocketta.iiiwonder.me)，Safari 窗口会停在第一张插图。点「试试导出」即可复制或下载，手机上也可以轻触插图。点绿色按钮或右上角的缩放图标，窗口会在页面内放大，再点一次即可还原。切换时会保留选区和阅读位置。窗口的前后箭头可以跳转两轮问答，地址栏链接到[ChatGPT 原对话](https://chatgpt.com/share/6b0e8575-5464-83ea-b11a-d5954502db90)。

本地预览只需要 Node.js 和一个静态文件服务器。在仓库根目录运行：

```sh
npm run build:demo
python3 -m http.server 8000 --bind 127.0.0.1 --directory dist/demo
```

打开 `http://localhost:8000` 即可试用。发布时将 `dist/demo/` 放在 HTTPS 静态站点上，浏览器即可使用剪贴板。如果配置了 CSP，请使用 `frame-src 'self' blob:` 和 `frame-ancestors 'self'`，以便本站嵌入同源对话，并允许 Safari 下载对话中生成的文件。

## 安装

### Microsoft Edge 商店（推荐）

前往 [Microsoft Edge Add-ons 商店页](https://microsoftedge.microsoft.com/addons/detail/pocketta/iafpddlhacnahmfcaapcphphpljfclmo)，点击「获取」即可安装，后续更新会自动同步。

### 手动加载（Chrome 及其他 Chromium 浏览器）

也可以通过「加载已解压的扩展程序」安装，适用于 Chrome 和其他 Chromium 内核的浏览器：

1. **下载代码。** 克隆仓库，或者在 GitHub 页面点 **Code → Download ZIP** 后解压。文件夹要放在一个不会被清理掉的位置，浏览器之后会一直从这里读取扩展。

   ```sh
   git clone https://github.com/novye7/pocketta.git
   ```

2. **打开扩展管理页。** 在地址栏输入 `chrome://extensions`，打开右上角的「开发者模式」。
3. **加载扩展。** 点击「加载已解压的扩展程序」，选择解压后直接包含 `manifest.json` 的仓库根目录。也可以单独加载里面的 [`extension`](extension/) 文件夹。两个目录选一个就好，Chrome 会将它们识别为两个扩展。

不需要 `npm install`，也没有构建步骤。以后更新时，在原目录换上最新的代码，到扩展管理页点一下 Pocketta 卡片上的刷新按钮，再刷新已打开的对话页。将鼠标停在组件右上角的导出按钮上，可以在提示里查看当前加载的扩展版本。

## 使用

1. **选中一个组件。** 打开一条含有卡片、图表或表格的 ChatGPT 对话，把鼠标移到组件上，点击右上角浮出的导出按钮。也可以点浏览器工具栏上的 Pocketta 图标，或者按 `Alt+Shift+E`（macOS 上是 `⌥⇧E`），这时会选中离窗口中央最近的组件。
2. **调整范围。** 蓝色边框圈住的就是会被导出的内容。只想要其中一部分，就在那个部分上点一下，每点一次往里收一层，收到最里面再点一下就回到整个组件。也可以按 `→` 往里收，按 `←` 往外放。按 `↑` `↓` 可以换到上一个、下一个组件。
3. **导出。** 在工具条上选 PNG 或 SVG，然后点「复制」或「下载」。点开选项按钮可以调整背景、清晰度和文字的处理方式，还能看到导出尺寸。

按 `Esc`，或者点一下组件以外的地方，就会退出。格式和选项会被记住，下次打开时沿用。

**没有选到想要的内容？** 点浏览器工具栏上的 Pocketta，按 `M`，或者在选项中点「手动选取」。移动鼠标预览范围，单击确认，再用左右箭头调整。检查蓝框后再复制或下载。如果没找到任何组件，工具条会直接显示「手动选取」。再次按 `M` 返回自动选取。

**想知道哪里出了问题？** 点「检查兼容性」。它会统计当前页面已加载的组件，再用内置样例检查 PNG 和 SVG。点「复制结果」只会复制面板上显示的版本、识别情况和样例结果。对话、网址和截图都不会上传。

### 快捷键

| 按键 | 作用 |
| --- | --- |
| `Alt+Shift+E`（macOS：`⌥⇧E`） | 打开或关闭工具条 |
| `↑` `↓`，或 `K` `J` | 上一个、下一个组件 |
| `←` `→` | 扩大到外层、缩小到内层 |
| `M` | 在自动和手动选取之间切换 |
| `P` `S` | 切换到 PNG、SVG |
| `C`，或 `⌘C` / `Ctrl+C` | 复制 |
| `Enter` | 下载 |
| `?` | 显示或收起快捷键提示 |
| `Esc` | 退出 |

打开工具条的快捷键可以在 `chrome://extensions/shortcuts` 里修改。

对话很长时，ChatGPT 只在页面里保留窗口附近的几轮内容。用 `↑` `↓` 走到已加载内容的尽头后，Pocketta 会自动滚动页面继续找，滚一下鼠标滚轮就能中止。选中的组件滚出屏幕后，工具条上会出现「返回组件」。

## PNG 还是 SVG

| | PNG | SVG |
| --- | --- | --- |
| 适合 | 贴进笔记、聊天和幻灯片 | 放大展示，或放进设计工具接着改 |
| 复制到剪贴板的是 | 图片 | SVG 源码 |
| 可调的选项 | 清晰度（1×、2×、3×）、背景 | 文字（可编辑、转为轮廓）、背景 |
| 遇到照片、滤镜这类内容 | 照常导出 | 提示改用 PNG |

背景选「透明」时，只是不再铺页面的底色，组件自己的色块和边框都会保留。

下面是开头选中的 ReAct 流程图导出的 SVG。节点标签和中文说明都保留为可编辑文字。也可以查看[同一流程图的 2× PNG](docs/media/react-flow.png)。

<p align="center">
  <img src="docs/media/react-flow.svg" width="640" alt="导出的 ReAct 流程图，从用户请求经过推理、行动和观察，到最终回答或下一步行动">
</p>

SVG 里的文字有两种处理方式：

- **可编辑**（默认）。文件小，文字可以搜索，也可以继续改。打开文件的设备上如果没有对应的字体，会换用别的字体，字形可能略有出入。
- **转为轮廓。** 沿着当前设备上的字形描出路径，减少换设备后字体变化的影响。文件会变大，文字也无法再搜索和编辑。遇到无法转曲的彩色字形，点「改用可编辑文字」可以继续复制或下载 SVG。部分查看器无法显示彩色 Emoji，需要保留它们的外观时建议选 PNG。

SVG 支持常见的前后叠放、装饰图形的多边形裁剪、十进制列表编号和单行文字省略。照片、滤镜、旋转的文字等内容可能无法可靠保存为 SVG。遇到已知限制时，Pocketta 会先在本机尝试生成 PNG。成功后，可点「改用 PNG」重做刚才的复制或下载。试生成的图片不会自动下载或写入剪贴板。

## 已知限制

- 自动选取只识别 ChatGPT 回复里的组件。手动选取按页面元素调整范围，不能任意画框。遇到页面重新加载导致选区消失，请重新点选。
- 整张卡片超出浏览器窗口时仍会完整导出。卡片内部的滚动位置、折叠状态和筛选结果会保留。直接选中可滚动的表格时，导出表格当前显示的部分。
- 如果页面刷新后无法确认原卡片，或在采集过程中检测到内容变化，导出会停止。请确认页面稳定后重试。
- 复杂遮罩、固定表头、自定义编号和多层叠放可能无法完整还原。导出功能不提供隐私遮盖保证，分享敏感图表前请核对实际文件，尤其是 SVG 中的文字与图层。
- 不支持含有 Canvas、视频、音频、iframe 或 Shadow DOM 的组件。
- PNG 最大 3200 万像素，单边最长 16384 像素。超出时可以降低清晰度，或者缩小选取范围。
- 正文图片需要能被页面重新读取，跨域限制可能导致导出失败。引用来源旁的小站点图标如果无法读取，或者在纯矢量 SVG 中只能以位图呈现，扩展会保留占位并提示略过的数量。
- SVG 中的列表符号、下划线和删除线会按页面字体和行高估算位置，细节可能与浏览器略有出入。
- 界面目前只有中文。
- 组件的识别依赖 ChatGPT 当前的页面结构。ChatGPT 改版后，扩展可能需要跟着更新。

## 隐私与权限

- 扩展只在 `https://chatgpt.com/*` 上运行，读取页面结构是为了找出可以选取的组件。
- 它申请两项权限：`scripting` 用来在你点下导出按钮时把导出工具加载进页面，`storage` 用来在本机记住格式、清晰度这些设置。
- 导出在浏览器里完成。组件引用的图片和图标需要重新读取时，浏览器会向它们原本的地址发出请求。除此之外，扩展不发起任何网络请求，没有遥测，也不会把页面内容或导出结果发给开发者或任何服务器。
- 生成的文件只会进入你的剪贴板，或者由浏览器保存到下载目录。

权限的完整声明见 [manifest.json](extension/manifest.json)。

## 常见问题

**鼠标移到组件上，没有出现导出按钮？**

先刷新对话页面，确认扩展已启用。普通段落和代码块不会显示按钮。图表上也没有按钮时，点浏览器工具栏的 Pocketta，试试「手动选取」或「检查兼容性」。

**点了工具栏图标，图标上出现红色的「!」？**

多半是当前标签页不在 `chatgpt.com`。把鼠标停在图标上，可以看到具体的原因。

**提示「无法写入剪贴板」？**

浏览器只允许处于焦点状态的页面写剪贴板。点一下页面再复制，或者改用下载。

**SVG 在别的软件里打开，字体变了？**

那个软件或那台设备上找不到原来的字体。导出时把文字选项改成「转为轮廓」，外观就固定下来了。

**导出的结果和页面上看到的不一样？**

欢迎[提一个 issue](https://github.com/novye7/pocketta/issues)，写明组件类型、导出格式和所选的选项。示例请用可以公开的内容，不要贴私人对话。

## 实现思路

- **识别组件。** [页面适配模块](extension/components.js) 统一判断回复范围、组件类型和选区。优先使用明确的组件标记。缺少标记时，在助手回复中查找有表头和数据的表格，以及有标题或图注等线索的独立矢量图。
- **导出 PNG。** 克隆组件，固化计算后的样式，内嵌图片，再由浏览器经 SVG 的 `foreignObject` 把页面排版画到 Canvas 上。
- **导出 SVG。** 页面原有的矢量图会经过静态图元筛选和引用重写，保留源图坐标系。HTML 卡片和表格用路径、渐变、裁剪和 `<text>` 重建。先排除不可见的内容，再绘制当前区域。从右向左的文字和数字混排时按整行排版。最终 SVG 不包含 `foreignObject` 或位图。
- **文字转轮廓。** 先用页面的字体把字形或连写的整行文字画到 Canvas 上，再沿着边缘描成路径，无需读取字体文件。

## 开发

扩展是不带依赖的原生 JavaScript。改完代码，到扩展管理页重新加载，再刷新对话页面，就能看到效果。

| 命令 | 作用 |
| --- | --- |
| `npm run check` | 检查脚本语法、manifest 和打包文件 |
| `npm run test:browser` | 浏览器回归，覆盖两种安装路径、实际下载、渲染、选取交互、窄屏布局和 SVG 视觉保真度 |

`npm run check` 只需要 Node.js。浏览器回归还要装 agent-browser，跑的是本地夹具，不需要登录 ChatGPT。

[兼容性监测](https://github.com/novye7/pocketta/actions/workflows/compatibility.yml) 在 GitHub 的独立浏览器中验证指定的公开样例。它不连接用户浏览器。运行方式、检查范围和异常处理见[贡献指南](CONTRIBUTING.md#定时兼容性监测)。

## 贡献

感谢 Codex 和 Claude 在 Pocketta 开发过程中提供协助。

欢迎提交 issue 或 pull request。环境准备、代码结构和报告导出问题时需要的信息，见[贡献指南](CONTRIBUTING.md)。

## 友情链接

[LINUX DO](https://linux.do/)

## 许可证

代码、文档和[水獭插图](docs/media/pocketta-otter.webp)均采用 [MIT 许可证](LICENSE)。
