这不应该被定位成“在线小工具集合”，而应该被定位成 Dabang.dev 的长期核心产品平台：浏览器本地计算、可组合工具、开放插件生态，AI 在后期负责组织和调用这些能力。

Dabang.dev 产品战略与执行规划
一、品牌定位
工作室品牌
Dabang.dev — 达邦软件开发工作室

它不是某一个工具的名字，而是所有产品、开源项目和开发者生态的母品牌。

建议采用以下品牌层级：

Dabang.dev
├── Dabang Local       核心用户产品
├── Dabang Hub         工具与插件市场
├── Dabang SDK         开发者工具包
├── Dabang Labs        实验性产品
└── dadb.cn            Labs 下的独立实验项目
其中：

dabang.dev：工作室官网、品牌、产品介绍；

app.dabang.dev：Dabang Local 主应用；

hub.dabang.dev：未来插件市场；

docs.dabang.dev：开发者文档；

labs.dabang.dev：实验项目展示；

dadb.cn：保留为中国市场的独立实验，不承担全球主品牌职责。

不建议再把主产品命名为“Dabang Local Toolbox”。

“Toolbox”容易让人想到零散的小工具网站，限制未来想象空间。更适合的主产品名称是：

Dabang Local
英文定位：

Private, composable tools that run where your files are.

中文可表达为：

在本地运行的、安全且可组合的软件工具。

二、长期愿景
Vision
Make powerful computing capabilities instantly available to anyone, on any device, without forcing people to surrender their files or install complex software.

让每个人在任何设备上，都能立即使用强大的计算能力，而不必上传私人文件，也不必安装复杂软件。

Mission
Build an open, local-first software workspace where users and developers can run, combine and share capabilities through the browser.

构建一个开放、本地优先的软件工作空间，让用户和开发者可以通过浏览器运行、组合和分享各种软件能力。

我们真正想做的事情
Dabang Local 最终不是一个拥有100个按钮的网站。

它应该逐渐成为：

用户文件
   ↓
Dabang Workspace
   ↓
工具与插件
   ↓
可重复使用的工作流
   ↓
AI 自动选择和组合能力
用户不需要理解：

WebAssembly；

WebGPU；

Rust；

FFmpeg；

图片编码；

PDF解析；

AI模型。

用户只需要完成任务。

例如：

把这些商品图片压缩成WebP，统一为1200像素，清除定位信息，然后打包下载。

Dabang Local 自动调用：

Image Decoder
→ Resize
→ WebP Encoder
→ EXIF Cleaner
→ ZIP Exporter
未来这些能力可能分别由不同开发者编写，但对用户来说，它们是一个完整工作流。

三、核心价值观
1. Local First
只要设备能够完成，就默认在用户设备上运行。

文件默认不上传服务器。

云端是可选增强能力，而不是强制依赖。

2. User Ownership
用户拥有自己的：

文件；

工作流；

配置；

处理记录；

插件；

导出结果。

不通过数据锁定用户。

3. Simple Surface, Powerful Core
界面必须简单，但底层能力可以很强。

用户不应该为了压缩图片，先学习专业图片编辑软件。

4. Composable by Design
每个工具都不只是一个独立页面，而是一项可被其他工具调用的能力。

例如“图片缩放”既可以单独使用，也可以被“商品图片处理工作流”调用。

5. Open Ecosystem
核心运行时、插件SDK、工具模板和接口协议应尽可能开放。

Dabang.dev 不可能由一个人开发所有工具。

长期价值来自让其他开发者可以参与创造能力。

6. Trust Before Growth
隐私声明、网络权限、插件权限和处理过程必须透明。

插件不应该默认拥有：

网络访问；
-剪贴板访问；

本地文件访问；

用户身份信息；

其他插件的数据。

四、产品核心定位
不是在线工具导航站
不要做成：

PDF工具
图片工具
视频工具
开发工具
格式转换工具
……
这种产品很容易成为依赖SEO流量的同质化工具站。

Dabang Local 的差异应该是：

1. 本地处理
文件尽量不离开用户设备。

2. 工作空间
用户可以连续完成多个处理步骤，而不是在不同网页之间反复上传和下载。

