let audioContext = null;

function context() {
  if (typeof window === "undefined") return null;
  const AudioCtor = window.AudioContext || window.webkitAudioContext;
  if (!AudioCtor) return null;
  if (!audioContext) audioContext = new AudioCtor();
  if (audioContext.state === "suspended") audioContext.resume().catch(() => {});
  return audioContext;
}

function tone(ctx, { frequency, endFrequency, delay = 0, duration = 0.08, gain = 0.04, type = "sine" }) {
  const start = ctx.currentTime + delay;
  const oscillator = ctx.createOscillator();
  const volume = ctx.createGain();

  oscillator.type = type;
  oscillator.frequency.setValueAtTime(frequency, start);
  if (endFrequency) oscillator.frequency.exponentialRampToValueAtTime(endFrequency, start + duration);

  volume.gain.setValueAtTime(0.0001, start);
  volume.gain.exponentialRampToValueAtTime(gain, start + 0.006);
  volume.gain.exponentialRampToValueAtTime(0.0001, start + duration);

  oscillator.connect(volume);
  volume.connect(ctx.destination);
  oscillator.start(start);
  oscillator.stop(start + duration + 0.03);
}

export function playSound(kind, enabled = true) {
  if (!enabled) return;
  const ctx = context();
  if (!ctx) return;

  try {
    if (kind === "move") {
      tone(ctx, { frequency: 620, endFrequency: 500, duration: 0.06, gain: 0.035, type: "triangle" });
    } else if (kind === "capture") {
      tone(ctx, { frequency: 220, endFrequency: 120, duration: 0.1, gain: 0.05, type: "sine" });
      tone(ctx, { frequency: 90, duration: 0.07, gain: 0.025, type: "triangle" });
    } else if (kind === "check") {
      tone(ctx, { frequency: 780, duration: 0.07, gain: 0.035, type: "triangle" });
      tone(ctx, { frequency: 1040, duration: 0.09, gain: 0.03, type: "triangle", delay: 0.08 });
    } else if (kind === "end") {
      tone(ctx, { frequency: 523, duration: 0.16, gain: 0.03, type: "sine" });
      tone(ctx, { frequency: 659, duration: 0.16, gain: 0.03, type: "sine", delay: 0.04 });
      tone(ctx, { frequency: 784, duration: 0.24, gain: 0.03, type: "sine", delay: 0.08 });
    } else if (kind === "start") {
      tone(ctx, { frequency: 440, duration: 0.07, gain: 0.03, type: "triangle" });
      tone(ctx, { frequency: 660, duration: 0.1, gain: 0.03, type: "triangle", delay: 0.07 });
    }
  } catch {
    // Audio is a nicety; never let it break the game.
  }
}
