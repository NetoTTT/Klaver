<script lang="ts">
  import { onMount } from 'svelte';
  import { KEY_BY_MIDI, WHITE_COUNT, BLACK_KEY_RATIO, noteColorRgb } from '$lib/piano.js';
  import { noteHistory, pruneHistory } from '$lib/notes.svelte.js';
  import { settings } from '$lib/settings.svelte.js';

  // How fast notes scroll upward (pixels per second)
  const PX_PER_SEC = 150;

  let canvas: HTMLCanvasElement;

  onMount(() => {
    const ctx = canvas.getContext('2d')!;
    let raf: number;
    let lastPrune = 0;

    function resize() {
      canvas.width = canvas.clientWidth * devicePixelRatio;
      canvas.height = canvas.clientHeight * devicePixelRatio;
      ctx.scale(devicePixelRatio, devicePixelRatio);
    }

    const ro = new ResizeObserver(resize);
    ro.observe(canvas);
    resize();

    function frame(ts: number) {
      const now = ts / 1000;

      if (now - lastPrune > 1) {
        pruneHistory(15);
        lastPrune = now;
      }

      const W = canvas.clientWidth;
      const H = canvas.clientHeight;
      const wkw = W / WHITE_COUNT;
      const bkw = wkw * BLACK_KEY_RATIO;

      // Background gradient (slightly lighter at bottom near piano)
      const bg = ctx.createLinearGradient(0, 0, 0, H);
      bg.addColorStop(0, '#070b10');
      bg.addColorStop(1, '#0d1320');
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, W, H);

      // Subtle octave grid lines (every C)
      ctx.strokeStyle = 'rgba(255,255,255,0.05)';
      ctx.lineWidth = 1;
      for (let note = 24; note <= 108; note += 12) {
        const key = KEY_BY_MIDI.get(note);
        if (!key) continue;
        const x = Math.round(key.xNorm * wkw) + 0.5;
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x, H);
        ctx.stroke();
      }

      // Note bars — two passes so black key notes always render on top of white,
      // mirroring the physical piano layout and preventing chromatic collisions.
      for (const whitePass of [true, false]) {
        for (const rec of noteHistory) {
          const key = KEY_BY_MIDI.get(rec.midiNote);
          if (!key || key.isWhite !== whitePass) continue;

          const isActive = rec.endTime == null;
          let bottom: number;
          let top: number;

          if (isActive) {
            const dur = now - rec.startTime;
            bottom = H;
            top = H - dur * PX_PER_SEC;
          } else {
            const dur = rec.endTime! - rec.startTime;
            const timeSinceRelease = now - rec.endTime!;
            bottom = H - timeSinceRelease * PX_PER_SEC;
            top = bottom - dur * PX_PER_SEC;
          }

          if (bottom < 0 || top > H) continue;

          const clampedTop = Math.max(top, 0);
          const clampedBottom = Math.min(bottom, H);
          const barH = clampedBottom - clampedTop;
          if (barH < 1) continue;

          const noteW = key.isWhite ? wkw - 2 : bkw - 1;
          const noteX = key.xNorm * wkw + 1;
          const baseColor = settings.colorMode === 'rainbow'
            ? noteColorRgb(rec.midiNote)
            : settings.monoColor;
          const bright = key.isWhite ? 1 : 0.65;
          const [r, g, b] = baseColor.map(c => Math.round(c * bright)) as [number, number, number];
          const alpha = isActive ? 1.0 : 0.65;
          const radius = Math.min(4, noteW / 2, barH / 2);

          ctx.save();
          if (isActive) {
            ctx.shadowColor = `rgb(${r},${g},${b})`;
            ctx.shadowBlur = 12;
          }
          ctx.fillStyle = `rgba(${r},${g},${b},${alpha})`;
          ctx.beginPath();
          ctx.roundRect(noteX, clampedTop, noteW, barH, radius);
          ctx.fill();
          ctx.restore();
        }
      }

      raf = requestAnimationFrame(frame);
    }

    raf = requestAnimationFrame(frame);

    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
    };
  });
</script>

<canvas bind:this={canvas} class="wf"></canvas>

<style>
  .wf {
    display: block;
    width: 100%;
    height: 100%;
  }
</style>
