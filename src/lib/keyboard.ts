// Keyboard → MIDI note mapping derived from the original MidiToQwerty project.
// Uses event.key (includes shift state) for lookup, but tracks held keys by
// event.code (physical key) so that releasing Shift while a key is still held
// doesn't orphan an active note.

// Main range: MIDI 36–96
// "1!2@34$5%6^78*9(0qQwWeErtTyYuiIoOpPasSdDfgGhHjJklLzZxcCvVbBnm"
//  maps to notes 36..96 one-to-one.
const NOTE_MAP_STRING = '1!2@34$5%6^78*9(0qQwWeErtTyYuiIoOpPasSdDfgGhHjJklLzZxcCvVbBnm';

export const KEY_TO_MIDI: Record<string, number> = {};

for (let i = 0; i < NOTE_MAP_STRING.length; i++) {
  KEY_TO_MIDI[NOTE_MAP_STRING[i]] = 36 + i;
}

// Extended low range (Ctrl + key): MIDI 21–35
// These fire as ctrl+key combos — listed for reference but handled separately.
export const CTRL_KEY_TO_MIDI: Record<string, number> = {
  '1': 21, '2': 22, '3': 23, '4': 24, '5': 25,
  '6': 26, '7': 27, '8': 28, '9': 29, '0': 30,
  'q': 31, 'w': 32, 'e': 33, 'r': 34, 't': 35,
};

// Extended high range (Ctrl + key): MIDI 97–108
export const CTRL_HIGH_KEY_TO_MIDI: Record<string, number> = {
  'y': 97, 'u': 98, 'i': 99, 'o': 100, 'p': 101,
  'a': 102, 's': 103, 'd': 104, 'f': 105, 'g': 106,
  'h': 107, 'j': 108,
};

// Keys that should have their default browser action prevented
const CAPTURED_KEYS = new Set(NOTE_MAP_STRING.split(''));

// ── Reverse maps: MIDI note → key label ──────────────────────────────────────

// Maps special shifted chars back to their base digit
const SYMBOL_BASE: Record<string, string> = {
  '!': '1', '@': '2', '$': '4', '%': '5', '^': '6', '*': '8', '(': '9',
};

/** The physical key character to press (without modifier indicator). */
export const MIDI_KEY_CHAR: Record<number, string> = {};
/** True when Shift must be held. */
export const MIDI_NEEDS_SHIFT: Record<number, boolean> = {};
/** True when Ctrl must be held. */
export const MIDI_NEEDS_CTRL: Record<number, boolean> = {};

for (let i = 0; i < NOTE_MAP_STRING.length; i++) {
  const ch   = NOTE_MAP_STRING[i];
  const midi = 36 + i;
  if (SYMBOL_BASE[ch]) {
    MIDI_KEY_CHAR[midi]   = SYMBOL_BASE[ch];
    MIDI_NEEDS_SHIFT[midi] = true;
  } else if (/^[A-Z]$/.test(ch)) {
    MIDI_KEY_CHAR[midi]   = ch;
    MIDI_NEEDS_SHIFT[midi] = true;
  } else {
    MIDI_KEY_CHAR[midi]   = ch.toUpperCase();
    MIDI_NEEDS_SHIFT[midi] = false;
  }
}

for (const [key, midi] of Object.entries(CTRL_KEY_TO_MIDI)) {
  MIDI_KEY_CHAR[midi]  = key.toUpperCase();
  MIDI_NEEDS_CTRL[midi] = true;
}
for (const [key, midi] of Object.entries(CTRL_HIGH_KEY_TO_MIDI)) {
  MIDI_KEY_CHAR[midi]  = key.toUpperCase();
  MIDI_NEEDS_CTRL[midi] = true;
}
