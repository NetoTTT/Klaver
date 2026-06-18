<script lang="ts">
  import { KEYS, WHITE_COUNT, BLACK_KEY_RATIO } from '$lib/piano.js';
  import { noteState } from '$lib/notes.svelte.js';
  import { practiceState } from '$lib/practice.svelte.js';
  import { settings } from '$lib/settings.svelte.js';
  import { MIDI_KEY_CHAR, MIDI_NEEDS_SHIFT, MIDI_NEEDS_CTRL } from '$lib/keyboard.js';

  // Base digit → shifted symbol
  const BASE_SYMBOL: Record<string, string> = {};
  for (const [sym, base] of Object.entries({
    '!': '1', '@': '2', '$': '4', '%': '5', '^': '6', '*': '8', '(': '9',
  })) {
    BASE_SYMBOL[base] = sym;
  }

  function keyLabel(midi: number): string {
    const ch = MIDI_KEY_CHAR[midi];
    if (!ch) return '';
    if (MIDI_NEEDS_CTRL[midi]) return ch;
    if (MIDI_NEEDS_SHIFT[midi]) return BASE_SYMBOL[ch] ?? ch;
    if (/^[A-Z]$/.test(ch)) return ch.toLowerCase();
    return ch;
  }

  let container: HTMLDivElement;
  let containerWidth = $state(0);

  $effect(() => {
    if (!container) return;
    const ro = new ResizeObserver(([e]) => { containerWidth = e.contentRect.width; });
    ro.observe(container);
    return () => ro.disconnect();
  });

  const wkw = $derived(containerWidth > 0 ? containerWidth / WHITE_COUNT : 0);
  const bkw = $derived(wkw * BLACK_KEY_RATIO);

  const whiteKeys = KEYS.filter(k =>  k.isWhite);
  const blackKeys = KEYS.filter(k => !k.isWhite);

  // Returns inline background/glow styles for an active key with a track color.
  // Returns undefined when no override (CSS class handles it).
  function activeWhiteStyle(color: [number,number,number] | undefined) {
    if (!color) return undefined;
    const c = color.join(',');
    return `linear-gradient(180deg, rgba(${c},0.95) 0%, rgba(${c},0.75) 60%, rgba(${c},0.85) 100%)`;
  }

  function activeWhiteGlow(color: [number,number,number] | undefined) {
    if (!color) return undefined;
    const c = color.join(',');
    return `inset 0 -6px 10px rgba(0,0,0,0.2), 0 0 14px rgba(${c},0.55)`;
  }

  function activeBlackStyle(color: [number,number,number] | undefined) {
    if (!color) return undefined;
    const [r, g, b] = color;
    // Fully opaque — no bleed-through to the white key underneath.
    // Darker top → lighter bottom mirrors the original blue gradient shape.
    const dark = `rgb(${Math.round(r*0.45)},${Math.round(g*0.45)},${Math.round(b*0.45)})`;
    const mid  = `rgb(${r},${g},${b})`;
    return `linear-gradient(180deg, ${dark} 0%, ${mid} 100%)`;
  }

  function activeBlackGlow(color: [number,number,number] | undefined) {
    if (!color) return undefined;
    const c = color.join(',');
    // Wide horizontal spread (20px) bleeds into the gaps between black keys,
    // softening the visible boundary.
    return `inset 0 -3px 6px rgba(0,0,0,0.3), 0 0 20px 4px rgba(${c},0.55), 0 3px 8px rgba(0,0,0,0.5)`;
  }
</script>

