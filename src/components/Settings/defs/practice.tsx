import { BookOpen, PanelLeftClose, Hand, Activity, Expand, StepForward, Tag, Hourglass, TriangleAlert } from 'lucide-react'
import { useMemo, type CSSProperties } from 'react'
import { useStore } from '../../../store'
import { Switch, InlineIcon, SubLabel, HelpText, ButtonRow, OptionBtn } from '../controls'
import { buildWaitPoints } from '../../../utils/waitMode'
import type { SettingDef } from '../types'
import { t } from '../../../utils/i18n'
import Tooltip from '../../Tooltip'

const PrompterIcon = () => (
  <svg xmlns="http://www.w3.org/2000/svg" width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M3 7V5a2 2 0 0 1 2-2h2"/><path d="M17 3h2a2 2 0 0 1 2 2v2"/><path d="M21 17v2a2 2 0 0 1-2 2h-2"/><path d="M7 21H5a2 2 0 0 1-2-2v-2"/><rect width="10" height="8" x="7" y="8" rx="1"/></svg>
)

// A pace slider — one end of the Follow-my-pace clamp range, shown in % of
// the chosen tempo (same shape as the Visual Effects sliders in pianoRoll.tsx)
function PaceSlider({ label, value, min, max, onChange }: {
  label: string; value: number; min: number; max: number; onChange: (v: number) => void
}) {
  return (
    <>
      <SubLabel>{`${label} — ${Math.round(value * 100)}%`}</SubLabel>
      <Tooltip title={t`Drag to change`} oneLine wrapperStyle={{ display: 'block', width: '100%' }}>
        <input
          type="range" min={min} max={max} step={0.05} value={value}
          onChange={e => onChange(Number(e.target.value))}
          className="orfeo-slider-amber"
          style={{ '--fill': `${((value - min) / (max - min)) * 100}%` } as CSSProperties}
        />
      </Tooltip>
    </>
  )
}

// A seconds slider — the Play-ahead window, shown in seconds (same shape as
// the Pace sliders above it)
function SecSlider({ label, value, min, max, onChange }: {
  label: string; value: number; min: number; max: number; onChange: (v: number) => void
}) {
  return (
    <>
      <SubLabel>{value > 0 ? `${label} — ${value.toFixed(1)} s` : `${label} — ${t`off`}`}</SubLabel>
      <Tooltip title={t`Drag to change`} oneLine wrapperStyle={{ display: 'block', width: '100%' }}>
        <input
          type="range" min={min} max={max} step={0.1} value={value}
          onChange={e => onChange(Number(e.target.value))}
          className="orfeo-slider-amber"
          style={{ '--fill': `${((value - min) / (max - min)) * 100}%` } as CSSProperties}
        />
      </Tooltip>
    </>
  )
}

// Wait Mode — what the player must play, and how strict a chord must be
function WaitModeExtra() {
  const on = useStore(s => s.waitModeEnabled)
  const scope = useStore(s => s.waitScope)
  const setScope = useStore(s => s.setWaitScope)
  const chords = useStore(s => s.waitChords)
  const setChords = useStore(s => s.setWaitChords)
  const follow = useStore(s => s.waitFollowPace)
  const minPace = useStore(s => s.waitFollowMin)
  const maxPace = useStore(s => s.waitFollowMax)
  const earlySec = useStore(s => s.waitEarlySec)
  const wrongSound = useStore(s => s.waitWrongSound)
  const midi = useStore(s => s.midi)
  const tracks = useStore(s => s.tracks)
  // A hand scope only works when the song actually has notes of that hand:
  // with none there is nothing to wait for and the song would just play
  // through — say so, instead of leaving that a puzzle (the report: "the
  // piano plays some notes on its own when i don't do anything").
  const handEmpty = useMemo(
    () => !!midi && scope !== 'all' && buildWaitPoints(midi, tracks, scope).length === 0,
    [midi, tracks, scope],
  )
  if (!on) return null
  return (
    <>
      <SubLabel>{t`You play`}</SubLabel>
      <ButtonRow>
        <OptionBtn active={scope === 'all'} onClick={() => setScope('all')}>{t`All notes`}</OptionBtn>
        <OptionBtn active={scope === 'right'} onClick={() => setScope('right')}>{t`Right hand`}</OptionBtn>
        <OptionBtn active={scope === 'left'} onClick={() => setScope('left')}>{t`Left hand`}</OptionBtn>
      </ButtonRow>
      {handEmpty ? (
        <HelpText>
          <InlineIcon><TriangleAlert size={11} /></InlineIcon>{' '}
          {t`This song has no notes for that hand — Orfeo would never pause. Turn on “Hand tags” below to see which notes Orfeo counts as which hand, or practise All notes.`}
        </HelpText>
      ) : (
        <HelpText>
          {scope === 'all'
            ? t`Every visible track's notes — the whole thing, as written.`
            : t`The chosen hand's notes, as Orfeo marked them (see “Hand tags” below — the Note Editor can correct them); everything else accompanies you.`}
        </HelpText>
      )}
      <SubLabel>{t`A chord counts when`}</SubLabel>
      <ButtonRow>
        <OptionBtn active={chords === 'any'} onClick={() => setChords('any')}>{t`Any one key`}</OptionBtn>
        <OptionBtn active={chords === 'all'} onClick={() => setChords('all')}>{t`All keys together`}</OptionBtn>
      </ButtonRow>
      <HelpText>
        {chords === 'any'
          ? t`One correct key of the group carries the song on — for practising melody or chords alone.`
          : t`Every key of the group must be held together — for playing the whole thing as written.`}
      </HelpText>
      <SubLabel>{t`A wrong key`}</SubLabel>
      <Switch value={wrongSound} onChange={useStore.getState().setWaitWrongSound} label={t`Plays a soft thud instead of its note`} />
      <HelpText>
        {t`While Orfeo waits, a key that is not one of the waited-for ones plays a gentle muted thud instead of its own note — the mistake is heard without the wrong note of the piece sounding. Deliberately nothing like PianoBooster's punishing distorted blast.`}
      </HelpText>
      <SubLabel>{t`Play-ahead window`}</SubLabel>
      <SecSlider label={t`Play-ahead window`} value={earlySec} min={0} max={5} onChange={useStore.getState().setWaitEarlySec} />
      <HelpText>
        {earlySec > 0
          ? t`Play the next note this early and it still counts: the song goes straight to it instead of making you play it twice — you lead, the music follows. At how far ahead the next note may be; 0 waits until the roll reaches it.`
          : t`Off: the roll must reach the note before a press counts. Raise it if you keep having to play the same note twice when you're a little ahead of the music.`}
      </HelpText>
      <SubLabel>{t`Between the notes`}</SubLabel>
      <Switch value={follow} onChange={useStore.getState().setWaitFollowPace} label={t`Follow my pace`} />
      <HelpText>
        {follow
          ? t`The music between the waited notes plays in time with you: hesitate and it slows with you, keep time and it keeps up — the piece keeps sounding like itself while you practise, instead of bursts at full tempo between your notes.`
          : t`The music between the waited notes always plays at full tempo, no matter how slowly you play.`}
      </HelpText>
      {follow && (
        <>
          <PaceSlider label={t`Slowest pace`} value={minPace} min={0.2} max={1} onChange={useStore.getState().setWaitFollowMin} />
          <HelpText>
            {t`How slowly the music between the notes will follow you when you take your time. Raise it if the accompaniment drags while you practise; at 100% it never drops below the tempo you chose.`}
          </HelpText>
          <PaceSlider label={t`Fastest pace`} value={maxPace} min={1} max={2.5} onChange={useStore.getState().setWaitFollowMax} />
          <HelpText>
            {t`How fast the music between the notes may hurry to catch up after you took your time.`}
          </HelpText>
        </>
      )}
    </>
  )
}

