function setsEqual(a: Set<number>, b: Set<number>): boolean {
  if (a.size !== b.size) return false;
  for (const v of a) if (!b.has(v)) return false;
  return true;
}

class PracticeState {
  active         = $state(false);
  practiceTracks = $state(new Set<number>());
  muteOthers     = $state(false);

  waiting        = $state(false);
  expectedNotes  = $state(new Set<number>());
  correctPressed = $state(new Set<number>());

  totalCorrect   = $state(0);
  totalWrong     = $state(0);

  noteInput(midi: number) {
    if (!this.waiting) return;
    if (this.expectedNotes.has(midi) && !this.correctPressed.has(midi)) {
      const next = new Set(this.correctPressed);
      next.add(midi);
      this.correctPressed = next;
      this.totalCorrect++;
      if (setsEqual(next, this.expectedNotes)) {
        this.waiting = false;
        this.correctPressed = new Set();
        this.expectedNotes  = new Set();
      }
    } else if (!this.expectedNotes.has(midi)) {
      this.totalWrong++;
    }
  }

  waitFor(notes: Set<number>) {
    if (notes.size === 0) return;
    this.waiting       = true;
    this.expectedNotes  = new Set(notes);
    this.correctPressed = new Set();
  }

  toggleTrack(idx: number) {
    const s = new Set(this.practiceTracks);
    if (s.has(idx)) s.delete(idx); else s.add(idx);
    this.practiceTracks = s;
  }

  start() {
    this.active        = true;
    this.waiting       = false;
    this.expectedNotes  = new Set();
    this.correctPressed = new Set();
    this.totalCorrect   = 0;
    this.totalWrong     = 0;
  }

  stop() {
    this.active  = false;
    this.waiting = false;
  }
}

export const practiceState = new PracticeState();
