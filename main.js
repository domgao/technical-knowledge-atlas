const { Plugin, ItemView, MarkdownRenderer, Component, FuzzySuggestModal, TFile, TFolder, Notice, setIcon } = require('obsidian');

const VIEW = 'technical-knowledge-atlas';
const ROOT = '技术能力地图 · 插件试用';
const MAP_FILE = '_地图.md';
const IMAGE_EXTENSIONS = new Set(['avif','bmp','gif','jpeg','jpg','png','svg','webp']);
const LEVELS = ['待学习', '能复现', '能独立做', '有项目验证'];
const LAYOUTS = ['卡片', '列表'];
const GROUPS = [
  { name:'语言基础', icon:'code-xml', tone:'clay', hint:'Java · JVM · Python · 异步' },
  { name:'开发框架', icon:'layers', tone:'sage', hint:'Spring Boot · FastAPI' },
  { name:'数据库与中间件', icon:'database', tone:'sand', hint:'PostgreSQL · Redis · Kafka' },
  { name:'AI 应用', icon:'network', tone:'lilac', hint:'Agent · RAG · 工具调用' },
  { name:'工程与部署', icon:'container', tone:'blue', hint:'Docker · Nginx · 系统设计' }
];
const INTERVIEW = { name:'面试题库', icon:'messages-square', tone:'rose', hint:'按知识主题练习与复习' };
const CARD_TONES = [...GROUPS,INTERVIEW].map(group => group.tone);
const NAVIGATION = [
  { name:'总览', icon:'layout-grid' },
  ...GROUPS,
  INTERVIEW,
  { name:'待复习', icon:'bookmark' }
];
const EXAMPLES = [
  [0,'Java/JVM','如何读懂一次 GC 日志','接口变慢了，怎么判断是不是 GC？','把 GC 停顿和接口延迟放在同一时间线上，再看停顿是否反复出现，以及回收前后的内存变化。','在本地复现一次 GC，标出暂停时间和内存变化。'],
  [0,'Java/并发','线程池的队列与拒绝策略','线程池满了，任务会发生什么？','先检查核心线程和队列，再看最大线程数和拒绝策略。无界队列可能把压力推迟成内存和延迟问题。','用小队列和阻塞任务观察拒绝行为。'],
  [0,'Python/异步','asyncio 的超时与取消','等待超时后，后台协程一定会停止吗？','区分调用方停止等待和任务取消。协程应在清理资源后传递取消信号；独立后台任务需要单独管理。','复现超时、取消和连接释放三个状态。'],
  [1,'Spring Boot/Web','Spring Boot 接口异常如何统一处理','全局异常处理应该返回哪些字段？','领域错误映射为稳定的状态码、业务错误码及简洁提示，用请求 ID 关联服务端日志。','比较参数非法、资源不存在和未知异常的响应。'],
  [1,'FastAPI/流式接口','FastAPI 如何组织 SSE 响应','SSE 断连时，服务端任务是否应该取消？','把连接生命周期和业务任务拆开考虑。若产品要求后台继续，就持久化增量并让新连接按游标补发。','验证首次连接、主动断开和重连补发。'],
  [2,'PostgreSQL/查询优化','如何定位一条慢 SQL','SQL 变慢了，你会怎么定位？','先区分连接等待和 SQL 执行，再用实际参数查看计划，关注扫描、连接、排序和行数估计。改动后重跑对比。','在同一数据集上保留改动前后的计划和耗时。'],
  [2,'Redis/缓存','缓存更新与数据库一致性','写库成功但删除缓存失败怎么办？','明确可容忍的陈旧窗口。为缓存失效加可重试机制，并考虑 TTL 与并发回填造成的旧值。','模拟删除失败和并发回填，记录旧值最长存活时间。'],
  [2,'Kafka/消费','Kafka 消费重试与幂等','消息重复投递时如何避免重复扣款？','用业务幂等键保护持久化结果，明确业务提交与偏移提交的先后；异常重投时检查已有处理记录。','重复投递同一事件，验证业务结果只生效一次。'],
  [3,'RAG/评测','如何区分召回错误与生成错误','知识库答错了，你先看哪里？','先看正确证据是否进入召回候选，再看重排或过滤是否丢弃它，最后验证生成有没有使用证据。','用公开文档构造一道错题，保留候选、引用和复测记录。'],
  [3,'Agent/工具调用','如何给 Agent 设置工具调用预算','怎样避免 Agent 无限调用工具？','在执行工具之前检查预算，耗尽时返回明确结果并决定是否结束。把调用和拦截都记录进 Trace。','将预算设为一次，验证第二次调用会被拦截。'],
  [4,'系统设计/SSE','SSE 断线后怎样续传','如何避免重连后丢消息或重复显示？','给事件分配稳定序号，客户端用最后确认的序号重连，服务端补发并继续推送，客户端按编号去重。','在流生成一半时断网，核对重连后的序号。'],
  [4,'Docker/故障排查','容器里连不上 PostgreSQL 怎么排查','Compose 启动后，后端找不到数据库怎么办？','按域名解析、容器网络、端口监听、认证逐层排查。容器间通常使用服务名和容器端口。','用测试 Compose 环境复现网络配置错误并记录修复。']
];

