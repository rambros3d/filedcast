use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::sync::Mutex;
use tauri::State;

mod linux_media;

#[derive(Default)]
struct IrohBridgeState {
    active_rooms: Mutex<HashMap<String, String>>,
    connected_peers: Mutex<HashMap<String, String>>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct IrohHostSessionInfo {
    node_id: String,
    ticket: String,
    program_namespace: String,
    native_quic_enabled: bool,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct IrohConnectResult {
    connected: bool,
    peer_node_id: Option<String>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct TrackAnnouncement {
    source_id: String,
    kind: String,
    label: String,
    namespace: String,
}

#[tauri::command]
fn iroh_host_start(
    room_code: String,
    peer_id: String,
    program_namespace: String,
    state: State<'_, IrohBridgeState>,
) -> Result<IrohHostSessionInfo, String> {
    let node_id = format!("fc-node-{}", peer_id);
    let ticket = format!("iroh-ticket:{}:{}", room_code.to_uppercase(), node_id);
    if let Ok(mut rooms) = state.active_rooms.lock() {
        rooms.insert(room_code, ticket.clone());
    }
    Ok(IrohHostSessionInfo {
        node_id,
        ticket,
        program_namespace,
        native_quic_enabled: cfg!(feature = "iroh-native"),
    })
}

#[tauri::command]
fn iroh_connect_ticket(
    _room_code: String,
    peer_id: String,
    ticket: String,
    _role: String,
    state: State<'_, IrohBridgeState>,
) -> Result<IrohConnectResult, String> {
    if cfg!(feature = "iroh-native") {
        if let Ok(mut peers) = state.connected_peers.lock() {
            peers.insert(peer_id.clone(), ticket.clone());
        }
        return Ok(IrohConnectResult {
            connected: true,
            peer_node_id: Some(ticket),
        });
    }

    // When built without the experimental `iroh-native` feature, return connected: false
    // so HybridTransportCoordinator seamlessly auto-falls back to WebRTC.
    Ok(IrohConnectResult {
        connected: false,
        peer_node_id: None,
    })
}

#[tauri::command]
fn iroh_publish_tracks(
    _room_code: String,
    _peer_id: String,
    tracks: Vec<TrackAnnouncement>,
) -> Result<usize, String> {
    let count = tracks
        .iter()
        .filter(|t| !t.source_id.is_empty() && !t.kind.is_empty() && !t.label.is_empty() && !t.namespace.is_empty())
        .count();
    Ok(count)
}

#[tauri::command]
fn iroh_disconnect_peer(
    peer_id: String,
    state: State<'_, IrohBridgeState>,
) -> Result<bool, String> {
    if let Ok(mut peers) = state.connected_peers.lock() {
        peers.remove(&peer_id);
    }
    Ok(true)
}

#[tauri::command]
fn iroh_gossip_broadcast(_room_code: String, _command_json: String) -> Result<bool, String> {
    Ok(cfg!(feature = "iroh-native"))
}

#[tauri::command]
fn iroh_sync_iso_blob(
    _session_id: String,
    _chunk_key: String,
    _sha256: String,
    _byte_length: u64,
) -> Result<bool, String> {
    Ok(cfg!(feature = "iroh-native"))
}

#[tauri::command]
fn iroh_stop_session(
    room_code: String,
    state: State<'_, IrohBridgeState>,
) -> Result<bool, String> {
    if let Ok(mut rooms) = state.active_rooms.lock() {
        rooms.remove(&room_code);
    }
    Ok(true)
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    // WebKitGTK's DMA-BUF renderer crashes with
    // "Gdk-Message: Error 71 (Protocol error) dispatching to Wayland display"
    // on some GPU drivers (notably NVIDIA under Wayland). Disable it by default
    // on Linux; an explicitly set value from the environment still wins.
    #[cfg(target_os = "linux")]
    if std::env::var_os("WEBKIT_DISABLE_DMABUF_RENDERER").is_none() {
        std::env::set_var("WEBKIT_DISABLE_DMABUF_RENDERER", "1");
    }

    tauri::Builder::default()
        // Grant camera/microphone capture to getUserMedia() calls from the app
        // UI. Without a handler, Linux/WebKitGTK silently denies the
        // permission-request signal and Android WebView denies capture,
        // surfacing as NotAllowedError in the frontend. On Android the OS
        // runtime-permission prompt still applies before access is granted
        // (the AndroidManifest declares CAMERA/RECORD_AUDIO — see the
        // release workflow, which injects them into the generated project).
        .on_permission_request(|_webview, kind| match kind {
            tauri::webview::PermissionKind::Microphone
            | tauri::webview::PermissionKind::Camera => {
                tauri::webview::PermissionResponse::Allow
            }
            _ => tauri::webview::PermissionResponse::Default,
        })
        .plugin(
            tauri::plugin::Builder::<tauri::Wry, ()>::new("fieldcast-media-capture")
                .on_webview_ready(|webview| {
                    linux_media::enable_media_capture(&webview);
                })
                .build(),
        )
        .setup(|app| {
            use tauri::Manager;
            // Linux/WebKitGTK: enable-media-stream is off by default, so
            // getUserMedia rejects with NotAllowedError before any
            // permission request is emitted. Turn it on for the main webview.
            match app.get_webview_window("main") {
                Some(window) => {
                    linux_media::enable_media_capture(window.as_ref());
                }
                None => {}
            }
            Ok(())
        })
        .manage(IrohBridgeState::default())
        .invoke_handler(tauri::generate_handler![
            iroh_host_start,
            iroh_connect_ticket,
            iroh_publish_tracks,
            iroh_disconnect_peer,
            iroh_gossip_broadcast,
            iroh_sync_iso_blob,
            iroh_stop_session
        ])
        .run(tauri::generate_context!())
        .expect("error while running Fieldcast Tauri application");
}
