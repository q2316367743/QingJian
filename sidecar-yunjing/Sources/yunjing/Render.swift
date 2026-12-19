import Accelerate
import AVFoundation
import AppKit
import CoreMedia
import CoreVideo
import ImageIO
import Metal
import SceneKit

/// 一帧叠 samples 次：每次镜头在光圈上挪一点（景深）、时间在快门里挪一点（运动模糊），平均起来。
final class Renderer {
    let stage: Stage
    let W: Int, H: Int
    let samples: Int
    private let renderer: SCNRenderer
    private var acc: [Float]
    private var tmp: [Float]
    private var px: [UInt8]

    init(stage: Stage, width: Int, height: Int, samples: Int) throws {
        guard let device = MTLCreateSystemDefaultDevice() else { throw UsageError("这台电脑的显卡用不了 Metal，没法渲染 3D") }
        self.stage = stage
        W = width
        H = height
        self.samples = max(1, samples)
        renderer = SCNRenderer(device: device, options: nil)
        renderer.scene = stage.scene
        renderer.pointOfView = stage.camNode
        renderer.autoenablesDefaultLighting = false
        acc = [Float](repeating: 0, count: W * H * 4)
        tmp = acc
        px = [UInt8](repeating: 0, count: W * H * 4)
    }

    /// 渲出第 t 秒这一帧，返回 RGBA（不预乘）。
    func frame(_ t: Double, fps: Int) -> [UInt8] {
        vDSP_vclr(&acc, 1, vDSP_Length(acc.count))
        let shutter = 0.5 / Double(fps)
        for s in 0..<samples {
            let ts = t + ((Double(s) + 0.5) / Double(samples) - 0.5) * shutter
            let lens = stage.update(ts)
            // 光圈上均匀撒点（向日葵排法）
            let r = samples == 1 ? 0 : sqrt((Double(s) + 0.5) / Double(samples))
            let a = Double(s) * 2.39996323
            stage.place(lens, ax: r * cos(a), ay: r * sin(a))
            let img = renderer.snapshot(atTime: 0, with: CGSize(width: W, height: H), antialiasingMode: .multisampling4X)
            guard let cg = img.cgImage(forProposedRect: nil, context: nil, hints: nil) else { continue }
            px.withUnsafeMutableBytes { raw in
                // 用渲染结果自己的色彩空间画，不做转换（转换会把暗部压黑）
                let cs = cg.colorSpace.flatMap { $0.model == .rgb ? $0 : nil } ?? CGColorSpace(name: CGColorSpace.sRGB)!
                let ctx = CGContext(data: raw.baseAddress, width: W, height: H, bitsPerComponent: 8, bytesPerRow: W * 4,
                                    space: cs, bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue)!
                ctx.clear(CGRect(x: 0, y: 0, width: W, height: H))
                ctx.draw(cg, in: CGRect(x: 0, y: 0, width: W, height: H))
            }
            vDSP_vfltu8(px, 1, &tmp, 1, vDSP_Length(px.count))
            vDSP_vadd(acc, 1, tmp, 1, &acc, 1, vDSP_Length(acc.count))
        }
        var k = 1 / Float(samples)
        vDSP_vsmul(acc, 1, &k, &acc, 1, vDSP_Length(acc.count))
        var out = [UInt8](repeating: 0, count: W * H * 4)
        // 预乘 → 不预乘（透明背景要用）
        for i in stride(from: 0, to: acc.count, by: 4) {
            let a = acc[i + 3]
            let inv: Float = a > 0.5 ? 255 / a : 0
            out[i] = UInt8(min(255, (acc[i] * inv).rounded()))
            out[i + 1] = UInt8(min(255, (acc[i + 1] * inv).rounded()))
            out[i + 2] = UInt8(min(255, (acc[i + 2] * inv).rounded()))
            out[i + 3] = UInt8(min(255, a.rounded()))
        }
        return out
    }
}

/// 用 AVFoundation 直接写文件，不再依赖 ffmpeg：
/// 透明背景出 ProRes 4444 的 .mov（带透明通道），否则 H.264 的 .mp4（bt709 色彩标签）。
final class Encoder {
    private let writer: AVAssetWriter
    private let input: AVAssetWriterInput
    private let adaptor: AVAssetWriterInputPixelBufferAdaptor
    private let W: Int, H: Int
    private let fps: Int
    private var frameIndex = 0
    private var finished = false
    private var writeError: Error?

