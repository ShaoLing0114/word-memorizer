import {
  icon, esc, todayKey, timeLabel, fmtDuration, toast,
  openModal, closeModal, confirmModal, shuffle, download, showLoading, hideLoading,
} from './util.js';
import { loadManifest, manifest, getBook, getExam, loadDict, lookup } from './data.js';
import { store } from './store.js';
import { tts } from './tts.js';
import { sync } from './sync.js';

window.__store = store;

const app = {
  route: 'home',
  current: null,
  session: null,
  lastNote: null,
  teacherData: null,
  teacherLoading: false,
  printFilter: 'all',
  printBook: '',
  filters: { stage: '全部', version: '全部', q: '' },
  setup: { mode: 'en-cn', size: 20 },
};

const ROUTES = [
  ['home', '首页', 'home'],
  ['library', '教材中心', 'book'],
  ['practice', '背单词', 'play'],
  ['exams', '考试词包', 'target'],
  ['wrong', '错词本', 'alert'],
  ['notes', '资料生成', 'file'],
  ['stats', '学习记录', 'chart'],
  ['settings', '设置', 'settings'],
];

const TITLES = Object.fromEntries(ROUTES.map(([id, name]) => [id, name]));
TITLES.study = '背单词';
TITLES.summary = '本组完成';
TITLES.print = '打印笔记';
TITLES.teacher = '老师端';

const MODES = [
  ['en-cn', '英译中', '看单词，回忆中文'],
  ['cn-en', '中译英', '看中文，回忆拼写'],
  ['listening', '听音辨词', '听发音，回忆单词'],
  ['spelling', '拼写训练', '看中文，拼出单词'],
  ['cloze', '例句填空', '读例句，填出单词'],
];

const STATUS = ['不认识', '模糊', '认识'];

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
else setTimeout(boot, 0);

