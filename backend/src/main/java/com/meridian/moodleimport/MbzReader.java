package com.meridian.moodleimport;

import com.meridian.common.ApiException;
import java.io.BufferedInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.function.Predicate;
import java.util.zip.GZIPInputStream;
import java.util.zip.ZipEntry;
import java.util.zip.ZipInputStream;

/**
 * Đọc bản sao lưu khóa học Moodle (.mbz) — tar.gz (mặc định từ Moodle 2.6) hoặc zip (bản cũ) — và chỉ giữ lại
 * những tệp XML cần dùng; mọi tệp khác (audio, ảnh trong files/ — có khi hàng trăm MB) được đọc lướt bỏ qua,
 * không giữ trong bộ nhớ.
 */
final class MbzReader {

    /** Tổng dung lượng các tệp XML được giữ lại — chặn tệp lạ phình bộ nhớ. */
    static final long MAX_KEPT_BYTES = 200L * 1024 * 1024;

    private MbzReader() {
    }

    static Map<String, byte[]> read(InputStream raw, Predicate<String> wanted) {
        try {
            BufferedInputStream in = new BufferedInputStream(raw, 64 * 1024);
            in.mark(4);
            int b0 = in.read();
            int b1 = in.read();
            in.reset();
            if (b0 == 0x1f && b1 == 0x8b) {
                return readTar(new GZIPInputStream(in, 64 * 1024), wanted);
            }
            if (b0 == 'P' && b1 == 'K') {
                return readZip(new ZipInputStream(in), wanted);
            }
            throw ApiException.badRequest("Tệp không phải bản sao lưu Moodle (.mbz)");
        } catch (IOException e) {
            throw ApiException.badRequest("Không đọc được tệp .mbz: " + e.getMessage());
        }
    }

    private static Map<String, byte[]> readZip(ZipInputStream zip, Predicate<String> wanted) throws IOException {
        Map<String, byte[]> out = new LinkedHashMap<>();
        long kept = 0;
        ZipEntry e;
        while ((e = zip.getNextEntry()) != null) {
            String name = clean(e.getName());
            if (!e.isDirectory() && wanted.test(name)) {
                byte[] data = zip.readAllBytes();
                kept += data.length;
                guard(kept);
                out.put(name, data);
            }
        }
        return out;
    }

    /** Trình đọc tar tối giản (ustar + tên dài kiểu GNU 'L' và pax 'x') — đủ cho tệp Moodle đóng gói. */
    private static Map<String, byte[]> readTar(InputStream in, Predicate<String> wanted) throws IOException {
        Map<String, byte[]> out = new LinkedHashMap<>();
        byte[] header = new byte[512];
        String longName = null;
        long kept = 0;
        while (true) {
            if (!readBlock(in, header)) {
                break;
            }
            if (isZeroBlock(header)) {
                break;
            }
            String name = cString(header, 0, 100);
            String prefix = "ustar".equals(cString(header, 257, 5)) ? cString(header, 345, 155) : "";
            if (!prefix.isEmpty()) {
                name = prefix + "/" + name;
            }
            long size = parseOctal(header, 124, 12);
            char type = (char) header[156];
            long padded = (size + 511) / 512 * 512;

            if (type == 'L' || type == 'x') {
                byte[] meta = in.readNBytes((int) size);
                in.skipNBytes(padded - size);
                if (type == 'L') {
                    longName = cString(meta, 0, meta.length);
                } else {
                    String path = paxPath(new String(meta, StandardCharsets.UTF_8));
                    if (path != null) {
                        longName = path;
                    }
                }
                continue;
            }
            if (longName != null) {
                name = longName;
                longName = null;
            }
            name = clean(name);
            boolean regular = type == '0' || type == 0;
            if (regular && wanted.test(name)) {
                if (size > MAX_KEPT_BYTES) {
                    guard(size);
                }
                byte[] data = in.readNBytes((int) size);
                in.skipNBytes(padded - size);
                kept += data.length;
                guard(kept);
                out.put(name, data);
            } else {
                in.skipNBytes(padded);
            }
        }
        return out;
    }

    private static boolean readBlock(InputStream in, byte[] block) throws IOException {
        int n = in.readNBytes(block, 0, block.length);
        return n == block.length;
    }

    private static boolean isZeroBlock(byte[] b) {
        for (byte x : b) {
            if (x != 0) {
                return false;
            }
        }
        return true;
    }

    private static String cString(byte[] b, int off, int len) {
        int end = off;
        int max = Math.min(b.length, off + len);
        while (end < max && b[end] != 0) {
            end++;
        }
        return new String(b, off, end - off, StandardCharsets.UTF_8).trim();
    }

    private static long parseOctal(byte[] b, int off, int len) {
        long v = 0;
        for (int i = off; i < off + len; i++) {
            byte c = b[i];
            if (c == 0 || c == ' ') {
                if (v > 0) {
                    break;
                }
                continue;
            }
            if (c < '0' || c > '7') {
                break;
            }
            v = v * 8 + (c - '0');
        }
        return v;
    }

    private static String paxPath(String pax) {
        for (String line : pax.split("\n")) {
            int sp = line.indexOf(' ');
            if (sp > 0 && line.startsWith("path=", sp + 1)) {
                return line.substring(sp + 1 + "path=".length());
            }
        }
        return null;
    }

    private static String clean(String name) {
        String n = name.replace('\\', '/');
        while (n.startsWith("./")) {
            n = n.substring(2);
        }
        return n;
    }

    private static void guard(long kept) {
        if (kept > MAX_KEPT_BYTES) {
            throw ApiException.badRequest("Phần dữ liệu câu hỏi trong tệp .mbz quá lớn để xử lý");
        }
    }
}
