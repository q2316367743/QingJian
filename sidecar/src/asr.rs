//! 去口误识别子命令：读 16kHz 单声道 s16le PCM，按飞剪 `services/asr/local_asr.dart` 的流程
//! 用 silero VAD 切出说话段、合并相邻段、在安静处切长段，交给 Paraformer 识别出带逐字时间的
//! 口播稿，再用标点模型给整段加标点；结果写成 JSON 供 core 拼回字与找口误。
//!
//! 用法：qingjian-separate asr <pcm> <model.onnx> <tokens.txt> <punct_model.onnx>
//!                          <punct_tokens.json> <silero_vad.onnx> <out.json>
//! 进度按行输出到 stdout：PROGRESS 0.1234
//! 输出 JSON：{"lines":[{"text":"加了标点的整段","words":[{"start":0.1,"end":0.35,"text":"字"}]}]}

use std::ffi::{CStr, CString};
use std::fs::{self, File};
use std::io::{self, Read, Seek, SeekFrom, Write};
use std::process::ExitCode;

use sherpa_onnx_sys as sys;

const SAMPLE_RATE: usize = 16_000;
const SAMPLE_RATE_I32: i32 = 16_000;
const VAD_WINDOW: usize = 512;
const VAD_BUFFER_SECONDS: f32 = 120.0;
/// 说话的两段之间停顿不超过这么多秒、连起来不超过 12 秒时，一起识别。
const GROUP_GAP: f64 = 0.6;
const MAX_SEGMENT_SECONDS: f64 = 12.0;
/// 相邻识别段间隔不超过 0.6 秒、合起来不超过 150 字时，连起来一起加标点。
const JOIN_GAP: f64 = 0.6;
const JOIN_CHARS: usize = 150;
/// 每段左右各多取 0.1 秒上下文，避免第一个字被切掉。
const PAD_SAMPLES: i64 = 1_600;
const VAD_CHUNK_SECONDS: usize = 30;
const MAX_WORD_SECONDS: f64 = 0.6;

struct VadGuard(*const sys::VoiceActivityDetector);

impl Drop for VadGuard {
    fn drop(&mut self) {
        if !self.0.is_null() {
            unsafe { sys::SherpaOnnxDestroyVoiceActivityDetector(self.0) };
        }
    }
}

struct RecognizerGuard(*const sys::OfflineRecognizer);

impl Drop for RecognizerGuard {
    fn drop(&mut self) {
        if !self.0.is_null() {
            unsafe { sys::SherpaOnnxDestroyOfflineRecognizer(self.0) };
        }
    }
}

struct PunctuationGuard(*const sys::OfflinePunctuation);

impl PunctuationGuard {
    fn add(&self, text: &str) -> Option<String> {
        let input = CString::new(text).ok()?;
        let ptr = unsafe { sys::SherpaOfflinePunctuationAddPunct(self.0, input.as_ptr()) };
        if ptr.is_null() {
            return None;
        }
        let out = unsafe { CStr::from_ptr(ptr) }.to_string_lossy().into_owned();
        unsafe { sys::SherpaOfflinePunctuationFreeText(ptr) };
        Some(out)
    }
}

impl Drop for PunctuationGuard {
    fn drop(&mut self) {
        if !self.0.is_null() {
            unsafe { sys::SherpaOnnxDestroyOfflinePunctuation(self.0) };
        }
    }
}

#[derive(Debug, Clone, PartialEq)]
struct Token {
    text: String,
    start: f64,
}

#[derive(Debug, Clone)]
struct RawPiece {
    start: f64,
    end: f64,
    text: String,
    tokens: Vec<Token>,
}

#[derive(Debug, Clone)]
struct Segment {
    end: f64,
    tokens: Vec<Token>,
    punctuated: String,
}

#[derive(Debug, Clone, PartialEq)]
struct Word {
    start: f64,
    end: f64,
    text: String,
}

fn progress(value: f64) {
    println!("PROGRESS {:.4}", value.clamp(0.0, 1.0));
    let _ = io::stdout().flush();
}

