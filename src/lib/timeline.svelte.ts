import type { MidiFile, MidiNote } from './midi-file.js';
import { transposedMidi } from './midi-file.js';
import { noteState, liveNotes } from './notes.svelte.js';
import { practiceState } from './practice.svelte.js';

// Notes starting within this window of each other are treated as one chord
const CHORD_WINDOW = 0.05; // 50 ms

class Timeline {
  file     = $state<MidiFile | null>(null);
  playhead = $state(0);
  playing  = $state(false);
  speed    = $state(1);

  private _activeSet          = new Set<number>();
  // MIDI → note.time of the note currently "responsible" for that MIDI being active.
  // Used to detect same-pitch retriggers for smooth SynthControl note transitions.
  private _activeNoteSource   = new Map<number, number>();
  // End of the last chord's detection window — prevents re-detecting notes that
  // were already part of a chord (including notes spread within CHORD_WINDOW).
  // Initialized to -0.001 so notes at t=0 are captured on the first tick.
  private _chordWindowEnd     = -0.001;

  get duration() { return this.file?.duration ?? 0; }
  get bpm()      { return this.file?.bpm ?? 120; }

  load(f: MidiFile) {
    this.file = f;
    this.playhead = 0;
    this.playing = false;
    this._activeSet.clear();
    this._activeNoteSource.clear();
    this._chordWindowEnd = -0.001;
    noteState.pressed    = new Set();
    noteState.noteColors = new Map();
  }

  seek(t: number) {
    this.playhead = Math.max(0, Math.min(this.duration, t));
    this._chordWindowEnd = this.playhead - 0.001;
    this._activeNoteSource.clear();
    this._syncPianoKeys();
  }

  toggle() {
    if (this.playhead >= this.duration) {
      this.playhead = 0;
      this._chordWindowEnd  = -0.001;
      this._activeNoteSource.clear();
    }
    this.playing = !this.playing;
  }

  tick(delta: number) {
    if (!this.playing || !this.file) return;

    // Practice mode: freeze when waiting for user input
    if (practiceState.active && practiceState.waiting) return;

    const prevT = this.playhead;
    this.playhead = Math.min(this.duration, this.playhead + delta * this.speed);
    if (this.playhead >= this.duration) this.playing = false;

    this._syncPianoKeys(prevT);

    if (!practiceState.active || practiceState.practiceTracks.size === 0) {
      // Keep the window end just behind the cursor so practice starts fresh
      this._chordWindowEnd = prevT - 0.001;
      return;
    }

    // Use the chord window end as the lower search bound to skip re-detection of
    // notes that were already collected in the last chord (including spread notes).
    const effectivePrevT = Math.max(prevT, this._chordWindowEnd);
    const pending = this._findNewPracticeNotes(effectivePrevT, this.playhead);
    if (pending.size > 0) {
      let earliest = Infinity;
      for (const t of pending.values()) if (t < earliest) earliest = t;
      this.playhead        = earliest;
      this._chordWindowEnd = earliest + CHORD_WINDOW;
      practiceState.waitFor(new Set(pending.keys()));
    }
  }

  // Find practice-track notes that newly entered [prevT, curT].
  // Returns Map<midi, startTime>. Collects the full chord (within CHORD_WINDOW).
  private _findNewPracticeNotes(prevT: number, curT: number): Map<number, number> {
    const found = new Map<number, number>();
    if (!this.file) return found;

    // First pass: find the earliest new note start time (>= prevT to capture t=0)
    let earliest = Infinity;
    for (const track of this.file.tracks) {
      if (!track.visible || !practiceState.practiceTracks.has(track.index)) continue;
      for (const note of track.notes) {
        if (note.time > curT + 0.1) break;
        if (note.time >= prevT && note.time <= curT && note.time < earliest)
          earliest = note.time;
      }
    }
    if (earliest === Infinity) return found;

    // Second pass: collect all practice notes within chord window of earliest
    const windowEnd = earliest + CHORD_WINDOW;
    for (const track of this.file.tracks) {
      if (!track.visible || !practiceState.practiceTracks.has(track.index)) continue;
      for (const note of track.notes) {
        if (note.time > windowEnd + 0.1) break;
        if (note.time >= earliest && note.time <= windowEnd) {
          const tMidi = transposedMidi(note, track);
          if (tMidi !== null) found.set(tMidi, note.time);
        }
      }
    }
    return found;
  }