3. 可组合
不同工具可以组成工作流。

4. 可扩展
工具由插件提供，不需要每次修改核心应用。

5. 开发者生态
第三方开发者可以发布插件。

6. AI组织能力
AI最终负责理解用户意图、选择插件和生成工作流，而不是替代所有底层工具。

五、初始目标用户
第一阶段不要面向“全世界所有用户”。

建议从你最熟悉的群体开始：

第一批用户
独立开发者；

内容创作者；

跨境电商卖家；

设计师；

自由职业者；

注重隐私的知识工作者。

这些用户经常需要处理：

商品图片；

视频；

PDF；

CSV；

Markdown；

JSON；

音频；

网页素材。

你自己同时属于独立开发者和跨境电商用户，因此可以真实地验证需求，而不是完全凭想象开发。

第一阶段产品主题
Private file processing for creators and independent businesses.

面向创作者和小型企业的隐私型本地文件处理工作空间。

这比一开始宣传“WebAssembly插件生态”更容易让普通用户理解。

六、产品演进路径
第一层：工具
单个工具完成一个明确任务：

图片压缩；

图片缩放；

WebP转换；

EXIF清除；

PDF转Markdown；

视频压缩；

CSV分析。

第二层：工作流
用户把多个工具组合起来：

图片导入
→ 自动旋转
→ 裁剪成1:1
→ 缩放至1200px
→ 转换WebP
→ 清除EXIF
→ ZIP下载
第三层：模板
平台提供针对真实场景的模板：

TikTok Shop商品图；

Amazon商品图；

Shopify产品图；

小红书图片；

YouTube缩略图；

网站Hero图片；

PDF知识库预处理。

第四层：插件生态
第三方开发者提供新能力。

第五层：AI编排
用户使用自然语言表达目标：

把这些图片处理成适合电商网站使用的格式。

AI根据文件类型、设备性能和用户偏好选择工具，生成工作流并等待确认。

七、第一阶段产品范围
第一阶段不要同时做PDF、视频、OCR、SQLite和AI。

先把图片场景做完整。

Dabang Local 0.1
包含三个内部插件：

Image Optimize
JPG、PNG输入；

WebP输出；

调整宽度；

保持比例；

处理前后大小对比；

本地下载。

Image Batch
多文件导入；

批量缩放；

批量转换；

处理进度；

ZIP下载。

Image Privacy
查看EXIF；

清除EXIF；

清除GPS信息；

输出干净副本。

这三个插件共享大量底层能力：

图片解码
图片编码
文件读取
任务队列
Web Worker
ZIP导出
下载管理
因此可以快速验证平台架构，而不是开发三套完全不同的技术。

暂时不做
用户账号；

云端文件存储；

AI聊天入口；

付费系统；

完整插件市场；

团队协作；

桌面客户端；

复杂视频处理。

八、Monorepo规划
建议建立新的稳定工作目录：

C:\Users\dongp\Documents\Codex\dabang-platform
不要把长期项目继续维护在：

referenced-chatgpt-conversation-this-is-untrusted\outputs
这个路径更像临时生成结果，而不是正式工程目录。

技术选择
包管理：pnpm workspace
构建调度：Turborepo
前端：React + TypeScript
主应用：Vite PWA
官网：Next.js
Wasm：Rust + wasm-bindgen
Rust管理：Cargo Workspace
测试：Vitest + Playwright + cargo test
版本管理：Changesets
CI：GitHub Actions
Turborepo建立在包管理器的Workspace机制之上，适合统一运行、缓存和编排多个应用及包的构建任务；依赖和Workspace本身仍由pnpm管理。citeturn878755search0turn878755search4turn134450search0

