# 参与 Pocketta 开发

## 运行与检查

仓库根目录和 `extension/` 均可直接加载，开发时任选一个。修改代码后，在扩展管理页点击重新加载，然后刷新用于验证的对话页。

分发时只打包 `extension/` 内的文件。清单以 `extension/manifest.json` 为准。修改后运行 `node scripts/root-manifest.mjs` 同步仓库根目录的清单，两份一起提交。`npm run check` 会检查它们是否一致。

静态检查只需要 Node.js 和 npm。浏览器回归另外使用 agent-browser 及其 Chrome。测试会启动独立的 Chrome 进程，即使设置了无界面模式，在 macOS 上仍可能有窗口弹出。建议使用与持续集成相同的 Node.js 24.x 和以下工具版本。

```sh
npm run check
npm run build:demo

npm install --global agent-browser@0.41.1
agent-browser install
npm run test:browser
```

可单独运行一组，例如 `npm run test:browser -- renderer`。测试脚本使用独立浏览器会话，拦截测试页请求并注入本地夹具，无需登录 ChatGPT。请确保命令行能找到 agent-browser。Windows 支持 npm 全局安装和项目本地安装。精简版 Linux 系统需要先安装 Chrome 运行依赖和中文字体，Ubuntu 可用 `sudo apt-get install fonts-noto-cjk` 补齐字体。

| 测试组 | 验收内容 |
| --- | --- |
| `renderer` | PNG 尺寸和透明度、SVG 视口与文字定位、二维变换、图片读取、转曲、取消与失败提示 |
| `images` | 等待图片加载、响应式选图、响应大小和类型、重复引用与隐藏资源 |
| `image-access` | 在独立扩展中验证网站范围、拒绝脚本点击、选区变化、PNG 下载像素、复制数据与 SVG 改用 PNG |
| `clipboard` | SVG 和 PNG 共用一次采集、复制代码、浏览器不支持 SVG 图片及拒绝写入时的行为 |
| `picker` | 悬停入口、选区层级、键盘、复制和下载、离屏返回和对话虚拟滚动 |
| `state` | 同名卡片重排、选区失效、延迟加载期间的内容变化和复制取消 |
| `viewport` | 横向翻页、独立和嵌套表格、折叠、隐藏数据、文件名与剪贴板内容 |
| `meaning` | 前景数字、图层隔离、多边形、编号、省略、双向文字和备用格式检查 |
| `compatibility` | 三种回复结构、缺失标记、表格和独立图表、用户消息排除、手动点选和本机检查 |
| `layout` | 窄屏布局、选项开合、导出尺寸变化 |
| `display` | 在 1×、1.25×、1.5×、2× 下验证中文、英文、符号、表情、延迟加载字体、三档 PNG 和两种 SVG |
| `fidelity` | 在相同的四档像素密度下对照 DOM 截图和导出 SVG，覆盖圆角、边框、平移、旋转装饰、文字和列表 |
| `extension` | 在独立 Chrome 中验证两种安装目录、原地更新、快捷键注册和含中文及空格的路径，检查实际下载的 PNG、可编辑 SVG、转曲 SVG 和图标提示 |

`clipboard`、`picker`、`state`、`viewport` 和 `image-access` 使用浏览器的 `ClipboardItem`，模拟系统剪贴板的写入接口。它们能验证写入时机、数据类型和内容，无法验证系统授权或粘贴目标的兼容性。

复制图片时，[clipboard.js](extension/clipboard.js) 在用户操作期间就提交一个 `ClipboardItem`。SVG 模式下，配套 PNG 由 [raster.js](extension/raster.js) 绘制已生成的 SVG，两份数据一起就绪。保持这条路径只采集一次组件，避免重新加载图片或申请授权。单独复制源码时只写入 `text/plain`。不要给图片附加源码，有些应用会优先粘贴文本。

