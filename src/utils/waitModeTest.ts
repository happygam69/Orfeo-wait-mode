import { Midi } from '@tonejs/midi'
import {
  buildWaitPoints, waitTargetKeys, waitMutesNote, waitSatisfied, waitStrippedRaw, waitOwnsNote, waitRingingAt, armPastPoint,
  computeWaitFollow, setWaitFollow, resetWaitFollow, waitFollowLive, waitTailDelayMs, waitTailMs,
  nextWaitPoint, waitPointDue, earlyWaitPoint, buildStillWanted, isDrumTrack, WAIT_EARLY_SEC, WAIT_EARLY_LATE_SEC,
  WAIT_GRACE_SEC, WAIT_PEDAL_FALLBACK_SEC, WAIT_LEAD_SEC, WAIT_FOLLOW_MIN, WAIT_FOLLOW_MAX, WAIT_TAIL_MIN_SEC,
  clampArmTime, wrongNoteInsteadOfSound,
} from './waitMode'

// ── The fixtures: a small three-track song, built as real SMF bytes ─────────
// track 0: a piano in two hands, track 1: a bass, track 2: a drum kit.
// The bytes come from a tiny format-1 writer (PPQ 480, the 120 bpm MIDI
// default, so 1 s = 960 ticks), so the strip test below round-trips through
// the very same parse → re-encode → parse path the GM engine plays.
// The parsed shape (what the engines play from) is written to match the
// bytes the way midiParser.ts produces it — tracks in order, notes in
// order, hand tags on the piano's notes.
const ts = (index: number, o: { muted?: boolean; visible?: boolean; solo?: boolean } = {}) =>
  ({ index, muted: false, solo: false, visible: true, color: '#123456', ...o }) as any

const u32 = (n: number) => [n >>> 24 & 255, n >>> 16 & 255, n >>> 8 & 255, n & 255]
const u16 = (n: number) => [n >>> 8 & 255, n & 255]
const vlq = (n: number) => { const c = [n & 127]; n >>>= 7; while (n > 0) { c.unshift((n & 127) | 128); n >>>= 7 } return c }
const TICKS_PER_SEC = 960   // PPQ 480 at MIDI's 120 bpm default
function trackChunk(notes: [midi: number, time: number, dur: number][], channel: number): number[] {
  const ev: { tick: number; b: number[] }[] = []
  for (const [midi, t, d] of notes) {
    ev.push({ tick: Math.round(t * TICKS_PER_SEC), b: [0x90 | channel, midi, 90] })
    ev.push({ tick: Math.round((t + d) * TICKS_PER_SEC), b: [0x80 | channel, midi, 0] })
  }
  ev.sort((a, b) => a.tick - b.tick)
  let prev = 0, payload: number[] = []
  for (const e of ev) { payload.push(...vlq(e.tick - prev), ...e.b); prev = e.tick }
  payload.push(0, 0xFF, 0x2F, 0x00)   // end of track
  return [...Array.from('MTrk').map(c => c.charCodeAt(0)), ...u32(payload.length), ...payload]
}
function buildSmf(tracks: { channel: number; notes: [number, number, number][] }[]): ArrayBuffer {
  const bytes = [...Array.from('MThd').map(c => c.charCodeAt(0)), ...u32(6), ...u16(1), ...u16(tracks.length), ...u16(480)]
  for (const t of tracks) bytes.push(...trackChunk(t.notes, t.channel))
  return new Uint8Array(bytes).buffer as ArrayBuffer
}

function buildSong(): { raw: ArrayBuffer; midiData: any } {
  const raw = buildSmf([
    { channel: 0, notes: [[72, 1, 0.5], [48, 1, 0.5], [74, 3, 0.5]] },
    { channel: 2, notes: [[40, 0.5, 0.4]] },
    { channel: 9, notes: [[36, 0.5, 0.1]] },
  ])
  const re = new Midi(raw)
  const midiData = {
    tracks: [
      {
        index: 0, channel: 0, isDrum: false,
        notes: re.tracks[0].notes.map((n: any, i: number) => ({ time: n.time, midi: n.midi, velocity: n.velocity, duration: n.duration, hand: ['R', 'L', 'R'][i] })),
      },
      { index: 1, channel: 2, isDrum: false, notes: re.tracks[1].notes.map((n: any) => ({ time: n.time, midi: n.midi, velocity: n.velocity, duration: n.duration })) },
      { index: 2, channel: 9, isDrum: true, notes: re.tracks[2].notes.map((n: any) => ({ time: n.time, midi: n.midi, velocity: n.velocity, duration: n.duration })) },
    ],
  }
  return { raw, midiData }
}