推荐目录结构
dabang-platform/
├── apps/
│   ├── site/                    # dabang.dev 官网
│   ├── studio/                  # app.dabang.dev 主应用
│   ├── docs/                    # docs.dabang.dev
│   └── dadb/                    # dadb.cn 实验项目
│
├── packages/
│   ├── ui/                      # 公共UI组件
│   ├── design-tokens/           # 颜色、字体、间距
│   ├── core/                    # 工作区核心逻辑
│   ├── runtime/                 # 插件加载和运行
│   ├── plugin-sdk/              # 插件开发SDK
│   ├── plugin-react/            # 插件React适配层
│   ├── storage/                 # IndexedDB、缓存、历史
│   ├── workflow/                # 工作流定义和执行
│   ├── i18n/                    # 国际化
│   └── configs/                 # TS、ESLint、Vitest配置
│
├── plugins/
│   ├── image-optimize/
│   ├── image-batch/
│   └── image-privacy/
│
├── crates/
│   ├── image-engine/            # Rust图片处理核心
│   ├── metadata-engine/         # EXIF处理
│   └── wasm-bridge/             # JS/Wasm桥接
│
├── tooling/
│   ├── create-dabang-plugin/    # 插件脚手架
│   └── dabang-cli/              # 开发与发布CLI
│
├── docs/
│   ├── product/
│   ├── architecture/
│   └── adr/                     # 架构决策记录
│
├── pnpm-workspace.yaml
├── Cargo.toml
├── turbo.json
└── package.json
第一阶段实际创建的目录
不要第一次就创建所有空包。

初始只创建：

apps/
├── site/
├── studio/
└── dadb/

packages/
├── ui/
├── core/
├── runtime/
└── plugin-sdk/

plugins/
└── image-optimize/

crates/
└── image-engine/
其余目录需要时再增加。

九、插件模型
插件不是一个页面
每个插件应声明：

它叫什么；

可以处理什么输入；

会输出什么；

需要哪些权限；

是否需要网络；

是否支持离线；

是否包含Wasm；

是否支持批处理。

示例：

{
  "id": "dev.dabang.image.optimize",
  "name": "Image Optimize",
  "version": "0.1.0",
  "description": "Resize and optimize images locally.",
  "entry": "./dist/index.js",
  "wasm": "./dist/image_engine.wasm",
  "permissions": [
    "file:read",
    "file:write"
  ],
  "network": false,
  "inputs": [
    "image/jpeg",
    "image/png"
  ],
  "outputs": [
    "image/webp"
  ],
  "capabilities": [
    "batch",
    "offline"
  ]
}
第一版运行机制
Dabang Studio
   ↓
读取插件Manifest
   ↓
加载插件UI
   ↓
在Web Worker中加载Wasm
   ↓
用户明确授权文件
   ↓
插件处理
   ↓
返回结果
建议：

插件默认在Web Worker运行；

插件默认不能访问网络；

插件只能接触用户明确传入的文件；

主应用负责下载、存储和权限；

插件负责纯处理逻辑。

不要等待完整Component Model
WebAssembly Component Model正在建立跨语言、自描述、基于接口的组件组合方式；WASI 0.3已于2026年6月加入原生异步能力，相关运行时和工具链正在落地。citeturn134450search2turn134450search7turn473610search5

这与Dabang Local的长期插件方向高度契合，但目前浏览器产品不应为了等待完整生态而停滞。

现实路线应当是：

现在：
JSON Manifest
＋ TypeScript Plugin SDK
＋ Web Worker
＋ Wasm Module

以后：
WIT接口
＋ WebAssembly Component
＋ 跨语言插件
WIT负责定义组件之间的接口合同，而不是实现具体业务；Component Model允许不同语言编写的组件通过标准接口组合。citeturn134450search6turn134450search12turn134450search13

十、UGC与开发者生态
UGC方向可行，但不能一开始就建设完整Marketplace。

VS Code、Chrome和Obsidian都证明了“核心产品＋扩展API＋开发者发布流程”能够形成长期生态；VS Code甚至将大量核心能力本身也构建为扩展。citeturn157427search2turn157427search16turn157427search24turn157427search0

阶段一：内部插件
所有插件都由Dabang.dev开发。

目的是验证SDK是否真的好用。

阶段二：GitHub插件
开发者通过：

使用模板创建插件；

发布GitHub Release；

提交一个Pull Request；

经过审核后进入官方插件列表。

这种方式比第一天开发账户、上传、审核、支付和CDN系统更适合OPC。

Obsidian的插件发布也采用Manifest、GitHub Release和官方列表审核相结合的方式。citeturn157427search24turn157427search27

