<script lang="ts">
  import { timeline } from '$lib/timeline.svelte.js';

  let {
    currentPath = null as string | null,
    favorited   = false,
    ontogglefavorite = () => {},
  }: {
    currentPath?: string | null;
    favorited?: boolean;
    ontogglefavorite?: () => void;
  } = $props();

  const SPEED_PCT_MIN = 10;
  const SPEED_PCT_MAX = 200;

  function fmt(s: number): string {
    const m = Math.floor(s / 60);
    const sec = Math.floor(s % 60).toString().padStart(2, '0');
    return `${m}:${sec}`;
  }

  function onScrubStart() {
    timeline.playing = false;
  }

  function onScrub(e: Event) {
    timeline.seek(Number((e.target as HTMLInputElement).value));
  }

  function onSpeedInput(e: Event) {
    const pct = Number((e.target as HTMLInputElement).value);
    timeline.speed = pct / 100;
  }

  function commitSpeedEdit() {
    const pct = parseInt(editSpeedValue, 10);
    if (!isNaN(pct)) {
      timeline.speed = Math.min(SPEED_PCT_MAX, Math.max(SPEED_PCT_MIN, pct)) / 100;
    }
    editingSpeed = false;
  }

  const speedPct = $derived(Math.round(timeline.speed * 100));

  let editingSpeed     = $state(false);
  let editSpeedValue   = $state('');
  let editSpeedRef: HTMLInputElement;

  const fileName = $derived(
    timeline.file?.name.replace(/\.midi?$/i, '') ?? ''
  );

  let nameWrap: HTMLDivElement;
  let nameEl: HTMLSpanElement;
  let scrollDist = $state(0);

  $effect(() => {
    // Re-measure whenever the filename changes
    fileName;
    if (!nameEl || !nameWrap) return;
    // Wait one microtask so the DOM has painted the new text
    requestAnimationFrame(() => {
      scrollDist = Math.max(0, nameEl.scrollWidth - nameWrap.clientWidth);
    });
  });

  $effect(() => {
    if (editingSpeed && editSpeedRef) {
      editSpeedRef.focus();
      editSpeedRef.select();
    }
  });
</script>

<div class="controls">
  <!-- File name -->
  {#if fileName}
    <div class="file-name-wrap" bind:this={nameWrap}>
      <span
        class="file-name"
        class:scrolling={scrollDist > 0}
        style:--dist="{scrollDist}px"
        bind:this={nameEl}
        title={fileName}
      >{fileName}</span>
    </div>
    <span class="sep">·</span>
  {/if}

  <!-- Play / Pause -->
  <button class="play-btn" onclick={() => timeline.toggle()} aria-label="Play/Pause">
    {#if timeline.playing}
      <!-- Pause icon -->
      <svg width="14" height="14" viewBox="0 0 14 14" fill="currentColor">
        <rect x="2" y="1" width="4" height="12" rx="1"/>
        <rect x="8" y="1" width="4" height="12" rx="1"/>
      </svg>
    {:else}
      <!-- Play icon -->
      <svg width="14" height="14" viewBox="0 0 14 14" fill="currentColor">
        <path d="M3 1.5l9 5.5-9 5.5V1.5z"/>
      </svg>
    {/if}
  </button>

  <!-- Time -->
  <span class="time">{fmt(timeline.playhead)}</span>

  <!-- Scrub bar -->
  <div class="scrub-wrap">
    <input
      class="scrub"
      type="range"
      min="0"
      max={timeline.duration}
      step="0.01"
      value={timeline.playhead}
      onpointerdown={onScrubStart}
      oninput={onScrub}
    />
    <!-- Progress fill -->
    <div
      class="scrub-fill"
      style:width="{timeline.duration > 0 ? (timeline.playhead / timeline.duration) * 100 : 0}%"
    ></div>
  </div>

  <!-- Duration -->
  <span class="time">{fmt(timeline.duration)}</span>

  <!-- BPM badge -->
  <div class="badge">{Math.round(timeline.bpm)} BPM</div>

  <!-- Favorite -->
  {#if currentPath}
    <button
      class="fav-star"
      class:active={favorited}
      onclick={ontogglefavorite}
      title={favorited ? 'Remove from favorites' : 'Add to favorites'}
      aria-label={favorited ? 'Remove from favorites' : 'Add to favorites'}
    >{favorited ? '★' : '☆'}</button>
  {/if}

  <!-- Speed control -->
  <div class="speed-ctrl">
    {#if editingSpeed}
      <input
        class="speed-edit"
        type="text"
        inputmode="numeric"
        bind:value={editSpeedValue}
        bind:this={editSpeedRef}
        onkeydown={(e) => {
          if (e.key === 'Enter') commitSpeedEdit();
          if (e.key === 'Escape') { editSpeedValue = ''; editingSpeed = false; }
        }}
        onblur={commitSpeedEdit}
        aria-label="Enter speed percentage"
        autocomplete="off"
      />
      <span class="speed-edit-suffix">%</span>
    {:else}
      <span
        class="speed-label"
        class:reset={timeline.speed !== 1}
        onclick={() => { editSpeedValue = String(speedPct); editingSpeed = true; }}
        onkeydown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); editSpeedValue = String(speedPct); editingSpeed = true; } }}
        title="Click to type exact speed"
        role="button"
        tabindex="0"
      >{speedPct}%</span>
    {/if}
    <input
      class="speed-slider"
      type="range"
      min={SPEED_PCT_MIN}
      max={SPEED_PCT_MAX}
      value={speedPct}
      oninput={onSpeedInput}
      aria-label="Playback speed"
    />
  </div>
</div>

