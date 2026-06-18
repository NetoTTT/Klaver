# Klaver

Piano learning app for Windows. Load a MIDI file, follow the falling notes, and practice at your own pace with the built-in SF2 synthesizer.

## Features

- MIDI file playback with scrolling note waterfall
- SF2 piano synthesizer with several bundled soundfonts
- Practice mode: freeze the timeline until you play the correct notes
- Sustain pedal support (hold Space or lock with the pedal button)
- Per-track colors and visibility controls
- Transpose support

## Installation

Download the latest installer from the [Releases](../../releases) page and run it.

## Building from source

Requirements: [Node.js 20+](https://nodejs.org), [Rust stable](https://rustup.rs), [Tauri v2 prerequisites](https://tauri.app/start/prerequisites/)

```
npm install
npm run tauri build
```

## Development

```
npm install
npm run tauri dev
```