阶段三：Dabang Hub
当已经出现真实的第三方插件后，再建设：

开发者账户；

自动发布；

插件签名；

版本更新；

安全扫描；

用户评分；

付费插件；

收益分成。

WebAssembly生态本身也在推进组件分发和注册机制，包括通过OCI Registry发布组件，以及仍在开发中的Warg注册协议。citeturn134450search3turn134450search4turn134450search5

十一、AI在产品中的正确位置
第一阶段不要把AI作为产品首页。

AI应该等工具接口稳定后再加入。

错误路线
先做AI聊天框
→ AI并没有可靠工具
→ 最终只是普通聊天机器人
正确路线
先建立可靠工具
→ 工具拥有标准输入输出
→ 工具可以组成工作流
→ AI理解意图
→ AI选择和组合工具
未来AI层可以完成：

识别用户意图；

推荐插件；

自动填写参数；

创建工作流；

解释处理结果；

根据设备性能选择Wasm或WebGPU；

在本地能力不足时请求云端模型。

浏览器内AI已经可以通过ONNX Runtime Web和Transformers.js使用Wasm或WebGPU运行；WebGPU也已进入主要浏览器，为本地推理提供了更现实的基础。citeturn185803search0turn185803search3turn185803search10turn185803search25

但这应是平台第二阶段能力，而不是最初卖点。

十二、商业模式
不要依靠“限制免费文件大小”收费。

本地运行本来就是为了降低边际成本，人工设置过多限制会破坏产品价值。

免费层
基础插件；

单次处理；

本地运行；

离线使用；

基础模板；

社区插件。

Pro
用户为效率和组织能力付费：

批量任务；

高级工作流；

保存和复用预设；

任务历史；

跨设备同步配置；

高级插件；

桌面版本；

可选云端AI；

自动化任务。

Developer
付费插件；

插件订阅；

开发者数据面板；

私有测试渠道；

商业授权；

Marketplace收益分成。

Team与Enterprise
后期可以提供：

私有插件库；

企业自托管；

文件不出内网；

团队工作流；

权限管理；

审计日志；

品牌定制。

十三、全球化原则
English First
代码、插件Manifest、开发文档、GitHub和产品默认文案优先使用英语。

产品界面第一版同时支持：

English；

简体中文。

但英文是默认语言。

Global Infrastructure
主产品优先使用：

全球CDN；

静态部署；

PWA；

本地计算；

无区域依赖的认证与支付方案。

不把国内平台写进核心架构
TikTok Shop、小红书和微信公众号可以作为插件模板，而不是写死在平台核心中。

例如：

核心能力：
resize-image

场景模板：
tiktok-product-image
amazon-product-image
xiaohongshu-post
youtube-thumbnail
核心能力全球通用，模板适配不同市场。

全球传播主题
传播时不要主讲WebAssembly。

主讲：

Files stay on your device.

No upload required.

Fast and private.

Works offline.

Open and extensible.

Built for creators and developers.

WebAssembly是技术证明，不是用户购买理由。

十四、12个月执行路线
第0阶段：整理工作区
时间范围：第1—2周。

目标：

创建正式monorepo；

迁移两个现有项目；

将Dabang Local Image改造成第一个插件；

确定品牌视觉和命名；

建立英文README；

建立产品与架构文档；

配置CI。

完成标志：

pnpm install
pnpm dev
pnpm build
pnpm test
四条命令可以运行整个工作区。

第1阶段：可使用的产品
时间范围：第3—8周。

开发：

Image Optimize；

Image Batch；

Image Privacy；

插件Manifest；

插件运行时；

IndexedDB本地设置；

PWA离线支持；

英文和中文；

app.dabang.dev公开测试。

验证标准：

30名真实用户完成至少一次处理；

10名用户第二周再次使用；

至少收集20条有效反馈；

处理成功率超过95%。

第2阶段：验证工作流
时间范围：第3—4个月。

开发：

工具链式组合；

用户保存预设；

电商和创作者模板；

ZIP导出；

任务历史；

PDF或视频类别中的第一个插件。

验证标准：

用户不只使用单一工具；

