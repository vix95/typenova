//! Speech to text with Whisper small (8 bits) in the ONNX Runtime the program already has. Sound goes in as 16 kHz mono; it becomes a picture of its
//! frequencies (a log-mel spectrogram of 30 seconds), the encoder reads that once, and the decoder writes the words one token at a time.

use crate::semantic::runtime;
use ort::{session::{builder::GraphOptimizationLevel, Session, SessionInputValue}, value::{DynValue, Tensor}};
use rustfft::{num_complex::Complex, FftPlanner};
use std::{borrow::Cow, path::Path};
use tokenizers::Tokenizer;

pub const RATE: usize = 16_000;
/// The model hears at most this much at once.
pub const MAX_SAMPLES: usize = 30 * RATE;
const FFT: usize = 400;
const HOP: usize = 160;
const MELS: usize = 80;
const FRAMES: usize = 3000;
const LAYERS: usize = 12;
const HEADS: usize = 12;
const HEAD_SIZE: usize = 64;

const START: i64 = 50258;
const END: i64 = 50257;
const TRANSCRIBE: i64 = 50359;
const NO_SPEECH: usize = 50362;
const NO_TIMESTAMPS: i64 = 50363;
/// Everything from here on is a mark, not a word.
const FIRST_MARK: usize = 50257;
/// Signs the model is never to write (brackets, notes and the like), from its `generation_config.json`.
const NEVER: [usize; 82] = [
  1, 2, 7, 8, 9, 10, 14, 25, 26, 27, 28, 29, 31, 58, 59, 60, 61, 62, 63, 90, 91, 92, 93, 359, 503, 522, 542, 873, 893, 902, 918, 922, 931, 1350, 1853, 1982, 2460, 2627, 3246, 3253, 3268, 3536,
  3846, 3961, 4183, 4667, 6585, 6647, 7273, 9061, 9383, 10428, 10929, 11938, 12033, 12331, 12562, 13793, 14157, 14635, 15265, 15618, 16553, 16604, 18362, 18956, 20075, 21675, 22520, 26130,
  26161, 26435, 28279, 29464, 31650, 32302, 32470, 36865, 42863, 47425, 49870, 50254,
];
/// A silence the model takes for speech ends in invented words: above this chance of no speech nothing is written.
const SILENT: f32 = 0.6;

#[derive(Clone, Copy, PartialEq, Debug)]
pub enum Language { Auto, Polish, English }

impl Language {
  pub fn from_code(code: &str) -> Language { match code { "pl" => Language::Polish, "en" => Language::English, _ => Language::Auto } }
}

const POLISH: usize = 50269;
const ENGLISH: usize = 50259;

fn text_of(error: impl std::fmt::Display) -> String { error.to_string() }

pub struct Whisper { encoder: Session, decoder: Session, tokenizer: Tokenizer, filters: Vec<f32> }

/// The triangular filters that gather 201 frequencies into 80 bands spaced as the ear hears them (Slaney's scale).
fn mel_filters() -> Vec<f32> {
  let to_mel = |hz: f64| if hz < 1000.0 { hz * 3.0 / 200.0 } else { 15.0 + (hz / 1000.0).ln() * 27.0 / 6.4f64.ln() };
  let to_hz = |mel: f64| if mel < 15.0 { mel * 200.0 / 3.0 } else { 1000.0 * ((mel - 15.0) * 6.4f64.ln() / 27.0).exp() };
  let (top, bins) = (to_mel(RATE as f64 / 2.0), FFT / 2 + 1);
  let edges: Vec<f64> = (0..MELS + 2).map(|index| to_hz(top * index as f64 / (MELS + 1) as f64)).collect();
  let mut filters = vec![0f32; MELS * bins];
  for mel in 0..MELS {
    let (low, middle, high) = (edges[mel], edges[mel + 1], edges[mel + 2]);
    for bin in 0..bins {
      let hz = bin as f64 * RATE as f64 / FFT as f64;
      let height = ((hz - low) / (middle - low)).min((high - hz) / (high - middle)).max(0.0);
      filters[mel * bins + bin] = (height * 2.0 / (high - low)) as f32;
    }
  }
  filters
}

