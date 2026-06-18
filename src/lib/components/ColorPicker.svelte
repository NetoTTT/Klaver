<script lang="ts">
  // Custom color picker — replaces the native browser input[type=color].
  // Internally uses HSV for the gradient interaction, emits RGB.

  let {
    color,
    onchange,
  }: {
    color: [number, number, number];
    onchange: (c: [number, number, number]) => void;
  } = $props();

  // ── HSV ↔ RGB ──────────────────────────────────────────────────
  function rgbToHsv(r: number, g: number, b: number): [number, number, number] {
    r /= 255; g /= 255; b /= 255;
    const max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min;
    let h = 0;
    if (d !== 0) {
      if (max === r) h = ((g - b) / d + (g < b ? 6 : 0)) / 6;
      else if (max === g) h = ((b - r) / d + 2) / 6;
      else h = ((r - g) / d + 4) / 6;
    }
    return [h * 360, max === 0 ? 0 : d / max, max];
  }

  function hsvToRgb(h: number, s: number, v: number): [number, number, number] {
    const c = v * s, x = c * (1 - Math.abs((h / 60) % 2 - 1)), m = v - c;
    let r = 0, g = 0, b = 0;
    if      (h < 60)  { r = c; g = x; }
    else if (h < 120) { r = x; g = c; }
    else if (h < 180) { g = c; b = x; }
    else if (h < 240) { g = x; b = c; }
    else if (h < 300) { r = x; b = c; }
    else              { r = c; b = x; }
    return [Math.round((r+m)*255), Math.round((g+m)*255), Math.round((b+m)*255)];
  }

  // ── State ──────────────────────────────────────────────────────
  // Initialise from prop without a reactive dependency (avoids state_referenced_locally warning)
  const [_ih, _is, _iv] = rgbToHsv(...color);
  let h = $state(_ih);
  let s = $state(_is);
  let v = $state(_iv);

  // Keep local HSV in sync if parent changes color externally
  $effect(() => {
    const [nh, ns, nv] = rgbToHsv(...color);
    if (Math.abs(nh - h) > 1 || Math.abs(ns - s) > 0.01 || Math.abs(nv - v) > 0.01) {
      h = nh; s = ns; v = nv;
    }
  });

  const hueRgb   = $derived(hsvToRgb(h, 1, 1));
  const hueColor = $derived(`rgb(${hueRgb.join(',')})`);
  const [cr, cg, cb] = $derived(hsvToRgb(h, s, v));
  const previewColor = $derived(`rgb(${cr},${cg},${cb})`);

  function emit() { onchange(hsvToRgb(h, s, v)); }

  // ── SB gradient (saturation × brightness) ─────────────────────
  let sbEl: HTMLDivElement;

  function updateSB(ev: PointerEvent) {
    const r = sbEl.getBoundingClientRect();
    s = Math.max(0, Math.min(1, (ev.clientX - r.left)  / r.width));
    v = Math.max(0, Math.min(1, 1 - (ev.clientY - r.top) / r.height));
    emit();
  }

  function onSBDown(ev: PointerEvent) {
    sbEl.setPointerCapture(ev.pointerId);
    updateSB(ev);
  }

  // ── Hue slider ─────────────────────────────────────────────────
  let hueEl: HTMLDivElement;

  function updateHue(ev: PointerEvent) {
    const r = hueEl.getBoundingClientRect();
    h = Math.max(0, Math.min(359.9, ((ev.clientX - r.left) / r.width) * 360));
    emit();
  }

  function onHueDown(ev: PointerEvent) {
    hueEl.setPointerCapture(ev.pointerId);
    updateHue(ev);
  }

  // ── RGB inputs ─────────────────────────────────────────────────
  function onRgbInput(channel: 0 | 1 | 2, raw: string) {
    const n = Math.max(0, Math.min(255, parseInt(raw) || 0));
    const rgb: [number, number, number] = [cr, cg, cb];
    rgb[channel] = n;
    [h, s, v] = rgbToHsv(...rgb);
    emit();
  }
</script>

