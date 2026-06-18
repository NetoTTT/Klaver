<script lang="ts">
  import { timeline } from '$lib/timeline.svelte.js';
  import type { MidiTrack } from '$lib/midi-file.js';

  const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];

  function noteName(midi: number): string {
    const semitone = midi % 12;
    const octave = Math.floor(midi / 12) - 1;
    return NOTE_NAMES[semitone] + octave;
  }

  // Which track is selected for transpose (null = all tracks)
  let selectedTrack = $state<number | null>(null);
  let dropdownOpen   = $state(false);

  const tracks = $derived(timeline.file?.tracks ?? []);
  const selected = $derived(
    selectedTrack !== null ? tracks.find(t => t.index === selectedTrack) : null
  );
  const transposeVal = $derived(selected ? selected.transpose : 0);

  function currentLabel(): { name: string; color: string } {
    if (selected) return { name: selected.name, color: rgb(selected.color) };
    return { name: 'All tracks', color: 'transparent' };
  }

  function rgb(c: [number, number, number]): string {
    return `rgb(${c.join(',')})`;
  }

  function selectTrack(idx: number | null) {
    selectedTrack = idx;
    dropdownOpen = false;
  }

  // Quick-set buttons
  const STEPS = [-12, -3, -1, 0, 1, 3, 12];

  function setTranspose(semitones: number) {
    if (!timeline.file) return;
    if (selectedTrack !== null) {
      const t = timeline.file.tracks.find(tr => tr.index === selectedTrack);
      if (t) t.transpose = semitones;
    } else {
      for (const t of timeline.file.tracks) t.transpose = semitones;
    }
  }

  function adjust(amount: number) {
    setTranspose(transposeVal + amount);
  }

  function onSlider(e: Event) {
    setTranspose(Number((e.target as HTMLInputElement).value));
  }

  // Reference note for display (middle C = 60)
  const refMidi = $derived(60 + transposeVal);
</script>

<svelte:window onclick={() => (dropdownOpen = false)} />