<style>
  .controls {
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 8px 14px;
    background: rgba(8, 12, 20, 0.72);
    backdrop-filter: blur(20px) saturate(1.3);
    -webkit-backdrop-filter: blur(20px) saturate(1.3);
    border-bottom: 1px solid rgba(255,255,255,0.06);
  }

  .file-name-wrap {
    max-width: 180px;
    overflow: hidden;
    flex-shrink: 1;
    mask-image: linear-gradient(to right, transparent 0%, black 6%, black 80%, transparent 100%);
    -webkit-mask-image: linear-gradient(to right, transparent 0%, black 6%, black 80%, transparent 100%);
  }

  .file-name {
    display: inline-block;
    font-size: 11px;
    font-weight: 600;
    color: rgba(255,255,255,0.6);
    white-space: nowrap;
    letter-spacing: 0.2px;
  }

  /* Scroll the name when it overflows the container */
  .file-name.scrolling {
    animation: scroll-name 14s ease-in-out infinite;
  }

  @keyframes scroll-name {
    0%,  25% { transform: translateX(0); }
    65%, 85% { transform: translateX(calc(-1 * var(--dist))); }
    100%     { transform: translateX(0); }
  }

  .sep {
    color: rgba(255,255,255,0.18);
    font-size: 12px;
    flex-shrink: 0;
  }

  /* Play/Pause button */
  .play-btn {
    width: 32px;
    height: 32px;
    border-radius: 50%;
    border: 1px solid rgba(255,255,255,0.12);
    background: rgba(255,255,255,0.07);
    color: rgba(255,255,255,0.85);
    cursor: pointer;
    display: flex;
    align-items: center;
    justify-content: center;
    flex-shrink: 0;
    transition: all 0.15s;
  }
  .play-btn:hover {
    background: rgba(255,255,255,0.13);
    border-color: rgba(255,255,255,0.2);
    transform: scale(1.07);
  }
  .play-btn:active { transform: scale(0.95); }

  /* Time display */
  .time {
    font-size: 11px;
    font-variant-numeric: tabular-nums;
    color: rgba(255,255,255,0.4);
    flex-shrink: 0;
    font-family: 'Inter', system-ui, monospace;
    letter-spacing: 0.5px;
  }

  /* Scrub bar */
  .scrub-wrap {
    position: relative;
    flex: 1;
    height: 4px;
    border-radius: 2px;
    background: rgba(255,255,255,0.08);
    cursor: pointer;
  }

  .scrub-fill {
    position: absolute;
    left: 0;
    top: 0;
    height: 100%;
    border-radius: 2px;
    background: linear-gradient(to right, #1f6feb, #58a6ff);
    pointer-events: none;
    transition: width 0.05s linear;
  }

  .scrub {
    position: absolute;
    inset: -6px 0;
    width: 100%;
    opacity: 0;
    cursor: pointer;
    margin: 0;
  }

  /* BPM badge */
  .badge {
    font-size: 10px;
    font-weight: 600;
    letter-spacing: 0.5px;
    color: rgba(255,255,255,0.3);
    background: rgba(255,255,255,0.05);
    border: 1px solid rgba(255,255,255,0.08);
    border-radius: 4px;
    padding: 2px 7px;
    flex-shrink: 0;
  }

  .fav-star {
    background: none;
    border: none;
    font-size: 14px;
    cursor: pointer;
    padding: 2px;
    color: rgba(255,255,255,0.15);
    transition: all 0.12s;
    flex-shrink: 0;
    line-height: 1;
  }
  .fav-star:hover { color: rgba(255,210,50,0.5); }
  .fav-star.active { color: rgba(255,210,50,0.8); }
  .fav-star.active:hover { color: rgba(255,210,50,1); }

  /* Speed control */
  .speed-ctrl {
    display: flex;
    align-items: center;
    gap: 6px;
    flex-shrink: 0;
  }

  .speed-label {
    font-size: 10px;
    font-weight: 600;
    font-family: 'Inter', system-ui, monospace;
    letter-spacing: 0.3px;
    color: rgba(255,255,255,0.3);
    min-width: 30px;
    text-align: right;
    user-select: none;
    transition: color 0.12s;
  }
  .speed-label.reset {
    color: rgba(255,255,255,0.5);
    cursor: pointer;
  }
  .speed-label.reset:hover {
    color: rgba(255,255,255,0.8);
  }

  .speed-edit {
    width: 36px;
    height: 20px;
    padding: 0 4px;
    font-size: 10px;
    font-weight: 600;
    font-family: 'Inter', system-ui, monospace;
    text-align: right;
    color: #c9d1d9;
    background: rgba(255,255,255,0.08);
    border: 1px solid rgba(88,166,255,0.5);
    border-radius: 3px;
    outline: none;
    box-sizing: border-box;
  }
  .speed-edit:focus {
    border-color: #58a6ff;
    box-shadow: 0 0 6px rgba(88,166,255,0.3);
  }

  .speed-edit-suffix {
    font-size: 10px;
    font-weight: 600;
    font-family: 'Inter', system-ui, monospace;
    color: rgba(255,255,255,0.3);
  }

  .speed-slider {
    width: 60px;
    height: 4px;
    -webkit-appearance: none;
    appearance: none;
    background: rgba(255,255,255,0.08);
    border-radius: 2px;
    outline: none;
    cursor: pointer;
    margin: 0;
  }
  .speed-slider::-webkit-slider-thumb {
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
  .speed-slider::-webkit-slider-thumb:hover {
    transform: scale(1.2);
  }
  .speed-slider::-moz-range-thumb {
    width: 12px;
    height: 12px;
    border-radius: 50%;
    background: #58a6ff;
    border: 2px solid rgba(255,255,255,0.3);
    cursor: pointer;
  }
</style>
