//! 降噪子命令：读 48kHz 交错 float32 PCM，用 sherpa-onnx 的 DPDFNet 在线降噪模型逐声道处理，
//! 写出同采样率、同长度、同声道数的 float32 PCM。
//!
//! 用法：qingjian-separate denoise <input.f32> <model.onnx> <output.f32> <threads> [channels]
//! 默认 2 声道（兼容约定的四参数形式）；单声道素材由调用方补第 5 个参数。
//! 算法移植自飞剪 `services/sound/denoiser.dart`：每个声道一个在线降噪器、1 秒一块、
//! 开头去掉模型延迟的 1920 个采样，结尾补推 1920 个零采样并 flush，最后补齐到原长度。
//! 进度按行输出到 stdout：PROGRESS 0.1234

use std::collections::VecDeque;
use std::ffi::CString;
use std::fs::File;
use std::io::{BufReader, BufWriter, Read, Write};
use std::os::raw::c_int;
use std::process::ExitCode;

use sherpa_onnx_sys as sys;

const SAMPLE_RATE: c_int = 48_000;
/// 每次喂给模型多少个采样（每个声道）：1 秒。
const CHUNK: usize = 48_000;
/// 在线降噪器默认延迟（40ms），开头丢弃、结尾补推，保证总长度不变。
const DELAY: usize = 1920;

struct DenoiserGuard(*const sys::OnlineSpeechDenoiser);

impl Drop for DenoiserGuard {
    fn drop(&mut self) {
        if !self.0.is_null() {
            unsafe { sys::SherpaOnnxDestroyOnlineSpeechDenoiser(self.0) };
        }
    }
}

struct AudioGuard(*const sys::DenoisedAudio);

impl Drop for AudioGuard {
    fn drop(&mut self) {
        if !self.0.is_null() {
            unsafe { sys::SherpaOnnxDestroyDenoisedAudio(self.0) };
        }
    }
}

struct Channel {
    denoiser: DenoiserGuard,
    pending: VecDeque<f32>,
    skip: usize,
}

impl Channel {
    fn take(&mut self, samples: &[f32]) {
        let mut start = 0usize;
        if self.skip > 0 {
            let drop = self.skip.min(samples.len());
            self.skip -= drop;
            start = drop;
        }
        for value in &samples[start..] {
            self.pending.push_back(*value);
        }
    }

    fn run(&mut self, samples: &[f32]) -> Result<(), String> {
        let ptr = unsafe {
            sys::SherpaOnnxOnlineSpeechDenoiserRun(
                self.denoiser.0,
                samples.as_ptr(),
                samples.len() as c_int,
                SAMPLE_RATE,
            )
        };
        let guard = AudioGuard(ptr);
        if guard.0.is_null() {
            return Err("降噪模型没有返回结果".into());
        }
        let audio = unsafe { &*guard.0 };
        if audio.samples.is_null() || audio.n < 0 {
            return Err("降噪结果为空".into());
        }
        if audio.sample_rate != SAMPLE_RATE {
            return Err("降噪模型的采样率不是 48000".into());
        }
        let slice = unsafe { std::slice::from_raw_parts(audio.samples, audio.n as usize) };
        self.take(slice);
        Ok(())
    }

    fn finish(&mut self) -> Result<(), String> {
        let silence = vec![0f32; DELAY];
        self.run(&silence)?;
        let ptr = unsafe { sys::SherpaOnnxOnlineSpeechDenoiserFlush(self.denoiser.0) };
        let guard = AudioGuard(ptr);
        if guard.0.is_null() {
            return Err("降噪模型收尾失败".into());
        }
        let audio = unsafe { &*guard.0 };
        if audio.samples.is_null() || audio.n < 0 {
            return Err("降噪结果为空".into());
        }
        let slice = unsafe { std::slice::from_raw_parts(audio.samples, audio.n as usize) };
        self.take(slice);
        Ok(())
    }
}

fn parse_channels(args: &[String]) -> Result<usize, String> {
    match args.get(4) {
        Some(text) => match text.parse::<usize>() {
            Ok(value) if value == 1 || value == 2 => Ok(value),
            _ => Err("声道数不正确".into()),
        },
        None => Ok(2),
    }
}

pub fn run(args: &[String]) -> ExitCode {
    if args.len() != 4 && args.len() != 5 {
        eprintln!("参数不正确");
        return ExitCode::from(2);
    }
    let channels = match parse_channels(args) {
        Ok(value) => value,
        Err(message) => {
            eprintln!("{message}");
            return ExitCode::from(2);
        }
    };
    match denoise(&args[0], &args[1], &args[2], &args[3], channels) {
        Ok(()) => ExitCode::SUCCESS,
        Err(message) => {
            eprintln!("{message}");
            ExitCode::from(1)
        }
    }
}

