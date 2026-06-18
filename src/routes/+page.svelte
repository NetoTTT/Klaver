<script lang="ts">
  import { onMount } from 'svelte';
  import { getCurrentWindow } from '@tauri-apps/api/window';
  import PianoKeys from '$lib/components/PianoKeys.svelte';
  import Waterfall from '$lib/components/Waterfall.svelte';
  import StudyWaterfall from '$lib/components/StudyWaterfall.svelte';
  import PlaybackControls from '$lib/components/PlaybackControls.svelte';

  import SynthControl from '$lib/components/SynthControl.svelte';
  import TransposeBar from '$lib/components/TransposeBar.svelte';
  import SettingsPanel from '$lib/components/SettingsPanel.svelte';
  import { noteOn, noteOff, noteState, liveNotes } from '$lib/notes.svelte.js';
  import { KEY_TO_MIDI, CTRL_KEY_TO_MIDI, CTRL_HIGH_KEY_TO_MIDI } from '$lib/keyboard.js';
  import { parseMidiFile } from '$lib/midi-file.js';
  import { timeline } from '$lib/timeline.svelte.js';
  import { practiceState } from '$lib/practice.svelte.js';
  import { invoke } from '@tauri-apps/api/core';
  import { open } from '@tauri-apps/plugin-dialog';

  let settingsOpen     = $state(false);
  let activeMode       = $state<'play' | 'study'>('play');
  let dragOver         = $state(false);
  let loadError        = $state('');
  let maximized        = $state(false);
  let hoverTrackIndex        = $state(-1);
  let savedTrackVisibility   = $state<boolean[] | null>(null);
  let showTranspose          = $state(false);

  let midiFolder      = $state(localStorage.getItem('midiFolder') ?? '');
  let midiFiles       = $state<string[]>([]);
  let browsing        = $state(false);
  let searchQuery     = $state('');
  let currentPath     = $state<string | null>(null);

  // Favorites: full absolute paths persisted to localStorage
  let favorites = $state<string[]>(
    (() => { try { return JSON.parse(localStorage.getItem('midiFavorites') ?? '[]'); } catch { return []; } })()
  );

  function saveFavorites() { localStorage.setItem('midiFavorites', JSON.stringify(favorites)); }
  function isFavorite(path: string) { return favorites.includes(path); }

  function toggleFavorite(path: string) {
    const i = favorites.indexOf(path);
    if (i >= 0) favorites.splice(i, 1); else favorites.push(path);
    favorites = [...favorites]; // trigger reactivity
    saveFavorites();
  }

  const filteredFiles = $derived(
    searchQuery
      ? midiFiles.filter(f => f.toLowerCase().includes(searchQuery.toLowerCase()))
      : midiFiles
  );

  const filteredFavorites = $derived(
    searchQuery
      ? favorites.filter(f => f.toLowerCase().includes(searchQuery.toLowerCase()))
      : favorites
  );

  async function pickFolder() {
    const dir = await open({ directory: true, title: 'Select MIDI folder' });
    if (dir) { midiFolder = dir; localStorage.setItem('midiFolder', dir); refreshFiles(); }
  }

  async function refreshFiles() {
    if (!midiFolder) return;
    try { midiFiles = await invoke('list_midi_files', { path: midiFolder }); }
    catch { midiFiles = []; }
  }

  async function loadFromDisk(absPath: string) {
    loadError = '';
    try {
      const name = absPath.split(/[\\/]/).pop() ?? absPath;
      const b64: string = await invoke('read_midi_file', { path: absPath });
      const bytes = Uint8Array.from(atob(b64), c => c.charCodeAt(0));
      const file = new File([bytes], name);
      await loadFile(file);
      currentPath = absPath;
      browsing = false;
    } catch {
      loadError = 'Failed to load file from disk.';
    }
  }

  function midiPath(filename: string): string {
    const sep = midiFolder.endsWith('\\') || midiFolder.endsWith('/') ? '' : '\\';
    return midiFolder + sep + filename;
  }

  const win = getCurrentWindow();

  onMount(() => {
    let cleanup: (() => void) | undefined;
    win.isMaximized().then(m => { maximized = m; });
    win.onResized(async () => { maximized = await win.isMaximized(); })
      .then(fn => { cleanup = fn; });
    refreshFiles();
    return () => cleanup?.();
  });

  // ── Practice: highlight expected notes on piano ─────────────
  $effect(() => {
    if (!practiceState.active || !practiceState.waiting) return;
    const notes    = [...practiceState.expectedNotes];
    const originals = notes.map(m => [m, noteState.noteColors.get(m)] as const);

    for (const midi of notes) {
      let color: [number, number, number];
      if (practiceState.correctPressed.has(midi)) {
        color = [63, 185, 80]; // green — pressed correctly
      } else {
        // Use the note's own track color (for the pulse animation in PianoKeys)
        const trackIdx = liveNotes.get(midi)?.trackIndex ?? -1;
        color = (trackIdx !== -1 && timeline.file?.tracks[trackIdx])
          ? timeline.file.tracks[trackIdx].color
          : [255, 210, 50];
      }
      noteState.noteColors.set(midi, color);
    }

    return () => {
      for (const [midi, orig] of originals) {
        if (orig) noteState.noteColors.set(midi, orig);
        else noteState.noteColors.delete(midi);
      }
    };
  });

  // ── MIDI file loading ────────────────────────────────────────
  async function loadFile(file: File) {
    if (!file.name.endsWith('.mid') && !file.name.endsWith('.midi')) {
      loadError = 'Only .mid / .midi files are supported.';
      return;
    }
    loadError = '';
    currentPath = null;
    try {
      const parsed = await parseMidiFile(file);
      timeline.load(parsed);
    } catch (e) {
      loadError = 'Failed to parse MIDI file.';
    }
  }

  function onFilePick(ev: Event) {
    const file = (ev.target as HTMLInputElement).files?.[0];
    if (file) { loadFile(file); browsing = false; }
  }

  function onDrop(ev: DragEvent) {
    ev.preventDefault();
    dragOver = false;
    const file = ev.dataTransfer?.files[0];
    if (file) loadFile(file);
  }

  // ── Keyboard → MIDI ─────────────────────────────────────────
  const heldCodes = new Map<string, number>();

  function isFormElement(el: EventTarget | null): boolean {
    if (!el || !(el instanceof HTMLElement)) return false;
    const tag = el.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
    return el.isContentEditable;
  }

  onMount(() => {
    const down = (ev: KeyboardEvent) => {
      if (ev.repeat || heldCodes.has(ev.code)) return;
      if (isFormElement(ev.target)) return;
      let note: number | undefined;
      if (ev.ctrlKey) {
        note = CTRL_KEY_TO_MIDI[ev.key.toLowerCase()]
            ?? CTRL_HIGH_KEY_TO_MIDI[ev.key.toLowerCase()];
      } else {
        note = KEY_TO_MIDI[ev.key];
      }
      if (note != null) {
        ev.preventDefault();
        heldCodes.set(ev.code, note);
        noteOn(note, 90);
        // Practice mode: keyboard input while Klaver is focused
        if (practiceState.active) practiceState.noteInput(note);
      }
    };

    const up = (ev: KeyboardEvent) => {
      const note = heldCodes.get(ev.code);
      if (note != null) { heldCodes.delete(ev.code); noteOff(note); }
    };

    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    const onBlur = () => {
      for (const [code, note] of heldCodes) { noteOff(note); }
      heldCodes.clear();
    };
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('keydown', down);
      window.removeEventListener('keyup', up);
      window.removeEventListener('blur', onBlur);
      for (const [, note] of heldCodes) { noteOff(note); }
      heldCodes.clear();
    };
  });
