import { Midi } from '@tonejs/midi';

export interface MidiNote {
  midi: number;
  time: number;       // seconds
  duration: number;   // seconds
  velocity: number;   // 0–127
  trackIndex: number;
}

export interface MidiTrack {
  index: number;
  name: string;
  channel: number;
  color: [number, number, number];
  notes: MidiNote[];
  visible: boolean;
  transpose: number; // semitones, default 0
}

export interface MidiFile {
  name: string;
  duration: number; // seconds
  bpm: number;
  tracks: MidiTrack[];
  allNotes: MidiNote[]; // all tracks merged, sorted by time
}

export const TRACK_COLORS: [number, number, number][] = [
  [ 54, 162, 235], // blue
  [255,  99, 132], // red
  [ 75, 192, 100], // green
  [255, 165,  60], // orange
  [170,  90, 255], // purple
  [ 80, 220, 255], // cyan
  [255, 210,  50], // yellow
  [200, 100, 180], // pink
];

/** MIDI note range of the rendered piano */
const MIDI_MIN = 21;
const MIDI_MAX = 108;

/** Returns the transposed MIDI note clamped to the piano range, or null if out of range. */
export function transposedMidi(note: MidiNote, track: MidiTrack): number | null {
  const t = note.midi + track.transpose;
  if (t < MIDI_MIN || t > MIDI_MAX) return null;
  return t;
}

// Strip control characters / null bytes — keep emoji and unicode intact
function sanitizeName(name: string): string {
  return name.replace(/[\x00-\x1F\x7F]/g, '').trim();
}

export async function parseMidiFile(file: File): Promise<MidiFile> {
  const buffer = await file.arrayBuffer();
  const midi = new Midi(buffer);

  // Filter out tracks with no notes
  const activeTracks = midi.tracks.filter(t => t.notes.length > 0);

  const tracks: MidiTrack[] = activeTracks.map((t, i) => ({
    index: i,
    name: sanitizeName(t.name) || `Track ${i + 1}`,
    channel: t.channel ?? i,
    color: TRACK_COLORS[i % TRACK_COLORS.length],
    visible: true,
    transpose: 0,
    notes: t.notes.map(n => ({
      midi: n.midi,
      time: n.time,
      duration: Math.max(n.duration, 0.05), // minimum visual height
      velocity: Math.round(n.velocity * 127),
      trackIndex: i,
    })),
  }));

  const allNotes = tracks
    .flatMap(t => t.notes)
    .sort((a, b) => a.time - b.time);

  const duration = allNotes.reduce(
    (max, n) => Math.max(max, n.time + n.duration),
    0
  );

  const bpm = midi.header.tempos[0]?.bpm ?? 120;

  return { name: file.name, duration, bpm, tracks, allNotes };
}