function isImage(file) {
  return file instanceof TFile && IMAGE_EXTENSIONS.has(file.extension.toLowerCase());
}

class CoverPicker extends FuzzySuggestModal {
  constructor(app, onChoose) {
    super(app);
    this.onChoose = onChoose;
    this.setPlaceholder('搜索仓库中的图片…');
  }

  getItems() { return this.app.vault.getFiles().filter(isImage); }
  getItemText(file) { return file.path; }
  onChooseItem(file) { this.onChoose(file); }
}

class AtlasPlugin extends Plugin {
  onload() {
    this.registerView(VIEW, leaf => new AtlasView(leaf, this));
    const open = () => {
      void this.openAtlas().catch(error => {
        console.error(error);
        new Notice('无法打开技术能力地图。');
      });
    };
    this.addRibbonIcon('layout-grid', '技术能力地图', open);
    this.addCommand({ id:'open-atlas', name:'打开地图', callback:open });
  }

  async openAtlas() {
    const workspace = this.app.workspace;
    let leaf = workspace.getLeavesOfType(VIEW)[0];
    if (!leaf) {
      leaf = workspace.getLeaf('tab');
      await leaf.setViewState({ type:VIEW, active:true });
    }
    await workspace.revealLeaf(leaf);
  }

  async createExamples() {
    const vault = this.app.vault;
    for (const [index, folder, title, question, conclusion, proof] of EXAMPLES) {
      const directory = [ROOT, GROUPS[index].name, folder].join('/');
      const parts = directory.split('/');
      for (let i = 1; i <= parts.length; i++) {
        const path = parts.slice(0, i).join('/');
        if (!vault.getAbstractFileByPath(path)) await vault.createFolder(path);
      }
      const path = directory + '/' + title + '.md';
      if (vault.getAbstractFileByPath(path)) continue;
      const frontmatter = [
        '---', '地图示例: true', '掌握程度: 待学习',
        '待复习: ' + String([2, 3].includes(index)),
        '面试题: ' + JSON.stringify(question), '---', ''
      ].join('\n');
      const body = [
        '', '## 我的结论', conclusion, '', '## 怎么验证', proof, '',
        '> [!question]- 展开答题要点',
        '> ' + conclusion, '', '> [!note] 示例笔记',
        '> 这是练习材料。掌握程度和验证记录由你自己填写。', ''
      ].join('\n');
      await vault.create(path, frontmatter + body);
    }
  }
}

class AtlasView extends ItemView {
  constructor(leaf, plugin) {
    super(leaf);
    this.plugin = plugin;
    this.page = '总览';
    this.folder = [];
    this.level = '全部';
    this.query = '';
    this.selected = null;
    this.revision = 0;
    this.creating = false;
    this.closed = false;
  }

