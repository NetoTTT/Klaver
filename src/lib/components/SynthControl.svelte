<script lang="ts">
  import { onMount }  from 'svelte';
  import { invoke }   from '@tauri-apps/api/core';
  import { open }     from '@tauri-apps/plugin-dialog';
  import { noteState, liveNotes } from '$lib/notes.svelte.js';
  import { practiceState } from '$lib/practice.svelte.js';

  // ── Bundled SF2 display names ─────────────────────────────────────────────
  const BUNDLED_NAMES: Record<string, string> = {
    'CP80_Stage.sf2':                    'CP80 Stage Piano',
    'Florestan_Basic_GM_GS.sf2':         'Florestan Basic GM/GS',
    'Roland_SC-55_v1.1 full pack.sf2':   'Roland SC-55',
    'Super_Nintendo_Unofficial_update.sf2': 'Super Nintendo',
    'TimGM6mb.sf2':                      'Tim GM 6MB',
    'Ultimate.SF2':                      'Ultimate GM',
    'Yamaha_XG_Sound_Set.sf2':           'Yamaha XG Sound Set',
  };

  function bundledDisplayName(filename: string): string {
    return BUNDLED_NAMES[filename] ?? filename.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ');
  }

  // ── Persisted state ───────────────────────────────────────────────────────
  interface Sf2Entry { path: string; name: string; }

  function loadList(): Sf2Entry[] {
    try { return JSON.parse(localStorage.getItem('synthSf2List') ?? '[]'); } catch { return []; }
  }
  function saveList(l: Sf2Entry[]) {
    localStorage.setItem('synthSf2List', JSON.stringify(l));
  }

  let sf2List    = $state<Sf2Entry[]>(loadList());
  let currentSf2 = $state(localStorage.getItem('synthLastSf2') ?? '');
  let volume     = $state(parseFloat(localStorage.getItem('synthVolume') ?? '0.8'));
  let pedalAlwaysOn = $state(localStorage.getItem('synthPedalAlways') === '1');

  // ── Runtime state ─────────────────────────────────────────────────────────
  let enabled        = $state(false);
  let loaded         = $state(false);
  let loading        = $state(false);
  let error          = $state('');
  let panelOpen      = $state(false);
  let sustainActive  = $state(false);
  let bundledSf2s    = $state<Sf2Entry[]>([]);

  let prevPressed         = new Set<number>();
  let prevRetriggerCounts = new Map<number, number>();
  let prevTrackIndices    = new Map<number, number>();
  let spaceHeld           = false;
  let wrapEl: HTMLDivElement;

  function shouldSynth(trackIndex: number | undefined): boolean {
    const idx = trackIndex ?? -1;
    if (idx === -1) return true;
    if (!practiceState.active) return true;
    if (practiceState.practiceTracks.has(idx)) return false;
    if (practiceState.muteOthers) return false;
    return true;
  }

  // ── Note tracking ─────────────────────────────────────────────────────────
  $effect(() => {
    const retriggers = noteState.retriggers;
    const _active = practiceState.active;
    const _tracks = practiceState.practiceTracks;
    const _mute   = practiceState.muteOthers;

    if (!enabled || !loaded) {
      if (prevPressed.size > 0) {
        for (const k of prevPressed) invoke('synth_note_off', { channel: 0, key: k }).catch(() => {});
        prevPressed = new Set();
      }
      if (sustainActive) {
        invoke('synth_set_sustain', { on: false }).catch(() => {});
        sustainActive = false;
      }
      return;
    }

    const curr = noteState.pressed;

    for (const k of curr) {
      const rec      = liveNotes.get(k);
      const trackIdx = rec?.trackIndex ?? -1;

      if (!prevPressed.has(k)) {
        if (shouldSynth(trackIdx)) {
          invoke('synth_note_on', { channel: 0, key: k, velocity: rec?.velocity ?? 80 }).catch(() => {});
        }
      } else {
        const prevIdx = prevTrackIndices.get(k) ?? -1;
        if (
          prevIdx !== trackIdx && trackIdx === -1 &&
          practiceState.active && practiceState.practiceTracks.has(prevIdx)
        ) {
          invoke('synth_note_on', { channel: 0, key: k, velocity: rec?.velocity ?? 80 }).catch(() => {});
        }
      }
      prevTrackIndices.set(k, trackIdx);
    }

    for (const k of prevPressed) {
      if (!curr.has(k)) {
        invoke('synth_note_off', { channel: 0, key: k }).catch(() => {});
        prevTrackIndices.delete(k);
      }
    }
    prevPressed = new Set(curr);

    for (const [midi, count] of retriggers) {
      if (count > (prevRetriggerCounts.get(midi) ?? 0) && prevPressed.has(midi)) {
        const rec = liveNotes.get(midi);
        if (shouldSynth(rec?.trackIndex)) {
          invoke('synth_note_off', { channel: 0, key: midi }).catch(() => {});
          invoke('synth_note_on',  { channel: 0, key: midi, velocity: rec?.velocity ?? 80 }).catch(() => {});
        }
      }
    }
    prevRetriggerCounts = new Map(retriggers);
  });

  // ── Pedal lock toggle ─────────────────────────────────────────────────────
  $effect(() => {
    localStorage.setItem('synthPedalAlways', pedalAlwaysOn ? '1' : '0');
    if (!loaded) return;
    if (pedalAlwaysOn) {
      // Lock on: activate pedal, ignore Space from now on
      invoke('synth_set_sustain', { on: true }).catch(() => {});
      sustainActive = true;
    } else {
      // Lock off: release pedal unless Space is physically held
      if (!spaceHeld) {
        invoke('synth_set_sustain', { on: false }).catch(() => {});
        sustainActive = false;
      }
      // If Space was held during unlock, pedal stays on — onKeyUp handles the release
    }
  });

  // ── Space = sustain pedal; click-outside close ────────────────────────────
  onMount(() => {
    function isInput(t: EventTarget | null) {
      if (!t || !(t instanceof HTMLElement)) return false;
      const tag = t.tagName;
      return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || t.isContentEditable;
    }

    const onKeyDown = (ev: KeyboardEvent) => {
      if (ev.code !== 'Space' || ev.repeat || spaceHeld) return;
      if (isInput(ev.target)) return;
      if (!enabled || !loaded) return;
      ev.preventDefault();
      if (pedalAlwaysOn) return; // travado — space ignorado
      spaceHeld = true;
      invoke('synth_set_sustain', { on: true }).catch(() => {});
      sustainActive = true;
    };

    const onKeyUp = (ev: KeyboardEvent) => {
      if (ev.code !== 'Space' || !spaceHeld) return;
      spaceHeld = false;
      if (pedalAlwaysOn) return; // travado — space ignorado
      invoke('synth_set_sustain', { on: false }).catch(() => {});
      sustainActive = false;
    };

    const onDocClick = (ev: MouseEvent) => {
      if (panelOpen && wrapEl && !wrapEl.contains(ev.target as Node)) {
        panelOpen = false;
      }
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup',   onKeyUp);
    document.addEventListener('mousedown', onDocClick);

    // Load bundled SF2 list
    invoke<[string, string][]>('synth_list_bundled').then(list => {
      bundledSf2s = list.map(([name, path]) => ({ name, path }));

      // Auto-load: last used > Florestan default > first bundled
      const target = currentSf2
        || bundledSf2s.find(e => e.name.toLowerCase().includes('florestan'))?.path
        || bundledSf2s[0]?.path;
      if (target) loadSf2(target, false);
    }).catch(() => {
      // Fallback: try last used path directly
      if (currentSf2) loadSf2(currentSf2, false);
    });

    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup',   onKeyUp);
      document.removeEventListener('mousedown', onDocClick);
      if (sustainActive) invoke('synth_set_sustain', { on: false }).catch(() => {});
    };
  });

  // ── SF2 loading ───────────────────────────────────────────────────────────
  async function loadSf2(path: string, userTriggered = true) {
    error = '';
    loading = true;
    try {
      await invoke('synth_load_sf2', { path });
      loaded      = true;
      enabled     = true;
      currentSf2  = path;
      localStorage.setItem('synthLastSf2', path);

      // Add to list if not already there
      const name = path.split(/[/\\]/).pop() ?? path;
      if (!sf2List.some(e => e.path === path)) {
        sf2List = [{ path, name }, ...sf2List].slice(0, 12);
        saveList(sf2List);
      }

      if (pedalAlwaysOn) invoke('synth_set_sustain', { on: true }).catch(() => {});
    } catch (e) {
      if (userTriggered) error = `${e}`;
    } finally {
      loading = false;
    }
  }

  async function browseSf2() {
    const path = await open({
      title: 'Select SoundFont (.sf2)',
      filters: [{ name: 'SoundFont', extensions: ['sf2'] }],
    });
    if (path) loadSf2(path as string);
  }

  function removeFromList(path: string) {
    sf2List = sf2List.filter(e => e.path !== path);
    saveList(sf2List);
  }

  function toggleEnabled() {
    if (!loaded) { browseSf2(); return; }
    enabled = !enabled;
  }

  function onVolumeInput(e: Event) {
    const v = parseFloat((e.target as HTMLInputElement).value);
    volume = v;
    localStorage.setItem('synthVolume', String(v));
    invoke('synth_set_volume', { volume: v }).catch(() => {});
  }
