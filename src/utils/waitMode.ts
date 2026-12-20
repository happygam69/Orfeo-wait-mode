// ── Wait mode: playback waits for the player to press the right notes ────────
// Like a patient teacher: with Wait Mode on, the song plays along until the
// next note or chord of the part you practise is due, then pauses just above
// the keys until you play it — on your MIDI keyboard or on the on-screen one
// — and carries on. The part you practise is muted in the app's own playback
// (you are the one playing it), everything else keeps accompanying you.
//
// What you practise — the scope — is either everything on the piano roll
// (visible tracks, drums excepted) or one hand (Orfeo's hand assignment tags
// the notes; a track hidden from the roll is never waited for, same rule as
// Step Through). How strict a chord must be satisfied is the chords policy:
// 'any' = one correct key of the group carries on, 'all' = every key of the
// group held together, like playing the file for real.
//
// Pure functions only (utils convention); the runtime lives in
// hooks/useWaitMode.ts and the tests in utils/waitModeTest.ts. ─────────────

import { isShown } from './trackShown'
import { Midi } from '@tonejs/midi'
import type { Hand } from '../types'

export type WaitScope = 'all' | 'right' | 'left'
export type WaitChords = 'any' | 'all'

// How far before a wait point playback pauses — the notes hover just above
// the keys instead of striking them, and the app is safely before the
// accompaniment's notes at that moment too.
export const WAIT_LEAD_SEC = 0.15
// Notes starting this close together form one wait point (Step Through
// groups at CHORD_GRACE_SEC = 0.03; a touch wider here, because a chord
// grabbed by a human player spreads a few ms more than a quantised one).
export const WAIT_GRACE_SEC = 0.06
// A key clicked with the mouse counts as held this long, for the 'all
// together' policy (a real key simply counts until it is released).
export const WAIT_CLICK_HOLD_MS = 1200
// Wrong-key flash length while Orfeo waits
export const WAIT_WRONG_FLASH_MS = 420

export interface WaitNote { midi: number; hand?: Hand }
export interface WaitPoint { time: number; notes: WaitNote[] }

// ── The next point a run waits for ───────────────────────────────────────────
// The first point ahead of the advanced-past marker — what the clock watcher
// pauses at when due, and what an early press (below) may jump to. Null once
// the run is past the last point.
export function nextWaitPoint(points: WaitPoint[], advancedPast: number | null): WaitPoint | null {
  const after = (advancedPast ?? -1) + 1e-4
  for (const p of points) if (p.time > after) return p
  return null
}

// ── Is the wait point due at the playhead? ───────────────────────────────────
// The pause rule of the clock watcher, named: a point pauses the run once its
// start minus the hover lead (WAIT_LEAD_SEC) has reached the playhead, give or
// take a frame (the 0.02 s). The name is load-bearing — a song that starts ON
// its first wait point (the practised hand plays from the very first beat,
// like the right hand of Rondo alla Turca) is due the instant Play is pressed,
// which is what makes the start race below.
export function waitPointDue(p: WaitPoint, atSec: number, leadSec: number = WAIT_LEAD_SEC): boolean {
  return p.time - leadSec <= atSec + 0.02
}

