//! Embedded local-first HTTP + WebSocket signaling server (`axum`).
//!
//! Serves Fieldcast's bundled static SPA assets from Tauri's `AssetResolver`
//! and hosts `/ws/lan-beacon` (100% wire-compatible with `src/engine/roomSignaling.ts`
//! and `server.ts`) plus `/api/health` on the host machine's LAN interface so phones,
//! tablets, and laptops on the same Wi-Fi/Ethernet can join without touching the internet.

use axum::{
    body::Bytes,
    extract::{
        ws::{Message, WebSocket, WebSocketUpgrade},
        ConnectInfo, State as AxumState,
    },
    http::{header, HeaderMap, HeaderName, HeaderValue, StatusCode, Uri},
    response::{IntoResponse, Response},
    routing::{get, post},
    Json, Router,
};
use futures_util::{SinkExt, StreamExt};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::{
    collections::HashMap,
    net::SocketAddr,
    sync::{
        atomic::{AtomicU64, Ordering},
        Arc,
    },
    time::{Duration, SystemTime, UNIX_EPOCH},
};
use tauri::{AppHandle, Emitter};
use tokio::sync::{mpsc, oneshot, Mutex, RwLock};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LanServerStatus {
    pub running: bool,
    pub port: u16,
    pub lan_ip: String,
    pub http_url: String,
    pub ws_url: String,
    pub local_ws_url: String,
    pub connected_clients: usize,
    pub active_rooms: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct BeaconPeer {
    peer_id: String,
    display_name: String,
    role: String,
    room_code: String,
    room_title: String,
    quality_preset: String,
    announced_at: u64,
    #[serde(skip_serializing_if = "Option::is_none")]
    runtime_mode: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    supported_protocols: Option<Vec<String>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    iroh_ticket: Option<String>,
}

#[derive(Debug, Clone)]
struct RoomRecord {
    room_code: String,
    host_peer_id: String,
    host_name: String,
    room_title: String,
    host_runtime_mode: Option<String>,
    host_supported_protocols: Option<Vec<String>>,
    host_iroh_ticket: Option<String>,
    host_tx: mpsc::UnboundedSender<String>,
    pending_knocks: HashMap<String, mpsc::UnboundedSender<String>>,
    admitted_peers: HashMap<String, mpsc::UnboundedSender<String>>,
}

#[derive(Default)]
struct BeaconHub {
    peers: HashMap<String, BeaconPeer>,
    peer_sockets: HashMap<String, mpsc::UnboundedSender<String>>,
    rooms: HashMap<String, RoomRecord>,
}

struct ServerShared {
    app: AppHandle,
    hub: RwLock<BeaconHub>,
    mcp_enabled: RwLock<bool>,
    mcp_token: RwLock<String>,
    pending_mcp: Mutex<HashMap<String, oneshot::Sender<Option<Value>>>>,
    mcp_seq: AtomicU64,
}

struct RunningServer {
    port: u16,
    lan_ip: String,
    shutdown_tx: Option<oneshot::Sender<()>>,
    shared: Arc<ServerShared>,
}

#[derive(Default)]
pub struct LanServerManager {
    inner: Mutex<Option<RunningServer>>,
    mcp_config: Mutex<(bool, String)>,
}

fn now_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

pub fn detect_lan_ip() -> String {
    match local_ip_address::local_ip() {
        Ok(ip) if !ip.is_loopback() => ip.to_string(),
        _ => "127.0.0.1".to_string(),
    }
}

fn extract_protocols(msg: &Value, key: &str) -> Option<Vec<String>> {
    msg.get(key).and_then(|v| v.as_array()).map(|arr| {
        arr.iter()
            .filter_map(|item| item.as_str().map(|s| s.to_string()))
            .filter(|s| s == "webrtc" || s == "iroh-live")
            .collect()
    })
}

impl LanServerManager {
    pub async fn start(&self, app: AppHandle, preferred_port: u16) -> Result<LanServerStatus, String> {
        let mut guard = self.inner.lock().await;
        if let Some(existing) = guard.as_ref() {
            if preferred_port == 0 || existing.port == preferred_port {
                let hub = existing.shared.hub.read().await;
                return Ok(build_status(
                    true,
                    existing.port,
                    &existing.lan_ip,
                    hub.peer_sockets.len(),
                    hub.rooms.len(),
                ));
            }
            if let Some(mut prev) = guard.take() {
                if let Some(tx) = prev.shutdown_tx.take() {
                    let _ = tx.send(());
                }
            }
        }

        let bind_port = if preferred_port == 0 { 47832 } else { preferred_port };
        let listener =
            match tokio::net::TcpListener::bind(SocketAddr::from(([0, 0, 0, 0], bind_port))).await {
                Ok(l) => l,
                Err(_) => tokio::net::TcpListener::bind(SocketAddr::from(([0, 0, 0, 0], 0)))
                    .await
                    .map_err(|e| format!("Failed to bind embedded LAN server: {e}"))?,
            };

        let actual_port = listener
            .local_addr()
            .map_err(|e| format!("Could not read bound port: {e}"))?
            .port();
        let lan_ip = detect_lan_ip();

        let (saved_mcp_enabled, saved_mcp_token) = {
            let cfg = self.mcp_config.lock().await;
            (cfg.0, cfg.1.clone())
        };

        let shared = Arc::new(ServerShared {
            app,
            hub: RwLock::new(BeaconHub::default()),
            mcp_enabled: RwLock::new(saved_mcp_enabled),
            mcp_token: RwLock::new(saved_mcp_token),
            pending_mcp: Mutex::new(HashMap::new()),
            mcp_seq: AtomicU64::new(1),
        });

        let router = Router::new()
            .route("/ws/lan-beacon", get(ws_lan_beacon))
            .route("/api/health", get(api_health))
            .route("/mcp", post(api_mcp_handler))
            .fallback(get(serve_embedded_asset))
            .with_state(shared.clone());

        let (shutdown_tx, shutdown_rx) = oneshot::channel::<()>();

        tokio::spawn(async move {
            let server = axum::serve(
                listener,
                router.into_make_service_with_connect_info::<SocketAddr>(),
            )
            .with_graceful_shutdown(async {
                let _ = shutdown_rx.await;
            });
            if let Err(err) = server.await {
                eprintln!("[fieldcast] embedded LAN server stopped with error: {err}");
            }
        });

        *guard = Some(RunningServer {
            port: actual_port,
            lan_ip: lan_ip.clone(),
            shutdown_tx: Some(shutdown_tx),
            shared,
        });

        Ok(build_status(true, actual_port, &lan_ip, 0, 0))
    }

    pub async fn stop(&self) -> Result<LanServerStatus, String> {
        let mut guard = self.inner.lock().await;
        if let Some(mut running) = guard.take() {
            if let Some(tx) = running.shutdown_tx.take() {
                let _ = tx.send(());
            }
        }
        let lan_ip = detect_lan_ip();
        Ok(build_status(false, 0, &lan_ip, 0, 0))
    }

    pub async fn status(&self) -> LanServerStatus {
        let guard = self.inner.lock().await;
        if let Some(running) = guard.as_ref() {
            let hub = running.shared.hub.read().await;
            build_status(
                true,
                running.port,
                &running.lan_ip,
                hub.peer_sockets.len(),
                hub.rooms.len(),
            )
        } else {
            let lan_ip = detect_lan_ip();
            build_status(false, 0, &lan_ip, 0, 0)
        }
    }

    pub async fn configure_mcp(&self, enabled: bool, token: String) -> Result<bool, String> {
        {
            let mut cfg = self.mcp_config.lock().await;
            *cfg = (enabled, token.clone());
        }
        let guard = self.inner.lock().await;
        if let Some(running) = guard.as_ref() {
            *running.shared.mcp_enabled.write().await = enabled;
            *running.shared.mcp_token.write().await = token;
            Ok(true)
        } else if enabled {
            Err("Start the embedded LAN server first to expose the local MCP endpoint.".to_string())
        } else {
            Ok(false)
        }
    }

    pub async fn respond_mcp(&self, request_id: String, response: Option<Value>) -> Result<bool, String> {
        let guard = self.inner.lock().await;
        if let Some(running) = guard.as_ref() {
            let mut pending = running.shared.pending_mcp.lock().await;
            if let Some(tx) = pending.remove(&request_id) {
                let _ = tx.send(response);
                return Ok(true);
            }
        }
        Ok(false)
    }
}

fn build_status(
    running: bool,
    port: u16,
    lan_ip: &str,
    connected_clients: usize,
    active_rooms: usize,
) -> LanServerStatus {
    if running && port > 0 {
        LanServerStatus {
            running: true,
            port,
            lan_ip: lan_ip.to_string(),
            http_url: format!("http://{lan_ip}:{port}"),
            ws_url: format!("ws://{lan_ip}:{port}/ws/lan-beacon"),
            local_ws_url: format!("ws://127.0.0.1:{port}/ws/lan-beacon"),
            connected_clients,
            active_rooms,
        }
    } else {
        LanServerStatus {
            running: false,
            port: 0,
            lan_ip: lan_ip.to_string(),
            http_url: String::new(),
            ws_url: String::new(),
            local_ws_url: String::new(),
            connected_clients: 0,
            active_rooms: 0,
        }
    }
}

async fn api_health(AxumState(shared): AxumState<Arc<ServerShared>>) -> Json<Value> {
    let hub = shared.hub.read().await;
    let mcp_enabled = *shared.mcp_enabled.read().await;
    Json(json!({
        "status": "ok",
        "embedded": true,
        "beaconPeers": hub.peers.len(),
        "activeRooms": hub.rooms.len(),
        "mcpEnabled": mcp_enabled,
        "ffmpegAvailable": false
    }))
}

fn constant_time_eq(a: &[u8], b: &[u8]) -> bool {
    if a.len() != b.len() {
        return false;
    }
    let mut diff: u8 = 0;
    for (x, y) in a.iter().zip(b.iter()) {
        diff |= x ^ y;
    }
    diff == 0
}

fn is_loopback_origin(origin: &str) -> bool {
    let lower = origin.to_ascii_lowercase();
    lower.starts_with("http://127.0.0.1")
        || lower.starts_with("http://localhost")
        || lower.starts_with("http://[::1]")
        || lower.starts_with("https://127.0.0.1")
        || lower.starts_with("https://localhost")
}

/// Local-only Streamable HTTP MCP endpoint (`POST /mcp`).
/// Enforces loopback socket binding, rejects non-loopback Origin headers,
/// and validates the ephemeral session Bearer token in constant time.
async fn api_mcp_handler(
    ConnectInfo(addr): ConnectInfo<SocketAddr>,
    headers: HeaderMap,
    AxumState(shared): AxumState<Arc<ServerShared>>,
    body: Bytes,
) -> Response {
    if !addr.ip().is_loopback() {
        return (
            StatusCode::FORBIDDEN,
            Json(json!({
                "jsonrpc": "2.0",
                "id": null,
                "error": { "code": -32003, "message": "MCP endpoint is restricted to local loopback clients (127.0.0.1 / ::1)." }
            })),
        )
            .into_response();
    }

    if let Some(origin_val) = headers.get(header::ORIGIN).and_then(|v| v.to_str().ok()) {
        if !is_loopback_origin(origin_val) {
            return (
                StatusCode::FORBIDDEN,
                Json(json!({
                    "jsonrpc": "2.0",
                    "id": null,
                    "error": { "code": -32003, "message": "Cross-origin browser access to local MCP is not permitted." }
                })),
            )
                .into_response();
        }
    }

    let enabled = *shared.mcp_enabled.read().await;
    let expected_token = shared.mcp_token.read().await.clone();
    if !enabled || expected_token.is_empty() {
        return (
            StatusCode::SERVICE_UNAVAILABLE,
            Json(json!({
                "jsonrpc": "2.0",
                "id": null,
                "error": { "code": -32000, "message": "Fieldcast MCP Server is disabled. Enable it in Studio -> Automation." }
            })),
        )
            .into_response();
    }

    let auth_header = headers
        .get(header::AUTHORIZATION)
        .and_then(|v| v.to_str().ok())
        .unwrap_or("");
    let provided_token = auth_header.strip_prefix("Bearer ").unwrap_or("").trim();
    if provided_token.is_empty() || !constant_time_eq(provided_token.as_bytes(), expected_token.as_bytes()) {
        return (
            StatusCode::UNAUTHORIZED,
            Json(json!({
                "jsonrpc": "2.0",
                "id": null,
                "error": { "code": -32001, "message": "Unauthorized: invalid or missing Bearer token." }
            })),
        )
            .into_response();
    }

    if body.len() > 512 * 1024 {
        return (
            StatusCode::PAYLOAD_TOO_LARGE,
            Json(json!({
                "jsonrpc": "2.0",
                "id": null,
                "error": { "code": -32600, "message": "MCP request payload exceeds 512KB limit." }
            })),
        )
            .into_response();
    }

    let Ok(payload) = serde_json::from_slice::<Value>(&body) else {
        return (
            StatusCode::BAD_REQUEST,
            Json(json!({
                "jsonrpc": "2.0",
                "id": null,
                "error": { "code": -32700, "message": "Invalid JSON-RPC 2.0 payload." }
            })),
        )
            .into_response();
    };

    if payload.get("jsonrpc").and_then(|v| v.as_str()) != Some("2.0")
        || payload.get("method").and_then(|v| v.as_str()).is_none()
    {
        return (
            StatusCode::BAD_REQUEST,
            Json(json!({
                "jsonrpc": "2.0",
                "id": payload.get("id").cloned().unwrap_or(Value::Null),
                "error": { "code": -32600, "message": "Invalid JSON-RPC 2.0 request envelope." }
            })),
        )
            .into_response();
    }

    let seq = shared.mcp_seq.fetch_add(1, Ordering::Relaxed);
    let request_id = format!("mcp-rust-{}-{seq}", now_ms());
    let (tx, rx) = oneshot::channel::<Option<Value>>();

    {
        let mut pending = shared.pending_mcp.lock().await;
        pending.insert(request_id.clone(), tx);
    }

    let emit_result = shared.app.emit(
        "mcp:request",
        json!({
            "requestId": request_id,
            "payload": payload,
        }),
    );

    if emit_result.is_err() {
        let mut pending = shared.pending_mcp.lock().await;
        pending.remove(&request_id);
        return (
            StatusCode::SERVICE_UNAVAILABLE,
            Json(json!({
                "jsonrpc": "2.0",
                "id": Value::Null,
                "error": { "code": -32000, "message": "Failed to dispatch MCP request to Studio host." }
            })),
        )
            .into_response();
    }

    let session_header = headers
        .get("mcp-session-id")
        .and_then(|v| v.to_str().ok())
        .map(|s| s.to_string())
        .unwrap_or_else(|| "fieldcast-local".to_string());

    match tokio::time::timeout(Duration::from_secs(12), rx).await {
        Ok(Ok(None)) => StatusCode::ACCEPTED.into_response(),
        Ok(Ok(Some(reply))) => {
            let mut resp = (StatusCode::OK, Json(reply)).into_response();
            if let Ok(hv) = HeaderValue::from_str(&session_header) {
                resp.headers_mut()
                    .insert(HeaderName::from_static("mcp-session-id"), hv);
            }
            resp
        }
        _ => {
            let mut pending = shared.pending_mcp.lock().await;
            pending.remove(&request_id);
            (
                StatusCode::GATEWAY_TIMEOUT,
                Json(json!({
                    "jsonrpc": "2.0",
                    "id": Value::Null,
                    "error": { "code": -32002, "message": "Fieldcast Studio host did not respond to MCP request in time." }
                })),
            )
                .into_response()
        }
    }
}

/// Strictly confined static SPA asset handler using Tauri's compiled AssetResolver.
async fn serve_embedded_asset(
    AxumState(shared): AxumState<Arc<ServerShared>>,
    uri: Uri,
) -> Response {
    let raw_path = uri.path();
    if raw_path.contains("..") || raw_path.contains('\\') || raw_path.contains('\0') {
        return (StatusCode::BAD_REQUEST, "Invalid asset path").into_response();
    }

    let trimmed = raw_path.trim_start_matches('/');
    let lookup_path = if trimmed.is_empty() {
        "index.html".to_string()
    } else {
        trimmed.to_string()
    };

    let resolver = shared.app.asset_resolver();
    if let Some(asset) = resolver.get(lookup_path.clone()) {
        return build_asset_response(asset);
    }

    if !lookup_path.contains('.') {
        if let Some(index_asset) = resolver.get("index.html".to_string()) {
            return build_asset_response(index_asset);
        }
    }

    (
        StatusCode::NOT_FOUND,
        [(header::CONTENT_TYPE, "text/plain; charset=utf-8")],
        "Asset not found in bundled Fieldcast desktop build (WebSocket signaling is active at /ws/lan-beacon).",
    )
        .into_response()
}

fn build_asset_response(asset: tauri::Asset) -> Response {
    let mime = asset.mime_type().to_string();
    let bytes = asset.bytes().to_vec();
    Response::builder()
        .status(StatusCode::OK)
        .header(header::CONTENT_TYPE, mime)
        .header(header::CACHE_CONTROL, "no-cache")
        .body(axum::body::Body::from(bytes))
        .unwrap_or_else(|_| StatusCode::INTERNAL_SERVER_ERROR.into_response())
}

async fn ws_lan_beacon(
    ws: WebSocketUpgrade,
    AxumState(shared): AxumState<Arc<ServerShared>>,
) -> Response {
    ws.on_upgrade(move |socket| handle_ws_connection(socket, shared))
}

async fn handle_ws_connection(socket: WebSocket, shared: Arc<ServerShared>) {
    let (mut ws_tx, mut ws_rx) = socket.split();
    let (out_tx, mut out_rx) = mpsc::unbounded_channel::<String>();

    let writer_task = tokio::spawn(async move {
        while let Some(msg) = out_rx.recv().await {
            if ws_tx.send(Message::Text(msg.into())).await.is_err() {
                break;
            }
        }
    });

    {
        let hub = shared.hub.read().await;
        let peers_list: Vec<&BeaconPeer> = hub.peers.values().collect();
        let _ = out_tx.send(json!({ "type": "lan:peers", "peers": peers_list }).to_string());
    }

    let mut registered_peer_id: Option<String> = None;
    let mut hosted_room_code: Option<String> = None;

    while let Some(frame_result) = ws_rx.next().await {
        let Ok(frame) = frame_result else {
            break;
        };
        let text = match frame {
            Message::Text(t) => t.to_string(),
            Message::Close(_) => break,
            _ => continue,
        };

        if text.len() > 512 * 1024 {
            continue;
        }

        let Ok(msg) = serde_json::from_str::<Value>(&text) else {
            continue;
        };
        let Some(msg_type) = msg.get("type").and_then(|v| v.as_str()) else {
            continue;
        };

        match msg_type {
            "lan:announce" => {
                let peer_id = msg.get("peerId").and_then(|v| v.as_str()).unwrap_or("").trim();
                if peer_id.is_empty() {
                    continue;
                }
                let peer = BeaconPeer {
                    peer_id: peer_id.to_string(),
                    display_name: msg
                        .get("displayName")
                        .and_then(|v| v.as_str())
                        .unwrap_or("Fieldcast Node")
                        .chars()
                        .take(80)
                        .collect(),
                    role: msg
                        .get("role")
                        .and_then(|v| v.as_str())
                        .unwrap_or("guest")
                        .to_string(),
                    room_code: msg
                        .get("roomCode")
                        .and_then(|v| v.as_str())
                        .unwrap_or("FC-LOCAL")
                        .to_uppercase(),
                    room_title: msg
                        .get("roomTitle")
                        .or_else(|| msg.get("studioTitle"))
                        .and_then(|v| v.as_str())
                        .unwrap_or("Fieldcast Studio")
                        .chars()
                        .take(100)
                        .collect(),
                    quality_preset: msg
                        .get("qualityPreset")
                        .and_then(|v| v.as_str())
                        .unwrap_or("1080p + 48kHz WAV")
                        .to_string(),
                    announced_at: now_ms(),
                    runtime_mode: msg
                        .get("runtimeMode")
                        .and_then(|v| v.as_str())
                        .map(|s| s.to_string()),
                    supported_protocols: extract_protocols(&msg, "supportedProtocols"),
                    iroh_ticket: msg
                        .get("irohTicket")
                        .and_then(|v| v.as_str())
                        .map(|s| s.to_string()),
                };
                registered_peer_id = Some(peer_id.to_string());

                let mut hub = shared.hub.write().await;
                hub.peers.insert(peer_id.to_string(), peer);
                hub.peer_sockets.insert(peer_id.to_string(), out_tx.clone());
                broadcast_peers_locked(&hub);
            }
            "lan:unannounce" => {
                if let Some(pid) = msg.get("peerId").and_then(|v| v.as_str()) {
                    let mut hub = shared.hub.write().await;
                    hub.peers.remove(pid);
                    hub.peer_sockets.remove(pid);
                    broadcast_peers_locked(&hub);
                }
            }
            "lan:list" => {
                let hub = shared.hub.read().await;
                let peers_list: Vec<&BeaconPeer> = hub.peers.values().collect();
                let _ = out_tx.send(json!({ "type": "lan:peers", "peers": peers_list }).to_string());
            }
            "lan:signal" => {
                let target_peer_id = msg
                    .get("targetPeerId")
                    .or_else(|| msg.get("toPeerId"))
                    .and_then(|v| v.as_str())
                    .unwrap_or("");
                let from_peer_id = msg
                    .get("fromPeerId")
                    .and_then(|v| v.as_str())
                    .or(registered_peer_id.as_deref())
                    .unwrap_or("");
                if target_peer_id.is_empty() || from_peer_id.is_empty() {
                    continue;
                }
                let hub = shared.hub.read().await;
                if let Some(target_tx) = hub.peer_sockets.get(target_peer_id) {
                    let envelope = json!({
                        "type": "lan:signal",
                        "fromPeerId": from_peer_id,
                        "displayName": msg.get("displayName").and_then(|v| v.as_str()).unwrap_or("Peer"),
                        "role": msg.get("role").and_then(|v| v.as_str()).unwrap_or("guest"),
                        "payload": msg.get("payload").cloned().unwrap_or(Value::Null),
                    });
                    let _ = target_tx.send(envelope.to_string());
                }
            }
            "room:register" => {
                let room_code = msg
                    .get("roomCode")
                    .and_then(|v| v.as_str())
                    .unwrap_or("")
                    .trim()
                    .to_uppercase();
                let host_peer_id = msg
                    .get("hostPeerId")
                    .or_else(|| msg.get("peerId"))
                    .and_then(|v| v.as_str())
                    .unwrap_or("")
                    .trim();
                if room_code.is_empty() || host_peer_id.is_empty() {
                    continue;
                }
                registered_peer_id = Some(host_peer_id.to_string());
                hosted_room_code = Some(room_code.clone());

                let host_name = msg
                    .get("hostName")
                    .or_else(|| msg.get("displayName"))
                    .and_then(|v| v.as_str())
                    .unwrap_or("Host")
                    .to_string();
                let room_title = msg
                    .get("roomTitle")
                    .or_else(|| msg.get("studioTitle"))
                    .and_then(|v| v.as_str())
                    .unwrap_or("Fieldcast Studio")
                    .to_string();
                let host_runtime_mode = msg
                    .get("runtimeMode")
                    .and_then(|v| v.as_str())
                    .map(|s| s.to_string());
                let host_supported_protocols = extract_protocols(&msg, "supportedProtocols");
                let host_iroh_ticket = msg
                    .get("irohTicket")
                    .and_then(|v| v.as_str())
                    .map(|s| s.to_string());

                let mut hub = shared.hub.write().await;
                hub.peer_sockets
                    .insert(host_peer_id.to_string(), out_tx.clone());
                let entry = hub.rooms.entry(room_code.clone()).or_insert_with(|| RoomRecord {
                    room_code: room_code.clone(),
                    host_peer_id: host_peer_id.to_string(),
                    host_name: host_name.clone(),
                    room_title: room_title.clone(),
                    host_runtime_mode: host_runtime_mode.clone(),
                    host_supported_protocols: host_supported_protocols.clone(),
                    host_iroh_ticket: host_iroh_ticket.clone(),
                    host_tx: out_tx.clone(),
                    pending_knocks: HashMap::new(),
                    admitted_peers: HashMap::new(),
                });
                entry.host_peer_id = host_peer_id.to_string();
                entry.host_name = host_name;
                entry.room_title = room_title;
                entry.host_runtime_mode = host_runtime_mode;
                entry.host_supported_protocols = host_supported_protocols;
                entry.host_iroh_ticket = host_iroh_ticket;
                entry.host_tx = out_tx.clone();
            }
            "room:knock" => {
                let room_code = msg
                    .get("roomCode")
                    .and_then(|v| v.as_str())
                    .unwrap_or("")
                    .trim()
                    .to_uppercase();
                let peer_id = msg.get("peerId").and_then(|v| v.as_str()).unwrap_or("").trim();
                let display_name = msg
                    .get("displayName")
                    .and_then(|v| v.as_str())
                    .unwrap_or("Guest")
                    .chars()
                    .take(80)
                    .collect::<String>();
                let source_summary = msg
                    .get("sourceSummary")
                    .and_then(|v| v.as_str())
                    .unwrap_or("1 Camera")
                    .to_string();
                let via = msg
                    .get("via")
                    .and_then(|v| v.as_str())
                    .unwrap_or("invite-link");
                let runtime_mode = msg.get("runtimeMode").and_then(|v| v.as_str());
                let supported_protocols = extract_protocols(&msg, "supportedProtocols");
                let iroh_ticket = msg.get("irohTicket").and_then(|v| v.as_str());
                let requested_manager = msg
                    .get("requestedManager")
                    .and_then(|v| v.as_bool())
                    .unwrap_or(false);
                let manager_token = msg
                    .get("managerToken")
                    .and_then(|v| v.as_str())
                    .map(|s| s.chars().take(128).collect::<String>());

                if room_code.is_empty() || peer_id.is_empty() {
                    continue;
                }
                registered_peer_id = Some(peer_id.to_string());

                let mut hub = shared.hub.write().await;
                hub.peer_sockets.insert(peer_id.to_string(), out_tx.clone());
                let Some(room) = hub.rooms.get_mut(&room_code) else {
                    let _ = out_tx.send(
                        json!({
                            "type": "room:error",
                            "roomCode": room_code,
                            "message": format!("Room {room_code} is not active on this local host.")
                        })
                        .to_string(),
                    );
                    continue;
                };

                if via == "lan" {
                    room.admitted_peers
                        .insert(peer_id.to_string(), out_tx.clone());
                    let _ = out_tx.send(
                        json!({
                            "type": "room:admitted",
                            "roomCode": room.room_code,
                            "hostPeerId": room.host_peer_id,
                            "hostName": room.host_name,
                            "roomTitle": room.room_title,
                            "hostRuntimeMode": room.host_runtime_mode,
                            "hostSupportedProtocols": room.host_supported_protocols,
                            "hostIrohTicket": room.host_iroh_ticket,
                        })
                        .to_string(),
                    );
                    let _ = room.host_tx.send(
                        json!({
                            "type": "room:peer-auto-admitted",
                            "roomCode": room.room_code,
                            "peerId": peer_id,
                            "displayName": display_name,
                            "sourceSummary": source_summary,
                            "runtimeMode": runtime_mode,
                            "supportedProtocols": supported_protocols,
                            "irohTicket": iroh_ticket,
                            "requestedManager": requested_manager,
                            "managerToken": manager_token,
                        })
                        .to_string(),
                    );
                } else {
                    room.pending_knocks
                        .insert(peer_id.to_string(), out_tx.clone());
                    let _ = out_tx.send(
                        json!({
                            "type": "room:waiting",
                            "roomCode": room.room_code,
                            "hostName": room.host_name,
                            "roomTitle": room.room_title,
                        })
                        .to_string(),
                    );
                    let _ = room.host_tx.send(
                        json!({
                            "type": "room:knock",
                            "roomCode": room.room_code,
                            "peerId": peer_id,
                            "displayName": display_name,
                            "sourceSummary": source_summary,
                            "requestedAt": now_ms(),
                            "runtimeMode": runtime_mode,
                            "supportedProtocols": supported_protocols,
                            "irohTicket": iroh_ticket,
                            "requestedManager": requested_manager,
                            "managerToken": manager_token,
                        })
                        .to_string(),
                    );
                }
            }
            "room:admit" => {
                let room_code = msg
                    .get("roomCode")
                    .and_then(|v| v.as_str())
                    .unwrap_or("")
                    .trim()
                    .to_uppercase();
                let target_peer_id = msg
                    .get("guestPeerId")
                    .or_else(|| msg.get("peerId"))
                    .and_then(|v| v.as_str())
                    .unwrap_or("");
                let mut hub = shared.hub.write().await;
                if let Some(room) = hub.rooms.get_mut(&room_code) {
                    if let Some(guest_tx) = room.pending_knocks.remove(target_peer_id) {
                        room.admitted_peers
                            .insert(target_peer_id.to_string(), guest_tx.clone());
                        let _ = guest_tx.send(
                            json!({
                                "type": "room:admitted",
                                "roomCode": room.room_code,
                                "hostPeerId": room.host_peer_id,
                                "hostName": room.host_name,
                                "roomTitle": room.room_title,
                                "hostRuntimeMode": room.host_runtime_mode,
                                "hostSupportedProtocols": room.host_supported_protocols,
                                "hostIrohTicket": room.host_iroh_ticket,
                            })
                            .to_string(),
                        );
                    }
                }
            }
            "room:decline" => {
                let room_code = msg
                    .get("roomCode")
                    .and_then(|v| v.as_str())
                    .unwrap_or("")
                    .trim()
                    .to_uppercase();
                let target_peer_id = msg
                    .get("guestPeerId")
                    .or_else(|| msg.get("peerId"))
                    .and_then(|v| v.as_str())
                    .unwrap_or("");
                let reason = msg
                    .get("reason")
                    .and_then(|v| v.as_str())
                    .unwrap_or("Host declined the join request.");
                let mut hub = shared.hub.write().await;
                if let Some(room) = hub.rooms.get_mut(&room_code) {
                    if let Some(guest_tx) = room.pending_knocks.remove(target_peer_id) {
                        let _ = guest_tx.send(
                            json!({
                                "type": "room:declined",
                                "roomCode": room.room_code,
                                "reason": reason,
                            })
                            .to_string(),
                        );
                    }
                }
            }
            _ => {}
        }
    }

    {
        let mut hub = shared.hub.write().await;
        if let Some(pid) = registered_peer_id.as_deref() {
            hub.peers.remove(pid);
            hub.peer_sockets.remove(pid);
            for room in hub.rooms.values_mut() {
                room.pending_knocks.remove(pid);
                room.admitted_peers.remove(pid);
            }
        }
        if let Some(code) = hosted_room_code.as_deref() {
            if let Some(room) = hub.rooms.get(code) {
                if Some(room.host_peer_id.as_str()) == registered_peer_id.as_deref() {
                    hub.rooms.remove(code);
                }
            }
        }
        broadcast_peers_locked(&hub);
    }

    writer_task.abort();
}

fn broadcast_peers_locked(hub: &BeaconHub) {
    let peers_list: Vec<&BeaconPeer> = hub.peers.values().collect();
    let payload = json!({ "type": "lan:peers", "peers": peers_list }).to_string();
    for tx in hub.peer_sockets.values() {
        let _ = tx.send(payload.clone());
    }
}