  private _syncPianoKeys(prevT?: number) {
    if (!this.file) return;
    const t           = this.playhead;
    const next        = new Set<number>();
    const nextSource  = new Map<number, number>(); // MIDI → note.time of source note
    const colors      = new Map<number, [number, number, number]>();
    const velocities  = new Map<number, number>();
    const trackIdxMap = new Map<number, number>();

    for (const track of this.file.tracks) {
      if (!track.visible) continue;
      for (const note of track.notes) {
        // Active at current playhead, OR started inside this frame (short notes on slow frames)
        const activeNow   = note.time <= t && t < note.time + note.duration;
        const startedThis = prevT !== undefined && note.time > prevT && note.time <= t;
        if (activeNow || startedThis) {
          const tMidi = transposedMidi(note, track);
          if (tMidi === null) continue;
          next.add(tMidi);
          if (!nextSource.has(tMidi))   nextSource.set(tMidi, note.time);
          colors.set(tMidi, track.color);
          if (!velocities.has(tMidi))   velocities.set(tMidi, note.velocity);
          if (!trackIdxMap.has(tMidi))  trackIdxMap.set(tMidi, track.index);
        }
        if (note.time > t + 0.05) break;
      }
    }

    // Retrigger detection: same MIDI, newer source note.
    // We do NOT remove from `next` (no visual gap / no piano flash). Instead we
    // update liveNotes with the new note's data and bump noteState.retriggers so
    // SynthControl can send note_off + note_on without us creating a gap.
    const retriggered = new Set<number>();
    for (const [midi, newSrc] of nextSource) {
      const oldSrc = this._activeNoteSource.get(midi);
      if (oldSrc !== undefined && newSrc > oldSrc) retriggered.add(midi);
    }
    if (retriggered.size > 0) {
      const now = performance.now() / 1000;
      const newCounts = new Map(noteState.retriggers);
      for (const midi of retriggered) {
        // Refresh liveNotes with the new note's velocity / trackIndex
        liveNotes.set(midi, {
          midiNote:   midi,
          startTime:  now,
          velocity:   velocities.get(midi) ?? 64,
          trackIndex: trackIdxMap.get(midi) ?? -1,
        });
        newCounts.set(midi, (newCounts.get(midi) ?? 0) + 1);
      }
      noteState.retriggers = newCounts;
    }
    // Update source map
    this._activeNoteSource.clear();
    for (const [midi, src] of nextSource) {
      this._activeNoteSource.set(midi, src);
    }

    // Restore liveNotes for timeline-active notes whose entry was cleared by noteOff
    // while the note was still active (user released before the note duration ended).
    // Without this, shouldSynth sees undefined trackIndex → defaults to -1 (user-played)
    // → fires a spurious note_on when the timeline re-adds the note to pressed.
    const nowRestore = performance.now() / 1000;
    for (const midi of next) {
      if (!liveNotes.has(midi)) {
        liveNotes.set(midi, {
          midiNote:   midi,
          startTime:  nowRestore,
          velocity:   velocities.get(midi) ?? 64,
          trackIndex: trackIdxMap.get(midi) ?? -1,
        });
      }
    }

    // Always refresh pressed + colors so stray keyboard notes get purged
    noteState.pressed    = next;
    noteState.noteColors = colors;

    if (!setsEqual(this._activeSet, next)) {
      const now = performance.now() / 1000;
      for (const n of this._activeSet) {
        if (!next.has(n) && liveNotes.get(n)?.trackIndex !== -1) liveNotes.delete(n);
      }
      for (const n of next) {
        if (!this._activeSet.has(n) && !liveNotes.has(n)) {
          liveNotes.set(n, {
            midiNote:   n,
            startTime:  now,
            velocity:   velocities.get(n)  ?? 64,
            trackIndex: trackIdxMap.get(n) ?? -1,
          });
        }
      }
      this._activeSet = next;
    }
  }
}

function setsEqual(a: Set<number>, b: Set<number>): boolean {
  if (a.size !== b.size) return false;
  for (const v of a) if (!b.has(v)) return false;
  return true;
}

export const timeline = new Timeline();
