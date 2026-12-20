# Orfeo — Wait Mode

[![Latest release](https://img.shields.io/github/v/release/happygam69/Orfeo-wait-mode?label=release&color=e6ac4d)](https://github.com/happygam69/Orfeo-wait-mode/releases/latest)
[![License: GPL-3.0-or-later](https://img.shields.io/badge/license-GPL--3.0--or--later-4c9a5e.svg)](LICENSE.md)
[![Platform: Windows 10/11](https://img.shields.io/badge/platform-Windows%2010%2F11-4c8bf5.svg)](#download)
[![Tests](https://github.com/happygam69/Orfeo-wait-mode/actions/workflows/test.yml/badge.svg?branch=main)](https://github.com/happygam69/Orfeo-wait-mode/actions/workflows/test.yml)
[![Website](https://img.shields.io/badge/website-happygam69.github.io%2FOrfeo--wait--mode-e6ac4d.svg)](https://happygam69.github.io/Orfeo-wait-mode/)

**Wait Mode**: playback pauses at each note or chord you need to play, and
carries on when you play it.

> **This is a fork.** Everything except Wait Mode comes from upstream
> [Squarebow/Orfeo](https://github.com/Squarebow/Orfeo); all credit for Orfeo
> belongs to SquareBow and its contributors. The official app, manual and
> downloads live at [Squarebow/Orfeo](https://github.com/Squarebow/Orfeo) and
> [orfeo.cc](https://orfeo.cc). Wait Mode is not in the official builds.

**[Download for Windows](https://github.com/happygam69/Orfeo-wait-mode/releases/latest)** — installer and portable `.exe` · **[Landing page](https://happygam69.github.io/Orfeo-wait-mode/)** — screenshots, FAQ and checksums

📖 **User manual (upstream Orfeo): [orfeo.cc/docs](https://orfeo.cc/docs)** — Wait Mode is documented [below](#wait-mode) and in the in-app Settings descriptions.

Orfeo is free. If it helps your playing, you can support the upstream author on [Ko-fi](https://ko-fi.com/squarebow) or [GitHub Sponsors](https://github.com/sponsors/Squarebow).

![Orfeo mid-playback: falling notes on the keyboard, keys lit in track colours, the live chord name above](.github/images/orfeo-hero.webp)

---

Orfeo is a free, open-source, cross-platform desktop app that turns MIDI files into an
interactive piano lesson: notes fall onto a virtual keyboard in real time, keys
light up as they play, and you can slow down, loop, transpose, and explore any
passage at your own pace. Real-time chord detection, hand-coloured keys,
interactive chord and scale explorers, a full mixer, and per-note editing — with
a piano roll that looks like it was built this decade.

It's not a game — no scoring, no streaks, no subscription. No account, no
telemetry; MIDI files are processed entirely on your device.

## Contents

- [Wait Mode](#wait-mode)
- [Who is this for?](#who-is-this-for)
- [What's different from upstream](#whats-different-from-upstream)
- [Features](#features)
- [Download](#download)
- [Documentation](#documentation)
- [Building from source](#building-from-source)
- [Translations](#translations)
- [FAQ](#faq)
- [Why Orfeo](#why-orfeo)
- [License](#license)

---

## Wait Mode

Playback pauses just before each note or chord of the part you are practising,
and carries on when you play it — on a MIDI keyboard or by clicking the
on-screen keys. The part you play is silent in Orfeo's own playback, so you
hear yourself over the accompaniment.

Turn it on with the **hourglass** button beside the loop switch in the top bar,
or in **Settings › Practice**. Wait Mode settings are only in the Settings
window (`Ctrl` `,` → **Practice**), not in the left-hand Setup tab. There you
can also pick:

<img src=".github/images/waitmode-topbar.png" alt="Wait Mode hourglass button in the top bar" width="720">

- **You play** — all notes, right hand, or left hand. Hidden tracks and drums
  are never waited for, and if a hand has no notes in the song, Settings tells
  you.
- **A chord counts when** — any one correct key sets it off, or every key has
  to be held together.
- **A wrong key** — plays a soft, muted thud instead of its own note (or leave
  it off and hear the key itself); the red flash stays either way.
- **Play-ahead window** — half a second by default. Play the next note this
  early and the song goes straight to it instead of making you play it twice,
  gliding the roll there; `0` waits for the roll.
- **Follow my pace** (*Between the notes*) — off by default. Turn it on and the
  accompaniment between waited notes slows and hurries with you, within
  *Slowest pace* (default 50%) and *Fastest pace* (default 180%). Leave it off
  to keep the chosen tempo.

<img src=".github/images/waitmode-settings.png" alt="Wait Mode options in Settings › Practice" width="820">

While Orfeo waits, the keys to play pulse amber on the keyboard, and pauses are
legato: sounding notes ring on, and the key you play rings until you let go.
Switching it on mid-song, scrubbing, looping and count-ins all carry on from
the playhead — never back to the start.

Follow-my-pace and legato pauses work on the **GM** and **Studio** engines; the
beta **Native** engine waits and resumes like Pause and keeps the chosen tempo.
The wrong-note thud sounds on every engine.

---

## Who is this for?

Wait Mode is for anyone learning piano from MIDI files who wants the song to
wait for their hands: beginners working out a new piece note by note, returners
practising one hand or one tricky passage, piano teachers using MIDI files in
lessons, and anyone looking for a free, open-source, patient alternative to
Synthesia-style practice apps. No scoring, no streaks, no subscription, no
account.

- **Practising from MIDI files?** Import `.mid`, `.midi`, MusicXML, Guitar Pro,
  Capella or karaoke `.kar`, and let Wait Mode pause at every note or chord you
  need to play.
- **No MIDI keyboard?** Click the on-screen keys with your mouse — Wait Mode
  waits for those too. With a hardware MIDI keyboard you get true sustain and
  multi-device support.
- **Learning by ear or by eye?** Falling notes, lit keys, a live chord name, a
  metronome, tempo control and loop regions give you as much or as little help
  as you want.

---

## What's different from upstream

On top of [Orfeo v1.8.3](https://github.com/Squarebow/Orfeo/releases/tag/v1.8.3):

- **Wait Mode** — the practice pause described [above](#wait-mode), with its
  own Settings › Practice options and a top-bar toggle; preferences are saved
  between launches.
- **Hand tags for unnamed two-track piano files** — two unnamed keyboard tracks
  of one family are read as the two staves (upper = right hand), in Wait Mode
  and wherever Hand tags are used.
- Version `1.8.3-waitmode`; the details and fixes are in
  [docs/CHANGELOG.md](docs/CHANGELOG.md).

Full code difference from v1.8.3:
[compare `9c85a03...main`](https://github.com/happygam69/Orfeo-wait-mode/compare/9c85a03...main).

---

## Features

### Piano Roll & Playback

- **Import** `.mid` / `.midi`, plus MusicXML, Guitar Pro, Capella, and karaoke
  `.kar` (converted automatically)
- **Falling-note piano roll** onto a 61 / 73 / 88-key keyboard, colour-coded per
  track, pixel-aligned to each key. Small studio keyboards get their own 25 / 37 /
  49-key sizes with octave buttons (*Portable keyboards*), and every size change
  glides smoothly
- **Tempo control** — slow down or speed up without changing pitch; long-press
  the BPM arrows to glide to a target, or double-click the BPM to type one
- **Change key** — transpose the whole piece by semitones
- **Loop region** — draw a loop directly on the waterfall and drill any section
- **Metronome** — follows the file's embedded tempo map through mid-song changes;
  right-click for volume and count-in
- **Count-in** — 1–4 bars of clicks before the music starts, at the song's real
  tempo, leading straight into the first note
- **Skip empty bars** — songs open where the music starts, with silent lead-in
  bars left out (a drum count-in can stay); the file itself is never changed
- **Tap Tempo** — fix songs whose bar lines and metronome don't match the music:
  tap along on Space or a MIDI key, and Orfeo lines your beat up with the song's
  own drums and bass, remembers it for that song, and never touches the file
- **Rebuild tempo** — for a song that's wrong from the start, tap it again from
  the beginning in File Info, or copy the bars and tempo from a better version of
  the song in your Library
- **Bars of any length** — type the beats in a bar or a repeating pattern like
  *3 3 3 4*, change the bars from any point in a song, and get a hint when the
  music repeats over a length your bars can't fit
- **Tempo warnings** — optional marks in the Library and the top bar for songs
  whose bar lines and metronome don't match the music's beat
- **Tracks panel & Console Mixer** — mute, solo, recolour, show/hide tracks
  (hide a part to hear it as accompaniment without seeing it on the roll or keys);
  per-channel volume, pan, chorus, reverb with live VU meters; master Tone and
  Compressor
- **Edits badge** — counts your unsaved changes next to the song length; hover
  for the list, click to save them all at once. Tracks panel changes (mute, show
  and hide, keyboard lights) are for the session, or saved with the song when you
  turn on *Save track changes*
- **Focus Mode** — one click to hear keys, bass and drums but see only the keys;
  click again and every track comes back as it was
- **Export to audio** — save any song as MP3 (320 kbps) or WAV (CD quality):
  as written, keys + bass + drums only, or exactly as you hear it (tempo, key,
  muted parts, Mixer, loop), with the Studio or Native sound
- **Presentation Mode** (`F11`) — distraction-free view of just the roll and
  keyboard

### Interactive Keyboard

- **Click or drag** to play; drag across keys for glissando
- **Docked or floating** — a draggable, resizable panel for multi-window setups
- **Key highlighting** in track colour, with the chord name shown live above
- **Automated hand assignment** — notes colour-code by which hand plays
  them, in Practice (moving split line) or Performance (per-note tags) mode, with
  optional colourblind-friendly L/R badges, and **hand colours** of your choice
  (ready-made pairs, colour-blind friendly ones included, or your own). A piano on
  two staves takes its hands from the staves; otherwise Orfeo works them out and
  says how sure it is ("about 95% likely right"), then loops the passages it's
  least sure of so you can keep them or fix them
- **Hardware MIDI input** — play along on a real keyboard with true sustain and
  multi-device support. A dedicated *MIDI Keyboard* page in Settings lists every
  keyboard by name and sets touch response, pedals and controls, and a double-note
  filter, with a **Delay check** that shows where every millisecond between key and
  speaker goes. Orfeo learns each keyboard's number of keys once (press the lowest
  and highest key), and a keyboard with lighted keys can show the song's notes
- **Step Through** — walk through a song one note or chord at a time with `→` and
  `←`, at your own pace
- **Wait Mode** — playback pauses at each note or chord until you play it, on a
  MIDI keyboard or by clicking the on-screen keys. Practise all notes or one
  hand, pick whether a chord needs one key or all of them, play ahead of the
  roll, follow your own pace, and hear a soft thud instead of a wrong note.
  [Read more →](#wait-mode)

### Chord & Scale Explorers

- **Chord Explorer** — browse and audition any chord in any key; filter by hand
  span or note count; cycle inversions; play progressions in nine chord
  styles
- **Scale Explorer** — interactive Circle of Fifths; ten scale types, each with
  its diatonic chords and Roman numerals
- **Real-time chord detection** with three tracking modes (Auto, Harmony,
  Follow Instrument)
- **Chord Prompter** — a lead-sheet-style past / current / next readout synced
  to playback
- **Chord Transcription** *(beta)* — generate a printable chord chart PDF for
  any file
- **Lock-a-Chord** — `Shift`+click any 3+ keys to build and lock a chord, then
  cycle inversions

### MIDI Editing

- **MIDI Playback Editor** — exclude, rename, recolour, reassign instrument,
  merge, and split-hands tracks; saves an `_ORFEO_vN.mid` copy without touching
  the original (a new version when the music changes, the same copy otherwise)
- **Note Editor** — move, resize, add, delete, and re-velocity individual notes
  on the roll, with marquee / lasso / pen tools and full undo/redo
- **MIDI library** — browse a folder, star favourites, fuzzy-search, auto-refresh,
  and show *Artist - Song* files song first with one click. Tag songs your way, see
  which have lyrics, plan a session with the **practice queue**, and widen the
  Library by dragging its edge
- **Open with Orfeo** — double-click a `.mid`, `.midi` or `.kar` file to open it
- **Edit history embedded in the file** — travels with the `.mid` anywhere,
  survives reinstalls

### Visual Flourishes

- **Hit effects** — seven optional particle animations where notes strike the
  keyboard (glow bloom, ripple ring, particle burst, smoke plume, colour aura,
  starburst nova, comet trail), with custom colour and a real bloom filter

### Audio

- **Master volume** — a physical-feeling toolbar knob, persists across sessions
- **Three sound engines** — **GM** (General MIDI: instant, no download),
  **Studio** (SpessaSynth + downloadable SF2/SF3 soundfonts, GeneralUser GS by
  default) for far richer sound, and **Native** *(beta, Windows only for now)*,
  which plays the same
  soundfonts straight to your sound card so a MIDI keyboard is heard in under
  10 ms. Native mixes songs like Studio and has two modes: **Shared** (other apps
  keep playing) and **Exclusive** (the shortest latency from keyboard to speaker,
  3-10 ms in average, depending on your sound card). A connected keyboard switches
  it to Exclusive by itself
- **Your own mix, played as written** — both engines follow a song's own volume
  swells and fades, tracks sharing a MIDI channel share its mix, and parts that
  change instrument mid-song switch at the right moment

### Settings

- **Setup** — the everyday switches (sound engine, Focus mode, Tap Tempo, note
  names, key range, zoom…) in the left panel, each with a one-line explanation
- **Settings window** (`Ctrl` `,`) — every setting in eleven groups with full
  descriptions, a search box, and a link to the matching page of the online
  manual. Hints can be switched off with the *Tooltips* switch under Appearance
- **Note names your way** — English, German, Solfège or **Sargam** (in Latin
  letters or Devanagari), with chord names kept Western
- **Your language** — a language switcher with the community translations
  (see [Translations](#translations))
- **Two short tours** on a first start show where everything is

Full walkthrough of upstream features: **[orfeo.cc/docs](https://orfeo.cc/docs)**.
Wait Mode is documented [above](#wait-mode).

---

## Download

**Wait Mode is not in the official Orfeo releases or Microsoft Store build.**
The latest release is
[v1.8.3-waitmode](https://github.com/happygam69/Orfeo-wait-mode/releases/tag/v1.8.3-waitmode) —
Windows 10/11 (x64), installer and portable build:

- **[Download the Windows installer](https://github.com/happygam69/Orfeo-wait-mode/releases/download/v1.8.3-waitmode/Orfeo-Setup-1.8.3-waitmode.exe)** (recommended)
- **[Download the portable build](https://github.com/happygam69/Orfeo-wait-mode/releases/download/v1.8.3-waitmode/Orfeo-1.8.3-waitmode-portable.exe)** (no install)
- [All releases, notes and checksums](https://github.com/happygam69/Orfeo-wait-mode/releases)

macOS and Linux builds aren't part of this release yet. When published, the
files use the same names as upstream:

<table width="100%">
<colgroup><col width="14%"><col width="40%"><col width="46%"></colgroup>
<thead><tr><th>System</th><th>File</th><th>Use</th></tr></thead>
<tbody>
<tr><td>Windows</td><td><code>Orfeo-Setup-&lt;version&gt;.exe</code></td><td>Installer</td></tr>
<tr><td>Windows</td><td><code>Orfeo-&lt;version&gt;-portable.exe</code></td><td>Portable — no installation, runs from anywhere</td></tr>
<tr><td>macOS</td><td><code>Orfeo-&lt;version&gt;-mac-arm64.dmg</code></td><td>Apple Silicon (M1 and newer)</td></tr>
<tr><td>macOS</td><td><code>Orfeo-&lt;version&gt;-mac-x64.dmg</code></td><td>Intel Macs</td></tr>
<tr><td>Linux (experimental)</td><td><code>Orfeo-&lt;version&gt;-linux-amd64.deb</code></td><td>Ubuntu, Debian, Mint, Pop!_OS…</td></tr>
<tr><td>Linux (experimental)</td><td><code>Orfeo-&lt;version&gt;-linux-x86_64.rpm</code></td><td>Fedora, openSUSE…</td></tr>
<tr><td>Linux (experimental)</td><td><code>Orfeo-&lt;version&gt;-linux-x86_64.AppImage</code></td><td>Any other distribution, no installation</td></tr>
</tbody>
</table>

These are community builds: not code-signed, not submitted to the Microsoft
Store, and not supported by upstream. Updates are manual — use *Check for
updates* in Settings to open the
[Releases](https://github.com/happygam69/Orfeo-wait-mode/releases) page.

### Windows SmartScreen and checksums

Because these builds aren't code-signed yet, Windows SmartScreen may show
**“Windows protected your PC”** the first time you run the installer or portable
app. Click **More info → Run anyway**. Only download from this repository's
Releases page, and verify the SHA-256 if you want to be sure:

| File | SHA-256 |
| --- | --- |
| `Orfeo-Setup-1.8.3-waitmode.exe` | `EAA31C91EE1566772AB3CAE1E87DF58C9FC3697EE8EB7BD623CC4508080F43D0` |
| `Orfeo-1.8.3-waitmode-portable.exe` | `17D2BC6DBAA8737D595F702A15E3518253D3CDC771EC70B9F8EE18C44C3DD07A` |

The same hashes are attached to the release as
[`SHA256SUMS.txt`](https://github.com/happygam69/Orfeo-wait-mode/releases/download/v1.8.3-waitmode/SHA256SUMS.txt).
In PowerShell, run
`Get-FileHash .\Orfeo-Setup-1.8.3-waitmode.exe -Algorithm SHA256` and compare the
result.

Looking for the official app without Wait Mode? Grab it from the upstream
[Releases](https://github.com/Squarebow/Orfeo/releases) page or the
[Microsoft Store](https://apps.microsoft.com/detail/9NJ9Q01P8JQD). Upstream
installation details are in [docs/INSTALLATION.md](docs/INSTALLATION.md).

---

## Documentation

The online **User manual** and **Roadmap** document upstream Orfeo; Wait Mode
is described [above](#wait-mode), in the in-app Settings descriptions, and in
the changelog. The other local guides are upstream documentation and may refer
to the upstream repository.

<table width="100%">
<colgroup><col width="20%"><col width="80%"></colgroup>
<thead><tr><th>Document</th><th>What's in it</th></tr></thead>
<tbody>
<tr><td><a href="https://orfeo.cc/docs">User manual (upstream)</a></td><td>The complete guide to Orfeo — Play, Edit, Practice, Manage files, Extras (online at orfeo.cc)</td></tr>
<tr><td><a href="https://orfeo.cc/docs/support/roadmap">Roadmap (upstream)</a></td><td>What is being built next upstream</td></tr>
<tr><td><a href="docs/SHORTCUTS.md">Shortcuts</a></td><td>Every keyboard and mouse gesture</td></tr>
<tr><td><a href="docs/INSTALLATION.md">Installation</a></td><td>Downloads for each system, updates, where data lives</td></tr>
<tr><td><a href="docs/ARCHITECTURE.md">Architecture</a></td><td>How Orfeo is built and why</td></tr>
<tr><td><a href="docs/CHANGELOG.md">Changelog</a></td><td>Release history, including the Wait Mode changes</td></tr>
<tr><td><a href="docs/CONTRIBUTING.md">Contributing</a></td><td>Build from source, cut a release</td></tr>
</tbody>
</table>

---

## Building from source

```bash
git clone https://github.com/happygam69/Orfeo-wait-mode.git
cd Orfeo-wait-mode
npm install
npm run dev
```

Requires [Node.js](https://nodejs.org) 20 LTS or newer. Run the test suite with
`npm test` and the type check with `npm run typecheck`. Full build and release
instructions, including macOS/Linux, are in
[docs/CONTRIBUTING.md](docs/CONTRIBUTING.md) (written for upstream Orfeo).

---

## Translations

The rest of Orfeo's interface uses the community translations maintained on
upstream's [Weblate](https://hosted.weblate.org/engage/orfeo/). Wait Mode's
interface text is currently English-only; the new strings live in
`src/i18n/locales/en.json` and other languages fall back to English for them.

---

## FAQ

<details>
<summary><b>Is Wait Mode in the official Orfeo app?</b></summary>

No. Wait Mode is added on top of upstream Orfeo v1.8.3 and isn't in the
official downloads, Microsoft Store build or
[orfeo.cc/docs](https://orfeo.cc/docs). If upstream adopts Wait Mode, these
builds may no longer be needed — until then, use a build from the
[Releases](https://github.com/happygam69/Orfeo-wait-mode/releases) page.

</details>

<details>
<summary><b>Is Orfeo free?</b></summary>

Yes — completely free and open source (GPL-3.0-or-later). No subscription, no
paywalled features, no account.

</details>

<details>
<summary><b>Does it need an account or an internet connection?</b></summary>

No account, no login, no telemetry — and no internet connection is needed to
play, practise or edit. MIDI files are processed entirely on your device, and
every sound engine works offline: the default sound set (GeneralUser GS)
ships inside the installer.

Orfeo only goes online when you ask it to, or to check for updates:

- **Extra sound sets** (FluidR3 GM ~142 MB, MuseScore General ~38 MB) are not
  in the installer; each is downloaded once, only when you press its download
  button in Settings → Audio, and kept in `%APPDATA%\Orfeo\soundfonts\`
  (your own imported `.sf2` / `.sf3` files go there too).
- **Updates:** automatic updates are disabled in these builds. The update
  button opens the
  [Releases](https://github.com/happygam69/Orfeo-wait-mode/releases) page so
  you can download a newer build yourself. (The official upstream build checks
  GitHub for new releases when it starts; the Store build updates through the
  Microsoft Store.) Offline, none of this happens.
- **Links** (user manual, GitHub) open in your web browser.

</details>

<details>
<summary><b>What platforms does Orfeo run on?</b></summary>

Windows 10/11, with an installer and a portable build; macOS on Apple
Silicon and Intel Macs; and Linux on x64 as AppImage, `.deb` and `.rpm`.
Upstream details are in [INSTALLATION.md → macOS](docs/INSTALLATION.md#macos)
and [INSTALLATION.md → Linux](docs/INSTALLATION.md#linux); the Linux builds are
**experimental**. Builds for these platforms appear on the
[Releases](https://github.com/happygam69/Orfeo-wait-mode/releases) page when
published; if a build for your platform is missing, build from source.

</details>

<details>
<summary><b>Where do I report a bug or ask about Wait Mode?</b></summary>

For Wait Mode or anything specific to these builds, use
[the issues page](https://github.com/happygam69/Orfeo-wait-mode/issues). For
upstream Orfeo itself, use
[upstream's issues](https://github.com/Squarebow/Orfeo/issues).

</details>

<details>
<summary><b>Does Orfeo support Finale, Sibelius, or MuseScore files?</b></summary>

Not their native formats directly — but all three export MusicXML, which Orfeo
imports and converts to MIDI automatically. Guitar Pro, Capella, and karaoke
`.kar` files are supported natively too.

</details>

<details>
<summary><b>What MIDI files work best?</b></summary>

Real, human-performed files with natural rubato and mid-song tempo changes —
Orfeo tracks the tempo map properly instead of assuming a flat click. Cleanly
quantized files work great too. Messy downloads can be cleaned up with the
Playback and Note editors without touching the original.

</details>

---

## Why Orfeo

Before Synthesia there was [Rondo](https://macsim.app/rondo/) — a lovely,
Mac-only MIDI learning app with a scrolling piano roll, tempo slowdown, and
track filtering. Development stopped and it no longer runs on modern macOS. The
alternative that filled the gap became expensive and gamified, and hasn't
meaningfully modernized in years.

Orfeo picks up Rondo's idea, rebuilt from scratch as an actively maintained,
cross-platform app with one goal: **make the music itself — not the app
around it — the focus.** Free forever, no gamification, real rubato support,
open source, and a modern interface.

*Inspired by [Rondo](https://macsim.app/rondo/) (RIP).*

---

## License

GPL-3.0-or-later © [SquareBow](https://github.com/Squarebow) and Orfeo
contributors — see [LICENSE.md](LICENSE.md). Wait Mode changes ©
[happygam69](https://github.com/happygam69), released under the same license.
Bundles GSAP under a separate additional-permission grant; see the top of
[THIRD_PARTY_LICENSES.md](THIRD_PARTY_LICENSES.md).
