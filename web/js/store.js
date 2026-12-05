import { todayKey } from './util.js';

const KEY = 'vocamind.web.v1';
const DAY = 86400000;

const STORAGE = (() => {
  try {
    const k = '__wm_storage_test__';
    window.localStorage.setItem(k, '1');
    window.localStorage.removeItem(k);
    return window.localStorage;
  } catch (e) {
    return null;
  }
})();

const DEFAULT_SETTINGS = {
  ttsMode: 'system',
  voiceURI: '',
  autoSpeak: true,
  autoSpeakSentence: false,
  rate: 1,
  fontSize: 'standard',
  goal: 20,
  noteMode: 'daily',
  shuffle: false,
  unitMode: false,
  unitIndex: 0,
  lastBookId: 'PEPChuZhong7_1',
  syncEndpoint: '',
  syncToken: '',
  syncStudentId: '',
  syncClassCode: '',
  syncName: '',
  syncTeacherToken: '',
  syncTeacherName: '',
};

function fresh() {
  return {
    settings: { ...DEFAULT_SETTINGS },
    schedules: {},
    records: [],
    notes: [],
    wrong: [],
    daily: {},
    customBooks: [],
    meta: { createdAt: Date.now() },
  };
}

class Store {
  constructor() {
    this.data = fresh();
    this._timer = null;
    this._listeners = [];
  }

  onChange(fn) {
    this._listeners.push(fn);
  }

  _notify() {
    for (const fn of this._listeners) {
      try { fn(); } catch (e) {}
    }
  }

  syncData() {
    const s = { ...this.data.settings };
    delete s.syncToken;
    delete s.syncTeacherToken;
    delete s.syncStudentId;
    delete s.syncClassCode;
    delete s.syncName;
    delete s.syncEndpoint;
    return { ...this.data, settings: s };
  }

  init() {
    try {
      const raw = STORAGE ? STORAGE.getItem(KEY) : null;
      if (raw) {
        const d = JSON.parse(raw);
        this.data = {
          ...fresh(),
          ...d,
          settings: { ...DEFAULT_SETTINGS, ...(d.settings || {}) },
          schedules: d.schedules || {},
          records: d.records || [],
          notes: d.notes || [],
          wrong: d.wrong || [],
          daily: d.daily || {},
          customBooks: d.customBooks || [],
        };
      }
    } catch (e) {
      console.warn('读取本地数据失败，使用空白数据', e);
    }
    return this;
  }

  persist(now = false) {
    const run = () => {
      try {
        if (STORAGE) STORAGE.setItem(KEY, JSON.stringify(this.data));
      } catch (e) {
        // 容量不足时优先保留设置、笔记和错词，裁剪历史记录
        this.data.records = this.data.records.slice(0, 200);
        this.data.notes = this.data.notes.slice(0, 30);
        try {
          if (STORAGE) STORAGE.setItem(KEY, JSON.stringify(this.data));
        } catch (e2) {
          console.warn('本地存储写入失败', e2);
        }
      }
    };
    if (now) {
      clearTimeout(this._timer);
      run();
      this._notify();
      return;
    }
    clearTimeout(this._timer);
    this._timer = setTimeout(() => {
      run();
      this._notify();
    }, 180);
  }

  get settings() {
    return this.data.settings;
  }

  setSetting(key, value) {
    this.data.settings[key] = value;
    this.persist();
  }

  schedule(word) {
    return this.data.schedules[String(word).toLowerCase()] || null;
  }

