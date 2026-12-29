package com.meridian.distribution;

import com.meridian.config.MeridianProperties;
import java.io.IOException;
import java.io.InputStream;
import java.net.Inet4Address;
import java.net.InetAddress;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardCopyOption;
import java.time.Duration;
import java.util.ArrayList;
import java.util.Collections;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;

/**
 * Web con: chép về máy mình mọi file /uploads/... của web tổng có trong 1 gói khóa học, rồi đổi
 * link trong gói sang địa chỉ của chính web con. Web con chạy https, còn file của web tổng nằm
 * trên http — trình duyệt tự nâng link http lên https (không có) nên audio/ảnh không tải được.
 *
 * <p>Chỉ làm việc trên chuỗi JSON thô của gói, trước khi đọc thành {@code Manifest}, nên mọi chỗ
 * có link (passage, câu hỏi, đáp án, tiêu đề nhóm, video section, thẻ từ vựng, ảnh bìa...) đều
 * được xử lý giống nhau. Tên file upload luôn là UUID, nên file đã có sẵn cùng tên = cùng nội
 * dung, không tải lại. File tải hỏng thì giữ nguyên link cũ (và báo lại) để không làm hỏng gói.
 * Gọi ngoài transaction: tải file có thể mất vài phút với khóa học lớn.
 */
@Service
public class MediaMirrorService {

    private static final Logger log = LoggerFactory.getLogger(MediaMirrorService.class);
    private static final String UPLOAD_PATH = "/uploads/(audio|images|subtitles|videos)/([A-Za-z0-9][A-Za-z0-9._-]{0,150})";
    private static final long MAX_FILE_BYTES = 500L * 1024 * 1024;
    private static final int THREADS = 6;
    private static final int MAX_LISTED_FAILURES = 20;

    private final MeridianProperties properties;
    private final HttpClient http;

    public MediaMirrorService(MeridianProperties properties) {
        this.properties = properties;
        this.http = HttpClient.newBuilder()
                .connectTimeout(Duration.ofSeconds(10))
                .followRedirects(HttpClient.Redirect.NEVER)
                .build();
    }

    public record Result(String json, int downloaded, int alreadyPresent, List<String> failures) {
    }

    public Result mirror(String rawJson, String sourceBase) {
        String localBase = trimSlash(properties.getUploads().getPublicBaseUrl());
        String source = trimSlash(sourceBase);
        if (source == null || source.isBlank() || source.equalsIgnoreCase(localBase)) {
            return new Result(rawJson, 0, 0, List.of());
        }
        requireAllowedSource(source);

        Pattern pattern = Pattern.compile(Pattern.quote(source) + UPLOAD_PATH);
        Set<String> wanted = new LinkedHashSet<>();
        Matcher m = pattern.matcher(rawJson);
        while (m.find()) {
            wanted.add(m.group(1) + "/" + m.group(2));
        }
        if (wanted.isEmpty()) {
            return new Result(rawJson, 0, 0, List.of());
        }

        Path root = Path.of(properties.getUploads().getDir()).toAbsolutePath().normalize();
        Set<String> available = ConcurrentHashMap.newKeySet();
        List<String> failures = Collections.synchronizedList(new ArrayList<>());
        int[] counts = new int[2];
        ExecutorService pool = Executors.newFixedThreadPool(THREADS);
        try {
            List<Future<Boolean>> jobs = new ArrayList<>();
            for (String rel : wanted) {
                Path target = root.resolve(rel).normalize();
                if (!target.startsWith(root)) {
                    continue;
                }
                if (isPresent(target)) {
                    available.add(rel);
                    counts[1]++;
                    continue;
                }
                jobs.add(pool.submit(() -> {
                    try {
                        download(source + "/uploads/" + rel, target);
                        available.add(rel);
                        return true;
                    } catch (Exception e) {
                        failures.add(rel + " (" + e.getMessage() + ")");
                        return false;
                    }
                }));
            }
            for (Future<Boolean> job : jobs) {
                try {
                    if (Boolean.TRUE.equals(job.get())) {
                        counts[0]++;
                    }
                } catch (Exception e) {
                    failures.add(e.getMessage());
                }
            }
        } finally {
            pool.shutdownNow();
        }

        String rewritten = pattern.matcher(rawJson).replaceAll(match -> {
            String rel = match.group(1) + "/" + match.group(2);
            return Matcher.quoteReplacement(available.contains(rel)
                    ? localBase + "/uploads/" + rel
                    : match.group());
        });
        log.info("Chép media từ web tổng: {} file mới, {} có sẵn, {} lỗi", counts[0], counts[1], failures.size());
        return new Result(rewritten, counts[0], counts[1], List.copyOf(failures));
    }