</script>

<div class="app">
  <header>
    <span class="brand">Klaver</span>
    <nav>
      <button class="mode" class:active={activeMode === 'play'}  onclick={() => (activeMode = 'play')}>Play Free</button>
      <button class="mode" class:active={activeMode === 'study'} onclick={() => (activeMode = 'study')}>Study</button>
    </nav>
    <div class="header-right">
    <div class="right-controls">
      <SynthControl />
      <div class="device-status">
        <svg class="piano-icon" viewBox="0 0 22 13" fill="currentColor" xmlns="http://www.w3.org/2000/svg">
          <!-- 7 white keys -->
          <rect x="0"  y="0" width="2.8" height="13" rx="0.7"/>
          <rect x="3.2" y="0" width="2.8" height="13" rx="0.7"/>
          <rect x="6.4" y="0" width="2.8" height="13" rx="0.7"/>
          <rect x="9.6" y="0" width="2.8" height="13" rx="0.7"/>
          <rect x="12.8" y="0" width="2.8" height="13" rx="0.7"/>
          <rect x="16"  y="0" width="2.8" height="13" rx="0.7"/>
          <rect x="19.2" y="0" width="2.8" height="13" rx="0.7"/>
          <!-- 5 black keys -->
          <rect x="2.2"  y="0" width="2" height="8" rx="0.5" fill="var(--bk-fill)"/>
          <rect x="5.4"  y="0" width="2" height="8" rx="0.5" fill="var(--bk-fill)"/>
          <rect x="11.6" y="0" width="2" height="8" rx="0.5" fill="var(--bk-fill)"/>
          <rect x="14.8" y="0" width="2" height="8" rx="0.5" fill="var(--bk-fill)"/>
          <rect x="18"   y="0" width="2" height="8" rx="0.5" fill="var(--bk-fill)"/>
        </svg>
        <span>No device</span>
      </div>
      <button class="icon-btn" class:active={settingsOpen} onclick={() => (settingsOpen = !settingsOpen)} aria-label="Settings">
        <svg width="15" height="15" viewBox="0 0 16 16" fill="currentColor">
          <path d="M9.405 1.05c-.413-1.4-2.397-1.4-2.81 0l-.1.34a1.464 1.464 0 0 1-2.105.872l-.31-.17c-1.283-.698-2.686.705-1.987 1.987l.169.311c.446.82.023 1.841-.872 2.105l-.34.1c-1.4.413-1.4 2.397 0 2.81l.34.1a1.464 1.464 0 0 1 .872 2.105l-.17.31c-.698 1.283.705 2.686 1.987 1.987l.311-.169a1.464 1.464 0 0 1 2.105.872l.1.34c.413 1.4 2.397 1.4 2.81 0l.1-.34a1.464 1.464 0 0 1 2.105-.872l.31.17c1.283.698 2.686-.705 1.987-1.987l-.169-.311a1.464 1.464 0 0 1 .872-2.105l.34-.1c1.4-.413 1.4-2.397 0-2.81l-.34-.1a1.464 1.464 0 0 1-.872-2.105l.17-.31c.698-1.283-.705-2.686-1.987-1.987l-.311.169a1.464 1.464 0 0 1-2.105-.872l-.1-.34zM8 10.93a2.929 2.929 0 1 1 0-5.86 2.929 2.929 0 0 1 0 5.858z"/>
        </svg>
      </button>
    </div>
    <div class="win-controls">
      <button class="wc-btn wc-min" onclick={() => win.minimize()} aria-label="Minimize">
        <svg width="10" height="1" viewBox="0 0 10 1"><rect width="10" height="1" fill="currentColor"/></svg>
      </button>
      <button class="wc-btn wc-max" onclick={() => win.toggleMaximize()} aria-label="Maximize">
        {#if maximized}
          <!-- restore icon -->
          <svg width="10" height="10" viewBox="0 0 10 10" fill="none" stroke="currentColor" stroke-width="1">
            <rect x="2" y="0" width="8" height="8"/>
            <polyline points="0,2 0,10 8,10"/>
          </svg>
        {:else}
          <svg width="10" height="10" viewBox="0 0 10 10" fill="none" stroke="currentColor" stroke-width="1">
            <rect x="0" y="0" width="10" height="10"/>
          </svg>
        {/if}
      </button>
      <button class="wc-btn wc-close" onclick={() => win.close()} aria-label="Close">
        <svg width="10" height="10" viewBox="0 0 10 10" stroke="currentColor" stroke-width="1.2">
          <line x1="0" y1="0" x2="10" y2="10"/><line x1="10" y1="0" x2="0" y2="10"/>
        </svg>
      </button>
    </div>
    </div>
  </header>

  {#if settingsOpen}
    <SettingsPanel onclose={() => (settingsOpen = false)} />
  {/if}

  <div class="stage">
    <!-- ── Play Free ───────────────────────────────────────── -->
    {#if activeMode === 'play'}
      <div class="waterfall-wrap">
        <Waterfall />
      </div>

    <!-- ── Study ──────────────────────────────────────────── -->
    {:else}
      {#if timeline.file && !browsing}
        <!-- Study active: waterfall fills full height, controls overlay at top -->
        <div class="study-area" class:practice-waiting={practiceState.waiting}>
          <StudyWaterfall
            bind:hoverTrackIndex
            onTrackClick={(idx) => {
              if (practiceState.active) {
                practiceState.toggleTrack(idx);
              } else {
                const t = timeline.file?.tracks.find(t => t.index === idx);
                if (t) t.visible = !t.visible;
              }
            }}
          />

          <!-- Floating glass overlay: playback controls + track list -->
          <div class="study-overlay">
            <PlaybackControls
              currentPath={currentPath}
              favorited={currentPath !== null && isFavorite(currentPath)}
              ontogglefavorite={() => { if (currentPath) toggleFavorite(currentPath); }}
            />

            <div class="track-strip">
              {#each timeline.file.tracks as track}
                <button
                  class="track-chip"
                  class:muted={!practiceState.active && !track.visible}
                  class:practice-selected={practiceState.active && practiceState.practiceTracks.has(track.index)}
                  style:--tc="rgb({track.color.join(',')})"
                  onclick={() => {
                    if (practiceState.active) practiceState.toggleTrack(track.index);
                    else track.visible = !track.visible;
                  }}
                  onmouseenter={() => { hoverTrackIndex = track.index; }}
                  onmouseleave={() => { hoverTrackIndex = -1; }}
                  title={practiceState.active ? `${track.name} — click to select for practice` : track.name}
                >
                  <span class="track-dot"></span>
                  <span class="track-name">{track.name}</span>
                </button>
              {/each}

              <label class="track-chip change-btn" title="Load different file">
                <input type="file" accept=".mid,.midi" onchange={onFilePick} />
                <svg width="11" height="11" viewBox="0 0 16 16" fill="currentColor">
                  <path d="M.5 9.9a.5.5 0 0 1 .5.5v2.5a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-2.5a.5.5 0 0 1 1 0v2.5a2 2 0 0 1-2 2H2a2 2 0 0 1-2-2v-2.5a.5.5 0 0 1 .5-.5z"/>
                  <path d="M7.646 1.146a.5.5 0 0 1 .708 0l3 3a.5.5 0 0 1-.708.708L8.5 2.707V11.5a.5.5 0 0 1-1 0V2.707L5.354 4.854a.5.5 0 1 1-.708-.708l3-3z"/>
                </svg>
                <span class="track-name">Change</span>
              </label>

              {#if midiFolder}
                <button
                  class="track-chip list-btn"
                  onclick={() => { browsing = true; refreshFiles(); }}
                  title="Browse MIDI folder"
                >
                  <svg width="11" height="11" viewBox="0 0 16 16" fill="currentColor">
                    <path d="M1 2.5A1.5 1.5 0 0 1 2.5 1h3.672a.5.5 0 0 1 .354.146l.828.828A1.5 1.5 0 0 0 8.414 2.5H13.5A1.5 1.5 0 0 1 15 4v1H1V2.5zM1 6v6.5A1.5 1.5 0 0 0 2.5 14h11a1.5 1.5 0 0 0 1.5-1.5V6H1z"/>
                  </svg>
                  <span class="track-name">List</span>
                </button>
              {/if}

              <!-- Transpose toggle + bar -->
              <button
                class="transpose-toggle-btn"
                class:active={showTranspose}
                onclick={() => (showTranspose = !showTranspose)}
                title="Transpose"
              >
                <svg width="11" height="11" viewBox="0 0 16 16" fill="currentColor">
                  <path d="M8 1.5a.5.5 0 0 1 .5.5v10.793l2.146-2.147a.5.5 0 0 1 .708.708l-3 3a.5.5 0 0 1-.708 0l-3-3a.5.5 0 0 1 .708-.708L7.5 12.793V2a.5.5 0 0 1 .5-.5z"/>
                  <path d="M3.5 5a.5.5 0 0 1 0-1h9a.5.5 0 0 1 0 1h-9z"/>
                </svg>
                Transpose
              </button>
              {#if showTranspose}
                <TransposeBar />
              {/if}
            </div>

            <!-- Practice mode bar -->
            {#if !practiceState.active}
              <div class="practice-bar">
                <button class="practice-toggle-btn" onclick={() => {
                    if (!timeline.file) return;
                    savedTrackVisibility = timeline.file.tracks.map(t => t.visible);
                    for (const t of timeline.file.tracks) t.visible = true;
                    practiceState.start();
                  }}>
                  <svg width="11" height="11" viewBox="0 0 16 16" fill="currentColor">
                    <path d="M8 15A7 7 0 1 1 8 1a7 7 0 0 1 0 14zm0 1A8 8 0 1 0 8 0a8 8 0 0 0 0 16z"/>
                    <path d="M6 11.25l5-3.25-5-3.25v6.5z"/>
                  </svg>
                  Practice Mode
                </button>
              </div>
            {:else}
              <div class="practice-bar practice-active">
                <!-- Hint when no tracks selected -->
                {#if practiceState.practiceTracks.size === 0}
                  <span class="practice-hint">↑ Click a track above to practice it</span>
                {:else}
                <!-- Stats -->
                <div class="practice-stats">
                  <span class="stat-correct">✓ {practiceState.totalCorrect}</span>
                  <span class="stat-wrong">✗ {practiceState.totalWrong}</span>
                  {#if practiceState.waiting}
                    <span class="stat-waiting">waiting...</span>
                  {/if}
                </div>
                {/if}

                <!-- Mute others toggle -->
                <button
                  class="practice-mute-btn"
                  class:active={practiceState.muteOthers}
                  onclick={() => { practiceState.muteOthers = !practiceState.muteOthers; }}
                  title="Mute accompaniment tracks"
                >
                  {#if practiceState.muteOthers}
                    <svg width="11" height="11" viewBox="0 0 16 16" fill="currentColor">
                      <path d="M6.717 3.55A.5.5 0 0 1 7 4v8a.5.5 0 0 1-.812.39L3.825 10.5H1.5A.5.5 0 0 1 1 10V6a.5.5 0 0 1 .5-.5h2.325l2.363-1.89a.5.5 0 0 1 .529-.06zm7.137 2.096a.5.5 0 0 1 0 .708L12.207 8l1.647 1.646a.5.5 0 0 1-.708.708L11.5 8.707l-1.646 1.647a.5.5 0 0 1-.708-.708L10.793 8 9.146 6.354a.5.5 0 1 1 .708-.708L11.5 7.293l1.646-1.647a.5.5 0 0 1 .708 0z"/>
                    </svg>
                  {:else}
                    <svg width="11" height="11" viewBox="0 0 16 16" fill="currentColor">
                      <path d="M11.536 14.01A8.473 8.473 0 0 0 14.026 8a8.473 8.473 0 0 0-2.49-6.01l-.708.707A7.476 7.476 0 0 1 13.025 8c0 2.071-.84 3.946-2.197 5.303l.708.707z"/>
                      <path d="M10.121 12.596A6.48 6.48 0 0 0 12.025 8a6.48 6.48 0 0 0-1.904-4.596l-.707.707A5.483 5.483 0 0 1 11.025 8a5.483 5.483 0 0 1-1.61 3.89l.706.706z"/>
                      <path d="M8.707 11.182A4.486 4.486 0 0 0 10.025 8a4.486 4.486 0 0 0-1.318-3.182L8 5.525A3.489 3.489 0 0 1 9.025 8 3.49 3.49 0 0 1 8 10.475l.707.707zM6.717 3.55A.5.5 0 0 1 7 4v8a.5.5 0 0 1-.812.39L3.825 10.5H1.5A.5.5 0 0 1 1 10V6a.5.5 0 0 1 .5-.5h2.325l2.363-1.89a.5.5 0 0 1 .529-.06z"/>
                    </svg>
                  {/if}
                  {practiceState.muteOthers ? 'Muted' : 'Mute others'}
                </button>

                <!-- Stop practice -->
                <button class="practice-stop-btn" onclick={() => {
                    practiceState.stop();
                    if (savedTrackVisibility && timeline.file) {
                      timeline.file.tracks.forEach((t, i) => {
                        if (i < savedTrackVisibility!.length) t.visible = savedTrackVisibility![i];
                      });
                      savedTrackVisibility = null;
                    }
                  }}>
                  Stop
                </button>
              </div>
            {/if}
          </div>
        </div>

      {:else}
        <!-- Drop zone / file browser: no MIDI loaded yet -->
        <div
          class="drop-zone"
          class:drag-active={dragOver}
          ondragover={(e) => { e.preventDefault(); dragOver = true; }}
          ondragleave={() => (dragOver = false)}
          ondrop={onDrop}
          role="region"
          aria-label="Drop MIDI file or browse"
        >
          <!-- Folder picker bar -->
          <div class="folder-bar">
            <svg class="folder-icon" width="14" height="14" viewBox="0 0 16 16" fill="currentColor">
              <path d="M.54 3.87L.5 3a2 2 0 0 1 2-2h3.672a2 2 0 0 1 1.414.586l.828.828A2 2 0 0 0 9.828 3h3.982a2 2 0 0 1 1.992 2.181l-.637 7A2 2 0 0 1 13.174 14H2.826a2 2 0 0 1-1.991-1.819l-.637-7a1.99 1.99 0 0 1 .342-1.31zM2.19 4a1 1 0 0 0-.996 1.09l.637 7a1 1 0 0 0 .995.91h10.348a1 1 0 0 0 .995-.91l.637-7A1 1 0 0 0 13.81 4H2.19zm4.69 2.5a.5.5 0 0 1 .5.5v1h1a.5.5 0 0 1 0 1h-1v1a.5.5 0 0 1-1 0v-1h-1a.5.5 0 0 1 0-1h1V7a.5.5 0 0 1 .5-.5z"/>
            </svg>
            {#if midiFolder}
              <span class="folder-path" title={midiFolder}>{midiFolder}</span>
            {:else}
              <span class="folder-path empty">Choose a folder with MIDI files</span>
            {/if}
            <button class="folder-btn" onclick={pickFolder}>Browse...</button>
            {#if midiFolder}
              <button class="folder-btn refresh-btn" onclick={refreshFiles} title="Refresh">↻</button>
            {/if}
          </div>

          <!-- Search bar -->
          <div class="search-bar">
            <svg width="12" height="12" viewBox="0 0 16 16" fill="currentColor" class="search-icon">
              <path d="M11.742 10.344a6.5 6.5 0 1 0-1.397 1.398h-.001c.03.04.062.078.098.115l3.85 3.85a1 1 0 0 0 1.415-1.414l-3.85-3.85a1.007 1.007 0 0 0-.115-.1zM12 6.5a5.5 5.5 0 1 1-11 0 5.5 5.5 0 0 1 11 0z"/>
            </svg>
            <input
              class="search-input"
              type="text"
              bind:value={searchQuery}
              placeholder="Search files..."
              autocomplete="off"
            />
            {#if searchQuery}
              <button class="search-clear" onclick={() => (searchQuery = '')} title="Clear">×</button>
            {/if}
          </div>

          <!-- File list -->
          {#if filteredFavorites.length > 0 || filteredFiles.length > 0}
            <div class="midi-list">
              <!-- Favorites section -->
              {#if filteredFavorites.length > 0}
                <div class="midi-section-header">★ Favorites</div>
                {#each filteredFavorites as path, i}
                  {@const name = path.split(/[\\/]/).pop() ?? path}
                  <button
                    class="midi-row"
                    class:odd={i % 2 === 0}
                    onclick={() => loadFromDisk(path)}
                    title={path}
                  >
                    <svg class="midi-row-icon" width="16" height="16" viewBox="0 0 16 16" fill="currentColor">
                      <path d="M8 15A7 7 0 1 1 8 1a7 7 0 0 1 0 14zm0 1A8 8 0 1 0 8 0a8 8 0 0 0 0 16z"/>
                      <path d="M10 5.07a.5.5 0 0 0-.364-.473l-3.5-.875A.5.5 0 0 0 5.5 4.2v5.274a2 2 0 1 0 1 1.732V5.7l2.5.625v3.549a2 2 0 1 0 1 1.732V5.07z"/>
                    </svg>
                    <span class="midi-row-name">{name}</span>
                    <span
                      class="fav-btn active"
                      onclick={(e) => { e.stopPropagation(); toggleFavorite(path); }}
                      onkeydown={() => {}}
                      title="Remove from favorites"
                      role="button"
                      tabindex="0"
                    >★</span>
                  </button>
                {/each}
                <!-- Separator only if folder files also exist -->
                {#if filteredFiles.length > 0 && midiFolder}
                  <div class="midi-section-header">📁 {midiFolder.split(/[\\/]/).pop() || midiFolder}</div>
                {/if}
              {/if}

              <!-- Folder files -->
              {#each filteredFiles as f, i}
                {@const absPath = midiPath(f)}
                <button
                  class="midi-row"
                  class:odd={i % 2 === 0}
                  onclick={() => loadFromDisk(absPath)}
                >
                  <svg class="midi-row-icon" width="16" height="16" viewBox="0 0 16 16" fill="currentColor">
                    <path d="M8 15A7 7 0 1 1 8 1a7 7 0 0 1 0 14zm0 1A8 8 0 1 0 8 0a8 8 0 0 0 0 16z"/>
                    <path d="M10 5.07a.5.5 0 0 0-.364-.473l-3.5-.875A.5.5 0 0 0 5.5 4.2v5.274a2 2 0 1 0 1 1.732V5.7l2.5.625v3.549a2 2 0 1 0 1 1.732V5.07z"/>
                  </svg>
                  <span class="midi-row-name">{f}</span>
                  <span
                    class="fav-btn"
                    class:active={isFavorite(absPath)}
                    onclick={(e) => { e.stopPropagation(); toggleFavorite(absPath); }}
                    onkeydown={() => {}}
                    title={isFavorite(absPath) ? 'Remove from favorites' : 'Add to favorites'}
                    role="button"
                    tabindex="0"
                  >{isFavorite(absPath) ? '★' : '☆'}</span>
                </button>
              {/each}
            </div>
          {:else if midiFolder}
            <div class="midi-empty">
              <p>{searchQuery ? 'No matching files' : 'No .mid or .midi files found'}</p>
            </div>
          {/if}

          <!-- Back to waterfall -->
          {#if timeline.file}
            <div class="back-row">
              <button class="back-btn" onclick={() => (browsing = false)}>
                <svg width="14" height="14" viewBox="0 0 16 16" fill="currentColor">
                  <path fill-rule="evenodd" d="M12 8a.5.5 0 0 1-.5.5H5.707l2.147 2.146a.5.5 0 0 1-.708.708l-3-3a.5.5 0 0 1 0-.708l3-3a.5.5 0 1 1 .708.708L5.707 7.5H11.5a.5.5 0 0 1 .5.5z"/>
                </svg>
                Back to {timeline.file.name}
              </button>
            </div>
          {/if}

          <!-- Bottom actions -->
          <div class="drop-actions">
            <p class="drop-hint">or drag & drop a file anywhere</p>
            <label class="drop-btn">
              <input type="file" accept=".mid,.midi" onchange={onFilePick} />
              Browse file
            </label>
          </div>
          {#if loadError}<p class="drop-error">{loadError}</p>{/if}
        </div>
      {/if}
    {/if}

    <div class="piano-wrap">
      <PianoKeys />
    </div>
  </div>
</div>

<style>
  :global(*, *::before, *::after) { box-sizing: border-box; margin: 0; padding: 0; }
  :global(body) { overflow: hidden; background: #070b10; }

  .app {
    display: flex;
    flex-direction: column;
    height: 100vh;
    width: 100vw;
    color: #c9d1d9;
    font-family: 'Inter', system-ui, sans-serif,
      'Apple Color Emoji', 'Segoe UI Emoji', 'Noto Color Emoji';
    background:
      radial-gradient(ellipse 80% 40% at 50% -10%, rgba(31, 111, 235, 0.12) 0%, transparent 70%),
      #070b10;
  }

  /* ── Header ──────────────────────────────────────────────────── */
  header {
    position: relative;
    z-index: 10;
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 0 16px;
    height: 44px;
    background: rgba(10, 14, 20, 0.6);
    backdrop-filter: blur(24px) saturate(1.4);
    -webkit-backdrop-filter: blur(24px) saturate(1.4);
    border-bottom: 1px solid rgba(255, 255, 255, 0.07);
    box-shadow: 0 1px 24px rgba(0, 0, 0, 0.6);
    flex-shrink: 0;
    -webkit-app-region: drag;
  }

  .brand {
    font-size: 12px;
    font-weight: 800;
    letter-spacing: 4px;
    color: #58a6ff;
    text-transform: uppercase;
    text-shadow: 0 0 20px rgba(88, 166, 255, 0.5);
  }

  nav { display: flex; gap: 6px; -webkit-app-region: no-drag; }

  .mode {
    padding: 5px 16px;
    border-radius: 20px;
    border: 1px solid rgba(255, 255, 255, 0.1);
    background: rgba(255, 255, 255, 0.05);
    backdrop-filter: blur(8px);
    color: rgba(255, 255, 255, 0.45);
    font-size: 12px;
    font-weight: 500;
    cursor: pointer;
    transition: all 0.18s ease;
  }
  .mode:hover { background: rgba(255,255,255,0.1); border-color: rgba(255,255,255,0.2); color: rgba(255,255,255,0.85); }
  .mode.active {
    background: rgba(31,111,235,0.35);
    border-color: rgba(88,166,255,0.6);
    color: #fff;
    box-shadow: 0 0 12px rgba(31,111,235,0.35), inset 0 1px 0 rgba(255,255,255,0.15);
    text-shadow: 0 0 10px rgba(88,166,255,0.6);
  }

  .header-right { display: flex; align-items: stretch; -webkit-app-region: no-drag; }
  .right-controls { display: flex; align-items: center; gap: 8px; padding-right: 4px; }

  .device-status {
    display: flex; align-items: center; gap: 6px;
    font-size: 11px; color: rgba(255,255,255,0.35);
    padding: 4px 10px; border-radius: 20px;
    background: rgba(255,255,255,0.04); border: 1px solid rgba(255,255,255,0.07);
  }
  .piano-icon {
    width: 18px;
    height: 11px;
    flex-shrink: 0;
    --bk-fill: rgba(7,11,16,0.85);
    opacity: 0.45;
  }
  .device-status.connected .piano-icon {
    opacity: 1;
    color: #3fb950;
    filter: drop-shadow(0 0 3px rgba(63,185,80,0.7));
  }

  .icon-btn {
    display: flex; align-items: center; justify-content: center;
    width: 30px; height: 30px; border-radius: 8px;
    border: 1px solid rgba(255,255,255,0.08); background: rgba(255,255,255,0.04);
    color: rgba(255,255,255,0.4); cursor: pointer; transition: all 0.15s;
  }
  .icon-btn:hover { background: rgba(255,255,255,0.1); color: rgba(255,255,255,0.8); border-color: rgba(255,255,255,0.15); }
  .icon-btn.active { background: rgba(31,111,235,0.25); border-color: rgba(88,166,255,0.5); color: #58a6ff; }

  /* ── Stage ───────────────────────────────────────────────────── */
  .stage { display: flex; flex-direction: column; flex: 1; min-height: 0; }

  /* ── Play Free ───────────────────────────────────────────────── */
  .waterfall-wrap { position: relative; flex: 1; min-height: 0; overflow: hidden; }
  .waterfall-wrap::after {
    content: '';
    position: absolute; inset: 0;
    pointer-events: none;
    background: linear-gradient(to bottom, #070b10 0%, transparent 12%, transparent 88%, rgba(7,11,16,0.6) 100%);
  }

  /* ── Study ───────────────────────────────────────────────────── */
  .study-area {
    position: relative;   /* overlay anchors here */
    flex: 1;
    min-height: 0;
    transition: box-shadow 0.3s;
    overflow: hidden;
  }

  /* Waterfall fills the full area — notes fall all the way to the piano */
  .study-area :global(canvas) { width: 100%; height: 100%; }

  /* Subtle glow at bottom of waterfall when waiting for user to press notes */
  .study-area.practice-waiting::before {
    content: '';
    position: absolute;
    bottom: 0; left: 0; right: 0;
    height: 3px;
    background: rgba(255, 210, 50, 0.7);
    border-radius: 0;
    box-shadow: 0 0 20px 4px rgba(255, 210, 50, 0.4);
    animation: blink 1s ease-in-out infinite;
    z-index: 5;
    pointer-events: none;
  }

  /* Top-fade so the overlay doesn't hard-cut into the notes */
  .study-area::after {
    content: '';
    position: absolute; inset: 0;
    pointer-events: none;
    background: linear-gradient(to bottom, rgba(7,11,16,0.55) 0%, transparent 18%);
    z-index: 1;
  }

  /* ── Floating overlay (controls + track list) ────────────────── */
  .study-overlay {
    position: absolute;
    top: 0; left: 0; right: 0;
    z-index: 2;
    display: flex;
    flex-direction: column;
    gap: 0;
  }

  /* ── Track strip inside overlay ─────────────────────────────── */
  .track-strip {
    display: flex;
    align-items: center;
    gap: 6px;
    padding: 5px 14px 7px;
    flex-wrap: wrap;
  }

  .track-chip {
    display: flex;
    align-items: center;
    gap: 5px;
    padding: 3px 9px 3px 6px;
    border-radius: 20px;
    border: 1px solid rgba(255,255,255,0.08);
    background: rgba(8,12,20,0.6);
    backdrop-filter: blur(12px);
    -webkit-backdrop-filter: blur(12px);
    color: rgba(255,255,255,0.65);
    font-size: 11px;
    font-weight: 500;
    cursor: pointer;
    transition: all 0.15s;
    font-family: inherit;
  }
  .track-chip:hover { background: rgba(255,255,255,0.1); }
  .track-chip.muted { opacity: 0.35; }
  .track-chip.practice-selected {
    border-color: rgba(255, 210, 50, 0.6);
    background: rgba(255, 210, 50, 0.12);
    color: rgba(255, 210, 50, 0.9);
  }

  /* Practice mode bar */
  .practice-bar {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 4px 0 2px 2px;
  }

  .transpose-toggle-btn {
    display: flex;
    align-items: center;
    gap: 5px;
    padding: 3px 10px 3px 8px;
    border-radius: 12px;
    border: 1px solid rgba(255,255,255,0.1);
    background: rgba(255,255,255,0.05);
    color: rgba(255,255,255,0.35);
    font-size: 10px;
    font-weight: 500;
    cursor: pointer;
    transition: all 0.15s;
    font-family: inherit;
  }
  .transpose-toggle-btn:hover {
    background: rgba(255,255,255,0.09);
    border-color: rgba(255,255,255,0.15);
    color: rgba(255,255,255,0.6);
  }
  .transpose-toggle-btn.active {
    background: rgba(31,111,235,0.18);
    border-color: rgba(88,166,255,0.4);
    color: #58a6ff;
  }

  .practice-hint {
    font-size: 10px;
    color: rgba(255,210,50,0.7);
    font-style: italic;
    animation: blink 2s ease-in-out infinite;
  }

  .practice-toggle-btn {
    display: flex;
    align-items: center;
    gap: 5px;
    padding: 3px 10px 3px 8px;
    border-radius: 12px;
    border: 1px solid rgba(255,255,255,0.1);
    background: rgba(255,255,255,0.05);
    color: rgba(255,255,255,0.4);
    font-size: 10px;
    font-weight: 500;
    cursor: pointer;
    transition: all 0.15s;
    font-family: inherit;
  }
  .practice-toggle-btn:hover {
    background: rgba(255,210,50,0.1);
    border-color: rgba(255,210,50,0.4);
    color: rgba(255,210,50,0.85);
  }

  .practice-bar.practice-active { flex-wrap: wrap; }

  .practice-stats {
    display: flex;
    align-items: center;
    gap: 8px;
    font-size: 11px;
    font-weight: 600;
  }
  .stat-correct { color: #3fb950; }
  .stat-wrong   { color: #f85149; }
  .stat-waiting {
    color: rgba(255,210,50,0.85);
    font-size: 10px;
    font-weight: 500;
    animation: blink 1s ease-in-out infinite;
  }
  @keyframes blink {
    0%,100% { opacity: 1; }
    50%      { opacity: 0.35; }
  }

  .practice-mute-btn {
    display: flex;
    align-items: center;
    gap: 4px;
    padding: 2px 8px;
    border-radius: 10px;
    border: 1px solid rgba(255,255,255,0.1);
    background: rgba(255,255,255,0.05);
    color: rgba(255,255,255,0.35);
    font-size: 10px;
    font-family: inherit;
    cursor: pointer;
    transition: all 0.15s;
  }
  .practice-mute-btn:hover { background: rgba(255,255,255,0.09); color: rgba(255,255,255,0.7); }
  .practice-mute-btn.active {
    background: rgba(248,81,73,0.12);
    border-color: rgba(248,81,73,0.4);
    color: #f85149;
  }

  .practice-stop-btn {
    padding: 2px 10px;
    border-radius: 10px;
    border: 1px solid rgba(248,81,73,0.3);
    background: rgba(248,81,73,0.08);
    color: rgba(248,81,73,0.7);
    font-size: 10px;
    font-family: inherit;
    cursor: pointer;
    transition: all 0.15s;
  }
  .practice-stop-btn:hover {
    background: rgba(248,81,73,0.2);
    border-color: rgba(248,81,73,0.6);
    color: #f85149;
  }

  .track-dot {
    width: 7px; height: 7px; border-radius: 50%;
    background: var(--tc, #58a6ff);
    box-shadow: 0 0 5px var(--tc, #58a6ff);
    flex-shrink: 0;
  }

  .track-name { max-width: 80px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }

  .change-btn {
    margin-left: auto;
    color: rgba(255,255,255,0.3);
    border-style: dashed;
  }
  .change-btn input { display: none; }
  .change-btn:hover { color: rgba(255,255,255,0.65); }

  .list-btn {
    color: rgba(255,255,255,0.3);
  }
  .list-btn:hover { color: rgba(255,255,255,0.6); background: rgba(255,255,255,0.08); }

  /* ── Drop zone / file browser ─────────────────────────────────── */
  .drop-zone {
    flex: 1;
    display: flex;
    flex-direction: column;
    gap: 0;
    border: 1.5px dashed rgba(255,255,255,0.1);
    margin: 20px;
    border-radius: 16px;
    transition: all 0.2s;
    cursor: default;
    color: rgba(255,255,255,0.25);
    overflow: hidden;
  }
  .drop-zone.drag-active {
    border-color: rgba(88,166,255,0.5);
    background: rgba(31,111,235,0.07);
    color: rgba(255,255,255,0.5);
  }

  /* ── Folder bar ────────────────────────────────────────── */
  .folder-bar {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 12px 16px;
    background: rgba(255,255,255,0.02);
    border-bottom: 1px solid rgba(255,255,255,0.05);
    flex-shrink: 0;
  }
  .folder-icon { opacity: 0.3; flex-shrink: 0; }

  .folder-path {
    flex: 1;
    font-size: 12px;
    color: rgba(255,255,255,0.4);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .folder-path.empty { color: rgba(255,255,255,0.18); font-style: italic; }

  .folder-btn {
    padding: 4px 12px;
    font-size: 11px;
    font-weight: 500;
    font-family: inherit;
    color: rgba(255,255,255,0.45);
    background: rgba(255,255,255,0.05);
    border: 1px solid rgba(255,255,255,0.1);
    border-radius: 14px;
    cursor: pointer;
    transition: all 0.12s;
    flex-shrink: 0;
  }
  .folder-btn:hover { background: rgba(255,255,255,0.1); color: rgba(255,255,255,0.75); }
  .refresh-btn { width: 28px; padding: 4px 0; text-align: center; font-size: 13px; }

  /* ── Search bar ─────────────────────────────────────────── */
  .search-bar {
    display: flex;
    align-items: center;
    gap: 6px;
    padding: 6px 16px;
    border-bottom: 1px solid rgba(255,255,255,0.04);
    flex-shrink: 0;
  }
  .search-icon { opacity: 0.2; flex-shrink: 0; }
  .search-input {
    flex: 1;
    background: transparent;
    border: none;
    outline: none;
    color: rgba(255,255,255,0.6);
    font-size: 12px;
    font-family: inherit;
  }
  .search-input::placeholder { color: rgba(255,255,255,0.15); }
  .search-clear {
    background: none;
    border: none;
    color: rgba(255,255,255,0.25);
    cursor: pointer;
    font-size: 14px;
    padding: 0 2px;
    line-height: 1;
  }
  .search-clear:hover { color: rgba(255,255,255,0.5); }

  /* ── Back to waterfall ──────────────────────────────────── */
  .back-row {
    display: flex;
    padding: 8px 16px;
    border-top: 1px solid rgba(255,255,255,0.05);
    flex-shrink: 0;
  }
  .back-btn {
    display: flex;
    align-items: center;
    gap: 6px;
    padding: 4px 12px;
    font-size: 11px;
    font-weight: 500;
    font-family: inherit;
    color: rgba(255,255,255,0.35);
    background: rgba(255,255,255,0.04);
    border: 1px solid rgba(255,255,255,0.07);
    border-radius: 14px;
    cursor: pointer;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    max-width: 100%;
    transition: all 0.12s;
  }
  .back-btn:hover { background: rgba(255,255,255,0.08); color: rgba(255,255,255,0.6); }
  .back-btn svg { flex-shrink: 0; }

  /* ── File list ──────────────────────────────────────────── */
  .midi-list {
    flex: 1;
    overflow-y: auto;
    min-height: 0;
  }
  .midi-list::-webkit-scrollbar { width: 5px; }
  .midi-list::-webkit-scrollbar-track { background: transparent; }
  .midi-list::-webkit-scrollbar-thumb { background: rgba(255,255,255,0.08); border-radius: 3px; }

  .midi-row {
    display: flex;
    align-items: center;
    gap: 10px;
    width: 100%;
    padding: 10px 16px;
    border: none;
    background: transparent;
    color: rgba(255,255,255,0.45);
    font-size: 12px;
    font-family: inherit;
    text-align: left;
    cursor: pointer;
    transition: all 0.1s;
  }
  .midi-row.odd { background: rgba(255,255,255,0.012); }
  .midi-row:hover { background: rgba(31,111,235,0.12); color: rgba(255,255,255,0.8); }
  .midi-row:hover .midi-row-icon { opacity: 0.7; }

  .midi-row-icon { flex-shrink: 0; opacity: 0.3; transition: opacity 0.1s; }

  .midi-row-name {
    flex: 1;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .fav-btn {
    flex-shrink: 0;
    background: none;
    border: none;
    font-size: 12px;
    cursor: pointer;
    padding: 2px 4px;
    color: rgba(255,255,255,0.12);
    transition: all 0.12s;
    line-height: 1;
  }
  .fav-btn:hover { color: rgba(255,210,50,0.5); }
  .fav-btn.active { color: rgba(255,210,50,0.8); }
  .fav-btn.active:hover { color: rgba(255,210,50,1); }

  .midi-section-header {
    padding: 6px 16px 4px;
    font-size: 10px;
    font-weight: 600;
    text-transform: uppercase;
    letter-spacing: 0.8px;
    color: rgba(255,255,255,0.2);
    border-bottom: 1px solid rgba(255,255,255,0.04);
    position: sticky;
    top: 0;
    background: rgba(7, 11, 16, 0.9);
    backdrop-filter: blur(4px);
    z-index: 1;
  }

  .midi-empty {
    flex: 1;
    display: flex;
    align-items: center;
    justify-content: center;
    color: rgba(255,255,255,0.12);
    font-size: 12px;
    font-style: italic;
  }

  /* ── Bottom actions ─────────────────────────────────────── */
  .drop-actions {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 10px 16px;
    border-top: 1px solid rgba(255,255,255,0.05);
    flex-shrink: 0;
  }

  .drop-hint {
    font-size: 11px;
    color: rgba(255,255,255,0.15);
    font-style: italic;
  }

  .drop-error { font-size: 11px; color: #f85149; padding: 4px 16px; }

  .drop-btn {
    padding: 5px 16px;
    border-radius: 20px;
    border: 1px solid rgba(255,255,255,0.12);
    background: rgba(255,255,255,0.06);
    color: rgba(255,255,255,0.5);
    font-size: 11px;
    font-weight: 500;
    cursor: pointer;
    transition: all 0.15s;
    font-family: inherit;
  }
  .drop-btn:hover { background: rgba(255,255,255,0.1); color: rgba(255,255,255,0.85); }
  .drop-btn input { display: none; }

  /* ── Window controls ────────────────────────────────────────── */
  .win-controls {
    display: flex;
    align-items: stretch;
    height: 44px;
    margin-right: -16px;
    border-left: 1px solid rgba(255,255,255,0.06);
  }

  .wc-btn {
    display: flex;
    align-items: center;
    justify-content: center;
    width: 44px;
    height: 44px;
    border: none;
    background: transparent;
    color: rgba(255, 255, 255, 0.4);
    cursor: pointer;
    transition: background 0.12s, color 0.12s;
  }
  .wc-btn:hover { background: rgba(255, 255, 255, 0.08); color: rgba(255, 255, 255, 0.85); }
  .wc-close:hover { background: #c42b2b; color: #fff; }

  /* ── Piano ───────────────────────────────────────────────────── */
  .piano-wrap {
    height: 110px;
    flex-shrink: 0;
    position: relative;
    box-shadow: 0 -12px 40px rgba(0,0,0,0.9), 0 -1px 0 rgba(255,255,255,0.05);
    z-index: 5;
  }
</style>
