package com.dtpatcher.app;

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
