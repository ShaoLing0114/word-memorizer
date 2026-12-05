class TTS {
  constructor() {
    this.audio = null;
    this.cache = new Map();
    this.voices = [];
    this.listeners = [];
    this.loadVoices();
    if (window.speechSynthesis) {
      window.speechSynthesis.onvoiceschanged = () => {
        this.loadVoices();
        this.listeners.forEach((fn) => {
          try { fn(this.voices); } catch (e) {}
        });
      };
    }
  }

  loadVoices() {
    try {
      this.voices = window.speechSynthesis ? window.speechSynthesis.getVoices() : [];
    } catch (e) {
      this.voices = [];
    }
    return this.voices;
  }

  refreshVoices() {
    return this.loadVoices();
  }

  onVoicesChanged(fn) {
    this.listeners.push(fn);
  }

  englishVoices() {
    return this.loadVoices().filter((v) => /^en(-|_)/i.test(v.lang));
  }

  selectedVoice() {
    const s = (window.__store && window.__store.settings) || {};
    if (!s.voiceURI) return null;
    const v = this.loadVoices().find((x) => x.voiceURI === s.voiceURI) || null;
    return v && /^en(-|_)/i.test(v.lang) ? v : null;
  }

  defaultVoice() {
    const vs = this.englishVoices();
    return vs.find((v) => /en-GB/i.test(v.lang)) || vs[0] || null;
  }

  systemSpeak(text, rate = 1) {
    if (!window.speechSynthesis) return false;
    const u = new SpeechSynthesisUtterance(text);
    const selected = this.selectedVoice();
    if (selected) {
      u.voice = selected;
      u.lang = selected.lang;
    } else {
      const en = this.englishVoices();
      if (!en.length) return false;
      // 跟随系统默认：不指定具体 voice，让系统决定用哪个声音；
      // 如果系统默认是英语，就沿用它的语言；否则用英式英语。
      const all = this.loadVoices();
      const sys = all[0];
      u.lang = sys && /^en(-|_)/i.test(sys.lang) ? sys.lang : 'en-GB';
    }
    u.rate = rate;
    u.pitch = 1;
    window.speechSynthesis.cancel();
    window.speechSynthesis.speak(u);
    return true;
  }

  stop() {
    try {
      window.speechSynthesis && window.speechSynthesis.cancel();
    } catch (e) {}
    if (this.audio) {
      this.audio.pause();
      this.audio = null;
    }
  }

  playUrl(url, rate = 1) {
    return new Promise((resolve, reject) => {
      try {
        const a = new Audio(url);
        a.playbackRate = rate;
        a.preservesPitch = true;
        this.audio = a;
        a.onended = () => resolve(true);
        a.onerror = () => reject(new Error('音频加载失败'));
        a.play().then(() => {}).catch(reject);
      } catch (e) {
        reject(e);
      }
    });
  }

  hasEnglishVoice() {
    return this.englishVoices().length > 0;
  }

  async speak(text, { word = false, rate = 1 } = {}) {
    if (!text) return false;
    const mode = storeMode();
    if (mode === 'online' && word) {
      const key = text.toLowerCase();
      const url = this.cache.get(key) || `https://dict.youdao.com/dictvoice?audio=${encodeURIComponent(text)}&type=1`;
      this.cache.set(key, url);
      try {
        await this.playUrl(url, rate);
        return true;
      } catch (e) {
        // 在线失败时回退系统语音
      }
    }
    if (!this.systemSpeak(text, rate)) {
      // 系统没有英语语音时，单词仍尝试在线发音
      if (word) {
        try {
          await this.playUrl(`https://dict.youdao.com/dictvoice?audio=${encodeURIComponent(text)}&type=1`, rate);
          return true;
        } catch (e) {}
      }
      return false;
    }
    return true;
  }
}

function storeMode() {
  try {
    return (window.__store && window.__store.settings.ttsMode) || 'system';
  } catch (e) {
    return 'system';
  }
}

export const tts = new TTS();