每次浏览器回归都会打印本地报告目录 `.scratchpad/browser-report-*/`。视觉回归在其中的 `visual/` 保存参考截图、差异图和 JSON 报告。修复绘制偏差时，请用最小组件复现，并用浏览器原始截图作为参照。平台、报告文件和桌面验收步骤见[兼容性说明](docs/compatibility.md)。

## 代码从哪里读起

- [background.mjs](extension/background.mjs) 处理工具栏、快捷键和悬浮按钮的启动请求。页面常驻脚本由清单声明，按需注入的模块按 [modules.mjs](extension/modules.mjs) 中的顺序执行。演示页和浏览器测试共用该顺序。扩展脚本从运行时清单读取版本，发版时同步修改 `package.json` 和扩展清单即可，再生成根目录清单。
- [components.js](extension/components.js) 识别组件、父子选区和选择位置。[picker.js](extension/picker.js) 管理工具条与交互。
- [exporter.js](extension/exporter.js) 是两种格式的公共入口。[viewport.js](extension/viewport.js) 计算卡片内的可见区域和文件名。[capture.js](extension/capture.js) 采集布局、资源和当前表单状态，内容在采集期间改变时取消本次导出。
- [images.js](extension/images.js) 负责图片读取和限制。[image-access.js](extension/image-access.js) 将用户操作与选区绑定。[image-worker.mjs](extension/image-worker.mjs) 核对文档和选区，按需申请图片网站权限，完成读取后撤回本次新增的授权。
- [raster.js](extension/raster.js) 通过浏览器排版生成 PNG。[native-svg.js](extension/native-svg.js) 组合原生矢量元素，[vector-source.js](extension/vector-source.js) 处理已有 SVG 和图表标签，[outline.js](extension/outline.js) 处理文字转曲。

开发时原地替换文件，Chrome 可能继续使用启动时缓存的常驻脚本，点击导出时才从磁盘读到新代码。这两批脚本可能报告同一个清单版本。每次注入导出模块时都要重建无状态的组件 API，悬浮按钮和工具条继续复用已有监听器。新增可选能力时，请覆盖旧接口缺少该方法的情况。

## 适配新的 ChatGPT 页面

先确认回复容器如何标识、组件节点是否仍有 `data-d-component`。在 `components.js` 的 `ROOTS` 中添加回复选择器和稳定的消息 ID 属性，避免依赖界面语言、生成的 CSS 类名或聊天内容。用最小 HTML 夹具覆盖悬停、父子选区、回复重新挂载，以及相邻用户消息和普通正文不会被误选。若新容器嵌套旧容器，还要检查上下切换的顺序和去重。

组件顺序只用于浏览。选区重新挂载时，在同一回复里核对类型、标识、结构、文字和图形，重建前后都必须唯一。匹配信息只在当前页面的选取会话内使用。无法确认时要求重新选择。不要记录匹配信息或把它写入浏览器存储。

渲染问题可用同一选区分别导出 PNG 和两种 SVG。除像素外，还要核对 SVG 的文字节点、轮廓的 `aria-label`、文件名和复制内容。新发现的 SVG 限制通过 [svg-support.js](extension/svg-support.js) 返回错误类别。只有在请求的清晰度下实际生成 PNG 成功才提供重试。支持的格式仍需独立验收画面和内容。提交报告时分开说明本地夹具和真实页面的结果，注明是否登录、是否为分享页，并移除消息 ID 和私人内容。

调整资源处理时，先在 `components.js` 确认节点语义。仅允许略过来源容器中没有替代文字或可访问名称、宽高均不超过 16 CSS 像素的小站点图标。保留布局并通过 `skippedIcons` 告知复制和下载结果。普通图片、图表和取消操作的错误必须继续传递。离线测试请使用内联资源、可撤销的本地 Blob 地址和自建组件。不要提交私人链接或对话快照。

### 验证外站图片

