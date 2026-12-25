import { DJ_VOLUME_DEFAULT, type DjSound, type StageServerPayload } from "@tik-live/shared";
import { hold } from "./synth";

/**
 * The show's music on the stage (ADR-0055): recorded tracks streamed with
 * media elements, two decks crossfading into each other, routed through
 * WebAudio into the AudioEngine's mix (after the speech analyser, so they
 * never move the mouth; before volume, mute and the broadcast tap, so OBS
 * and the cloud broadcast carry them). The server says which track plays and
 * from where; the deck follows, and says what is really heard: a file that
 * fails is loaded again, and one that keeps failing is reported so the server
 * moves on instead of leaving the show silent.
 *
 * Wiring (engine.ts):
 *
 *   this.dj = new DjDeck(this.audio, { onSound: () => sendTelemetry() });
 *   apply(message) { if (message.t === "dj") this.dj.handle(message); }
 *   frame:   this.dj.nowPlaying();   // { title, credit, endsAt } (one reused object) or null
 *            this.dj.bands(out);     // the music's spectrum
 *   destroy: this.dj.destroy();      // before this.audio.destroy()
 *
 * Tracks come from different masters, so each deck slowly levels its own to
 * the same loudness. All of it ducks under speech (to 30%). While the stage
 * is muted (a dashboard preview) nothing streams, and it catches up to where
 * the track is once it's unmuted.
 */
export interface DjHost {
  /** Where music joins the mix (AudioEngine.mixInput); null without WebAudio. */
  mixInput(): { context: BaseAudioContext; node: AudioNode } | null;
  readonly speaking?: boolean;
  readonly isMuted?: boolean;
}

/** The parts of HTMLAudioElement the deck uses (tests pass a fake). */
export interface DjMedia {
  src: string;
  preload: string;
  currentTime: number;
  readonly paused: boolean;
  readonly ended: boolean;
  /** Set once the file failed to load or decode. `play()` rejects then, but `paused` stays false. */
  readonly error: unknown;
  play(): Promise<void>;
  pause(): void;
  removeAttribute(name: "src"): void;
  load(): void;
  addEventListener(type: "loadedmetadata", listener: () => void, options?: { once?: boolean }): void;
}

export interface DjDeckOptions {
  /** What's heard changed (see `sound`). */
  onSound?: () => void;
  /** Makes a media element. Default `new Audio()`. */
  createMedia?: () => DjMedia;
  /** Routes a media element into WebAudio. Default `ctx.createMediaElementSource`. */
  connectMedia?: (ctx: BaseAudioContext, media: DjMedia) => AudioNode;
  /** Clock in ms. Default performance.now. */
  now?: () => number;
  /** Runs `fn` every `ms`; returns a canceller. Default setInterval. */
  every?: (fn: () => void, ms: number) => () => void;
}

type DjMessage = Extract<StageServerPayload, { t: "dj" }>;

interface Deck {
  media: DjMedia;
  /** The crossfade. */
  gain: GainNode;
  /** Levels this track to the others. */
  trim: GainNode;
  meter: AnalyserNode;
  /** The track's mean square so far, and how many readings it rests on. */
  power: number;
  readings: number;
  /** The track's URL this deck holds, playing or preloaded. */
  url: string;
}

interface Current {
  deck: Deck;
  id: string;
  title: string;
  credit: string;
  seconds: number;
  /** Where in the track it was (seconds) at `at` (ms on the `now` clock). */
  offset: number;
  at: number;
  /** Loads that failed in a row, and when to try again. */
  failures: number;
  retryAt: number;
  /** The browser refused to start sound without a click. */
  refused: boolean;
  /** The media's position when it last moved, and when that was: a file that stops moving is silent. */
  heardAt: number;
  movedAt: number;
  /** Times it moved forward since it was last started. The first can be a seek; from the second on it's sound. */
  steps: number;
}

/** Recorded masters are loud: this sits the DJ under the voice even before ducking. */
const DJ_GAIN = 0.32;
const DUCK = 0.3;
/** The creator's volume, 0 to 100, as a gain: squared, so the slider moves as evenly as the ear hears. */
const volumeGain = (volume: number) => (volume / 100) ** 2;
const CROSSFADE_S = 3;
const FADE_IN_S = 0.8;
const STOP_FADE_S = 1.5;
const TICK_MS = 250;
/** A stage this far off the server's position seeks back in line. */
const DRIFT_S = 3;
/** A deck that should be playing and isn't (autoplay blocked, a failed file) is retried this often. */
const RETRY_MS = 2_000;
/** This many failed loads in a row and the track is reported as failed. It's still retried. */
const MAX_FAILURES = 3;
/** Not moving for this long means it's loading; for the second, that the load is stuck and has to start over. */
const WAITING_MS = 1_500;
const STUCK_MS = 12_000;
/** Loudness every track is leveled to (RMS, before DJ_GAIN), and how far the leveler may go. */
const TARGET_RMS = 0.2;
const TRIM_MIN = 0.5;
const TRIM_MAX = 1.8;
/** Below this it's a pause in the music, not a quiet track. */
const SILENT_RMS = 0.01;
/** Readings (four a second) before the leveler acts, and the share each new one has after that. */
const TRIM_AFTER = 4;
const TRIM_SHARE = 0.025;

