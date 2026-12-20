// ── Wait mode runtime: pause at the next practised note, resume when played ──
// While a song plays with Wait Mode on, the playback clock is watched for
// the next wait point (utils/waitMode.ts); when it is WAIT_LEAD_SEC away the
// song pauses, the keys it wants glow and pulse on the keyboard, and every
// key the player presses is checked — on a MIDI keyboard (useMidiInput
// feeds note-ons here) or on the on-screen one (Keyboard.tsx feeds clicks).
// The practised part is muted in the app's playback (you are playing it),
// so what you hear when you press is your own playing over the rest of the
// arrangement. Wrong keys flash red, so it is always visible what is being
// pressed and what is still missing.
//
// Pausing and resuming go through the store's normal playbackState, so all
// three sound engines behave exactly as for the Pause button; on resume the
// GM engine picks up the player pre-parsed at pause time (__orfeoPrepareStart,
// the count-in's trick), which keeps the gap after a correct key short.

import { useEffect } from 'react'
import { useStore } from '../store'
import { NES } from '../utils/noteEditorState'
import { pushHitEffect } from '../utils/hitEffectQueue'
import { getNoteLabel } from '../utils/noteNames'
import {
  buildWaitPoints, waitTargetKeys, waitSatisfied, armPastPoint,
  computeWaitFollow, setWaitFollow, resetWaitFollow, setWaitJumpFrom,
  earlyWaitPoint, nextWaitPoint, waitPointDue, clampArmTime, wrongNoteInsteadOfSound,
  WAIT_LEAD_SEC, WAIT_CLICK_HOLD_MS, WAIT_WRONG_FLASH_MS,
  type WaitPoint,
} from '../utils/waitMode'
import { playWrongNoteSound } from '../utils/wrongNoteSound'

// The point already advanced past (null = none this run). Points at or
// before it are never waited for again until the playhead is moved back to
// them — a seek, the loop region starting over, or a new song. Wherever the
// playhead arrives from outside (Wait Mode switched on mid-song, a scrub, a
// skip, a count-in placing it), it is re-armed to there first (armFrom), so
// the run always waits for the first point still AHEAD of the playhead —
// never for one behind it, which would rewind the song to its start.
let _advancedPast: number | null = null
// A resume settles for a moment: the clock briefly reads the paused player's
// frozen position, then the rebuilt player's, which can wobble either way by
// a frame or two. That wobble is no seek — no re-arming from it (it could
// re-arm onto the point just played and lock the run into waiting twice).
let _settleUntil = 0
// Target keys that currently count as held: a real key until its note-off
// (Infinity), a mouse click for its hold window. 'All together' reads it,
// 'any' just needs one.
const _live = new Map<number, number>()
// Wrong-key flashes keep their own timers, as lightKey() does elsewhere
const _wrongTimers = new Map<number, ReturnType<typeof setTimeout>>()
// The player's own pace: the wait point they last advanced (song seconds)
// and when (wall clock). Each press-to-press interval is compared with the
// sheet's own time between those notes to set the follow ratio the next
// stretch of accompaniment plays at (utils/waitMode.ts, "Follow my pace").
// Null after a re-arm — pace history across a seek or a scope change is
// nonsense.
let _lastPress: { pointTime: number; wallMs: number } | null = null
// The wait points of the song, rebuilt only when the song or the roll
// (mute/solo/eye) or the scope changes — same caching shape as Step Through
let _points: { midi: unknown; sig: string; scope: string; points: WaitPoint[] } | null = null

function activeMidi(): any {
  return (NES.dirty && NES.editMidi) ? NES.editMidi : useStore.getState().midi
}

function shownSignature(): string {
  return useStore.getState().tracks.map(t => (t.muted ? 'm' : t.solo ? 's' : '.') + (t.visible ? 'v' : 'h')).join('')
}

function points(): WaitPoint[] {
  const s = useStore.getState()
  const midi = activeMidi()
  const sig = shownSignature()
  if (!_points || _points.midi !== midi || _points.sig !== sig || _points.scope !== s.waitScope) {
    _points = { midi, sig, scope: s.waitScope, points: buildWaitPoints(midi, s.tracks, s.waitScope) }
  }
  return _points.points
}

