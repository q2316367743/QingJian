#pragma once
#include "media.h"

/// 没有 ffprobe 时用 ffmpeg -i 的日志读取视频信息；duration 留给扫描按最后帧补全。
VideoInfo probeVideoWithFfmpeg(const std::string& ffmpeg, const std::string& path);