export const PRACTICE_DEFS: SettingDef[] = [
  {
    id: 'stepThrough', icon: StepForward, kind: 'switch',
    Control: () => { const v = useStore(s => s.stepThroughEnabled); return <Switch value={v} onChange={useStore.getState().setStepThroughEnabled} label={t`Step Through`} /> },
    Description: () => {
      const arrow = (a: string) => <span style={{ color: 'var(--text-amber)', fontStyle: 'normal' }}>{a}</span>
      return <>{t`Each press of`} {arrow('←')} {t`or`} {arrow('→')} {t`(or the arrows in the keyboard bar) steps back or forward to the next note or chord, plays it, lights it and moves the playhead there. Shift jumps a whole bar.`}</>
    },
  },
  {
    id: 'waitMode', icon: Hourglass, kind: 'switch', Extra: WaitModeExtra,
    Control: () => { const v = useStore(s => s.waitModeEnabled); return <Switch value={v} onChange={useStore.getState().setWaitModeEnabled} label={t`Wait Mode`} /> },
    Description: () => {
      return <>{t`Playback pauses at each note or chord of the part you practise, until you play it — on your MIDI keyboard or by clicking the on-screen keys. A`} <InlineIcon><Hourglass size={11} /></InlineIcon> {t`button beside the loop switch in the top bar turns it on and off.`} {t`Keys still to play pulse on the keyboard; a wrong key flashes red, so what you press is always visible.`}</>
    },
  },
  {
    id: 'chordPrompter', icon: BookOpen, kind: 'switch',
    Control: () => { const v = useStore(s => s.chordPrompterEnabled); return <Switch value={v} onChange={useStore.getState().setChordPrompterEnabled} label={t`Chord Prompter`} /> },
    Description: () => <>{t`Shows past, current and upcoming chords during playback. Click`} <InlineIcon><PrompterIcon /></InlineIcon> {t`icon above keyboard to enable it.`}</>,
  },
  {
    id: 'closePanels', icon: PanelLeftClose, kind: 'switch',
    Control: () => { const v = useStore(s => s.autoCollapseDrawers); return <Switch value={v} onChange={useStore.getState().setAutoCollapseDrawers} label={t`Close panels on playback`} /> },
    Description: () => <>{t`Automatically hide side panels during playback to maximize the piano roll view. For full-screen view click`} <InlineIcon><Expand size={10} /></InlineIcon> {t`to enter presentation mode.`}</>,
  },
  {
    id: 'handTags', icon: Tag, kind: 'switch',
    Control: () => { const v = useStore(s => s.showHandLetters); return <Switch value={v} onChange={useStore.getState().setShowHandLetters} label={t`Hand tags`} /> },
  },
  {
    id: 'trackVu', icon: Activity, kind: 'switch',
    Control: () => { const v = useStore(s => s.trackVuColorEnabled); return <Switch value={v} onChange={useStore.getState().setTrackVuColorEnabled} label={t`Track color VU meters`} /> },
  },
]