  rate(word, st, meta = {}) {
    const key = String(word).toLowerCase();
    const prev = this.data.schedules[key];
    const now = Date.now();
    let interval = prev ? prev.interval || 0 : 0;
    let ease = prev ? prev.ease || 2.5 : 2.5;
    let reps = prev ? prev.reps || 0 : 0;
    let lapses = prev ? prev.lapses || 0 : 0;
    let due = now;
    if (st === 0) {
      due = now + 10 * 60000;
      lapses += 1;
    } else if (st === 1) {
      interval = Math.max(1, Math.round(interval * 0.6)) || 1;
      due = now + interval * DAY;
      ease = Math.max(1.3, ease - 0.15);
      reps += 1;
    } else {
      const good = [1, 3, 7, 15, 30, 60, 120, 180];
      interval = good[Math.min(reps, good.length - 1)];
      due = now + interval * DAY;
      ease = Math.min(3.2, ease + 0.05);
      reps += 1;
    }
    this.data.schedules[key] = {
      due,
      interval,
      ease,
      reps,
      lapses,
      st,
      bookId: meta.bookId || (prev && prev.bookId) || '',
      last: now,
    };

    const day = todayKey();
    const d = (this.data.daily[day] = this.data.daily[day] || { new: 0, review: 0, know: 0, fuzzy: 0, unknown: 0, sessions: 0 });
    if (prev) d.review += 1;
    else d.new += 1;
    if (st === 2) d.know += 1;
    else if (st === 1) d.fuzzy += 1;
    else d.unknown += 1;

    this.data.records.unshift({ w: word, st, at: now, bookId: meta.bookId || '', bookName: meta.bookName || '' });
    if (this.data.records.length > 800) this.data.records.length = 800;

    const wi = this.data.wrong.findIndex((x) => x.w.toLowerCase() === key);
    if (st === 0) {
      if (wi >= 0) {
        this.data.wrong[wi].count += 1;
        this.data.wrong[wi].at = now;
      } else {
        this.data.wrong.unshift({ w: word, p: meta.p || '', cn: meta.cn || '', bookId: meta.bookId || '', bookName: meta.bookName || '', at: now, count: 1 });
        if (this.data.wrong.length > 500) this.data.wrong.length = 500;
      }
    } else if (st === 2 && wi >= 0) {
      this.data.wrong.splice(wi, 1);
    }
    this.persist();
  }

  dueEntries(cards) {
    const now = Date.now();
    return cards.filter((c) => {
      const s = this.schedule(c.w);
      return s && s.due <= now;
    });
  }

  buildQueue(cards, { size = 20, onlyDue = false, shuffle = false } = {}) {
    const now = Date.now();
    const seen = new Set();
    const due = [];
    const fresh = [];
    const later = [];
    for (const c of cards) {
      const k = c.w.toLowerCase();
      if (seen.has(k)) continue;
      seen.add(k);
      const s = this.data.schedules[k];
      if (!s) fresh.push(c);
      else if (s.due <= now) due.push(c);
      else later.push(c);
    }
    const pick = (arr) => (shuffle ? [...arr].sort(() => Math.random() - 0.5) : arr);
    let out = [];
    if (onlyDue) out = pick(due).slice(0, size);
    else {
      const reviewTarget = Math.min(due.length, Math.max(1, Math.round(size * 0.4)));
      out = pick(due).slice(0, reviewTarget);
      out = out.concat(pick(fresh).slice(0, Math.max(0, size - out.length)));
      if (out.length < size) out = out.concat(pick(later).slice(0, size - out.length));
    }
    return out.slice(0, size);
  }

  dueCount() {
    const now = Date.now();
    return Object.values(this.data.schedules).filter((s) => s.due <= now).length;
  }

  masteredCount() {
    return Object.values(this.data.schedules).filter((s) => s.interval >= 21).length;
  }

  learnedCount() {
    return Object.keys(this.data.schedules).length;
  }

  today() {
    return this.data.daily[todayKey()] || { new: 0, review: 0, know: 0, fuzzy: 0, unknown: 0, sessions: 0 };
  }

  streak() {
    let n = 0;
    const d = new Date();
    for (;;) {
      const key = todayKey(d);
      const v = this.data.daily[key];
      if (v && (v.new > 0 || v.review > 0)) {
        n += 1;
        d.setDate(d.getDate() - 1);
      } else break;
    }
    return n;
  }

