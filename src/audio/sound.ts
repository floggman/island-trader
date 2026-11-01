/** Game audio: CC0 samples from Kenney.nl plus folk music "Northumberland" (CC0). */
const STORAGE_KEY = 'island-trader-audio';
function assetBase(): string {
  const path = window.location.pathname.replace(/index\.html$/, '');
  if (path.endsWith('/2d/') || path.endsWith('/2d')) return '../';
  return './';
}
const BASE = assetBase();

type SfxName =
  | 'click'
  | 'roll'
  | 'build'
  | 'trade'
  | 'steal'
  | 'card'
  | 'toast'
  | 'win'
  | 'start';

const SFX_SRC: Record<SfxName, string> = {
  click: `${BASE}audio/click.ogg`,
  roll: `${BASE}audio/roll.ogg`,
  build: `${BASE}audio/build.ogg`,
  trade: `${BASE}audio/trade.ogg`,
  steal: `${BASE}audio/steal.ogg`,
  card: `${BASE}audio/card.ogg`,
  toast: `${BASE}audio/toast.ogg`,
  win: `${BASE}audio/win.ogg`,
  start: `${BASE}audio/start.ogg`,
};

const MUSIC_CANDIDATES = [`${BASE}audio/music.ogg`, `${BASE}audio/music.mp3`];

interface AudioSettings {
  music: number;
  sfx: number;
}

function loadSettings(): AudioSettings {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<AudioSettings>;
      return {
        music: clamp01(parsed.music ?? 0.35),
        sfx: clamp01(parsed.sfx ?? 0.7),
      };
    }
  } catch {
    /* ignore */
  }
  return { music: 0.35, sfx: 0.7 };
}

function clamp01(n: number): number {
  return Math.min(1, Math.max(0, Number.isFinite(n) ? n : 0));
}

class AudioManager {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private musicGain: GainNode | null = null;
  private sfxGain: GainNode | null = null;
  private musicEl: HTMLAudioElement | null = null;
  private musicNode: MediaElementAudioSourceNode | null = null;
  private buffers = new Map<SfxName, AudioBuffer>();
  private loading: Promise<void> | null = null;
  private musicOn = false;
  private unlocked = false;
  private settings = loadSettings();

  get musicVolume(): number {
    return this.settings.music;
  }

  get sfxVolume(): number {
    return this.settings.sfx;
  }

  setMusicVolume(v: number): void {
    this.settings.music = clamp01(v);
    this.persist();
    if (this.musicGain) this.musicGain.gain.value = this.settings.music;
  }

  setSfxVolume(v: number): void {
    this.settings.sfx = clamp01(v);
    this.persist();
    if (this.sfxGain) this.sfxGain.gain.value = this.settings.sfx;
  }

  private persist(): void {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(this.settings));
    } catch {
      /* ignore */
    }
  }

  async unlock(): Promise<void> {
    this.ensureGraph();
    if (!this.ctx) return;
    if (this.ctx.state === 'suspended') {
      try {
        await this.ctx.resume();
      } catch {
        return;
      }
    }
    this.unlocked = this.ctx.state === 'running';
    if (!this.unlocked) return;
    await this.loadBuffers();
    if (!this.musicOn) this.startMusic();
  }

  private ensureGraph(): void {
    if (this.ctx) return;
    const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!Ctx) return;
    this.ctx = new Ctx();
    this.master = this.ctx.createGain();
    this.master.gain.value = 1;
    this.master.connect(this.ctx.destination);
    this.musicGain = this.ctx.createGain();
    this.musicGain.gain.value = this.settings.music;
    this.musicGain.connect(this.master);
    this.sfxGain = this.ctx.createGain();
    this.sfxGain.gain.value = this.settings.sfx;
    this.sfxGain.connect(this.master);
  }

  private async loadBuffers(): Promise<void> {
    if (this.loading) return this.loading;
    this.loading = (async () => {
      if (!this.ctx) return;
      const entries = Object.entries(SFX_SRC) as Array<[SfxName, string]>;
      await Promise.all(entries.map(async ([name, url]) => {
        if (this.buffers.has(name)) return;
        try {
          const res = await fetch(url);
          const raw = await res.arrayBuffer();
          const buf = await this.ctx!.decodeAudioData(raw.slice(0));
          this.buffers.set(name, buf);
        } catch {
          /* keep playing without this cue */
        }
      }));
    })();
    return this.loading;
  }

  startMusic(): void {
    if (this.settings.music <= 0 || this.musicOn) return;
    this.ensureGraph();
    if (!this.ctx || !this.musicGain) return;
    if (this.ctx.state !== 'running') return;
    this.musicOn = true;
    if (!this.musicEl) {
      const el = new Audio();
      el.loop = true;
      el.preload = 'none';
      el.crossOrigin = 'anonymous';
      let candidate = 0;
      const useNext = () => {
        const src = MUSIC_CANDIDATES[candidate];
        if (!src) return;
        candidate += 1;
        el.src = src;
      };
      el.addEventListener('error', () => {
        if (candidate < MUSIC_CANDIDATES.length) {
          useNext();
          if (this.musicOn) void el.play().catch(() => { this.musicOn = false; });
        }
      });
      useNext();
      this.musicEl = el;
      this.musicNode = this.ctx.createMediaElementSource(el);
      this.musicNode.connect(this.musicGain);
    }
    this.musicEl.currentTime = 0;
    void this.musicEl.play().catch(() => {
      this.musicOn = false;
    });
  }

  stopMusic(): void {
    this.musicOn = false;
    if (this.musicEl) {
      this.musicEl.pause();
      this.musicEl.currentTime = 0;
    }
  }

  play(name: SfxName): void {
    if (!this.unlocked) return;
    this.ensureGraph();
    if (!this.ctx || !this.sfxGain || this.ctx.state !== 'running') return;
    const buf = this.buffers.get(name);
    if (!buf) {
      void this.loadBuffers().then(() => this.playBuffer(name));
      return;
    }
    this.playBuffer(name);
  }

  private playBuffer(name: SfxName): void {
    if (!this.ctx || !this.sfxGain) return;
    const buf = this.buffers.get(name);
    if (!buf) return;
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    src.connect(this.sfxGain);
    src.start();
  }
}

export const audio = new AudioManager();
export type { SfxName };