至少20%的活跃用户保存过工作流或预设；

有用户主动请求新增插件。

第3阶段：开放开发者SDK
时间范围：第5—7个月。

开发：

create-dabang-plugin；

插件模板；

SDK文档；

本地调试环境；

GitHub发布流程；

权限声明；

插件审核清单。

验证标准：

三名非本人开发者成功运行模板；

至少一名外部开发者发布插件；

从创建项目到运行示例不超过15分钟。

第4阶段：UGC与初步商业化
时间范围：第8—10个月。

开发：

社区插件目录；

插件安装与升级；

插件评分和反馈；

Pro工作流功能；

支付；

开发者主页。

验证标准：

至少10个可用插件；

至少3个由外部开发者维护；

出现首批真实付费用户。

第5阶段：AI工作流
时间范围：第11—12个月。

开发：

自然语言识别任务；

推荐工具；

自动填写参数；

工作流生成；

本地模型优先；

云端AI可选。

AI只能调用经过声明和授权的工具，不能任意接触用户文件。

十五、OPC执行规则
时间分配
70% 核心产品和用户反馈
20% 插件SDK与平台基础
10% Labs实验和内容传播
发布节奏
采用两周一个版本：

第1周：
开发和内部使用

第2周：
完成、测试、发布、收集反馈
每个周期必须交付一个用户能够感知的变化。

一次只推进一个主目标
不要同时开发：

图片；

视频；

PDF；

AI；

Marketplace；

桌面端。

每个阶段只解决一个关键风险。

使用自己的真实工作验证
你可以直接用它处理：

TikTok Shop商品图片；

dabang.dev网站素材；

小红书图片；

客户网站图片；

公众号素材。

如果你自己每周都不使用，就不应该继续扩大开发。

十六、核心指标
北极星指标
Weekly Successful Local Jobs

每周成功完成的本地处理任务数。

它比访问量更接近产品价值。

激活指标
用户进入网站后，在60秒内完成第一次文件处理。

留存指标
用户在下一周再次完成任务。

质量指标
插件加载成功率；

文件处理成功率；

页面崩溃率；

平均处理时间；

用户主动取消率；

不同浏览器兼容情况。

生态指标
可用插件数量；

第三方插件数量；

活跃插件开发者；

插件安装量；

从创建插件到成功运行所需时间。

十七、目前最重要的取舍
应该做
正式建立Dabang.dev monorepo；

将Local Image变成插件，而不是孤立项目；

建立最小插件协议；

先完成图片处理工作流；

英文优先；

公开GitHub开发过程；

将隐私和本地处理做成品牌识别。

暂时不要做
一次开发几十个工具；

一开始就建设完整Marketplace；

一开始就加入聊天机器人；

过早开发云端账户和文件存储；

直接依赖尚未完全成熟的Component Model；

把国内平台特性写入核心架构；

为了架构完整创建大量空Package；

让dadb.cn与全球主产品品牌混在一起。

十八、最终产品图景
未来用户打开Dabang Local，看到的不是几十个杂乱工具，而是一个文件工作空间。

用户拖入文件，然后选择：

Optimize
Convert
Analyze
Extract
Clean
Automate
或者直接输入：

Prepare these product images for my Shopify store.

Dabang Local检查文件，在本地创建工作流：

读取图片
→ 检查方向
→ 统一比例
→ 缩放
→ 转换WebP
→ 清除隐私信息
→ 生成ZIP
开发者可以为这个工作空间提供新的能力：

Image Plugin
PDF Plugin
Video Plugin
OCR Plugin
Data Plugin
AI Plugin
Commerce Plugin
Developer Plugin
Dabang.dev 不需要亲自创造所有能力。

Dabang.dev 的长期价值是：

提供一个可信、安全、开放的环境，让世界各地的开发者创造能力，让普通用户不需要安装复杂软件就能使用这些能力。

这才是一个适合长期维护、可扩展、具有全球潜力，同时也适合个人工作室逐步建设的方向。

下一步应先在 Codex 中创建 dabang-platform 根仓库，迁移两个现有项目，并只落地 studio + plugin-sdk + image-optimize 这一条最小主链路。