/// The picture the encoder reads: 80 bands by 3000 steps of 10 ms, the rest of the 30 seconds silent.
fn spectrogram(samples: &[f32], filters: &[f32]) -> Vec<f32> {
  let (bins, pad) = (FFT / 2 + 1, FFT / 2);
  let mut sound = vec![0f32; MAX_SAMPLES];
  let count = samples.len().min(MAX_SAMPLES);
  sound[..count].copy_from_slice(&samples[..count]);
  // The first and the last step look past the edge of the sound: it is mirrored there.
  let at = |index: isize| -> f32 {
    let last = MAX_SAMPLES as isize - 1;
    sound[if index < 0 { -index } else if index > last { 2 * last - index } else { index } as usize]
  };
  let window: Vec<f32> = (0..FFT).map(|index| (0.5 - 0.5 * (2.0 * std::f64::consts::PI * index as f64 / FFT as f64).cos()) as f32).collect();
  let fft = FftPlanner::<f32>::new().plan_fft_forward(FFT);
  let mut frame = vec![Complex::default(); FFT];
  let mut out = vec![0f32; MELS * FRAMES];
  for step in 0..FRAMES {
    let start = (step * HOP) as isize - pad as isize;
    for (index, value) in frame.iter_mut().enumerate() { *value = Complex::new(at(start + index as isize) * window[index], 0.0); }
    fft.process(&mut frame);
    for mel in 0..MELS {
      let row = &filters[mel * bins..(mel + 1) * bins];
      let sum: f32 = row.iter().zip(&frame).map(|(weight, value)| weight * value.norm_sqr()).sum();
      out[mel * FRAMES + step] = sum.max(1e-10).log10();
    }
  }
  let floor = out.iter().copied().fold(f32::MIN, f32::max) - 8.0;
  for value in &mut out { *value = (value.max(floor) + 4.0) / 4.0; }
  out
}

fn best(scores: &[f32], allowed: impl Fn(usize) -> bool) -> usize {
  scores.iter().enumerate().filter(|(index, _)| allowed(*index)).max_by(|a, b| a.1.total_cmp(b.1)).map_or(END as usize, |(index, _)| index)
}

/// The chance of one answer among all of them.
fn chance(scores: &[f32], index: usize) -> f32 {
  let top = scores.iter().copied().fold(f32::MIN, f32::max);
  (scores[index] - top).exp() / scores.iter().map(|score| (score - top).exp()).sum::<f32>()
}

/// Whether the end of the text goes round in a circle, which the model does on noise: the same few tokens four times in a row.
fn circles(tokens: &[u32]) -> Option<usize> {
  (1..=12).find(|&size| tokens.len() >= size * 4 && (1..4).all(|back| tokens[tokens.len() - size..] == tokens[tokens.len() - size * (back + 1)..tokens.len() - size * back]))
}

struct Memory { past: Vec<(String, DynValue)> }

impl Whisper {
  pub fn load(folder: &Path) -> Result<Whisper, String> {
    let threads = std::thread::available_parallelism().map(|count| (count.get() / 2).clamp(1, 6)).unwrap_or(2);
    let open = |name: &str| -> Result<Session, String> {
      Session::builder(runtime()?).map_err(text_of)?
        .with_optimization_level(GraphOptimizationLevel::Level2).map_err(text_of)?
        .with_intra_threads(threads).map_err(text_of)?
        .with_intra_op_spinning(false).map_err(text_of)?
        // As for the search: without it the sums of an 8-bit model overflow on processors without VNNI.
        .with_precise_qmm().map_err(text_of)?
        .commit_from_file(folder.join(name)).map_err(text_of)
    };
    Ok(Whisper { encoder: open("encoder_model_int8.onnx")?, decoder: open("decoder_model_merged_int8.onnx")?, tokenizer: Tokenizer::from_file(folder.join("tokenizer.json")).map_err(text_of)?, filters: mel_filters() })
  }

  /// One step of the decoder: the scores of the next token after each of `tokens`. The first step fills the memory, the next ones add to it.
  fn step(decoder: &mut Session, sound: &DynValue, tokens: &[i64], memory: &mut Memory) -> Result<Vec<f32>, String> {
    let first = memory.past.is_empty();
    if first {
      for layer in 0..LAYERS { for side in ["decoder", "encoder"] { for part in ["key", "value"] {
        // The graph asks for a past also when it does not read it.
        let empty = Tensor::from_array(([1usize, HEADS, 1, HEAD_SIZE], vec![0f32; HEADS * HEAD_SIZE])).map_err(text_of)?;
        memory.past.push((format!("{layer}.{side}.{part}"), empty.into_dyn()));
      } } }
    }
    let ids = Tensor::from_array(([1usize, tokens.len()], tokens.to_vec())).map_err(text_of)?;
    let cached = Tensor::from_array(([1usize], vec![!first])).map_err(text_of)?;
    let mut inputs: Vec<(Cow<str>, SessionInputValue)> = vec![("input_ids".into(), ids.into()), ("encoder_hidden_states".into(), sound.into()), ("use_cache_branch".into(), cached.into())];
    for (name, value) in &memory.past { inputs.push((format!("past_key_values.{name}").into(), value.into())); }
    let mut outputs = decoder.run(inputs).map_err(text_of)?;
    let scores = { let (_, scores) = outputs["logits"].try_extract_tensor::<f32>().map_err(text_of)?; scores.to_vec() };
    let mut next = Vec::with_capacity(memory.past.len());
    for (name, old) in memory.past.drain(..) {
      // What the sound left in the memory is made once; later steps only return an empty place for it.
      let value = if !first && name.contains("encoder") { old } else { outputs.remove(format!("present.{name}")).ok_or("the model gave no memory")? };
      next.push((name, value));
    }
    memory.past = next;
    Ok(scores)
  }

