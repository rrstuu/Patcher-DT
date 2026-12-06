package com.dtpatcher.app;

import android.app.Activity;
import android.content.ContentResolver;
import android.database.Cursor;
import android.os.ParcelFileDescriptor;
import android.provider.OpenableColumns;
import androidx.activity.result.ActivityResult;
import com.getcapacitor.annotation.ActivityCallback;
import java.io.IOException;
import java.nio.ByteBuffer;
import java.nio.channels.FileChannel;
import org.json.JSONArray;
import org.json.JSONObject;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.provider.Settings;
import android.util.Base64;
import androidx.core.app.ActivityCompat;
import androidx.core.content.ContextCompat;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.util.Arrays;
import java.util.Comparator;

/** Menyimpan file ke Documents/DT-Patcher (butuh izin "Akses semua file" di Android 11+). */
@CapacitorPlugin(name = "DatFiles")
public class FilePlugin extends Plugin {

    private File root() {
        return new File(Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOCUMENTS), "DT-Patcher");
    }

    /** Siapkan folder DT-Patcher. Isi folder lama ("DT Patcher" dan subfolder "Hasil") dipindahkan ke sini, lalu folder lama yang sudah kosong dihapus. File tidak pernah dihapus. */
    private void prepare() {
        File docs = Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOCUMENTS);
        File cur = root();
        cur.mkdirs();
        File old = new File(docs, "DT Patcher");
        moveAndRemove(new File(old, "Hasil"), cur);
        moveAndRemove(old, cur);
        moveAndRemove(new File(cur, "Hasil"), cur);
    }

    private void moveAndRemove(File dir, File dest) {
        if (!dir.isDirectory()) return;
        File[] fs = dir.listFiles();
        if (fs != null) {
            for (File f : fs) {
                if (!f.isFile()) continue;
                File t = new File(dest, f.getName());
                if (!t.exists()) f.renameTo(t);
            }
        }
        dir.delete(); // hanya berhasil kalau folder sudah kosong
    }

    private File res(String rel) throws Exception {
        File r = root();
        File f = new File(r, rel == null ? "" : rel);
        String rp = r.getCanonicalPath();
        String fp = f.getCanonicalPath();
        if (!fp.equals(rp) && !fp.startsWith(rp + File.separator)) throw new Exception("Path tidak valid");
        return f;
    }

    private boolean granted() {
        if (Build.VERSION.SDK_INT >= 30) return Environment.isExternalStorageManager();
        return ContextCompat.checkSelfPermission(getContext(), android.Manifest.permission.WRITE_EXTERNAL_STORAGE)
                == PackageManager.PERMISSION_GRANTED;
    }

    @PluginMethod
    public void access(PluginCall call) {
        boolean g = granted();
        if (g) prepare();
        JSObject o = new JSObject();
        o.put("granted", g);
        o.put("path", root().getAbsolutePath());
        call.resolve(o);
    }

    @PluginMethod
    public void requestAccess(PluginCall call) {
        getActivity().runOnUiThread(() -> {
            try {
                if (Build.VERSION.SDK_INT >= 30) {
                    try {
                        Intent i = new Intent(Settings.ACTION_MANAGE_APP_ALL_FILES_ACCESS_PERMISSION,
                                Uri.parse("package:" + getContext().getPackageName()));
                        getActivity().startActivity(i);
                    } catch (Exception e) {
                        getActivity().startActivity(new Intent(Settings.ACTION_MANAGE_ALL_FILES_ACCESS_PERMISSION));
                    }
                } else {
                    ActivityCompat.requestPermissions(getActivity(),
                            new String[]{android.Manifest.permission.WRITE_EXTERNAL_STORAGE,
                                    android.Manifest.permission.READ_EXTERNAL_STORAGE}, 7);
                }
            } catch (Exception ignored) {
            }
        });
        call.resolve();
    }

    /** Buka halaman Info aplikasi (untuk kasus izin sudah ditolak permanen). */
    @PluginMethod
    public void openSettings(PluginCall call) {
        getActivity().runOnUiThread(() -> {
            try {
                getActivity().startActivity(new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
                        Uri.parse("package:" + getContext().getPackageName())));
            } catch (Exception ignored) {
            }
        });
        call.resolve();
    }

    @PluginMethod
    public void write(PluginCall call) {
        try {
            File f = res(call.getString("path"));
            File p = f.getParentFile();
            if (p != null && !p.exists() && !p.mkdirs()) throw new Exception("Gagal membuat folder");
            byte[] b = Base64.decode(call.getString("data", ""), Base64.DEFAULT);
            boolean app = Boolean.TRUE.equals(call.getBoolean("append", false));
            try (OutputStream os = new FileOutputStream(f, app)) {
                os.write(b);
            }
            call.resolve();
        } catch (Exception e) {
            call.reject(String.valueOf(e.getMessage()));
        }
    }

    @PluginMethod
    public void read(PluginCall call) {
        try {
            File f = res(call.getString("path"));
            ByteArrayOutputStream bo = new ByteArrayOutputStream();
            try (InputStream in = new FileInputStream(f)) {
                byte[] buf = new byte[65536];
                int n;
                while ((n = in.read(buf)) > 0) bo.write(buf, 0, n);
            }
            JSObject o = new JSObject();
            o.put("data", Base64.encodeToString(bo.toByteArray(), Base64.NO_WRAP));
            call.resolve(o);
        } catch (Exception e) {
            call.reject(String.valueOf(e.getMessage()));
        }
    }

    @PluginMethod
    public void list(PluginCall call) {
        try {
            File d = res(call.getString("path"));
            File[] fs = d.listFiles();
            JSArray arr = new JSArray();
            if (fs != null) {
                Arrays.sort(fs, new Comparator<File>() {
                    public int compare(File a, File b) { return Long.compare(b.lastModified(), a.lastModified()); }
                });
                for (File f : fs) {
                    if (!f.isFile()) continue;
                    JSObject o = new JSObject();
                    o.put("name", f.getName());
                    o.put("size", f.length());
                    o.put("mtime", f.lastModified());
                    arr.put(o);
                }
            }
            JSObject r = new JSObject();
            r.put("files", arr);
            call.resolve(r);
        } catch (Exception e) {
            call.reject(String.valueOf(e.getMessage()));
        }
    }

    @PluginMethod
    public void stat(PluginCall call) {
        try {
            File f = res(call.getString("path"));
            JSObject o = new JSObject();
            o.put("exists", f.isFile());
            o.put("size", f.length());
            call.resolve(o);
        } catch (Exception e) {
            call.reject(String.valueOf(e.getMessage()));
        }
    }

    @PluginMethod
    public void remove(PluginCall call) {
        try {
            File f = res(call.getString("path"));
            if (f.exists() && !f.delete()) throw new Exception("Gagal menghapus");
            call.resolve();
        } catch (Exception e) {
            call.reject(String.valueOf(e.getMessage()));
        }
    }

    private void copyFile(File a, File b) throws Exception {
        File p = b.getParentFile();
        if (p != null && !p.exists()) p.mkdirs();
        try (InputStream in = new FileInputStream(a); OutputStream out = new FileOutputStream(b)) {
            byte[] buf = new byte[65536];
            int n;
            while ((n = in.read(buf)) > 0) out.write(buf, 0, n);
        }
    }

    @PluginMethod
    public void copy(PluginCall call) {
        try {
            copyFile(res(call.getString("from")), res(call.getString("to")));
            call.resolve();
        } catch (Exception e) {
            call.reject(String.valueOf(e.getMessage()));
        }
    }

    /** Ganti nama / pindahkan file (menimpa tujuan). Instan, tanpa menyalin isi file. */
    @PluginMethod
    public void rename(PluginCall call) {
        try {
            File from = res(call.getString("from"));
            File to = res(call.getString("to"));
            if (to.exists() && !to.delete()) throw new Exception("Gagal menimpa file lama");
            if (!from.renameTo(to)) throw new Exception("Gagal mengganti nama file");
            call.resolve();
        } catch (Exception e) {
            call.reject(String.valueOf(e.getMessage()));
        }
    }

    /** Pemilih file Android (SAF). Isi file tidak dibaca ke JavaScript, hanya URI-nya yang dikembalikan. */
    @PluginMethod
    public void pickImage(PluginCall call) {
        Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT);
        intent.addCategory(Intent.CATEGORY_OPENABLE);
        intent.setType("*/*");
        startActivityForResult(call, intent, "pickResult");
    }

    @ActivityCallback
    private void pickResult(PluginCall call, ActivityResult result) {
        if (call == null) return;
        if (result.getResultCode() != Activity.RESULT_OK || result.getData() == null || result.getData().getData() == null) {
            JSObject c = new JSObject();
            c.put("canceled", true);
            call.resolve(c);
            return;
        }
        try {
            Uri uri = result.getData().getData();
            ContentResolver cr = getContext().getContentResolver();
            String name = "file.img";
            long size = -1;
            Cursor cur = cr.query(uri, null, null, null, null);
            if (cur != null) {
                try {
                    if (cur.moveToFirst()) {
                        int ni = cur.getColumnIndex(OpenableColumns.DISPLAY_NAME);
                        int si = cur.getColumnIndex(OpenableColumns.SIZE);
                        if (ni >= 0 && !cur.isNull(ni)) name = cur.getString(ni);
                        if (si >= 0 && !cur.isNull(si)) size = cur.getLong(si);
                    }
                } finally {
                    cur.close();
                }
            }
            if (size < 0) {
                ParcelFileDescriptor p = cr.openFileDescriptor(uri, "r");
                try {
                    size = p.getStatSize();
                } finally {
                    p.close();
                }
            }
            JSObject o = new JSObject();
            o.put("uri", uri.toString());
            o.put("name", name);
            o.put("size", size);
            call.resolve(o);
        } catch (Exception e) {
            call.reject(String.valueOf(e.getMessage()));
        }
    }

    /** Baca sepotong kecil dari file yang dipilih (untuk membaca tabel isi image). */
    @PluginMethod
    public void readRange(PluginCall call) {
        try {
            Uri uri = Uri.parse(call.getString("uri"));
            long off = call.getData().getLong("offset");
            int len = call.getData().getInt("length");
            ByteBuffer bb = ByteBuffer.allocate(len);
            ParcelFileDescriptor pfd = getContext().getContentResolver().openFileDescriptor(uri, "r");
            try {
                FileChannel ch = new FileInputStream(pfd.getFileDescriptor()).getChannel();
                long pos = off;
                while (bb.hasRemaining()) {
                    int r = ch.read(bb, pos);
                    if (r <= 0) break;
                    pos += r;
                }
            } finally {
                pfd.close();
            }
            JSObject o = new JSObject();
            o.put("data", Base64.encodeToString(bb.array(), 0, bb.position(), Base64.NO_WRAP));
            call.resolve(o);
        } catch (Exception e) {
            call.reject(String.valueOf(e.getMessage()));
        }
    }

    /** Baca beberapa byte awal dari banyak potongan sekaligus, untuk mengenali jenis isi tiap file di dalam image. */
    @PluginMethod
    public void readHeads(PluginCall call) {
        try {
            Uri uri = Uri.parse(call.getString("uri"));
            int len = call.getData().getInt("len");
            JSONArray items = call.getData().getJSONArray("items");
            byte[] out = new byte[items.length() * len];
            ParcelFileDescriptor pfd = getContext().getContentResolver().openFileDescriptor(uri, "r");
            try {
                FileChannel ch = new FileInputStream(pfd.getFileDescriptor()).getChannel();
                ByteBuffer bb = ByteBuffer.allocate(len);
                for (int i = 0; i < items.length(); i++) {
                    JSONObject it = items.getJSONObject(i);
                    long pos = it.getLong("o");
                    int want = (int) Math.min((long) len, it.getLong("l"));
                    bb.clear();
                    bb.limit(want);
                    while (bb.hasRemaining()) {
                        int r = ch.read(bb, pos);
                        if (r <= 0) break;
                        pos += r;
                    }
                    System.arraycopy(bb.array(), 0, out, i * len, bb.position());
                }
            } finally {
                pfd.close();
            }
            JSObject o = new JSObject();
            o.put("data", Base64.encodeToString(out, Base64.NO_WRAP));
            call.resolve(o);
        } catch (Exception e) {
            call.reject(String.valueOf(e.getMessage()));
        }
    }

    /** Unpack: salin tiap potongan dari file image ke file sendiri di dalam folder (relatif ke Documents/DT-Patcher). */
    @PluginMethod
    public void extractAll(PluginCall call) {
        try {
            Uri uri = Uri.parse(call.getString("uri"));
            File dir = res(call.getString("dir"));
            if (!dir.exists() && !dir.mkdirs()) throw new Exception("Gagal membuat folder");
            JSONArray items = call.getData().getJSONArray("items");
            long total = 0;
            for (int i = 0; i < items.length(); i++) total += items.getJSONObject(i).getLong("l");
            ParcelFileDescriptor pfd = getContext().getContentResolver().openFileDescriptor(uri, "r");
            try {
                FileChannel src = new FileInputStream(pfd.getFileDescriptor()).getChannel();
                long done = 0;
                int lastPct = -1;
                for (int i = 0; i < items.length(); i++) {
                    JSONObject it = items.getJSONObject(i);
                    String name = new File(it.getString("n")).getName();
                    long l = it.getLong("l");
                    FileOutputStream fos = new FileOutputStream(new File(dir, name), false);
                    try {
                        copyRange(src, it.getLong("o"), l, fos.getChannel());
                    } finally {
                        fos.close();
                    }
                    done += l;
                    int pct = total > 0 ? (int) (done * 100 / total) : (int) ((i + 1) * 100L / items.length());
                    if (pct != lastPct) {
                        lastPct = pct;
                        JSObject ev = new JSObject();
                        ev.put("p", pct);
                        notifyListeners("progress", ev);
                    }
                }
            } finally {
                pfd.close();
            }
            JSObject r = new JSObject();
            r.put("count", items.length());
            call.resolve(r);
        } catch (Exception e) {
            call.reject(String.valueOf(e.getMessage()));
        }
    }

    private void copyRange(FileChannel in, long pos, long len, FileChannel out) throws IOException {
        long done = 0;
        while (done < len) {
            long n = in.transferTo(pos + done, len - done, out);
            if (n <= 0) {
                ByteBuffer bb = ByteBuffer.allocateDirect(1 << 20);
                while (done < len) {
                    bb.clear();
                    if (len - done < bb.capacity()) bb.limit((int) (len - done));
                    int r = in.read(bb, pos + done);
                    if (r <= 0) throw new IOException("Data sumber tidak lengkap");
                    bb.flip();
                    while (bb.hasRemaining()) out.write(bb);
                    done += r;
                }
                return;
            }
            done += n;
        }
    }

    /**
     * Rakit image baru langsung di sisi native: potongan dari file asli (k="i"),
     * dari file data pengganti (k="p"), atau nol (k="z"). Tidak ada data besar yang lewat JavaScript.
     */
    @PluginMethod
    public void assemble(PluginCall call) {
        try {
            Uri uri = Uri.parse(call.getString("uri"));
            File patch = res(call.getString("patch"));
            File outF = res(call.getString("out"));
            JSONArray segs = call.getData().getJSONArray("segments");
            File p = outF.getParentFile();
            if (p != null && !p.exists()) p.mkdirs();
            long total = 0;
            for (int i = 0; i < segs.length(); i++) total += segs.getJSONObject(i).getLong("l");
            ParcelFileDescriptor pfd = getContext().getContentResolver().openFileDescriptor(uri, "r");
            FileInputStream srcIn = new FileInputStream(pfd.getFileDescriptor());
            FileInputStream patIn = new FileInputStream(patch);
            FileOutputStream fos = new FileOutputStream(outF, false);
            try {
                FileChannel src = srcIn.getChannel();
                FileChannel pat = patIn.getChannel();
                FileChannel dst = fos.getChannel();
                ByteBuffer zeros = ByteBuffer.allocate(1 << 16);
                long done = 0;
                int lastPct = -1;
                for (int i = 0; i < segs.length(); i++) {
                    JSONObject s = segs.getJSONObject(i);
                    String k = s.getString("k");
                    long l = s.getLong("l");
                    if (k.equals("i")) {
                        copyRange(src, s.getLong("o"), l, dst);
                    } else if (k.equals("p")) {
                        copyRange(pat, s.getLong("o"), l, dst);
                    } else {
                        long left = l;
                        while (left > 0) {
                            zeros.clear();
                            if (left < zeros.capacity()) zeros.limit((int) left);
                            int w = zeros.remaining();
                            while (zeros.hasRemaining()) dst.write(zeros);
                            left -= w;
                        }
                    }
                    done += l;
                    int pct = total > 0 ? (int) (done * 100 / total) : 100;
                    if (pct != lastPct) {
                        lastPct = pct;
                        JSObject ev = new JSObject();
                        ev.put("p", pct);
                        notifyListeners("progress", ev);
                    }
                }
                dst.force(false);
            } finally {
                try { fos.close(); } catch (Exception ignored) { }
                try { patIn.close(); } catch (Exception ignored) { }
                try { srcIn.close(); } catch (Exception ignored) { }
                try { pfd.close(); } catch (Exception ignored) { }
            }
            call.resolve();
        } catch (Exception e) {
            call.reject(String.valueOf(e.getMessage()));
        }
    }

    /** Salin ke folder cache agar bisa dibagikan lewat Share. */
    @PluginMethod
    public void toCache(PluginCall call) {
        try {
            String name = new File(call.getString("name", "file")).getName();
            copyFile(res(call.getString("path")), new File(getContext().getCacheDir(), name));
            call.resolve();
        } catch (Exception e) {
            call.reject(String.valueOf(e.getMessage()));
        }
    }
}