    init(out: String, width: Int, height: Int, fps: Int, alpha: Bool) throws {
        W = width
        H = height
        self.fps = max(1, fps)
        let url = URL(fileURLWithPath: out)
        let dir = url.deletingLastPathComponent()
        do {
            try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
            try? FileManager.default.removeItem(at: url)
            let createdWriter = try AVAssetWriter(outputURL: url, fileType: alpha ? .mov : .mp4)

            let compression: [String: Any]
            if alpha {
                // ProRes 4444 不支持码率等压缩属性，保留透明通道由编码器自行控制质量
                compression = [:]
            } else {
                compression = [
                    AVVideoAverageBitRateKey: max(2_000_000, width * height * self.fps / 3),
                    AVVideoProfileLevelKey: AVVideoProfileLevelH264HighAutoLevel,
                    AVVideoExpectedSourceFrameRateKey: self.fps,
                    AVVideoMaxKeyFrameIntervalKey: self.fps * 2
                ]
            }
            var settings: [String: Any] = [
                AVVideoCodecKey: alpha ? AVVideoCodecType.proRes4444 : AVVideoCodecType.h264,
                AVVideoWidthKey: width,
                AVVideoHeightKey: height,
                AVVideoCompressionPropertiesKey: compression
            ]
            if !alpha {
                settings[AVVideoColorPropertiesKey] = [
                    AVVideoColorPrimariesKey: AVVideoColorPrimaries_ITU_R_709_2,
                    AVVideoTransferFunctionKey: AVVideoTransferFunction_ITU_R_709_2,
                    AVVideoYCbCrMatrixKey: AVVideoYCbCrMatrix_ITU_R_709_2
                ]
            }
            let videoInput = AVAssetWriterInput(mediaType: .video, outputSettings: settings)
            videoInput.expectsMediaDataInRealTime = false
            let bufferAttrs: [String: Any] = [
                kCVPixelBufferPixelFormatTypeKey as String: kCVPixelFormatType_32BGRA,
                kCVPixelBufferWidthKey as String: width,
                kCVPixelBufferHeightKey as String: height,
                kCVPixelBufferCGImageCompatibilityKey as String: true,
                kCVPixelBufferCGBitmapContextCompatibilityKey as String: true,
                kCVPixelBufferMetalCompatibilityKey as String: true
            ]
            let createdAdaptor = AVAssetWriterInputPixelBufferAdaptor(assetWriterInput: videoInput, sourcePixelBufferAttributes: bufferAttrs)
            guard createdWriter.canAdd(videoInput) else { throw UsageError("这个尺寸出不了片，请换小一点再试。") }
            createdWriter.add(videoInput)
            guard createdWriter.startWriting() else {
                throw UsageError("编码失败：\(createdWriter.error?.localizedDescription ?? "未知错误")")
            }
            createdWriter.startSession(atSourceTime: .zero)
            writer = createdWriter
            input = videoInput
            adaptor = createdAdaptor
        } catch let error as UsageError {
            throw error
        } catch {
            // 初始化失败的 NSError 常带英文与路径：统一包成中文结论，由 core 映射磁盘提示
            throw UsageError("编码失败：\(error.localizedDescription)")
        }
    }

    /// 写入一帧 RGBA（不预乘）；像素缓冲按 32BGRA 交给编码器。
    func write(_ rgba: [UInt8]) {
        guard !finished, writeError == nil else { return }
        while !input.isReadyForMoreMediaData {
            if writer.status == .failed {
                writeError = UsageError("编码失败：\(writer.error?.localizedDescription ?? "未知错误")")
                return
            }
            Thread.sleep(forTimeInterval: 0.003)
        }
        guard let pool = adaptor.pixelBufferPool else {
            writeError = UsageError("编码失败：像素缓冲不可用")
            return
        }
        var created: CVPixelBuffer?
        guard CVPixelBufferPoolCreatePixelBuffer(kCFAllocatorDefault, pool, &created) == kCVReturnSuccess,
              let buffer = created else {
            writeError = UsageError("编码失败：像素缓冲不可用")
            return
        }
        CVPixelBufferLockBaseAddress(buffer, [])
        if let dstBase = CVPixelBufferGetBaseAddress(buffer) {
            let stride = CVPixelBufferGetBytesPerRow(buffer)
            rgba.withUnsafeBytes { raw in
                if let srcBase = raw.baseAddress {
                    var src = vImage_Buffer(data: UnsafeMutableRawPointer(mutating: srcBase), height: vImagePixelCount(H),
                                            width: vImagePixelCount(W), rowBytes: W * 4)
                    var dst = vImage_Buffer(data: dstBase, height: vImagePixelCount(H),
                                            width: vImagePixelCount(W), rowBytes: stride)
                    // RGBA → BGRA：R 与 B 对调，A 保持最后
                    _ = vImagePermuteChannels_ARGB8888(&src, &dst, [2, 1, 0, 3], vImage_Flags(kvImageNoFlags))
                }
            }
        }
        CVPixelBufferUnlockBaseAddress(buffer, [])
        let pts = CMTime(value: CMTimeValue(frameIndex), timescale: CMTimeScale(fps))
        if !adaptor.append(buffer, withPresentationTime: pts) {
            writeError = UsageError("编码失败：\(writer.error?.localizedDescription ?? "写入帧失败")")
            return
        }
        frameIndex += 1
    }

    func finish() throws {
        guard !finished else { return }
        finished = true
        if let error = writeError { throw error }
        input.markAsFinished()
        let sem = DispatchSemaphore(value: 0)
        writer.finishWriting { sem.signal() }
        sem.wait()
        if writer.status != .completed {
            throw UsageError("编码失败：\(writer.error?.localizedDescription ?? "未知错误")")
        }
    }
}