export function runWaitPointsTest(): number {
  console.group('[waitMode] wait points')
  let pass = 0, fail = 0
  const check = (c: boolean, m: string) => { c ? pass++ : (fail++, console.error('FAIL:', m)) }
  const { midiData } = buildSong()
  const all = [ts(0), ts(1), ts(2)]

  // ── ownership ──
  check(waitOwnsNote({}, 'all'), "'all' owns every note")
  check(waitOwnsNote({ hand: 'R' }, 'right') && !waitOwnsNote({ hand: 'L' }, 'right'), 'right scope owns only right-hand notes')
  check(waitOwnsNote({ hand: 'L' }, 'left') && !waitOwnsNote({ hand: 'R' }, 'left'), 'left scope owns only left-hand notes')
  check(!waitOwnsNote({}, 'right') && !waitOwnsNote({ hand: undefined }, 'left'), 'a note with no hand belongs to neither scope')

  // ── what makes a wait point: shown, non-drum, owned ──
  const pAll = buildWaitPoints(midiData, all, 'all')
  check(pAll.map(p => p.time).join() === '0.5,1,3', `scope 'all': the bass, the piano chord and the later right-hand note (drums never), got ${pAll.map(p => p.time)}`)
  const pR = buildWaitPoints(midiData, all, 'right')
  check(pR.map(p => p.time).join() === '1,3' && pR[0].notes.length === 1 && pR[0].notes[0].midi === 72,
    `scope 'right': only the right-hand notes wait, got ${pR.map(p => p.time)}`)
  const pL = buildWaitPoints(midiData, all, 'left')
  check(pL.length === 1 && pL[0].notes[0].midi === 48, 'scope \'left\': only the left-hand note waits')
  const hiddenPiano = buildWaitPoints(midiData, [ts(0, { visible: false }), ts(1), ts(2)], 'all')
  check(hiddenPiano.map(p => p.time).join() === '0.5', 'a track hidden from the roll never makes a wait point')
  const mutedBass = buildWaitPoints(midiData, [ts(0), ts(1, { muted: true }), ts(2)], 'all')
  check(mutedBass.map(p => p.time).join() === '1,3', 'a muted track never makes a wait point')
  const soloBass = buildWaitPoints(midiData, [ts(0), ts(1, { solo: true }), ts(2)], 'all')
  check(soloBass.map(p => p.time).join() === '0.5', 'with a solo on, only the soloed track makes wait points')

  // ── grouping: close onsets share one point ──
  const grace = { tracks: [{ index: 0, channel: 0, isDrum: false, notes: [
    { time: 1, midi: 60, velocity: 1, duration: 0.5 }, { time: 1 + WAIT_GRACE_SEC / 2, midi: 64, velocity: 1, duration: 0.5 },
    { time: 1 + WAIT_GRACE_SEC * 2, midi: 67, velocity: 1, duration: 0.5 },
  ] }] }
  const grouped = buildWaitPoints(grace, all.slice(0, 1), 'all')
  check(grouped.length === 2 && grouped[0].notes.length === 2, `notes within the grace make one point, beyond it another (got ${grouped.length} points)`)

  // ── the keys a point waits for: transposed to the keyboard, deduped ──
  const doubled = { tracks: [{ index: 0, channel: 0, isDrum: false, notes: [
    { time: 1, midi: 60, velocity: 1, duration: 0.5, hand: 'R' }, { time: 1, midi: 60, velocity: 1, duration: 0.5, hand: 'L' },
  ] }] }
  const keys = waitTargetKeys(buildWaitPoints(doubled, all.slice(0, 1), 'all')[0], 2)
  check(keys.length === 1 && keys[0] === 62, 'the same pitch in two hands waits once, transposed')
  check(waitTargetKeys(buildWaitPoints(doubled, all.slice(0, 1), 'all')[0], 60).every(k => k <= 127), 'targets stay on the key (clamped at 127)')

  console.log(`waitMode points: ${pass} passed, ${fail} failed`)
  console.groupEnd()
  return fail
}

export function runWaitMatchingTest(): number {
  console.group('[waitMode] matching and muting')
  let pass = 0, fail = 0
  const check = (c: boolean, m: string) => { c ? pass++ : (fail++, console.error('FAIL:', m)) }
  const { midiData, raw } = buildSong()
  const all = [ts(0), ts(1), ts(2)]

  // ── satisfaction: 'any' passes on one, 'all' needs every one together ──
  const targets = [60, 64, 67]
  check(waitSatisfied(targets, () => false, 'any') === false, `'any' with nothing held doesn't pass`)
  check(waitSatisfied(targets, k => k === 64, 'any') === true, `'any' passes on one key`)
  check(waitSatisfied(targets, k => k !== 67, 'all') === false, `'all' with one missing doesn't pass`)
  check(waitSatisfied(targets, () => true, 'all') === true, `'all' passes when every key is held`)
  check(waitSatisfied([], () => false, 'all') === false, 'an empty target set never passes (nothing to hold)')

  // ── muting: the app leaves the practised part to the player ──
  const right = { hand: 'R' as const }, left = { hand: 'L' as const }
  check(waitMutesNote(true, right, 'all', true), "'all' mutes every shown note")
  check(!waitMutesNote(false, right, 'all', true), 'a hidden track is never muted — it accompanies')
  check(!waitMutesNote(true, right, 'right', false), 'wait mode off: nothing is muted')
  check(waitMutesNote(true, right, 'right', true) && !waitMutesNote(true, left, 'right', true), 'a hand scope mutes only its own notes')
  check(!waitMutesNote(true, right, 'all', true, true), 'drums always keep sounding')

  // ── the GM strip: the practised part comes out of the bytes themselves ──
  const strippedAll = waitStrippedRaw(raw, midiData, all, 'all')
  check(strippedAll !== raw, 'the strip returns its own bytes')
  check(waitStrippedRaw(raw, midiData, all, 'all') === strippedAll, 'the strip is cached per song and scope')
  const reAll = new Midi(strippedAll)
  const counts = reAll.tracks.map((t: any) => t.notes.length).join()
  check(counts === '0,0,1', `scope 'all': the piano and the bass lose their notes, the drums keep theirs (got ${counts})`)
  const strippedR = waitStrippedRaw(raw, midiData, all, 'right')
  const reR = new Midi(strippedR)
  const rCounts = reR.tracks.map((t: any) => t.notes.length).join()
  const rMidis = reR.tracks[0].notes.map((n: any) => n.midi).join()
  check(rCounts === '1,1,1' && rMidis === '48', `scope 'right': only the right hand's notes are taken out (counts ${rCounts}, piano left ${rMidis})`)

  // ── the strip keeps the song its full length ──
  // the SMF player clamps seeks to the file it holds and ends the song at the
  // file's end, so a stripped file that collapsed to its last remaining event
  // made a mid-song resume "end" the song early and rewind it to 0. The strip
  // now pins the file's own end no matter how much was taken out.
  const originalEnd = Math.max(...new Midi(raw).tracks.map((t: any) => t.endOfTrackTicks ?? 0))
  for (const scope of ['all', 'right', 'left'] as const) {
    const re = new Midi(waitStrippedRaw(raw, midiData, all, scope))
    const end = Math.max(...re.tracks.map((t: any) => t.endOfTrackTicks ?? 0))
    check(end >= originalEnd - 1, `scope '${scope}': the stripped file still spans the song (end ticks ${end} of ${originalEnd})`)
  }

  console.log(`waitMode matching: ${pass} passed, ${fail} failed`)
  console.groupEnd()
  return fail
}

