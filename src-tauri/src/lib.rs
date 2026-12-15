use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Manager, State};

mod iroh_node;
mod lan_server;
mod linux_media;
mod mdns_discovery;
mod youtube_chat;

use iroh_node::{IrohConnectResult, IrohEndpointStatus, IrohHostSessionInfo, IrohNodeManager};
use lan_server::{LanServerManager, LanServerStatus};
use mdns_discovery::{MdnsDiscoveryManager, MdnsPeerInfo, MdnsStatus};
use serde_json::Value;
use youtube_chat::YoutubePollResponse;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct NativeCapabilitiesSnapshot {
    platform: String,
    native_quic_compiled: bool,
    iroh: IrohEndpointStatus,
    lan_server: LanServerStatus,
    mdns: MdnsStatus,
    can_reset_media_permissions: bool,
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
async fn get_native_capabilities(
    iroh_mgr: State<'_, IrohNodeManager>,
    lan_mgr: State<'_, LanServerManager>,
    mdns_mgr: State<'_, MdnsDiscoveryManager>,
) -> Result<NativeCapabilitiesSnapshot, String> {
    let platform = if cfg!(target_os = "linux") {
        "linux"
    } else if cfg!(target_os = "macos") {
        "macos"
    } else if cfg!(target_os = "windows") {
        "windows"
    } else if cfg!(target_os = "android") {
        "android"
    } else {
        "unknown"
    };

    Ok(NativeCapabilitiesSnapshot {
        platform: platform.to_string(),
        native_quic_compiled: true,
        iroh: iroh_mgr.status().await,
        lan_server: lan_mgr.status().await,
        mdns: mdns_mgr.status().await,
        can_reset_media_permissions: cfg!(target_os = "linux"),
    })
}

#[tauri::command]
async fn lan_server_start(
    app: AppHandle,
    port: Option<u16>,
    lan_mgr: State<'_, LanServerManager>,
) -> Result<LanServerStatus, String> {
    lan_mgr.start(app, port.unwrap_or(47832)).await
}

#[tauri::command]
async fn lan_server_stop(lan_mgr: State<'_, LanServerManager>) -> Result<LanServerStatus, String> {
    lan_mgr.stop().await
}

#[tauri::command]
async fn mdns_start(
    app: AppHandle,
    peer_id: String,
    display_name: String,
    room_code: String,
    role: String,
    studio_title: String,
    lan_port: Option<u16>,
    iroh_endpoint_id: Option<String>,
    mdns_mgr: State<'_, MdnsDiscoveryManager>,
) -> Result<MdnsStatus, String> {
    mdns_mgr
        .start(
            app,
            peer_id,
            display_name,
            room_code,
            role,
            studio_title,
            lan_port.unwrap_or(0),
            iroh_endpoint_id,
        )
        .await
}

#[tauri::command]
async fn mdns_stop(mdns_mgr: State<'_, MdnsDiscoveryManager>) -> Result<bool, String> {
    mdns_mgr.stop().await
}

#[tauri::command]
async fn mdns_get_peers(
    mdns_mgr: State<'_, MdnsDiscoveryManager>,
) -> Result<Vec<MdnsPeerInfo>, String> {
    Ok(mdns_mgr.get_peers().await)
}

#[tauri::command]
async fn iroh_configure_endpoint(
    app: AppHandle,
    posture: String,
    custom_relay_url: Option<String>,
    iroh_mgr: State<'_, IrohNodeManager>,
) -> Result<IrohEndpointStatus, String> {
    iroh_mgr
        .configure_endpoint(app, posture, custom_relay_url)
        .await
}

#[tauri::command]
async fn iroh_host_start(
    app: AppHandle,
    room_code: String,
    peer_id: String,
    program_namespace: String,
    display_name: Option<String>,
    iroh_mgr: State<'_, IrohNodeManager>,
) -> Result<IrohHostSessionInfo, String> {
    iroh_mgr
        .start_host(app, room_code, peer_id, display_name, program_namespace)
        .await
}

#[tauri::command]
async fn iroh_connect_ticket(
    app: AppHandle,
    room_code: String,
    peer_id: String,
    ticket: String,
    role: String,
    display_name: Option<String>,
    iroh_mgr: State<'_, IrohNodeManager>,
) -> Result<IrohConnectResult, String> {
    iroh_mgr
        .connect_ticket(app, room_code, peer_id, ticket, role, display_name)
        .await
}

#[tauri::command]
fn iroh_publish_tracks(
    _room_code: String,
    _peer_id: String,
    tracks: Vec<TrackAnnouncement>,
) -> Result<usize, String> {
    let count = tracks
        .iter()
        .filter(|t| {
            !t.source_id.is_empty()
                && !t.kind.is_empty()
                && !t.label.is_empty()
                && !t.namespace.is_empty()
        })
        .count();
    Ok(count)
}

#[tauri::command]
async fn iroh_send_media_segment(
    source_id: String,
    mime_type: String,
    is_init: bool,
    seq: u64,
    data_base64: String,
    iroh_mgr: State<'_, IrohNodeManager>,
) -> Result<bool, String> {
    iroh_mgr
        .send_media_segment(source_id, mime_type, is_init, seq, data_base64)
        .await
}

#[tauri::command]
async fn iroh_disconnect_peer(
    peer_id: String,
    iroh_mgr: State<'_, IrohNodeManager>,
) -> Result<bool, String> {
    iroh_mgr.disconnect_peer(peer_id).await
}

#[tauri::command]
async fn iroh_gossip_broadcast(
    room_code: String,
    command_json: String,
    iroh_mgr: State<'_, IrohNodeManager>,
) -> Result<bool, String> {
    iroh_mgr.broadcast_command(room_code, command_json).await
}

#[tauri::command]
async fn iroh_sync_iso_blob(
    session_id: String,
    chunk_key: String,
    sha256: String,
    byte_length: u64,
    data_base64: Option<String>,
    iroh_mgr: State<'_, IrohNodeManager>,
) -> Result<bool, String> {
    iroh_mgr
        .sync_iso_blob(session_id, chunk_key, sha256, byte_length, data_base64)
        .await
}

#[tauri::command]
async fn iroh_stop_session(
    _room_code: String,
    iroh_mgr: State<'_, IrohNodeManager>,
) -> Result<bool, String> {
    iroh_mgr.stop_session().await
}

#[tauri::command]
async fn iroh_send_signal(
    app: AppHandle,
    state: State<'_, IrohNodeManager>,
    target_peer_id: String,
    target_ticket: Option<String>,
    room_code: String,
    envelope_json: String,
) -> Result<bool, String> {
    state
        .send_signal(app, target_peer_id, target_ticket, room_code, envelope_json)
        .await
}

#[tauri::command]
fn reset_media_permissions(app: AppHandle) -> Result<bool, String> {
    if let Some(window) = app.get_webview_window("main") {
        linux_media::reset_media_permissions(window.as_ref())
    } else {
        Ok(false)
    }
}

#[tauri::command]
async fn mcp_configure(
    enabled: bool,
    token: String,
    lan_mgr: State<'_, LanServerManager>,
) -> Result<bool, String> {
    lan_mgr.configure_mcp(enabled, token).await
}

#[tauri::command]
async fn mcp_respond(
    request_id: String,
    response: Option<Value>,
    lan_mgr: State<'_, LanServerManager>,
) -> Result<bool, String> {
    lan_mgr.respond_mcp(request_id, response).await
}

#[tauri::command]
async fn youtube_poll_live_chat(
    video_id: String,
    continuation: Option<String>,
    api_key: Option<String>,
    live_chat_id: Option<String>,
) -> Result<YoutubePollResponse, String> {
    Ok(youtube_chat::poll_live_chat(video_id, continuation, api_key, live_chat_id).await)
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    // Ensure rustls has a process-wide crypto provider (ring) before iroh/noq
    // binds any QUIC endpoints on Linux or Android.
    let _ = rustls::crypto::ring::default_provider().install_default();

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
        // surfacing as NotAllowedError in the frontend.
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
            if let Some(window) = app.get_webview_window("main") {
                linux_media::enable_media_capture(window.as_ref());
            }
            Ok(())
        })
        .manage(IrohNodeManager::default())
        .manage(LanServerManager::default())
        .manage(MdnsDiscoveryManager::default())
        .invoke_handler(tauri::generate_handler![
            get_native_capabilities,
            lan_server_start,
            lan_server_stop,
            mdns_start,
            mdns_stop,
            mdns_get_peers,
            iroh_configure_endpoint,
            iroh_host_start,
            iroh_connect_ticket,
            iroh_publish_tracks,
            iroh_send_media_segment,
            iroh_disconnect_peer,
            iroh_gossip_broadcast,
            iroh_sync_iso_blob,
            iroh_send_signal,
            iroh_stop_session,
            reset_media_permissions,
            mcp_configure,
            mcp_respond,
            youtube_poll_live_chat
        ])
        .run(tauri::generate_context!())
        .expect("error while running Fieldcast Tauri application");
}