// ── Re-arm to wherever the playhead is ──────────────────────────────────────
// Everything at or before the playhead is history (see armPastPoint); the
// next point ahead of it is what the run waits for next.
function armFrom(timeSec: number, clamped = false): void {
  logWait(clamped ? 'arm-clamped' : 'arm', useStore.getState().currentTime, null, { to: timeSec })
  _advancedPast = armPastPoint(points(), timeSec)
  _lastPress = null
  // Mid-playback (a loop wrap, a skip the clock walked to on its own) the
  // engines keep the pace the running schedule was built with — resetting
  // here would speed the store clock away from the audio. Paused or stopped
  // (the scrub-and-play flow) the rebuild that follows reads the reset.
  if (useStore.getState().playbackState !== 'playing') resetWaitFollow()
}

function clearWaitState(extra: Partial<Record<string, unknown>> = {}) {
  _live.clear()
  _lastPress = null
  resetWaitFollow()
  useStore.setState({ waitPausedAt: null, waitTargetKeys: new Set<number>(), waitHitKeys: new Set<number>(), ...extra })
}

// ── A small rolling diary of the run, for the E2E checks and bug reports ────
// Every pause, advance and re-arm lands here with where the clock was; the
// probe (__orfeoWaitLog) hands the last stretch of it to a test or a support
// conversation. Purely observational — nothing reads it back.
const _log: { kind: 'pause' | 'early' | 'advance' | 'arm' | 'arm-clamped' | 'wrong'; at: number; point: number | null; to?: number; from?: number }[] = []
function logWait(kind: 'pause' | 'early' | 'advance' | 'arm' | 'arm-clamped' | 'wrong', at: number, point: number | null, extra: { to?: number; from?: number } = {}): void {
  _log.push({ kind, at, point, ...extra })
  if (_log.length > 96) _log.splice(0, _log.length - 96)
}

// ── Pause at a wait point ────────────────────────────────────────────────────
function pauseAt(p: WaitPoint, early = false) {
  const s = useStore.getState()
  // where the music jumps FROM: ≈now for a natural pause, further back when
  // a play-ahead press leapt here — the engines' tail schedulers read it, so
  // the skipped stretch's note-offs and pedal-ups are ended, not left ringing
  logWait(early ? 'early' : 'pause', s.currentTime, p.time, { from: s.currentTime })
  setWaitJumpFrom(s.currentTime)
  _advancedPast = p.time
  _live.clear()
  const targets = new Set(waitTargetKeys(p, s.detectedKey?.transpose ?? 0))
  useStore.setState({
    playbackState: 'paused',
    currentTime: Math.max(0, p.time - WAIT_LEAD_SEC),
    waitPausedAt: p.time,
    waitTargetKeys: targets,
    waitHitKeys: new Set<number>(),
  })
  // Pre-parse the GM engine's next player while the player thinks — the
  // count-in's head start, so resuming after a correct key is quick.
  // Delayed a beat so the paused picture (falling notes, pulsing keys)
  // paints first.
  setTimeout(() => { (window as any).__orfeoPrepareStart?.() }, 120)
}

// The same head start for a stretch that is playing rather than waiting: a
// play-ahead press resumes the GM engine at the very moment it lands, with
// no pause ever having happened to parse under. Measured on the demo songs
// the SMF build costs 11–40 ms of main-thread time — a hair the running
// audio never notices.
function schedulePrepare() {
  setTimeout(() => { (window as any).__orfeoPrepareStart?.() }, 120)
}

