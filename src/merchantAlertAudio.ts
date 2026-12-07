import { Capacitor, registerPlugin } from '@capacitor/core';

export type MerchantAlertType = 'salon_booking' | 'salon_booking_cancelled' | 'product_list';

type AeVoiceAlertNative = {
  speak(options: { text: string; chime?: boolean }): Promise<{ spoken: boolean }>;
};

const AeVoiceAlert = registerPlugin<AeVoiceAlertNative>('AeVoiceAlert');
const VOICE_PREF_KEY = 'ae_merchant_voice_alerts';

let sharedAudioCtx: AudioContext | null = null;
let unlockBound = false;
const recentlyAlerted = new Map<string, number>();

export function isVoiceAlertsEnabled(): boolean {
  try {
    return localStorage.getItem(VOICE_PREF_KEY) !== '0';
  } catch {
    return true;
  }
}

export function setVoiceAlertsEnabled(enabled: boolean): void {
  try {
    localStorage.setItem(VOICE_PREF_KEY, enabled ? '1' : '0');
  } catch {
    /* ignore storage limits */
  }
}

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Ctx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctx) return null;
  if (!sharedAudioCtx) {
    try {
      sharedAudioCtx = new Ctx();
    } catch {
      return null;
    }
  }
  return sharedAudioCtx;
}

export function setupMerchantAudioUnlock(): void {
  if (typeof window === 'undefined' || unlockBound) return;
  unlockBound = true;
  const unlock = () => {
    const ctx = getAudioContext();
    if (ctx && ctx.state === 'suspended') {
      void ctx.resume().catch(() => {});
    }
  };
  window.addEventListener('pointerdown', unlock, { passive: true });
  window.addEventListener('keydown', unlock, { passive: true });
}

function playWebChime(type: MerchantAlertType): Promise<void> {
  return new Promise((resolve) => {
    const ctx = getAudioContext();
    if (!ctx) {
      resolve();
      return;
    }
    const run = () => {
      try {
        const now = ctx.currentTime;
        const notes = type === 'salon_booking_cancelled' ? [880, 659.25, 523.25] : [659.25, 880, 1046.5];
        notes.forEach((freq, idx) => {
          const osc = ctx.createOscillator();
          const gain = ctx.createGain();
          osc.type = 'triangle';
          osc.frequency.setValueAtTime(freq, now + idx * 0.11);
          gain.gain.setValueAtTime(0.0001, now + idx * 0.11);
          gain.gain.exponentialRampToValueAtTime(0.22, now + idx * 0.11 + 0.02);
          gain.gain.exponentialRampToValueAtTime(0.0001, now + idx * 0.11 + 0.24);
          osc.connect(gain);
          gain.connect(ctx.destination);
          osc.start(now + idx * 0.11);
          osc.stop(now + idx * 0.11 + 0.26);
        });
      } catch {
        /* ignore audio gesture rejection */
      }
      window.setTimeout(resolve, 320);
    };
    if (ctx.state === 'suspended') {
      void ctx.resume().then(run).catch(() => resolve());
    } else {
      run();
    }
  });
}

function speakWithWebSpeech(text: string): void {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
  try {
    const synth = window.speechSynthesis;
    synth.cancel();
    const utterance = new SpeechSynthesisUtterance(text);
    const voices = synth.getVoices?.() || [];
    const preferred =
      voices.find((v) => /en[-_]?IN/i.test(v.lang)) ||
      voices.find((v) => /^en/i.test(v.lang));
    if (preferred) utterance.voice = preferred;
    utterance.lang = preferred?.lang || 'en-IN';
    utterance.rate = 0.98;
    utterance.pitch = 1.02;
    utterance.volume = 1;
    synth.speak(utterance);
  } catch {
    /* ignore speech errors on locked WebViews */
  }
}

export function classifyMerchantAlert(input: {
  eventType?: string | null;
  url?: string | null;
  title?: string | null;
}): MerchantAlertType | null {
  const t = String(input.eventType || '').toLowerCase();
  const u = String(input.url || '').toLowerCase();
  const title = String(input.title || '').toLowerCase();
  if (
    t === 'salon_booking_cancelled' ||
    t === 'booking_cancelled' ||
    title.includes('booking cancelled') ||
    (title.includes('cancelled') && (u.includes('/salon-bookings') || title.includes('booking') || title.includes('slot')))
  ) {
    return 'salon_booking_cancelled';
  }
  if (t === 'salon_booking' || u.includes('/salon-bookings') || title.includes('salon booking')) {
    return 'salon_booking';
  }
  if (
    t === 'product_list' ||
    u.includes('product-lists') ||
    title.includes('product list')
  ) {
    return 'product_list';
  }
  return null;
}

export function buildVoiceAlertMessage(type: MerchantAlertType): string {
  if (type === 'salon_booking_cancelled') {
    return 'A salon slot booking has been cancelled. The time slot is open again. Please check it.';
  }
  if (type === 'salon_booking') {
    return 'You have a new salon booking. Someone booked your account. Please check it.';
  }
  return 'You have a new product list. Please check it.';
}

function pruneOldAlerts(now: number): void {
  for (const [k, ts] of recentlyAlerted.entries()) {
    if (now - ts > 60_000) recentlyAlerted.delete(k);
  }
}

export async function triggerMerchantAlertAudio(opts: {
  type: MerchantAlertType;
  dedupeKey?: string | null;
  forceTest?: boolean;
}): Promise<void> {
  if (!opts.forceTest && !isVoiceAlertsEnabled()) return;

  const now = Date.now();
  pruneOldAlerts(now);
  if (opts.dedupeKey && !opts.forceTest) {
    const key = `${opts.type}:${opts.dedupeKey}`;
    if (recentlyAlerted.has(key)) return;
    recentlyAlerted.set(key, now);
  }

  const text = buildVoiceAlertMessage(opts.type);
  if (Capacitor.isNativePlatform()) {
    try {
      await AeVoiceAlert.speak({ text, chime: true });
      return;
    } catch {
      /* fallback cleanly to web audio + web speech */
    }
  }

  await playWebChime(opts.type);
  speakWithWebSpeech(text);
}