export class DjDeck {
  private ctx: BaseAudioContext | null = null;
  private decks: [Deck, Deck] | null = null;
  private duck: GainNode | null = null;
  /** After everything that measures the music, so its bars on stage move the same at any volume. */
  private level: GainNode | null = null;
  private volume = DJ_VOLUME_DEFAULT;
  private analyser: AnalyserNode | null = null;
  private nodes: AudioNode[] = [];
  private current: Current | null = null;
  /** Decks fading out, with when to pause them (seconds on the audio clock). */
  private readonly fading: Array<{ deck: Deck; until: number }> = [];
  private next: string | null = null;
  private cancel: (() => void) | null = null;
  private ducked = false;
  private suspended = false;
  private heard: DjSound | null = null;
  private readonly samples = new Float32Array(1024);
  private readonly spectrum = new Uint8Array(256);
  private readonly playing = { title: "", credit: "", endsAt: 0 };
  private readonly now: () => number;
  private readonly every: (fn: () => void, ms: number) => () => void;
  private readonly createMedia: () => DjMedia;
  private readonly connectMedia: (ctx: BaseAudioContext, media: DjMedia) => AudioNode;

  constructor(
    private readonly host: DjHost,
    private readonly options: DjDeckOptions = {},
  ) {
    this.now = options.now ?? (() => performance.now());
    this.every =
      options.every ??
      ((fn, ms) => {
        const id = setInterval(fn, ms);
        return () => clearInterval(id);
      });
    this.createMedia = options.createMedia ?? (() => new Audio() as DjMedia);
    this.connectMedia = options.connectMedia ?? ((ctx, media) => (ctx as AudioContext).createMediaElementSource(media as HTMLMediaElement));
  }

  /** Takes the stage's `dj` messages; returns false for anything else. */
  handle(message: StageServerPayload): boolean {
    if (message.t !== "dj") return false;
    if (message.volume !== undefined && message.volume !== this.volume) {
      this.volume = message.volume;
      this.setGain(this.level, volumeGain(this.volume), 0.1);
    }
    if (message.track) this.play(message);
    else this.stop();
    return true;
  }

  /** What's heard of the track that's on, or null when there's none (or the stage is muted). */
  sound(): { id: string; sound: DjSound } | null {
    return this.current && this.heard ? { id: this.current.id, sound: this.heard } : null;
  }

  /** The track playing, its credit and when it ends (ms on the `now` clock); one reused object. Null when nothing sounds. */
  nowPlaying(): { title: string; credit: string; endsAt: number } | null {
    const c = this.current;
    if (!c || this.heard === "failed" || this.heard === "ended") return null;
    this.playing.title = c.title;
    this.playing.credit = c.credit;
    this.playing.endsAt = this.now() + Math.max(0, c.seconds - this.position(c)) * 1000;
    return this.playing;
  }

  /** Fills `out` with the DJ's spectrum in out.length log-spaced bands, 0..1. Doesn't allocate. */
  bands(out: Float32Array): Float32Array {
    const analyser = this.analyser;
    if (!analyser) return out.fill(0);
    analyser.getByteFrequencyData(this.spectrum);
    const bins = this.spectrum.length;
    const n = out.length;
    for (let b = 0; b < n; b++) {
      const from = Math.floor(bins ** (b / n));
      const to = Math.max(from + 1, Math.floor(bins ** ((b + 1) / n)));
      let sum = 0;
      for (let i = from; i < to; i++) sum += this.spectrum[i] as number;
      out[b] = sum / (to - from) / 255;
    }
    return out;
  }

  destroy(): void {
    this.cancel?.();
    this.cancel = null;
    this.current = null;
    this.heard = null;
    this.fading.length = 0;
    for (const deck of this.decks ?? []) release(deck.media);
    for (const node of this.nodes) node.disconnect();
    this.nodes = [];
    this.decks = null;
    this.ctx = null;
  }

