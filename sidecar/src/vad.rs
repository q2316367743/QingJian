//! 说话占比子命令：读 16kHz 单声道 s16le PCM，用 sherpa-onnx 的 silero VAD 找出有人说话的部分，
//! 输出说话采样占全部采样的比例。算法移植自飞剪 `features/tidy/tidy_scanner.dart` 的 `_speechRatio`。
//!
//! 用法：qingjian-separate vad <input.pcm> <silero_vad.onnx>
//! 结果按 sidecar 行协议输出到 stdout：LOG SPEECH 0.4567

use std::ffi::CString;
use std::fs;
use std::os::raw::c_float;
use std::process::ExitCode;

use sherpa_onnx_sys as sys;

const SAMPLE_RATE: i32 = 16_000;
const WINDOW: usize = 512;
const BUFFER_SECONDS: c_float = 120.0;

struct VadGuard(*const sys::VoiceActivityDetector);

impl Drop for VadGuard {
    fn drop(&mut self) {
        if !self.0.is_null() {
            unsafe { sys::SherpaOnnxDestroyVoiceActivityDetector(self.0) };
        }
    }
}

fn ratio_of(speech: i64, total: usize) -> f64 {
    if total == 0 {
        return 0.0;
    }
    (speech as f64 / total as f64).clamp(0.0, 1.0)
}

fn pcm_samples(bytes: &[u8]) -> Vec<f32> {
    let count = bytes.len() / 2;
    let mut samples = Vec::with_capacity(count);
    for chunk in bytes.chunks_exact(2) {
        let raw = i16::from_le_bytes([chunk[0], chunk[1]]);
        samples.push(raw as f32 / 32768.0);
    }
    samples
}

fn create_vad(model: &str) -> Result<VadGuard, String> {
    let path = CString::new(model).map_err(|_| "识别组件路径不正确".to_string())?;
    let provider = CString::new("cpu").map_err(|_| "识别组件暂时用不了".to_string())?;
    let config = sys::VadModelConfig {
        silero_vad: sys::SileroVadModelConfig {
            model: path.as_ptr(),
            threshold: 0.5,
            min_silence_duration: 0.25,
            min_speech_duration: 0.25,
            window_size: WINDOW as i32,
            max_speech_duration: 30.0,
        },
        sample_rate: SAMPLE_RATE,
        num_threads: 1,
        provider: provider.as_ptr(),
        debug: 0,
        ten_vad: sys::TenVadModelConfig {
            model: std::ptr::null(),
            threshold: 0.5,
            min_silence_duration: 0.25,
            min_speech_duration: 0.25,
            window_size: 256,
            max_speech_duration: 30.0,
        },
    };
    let vad = unsafe { sys::SherpaOnnxCreateVoiceActivityDetector(&config, BUFFER_SECONDS) };
    if vad.is_null() {
        return Err("识别组件加载失败".into());
    }
    Ok(VadGuard(vad))
}

fn drain(vad: &sys::VoiceActivityDetector, speech: &mut i64) {
    loop {
        let empty = unsafe { sys::SherpaOnnxVoiceActivityDetectorEmpty(vad) };
        if empty != 0 {
            break;
        }
        let segment = unsafe { sys::SherpaOnnxVoiceActivityDetectorFront(vad) };
        if segment.is_null() {
            break;
        }
        let count = unsafe { (*segment).n };
        if count > 0 {
            *speech += count as i64;
        }
        unsafe {
            sys::SherpaOnnxDestroySpeechSegment(segment);
            sys::SherpaOnnxVoiceActivityDetectorPop(vad);
        }
    }
}

fn measure(samples: &[f32], vad: &sys::VoiceActivityDetector) -> i64 {
    let mut speech = 0i64;
    let mut start = 0usize;
    while start < samples.len() {
        let end = (start + WINDOW).min(samples.len());
        let slice = &samples[start..end];
        unsafe {
            sys::SherpaOnnxVoiceActivityDetectorAcceptWaveform(
                vad,
                slice.as_ptr(),
                slice.len() as i32,
            );
        }
        drain(vad, &mut speech);
        start += WINDOW;
    }
    unsafe { sys::SherpaOnnxVoiceActivityDetectorFlush(vad) };
    drain(vad, &mut speech);
    speech
}

pub fn run(args: &[String]) -> ExitCode {
    if args.len() != 2 {
        eprintln!("参数不正确");
        return ExitCode::from(2);
    }
    match process(&args[0], &args[1]) {
        Ok(ratio) => {
            println!("LOG SPEECH {ratio:.6}");
            ExitCode::SUCCESS
        }
        Err(message) => {
            eprintln!("{message}");
            ExitCode::from(1)
        }
    }
}

fn process(pcm: &str, model: &str) -> Result<f64, String> {
    let bytes = fs::read(pcm).map_err(|_| "无法读取解码后的音频".to_string())?;
    let samples = pcm_samples(&bytes);
    if samples.is_empty() {
        return Ok(0.0);
    }
    let vad = create_vad(model)?;
    let speech = measure(&samples, unsafe { &*vad.0 });
    Ok(ratio_of(speech, samples.len()))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn args(items: &[&str]) -> Vec<String> {
        items.iter().map(|item| (*item).to_string()).collect()
    }

    #[test]
    fn ratio_is_zero_for_empty_audio() {
        assert_eq!(ratio_of(0, 0), 0.0);
    }

    #[test]
    fn ratio_is_clamped_to_one() {
        assert_eq!(ratio_of(120, 100), 1.0);
        assert!((ratio_of(25, 100) - 0.25).abs() < 1e-9);
    }

    #[test]
    fn pcm_samples_reads_little_endian_s16() {
        let bytes = [0x00, 0x40, 0x00, 0xc0, 0x01];
        let samples = pcm_samples(&bytes);
        assert_eq!(samples.len(), 2);
        assert!(samples[0] > 0.49 && samples[0] < 0.51);
        assert!(samples[1] > -0.51 && samples[1] < -0.49);
    }

    #[test]
    fn arguments_require_two_paths() {
        assert_eq!(args(&["a.pcm", "m.onnx"]).len(), 2);
        assert_ne!(args(&["a.pcm"]).len(), 2);
    }
}
