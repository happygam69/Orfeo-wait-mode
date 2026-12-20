// ── The wrong-note sound: a soft, muted thud ─────────────────────────────────
// While Orfeo waits (Settings › Practice, "Wrong-note sound"), a key that is
// not one of the waited-for ones plays this instead of its own note. The
// design brief is the opposite of PianoBooster's, whose distorted blast
// punishes the player: this is quiet, low and over in a blink — two sines a
// beat apart with a sub thump under them, all damped within a fifth of a
// second, so it reads as "not that one" without ever sounding like a note
// of the piece or a slap on the wrist. The red key flash stays as the
// visible half of the feedback.
//
// Pure WebAudio on its own small context: it works identically on every
// engine (GM, Samples, Native) and keeps sounding when the engine's own
// output is busy. Volume follows the app's master volume, so a quiet room
// stays a quiet room.

let _ctx: AudioContext | null = null
// E2E and diagnostics (scripts/e2e-waitmode.mjs): how many thuds have
// sounded this session. The headless CI has no audio device to listen to —
// the counter is the observable.
let _plays = 0
export function wrongNoteSoundPlays(): number { return _plays }

if (typeof window !== 'undefined') {
  ;(window as any).__orfeoWrongSounds = () => _plays
}

export function playWrongNoteSound(masterVolume = 1): void {
  _plays++
  try {
    if (typeof AudioContext === 'undefined' && typeof (globalThis as any).webkitAudioContext === 'undefined') return
    if (!_ctx) _ctx = new (AudioContext ?? (globalThis as any).webkitAudioContext)()
    if (!_ctx) return
    if (_ctx.state === 'suspended') _ctx.resume().catch(() => {})
    const t0 = _ctx.currentTime

    // the damped-string thud: two sines a beat apart, a sub thump, all
    // through a lowpass so nothing above a muted growl survives
    const out = _ctx.createGain()
    out.gain.value = Math.max(0, Math.min(1, masterVolume)) * 0.85
    const lp = _ctx.createBiquadFilter()
    lp.type = 'lowpass'
    lp.frequency.value = 520
    lp.Q.value = 0.4
    out.connect(lp)
    lp.connect(_ctx.destination)

    // [frequency, peak, seconds to silence] — the beat pair dies first, the
    // sub thump rings a blink longer, like a felt-damped bass string
    const voices: [number, number, number][] = [
      [98.0, 0.34, 0.16],
      [99.7, 0.28, 0.16],
      [49.0, 0.22, 0.22],
    ]
    for (const [freq, peak, decay] of voices) {
      const o = _ctx.createOscillator()
      o.type = 'sine'
      o.frequency.value = freq
      const g = _ctx.createGain()
      g.gain.setValueAtTime(0.0001, t0)
      g.gain.exponentialRampToValueAtTime(peak, t0 + 0.006)
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + decay)
      o.connect(g)
      g.connect(out)
      o.start(t0)
      o.stop(t0 + decay + 0.03)
    }
  } catch {
    // no audio at all (a test runner, a headless CI) — the red flash still
    // says what was wrong
  }
}