  private play(message: DjMessage): void {
    const track = message.track!;
    const offset = (message.offsetMs ?? 0) / 1000;
    if (!this.ensure()) return;
    this.next = message.next ?? null;
    const c = this.current;
    if (c?.id === track.id) {
      // The same track again (a reconnect): stay put unless we drifted.
      if (Math.abs(this.position(c) - offset) > DRIFT_S) {
        c.offset = offset;
        c.at = this.now();
        if (!this.suspended) c.deck.media.currentTime = offset;
      }
      return;
    }
    const decks = this.decks!;
    // The deck that isn't on: it may already hold this track, preloaded.
    const deck = c?.deck === decks[0] ? decks[1] : decks[0];
    this.fading.splice(0, this.fading.length, ...this.fading.filter((f) => f.deck !== deck));
    const t = this.ctx!.currentTime;
    if (c) this.fadeOut(c.deck, t, CROSSFADE_S);
    this.current = { deck, id: track.id, title: track.title, credit: track.credit, seconds: track.seconds, offset, at: this.now(), failures: 0, retryAt: 0, refused: false, heardAt: -1, movedAt: this.now(), steps: 0 };
    hold(deck.gain.gain, t);
    deck.gain.gain.setValueAtTime(0, t);
    deck.gain.gain.linearRampToValueAtTime(1, t + (c ? CROSSFADE_S : FADE_IN_S));
    // Preloaded already, unless that failed: a media element with an error never plays again by itself.
    if (deck.url !== track.url || deck.media.error) this.load(deck, track.url);
    if (!this.suspended) this.start(this.current);
    this.run();
    this.setHeard();
  }

  private stop(): void {
    const c = this.current;
    if (!c || !this.ctx) return;
    this.current = null;
    this.next = null;
    this.heard = null;
    this.fadeOut(c.deck, this.ctx.currentTime, STOP_FADE_S);
  }

  /** Seconds into the current track right now, by the server's account. */
  private position(c: Current): number {
    return c.offset + (this.now() - c.at) / 1000;
  }

  /** Starts a deck where the track should be by now (once its metadata is in, if it isn't yet). */
  private start(c: Current): void {
    const media = c.deck.media;
    media.preload = "auto";
    const seek = () => {
      if (this.current !== c) return;
      const at = this.position(c);
      // A fresh track starts from the top; only catching up seeks in.
      if (at > 1) media.currentTime = Math.min(at, Math.max(0, c.seconds - 1));
    };
    seek();
    media.addEventListener("loadedmetadata", seek, { once: true });
    c.retryAt = this.now() + RETRY_MS;
    c.movedAt = this.now();
    c.heardAt = -1;
    c.steps = 0;
    media.play().then(
      () => {
        c.refused = false;
      },
      (err: unknown) => {
        // Blocked until someone clicks (a normal browser tab), or the file failed: the tick tries again.
        c.refused = (err as { name?: string } | null)?.name === "NotAllowedError";
      },
    );
  }

  private load(deck: Deck, url: string): void {
    deck.url = url;
    deck.power = 0;
    deck.readings = 0;
    this.setGain(deck.trim, 1, 0.01);
    deck.media.src = url;
  }

  /** Keeps the track sounding: starts what's paused, loads again what failed or got stuck. */
  private keepPlaying(c: Current): void {
    const media = c.deck.media;
    const now = this.now();
    if (media.currentTime !== c.heardAt) {
      if (c.heardAt >= 0 && media.currentTime > c.heardAt && !media.error && !media.paused) c.steps += 1;
      c.heardAt = media.currentTime;
      c.movedAt = now;
      if (c.steps >= 2) c.failures = 0;
    }
    if (media.ended) return;
    // Nothing moves while the browser holds the sound back: that's no fault of the file.
    if (this.locked()) c.movedAt = now;
    if (now < c.retryAt) return;
    const stuck = !media.paused && now - c.movedAt >= STUCK_MS;
    if (media.error || stuck) {
      c.failures += 1;
      this.load(c.deck, c.deck.url);
      this.start(c);
    } else if (media.paused) {
      this.start(c);
    }
  }

  private locked(): boolean {
    return (this.ctx as AudioContext | null)?.state === "suspended";
  }

  private setHeard(): void {
    const c = this.current;
    const heard = !c || this.suspended ? null : this.hears(c);
    if (heard === this.heard) return;
    this.heard = heard;
    this.options.onSound?.();
  }

  private hears(c: Current): DjSound {
    const media = c.deck.media;
    if (media.ended) return "ended";
    if (c.failures >= MAX_FAILURES) return "failed";
    if (this.locked() || c.refused) return "blocked";
    if (media.error || media.paused || c.steps < 2 || this.now() - c.movedAt >= WAITING_MS) return "loading";
    return "playing";
  }