</script>

<div class="synth-wrap" bind:this={wrapEl}>
  <!-- Main toggle -->
  <button
    class="synth-btn"
    class:active={enabled && loaded}
    class:loading
    onclick={(e) => { toggleEnabled(); (e.currentTarget as HTMLButtonElement).blur(); }}
    onkeydown={(e) => { if (e.code === 'Space') e.preventDefault(); }}
    title={loaded ? (enabled ? 'Piano sound ON' : 'Piano sound OFF') : 'Load SF2 to enable piano sound'}
  >
    <svg width="13" height="13" viewBox="0 0 16 16" fill="currentColor">
      {#if enabled && loaded}
        <path d="M11.536 14.01A8.473 8.473 0 0 0 14.026 8a8.473 8.473 0 0 0-2.49-6.01l-.708.707A7.476 7.476 0 0 1 13.025 8c0 2.071-.84 3.946-2.197 5.303l.708.707z"/>
        <path d="M10.121 12.596A6.48 6.48 0 0 0 12.025 8a6.48 6.48 0 0 0-1.904-4.596l-.707.707A5.483 5.483 0 0 1 11.025 8a5.483 5.483 0 0 1-1.61 3.89l.706.706z"/>
        <path d="M6.717 3.55A.5.5 0 0 1 7 4v8a.5.5 0 0 1-.812.39L3.825 10.5H1.5A.5.5 0 0 1 1 10V6a.5.5 0 0 1 .5-.5h2.325l2.363-1.89a.5.5 0 0 1 .529-.06z"/>
      {:else}
        <path d="M6.717 3.55A.5.5 0 0 1 7 4v8a.5.5 0 0 1-.812.39L3.825 10.5H1.5A.5.5 0 0 1 1 10V6a.5.5 0 0 1 .5-.5h2.325l2.363-1.89a.5.5 0 0 1 .529-.06zm7.137 2.096a.5.5 0 0 1 0 .708L12.207 8l1.647 1.646a.5.5 0 0 1-.708.708L11.5 8.707l-1.646 1.647a.5.5 0 0 1-.708-.708L10.793 8 9.146 6.354a.5.5 0 1 1 .708-.708L11.5 7.293l1.646-1.647a.5.5 0 0 1 .708 0z"/>
      {/if}
    </svg>
    <span class="synth-label">
      {#if loading}Loading…{:else if !loaded}Sound{:else if enabled}Sound ON{:else}Sound{/if}
    </span>
    {#if sustainActive && enabled && loaded}
      <span class="pedal-dot">P</span>
    {/if}
    {#if enabled && loaded}
      <span class="pulse"></span>
    {/if}
  </button>

  <!-- Pedal lock button -->
  <button
    class="pedal-btn"
    class:on={sustainActive}
    onclick={(e) => { pedalAlwaysOn = !pedalAlwaysOn; (e.currentTarget as HTMLButtonElement).blur(); }}
    onkeydown={(e) => { if (e.code === 'Space') e.preventDefault(); }}
    title={pedalAlwaysOn ? 'Pedal travado (clique para soltar)' : 'Travar pedal de sustain'}
    disabled={!loaded}
  >
    <svg width="12" height="17" viewBox="0 0 12 17" fill="currentColor">
      <!-- LED -->
      <circle cx="6" cy="2.5" r="2" class="led"/>
      <!-- Neck -->
      <rect x="5" y="4.5" width="2" height="1.5" opacity="0.7"/>
      <!-- Upper body -->
      <path d="M2.5 6 L9.5 6 Q10 6 10 6.5 L10.5 11 Q10.5 11.5 10 11.5 L2 11.5 Q1.5 11.5 1.5 11 L2 6.5 Q2 6 2.5 6 Z"/>
      <!-- Base plate -->
      <rect x="0.5" y="12" width="11" height="4" rx="1.5"/>
      <!-- Grip lines on base -->
      <rect x="2" y="13.2" width="8" height="0.7" rx="0.35" opacity="0.35"/>
      <rect x="2" y="14.5" width="8" height="0.7" rx="0.35" opacity="0.35"/>
    </svg>
  </button>

  <!-- Settings gear -->
  <button
    class="cfg-btn"
    onclick={(e) => { panelOpen = !panelOpen; (e.currentTarget as HTMLButtonElement).blur(); }}
    onkeydown={(e) => { if (e.code === 'Space') e.preventDefault(); }}
    title="Sound settings"
  >
    <svg width="11" height="11" viewBox="0 0 16 16" fill="currentColor">
      <path d="M9.405 1.05c-.413-1.4-2.397-1.4-2.81 0l-.1.34a1.464 1.464 0 0 1-2.105.872l-.31-.17c-1.283-.698-2.686.705-1.987 1.987l.169.311c.446.82.023 1.841-.872 2.105l-.34.1c-1.4.413-1.4 2.397 0 2.81l.34.1a1.464 1.464 0 0 1 .872 2.105l-.17.31c-.698 1.283.705 2.686 1.987 1.987l.311-.169a1.464 1.464 0 0 1 2.105.872l.1.34c.413 1.4 2.397 1.4 2.81 0l.1-.34a1.464 1.464 0 0 1 2.105-.872l.31.17c1.283.698 2.686-.705 1.987-1.987l-.169-.311a1.464 1.464 0 0 1 .872-2.105l.34-.1c1.4-.413 1.4-2.397 0-2.81l-.34-.1a1.464 1.464 0 0 1-.872-2.105l.17-.31c.698-1.283-.705-2.686-1.987-1.987l-.311.169a1.464 1.464 0 0 1-2.105-.872l-.1-.34zM8 10.93a2.929 2.929 0 1 1 0-5.86 2.929 2.929 0 0 1 0 5.858z"/>
    </svg>
  </button>

  <!-- Dropdown panel -->
  {#if panelOpen}
    <div class="synth-panel">
      <div class="panel-header">Piano Sound</div>

      <!-- SF2 list -->
      <div class="sf2-section">
        <!-- Bundled SF2s -->
        {#if bundledSf2s.length > 0}
          <div class="list-label">Incluídos</div>
          <div class="sf2-list">
            {#each bundledSf2s as entry}
              <div class="sf2-row" class:current={entry.path === currentSf2}>
                <button class="sf2-name-btn" onclick={() => loadSf2(entry.path)} title={entry.name} disabled={loading}>
                  {#if entry.path === currentSf2}
                    <svg width="9" height="9" viewBox="0 0 16 16" fill="currentColor" class="check-icon">
                      <path d="M13.854 3.646a.5.5 0 0 1 0 .708l-7 7a.5.5 0 0 1-.708 0l-3.5-3.5a.5.5 0 1 1 .708-.708L6.5 10.293l6.646-6.647a.5.5 0 0 1 .708 0z"/>
                    </svg>
                  {:else}
                    <span class="spacer"></span>
                  {/if}
                  <span class="sf2-entry-name">{bundledDisplayName(entry.name)}</span>
                </button>
              </div>
            {/each}
          </div>
        {/if}

        <!-- Custom SF2s added by user -->
        {#if sf2List.length > 0}
          <div class="list-label">Personalizados</div>
          <div class="sf2-list">
            {#each sf2List as entry}
              <div class="sf2-row" class:current={entry.path === currentSf2}>
                <button class="sf2-name-btn" onclick={() => loadSf2(entry.path)} title={entry.path} disabled={loading}>
                  {#if entry.path === currentSf2}
                    <svg width="9" height="9" viewBox="0 0 16 16" fill="currentColor" class="check-icon">
                      <path d="M13.854 3.646a.5.5 0 0 1 0 .708l-7 7a.5.5 0 0 1-.708 0l-3.5-3.5a.5.5 0 1 1 .708-.708L6.5 10.293l6.646-6.647a.5.5 0 0 1 .708 0z"/>
                    </svg>
                  {:else}
                    <span class="spacer"></span>
                  {/if}
                  <span class="sf2-entry-name">{entry.name}</span>
                </button>
                <button class="sf2-remove" onclick={() => removeFromList(entry.path)} title="Remove">×</button>
              </div>
            {/each}
          </div>
        {/if}

        <button class="browse-btn" onclick={browseSf2} disabled={loading}>
          <svg width="10" height="10" viewBox="0 0 16 16" fill="currentColor">
            <path d="M8 2a.5.5 0 0 1 .5.5v5h5a.5.5 0 0 1 0 1h-5v5a.5.5 0 0 1-1 0v-5h-5a.5.5 0 0 1 0-1h5v-5A.5.5 0 0 1 8 2z"/>
          </svg>
          {loading ? 'Loading…' : 'Adicionar SF2…'}
        </button>
        {#if error}
          <div class="panel-error">{error}</div>
        {/if}
      </div>

      <div class="panel-divider"></div>

      <!-- Volume -->
      <div class="panel-row vol-row">
        <span class="panel-label">Volume</span>
        <input
          class="vol-slider"
          type="range" min="0" max="1" step="0.01"
          value={volume}
          oninput={onVolumeInput}
        />
        <span class="vol-pct">{Math.round(volume * 100)}%</span>
      </div>

      <div class="panel-divider"></div>

      <!-- Pedal info -->
      <div class="panel-row">
        <span class="panel-label">Pedal</span>
        <span class="pedal-key-hint"><kbd>Space</kbd> momentâneo · botão 🔒 trava</span>
      </div>
    </div>
  {/if}
</div>

<style>
  .synth-wrap {
    position: relative;
    display: flex;
    align-items: center;
    gap: 3px;
  }

  /* ── Main button ──────────────────────────────────────────── */
  .synth-btn {
    position: relative;
    display: flex;
    align-items: center;
    gap: 6px;
    padding: 4px 10px 4px 8px;
    border-radius: 20px;
    border: 1px solid rgba(255,255,255,0.1);
    background: rgba(255,255,255,0.05);
    backdrop-filter: blur(12px);
    -webkit-backdrop-filter: blur(12px);
    color: rgba(255,255,255,0.45);
    font-size: 11px;
    font-weight: 500;
    cursor: pointer;
    transition: all 0.18s;
    font-family: inherit;
    overflow: hidden;
  }
  .synth-btn:hover { background: rgba(255,255,255,0.09); color: rgba(255,255,255,0.8); border-color: rgba(255,255,255,0.18); }
  .synth-btn.active { background: rgba(255,160,50,0.15); border-color: rgba(255,160,50,0.45); color: #ffa032; box-shadow: 0 0 10px rgba(255,160,50,0.2); }
  .synth-btn.loading { opacity: 0.65; cursor: wait; }
  .synth-label { white-space: nowrap; }

  .pedal-dot { font-size: 8px; font-weight: 800; color: #7ee8a2; background: rgba(63,185,80,0.25); border-radius: 4px; padding: 1px 4px; }

  .pulse { position: absolute; inset: 0; border-radius: inherit; border: 1px solid rgba(255,160,50,0.5); animation: pulse-ring 2s ease-out infinite; pointer-events: none; }
  @keyframes pulse-ring { 0% { opacity: 0.7; transform: scale(1); } 100% { opacity: 0; transform: scale(1.06); } }

  /* Pedal lock button */
  .pedal-btn {
    display: flex;
    align-items: center;
    justify-content: center;
    width: 28px;
    height: 28px;
    border-radius: 7px;
    border: 1px solid rgba(255,255,255,0.08);
    background: rgba(255,255,255,0.04);
    color: rgba(255,255,255,0.25);
    cursor: pointer;
    transition: all 0.15s;
    padding: 0;
  }
  .pedal-btn:hover:not(:disabled) {
    background: rgba(255,255,255,0.09);
    color: rgba(255,255,255,0.6);
    border-color: rgba(255,255,255,0.15);
  }
  .pedal-btn:disabled {
    opacity: 0.25;
    cursor: default;
  }
  .pedal-btn.on {
    background: rgba(80,180,255,0.12);
    border-color: rgba(80,180,255,0.4);
    color: #50b4ff;
    box-shadow: 0 0 8px rgba(80,180,255,0.2);
  }
  /* LED circle glows when pedal is on */
  .pedal-btn.on .led {
    filter: drop-shadow(0 0 3px #50b4ff);
  }

  .cfg-btn {
    padding: 3px 6px; border-radius: 6px; border: 1px solid rgba(255,255,255,0.08);
    background: rgba(255,255,255,0.04); color: rgba(255,255,255,0.3); cursor: pointer;
    transition: all 0.15s; font-family: inherit; display: flex; align-items: center;
  }
  .cfg-btn:hover { background: rgba(255,255,255,0.09); color: rgba(255,255,255,0.7); }

  /* ── Panel ────────────────────────────────────────────────── */
  .synth-panel {
    position: absolute;
    top: calc(100% + 8px);
    left: 0;
    z-index: 100;
    min-width: 250px;
    background: rgba(10,14,22,0.97);
    backdrop-filter: blur(20px);
    -webkit-backdrop-filter: blur(20px);
    border: 1px solid rgba(255,255,255,0.1);
    border-radius: 12px;
    padding: 12px;
    box-shadow: 0 8px 32px rgba(0,0,0,0.7);
    display: flex;
    flex-direction: column;
    gap: 10px;
  }

  .panel-header { font-size: 11px; font-weight: 600; color: rgba(255,255,255,0.5); text-transform: uppercase; letter-spacing: 0.8px; padding-bottom: 6px; border-bottom: 1px solid rgba(255,255,255,0.07); }
  .panel-divider { height: 1px; background: rgba(255,255,255,0.06); }
  .panel-row { display: flex; align-items: center; gap: 8px; }
  .panel-label { font-size: 10px; color: rgba(255,255,255,0.35); min-width: 48px; flex-shrink: 0; }

  /* ── SF2 list ─────────────────────────────────────────────── */
  .sf2-section { display: flex; flex-direction: column; gap: 4px; }
  .list-label { font-size: 9px; font-weight: 600; text-transform: uppercase; letter-spacing: 0.7px; color: rgba(255,255,255,0.2); padding: 2px 2px 0; }

  .sf2-list { display: flex; flex-direction: column; gap: 1px; max-height: 160px; overflow-y: auto; }
  .sf2-list::-webkit-scrollbar { width: 4px; }
  .sf2-list::-webkit-scrollbar-thumb { background: rgba(255,255,255,0.08); border-radius: 2px; }

  .sf2-row { display: flex; align-items: center; border-radius: 6px; transition: background 0.1s; }
  .sf2-row:hover { background: rgba(255,255,255,0.05); }
  .sf2-row.current { background: rgba(255,160,50,0.08); }

  .sf2-name-btn {
    flex: 1; display: flex; align-items: center; gap: 5px;
    background: none; border: none; cursor: pointer; font-family: inherit;
    font-size: 11px; color: rgba(255,255,255,0.5); padding: 5px 6px;
    text-align: left; min-width: 0;
  }
  .sf2-name-btn:hover:not(:disabled) { color: rgba(255,255,255,0.85); }
  .sf2-row.current .sf2-name-btn { color: #ffa032; }
  .sf2-name-btn:disabled { opacity: 0.5; cursor: wait; }

  .check-icon { flex-shrink: 0; color: #ffa032; }
  .spacer { width: 9px; flex-shrink: 0; }
  .sf2-entry-name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }

  .sf2-remove {
    background: none; border: none; color: rgba(255,255,255,0.18); cursor: pointer;
    font-size: 14px; padding: 2px 6px; transition: color 0.12s; line-height: 1; flex-shrink: 0;
  }
  .sf2-remove:hover { color: #f85149; }

  .browse-btn {
    display: flex; align-items: center; gap: 6px;
    width: 100%; padding: 5px 8px; border-radius: 8px;
    border: 1px dashed rgba(255,255,255,0.1); background: rgba(255,255,255,0.03);
    color: rgba(255,255,255,0.4); font-size: 11px; font-weight: 500;
    font-family: inherit; cursor: pointer; transition: all 0.12s;
  }
  .browse-btn:hover:not(:disabled) { border-color: rgba(255,255,255,0.2); color: rgba(255,255,255,0.75); background: rgba(255,255,255,0.06); }
  .browse-btn:disabled { opacity: 0.4; cursor: wait; }

  /* ── Volume ───────────────────────────────────────────────── */
  .vol-row { gap: 6px; }
  .vol-slider { flex: 1; -webkit-appearance: none; appearance: none; height: 3px; border-radius: 2px; background: rgba(255,255,255,0.12); outline: none; cursor: pointer; }
  .vol-slider::-webkit-slider-thumb { -webkit-appearance: none; appearance: none; width: 12px; height: 12px; border-radius: 50%; background: #ffa032; cursor: pointer; box-shadow: 0 0 6px rgba(255,160,50,0.5); }
  .vol-pct { font-size: 10px; color: rgba(255,255,255,0.3); min-width: 28px; text-align: right; }

  /* ── Pedal ────────────────────────────────────────────────── */
  .pedal-controls { display: flex; flex-direction: column; gap: 6px; flex: 1; }
  .pedal-key-hint { font-size: 10px; color: rgba(255,255,255,0.3); display: flex; align-items: center; gap: 4px; }
  kbd { font-size: 9px; font-family: inherit; padding: 1px 5px; border-radius: 4px; border: 1px solid rgba(255,255,255,0.15); background: rgba(255,255,255,0.06); color: rgba(255,255,255,0.55); }

  .toggle-pill-btn { display: flex; align-items: center; gap: 7px; background: none; border: none; cursor: pointer; font-family: inherit; font-size: 10px; color: rgba(255,255,255,0.4); padding: 0; transition: color 0.15s; }
  .toggle-pill-btn:hover { color: rgba(255,255,255,0.75); }
  .toggle-pill-btn.on { color: #7ee8a2; }

  .pill-track { position: relative; width: 28px; height: 14px; border-radius: 7px; background: rgba(255,255,255,0.1); border: 1px solid rgba(255,255,255,0.12); transition: all 0.2s; flex-shrink: 0; }
  .pill-track.on { background: rgba(63,185,80,0.35); border-color: rgba(63,185,80,0.5); }
  .pill-thumb { position: absolute; top: 2px; left: 2px; width: 8px; height: 8px; border-radius: 50%; background: rgba(255,255,255,0.5); transition: transform 0.2s, background 0.2s; }
  .pill-track.on .pill-thumb { transform: translateX(14px); background: #3fb950; }

  .panel-error { font-size: 10px; color: #f85149; word-break: break-word; }
</style>