// ── Play-ahead: a correct note pressed before the roll reaches it counts ────
// A player in the groove is a little ahead of the roll — the press used to
// land before the pause did and count for nothing, and the same key had to
// be struck again (and again) once the roll finally arrived. PianoBooster's
// own promise — the accompaniment plays in time with you — needs the press
// itself to be the beat: the next note's key, played this close to it (the
// play-ahead window, song seconds, Settings › Practice; 0 = wait for the
// roll), takes the song straight to that note — the accompaniment picks up
// from there and the stretch after it plays at the pace the press implies.
// A press after the point's own time still counts for a grace moment: the
// clock may simply not have ticked to its pause yet.
//
// The default window is deliberately small: a press is the NEXT note's beat,
// and a window wide enough to reach notes beyond the next one lets a single
// key of a run of same-pitch notes swallow the wrong one — the player plays
// the third C of a C-C-C figure and the run consumes the first (the report:
// "multiple same notes following each other — the window would skip some").
// Half a second covers a player comfortably ahead of the roll without
// reaching past the note the press is for.
export const WAIT_EARLY_SEC = 0.5
// How far past a point's time a press still counts as playing it early —
// the pause fires within a frame or two of its trigger, but a press that
// races it should win.
export const WAIT_EARLY_LATE_SEC = 0.25
export function earlyWaitPoint(
  points: WaitPoint[], advancedPast: number | null, atSec: number, note: number, transpose: number, earlySec: number,
): WaitPoint | null {
  if (!(earlySec > 0)) return null
  const next = nextWaitPoint(points, advancedPast)
  if (!next) return null
  const dist = next.time - atSec
  if (dist > earlySec || dist < -WAIT_EARLY_LATE_SEC) return null
  return waitTargetKeys(next, transpose).includes(note) ? next : null
}

// ── Does this note belong to the part being practised? ────────────────────────
// 'all': every note. 'right'/'left': only notes tagged with that hand —
// non-keyboard tracks are never tagged, so under a hand scope they always
// stay with the accompaniment.
export function waitOwnsNote(note: { hand?: Hand }, scope: WaitScope): boolean {
  if (scope === 'all') return true
  return scope === 'right' ? note.hand === 'R' : note.hand === 'L'
}

// ── Is this track the drum kit? ────────────────────────────────────────────
// Orfeo's parsed copy stamps isDrum on every track; the Note Editor's live
// buffer (a raw @tonejs/midi parse) carries no such field — drums are channel
// 9 there, the same test the strip below and the native engine already use.
// Without it a wait point could land on a hi-hat under scope 'all' ("drums
// never are" would break on the editor path).
export function isDrumTrack(track: { isDrum?: boolean; channel?: number }): boolean {
  return track.isDrum ?? ((track.channel ?? -1) & 0x0f) === 9
}

// ── The wait points of a song: one per moment its practised part has notes ───
// Same shape as Step Through's steps (utils/stepThrough.ts): what the roll
// shows decides — a hidden, muted or soloed-out track is never waited for,
// drums never are (a hi-hat would pause the song on every tick).
export function buildWaitPoints(
  midi: any,
  tracks: { index: number; muted: boolean; solo: boolean; visible: boolean }[],
  scope: WaitScope,
  graceSec: number = WAIT_GRACE_SEC,
): WaitPoint[] {
  const hasSolo = tracks.some(t => t.solo)
  const all: (WaitNote & { time: number })[] = []
  for (const track of midi?.tracks ?? []) {
    if (isDrumTrack(track)) continue
    const ts = tracks.find(t => t.index === track.index)
    if (!ts || !isShown(ts, hasSolo)) continue
    for (const n of track.notes) {
      if (!waitOwnsNote(n, scope)) continue
      all.push({ time: n.time, midi: n.midi, hand: n.hand })
    }
  }
  all.sort((a, b) => a.time - b.time)
  const points: WaitPoint[] = []
  for (const n of all) {
    const last = points[points.length - 1]
    if (last && n.time - last.time <= graceSec) last.notes.push(n)
    else points.push({ time: n.time, notes: [n] })
  }
  return points
}

// ── The point a fresh run waits for next ─────────────────────────────────────
// Wait Mode may be switched on anywhere — mid-song, paused or playing — and the
// playhead may be scrubbed anywhere at any time. Whatever notes already lie at
// or before the playhead are history: they are never waited for (waiting for
// them would rewind the song to its start, which was the bug). This returns the
// time of the last such passed point — the runner's `advancedPast` — so the
// next point after it is the first one still ahead of the playhead. A point
// exactly at the playhead stays ahead of it (still unsounded, still waited
// for); anything a hair before it is history. Null when nothing has passed.
export function armPastPoint(points: WaitPoint[], timeSec: number): number | null {
  let last: number | null = null
  for (const p of points) {
    if (p.time <= timeSec - 1e-4) last = p.time
    else break
  }
  return last
}