  /// The words of a piece of sound (30 seconds at most), or an empty text when nobody speaks in it.
  pub fn transcribe(&mut self, samples: &[f32], language: Language) -> Result<String, String> {
    let picture = Tensor::from_array(([1usize, MELS, FRAMES], spectrogram(samples, &self.filters))).map_err(text_of)?;
    let mut heard = self.encoder.run(ort::inputs!["input_features" => picture]).map_err(text_of)?;
    let sound = heard.remove("last_hidden_state").ok_or("the model gave no answer")?;
    drop(heard);
    let mut memory = Memory { past: Vec::new() };
    let scores = Self::step(&mut self.decoder, &sound, &[START], &mut memory)?;
    if chance(&scores, NO_SPEECH) > SILENT { return Ok(String::new()); }
    let spoken = match language {
      Language::Polish => POLISH,
      Language::English => ENGLISH,
      Language::Auto => best(&scores, |index| index == POLISH || index == ENGLISH),
    };
    let vocabulary = scores.len();
    let mut scores = Self::step(&mut self.decoder, &sound, &[spoken as i64, TRANSCRIBE, NO_TIMESTAMPS], &mut memory)?;
    let mut words: Vec<u32> = Vec::new();
    // Nobody says more than some ten tokens a second; more is the model talking to itself.
    let most = (samples.len() * 12 / RATE + 16).min(440);
    while words.len() < most {
      let last = &scores[scores.len() - vocabulary..];
      let start = words.is_empty();
      let next = best(last, |index| (index < FIRST_MARK || index as i64 == END) && !NEVER.contains(&index) && !(start && (index == 220 || index as i64 == END)));
      if next as i64 == END { break; }
      words.push(next as u32);
      if let Some(size) = circles(&words) { words.truncate(words.len() - size * 3); break; }
      scores = Self::step(&mut self.decoder, &sound, &[next as i64], &mut memory)?;
    }
    Ok(self.tokenizer.decode(&words, true).map_err(text_of)?.trim().to_string())
  }
}

#[cfg(test)]
mod tests {
  use super::*;

  #[test]
  fn filters_cover_every_band_and_a_tone_lands_in_its_own() {
    let filters = mel_filters();
    for mel in 0..MELS { assert!(filters[mel * 201..(mel + 1) * 201].iter().any(|weight| *weight > 0.0), "band {mel} is empty"); }
    let tone: Vec<f32> = (0..RATE).map(|index| (2.0 * std::f32::consts::PI * 1000.0 * index as f32 / RATE as f32).sin()).collect();
    let picture = spectrogram(&tone, &filters);
    let loudest = (0..MELS).max_by(|a, b| picture[a * FRAMES + 50].total_cmp(&picture[b * FRAMES + 50])).unwrap();
    // 1000 Hz is 15 on a scale that ends at 45.25: band 27 of 80.
    assert!((25..=28).contains(&loudest), "{loudest}");
    assert_eq!(picture.len(), MELS * FRAMES);
  }

  #[test]
  fn a_text_in_a_circle_is_noticed() {
    assert_eq!(circles(&[1, 2, 3, 2, 3, 2, 3, 2, 3]), Some(2));
    assert_eq!(circles(&[5, 5, 5, 5]), Some(1));
    assert_eq!(circles(&[1, 2, 3, 1, 2, 3, 1, 2]), None);
  }

  /// With the real model, on request: TYPENOVA_WHISPER names a folder with the model and the spoken samples `pl.wav` and `en.wav`.
  #[test]
  fn speech_becomes_text() {
    let Some(folder) = std::env::var_os("TYPENOVA_WHISPER") else { return };
    let folder = Path::new(&folder);
    let mut whisper = Whisper::load(folder).unwrap();
    for name in ["pl.wav", "en.wav"] {
      let samples = crate::dictation::mic::read_wav(&folder.join(name)).unwrap();
      let begun = std::time::Instant::now();
      let text = whisper.transcribe(&samples, Language::Auto).unwrap();
      println!("{name} {:?}: {text}", begun.elapsed());
      let wanted: &[&str] = if name == "pl.wav" { &["spotkaniu", "raport", "piątku"] } else { &["meeting", "friday", "report"] };
      for word in wanted { assert!(text.to_lowercase().contains(word), "{word} in {text}"); }
    }
    assert_eq!(whisper.transcribe(&vec![0.0; RATE * 3], Language::Polish).unwrap(), "");
  }
}
