#include "media_probe.h"

#include <cctype>
#include <cmath>
#include <cstdio>
#include <cstdlib>
#include <set>
#include <string>
#include <vector>

namespace {
struct Captured {
  bool hasInput = false;
  bool hasVideo = false;
  bool fullChroma = false;
  bool matrixKnown = false;
  bool quarterTurn = false;
  int width = 0, height = 0;
  double fileDuration = 0;
  double fps = 30;
};

bool isWord(char c) {
  const unsigned char u = static_cast<unsigned char>(c);
  return std::isalnum(u) || c == '_';
}

std::string trim(const std::string& s) {
  size_t a = 0, b = s.size();
  while (a < b && std::isspace(static_cast<unsigned char>(s[a]))) a++;
  while (b > a && std::isspace(static_cast<unsigned char>(s[b - 1]))) b--;
  return s.substr(a, b - a);
}

std::string lower(std::string s) {
  for (char& c : s) c = static_cast<char>(c >= 'A' && c <= 'Z' ? c + 32 : c);
  return s;
}

std::vector<std::string> splitFields(const std::string& s) {
  std::vector<std::string> out;
  int depth = 0;
  size_t start = 0;
  for (size_t i = 0; i < s.size(); i++) {
    const char c = s[i];
    if (c == '(') {
      depth++;
    } else if (c == ')') {
      if (depth > 0) depth--;
    } else if (c == ',' && depth == 0) {
      out.push_back(s.substr(start, i - start));
      start = i + 1;
    }
  }
  out.push_back(s.substr(start));
  return out;
}

bool parseDigits(const std::string& s, size_t from, size_t to, int& out) {
  if (from >= to || to - from > 6) return false;
  int v = 0;
  for (size_t i = from; i < to; i++) {
    if (!std::isdigit(static_cast<unsigned char>(s[i]))) return false;
    v = v * 10 + (s[i] - '0');
  }
  out = v;
  return true;
}

struct FoundRes {
  size_t pos = 0;
  int w = 0, h = 0;
};

bool findResolution(const std::string& s, FoundRes& out) {
  for (size_t i = 1; i + 1 < s.size(); i++) {
    if (s[i] != 'x') continue;
    size_t a = i, b = i + 1;
    while (a > 0 && std::isdigit(static_cast<unsigned char>(s[a - 1]))) a--;
    while (b < s.size() && std::isdigit(static_cast<unsigned char>(s[b]))) b++;
    if (a == i || b == i + 1) continue;
    if (a > 0 && isWord(s[a - 1])) continue;
    if (b < s.size() && isWord(s[b])) continue;
    int w = 0, h = 0;
    if (!parseDigits(s, a, i, w) || !parseDigits(s, i + 1, b, h)) continue;
    if (w < 2 || h < 2) continue;
    out = {a, w, h};
    return true;
  }
  return false;
}

bool parseDuration(const std::string& line, double& out) {
  size_t p = line.find("Duration:");
  if (p == std::string::npos) return false;
  p += 9;
  while (p < line.size() && std::isspace(static_cast<unsigned char>(line[p]))) p++;
  if (line.compare(p, 3, "N/A") == 0) return false;
  int hh = -1, mm = -1;
  double ss = 0;
  if (std::sscanf(line.c_str() + p, "%d:%d:%lf", &hh, &mm, &ss) != 3) return false;
  if (hh < 0 || mm < 0 || ss < 0) return false;
  const double d = hh * 3600.0 + mm * 60.0 + ss;
  if (!(d > 0)) return false;
  out = d;
  return true;
}

double parseFps(const std::vector<std::string>& fields) {
  for (const std::string& field : fields) {
    if (field.find("fps") == std::string::npos) continue;
    const char* p = field.c_str();
    while (*p && std::isspace(static_cast<unsigned char>(*p))) p++;
    char* end = nullptr;
    const double v = std::strtod(p, &end);
    if (end != p && v > 0 && v <= 100000) return v;
  }
  return 30;
}

bool knownMatrix(const std::string& token) {
  static const std::set<std::string> names = {
      "bt709", "bt601", "bt470bg", "bt470m", "smpte170m", "smpte240m", "fcc", "bt2020",
      "bt2020nc", "bt2020c", "smpte2085", "chroma-derived-nc", "chroma-derived-c", "ictcp", "ipt",
      "ycgco", "gbr"};
  return names.count(token) > 0;
}

void parseVideoLine(const std::string& body, Captured& cap) {
  FoundRes res;
  if (!findResolution(body, res)) return;
  cap.width = res.w;
  cap.height = res.h;
  cap.hasVideo = true;

  const std::vector<std::string> prefix = splitFields(body.substr(0, res.pos));
  const std::string field = trim(prefix.size() >= 2 ? prefix[1] : prefix.empty() ? "" : prefix[0]);
  const size_t open = field.find('(');
  const std::string pixFmt = lower(trim(field.substr(0, open == std::string::npos ? field.size() : open)));
  cap.fullChroma = pixFmt.find("444") != std::string::npos || pixFmt.rfind("gbr", 0) == 0 ||
                   pixFmt.find("rgb") != std::string::npos || pixFmt.find("bgr") != std::string::npos;

  if (open != std::string::npos) {
    const size_t close = field.find(')', open + 1);
    const std::string inner = field.substr(open + 1, close == std::string::npos ? std::string::npos : close - open - 1);
    std::string token;
    auto check = [&] {
      const std::string name = lower(trim(token));
      if (!name.empty() && knownMatrix(name)) cap.matrixKnown = true;
      token.clear();
    };
    for (char c : inner) {
      if (c == ',' || c == '/') check();
      else token += c;
    }
    check();
  }
  cap.fps = parseFps(splitFields(body));
}

bool quarter(double v) {
  return std::abs(std::abs(std::fmod(v, 180.0)) - 90.0) < 1.0;
}

void parseRotation(const std::string& line, Captured& cap) {
  if (cap.quarterTurn) return;
  for (size_t p = line.find("rotate"); p != std::string::npos; p = line.find("rotate", p + 6)) {
    if (p > 0 && isWord(line[p - 1])) continue;
    size_t k = p + 6;
    if (k < line.size() && isWord(line[k])) continue;
    while (k < line.size() && std::isspace(static_cast<unsigned char>(line[k]))) k++;
    if (k >= line.size() || line[k] != ':') continue;
    k++;
    while (k < line.size() && std::isspace(static_cast<unsigned char>(line[k]))) k++;
    char* end = nullptr;
    const double v = std::strtod(line.c_str() + k, &end);
    if (end != line.c_str() + k && quarter(v)) {
      cap.quarterTurn = true;
      return;
    }
  }
  const std::string needle = "rotation of";
  const size_t p = line.find(needle);
  if (p != std::string::npos) {
    size_t k = p + needle.size();
    while (k < line.size() && std::isspace(static_cast<unsigned char>(line[k]))) k++;
    char* end = nullptr;
    const double v = std::strtod(line.c_str() + k, &end);
    if (end != line.c_str() + k && quarter(v)) cap.quarterTurn = true;
  }
}
}  // namespace