<div class="piano" bind:this={container}>
  {#if wkw > 0}
    {#each whiteKeys as k (k.midiNote)}
      {@const isActive  = noteState.pressed.has(k.midiNote)}
      {@const isPulse   = practiceState.waiting && practiceState.expectedNotes.has(k.midiNote) && !practiceState.correctPressed.has(k.midiNote)}
      {@const color     = noteState.noteColors.get(k.midiNote)}
      <div
        class="wk"
        class:active={isActive}
        class:practice-pulse={isPulse}
        style:left="{k.xNorm * wkw}px"
        style:width="{wkw - 1}px"
        style:background={isActive ? activeWhiteStyle(color) : undefined}
        style:box-shadow={isActive ? activeWhiteGlow(color) : undefined}
      >
        {#if settings.showKeyLabels && MIDI_KEY_CHAR[k.midiNote]}
          <span class="key-label-wk" class:ctrl-label={MIDI_NEEDS_CTRL[k.midiNote]}>{keyLabel(k.midiNote)}</span>
        {/if}
      </div>
    {/each}
    {#each blackKeys as k (k.midiNote)}
      {@const isActive  = noteState.pressed.has(k.midiNote)}
      {@const isPulse   = practiceState.waiting && practiceState.expectedNotes.has(k.midiNote) && !practiceState.correctPressed.has(k.midiNote)}
      {@const color     = noteState.noteColors.get(k.midiNote)}
      <div
        class="bk"
        class:active={isActive}
        class:practice-pulse={isPulse}
        style:left="{k.xNorm * wkw}px"
        style:width="{bkw}px"
        style:background={isActive ? activeBlackStyle(color) : undefined}
        style:box-shadow={isActive ? activeBlackGlow(color) : undefined}
      >
        {#if settings.showKeyLabels && MIDI_KEY_CHAR[k.midiNote]}
          <span class="key-label-bk" class:ctrl-label={MIDI_NEEDS_CTRL[k.midiNote]}>{keyLabel(k.midiNote)}</span>
        {/if}
      </div>
    {/each}
  {/if}
</div>

<style>
  .piano {
    position: relative;
    width: 100%;
    height: 100%;
    background: #060609;
    overflow: hidden;
  }

  .wk {
    position: absolute;
    top: 0;
    height: 100%;
    background: linear-gradient(180deg, #d0d0d8 0%, #f0f0f4 60%, #e0e0e6 100%);
    border: 1px solid rgba(0,0,0,0.5);
    border-top: none;
    border-radius: 0 0 6px 6px;
    box-sizing: border-box;
    z-index: 1;
    transition: background 35ms, box-shadow 35ms;
    box-shadow: inset 0 -2px 4px rgba(0,0,0,0.15);
  }

  /* Default active color (Play Free / no color override) */
  .wk.active {
    background: linear-gradient(180deg, #29b6f6 0%, #81d4fa 60%, #4fc3f7 100%);
    box-shadow: inset 0 -6px 10px rgba(0,0,0,0.2), 0 0 14px rgba(79,195,247,0.5);
  }

  .bk {
    position: absolute;
    top: 0;
    height: 62%;
    background: linear-gradient(180deg, #1a1a22 0%, #2a2a35 100%);
    border-radius: 0 0 5px 5px;
    z-index: 2;
    transition: background 35ms, box-shadow 35ms;
    box-shadow: inset 0 -3px 6px rgba(0,0,0,0.6), 0 3px 8px rgba(0,0,0,0.8);
  }

  .bk.active {
    background: linear-gradient(180deg, #01579b 0%, #0288d1 100%);
    box-shadow:
      inset 0 -3px 6px rgba(0,0,0,0.3),
      0 0 20px 4px rgba(41,182,246,0.55),
      0 3px 8px rgba(0,0,0,0.5);
  }

  /* ── Keyboard mapping labels on keys ─────────────────────── */
  .key-label-wk {
    position: absolute;
    bottom: 8px;
    left: 0;
    right: 0;
    text-align: center;
    font-family: 'Inter', system-ui, monospace;
    font-weight: 800;
    font-size: 10px;
    color: rgba(0, 0, 0, 0.45);
    pointer-events: none;
    user-select: none;
    white-space: nowrap;
    z-index: 1;
  }
  .wk.active .key-label-wk { color: rgba(255, 255, 255, 0.7); }

  .key-label-bk {
    position: absolute;
    bottom: 10px;
    left: 0;
    right: 0;
    text-align: center;
    font-family: 'Inter', system-ui, monospace;
    font-weight: 700;
    font-size: 8px;
    color: rgba(200, 210, 230, 0.45);
    pointer-events: none;
    user-select: none;
    white-space: nowrap;
    z-index: 1;
  }
  .bk.active .key-label-bk { color: rgba(255, 255, 255, 0.8); }

  .ctrl-label { text-decoration: underline; }

  /* Practice mode: pulse the key brightness so it catches the eye */
  @keyframes practice-pulse {
    0%, 100% { filter: brightness(0.75); }
    50%       { filter: brightness(1.55); }
  }

  .wk.practice-pulse,
  .bk.practice-pulse {
    animation: practice-pulse 0.65s ease-in-out infinite;
  }
</style>