// ── A clock leap while playing may never arm past an unplayed note ──────────
// The move-detector (hooks/useWaitMode.ts) re-arms to wherever the playhead
// jumped to, so a seek starts waiting ahead of itself. But not every leap
// while playing is a seek: a stalled frame can move the clock a tenth of a
// second or more in one store step at a hurried pace — each play-ahead press
// rebuilds the engine, re-parses the stripped file and re-renders the roll,
// and repeated same-note figures press after press keep that work coming.
// Re-arming to the stalled position would mark the very note the stretch was
// heading for as history — the run would skip it (the report: same notes
// "would skip some"), because the pause check below the detector reads the
// NEXT point after the re-arm. So a forward leap that is the clock's own
// (not a deliberate seek, which goes through a paused blip and keeps
// prev.playbackState paused) arms only up to the first still-unplayed point:
// that point stays ahead, the pause check catches it in the same subscriber
// call, and the player plays it — late by the stall, never skipped. Arming to
// exactly the point's own time keeps it ahead (armPastPoint's epsilon).
export function clampArmTime(points: WaitPoint[], advancedPast: number | null, toSec: number): number {
  if (!(toSec > 0)) return toSec
  const next = nextWaitPoint(points, advancedPast)
  if (next && toSec > next.time) return next.time
  return toSec
}

// ── May a late engine build still start the player it was scheduled for? ────
// The GM engine builds its player through a promise (initJZZ().then(build)):
// the build a 'playing' transition asks for can land a moment later — on a
// cold synth, over a second later — and the world may have moved on since.
// When the song starts on top of its first wait point (the practised hand
// plays from the very first beat, the right hand of Rondo alla Turca —
// waitPointDue fires the pause in the very same store flush as Play itself,
// the report: "it does not move the piano roll but … the blue notes start to
// play"), that flush pauses the store long before any player exists for the
// pause branch to pause; the late build would then start a player nobody is
// left to stop — the accompaniment plays on alone while the clock and the
// roll stay frozen at the wait. So the build re-reads the store when it
// actually runs and stands down unless playback really is still playing.
// A Pause or Stop pressed while a cold synth was still building is caught by
// the same re-read.
export function buildStillWanted(playbackState: string): boolean {
  return playbackState === 'playing'
}

// ── Wrong-note sound: swap the key's own note for a soft thud ───────────────
// Pure decision half of Settings › Practice "Wrong-note sound" (the sound
// itself is utils/wrongNoteSound.ts, the wiring hooks/useWaitMode.ts): while
// Orfeo waits, a key that is not one of the waited-for ones plays the thud
// instead of sounding as its own note — the mistake is heard as "not that
// one", gently, not punished (PianoBooster's distorted blast) and not
// mistaken for a note of the piece either. Everywhere else — playing, not
// waiting, wait mode off, the option off — the key sounds as always.
export function wrongNoteInsteadOfSound(
  s: { waitModeEnabled: boolean; waitWrongSound: boolean; waitPausedAt: number | null; waitTargetKeys: Set<number> },
  note: number,
): boolean {
  return s.waitModeEnabled && s.waitWrongSound && s.waitPausedAt != null && !s.waitTargetKeys.has(note)
}

// ── The keys a wait point waits for, as shown on the keyboard ────────────────
// Transposed to where the player hears them (the roll shows the transposed
// note), deduped (two tracks may double the same pitch) and kept on the key.
export function waitTargetKeys(point: WaitPoint, transpose: number): number[] {
  const out = new Set<number>()
  for (const n of point.notes) out.add(Math.max(0, Math.min(127, n.midi + transpose)))
  return [...out]
}

