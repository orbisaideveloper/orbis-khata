package com.orbisaideveloper.khata;

import androidx.core.content.ContextCompat;
import androidx.credentials.Credential;
import androidx.credentials.CredentialManager;
import androidx.credentials.CredentialManagerCallback;
import androidx.credentials.CustomCredential;
import androidx.credentials.GetCredentialRequest;
import androidx.credentials.GetCredentialResponse;
import androidx.credentials.exceptions.GetCredentialException;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.google.android.libraries.identity.googleid.GetSignInWithGoogleOption;
import com.google.android.libraries.identity.googleid.GoogleIdTokenCredential;

/** Google account selection is independent from the Drive backup grant. */
@CapacitorPlugin(name = "OrbisGoogleIdentity")
public final class OrbisGoogleIdentity extends Plugin {
    @PluginMethod
    public void choose(PluginCall call) {
        String clientId = call.getString("clientId");
        String nonce = call.getString("nonce");
        if (clientId == null || !clientId.matches("[0-9]+-[a-z0-9]+\\.apps\\.googleusercontent\\.com")
                || nonce == null || !nonce.matches("[a-f0-9]{64}")) {
            call.reject("Invalid Google configuration");
            return;
        }
        GetSignInWithGoogleOption option = new GetSignInWithGoogleOption.Builder(clientId)
            .setNonce(nonce).build();
        GetCredentialRequest request = new GetCredentialRequest.Builder()
            .addCredentialOption(option).build();
        CredentialManager.create(getActivity()).getCredentialAsync(getActivity(), request, null,
            ContextCompat.getMainExecutor(getActivity()),
            new CredentialManagerCallback<GetCredentialResponse, GetCredentialException>() {
                @Override
                public void onResult(GetCredentialResponse response) {
                    Credential credential = response.getCredential();
                    if (!(credential instanceof CustomCredential)
                            || !GoogleIdTokenCredential.TYPE_GOOGLE_ID_TOKEN_CREDENTIAL.equals(credential.getType())) {
                        call.reject("Google credential unavailable");
                        return;
                    }
                    try {
                        GoogleIdTokenCredential google = GoogleIdTokenCredential.createFrom(credential.getData());
                        JSObject value = new JSObject();
                        value.put("idToken", google.getIdToken());
                        call.resolve(value);
                    } catch (Exception ignored) {
                        call.reject("Google credential unavailable");
                    }
                }

                @Override
                public void onError(GetCredentialException ignored) {
                    call.reject("Google sign-in did not complete");
                }
            });
    }
}
