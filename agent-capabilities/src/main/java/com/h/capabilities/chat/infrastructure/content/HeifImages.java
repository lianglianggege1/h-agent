package com.h.capabilities.chat.infrastructure.content;

import com.h.capabilities.chat.application.reference.ResolvedReferenceImage;

import javax.imageio.ImageIO;
import javax.imageio.stream.MemoryCacheImageInputStream;
import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.concurrent.TimeUnit;

/** 只转换提交给模型的副本。先合成 HEIF 分块，再从 JPEG 读取整图尺寸。 */
public final class HeifImages {
    private static final int MAX_BYTES = 30 * 1024 * 1024;

    private HeifImages() {}

    public static ResolvedReferenceImage reference(String resourceId, java.io.InputStream source) throws IOException {
        return reference(resourceId, source.readNBytes(MAX_BYTES + 1));
    }

    public static ResolvedReferenceImage reference(String resourceId, byte[] source) {
        byte[] jpeg = toJpeg(source);
        try (var input = new MemoryCacheImageInputStream(new ByteArrayInputStream(jpeg))) {
            var reader = ImageIO.getImageReadersByFormatName("JPEG").next();
            try {
                reader.setInput(input);
                return new ResolvedReferenceImage(resourceId, "image/jpeg", jpeg, jpeg.length,
                        reader.getWidth(0), reader.getHeight(0));
            } finally {
                reader.dispose();
            }
        } catch (IOException e) {
            throw new IllegalArgumentException("无法读取 HEIC/HEIF 图片尺寸", e);
        }
    }

    public static byte[] toJpeg(byte[] source) {
        if (source.length > MAX_BYTES) throw new IllegalArgumentException("HEIC/HEIF 图片不能超过 30MB");
        if (!ResourceContentInspector.isHeif(ResourceContentInspector.detectBinarySignature(source))) {
            throw new IllegalArgumentException("文件内容与 HEIC/HEIF 格式不符");
        }
        Path input = null, output = null;
        Process process = null;
        try {
            input = Files.createTempFile("h-agent-photo-", ".heic");
            output = Files.createTempFile("h-agent-photo-", ".jpg");
            Files.write(input, source);
            process = new ProcessBuilder("ffmpeg", "-nostdin", "-v", "error", "-y",
                    "-protocol_whitelist", "file", "-f", "mov", "-max_pixels", "64000000",
                    "-i", input.toString(), "-frames:v", "1", "-q:v", "2", "-map_metadata", "-1",
                    output.toString())
                    .redirectOutput(ProcessBuilder.Redirect.DISCARD)
                    .redirectError(ProcessBuilder.Redirect.DISCARD)
                    .start();
            if (!process.waitFor(15, TimeUnit.SECONDS)) {
                throw new IllegalStateException("HEIC/HEIF 图片转换超时，请缩小图片后重试");
            }
            long size = Files.size(output);
            if (process.exitValue() != 0 || size == 0) {
                throw new IllegalArgumentException("无法解码 HEIC/HEIF 图片，请检查图片或改用 JPG");
            }
            if (size > MAX_BYTES) throw new IllegalArgumentException("转换后的图片超过 30MB，请缩小图片后重试");
            return Files.readAllBytes(output);
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            throw new IllegalStateException("HEIC/HEIF 图片转换已中断", e);
        } catch (IOException e) {
            throw new IllegalStateException("HEIC/HEIF 转换不可用，请检查服务器上的 FFmpeg 和临时目录", e);
        } finally {
            if (process != null && process.isAlive()) process.destroyForcibly();
            delete(input);
            delete(output);
        }
    }

    private static void delete(Path path) {
        if (path == null) return;
        try {
            Files.deleteIfExists(path);
        } catch (IOException e) {
            path.toFile().deleteOnExit();
        }
    }
}
