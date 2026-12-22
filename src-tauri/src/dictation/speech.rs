//! Cuts what the microphone hears into pieces with speech in them: a piece ends where the person pauses, so that its words can be written while they go on.
//! Nothing is kept of the silence between. Pure: it knows no devices.

use super::whisper::RATE;

/// 30 ms: the step in which loudness is judged.
const FRAME: usize = RATE * 30 / 1000;
/// A little of what came before the first loud step, so that a soft beginning is not lost.
const BEFORE: usize = 12;
/// A pause this long ends a piece (0.75 s).
const PAUSE: usize = 25;
/// Shorter noises (a click, a knock) are not speech.
const LEAST_LOUD: usize = 6;
/// The model hears 30 seconds at most; a longer piece is cut at its quietest place in the last seconds.
const MOST: usize = 28 * RATE / FRAME;
const LOOK_BACK: usize = 6 * RATE / FRAME;
/// Quieter than this is never speech.
const QUIET: f32 = 0.004;
/// The loudest room that is believed when somebody speaks from the first moment.
const LOUD_ROOM: f32 = 0.015;
const FIRST: usize = 10;

pub struct Cutter { rest: Vec<f32>, piece: Vec<f32>, loudness: Vec<f32>, noise: f32, heard: usize, loud: usize, silent: usize, speaking: bool }

fn loudness_of(frame: &[f32]) -> f32 { (frame.iter().map(|value| value * value).sum::<f32>() / frame.len() as f32).sqrt() }

impl Default for Cutter {
  fn default() -> Self { Cutter { rest: Vec::new(), piece: Vec::new(), loudness: Vec::new(), noise: LOUD_ROOM, heard: 0, loud: 0, silent: 0, speaking: false } }
}

impl Cutter {
  pub fn speaking(&self) -> bool { self.speaking }

  /// Takes the next samples and gives the pieces that are complete.
  pub fn hear(&mut self, samples: &[f32]) -> Vec<Vec<f32>> {
    self.rest.extend_from_slice(samples);
    let whole = self.rest.len() / FRAME * FRAME;
    let frames: Vec<f32> = self.rest.drain(..whole).collect();
    frames.chunks_exact(FRAME).filter_map(|frame| self.frame(frame)).collect()
  }

  /// The piece that was going on when the dictation ended.
  pub fn finish(&mut self) -> Option<Vec<f32>> {
    if self.speaking { let rest = std::mem::take(&mut self.rest); self.piece.extend(rest); }
    self.take()
  }

  fn frame(&mut self, frame: &[f32]) -> Option<Vec<f32>> {
    let level = loudness_of(frame);
    // The room is measured in the first moments, and followed later: at once when it gets quieter, slowly when it gets louder, and hardly at all during speech
    // (but still a little, or a fan that starts would be heard as speech for ever).
    if self.heard < FIRST { self.heard += 1; self.noise = self.noise.min(level); }
    else if level < self.noise { self.noise = level; }
    else { self.noise += (level - self.noise) * if self.speaking { 0.0002 } else { 0.02 }; }
    let loud = level > (self.noise * 3.0).max(QUIET);
    self.piece.extend_from_slice(frame);
    self.loudness.push(level);
    if loud { self.loud += 1; self.silent = 0; self.speaking = true; } else { self.silent += 1; }
    if !self.speaking {
      let over = self.loudness.len().saturating_sub(BEFORE);
      self.piece.drain(..over * FRAME);
      self.loudness.drain(..over);
      return None;
    }
    if self.silent >= PAUSE { return self.take(); }
    if self.loudness.len() >= MOST { return self.cut(); }
    None
  }

  fn take(&mut self) -> Option<Vec<f32>> {
    let piece = std::mem::take(&mut self.piece);
    let enough = self.speaking && self.loud >= LEAST_LOUD;
    self.loudness.clear();
    self.loud = 0; self.silent = 0; self.speaking = false;
    enough.then_some(piece)
  }

  fn cut(&mut self) -> Option<Vec<f32>> {
    let from = self.loudness.len() - LOOK_BACK;
    let at = from + self.loudness[from..].iter().enumerate().min_by(|a, b| a.1.total_cmp(b.1)).map_or(LOOK_BACK - 1, |(index, _)| index) + 1;
    let later = self.piece.split_off(at * FRAME);
    let piece = std::mem::replace(&mut self.piece, later);
    self.loudness.drain(..at);
    self.loud = self.loudness.len();
    Some(piece)
  }
}

/// Brings sound of any rate to 16 kHz, piece by piece, without the hiss that leaving samples out would make.
pub struct Resampler { step: f64, cutoff: f64, reach: isize, at: f64, kept: Vec<f32> }

