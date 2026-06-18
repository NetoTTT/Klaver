export interface NoteRecord {
  midiNote: number;
  startTime: number; // seconds (performance.now() / 1000)
  endTime?: number;
  velocity: number;
  trackIndex: number; // -1 = unknown (free-play keyboard input)
}

// Plain structures — read directly by canvas loop at 60fps (no Svelte overhead)
export const liveNotes = new Map<number, NoteRecord>();
export const noteHistory: NoteRecord[] = [];

// Reactive state — only for piano key highlight (low-frequency updates)
class NoteState {
  pressed    = $state(new Set<number>());
  // Per-note color overrides — populated by Study mode (track colors).
  // Empty in Play Free mode → piano uses its default color scheme.
  noteColors = $state(new Map<number, [number, number, number]>());
  // Retrigger counters: MIDI → seq. Incremented when a new note of the same pitch
  // starts while the previous one is still visually active (rapid repeat).
  retriggers = $state(new Map<number, number>());
}
export const noteState = new NoteState();

export function noteOn(midiNote: number, velocity: number, trackIndex = -1): void {
  const rec: NoteRecord = {
    midiNote,
    startTime: performance.now() / 1000,
    velocity,
    trackIndex,
  };
  liveNotes.set(midiNote, rec);
  noteHistory.push(rec);
  noteState.pressed = new Set([...noteState.pressed, midiNote]);
}

export function noteOff(midiNote: number): void {
  const rec = liveNotes.get(midiNote);
  if (!rec) return;
  rec.endTime = performance.now() / 1000;
  liveNotes.delete(midiNote);
  const next = new Set(noteState.pressed);
  next.delete(midiNote);
  noteState.pressed = next;
}

export function pruneHistory(maxAge = 15): void {
  const cutoff = performance.now() / 1000 - maxAge;
  let i = 0;
  while (i < noteHistory.length) {
    const n = noteHistory[i];
    if (n.endTime !== undefined && n.endTime < cutoff) {
      noteHistory.splice(i, 1);
    } else {
      i++;
    }
  }
}
