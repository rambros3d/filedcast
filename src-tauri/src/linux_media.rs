//! Linux-only: enable media capture (`getUserMedia`) in the WebKitGTK webview.
//!
//! WebKitGTK ships with `enable-media-stream` **off by default**, so
//! `getUserMedia()` rejects with `NotAllowedError` without ever emitting the
//! `permission-request` signal — registering Tauri's `on_permission_request`
//! handler alone is therefore not enough on Linux. This module flips the
//! setting on the underlying `webkit2gtk::WebView`. The permission decision
//! itself stays in the `on_permission_request` handler registered in
//! `lib.rs::run()` (deny-by-default except camera/microphone).
//!
//! No-op on every non-Linux target.

/// Enable `enable-media-stream` on the webview if it runs on WebKitGTK.
#[cfg(target_os = "linux")]
pub fn enable_media_capture<R: tauri::Runtime>(webview: &tauri::Webview<R>) {
    use webkit2gtk::{SettingsExt, WebViewExt};

    // `with_webview` runs the closure on the UI thread, which GTK calls require.
    let result = webview.with_webview(|platform_webview| {
        let gtk_webview = platform_webview.inner();
        if let Some(settings) = WebViewExt::settings(&gtk_webview) {
            settings.set_enable_media_stream(true);
        }
    });

    if let Err(error) = result {
        eprintln!("[fieldcast] could not enable WebKitGTK media stream: {error}");
    }
}

/// No-op stub so shared startup code can call this unconditionally.
#[cfg(not(target_os = "linux"))]
pub fn enable_media_capture<R: tauri::Runtime>(_webview: &tauri::Webview<R>) {}