// ── Resume: the practised group was played ───────────────────────────────────
// `pressed` — a real key or click advanced it (the only thing that counts
// for pacing; the strictness-change path below is a settings act, not a
// beat in the player's tempo).
function advance(pressed: boolean) {
  const s = useStore.getState()
  const pTime = s.waitPausedAt
  logWait('advance', s.currentTime, pTime)
  if (pressed && pTime != null) {
    const now = performance.now()
    if (s.waitFollowPace && _lastPress) {
      const ratio = s.originalBpm > 0 ? s.bpm / s.originalBpm : 1
      const sheetGapSec = (pTime - _lastPress.pointTime) / ratio   // wall time at the chosen tempo
      // the clamps are the player's own (Settings › Practice) — a raised
      // floor keeps the accompaniment from dragging while they search
      setWaitFollow(computeWaitFollow(sheetGapSec, (now - _lastPress.wallMs) / 1000, s.waitFollowMin, s.waitFollowMax))
    } else if (!s.waitFollowPace) {
      resetWaitFollow()   // the toggle went off mid-run: back to tempo on the next advance
    }
    _lastPress = { pointTime: pTime, wallMs: now }
  }
  _live.clear()
  _settleUntil = performance.now() + 250
  useStore.setState({
    playbackState: 'playing',
    waitPausedAt: null,
    waitTargetKeys: new Set<number>(),
    waitHitKeys: new Set<number>(),
  })
  // The stretch now playing ends at another pause — or sooner, at a
  // play-ahead press that turns it into an instant advance. Have the GM
  // engine's next player parsed ahead of it (schedulePrepare above).
  schedulePrepare()
}

function liveNow(): (key: number) => boolean {
  const now = performance.now()
  for (const [k, until] of _live) if (until !== Infinity && until <= now) _live.delete(k)
  return k => _live.has(k)
}

// ── A wrong press: red, so it is seen what is being pressed ──────────────────
const WRONG_COLOR = 'var(--status-error)'
function flashWrong(key: number) {
  logWait('wrong', useStore.getState().currentTime, null)
  const { activeKeys, activeKeyColors } = useStore.getState()
  const nk = new Set(activeKeys); nk.add(key)
  const nc = new Map(activeKeyColors); nc.set(key, WRONG_COLOR)
  useStore.setState({ activeKeys: nk, activeKeyColors: nc })
  pushHitEffect(key, WRONG_COLOR)
  const existing = _wrongTimers.get(key)
  if (existing) clearTimeout(existing)
  _wrongTimers.set(key, setTimeout(() => {
    _wrongTimers.delete(key)
    const { activeKeys: k, activeKeyColors: c } = useStore.getState()
    // only take our red back — a hardware key or a click may have relit it
    if (c.get(key) === WRONG_COLOR) {
      const nk2 = new Set(k); nk2.delete(key)
      const nc2 = new Map(c); nc2.delete(key)
      useStore.setState({ activeKeys: nk2, activeKeyColors: nc2 })
    }
  }, WAIT_WRONG_FLASH_MS))
}

// ── Play-ahead: the next note's key, pressed before the roll reaches it ──────
// While the run plays towards the next wait point, a press of one of that
// point's keys within the play-ahead window (Settings › Practice) takes the
// song to the note at once — the press IS the beat, no pause, no re-press.
// The wait is entered the ordinary way (pauseAt) and the press itself then
// goes through the same door every other press does, so a single-key point
// or an 'any' chord carries on instantly, while one key of an 'all together'
// chord leaves the wait standing at the chord for the rest of it.
// Everything downstream — the follow-pace measurement, the legato tails,
// the soft resume — is the exact path a pause-and-press already runs.
// Returns true when the wait was entered and the press should be judged
// against it.
function earlyAdvance(note: number): boolean {
  const s = useStore.getState()
  if (!s.waitModeEnabled || s.playbackState !== 'playing') return false
  const p = earlyWaitPoint(points(), _advancedPast, s.currentTime, note, s.detectedKey?.transpose ?? 0, s.waitEarlySec)
  if (!p) return false
  pauseAt(p, true)
  return true
}

// ── A wrong key while Orfeo waits plays the soft thud, not its own note ─────
// Store half of utils/waitMode.ts's wrongNoteInsteadOfSound: the input paths
// (a hardware key in useMidiInput, a click on the on-screen keyboard) ask
// this BEFORE sounding the key, so a wrong press is replaced rather than
// followed — the player hears the mistake, never the wrong note of the
// piece (Settings › Practice, "Wrong-note sound").
export function waitWrongInsteadOfSound(note: number): boolean {
  return wrongNoteInsteadOfSound(useStore.getState(), note)
}