async function boot() {
  try {
    await loadManifest();
    store.init();
    window.__store = store;
    applyUi();
    renderNav();
    await ensureCurrent();
    const hash = (location.hash || '').replace(/^#\/?/, '');
    const allowed = ROUTES.map(([id]) => id).concat('teacher');
    if (hash && allowed.includes(hash)) app.route = hash;
    render();
    window.addEventListener('hashchange', () => {
      const r = (location.hash || '').replace(/^#\/?/, '');
      if (r && app.route === 'study' && r !== 'study') {
        leaveStudy(r);
        return;
      }
      if (allowed.includes(r) && r !== app.route) {
        app.route = r;
        render();
      }
    });
    bindGlobal();
    tts.onVoicesChanged(() => {
      if (app.route === 'settings') render();
    });
    sync.init().then(() => {
      if (app.route === 'home' || app.route === 'settings') render();
    }).catch((e) => console.warn('sync init', e));
    window.__webBooted = true;
    const bootEl = document.getElementById('boot');
    bootEl.classList.add('hide');
    setTimeout(() => bootEl.remove(), 300);
  } catch (e) {
    console.error(e);
    if (window.__webFail) window.__webFail(e.message || String(e));
  }
}

function applyUi() {
  const s = store.settings;
  document.body.dataset.ui = s.fontSize || 'standard';
}

async function ensureCurrent() {
  const id = store.settings.lastBookId;
  if (id) {
    try {
      app.current = await loadSource(id);
      return;
    } catch (e) {
      // ignore
    }
  }
  const first = (manifest().books || [])[0];
  if (first) app.current = await loadSource(first.id);
}

async function loadSource(id, type) {
  const isExam = type === 'exam' || (manifest().exam || []).some((e) => e.id === id);
  if (isExam) {
    const b = await getExam(id);
    return { ...b, type: 'exam', count: b.words.length };
  }
  const custom = store.customBooks().find((b) => b.id === id);
  if (custom) return { ...custom, type: 'user', count: custom.words.length };
  const b = await getBook(id);
  return { ...b, type: 'book', count: b.words.length };
}

function bookProgress(id, total) {
  const n = Object.values(store.data.schedules).filter((s) => s.bookId === id).length;
  return { n, pct: total ? Math.round((n / total) * 100) : 0 };
}

function renderNav() {
  const nav = document.getElementById('nav');
  nav.innerHTML = ROUTES.map(
    ([id, name, ico]) => `<button class="nav-item ${app.route === id ? 'active' : ''}" data-route="${id}">
      <span class="nav-ico">${icon(ico, 18)}</span><span>${name}</span>
    </button>`
  ).join('');
}

function navigate(route) {
  if (route === 'study' && !app.session) route = 'home';
  app.route = route;
  if (location.hash !== '#/' + route) history.replaceState(null, '', '#/' + route);
  render();
  window.scrollTo(0, 0);
  document.querySelector('.view')?.scrollTo(0, 0);
}

function scrollNavToActive() {
  const nav = document.getElementById('nav');
  if (!nav) return;
  const active = nav.querySelector('.nav-item.active');
  if (!active || nav.scrollWidth <= nav.clientWidth) return;
  const left = active.offsetLeft - nav.clientWidth / 2 + active.offsetWidth / 2;
  nav.scrollTo({ left, behavior: 'smooth' });
}

function render() {
  const title = TITLES[app.route] || '单词记背器';
  document.getElementById('page-title').textContent = title;
  document.body.classList.toggle('print-mode', app.route === 'print');
  document.querySelectorAll('.nav-item').forEach((b) => b.classList.toggle('active', b.dataset.route === app.route));
  const today = store.today();
  document.getElementById('top-today').textContent = today.new + today.review;
  document.getElementById('top-streak').textContent = store.streak();
  const view = document.getElementById('view');
  const fn = {
    home: viewHome,
    library: viewLibrary,
    practice: viewPractice,
    exams: viewExams,
    wrong: viewWrong,
    notes: viewNotes,
    stats: viewStats,
    settings: viewSettings,
    study: viewStudy,
    summary: viewSummary,
    print: viewPrint,
    teacher: viewTeacher,
  }[app.route] || viewHome;
  view.innerHTML = fn();
  requestAnimationFrame(scrollNavToActive);
  if (app.route === 'teacher' && store.settings.syncTeacherToken && !app.teacherData && !app.teacherLoading) loadTeacher();
  if (app.route === 'study') {
    const input = document.querySelector('#spelling-input');
    if (input) input.focus();
  }
}

/* ---------------- views ---------------- */

function viewHome() {
  const t = store.today();
  const cur = app.current;
  const prog = cur ? bookProgress(cur.id, cur.count) : { n: 0, pct: 0 };
  const books = manifest().books || [];
  const recent = books.slice(0, 3);
  const exams = (manifest().exam || []).slice(0, 3);
  return `<div class="page-inner wide">
    <div class="muted small">${new Date().getFullYear()}年${new Date().getMonth() + 1}月${new Date().getDate()}日 · ${'日一二三四五六'[new Date().getDay()]}</div>
    <h1 style="font-size:30px;margin:10px 0 6px">把今天的单词，记得更牢一点。</h1>
    <p class="muted" style="margin:0 0 20px">教材同步 · 例句点读 · 学完自动生成可打印的 A4 笔记</p>

    <div class="hero-card">
      <div class="hero-kicker">继续学习</div>
      <div class="hero-title">${esc(cur ? cur.name : '还没有选择教材')}</div>
      <div class="hero-sub">${cur ? `${cur.type === 'exam' ? '考试词包' : '教材同步词表'} · ${cur.count} 词` : '先去教材中心选一本'}</div>
      ${cur ? `<div class="hero-progress"><div class="progress"><i style="width:${prog.pct}%"></i></div><span>已学 ${prog.n} / ${cur.count} · ${prog.pct}%</span></div>` : ''}
      <div class="hero-actions">
        <button class="btn primary lg" data-act="start-current">${icon('play')} 开始这一组</button>
        <button class="btn ghost lg" data-act="go-library">换一本教材</button>
        <button class="btn ghost lg" data-act="start-review">复习到期</button>
      </div>
    </div>

    <div class="stat-grid">
      <div class="stat-card card"><div class="stat-label">今日学习</div><div class="stat-value">${t.new + t.review}<small>词</small></div><div class="stat-foot">新词 ${t.new} · 复习 ${t.review}</div></div>
      <div class="stat-card card"><div class="stat-label">连续打卡</div><div class="stat-value">${store.streak()}<small>天</small></div><div class="stat-foot">每天一点点</div></div>
      <div class="stat-card card"><div class="stat-label">待复习</div><div class="stat-value">${store.dueCount()}<small>词</small></div><div class="stat-foot">间隔重复到期</div></div>
      <div class="stat-card card"><div class="stat-label">已掌握</div><div class="stat-value">${store.masteredCount()}<small>词</small></div><div class="stat-foot">累计学过 ${store.learnedCount()} 词</div></div>
    </div>

    <div class="section-head"><h2>教材中心 <span class="count">${books.length} 册</span></h2><button class="link-btn" data-act="go-library">全部 →</button></div>
    <div class="library-grid">
      ${recent.map((b) => libCard(b)).join('')}
    </div>

    <div class="section-head"><h2>考试词包</h2><button class="link-btn" data-act="go-exams">全部 →</button></div>
    <div class="exam-grid">
      ${exams.map((e) => examCard(e)).join('')}
    </div>
  </div>`;
}

function libCard(b) {
  const p = bookProgress(b.id, b.count);
  return `<button class="lib-card" data-act="open-book" data-id="${esc(b.id)}">
    <div class="lib-top"><span class="lib-short">${esc(b.short || '')}</span><span class="lib-stage">${esc(b.stage || '')}</span></div>
    <div class="lib-info">
      <div class="lib-name">${esc(b.name)}</div>
      <div class="lib-meta">${b.count} 词 ${b.version ? '· ' + esc(b.version) : ''}</div>
      <div class="lib-prog"><div class="progress"><i style="width:${p.pct}%"></i></div><span>${p.n}/${b.count}</span></div>
    </div>
  </button>`;
}

function examCard(e) {
  return `<div class="exam-card">
    <div class="exam-head"><div><div class="exam-name">${esc(e.name)}</div><div class="exam-desc">独立词包 · 按词频顺序</div></div><span class="badge green">${e.count} 词</span></div>
    <div class="exam-actions">
      <button class="btn primary sm" data-act="start-exam" data-id="${esc(e.id)}">${icon('play')} 开始背</button>
      <button class="btn ghost sm" data-act="view-exam" data-id="${esc(e.id)}">${icon('book')} 词表</button>
    </div>
  </div>`;
}

function viewLibrary() {
  const all = manifest().books || [];
  const custom = store.customBooks().map((b) => ({ ...b, stage: '我的', version: '我的词库' }));
  const stages = ['全部', '小学', '初中', '高中'];
  if (custom.length) stages.push('我的');
  const versions = ['全部', ...new Set(all.concat(custom).map((b) => b.version).filter(Boolean))];
  let list = all.concat(custom);
  if (app.filters.stage !== '全部') list = list.filter((b) => b.stage === app.filters.stage);
  if (app.filters.version !== '全部') list = list.filter((b) => b.version === app.filters.version);
  if (app.filters.q.trim()) {
    const q = app.filters.q.trim().toLowerCase();
    list = list.filter((b) => b.name.toLowerCase().includes(q));
  }
  return `<div class="page-inner wide">
    <div class="spread"><div><h1>教材中心</h1><p class="muted" style="margin-top:6px">${all.length} 册教材 + ${store.customBooks().length} 个自建词库，按学段/版本筛选。</p></div>
      <button class="btn ghost" data-act="open-import">${icon('upload')} 导入词表</button>
    </div>
    <div class="filters">
      <div class="pills">${stages.map((s) => `<button class="pill ${app.filters.stage === s ? 'active' : ''}" data-stage="${s}">${s}</button>`).join('')}</div>
      <select class="select" id="version-select">
        ${versions.map((v) => `<option value="${esc(v)}" ${app.filters.version === v ? 'selected' : ''}>${esc(v)}</option>`).join('')}
      </select>
      <div class="search-box">${icon('search', 15)}<input id="library-search" placeholder="搜索教材名" value="${esc(app.filters.q)}" /></div>
      <span class="muted small">共 ${list.length} 册</span>
    </div>
    <div class="library-grid">${list.map((b) => libCard(b)).join('') || '<div class="empty">没有匹配的教材</div>'}</div>
  </div>`;
}

function viewPractice() {
  const cur = app.current;
  return `<div class="page-inner">
    <h1>背单词</h1>
    <p class="muted" style="margin-top:6px">五种模式，学完自动写入今日笔记。</p>
    <div class="card" style="padding:18px 20px;margin-top:18px">
      <div class="row" style="justify-content:space-between">
        <div><div class="muted small">当前内容</div><div style="font-size:16px;font-weight:600;margin-top:3px">${esc(cur ? cur.name : '未选择')}</div></div>
        <button class="btn ghost sm" data-act="go-library">换一本</button>
      </div>
      ${cur ? `<div class="hero-progress" style="color:var(--muted)"><div class="progress"><i style="width:${bookProgress(cur.id, cur.count).pct}%"></i></div><span>${bookProgress(cur.id, cur.count).n}/${cur.count}</span></div>` : ''}
    </div>
    <div class="section-head"><h2>学习方式</h2></div>
    <div class="mode-grid">
      ${MODES.map(([id, title, desc]) => `<button class="mode-card ${app.setup.mode === id ? 'active' : ''}" data-mode="${id}"><div class="mode-title">${title}</div><div class="mode-desc">${desc}</div></button>`).join('')}
    </div>
    <div class="setup-row">
      <div class="field"><label>本组词数</label>
        <select class="select" id="setup-size">${[10, 20, 30, 50].map((n) => `<option ${app.setup.size === n ? 'selected' : ''}>${n}</option>`).join('')}</select>
      </div>
      <div class="field"><label>学习范围</label>
        <div class="row range-toggle"><span class="${store.settings.unitMode ? '' : 'active'}">整本</span><button class="switch ${store.settings.unitMode ? 'on' : ''}" data-toggle="unitMode" aria-label="分单元"></button><span class="${store.settings.unitMode ? 'active' : ''}">分单元</span></div>
      </div>
      ${cur && store.settings.unitMode ? (() => {
        const unitSize = app.setup.size || 20;
        const unitCount = Math.max(1, Math.ceil(cur.count / unitSize));
        const ui = Math.min(Math.max(0, store.settings.unitIndex || 0), unitCount - 1);
        return `<div class="field"><label>第几单元</label><select class="select" id="setup-unit">${Array.from({ length: unitCount }, (_, i) => `<option value="${i}" ${i === ui ? 'selected' : ''}>第 ${i + 1} 单元（${i * unitSize + 1}–${Math.min((i + 1) * unitSize, cur.count)} 词）</option>`).join('')}</select></div>`;
      })() : ''}
      <button class="btn primary lg" data-act="start-current">${icon('play')} 开始学习</button>
      <button class="btn ghost lg" data-act="start-review">${icon('refresh')} 复习到期（${store.dueCount()}）</button>
      <button class="btn ghost lg" data-act="start-wrong">${icon('alert')} 错词重练</button>
    </div>
    <div class="card" style="padding:16px 20px;margin-top:26px">
      <b style="font-size:13px">小提示</b>
      <p class="muted small" style="margin:6px 0 0">空格翻面；1 不认识、2 模糊、3 认识；R 发音；Esc 返回主页。中途退出也会把已学词写入今日笔记。</p>
    </div>
  </div>`;
}

function viewExams() {
  const exams = manifest().exam || [];
  return `<div class="page-inner wide">
    <div class="spread"><div><h1>考试词包</h1><p class="muted" style="margin-top:6px">四六级、考研、雅思、托福、中高考，独立词包直接开始。</p></div>
      <button class="btn ghost" data-act="go-library">${icon('book')} 教材词库</button>
    </div>
    <div class="exam-grid">${exams.map((e) => examCard(e)).join('')}</div>
    <div class="card" style="padding:16px 20px;margin-top:20px">
      <b style="font-size:13px">词表说明</b>
      <p class="muted small" style="margin:6px 0 0">考试词包按公开词表/考试标签整理，用于日常积累，不等同于某省某年官方考纲。考研为英一/英二通用词表。</p>
    </div>
  </div>`;
}

function viewWrong() {
  const list = store.data.wrong || [];
  return `<div class="page-inner">
    <div class="spread"><div><h1>错词本</h1><p class="muted" style="margin-top:6px">评分「不认识」会自动加入；标记「认识」后移出。</p></div>
      ${list.length ? `<button class="btn primary" data-act="start-wrong">${icon('play')} 重练全部</button>` : ''}
    </div>
    ${list.length ? `<div class="wrong-list">${list.map((w) => `<div class="wrong-row">
      <span class="wrong-word">${esc(w.w)}</span>
      <span class="wrong-cn">${esc(w.cn || '暂无释义')}</span>
      <span class="wrong-count">错 ${w.count} 次</span>
      <button class="icon-btn" data-act="speak" data-word="${esc(w.w)}" title="发音">${icon('speaker', 17)}</button>
      <button class="icon-btn" data-act="remove-wrong" data-word="${esc(w.w)}" title="移出">${icon('trash', 16)}</button>
    </div>`).join('')}</div>` : `<div class="empty">错词本是空的。<br/>学习时点「不认识」的词会自动进来。<button class="btn primary" data-act="go-practice">去背单词</button></div>`}
  </div>`;
}

function viewNotes() {
  const notes = store.data.notes || [];
  return `<div class="page-inner">
    <div class="spread"><div><h1>资料生成</h1><p class="muted" style="margin-top:6px">默认每天一份，当天多次学习自动合并；也可以切换成每组一份。</p></div>
      <button class="btn ghost" data-act="go-settings">${icon('settings')} 笔记设置</button>
    </div>
    ${notes.length ? `<div class="note-grid">${notes.map((n) => `<div class="note-card" data-act="open-note" data-id="${esc(n.id)}">
      <div class="note-date">${esc(n.date ? n.date.replace(/-/g, '.') : timeLabel(n.createdAt))} · ${new Date(n.updatedAt || n.createdAt).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })}</div>
      <div class="note-title">${esc(n.title)}</div>
      <div class="note-meta">${esc(n.sourceName || '')} · 共 ${n.stats.total} 词</div>
      <div class="note-stats"><span>认识 ${n.stats.known}</span><span>模糊 ${n.stats.fuzzy}</span><span>不认识 ${n.stats.unknown}</span></div>
    </div>`).join('')}</div>` : `<div class="empty">还没有笔记。<br/>学习一个词就会自动生成今日笔记。<button class="btn primary" data-act="go-practice">去背单词</button></div>`}
  </div>`;
}

function viewStats() {
  const days = [];
  for (let i = 6; i >= 0; i--) {
    const d = new Date();
    d.setDate(d.getDate() - i);
    const k = todayKey(d);
    const v = store.data.daily[k] || { new: 0, review: 0 };
    days.push({ label: `${d.getMonth() + 1}/${d.getDate()}`, total: (v.new || 0) + (v.review || 0) });
  }
  const max = Math.max(1, ...days.map((d) => d.total));
  const records = store.data.records.slice(0, 20);
  return `<div class="page-inner">
    <h1>学习记录</h1>
    <div class="stat-grid">
      <div class="stat-card card"><div class="stat-label">今日</div><div class="stat-value">${store.today().new + store.today().review}<small>词</small></div></div>
      <div class="stat-card card"><div class="stat-label">连续</div><div class="stat-value">${store.streak()}<small>天</small></div></div>
      <div class="stat-card card"><div class="stat-label">待复习</div><div class="stat-value">${store.dueCount()}<small>词</small></div></div>
      <div class="stat-card card"><div class="stat-label">已掌握</div><div class="stat-value">${store.masteredCount()}<small>词</small></div></div>
    </div>
    <div class="section-head"><h2>最近 7 天</h2></div>
    <div class="card" style="padding:12px 18px 18px">
      <div class="stat-bars">${days.map((d) => `<div class="stat-bar"><i style="height:${Math.max(3, (d.total / max) * 100)}%"></i><span>${d.label}</span></div>`).join('')}</div>
    </div>
    <div class="section-head"><h2>最近作答 <span class="count">${records.length}</span></h2></div>
    ${records.length ? `<table class="records"><thead><tr><th>单词</th><th>评分</th><th>来源</th><th>时间</th></tr></thead><tbody>
      ${records.map((r) => `<tr><td>${esc(r.w)}</td><td>${STATUS[r.st]}</td><td>${esc(r.bookName || '')}</td><td>${timeLabel(r.at)}</td></tr>`).join('')}
    </tbody></table>` : '<div class="empty">还没有学习记录</div>'}
  </div>`;
}

function viewSettings() {
  const s = store.settings;
  const row = (label, sub, control) => `<div class="setting-row"><div class="setting-label">${label}<small>${sub}</small></div><div>${control}</div></div>`;
  return `<div class="page-inner">
    <h1>设置</h1>
    <p class="muted" style="margin-top:6px">数据默认保存在这个浏览器；加入班级后会同步到班级服务。</p>
    <div class="settings-grid">
      ${row('字体大小', '护眼大字号，打印不受影响', `<div class="pills">
        ${['standard', 'large', 'xlarge'].map((v) => `<button class="pill ${s.fontSize === v ? 'active' : ''}" data-font="${v}">${v === 'standard' ? '标准' : v === 'large' ? '大' : '特大'}</button>`).join('')}
      </div>`)}
      ${row('发音', '开：进入单词自动读；关：不自动朗读。例句可点喇叭手动读。', `<button class="switch ${s.autoSpeak ? 'on' : ''}" data-toggle="autoSpeak" aria-label="自动发音"></button>`)}
      ${row('自建词库', '导入 PDF / Word / Excel / CSV / TXT，自动解析成自己的词库', `<button class="btn ghost sm" data-act="open-import">${icon('upload')} 导入 / 解析词表</button>`)}
      ${row('每日目标', '首页显示的目标词数', `<select class="select" data-setting="goal">${[10, 20, 30, 50].map((n) => `<option ${s.goal === n ? 'selected' : ''}>${n}</option>`).join('')}</select>`)}
      ${row('笔记方式', '每天一份会累积当天多次学习；每组一份每次单独成篇', `<div class="pills">
        <button class="pill ${s.noteMode !== 'session' ? 'active' : ''}" data-note-mode="daily">每天一份</button>
        <button class="pill ${s.noteMode === 'session' ? 'active' : ''}" data-note-mode="session">每组一份</button>
      </div>`)}
      ${row('打乱顺序', '默认按课本顺序，打开后随机抽词', `<button class="switch ${s.shuffle ? 'on' : ''}" data-toggle="shuffle" aria-label="打乱顺序"></button>`)}
      ${row('学生同步', '输入老师给的班级码和昵称；换网址/设备用同一昵称会合并进度', s.syncToken
        ? `<div class="sync-status"><span class="badge green">已加入 ${esc(s.syncName || '')} · ${esc(s.syncClassCode || '')}</span><button class="btn ghost sm" data-act="sync-now">立即同步</button><button class="btn danger sm" data-act="sync-leave">退出</button></div>`
        : `<div class="row sync-row"><input class="input" id="sync-code" placeholder="班级码" maxlength="6" /><input class="input" id="sync-name" placeholder="昵称" maxlength="12" /><button class="btn primary sm" data-act="sync-join">加入班级</button></div>`)}
      ${row('老师端', '查看班级、学生进度、错词和笔记，可删除学生', `<button class="btn ghost sm" data-act="go-teacher">${icon('chart')} 打开老师端</button>`)}
      ${row('备份数据', '导出 JSON，换浏览器/电脑可恢复', `<div class="row"><button class="btn ghost sm" data-act="export-data">${icon('download')} 导出</button><button class="btn ghost sm" data-act="import-data">${icon('upload')} 导入</button></div>`)}
      ${row('清空学习进度', '会删除进度、错词、笔记，不可恢复', `<button class="btn danger sm" data-act="reset-data">清空</button>`)}
    </div>
    <p class="muted small" style="margin-top:22px">单词记背器 网页版 · 数据保存在浏览器 localStorage；加入班级后同步到班级服务。</p>
  </div>`;
}

function viewStudy() {
  const s = app.session;
  if (!s) return viewHome();
  const c = s.queue[s.i];
  if (!c) return viewSummary();
  const pct = Math.round((s.i / s.queue.length) * 100);
  const schedule = store.schedule(c.w);
  const st = schedule ? (schedule.interval >= 21 ? '复习' : '学习中') : '新词';
  const known = s.results.filter((r) => r.w === c.w).length > 0;
  return `<div class="study-shell">
    <div class="study-top">
      <button class="back" data-act="leave-study">${icon('home', 17)} 返回主页</button>
      <div class="study-progress"><div class="progress"><i style="width:${pct}%"></i></div><span>${s.i + 1} / ${s.queue.length}</span></div>
      <span class="muted small">${esc(s.source.name)}</span>
    </div>
    <div class="study-card">
      <div class="study-meta"><span>${modeLabel(s.mode)} · ${String(s.i + 1).padStart(2, '0')}</span><span class="badge">${known ? '重复' : st}</span></div>
      <div class="study-main">
        ${studyFront(c, s.mode)}
        ${s.revealed ? studyBack(c, s.mode) : ''}
      </div>
      ${studyControls(c, s)}
    </div>
  </div>`;
}

function modeLabel(m) {
  return (MODES.find((x) => x[0] === m) || MODES[0])[1];
}

function studyFront(c, mode) {
  const speakBtn = `<button class="speak-btn" data-act="speak" data-word="${esc(c.w)}" title="发音">${icon('speaker', 20)}</button>`;
  if (mode === 'cn-en' || mode === 'spelling') {
    return `<div class="study-cn" style="font-size:26px">${esc(c.cn || '暂无释义')}</div>
      ${mode === 'spelling' ? `<div class="study-hint">根据中文拼出单词，回车检查</div>` : '<div class="study-hint">先回忆英文，再翻面</div>'}`;
  }
  if (mode === 'listening') {
    return `<div style="text-align:center">${speakBtn}<div class="study-hint">点击喇叭听发音，再翻面看单词</div></div>`;
  }
  if (mode === 'cloze') {
    const cl = clozeOf(c);
    if (!cl) return `<div class="study-word">${esc(c.w)}</div><div class="study-ipa">${esc(c.p || '')}</div><div class="study-hint">这个单词没有例句，直接翻面</div>`;
    return `<div class="study-cn" style="font-size:19px;line-height:1.8">${esc(cl)}</div><div class="study-hint">填出横线上的单词</div>`;
  }
  return `<div class="study-word">${esc(c.w)}</div>
    <div class="row" style="gap:14px;margin-top:8px"><div class="study-ipa">${esc(c.p || '')}</div>${speakBtn}</div>
    <div class="study-hint">先回想它的意思，再翻面确认</div>`;
}

function studyBack(c, mode) {
  const sent = (c.s || [])[0];
  const sentHtml = sent ? `<div class="study-sentence"><button class="icon-btn" data-act="say-sentence" data-text="${esc(sent[0])}" title="朗读例句">${icon('speaker', 16)}</button><span>${esc(sent[0])}</span><small>${esc(sent[1] || '')}</small></div>` : '';
  if (mode === 'cloze') {
    return `<div class="study-word" style="font-size:46px">${esc(c.w)}</div>
      <div class="row" style="gap:12px"><div class="study-ipa">${esc(c.p || '')}</div><button class="speak-btn" data-act="speak" data-word="${esc(c.w)}">${icon('speaker', 18)}</button></div>
      <div class="study-cn">${esc(c.cn || '暂无释义')}</div>${sentHtml}`;
  }
  if (mode === 'cn-en' || mode === 'spelling' || mode === 'listening') {
    return `<div class="study-word" style="font-size:46px">${esc(c.w)}</div>
      <div class="row" style="gap:12px"><div class="study-ipa">${esc(c.p || '')}</div><button class="speak-btn" data-act="speak" data-word="${esc(c.w)}">${icon('speaker', 18)}</button></div>
      <div class="study-cn">${esc(c.cn || '暂无释义')}</div>
      ${sentHtml}`;
  }
  return `<div class="study-cn">${esc(c.cn || '暂无释义')}</div>${sentHtml}`;
}

function studyControls(c, s) {
  if (!s.revealed) {
    const isSpell = s.mode === 'spelling' || s.mode === 'cloze';
    return `<div>
      ${isSpell ? `<div class="study-input"><input id="spelling-input" placeholder="输入单词…" autocomplete="off" spellcheck="false" /><button class="btn primary" data-act="check-spelling">检查</button></div><div class="spell-feedback ${s.checked === true ? 'ok' : s.checked === false ? 'bad' : ''}">${s.checked === true ? '拼写正确' : s.checked === false ? '再想想，或直接看答案' : ''}</div>` : ''}
      <div style="text-align:center;margin-top:12px"><button class="btn ghost" data-act="reveal">${icon('eye')} ${isSpell ? '看答案' : '翻面'}（空格）</button></div>
    </div>`;
  }
  return `<div class="ratings">
    <button class="rate-btn again" data-act="rate" data-st="0">不认识<small>1 · 稍后再出现</small></button>
    <button class="rate-btn hard" data-act="rate" data-st="1">模糊<small>2 · 明天再复习</small></button>
    <button class="rate-btn good" data-act="rate" data-st="2">认识<small>3 · 标记掌握</small></button>
  </div>`;
}

function viewSummary() {
  const s = app.session;
  const sum = s ? s.summary || { total: 0, known: 0, fuzzy: 0, unknown: 0, durationMs: 0 } : { total: 0, known: 0, fuzzy: 0, unknown: 0, durationMs: 0 };
  return `<div class="study-shell">
    <div class="study-card" style="min-height:380px;justify-content:center">
      <div style="text-align:center">
        <div class="badge green">本组完成</div>
        <h2 style="font-size:26px;margin:14px 0 4px">${sum.total} 个词，辛苦了。</h2>
        <p class="muted">${fmtDuration(sum.durationMs)} · 笔记已自动保存</p>
        <div class="summary-grid">
          <div class="summary-item"><b>${sum.total}</b><span>本组</span></div>
          <div class="summary-item"><b>${sum.known}</b><span>认识</span></div>
          <div class="summary-item"><b>${sum.fuzzy}</b><span>模糊</span></div>
          <div class="summary-item"><b>${sum.unknown}</b><span>不认识</span></div>
        </div>
        <div class="row" style="justify-content:center;flex-wrap:wrap">
          <button class="btn primary" data-act="open-last-note">${icon('file')} 查看今日笔记</button>
          <button class="btn ghost" data-act="print-last-note">${icon('print')} 打印 / 导出 PDF</button>
          <button class="btn ghost" data-act="go-home">${icon('home')} 回首页</button>
        </div>
      </div>
    </div>
  </div>`;
}

/* ---------------- session ---------------- */

async function startCurrent() {
  if (!app.current) return toast('先在教材中心选一本');
  let cards = app.current.words;
  let source = { type: app.current.type, id: app.current.id, name: app.current.name };
  const unitSize = app.setup.size || 20;
  if (store.settings.unitMode && cards.length) {
    const unitCount = Math.max(1, Math.ceil(cards.length / unitSize));
    const idx = Math.min(Math.max(0, store.settings.unitIndex || 0), unitCount - 1);
    cards = cards.slice(idx * unitSize, (idx + 1) * unitSize);
    source = { ...source, name: `${source.name} · 第 ${idx + 1} 单元` };
  }
  await startFromCards(cards, source, { size: cards.length });
}

async function startFromCards(cards, source, { onlyDue = false, mode = app.setup.mode, size = app.setup.size } = {}) {
  const picked = store.buildQueue(cards, { size, onlyDue, shuffle: store.settings.shuffle });
  if (!picked.length) {
    toast(onlyDue ? '现在没有到期的单词' : '没有可学的单词');
    return;
  }
  const wordMap = new Map(picked.map((c) => [c.w, c]));
  app.session = {
    queue: picked,
    i: 0,
    revealed: false,
    checked: null,
    typed: '',
    results: [],
    wordMap,
    startAt: Date.now(),
    source,
    mode,
    _counted: false,
    _durationAdded: false,
    _sessionNote: null,
    summary: null,
  };
  app.route = 'study';
  history.replaceState(null, '', '#/study');
  render();
  if (store.settings.autoSpeak) speakCurrent();
}

function currentCard() {
  const s = app.session;
  return s && s.queue[s.i] ? s.queue[s.i] : null;
}

let sentenceTimer = null;

function reveal() {
  const s = app.session;
  if (!s || s.revealed) return;
  s.revealed = true;
  render();
}

function saySentence(text) {
  clearTimeout(sentenceTimer);
  if (!text) return;
  if (!tts.hasEnglishVoice() && (store.settings.ttsMode || 'system') !== 'online') {
    toast('当前设备没有英语系统语音，请在系统里安装英语语音包');
    return;
  }
  tts.stop();
  tts.speak(text, { rate: 0.95 }).then((ok) => {
    if (!ok) toast('当前设备没有英语语音，无法朗读句子');
  }).catch(() => {});
}

function answer(st) {
  const s = app.session;
  if (!s || !s.revealed) return;
  const c = currentCard();
  if (!c) return;
  store.rate(c.w, st, { bookId: s.source.id, bookName: s.source.name, p: c.p, cn: c.cn });
  s.results.push({ w: c.w, st });
  autoNote();
  s.i += 1;
  s.revealed = false;
  s.checked = null;
  s.typed = '';
  clearTimeout(sentenceTimer);
  tts.stop();
  if (s.i >= s.queue.length) finish();
  else {
    render();
    if (store.settings.autoSpeak) speakCurrent();
  }
}

function sessionWords() {
  const s = app.session;
  const map = new Map();
  for (const r of s.results) {
    const c = s.wordMap.get(r.w) || {};
    map.set(r.w, { w: r.w, p: c.p || '', cn: c.cn || '', s: c.s || [], st: r.st, bookId: s.source.id || '', bookName: bookNameOfId(s.source.id) || s.source.name || '' });
  }
  return [...map.values()];
}

function autoNote() {
  const s = app.session;
  if (!s || (store.settings.noteMode || 'daily') !== 'daily') return null;
  const words = sessionWords();
  if (!words.length) return null;
  const add = !s._counted;
  if (add) {
    store.addSession();
    s._counted = true;
  }
  const dur = s._finalDuration && !s._durationAdded ? Date.now() - s.startAt : 0;
  if (s._finalDuration && !s._durationAdded) s._durationAdded = true;
  const note = store.mergeDailyNote(words, s.source, { durationMs: dur, countSession: add });
  app.lastNote = note;
  return note;
}

function finish() {
  const s = app.session;
  if (!s) return;
  const words = sessionWords();
  const known = words.filter((w) => w.st === 2).length;
  const fuzzy = words.filter((w) => w.st === 1).length;
  const unknown = words.filter((w) => w.st === 0).length;
  s.summary = { total: words.length, known, fuzzy, unknown, durationMs: Date.now() - s.startAt };
  s._finalDuration = true;
  s._durationAdded = false;
  let note = null;
  if ((store.settings.noteMode || 'daily') === 'daily') {
    note = autoNote();
  } else {
    store.addSession();
    note = store.addSessionNote(words, s.source, s.summary.durationMs);
  }
  app.lastNote = note;
  app.route = 'summary';
  history.replaceState(null, '', '#/summary');
  render();
}

function leaveStudy(target = 'home') {
  clearTimeout(sentenceTimer);
  tts.stop();
  const s = app.session;
  if (s && s.results.length && !s.summary) {
    const words = sessionWords();
    s._finalDuration = true;
    if ((store.settings.noteMode || 'daily') === 'daily') {
      autoNote();
    } else {
      store.addSession();
      app.lastNote = store.addSessionNote(words, s.source, Date.now() - s.startAt);
    }
  }
  app.session = null;
  navigate(target);
}

function speakCurrent() {
  const c = currentCard();
  if (!c) return;
  clearTimeout(sentenceTimer);
  tts.stop();
  tts.speak(c.w, { word: true, rate: store.settings.rate || 1 });
}

function speak(text) {
  if (!text) return;
  clearTimeout(sentenceTimer);
  tts.stop();
  tts.speak(text, { word: true, rate: store.settings.rate || 1 });
}

function clozeOf(c) {
  const sent = (c.s || [])[0];
  if (!sent) return null;
  const re = new RegExp(`\\b${c.w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'ig');
  if (!re.test(sent[0])) return null;
  return sent[0].replace(re, '______');
}

function checkSpelling() {
  const s = app.session;
  const c = currentCard();
  if (!s || !c) return;
  const input = document.querySelector('#spelling-input');
  const val = (input ? input.value : '').trim();
  if (!val) return toast('先输入单词');
  s.typed = val;
  s.checked = val.toLowerCase() === c.w.toLowerCase();
  s.revealed = true;
  render();
  if (s.checked) toast('拼写正确');
}

/* ---------------- notes / print ---------------- */

function openNote(id) {
  const n = store.data.notes.find((x) => x.id === id);
  if (!n) return;
  openModal(`<h3>${esc(n.title)}</h3>
    <p class="muted small">${esc(n.date || '')} · ${esc(n.sourceName || '')} · ${n.stats.total} 词</p>
    <div class="summary-grid" style="grid-template-columns:repeat(3,1fr)">
      <div class="summary-item"><b>${n.stats.known}</b><span>认识</span></div>
      <div class="summary-item"><b>${n.stats.fuzzy}</b><span>模糊</span></div>
      <div class="summary-item"><b>${n.stats.unknown}</b><span>不认识</span></div>
    </div>
    <div style="max-height:300px;overflow:auto"><table class="word-table"><thead><tr><th>单词</th><th>音标</th><th>释义</th><th>状态</th></tr></thead><tbody>
      ${n.words.map((w) => {
        const sent = (w.s || [])[0];
        return `<tr><td class="w">${esc(w.w)}</td><td>${esc(w.p || '')}</td><td>${esc(w.cn || '')}${sent ? `<div class="note-ex"><button class="icon-btn" data-act="say-sentence" data-text="${esc(sent[0])}" title="朗读例句">${icon('speaker', 13)}</button><i>${esc(sent[0])}</i><span>${esc(sent[1] || '')}</span></div>` : ''}</td><td>${STATUS[w.st] || ''}</td></tr>`;
      }).join('')}
    </tbody></table></div>
    <div class="row-end" style="margin-top:16px"><button class="btn ghost" data-act="print-note" data-id="${esc(n.id)}">${icon('print')} 打印 / 导出 PDF</button><button class="btn primary" data-close>关闭</button></div>`,
  '');
}

const PRINT_FILTERS = [['all', '全部'], ['unknown', '不认识'], ['fuzzy', '模糊'], ['known', '认识']];

function bookNameOfId(id) {
  if (!id) return '';
  const m = manifest();
  const all = [...(m.books || []), ...(m.exam || [])];
  return (all.find((b) => b.id === id) || {}).name || '';
}

function noteWordBook(w) {
  if (w.bookName) return w.bookName;
  const sch = store.data.schedules[w.w] || {};
  if (sch.bookId) return bookNameOfId(sch.bookId) || sch.bookId;
  const rec = (store.data.records || []).find((r) => r.w === w.w && (r.bookName || r.bookId));
  if (rec) return rec.bookName || bookNameOfId(rec.bookId) || rec.bookId;
  const wrong = (store.data.wrong || []).find((r) => r.w === w.w && (r.bookName || r.bookId));
  if (wrong) return wrong.bookName || bookNameOfId(wrong.bookId) || wrong.bookId;
  return '未分类';
}

function noteBooks(n) {
  const out = [];
  for (const w of n.words) {
    const b = noteWordBook(w);
    if (b && !out.includes(b)) out.push(b);
  }
  return out;
}

function filteredNote(n, filter = 'all', book = '') {
  const map = { unknown: 0, fuzzy: 1, known: 2 };
  let words = n.words;
  if (filter !== 'all' && filter in map) words = words.filter((w) => w.st === map[filter]);
  if (book) words = words.filter((w) => noteWordBook(w) === book);
  if (filter === 'all' && !book) return n;
  const suffix = [book, filter !== 'all' ? (PRINT_FILTERS.find((x) => x[0] === filter) || [])[1] : ''].filter(Boolean).join(' · ');
  return {
    ...n,
    title: suffix ? `${n.title} · ${suffix}` : n.title,
    words,
    stats: {
      total: words.length,
      known: words.filter((w) => w.st === 2).length,
      fuzzy: words.filter((w) => w.st === 1).length,
      unknown: words.filter((w) => w.st === 0).length,
    },
  };
}

function printSheet(n) {
  const d = n.date ? new Date(n.date + 'T00:00:00') : new Date(n.createdAt);
  const dateStr = `${d.getFullYear()}年${d.getMonth() + 1}月${d.getDate()}日`;
  const rows = n.words.map((w, i) => {
    const sent = (w.s || [])[0];
    return `<tr><td>${i + 1}</td><td class="ps-w">${esc(w.w)}</td><td>${esc(w.p || '')}</td><td class="ps-cn">${esc(w.cn || '')}${sent ? `<div class="ps-ex"><i>${esc(sent[0])}</i><span>${esc(sent[1] || '')}</span></div>` : ''}</td><td>${STATUS[w.st] || ''}</td></tr>`;
  }).join('');
  const focus = n.words.filter((w) => w.st === 0).slice(0, 12);
  return `<div class="print-sheet">
    <div class="ps-head"><div><h1>${esc(n.title)}</h1><div class="ps-sub">${esc(n.sourceName || '')}</div></div><div class="ps-date">${dateStr}<br/>共 ${n.stats.total} 词</div></div>
    <div class="ps-stats"><span>认识 ${n.stats.known}</span><span>模糊 ${n.stats.fuzzy}</span><span>不认识 ${n.stats.unknown}</span><span>用时 ${fmtDuration(n.durationMs)}</span></div>
    ${focus.length ? `<div class="ps-focus"><b>今日重点：</b>${focus.map((w) => esc(w.w)).join('、')}</div>` : ''}
    <table class="ps-table"><thead><tr><th style="width:28px">#</th><th style="width:120px">单词</th><th style="width:120px">音标</th><th>释义</th><th style="width:52px">状态</th></tr></thead><tbody>${rows}</tbody></table>
    <div class="ps-foot"><span>单词记背器 · 网页版</span><span>${dateStr}</span></div>
  </div>`;
}

function viewTeacher() {
  const s = store.settings;
  if (!s.syncTeacherToken) {
    return `<div class="page-inner">
      <h1>老师端</h1>
      <p class="muted" style="margin-top:6px">小型家教班级管理：建班、班级码、学生进度、错词和笔记。</p>
      <div class="card" style="padding:20px;margin-top:18px;max-width:560px">
        <div class="field"><label>邮箱</label><input class="input" id="teacher-email" type="email" placeholder="you@example.com" /></div>
        <div class="field" style="margin-top:12px"><label>密码（至少 6 位）</label><input class="input" id="teacher-pass" type="password" /></div>
        <div class="field" style="margin-top:12px"><label>称呼（注册时用）</label><input class="input" id="teacher-name" placeholder="例如：王老师" /></div>
        <div class="row" style="margin-top:16px"><button class="btn primary" data-act="teacher-login">登录</button><button class="btn ghost" data-act="teacher-register">注册新账号</button><button class="btn ghost" data-act="go-settings">返回设置</button></div>
      </div>
      <p class="muted small" style="margin-top:14px">学生不需要账号：在「设置 → 学生同步」输入班级码和昵称即可。</p>
    </div>`;
  }
  if (app.teacherLoading && !app.teacherData) return `<div class="page-inner"><div class="empty">正在加载班级数据…</div></div>`;
  const d = app.teacherData || { classes: [] };
  return `<div class="page-inner wide">
    <div class="spread">
      <div><h1>老师端</h1><p class="muted" style="margin-top:6px">${esc(store.settings.syncTeacherName || '老师')} · ${d.classes.length} 个班级</p></div>
      <div class="row"><button class="btn ghost sm" data-act="teacher-refresh">${icon('refresh')} 刷新</button><button class="btn ghost sm" data-act="teacher-logout">退出登录</button></div>
    </div>
    <div class="card" style="padding:14px 16px;margin-top:14px">
      <div class="row sync-row"><input class="input" id="new-class-name" placeholder="新班级名称，例如：周六英语班" /><button class="btn primary sm" data-act="teacher-create-class">创建班级</button></div>
      <p class="muted small" style="margin:8px 0 0">创建后把班级码发给学生；学生在设置里输入班级码和昵称。</p>
    </div>
    ${d.classes.length ? d.classes.map((c) => `<div class="card teacher-class">
      <div class="spread"><div><b>${esc(c.name)}</b><span class="badge green" style="margin-left:8px">班级码 ${esc(c.code)}</span></div><span class="muted small">${c.students.length} 名学生</span></div>
      ${c.students.length ? `<div class="table-wrap"><table class="records teacher-table"><thead><tr><th>学生</th><th>已学</th><th>掌握</th><th>待复习</th><th>错词</th><th>笔记</th><th>最近</th><th></th></tr></thead><tbody>
        ${c.students.map((st) => `<tr><td><button class="link-btn" data-act="teacher-student" data-id="${esc(st.id)}">${esc(st.name)}</button></td><td>${st.summary.learned}</td><td>${st.summary.mastered}</td><td>${st.summary.due}</td><td>${st.summary.wrong}</td><td><button class="link-btn" data-act="teacher-notes" data-id="${esc(st.id)}">${st.summary.notes}</button></td><td>${st.lastSeen ? timeLabel(st.lastSeen) : '—'}</td><td><button class="icon-btn" data-act="teacher-delete" data-id="${esc(st.id)}" title="删除学生">${icon('trash', 15)}</button></td></tr>`).join('')}
      </tbody></table></div>` : '<div class="empty" style="padding:24px">还没有学生加入。把班级码发给学生即可。</div>'}
    </div>`).join('') : '<div class="empty">还没有班级，先创建一个。</div>'}
  </div>`;
}

async function loadTeacher() {
  if (app.teacherLoading) return;
  app.teacherLoading = true;
  try {
    app.teacherData = await sync.teacherOverview();
  } catch (e) {
    toast('老师端加载失败：' + e.message);
    app.teacherData = null;
    if (/登录|401/.test(e.message)) sync.teacherLogout();
  } finally {
    app.teacherLoading = false;
    if (app.route === 'teacher') render();
  }
}

function openTeacherStudent(st) {
  const records = [...(st.records || [])].sort((a, b) => (b.at || 0) - (a.at || 0)).slice(0, 60);
  const wrong = st.wrong || [];
  const notes = st.notes || [];
  openModal(`<h3>${esc(st.name)} 的学习记录</h3>
    <p class="muted small">已学 ${st.summary.learned} · 掌握 ${st.summary.mastered} · 待复习 ${st.summary.due} · 最近同步 ${st.lastSeen ? timeLabel(st.lastSeen) : '—'}</p>
    <div class="section-head" style="margin-top:12px"><h2>最近复习</h2><span class="muted small">${records.length} 条</span></div>
    ${records.length ? `<div style="max-height:300px;overflow:auto"><table class="word-table teacher-record-table"><thead><tr><th>单词</th><th>评分</th><th>时间</th></tr></thead><tbody>
      ${records.map((r) => `<tr><td class="w">${esc(r.w)}<div class="muted small">${esc(r.bookName || bookNameOfId(r.bookId) || '')}</div></td><td>${STATUS[r.st] || ''}</td><td>${timeLabel(r.at)}</td></tr>`).join('')}
    </tbody></table></div>` : '<div class="empty" style="padding:20px">还没有复习记录</div>'}
    <div class="section-head" style="margin-top:12px"><h2>错词</h2><span class="muted small">${wrong.length} 个</span></div>
    ${wrong.length ? `<div class="teacher-wrong-list">${wrong.slice(0, 30).map((w) => `<div><b>${esc(w.w)}</b><span>${esc(w.cn || '')}</span><em>错 ${w.count || 1} 次</em></div>`).join('')}</div>` : '<div class="empty" style="padding:20px">没有错词</div>'}
    <div class="section-head" style="margin-top:12px"><h2>笔记</h2><span class="muted small">${notes.length} 份</span></div>
    ${notes.length ? notes.map((n) => `<div class="teacher-note-row"><div><b>${esc(n.title)}</b><div class="muted small">${esc(n.sourceName || '')} · ${n.stats?.total || 0} 词</div></div></div>`).join('') : '<div class="empty" style="padding:20px">还没有笔记</div>'}
    <div class="row-end" style="margin-top:14px"><button class="btn primary" data-close>关闭</button></div>`);
}

function teacherAuth(kind) {
  const email = document.querySelector('#teacher-email');
  const pass = document.querySelector('#teacher-pass');
  const name = document.querySelector('#teacher-name');
  if (!email || !pass) return;
  runWithLoading(kind === 'login' ? '正在登录…' : '正在注册…', async () => {
    if (kind === 'login') await sync.teacherLogin(email.value.trim(), pass.value);
    else await sync.teacherRegister(email.value.trim(), pass.value, (name && name.value.trim()) || '老师');
    app.teacherData = null;
    app.teacherLoading = false;
    navigate('teacher');
    toast(kind === 'login' ? '已登录' : '账号已创建');
    await loadTeacher();
  }).catch((e) => toast(e.message));
}

function viewPrint() {
  const found = store.data.notes.find((x) => x.id === app.printNoteId);
  if (!found) return `<div class="page-inner"><div class="empty">笔记不存在。<button class="btn primary" data-act="back-from-print">返回</button></div></div>`;
  const n = filteredNote(found, app.printFilter || 'all', app.printBook || '');
  const books = noteBooks(found);
  const inApp = /MicroMessenger|QQ\/|Quark|UCBrowser|Weibo/i.test(navigator.userAgent);
  return `<div class="print-page">
    <div class="print-toolbar no-print">
      <button class="btn ghost" data-act="back-from-print">${icon('arrowLeft')} 返回</button>
      <select class="select print-book-select" id="print-book" aria-label="按教材打印">
        <option value="">全部教材</option>
        ${books.map((b) => `<option value="${esc(b)}" ${app.printBook === b ? 'selected' : ''}>${esc(b)}</option>`).join('')}
      </select>
      <div class="pills print-filters">${PRINT_FILTERS.map(([k, label]) => `<button class="pill ${(app.printFilter || 'all') === k ? 'active' : ''}" data-act="print-filter" data-filter="${k}">${label}</button>`).join('')}</div>
      <button class="btn primary" data-act="do-print">${icon('print')} 打印 / 保存为 PDF</button>
    </div>
    <div class="print-help no-print">
      分类打印：先选教材，再选「全部 / 不认识 / 模糊 / 认识」；只打印当前筛选的词。
      ${inApp ? '<br/><b>微信/内置浏览器：点按钮会直接生成 PDF 并打开。</b>' : ''}
    </div>
    ${n.words.length ? printSheet(n) : '<div class="empty no-print" style="padding:40px 0">这一类没有单词，换一个分类。</div>'}
  </div>`;
}

function openPrint(id, back = 'notes') {
  const n = store.data.notes.find((x) => x.id === id);
  if (!n) return toast('笔记不存在');
  closeModal();
  app.printNoteId = id;
  app.printBack = back;
  app.printFilter = 'all';
  app.printBook = '';
  app.route = 'print';
  history.replaceState(null, '', '#/print');
  render();
  window.scrollTo(0, 0);
  document.querySelector('.view')?.scrollTo(0, 0);
}

function wechatPrintHelp() {
  openModal(`<h3>微信里直接打印失败</h3>
    <p class="muted" style="margin:10px 0">已尝试生成 PDF；如果没打开，请按下面操作。</p>
    <div class="card" style="padding:12px 14px;background:#f7fafd">
      1. 点右上角 <b>···</b> → <b>在浏览器打开</b><br/>
      2. 用同一个班级码 + 昵称同步后，在浏览器里打开「资料生成」<br/>
      3. 再点「打印 / 保存为 PDF」
    </div>
    <p class="muted small" style="margin-top:10px">微信内置浏览器不支持系统打印，直接调用会刷新页面。</p>
    <div class="row-end" style="margin-top:14px">
      <button class="btn ghost" data-act="copy-link">${icon('file')} 复制网址</button>
      <button class="btn primary" data-close>知道了</button>
    </div>`);
}

function doPrint() {
  const found = store.data.notes.find((x) => x.id === app.printNoteId);
  const n = found ? filteredNote(found, app.printFilter || 'all', app.printBook || '') : null;
  if (n && !n.words.length) { toast('这一类没有单词'); return; }
  if (/MicroMessenger/i.test(navigator.userAgent) && n) {
    showLoading('正在生成 PDF…');
    sync.printPdf(n).then((r) => {
      hideLoading();
      if (!r || !r.url) throw new Error('没有拿到 PDF 地址');
      location.href = r.url;
    }).catch((e) => {
      hideLoading();
      toast('PDF 生成失败：' + e.message);
      wechatPrintHelp();
    });
    return;
  }
  try {
    window.print();
  } catch (e) {
    toast('当前浏览器不支持直接打印，请用系统浏览器打开');
  }
}

/* ---------------- import ---------------- */

function openImport() {
  openModal(`<h3>导入词表</h3>
    <p class="muted small">支持 CSV / TXT / Excel / Word / PDF。第一列英文，第二列中文；没有中文列也可以，会从本地词典补。</p>
    <label class="import-box" id="drop-zone" style="display:block;cursor:pointer">
      ${icon('upload', 28)}
      <h3>点击选择文件</h3>
      <p>或把文件拖到这里</p>
      <input type="file" id="file-input" accept=".csv,.txt,.xlsx,.xls,.docx,.pdf" style="display:none" />
    </label>`, '');
  document.querySelector('#file-input').addEventListener('change', (e) => {
    if (e.target.files[0]) parseImport(e.target.files[0]);
  });
}

async function parseImport(file) {
  const name = file.name.replace(/\.[^.]+$/, '');
  toast('正在解析 ' + file.name + '…');
  try {
    let rows = [];
    const ext = file.name.split('.').pop().toLowerCase();
    if (ext === 'csv' || ext === 'txt') {
      const text = await file.text();
      rows = parseTextRows(text);
    } else if (ext === 'xlsx' || ext === 'xls') {
      if (!window.XLSX) throw new Error('Excel 解析库未加载，请刷新页面重试');
      const wb = XLSX.read(await file.arrayBuffer(), { type: 'array' });
      const sh = wb.Sheets[wb.SheetNames[0]];
      const arr = XLSX.utils.sheet_to_json(sh, { header: 1, raw: false });
      rows = arr.map((r) => [r[0], r[1]]);
    } else if (ext === 'docx') {
      if (!window.mammoth) throw new Error('Word 解析库未加载，请刷新页面重试');
      const res = await mammoth.extractRawText({ arrayBuffer: await file.arrayBuffer() });
      rows = parseTextRows(res.value);
    } else if (ext === 'pdf') {
      const pdfjs = await import(new URL('../vendor/pdf.min.js', document.baseURI).href);
      pdfjs.GlobalWorkerOptions.workerSrc = new URL('../vendor/pdf.worker.min.js', document.baseURI).href;
      const doc = await pdfjs.getDocument({ data: await file.arrayBuffer() }).promise;
      let text = '';
      for (let i = 1; i <= doc.numPages; i++) {
        const page = await doc.getPage(i);
        const content = await page.getTextContent();
        text += content.items.map((it) => it.str).join(' ') + '\n';
      }
      rows = parseTextRows(text);
    } else {
      throw new Error('不支持的文件类型');
    }
    const words = [];
    const seen = new Set();
    for (const [w0, cn0] of rows) {
      const w = String(w0 || '').trim();
      const cn = String(cn0 || '').trim();
      if (!/^[A-Za-z][A-Za-z' -]{0,40}$/.test(w)) continue;
      const key = w.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      const d = lookup(key);
      words.push({ w: key, p: d ? d[0] : '', cn: cn || (d ? d[1] : ''), s: d ? d[3] || [] : [] });
      if (words.length >= 2000) break;
    }
    if (!words.length) throw new Error('没有识别到“英文 + 中文”的行');
    showImportPreview(name, words);
  } catch (e) {
    console.error(e);
    toast('解析失败：' + (e.message || e), 'error');
  }
}

function parseTextRows(text) {
  const out = [];
  for (const raw of String(text).split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    let m = line.match(/^([A-Za-z][A-Za-z' -]{0,40})\s*(?:\[[^\]]*\]|\/[^/]*\/)?\s*[,，\t;；]\s*(.+)$/);
    if (m) {
      out.push([m[1], m[2]]);
      continue;
    }
    m = line.match(/^([A-Za-z][A-Za-z' -]{0,40})\s+([\u4e00-\u9fa5].*)$/);
    if (m) out.push([m[1], m[2]]);
  }
  return out;
}

function showImportPreview(name, words) {
  openModal(`<h3>导入预览</h3>
    <p class="muted small">共识别 ${words.length} 个单词，确认后保存为自建词库。</p>
    <div class="field" style="margin:12px 0"><label>词库名称</label><input class="input" id="import-name" value="${esc(name)}" /></div>
    <div style="max-height:280px;overflow:auto"><table class="preview-table"><thead><tr><th>单词</th><th>释义</th></tr></thead><tbody>
      ${words.slice(0, 30).map((w) => `<tr><td>${esc(w.w)}</td><td>${esc(w.cn || '')}</td></tr>`).join('')}
    </tbody></table></div>
    <div class="row-end" style="margin-top:16px"><button class="btn ghost" data-close>取消</button><button class="btn primary" data-act="save-import">保存词库</button></div>`, '');
  window.__importWords = words;
}

/* ---------------- actions ---------------- */

async function runWithLoading(text, fn) {
  showLoading(text);
  try {
    return await fn();
  } finally {
    hideLoading();
  }
}

function bindGlobal() {
  document.addEventListener('click', async (e) => {
    const routeBtn = e.target.closest('[data-route]');
    if (routeBtn) {
      const target = routeBtn.dataset.route;
      if (app.route === 'study' && target !== 'study') {
        leaveStudy(ROUTES.some(([id]) => id === target) ? target : 'home');
        return;
      }
      navigate(target);
      return;
    }
    const stage = e.target.closest('[data-stage]');
    if (stage) {
      app.filters.stage = stage.dataset.stage;
      render();
      return;
    }
    const mode = e.target.closest('[data-mode]');
    if (mode) {
      app.setup.mode = mode.dataset.mode;
      store.setSetting('learnMode', app.setup.mode);
      render();
      return;
    }
    const act = e.target.closest('[data-act]');
    if (!act) return;
    const id = act.dataset.id;
    switch (act.dataset.act) {
      case 'go-home': navigate('home'); break;
      case 'go-library': navigate('library'); break;
      case 'go-practice': navigate('practice'); break;
      case 'go-exams': navigate('exams'); break;
      case 'go-settings': navigate('settings'); break;
      case 'go-teacher': {
        app.teacherData = null;
        navigate('teacher');
        if (store.settings.syncTeacherToken) loadTeacher();
        break;
      }
      case 'sync-join': {
        const code = (document.querySelector('#sync-code')?.value || '').trim().toUpperCase();
        const name = (document.querySelector('#sync-name')?.value || '').trim();
        if (!code || !name) { toast('请填写班级码和昵称'); break; }
        await runWithLoading('正在加入班级…', async () => {
          await sync.join(code, name);
          render();
          toast('已加入班级，进度会自动同步');
        });
        break;
      }
      case 'sync-now': {
        await runWithLoading('正在同步…', async () => {
          await sync.pull();
          await sync.push();
          render();
          toast('同步完成');
        });
        break;
      }
      case 'sync-leave': {
        if (!(await confirmModal('退出后本机进度仍保留，但不再自动同步。确定吗？', '退出同步'))) break;
        await sync.leave();
        render();
        toast('已退出班级同步');
        break;
      }
      case 'teacher-login': teacherAuth('login'); break;
      case 'teacher-register': teacherAuth('register'); break;
      case 'teacher-refresh': app.teacherData = null; await loadTeacher(); break;
      case 'teacher-create-class': {
        const name = (document.querySelector('#new-class-name')?.value || '').trim();
        if (!name) { toast('先填写班级名称'); break; }
        await runWithLoading('正在创建班级…', async () => {
          await sync.teacherCreateClass(name);
          app.teacherData = null;
          await loadTeacher();
          toast('班级已创建');
        });
        break;
      }
      case 'teacher-delete': {
        if (!(await confirmModal('删除这个学生及其同步进度？不可恢复。', '删除'))) break;
        await runWithLoading('正在删除…', async () => {
          await sync.teacherDeleteStudent(act.dataset.id);
          app.teacherData = null;
          await loadTeacher();
          toast('已删除');
        });
        break;
      }
      case 'teacher-notes': {
        const id = act.dataset.id;
        let st = null;
        for (const c of (app.teacherData?.classes || [])) {
          st = c.students.find((x) => x.id === id);
          if (st) break;
        }
        if (!st) break;
        openModal(`<h3>${esc(st.name)} 的笔记</h3><p class="muted small">最近 ${st.notes.length} 份</p>
          ${st.notes.length ? st.notes.map((n) => `<div class="teacher-note-row"><div><b>${esc(n.title)}</b><div class="muted small">${esc(n.sourceName || '')} · ${n.stats?.total || 0} 词</div></div></div>`).join('') : '<div class="empty" style="padding:24px">这位学生还没有笔记</div>'}
          <div class="row-end" style="margin-top:14px"><button class="btn primary" data-close>关闭</button></div>`);
        break;
      }
      case 'teacher-student': {
        const id = act.dataset.id;
        let st = null;
        for (const c of (app.teacherData?.classes || [])) {
          st = c.students.find((x) => x.id === id);
          if (st) break;
        }
        if (st) openTeacherStudent(st);
        break;
      }
      case 'teacher-logout': {
        sync.teacherLogout();
        app.teacherData = null;
        render();
        toast('已退出老师端');
        break;
      }
      case 'start-current': runWithLoading('正在准备单词…', startCurrent); break;
      case 'open-book': runWithLoading('正在打开教材…', () => openBook(id)); break;
      case 'start-book': {
        await runWithLoading('正在打开教材…', async () => {
          const b = await loadSource(id);
          if (b) { app.current = b; store.setSetting('lastBookId', id); closeModal(); await startFromCards(b.words, { type: b.type, id: b.id, name: b.name }); }
        });
        break;
      }
      case 'start-book-unit': {
        await runWithLoading('正在打开教材…', async () => {
          const b = await loadSource(id);
          if (b) { app.current = b; store.setSetting('lastBookId', id); store.setSetting('unitMode', true); store.setSetting('unitIndex', 0); closeModal(); navigate('practice'); }
        });
        break;
      }
      case 'start-exam-unit': {
        await runWithLoading('正在打开词包…', async () => {
          const b = await loadSource(id, 'exam');
          if (b) { app.current = b; store.setSetting('lastBookId', id); store.setSetting('unitMode', true); store.setSetting('unitIndex', 0); closeModal(); navigate('practice'); }
        });
        break;
      }
      case 'start-exam': {
        await runWithLoading('正在打开考试词包…', async () => {
          const b = await loadSource(id, 'exam');
          app.current = b; store.setSetting('lastBookId', id);
          await startFromCards(b.words, { type: 'exam', id: b.id, name: b.name });
        });
        break;
      }
      case 'view-exam': await runWithLoading('正在加载词表…', () => viewExamModal(id)); break;
      case 'start-review': await runWithLoading('正在查找到期单词…', startReview); break;
      case 'start-wrong': startWrong(); break;
      case 'reveal': reveal(); break;
      case 'rate': answer(Number(act.dataset.st)); break;
      case 'speak': speak(act.dataset.word); break;
      case 'say-sentence': saySentence(act.dataset.text); break;
      case 'check-spelling': checkSpelling(); break;
      case 'test-voice': tts.speak('The quick brown fox jumps over the lazy dog.', { word: false, rate: store.settings.rate || 1 }); break;
      case 'refresh-voices': tts.refreshVoices(); render(); toast('已刷新系统声音'); break;
      case 'leave-study': leaveStudy(); break;
      case 'open-note': openNote(id); break;
      case 'print-note': openPrint(id, 'notes'); break;
      case 'open-last-note': if (app.lastNote) openNote(app.lastNote.id); break;
      case 'print-last-note': if (app.lastNote) openPrint(app.lastNote.id, 'summary'); break;
      case 'back-from-print': navigate(app.printBack || 'notes'); break;
      case 'print-filter': app.printFilter = act.dataset.filter || 'all'; render(); break;
      case 'do-print': doPrint(); break;
      case 'copy-link': {
        const url = location.href.split('#')[0];
        try {
          await navigator.clipboard.writeText(url);
          toast('网址已复制，去浏览器打开');
        } catch (e) {
          prompt('复制这个网址：', url);
        }
        break;
      }
      case 'remove-wrong': store.removeWrong(act.dataset.word); render(); break;
      case 'open-import': openImport(); break;
      case 'save-import': saveImport(); break;
      case 'export-data': download(`单词记背器备份-${todayKey()}.json`, store.exportJSON()); break;
      case 'import-data': document.querySelector('#data-file')?.click(); break;
      case 'reset-data': resetData(); break;
      default: break;
    }
  });

  document.addEventListener('change', (e) => {
    if (e.target.id === 'version-select') {
      app.filters.version = e.target.value;
      render();
    }
    if (e.target.id === 'setup-size') {
      const n = Number(e.target.value);
      if (n) { app.setup.size = n; store.setSetting('goal', n); store.setSetting('unitIndex', 0); render(); }
    }
    if (e.target.id === 'setup-unit') {
      store.setSetting('unitIndex', Number(e.target.value) || 0);
      render();
    }
    if (e.target.id === 'print-book') {
      app.printBook = e.target.value;
      render();
    }
    if (e.target.dataset.setting === 'goal') {
      store.setSetting('goal', Number(e.target.value));
    }
    if (e.target.id === 'data-file' && e.target.files[0]) {
      const f = e.target.files[0];
      f.text().then((t) => {
        try {
          store.importJSON(t);
          applyUi();
          render();
          toast('备份已恢复');
        } catch (err) { toast('恢复失败：' + err.message, 'error'); }
      });
    }
  });

  document.addEventListener('input', (e) => {
    if (e.target.id === 'library-search') {
      app.filters.q = e.target.value;
      clearTimeout(bindGlobal._t);
      bindGlobal._t = setTimeout(() => {
        render();
        const inp = document.querySelector('#library-search');
        if (inp) { inp.focus(); inp.setSelectionRange(inp.value.length, inp.value.length); }
      }, 250);
    }
  });

  document.addEventListener('keydown', (e) => {
    if (app.route === 'study') {
      if (e.target.tagName === 'INPUT') {
        if (e.key === 'Enter') { e.preventDefault(); checkSpelling(); }
        return;
      }
      if (e.key === ' ') { e.preventDefault(); reveal(); }
      else if (e.key === '1' && app.session?.revealed) answer(0);
      else if (e.key === '2' && app.session?.revealed) answer(1);
      else if (e.key === '3' && app.session?.revealed) answer(2);
      else if (e.key.toLowerCase() === 'r') speakCurrent();
      else if (e.key === 'Escape') leaveStudy();
    }
  });

  document.addEventListener('click', (e) => {
    const font = e.target.closest('[data-font]');
    if (font) {
      store.setSetting('fontSize', font.dataset.font);
      applyUi();
      render();
      return;
    }
    const ttsMode = e.target.closest('[data-tts]');
    if (ttsMode) {
      store.setSetting('ttsMode', ttsMode.dataset.tts);
      render();
      return;
    }
    const noteMode = e.target.closest('[data-note-mode]');
    if (noteMode) {
      store.setSetting('noteMode', noteMode.dataset.noteMode);
      render();
      return;
    }
    const toggle = e.target.closest('[data-toggle]');
    if (toggle) {
      const k = toggle.dataset.toggle;
      if (k === 'autoSpeak') store.setSetting('autoSpeakSentence', false);
      store.setSetting(k, !store.settings[k]);
      render();
    }
  });

  const dataFile = document.createElement('input');
  dataFile.type = 'file';
  dataFile.accept = '.json';
  dataFile.id = 'data-file';
  dataFile.style.display = 'none';
  document.body.appendChild(dataFile);
}

async function openBook(id) {
  const b = await loadSource(id);
  if (!b) return;
  const p = bookProgress(b.id, b.count);
  openModal(`<h3>${esc(b.name)}</h3>
    <p class="muted small">${esc(b.version || '')} · ${b.count} 词 · 已学 ${p.n}</p>
    <div style="max-height:300px;overflow:auto;margin-top:12px"><table class="word-table"><thead><tr><th>单词</th><th>音标</th><th>释义</th></tr></thead><tbody>
      ${b.words.slice(0, 30).map((w) => `<tr><td class="w">${esc(w.w)}</td><td>${esc(w.p || '')}</td><td>${esc(w.cn || '')}</td></tr>`).join('')}
    </tbody></table></div>
    <div class="row-end" style="margin-top:16px"><button class="btn ghost" data-close>关闭</button><button class="btn ghost" data-act="start-book-unit" data-id="${esc(b.id)}">${icon('list')} 分单元</button><button class="btn primary" data-act="start-book" data-id="${esc(b.id)}">${icon('play')} 开始学习</button></div>`);
}

async function viewExamModal(id) {
  const b = await loadSource(id, 'exam');
  openModal(`<h3>${esc(b.name)}</h3><p class="muted small">${b.count} 词 · 按词频顺序</p>
    <div style="max-height:320px;overflow:auto;margin-top:12px"><table class="word-table"><thead><tr><th>单词</th><th>音标</th><th>释义</th></tr></thead><tbody>
      ${b.words.slice(0, 40).map((w) => `<tr><td class="w">${esc(w.w)}</td><td>${esc(w.p || '')}</td><td>${esc(w.cn || '')}</td></tr>`).join('')}
    </tbody></table></div>
    <div class="row-end" style="margin-top:16px"><button class="btn ghost" data-close>关闭</button><button class="btn ghost" data-act="start-exam-unit" data-id="${esc(b.id)}">${icon('list')} 分单元</button><button class="btn primary" data-act="start-exam" data-id="${esc(b.id)}">${icon('play')} 开始背</button></div>`);
}

async function startReview() {
  await loadDict();
  const now = Date.now();
  const keys = Object.entries(store.data.schedules).filter(([, s]) => s.due <= now).map(([w]) => w);
  if (!keys.length) return toast('没有到期的单词');
  const cards = keys.slice(0, 50).map((w) => {
    const d = lookup(w) || [];
    return { w, p: d[0] || '', cn: d[1] || '', s: d[3] || [] };
  });
  await startFromCards(cards, { type: 'review', id: 'review', name: '复习到期' }, { onlyDue: true, size: Math.min(50, cards.length) });
}

function startWrong() {
  const list = store.data.wrong || [];
  if (!list.length) return toast('错词本是空的');
  const cards = list.map((w) => ({ w: w.w, p: w.p || '', cn: w.cn || '', s: [] }));
  startFromCards(cards, { type: 'wrong', id: 'wrong', name: '错词重练' }, { size: cards.length });
}

function saveImport() {
  const nameEl = document.querySelector('#import-name');
  const name = (nameEl?.value || '我的词库').trim() || '我的词库';
  const words = window.__importWords || [];
  if (!words.length) return;
  store.addCustomBook(name, words);
  window.__importWords = null;
  closeModal();
  app.filters.stage = '我的';
  app.filters.version = '我的词库';
  navigate('library');
  toast(`已保存「${name}」，共 ${words.length} 词`);
}

async function resetData() {
  if (!(await confirmModal('会清空学习进度、错词和笔记，确定吗？', '清空'))) return;
  store.resetProgress();
  app.current = null;
  await ensureCurrent();
  render();
  toast('学习进度已清空');
}