export function runWaitTailsTest(): number {
  console.group('[waitMode] ringing tails at a wait pause')
  let pass = 0, fail = 0
  const check = (c: boolean, m: string) => { c ? pass++ : (fail++, console.error('FAIL:', m)) }
  const { midiData } = buildSong()
  const all = [ts(0), ts(1), ts(2)]

  const key = (r: { notes: { ch: number; midi: number; endSec: number }[] }) =>
    r.notes.map(n => `${n.ch}:${n.midi}@${n.endSec}`).sort().join()

  // ── what's sounding when the clock stops ──
  // the song: piano 72/48 at 1.0-1.5 (hands R/L), 74 at 3.0; bass 40 at
  // 0.5-0.9; drum 36 at 0.5-0.6. Under 'right' the accompaniment is the
  // left hand, the bass and the drums — at 0.7 s only the bass rings.
  const r07 = waitRingingAt(midiData, all, 'right', 0.7)
  check(key(r07) === '2:40@0.9', `at 0.7 s only the bass is ringing (got ${key(r07)})`)
  check(r07.pedals.length === 0, 'no pedal is down in a song without CC64')
  // a drum hit still sounding is a tail too — drums accompany every scope
  const r055 = waitRingingAt(midiData, all, 'right', 0.55)
  check(key(r055) === '2:40@0.9,9:36@0.6', `at 0.55 s the bass and the drum hit are ringing (got ${key(r055)})`)
  // a pause after every written end has nothing ringing
  check(waitRingingAt(midiData, all, 'right', 1.6).notes.length === 0, 'a pause after every written end has no tails')
  // notes at the pause position have sounded (inclusive start)
  check(waitRingingAt(midiData, all, 'right', 1.0).notes.length === 1, 'a note starting exactly at the pause rings too')

  // ── the practised part is never a tail — the app never sounded it ──
  const rRight = waitRingingAt(midiData, all, 'right', 1.1)
  check(key(rRight) === '0:48@1.5', `scope 'right': only the left-hand note rings along (got ${key(rRight)})`)
  const rLeft = waitRingingAt(midiData, all, 'left', 1.1)
  check(key(rLeft) === '0:72@1.5', `scope 'left': only the right-hand note rings along (got ${key(rLeft)})`)
  // scope 'all': the player practises everything — only the drums remain
  const rAll = waitRingingAt(midiData, all, 'all', 0.55)
  check(key(rAll) === '9:36@0.6', `scope 'all': only the drums accompany (got ${key(rAll)})`)
  check(waitRingingAt(midiData, all, 'all', 1.1).notes.length === 0, `scope 'all' at 1.1 s: the piano is the player's, nothing rings`)

  // ── tracks that never sounded have no tails ──
  const rMuted = waitRingingAt(midiData, [ts(0), ts(1, { muted: true }), ts(2)], 'right', 0.7)
  check(rMuted.notes.length === 0, 'a muted track has no tails')
  const rSolo = waitRingingAt(midiData, [ts(0), ts(1, { solo: true }), ts(2)], 'right', 0.7)
  check(key(rSolo) === '2:40@0.9', 'with a solo on, only the soloed track rings')
  // a hidden-but-playing track still accompanies, so it still rings
  const rHidden = waitRingingAt(midiData, [ts(0, { visible: false }), ts(1), ts(2)], 'right', 0.7)
  check(key(rHidden) === '2:40@0.9', 'a track hidden from the roll still rings along')

  // ── transposed to where the player hears it ──
  const rT = waitRingingAt(midiData, all, 'right', 0.7, 2)
  check(key(rT) === '2:42@0.9', `tails carry the transpose (got ${key(rT)})`)

  // ── a play-ahead jump: the skipped stretch's note-offs come back as tails ──
  // The clock leapt from 0.65 s to a pause at 0.95 s: the bass (struck at
  // 0.5, written end 0.9) was sounding at the jump's origin and its end now
  // lies inside the skipped window — nothing will ever end it unless the
  // tails carry it, with the written end it was jumped past (the engines
  // fire it at the pause, waitTailMs).
  const rJump = waitRingingAt(midiData, all, 'right', 0.95, 0, 0.65)
  check(key(rJump) === '2:40@0.9', `a note whose end the jump leapt over is still ended (got ${key(rJump)})`)
  // a note that ended before the jump's origin is history — the running
  // player had already sent its note-off, as ever
  const rJumpPast = waitRingingAt(midiData, all, 'right', 0.95, 0, 0.92)
  check(rJumpPast.notes.length === 0, `an end before the jump's origin stays history (got ${key(rJumpPast)})`)
  // fromSec at or after nowSec is a natural pause: nothing extra is reported
  const rNatural = waitRingingAt(midiData, all, 'right', 0.7, 0, 0.7)
  check(key(rNatural) === key(r07), 'a natural pause (from = now) reports the same tails as before')

  // a pedal whose lift the jump skipped is lifted at the pause, not never
  const pedalJump = waitRingingAt({
    tracks: [{
      index: 0, channel: 3, isDrum: false,
      notes: [{ time: 0, midi: 60, velocity: 1, duration: 0.2 }],
      sustainEvents: [{ time: 0, down: true }, { time: 0.6, down: false }],
    }],
  }, [ts(0)], 'right', 1.0, 0, 0.4)
  check(pedalJump.pedals.length === 1 && pedalJump.pedals[0].ch === 3 && pedalJump.pedals[0].upSec === 0.6,
    `a skipped pedal-up comes back as the pedal's tail (got ${JSON.stringify(pedalJump.pedals)})`)
  // the same song without a jump: the pedal is up at the pause, nothing to lift
  const pedalStill = waitRingingAt({
    tracks: [{
      index: 0, channel: 3, isDrum: false,
      notes: [{ time: 0, midi: 60, velocity: 1, duration: 0.2 }],
      sustainEvents: [{ time: 0, down: true }, { time: 0.6, down: false }],
    }],
  }, [ts(0)], 'right', 1.0)
  check(pedalStill.pedals.length === 0, 'without a jump, a pedal already up lifts nothing')

  // ── the pedal: caught voices are released by the song's own pedal-up ──
  const pedalSong = {
    tracks: [{
      index: 0, channel: 3, isDrum: false,
      notes: [{ time: 0, midi: 60, velocity: 1, duration: 0.2 }],
      sustainEvents: [{ time: 0, down: true }, { time: 1, down: false }],
    }],
  }
  const pCaught = waitRingingAt(pedalSong, [ts(0)], 'right', 0.5)
  check(pCaught.notes.length === 0, 'a pedal-caught note (written end passed) has no note-off to come')
  check(pCaught.pedals.length === 1 && pCaught.pedals[0].ch === 3 && pCaught.pedals[0].upSec === 1,
    `the pedal is lifted at the song's own pedal-up (got ${JSON.stringify(pCaught.pedals)})`)
  // a pedal held with no lift left in the song is lifted after the fallback
  const held = waitRingingAt({
    tracks: [{
      index: 0, channel: 3, isDrum: false,
      notes: [{ time: 0.4, midi: 60, velocity: 1, duration: 0.2 }],
      sustainEvents: [{ time: 0, down: true }],
    }],
  }, [ts(0)], 'right', 0.5)
  check(held.notes.length === 1 && held.pedals.length === 1 && Math.abs(held.pedals[0].upSec - (0.5 + WAIT_PEDAL_FALLBACK_SEC)) < 1e-9,
    `a pedal with no lift to come is lifted after the fallback (got ${JSON.stringify(held.pedals)})`)
  // pedal already up at the pause: nothing to lift
  const up = waitRingingAt({
    tracks: [{
      index: 0, channel: 3, isDrum: false,
      notes: [{ time: 0.4, midi: 60, velocity: 1, duration: 0.5 }],
      sustainEvents: [{ time: 0, down: true }, { time: 0.2, down: false }],
    }],
  }, [ts(0)], 'right', 0.5)
  check(up.notes.length === 1 && up.pedals.length === 0, 'a pedal already up at the pause lifts nothing')

  console.log(`waitMode tails: ${pass} passed, ${fail} failed`)
  console.groupEnd()
  return fail
}

