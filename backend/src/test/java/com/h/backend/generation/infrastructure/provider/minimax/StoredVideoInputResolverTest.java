package com.h.backend.generation.infrastructure.provider.minimax;

import com.h.capabilities.generation.infrastructure.provider.minimax.FfprobeMediaValidator;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

import com.h.backend.chat.application.impl.ChatReferenceImageResolver;
import com.h.capabilities.chat.infrastructure.content.HeifImages;
import com.h.capabilities.seam.matrix.MatrixReferenceImageResolver;
import com.h.capabilities.seam.matrix.MatrixVideoInputResolver;
import com.h.matrixteam.MatrixClient;
import com.h.backend.chat.infrastructure.persistence.entity.ChatMessageResourceEntity;
import com.h.backend.chat.infrastructure.persistence.mapper.ChatMessageResourceMapper;
import com.h.backend.chat.infrastructure.storage.*;
import com.h.capabilities.chat.infrastructure.storage.*;
import com.h.capabilities.generation.domain.model.VideoV2Spec;
import com.h.capabilities.generation.infrastructure.config.GenerationProperties;

import org.junit.jupiter.api.Assumptions;
import org.junit.jupiter.api.Test;

import tools.jackson.databind.ObjectMapper;

import java.awt.image.BufferedImage;
import java.io.*;
import java.nio.file.Files;
import java.util.List;
import java.util.concurrent.TimeUnit;

import javax.imageio.ImageIO;

class StoredVideoInputResolverTest {
    @Test
    void rejectsAVideoAsAnImageFrameBeforeReadingTheFile() {
        var rows = mock(ChatMessageResourceMapper.class);
        var storage = mock(ResourceStorage.class);
        var validator = mock(FfprobeMediaValidator.class);
        var clip = new ChatMessageResourceEntity();
        clip.setUserId(1L);
        clip.setMimeType("video/mp4");
        when(rows.selectByResourceId("clip")).thenReturn(clip);
        var resolver = new StoredVideoInputResolver(rows, storage, validator);

        var spec = VideoV2Spec.defaults("generation", "test", null, 6, null, null,
                List.of(new VideoV2Spec.Input("clip", "first_frame")));
        assertThrows(IllegalArgumentException.class, () -> resolver.resolve(1L, spec));
        verifyNoInteractions(storage, validator);
    }