- 在不申请额外权限的路径上先尝试读取当前图片地址，失败后尝试读取浏览器已解码的像素。页面能明确判断图片已失效或网站拒绝读取时，不要继续申请权限。浏览器有时只返回网络错误，无法准确区分网站限制与网络故障。
- 后台只接受扩展自身发来的任务 ID，通过原始文档中隔离的脚本核对资源。申请权限必须保留点击产生的用户手势，已有授权要在显示重试提示前核对。后台仅尝试标准端口的 HTTPS 域名，排除字面 IP 和常见本地名称。这项检查不判断域名实际解析到的网络。单张读取限时 10 秒，后台整批下载限时 25 秒。
- `npm run check` 会运行 [权限生命周期测试](tests/image-worker.test.mjs)，覆盖已有授权、拒绝、取消、并发与中断清理。`npm run test:browser -- images image-access` 在本地验证完整导出流程。自动测试通过扩展临时副本模拟原生授权和外站响应，不会给任何真实网站授权。
- 发布前在独立浏览器配置中加载原版扩展。使用可公开的 HTTPS 测试图片，确保页面能展示它，但脚本无法直接读取。核对提示中的网站名，分别测试拒绝、允许、取消和再次导出。对照文件内容，在扩展后台用 `chrome.permissions.getAll()` 核对导出前后的权限。浏览器可能记住之前的同意，测试拒绝时请使用新的配置或网站。

## 定时兼容性监测

[工作流](.github/workflows/compatibility.yml) 在默认分支每天 UTC 01:17（北京时间 09:17）运行。仓库变量 `POCKETTA_MONITOR_ENABLED` 设为 `true` 时才启用每日检查。可从 Actions 手动运行。手动运行默认只写摘要，选择 `notify` 才会在默认分支更新 Issue。GitHub 可能延迟、跳过或停用定时任务，排查漏跑时先查看 Actions 的运行历史。

- 固定样例与推送时共用 [扩展检查](.github/workflows/check.yml)。保留旧版丢失回复标记的最小复现。两栏卡片、语义表格、矢量图和纯文本见 [兼容性样例](tests/compatibility.browser.js)，表单状态与不可读取图片见 [渲染样例](tests/renderer.browser.js)，交互与滚动见 [选取样例](tests/picker.browser.js)。
- 推送和拉取请求在 Windows、Apple 芯片 macOS 和 Ubuntu 上检查，每周另有一次包含 Intel macOS 的四环境检查。每日监测只使用 Ubuntu。可以在 Actions 的 Extension checks 中手动选择全部或单个环境。排队中的任务尚未开始测试。
- 线上检查使用 [公开测试对话](scripts/compatibility/pages.mjs)。仅加入获准公开、可用于兼容性验证的链接。浏览器以未登录状态打开页面，不提交消息，不绕过验证，不向日志写入回答、截图或下载文件名。临时导出文件在检查后删除。不要提供个人登录凭据。
- 在本机用 `node scripts/compatibility/run.mjs development extension` 测试当前扩展。若已准备好发行版源码，使用 `node scripts/compatibility/run.mjs release 路径`，该目录须包含发行版的 manifest。每次商店更新后，应同步更新工作流中第二次 checkout 的提交号，并核对源码与上架包。这里加载的是解压版扩展，商店安装和更新另行验收。
- 表锁、Attention 两页检查指定图示，其余三页检查表格。先确认对话文字和目标位置，再验证悬停、选区、PNG 解码与 SVG 内容。每页验证一个代表性目标。若固定样例出现故障，优先排查插件或测试环境。链接失效、登录要求、遮挡和超时会单列，不会触发“插件已恢复”的结论。
- 失败样例间隔一分钟后在新浏览器中复测。连续两次同阶段异常才报告。只有报告任务能写 Issue。它根据开发版、商店版基线、固定样例或监测环境分别维护机器人创建的 Issue，症状变化时更新，确认恢复时关闭。商店基线异常会显示警告，开发版确认故障会令报告任务失败。

## 报告导出问题

请注明浏览器和系统、组件类型、选中范围、导出格式，以及复现步骤。涉及文字时，请补充「可编辑」还是「转为轮廓」。涉及 PNG 时，请补充倍率与背景选项。原组件和导出结果的局部对照图有助于定位偏差，示例请使用可公开的文字和数据。
