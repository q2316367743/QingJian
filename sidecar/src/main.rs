//! 轻剪随包人声分离程序：读取 44.1kHz 双声道交错 float32 PCM，调用 sherpa-onnx 的
//! UVR MDX-Net 模型分成人声与环境音，写出同样格式的 float32 PCM。
//!
//! 用法：qingjian-separate <input.f32> <model.onnx> <out_dir> <vocals|accompaniment|both> <threads>
//! 进度按行输出到 stdout：PROGRESS 0.1234

extern crate sherpa_onnx_sys as _;

mod asr;
mod denoise;
mod vad;

use std::env;
use std::ffi::CString;
use std::fs::{self, File, OpenOptions};
use std::io::{BufWriter, Read, Seek, SeekFrom, Write};
use std::os::raw::{c_char, c_int};
use std::process::ExitCode;

const SAMPLE_RATE: c_int = 44100;
/// 每次交给模型多少个采样：247 × 1024，模型一块能算完。
const CALL: usize = 252_928;
/// 每段前后各多带多少采样（处理完丢掉）。
const CONTEXT: usize = 4096;
/// 每段真正留下多少：约 5.55 秒。
const KEEP: usize = CALL - 2 * CONTEXT;
/// 接缝前后各多少个采样用来渐变。
const FADE: usize = 1024;

#[repr(C)]
struct SpleeterModelConfig {
    vocals: *const c_char,
    accompaniment: *const c_char,
}

#[repr(C)]
struct UvrModelConfig {
    model: *const c_char,
}

#[repr(C)]
struct ModelConfig {
    spleeter: SpleeterModelConfig,
    uvr: UvrModelConfig,
    num_threads: c_int,
    debug: c_int,
    provider: *const c_char,
}

#[repr(C)]
struct SeparationConfig {
    model: ModelConfig,
}

enum SherpaOnnxOfflineSourceSeparation {}

#[repr(C)]
struct SourceSeparationStem {
    samples: *mut *mut f32,
    num_channels: c_int,
    n: c_int,
}

#[repr(C)]
struct SourceSeparationOutput {
    stems: *const SourceSeparationStem,
    num_stems: c_int,
    sample_rate: c_int,
}

extern "C" {
    fn SherpaOnnxCreateOfflineSourceSeparation(
        config: *const SeparationConfig,
    ) -> *const SherpaOnnxOfflineSourceSeparation;

    fn SherpaOnnxDestroyOfflineSourceSeparation(ss: *const SherpaOnnxOfflineSourceSeparation);

    fn SherpaOnnxOfflineSourceSeparationGetOutputSampleRate(
        ss: *const SherpaOnnxOfflineSourceSeparation,
    ) -> c_int;

    fn SherpaOnnxOfflineSourceSeparationGetNumberOfStems(
        ss: *const SherpaOnnxOfflineSourceSeparation,
    ) -> c_int;

    fn SherpaOnnxOfflineSourceSeparationProcess(
        ss: *const SherpaOnnxOfflineSourceSeparation,
        samples: *const *const f32,
        num_channels: c_int,
        num_samples: c_int,
        sample_rate: c_int,
    ) -> *const SourceSeparationOutput;

    fn SherpaOnnxDestroySourceSeparationOutput(output: *const SourceSeparationOutput);
}

struct EngineGuard(*const SherpaOnnxOfflineSourceSeparation);

impl Drop for EngineGuard {
    fn drop(&mut self) {
        if !self.0.is_null() {
            unsafe {
                SherpaOnnxDestroyOfflineSourceSeparation(self.0);
            }
        }
    }
}

struct OutputGuard(*const SourceSeparationOutput);

impl Drop for OutputGuard {
    fn drop(&mut self) {
        if !self.0.is_null() {
            unsafe {
                SherpaOnnxDestroySourceSeparationOutput(self.0);
            }
        }
    }
}

