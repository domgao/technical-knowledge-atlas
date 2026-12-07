const { Plugin, ItemView, MarkdownRenderer, Component, FuzzySuggestModal, Menu, Modal, PluginSettingTab, Setting, TFile, TFolder, Notice, normalizePath, setIcon } = require('obsidian');

const VIEW = 'technical-knowledge-atlas';
const DEFAULT_ROOT = '技术能力地图';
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
const RESERVED_PAGES = new Set(['总览',INTERVIEW.name,'待复习']);
const CARD_TONES = [...GROUPS,INTERVIEW].map(group => group.tone);

function inSavedOrder(items, order, identify) {
  if (!Array.isArray(order)) return items;
  const remaining = new Map(items.map(item => [identify(item),item]));
  const sorted = [];
  for (const key of order) {
    if (!remaining.has(key)) continue;
    sorted.push(remaining.get(key));
    remaining.delete(key);
  }
  return [...sorted,...remaining.values()];
}

async function ensureFolder(vault, path) {
  if (!vault.getAbstractFileByPath(path)) {
    try { await vault.createFolder(path); }
    catch (error) {
      if (!(vault.getAbstractFileByPath(path) instanceof TFolder)) throw error;
    }
  }
  if (!(vault.getAbstractFileByPath(path) instanceof TFolder)) throw Error('路径已被文件占用');
}

/** @returns {file is TFile} */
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

class RootFolderPicker extends FuzzySuggestModal {
  constructor(app, onChoose) {
    super(app);
    this.onChoose = onChoose;
    this.setPlaceholder('搜索仓库中的文件夹…');
  }

  getItems() {
    return this.app.vault.getAllLoadedFiles().filter(file => file instanceof TFolder && !file.isRoot());
  }
  getItemText(folder) { return folder.path; }
  onChooseItem(folder) { this.onChoose(folder.path); }
}

class AtlasSettings extends PluginSettingTab {
  constructor(app, plugin) {
    super(app,plugin);
    this.plugin = plugin;
  }

  display() {
    this.containerEl.empty();
    const save = async path => {
      try {
        await this.plugin.setRootPath(path);
        this.display();
      } catch (error) {
        console.error(error);
        new Notice('无法保存地图根目录。');
      }
    };
    new Setting(this.containerEl)
      .setName('地图根目录')
      .setDesc(this.plugin.rootPath)
      .addButton(button => button.setButtonText('选择文件夹').onClick(() => {
        new RootFolderPicker(this.app,path => void save(path)).open();
      }))
      .addButton(button => button.setButtonText('恢复默认').onClick(() => save(DEFAULT_ROOT)));
  }
}

class AtlasPlugin extends Plugin {
  async onload() {
    const data = await this.loadData();
    this.rootPath = typeof data?.rootPath === 'string' && data.rootPath ? data.rootPath : DEFAULT_ROOT;
    this.addSettingTab(new AtlasSettings(this.app,this));
    this.registerView(VIEW, leaf => new AtlasView(leaf, this));
    const open = (path) => {
      void this.openAtlas(path).catch(error => {
        console.error(error);
        new Notice('无法打开技术能力地图。');
      });
    };
    this.addRibbonIcon('layout-grid', '技术能力地图', () => open());
    this.addCommand({ id:'open-atlas', name:'打开地图', callback:() => open() });
    this.registerEvent(this.app.workspace.on('file-menu',(menu,file) => {
      if (!(file instanceof TFolder) || !this.folderRoute(file.path)) return;
      menu.addItem(item => item.setTitle('在地图中打开').setIcon('layout-grid').onClick(() => open(file.path)));
    }));
  }

  folderRoute(path) {
    if (path === this.rootPath) return ['总览',[]];
    if (!path?.startsWith(this.rootPath + '/')) return null;
    const [page,...folders] = path.slice(this.rootPath.length + 1).split('/');
    return RESERVED_PAGES.has(page) ? null : [page,folders];
  }