// ── Arming: where a run started away from the song's start waits first ──────────
// The runner's rule, mirrored here from useWaitMode: the next point waited for
// is the first one after `armPastPoint` of the playhead, and it pauses as soon
// as it is due (its start minus the lead lies at or just past the playhead).
export function runWaitArmingTest(): number {
  console.group('[waitMode] arming a run away from the start')
  let pass = 0, fail = 0
  const check = (c: boolean, m: string) => { c ? pass++ : (fail++, console.error('FAIL:', m)) }

  const pts = [{ time: 0.5, notes: [] }, { time: 1, notes: [] }, { time: 3, notes: [] }] as any[]
  const nextWaited = (playhead: number) => {
    const armed = armPastPoint(pts, playhead)
    const p = nextWaitPoint(pts, armed)
    return p ? { p: p.time, due: waitPointDue(p, playhead) } : null
  }

  // nothing has passed at the very start: the first note waits, as ever
  check(armPastPoint(pts, 0) === null, 'a run from the start has passed nothing')
  check(nextWaited(0)?.p === 0.5 && nextWaited(0)?.due === false, 'from the start, the first wait is the first point, not yet due')

  // mid-song — the reported bug: the run used to rewind to the song's first
  // point. Now everything at or before the playhead is history and the next
  // point ahead of it waits.
  check(armPastPoint(pts, 2) === 1, 'arming at 2 s passes the points at 0.5 and 1')
  check(nextWaited(2)?.p === 3 && nextWaited(2)?.due === false,
    'a run started mid-song waits for the next point ahead, never the first of the song')

  // scrubs, both ways, land the same way: on the first point still ahead
  check(armPastPoint(pts, 0.8) === 0.5 && nextWaited(0.8)?.p === 1, 'scrubbed back before a point, that point waits again')
  check(armPastPoint(pts, 10) === 3, 'scrubbed past everything, all points are history')
  check(nextWaited(10) === null, 'nothing left to wait for after the last point')

  // a point exactly at the playhead is still ahead of it: it waits, and at
  // once (due), with the pause rewinding the lead to hover before it
  check(armPastPoint(pts, 1) === 0.5, 'a point exactly at the playhead is not passed')
  check(nextWaited(1)?.p === 1 && nextWaited(1)?.due === true, 'the point at the playhead waits immediately')

  // the empty song: nothing to arm, nothing to wait for
  check(armPastPoint([], 5) === null, 'a song with no wait points arms to nothing')

  console.log(`waitMode arming: ${pass} passed, ${fail} failed`)
  console.groupEnd()
  return fail
}

