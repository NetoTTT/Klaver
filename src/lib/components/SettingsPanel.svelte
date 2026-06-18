<script lang="ts">
  import { settings, rgbToHex } from '$lib/settings.svelte.js';
  import ColorPicker from './ColorPicker.svelte';

  let { onclose }: { onclose: () => void } = $props();

  const monoHex = $derived(rgbToHex(settings.monoColor));
  const [mr, mg, mb] = $derived(settings.monoColor);

  // Octave colors (same as piano.ts) used in the rainbow preview
  const OCTAVE_COLORS = [
    'rgb(255,100,100)',
    'rgb(255,165,60)',
    'rgb(240,210,50)',
    'rgb(80,200,90)',
    'rgb(54,162,235)',
    'rgb(80,220,255)',
    'rgb(170,90,255)',
    'rgb(200,200,200)',
  ];
</script>

<div class="backdrop" onclick={onclose} aria-hidden="true"></div>

<div class="panel" role="dialog" aria-label="Settings">
  <div class="panel-header">
    <span class="panel-title">Settings</span>
  </div>

  <section>
    <div class="section-label">Note colors</div>

    <!-- Rainbow card -->
    <button
      class="color-card"
      class:active={settings.colorMode === 'rainbow'}
      onclick={() => (settings.colorMode = 'rainbow')}
    >
      <div class="card-preview rainbow-preview">
        {#each OCTAVE_COLORS as color, i}
          <div
            class="preview-bar"
            style:background={color}
            style:height="{52 + (i % 3) * 12 + (i % 2) * 8}%"
            style:box-shadow="0 0 8px {color}"
          ></div>
        {/each}
      </div>
      <div class="card-footer">
        <span class="card-name">Rainbow</span>
        <span class="card-sub">Color per octave</span>
      </div>
    </button>

    <!-- Mono card -->
    <button
      class="color-card"
      class:active={settings.colorMode === 'mono'}
      style:--mc={monoHex}
      onclick={() => (settings.colorMode = 'mono')}
    >
      <div class="card-preview mono-preview">
        <!-- Simulated waterfall bars all in mono color -->
        {#each [70, 85, 55, 90, 65, 80, 60, 75] as h, i}
          <div
            class="preview-bar"
            style:background="rgba({mr},{mg},{mb},0.9)"
            style:height="{h}%"
            style:box-shadow="0 0 8px rgba({mr},{mg},{mb},0.7)"
          ></div>
        {/each}
        <!-- Glow overlay matching mono color -->
        <div
          class="mono-glow"
          style:background="radial-gradient(ellipse 80% 60% at 50% 100%, rgba({mr},{mg},{mb},0.25), transparent)"
        ></div>
      </div>
      <div class="card-footer">
        <span class="card-name">Mono</span>
        <div class="swatch-chip" style:background={monoHex}></div>
      </div>

      {#if settings.colorMode === 'mono'}
        <div class="picker-expand">
          <ColorPicker
            color={settings.monoColor}
            onchange={(c) => (settings.monoColor = c)}
          />
        </div>
      {/if}
    </button>
  </section>

  <section style="margin-top: 8px;">
    <div class="section-label">Piano</div>
    <button
      class="toggle-row"
      onclick={() => (settings.showKeyLabels = !settings.showKeyLabels)}
    >
      <span class="toggle-label">Keyboard mapping</span>
      <span class="toggle-sub">Show key labels on piano keys</span>
      <div class="toggle-pill" class:on={settings.showKeyLabels}>
        <div class="toggle-thumb"></div>
      </div>
    </button>
  </section>
</div>

<style>
  .backdrop {
    position: fixed;
    inset: 0;
    z-index: 19;
  }

  .panel {
    position: fixed;
    top: 52px;
    right: 12px;
    z-index: 20;
    width: 240px;
    background: rgba(8, 12, 20, 0.82);
    backdrop-filter: blur(36px) saturate(1.6);
    -webkit-backdrop-filter: blur(36px) saturate(1.6);
    border: 1px solid rgba(255, 255, 255, 0.1);
    border-radius: 14px;
    box-shadow:
      0 12px 48px rgba(0, 0, 0, 0.8),
      inset 0 1px 0 rgba(255, 255, 255, 0.09);
    padding: 4px 0 10px;
    color: #c9d1d9;
    font-family: 'Inter', system-ui, sans-serif;
    animation: pop-in 0.16s cubic-bezier(0.34, 1.56, 0.64, 1);
  }

  @keyframes pop-in {
    from { opacity: 0; transform: scale(0.9) translateY(-8px); }
    to   { opacity: 1; transform: scale(1)   translateY(0); }
  }

  .panel-header {
    padding: 9px 14px 7px;
    border-bottom: 1px solid rgba(255, 255, 255, 0.07);
    margin-bottom: 8px;
  }

  .panel-title {
    font-size: 10px;
    font-weight: 700;
    letter-spacing: 2px;
    text-transform: uppercase;
    color: rgba(255, 255, 255, 0.35);
  }

  section {
    padding: 0 10px;
    display: flex;
    flex-direction: column;
    gap: 7px;
  }

  .section-label {
    font-size: 10px;
    color: rgba(255, 255, 255, 0.3);
    letter-spacing: 0.8px;
    text-transform: uppercase;
    padding: 0 2px 2px;
  }

  /* ── Color cards ────────────────────────────────────────── */
  .color-card {
    width: 100%;
    border-radius: 10px;
    border: 1px solid rgba(255, 255, 255, 0.07);
    background: rgba(255, 255, 255, 0.03);
    cursor: pointer;
    text-align: left;
    padding: 0;
    overflow: hidden;
    transition: border-color 0.18s, box-shadow 0.18s, background 0.18s;
  }

  .color-card:hover {
    background: rgba(255, 255, 255, 0.06);
    border-color: rgba(255, 255, 255, 0.14);
  }

  .color-card.active {
    border-color: rgba(255, 255, 255, 0.22);
    background: rgba(255, 255, 255, 0.05);
    box-shadow:
      0 0 0 1px rgba(255, 255, 255, 0.06),
      0 4px 20px rgba(0, 0, 0, 0.4);
  }

  /* ── Preview area ───────────────────────────────────────── */
  .card-preview {
    position: relative;
    height: 60px;
    display: flex;
    align-items: flex-end;
    gap: 3px;
    padding: 0 10px 0;
    overflow: hidden;
    border-radius: 9px 9px 0 0;
  }

  .rainbow-preview {
    background: linear-gradient(180deg, #070b10 0%, #0d1320 100%);
  }

  .mono-preview {
    background: linear-gradient(180deg, #070b10 0%, #0d1320 100%);
  }

  .preview-bar {
    flex: 1;
    border-radius: 3px 3px 0 0;
    transition: height 0.3s ease, background 0.2s;
  }

  .mono-glow {
    position: absolute;
    inset: 0;
    pointer-events: none;
  }

  /* ── Card footer ────────────────────────────────────────── */
  .card-footer {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 7px 10px 8px;
    border-top: 1px solid rgba(255, 255, 255, 0.06);
    background: rgba(0, 0, 0, 0.2);
  }

  .card-name {
    font-size: 12px;
    font-weight: 600;
    color: rgba(255, 255, 255, 0.75);
    letter-spacing: 0.3px;
  }

  .card-sub {
    font-size: 10px;
    color: rgba(255, 255, 255, 0.3);
  }

  /* ── Mono swatch chip & picker expand ───────────────────── */
  .swatch-chip {
    width: 22px;
    height: 14px;
    border-radius: 4px;
    border: 1px solid rgba(255,255,255,0.2);
    transition: background 0.1s;
    flex-shrink: 0;
  }

  .picker-expand {
    border-top: 1px solid rgba(255,255,255,0.07);
    animation: fade-down 0.14s ease;
  }

  @keyframes fade-down {
    from { opacity: 0; transform: translateY(-6px); }
    to   { opacity: 1; transform: translateY(0); }
  }

  /* ── Toggle row ─────────────────────────────────────────── */
  .toggle-row {
    display: flex;
    align-items: center;
    gap: 8px;
    width: 100%;
    padding: 8px 10px;
    border-radius: 10px;
    border: 1px solid rgba(255,255,255,0.07);
    background: rgba(255,255,255,0.03);
    cursor: pointer;
    text-align: left;
    transition: background 0.15s, border-color 0.15s;
  }
  .toggle-row:hover { background: rgba(255,255,255,0.06); border-color: rgba(255,255,255,0.13); }

  .toggle-label {
    font-size: 12px;
    font-weight: 600;
    color: rgba(255,255,255,0.75);
    flex: 1;
    display: block;
  }
  .toggle-sub {
    display: none; /* keep row compact */
  }

  .toggle-pill {
    width: 30px;
    height: 17px;
    border-radius: 9px;
    background: rgba(255,255,255,0.12);
    position: relative;
    flex-shrink: 0;
    transition: background 0.2s;
  }
  .toggle-pill.on { background: rgba(63,185,80,0.7); }

  .toggle-thumb {
    position: absolute;
    top: 2px; left: 2px;
    width: 13px; height: 13px;
    border-radius: 50%;
    background: #fff;
    transition: transform 0.2s;
  }
  .toggle-pill.on .toggle-thumb { transform: translateX(13px); }
</style>
