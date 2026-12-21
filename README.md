# dsh-dev-hub（研发助手）

[![npm version](https://img.shields.io/npm/v/dsh-dev-hub.svg)](https://www.npmjs.com/package/dsh-dev-hub)
[![license](https://img.shields.io/npm/l/dsh-dev-hub.svg)](./LICENSE)

DeepSeek Harness (DSH) 插件：**内网研发服务聚合面板**。把两件日常事放进 DSH，无需离开窗口：

- **YApi 接口文档浏览** —— 按「项目组 → 项目 → 接口列表 → 接口详情」逐层查看接口文档，支持接口搜索、参数表格与路径复制；
- **禅道 Bug 查询** —— 查询禅道「我的地盘 → 指派给我」的 Bug，分页列表与详情（含历史记录、评论、步骤截图与附件预览）。

两个模块均有 **左侧栏主面板** 与 **右侧边栏** 双入口，可在设置中分别开关；设置分区为「研发助手」，内含 **YApi 服务 / 禅道** 两个标签页。

![Dev Hub](icon.svg)

> 本插件由 `dsh-yapi-sidebar` 与 `dsh-zentao-bugs` 两个插件合并而来，功能保持一致；配置结构合并为 `yapi.*` / `zentao.*` 两组，设置页统一为失焦自动保存。

## 功能

### YApi 接口文档

- **分组 → 项目浏览**：以 YApi 原站的圆形图标网格展示项目组与项目。
- **接口列表**：按分类分组展示，支持按「名称 / 路径」搜索过滤；分组默认折叠、点击展开，搜索命中时自动展开；搜索框带一键清空按钮。
- **接口详情**：基本信息（名称、方法与路径、状态、创建人、更新时间）、Headers / Query 参数表格、请求 Body 与返回数据（YApi 风格参数表格，嵌套结构按层级缩进）、点击路径复制、「在浏览器查看」跳转原页面。
- **可拖拽分栏**：接口列表与详情之间的分割线可拖动调整宽度。
- 登录态失效（`errcode 40011`）自动重登并重试；换账号或清空配置后立即丢弃旧会话。

### 禅道 Bug 查询

- **分页列表**（本地分页，每页 20/50/100 条可选，按 Bug ID 倒序）：ID、严重程度（S1–S4）、优先级（P1–P4）、状态（激活/已解决/已关闭）、标题、产品；点击标题在面板内打开详情，点击「详情」用系统浏览器打开禅道原页面。
- **详情页**：字段信息、重现步骤（含内网截图）、附件列表（图片/视频浮层预览，视频可拖动进度条，其他类型一键下载）、历史记录与评论时间线。
- **解决 Bug**（1.1.0+）：详情页底部操作栏「✓ 解决」按钮（仅激活状态的 Bug 显示），弹窗表单与禅道网页端一致——解决方案、解决版本（含「创建」新版本）、解决日期、指派给（全站用户可搜索，默认创建人）、备注；提交成功后自动刷新当前详情页。
- **解决时上传附件**（1.2.0+）：解决弹窗支持附件（点击多选 / 拖拽上传，单文件 ≤100MB），与表单一次性 multipart 提交到禅道，成功后附件直接挂载到 Bug。
- **重新指派**（1.3.0+）：详情页底部操作栏「指派」按钮（非关闭状态显示），弹窗含指派给（默认当前处理人）、抄送给（全站用户多选，全选/清空）、备注；提交成功后自动刷新当前详情页。
- **关闭 / 激活**（1.4.0+）：已解决 Bug 可「关闭」（仅备注），已解决/已关闭 Bug 可「激活」（指派给、影响版本必填、备注、附件），弹窗与提交契约均与禅道网页端一致；提交期间弹窗锁定（×/取消/遮罩均不可关），成功后自动刷新详情。
- **流转后列表同步**（1.4.1+）：从详情页返回列表时自动强制刷新列表，解决/关闭/激活/指派后的状态变化即刻可见。
- **导入对话**（右侧栏内打开时）：一键把 Bug 标题、重现步骤、评论（含截图）写入当前对话输入框。
- 会话与凭据绑定：换账号、改密码或清空配置后立即强制重新登录，不会串用上一个用户的会话；列表结果缓存 30 秒（按凭据区分）。

### 双入口与设置

| 位置 | 内容 |
|---|---|
| 左侧栏面板列表 | 「禅道」「YApi」图标 → 主面板打开对应页面 |
| 右侧边栏「开始」页 | 「禅道」「YApi」胶囊 → 右侧栏内打开对应页面 |
| 设置 → 研发助手 | 「YApi 服务」「禅道」两个标签页：地址、账号、密码、左右侧栏入口开关、一键清空配置 |

- 四个入口开关（两个模块 × 左/右）均**即时生效**，无需重启。
- 设置为**失焦自动保存**：输入后点击其他位置即保存；开关点击即保存。
- 「清空配置」带确认弹窗，会同时丢弃对应模块的登录态。

## 安装

### 方式一：npm 包（推荐）

在 DSH 的插件管理器中输入包名：

```
dsh-dev-hub
```

### 方式二：GitHub 仓库

```
https://github.com/sad-marmot/dsh-dev-hub.git
```

> 网络提示：直连 `github.com` 不稳定时，改用 tarball 地址通常更稳：
> `https://codeload.github.com/sad-marmot/dsh-dev-hub/tar.gz/refs/heads/main`

### 从旧插件迁移

本插件替代 `dsh-yapi-sidebar` 与 `dsh-zentao-bugs`：

1. 安装 `dsh-dev-hub`；
2. **卸载旧插件**（否则开始面板/右侧栏会出现重复入口）；
3. 在 **设置 → 研发助手** 的两个标签页中重新填写 YApi 与禅道的地址和账号（配置按插件条目存储，不会自动迁移）。

### 本机本地安装维护（离线环境）

当前机器因 npm registry 不可达，无法走 `install_bundle`（其供应链校验需要联网），采用手动本地安装：

```
<profile>\node_modules\dsh-dev-hub   # 实体目录拷贝（loader 实际加载的代码）
<profile>\packages\dsh-dev-hub       # 源码副本（package.json 依赖 link:./packages/dsh-dev-hub 指向它）
```

> 不要用符号链接指向工作区：Node ESM 会把导入解析回真实路径，工作区上没有
> `node_modules`，`@deepseek-ai/schemastery` 会解析失败（ERR_MODULE_NOT_FOUND），
> 插件条目会停在 inactive。

更新代码的流程：

1. 在工作区修改代码；
2. 把整个目录重新拷贝覆盖 `<profile>\node_modules\dsh-dev-hub` 与 `<profile>\packages\dsh-dev-hub`；
3. 重启 DSH（模块注册表按 realpath 记忆包名→路径映射，替换文件后必须重启才会重新解析）。

网络恢复后可随时改用标准 `install_bundle` 流程；旧配置已在 profile 的 `cordis.patch.yml` 中以定点行形式迁移（`id: dev-hub`），重装不会丢失。

## 配置

配置以两个分组存储（均可在设置页编辑，失焦自动保存）：

| 分组 | 字段 | 说明 | 默认 |
|---|---|---|---|
| `yapi` | `baseURL` | 内网 YApi 根地址，如 `http://yapi.example.com:8002` | 空（必填） |
| | `email` / `password` | YApi 登录邮箱与密码 | 空（必填） |
| | `showLeftSidebar` / `showRightSidebar` | 左/右侧栏展示 YApi 入口 | `true` |
| `zentao` | `baseUrl` | 禅道地址，含 `/zentao` 路径 | 空（必填） |
| | `username` / `password` | 禅道账号与密码 | 空（必填） |
| | `showLeftSidebar` / `showRightSidebar` | 左/右侧栏展示禅道入口 | `true` |

所有字段均为 volatile 配置：修改后**热生效**，不重启插件。

**安全提示**：账号密码以**明文**保存在本机 DSH profile 配置中，仅在 Host 端用于登录对应内网服务，不会发送到除所配置地址之外的任何地方。请仅在受控的个人设备上使用；公共设备上请在使用后「清空配置」。

## 工作原理

本插件由两部分组成：

- **Host 端**（`index.js`）在 DSH 的 Web 服务上注册两个同源路由前缀，浏览器端不直接接触内网服务，因此不存在跨域与凭证下发问题：

| 路由 | 说明 |
|---|---|
| `GET /yapi-proxy/meta` | YApi 配置可见性（是否已配置、baseURL） |
| `GET /yapi-proxy/api/*` | 代理只读查询到内网 YApi（自动登录、`40011` 重登重试） |
| `GET /zentao-plugin/bugs` | 指派给我的 Bug 列表（30 秒缓存） |
| `GET /zentao-plugin/bug/<id>` | Bug 详情 + 历史记录/评论 |
| `GET /zentao-plugin/bug/<id>/resolve-form` | 解决表单数据（解决版本 builds + 全站用户 users + 默认指派人） |
| `POST /zentao-plugin/bug/<id>/resolve` | 提交解决（白名单字段经会话转发到禅道 `bug-resolve-<id>.json`，失败自动重登重试一次） |
| `GET /zentao-plugin/bug/<id>/assign-form` | 指派表单数据（全站用户 users） |
| `POST /zentao-plugin/bug/<id>/assign` | 提交指派（`mailto[]` 多选抄送；multipart / urlencoded 双支持） |
| `GET /zentao-plugin/bug/<id>/activate-form` | 激活表单数据（全站用户 users + 影响版本 builds） |
| `POST /zentao-plugin/bug/<id>/close` | 提交关闭（备注） |
| `POST /zentao-plugin/bug/<id>/activate` | 提交激活（multipart，可带附件） |
| `GET /zentao-plugin/file/<file-*>` | 步骤/评论图片代理（5 分钟缓存） |
| `GET /zentao-plugin/attach/<id>` | 附件代理（支持 Range，磁盘缓存，视频可拖动） |

- **Client 端**（`client.js`）注册左侧栏入口 ×2、主面板页面 ×2、右侧边栏页类型与胶囊 ×2、设置分区 ×1（双标签页）。

已使用的内网接口：

| 服务 | 接口 |
|---|---|
| YApi | `POST /api/user/login`、`GET /api/group/list`、`GET /api/project/list`、`GET /api/interface/list_menu`、`GET /api/interface/get` |
| 禅道 | `GET /api-getsessionid.json`、`POST /user-login.json`、`GET /my-work-bug-assignedTo-*.json`、`GET /bug-view-<id>.json`、`GET /product-all.json`、`GET /file-<name>`、`GET /file-download-<id>.json` |

### 安全边界

- 路由只监听本机回环地址（DSH Web 服务的绑定地址）。
- 前缀路由**不校验 DSH Web 的登录 token**（token 只保护 SPA 页面），同机其他进程可直接调用；仅适合内网单机场景。
- 账号密码只保存在 Host 侧配置中，浏览器端设置表单回显于本机。

## 开发

```
dev-hub/
├── index.js           # Host 半：配置 schema（yapi/zentao 两组 volatile 字段）、双代理路由、会话管理
├── client.js          # 浏览器半：双入口、双面板、设置分区（双标签页）
├── cordis.patch.yml   # bundle patch：插入插件行（id: dev-hub）
├── icon.svg           # 插件卡片图标
├── locale/{en,zh}.json # 插件卡片标题与描述
├── README.md
├── LICENSE
└── package.json       # dsh.bundle / dsh.client 声明
```

语法自检：

```
node --check index.js
node --check client.js
```

启用 Host 侧热重载（编辑 `index.js` 自动生效，无需重启 DSH），在 profile 的 `cordis.patch.yml` 中覆盖 HMR 配置：

```yaml
- id: hmr
  config:
    root:
      - /absolute/path/to/dev-hub
```

> 修改 `client.js` 后，打开中的页面可能会自动重载插件；若行为未更新，刷新窗口即可。

## 兼容性

- YApi：标准内网部署（依赖上述 Web JSON 接口）。
- 禅道开源版 **22.3**（实测；较老版本可能字段不同），账号需具备「我的地盘」访问权限。
- DSH Desktop / Web（Web 客户端插件体系：`sidebar.panellist`、`main`、`sidebarRightTabs`、`sidebar.right.pane.tab`、`settings.section`、`configForms`）。

## 发布（维护者）

```bash
# 登录 npm（首次）
npm login --registry https://registry.npmjs.org

# 构建产物即仓库文件本身（无需编译），直接发布
npm publish
```

发新版本时：

1. 更新 `package.json` 的 `version`；
2. 更新本 README 的功能说明；
3. 提交并推送 GitHub；
4. `npm publish`（`publishConfig` 已固定官方源）。

> 本机 npm 默认 registry 指向镜像站（npmmirror）时，**发布必须显式指定官方源**，否则会报 403（镜像站只读）。镜像同步通常在 10 分钟内自动完成。

## 相关链接

- GitHub 仓库：<https://github.com/sad-marmot/dsh-dev-hub>
- 问题反馈：<https://github.com/sad-marmot/dsh-dev-hub/issues>
- 前身插件：[dsh-yapi-sidebar](https://github.com/sad-marmot/dsh-yapi-sidebar)、[dsh-zentao-bugs](https://github.com/sad-marmot/dsh-zentao-bugs)（已合并，建议卸载）

## 许可

[MIT](./LICENSE)
