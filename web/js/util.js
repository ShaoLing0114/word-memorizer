export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

export function esc(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

const PATHS = {
  home: 'M3 10.5 12 3l9 7.5V21a1 1 0 0 1-1 1h-5v-7H9v7H4a1 1 0 0 1-1-1Z',
  book: 'M4 4.5A2.5 2.5 0 0 1 6.5 2H20v18H6.5A2.5 2.5 0 0 0 4 22Z M4 19.5A2.5 2.5 0 0 1 6.5 17H20',
  play: 'M8 5v14l11-7Z',
  layers: 'm12 2 9 5-9 5-9-5 9-5Zm9 10-9 5-9-5m18 5-9 5-9-5',
  target: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18Zm0 4a5 5 0 1 0 0 10 5 5 0 0 0 0-10Zm0 4a1 1 0 1 0 0 2 1 1 0 0 0 0-2Z',
  alert: 'M12 3 2 21h20L12 3Zm0 6v6m0 3v.01',
  file: 'M6 2h8l4 4v16H6Z M14 2v4h4 M9 13h6M9 17h6',
  chart: 'M4 20V10m5 10V4m5 16v-7m5 7V7',
  settings: 'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6Zm8-3a8 8 0 0 0-.2-1.8l2-1.5-2-3.4-2.3 1a8 8 0 0 0-3-1.8L14 2h-4l-.5 2.5a8 8 0 0 0-3 1.8l-2.3-1-2 3.4 2 1.5A8 8 0 0 0 4 12c0 .6.1 1.2.2 1.8l-2 1.5 2 3.4 2.3-1a8 8 0 0 0 3 1.8L10 22h4l.5-2.5a8 8 0 0 0 3-1.8l2.3 1 2-3.4-2-1.5c.1-.6.2-1.2.2-1.8Z',
  arrowRight: 'M5 12h14m-6-6 6 6-6 6',
  arrowLeft: 'M19 12H5m6 6-6-6 6-6',
  speaker: 'M11 5 6 9H3v6h3l5 4V5Zm4 3a5 5 0 0 1 0 8m3-11a9 9 0 0 1 0 14',
  check: 'm4 12 5 5L20 6',
  close: 'M6 6l12 12M18 6 6 18',
  search: 'M11 19a8 8 0 1 0 0-16 8 8 0 0 0 0 16Zm10 2-4.3-4.3',
  upload: 'M12 16V4m-5 5 5-5 5 5M4 20h16',
  print: 'M6 9V3h12v6M6 18H4v-7h16v7h-2M6 14h12v7H6Z',
  trash: 'M4 7h16M9 7V4h6v3m-8 0 1 14h8l1-14',
  calendar: 'M4 6h16v15H4Z M8 3v5m8-5v5M4 11h16',
  flame: 'M12 22c4 0 7-2.6 7-6.5 0-4-3.5-6.5-5-10.5-1 3-2.5 4.5-4 6-1-1-2-2.5-2-4.5-2 2.5-3 5-3 8C5 19 8 22 12 22Z',
  clock: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18Zm0 4v5l3 2',
  spark: 'M12 2v6m0 8v6M2 12h6m8 0h6M5 5l4 4m6 6 4 4M19 5l-4 4m-6 6-4 4',
  info: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18Zm0 4v5m0 3v.01',
  edit: 'M4 20h4L20 8l-4-4L4 16v4Zm10-14 4 4',
  refresh: 'M20 11a8 8 0 1 0-2.3 6.3M20 5v6h-6',
  download: 'M12 3v12m-5-5 5 5 5-5M4 21h16',
  plus: 'M12 5v14M5 12h14',
  grid: 'M4 4h7v7H4Zm9 0h7v7h-7ZM4 13h7v7H4Zm9 0h7v7h-7Z',
  eye: 'M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12Zm10 3a3 3 0 1 0 0-6 3 3 0 0 0 0 6Z',
  headphones: 'M4 14v-2a8 8 0 0 1 16 0v2M4 14h3v7H5a1 1 0 0 1-1-1Zm16 0h-3v7h2a1 1 0 0 0 1-1Z',
  pen: 'm4 20 4-1 11-11-3-3L5 16l-1 4Zm10-14 3 3',
};

export function icon(name, size = 18, cls = '') {
  const p = PATHS[name] || PATHS.info;
  return `<svg class="ico ${cls}" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${p}"/></svg>`;
}

export function todayKey(d = new Date()) {
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

export function shortDate(d) {
  return `${d.getFullYear()}.${String(d.getMonth() + 1).padStart(2, '0')}.${String(d.getDate()).padStart(2, '0')}`;
}

export function timeLabel(ts) {
  const d = new Date(ts);
  return `${shortDate(d)} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

export function fmtDuration(ms) {
  const m = Math.round((ms || 0) / 60000);
  if (m < 1) return '不到 1 分钟';
  if (m < 60) return `${m} 分钟`;
  return `${Math.floor(m / 60)} 小时 ${m % 60} 分钟`;
}

export function toast(msg, type = '') {
  let box = $('#toast');
  if (!box) {
    box = document.createElement('div');
    box.id = 'toast';
    document.body.appendChild(box);
  }
  box.className = 'toast show ' + type;
  box.textContent = msg;
  clearTimeout(toast._t);
  toast._t = setTimeout(() => (box.className = 'toast'), 2200);
}

export function openModal(html, cls = '') {
  closeModal();
  const wrap = document.createElement('div');
  wrap.className = 'modal-mask';
  wrap.id = 'modal';
  wrap.innerHTML = `<div class="modal ${cls}"><button class="modal-close" data-close aria-label="关闭">${icon('close')}</button>${html}</div>`;
  document.body.appendChild(wrap);
  document.body.classList.add('modal-open');
  wrap.addEventListener('click', (e) => {
    if (e.target === wrap || e.target.closest('[data-close]')) closeModal();
  });
  return wrap;
}

export function closeModal() {
  const m = $('#modal');
  if (m) m.remove();
  document.body.classList.remove('modal-open');
}

export function confirmModal(text, okText = '确定') {
  return new Promise((resolve) => {
    const m = openModal(`<h3>请确认</h3><p class="muted" style="margin:12px 0 20px">${esc(text)}</p><div class="row-end"><button class="btn ghost" data-no>取消</button><button class="btn danger" data-yes>${esc(okText)}</button></div>`, 'small');
    m.addEventListener('click', (e) => {
      if (e.target.closest('[data-yes]')) { closeModal(); resolve(true); }
      if (e.target.closest('[data-no]')) { closeModal(); resolve(false); }
    });
  });
}

export function showLoading(text = '加载中…') {
  hideLoading();
  const el = document.createElement('div');
  el.className = 'loading-mask';
  el.id = 'loading';
  el.innerHTML = `<div class="loading-card"><div class="spinner"></div><div>${esc(text)}</div></div>`;
  document.body.appendChild(el);
}

export function hideLoading() {
  const el = document.getElementById('loading');
  if (el) el.remove();
}

export function shuffle(arr) {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

export function download(name, text, type = 'application/json') {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}