// ── Should the app stay silent on this note, because it's the player's? ───────
// `shown` is the track's isShown() — the same tracks that make wait points.
// Drums never are (nothing to wait for on a hi-hat), so they always sound.
// Engines use this to leave the practised part to the player, in both sound
// and key lights: nothing the app never plays should ever light up.
export function waitMutesNote(shown: boolean, note: { hand?: Hand }, scope: WaitScope, enabled: boolean, isDrum = false): boolean {
  if (!enabled || isDrum || !shown) return false
  return waitOwnsNote(note, scope)
}

// ── Is the wait satisfied? ────────────────────────────────────────────────────
// `live` = the target keys currently counting as held (a finger on a key, or
// a mouse click within its hold window). 'any' passes on one of them, 'all'
// needs every one of them together.
export function waitSatisfied(targets: Iterable<number>, live: (key: number) => boolean, chords: WaitChords): boolean {
  let any = false, all = true
  for (const t of targets) {
    if (live(t)) any = true
    else all = false
  }
  return chords === 'any' ? any : (all && any)
}

// ── Follow my pace — the "in time with you" accompaniment ────────────────────
// The difference between practising a piece and pressing keys to bursts of
// sound: while Orfeo waits, the music between the notes must keep pace with
// the player. PianoBooster puts it as "Play a single hand and Piano Booster
// will play the other hand in time with you". Each time the player advances
// a wait point, the time they took since their previous advance is compared
// with the sheet's own time between those two notes; the next stretch of
// accompaniment then plays at that ratio (times the tempo the player chose),
// and the clock and the roll follow it. Hesitate and the music slows with
// you; keep time and it plays at tempo. Clamped so a stuck player can't
// grind the song to a standstill and a rusher can't turn it into a blur —
// and the clamp ends are the player's own to set (Settings › Practice,
// "Between the notes": Slowest/Fastest pace; store: waitFollowMin/Max).
// The floor default sits at half tempo, not a third: a long search is a
// pause in the player's tempo, not a request that the music crawl.
export const WAIT_FOLLOW_MIN = 0.5
export const WAIT_FOLLOW_MAX = 1.8

// The pace the current stretch plays at (1 = the tempo the player chose).
// Module state, not store state: it changes at wait advances and engine
// rebuilds, which are not things the UI ever renders.
let _follow = 1
export function setWaitFollow(f: number): void { _follow = f }
export function resetWaitFollow(): void { _follow = 1 }
export function waitFollowLive(): number { return _follow }

// The follow ratio for the stretch about to play, from the player's own
// pace on the stretch before it. Both gaps are wall-clock seconds (the
// sheet gap already divided by the chosen tempo's ratio, so 1.0 = exactly
// in time). No history (or nonsense history — a seek, a re-arm) keeps the
// music at tempo; so do absurdly small gaps, which chords and grace
// grouping can produce. `minSec`/`maxSec` are the player's own clamps
// (Settings › Practice, "Slowest/Fastest pace"); the constants are the
// defaults for callers that never set them.
export function computeWaitFollow(sheetGapSec: number, userGapSec: number, minSec: number = WAIT_FOLLOW_MIN, maxSec: number = WAIT_FOLLOW_MAX): number {
  if (!(sheetGapSec > 0.02) || !(userGapSec > 0.05)) return 1
  if (!(minSec > 0) || !(maxSec >= minSec)) return 1
  return Math.max(minSec, Math.min(maxSec, sheetGapSec / userGapSec))
}

// How long a channel whose pedal is down with no pedal-up left in the song
// (a file that ends mid-catch) still keeps its caught voices while Orfeo
// waits: the pedal is lifted after this, so nothing can ring through the
// whole pause and past it.
export const WAIT_PEDAL_FALLBACK_SEC = 1.5

// While Orfeo waits, an accompaniment note whose written end falls due keeps
// ringing this long past the pause at least — a damper-less piano doesn't
// stop dead the instant the song does, and a note that ends a hair after the
// wait point shouldn't vanish mid-search. On resume the remaining ring is
// rescheduled to the written end itself, so a quick correct key never hears
// anything smeared past the sheet's own timing.
export const WAIT_TAIL_MIN_SEC = 2.0

