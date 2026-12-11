//! Linux-only: enable media capture (`getUserMedia` + WebRTC) and reset
//! cached WebKitGTK device permission data without touching IndexedDB Vault.
//!
//! WebKitGTK ships with `enable-media-stream` **off by default**, so
//! `getUserMedia()` rejects with `NotAllowedError` without ever emitting the
//! `permission-request` signal — registering Tauri's `on_permission_request`
//! handler alone is therefore not enough on Linux. This module flips both
//! `enable-media-stream` and `enable-webrtc` on the underlying
//! `webkit2gtk::WebView`. The permission decision itself stays in the
//! `on_permission_request` handler registered in `lib.rs::run()`.
//!
//! No-op on every non-Linux target.

/// Enable `enable-media-stream` and `enable-webrtc` on the webview if it runs on WebKitGTK.
#[cfg(target_os = "linux")]
pub fn enable_media_capture<R: tauri::Runtime>(webview: &tauri::Webview<R>) {
    use webkit2gtk::{SettingsExt, WebViewExt};

    // `with_webview` runs the closure on the UI thread, which GTK calls require.
    let result = webview.with_webview(|platform_webview| {
        let gtk_webview = platform_webview.inner();
        if let Some(settings) = WebViewExt::settings(&gtk_webview) {
            settings.set_enable_media_stream(true);
            settings.set_enable_webrtc(true);
        }
    });

    if let Err(error) = result {
        eprintln!("[fieldcast] could not enable WebKitGTK media stream: {error}");
    }
}

/// Clear WebKitGTK cached media device hash salt and ephemeral caches so a
/// stale negative permission decision can be re-evaluated without wiping
/// IndexedDB recordings or localStorage preferences.
#[cfg(target_os = "linux")]
pub fn reset_media_permissions<R: tauri::Runtime>(webview: &tauri::Webview<R>) -> Result<bool, String> {
    use webkit2gtk::{SettingsExt, WebViewExt, WebsiteDataManagerExtManual, WebsiteDataTypes};

    let cleared = std::sync::Arc::new(std::sync::atomic::AtomicBool::new(false));
    let cleared_inner = cleared.clone();

    webview
        .with_webview(move |platform_webview| {
            let gtk_webview = platform_webview.inner();
            if let Some(settings) = webkit2gtk::WebViewExt::settings(&gtk_webview) {
                settings.set_enable_media_stream(true);
                settings.set_enable_webrtc(true);
            }
            if let Some(manager) = WebViewExt::website_data_manager(&gtk_webview) {
                let types = WebsiteDataTypes::DEVICE_ID_HASH_SALT
                    | WebsiteDataTypes::MEMORY_CACHE
                    | WebsiteDataTypes::DISK_CACHE;
                manager.clear(
                    types,
                    webkit2gtk::glib::TimeSpan::from_seconds(0),
                    webkit2gtk::gio::Cancellable::NONE,
                    |res| {
                        if let Err(err) = res {
                            eprintln!("[fieldcast] WebKitGTK clear media data error: {err}");
                        }
                    },
                );
                cleared_inner.store(true, std::sync::atomic::Ordering::SeqCst);
            }
        })
        .map_err(|err| format!("Failed to access WebKitGTK webview: {err}"))?;

    Ok(cleared.load(std::sync::atomic::Ordering::SeqCst))
}

/// No-op stub so shared startup code can call this unconditionally.
#[cfg(not(target_os = "linux"))]
pub fn enable_media_capture<R: tauri::Runtime>(_webview: &tauri::Webview<R>) {}

/// No-op stub on non-Linux targets (returns false indicating OS handles reset).
#[cfg(not(target_os = "linux"))]
pub fn reset_media_permissions<R: tauri::Runtime>(_webview: &tauri::Webview<R>) -> Result<bool, String> {
    Ok(false)
}