// ── Follow my pace: the in-time-with-you accompaniment ────────────────────
// The ratio the stretch after a correct key plays at, from the player's own
// pace on the stretch before it — and the ring a wait tail is guaranteed so
// slow practice hears continuous notes, not stabs.
export function runWaitFollowTest(): number {
  console.group('[waitMode] follow my pace')
  let pass = 0, fail = 0
  const check = (c: boolean, m: string) => { c ? pass++ : (fail++, console.error('FAIL:', m)) }
  const near = (a: number, b: number, eps = 1e-9) => Math.abs(a - b) < eps

  // ── the ratio itself ──
  check(near(computeWaitFollow(1, 1), 1), 'in time: the music stays at tempo')
  check(near(computeWaitFollow(1, 2), 0.5), 'twice as slow: the music halves its pace')
  check(near(computeWaitFollow(2, 1), WAIT_FOLLOW_MAX), `rushing clamps at the ceiling (got ${computeWaitFollow(2, 1)})`)
  check(near(computeWaitFollow(1, 60), WAIT_FOLLOW_MIN), `a long search clamps at the floor (got ${computeWaitFollow(1, 60)})`)
  check(computeWaitFollow(0, 1) === 1, 'no sheet history: at tempo')
  check(computeWaitFollow(1, 0) === 1, 'no player history: at tempo')
  check(computeWaitFollow(0.01, 1) === 1, 'a chord-grace-sized sheet gap is no beat: at tempo')
  check(computeWaitFollow(1, 0.04) === 1, 'an instant press is no pace signal: at tempo')
  check(WAIT_FOLLOW_MIN < 1 && WAIT_FOLLOW_MAX > 1, 'the clamp bracket straddles tempo')

  // ── the player's own clamps (Settings › Practice, Slowest/Fastest pace) ──
  check(near(computeWaitFollow(1, 60, 0.7, 1.8), 0.7), 'a raised floor keeps the music from dragging through a long search')
  check(near(computeWaitFollow(2, 1, 0.5, 1.2), 1.2), 'a lowered ceiling bounds the hurry')
  check(near(computeWaitFollow(1, 1, 1, 1), 1), 'both ends at 100% pins the between-notes music to tempo')
  check(near(computeWaitFollow(1, 2, 0.5, 1.8), 0.5), 'a slow stretch still slows within the player\'s bracket')
  check(computeWaitFollow(1, 60, -1, 0.5) === 1, 'nonsense clamps fall back to tempo, not to a broken ratio')
  check(computeWaitFollow(1, 60, 1.2, 0.5) === 1, 'an inverted bracket falls back to tempo')

  // ── the live value the engines read ──
  resetWaitFollow()
  check(waitFollowLive() === 1, 'starts at tempo')
  setWaitFollow(0.5)
  check(waitFollowLive() === 0.5, 'a slow stretch is live for the engines')
  resetWaitFollow()
  check(waitFollowLive() === 1, 'a re-arm resets to tempo')

  // ── tail ring: floored while waiting, exact once resumed ──
  // a note ending a hair after the pause rings the minimum, not a stab
  check(near(waitTailDelayMs(10.05, 10, 1) / 1000, WAIT_TAIL_MIN_SEC, 1e-6),
    `a tail ending just after the pause rings at least ${WAIT_TAIL_MIN_SEC} s (got ${waitTailDelayMs(10.05, 10, 1)} ms)`)
  // one whose written end is later keeps exactly that
  check(near(waitTailDelayMs(13, 10, 1) / 1000, 3, 1e-6), 'a later written end is kept')
  // half tempo stretches wall time
  check(near(waitTailDelayMs(11, 10, 0.5) / 1000, 2, 1e-6), 'the written end scales with the tempo ratio')
  // a degenerate tempo never divides by zero
  check(waitTailDelayMs(11, 10, 0) > 0, 'a zero ratio still ends the tail')

  // ── a tail the jump already passed ends at the pause, no floor ──
  check(waitTailMs(9.5, 10, 1) === 0, 'an end the play-ahead jump leapt over ends at once')
  check(waitTailMs(10, 10, 1) === 0, 'an end exactly at the pause ends at once')
  check(near(waitTailMs(10.05, 10, 1) / 1000, WAIT_TAIL_MIN_SEC, 1e-6), 'an end just ahead still rings the minimum')
  check(near(waitTailMs(13, 10, 0.5) / 1000, 6, 1e-6), 'an end ahead keeps its written ring, scaled')

  console.log(`waitMode follow: ${pass} passed, ${fail} failed`)
  console.groupEnd()
  return fail
}

// ── Play-ahead: the next note's key, pressed before the roll reaches it ──────────
export function runWaitEarlyTest(): number {
  console.group('[waitMode] play-ahead')
  let pass = 0, fail = 0
  const check = (c: boolean, m: string) => { c ? pass++ : (fail++, console.error('FAIL:', m)) }

  // one point at 10 s waiting on C4 (60), another at 20 s waiting on D4 (62)
  const pts = buildWaitPoints({
    tracks: [{ index: 0, channel: 0, isDrum: false, notes: [
      { time: 10, midi: 60, velocity: 1, duration: 0.5 },
      { time: 20, midi: 62, velocity: 1, duration: 0.5 },
    ] }],
  }, [{ index: 0, muted: false, solo: false, visible: true } as any], 'all')

  // ── the next point ahead ──
  check(nextWaitPoint(pts, null)?.time === 10, 'from the start, the first point is next')
  check(nextWaitPoint(pts, 10)?.time === 20, 'past the first, the second is next')
  check(nextWaitPoint(pts, 20) === null, 'past the last, nothing is next')
  check(nextWaitPoint([], null) === null, 'an empty song has no next point')

  // ── the early decision ──
  check(WAIT_EARLY_SEC > 0, 'the play-ahead window is on by default')
  check(WAIT_EARLY_SEC === 0.5, `the default window stays close to the note it is for (got ${WAIT_EARLY_SEC} s — a wide one lets a run of same-pitch notes eat the wrong one)`)
  // within the window, the right note jumps
  check(earlyWaitPoint(pts, null, 8.5, 60, 0, 2.5)?.time === 10,
    'the next note pressed within the window counts (1.5 s ahead)')
  // at the window's edge
  check(earlyWaitPoint(pts, null, 7.5, 60, 0, 2.5)?.time === 10, 'exactly the window ahead still counts')
  check(earlyWaitPoint(pts, null, 7.4, 60, 0, 2.5) === null,
    'too far ahead is not a play-ahead — the roll has music to play first')
  // the wrong note never does
  check(earlyWaitPoint(pts, null, 8.5, 62, 0, 2.5) === null, 'a note of a later point is not the next note')
  check(earlyWaitPoint(pts, null, 8.5, 61, 0, 2.5) === null, 'a neighbouring wrong key is not the next note')
  // transposed to where the player hears it
  check(earlyWaitPoint(pts, null, 8.5, 63, 3, 2.5)?.time === 10, 'the pressed key is judged where the player hears it')
  // a press racing the pause: the clock hasn't ticked to its pause yet
  check(earlyWaitPoint(pts, null, 10.1, 60, 0, 2.5)?.time === 10,
    'a press just past the point still counts — the roll is the one late')
  check(earlyWaitPoint(pts, null, 10.1 + WAIT_EARLY_LATE_SEC + 0.05, 60, 0, 2.5) === null,
    'far past the point the run has moved on — the press is for the next point or nothing')
  // the window is the player's own
  check(earlyWaitPoint(pts, null, 9.9, 60, 0, 0) === null, 'window 0: the roll must reach the note first')
  check(earlyWaitPoint(pts, null, 9.5, 60, 0, 0.4) === null, 'a small window only counts nearly-due notes')
  check(earlyWaitPoint(pts, null, 9.7, 60, 0, 0.4)?.time === 10, 'a small window still counts within it')
  // no next point: nothing to play ahead to
  check(earlyWaitPoint([], null, 5, 60, 0, 2.5) === null, 'nothing ahead, nothing to play ahead')

  console.log(`waitMode play-ahead: ${pass} passed, ${fail} failed`)
  console.groupEnd()
  return fail
}

