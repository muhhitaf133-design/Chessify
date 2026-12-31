package id.chessify.app;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.ActivityNotFoundException;
import android.content.DialogInterface;
import android.content.Intent;
import android.graphics.Color;
import android.net.Uri;
import android.os.Bundle;
import android.text.InputType;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.EditText;

/** Aplikasi Chessify: menampilkan server Chessify di dalam WebView. */
public class MainActivity extends Activity {
    private static final String DEFAULT_SERVER = "http://cloud.fkri-cloud.my.id:2088";
    private static final int PICK_FILE = 1;
    private WebView web;
    private AlertDialog dialog;
    private ValueCallback<Uri[]> fileCallback;

    private String server() {
        return getPreferences(MODE_PRIVATE).getString("server", DEFAULT_SERVER);
    }

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        web = new WebView(this);
        web.clearCache(true);
        web.setBackgroundColor(Color.rgb(48, 46, 43));
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setMixedContentMode(WebSettings.MIXED_CONTENT_COMPATIBILITY_MODE);
        web.setWebViewClient(new WebViewClient() {
            // Tanpa @Override: metode ini baru ada di API 24, sedangkan SDK build bisa lebih lama.
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                Uri url = request.getUrl();
                if (!request.isForMainFrame()) return false;
                String host = Uri.parse(server()).getHost();
                if (host != null && host.equals(url.getHost())) return false;
                try {
                    startActivity(new Intent(Intent.ACTION_VIEW, url));
                } catch (ActivityNotFoundException ignored) {
                }
                return true;
            }

            @Override
            public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
                if (request.isForMainFrame()) askServer("Server Pterodactyl belum merespons. Pastikan panel sudah Start, atau periksa alamatnya.");
            }
        });
        web.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback, FileChooserParams params) {
                if (fileCallback != null) fileCallback.onReceiveValue(null);
                fileCallback = callback;
                try {
                    startActivityForResult(params.createIntent(), PICK_FILE);
                } catch (ActivityNotFoundException e) {
                    fileCallback = null;
                    return false;
                }
                return true;
            }
        });
        setContentView(web);
        web.loadUrl(server());
    }

    private void askServer(String message) {
        if (isFinishing() || (dialog != null && dialog.isShowing())) return;
        final EditText input = new EditText(this);
        input.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_URI);
        input.setText(server());
        dialog = new AlertDialog.Builder(this)
                .setTitle("Alamat server")
                .setMessage(message)
                .setView(input)
                .setPositiveButton("Sambungkan", new DialogInterface.OnClickListener() {
                    @Override
                    public void onClick(DialogInterface d, int which) {
                        String url = input.getText().toString().trim();
                        if (url.isEmpty()) url = DEFAULT_SERVER;
                        if (!url.startsWith("http://") && !url.startsWith("https://")) url = "http://" + url;
                        getPreferences(MODE_PRIVATE).edit().putString("server", url).apply();
                        web.loadUrl(url);
                    }
                })
                .setNeutralButton("Reset Default", new DialogInterface.OnClickListener() {
                    @Override
                    public void onClick(DialogInterface d, int which) {
                        getPreferences(MODE_PRIVATE).edit().putString("server", DEFAULT_SERVER).apply();
                        web.loadUrl(DEFAULT_SERVER);
                    }
                })
                .setNegativeButton("Batal", null)
                .show();
    }

    @Override
    public void onBackPressed() {
        if (web.canGoBack()) {
            web.goBack();
            return;
        }
        new AlertDialog.Builder(this)
                .setTitle("Chessify")
                .setPositiveButton("Keluar", new DialogInterface.OnClickListener() {
                    @Override
                    public void onClick(DialogInterface d, int which) {
                        finish();
                    }
                })
                .setNeutralButton("Ganti server", new DialogInterface.OnClickListener() {
                    @Override
                    public void onClick(DialogInterface d, int which) {
                        askServer("Isi alamat server Chessify.");
                    }
                })
                .setNegativeButton("Batal", null)
                .show();
    }

    @Override
    protected void onActivityResult(int request, int result, Intent data) {
        if (request == PICK_FILE && fileCallback != null) {
            fileCallback.onReceiveValue(WebChromeClient.FileChooserParams.parseResult(result, data));
            fileCallback = null;
        }
    }

    @Override
    protected void onDestroy() {
        web.destroy();
        super.onDestroy();
    }
}
