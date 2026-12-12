import com.android.apksig.ApkSigner;
import com.android.apksig.ApkVerifier;
import java.io.File;
import java.io.FileInputStream;
import java.security.KeyStore;
import java.security.PrivateKey;
import java.security.cert.X509Certificate;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;

final class SignApk {
    public static void main(String[] args) throws Exception {
        if (args.length != 3) throw new IllegalArgumentException("KEYSTORE INPUT_APK OUTPUT_APK");
        String password = System.getenv("SHAD_SIGNING_PASSWORD");
        if (password == null || password.isEmpty()) throw new IllegalStateException("Set SHAD_SIGNING_PASSWORD.");
        char[] secret = password.toCharArray();
        KeyStore store = KeyStore.getInstance("PKCS12");
        try (FileInputStream input = new FileInputStream(args[0])) { store.load(input, secret); }
        PrivateKey key = (PrivateKey) store.getKey("shad-assistant", secret);
        List<X509Certificate> certificates = new ArrayList<>();
        for (java.security.cert.Certificate cert : store.getCertificateChain("shad-assistant")) {
            certificates.add((X509Certificate) cert);
        }
        var signer = new ApkSigner.SignerConfig.Builder("SHAD", key, certificates).build();
        File target = new File(args[2]);
        new ApkSigner.Builder(Collections.singletonList(signer)).setInputApk(new File(args[1]))
            .setOutputApk(target).setMinSdkVersion(26).setV1SigningEnabled(false)
            .setV2SigningEnabled(true).setV3SigningEnabled(true).build().sign();
        ApkVerifier.Result check = new ApkVerifier.Builder(target).build().verify();
        if (!check.isVerified() || !check.isVerifiedUsingV2Scheme())
            throw new IllegalStateException("APK signature verification failed: " + check.getErrors());
        System.out.println("APK signature verified (v2/v3).");
    }
}
