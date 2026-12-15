//! Fieldcast Browser Iroh 1.0 WebAssembly Signaling Node.
//!
//! Compiles to `wasm32-unknown-unknown` (`wasm-pack build --target web --release`)
//! so static browser deployments (e.g. GitHub Pages) can pair peers over Iroh's
//! end-to-end encrypted public n0 relay (or a custom self-hosted relay) with zero
//! Fieldcast signaling servers, then immediately hand off live media to native WebRTC.
//!
//! Wire-compatible with `src-tauri/src/iroh_node.rs` using `ALPN = b"fieldcast/studio/1"`
//! and `FRAME_SIGNAL = 5`.

use iroh::{
    endpoint::{presets, Connection},
    Endpoint, RelayMap, RelayMode, RelayUrl,
};
use iroh_tickets::endpoint::EndpointTicket;
use serde::{Deserialize, Serialize};
use std::{cell::RefCell, collections::HashMap, rc::Rc};
use wasm_bindgen::prelude::*;
use wasm_bindgen_futures::spawn_local;

const STUDIO_ALPN: &[u8] = b"fieldcast/studio/1";
const FRAME_SIGNAL: u8 = 5;
const MAX_FRAME_HEADER_BYTES: usize = 64 * 1024;
const MAX_FRAME_PAYLOAD_BYTES: usize = 2 * 1024 * 1024;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct SignalHeader {
    from_peer_id: String,
    target_peer_id: String,
    room_code: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct StartResult {
    endpoint_id: String,
    ticket: String,
    relay_url: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct InboundSignalJs {
    from_peer_id: String,
    remote_endpoint_id: String,
    room_code: String,
    envelope_json: String,
}

struct InnerState {
    local_peer_id: String,
    endpoint: Endpoint,
    conns_by_key: HashMap<String, Connection>,
    on_signal: js_sys::Function,
}

#[wasm_bindgen]
pub struct IrohSignalNode {
    state: Rc<RefCell<Option<InnerState>>>,
}

#[wasm_bindgen]
impl IrohSignalNode {
    #[wasm_bindgen(constructor)]
    pub fn new() -> Self {
        Self {
            state: Rc::new(RefCell::new(None)),
        }
    }

    /// Starts the browser Iroh WASM endpoint connected to the public n0 relay
    /// (or a user-supplied custom self-hosted relay URL).
    #[wasm_bindgen]
    pub async fn start(
        &self,
        local_peer_id: String,
        custom_relay_url: Option<String>,
        on_signal: js_sys::Function,
    ) -> Result<JsValue, JsValue> {
        let mut builder = if let Some(raw) = custom_relay_url
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
        {
            if !raw.starts_with("https://") && !raw.starts_with("http://") {
                return Err(JsValue::from_str(
                    "Custom Iroh relay URL must start with https:// or http://",
                ));
            }
            let parsed: RelayUrl = raw
                .parse()
                .map_err(|e| JsValue::from_str(&format!("Invalid Iroh relay URL: {e}")))?;
            Endpoint::builder(presets::N0)
                .relay_mode(RelayMode::Custom(RelayMap::from_iter([parsed])))
        } else {
            Endpoint::builder(presets::N0)
        };

        builder = builder.alpns(vec![STUDIO_ALPN.to_vec()]);
        let endpoint = builder
            .bind()
            .await
            .map_err(|e| JsValue::from_str(&format!("Failed to bind Iroh WASM endpoint: {e}")))?;

        // Wait for the encrypted WebSocket relay connection to come online so the ticket
        // carries a reachable relay route.
        endpoint.online().await;

        let addr = endpoint.addr();
        let endpoint_id = endpoint.id().to_string();
        let ticket = EndpointTicket::new(addr.clone()).to_string();
        let relay_url = addr.relay_urls().next().map(|u| u.to_string());

        {
            let mut guard = self.state.borrow_mut();
            *guard = Some(InnerState {
                local_peer_id,
                endpoint: endpoint.clone(),
                conns_by_key: HashMap::new(),
                on_signal,
            });
        }

        // Spawn single-threaded WASM accept loop for incoming guest/host connections
        let state_ref = self.state.clone();
        spawn_local(async move {
            while let Some(incoming) = endpoint.accept().await {
                let state_for_conn = state_ref.clone();
                spawn_local(async move {
                    if let Ok(conn) = incoming.await {
                        drive_connection(conn, state_for_conn).await;
                    }
                });
            }
        });

        let result = StartResult {
            endpoint_id,
            ticket,
            relay_url,
        };
        let json = serde_json::to_string(&result)
            .map_err(|e| JsValue::from_str(&format!("JSON serialize failed: {e}")))?;
        Ok(JsValue::from_str(&json))
    }

    #[wasm_bindgen]
    pub fn get_ticket(&self) -> Option<String> {
        let guard = self.state.borrow();
        let inner = guard.as_ref()?;
        Some(EndpointTicket::new(inner.endpoint.addr()).to_string())
    }

    /// Connects to a remote EndpointTicket (reusing an existing connection when available)
    /// and transmits a JSON signaling envelope over `FRAME_SIGNAL`.
    #[wasm_bindgen]
    pub async fn send_to_ticket(
        &self,
        target_ticket: String,
        target_peer_id: String,
        room_code: String,
        envelope_json: String,
    ) -> Result<bool, JsValue> {
        let ticket: EndpointTicket = target_ticket
            .trim()
            .parse()
            .map_err(|e| JsValue::from_str(&format!("Invalid Iroh EndpointTicket: {e}")))?;
        let remote_id = ticket.endpoint_addr().id.to_string();

        let (endpoint, local_peer_id, existing_conn) = {
            let guard = self.state.borrow();
            let inner = guard
                .as_ref()
                .ok_or_else(|| JsValue::from_str("Iroh WASM node is not started"))?;
            let existing = inner
                .conns_by_key
                .get(&remote_id)
                .or_else(|| {
                    if !target_peer_id.is_empty() {
                        inner.conns_by_key.get(&target_peer_id)
                    } else {
                        None
                    }
                })
                .cloned();
            (
                inner.endpoint.clone(),
                inner.local_peer_id.clone(),
                existing,
            )
        };

        let conn = if let Some(c) = existing_conn {
            c
        } else {
            let dialed = endpoint
                .connect(ticket.endpoint_addr().clone(), STUDIO_ALPN)
                .await
                .map_err(|e| JsValue::from_str(&format!("Iroh connect failed: {e}")))?;
            {
                let mut guard = self.state.borrow_mut();
                if let Some(inner) = guard.as_mut() {
                    inner.conns_by_key.insert(remote_id.clone(), dialed.clone());
                    if !target_peer_id.is_empty() {
                        inner
                            .conns_by_key
                            .insert(target_peer_id.clone(), dialed.clone());
                    }
                }
            }
            let state_for_conn = self.state.clone();
            let conn_for_loop = dialed.clone();
            spawn_local(async move {
                drive_connection(conn_for_loop, state_for_conn).await;
            });
            dialed
        };

        let header = SignalHeader {
            from_peer_id: local_peer_id,
            target_peer_id,
            room_code,
        };
        send_signal_frame(&conn, &header, envelope_json.as_bytes())
            .await
            .map_err(|e| JsValue::from_str(&e))?;
        Ok(true)
    }

    /// Sends a signaling envelope back to an already-connected peer (by peerId or endpointId).
    #[wasm_bindgen]
    pub async fn send_to_peer(
        &self,
        target_peer_id: String,
        room_code: String,
        envelope_json: String,
    ) -> Result<bool, JsValue> {
        let (local_peer_id, conn_opt) = {
            let guard = self.state.borrow();
            let inner = guard
                .as_ref()
                .ok_or_else(|| JsValue::from_str("Iroh WASM node is not started"))?;
            (
                inner.local_peer_id.clone(),
                inner.conns_by_key.get(&target_peer_id).cloned(),
            )
        };

        let Some(conn) = conn_opt else {
            return Ok(false);
        };

        let header = SignalHeader {
            from_peer_id: local_peer_id,
            target_peer_id,
            room_code,
        };
        send_signal_frame(&conn, &header, envelope_json.as_bytes())
            .await
            .map_err(|e| JsValue::from_str(&e))?;
        Ok(true)
    }

    #[wasm_bindgen]
    pub async fn close(&self) {
        let endpoint = {
            let mut guard = self.state.borrow_mut();
            guard.take().map(|mut inner| {
                for (_, conn) in inner.conns_by_key.drain() {
                    conn.close(0u32.into(), b"closed");
                }
                inner.endpoint
            })
        };
        if let Some(ep) = endpoint {
            ep.close().await;
        }
    }
}

async fn send_signal_frame(
    conn: &Connection,
    header: &SignalHeader,
    payload: &[u8],
) -> Result<(), String> {
    let header_bytes =
        serde_json::to_vec(header).map_err(|e| format!("Failed to encode header: {e}"))?;
    if header_bytes.len() > MAX_FRAME_HEADER_BYTES || payload.len() > MAX_FRAME_PAYLOAD_BYTES {
        return Err("Signal frame exceeds size limit".to_string());
    }

    let mut send = conn
        .open_uni()
        .await
        .map_err(|e| format!("open_uni failed: {e}"))?;
    let mut prefix = [0u8; 9];
    prefix[0] = FRAME_SIGNAL;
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

async fn drive_connection(conn: Connection, state: Rc<RefCell<Option<InnerState>>>) {
    let remote_endpoint_id = conn.remote_id().to_string();
    {
        let mut guard = state.borrow_mut();
        if let Some(inner) = guard.as_mut() {
            inner
                .conns_by_key
                .insert(remote_endpoint_id.clone(), conn.clone());
        }
    }

    let mut mapped_peer_id: Option<String> = None;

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

        if kind == FRAME_SIGNAL {
            if let Ok(header) = serde_json::from_slice::<SignalHeader>(&header_buf) {
                if let Ok(envelope_json) = String::from_utf8(payload_buf) {
                    let cb_opt = {
                        let mut guard = state.borrow_mut();
                        if let Some(inner) = guard.as_mut() {
                            if !header.from_peer_id.is_empty() {
                                mapped_peer_id = Some(header.from_peer_id.clone());
                                inner
                                    .conns_by_key
                                    .insert(header.from_peer_id.clone(), conn.clone());
                            }
                            Some(inner.on_signal.clone())
                        } else {
                            None
                        }
                    };

                    if let Some(cb) = cb_opt {
                        let event = InboundSignalJs {
                            from_peer_id: header.from_peer_id,
                            remote_endpoint_id: remote_endpoint_id.clone(),
                            room_code: header.room_code,
                            envelope_json,
                        };
                        if let Ok(serialized) = serde_json::to_string(&event) {
                            let _ = cb.call1(&JsValue::NULL, &JsValue::from_str(&serialized));
                        }
                    }
                }
            }
        }
    }

    let mut guard = state.borrow_mut();
    if let Some(inner) = guard.as_mut() {
        inner.conns_by_key.remove(&remote_endpoint_id);
        if let Some(pid) = mapped_peer_id {
            inner.conns_by_key.remove(&pid);
        }
    }
}