  /** Reads how loud the track is and eases its trim toward the common level. */
  private levelOut(deck: Deck): void {
    deck.meter.getFloatTimeDomainData(this.samples);
    let sum = 0;
    for (let i = 0; i < this.samples.length; i++) sum += (this.samples[i] as number) ** 2;
    const power = sum / this.samples.length;
    if (power < SILENT_RMS ** 2) return;
    deck.readings += 1;
    deck.power += (power - deck.power) * Math.max(TRIM_SHARE, 1 / deck.readings);
    if (deck.readings < TRIM_AFTER) return;
    this.setGain(deck.trim, Math.max(TRIM_MIN, Math.min(TRIM_MAX, TARGET_RMS / Math.sqrt(deck.power))), 1);
  }

  private fadeOut(deck: Deck, t: number, seconds: number): void {
    hold(deck.gain.gain, t);
    deck.gain.gain.linearRampToValueAtTime(0, t + seconds);
    this.fading.push({ deck, until: t + seconds + 0.1 });
  }

  private ensure(): boolean {
    const input = this.host.mixInput();
    if (!input) return false;
    if (this.ctx === input.context && this.decks) return true;
    this.destroy();
    const ctx = input.context;
    const gain = (value: number) => {
      const node = ctx.createGain();
      node.gain.value = value;
      return node;
    };
    const bus = gain(DJ_GAIN);
    const compressor = ctx.createDynamicsCompressor();
    compressor.threshold.value = -14;
    compressor.knee.value = 10;
    compressor.ratio.value = 4;
    compressor.attack.value = 0.005;
    compressor.release.value = 0.2;
    const analyser = ctx.createAnalyser();
    analyser.fftSize = 512;
    analyser.smoothingTimeConstant = 0.6;
    const duck = gain(1);
    const level = gain(volumeGain(this.volume));
    bus.connect(compressor).connect(analyser).connect(duck).connect(level).connect(input.node);
    const deck = (): Deck => {
      const media = this.createMedia();
      media.preload = "auto";
      const g = gain(0);
      const trim = gain(1);
      const meter = ctx.createAnalyser();
      meter.fftSize = 1024;
      const source = this.connectMedia(ctx, media);
      source.connect(g).connect(trim).connect(bus);
      source.connect(meter);
      this.nodes.push(source, g, trim, meter);
      return { media, gain: g, trim, meter, power: 0, readings: 0, url: "" };
    };
    this.decks = [deck(), deck()];
    this.nodes.push(bus, compressor, analyser, duck, level);
    this.ctx = ctx;
    this.duck = duck;
    this.level = level;
    this.analyser = analyser;
    this.ducked = false;
    return true;
  }

  private run(): void {
    if (this.cancel) return;
    this.cancel = this.every(this.tick, TICK_MS);
  }

  private setGain(node: GainNode | null, value: number, tau: number): void {
    if (!node || !this.ctx) return;
    const t = this.ctx.currentTime;
    hold(node.gain, t);
    node.gain.setTargetAtTime(value, t, tau);
  }

  private readonly tick = (): void => {
    const ctx = this.ctx;
    if (!ctx || !this.decks) return;
    const t = ctx.currentTime;
    const speaking = this.host.speaking === true;
    if (speaking !== this.ducked) {
      this.ducked = speaking;
      this.setGain(this.duck, speaking ? DUCK : 1, speaking ? 0.04 : 0.15);
    }
    // Muted (a preview): stop streaming; unmuted again, pick the track up where it is now.
    const suspended = this.host.isMuted === true;
    if (suspended !== this.suspended) {
      this.suspended = suspended;
      if (suspended) for (const deck of this.decks) deck.media.pause();
      else if (this.current) this.start(this.current);
    }
    const c = this.current;
    if (c && !this.suspended) {
      this.keepPlaying(c);
      this.levelOut(c.deck);
    }
    this.setHeard();
    for (let i = this.fading.length - 1; i >= 0; i--) {
      const f = this.fading[i] as { deck: Deck; until: number };
      if (t < f.until) continue;
      this.fading.splice(i, 1);
      if (f.deck === this.current?.deck) continue;
      f.deck.media.pause();
      // The free deck starts loading the next track, so the crossfade doesn't wait on the network.
      if (this.next && !this.suspended && f.deck.url !== this.next) {
        this.load(f.deck, this.next);
        f.deck.media.preload = "auto";
      }
    }
    if (!this.current && this.fading.length === 0) {
      this.cancel?.();
      this.cancel = null;
    }
  };
}

function release(media: DjMedia): void {
  media.pause();
  media.removeAttribute("src");
  media.load();
}