    @Test
    void acceptsDocumented362FrameBaseVideoAndRetainsOriginalImage() throws Exception {
        try {
            Assumptions.assumeTrue(
                    new ProcessBuilder("ffmpeg", "-version")
                                    .redirectOutput(ProcessBuilder.Redirect.DISCARD)
                                    .start()
                                    .waitFor()
                            == 0);
        } catch (IOException e) {
            Assumptions.abort("ffmpeg not installed");
        }
        var file = Files.createTempFile("h-agent-h3-base-fixture-", ".mp4");
        byte[] video;
        try {
            var process =
                    new ProcessBuilder(
                                    "ffmpeg",
                                    "-v",
                                    "error",
                                    "-y",
                                    "-f",
                                    "lavfi",
                                    "-i",
                                    "color=c=blue:s=768x768:r=24",
                                    "-f",
                                    "lavfi",
                                    "-i",
                                    "anullsrc=r=48000:cl=stereo",
                                    "-frames:v",
                                    "362",
                                    "-t",
                                    "15.083333",
                                    "-c:v",
                                    "libx264",
                                    "-preset",
                                    "ultrafast",
                                    "-pix_fmt",
                                    "yuv420p",
                                    "-c:a",
                                    "aac",
                                    file.toString())
                            .redirectError(ProcessBuilder.Redirect.INHERIT)
                            .start();
            try {
                assertTrue(process.waitFor(30, TimeUnit.SECONDS));
                assertEquals(0, process.exitValue());
            } finally {
                if (process.isAlive()) process.destroyForcibly();
            }
            video = Files.readAllBytes(file);
        } finally {
            Files.deleteIfExists(file);
        }
        var pngOutput = new ByteArrayOutputStream();
        ImageIO.write(new BufferedImage(512, 512, BufferedImage.TYPE_INT_RGB), "png", pngOutput);
        byte[] png = pngOutput.toByteArray();
        var rows = mock(ChatMessageResourceMapper.class);
        var storage = mock(ResourceStorage.class);
        for (String id : List.of("original", "base")) {
            var row = new ChatMessageResourceEntity();
            row.setUserId(1L);
            row.setStorageKey(id);
            row.setMimeType(id.equals("base") ? "video/mp4" : "image/png");
            when(rows.selectByResourceId(id)).thenReturn(row);
        }
        when(storage.open(anyString(), any()))
                .thenAnswer(
                        invocation -> {
                            boolean base = invocation.getArgument(0).equals("base");
                            byte[] bytes = base ? video : png;
                            return new ResourceContent(
                                    new ByteArrayInputStream(bytes),
                                    base ? "video/mp4" : "image/png",
                                    bytes.length,
                                    bytes.length,
                                    0,
                                    false);
                        });
        var resolver =
                new StoredVideoInputResolver(
                        rows, storage,
                        new FfprobeMediaValidator(new GenerationProperties(), new ObjectMapper()));
        var content =
                resolver.resolve(
                        1L,
                        new VideoV2Spec(
                                "regeneration",
                                "最终描述",
                                "MiniMax-H3",
                                15,
                                "2K",
                                "adaptive",
                                List.of(
                                        new VideoV2Spec.Input("original", "first_frame"),
                                        new VideoV2Spec.Input("base", "base_video")),
                                null));
        assertEquals(3, content.size());
        assertEquals("first_frame", content.get(1).get("role"));
        assertEquals("base_video", content.get(2).get("role"));
        assertEquals("video_url", content.get(2).get("type"));
    }

    @Test
    void verifiesOwnershipBeforeReadingMedia() {
        var rows = mock(ChatMessageResourceMapper.class);
        var storage = mock(ResourceStorage.class);
        var row = new ChatMessageResourceEntity();
        row.setUserId(2L);
        when(rows.selectByResourceId("foreign")).thenReturn(row);
        var resolver =
                new StoredVideoInputResolver(
                        rows, storage,
                        new FfprobeMediaValidator(new GenerationProperties(), new ObjectMapper()));
        assertThrows(
                IllegalArgumentException.class,
                () ->
                        resolver.resolve(
                                1L,
                                VideoV2Spec.defaults(
                                        "generation",
                                        "test",
                                        null,
                                        6,
                                        null,
                                        null,
                                        List.of(new VideoV2Spec.Input("foreign", "first_frame")))));
        verifyNoInteractions(storage);
    }

    @Test
    void realFfprobeValidatesImagePixelsInsteadOfTrustingStoredDimensions() throws Exception {
        try {
            Assumptions.assumeTrue(
                    new ProcessBuilder("ffprobe", "-version")
                                    .redirectOutput(ProcessBuilder.Redirect.DISCARD)
                                    .start()
                                    .waitFor()
                            == 0);
        } catch (IOException e) {
            Assumptions.abort("ffprobe not installed");
        }
        var rows = mock(ChatMessageResourceMapper.class);
        var storage = mock(ResourceStorage.class);
        var row = new ChatMessageResourceEntity();
        row.setUserId(1L);
        row.setMimeType("image/png");
        row.setStorageKey("key");
        row.setWidth(512);
        row.setHeight(512);
        when(rows.selectByResourceId("image")).thenReturn(row);
        var bytes = new ByteArrayOutputStream();
        ImageIO.write(new BufferedImage(128, 128, BufferedImage.TYPE_INT_RGB), "png", bytes);
        byte[] png = bytes.toByteArray();
        when(storage.open(eq("key"), any()))
                .thenAnswer(
                        i ->
                                new ResourceContent(
                                        new ByteArrayInputStream(png),
                                        "image/png",
                                        png.length,
                                        png.length,
                                        0,
                                        false));
        var resolver =
                new StoredVideoInputResolver(
                        rows, storage,
                        new FfprobeMediaValidator(new GenerationProperties(), new ObjectMapper()));
        assertThrows(
                IllegalArgumentException.class,
                () ->
                        resolver.resolve(
                                1L,
                                VideoV2Spec.defaults(
                                        "generation",
                                        "test",
                                        null,
                                        6,
                                        null,
                                        null,
                                        List.of(new VideoV2Spec.Input("image", "first_frame")))));
    }