// When a ringing tail's note-off is sent, in ms from the pause: the written
// end scaled into wall time at the player's chosen tempo — floored for notes
// at WAIT_TAIL_MIN_SEC. Pedal-ups are NOT floored: a pedal lift is the
// sheet's own instruction and holds exactly as long as written.
export function waitTailDelayMs(endSec: number, nowSec: number, ratio: number, minRingSec: number = WAIT_TAIL_MIN_SEC): number {
  if (!(ratio > 0)) ratio = 1
  return Math.max((endSec - nowSec) / ratio * 1000, minRingSec * 1000)
}

// The same, for a jump ahead: a tail whose written end the jump already
// passed (the play-ahead skip leapt over the stretch it ended in, so the
// running player's own note-off never came and none ever will) has nothing
// left to ring for — it ends the moment the pause lands, no floor. A tail
// whose end is still ahead of the pause keeps the floored delay above.
export function waitTailMs(endSec: number, nowSec: number, ratio: number, minRingSec: number = WAIT_TAIL_MIN_SEC): number {
  if (endSec <= nowSec) return 0
  return waitTailDelayMs(endSec, nowSec, ratio, minRingSec)
}

// ── What of the song is ringing when a wait pause is made, and when it ends ──
// A Wait Mode pause is a legato one, like every practice app's: nothing that
// is sounding may be cut — the accompaniment's notes ring through the wait,
// each ending at its own musical end. But the engines' players can't do that
// on their own (the GM player's pause() kills every voice on every channel,
// and the resumed player never re-sends a note-off that lies before its own
// start position), so the engines end the ringing by hand:
//
//   notes  — every sounding note of the accompaniment (its written window
//            straddles nowSec), as the engine sent it: channel, transposed
//            pitch, and the file-time its note-off falls due. The engine
//            turns each into a timed note-off from the pause instant.
//   pedals — channels with the sustain pedal down, and when the song next
//            lifts it: pedal-caught voices (written end already passed, still
//            audible) have no note-off left to come, only the pedal's lift.
//
// Notes the player practises are never here (the app never sounded them);
// muted or soloed-out tracks never sounded either. A track hidden from the
// roll still accompanies, so it still rings along — the same rule playback
// itself follows.
//
// `fromSec` — where the music jumped FROM to this pause. A natural pause
// hovers at the point and fromSec ≈ nowSec; a play-ahead jump (a correct
// note pressed early) leaps the clock forward over a stretch of
// accompaniment whose notes are still sounding. Their note-offs and
// pedal-ups fell inside the skipped stretch: the running player is
// discarded without ever sending them, and the resumed player starts after
// them — so they are reported here as tails too, with the written end
// they were jumped past (the engines end them at the pause, see
// waitTailMs). A fromSec at or after nowSec changes nothing.
export interface WaitRingingNote { ch: number; midi: number; endSec: number }
export interface WaitRingingPedal { ch: number; upSec: number }
export function waitRingingAt(
  midi: any,
  tracks: { index: number; muted: boolean; solo: boolean; visible: boolean }[],
  scope: WaitScope,
  nowSec: number,
  transpose = 0,
  fromSec?: number,
): { notes: WaitRingingNote[]; pedals: WaitRingingPedal[] } {
  const jump = fromSec != null && fromSec < nowSec - 1e-6
  const hasSolo = tracks.some(t => t.solo)
  const notes: WaitRingingNote[] = []
  const pedalDown = new Set<number>()
  const pedalUp = new Map<number, number>()
  const pedalSkipped = new Map<number, number>()
  for (const track of midi?.tracks ?? []) {
    const ts = tracks.find(t => t.index === track.index)
    if (!ts || ts.muted || (hasSolo && !ts.solo)) continue   // never sounded
    const ch = track.channel ?? 0
    const shown = isShown(ts, hasSolo)
    for (const n of track.notes ?? []) {
      if (n.time > nowSec) continue                          // not struck yet
      const end = n.time + n.duration
      // written off — the pedal, if any, owns it. Unless the jump skipped
      // past the off: it was sounding where the jump came from and nothing
      // else will ever end it.
      const orphaned = jump && n.time <= fromSec! && end > fromSec!
      if (end <= nowSec && !orphaned) continue
      if (waitMutesNote(shown, n, scope, true, isDrumTrack(track))) continue
      notes.push({ ch, midi: Math.max(0, Math.min(127, n.midi + transpose)), endSec: end })
    }
    const sus: { time: number; down: boolean }[] = track.sustainEvents ?? []
    let down = false
    for (const e of sus) { if (e.time > nowSec) break; down = e.down }
    if (down) pedalDown.add(ch)
    const up = sus.find(e => e.time > nowSec && !e.down)
    if (up) {
      const prev = pedalUp.get(ch)
      if (prev === undefined || up.time < prev) pedalUp.set(ch, up.time)
    }
    if (jump) {
      // the pedal was down where the jump came from and its lift was
      // jumped over: the voices it caught are released by that lift — the
      // resumed player will not send it (it starts past it)
      let downAtFrom = false
      for (const e of sus) { if (e.time > fromSec!) break; downAtFrom = e.down }
      if (downAtFrom) {
        const skipped = sus.find(e => e.time > fromSec! && !e.down && e.time <= nowSec)
        if (skipped) {
          const prev = pedalSkipped.get(ch)
          if (prev === undefined || skipped.time < prev) pedalSkipped.set(ch, skipped.time)
        }
      }
    }
  }
  const pedals: WaitRingingPedal[] = []
  for (const ch of pedalDown) {
    // the earlier of the lift to come and the one the jump skipped
    const skipped = pedalSkipped.get(ch)
    const up = pedalUp.get(ch)
    const upSec = skipped != null && (up === undefined || skipped < up) ? skipped : (up ?? nowSec + WAIT_PEDAL_FALLBACK_SEC)
    pedals.push({ ch, upSec })
  }
  for (const [ch, upSec] of pedalSkipped) {
    if (!pedalDown.has(ch)) pedals.push({ ch, upSec })   // lifted inside the jump and up since
  }
  return { notes, pedals }
}

