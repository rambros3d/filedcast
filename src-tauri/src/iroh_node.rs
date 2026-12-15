//! Real pure-Rust `iroh` 1.0 QUIC endpoint for local-first & WAN P2P transport.
//!
//! Supports three explicit network postures:
//! - `lan-only` (default): `Endpoint::builder(presets::Empty)` (relays disabled, no external DNS/pkarr).
//! - `iroh-wan`: `Endpoint::builder(presets::N0)` (end-to-end encrypted n0 relay + hole-punching).
//! - `custom-relay`: `Endpoint::builder(presets::Empty).relay_mode(RelayMode::Custom(...))`.
//!
//! Multiplexes Studio Control JSON, chunked live Media segments (WebM/Opus/VP8),
//! and SHA-256 verified ISO chunks over independent QUIC unidirectional streams
//! under ALPN `fieldcast/studio/1`.

use base64::{engine::general_purpose::STANDARD as BASE64, Engine as _};
use iroh::{
    endpoint::{presets, Connection},
    Endpoint, RelayMap, RelayMode, RelayUrl,
};
use iroh_tickets::endpoint::EndpointTicket;
use serde::{Deserialize, Serialize};
use std::{collections::HashMap, sync::Arc, time::Duration};
use tauri::{AppHandle, Emitter};
use tokio::sync::{Mutex, RwLock};

pub const STUDIO_ALPN: &[u8] = b"fieldcast/studio/1";
const MAX_FRAME_HEADER_BYTES: usize = 64 * 1024;
const MAX_FRAME_PAYLOAD_BYTES: usize = 16 * 1024 * 1024;