fn threads() -> i32 {
    let cpus = std::thread::available_parallelism()
        .map(|value| value.get())
        .unwrap_or(2);
    cpus.saturating_sub(1).clamp(1, 4) as i32
}

fn pcm_to_float(bytes: &[u8]) -> Vec<f32> {
    let count = bytes.len() / 2;
    let mut samples = Vec::with_capacity(count);
    for index in 0..count {
        let at = index * 2;
        let raw = i16::from_le_bytes([bytes[at], bytes[at + 1]]);
        samples.push(raw as f32 / 32768.0);
    }
    samples
}

fn read_full(file: &mut File, buf: &mut [u8]) -> io::Result<usize> {
    let mut filled = 0usize;
    while filled < buf.len() {
        match file.read(&mut buf[filled..]) {
            Ok(0) => break,
            Ok(count) => filled += count,
            Err(error) if error.kind() == io::ErrorKind::Interrupted => {}
            Err(error) => return Err(error),
        }
    }
    Ok(filled)
}

fn create_vad(model: &str) -> Result<VadGuard, String> {
    let model_c = CString::new(model).map_err(|_| "识别组件路径不正确".to_string())?;
    let provider = CString::new("cpu").map_err(|_| "识别组件暂时用不了".to_string())?;
    let config = sys::VadModelConfig {
        silero_vad: sys::SileroVadModelConfig {
            model: model_c.as_ptr(),
            threshold: 0.5,
            min_silence_duration: 0.15,
            min_speech_duration: 0.25,
            window_size: VAD_WINDOW as i32,
            max_speech_duration: 30.0,
        },
        sample_rate: SAMPLE_RATE_I32,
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
    let ptr = unsafe { sys::SherpaOnnxCreateVoiceActivityDetector(&config, VAD_BUFFER_SECONDS) };
    if ptr.is_null() {
        return Err("识别组件加载失败".into());
    }
    Ok(VadGuard(ptr))
}

fn create_recognizer(model: &str, tokens: &str) -> Result<RecognizerGuard, String> {
    let model_c = CString::new(model).map_err(|_| "识别组件路径不正确".to_string())?;
    let tokens_c = CString::new(tokens).map_err(|_| "识别组件路径不正确".to_string())?;
    let provider = CString::new("cpu").map_err(|_| "识别组件暂时用不了".to_string())?;
    let method = CString::new("greedy_search").map_err(|_| "识别组件暂时用不了".to_string())?;
    let empty = CString::new("").map_err(|_| "识别组件暂时用不了".to_string())?;
    let mut config: sys::OfflineRecognizerConfig = unsafe { std::mem::zeroed() };
    config.feat_config = sys::FeatureConfig {
        sample_rate: SAMPLE_RATE_I32,
        feature_dim: 80,
    };
    config.model_config.paraformer.model = model_c.as_ptr();
    config.model_config.tokens = tokens_c.as_ptr();
    config.model_config.num_threads = threads();
    config.model_config.debug = 0;
    config.model_config.provider = provider.as_ptr();
    config.model_config.model_type = empty.as_ptr();
    config.model_config.modeling_unit = empty.as_ptr();
    config.model_config.bpe_vocab = empty.as_ptr();
    config.model_config.telespeech_ctc = empty.as_ptr();
    config.lm_config.model = empty.as_ptr();
    config.hotwords_file = empty.as_ptr();
    config.rule_fsts = empty.as_ptr();
    config.rule_fars = empty.as_ptr();
    config.hr.dict_dir = empty.as_ptr();
    config.hr.lexicon = empty.as_ptr();
    config.hr.rule_fsts = empty.as_ptr();
    config.ctc_fst_decoder_config.graph = empty.as_ptr();
    config.decoding_method = method.as_ptr();
    config.max_active_paths = 4;
    config.hotwords_score = 1.5;
    config.blank_penalty = 0.0;
    let ptr = unsafe { sys::SherpaOnnxCreateOfflineRecognizer(&config) };
    if ptr.is_null() {
        return Err("识别组件加载失败".into());
    }
    Ok(RecognizerGuard(ptr))
}

fn create_punctuation(model: &str) -> Option<PunctuationGuard> {
    let model_c = CString::new(model).ok()?;
    let provider = CString::new("cpu").ok()?;
    let config = sys::OfflinePunctuationConfig {
        model: sys::OfflinePunctuationModelConfig {
            ct_transformer: model_c.as_ptr(),
            num_threads: threads(),
            debug: 0,
            provider: provider.as_ptr(),
        },
    };
    let ptr = unsafe { sys::SherpaOnnxCreateOfflinePunctuation(&config) };
    if ptr.is_null() {
        return None;
    }
    Some(PunctuationGuard(ptr))
}

fn drain_vad(vad: *const sys::VoiceActivityDetector, speech: &mut Vec<(i64, i64)>) {
    loop {
        let empty = unsafe { sys::SherpaOnnxVoiceActivityDetectorEmpty(vad) };
        if empty != 0 {
            break;
        }
        let segment = unsafe { sys::SherpaOnnxVoiceActivityDetectorFront(vad) };
        if segment.is_null() {
            break;
        }
        let start = unsafe { (*segment).start };
        let count = unsafe { (*segment).n };
        if count > 0 {
            speech.push((start, start + count as i64));
        }
        unsafe {
            sys::SherpaOnnxDestroySpeechSegment(segment);
            sys::SherpaOnnxVoiceActivityDetectorPop(vad);
        }
    }
}

/// 一步步喂 VAD，只记录说话段的起止采样位置（含停顿处分配的段）。
fn find_speech(file: &mut File, total_samples: i64, vad_model: &str) -> Result<Vec<(i64, i64)>, String> {
    let vad = create_vad(vad_model)?;
    let mut speech = Vec::new();
    let mut chunk = vec![0u8; SAMPLE_RATE * VAD_CHUNK_SECONDS * 2];
    let mut processed = 0i64;
    loop {
        let bytes = read_full(file, &mut chunk).map_err(|_| "无法读取解码后的音频".to_string())?;
        if bytes == 0 {
            break;
        }
        let samples = pcm_to_float(&chunk[..bytes]);
        let mut index = 0usize;
        while index < samples.len() {
            let end = (index + VAD_WINDOW).min(samples.len());
            let slice = &samples[index..end];
            unsafe {
                sys::SherpaOnnxVoiceActivityDetectorAcceptWaveform(
                    vad.0,
                    slice.as_ptr(),
                    slice.len() as i32,
                );
            }
            if unsafe { sys::SherpaOnnxVoiceActivityDetectorEmpty(vad.0) } == 0 {
                drain_vad(vad.0, &mut speech);
            }
            index = end;
        }
        processed += samples.len() as i64;
        progress(0.1 * processed as f64 / total_samples.max(1) as f64);
    }
    unsafe { sys::SherpaOnnxVoiceActivityDetectorFlush(vad.0) };
    drain_vad(vad.0, &mut speech);
    Ok(speech)
}

/// 间隔不超过 0.6 秒、连起来不超过 12 秒的相邻说话段合并成一段。
fn group_speech(speech: &[(i64, i64)]) -> Vec<(i64, i64)> {
    let gap = (GROUP_GAP * SAMPLE_RATE as f64) as i64;
    let max_len = (MAX_SEGMENT_SECONDS * SAMPLE_RATE as f64) as i64;
    let mut groups: Vec<(i64, i64)> = Vec::new();
    for &(start, end) in speech {
        if let Some(last) = groups.last_mut() {
            if start - last.1 <= gap && end - last.0 <= max_len {
                last.1 = end;
                continue;
            }
        }
        groups.push((start, end));
    }
    groups
}

/// 给每段左右多取一点上下文，不超过和相邻段间距的一半。
fn padded_range(groups: &[(i64, i64)], index: usize, total_samples: i64) -> (i64, i64) {
    let (start, end) = groups[index];
    let before = if index == 0 { start } else { start - groups[index - 1].1 };
    let after = if index + 1 < groups.len() {
        groups[index + 1].0 - end
    } else {
        total_samples - end
    };
    let from = start - PAD_SAMPLES.min((before / 2).max(0));
    let to = end + PAD_SAMPLES.min((after / 2).max(0));
    (from.max(0), to.min(total_samples))
}

/// 超长段在中间三分之一范围里最安静处（50ms 帧）切开，递归到都不超过 12 秒。
fn split_long(start_sample: i64, samples: &[f32]) -> Vec<(i64, Vec<f32>)> {
    if samples.len() as f64 / SAMPLE_RATE as f64 <= MAX_SEGMENT_SECONDS {
        return vec![(start_sample, samples.to_vec())];
    }
    let frame = SAMPLE_RATE / 20;
    let frames = samples.len() / frame;
    let mut best = frames / 3;
    let mut best_energy = f64::INFINITY;
    for k in (frames / 3)..(2 * frames / 3) {
        let mut sum = 0.0f64;
        for &value in &samples[k * frame..(k + 1) * frame] {
            sum += value as f64 * value as f64;
        }
        if sum < best_energy {
            best_energy = sum;
            best = k;
        }
    }
    let cut = (best * frame + frame / 2).clamp(1, samples.len() - 1);
    let mut out = split_long(start_sample, &samples[..cut]);
    out.extend(split_long(start_sample + cut as i64, &samples[cut..]));
    out
}

fn read_piece(file: &mut File, from: i64, to: i64) -> Result<Vec<f32>, String> {
    let count = (to - from).max(0) as usize;
    let mut bytes = vec![0u8; count * 2];
    file.seek(SeekFrom::Start(from as u64 * 2))
        .map_err(|_| "无法读取解码后的音频".to_string())?;
    file.read_exact(&mut bytes)
        .map_err(|_| "无法读取解码后的音频".to_string())?;
    Ok(pcm_to_float(&bytes))
}

fn json_string(text: &str) -> String {
    let mut out = String::with_capacity(text.len() + 2);
    out.push('"');
    for ch in text.chars() {
        match ch {
            '"' => out.push_str("\\\""),
            '\\' => out.push_str("\\\\"),
            '\n' => out.push_str("\\n"),
            '\r' => out.push_str("\\r"),
            '\t' => out.push_str("\\t"),
            c if (c as u32) < 0x20 => out.push_str(&format!("\\u{:04x}", c as u32)),
            c => out.push(c),
        }
    }
    out.push('"');
    out
}

fn parse_string_literal(chars: &[char], pos: &mut usize) -> Option<String> {
    if chars.get(*pos) != Some(&'"') {
        return None;
    }
    *pos += 1;
    let mut out = String::new();
    while *pos < chars.len() {
        let ch = chars[*pos];
        *pos += 1;
        match ch {
            '"' => return Some(out),
            '\\' => {
                let esc = *chars.get(*pos)?;
                *pos += 1;
                match esc {
                    '"' => out.push('"'),
                    '\\' => out.push('\\'),
                    '/' => out.push('/'),
                    'b' => out.push('\u{0008}'),
                    'f' => out.push('\u{000c}'),
                    'n' => out.push('\n'),
                    'r' => out.push('\r'),
                    't' => out.push('\t'),
                    'u' => {
                        let mut code = 0u32;
                        for _ in 0..4 {
                            let digit = chars.get(*pos)?.to_digit(16)?;
                            code = code * 16 + digit;
                            *pos += 1;
                        }
                        if (0xd800..=0xdbff).contains(&code) {
                            if chars.get(*pos) == Some(&'\\') && chars.get(*pos + 1) == Some(&'u') {
                                *pos += 2;
                                let mut low = 0u32;
                                for _ in 0..4 {
                                    let digit = chars.get(*pos)?.to_digit(16)?;
                                    low = low * 16 + digit;
                                    *pos += 1;
                                }
                                if (0xdc00..=0xdfff).contains(&low) {
                                    code = 0x10000 + ((code - 0xd800) << 10) + (low - 0xdc00);
                                }
                            }
                        }
                        out.push(char::from_u32(code).unwrap_or('\u{fffd}'));
                    }
                    _ => return None,
                }
            }
            c => out.push(c),
        }
    }
    None
}

fn skip_ws(chars: &[char], pos: &mut usize) {
    while *pos < chars.len() && chars[*pos].is_whitespace() {
        *pos += 1;
    }
}

fn skip_value(chars: &[char], pos: &mut usize) -> Option<()> {
    skip_ws(chars, pos);
    match *chars.get(*pos)? {
        '"' => {
            parse_string_literal(chars, pos)?;
            Some(())
        }
        '[' => {
            *pos += 1;
            skip_ws(chars, pos);
            if chars.get(*pos) == Some(&']') {
                *pos += 1;
                return Some(());
            }
            loop {
                skip_value(chars, pos)?;
                skip_ws(chars, pos);
                match *chars.get(*pos)? {
                    ',' => *pos += 1,
                    ']' => {
                        *pos += 1;
                        return Some(());
                    }
                    _ => return None,
                }
            }
        }
        '{' => {
            *pos += 1;
            skip_ws(chars, pos);
            if chars.get(*pos) == Some(&'}') {
                *pos += 1;
                return Some(());
            }
            loop {
                skip_ws(chars, pos);
                parse_string_literal(chars, pos)?;
                skip_ws(chars, pos);
                if *chars.get(*pos)? != ':' {
                    return None;
                }
                *pos += 1;
                skip_value(chars, pos)?;
                skip_ws(chars, pos);
                match *chars.get(*pos)? {
                    ',' => *pos += 1,
                    '}' => {
                        *pos += 1;
                        return Some(());
                    }
                    _ => return None,
                }
            }
        }
        _ => {
            while *pos < chars.len()
                && !matches!(chars[*pos], ',' | ']' | '}')
                && !chars[*pos].is_whitespace()
            {
                *pos += 1;
            }
            Some(())
        }
    }
}

fn parse_string_array(chars: &[char], pos: &mut usize) -> Option<Vec<String>> {
    let mut out = Vec::new();
    if chars.get(*pos) != Some(&'[') {
        skip_value(chars, pos)?;
        return Some(out);
    }
    *pos += 1;
    skip_ws(chars, pos);
    if chars.get(*pos) == Some(&']') {
        *pos += 1;
        return Some(out);
    }
    loop {
        skip_ws(chars, pos);
        if chars.get(*pos) == Some(&'"') {
            out.push(parse_string_literal(chars, pos)?);
        } else {
            skip_value(chars, pos)?;
        }
        skip_ws(chars, pos);
        match *chars.get(*pos)? {
            ',' => *pos += 1,
            ']' => {
                *pos += 1;
                return Some(out);
            }
            _ => return None,
        }
    }
}

fn parse_number_array(chars: &[char], pos: &mut usize) -> Option<Vec<f64>> {
    let mut out = Vec::new();
    if chars.get(*pos) != Some(&'[') {
        skip_value(chars, pos)?;
        return Some(out);
    }
    *pos += 1;
    skip_ws(chars, pos);
    if chars.get(*pos) == Some(&']') {
        *pos += 1;
        return Some(out);
    }
    loop {
        skip_ws(chars, pos);
        let start = *pos;
        while *pos < chars.len()
            && !matches!(chars[*pos], ',' | ']' | '}')
            && !chars[*pos].is_whitespace()
        {
            *pos += 1;
        }
        let text: String = chars[start..*pos].iter().collect();
        if let Ok(value) = text.parse::<f64>() {
            out.push(value);
        }
        skip_ws(chars, pos);
        match *chars.get(*pos)? {
            ',' => *pos += 1,
            ']' => {
                *pos += 1;
                return Some(out);
            }
            _ => return None,
        }
    }
}

/// 只取识别结果 JSON 顶层的 text / tokens / timestamps，忽略其它字段。
fn parse_stream_json(json: &str) -> Option<(String, Vec<String>, Vec<f64>)> {
    let chars: Vec<char> = json.chars().collect();
    let mut pos = 0usize;
    skip_ws(&chars, &mut pos);
    if chars.get(pos) != Some(&'{') {
        return None;
    }
    pos += 1;
    let mut text = String::new();
    let mut tokens = Vec::new();
    let mut timestamps = Vec::new();
    loop {
        skip_ws(&chars, &mut pos);
        if chars.get(pos) == Some(&'}') {
            break;
        }
        let key = parse_string_literal(&chars, &mut pos)?;
        skip_ws(&chars, &mut pos);
        if chars.get(pos) != Some(&':') {
            return None;
        }
        pos += 1;
        skip_ws(&chars, &mut pos);
        match key.as_str() {
            "text" => {
                if chars.get(pos) == Some(&'"') {
                    text = parse_string_literal(&chars, &mut pos)?;
                } else {
                    skip_value(&chars, &mut pos)?;
                }
            }
            "tokens" => tokens = parse_string_array(&chars, &mut pos)?,
            "timestamps" => timestamps = parse_number_array(&chars, &mut pos)?,
            _ => skip_value(&chars, &mut pos)?,
        }
        skip_ws(&chars, &mut pos);
        match chars.get(pos) {
            Some(',') => pos += 1,
            Some('}') => break,
            _ => return None,
        }
    }
    Some((text, tokens, timestamps))
}

fn recognize_piece(
    recognizer: *const sys::OfflineRecognizer,
    samples: &[f32],
) -> Result<(String, Vec<(String, f64)>), String> {
    let stream = unsafe { sys::SherpaOnnxCreateOfflineStream(recognizer) };
    if stream.is_null() {
        return Err("识别组件暂时用不了".into());
    }
    let outcome = (|| {
        unsafe {
            sys::SherpaOnnxAcceptWaveformOffline(
                stream,
                SAMPLE_RATE_I32,
                samples.as_ptr(),
                samples.len() as i32,
            );
            sys::SherpaOnnxDecodeOfflineStream(recognizer, stream);
        }
        let ptr = unsafe { sys::SherpaOnnxGetOfflineStreamResultAsJson(stream) };
        if ptr.is_null() {
            return Err("识别结果读不出来".into());
        }
        let json = unsafe { CStr::from_ptr(ptr) }.to_string_lossy().into_owned();
        unsafe { sys::SherpaOnnxDestroyOfflineStreamResultJson(ptr) };
        let (text, tokens, timestamps) =
            parse_stream_json(&json).ok_or_else(|| "识别结果读不出来".to_string())?;
        let pairs = if tokens.len() == timestamps.len() {
            tokens.into_iter().zip(timestamps).collect()
        } else {
            Vec::new()
        };
        Ok((text, pairs))
    })();
    unsafe { sys::SherpaOnnxDestroyOfflineStream(stream) };
    outcome
}

fn join_segments(raw: &[RawPiece], punct: Option<&PunctuationGuard>) -> Vec<Segment> {
    let mut segments = Vec::new();
    let mut index = 0usize;
    while index < raw.len() {
        let mut end = index + 1;
        let mut chars = raw[index].text.chars().count();
        while end < raw.len()
            && raw[end].start - raw[end - 1].end <= JOIN_GAP
            && chars + raw[end].text.chars().count() <= JOIN_CHARS
        {
            chars += raw[end].text.chars().count();
            end += 1;
        }
        let group = &raw[index..end];
        let joined = group
            .iter()
            .map(|piece| piece.text.as_str())
            .collect::<Vec<_>>()
            .join(" ");
        let punctuated = punct.and_then(|p| p.add(&joined)).unwrap_or_default();
        let tokens = group
            .iter()
            .flat_map(|piece| piece.tokens.iter().cloned())
            .collect();
        segments.push(Segment {
            end: group[group.len() - 1].end,
            tokens,
            punctuated,
        });
        index = end;
    }
    segments
}

/// 一段的 token → 词：拼回 `@@` 分片、算每个词的结束时间。
fn words_of_segment(tokens: &[Token], segment_end: f64) -> Vec<Word> {
    let mut raw: Vec<(String, f64)> = Vec::new();
    let mut pending: Option<(String, f64)> = None;
    for token in tokens {
        let mut text = token.text.trim().to_string();
        if text.is_empty() {
            continue;
        }
        let cont = text.ends_with("@@");
        if cont {
            text.truncate(text.len().saturating_sub(2));
        }
        if let Some((mut joined, start)) = pending.take() {
            joined.push_str(&text);
            if cont {
                pending = Some((joined, start));
            } else {
                raw.push((joined, start));
            }
            continue;
        }
        if cont {
            pending = Some((text, token.start));
        } else {
            raw.push((text, token.start));
        }
    }
    if let Some((joined, start)) = pending {
        raw.push((joined, start));
    }
    let mut words = Vec::with_capacity(raw.len());
    for index in 0..raw.len() {
        let (text, start) = raw[index].clone();
        let next = if index + 1 < raw.len() {
            raw[index + 1].1
        } else {
            segment_end
        };
        let end = start.max(next.min(start + MAX_WORD_SECONDS));
        words.push(Word { start, end, text });
    }
    words
}

fn output_json(segments: &[Segment]) -> String {
    let mut out = String::from("{\"lines\":[");
    let mut first_line = true;
    for segment in segments {
        let words = words_of_segment(&segment.tokens, segment.end);
        if words.is_empty() {
            continue;
        }
        if !first_line {
            out.push(',');
        }
        first_line = false;
        out.push('{');
        if !segment.punctuated.is_empty() {
            out.push_str("\"text\":");
            out.push_str(&json_string(&segment.punctuated));
            out.push(',');
        }
        out.push_str("\"words\":[");
        for (index, word) in words.iter().enumerate() {
            if index > 0 {
                out.push(',');
            }
            out.push_str(&format!(
                "{{\"start\":{:.4},\"end\":{:.4},\"text\":{}}}",
                word.start.max(0.0),
                word.end.max(0.0),
                json_string(&word.text)
            ));
        }
        out.push_str("]}");
    }
    out.push_str("]}");
    out
}

pub fn run(args: &[String]) -> ExitCode {
    if args.len() != 7 {
        eprintln!("参数不正确");
        return ExitCode::from(2);
    }
    match process(
        &args[0], &args[1], &args[2], &args[3], &args[5], &args[6],
    ) {
        Ok(()) => ExitCode::SUCCESS,
        Err(message) => {
            eprintln!("{message}");
            ExitCode::from(1)
        }
    }
}

fn process(
    pcm: &str,
    model: &str,
    tokens: &str,
    punct_model: &str,
    vad_model: &str,
    output: &str,
) -> Result<(), String> {
    let mut file = File::open(pcm).map_err(|_| "无法读取解码后的音频".to_string())?;
    let total_bytes = file
        .metadata()
        .map_err(|_| "无法读取解码后的音频".to_string())?
        .len() as i64;
    let total_samples = total_bytes / 2;
    if total_samples == 0 {
        progress(1.0);
        let json = "{\"lines\":[]}";
        fs::write(output, json).map_err(|_| "无法保存识别结果".to_string())?;
        return Ok(());
    }

    let speech = find_speech(&mut file, total_samples, vad_model)?;
    let groups = group_speech(&speech);
    let recognizer = create_recognizer(model, tokens)?;
    let punctuation = create_punctuation(punct_model);
    let speech_samples: i64 = groups.iter().map(|(start, end)| end - start).sum();
    let mut raw: Vec<RawPiece> = Vec::new();
    let mut decoded = 0i64;

    for (index, &(group_start, group_end)) in groups.iter().enumerate() {
        let (from, to) = padded_range(&groups, index, total_samples);
        let samples = read_piece(&mut file, from, to)?;
        for (offset_samples, piece) in split_long(from, &samples) {
            let (text, pairs) = recognize_piece(recognizer.0, &piece)?;
            let trimmed = text.trim();
            if trimmed.is_empty() {
                continue;
            }
            let offset = offset_samples as f64 / SAMPLE_RATE as f64;
            let end = offset + piece.len() as f64 / SAMPLE_RATE as f64;
            let piece_tokens = pairs
                .into_iter()
                .map(|(token, timestamp)| Token {
                    text: token,
                    start: offset + timestamp,
                })
                .collect();
            raw.push(RawPiece {
                start: offset,
                end,
                text: trimmed.to_string(),
                tokens: piece_tokens,
            });
        }
        decoded += group_end - group_start;
        progress(0.1 + 0.9 * decoded as f64 / speech_samples.max(1) as f64);
    }

    let segments = join_segments(&raw, punctuation.as_ref());
    let json = output_json(&segments);
    fs::write(output, json).map_err(|_| "无法保存识别结果".to_string())?;
    progress(1.0);
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn pcm_to_float_converts_little_endian_s16() {
        let bytes = [0x00, 0x40, 0x00, 0xc0, 0x01];
        let samples = pcm_to_float(&bytes);
        assert_eq!(samples.len(), 2);
        assert!(samples[0] > 0.49 && samples[0] < 0.51);
        assert!(samples[1] > -0.51 && samples[1] < -0.49);
    }

    #[test]
    fn group_speech_merges_short_gaps_and_splits_long_runs() {
        let gap = (GROUP_GAP * SAMPLE_RATE as f64) as i64;
        let groups = group_speech(&[(0, 1000), (1000 + gap, 3000), (3000 + gap * 5, 9000)]);
        assert_eq!(groups.len(), 2);
        assert_eq!(groups[0], (0, 3000));
        assert_eq!(groups[1], (3000 + gap * 5, 9000));
    }

    #[test]
    fn padded_range_keeps_half_of_neighbor_gap_up_to_tenth_second() {
        let groups = [(1600, 17_600), (18_200, 34_200)];
        assert_eq!(padded_range(&groups, 0, 40_000), (800, 17_900));
        assert_eq!(padded_range(&groups, 1, 40_000), (17_900, 35_800));
    }

    #[test]
    fn split_long_splits_pieces_without_changing_coverage() {
        let len = SAMPLE_RATE * 25;
        let samples = vec![0.1f32; len];
        let pieces = split_long(SAMPLE_RATE as i64, &samples);
        assert!(pieces.len() >= 3);
        let mut total = 0usize;
        let mut next_start = SAMPLE_RATE as i64;
        for (start, piece) in pieces {
            assert_eq!(start, next_start);
            assert!(piece.len() as f64 / SAMPLE_RATE as f64 <= MAX_SEGMENT_SECONDS + 1e-9);
            total += piece.len();
            next_start += piece.len() as i64;
        }
        assert_eq!(total, len);
    }

    #[test]
    fn parse_stream_json_reads_text_tokens_and_timestamps() {
        let json = r#"{"text":"你好","tokens":["\u4f60","\u597d"],"timestamps":[0.25,0.5],"lang":"zh","words":[]}"#;
        let (text, tokens, timestamps) = parse_stream_json(json).unwrap();
        assert_eq!(text, "你好");
        assert_eq!(tokens, vec!["你", "好"]);
        assert_eq!(timestamps, vec![0.25, 0.5]);
    }

    #[test]
    fn words_of_segment_joins_continuation_tokens_and_clamps_end() {
        let tokens = vec![
            Token { text: "de@@".into(), start: 1.0 },
            Token { text: "ep".into(), start: 1.1 },
            Token { text: "好".into(), start: 2.0 },
        ];
        let words = words_of_segment(&tokens, 3.5);
        assert_eq!(words.len(), 2);
        assert_eq!(words[0].text, "deep");
        assert!((words[0].end - 1.6).abs() < 1e-9);
        assert_eq!(words[1].text, "好");
        assert!((words[1].end - 2.6).abs() < 1e-9);
    }

    #[test]
    fn output_json_escapes_words_and_keeps_empty_lines() {
        let segments = vec![Segment {
            end: 1.0,
            tokens: vec![Token { text: "a\"b".into(), start: 0.1 }],
            punctuated: "a\"b。".into(),
        }];
        let json = output_json(&segments);
        assert!(json.contains(r#""lines":[{"text":"a\"b。","words":"#));
        assert!(json.contains(r#"{"start":0.1000,"end":0.7000,"text":"a\"b"}"#));
    }
}