<div class="tbar">
  <!-- Track selector -->
  <div class="track-picker">
    <!-- svelte-ignore a11y_click_events_have_key_events -->
    <button
      class="picker-btn"
      onclick={(e) => { e.stopPropagation(); dropdownOpen = !dropdownOpen; }}
    >
      <span class="picker-dot" style:background={currentLabel().color}></span>
      <span class="picker-name">{currentLabel().name}</span>
      <svg class="picker-arrow" width="8" height="5" viewBox="0 0 8 5" fill="currentColor">
        <path d="M0 0l4 5 4-5H0z"/>
      </svg>
    </button>
    {#if dropdownOpen}
      <!-- svelte-ignore a11y_click_events_have_key_events -->
      <div class="picker-drop" onclick={(e) => e.stopPropagation()} role="presentation">
        <button
          class="picker-opt"
          class:sel={selectedTrack === null}
          onclick={() => selectTrack(null)}
        >
          <span class="picker-dot all-dot"></span>
          All tracks
        </button>
        {#each tracks as t}
          <button
            class="picker-opt"
            class:sel={selectedTrack === t.index}
            onclick={() => selectTrack(t.index)}
          >
            <span class="picker-dot" style:background={rgb(t.color)}></span>
            {t.name}
          </button>
        {/each}
      </div>
    {/if}
  </div>

  <!-- Quick buttons -->
  <div class="quick-btns">
    {#each STEPS as s}
      <button
        class="step-btn"
        class:active={transposeVal === s}
        onclick={() => setTranspose(s)}
        title={s === 0 ? 'Reset' : s > 0 ? `+${s} semitones` : `${s} semitones`}
      >
        {s === 0 ? '0' : s > 0 ? `+${s}` : s}
      </button>
    {/each}
  </div>

  <!-- Slider -->
  <div class="slider-wrap">
    <button class="adj-btn" onclick={() => adjust(-1)} title="-1 semitone">−1</button>
    <input
      class="t-slider"
      type="range"
      min={-24}
      max={24}
      value={transposeVal}
      oninput={onSlider}
      aria-label="Transpose amount"
    />
    <button class="adj-btn" onclick={() => adjust(1)} title="+1 semitone">+1</button>
  </div>

  <!-- Display -->
  <span class="t-val" class:active={transposeVal !== 0}>
    {transposeVal > 0 ? '+' : ''}{transposeVal} st
  </span>

  <!-- Note name reference -->
  {#if transposeVal !== 0}
    <span class="t-ref">C4 → {noteName(60 + transposeVal)}</span>
  {/if}
</div>

<style>
  .tbar {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 4px 0 2px 2px;
    flex-wrap: wrap;
  }

  /* ── Custom track picker ────────────────────────────── */
  .track-picker {
    position: relative;
    flex-shrink: 0;
  }

  .picker-btn {
    display: flex;
    align-items: center;
    gap: 5px;
    padding: 2px 8px;
    font-size: 10px;
    font-family: 'Inter', system-ui, sans-serif;
    font-weight: 500;
    color: rgba(255,255,255,0.6);
    background: rgba(255,255,255,0.05);
    border: 1px solid rgba(255,255,255,0.1);
    border-radius: 6px;
    cursor: pointer;
    transition: all 0.12s;
    max-width: 110px;
    overflow: hidden;
  }
  .picker-btn:hover { background: rgba(255,255,255,0.08); border-color: rgba(255,255,255,0.15); }

  .picker-name {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .picker-arrow {
    opacity: 0.4;
    flex-shrink: 0;
    margin-left: auto;
  }

  .picker-dot {
    width: 7px;
    height: 7px;
    border-radius: 50%;
    flex-shrink: 0;
    box-shadow: 0 0 4px currentColor;
  }
  .all-dot {
    background: rgba(255,255,255,0.2) !important;
    box-shadow: none;
  }

  .picker-drop {
    position: absolute;
    top: 100%;
    left: 0;
    margin-top: 3px;
    min-width: 120px;
    max-height: 200px;
    overflow-y: auto;
    background: rgba(10, 14, 20, 0.95);
    backdrop-filter: blur(16px);
    border: 1px solid rgba(255,255,255,0.1);
    border-radius: 8px;
    padding: 4px;
    z-index: 20;
    box-shadow: 0 8px 32px rgba(0,0,0,0.7);
  }

  .picker-opt {
    display: flex;
    align-items: center;
    gap: 6px;
    width: 100%;
    padding: 4px 8px;
    font-size: 10px;
    font-family: 'Inter', system-ui, sans-serif;
    font-weight: 500;
    color: rgba(255,255,255,0.5);
    background: transparent;
    border: none;
    border-radius: 5px;
    cursor: pointer;
    text-align: left;
    transition: all 0.1s;
  }
  .picker-opt:hover { background: rgba(255,255,255,0.06); color: rgba(255,255,255,0.8); }
  .picker-opt.sel { background: rgba(31,111,235,0.15); color: #58a6ff; }

  /* ── Quick buttons ──────────────────────────────────── */
  .quick-btns {
    display: flex;
    gap: 3px;
  }

  .step-btn {
    padding: 2px 7px;
    font-size: 10px;
    font-weight: 600;
    font-family: 'Inter', system-ui, monospace;
    color: rgba(255,255,255,0.4);
    background: rgba(255,255,255,0.05);
    border: 1px solid rgba(255,255,255,0.08);
    border-radius: 5px;
    cursor: pointer;
    transition: all 0.12s;
  }
  .step-btn:hover { background: rgba(255,255,255,0.1); color: rgba(255,255,255,0.7); }
  .step-btn.active { background: rgba(31,111,235,0.25); border-color: rgba(88,166,255,0.5); color: #58a6ff; }

  /* ── Slider ─────────────────────────────────────────── */
  .slider-wrap {
    display: flex;
    align-items: center;
    gap: 4px;
  }

  .adj-btn {
    padding: 1px 6px;
    font-size: 9px;
    font-weight: 700;
    font-family: 'Inter', system-ui, monospace;
    color: rgba(255,255,255,0.3);
    background: rgba(255,255,255,0.04);
    border: 1px solid rgba(255,255,255,0.07);
    border-radius: 4px;
    cursor: pointer;
    transition: all 0.12s;
  }
  .adj-btn:hover { background: rgba(255,255,255,0.08); color: rgba(255,255,255,0.6); }

  .t-slider {
    width: 80px;
    height: 4px;
    -webkit-appearance: none;
    appearance: none;
    background: rgba(255,255,255,0.08);
    border-radius: 2px;
    outline: none;
    cursor: pointer;
    margin: 0;
  }
  .t-slider::-webkit-slider-thumb {
    -webkit-appearance: none;
    appearance: none;
    width: 12px;
    height: 12px;
    border-radius: 50%;
    background: #58a6ff;
    border: 2px solid rgba(255,255,255,0.3);
    cursor: pointer;
    transition: transform 0.1s;
  }
  .t-slider::-webkit-slider-thumb:hover { transform: scale(1.2); }
  .t-slider::-moz-range-thumb {
    width: 12px;
    height: 12px;
    border-radius: 50%;
    background: #58a6ff;
    border: 2px solid rgba(255,255,255,0.3);
    cursor: pointer;
  }

  .t-val {
    font-size: 11px;
    font-weight: 600;
    font-family: 'Inter', system-ui, monospace;
    color: rgba(255,255,255,0.3);
    min-width: 30px;
    flex-shrink: 0;
  }
  .t-val.active { color: rgba(255,210,50,0.8); }

  .t-ref {
    font-size: 10px;
    font-weight: 500;
    color: rgba(255,255,255,0.25);
    white-space: nowrap;
  }
</style>
