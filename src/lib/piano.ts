export const FIRST_NOTE = 21; // A0
export const LAST_NOTE = 108; // C8
export const BLACK_KEY_RATIO = 0.6; // black width / white width

const WHITE_SEMITONES = new Set([0, 2, 4, 5, 7, 9, 11]);
const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];

export interface PianoKey {
  midiNote: number;
  isWhite: boolean;
  xNorm: number; // x in white-key-width units
  octave: number;
  name: string;
}

export const KEYS: PianoKey[] = [];
export const KEY_BY_MIDI = new Map<number, PianoKey>();

let whiteCount = 0;
for (let note = FIRST_NOTE; note <= LAST_NOTE; note++) {
  const semitone = note % 12;
  const octave = Math.floor(note / 12) - 1;
  const isWhite = WHITE_SEMITONES.has(semitone);

  const key: PianoKey = {
    midiNote: note,
    isWhite,
    // black key xNorm: centered at boundary between adjacent white keys
    xNorm: isWhite ? whiteCount : whiteCount - BLACK_KEY_RATIO / 2,
    octave,
    name: NOTE_NAMES[semitone],
  };

  KEYS.push(key);
  KEY_BY_MIDI.set(note, key);
  if (isWhite) whiteCount++;
}

export const WHITE_COUNT = whiteCount; // 52

const OCTAVE_COLORS: [number, number, number][] = [
  [255, 100, 100], // 0 – red
  [255, 165,  60], // 1 – orange
  [240, 210,  50], // 2 – yellow
  [ 80, 200,  90], // 3 – green
  [ 54, 162, 235], // 4 – blue
  [ 80, 220, 255], // 5 – cyan
  [170,  90, 255], // 6 – purple
  [200, 200, 200], // 7 – gray
];

export function noteColorRgb(midiNote: number): [number, number, number] {
  const key = KEY_BY_MIDI.get(midiNote);
  if (!key) return [100, 181, 246];
  const idx = Math.min(Math.max(key.octave, 0), OCTAVE_COLORS.length - 1);
  return OCTAVE_COLORS[idx];
}
