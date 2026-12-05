import { store } from './store.js';

const DEFAULT_ENDPOINT = 'https://vocaminsync-api-mfaqsczzhe.cn-hangzhou.fcapp.run';

function endpoint() {
  return (store.settings.syncEndpoint || DEFAULT_ENDPOINT).replace(/\/+$/, '');
}

async function api(path, { method = 'GET', body, token } = {}) {
  const res = await fetch(endpoint() + path, {
    method,
    headers: {
      ...(body ? { 'content-type': 'application/json' } : {}),
      ...(token ? { 'x-auth-token': token } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  let data = null;
  try { data = await res.json(); } catch (e) {}
  if (!res.ok) throw new Error((data && data.error) || `同步失败 (${res.status})`);
  return data || {};
}

function mergeData(local, remote) {
  if (!remote || typeof remote !== 'object') return local;
  const out = { ...local };
  out.schedules = { ...(remote.schedules || {}) };
  for (const [w, s] of Object.entries(local.schedules || {})) {
    const r = out.schedules[w];
    if (!r || (s.last || 0) >= (r.last || 0)) out.schedules[w] = s;
  }
  const noteMap = new Map();
  for (const n of [...(remote.notes || []), ...(local.notes || [])]) {
    const prev = noteMap.get(n.id);
    if (!prev || (n.updatedAt || n.createdAt || 0) >= (prev.updatedAt || prev.createdAt || 0)) noteMap.set(n.id, n);
  }
  out.notes = [...noteMap.values()].sort((a, b) => (b.updatedAt || b.createdAt || 0) - (a.updatedAt || a.createdAt || 0)).slice(0, 100);
  const recMap = new Map();
  for (const r of [...(remote.records || []), ...(local.records || [])]) recMap.set(`${r.w}|${r.at}`, r);
  out.records = [...recMap.values()].sort((a, b) => (b.at || 0) - (a.at || 0)).slice(0, 800);
  const wrongMap = new Map();
  for (const w of [...(remote.wrong || []), ...(local.wrong || [])]) {
    const prev = wrongMap.get(w.w);
    if (!prev || (w.at || 0) >= (prev.at || 0)) wrongMap.set(w.w, w);
  }
  out.wrong = [...wrongMap.values()].slice(0, 500);
  out.daily = { ...(remote.daily || {}) };
  for (const [k, d] of Object.entries(local.daily || {})) {
    const r = out.daily[k] || {};
    out.daily[k] = {
      new: Math.max(r.new || 0, d.new || 0),
      review: Math.max(r.review || 0, d.review || 0),
      know: Math.max(r.know || 0, d.know || 0),
      fuzzy: Math.max(r.fuzzy || 0, d.fuzzy || 0),
      unknown: Math.max(r.unknown || 0, d.unknown || 0),
      sessions: Math.max(r.sessions || 0, d.sessions || 0),
    };
  }
  const bookMap = new Map();
  for (const b of [...(remote.customBooks || []), ...(local.customBooks || [])]) bookMap.set(b.id, b);
  out.customBooks = [...bookMap.values()];
  out.settings = local.settings;
  return out;
}

let timer = null;
let suspend = false;
let lastSync = 0;

function schedulePush() {
  if (suspend) return;
  if (!store.settings.syncToken) return;
  clearTimeout(timer);
  timer = setTimeout(() => { sync.push().catch(() => {}); }, 2500);
}

export const sync = {
  endpoint,
  async join(code, name) {
    const r = await api('/student/join', { method: 'POST', body: { code, name } });
    store.setSetting('syncToken', r.token);
    store.setSetting('syncStudentId', r.studentId);
    store.setSetting('syncClassCode', r.classCode);
    store.setSetting('syncName', name);
    await sync.pull();
    await sync.push();
    return r;
  },
  async pull(silent = false) {
    if (!store.settings.syncToken) return false;
    const r = await api('/student/data', { token: store.settings.syncToken });
    if (r.data) {
      suspend = true;
      try {
        const merged = mergeData(store.data, r.data);
        store.data.schedules = merged.schedules;
        store.data.notes = merged.notes;
        store.data.records = merged.records;
        store.data.wrong = merged.wrong;
        store.data.daily = merged.daily;
        store.data.customBooks = merged.customBooks;
        store.persist(true);
      } finally {
        suspend = false;
      }
    }
    lastSync = Date.now();
    if (!silent) return r;
    return r;
  },
  async push() {
    if (!store.settings.syncToken) return false;
    const r = await api('/student/sync', {
      method: 'POST',
      token: store.settings.syncToken,
      body: { data: store.syncData(), updatedAt: Date.now() },
    });
    lastSync = Date.now();
    return r;
  },
  async init() {
    store.onChange(schedulePush);
    if (store.settings.syncToken) {
      try { await sync.pull(true); } catch (e) {}
    }
  },
  lastSync() { return lastSync; },
  async leave() {
    for (const k of ['syncToken', 'syncStudentId', 'syncClassCode', 'syncName']) store.setSetting(k, '');
  },
  async teacherRegister(email, password, name) {
    const r = await api('/teacher/register', { method: 'POST', body: { email, password, name } });
    store.setSetting('syncTeacherToken', r.token);
    store.setSetting('syncTeacherName', r.teacher.name);
    return r;
  },
  async teacherLogin(email, password) {
    const r = await api('/teacher/login', { method: 'POST', body: { email, password } });
    store.setSetting('syncTeacherToken', r.token);
    store.setSetting('syncTeacherName', r.teacher.name);
    return r;
  },
  async teacherOverview() {
    return api('/teacher/overview', { token: store.settings.syncTeacherToken });
  },
  async teacherCreateClass(name) {
    return api('/class/create', { method: 'POST', token: store.settings.syncTeacherToken, body: { name } });
  },
  async teacherDeleteStudent(id) {
    return api('/teacher/student?id=' + encodeURIComponent(id), { method: 'DELETE', token: store.settings.syncTeacherToken });
  },
  async printPdf(note) {
    return api('/print/pdf', { method: 'POST', body: { note } });
  },
  async teacherLogout() {
    store.setSetting('syncTeacherToken', '');
    store.setSetting('syncTeacherName', '');
  },
};