  getViewType() { return VIEW; }
  getDisplayText() { return '技术能力地图'; }
  getIcon() { return 'layout-grid'; }

  async onOpen() {
    this.closed = false;
    this.contentEl.addClass('tka');
    this.shell = this.contentEl.createDiv({cls:'tka-shell'});
    this.rail = this.shell.createEl('nav',{cls:'tka-rail',attr:{'aria-label':'地图导航'}});
    const main = this.shell.createDiv({cls:'tka-main'});
    const toolbar = main.createDiv({cls:'tka-toolbar'});
    this.crumb = toolbar.createEl('nav',{cls:'tka-crumb',attr:{'aria-label':'当前位置'}});
    const searchBox = toolbar.createDiv({cls:'tka-search'});
    this.appendIcon(searchBox,'search');
    this.search = searchBox.createEl('input', { attr:{ type:'search', placeholder:'搜索笔记、目录或面试题', 'aria-label':'搜索知识地图' } });
    this.registerDomEvent(this.search, 'input', () => {
      this.query = this.search.value.trim();
      this.selected = null;
      this.render();
    });
    this.registerDomEvent(this.search, 'keydown', event => {
      if (event.key !== 'Escape' || !this.search.value) return;
      event.preventDefault();
      this.search.value = '';
      this.query = '';
      this.render();
    });
    this.screen = main.createDiv({cls:'tka-screen'});
    const viewWindow = this.contentEl.ownerDocument.defaultView;
    this.timerWindow = viewWindow;
    const update = () => {
      viewWindow.clearTimeout(this.timer);
      this.timer = viewWindow.setTimeout(() => { if (!this.closed) this.render(); }, 160);
    };
    const vault = this.app.vault;
    for (const event of ['create','delete','rename']) this.registerEvent(vault.on(event, update));
    this.registerEvent(this.app.metadataCache.on('changed', update));
    this.render();
  }

  async onClose() {
    this.closed = true;
    this.revision++;
    this.timerWindow?.clearTimeout(this.timer);
    this.releaseMarkdown();
  }

  releaseMarkdown() {
    if (!this.markdown) return;
    this.removeChild(this.markdown);
    this.markdown = null;
  }

  records() {
    return this.app.vault.getMarkdownFiles().filter(file => file.path.startsWith(ROOT + '/')).flatMap(file => {
      const path = file.path.slice(ROOT.length + 1).split('/');
      const [group, ...remainder] = path;
      if (!GROUPS.some(item => item.name === group) || !remainder.length || remainder.at(-1) === MAP_FILE) return [];
      const folder = remainder.slice(0, -1);
      const meta = this.app.metadataCache.getFileCache(file)?.frontmatter || {};
      const level = LEVELS.includes(meta.掌握程度) ? meta.掌握程度 : '待学习';
      return [{
        file, group, folder, level,
        review:meta.待复习 === true,
        question:typeof meta.面试题 === 'string' ? meta.面试题 : '',
        cover:typeof meta.封面 === 'string' ? meta.封面.trim() : ''
      }];
    }).sort((a,b) => a.file.basename.localeCompare(b.file.basename, 'zh-CN'));
  }

  button(parent, text, handler, cls = 'tka-button') {
    const button = parent.createEl('button', { text, cls, attr:{type:'button'} });
    button.addEventListener('click', handler);
    return button;
  }

  appendIcon(parent, name, cls = 'tka-icon') {
    const icon = parent.createSpan({cls,attr:{'aria-hidden':'true'}});
    setIcon(icon,name);
    return icon;
  }

  mapMetadata(path) {
    const file = this.app.vault.getAbstractFileByPath(`${path}/${MAP_FILE}`);
    const properties = file instanceof TFile ? this.app.metadataCache.getFileCache(file)?.frontmatter : null;
    return {
      hint: typeof properties?.简介 === 'string' ? properties.简介.trim() : '',
      cover: typeof properties?.封面 === 'string' ? properties.封面.trim() : '',
      layout: LAYOUTS.includes(properties?.显示方式) ? properties.显示方式 : null
    };
  }