<div class="picker">
  <!-- Saturation / Brightness field -->
  <div
    class="sb-field"
    bind:this={sbEl}
    style:background={hueColor}
    onpointerdown={onSBDown}
    onpointermove={(ev) => ev.buttons && updateSB(ev)}
    role="slider"
    aria-label="Saturation and brightness"
    aria-valuemin="0"
    aria-valuemax="100"
    aria-valuenow={Math.round(s * 100)}
    tabindex="0"
  >
    <div class="sb-white"></div>
    <div class="sb-black"></div>
    <div
      class="sb-cursor"
      style:left="{s * 100}%"
      style:top="{(1 - v) * 100}%"
      style:background={previewColor}
    ></div>
  </div>

  <!-- Hue slider -->
  <div class="sliders-row">
    <div
      class="hue-slider"
      bind:this={hueEl}
      onpointerdown={onHueDown}
      onpointermove={(ev) => ev.buttons && updateHue(ev)}
      role="slider"
      aria-label="Hue"
      aria-valuemin="0"
      aria-valuemax="360"
      aria-valuenow={Math.round(h)}
      tabindex="0"
    >
      <div class="hue-thumb" style:left="{(h / 360) * 100}%"></div>
    </div>
    <!-- Preview circle -->
    <div class="preview-circle" style:background={previewColor}></div>
  </div>

  <!-- RGB inputs -->
  <div class="rgb-row">
    {#each [cr, cg, cb] as val, i}
      <div class="rgb-field">
        <input
          class="rgb-input"
          type="number"
          min="0"
          max="255"
          value={val}
          oninput={(e) => onRgbInput(i as 0|1|2, e.currentTarget.value)}
        />
        <span class="rgb-label">{['R','G','B'][i]}</span>
      </div>
    {/each}
  </div>
</div>

<style>
  .picker {
    padding: 10px;
    display: flex;
    flex-direction: column;
    gap: 8px;
    user-select: none;
  }

  /* ── SB field ─────────────────────────────────────────── */
  .sb-field {
    position: relative;
    width: 100%;
    height: 130px;
    border-radius: 7px;
    overflow: hidden;
    cursor: crosshair;
  }

  .sb-white {
    position: absolute;
    inset: 0;
    background: linear-gradient(to right, #fff, transparent);
  }

  .sb-black {
    position: absolute;
    inset: 0;
    background: linear-gradient(to bottom, transparent, #000);
  }

  .sb-cursor {
    position: absolute;
    width: 13px;
    height: 13px;
    border-radius: 50%;
    border: 2px solid #fff;
    box-shadow: 0 0 4px rgba(0,0,0,0.8);
    transform: translate(-50%, -50%);
    pointer-events: none;
  }

  /* ── Sliders row ──────────────────────────────────────── */
  .sliders-row {
    display: flex;
    align-items: center;
    gap: 8px;
  }

  /* ── Hue slider ───────────────────────────────────────── */
  .hue-slider {
    position: relative;
    flex: 1;
    height: 12px;
    border-radius: 6px;
    background: linear-gradient(to right,
      #f00, #ff0, #0f0, #0ff, #00f, #f0f, #f00
    );
    cursor: pointer;
    box-shadow: 0 1px 4px rgba(0,0,0,0.5);
  }

  .hue-thumb {
    position: absolute;
    top: 50%;
    width: 14px;
    height: 14px;
    border-radius: 50%;
    background: #fff;
    border: 2px solid rgba(0,0,0,0.3);
    box-shadow: 0 1px 4px rgba(0,0,0,0.6);
    transform: translate(-50%, -50%);
    pointer-events: none;
  }

  .preview-circle {
    width: 28px;
    height: 28px;
    border-radius: 50%;
    border: 2px solid rgba(255,255,255,0.2);
    box-shadow:
      0 0 0 1px rgba(0,0,0,0.4),
      0 2px 8px rgba(0,0,0,0.5);
    flex-shrink: 0;
  }

  /* ── RGB inputs ───────────────────────────────────────── */
  .rgb-row {
    display: flex;
    gap: 6px;
  }

  .rgb-field {
    flex: 1;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 3px;
  }

  .rgb-input {
    width: 100%;
    background: rgba(255,255,255,0.07);
    border: 1px solid rgba(255,255,255,0.12);
    border-radius: 6px;
    color: rgba(255,255,255,0.85);
    font-size: 12px;
    font-weight: 500;
    text-align: center;
    padding: 4px 2px;
    outline: none;
    font-family: inherit;
    /* hide spinner arrows */
    -moz-appearance: textfield;
    appearance: textfield;
    transition: border-color 0.15s, background 0.15s;
  }
  .rgb-input::-webkit-inner-spin-button,
  .rgb-input::-webkit-outer-spin-button { display: none; }

  .rgb-input:focus {
    border-color: rgba(88,166,255,0.5);
    background: rgba(255,255,255,0.1);
  }

  .rgb-label {
    font-size: 9px;
    font-weight: 600;
    letter-spacing: 1px;
    color: rgba(255,255,255,0.3);
    text-transform: uppercase;
  }
</style>
