//! Bounded, read-only excerpts from indexed local audio. Never reads arbitrary IPC paths.
use crate::AppState;
use base64::Engine;
use rodio::{source::UniformSourceIterator, Decoder, Source};
use std::{fs::File, path::Path, time::Duration};
use tauri::{AppHandle, Manager};

fn decode_excerpt(path: &Path, excerpt_ms: u64) -> Result<Vec<u8>, String> {
    if !(1_000..=10_000).contains(&excerpt_ms) {
        return Err("Choose an excerpt between one and ten seconds.".into());
    }
    let open =
        || File::open(path).map_err(|_| "This local song is no longer available.".to_owned());
    let mut source = Decoder::try_from(open()?)
        .map_err(|_| "This song couldn’t be decoded for Replay.".to_owned())?;
    let length = source
        .total_duration()
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0);
    let offset = (length.saturating_sub(excerpt_ms) / 3).min(30_000);
    if offset > 0 && source.try_seek(Duration::from_millis(offset)).is_err() {
        source = Decoder::try_from(open()?)
            .map_err(|_| "This song couldn’t be decoded for Replay.".to_owned())?;
    }
    // Stereo 44.1 kHz PCM: at most 1.77 MB per ten-second excerpt, independent of input format.
    let source =
        UniformSourceIterator::new(source, 2.try_into().unwrap(), 44_100.try_into().unwrap());
    let max_samples = (excerpt_ms * 44_100 * 2 / 1_000) as usize;
    let mut pcm = Vec::with_capacity(max_samples * 2);
    for sample in source.take(max_samples) {
        let value = if sample.is_finite() {
            sample.clamp(-1.0, 1.0)
        } else {
            0.0
        };
        pcm.extend_from_slice(&((value * i16::MAX as f32) as i16).to_le_bytes());
    }
    if pcm.is_empty() {
        return Err("This song has no readable audio for Replay.".into());
    }
    Ok(pcm_wav(&pcm))
}
fn pcm_wav(pcm: &[u8]) -> Vec<u8> {
    let mut wav = Vec::with_capacity(44 + pcm.len());
    wav.extend_from_slice(b"RIFF");
    wav.extend_from_slice(&(36 + pcm.len() as u32).to_le_bytes());
    wav.extend_from_slice(b"WAVEfmt ");
    wav.extend_from_slice(&16_u32.to_le_bytes());
    wav.extend_from_slice(&1_u16.to_le_bytes());
    wav.extend_from_slice(&2_u16.to_le_bytes());
    wav.extend_from_slice(&44_100_u32.to_le_bytes());
    wav.extend_from_slice(&176_400_u32.to_le_bytes());
    wav.extend_from_slice(&4_u16.to_le_bytes());
    wav.extend_from_slice(&16_u16.to_le_bytes());
    wav.extend_from_slice(b"data");
    wav.extend_from_slice(&(pcm.len() as u32).to_le_bytes());
    wav.extend_from_slice(pcm);
    wav
}
#[tauri::command]
pub(crate) async fn replay_audio_excerpt(
    app: AppHandle,
    track_id: u64,
    excerpt_ms: u64,
) -> Result<String, String> {
    if !(1_000..=10_000).contains(&excerpt_ms) {
        return Err("Choose an excerpt between one and ten seconds.".into());
    }
    let path = {
        let state = app.state::<AppState>();
        let core = state
            .0
            .lock()
            .map_err(|_| "The music library is unavailable.")?;
        let index = core
            .track_indices
            .get(&track_id)
            .ok_or("This song is no longer in your local library.")?;
        core.tracks[*index].path.clone()
    };
    tauri::async_runtime::spawn_blocking(move || {
        decode_excerpt(&path, excerpt_ms)
            .map(|bytes| base64::engine::general_purpose::STANDARD.encode(bytes))
    })
    .await
    .map_err(|_| "Replay audio preparation was interrupted.".to_owned())?
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn local_excerpt_is_bounded_decodable_stereo_pcm() {
        let mut samples = Vec::new();
        for frame in 0..44_100 {
            let sample =
                ((frame as f32 * 440.0 * std::f32::consts::TAU / 44_100.0).sin() * 8000.0) as i16;
            for _ in 0..2 {
                samples.extend_from_slice(&sample.to_le_bytes());
            }
        }
        let path = std::env::temp_dir().join(format!(
            "michoplay-replay-fixture-{}.wav",
            std::process::id()
        ));
        std::fs::write(&path, pcm_wav(&samples)).unwrap();
        let bytes = decode_excerpt(&path, 1000).unwrap();
        let _ = std::fs::remove_file(path);
        assert!(bytes.len() <= 44 + 176_400);
        assert_eq!(&bytes[..4], b"RIFF");
        let decoder = Decoder::try_from(std::io::Cursor::new(bytes)).unwrap();
        assert_eq!(decoder.channels(), 2);
        assert_eq!(decoder.sample_rate(), 44_100);
        assert!(decoder.take(1000).any(|sample| sample.abs() > 0.01));
    }
    #[test]
    fn invalid_excerpt_lengths_are_rejected_before_opening_a_file() {
        assert!(decode_excerpt(Path::new("unreadable"), 0)
            .unwrap_err()
            .contains("one and ten"));
        assert!(decode_excerpt(Path::new("unreadable"), 10_001)
            .unwrap_err()
            .contains("one and ten"));
    }
}