  resolveCover(reference, sourcePath) {
    if (!reference) return null;
    const link = reference.match(/^!?\[\[([^|\]]+)(?:\|[^\]]*)?\]\]$/)?.[1] ?? reference;
    const {vault, metadataCache} = this.app;
    const file = vault.getAbstractFileByPath(link) ?? metadataCache.getFirstLinkpathDest(link,sourcePath);
    return isImage(file) ? vault.getResourcePath(file) : null;
  }

  async updateMapProperties(path, update) {
    const {vault, fileManager} = this.app;
    if (!(vault.getAbstractFileByPath(path) instanceof TFolder)) throw Error('目录已移动或删除');
    const configPath = `${path}/${MAP_FILE}`;
    let file = vault.getAbstractFileByPath(configPath);
    if (!file) {
      try {
        file = await vault.create(configPath,'');
      } catch (error) {
        file = vault.getAbstractFileByPath(configPath);
        if (!file) throw error;
      }
    }
    if (!(file instanceof TFile)) throw Error('无法写入地图配置');
    await fileManager.processFrontMatter(file,update);
  }

  async saveCover(path, image) {
    try {
      await this.updateMapProperties(path, properties => {
        if (image) properties.封面 = `[[${image.path}]]`;
        else delete properties.封面;
      });
      new Notice(image ? '地图封面已更新' : '地图封面已移除');
    } catch (error) {
      console.error(error);
      new Notice('未能保存地图封面，请检查目录是否仍存在。');
    }
  }

  layoutToggle(actions, path, current) {
    const toggle = actions.createDiv({cls:'tka-layout-toggle',attr:{role:'group','aria-label':'目录显示方式'}});
    const buttons = [];
    for (const layout of LAYOUTS) {
      const button = this.button(toggle,layout,async () => {
        if (layout === current) return;
        for (const control of buttons) control.disabled = true;
        try {
          await this.updateMapProperties(path,properties => { properties.显示方式 = layout; });
        } catch (error) {
          console.error(error);
          new Notice('未能保存目录显示方式，请检查目录和地图配置。');
        } finally {
          for (const control of buttons) control.disabled = false;
        }
      },'tka-layout-option');
      button.setAttribute('aria-pressed',String(layout === current));
      buttons.push(button);
    }
  }

  go(page, folder = []) {
    this.page = page;
    this.folder = folder;
    this.level = '全部';
    this.selected = null;
    this.search.value = '';
    this.query = '';
    this.render();
    this.contentEl.scrollTop = 0;
  }

  select(record) {
    this.selected = record.file;
    this.render();
    this.contentEl.scrollTop = 0;
    this.screen.querySelector('.tka-back')?.focus({preventScroll:true});
  }

  render() {
    const revision = ++this.revision;
    this.releaseMarkdown();
    this.rail.empty(); this.crumb.empty(); this.screen.empty();
    const notes = this.records();
    const brand = this.rail.createDiv({cls:'tka-brand'});
    this.appendIcon(brand,'compass');
    brand.createSpan({text:'技术能力地图'});
    for (const {name,icon} of NAVIGATION) {
      const button = this.button(this.rail, '', () => this.go(name), 'tka-nav');
      this.appendIcon(button,icon);
      button.createSpan({text:name});
      if (!this.query && name === this.page) button.setAttribute('aria-current', 'page');
    }
    this.button(this.crumb, '技术能力地图', () => this.go('总览'), 'tka-text');
    if (this.query) this.crumb.createSpan({ text:' / 搜索结果' });
    else if (this.page !== '总览') {
      this.crumb.createSpan({text:' / '});
      this.button(this.crumb, this.page, () => this.go(this.page), 'tka-text');
      this.folder.forEach((part,index) => {
        this.crumb.createSpan({text:' / '});
        this.button(this.crumb, part, () => this.go(this.page,this.folder.slice(0,index+1)), 'tka-text');
      });
    }

    if (this.selected) {
      const note = notes.find(n => n.file === this.selected);
      if (note) { void this.detail(note, revision); return; }
      this.selected = null;
    }
    if (this.query) {
      const terms = this.query.toLowerCase().split(/\s+/);
      const matches = notes.filter(n => terms.every(term => [n.file.basename,n.group,...n.folder,n.question,n.level].join(' ').toLowerCase().includes(term)));
      this.screen.createEl('h1',{text:'搜索结果'});
      this.screen.createEl('p',{text:`“${this.query}” · ${matches.length} 项`,cls:'tka-page-meta'});
      this.table(this.screen,matches,false,'未找到匹配的笔记，试试其他关键词。');
      return;
    }

    const group = GROUPS.find(item => item.name === this.page);
    const path = group ? [ROOT,this.page,...this.folder].join('/') : null;
    const directory = path ? this.app.vault.getAbstractFileByPath(path) : null;
    const header = this.screen.createDiv({cls:'tka-page-heading'});
    header.createEl('h1',{text:this.folder.at(-1) || (this.page === '总览' ? '技术能力地图' : this.page)});
    let actions;
    let settings;
    if (directory instanceof TFolder) {
      settings = this.mapMetadata(path);
      actions = header.createDiv({cls:'tka-map-actions'});
      this.button(actions,settings.cover ? '更换封面' : '设置封面',()=>{
        new CoverPicker(this.app, image => void this.saveCover(path,image)).open();
      });
      if (settings.cover) this.button(actions,'移除封面',()=>void this.saveCover(path,null),'tka-text');
      if (settings.hint) this.screen.createEl('p',{text:settings.hint,cls:'tka-page-meta'});
    }
    if (!notes.length) {
      const empty = this.screen.createDiv({cls:'tka-empty'});
      empty.createEl('p',{text:'生成 12 篇示例，试一试目录导航、面试题库和复习。'});
      const button = this.button(empty, '生成试用笔记', async () => {
        if (this.creating) return;
        this.creating = true;
        button.disabled = true;
        try { await this.plugin.createExamples(); new Notice('试用笔记已生成'); }
        catch (error) { console.error(error); new Notice('生成中断。可以再次点击，已存在的笔记会保留。'); }
        finally { this.creating = false; if (!this.closed) this.render(); }
      });
      button.disabled = this.creating;
    }
    if (this.page === '总览') {
      this.overview(notes);
      return;
    }
    if (group) {
      const rows = notes.filter(note => note.group === group.name && this.folder.every((part,i) => note.folder[i] === part));
      this.folderMap(group,directory,rows,actions,settings?.layout);
      return;
    }
    this.collection(notes);
  }

  overview(notes) {
    const summary = this.screen.createDiv({cls:'tka-summary'});
    summary.createEl('strong',{text:String(notes.length)});
    summary.createSpan({text:'篇笔记'});
    const review = notes.filter(note => note.review);
    const sections = this.screen.createDiv({cls:'tka-heading tka-section'});
    sections.createEl('h2',{text:'知识板块'});
    const grid = this.screen.createDiv({cls:'tka-grid'});
    for (const group of [...GROUPS,INTERVIEW]) {
      const path = group === INTERVIEW ? null : `${ROOT}/${group.name}`;
      const items = path ? notes.filter(note => note.group === group.name) : [];
      this.mapCard(grid,group,items,()=>this.go(group.name),path);
    }
    const heading = this.screen.createDiv({cls:'tka-heading tka-section'});
    heading.createEl('h2',{text:'待复习'});
    this.button(heading,'查看全部 →',()=>this.go('待复习'),'tka-text');
    this.table(this.screen,review.slice(0,5),false,'当前没有待复习的笔记。');
  }

  mapCard(grid, entry, notes, open, path) {
    const settings = path ? this.mapMetadata(path) : {};
    this.card(grid,{...entry,hint:settings.hint || entry.hint,count:path ? `${notes.length} 篇笔记` : '',
      image:path ? this.resolveCover(settings.cover,`${path}/${MAP_FILE}`) : null},open);
  }

  card(grid, entry, open) {
    const card = this.button(grid,'',open,'tka-card');
    card.setAttribute('data-tone',entry.tone);
    const cover = card.createSpan({cls:'tka-cover'});
    this.appendIcon(cover,entry.icon,'tka-cover-icon');
    if (entry.image) {
      const img = cover.createEl('img',{cls:'tka-cover-image',attr:{alt:'',loading:'lazy',decoding:'async'}});
      img.addEventListener('error',()=>img.remove());
      img.src = entry.image;
    }
    const body = card.createSpan({cls:'tka-card-body'});
    body.createEl('strong',{text:entry.name});
    if (entry.hint) body.createSpan({text:entry.hint,cls:'tka-muted'});
    const footer = body.createSpan({cls:'tka-count'});
    if (entry.count) footer.createSpan({text:entry.count});
    this.appendIcon(footer,'arrow-right');
    return card;
  }

  folderMap(group, directory, notes, actions, preferredLayout) {
    const folders = (directory?.children || []).filter(child => child instanceof TFolder)
      .sort((a,b) => a.name.localeCompare(b.name,'zh-CN',{numeric:true}));
    const layout = preferredLayout ?? (folders.length ? '卡片' : '列表');
    if (actions) this.layoutToggle(actions,directory.path,layout);
    const cards = layout === '卡片';
    if (folders.length) {
      const heading = this.screen.createDiv({cls:'tka-heading tka-section'});
      heading.createEl('h2',{text:cards ? '子地图' : '子目录'});
      const container = this.screen.createDiv({cls:cards ? 'tka-grid tka-submap' : 'tka-table'});
      const toneOffset = CARD_TONES.indexOf(group.tone);
      folders.forEach((folder,index) => {
        const entry = {name:folder.name, icon:'folder', tone:CARD_TONES[(toneOffset+index)%CARD_TONES.length]};
        const items = notes.filter(note => note.folder[this.folder.length] === folder.name);
        const open = () => this.go(group.name,[...this.folder,folder.name]);
        if (cards) this.mapCard(container,entry,items,open,folder.path);
        else this.folderRow(container,folder,items,open);
      });
    }
    const direct = notes.filter(note => note.folder.length === this.folder.length);
    if (direct.length || !folders.length) this.noteSection(direct,{cardTone:cards ? group.tone : null});
  }

  folderRow(container, folder, notes, open) {
    const row = this.button(container,'',open,'tka-row tka-folder-row');
    const title = row.createSpan({cls:'tka-folder-label'});
    this.appendIcon(title,'folder');
    title.createSpan({text:folder.name});
    row.createSpan({text:`${notes.length} 篇笔记`,cls:'tka-folder-total'});
    this.appendIcon(row,'arrow-right');
  }

  collection(notes) {
    const interview = this.page === '面试题库';
    this.noteSection(notes.filter(note => interview ? note.question : note.review),{interview});
  }

  noteSection(rows, {interview = false, cardTone = null} = {}) {
    const heading = this.screen.createDiv({cls:'tka-heading'});
    heading.createEl('h2',{text:interview ? '题目' : '笔记'});
    const picker = heading.createEl('select',{attr:{'aria-label':'按掌握程度筛选'}});
    for (const value of ['全部', ...LEVELS]) picker.createEl('option',{attr:{value},text:value === '全部' ? '全部掌握程度' : value});
    picker.value = this.level;
    picker.addEventListener('change', () => { this.level = picker.value; this.render(); });
    const visible = rows.filter(note => this.level === '全部' || note.level === this.level);
    if (!cardTone || !visible.length) {
      this.table(this.screen,visible,interview);
      return;
    }
    const grid = this.screen.createDiv({cls:'tka-grid'});
    for (const note of visible) {
      const card = this.card(grid,{
        name:note.file.basename, icon:'file-text', tone:cardTone,
        image:this.resolveCover(note.cover,note.file.path),
        count:note.review ? `${note.level} · 待复习` : note.level
      },()=>this.select(note));
      card.setAttribute('data-note-path',note.file.path);
    }
  }

  table(parent, rows, interview = false, empty = '没有符合条件的笔记。') {
    const table = parent.createDiv({cls:'tka-table'});
    if (!rows.length) { table.createDiv({text:empty,cls:'tka-empty'}); return; }
    const header = table.createDiv({cls:'tka-row tka-row-header'});
    for (const key of [interview ? '面试题' : '笔记','目录','掌握程度']) header.createSpan({text:key});
    for (const note of rows) {
      const row = this.button(table,'',()=>this.select(note),'tka-row');
      row.setAttribute('data-note-path',note.file.path);
      row.createSpan({text:interview ? note.question : note.file.basename});
      row.createSpan({text:[note.group,...note.folder].join(' / '),cls:'tka-muted'});
      row.createSpan({text:note.level,cls:'tka-badge',attr:{'data-level':String(LEVELS.indexOf(note.level))}});
    }
  }

  async detail(note, revision) {
    this.button(this.screen,this.query ? '← 返回搜索结果' : `← 返回${this.folder.length || GROUPS.some(group=>group.name === this.page) ? '目录' : '列表'}`,()=>{
      this.selected = null;
      this.render();
      const opener = Array.from(this.screen.querySelectorAll('[data-note-path]'))
        .find(button => button.getAttribute('data-note-path') === note.file.path);
      opener?.focus();
    },'tka-text tka-back');
    this.screen.createEl('h1',{text:note.file.basename});
    this.screen.createDiv({text:[note.group,...note.folder].join(' / '),cls:'tka-muted'});
    const controls = this.screen.createDiv({cls:'tka-heading tka-controls'});
    const level = controls.createEl('select',{attr:{'aria-label':'掌握程度'}});
    for (const value of LEVELS) level.createEl('option',{attr:{value},text:value});
    level.value = note.level;
    const label = controls.createEl('label',{cls:'tka-check'});
    const review = label.createEl('input',{attr:{type:'checkbox'}});
    review.checked = note.review;
    label.createSpan({text:'待复习'});
    this.button(controls,'编辑原笔记',async () => {
      const file = this.app.vault.getAbstractFileByPath(note.file.path);
      if (file instanceof TFile) await this.app.workspace.getLeaf('tab').openFile(file);
    });
    const update = async (key, value, control, previous) => {
      control.disabled = true;
      try {
        const file = this.app.vault.getAbstractFileByPath(note.file.path);
        if (!(file instanceof TFile)) throw Error('笔记已移动或删除');
        await this.app.fileManager.processFrontMatter(file, data => { data[key] = value; });
      } catch(error) {
        console.error(error);
        if (key === '待复习') control.checked = previous;
        else control.value = previous;
        new Notice('未能保存属性，请检查原笔记是否仍存在。');
      } finally { control.disabled = false; }
    };
    this.registerControl(level, 'change', () => update('掌握程度', level.value, level, note.level));
    this.registerControl(review, 'change', () => update('待复习', review.checked, review, note.review));
    if (note.question) {
      const question = this.screen.createDiv({cls:'tka-question'});
      question.createEl('h2',{text:'面试题'});
      question.createEl('p',{text:note.question});
    }
    const body = this.screen.createDiv({cls:'tka-note markdown-rendered'});
    try {
      const source = await this.app.vault.cachedRead(note.file);
      if (revision !== this.revision || this.closed) return;
      const markdown = new Component();
      this.markdown = markdown;
      this.addChild(markdown);
      await MarkdownRenderer.render(this.app,source.replace(/^\uFEFF?---\r?\n[\s\S]*?\r?\n---(?:\r?\n|$)/,''),body,note.file.path,markdown);
    } catch (error) {
      if (revision === this.revision && !this.closed) body.setText('读取笔记失败，请尝试打开原笔记。');
      console.error(error);
    }
  }

  registerControl(control, event, handler) { control.addEventListener(event,handler); }
}

module.exports = AtlasPlugin;