    @Test
    void rejectsFilesMasqueradingAsHeif() {
        assertThrows(IllegalArgumentException.class, () -> HeifImages.toJpeg(new byte[]{1, 2, 3}));
    }

    private byte[] tiledPhoto() throws Exception {
        // Solid blue, tiled HEIC. Older ffmpeg installations cannot decode HEIF grids.
        try {
            var version = new ProcessBuilder("ffmpeg", "-version").start();
            String banner;
            try (var reader = version.inputReader()) {
                banner = reader.readLine();
            } finally {
                version.destroy();
            }
            Assumptions.assumeTrue(banner != null && banner.matches("ffmpeg version ([89]|[1-9][0-9]+)[.].*"));
        } catch (IOException e) {
            Assumptions.abort("ffmpeg not installed");
        }
        try (var stream = getClass().getResourceAsStream("/media/blue-4032x3024.heic")) {
            return stream.readAllBytes();
        }
    }

    @Test
    void teamPhotoUsesTheSameConversionForReferenceImagesAndFrames() throws Exception {
        var client = mock(MatrixClient.class);
        String uri = "mxc://team/photo";
        when(client.download(uri)).thenReturn(tiledPhoto());
        var image = new MatrixReferenceImageResolver(List.of(client)).resolve(1L, uri);
        assertEquals("image/jpeg", image.mimeType());
        assertEquals(4032, image.width());
        var validator = new FfprobeMediaValidator(new GenerationProperties(), new ObjectMapper());
        var spec = VideoV2Spec.defaults("generation", "test", null, 6, null, null,
                List.of(new VideoV2Spec.Input(uri, "first_frame")));
        var frame = new MatrixVideoInputResolver(List.of(client), validator).resolve(1L, spec).get(1);
        String url = (String) ((java.util.Map<?, ?>) frame.get("image_url")).get("url");
        assertTrue(url.startsWith("data:image/jpeg;base64,/9j/"));
    }

    @Test
    void usesTheFullHeifImageForBothReferenceImagesAndVideoFrames() throws Exception {
        var heic = tiledPhoto();
        var rows = mock(ChatMessageResourceMapper.class);
        var storage = mock(ResourceStorage.class);
        var photo = new ChatMessageResourceEntity();
        photo.setUserId(1L);
        photo.setResourceType("IMAGE");
        photo.setMimeType("image/heif");
        photo.setStorageKey("photo.heic");
        when(rows.selectByResourceId("photo")).thenReturn(photo);
        when(storage.open("photo.heic", ResourceRange.fullRead())).thenAnswer(invocation ->
                new ResourceContent(new ByteArrayInputStream(heic), "application/octet-stream",
                        heic.length, heic.length, 0L, false));

        var image = new ChatReferenceImageResolver(rows, storage).resolve(1L, "photo");
        assertEquals("image/jpeg", image.mimeType());
        assertEquals(4032, image.width());
        assertEquals(3024, image.height());
        assertEquals(image.content().length, image.fileSize());

        var validator = new FfprobeMediaValidator(new GenerationProperties(), new ObjectMapper());
        var spec = VideoV2Spec.defaults("generation", "test", null, 6, null, null,
                List.of(new VideoV2Spec.Input("photo", "first_frame")));
        var frame = new StoredVideoInputResolver(rows, storage, validator).resolve(1L, spec).get(1);
        String dataUrl = (String) ((java.util.Map<?, ?>) frame.get("image_url")).get("url");
        assertTrue(dataUrl.startsWith("data:image/jpeg;base64,/9j/"));
        assertEquals("image/heif", photo.getMimeType());
    }
}