// ── A clock leap while playing may never arm past an unplayed note ──────────
// The reported bug: a run of same-pitch notes with a wide play-ahead window
// "would skip some". Each early press rebuilds the engine, re-parses the
// stripped file and re-renders the roll; at a hurried pace one stalled frame
// can move the clock past the next point in a single store step, and the
// move-detector used to treat that as a seek — arming past the very note the
// stretch was heading for, so the pause check (which runs after it, on the
// NEXT point after the re-arm) never waited for it. The clamp holds the
// re-arm at the first still-unplayed point; this is the whole fix.
export function runWaitArmClampTest(): number {
  console.group('[waitMode] arming past a stalled frame')
  let pass = 0, fail = 0
  const check = (c: boolean, m: string) => { c ? pass++ : (fail++, console.error('FAIL:', m)) }
  const near = (a: number, b: number, eps = 1e-9) => Math.abs(a - b) < eps

  // a run of same-pitch notes, the reported shape: C at 10.0, 10.4, 10.8
  const mk = (t: number) => ({ time: t, notes: [{ midi: 60 }] })
  const pts = [mk(10), mk(10.4), mk(10.8), mk(20)]

  // ── the clamp itself ──
  check(near(clampArmTime(pts, 10, 10.45), 10.4), 'a leap onto the next point arms at the point, not past it')
  check(near(clampArmTime(pts, 10, 12.5), 10.4), 'a leap far past the next point still arms at it — the pause check takes over from there')
  check(near(clampArmTime(pts, 10, 10.2), 10.2), 'a leap short of the next point arms where it landed')
  check(near(clampArmTime(pts, 10, 10.3), 10.3), 'a leap to just before the point arms exactly there')
  check(near(clampArmTime(pts, null, 5), 5), 'from the start, a leap before the first point arms where it landed')
  check(near(clampArmTime(pts, 20, 25), 25), 'past the last point, nothing is held back')
  check(near(clampArmTime(pts, 10.8, 25), 20), 'a stall that crosses the last unplayed point still holds at it')
  check(near(clampArmTime([], 5, 15), 15), 'an empty song clamps nothing')
  check(near(clampArmTime(pts, 10, 0), 0), 'a backward leap lands where it said (a loop wrap)')

  // ── the whole scenario, exactly as the watcher runs it ──
  // The player early-advanced the C at 10.0 (advancedPast = 10.0); the clock
  // walks from 9.85. A stalled frame then reports the clock in one store
  // step at 10.45 — a 0.2 s leap that carries it past the next C's pause
  // trigger (10.4 − 0.15). The watcher's order: re-arm first (clamped now),
  // then the pause check.
  const simulateStall = (armTo: number) => {
    const advancedPast = armPastPoint(pts, armTo)   // what armFrom(armTo) leaves
    const p = nextWaitPoint(pts, advancedPast)      // what the pause check then waits for
    const paused = !!(p && p.time - WAIT_LEAD_SEC <= 10.45 + 0.02)
    return { advancedPast, pausedAt: paused ? p!.time : null }
  }
  const oldBehavior = simulateStall(10.45)          // the unclamped re-arm of before
  check(oldBehavior.advancedPast === 10.4 && oldBehavior.pausedAt === null,
    `without the clamp the stalled frame skipped the C at 10.4 (armed past ${oldBehavior.advancedPast}, paused at ${oldBehavior.pausedAt}) — the reported skip`)
  const clampedTo = clampArmTime(pts, 10, 10.45)
  const newBehavior = simulateStall(clampedTo)
  check(newBehavior.advancedPast === 10 && newBehavior.pausedAt === 10.4,
    `with the clamp the same stall still waits for the C at 10.4 (armed past ${newBehavior.advancedPast}, paused at ${newBehavior.pausedAt})`)

  // even a stall that crosses the point entirely (clock reports 10.85, past
  // the 10.8 C too) only ever loses the FIRST point to the pause — both Cs
  // ahead of 10.0 are still waited for in order, one pause at a time
  const deepClamp = clampArmTime(pts, 10, 10.85)
  check(near(deepClamp, 10.4), 'a deep stall arms at the first unplayed point only')
  check(simulateStall(deepClamp).pausedAt === 10.4, 'the first unplayed point still gets its pause')

  console.log(`waitMode arm clamp: ${pass} passed, ${fail} failed`)
  console.groupEnd()
  return fail
}

// ── The wrong-note sound decision: swap the key's own note for the thud ────
export function runWrongNoteSoundTest(): number {
  console.group('[waitMode] wrong-note sound')
  let pass = 0, fail = 0
  const check = (c: boolean, m: string) => { c ? pass++ : (fail++, console.error('FAIL:', m)) }

  const waiting = (targets: number[], on = true) => ({
    waitModeEnabled: true, waitWrongSound: on, waitPausedAt: 10, waitTargetKeys: new Set(targets),
  })

  check(wrongNoteInsteadOfSound(waiting([60, 64]), 62) === true,
    'while waiting, a key outside the waited-for ones is swapped for the thud')
  check(wrongNoteInsteadOfSound(waiting([60, 64]), 60) === false, 'a key the point wants sounds as itself')
  check(wrongNoteInsteadOfSound(waiting([60, 64]), 64) === false, 'the chord\'s other wanted key too')
  check(wrongNoteInsteadOfSound(waiting([60, 64]), 61) === true, 'a neighbouring key is a wrong key')
  check(wrongNoteInsteadOfSound(waiting([60], false), 61) === false,
    'the option off: every key sounds as itself')
  check(wrongNoteInsteadOfSound({ ...waiting([60]), waitPausedAt: null }, 61) === false,
    'while playing (not waiting): a press is free play, never the thud')
  check(wrongNoteInsteadOfSound({ ...waiting([60]), waitModeEnabled: false }, 61) === false,
    'wait mode off: never the thud')

  console.log(`waitMode wrong-note sound: ${pass} passed, ${fail} failed`)
  console.groupEnd()
  return fail
}