fn main() -> ExitCode {
    let args: Vec<String> = env::args().collect();
    if args.len() >= 2 && args[1] == "denoise" {
        return denoise::run(&args[2..]);
    }
    if args.len() >= 2 && args[1] == "vad" {
        return vad::run(&args[2..]);
    }
    if args.len() >= 2 && args[1] == "asr" {
        return asr::run(&args[2..]);
    }
    if args.len() != 6 {
        eprintln!("参数不正确");
        return ExitCode::from(2);
    }
    match run(&args[1], &args[2], &args[3], &args[4], &args[5]) {
        Ok(()) => ExitCode::SUCCESS,
        Err(message) => {
            eprintln!("{message}");
            ExitCode::from(1)
        }
    }
}

fn run(input: &str, model: &str, out_dir: &str, mode: &str, threads_text: &str) -> Result<(), String> {
    let selected = match mode {
        "vocals" => [true, false],
        "accompaniment" => [false, true],
        "both" => [true, true],
        _ => return Err("分离模式不正确".into()),
    };
    let threads: c_int = threads_text
        .parse::<i32>()
        .ok()
        .filter(|value| *value >= 1 && *value <= 32)
        .ok_or_else(|| "线程数不正确".to_string())?;

    let (engine_ptr, output_rate, num_stems) = unsafe { create_engine(model, threads) }?;
    let engine = EngineGuard(engine_ptr);
    if num_stems < 2 {
        return Err("人声分离模型不是“人声 + 伴奏”两条".into());
    }
    if output_rate != SAMPLE_RATE {
        return Err("人声分离模型的采样率不是 44100".into());
    }

    let mut reader = File::open(input).map_err(|_| "无法读取解码后的音频".to_string())?;
    let total = reader
        .metadata()
        .map_err(|_| "无法读取解码后的音频".to_string())?
        .len()
        / 8;
    if total == 0 {
        return Err("视频里没有可处理的声音".into());
    }
    let total = total as usize;
    fs::create_dir_all(out_dir).map_err(|_| "无法保存分离结果".to_string())?;

    let mut writers: [Option<BufWriter<File>>; 2] = [None, None];
    let names = ["vocals.f32", "accompaniment.f32"];
    for index in 0..2 {
        if !selected[index] {
            continue;
        }
        let name = names[index];
        let path = format!("{out_dir}/{name}");
        let file = OpenOptions::new()
            .create(true)
            .truncate(true)
            .write(true)
            .open(path)
            .map_err(|_| "无法保存分离结果".to_string())?;
        writers[index] = Some(BufWriter::new(file));
    }

    let mut left = vec![0f32; CALL];
    let mut right = vec![0f32; CALL];
    let mut tails = [[0f32; FADE * 4]; 2];
    let mut byte_buf: Vec<u8> = Vec::new();
    let stdout = std::io::stdout();
    let mut progress_out = stdout.lock();

    let mut pos = 0usize;
    while pos < total {
        let keep = (total - pos).min(KEEP);
        let first = pos == 0;
        let last = pos + keep >= total;
        let len = keep + 2 * CONTEXT;

        left[..len].fill(0.0);
        right[..len].fill(0.0);
        let lo = pos as isize - CONTEXT as isize;
        let hi = pos as isize + keep as isize + CONTEXT as isize;
        let from = lo.max(0) as usize;
        let to = (hi.min(total as isize)) as usize;
        let samples_to_read = to - from;
        let offset = (from as isize - lo) as usize;
        if samples_to_read > 0 {
            reader
                .seek(SeekFrom::Start((from * 8) as u64))
                .map_err(|_| "无法读取解码后的音频".to_string())?;
            byte_buf.resize(samples_to_read * 8, 0);
            reader
                .read_exact(&mut byte_buf)
                .map_err(|_| "无法读取解码后的音频".to_string())?;
            for (index, frame) in byte_buf.chunks_exact(8).enumerate() {
                let x = f32::from_le_bytes([frame[0], frame[1], frame[2], frame[3]]);
                let y = f32::from_le_bytes([frame[4], frame[5], frame[6], frame[7]]);
                left[offset + index] = x;
                right[offset + index] = y;
            }
        }

        let channels: [*const f32; 2] = [left.as_ptr(), right.as_ptr()];
        let output_ptr = unsafe {
            SherpaOnnxOfflineSourceSeparationProcess(
                engine.0,
                channels.as_ptr(),
                2,
                len as c_int,
                SAMPLE_RATE,
            )
        };
        let output = OutputGuard(output_ptr);
        if output.0.is_null() {
            return Err("人声分离失败".into());
        }
        let result = unsafe { &*output.0 };
        if result.num_stems < 2 {
            return Err("人声分离结果不完整".into());
        }
        let stems = unsafe { std::slice::from_raw_parts(result.stems, result.num_stems as usize) };
        let start: isize = if first { 0 } else { -(FADE as isize) };
        let end: isize = if last { keep as isize } else { (keep - FADE) as isize };

        for stem_index in 0..2 {
            if !selected[stem_index] {
                continue;
            }
            let stem = &stems[stem_index];
            if (stem.n as usize) < len || stem.num_channels < 1 || stem.samples.is_null() {
                return Err("人声分离结果太短".into());
            }
            let n = stem.n as usize;
            let channel0 = unsafe { *stem.samples };
            let channel1 = if stem.num_channels > 1 {
                unsafe { *stem.samples.add(1) }
            } else {
                channel0
            };
            if channel0.is_null() || channel1.is_null() {
                return Err("人声分离结果为空".into());
            }
            let a = unsafe { std::slice::from_raw_parts(channel0, n) };
            let b = unsafe { std::slice::from_raw_parts(channel1, n) };
            let frame_count = (end - start) as usize;
            let mut block = Vec::with_capacity(frame_count * 2);
            for t in start..end {
                let index = CONTEXT as isize + t;
                if index < 0 || index as usize >= n {
                    return Err("人声分离结果太短".into());
                }
                let mut x = a[index as usize];
                let mut y = b[index as usize];
                if !first && t < FADE as isize {
                    let i = (t + FADE as isize) as usize;
                    let weight = i as f32 / (2 * FADE) as f32;
                    let tail = &tails[stem_index];
                    x = tail[i * 2] * (1.0 - weight) + x * weight;
                    y = tail[i * 2 + 1] * (1.0 - weight) + y * weight;
                }
                block.push(x);
                block.push(y);
            }
            let writer = writers[stem_index]
                .as_mut()
                .ok_or_else(|| "无法保存分离结果".to_string())?;
            for value in &block {
                writer
                    .write_all(&value.to_le_bytes())
                    .map_err(|_| "无法保存分离结果".to_string())?;
            }
            if !last {
                let tail = &mut tails[stem_index];
                let base = CONTEXT + keep - FADE;
                for i in 0..2 * FADE {
                    tail[i * 2] = a[base + i];
                    tail[i * 2 + 1] = b[base + i];
                }
            }
        }

        for writer in writers.iter_mut().flatten() {
            writer
                .flush()
                .map_err(|_| "无法保存分离结果".to_string())?;
        }
        pos += keep;
        let _ = writeln!(progress_out, "PROGRESS {:.4}", pos as f64 / total as f64);
        let _ = progress_out.flush();
    }

    for writer in writers.iter_mut().flatten() {
        writer
            .flush()
            .map_err(|_| "无法保存分离结果".to_string())?;
    }
    drop(engine);
    Ok(())
}

unsafe fn create_engine(
    model: &str,
    threads: c_int,
) -> Result<(*const SherpaOnnxOfflineSourceSeparation, c_int, c_int), String> {
    let empty = CString::new("").map_err(|_| "模型路径不正确".to_string())?;
    let model_c = CString::new(model).map_err(|_| "模型路径不正确".to_string())?;
    let provider = CString::new("cpu").map_err(|_| "推理配置不正确".to_string())?;
    let config = SeparationConfig {
        model: ModelConfig {
            spleeter: SpleeterModelConfig {
                vocals: empty.as_ptr(),
                accompaniment: empty.as_ptr(),
            },
            uvr: UvrModelConfig {
                model: model_c.as_ptr(),
            },
            num_threads: threads,
            debug: 0,
            provider: provider.as_ptr(),
        },
    };
    let engine = SherpaOnnxCreateOfflineSourceSeparation(&config);
    if engine.is_null() {
        return Err("人声分离模型加载失败".into());
    }
    let rate = SherpaOnnxOfflineSourceSeparationGetOutputSampleRate(engine);
    let stems = SherpaOnnxOfflineSourceSeparationGetNumberOfStems(engine);
    Ok((engine, rate, stems))
}