    /** Tóm tắt kết quả chép file để báo về web tổng (cùng danh sách cảnh báo của lần nhập). */
    public static List<String> describe(Result r) {
        List<String> out = new ArrayList<>();
        if (r.downloaded() + r.alreadyPresent() + r.failures().size() == 0) {
            return out;
        }
        out.add("File audio/ảnh: đã chép " + r.downloaded() + " file mới về web con, " + r.alreadyPresent()
                + " file đã có sẵn" + (r.failures().isEmpty() ? "." : ", " + r.failures().size()
                + " file không tải được (giữ link cũ của web tổng)."));
        r.failures().stream().limit(MAX_LISTED_FAILURES)
                .forEach(f -> out.add("Không tải được file " + f));
        return out;
    }

    private boolean isPresent(Path target) {
        try {
            return Files.isRegularFile(target) && Files.size(target) > 0;
        } catch (IOException e) {
            return false;
        }
    }

    private void download(String url, Path target) throws IOException, InterruptedException {
        HttpRequest req = HttpRequest.newBuilder(URI.create(url))
                .timeout(Duration.ofMinutes(5))
                .GET().build();
        HttpResponse<InputStream> res = http.send(req, HttpResponse.BodyHandlers.ofInputStream());
        try (InputStream in = res.body()) {
            if (res.statusCode() != 200) {
                throw new IOException("HTTP " + res.statusCode());
            }
            Files.createDirectories(target.getParent());
            Path tmp = target.resolveSibling(".part-" + UUID.randomUUID());
            try {
                long n = Files.copy(limited(in), tmp);
                if (n == 0) {
                    throw new IOException("file rỗng");
                }
                Files.move(tmp, target, StandardCopyOption.REPLACE_EXISTING, StandardCopyOption.ATOMIC_MOVE);
            } finally {
                Files.deleteIfExists(tmp);
            }
        }
    }

    private static InputStream limited(InputStream in) {
        return new InputStream() {
            private long read;

            @Override
            public int read() throws IOException {
                int b = in.read();
                if (b >= 0 && ++read > MAX_FILE_BYTES) {
                    throw new IOException("file quá lớn");
                }
                return b;
            }

            @Override
            public int read(byte[] buf, int off, int len) throws IOException {
                int n = in.read(buf, off, len);
                if (n > 0 && (read += n) > MAX_FILE_BYTES) {
                    throw new IOException("file quá lớn");
                }
                return n;
            }
        };
    }

    /**
     * Gói chỉ tới được đây khi có đúng MASTER_API_KEY, nên địa chỉ nguồn là của web tổng — vẫn
     * chặn link-local (169.254.x, vd dịch vụ metadata của cloud) và địa chỉ "mọi máy" để gói
     * lạ không dùng web con đi gọi các địa chỉ nội bộ đó.
     */
    private void requireAllowedSource(String source) {
        URI uri;
        try {
            uri = URI.create(source);
        } catch (IllegalArgumentException e) {
            throw com.meridian.common.ApiException.badRequest("Địa chỉ file của web tổng không hợp lệ");
        }
        String scheme = uri.getScheme();
        if (uri.getHost() == null || scheme == null
                || !(scheme.equalsIgnoreCase("http") || scheme.equalsIgnoreCase("https"))
                || uri.getUserInfo() != null || (uri.getPath() != null && !uri.getPath().isEmpty())
                || uri.getQuery() != null) {
            throw com.meridian.common.ApiException.badRequest("Địa chỉ file của web tổng không hợp lệ");
        }
        try {
            for (InetAddress a : InetAddress.getAllByName(uri.getHost())) {
                if (a.isLinkLocalAddress() || a.isAnyLocalAddress() || a.isMulticastAddress()
                        || (a instanceof Inet4Address && (a.getAddress()[0] & 0xff) == 0)) {
                    throw com.meridian.common.ApiException.badRequest("Địa chỉ file của web tổng không được phép");
                }
            }
        } catch (java.net.UnknownHostException e) {
            throw com.meridian.common.ApiException.badRequest("Không phân giải được địa chỉ file của web tổng");
        }
    }

    private static String trimSlash(String s) {
        if (s == null) {
            return null;
        }
        String t = s.trim();
        while (t.endsWith("/")) {
            t = t.substring(0, t.length() - 1);
        }
        return t;
    }
}