impl Resampler {
  pub fn new(rate: u32) -> Resampler {
    let step = f64::from(rate) / RATE as f64;
    let cutoff = (1.0 / step).min(1.0) * 0.95;
    let reach = (16.0 / cutoff).ceil() as isize;
    Resampler { step, cutoff, reach, at: reach as f64, kept: vec![0.0; reach as usize] }
  }

  pub fn push(&mut self, samples: &[f32]) -> Vec<f32> {
    self.kept.extend_from_slice(samples);
    let mut out = Vec::with_capacity((samples.len() as f64 / self.step) as usize + 1);
    while (self.at as isize + self.reach) < self.kept.len() as isize {
      let middle = self.at as isize;
      let mut sum = 0.0;
      for index in middle - self.reach + 1..=middle + self.reach {
        let far = index as f64 - self.at;
        let x = far * self.cutoff * std::f64::consts::PI;
        let wave = if x.abs() < 1e-9 { 1.0 } else { x.sin() / x };
        let window = 0.5 + 0.5 * (std::f64::consts::PI * far / (self.reach as f64 + 1.0)).cos();
        sum += f64::from(self.kept[index as usize]) * wave * window * self.cutoff;
      }
      out.push(sum as f32);
      self.at += self.step;
    }
    let done = (self.at as isize - self.reach).max(0) as usize;
    self.kept.drain(..done.min(self.kept.len()));
    self.at -= done as f64;
    out
  }
}

#[cfg(test)]
mod tests {
  use super::*;

  fn tone(seconds: f32, height: f32) -> Vec<f32> { (0..(seconds * RATE as f32) as usize).map(|index| (index as f32 * 0.3).sin() * height).collect() }

  #[test]
  fn pauses_cut_speech_and_silence_or_a_click_gives_nothing() {
    let mut cutter = Cutter::default();
    assert!(cutter.hear(&tone(2.0, 0.001)).is_empty());
    assert!(cutter.hear(&tone(1.0, 0.2)).is_empty(), "still speaking");
    assert!(cutter.speaking());
    let pieces = cutter.hear(&tone(1.0, 0.001));
    assert_eq!(pieces.len(), 1);
    let seconds = pieces[0].len() as f32 / RATE as f32;
    assert!((1.9..2.3).contains(&seconds), "the speech, a little before it and the pause: {seconds}");
    assert!(!cutter.speaking());
    assert!(cutter.hear(&tone(0.1, 0.3)).is_empty());
    assert!(cutter.hear(&tone(2.0, 0.001)).is_empty(), "a click is not speech");
    cutter.hear(&tone(0.5, 0.2));
    assert!(cutter.finish().is_some(), "the end of the dictation ends the piece");
    assert!(cutter.finish().is_none());
  }

  #[test]
  fn the_noise_of_a_room_is_not_speech() {
    let mut cutter = Cutter::default();
    assert!(cutter.hear(&tone(20.0, 0.02)).is_empty());
    assert!(!cutter.speaking());
    cutter.hear(&tone(1.0, 0.2));
    assert!(cutter.speaking());
    assert_eq!(cutter.hear(&tone(1.0, 0.02)).len(), 1);
  }

  #[test]
  fn a_long_speech_is_cut_at_its_quietest_place_and_nothing_is_lost() {
    let mut cutter = Cutter::default();
    let sound = [tone(25.0, 0.2), tone(0.12, 0.01), tone(5.0, 0.2)].concat();
    let pieces = cutter.hear(&sound);
    assert_eq!(pieces.len(), 1);
    let seconds = pieces[0].len() as f32 / RATE as f32;
    assert!((25.0..25.3).contains(&seconds), "{seconds}");
    let rest = cutter.finish().unwrap();
    assert_eq!(pieces[0].len() + rest.len(), sound.len());
  }

  #[test]
  fn other_rates_become_16_khz_and_what_is_too_high_is_gone() {
    for rate in [8_000u32, 16_000, 44_100, 48_000] {
      let wave = |hz: f32| -> Vec<f32> { (0..rate).map(|index| (2.0 * std::f32::consts::PI * hz * index as f32 / rate as f32).sin()).collect() };
      let run = |sound: Vec<f32>| { let mut resampler = Resampler::new(rate); sound.chunks(441).flat_map(|part| resampler.push(part)).collect::<Vec<f32>>() };
      let low = run(wave(440.0));
      assert!((low.len() as i64 - RATE as i64).abs() < 60, "{rate}: {}", low.len());
      let level = loudness_of(&low[2000..12000]);
      assert!((level - 0.707).abs() < 0.03, "{rate}: {level}");
      if rate > 40_000 { let high = run(wave(12_000.0)); assert!(loudness_of(&high[2000..12000]) < 0.01, "{rate}"); }
    }
  }
}