const FRAME_HELLO: u8 = 1;
const FRAME_CONTROL: u8 = 2;
const FRAME_MEDIA: u8 = 3;
const FRAME_ISO: u8 = 4;
const FRAME_SIGNAL: u8 = 5;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct IrohEndpointStatus {
    pub active: bool,
    pub posture: String,
    pub relay_url: Option<String>,
    pub endpoint_id: Option<String>,
    pub ticket: Option<String>,
    pub connected_peers: usize,
    pub native_quic_enabled: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct IrohHostSessionInfo {
    pub node_id: String,
    pub ticket: String,
    pub program_namespace: String,
    pub native_quic_enabled: bool,
    pub posture: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct IrohConnectResult {
    pub connected: bool,
    pub peer_node_id: Option<String>,
    pub error: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct HelloHeader {
    peer_id: String,
    display_name: String,
    role: String,
    room_code: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct ControlHeader {
    from_peer_id: String,
    room_code: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct MediaHeader {
    from_peer_id: String,
    source_id: String,
    mime_type: String,
    is_init: bool,
    seq: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct IsoHeader {
    from_peer_id: String,
    session_id: String,
    chunk_key: String,
    sha256: String,
    byte_length: u64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct PeerConnectedEvent {
    peer_id: String,
    endpoint_id: String,
    display_name: String,
    role: String,
    room_code: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct PeerDisconnectedEvent {
    peer_id: String,
    endpoint_id: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct InboundCommandEvent {
    from_peer_id: String,
    room_code: String,
    command_json: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct InboundMediaEvent {
    from_peer_id: String,
    source_id: String,
    mime_type: String,
    is_init: bool,
    seq: u64,
    data_base64: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct SignalHeader {
    from_peer_id: String,
    target_peer_id: String,
    room_code: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct InboundIsoEvent {
    from_peer_id: String,
    session_id: String,
    chunk_key: String,
    sha256: String,
    byte_length: u64,
    data_base64: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct InboundSignalEvent {
    from_peer_id: String,
    remote_endpoint_id: String,
    room_code: String,
    envelope_json: String,
}

struct ActiveNode {
    endpoint: Endpoint,
    posture: String,
    custom_relay_url: Option<String>,
    accept_task: tokio::task::JoinHandle<()>,
}

#[derive(Clone)]
struct LocalIdentity {
    peer_id: String,
    display_name: String,
    role: String,
    room_code: String,
}

impl Default for LocalIdentity {
    fn default() -> Self {
        Self {
            peer_id: "local-node".to_string(),
            display_name: "Fieldcast Node".to_string(),
            role: "host".to_string(),
            room_code: "FC-LOCAL".to_string(),
        }
    }
}

pub struct IrohNodeManager {
    node: Mutex<Option<ActiveNode>>,
    peers: Arc<RwLock<HashMap<String, Connection>>>,
    local_identity: Arc<RwLock<LocalIdentity>>,
    posture: RwLock<String>,
    custom_relay_url: RwLock<Option<String>>,
}

impl Default for IrohNodeManager {
    fn default() -> Self {
        Self {
            node: Mutex::new(None),
            peers: Arc::new(RwLock::new(HashMap::new())),
            local_identity: Arc::new(RwLock::new(LocalIdentity::default())),
            posture: RwLock::new("lan-only".to_string()),
            custom_relay_url: RwLock::new(None),
        }
    }
}

impl IrohNodeManager {
    pub async fn configure_endpoint(
        &self,
        app: AppHandle,
        posture: String,
        custom_relay_url: Option<String>,
    ) -> Result<IrohEndpointStatus, String> {
        let normalized_posture = match posture.as_str() {
            "iroh-wan" => "iroh-wan".to_string(),
            "custom-relay" => "custom-relay".to_string(),
            _ => "lan-only".to_string(),
        };

        let cleaned_relay = custom_relay_url
            .map(|u| u.trim().to_string())
            .filter(|u| !u.is_empty());

        // Validate custom relay URL early before tearing down an active endpoint.
        let parsed_custom_url: Option<RelayUrl> = if normalized_posture == "custom-relay" {
            let Some(ref raw) = cleaned_relay else {
                return Err("Custom relay posture requires a valid https:// or http:// relay URL.".to_string());
            };
            if !(raw.starts_with("https://") || raw.starts_with("http://")) {
                return Err("Custom Iroh relay URL must start with https:// or http://.".to_string());
            }
            let parsed = raw
                .parse::<RelayUrl>()
                .map_err(|e| format!("Invalid Iroh relay URL: {e}"))?;
            Some(parsed)
        } else {
            None
        };

        // Tear down any previous endpoint cleanly.
        self.shutdown_node().await;

        let endpoint = match normalized_posture.as_str() {
            "iroh-wan" => Endpoint::builder(presets::N0)
                .alpns(vec![STUDIO_ALPN.to_vec()])
                .bind()
                .await
                .map_err(|e| format!("Failed to bind Iroh WAN endpoint: {e}"))?,
            "custom-relay" => {
                let relay_url = parsed_custom_url.expect("validated above");
                Endpoint::builder(presets::Empty)
                    .crypto_provider(Arc::new(rustls::crypto::ring::default_provider()))
                    .relay_mode(RelayMode::Custom(RelayMap::from_iter([relay_url])))
                    .alpns(vec![STUDIO_ALPN.to_vec()])
                    .bind()
                    .await
                    .map_err(|e| format!("Failed to bind Iroh custom-relay endpoint: {e}"))?
            }
            _ => Endpoint::builder(presets::Empty)
                .crypto_provider(Arc::new(rustls::crypto::ring::default_provider()))
                .alpns(vec![STUDIO_ALPN.to_vec()])
                .bind()
                .await
                .map_err(|e| format!("Failed to bind Iroh LAN-only endpoint: {e}"))?,
        };

        // When using a relay, give the endpoint up to 2.5s to discover its home relay
        // so generated EndpointTickets include the relay hint immediately.
        if normalized_posture != "lan-only" {
            let _ = tokio::time::timeout(Duration::from_millis(2500), endpoint.online()).await;
        }

        let accept_endpoint = endpoint.clone();
        let peers_ref = self.peers.clone();
        let local_id_ref = self.local_identity.clone();
        let app_clone = app.clone();

        let accept_task = tokio::spawn(async move {
            while let Some(incoming) = accept_endpoint.accept().await {
                let peers_for_conn = peers_ref.clone();
                let local_for_conn = local_id_ref.clone();
                let app_for_conn = app_clone.clone();
                tokio::spawn(async move {
                    match incoming.await {
                        Ok(conn) => {
                            // Send our Hello frame immediately so the dialer knows our peer ID.
                            let identity = local_for_conn.read().await.clone();
                            let _ = send_frame(
                                &conn,
                                FRAME_HELLO,
                                &HelloHeader {
                                    peer_id: identity.peer_id,
                                    display_name: identity.display_name,
                                    role: identity.role,
                                    room_code: identity.room_code,
                                },
                                &[],
                            )
                            .await;
                            drive_connection(conn, None, peers_for_conn, app_for_conn).await;
                        }
                        Err(err) => {
                            eprintln!("[fieldcast/iroh] incoming handshake failed: {err}");
                        }
                    }
                });
            }
        });

        *self.posture.write().await = normalized_posture.clone();
        *self.custom_relay_url.write().await = cleaned_relay.clone();
        *self.node.lock().await = Some(ActiveNode {
            endpoint,
            posture: normalized_posture,
            custom_relay_url: cleaned_relay,
            accept_task,
        });

        Ok(self.status().await)
    }

    async fn ensure_bound(&self, app: AppHandle) -> Result<Endpoint, String> {
        {
            let guard = self.node.lock().await;
            if let Some(active) = guard.as_ref() {
                return Ok(active.endpoint.clone());
            }
        }
        let posture = self.posture.read().await.clone();
        let relay = self.custom_relay_url.read().await.clone();
        self.configure_endpoint(app, posture, relay).await?;
        let guard = self.node.lock().await;
        guard
            .as_ref()
            .map(|a| a.endpoint.clone())
            .ok_or_else(|| "Iroh endpoint failed to initialize".to_string())
    }

    pub async fn start_host(
        &self,
        app: AppHandle,
        room_code: String,
        peer_id: String,
        display_name: Option<String>,
        program_namespace: String,
    ) -> Result<IrohHostSessionInfo, String> {
        {
            let mut id = self.local_identity.write().await;
            id.peer_id = peer_id;
            id.room_code = room_code.to_uppercase();
            id.role = "host".to_string();
            if let Some(name) = display_name {
                if !name.trim().is_empty() {
                    id.display_name = name.trim().to_string();
                }
            }
        }

        let endpoint = self.ensure_bound(app).await?;
        let posture = self.posture.read().await.clone();
        if posture != "lan-only" {
            let _ = tokio::time::timeout(Duration::from_millis(1500), endpoint.online()).await;
        }

        let addr = endpoint.addr();
        let node_id = endpoint.id().to_string();
        let ticket = EndpointTicket::new(addr).to_string();

        Ok(IrohHostSessionInfo {
            node_id,
            ticket,
            program_namespace,
            native_quic_enabled: true,
            posture,
        })
    }

    pub async fn connect_ticket(
        &self,
        app: AppHandle,
        room_code: String,
        peer_id: String,
        ticket_str: String,
        role: String,
        display_name: Option<String>,
    ) -> Result<IrohConnectResult, String> {
        let trimmed_ticket = ticket_str.trim();
        let parsed_ticket: EndpointTicket = match trimmed_ticket.parse() {
            Ok(t) => t,
            Err(err) => {
                return Ok(IrohConnectResult {
                    connected: false,
                    peer_node_id: None,
                    error: Some(format!("Invalid Iroh EndpointTicket: {err}")),
                });
            }
        };

        {
            let mut id = self.local_identity.write().await;
            id.peer_id = peer_id.clone();
            id.room_code = room_code.to_uppercase();
            id.role = role.clone();
            if let Some(name) = display_name {
                if !name.trim().is_empty() {
                    id.display_name = name.trim().to_string();
                }
            }
        }

        let endpoint = self.ensure_bound(app.clone()).await?;
        let remote_addr = parsed_ticket.endpoint_addr().clone();
        let remote_id_str = remote_addr.id.to_string();

        let connect_fut = endpoint.connect(remote_addr, STUDIO_ALPN);
        let conn = match tokio::time::timeout(Duration::from_secs(12), connect_fut).await {
            Ok(Ok(c)) => c,
            Ok(Err(err)) => {
                return Ok(IrohConnectResult {
                    connected: false,
                    peer_node_id: None,
                    error: Some(format!("Iroh QUIC connect failed: {err}")),
                });
            }
            Err(_) => {
                return Ok(IrohConnectResult {
                    connected: false,
                    peer_node_id: None,
                    error: Some(
                        "Timed out dialing Iroh peer. If across different networks, switch Network Posture to Iroh WAN."
                            .to_string(),
                    ),
                });
            }
        };

        // Send Hello immediately on connect.
        let identity = self.local_identity.read().await.clone();
        let _ = send_frame(
            &conn,
            FRAME_HELLO,
            &HelloHeader {
                peer_id: identity.peer_id,
                display_name: identity.display_name,
                role: identity.role,
                room_code: identity.room_code,
            },
            &[],
        )
        .await;

        let peers_ref = self.peers.clone();
        peers_ref
            .write()
            .await
            .insert(remote_id_str.clone(), conn.clone());

        tokio::spawn(async move {
            drive_connection(conn, Some(remote_id_str), peers_ref, app).await;
        });

        Ok(IrohConnectResult {
            connected: true,
            peer_node_id: Some(parsed_ticket.endpoint_addr().id.to_string()),
            error: None,
        })
    }

    pub async fn broadcast_command(&self, room_code: String, command_json: String) -> Result<bool, String> {
        let from_peer_id = self.local_identity.read().await.peer_id.clone();
        let conns: Vec<Connection> = self.peers.read().await.values().cloned().collect();
        if conns.is_empty() {
            return Ok(false);
        }

        let header = ControlHeader {
            from_peer_id,
            room_code,
        };
        let payload = command_json.into_bytes();
        let mut delivered = false;
        for conn in conns {
            if send_frame(&conn, FRAME_CONTROL, &header, &payload).await.is_ok() {
                delivered = true;
            }
        }
        Ok(delivered)
    }

    pub async fn send_media_segment(
        &self,
        source_id: String,
        mime_type: String,
        is_init: bool,
        seq: u64,
        data_base64: String,
    ) -> Result<bool, String> {
        let conns: Vec<Connection> = self.peers.read().await.values().cloned().collect();
        if conns.is_empty() {
            return Ok(false);
        }

        let bytes = BASE64
            .decode(data_base64.as_bytes())
            .map_err(|e| format!("Invalid base64 media segment: {e}"))?;
        if bytes.len() > MAX_FRAME_PAYLOAD_BYTES {
            return Err("Media segment exceeds 16 MiB frame limit".to_string());
        }

        let from_peer_id = self.local_identity.read().await.peer_id.clone();
        let header = MediaHeader {
            from_peer_id,
            source_id,
            mime_type,
            is_init,
            seq,
        };

        let mut delivered = false;
        for conn in conns {
            if send_frame(&conn, FRAME_MEDIA, &header, &bytes).await.is_ok() {
                delivered = true;
            }
        }
        Ok(delivered)
    }

    pub async fn sync_iso_blob(
        &self,
        session_id: String,
        chunk_key: String,
        sha256: String,
        byte_length: u64,
        data_base64: Option<String>,
    ) -> Result<bool, String> {
        let conns: Vec<Connection> = self.peers.read().await.values().cloned().collect();
        if conns.is_empty() {
            return Ok(false);
        }

        let payload = if let Some(b64) = data_base64 {
            let decoded = BASE64
                .decode(b64.as_bytes())
                .map_err(|e| format!("Invalid base64 ISO chunk: {e}"))?;
            if decoded.len() > MAX_FRAME_PAYLOAD_BYTES {
                return Err("ISO chunk exceeds 16 MiB frame limit".to_string());
            }
            decoded
        } else {
            Vec::new()
        };

        let from_peer_id = self.local_identity.read().await.peer_id.clone();
        let header = IsoHeader {
            from_peer_id,
            session_id,
            chunk_key,
            sha256,
            byte_length,
        };

        let mut delivered = false;
        for conn in conns {
            if send_frame(&conn, FRAME_ISO, &header, &payload).await.is_ok() {
                delivered = true;
            }
        }
        Ok(delivered)
    }

    pub async fn send_signal(
        &self,
        app: AppHandle,
        target_peer_id: String,
        target_ticket: Option<String>,
        room_code: String,
        envelope_json: String,
    ) -> Result<bool, String> {
        let existing = {
            let peers = self.peers.read().await;
            peers.get(&target_peer_id).cloned()
        };

        let conn = if let Some(c) = existing {
            c
        } else if let Some(raw_ticket) = target_ticket.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
            let ticket: EndpointTicket = raw_ticket
                .parse()
                .map_err(|e| format!("Invalid Iroh EndpointTicket: {e}"))?;
            let remote_id = ticket.endpoint_addr().id.to_string();
            let cached = self.peers.read().await.get(&remote_id).cloned();
            if let Some(c) = cached {
                c
            } else {
                let endpoint = {
                    let guard = self.node.lock().await;
                    let active = guard
                        .as_ref()
                        .ok_or_else(|| "Iroh endpoint not started".to_string())?;
                    active.endpoint.clone()
                };
                let dialed = endpoint
                    .connect(ticket.endpoint_addr().clone(), STUDIO_ALPN)
                    .await
                    .map_err(|e| format!("Failed to dial Iroh peer for signaling: {e}"))?;
                {
                    let mut peers = self.peers.write().await;
                    peers.insert(remote_id.clone(), dialed.clone());
                    if !target_peer_id.is_empty() {
                        peers.insert(target_peer_id.clone(), dialed.clone());
                    }
                }
                let peers_for_loop = self.peers.clone();
                let conn_for_loop = dialed.clone();
                let key_for_loop = if target_peer_id.is_empty() {
                    Some(remote_id)
                } else {
                    Some(target_peer_id.clone())
                };
                tokio::spawn(async move {
                    drive_connection(conn_for_loop, key_for_loop, peers_for_loop, app).await;
                });
                dialed
            }
        } else {
            return Ok(false);
        };

        let from_peer_id = self.local_identity.read().await.peer_id.clone();
        let header = SignalHeader {
            from_peer_id,
            target_peer_id,
            room_code,
        };
        send_frame(&conn, FRAME_SIGNAL, &header, envelope_json.as_bytes()).await?;
        Ok(true)
    }

    pub async fn disconnect_peer(&self, peer_id: String) -> Result<bool, String> {
        let mut peers = self.peers.write().await;
        if let Some(conn) = peers.remove(&peer_id) {
            conn.close(0u32.into(), b"peer disconnected");
            return Ok(true);
        }
        Ok(false)
    }

    pub async fn stop_session(&self) -> Result<bool, String> {
        let mut peers = self.peers.write().await;
        for (_, conn) in peers.drain() {
            conn.close(0u32.into(), b"session stopped");
        }
        Ok(true)
    }

    async fn shutdown_node(&self) {
        let _ = self.stop_session().await;
        let mut guard = self.node.lock().await;
        if let Some(active) = guard.take() {
            active.accept_task.abort();
            active.endpoint.close().await;
        }
    }

    pub async fn status(&self) -> IrohEndpointStatus {
        let guard = self.node.lock().await;
        let connected_peers = self.peers.read().await.len();
        let posture = self.posture.read().await.clone();
        let relay_url = self.custom_relay_url.read().await.clone();
        if let Some(active) = guard.as_ref() {
            let endpoint_id = active.endpoint.id().to_string();
            let ticket = EndpointTicket::new(active.endpoint.addr()).to_string();
            IrohEndpointStatus {
                active: true,
                posture: active.posture.clone(),
                relay_url: active.custom_relay_url.clone(),
                endpoint_id: Some(endpoint_id),
                ticket: Some(ticket),
                connected_peers,
                native_quic_enabled: true,
            }
        } else {
            IrohEndpointStatus {
                active: false,
                posture,
                relay_url,
                endpoint_id: None,
                ticket: None,
                connected_peers,
                native_quic_enabled: true,
            }
        }
    }
}

async fn send_frame<H: Serialize>(
    conn: &Connection,
    kind: u8,
    header: &H,
    payload: &[u8],
) -> Result<(), String> {
    let header_bytes =
        serde_json::to_vec(header).map_err(|e| format!("Failed to encode frame header: {e}"))?;
    if header_bytes.len() > MAX_FRAME_HEADER_BYTES || payload.len() > MAX_FRAME_PAYLOAD_BYTES {
        return Err("Frame exceeds size limits".to_string());
    }

    let mut send = conn
        .open_uni()
        .await
        .map_err(|e| format!("open_uni failed: {e}"))?;
    let mut prefix = [0u8; 9];
    prefix[0] = kind;
    prefix[1..5].copy_from_slice(&(header_bytes.len() as u32).to_be_bytes());
    prefix[5..9].copy_from_slice(&(payload.len() as u32).to_be_bytes());

    send.write_all(&prefix)
        .await
        .map_err(|e| format!("write prefix failed: {e}"))?;
    send.write_all(&header_bytes)
        .await
        .map_err(|e| format!("write header failed: {e}"))?;
    if !payload.is_empty() {
        send.write_all(payload)
            .await
            .map_err(|e| format!("write payload failed: {e}"))?;
    }
    send.finish()
        .map_err(|e| format!("stream finish failed: {e}"))?;
    Ok(())
}

async fn drive_connection(
    conn: Connection,
    initial_key: Option<String>,
    peers: Arc<RwLock<HashMap<String, Connection>>>,
    app: AppHandle,
) {
    let endpoint_id = conn.remote_id().to_string();
    let mut peer_key = initial_key.unwrap_or_else(|| endpoint_id.clone());
    peers.write().await.insert(peer_key.clone(), conn.clone());

    loop {
        let mut recv = match conn.accept_uni().await {
            Ok(s) => s,
            Err(_) => break,
        };

        let mut prefix = [0u8; 9];
        if recv.read_exact(&mut prefix).await.is_err() {
            continue;
        }

        let kind = prefix[0];
        let header_len = u32::from_be_bytes([prefix[1], prefix[2], prefix[3], prefix[4]]) as usize;
        let payload_len = u32::from_be_bytes([prefix[5], prefix[6], prefix[7], prefix[8]]) as usize;

        if header_len > MAX_FRAME_HEADER_BYTES || payload_len > MAX_FRAME_PAYLOAD_BYTES {
            continue;
        }

        let mut header_buf = vec![0u8; header_len];
        if header_len > 0 && recv.read_exact(&mut header_buf).await.is_err() {
            continue;
        }

        let mut payload_buf = vec![0u8; payload_len];
        if payload_len > 0 && recv.read_exact(&mut payload_buf).await.is_err() {
            continue;
        }

        match kind {
            FRAME_HELLO => {
                if let Ok(hello) = serde_json::from_slice::<HelloHeader>(&header_buf) {
                    if !hello.peer_id.is_empty() && hello.peer_id != peer_key {
                        let mut map = peers.write().await;
                        map.remove(&peer_key);
                        peer_key = hello.peer_id.clone();
                        map.insert(peer_key.clone(), conn.clone());
                    }
                    let _ = app.emit(
                        "iroh:peer-connected",
                        PeerConnectedEvent {
                            peer_id: peer_key.clone(),
                            endpoint_id: endpoint_id.clone(),
                            display_name: hello.display_name,
                            role: hello.role,
                            room_code: hello.room_code,
                        },
                    );
                }
            }
            FRAME_CONTROL => {
                if let Ok(header) = serde_json::from_slice::<ControlHeader>(&header_buf) {
                    if let Ok(command_json) = String::from_utf8(payload_buf) {
                        let _ = app.emit(
                            "iroh:command",
                            InboundCommandEvent {
                                from_peer_id: header.from_peer_id,
                                room_code: header.room_code,
                                command_json,
                            },
                        );
                    }
                }
            }
            FRAME_MEDIA => {
                if let Ok(header) = serde_json::from_slice::<MediaHeader>(&header_buf) {
                    let _ = app.emit(
                        "iroh:media-segment",
                        InboundMediaEvent {
                            from_peer_id: header.from_peer_id,
                            source_id: header.source_id,
                            mime_type: header.mime_type,
                            is_init: header.is_init,
                            seq: header.seq,
                            data_base64: BASE64.encode(&payload_buf),
                        },
                    );
                }
            }
            FRAME_ISO => {
                if let Ok(header) = serde_json::from_slice::<IsoHeader>(&header_buf) {
                    let _ = app.emit(
                        "iroh:iso-chunk",
                        InboundIsoEvent {
                            from_peer_id: header.from_peer_id,
                            session_id: header.session_id,
                            chunk_key: header.chunk_key,
                            sha256: header.sha256,
                            byte_length: header.byte_length,
                            data_base64: BASE64.encode(&payload_buf),
                        },
                    );
                }
            }
            FRAME_SIGNAL => {
                if let Ok(header) = serde_json::from_slice::<SignalHeader>(&header_buf) {
                    if let Ok(envelope_json) = String::from_utf8(payload_buf) {
                        if !header.from_peer_id.is_empty() && header.from_peer_id != peer_key {
                            let mut map = peers.write().await;
                            map.insert(header.from_peer_id.clone(), conn.clone());
                        }
                        let _ = app.emit(
                            "iroh:signal",
                            InboundSignalEvent {
                                from_peer_id: header.from_peer_id,
                                remote_endpoint_id: endpoint_id.clone(),
                                room_code: header.room_code,
                                envelope_json,
                            },
                        );
                    }
                }
            }
            _ => {}
        }
    }

    peers.write().await.remove(&peer_key);
    let _ = app.emit(
        "iroh:peer-disconnected",
        PeerDisconnectedEvent {
            peer_id: peer_key,
            endpoint_id,
        },
    );
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::str::FromStr;

    #[tokio::test]
    async fn iroh_lan_only_endpoint_ticket_and_frame_multiplexing() {
        let _ = rustls::crypto::ring::default_provider().install_default();

        let host_ep = Endpoint::builder(presets::Empty)
            .crypto_provider(Arc::new(rustls::crypto::ring::default_provider()))
            .alpns(vec![STUDIO_ALPN.to_vec()])
            .bind()
            .await
            .expect("host endpoint bind should succeed");

        let guest_ep = Endpoint::builder(presets::Empty)
            .crypto_provider(Arc::new(rustls::crypto::ring::default_provider()))
            .alpns(vec![STUDIO_ALPN.to_vec()])
            .bind()
            .await
            .expect("guest endpoint bind should succeed");

        let ticket = EndpointTicket::new(host_ep.addr()).to_string();
        let parsed_ticket = EndpointTicket::from_str(&ticket).expect("ticket should parse");

        let accept_task = tokio::spawn(async move {
            let incoming = host_ep.accept().await.expect("incoming connection");
            let conn = incoming.await.expect("accept handshake");

            let mut received = Vec::new();
            for _ in 0..3 {
                let mut recv = conn.accept_uni().await.expect("accept_uni");
                let mut prefix = [0u8; 9];
                recv.read_exact(&mut prefix).await.expect("read prefix");
                let kind = prefix[0];
                let h_len = u32::from_be_bytes([prefix[1], prefix[2], prefix[3], prefix[4]]) as usize;
                let p_len = u32::from_be_bytes([prefix[5], prefix[6], prefix[7], prefix[8]]) as usize;
                let mut h_buf = vec![0u8; h_len];
                let mut p_buf = vec![0u8; p_len];
                if h_len > 0 {
                    recv.read_exact(&mut h_buf).await.expect("read header");
                }
                if p_len > 0 {
                    recv.read_exact(&mut p_buf).await.expect("read payload");
                }
                received.push((kind, h_buf, p_buf));
            }
            received
        });

        let conn = guest_ep
            .connect(parsed_ticket.endpoint_addr().clone(), STUDIO_ALPN)
            .await
            .expect("guest connect via EndpointTicket");

        send_frame(
            &conn,
            FRAME_HELLO,
            &HelloHeader {
                peer_id: "guest-1".into(),
                display_name: "Android Guest".into(),
                role: "guest".into(),
                room_code: "FC-4242".into(),
            },
            &[],
        )
        .await
        .expect("send FRAME_HELLO");

        send_frame(
            &conn,
            FRAME_CONTROL,
            &ControlHeader {
                from_peer_id: "guest-1".into(),
                room_code: "FC-4242".into(),
            },
            br#"{"type":"chat","text":"hello-quic"}"#,
        )
        .await
        .expect("send FRAME_CONTROL");

        send_frame(
            &conn,
            FRAME_ISO,
            &IsoHeader {
                from_peer_id: "guest-1".into(),
                session_id: "sess-1".into(),
                chunk_key: "chunk-0001".into(),
                sha256: "deadbeef".into(),
                byte_length: 4,
            },
            b"WAV!",
        )
        .await
        .expect("send FRAME_ISO");

        let frames = tokio::time::timeout(Duration::from_secs(5), accept_task)
            .await
            .expect("accept timeout")
            .expect("accept join");

        assert_eq!(frames.len(), 3);
        let kinds: Vec<u8> = frames.iter().map(|f| f.0).collect();
        assert!(kinds.contains(&FRAME_HELLO));
        assert!(kinds.contains(&FRAME_CONTROL));
        assert!(kinds.contains(&FRAME_ISO));

        guest_ep.close().await;
    }
}
