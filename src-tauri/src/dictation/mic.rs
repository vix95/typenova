//! The microphone the system has chosen, as 16 kHz mono.

use super::speech::Resampler;
use cpal::{traits::{DeviceTrait, HostTrait, StreamTrait}, ErrorKind, FromSample, Sample, SampleFormat, SizedSample};
use std::sync::mpsc::Sender;

pub enum Heard { Sound(Vec<f32>), Lost(&'static str) }

/// Why there is no sound, as a word the interface turns into a sentence.
fn reason(kind: ErrorKind) -> &'static str {
  match kind {
    ErrorKind::PermissionDenied => "denied",
    ErrorKind::DeviceBusy => "busy",
    ErrorKind::DeviceNotAvailable | ErrorKind::HostUnavailable => "none",
    _ => "failed",
  }
}

fn open<T: SizedSample + Send + 'static>(device: &cpal::Device, config: cpal::StreamConfig, to: Sender<Heard>) -> Result<cpal::Stream, cpal::Error> where f32: FromSample<T> {
  let channels = usize::from(config.channels.max(1));
  let mut resampler = Resampler::new(config.sample_rate);
  let lost = to.clone();
  device.build_input_stream(config, move |data: &[T], _: &_| {
    let mono: Vec<f32> = data.chunks_exact(channels).map(|frame| frame.iter().map(|value| f32::from_sample(*value)).sum::<f32>() / channels as f32).collect();
    let _ = to.send(Heard::Sound(resampler.push(&mono)));
  }, move |error: cpal::Error| {
    // Those the stream goes on after are no reason to end.
    if !matches!(error.kind(), ErrorKind::DeviceChanged | ErrorKind::Xrun | ErrorKind::RealtimeDenied) { let _ = lost.send(Heard::Lost(reason(error.kind()))); }
  }, None)
}

/// Starts to listen; the sound comes to `to` until the stream is dropped (on the thread that opened it).
pub fn listen(to: Sender<Heard>) -> Result<cpal::Stream, &'static str> {
  let device = cpal::default_host().default_input_device().ok_or("none")?;
  let config = device.default_input_config().map_err(|error| reason(error.kind()))?;
  let format = config.sample_format();
  let config: cpal::StreamConfig = config.into();
  let stream = match format {
    SampleFormat::F32 => open::<f32>(&device, config, to),
    SampleFormat::I16 => open::<i16>(&device, config, to),
    SampleFormat::I32 => open::<i32>(&device, config, to),
    SampleFormat::U8 => open::<u8>(&device, config, to),
    SampleFormat::U16 => open::<u16>(&device, config, to),
    _ => return Err("failed"),
  }.map_err(|error| reason(error.kind()))?;
  stream.play().map_err(|error| reason(error.kind()))?;
  Ok(stream)
}

/// A recording of 16-bit samples, 16 kHz, mono: for the tests, which must not listen to a room.
#[cfg(debug_assertions)]
pub fn read_wav(path: &std::path::Path) -> Result<Vec<f32>, String> {
  let bytes = std::fs::read(path).map_err(|error| error.to_string())?;
  let data = bytes.windows(4).position(|part| part == b"data").ok_or("not a WAV file")? + 8;
  Ok(bytes[data..].chunks_exact(2).map(|pair| f32::from(i16::from_le_bytes([pair[0], pair[1]])) / 32768.0).collect())
}