// ── One key pressed while Orfeo waits ───────────────────────────────────────
// Called from useMidiInput (after its own light, so red can win) and from
// Keyboard's click handler. `held` = a real key (counts until released).
export function waitNotePressed(note: number, held: boolean): void {
  let s = useStore.getState()
  if (s.waitPausedAt == null) {
    // Not waiting yet — the press may be a play-ahead for the next note,
    // the roll a beat behind the player. Enter the wait at that point and
    // let the press count through the same door below.
    if (!earlyAdvance(note)) return
    s = useStore.getState()
    if (s.waitPausedAt == null) return   // advanced outright (single key / 'any')
  }
  if (!s.waitTargetKeys.has(note)) { flashWrong(note); return }
  _live.set(note, held ? Infinity : performance.now() + WAIT_CLICK_HOLD_MS)
  const hits = new Set(s.waitHitKeys); hits.add(note)
  useStore.setState({ waitHitKeys: hits })
  if (waitSatisfied(s.waitTargetKeys, liveNow(), s.waitChords)) advance(true)
  else if (!held) {
    // a click's window closes on its own: the key goes back to missing
    setTimeout(() => {
      const st = useStore.getState()
      if (st.waitPausedAt == null) return
      if (!liveNow()(note)) {
        const h = new Set(st.waitHitKeys); h.delete(note)
        useStore.setState({ waitHitKeys: h })
      }
    }, WAIT_CLICK_HOLD_MS)
  }
}

// ── A real key let go while Orfeo waits ─────────────────────────────────────
export function waitNoteReleased(note: number): void {
  if (!_live.has(note)) return
  _live.delete(note)
  const s = useStore.getState()
  if (s.waitPausedAt != null && s.waitChords === 'all' && s.waitTargetKeys.has(note)) {
    const h = new Set(s.waitHitKeys); h.delete(note)
    useStore.setState({ waitHitKeys: h })
  }
}

