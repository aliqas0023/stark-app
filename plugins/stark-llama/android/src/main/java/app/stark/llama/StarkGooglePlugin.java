package app.stark.llama;

import android.app.Activity;
import android.app.PendingIntent;
import androidx.activity.result.ActivityResultLauncher;
import androidx.activity.result.IntentSenderRequest;
import androidx.activity.result.contract.ActivityResultContracts;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.google.android.gms.auth.api.identity.AuthorizationRequest;
import com.google.android.gms.auth.api.identity.AuthorizationResult;
import com.google.android.gms.auth.api.identity.Identity;
import com.google.android.gms.common.ConnectionResult;
import com.google.android.gms.common.GoogleApiAvailability;
import com.google.android.gms.common.api.ApiException;
import com.google.android.gms.common.api.Scope;
import java.util.ArrayList;
import java.util.List;

/**
 * Linking a Google account inside the app: Google Play services shows its own account picker and consent window
 * over Stark (no browser), and hands back a short-lived access token. Nothing secret is involved, and the token stays
 * on the phone. Google recognises the app by its package name and signing certificate, registered in Google Cloud.
 */
@CapacitorPlugin(name = "StarkGoogle")
public class StarkGooglePlugin extends Plugin {

    private ActivityResultLauncher<IntentSenderRequest> consent;
    private PluginCall waiting;

    @Override
    public void load() {
        consent = getActivity().registerForActivityResult(new ActivityResultContracts.StartIntentSenderForResult(), result -> {
            PluginCall call = waiting;
            waiting = null;
            if (call == null) return;
            if (result.getResultCode() != Activity.RESULT_OK || result.getData() == null) {
                call.reject("The person closed Google's window", "denied");
                return;
            }
            try {
                AuthorizationResult r = Identity.getAuthorizationClient(getActivity()).getAuthorizationResultFromIntent(result.getData());
                call.resolve(toJs(r));
            } catch (ApiException e) {
                call.reject("Google did not allow it (" + e.getStatusCode() + ")", "failed");
            }
        });
    }

    /** Does this phone have Google Play services (needed for the in-app window)? */
    @PluginMethod
    public void available(PluginCall call) {
        int state = GoogleApiAvailability.getInstance().isGooglePlayServicesAvailable(getContext());
        JSObject out = new JSObject();
        out.put("available", state == ConnectionResult.SUCCESS);
        call.resolve(out);
    }

    /**
     * scopes: Google API scopes. interactive: true shows Google's window when consent is needed;
     * false only returns a fresh token quietly, and fails with "needs_consent" if the person must agree again.
     */
    @PluginMethod
    public void authorize(PluginCall call) {
        JSArray raw = call.getArray("scopes", new JSArray());
        boolean interactive = Boolean.TRUE.equals(call.getBoolean("interactive", true));
        List<Scope> scopes = new ArrayList<>();
        for (int i = 0; i < raw.length(); i++) {
            String s = raw.optString(i, "");
            if (!s.isEmpty()) scopes.add(new Scope(s));
        }
        if (scopes.isEmpty()) {
            call.reject("No scopes", "failed");
            return;
        }
        AuthorizationRequest request = AuthorizationRequest.builder().setRequestedScopes(scopes).build();
        Identity.getAuthorizationClient(getActivity())
            .authorize(request)
            .addOnSuccessListener(r -> {
                if (!r.hasResolution()) {
                    call.resolve(toJs(r));
                    return;
                }
                if (!interactive) {
                    call.reject("The person needs to agree again", "needs_consent");
                    return;
                }
                PendingIntent window = r.getPendingIntent();
                if (window == null) {
                    call.reject("Google gave no window to show", "failed");
                    return;
                }
                if (waiting != null) waiting.reject("Replaced by a newer request", "failed");
                waiting = call;
                consent.launch(new IntentSenderRequest.Builder(window.getIntentSender()).build());
            })
            .addOnFailureListener(e -> call.reject("Google could not be reached: " + e.getMessage(), "failed"));
    }

    private static JSObject toJs(AuthorizationResult r) {
        JSObject out = new JSObject();
        out.put("accessToken", r.getAccessToken());
        JSArray granted = new JSArray();
        for (String s : r.getGrantedScopes()) granted.put(s);
        out.put("grantedScopes", granted);
        return out;
    }
}