// ── Where a wait pause jumped from (play-ahead) ──────────────────────────────
// pauseAt sets this to the clock position it jumps FROM, and the engines'
// tail schedulers pass it to waitRingingAt so the skipped stretch's note-offs
// and pedal-ups are ended instead of left ringing with no one to end them.
// Module state, like the follow ratio: it changes at pauses, which the UI
// never renders. A natural pause jumps nowhere (from ≈ now).
let _jumpFrom: number | null = null
export function setWaitJumpFrom(fromSec: number): void { _jumpFrom = fromSec }
export function waitJumpFrom(): number | null { return _jumpFrom }

// ── General MIDI only: the song's bytes without the practised part ──────────
// The GM engine plays a file, not a schedule (JZZ's SMF player), so the part
// the player practises is muted by taking it out of the bytes themselves.
// Everything else — events, tempo map, controllers — survives untouched,
// because the copy is parsed from the same bytes and only note events are
// dropped. The other engines schedule note by note and skip the same notes
// in their loops (waitMutesNote above).
//
// `midiData` is the parsed copy the engines play from (utils/midiParser.ts,
// or the Note Editor's live buffer); `tracks` is the store's track state —
// what the roll shows decides here too, so both the scope AND the shown
// signature of `tracks` key the cache (an eye/mute/solo toggled mid-practice
// re-strips instead of replaying stale bytes).
//
// Pairing: the copy is parsed from the very bytes the engines were given —
// the store copy's source file, or the editor's live buffer re-encoded —
// so its non-empty tracks, in order, are exactly midiData's non-empty
// tracks, in order. Only the non-empty ones are paired (below), which holds
// for every shape: the store's parsed copy lists exactly the non-empty
// tracks; the editor's buffer keeps empty filler tracks between them; and a
// track an unsaved edit has emptied still carries its creation-time
// compacted index, which now matches nothing (the re-encode drops it) — the
// stale index must not drive the pairing, the order must.
//
// Hand scopes on a live Note Editor buffer: its notes carry hand tags copied
// from the store's tagged copy (noteEditorCommands.ts), so a hand scope
// mutes the practised hand there too. A buffer with neither hand tags nor
// drum fields at all (a raw tonejs parse) mutes nothing under a hand scope
// and everything sounds — 'all notes' works everywhere.
let _stripped: { raw: ArrayBuffer; sig: string; out: ArrayBuffer } | null = null
export function waitStrippedRaw(raw: ArrayBuffer, midiData: any, tracks: { index: number; muted: boolean; solo: boolean; visible: boolean }[], scope: WaitScope): ArrayBuffer {
  // the strip depends on what the roll shows, not only on the scope: an
  // eye/mute/solo toggled mid-practice changes which tracks get their notes
  // taken out, so the shown signature keys the cache with the scope
  const sig = scope + '\u0000' + tracks.map(t => (t.muted ? 'm' : t.solo ? 's' : '.') + (t.visible ? 'v' : 'h')).join('')
  if (_stripped && _stripped.raw === raw && _stripped.sig === sig) return _stripped.out
  // @tonejs/midi — same parser the Note Editor round-trips through, so the
  // bytes this produces are exactly what the rest of the app already plays.
  const copy = new Midi(raw)
  const hasSolo = tracks.some(t => t.solo)
  const nonEmpty = copy.tracks.filter((t: any) => t.notes.length > 0)
  // only the tracks with notes pair — a positional zip over ALL of
  // midiData's tracks misaligned on the editor's filler tracks and stripped
  // the wrong track's notes out of the played bytes
  const real = (midiData?.tracks ?? []).filter((pt: any) => pt.notes?.length)
  real.forEach((pt: any, i: number) => {
    // tonejs buffers have no isDrum; a parsed one always does
    if (isDrumTrack(pt)) return
    const ts = tracks.find(t => t.index === pt.index)
    if (!ts || !isShown(ts, hasSolo)) return
    const toneTrack = nonEmpty[i]
    if (!toneTrack) return
    if (scope === 'all') { toneTrack.notes = []; return }
    const keep: any[] = []
    for (let j = 0; j < toneTrack.notes.length; j++) {
      const pn = pt.notes?.[j]
      if (pn && waitOwnsNote(pn, scope)) continue   // the player's note: theirs to sound
      keep.push(toneTrack.notes[j])
    }
    toneTrack.notes = keep
  })
  // ── Keep the song its full length ─────────────────────────────────────────
  // Stripping notes also strips the file's tail: @tonejs/midi re-encodes every
  // track to end just after its last remaining event, so with the practised
  // part gone the file can collapse to a fraction of the song (scope 'all' on
  // a song with no accompaniment leaves barely a header). The SMF player
  // clamps seeks to the file it holds and reports the song over at its end —
  // a mid-song resume would then "end" the song early and rewind it to 0. One
  // expression=127 controller (the default; inaudible) at the file's own
  // original end puts the length back for every scope.
  const endTicks = copy.tracks.reduce((m: number, t: any) => Math.max(m, t.endOfTrackTicks ?? 0), 0)
  if (endTicks > 0) {
    let longest: any = copy.tracks[0]
    for (const t of copy.tracks) if ((t.endOfTrackTicks ?? 0) > (longest?.endOfTrackTicks ?? 0)) longest = t
    longest?.addCC?.({ number: 11, ticks: endTicks, value: 1 })
  }
  const encoded = copy.toArray()
  const out = encoded.buffer.slice(encoded.byteOffset, encoded.byteOffset + encoded.byteLength) as ArrayBuffer
  _stripped = { raw, sig, out }
  return out
}