// ── The start race: a song that begins ON its first wait point ──────────────
// The reported bug (Rondo alla Turca, right hand on): the practised hand plays
// from the very first beat, so the first point is due the instant Play fires —
// waitPointDue(p@0, 0) — and the pause lands in the very same store flush as
// the play transition, long before the GM engine's async buildPlayer has a
// player for the pause branch to pause. The build used to start its player
// anyway: the accompaniment played on alone ("the blue notes start to play")
// while the clock and the roll stayed frozen at the wait. The fix is the pair
// tested here: the same-flush pause (waitPointDue) and the build standing
// down when the store it re-reads is no longer playing (buildStillWanted) —
// the E2E (scripts/e2e-waitmode-round8.mjs) runs the real choreography.
export function runWaitStartRaceTest(): number {
  console.group('[waitMode] starting on top of the stop point')
  let pass = 0, fail = 0
  const check = (c: boolean, m: string) => { c ? pass++ : (fail++, console.error('FAIL:', m)) }
  const pt = (t: number) => ({ time: t, notes: [{ midi: 60 }] })

  // ── the trigger: the pause rule ──
  check(waitPointDue(pt(0), 0) === true,
    'a first point at the playhead is due the instant Play fires — the pause lands in the same flush (the Rondo alla Turca shape)')
  check(waitPointDue(pt(0.25), 0) === false,
    'a first point with a run-up is not yet due — Play reaches it through the clock, the usual way')
  check(waitPointDue(pt(1), 1) === true, 'a point the playhead sits on is due at once')
  check(waitPointDue(pt(1.2), 1) === false, 'a point still ahead keeps the music playing towards it')
  check(waitPointDue(pt(WAIT_LEAD_SEC), 0) === true, 'a point exactly the hover lead ahead is due')
  check(waitPointDue(pt(WAIT_LEAD_SEC + 0.02), 0) === true, 'a frame past the hover lead is still due (the 0.02 s grace)')
  check(waitPointDue(pt(WAIT_LEAD_SEC + 0.03), 0) === false, 'a hair more than that is not yet due')

  // ── the fix: what a late build may do when the flush it was asked in is gone ──
  check(buildStillWanted('playing') === true, 'a build that lands while still playing starts its player, as ever')
  check(buildStillWanted('paused') === false,
    'a build that lands after the same-flush wait pause stands down — nothing is left to stop a started player (the runaway accompaniment)')
  check(buildStillWanted('paused') === false && buildStillWanted('stopped') === false,
    'a Pause or Stop pressed while a cold synth was still building is covered by the same re-read')

  // ── the two halves compose into the whole rule ──
  // the Rondo scenario: point at 0, playhead 0, paused in Play's own flush —
  // the engine's promise lands to find the store paused, and stands down; the
  // wait stands until the player plays the note.
  check(waitPointDue(pt(0), 0) === true && buildStillWanted('paused') === false,
    'the start-on-the-stop-point race resolves to a standing wait, never a runaway player')

  console.log(`waitMode start race: ${pass} passed, ${fail} failed`)
  console.groupEnd()
  return fail
}