  groups() {
    const root = this.app.vault.getAbstractFileByPath(this.rootPath);
    const known = new Set([...GROUPS.map(group => group.name),...RESERVED_PAGES]);
    const folders = root instanceof TFolder ? root.children : [];
    const custom = folders.filter(folder => folder instanceof TFolder && !known.has(folder.name))
      .sort((a,b) => a.name.localeCompare(b.name,'zh-CN',{numeric:true}))
      .map((folder,index) => ({name:folder.name,icon:'folder',tone:CARD_TONES[index % CARD_TONES.length]}));
    return [...GROUPS,...custom];
  }

  async setRootPath(path) {
    if (path === this.rootPath) return;
    if (path !== DEFAULT_ROOT && !(this.app.vault.getAbstractFileByPath(path) instanceof TFolder)) {
      throw Error('文件夹已移动或删除');
    }
    await this.saveData({rootPath:path});
    this.rootPath = path;
    for (const {view} of this.app.workspace.getLeavesOfType(VIEW)) {
      if (view instanceof AtlasView && view.search && !view.closed) view.go('总览');
    }
  }

  async openAtlas(path) {
    const workspace = this.app.workspace;
    let leaf = workspace.getLeavesOfType(VIEW)[0];
    if (!leaf) {
      leaf = workspace.getLeaf('tab');
      await leaf.setViewState({ type:VIEW, active:true });
    }
    await workspace.revealLeaf(leaf);
    const route = this.folderRoute(path);
    if (route && leaf.view instanceof AtlasView) leaf.view.go(...route);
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
    this.selection = null;
    this.revision = 0;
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
      this.clearSelection('搜索条件已变更，已清除所选项目。');
      this.selection = null;
      this.query = this.search.value.trim();
      this.selected = null;
      this.render();
    });
    this.registerDomEvent(this.search, 'keydown', event => {
      if (event.key !== 'Escape' || !this.search.value) return;
      event.preventDefault();
      this.search.value = '';
      this.clearSelection('搜索条件已变更，已清除所选项目。');
      this.selection = null;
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
    this.registerEvent(vault.on('create', update));
    this.registerEvent(vault.on('delete', update));
    this.registerEvent(vault.on('rename', update));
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

  records(groups = this.plugin.groups()) {
    const rootPath = this.plugin.rootPath;
    const groupNames = new Set(groups.map(group => group.name));
    return this.app.vault.getMarkdownFiles().filter(file => file.path.startsWith(rootPath + '/')).flatMap(file => {
      const path = file.path.slice(rootPath.length + 1).split('/');
      if (path.at(-1) === MAP_FILE) return [];
      const group = path.length > 1 ? path[0] : null;
      if (group && !groupNames.has(group)) return [];
      const folder = path.slice(1,-1);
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

  clearSelection(message) {
    if (!this.selection?.size) return;
    this.selection.clear();
    new Notice(message);
  }

  selectionToolbar(parent) {
    const toolbar = parent.createDiv({cls:'tka-selection-toolbar'});
    toolbar.hidden = true;
    const toggle = this.button(toolbar,this.selection ? '退出选择' : '选择',() => {
      this.selection = this.selection ? null : new Map();
      this.render();
      this.selectionControls.toggle.focus();
    });
    toggle.setAttribute('aria-pressed',String(Boolean(this.selection)));
    this.selectionControls = {toolbar,toggle,checkboxes:new Map(),status:null,remove:null};
    if (!this.selection) return;

    const status = toolbar.createSpan({cls:'tka-muted',attr:{role:'status'}});
    const remove = this.button(toolbar,'删除所选…',()=>this.confirmDelete([...this.selection.values()]));
    toolbar.append(toggle);
    Object.assign(this.selectionControls,{status,remove});
    this.updateSelectionControls();
  }

  updateSelectionControls() {
    const {status,remove} = this.selectionControls;
    status.setText(`已选 ${this.selection.size} 项`);
    remove.disabled = this.selection.size === 0;
  }

  addItemActions(button, file) {
    if (!(file instanceof TFile || file instanceof TFolder)) return;
    const {toolbar,checkboxes} = this.selectionControls;
    toolbar.hidden = false;
    const wrapper = button.parentElement.createDiv({
      cls:button.classList.contains('tka-card') ? 'tka-card-item' : 'tka-row-item'
    });
    button.before(wrapper);
    wrapper.append(button);
    if (this.selection) {
      const path = file.path;
      const label = wrapper.createEl('label',{cls:'tka-item-checkbox'});
      const checkbox = label.createEl('input',{attr:{type:'checkbox','aria-label':`选择 ${path}`}});
      checkbox.checked = this.selection.has(path);
      const duplicates = checkboxes.get(path) ?? [];
      duplicates.push(checkbox);
      checkboxes.set(path,duplicates);
      const setSelected = checked => {
        if (checked) this.selection.set(path,file);
        else this.selection.delete(path);
        for (const input of duplicates) input.checked = checked;
        this.updateSelectionControls();
      };
      checkbox.addEventListener('change',()=>setSelected(checkbox.checked));
      button.addEventListener('click',event=>{
        event.stopImmediatePropagation();
        setSelected(!checkbox.checked);
      },{capture:true});
      return;
    }

    const deleteMenu = () => new Menu()
      .addItem(item => item.setTitle('删除…').setIcon('trash-2').onClick(() => this.confirmDelete([file])));
    this.moreActions(wrapper,`${file.name}的更多操作`,deleteMenu);
    button.addEventListener('contextmenu', event => {
      event.preventDefault();
      deleteMenu().showAtMouseEvent(event);
    });
  }

  moreActions(parent, label, createMenu) {
    const more = this.button(parent,'',() => {
      const bounds = more.getBoundingClientRect();
      createMenu().showAtPosition({x:bounds.left,y:bounds.bottom},more.ownerDocument);
    },'tka-item-more');
    more.setAttribute('aria-label',label);
    more.setAttribute('aria-haspopup','menu');
    this.appendIcon(more,'ellipsis');
  }

  confirmDelete(files) {
    const folderPaths = new Set(files.filter(file => file instanceof TFolder).map(file=>file.path));
    const targets = files.filter(file => {
      for (let parent = file.parent; parent; parent = parent.parent) {
        if (folderPaths.has(parent.path)) return false;
      }
      return true;
    }).map(file=>({file,path:file.path}));
    if (!targets.length) return;
    const {vault,fileManager} = this.app;
    const modal = new Modal(this.app);
    modal.setTitle(targets.length === 1
      ? `删除「${targets[0].file.name}」？`
      : `删除这 ${targets.length} 项？`);
    const list = modal.contentEl.createEl('ul',{cls:'tka-delete-targets'});
    for (const {path} of targets) list.createEl('li',{text:path,cls:'tka-create-path'});
    modal.contentEl.createEl('p',{text:'删除方式遵循 Obsidian 的「已删除的文件」设置。'});
    if (folderPaths.size) modal.contentEl.createEl('p',{
      text:'删除文件夹会同时删除里面的所有文件和子文件夹。'
    });
    const errorText = modal.contentEl.createEl('p',{cls:'tka-create-error',attr:{role:'alert'}});
    const actions = modal.contentEl.createDiv({cls:'tka-create-actions'});
    const cancel = this.button(actions,'取消',()=>modal.close());
    const remove = this.button(actions,'确认删除',async () => {
      if (remove.disabled) return;
      remove.disabled = true;
      cancel.disabled = true;
      const currentPath = [this.plugin.rootPath,this.page,...this.folder].join('/');
      let parentRoute;
      let removed = 0;
      const failed = [];
      for (const {file,path} of targets) {
        if (vault.getAbstractFileByPath(path) !== file) {
          failed.push(path);
          continue;
        }
        const parent = file instanceof TFolder && (currentPath === path || currentPath.startsWith(path + '/'))
          ? this.plugin.folderRoute(file.parent?.path) : null;
        try {
          if (!await fileManager.trashFile(file)) {
            failed.push(path);
            continue;
          }
          parentRoute = parent ?? parentRoute;
          removed++;
        } catch (error) {
          console.error(error);
          failed.push(path);
        }
      }
      if (!removed) {
        errorText.setText('未能删除。请检查项目是否已移动、删除，或是否有写入权限。');
        remove.disabled = false;
        cancel.disabled = false;
        return;
      }
      modal.close();
      new Notice(failed.length
        ? `已删除 ${removed} 项，${failed.length} 项未删除：${failed.join('、')}`
        : `已删除 ${removed} 项`);
      this.selection = null;
      if (!this.closed) {
        if (parentRoute && [this.plugin.rootPath,this.page,...this.folder].join('/') === currentPath) this.go(...parentRoute);
        else this.render();
      }
    },'mod-warning');
    modal.open();
    cancel.focus();
  }

  createMapItem(path, note) {
    const rootPath = this.plugin.rootPath;
    const modal = new Modal(this.app);
    modal.modalEl.addClass('tka-create-modal');
    modal.setTitle(note ? '新建笔记' : '新建文件夹');
    const form = modal.contentEl.createEl('form',{cls:'tka-create-form'});
    const label = form.createEl('label',{cls:'tka-create-field'});
    label.createSpan({text:note ? '笔记名称' : '文件夹名称'});
    const input = label.createEl('input',{attr:{
      type:'text',required:'',placeholder:note ? '例如：线程池' : path === rootPath ? '例如：系统设计' : '例如：JVM'
    }});
    const location = form.createDiv({cls:'tka-create-location'});
    this.appendIcon(location,'folder','tka-create-location-icon');
    const locationText = location.createDiv();
    locationText.createSpan({text:'保存位置',cls:'tka-create-location-label'});
    locationText.createDiv({text:path,cls:'tka-create-path'});
    const errorText = form.createEl('p',{cls:'tka-create-error',attr:{role:'alert'}});
    input.addEventListener('input',()=>errorText.setText(''));
    const actions = form.createDiv({cls:'tka-create-actions'});
    this.button(actions,'取消',()=>modal.close(),'tka-create-cancel');
    const submit = actions.createEl('button',{text:'创建',cls:'mod-cta',attr:{type:'submit'}});
    form.addEventListener('submit',async event => {
      event.preventDefault();
      if (submit.disabled) return;
      const name = (note ? input.value.trim().replace(/\.md$/i,'') : input.value).trim().normalize('NFC');
      if (!name || name.startsWith('.') || name.endsWith('.') || /[\\/:*?"<>|\x00-\x1f\x7f]/.test(name) ||
          (note && `${name}.md`.toLowerCase() === MAP_FILE.toLowerCase())) {
        errorText.setText('请输入有效名称，不能包含路径分隔符或使用地图配置文件名。');
        return;
      }
      if (!note && path === rootPath && RESERVED_PAGES.has(name)) {
        errorText.setText('这个名称已用于地图导航，请换一个名称。');
        return;
      }
      const vault = this.app.vault;
      const target = normalizePath(`${path}/${name}${note ? '.md' : ''}`);
      submit.disabled = true;
      errorText.setText('');
      let file;
      try {
        if (vault.getAbstractFileByPath(target)) {
          errorText.setText('当前目录中已存在同名文件或文件夹。');
          return;
        }
        if (path === rootPath) await ensureFolder(vault,rootPath);
        else if (path.slice(0,path.lastIndexOf('/')) === rootPath) {
          await ensureFolder(vault,rootPath);
          await ensureFolder(vault,path);
        }
        if (!(vault.getAbstractFileByPath(path) instanceof TFolder)) throw Error('目标目录已移动或删除');
        if (note) file = await vault.create(target,'');
        else await vault.createFolder(target);
      } catch (error) {
        console.error(error);
        errorText.setText(vault.getAbstractFileByPath(target) ? '当前目录中已存在同名文件或文件夹。' : '创建失败，请检查目标目录是否可写。');
        return;
      } finally {
        submit.disabled = false;
      }
      modal.close();
      if (!this.closed) this.render();
      if (file) {
        try { await this.app.workspace.getLeaf('tab').openFile(file,{state:{mode:'source'}}); }
        catch (error) {
          console.error(error);
          new Notice('笔记已创建，可从地图中打开。');
        }
      }
    });
    modal.onClose = () => modal.contentEl.empty();
    modal.open();
    input.focus();
  }

  mapMetadata(path) {
    const file = this.app.vault.getAbstractFileByPath(`${path}/${MAP_FILE}`);
    const properties = file instanceof TFile ? this.app.metadataCache.getFileCache(file)?.frontmatter : null;
    return {
      hint: typeof properties?.简介 === 'string' ? properties.简介.trim() : '',
      cover: typeof properties?.封面 === 'string' ? properties.封面.trim() : '',
      layout: LAYOUTS.includes(properties?.显示方式) ? properties.显示方式 : null,
      groupOrder: properties?.板块排序,
      folderOrder: properties?.子目录排序,
      noteOrder: properties?.笔记排序
    };
  }

  editOrder(path, sections) {
    const modal = new Modal(this.app);
    modal.setTitle('调整显示顺序');
    modal.contentEl.addClass('tka-sort-modal');
    modal.contentEl.createEl('p',{text:'拖动条目，或用上移、下移按钮调整。'});
    for (const {label, names} of sections) {
      modal.contentEl.createEl('h3',{text:label});
      const list = modal.contentEl.createDiv({cls:'tka-sort-list'});
      let dragged;
      const draw = () => {
        list.empty();
        names.forEach((name,index) => {
          const row = list.createDiv({cls:'tka-sort-row',attr:{draggable:'true'}});
          this.appendIcon(row,'grip-vertical');
          row.createSpan({text:name,cls:'tka-sort-name'});
          const move = (source, target) => {
            if (source === target) return;
            names.splice(target,0,names.splice(source,1)[0]);
            draw();
          };
          row.addEventListener('dragstart',event => {
            dragged = index;
            event.dataTransfer.effectAllowed = 'move';
            event.dataTransfer.setData('text/plain',name);
          });
          row.addEventListener('dragend',()=>{ dragged = undefined; });
          row.addEventListener('dragover',event => {
            if (dragged === undefined) return;
            event.preventDefault();
            event.dataTransfer.dropEffect = 'move';
          });
          row.addEventListener('drop',event => {
            if (dragged === undefined) return;
            event.preventDefault();
            const bounds = row.getBoundingClientRect();
            const insertion = index + Number(event.clientY > bounds.top + bounds.height / 2);
            const source = dragged;
            dragged = undefined;
            move(source,insertion - Number(source < insertion));
          });
          this.button(row,'上移',()=>{ move(index,index-1); list.children[index-1]?.findAll('button')[1]?.focus(); }).disabled = index === 0;
          this.button(row,'下移',()=>{ move(index,index+1); list.children[index+1]?.findAll('button')[0]?.focus(); }).disabled = index === names.length - 1;
        });
      };
      draw();
    }
    const footer = modal.contentEl.createDiv({cls:'tka-sort-footer'});
    this.button(footer,'取消',()=>modal.close());
    const save = this.button(footer,'保存顺序',async () => {
      save.disabled = true;
      try {
        await this.updateMapProperties(path,properties => {
          for (const {key,names} of sections) properties[key] = names;
        });
        modal.close();
      } catch (error) {
        console.error(error);
        new Notice('未能保存显示顺序，请检查目录和地图配置。');
        save.disabled = false;
      }
    },'mod-cta');
    modal.onClose = () => modal.contentEl.empty();
    modal.open();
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
    this.selection = null;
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
    this.screen.findAll('button.tka-back')[0]?.focus({preventScroll:true});
  }

  render() {
    const rootPath = this.plugin.rootPath;
    const revision = ++this.revision;
    this.releaseMarkdown();
    this.rail.empty(); this.crumb.empty(); this.screen.empty();
    const groups = this.plugin.groups();
    if (!RESERVED_PAGES.has(this.page) && !groups.some(group => group.name === this.page)) {
      this.go('总览');
      return;
    }
    const notes = this.records(groups);
    const brand = this.rail.createDiv({cls:'tka-brand'});
    this.appendIcon(brand,'compass');
    brand.createSpan({text:'技术能力地图'});
    const {groupOrder} = this.mapMetadata(rootPath);
    const boardOrder = inSavedOrder([...groups,INTERVIEW],groupOrder,group=>group.name);
    for (const {name,icon} of [{name:'总览',icon:'layout-grid'},...boardOrder,{name:'待复习',icon:'bookmark'}]) {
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
    if (this.selection) {
      for (const [path,file] of this.selection) {
        if (this.app.vault.getAbstractFileByPath(path) !== file) this.selection.delete(path);
      }
    }
    if (this.query) {
      this.searchResults(notes);
      return;
    }

    const group = groups.find(item => item.name === this.page);
    const path = group ? [rootPath,this.page,...this.folder].join('/') : null;
    const directory = path ? this.app.vault.getAbstractFileByPath(path) : null;
    const header = this.screen.createDiv({cls:'tka-page-heading'});
    header.createEl('h1',{text:this.folder.at(-1) || (this.page === '总览' ? '技术能力地图' : this.page)});
    let actions;
    let settings;
    if (this.page === '总览') {
      actions = header.createDiv({cls:'tka-map-actions'});
      this.button(actions,'新建文件夹',()=>this.createMapItem(rootPath,false));
      this.selectionToolbar(actions);
    } else if (group && (directory instanceof TFolder || (!directory && !this.folder.length))) {
      actions = header.createDiv({cls:'tka-map-actions'});
      this.button(actions,'新建文件夹',()=>this.createMapItem(path,false));
      this.button(actions,'新建笔记',()=>this.createMapItem(path,true));
    }
    if (directory instanceof TFolder) {
      settings = this.mapMetadata(path);
      this.moreActions(actions,'当前文件夹的更多操作',() => {
        const menu = new Menu().addItem(item => item
          .setTitle(settings.cover ? '更换封面' : '设置封面')
          .setIcon('image')
          .onClick(() => new CoverPicker(this.app,image => void this.saveCover(path,image)).open()));
        if (settings.cover) menu.addItem(item => item
          .setTitle('移除封面')
          .onClick(() => void this.saveCover(path,null)));
        return menu.addSeparator().addItem(item => item
          .setTitle('删除当前文件夹…')
          .setIcon('trash-2')
          .onClick(() => this.confirmDelete([directory])));
      });
      if (settings.hint) this.screen.createEl('p',{text:settings.hint,cls:'tka-page-meta'});
    }
    if (this.page === '总览') {
      this.overview(notes,boardOrder);
      return;
    }
    if (group) {
      const rows = notes.filter(note => note.group === group.name && this.folder.every((part,i) => note.folder[i] === part));
      this.folderMap(group,directory,rows,settings);
      return;
    }
    this.collection(notes);
  }

  searchResults(notes) {
    const terms = this.query.toLowerCase().split(/\s+/);
    const matches = text => terms.every(term => text.toLowerCase().includes(term));
    const matchingNotes = notes.filter(note => matches([
      note.file.basename,note.group ?? this.plugin.rootPath,...note.folder,note.question,note.level
    ].join(' ')));
    const matchingFolders = [];
    const rootPath = this.plugin.rootPath;
    const root = this.app.vault.getAbstractFileByPath(rootPath);
    const pending = root instanceof TFolder ? [...root.children] : [];
    while (pending.length) {
      const folder = pending.pop();
      if (!(folder instanceof TFolder)) continue;
      const route = this.plugin.folderRoute(folder.path);
      if (!route) continue;
      const relativePath = folder.path.slice(rootPath.length + 1);
      if (matches(relativePath)) matchingFolders.push({folder,route,relativePath});
      for (const child of folder.children) pending.push(child);
    }
    matchingFolders.sort((a,b) => a.relativePath.localeCompare(b.relativePath,'zh-CN',{numeric:true}));

    this.screen.createEl('h1',{text:'搜索结果'});
    const results = this.screen.createDiv({cls:'tka-heading'});
    results.createEl('h2',{text:`“${this.query}” · ${matchingFolders.length + matchingNotes.length} 项`});
    this.selectionToolbar(results);
    if (matchingFolders.length) {
      const heading = this.screen.createDiv({cls:'tka-heading'});
      heading.createEl('h2',{text:'目录'});
      const list = this.screen.createDiv({cls:'tka-table'});
      for (const {folder,route,relativePath} of matchingFolders) {
        const row = this.directoryRow(list,{name:relativePath,icon:'folder',count:'目录'},()=>this.go(...route));
        this.addItemActions(row,folder);
      }
    }
    if (matchingNotes.length) {
      const heading = this.screen.createDiv({cls:'tka-heading'});
      heading.createEl('h2',{text:'笔记'});
      this.table(this.screen,matchingNotes);
    }
    if (!matchingFolders.length && !matchingNotes.length) {
      this.screen.createDiv({cls:'tka-empty',text:'未找到匹配的目录或笔记。'});
    }
  }

  overview(notes, boards) {
    const rootPath = this.plugin.rootPath;
    const summary = this.screen.createDiv({cls:'tka-summary'});
    summary.createEl('strong',{text:String(notes.length)});
    summary.createSpan({text:'篇笔记'});
    const review = notes.filter(note => note.review);
    const sections = this.screen.createDiv({cls:'tka-heading tka-section'});
    sections.createEl('h2',{text:'知识板块'});
    if (this.app.vault.getAbstractFileByPath(rootPath) instanceof TFolder) {
      this.button(sections,'排序',()=>this.editOrder(rootPath,[
        {label:'板块',key:'板块排序',names:boards.map(board=>board.name)}
      ]));
    }
    const grid = this.screen.createDiv({cls:'tka-grid'});
    for (const group of boards) {
      const path = group === INTERVIEW ? null : `${rootPath}/${group.name}`;
      const items = path ? notes.filter(note => note.group === group.name) : [];
      this.mapCard(grid,group,items,()=>this.go(group.name),path);
    }
    const rootNotes = notes.filter(note => note.group === null);
    if (rootNotes.length) {
      const heading = this.screen.createDiv({cls:'tka-heading tka-section'});
      heading.createEl('h2',{text:'根目录笔记'});
      this.table(this.screen,rootNotes);
    }
    const heading = this.screen.createDiv({cls:'tka-heading tka-section'});
    heading.createEl('h2',{text:'待复习'});
    this.button(heading,'查看全部 →',()=>this.go('待复习'),'tka-text');
    this.table(this.screen,review.slice(0,5),false,'当前没有待复习的笔记。');
  }

  mapCard(grid, entry, notes, open, path) {
    const settings = path ? this.mapMetadata(path) : {};
    const card = this.card(grid,{...entry,hint:settings.hint || entry.hint,count:path ? `${notes.length} 篇笔记` : '',
      image:path ? this.resolveCover(settings.cover,`${path}/${MAP_FILE}`) : null},open);
    if (path) this.addItemActions(card,this.app.vault.getAbstractFileByPath(path));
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

  folderMap(group, directory, notes, settings) {
    const defaultFolders = (directory?.children || []).filter(child => child instanceof TFolder)
      .sort((a,b) => a.name.localeCompare(b.name,'zh-CN',{numeric:true}));
    const folders = inSavedOrder(defaultFolders,settings?.folderOrder,folder=>folder.name);
    const direct = inSavedOrder(notes.filter(note => note.folder.length === this.folder.length),settings?.noteOrder,note=>note.file.name);
    const layout = settings?.layout ?? '卡片';
    const cards = layout === '卡片';
    const heading = this.screen.createDiv({cls:'tka-heading tka-section'});
    heading.createEl('h2',{text:'目录内容'});
    if (directory instanceof TFolder) {
      this.layoutToggle(heading,directory.path,layout);
      const sections = [];
      if (folders.length > 1) sections.push({label:'子目录',key:'子目录排序',names:folders.map(folder=>folder.name)});
      if (direct.length > 1) sections.push({label:'笔记',key:'笔记排序',names:direct.map(note=>note.file.name)});
      if (sections.length) this.button(heading,'排序',()=>this.editOrder(directory.path,sections));
    }
    if (direct.length) this.levelPicker(heading);
    this.selectionToolbar(heading);
    if (!folders.length && !direct.length) {
      this.screen.createDiv({cls:'tka-empty',text:'此目录为空。可以新建文件夹或笔记。'});
      return;
    }
    const container = this.screen.createDiv({cls:cards ? 'tka-grid' : 'tka-table'});
    const toneOffset = CARD_TONES.indexOf(group.tone);
    folders.forEach((folder,index) => {
      const entry = {name:folder.name, icon:'folder', tone:CARD_TONES[(toneOffset+index)%CARD_TONES.length]};
      const items = notes.filter(note => note.folder[this.folder.length] === folder.name);
      const open = () => this.go(group.name,[...this.folder,folder.name]);
      if (cards) this.mapCard(container,entry,items,open,folder.path);
      else {
        const row = this.directoryRow(container,{...entry,count:`${items.length} 篇笔记`},open);
        this.addItemActions(row,folder);
      }
    });
    const visible = this.filterByLevel(direct);
    for (const note of visible) {
      const entry = {
        name:note.file.basename, icon:'file-text', tone:group.tone,
        count:note.review ? `${note.level} · 待复习` : note.level
      };
      const open = () => this.select(note);
      const button = cards ? this.card(container,{
        ...entry,image:this.resolveCover(note.cover,note.file.path)
      },open) : this.directoryRow(container,entry,open);
      button.setAttribute('data-note-path',note.file.path);
      this.addItemActions(button,note.file);
    }
    if (direct.length && !visible.length) {
      if (!folders.length) container.remove();
      this.screen.createDiv({cls:'tka-empty',text:'没有符合当前掌握程度的笔记。'});
    }
  }

  directoryRow(container, entry, open) {
    const row = this.button(container,'',open,'tka-row tka-directory-row');
    const title = row.createSpan({cls:'tka-directory-label'});
    this.appendIcon(title,entry.icon);
    title.createSpan({text:entry.name});
    row.createSpan({text:entry.count,cls:'tka-directory-meta'});
    this.appendIcon(row,'arrow-right');
    return row;
  }

  collection(notes) {
    const interview = this.page === '面试题库';
    const heading = this.screen.createDiv({cls:'tka-heading'});
    heading.createEl('h2',{text:interview ? '题目' : '笔记'});
    this.levelPicker(heading);
    this.selectionToolbar(heading);
    this.table(this.screen,this.filterByLevel(notes.filter(note => interview ? note.question : note.review)),interview);
  }

  levelPicker(heading) {
    const picker = heading.createEl('select',{attr:{'aria-label':'按掌握程度筛选笔记'}});
    for (const value of ['全部', ...LEVELS]) picker.createEl('option',{attr:{value},text:value === '全部' ? '全部掌握程度' : value});
    picker.value = this.level;
    picker.addEventListener('change', () => {
      this.level = picker.value;
      this.clearSelection('筛选条件已变更，已清除所选项目。');
      this.render();
    });
  }

  filterByLevel(notes) {
    return notes.filter(note => this.level === '全部' || note.level === this.level);
  }

  table(parent, rows, interview = false, empty = '没有符合条件的笔记。') {
    const table = parent.createDiv({cls:'tka-table'});
    if (!rows.length) { table.createDiv({text:empty,cls:'tka-empty'}); return; }
    const header = table.createDiv({cls:'tka-row tka-row-header'});
    for (const key of [interview ? '面试题' : '笔记','目录','掌握程度']) header.createSpan({text:key});
    for (const note of rows) {
      const row = this.button(table,'',()=>this.select(note),'tka-row');
      row.setAttribute('data-note-path',note.file.path);
      this.addItemActions(row,note.file);
      row.createSpan({text:interview ? note.question : note.file.basename});
      row.createSpan({text:[note.group ?? this.plugin.rootPath,...note.folder].join(' / '),cls:'tka-muted'});
      row.createSpan({text:note.level,cls:'tka-badge',attr:{'data-level':String(LEVELS.indexOf(note.level))}});
    }
  }

  async detail(note, revision) {
    this.button(this.screen,this.query ? '← 返回搜索结果' : this.page === '总览' ? '← 返回总览' : `← 返回${this.folder.length || !RESERVED_PAGES.has(this.page) ? '目录' : '列表'}`,()=>{
      this.selected = null;
      this.render();
      const opener = this.screen.findAll('button[data-note-path]')
        .find(button => button.getAttribute('data-note-path') === note.file.path);
      opener?.focus();
    },'tka-text tka-back');
    this.screen.createEl('h1',{text:note.file.basename});
    this.screen.createDiv({text:[note.group ?? this.plugin.rootPath,...note.folder].join(' / '),cls:'tka-muted'});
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
    this.button(controls,'删除笔记…',()=>this.confirmDelete([note.file]));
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
