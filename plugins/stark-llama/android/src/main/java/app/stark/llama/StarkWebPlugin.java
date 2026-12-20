package app.stark.llama;

import android.app.Activity;
import android.content.Intent;
import android.content.SharedPreferences;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;

import androidx.core.content.FileProvider;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.plugin.WebView;

import java.io.File;
import java.net.URI;

/**
 * Keeps Stark up to date on Android.
 * Web updates: open a newer copy of the interface that the app downloaded, or go back to the built-in one.
 * Full updates: hand a downloaded APK to Android's installer.
 */
@CapacitorPlugin(name = "StarkWeb")
public class StarkWebPlugin extends Plugin {

    /** Raise when web updates start needing native code this version does not have. */
    static final int NATIVE_API = 5;   // 4: share sheet (@capacitor/share) for PDF files; 5: reminders (@capacitor/local-notifications)

    private static String plainPath(String raw) {
        return raw.startsWith("file://") ? URI.create(raw).getPath() : raw;
    }

    private SharedPreferences prefs() {
        return getContext().getSharedPreferences(WebView.WEBVIEW_PREFS_NAME, Activity.MODE_PRIVATE);
    }

    @PluginMethod
    public void info(PluginCall call) {
        JSObject r = new JSObject();
        r.put("nativeApi", NATIVE_API);
        r.put("path", getBridge().getServerBasePath());
        call.resolve(r);
    }

    @PluginMethod
    public void useBundle(PluginCall call) {
        String raw = call.getString("path");
        if (raw == null || raw.isEmpty()) { call.reject("no path"); return; }
        final String path = plainPath(raw);
        if (!new File(path, "index.html").exists()) { call.reject("the update is incomplete"); return; }
        prefs().edit().putString(WebView.CAP_SERVER_PATH, path).apply();
        if (call.getBoolean("now", false)) {
            getActivity().runOnUiThread(() -> getBridge().setServerBasePath(path));
        }
        call.resolve();
    }

    @PluginMethod
    public void useBuiltIn(PluginCall call) {
        prefs().edit().putString(WebView.CAP_SERVER_PATH, "").apply();
        call.resolve();
        getActivity().runOnUiThread(() -> getBridge().setServerAssetPath("public"));
    }

    @PluginMethod
    public void installApk(PluginCall call) {
        String raw = call.getString("path");
        if (raw == null || raw.isEmpty()) { call.reject("no path"); return; }
        File apk = new File(plainPath(raw));
        if (!apk.exists()) { call.reject("the download is missing"); return; }
        JSObject r = new JSObject();
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
                && !getContext().getPackageManager().canRequestPackageInstalls()) {
            // Android asks the owner once to let Stark install its own updates
            Intent allow = new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                    Uri.parse("package:" + getContext().getPackageName()));
            allow.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(allow);
            r.put("needsPermission", true);
            call.resolve(r);
            return;
        }
        Uri uri = FileProvider.getUriForFile(getContext(), getContext().getPackageName() + ".fileprovider", apk);
        Intent install = new Intent(Intent.ACTION_VIEW);
        install.setDataAndType(uri, "application/vnd.android.package-archive");
        install.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
        getContext().startActivity(install);
        r.put("needsPermission", false);
        call.resolve(r);
    }
}
