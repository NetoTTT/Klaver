use std::sync::{Arc, Mutex, OnceLock};
use cpal::traits::{DeviceTrait, HostTrait, StreamTrait};
use rustysynth::{SoundFont, Synthesizer, SynthesizerSettings};

struct Inner {
    synth:  Option<Synthesizer>,
    volume: f32,
}

static STATE:       OnceLock<Arc<Mutex<Inner>>> = OnceLock::new();
static SAMPLE_RATE: OnceLock<u32>               = OnceLock::new();
static AUDIO_INIT:  Mutex<bool>                 = Mutex::new(false);

fn state() -> Arc<Mutex<Inner>> {
    STATE.get_or_init(|| Arc::new(Mutex::new(Inner { synth: None, volume: 0.8 }))).clone()
}

pub fn load_sf2(path: &str) -> Result<(), String> {
    start_audio_once()?;
    let sr = *SAMPLE_RATE.get().ok_or("audio not initialized")? as i32;

    let mut file = std::fs::File::open(path).map_err(|e| e.to_string())?;
    let sf       = Arc::new(SoundFont::new(&mut file).map_err(|e| e.to_string())?);
    let settings = SynthesizerSettings::new(sr);
    let synth    = Synthesizer::new(&sf, &settings).map_err(|e| e.to_string())?;

    state().lock().map_err(|e| e.to_string())?.synth = Some(synth);
    Ok(())
}

pub fn note_on(channel: i32, key: i32, velocity: i32) {
    if let Some(s) = STATE.get() {
        if let Ok(mut g) = s.lock() {
            if let Some(syn) = g.synth.as_mut() {
                syn.note_on(channel, key, velocity);
            }
        }
    }
}

pub fn note_off(channel: i32, key: i32) {
    if let Some(s) = STATE.get() {
        if let Ok(mut g) = s.lock() {
            if let Some(syn) = g.synth.as_mut() {
                syn.note_off(channel, key);
            }
        }
    }
}

pub fn set_sustain(on: bool) {
    if let Some(s) = STATE.get() {
        if let Ok(mut g) = s.lock() {
            if let Some(syn) = g.synth.as_mut() {
                syn.process_midi_message(0, 0xB0, 64, if on { 127 } else { 0 });
            }
        }
    }
}

pub fn set_volume(volume: f32) {
    if let Some(s) = STATE.get() {
        if let Ok(mut g) = s.lock() {
            g.volume = volume.clamp(0.0, 1.0);
        }
    }
}

pub fn is_loaded() -> bool {
    STATE.get()
        .and_then(|s| s.try_lock().ok())
        .map(|g| g.synth.is_some())
        .unwrap_or(false)
}

// ── Audio thread init ────────────────────────────────────────────────────────

fn start_audio_once() -> Result<(), String> {
    let mut started = AUDIO_INIT.lock().map_err(|e| e.to_string())?;
    if *started { return Ok(()); }

    let (tx, rx) = std::sync::mpsc::channel::<Result<(), String>>();
    let state_arc = state();

    std::thread::Builder::new()
        .name("synth-audio".into())
        .spawn(move || {
            let result = init_audio(state_arc);
            let _ = tx.send(result);
            // Keep thread alive so the stream is not dropped
            loop { std::thread::sleep(std::time::Duration::from_secs(86400)); }
        })
        .map_err(|e| e.to_string())?;

    let result = rx.recv().map_err(|_| "audio thread failed to start".to_string())?;
    if result.is_ok() { *started = true; }
    result
}

fn init_audio(state_arc: Arc<Mutex<Inner>>) -> Result<(), String> {
    let host   = cpal::default_host();
    let device = host.default_output_device().ok_or("no audio output device")?;
    let config = device.default_output_config().map_err(|e| e.to_string())?;

    let _ = SAMPLE_RATE.set(config.sample_rate().0);
    let channels = config.channels() as usize;
    let cfg      = config.config();

    let stream = match config.sample_format() {
        cpal::SampleFormat::F32 => {
            let s = state_arc.clone();
            device.build_output_stream(
                &cfg,
                move |data: &mut [f32], _| render_f32(data, &s, channels),
                |e| eprintln!("[synth] {e}"),
                None,
            )
        }
        cpal::SampleFormat::I16 => {
            let s = state_arc.clone();
            device.build_output_stream(
                &cfg,
                move |data: &mut [i16], _| render_i16(data, &s, channels),
                |e| eprintln!("[synth] {e}"),
                None,
            )
        }
        cpal::SampleFormat::F64 => {
            let s = state_arc.clone();
            device.build_output_stream(
                &cfg,
                move |data: &mut [f64], _| render_f64(data, &s, channels),
                |e| eprintln!("[synth] {e}"),
                None,
            )
        }
        fmt => return Err(format!("unsupported audio format: {fmt:?}")),
    }
    .map_err(|e| e.to_string())?;

    stream.play().map_err(|e| e.to_string())?;

    // Stream must stay alive; thread keeps running so this local never drops
    std::mem::forget(stream);
    Ok(())
}

// ── Render helpers ───────────────────────────────────────────────────────────

fn render_samples(state: &Arc<Mutex<Inner>>, frames: usize) -> (Vec<f32>, Vec<f32>) {
    let mut left  = vec![0f32; frames];
    let mut right = vec![0f32; frames];
    // lock() — blocks at most the duration of a note_on call (microseconds)
    if let Ok(mut g) = state.lock() {
        if let Some(syn) = g.synth.as_mut() {
            syn.render(&mut left, &mut right);
            let v = g.volume;
            for s in left.iter_mut()  { *s *= v; }
            for s in right.iter_mut() { *s *= v; }
        }
    }
    (left, right)
}

fn render_f32(data: &mut [f32], state: &Arc<Mutex<Inner>>, channels: usize) {
    let frames = data.len() / channels;
    let (left, right) = render_samples(state, frames);
    for (i, frame) in data.chunks_mut(channels).enumerate() {
        frame[0] = left[i];
        if channels > 1 { frame[1] = right[i]; }
    }
}

fn render_i16(data: &mut [i16], state: &Arc<Mutex<Inner>>, channels: usize) {
    let frames = data.len() / channels;
    let (left, right) = render_samples(state, frames);
    for (i, frame) in data.chunks_mut(channels).enumerate() {
        frame[0] = (left[i]  * i16::MAX as f32) as i16;
        if channels > 1 { frame[1] = (right[i] * i16::MAX as f32) as i16; }
    }
}

fn render_f64(data: &mut [f64], state: &Arc<Mutex<Inner>>, channels: usize) {
    let frames = data.len() / channels;
    let (left, right) = render_samples(state, frames);
    for (i, frame) in data.chunks_mut(channels).enumerate() {
        frame[0] = left[i] as f64;
        if channels > 1 { frame[1] = right[i] as f64; }
    }
}