// ── The clock watcher ────────────────────────────────────────────────────────
export function useWaitMode() {
  useEffect(() => {
    const unsub = useStore.subscribe((s, prev) => {
      // New song: everything known about the wait is void
      if (s.midi !== prev.midi) {
        _advancedPast = null
        if (s.waitPausedAt != null) clearWaitState()
        return
      }
      // Wait Mode switched on: whatever is behind the playhead is history —
      // a run started mid-song waits for the first note still ahead of it,
      // it does not rewind to the song's first note (the reported bug)
      if (s.waitModeEnabled && !prev.waitModeEnabled) {
        armFrom(s.currentTime)
        return
      }
      // Wait Mode switched off: let go — stop waiting, carry on playing
      if (!s.waitModeEnabled && prev.waitModeEnabled) {
        _advancedPast = null
        if (s.waitPausedAt != null) { clearWaitState(); if (s.playbackState === 'paused') useStore.setState({ playbackState: 'playing' }) }
        return
      }
      // The strictness changed while waiting: judge the held keys again
      if (s.waitChords !== prev.waitChords && s.waitPausedAt != null) {
        if (waitSatisfied(s.waitTargetKeys, liveNow(), s.waitChords)) advance(false)
        return
      }
      // The scope changed: whatever is being waited for is stale. Start the
      // gate over from where the playhead really is — the new scope waits
      // only ahead of it (before: it rewound to the first point of the song).
      if (s.waitScope !== prev.waitScope) {
        if (s.waitPausedAt != null) { clearWaitState(); if (s.playbackState === 'paused') useStore.setState({ playbackState: 'playing' }) }
        armFrom(s.currentTime)
        return
      }
      if (!s.waitModeEnabled) return

      // ── The playhead moved, and not by our own pause ────────────────────
      // While playing, only a real jump counts (a seek, a skip, the loop
      // region wrapping, a count-in placing the playhead): the clock's own
      // frame-to-frame walk is no jump. Paused or stopped, the clock never
      // moves on its own, so every move is a scrub or a seek, however
      // small. Our own pauseAt moves the playhead back a touch too (to just
      // before its note) but always changes waitPausedAt in the same breath,
      // so it is excluded here; a resume settles for a moment (_settleUntil)
      // and its wobble is no seek either.
      //
      // A leap the clock made on its own while playing — a stalled frame at
      // a hurried pace can cover a tenth of a second and more in one step,
      // with each play-ahead press rebuilding the engine and re-rendering
      // the roll — must never arm past the note the stretch was heading for:
      // the clamp holds the re-arm at that point, so the pause check below
      // still waits for it (the repeated-notes skip). A deliberate seek is
      // distinguished by its paused blip (seekAndPlay) or its paused state,
      // both of which keep prev.playbackState off 'playing' here and arm to
      // the sought position itself, as ever.
      if (s.currentTime !== prev.currentTime && s.waitPausedAt === prev.waitPausedAt
          && performance.now() > _settleUntil) {
        if (s.playbackState !== 'playing' || Math.abs(s.currentTime - prev.currentTime) > 0.1) {
          if (s.playbackState === 'playing' && prev.playbackState === 'playing'
              && s.currentTime > prev.currentTime) {
            armFrom(clampArmTime(points(), _advancedPast, s.currentTime), true)
          } else {
            armFrom(s.currentTime)
          }
        }
      }

      // Stopped (or the user scrubbed away while paused): the wait is over —
      // and whatever pace the run had, a fresh Play starts at tempo
      if (s.playbackState === 'stopped') {
        _lastPress = null
        resetWaitFollow()
        if (s.waitPausedAt != null) clearWaitState()
        return
      }
      if (s.playbackState === 'paused') {
        if (s.waitPausedAt != null && Math.abs(s.currentTime - (s.waitPausedAt - WAIT_LEAD_SEC)) > 0.3) clearWaitState()
        return
      }
      if (s.playbackState !== 'playing') return

      // A wait still armed while playing can only be the Play button having
      // skipped it (advance() clears its own wait): stop pulsing the keys
      // then — they were never played.
      if (s.waitPausedAt != null) { clearWaitState(); return }

      // Playback just (re)started — a fresh Play, a resume, a seek-and-play,
      // a count-in handing over. The GM engine's next player gets its head
      // start now, so the first play-ahead press of the run resumes as
      // instantly as any other (schedulePrepare).
      if (s.playbackState !== prev.playbackState) schedulePrepare()

      const p = nextWaitPoint(points(), _advancedPast)
      if (p && waitPointDue(p, s.currentTime)) pauseAt(p)
    })
    return unsub
  }, [])
}

// ── E2E probe (scripts/e2e-waitmode.mjs): what a play-ahead press sees ───────
// While the run plays towards its next wait point: that point's time, the
// clock now, the window, and the next note's keys — as keyboard labels
// (the on-screen keys' own aria-labels, "Play <label>") and as numbers.
// Null whenever there is nothing playing towards (not playing, or already
// waiting at the point).
if (typeof window !== 'undefined') {
  ;(window as any).__orfeoWaitProbe = () => {
    const s = useStore.getState()
    if (!s.waitModeEnabled || s.playbackState !== 'playing' || s.waitPausedAt != null) return null
    const p = nextWaitPoint(points(), _advancedPast)
    if (!p) return null
    const keys = waitTargetKeys(p, s.detectedKey?.transpose ?? 0)
    return {
      nextPoint: p.time,
      currentTime: s.currentTime,
      windowSec: s.waitEarlySec,
      keys,
      labels: keys.map(m => getNoteLabel(m, s.noteNaming, s.accidentals)),
    }
  }
  // The run's diary (see logWait above): every pause, play-ahead, advance,
  // wrong press and re-arm of the last stretch, most recent last. E2E reads
  // it to prove no wait point was ever armed past unplayed.
  ;(window as any).__orfeoWaitLog = () => [..._log]
}