VideoInfo probeVideoWithFfmpeg(const std::string& ffmpeg, const std::string& path) {
  Captured cap;
  Child c(ffmpeg, {"-hide_banner", "-nostdin", "-loglevel", "info", "-i", path}, false, false,
          [&cap](const std::string& line) {
            if (line.find("Input #") != std::string::npos) cap.hasInput = true;
            double d = 0;
            if (cap.fileDuration <= 0 && parseDuration(line, d)) cap.fileDuration = d;
            parseRotation(line, cap);
            if (!cap.hasVideo) {
              const size_t stream = line.find("Stream #");
              const size_t video = stream == std::string::npos ? std::string::npos : line.find("Video:", stream);
              if (video != std::string::npos) parseVideoLine(line.substr(video + 6), cap);
            }
          });
  c.wait();
  if (!cap.hasVideo) {
    if (cap.hasInput) throw UsageError{"这个文件里没有画面：" + path};
    throw UsageError{"读不了这个视频：" + path};
  }
  VideoInfo r;
  r.w = cap.width;
  r.h = cap.height;
  if (cap.quarterTurn) std::swap(r.w, r.h);
  r.fileDuration = cap.fileDuration;
  r.duration = 0;
  r.fps = cap.fps > 0 ? cap.fps : 30;
  r.fullChroma = cap.fullChroma;
  if (!cap.matrixKnown) r.inMatrix = r.h >= 720 || r.w >= 1280 ? "bt709" : "bt601";
  return r;
}