fn denoise(input: &str, model: &str, output: &str, threads_text: &str, channels: usize) -> Result<(), String> {
    let threads: c_int = threads_text
        .parse::<i32>()
        .ok()
        .filter(|value| *value >= 1 && *value <= 32)
        .ok_or_else(|| "线程数不正确".to_string())?;
    let empty = CString::new("").map_err(|_| "模型路径不正确".to_string())?;
    let model_c = CString::new(model).map_err(|_| "模型路径不正确".to_string())?;
    let provider = CString::new("cpu").map_err(|_| "推理配置不正确".to_string())?;
    let config = sys::OnlineSpeechDenoiserConfig {
        model: sys::OfflineSpeechDenoiserModelConfig {
            gtcrn: sys::OfflineSpeechDenoiserGtcrnModelConfig { model: empty.as_ptr() },
            num_threads: threads,
            debug: 0,
            provider: provider.as_ptr(),
            // 与飞剪 Dart 绑定默认值一致；测试里通过真实模型确认音质与不崩。
            dpdfnet: sys::OfflineSpeechDenoiserDpdfNetModelConfig {
                model: model_c.as_ptr(),
                attenuation_limit_db: 0.0,
            },
            voxlock: sys::OfflineSpeechDenoiserVoxLockModelConfig {
                enroll_model: empty.as_ptr(),
                chunk_model: empty.as_ptr(),
                voice_sample: empty.as_ptr(),
            },
        },
    };

    let mut channel_states = Vec::with_capacity(channels);
    for _ in 0..channels {
        let ptr = unsafe { sys::SherpaOnnxCreateOnlineSpeechDenoiser(&config) };
        if ptr.is_null() {
            return Err("降噪模型加载失败".into());
        }
        let denoiser = DenoiserGuard(ptr);
        let rate = unsafe { sys::SherpaOnnxOnlineSpeechDenoiserGetSampleRate(denoiser.0) };
        if rate != SAMPLE_RATE {
            return Err(format!("降噪模型的采样率不是 48000（{rate}）"));
        }
        channel_states.push(Channel {
            denoiser,
            pending: VecDeque::new(),
            skip: DELAY,
        });
    }

    let file = File::open(input).map_err(|_| "无法读取解码后的音频".to_string())?;
    let total_bytes = file
        .metadata()
        .map_err(|_| "无法读取解码后的音频".to_string())?
        .len() as usize;
    let frame_bytes = 4 * channels;
    let total_frames = total_bytes / frame_bytes;
    if total_frames == 0 {
        return Err("音频里没有可处理的声音".into());
    }
    let mut reader = BufReader::new(file);
    let target = File::create(output).map_err(|_| "无法保存降噪结果".to_string())?;
    let mut writer = BufWriter::new(target);
    let stdout = std::io::stdout();
    let mut progress_out = stdout.lock();

    let mut read_frames = 0usize;
    let mut written = 0usize;
    let mut byte_buf = Vec::new();
    let mut interleaved = Vec::new();

    let mut flush_out = |channel_states: &mut Vec<Channel>,
                     writer: &mut BufWriter<File>,
                     written: &mut usize,
                     last: bool|
     -> Result<(), String> {
        let available = channel_states
            .iter()
            .map(|channel| channel.pending.len())
            .min()
            .unwrap_or(0);
        let mut frames = if last { total_frames - *written } else { available };
        if !last && *written + frames > total_frames {
            frames = total_frames - *written;
        }
        if frames == 0 {
            return Ok(());
        }
        interleaved.clear();
        interleaved.resize(frames * channels, 0.0f32);
        for (channel_index, channel) in channel_states.iter_mut().enumerate() {
            for frame in 0..frames {
                if let Some(value) = channel.pending.pop_front() {
                    interleaved[frame * channels + channel_index] = value;
                }
            }
        }
        for value in &interleaved {
            writer
                .write_all(&value.to_le_bytes())
                .map_err(|_| "无法保存降噪结果".to_string())?;
        }
        *written += frames;
        Ok(())
    };

    while read_frames < total_frames {
        let frames = CHUNK.min(total_frames - read_frames);
        let byte_count = frames * frame_bytes;
        byte_buf.resize(byte_count, 0);
        reader
            .read_exact(&mut byte_buf)
            .map_err(|_| "无法读取解码后的音频".to_string())?;
        for channel_index in 0..channels {
            let mut mono = Vec::with_capacity(frames);
            for frame in 0..frames {
                let offset = frame * frame_bytes + channel_index * 4;
                mono.push(f32::from_le_bytes([
                    byte_buf[offset],
                    byte_buf[offset + 1],
                    byte_buf[offset + 2],
                    byte_buf[offset + 3],
                ]));
            }
            channel_states[channel_index].run(&mono)?;
        }
        read_frames += frames;
        flush_out(&mut channel_states, &mut writer, &mut written, false)?;
        writer.flush().map_err(|_| "无法保存降噪结果".to_string())?;
        let _ = writeln!(progress_out, "PROGRESS {:.4}", read_frames as f64 / total_frames as f64);
        let _ = progress_out.flush();
    }

    for channel in channel_states.iter_mut() {
        channel.finish()?;
    }
    flush_out(&mut channel_states, &mut writer, &mut written, true)?;
    writer.flush().map_err(|_| "无法保存降噪结果".to_string())?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn args(items: &[&str]) -> Vec<String> {
        items.iter().map(|item| (*item).to_string()).collect()
    }

    #[test]
    fn channels_defaults_to_stereo_for_legacy_args() {
        assert_eq!(parse_channels(&args(&["in.f32", "m.onnx", "out.f32", "4"])), Ok(2));
    }

    #[test]
    fn channels_reads_fifth_argument() {
        assert_eq!(
            parse_channels(&args(&["in.f32", "m.onnx", "out.f32", "4", "1"])),
            Ok(1)
        );
        assert_eq!(
            parse_channels(&args(&["in.f32", "m.onnx", "out.f32", "4", "2"])),
            Ok(2)
        );
    }

    #[test]
    fn channels_rejects_invalid_value() {
        assert!(parse_channels(&args(&["in.f32", "m.onnx", "out.f32", "4", "3"])).is_err());
        assert!(parse_channels(&args(&["in.f32", "m.onnx", "out.f32", "4", "x"])).is_err());
        assert!(parse_channels(&args(&["in.f32", "m.onnx", "out.f32", "4", "0"])).is_err());
    }
}
