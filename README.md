# Technical Knowledge Atlas · 技术能力地图

把技术笔记组织成多层目录地图，在卡片和列表间切换，并从独立入口查看面试题和待复习笔记。内容保存在现有 Markdown 文件中。

## Installation

Requires Obsidian Desktop 1.15.1 or later.

1. Open **Settings → Community plugins → Browse** in Obsidian.
2. Search for **Technical Knowledge Atlas**, click **Install**, then click **Enable**.

For manual installation, download `main.js`, `manifest.json`, and `styles.css` from the [GitHub release](https://github.com/domgao/technical-knowledge-atlas/releases/latest). Place them in `.obsidian/plugins/technical-knowledge-atlas/` inside your vault, restart Obsidian, and enable the plugin.

## Usage

1. Click the grid icon in the left ribbon or run **Technical Knowledge Atlas: 打开地图** (Open map) from the command palette.
2. Click **新建文件夹** (New folder) on the overview to create a topic in the map root, or open an existing topic.
3. Open a topic card to browse its notes. Use **卡片** (Cards) or **列表** (List) to switch layouts for that folder. To add your own notes, put Markdown files inside a topic folder under `技术能力地图`.
4. Open **面试题库** (Interview questions) to browse questions, or mark a note **待复习** (To review) to find it in the review list later.

## 安装（桌面版）

当前版本面向 Obsidian 桌面版，最低版本为 1.15.1。

1. 在目标仓库的配置目录下新建 `plugins/technical-knowledge-atlas/`。默认配置目录为 `.obsidian`，在 macOS Finder 中按 `⌘⇧.` 可以显示隐藏文件。
2. 将 `main.js`、`manifest.json` 和 `styles.css` 放入该插件目录。
3. 重启 Obsidian，在「设置 → 第三方插件」中启用 **Technical Knowledge Atlas**。点击左侧网格图标，或在命令面板运行 **Technical Knowledge Atlas: 打开地图**。

项目使用手写 JavaScript。开发时可直接编辑并同步这三个文件。安装开发依赖后，可运行 `npm run typecheck` 检查代码。IDE 可从 `obsidian-theme-variables.dev.css` 索引宿主提供的 CSS 变量，该文件仅用于开发。

## 子地图与图片

在总览的「知识板块」旁点击「排序」，可拖动首页卡片的顺序。在子地图右上角点击「排序」，可分别拖动该目录下的子目录和笔记。也可以用上移、下移按钮调整，点「保存顺序」后应用到卡片和列表。顺序保存在对应目录的 `_地图.md` 中，新条目追加在已排序条目之后。

在目录页右上角点击「卡片」或「列表」，可切换该目录下的子目录和笔记。目录默认使用卡片。同一层的子目录和 Markdown 笔记在「目录内容」里一起显示，子目录排在笔记前面。每个目录的选择单独保存在自己的 `_地图.md` 中。比如「语言基础」用卡片展示 Java、Python，点进 Java 后可以用列表浏览 JVM、并发及该层笔记。顶部路径可退回任意上层。

首页和目录按 Markdown 文件计数。一份完整的 `FastAPI.md` 计为一篇笔记。目录计数包含后代目录里的笔记，「目录内容」中的笔记只包括直接放在这一层的文件。笔记切成卡片后，可以在笔记属性中添加单行文本「封面」，填写仓库内的图片链接，例如 `[[JVM 内存结构.png]]`。

在 Obsidian 中把图片放入仓库，然后进入需要设置封面的目录，点击「设置封面」，搜索并选择图片。封面会出现在上一级对应的卡片上。可在同一处更换或移除封面。正文内可以用 Obsidian 的图片嵌入语法，例如 `![[JVM 内存结构.png]]`。

封面引用保存在对应目录的 `_地图.md` 中。需要在卡片上显示说明时，可以在这个文件的属性中添加单行文本「简介」。该配置文件从笔记计数、搜索和复习中排除。

## 存放自己的笔记

在 Obsidian 的「设置 → 技术能力地图 → 地图根目录」中，可以选择仓库内已有的文件夹，或恢复默认的「技术能力地图」。总览包含预设板块，并会把所选根目录下的其他一级文件夹显示为板块。

升级后，已选过的地图根目录会继续使用。未配置时默认读取「技术能力地图」，也可以在设置中选择已有的笔记目录。

在 Obsidian 文件树里，可以右键点击地图根目录或子目录，选择「在地图中打开」。地图搜索会分别列出匹配的目录和笔记，点击目录可直接进入子地图。

在总览点击「新建文件夹」，可在地图根目录创建一级板块，卡片和侧栏会随即更新。「总览」「面试题库」「待复习」是地图导航保留名称。进入板块或子地图，点击右上角的「新建文件夹」或「新建笔记」，输入名称后即可在当前目录创建。直接放在地图根目录的 Markdown 会显示在总览的「根目录笔记」中，并参与计数、搜索和复习。新建笔记会在 Obsidian 编辑器中打开。空仓库也可以从总览进入任意板块，直接开始创建自己的内容。
每篇 Markdown 可添加「掌握程度」「待复习」「面试题」三个属性。面试题用单行文本，待复习用复选框。

点击卡片或列表项旁的「⋯」，选择「删除…」。也可右键打开同一个菜单。目录标题旁的「⋯」可以删除当前文件夹。批量清理时，点总览标题栏或内容区标题旁的「选择」，勾选项目后点「删除所选…」。确认框会列出要删除的路径，删除方式遵循 Obsidian 的设置。选中父文件夹时，其内容会随文件夹一起删除。

## 隐私和数据

插件无需账号，不收集遥测，也不主动连接外部服务。笔记、封面和目录配置保存在当前仓库中。关闭或卸载插件不会删除笔记。

## 发布

项目仓库为 [domgao/technical-knowledge-atlas](https://github.com/domgao/technical-knowledge-atlas)。

提交包含 `README.md`、`LICENSE` 和 `manifest.json` 的源代码到 GitHub 默认分支。Release 的标签须与 `manifest.json` 中的版本一致。把 `main.js`、`manifest.json` 和 `styles.css` 分别作为 Release 附件上传。首次发布需要提交到 Obsidian Community Directory，后续 Release 会触发更新审核。

## 许可证

[MIT](LICENSE)
