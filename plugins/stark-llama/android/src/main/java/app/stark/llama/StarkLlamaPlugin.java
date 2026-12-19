package app.stark.llama;

import android.os.Process;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.net.URI;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * Stark's offline brain on Android: llama.cpp on the fast CPU cores, with the best CPU code this device supports.
 * One model at a time; answers run on one background thread and stream to the page as "text" events.
 */
@CapacitorPlugin(name = "StarkLlama")
public class StarkLlamaPlugin extends Plugin {

    private static final boolean LIB_LOADED;
    private static final String LIB_ERROR;

    static {
        boolean ok = false;
        String err = null;
        try {
            System.loadLibrary("stark-llama");
            ok = true;
        } catch (Throwable t) {
            err = String.valueOf(t);
        }
        LIB_LOADED = ok;
        LIB_ERROR = err;
    }

    private static boolean backendReady = false;

    private final ExecutorService worker = Executors.newSingleThreadExecutor(r -> {
        Thread t = new Thread(() -> {
            Process.setThreadPriority(Process.THREAD_PRIORITY_FOREGROUND);
            r.run();
        }, "stark-llama");
        return t;
    });

    private volatile long engine = 0;
    private String loadedPath = null;

    static native void nativeInit(String backendDir);
    static native long nativeLoad(byte[] path, int nCtx, int nThreads, String[] errOut);
    static native int nativeGenerate(long engine, byte[] prompt, int maxTokens, float temp, float topP, int topK,
                                     float repeat, Object sink);
    static native void nativeStop(long engine);
    static native int nativeReused(long engine);
    static native String nativeBackend(long engine);
    static native void nativeFree(long engine);

    private static int threads() {
        int cores = Runtime.getRuntime().availableProcessors();
        return Math.max(2, Math.min(4, cores - 2));
    }

    @PluginMethod
    public void load(PluginCall call) {
        if (!LIB_LOADED) { call.reject("native brain missing: " + LIB_ERROR); return; }
        String raw = call.getString("path");
        if (raw == null || raw.isEmpty()) { call.reject("no model path"); return; }
        final String path = raw.startsWith("file://") ? URI.create(raw).getPath() : raw;
        final int nCtx = call.getInt("nCtx", 4096);
        worker.execute(() -> {
            try {
                if (!backendReady) {
                    nativeInit(getContext().getApplicationInfo().nativeLibraryDir);
                    backendReady = true;
                }
                if (engine != 0 && path.equals(loadedPath)) {
                    JSObject r = new JSObject();
                    r.put("backend", nativeBackend(engine));
                    call.resolve(r);
                    return;
                }
                if (engine != 0) { long old = engine; engine = 0; loadedPath = null; nativeFree(old); }
                String[] err = new String[1];
                long e = nativeLoad(path.getBytes(StandardCharsets.UTF_8), nCtx, threads(), err);
                if (e == 0) { call.reject(err[0] != null ? err[0] : "could not load the model"); return; }
                engine = e;
                loadedPath = path;
                JSObject r = new JSObject();
                r.put("backend", nativeBackend(e));
                call.resolve(r);
            } catch (Throwable t) {
                call.reject("native brain failed: " + t);
            }
        });
    }

    @PluginMethod
    public void generate(PluginCall call) {
        final String prompt = call.getString("prompt");
        if (prompt == null) { call.reject("no prompt"); return; }
        final String id = call.getString("id", "");
        final int maxTokens = call.getInt("maxTokens", 900);
        final float temp = call.getFloat("temp", 0.7f);
        final float topP = call.getFloat("topP", 0.8f);
        final int topK = call.getInt("topK", 20);
        final float repeat = call.getFloat("repeat", 1.1f);
        worker.execute(() -> {
            long e = engine;
            if (e == 0) { call.reject("no model loaded"); return; }
            Sink sink = new Sink(id);
            try {
                int made = nativeGenerate(e, prompt.getBytes(StandardCharsets.UTF_8), maxTokens, temp, topP, topK,
                        repeat, sink);
                sink.flush();
                JSObject r = new JSObject();
                if (made < 0) {
                    r.put("code", made);
                } else {
                    r.put("tokens", made);
                    r.put("reused", nativeReused(e));
                }
                call.resolve(r);
            } catch (Throwable t) {
                sink.flush();
                call.reject("native brain failed: " + t);
            }
        });
    }

    @PluginMethod
    public void stop(PluginCall call) {
        long e = engine;
        if (e != 0) nativeStop(e);
        call.resolve();
    }

    @PluginMethod
    public void unload(PluginCall call) {
        long e = engine;
        if (e != 0) nativeStop(e);
        worker.execute(() -> {
            long cur = engine;
            if (cur != 0) { engine = 0; loadedPath = null; nativeFree(cur); }
            call.resolve();
        });
    }

    /** Gathers streamed text and hands it to the page a few times a second instead of once per token. */
    final class Sink {
        private final String id;
        private final StringBuilder buffer = new StringBuilder();
        private long last = System.nanoTime();
        private static final long EVERY_NS = 35_000_000L;

        Sink(String id) { this.id = id; }

        // called from native code
        @SuppressWarnings("unused")
        int onText(byte[] utf8) {
            buffer.append(new String(utf8, StandardCharsets.UTF_8));
            if (System.nanoTime() - last >= EVERY_NS) flush();
            return 0;
        }

        void flush() {
            last = System.nanoTime();
            if (buffer.length() == 0) return;
            JSObject d = new JSObject();
            d.put("id", id);
            d.put("text", buffer.toString());
            buffer.setLength(0);
            notifyListeners("text", d);
        }
    }
}
