<script lang="ts">
  import { onMount } from 'svelte';
  import { KEY_BY_MIDI, WHITE_COUNT, BLACK_KEY_RATIO } from '$lib/piano.js';
  import { timeline } from '$lib/timeline.svelte.js';
  import { settings } from '$lib/settings.svelte.js';
  import { practiceState } from '$lib/practice.svelte.js';
  import { transposedMidi } from '$lib/midi-file.js';

  let {
    hoverTrackIndex = $bindable(-1),
    onTrackClick,
  }: {
    hoverTrackIndex?: number;
    onTrackClick?: (trackIndex: number) => void;
  } = $props();

  // How many pixels per second of MIDI time
  const PX_PER_SEC = 200;
  // Lookahead visible window in seconds
  const LOOKAHEAD = 6;

  // Mutable ref so the rAF closure always reads the current value without proxy overhead
  const hoverRef = { val: -1 };
  $effect(() => { hoverRef.val = hoverTrackIndex; });

  let canvas: HTMLCanvasElement;

  onMount(() => {
    const ctx = canvas.getContext('2d')!;
    let raf: number;
    let lastTs: number | null = null;

    function resize() {
      canvas.width  = canvas.clientWidth  * devicePixelRatio;
      canvas.height = canvas.clientHeight * devicePixelRatio;
      ctx.scale(devicePixelRatio, devicePixelRatio);
    }
    const ro = new ResizeObserver(resize);
    ro.observe(canvas);
    resize();

    function drawNote(
      noteX: number, noteW: number,
      yTop: number, yBottom: number,
      r: number, g: number, b: number,
      isActive: boolean,
      H: number,
      outlined: boolean,
      ghost: boolean,
      pulse: number  // 0–1 pulse intensity (1 = full glow, 0 = base)
    ) {
      const ct = Math.max(yTop,    0);
      const cb = Math.min(yBottom, H);
      const barH = cb - ct;
      if (barH < 1) return;

      const radius = Math.min(4, noteW / 2, barH / 2);
      ctx.save();

      if (ghost) {
        ctx.fillStyle   = `rgba(${r},${g},${b},0.07)`;
        ctx.strokeStyle = `rgba(${r},${g},${b},0.22)`;
        ctx.lineWidth   = 1;
        ctx.beginPath();
        ctx.roundRect(noteX, ct, noteW, barH, radius);
        ctx.fill();
        ctx.stroke();
      } else {
        if (pulse > 0) {
          // Practice expected note at strike line — animate glow intensity
          ctx.shadowColor = `rgb(${r},${g},${b})`;
          ctx.shadowBlur  = 14 + 28 * pulse;
        } else if (isActive) {
          ctx.shadowColor = `rgb(${r},${g},${b})`;
          ctx.shadowBlur  = 14;
        }
        if (outlined) {
          ctx.shadowColor = `rgb(${r},${g},${b})`;
          ctx.shadowBlur  = Math.max(ctx.shadowBlur, 18);
          ctx.strokeStyle = `rgba(${r},${g},${b},0.9)`;
          ctx.lineWidth   = 1.5;
          ctx.beginPath();
          ctx.roundRect(noteX, ct, noteW, barH, radius);
          ctx.stroke();
          ctx.shadowBlur  = pulse > 0 ? 14 + 28 * pulse : 0;
        }
        const alpha = isActive ? (pulse > 0 ? 0.75 + 0.25 * pulse : 1) : 0.75;
        ctx.fillStyle = `rgba(${r},${g},${b},${alpha})`;
        ctx.beginPath();
        ctx.roundRect(noteX, ct, noteW, barH, radius);
        ctx.fill();
      }

      ctx.restore();
    }

    function frame(ts: number) {
      // Cap delta to avoid large jumps on slow frames or tab resume
      const delta = lastTs !== null ? Math.min((ts - lastTs) / 1000, 0.05) : 0;
      lastTs = ts;
      timeline.tick(delta);

      const W  = canvas.clientWidth;
      const H  = canvas.clientHeight;
      const wkw = W / WHITE_COUNT;
      const bkw = wkw * BLACK_KEY_RATIO;
      const ph  = timeline.playhead;

      // Background
      const bg = ctx.createLinearGradient(0, 0, 0, H);
      bg.addColorStop(0, '#070b10');
      bg.addColorStop(1, '#0d1320');
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, W, H);

      // Octave grid lines
      ctx.strokeStyle = 'rgba(255,255,255,0.05)';
      ctx.lineWidth = 1;
      for (let note = 24; note <= 108; note += 12) {
        const key = KEY_BY_MIDI.get(note);
        if (!key) continue;
        const x = Math.round(key.xNorm * wkw) + 0.5;
        ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, H); ctx.stroke();
      }

      // Strike line at bottom (where notes should be played)
      ctx.strokeStyle = 'rgba(255,255,255,0.12)';
      ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.moveTo(0, H - 2); ctx.lineTo(W, H - 2); ctx.stroke();

      if (!timeline.file) {
        raf = requestAnimationFrame(frame);
        return;
      }

      const file = timeline.file;

      const hovering    = hoverRef.val;
      // Pulse factor for practice expected notes: 0→1→0 at ~1.5 Hz
      const pulseFactor = practiceState.waiting
        ? 0.5 + 0.5 * Math.sin(Date.now() / 1000 * Math.PI * 2 * 1.5)
        : 1;

      // Two-pass rendering: white keys first, black keys on top
      for (const whitePass of [true, false]) {
        for (const track of file.tracks) {
          const [tr, tg, tb] = track.color;
          const isGhost        = !track.visible;
          const isHoveredTrack = hovering !== -1 && track.index === hovering;

          for (const note of track.notes) {
            const tMidi = transposedMidi(note, track);
            if (tMidi === null) continue;
            const key = KEY_BY_MIDI.get(tMidi);
            if (!key || key.isWhite !== whitePass) continue;

            // Skip notes outside visible window
            if (note.time + note.duration < ph) continue;
            if (note.time > ph + LOOKAHEAD)      continue;

            // Y positions — notes fall from top, strike at bottom
            const yBottom = H - (note.time - ph) * PX_PER_SEC;
            const yTop    = yBottom - note.duration * PX_PER_SEC;

            const isActive = note.time <= ph && ph < note.time + note.duration;

            const bright = key.isWhite ? 1 : 0.65;
            const r = Math.round(tr * bright);
            const g = Math.round(tg * bright);
            const b = Math.round(tb * bright);

            const noteW = key.isWhite ? wkw - 2 : bkw - 1;
            const noteX = key.xNorm * wkw + 1;

            const isPracticeTarget = practiceState.waiting
              && practiceState.expectedNotes.has(note.midi)
              && !practiceState.correctPressed.has(note.midi)
              && isActive;
            drawNote(noteX, noteW, yTop, yBottom, r, g, b, isActive, H, isHoveredTrack, isGhost,
              isPracticeTarget ? pulseFactor : 0);
          }
        }
      }

      raf = requestAnimationFrame(frame);
    }

    // ── Canvas click / hover hit-testing ─────────────────────────────────────
    function hitTestTrack(clientX: number, clientY: number): number {
      if (!timeline.file) return -1;
      const rect = canvas.getBoundingClientRect();
      const mx   = clientX - rect.left;
      const my   = clientY - rect.top;
      const W    = canvas.clientWidth;
      const H    = canvas.clientHeight;
      const wkw  = W / WHITE_COUNT;
      const bkw  = wkw * BLACK_KEY_RATIO;
      const ph   = timeline.playhead;

      let found = -1;
      for (const track of timeline.file.tracks) {
        // Include ghost (invisible) tracks — clicking them re-enables them
        for (const note of track.notes) {
          const tMidi = transposedMidi(note, track);
          if (tMidi === null) continue;
          const key = KEY_BY_MIDI.get(tMidi);
          if (!key) continue;
          if (note.time + note.duration < ph || note.time > ph + LOOKAHEAD) continue;

          const yBottom = H - (note.time - ph) * PX_PER_SEC;
          const yTop    = yBottom - note.duration * PX_PER_SEC;
          const noteW   = key.isWhite ? wkw - 2 : bkw - 1;
          const noteX   = key.xNorm * wkw + 1;

          if (mx >= noteX && mx <= noteX + noteW &&
              my >= Math.max(yTop, 0) && my <= Math.min(yBottom, H)) {
            found = track.index; // last match wins (black key drawn on top)
          }
        }
      }
      return found;
    }

    canvas.addEventListener('mousemove', (ev) => {
      const idx = hitTestTrack(ev.clientX, ev.clientY);
      hoverTrackIndex = idx;
      hoverRef.val    = idx;
      canvas.style.cursor = idx !== -1 ? 'pointer' : 'default';
    });

    canvas.addEventListener('mouseleave', () => {
      hoverTrackIndex = -1;
      hoverRef.val    = -1;
      canvas.style.cursor = 'default';
    });

    canvas.addEventListener('click', (ev) => {
      const idx = hitTestTrack(ev.clientX, ev.clientY);
      if (idx !== -1) onTrackClick?.(idx);
    });

    raf = requestAnimationFrame(frame);
    return () => { cancelAnimationFrame(raf); ro.disconnect(); };
  });
</script>

<canvas bind:this={canvas} class="wf"></canvas>

<style>
  .wf { display: block; width: 100%; height: 100%; }
</style>