// ── The mute path itself: the strip cache, the editor's filler tracks, and
// drums on a tonejs-shaped buffer — the three gaps the patch review found.
// The strip decides what the ENGINES play; a stale or misaligned one mutes
// the wrong notes while the roll, the lights and the wait points all follow
// the real state — the sound and the picture disagree.
export function runWaitStripPathTest(): number {
  console.group('[waitMode] the strip path')
  let pass = 0, fail = 0
  const check = (c: boolean, m: string) => { c ? pass++ : (fail++, console.error('FAIL:', m)) }
  const near = (a: number, b: number, eps = 1e-9) => Math.abs(a - b) < eps

  // ── the drum test has one truth, whichever shape the track arrives in ──
  check(isDrumTrack({ channel: 9 }) && isDrumTrack({ isDrum: true }), 'channel 9 without the field, and a stamped isDrum, are the kit')
  check(!isDrumTrack({ channel: 0 }) && !isDrumTrack({}), 'an ordinary channel and no channel are not')
  check(!isDrumTrack({ isDrum: false, channel: 9 }), 'an explicit isDrum false wins over the channel')

  const { midiData, raw } = buildSong()
  const all = [ts(0), ts(1), ts(2)]
  const stripCounts = (buffer: ArrayBuffer) => new Midi(buffer).tracks.map((t: any) => t.notes.length).join()

  // ── 1. the cache keys on what the roll shows, not only on the scope ──
  // an eye/mute/solo toggled mid-practice changes which tracks give up
  // their notes; the old cache (raw + scope only) kept replaying the stale
  // bytes — the accompaniment stayed practised-out (or the practised part
  // kept playing) while everything else followed the new state
  const stripped = waitStrippedRaw(raw, midiData, all, 'right')
  check(stripCounts(stripped) === '1,1,1', `scope 'right', everything shown: only the right hand comes out (${stripCounts(stripped)})`)
  check(waitStrippedRaw(raw, midiData, all, 'right') === stripped, 'nothing changed: the strip is still cached')
  const pianoHidden = waitStrippedRaw(raw, midiData, [ts(0, { visible: false }), ts(1), ts(2)], 'right')
  check(stripCounts(pianoHidden) === '3,1,1',
    `the practised track hidden mid-practice: it accompanies whole instead (${stripCounts(pianoHidden)}) — not the stale strip`)
  const pianoMuted = waitStrippedRaw(raw, midiData, [ts(0, { muted: true }), ts(1), ts(2)], 'right')
  check(stripCounts(pianoMuted) === '3,1,1', `muted is the same as hidden for the strip (${stripCounts(pianoMuted)})`)
  const bassSolo = waitStrippedRaw(raw, midiData, [ts(0), ts(1, { solo: true }), ts(2)], 'right')
  check(stripCounts(bassSolo) === '3,1,1', `soloed out, the practised track accompanies too (${stripCounts(bassSolo)})`)
  check(stripCounts(waitStrippedRaw(raw, midiData, all, 'right')) === '1,1,1', 'and back to everything shown, the strip is back')

  // ── 2. the Note Editor's live buffer: empty filler tracks between the
  // real ones ── The editor keeps every track of the file, empty ones
  // included, with the compacted index stamped only on the non-empty; the
  // parsed copy lists exactly the non-empty tracks. The old positional zip
  // paired the piano with the BASS and took the practised hand's notes out
  // of the bass instead — the accompaniment wiped, the practised hand still
  // playing in the app's own sound.
  const editorRaw = buildSmf([
    { channel: 0, notes: [] },   // the filler: a 0-note track ahead of the music
    { channel: 0, notes: [[72, 1, 0.5], [48, 1, 0.5], [74, 3, 0.5]] },
    { channel: 2, notes: [[40, 0.5, 0.4]] },
  ])
  const hands = (ns: [number, number, number][]) => ns.map(([midi, t, d], i) =>
    ({ time: t, midi, duration: d, velocity: 1, hand: (['R', 'L', 'R'] as const)[i] }))
  const editorLike = {   // the editor's buffer shape: fillers without index, notes with hand tags
    tracks: [
      { channel: 0, notes: [] },
      { index: 0, channel: 0, notes: hands([[72, 1, 0.5], [48, 1, 0.5], [74, 3, 0.5]]) },
      { index: 1, channel: 2, notes: [{ time: 0.5, midi: 40, duration: 0.4, velocity: 1 }] },
    ],
  }
  const editorTracks = [ts(0), ts(1)]   // the store's view: the two real tracks
  // (the re-encode drops the empty filler — the counts are over the two
  // real tracks, which is what the engines play)
  const editorRight = stripCounts(waitStrippedRaw(editorRaw, editorLike, editorTracks, 'right'))
  check(editorRight === '1,1',
    `an editor buffer with a filler track: the practised hand out of the PIANO, the bass whole (${editorRight}; the old zip left '3,0' — the bass wiped)`)
  const editorAll = stripCounts(waitStrippedRaw(editorRaw, editorLike, editorTracks, 'all'))
  check(editorAll === '0,0',
    `scope 'all' on the same buffer empties both melodic tracks, as 'all' does (${editorAll}; the old zip's damage was under hand scopes)`)
  // the parsed shape on the same bytes agrees (it lists only the real tracks)
  const parsedLike = { tracks: [
    { index: 0, channel: 0, isDrum: false, notes: hands([[72, 1, 0.5], [48, 1, 0.5], [74, 3, 0.5]]) },
    { index: 1, channel: 2, isDrum: false, notes: [{ time: 0.5, midi: 40, duration: 0.4, velocity: 1 }] },
  ] }
  const parsedRight = stripCounts(waitStrippedRaw(editorRaw, parsedLike, editorTracks, 'right'))
  check(parsedRight === '1,1', `the parsed shape of the same file strips the same (${parsedRight})`)

  // ── 2b. a track an unsaved edit EMPTIED, in the middle ── The edit
  // buffer keeps its creation-time compacted index on the emptied track,
  // and the raw the engines play is re-encoded from that same buffer — so
  // the track is empty on BOTH sides. The later tracks' stale indices
  // match nothing either way, so the pairing must run on order, not on the
  // index (an index-driven pairing left the strings unstripped, and the GM
  // engine kept playing the practised hand's notes in them).
  const emptiedRaw = buildSmf([
    { channel: 0, notes: [[72, 1, 0.5], [48, 1, 0.5]] },   // piano: R + L
    { channel: 2, notes: [] },                             // bass: emptied by the edit (gone from the re-encoded bytes too)
    { channel: 4, notes: [[80, 2, 0.4]] },                 // strings: a right-hand note
  ])
  const emptiedLike = { tracks: [
    { index: 0, channel: 0, notes: [{ time: 1, midi: 72, duration: 0.5, velocity: 1, hand: 'R' }, { time: 1, midi: 48, duration: 0.5, velocity: 1, hand: 'L' }] },
    { index: 1, channel: 2, notes: [] },   // emptied; the stale index stays stamped
    { index: 2, channel: 4, notes: [{ time: 2, midi: 80, duration: 0.4, velocity: 1, hand: 'R' }] },
  ] }
  const emptiedTracks = [ts(0), ts(1), ts(2)]   // the store still lists the bass, as ever
  const emptiedOut = new Midi(waitStrippedRaw(emptiedRaw, emptiedLike, emptiedTracks, 'right'))
  const emptiedNotes = emptiedOut.tracks.filter((t: any) => t.notes.length > 0)
    .map((t: any) => t.notes.map((n: any) => n.midi).join()).join('|')
  check(emptiedNotes === '48',
    `a middle track emptied by an edit: the piano keeps its left hand, the strings lose their right (${emptiedNotes}; an index-driven pairing left '48|80' — the strings escaped)`)

  // ── 3. drums never make wait points, whatever shape they arrive in ──
  // the parsed copy stamps isDrum; a tonejs-shaped buffer (the editor's)
  // doesn't — without the channel fallback a hi-hat could pause the song
  const tonejsLike = { tracks: [
    { index: 0, channel: 9, notes: [{ time: 0.5, midi: 36, velocity: 1, duration: 0.1 }, { time: 1, midi: 42, velocity: 1, duration: 0.1 }] },
    { index: 1, channel: 0, notes: [{ time: 1, midi: 60, velocity: 1, duration: 0.4 }] },
  ] }
  const drumPts = buildWaitPoints(tonejsLike, [ts(0), ts(1)], 'all')
  check(drumPts.length === 1 && near(drumPts[0].time, 1) && drumPts[0].notes.map(n => n.midi).join() === '60',
    `a tonejs-shaped buffer's channel-9 notes never wait (points: ${drumPts.map(p => `${p.time.toFixed(2)}[${p.notes.map(n => n.midi)}]`).join(' ')})`)
  // and the parsed shape (isDrum stamped) still doesn't either — as ever
  const parsedDrumPts = buildWaitPoints({ tracks: [
    { index: 0, channel: 9, isDrum: true, notes: [{ time: 0.5, midi: 36, velocity: 1, duration: 0.1 }] },
    { index: 1, channel: 0, isDrum: false, notes: [{ time: 1, midi: 60, velocity: 1, duration: 0.4 }] },
  ] }, [ts(0), ts(1)], 'all')
  check(parsedDrumPts.length === 1 && near(parsedDrumPts[0].time, 1), 'a stamped drum track makes no wait points either')

  console.log(`waitMode strip path: ${pass} passed, ${fail} failed`)
  console.groupEnd()
  return fail
}