  addSession() {
    const day = todayKey();
    const d = (this.data.daily[day] = this.data.daily[day] || { new: 0, review: 0, know: 0, fuzzy: 0, unknown: 0, sessions: 0 });
    d.sessions += 1;
    this.persist();
  }

  mergeDailyNote(words, source, { durationMs = 0, countSession = false } = {}) {
    if (!words.length) return null;
    const date = todayKey();
    const id = `daily-${date}`;
    const existing = this.data.notes.find((n) => n.id === id);
    const map = new Map((existing ? existing.words : []).map((w) => [w.w, { ...w }]));
    for (const w of words) map.set(w.w, { ...w });
    const merged = [...map.values()];
    const known = merged.filter((w) => w.st === 2).length;
    const fuzzy = merged.filter((w) => w.st === 1).length;
    const unknown = merged.filter((w) => w.st === 0).length;
    const sessions = (existing ? existing.sessions || 0 : 0) + (countSession ? 1 : 0);
    const d = new Date();
    const note = {
      id,
      date,
      createdAt: existing ? existing.createdAt : Date.now(),
      updatedAt: Date.now(),
      title: `今日单词笔记 · ${d.getMonth() + 1}月${d.getDate()}日`,
      sourceName: `今日学习 · ${sessions} 组`,
      sourceType: 'daily',
      sessions,
      durationMs: (existing ? existing.durationMs || 0 : 0) + durationMs,
      stats: { total: merged.length, known, fuzzy, unknown },
      words: merged,
    };
    if (existing) this.data.notes = this.data.notes.filter((n) => n.id !== id);
    this.data.notes.unshift(note);
    if (this.data.notes.length > 100) this.data.notes.length = 100;
    this.persist();
    return note;
  }

  addSessionNote(words, source, durationMs = 0) {
    if (!words.length) return null;
    const known = words.filter((w) => w.st === 2).length;
    const fuzzy = words.filter((w) => w.st === 1).length;
    const unknown = words.filter((w) => w.st === 0).length;
    const note = {
      id: 'n' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5),
      date: todayKey(),
      createdAt: Date.now(),
      updatedAt: Date.now(),
      title: `${source.name} · 单词笔记`,
      sourceName: source.name,
      sourceType: source.type,
      durationMs,
      stats: { total: words.length, known, fuzzy, unknown },
      words,
    };
    this.data.notes.unshift(note);
    if (this.data.notes.length > 100) this.data.notes.length = 100;
    this.persist();
    return note;
  }

  deleteNote(id) {
    this.data.notes = this.data.notes.filter((n) => n.id !== id);
    this.persist(true);
  }

  removeWrong(w) {
    this.data.wrong = this.data.wrong.filter((x) => x.w !== w);
    this.persist(true);
  }

  addCustomBook(name, words) {
    const id = 'u' + Date.now().toString(36);
    const book = { id, name, words, count: words.length, createdAt: Date.now() };
    this.data.customBooks.unshift(book);
    this.persist(true);
    return book;
  }

  customBooks() {
    return this.data.customBooks || [];
  }

  resetProgress() {
    this.data.schedules = {};
    this.data.records = [];
    this.data.wrong = [];
    this.data.daily = {};
    this.data.notes = [];
    this.persist(true);
  }

  exportJSON() {
    return JSON.stringify({ version: 1, exportedAt: Date.now(), data: this.data }, null, 2);
  }

  importJSON(text) {
    const obj = JSON.parse(text);
    const d = obj.data || obj;
    if (!d || typeof d !== 'object' || !d.settings) throw new Error('不是有效的备份文件');
    this.data = {
      ...fresh(),
      ...d,
      settings: { ...DEFAULT_SETTINGS, ...(d.settings || {}) },
    };
    this.persist(true);
  }
}

export const store = new Store();
