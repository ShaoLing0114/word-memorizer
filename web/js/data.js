const BASE = '../data';
const cache = new Map();

async function json(path) {
  if (cache.has(path)) return cache.get(path);
  const p = fetch(path).then((r) => {
    if (!r.ok) throw new Error(`加载失败：${path} (${r.status})`);
    return r.json();
  });
  cache.set(path, p);
  try {
    return await p;
  } catch (e) {
    cache.delete(path);
    throw e;
  }
}

let manifestData = null;
let dictData = null;
let dictLoading = null;

export async function loadManifest() {
  if (!manifestData) manifestData = await json(`${BASE}/manifest.json`);
  return manifestData;
}

export function manifest() {
  return manifestData || { books: [], exam: [], versions: [] };
}

export async function getBook(id) {
  return json(`${BASE}/books/${encodeURIComponent(id)}.json`);
}

export async function loadDict() {
  if (dictData) return dictData;
  if (!dictLoading) {
    dictLoading = json(`${BASE}/dict.json`).then((d) => {
      dictData = d;
      return d;
    }).finally(() => { dictLoading = null; });
  }
  return dictLoading;
}

export function dict() {
  return dictData || {};
}

export function lookup(w) {
  if (!dictData || !w) return null;
  return dictData[String(w).toLowerCase()] || null;
}

export async function getExam(id) {
  const meta = (manifest().exam || []).find((e) => e.id === id) || { id, name: id, count: 0 };
  const raw = await json(`${BASE}/exam/${encodeURIComponent(id)}.json`);
  const items = raw.words || [];
  const needDict = items.some((w) => typeof w === 'string');
  if (needDict) await loadDict();
  const words = items.map((w) => {
    const key = typeof w === 'string' ? w : w.w;
    const d = needDict ? lookup(key) || [] : [];
    return {
      w: typeof w === 'string' ? w : w.w,
      p: (typeof w === 'object' && w.p) || d[0] || '',
      cn: (typeof w === 'object' && w.cn) || d[1] || '',
      s: (typeof w === 'object' && w.s) || d[3] || [],
    };
  });
  return { ...meta, kind: 'exam', words };
}

export async function searchWords(q, limit = 40) {
  await loadDict();
  const key = q.trim().toLowerCase();
  if (!key) return [];
  const out = [];
  for (const w of Object.keys(dictData)) {
    if (w === key || w.startsWith(key) || w.includes(key)) {
      const d = dictData[w];
      out.push({ w, p: d[0], cn: d[1], s: d[3] || [] });
      if (out.length >= limit) break;
    }
  }
  return out;
}

export function bookMetaList() {
  return manifest().books || [];
}

export function statusOf(meta) {
  return meta && meta.status ? meta.status : 'new';
}
