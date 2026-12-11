//! Zero-config LAN peer discovery using native multicast DNS (`mdns-sd`).
//!
//! Advertises and browses `_fieldcast._tcp.local.` with studio metadata in TXT
//! records so Desktop and Android nodes on the same Wi-Fi/Ethernet subnet find
//! each other automatically without any signaling relay or manual IP typing.

use mdns_sd::{ServiceDaemon, ServiceEvent, ServiceInfo};
use serde::{Deserialize, Serialize};
use std::{
    collections::HashMap,
    sync::Arc,
    time::{SystemTime, UNIX_EPOCH},
};
use tauri::{AppHandle, Emitter};
use tokio::sync::{Mutex, RwLock};

const SERVICE_TYPE: &str = "_fieldcast._tcp.local.";

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MdnsPeerInfo {
    pub fullname: String,
    pub peer_id: String,
    pub display_name: String,
    pub room_code: String,
    pub role: String,
    pub studio_title: String,
    pub ip: String,
    pub port: u16,
    pub ws_url: String,
    pub http_url: String,
    pub iroh_endpoint_id: Option<String>,
    pub last_seen: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MdnsStatus {
    pub active: bool,
    pub advertised: bool,
    pub service_type: String,
    pub peer_count: usize,
    pub last_error: Option<String>,
}

struct RunningMdns {
    daemon: ServiceDaemon,
    registered_fullname: Option<String>,
    browse_task: tokio::task::JoinHandle<()>,
}

#[derive(Default)]
pub struct MdnsDiscoveryManager {
    inner: Mutex<Option<RunningMdns>>,
    peers: Arc<RwLock<HashMap<String, MdnsPeerInfo>>>,
    last_error: Mutex<Option<String>>,
}

fn now_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

fn sanitize_label(input: &str, max_len: usize) -> String {
    let cleaned: String = input
        .chars()
        .filter(|c| c.is_ascii_alphanumeric() || *c == '-' || *c == '_')
        .take(max_len)
        .collect();
    if cleaned.is_empty() {
        "fieldcast".to_string()
    } else {
        cleaned
    }
}

impl MdnsDiscoveryManager {
    pub async fn start(
        &self,
        app: AppHandle,
        peer_id: String,
        display_name: String,
        room_code: String,
        role: String,
        studio_title: String,
        lan_port: u16,
        iroh_endpoint_id: Option<String>,
    ) -> Result<MdnsStatus, String> {
        // Stop existing daemon cleanly before re-registering updated metadata.
        self.stop().await?;

        let daemon = match ServiceDaemon::new() {
            Ok(d) => d,
            Err(err) => {
                let msg = format!("mDNS unavailable on this network interface: {err}");
                *self.last_error.lock().await = Some(msg.clone());
                return Ok(MdnsStatus {
                    active: false,
                    advertised: false,
                    service_type: SERVICE_TYPE.to_string(),
                    peer_count: 0,
                    last_error: Some(msg),
                });
            }
        };

        let lan_ip = crate::lan_server::detect_lan_ip();
        let instance_name = format!(
            "{}-{}",
            sanitize_label(&room_code, 16),
            sanitize_label(&peer_id, 16)
        );
        let host_name = format!("{}.local.", sanitize_label(&peer_id, 24));
        let advertise_port = if lan_port > 0 { lan_port } else { 47832 };

        let mut props: Vec<(&str, String)> = vec![
            ("peer", peer_id.clone()),
            ("name", display_name.chars().take(60).collect()),
            ("room", room_code.to_uppercase()),
            ("role", role),
            ("title", studio_title.chars().take(64).collect()),
            ("lan_port", lan_port.to_string()),
        ];
        if let Some(iroh_id) = iroh_endpoint_id {
            if !iroh_id.is_empty() {
                props.push(("iroh", iroh_id));
            }
        }

        let prop_refs: Vec<(&str, &str)> = props.iter().map(|(k, v)| (*k, v.as_str())).collect();
        let mut advertised = false;
        let mut registered_fullname = None;

        match ServiceInfo::new(
            SERVICE_TYPE,
            &instance_name,
            &host_name,
            &lan_ip,
            advertise_port,
            prop_refs.as_slice(),
        ) {
            Ok(info) => {
                let fullname = info.get_fullname().to_string();
                if let Err(err) = daemon.register(info) {
                    *self.last_error.lock().await = Some(format!("mDNS advertise error: {err}"));
                } else {
                    advertised = true;
                    registered_fullname = Some(fullname);
                }
            }
            Err(err) => {
                *self.last_error.lock().await = Some(format!("mDNS ServiceInfo error: {err}"));
            }
        }

        let receiver = match daemon.browse(SERVICE_TYPE) {
            Ok(rx) => rx,
            Err(err) => {
                let msg = format!("mDNS browse failed: {err}");
                *self.last_error.lock().await = Some(msg.clone());
                let _ = daemon.shutdown();
                return Ok(MdnsStatus {
                    active: false,
                    advertised: false,
                    service_type: SERVICE_TYPE.to_string(),
                    peer_count: 0,
                    last_error: Some(msg),
                });
            }
        };

        let peers_store = self.peers.clone();
        let self_peer_id = peer_id.clone();

        let browse_task = tokio::task::spawn_blocking(move || {
            while let Ok(event) = receiver.recv() {
                match event {
                    ServiceEvent::ServiceResolved(info) => {
                        let peer_id_val = info
                            .get_property_val_str("peer")
                            .unwrap_or("")
                            .to_string();
                        if peer_id_val.is_empty() || peer_id_val == self_peer_id {
                            continue;
                        }
                        let ip = info
                            .get_addresses_v4()
                            .into_iter()
                            .next()
                            .map(|a| a.to_string())
                            .or_else(|| info.get_addresses().iter().next().map(|a| a.to_string()))
                            .unwrap_or_default();
                        if ip.is_empty() {
                            continue;
                        }
                        let lan_port_prop: u16 = info
                            .get_property_val_str("lan_port")
                            .and_then(|v| v.parse::<u16>().ok())
                            .unwrap_or(info.get_port());
                        let (http_url, ws_url) = if lan_port_prop > 0 {
                            (
                                format!("http://{ip}:{lan_port_prop}"),
                                format!("ws://{ip}:{lan_port_prop}/ws/lan-beacon"),
                            )
                        } else {
                            (String::new(), String::new())
                        };

                        let entry = MdnsPeerInfo {
                            fullname: info.get_fullname().to_string(),
                            peer_id: peer_id_val.clone(),
                            display_name: info
                                .get_property_val_str("name")
                                .unwrap_or("Fieldcast Node")
                                .to_string(),
                            room_code: info
                                .get_property_val_str("room")
                                .unwrap_or("FC-LOCAL")
                                .to_uppercase(),
                            role: info
                                .get_property_val_str("role")
                                .unwrap_or("host")
                                .to_string(),
                            studio_title: info
                                .get_property_val_str("title")
                                .unwrap_or("Fieldcast Studio")
                                .to_string(),
                            ip,
                            port: lan_port_prop,
                            ws_url,
                            http_url,
                            iroh_endpoint_id: info
                                .get_property_val_str("iroh")
                                .map(|s| s.to_string())
                                .filter(|s| !s.is_empty()),
                            last_seen: now_ms(),
                        };

                        let snapshot: Vec<MdnsPeerInfo> = {
                            let mut map = peers_store.blocking_write();
                            map.insert(peer_id_val, entry);
                            map.values().cloned().collect()
                        };
                        let _ = app.emit("mdns:peers", &snapshot);
                    }
                    ServiceEvent::ServiceRemoved(_ty, fullname) => {
                        let snapshot: Vec<MdnsPeerInfo> = {
                            let mut map = peers_store.blocking_write();
                            map.retain(|_, p| p.fullname != fullname);
                            map.values().cloned().collect()
                        };
                        let _ = app.emit("mdns:peers", &snapshot);
                    }
                    ServiceEvent::SearchStopped(_) => break,
                    _ => {}
                }
            }
        });

        *self.last_error.lock().await = None;
        *self.inner.lock().await = Some(RunningMdns {
            daemon,
            registered_fullname,
            browse_task,
        });

        let peer_count = self.peers.read().await.len();
        Ok(MdnsStatus {
            active: true,
            advertised,
            service_type: SERVICE_TYPE.to_string(),
            peer_count,
            last_error: None,
        })
    }

    pub async fn stop(&self) -> Result<bool, String> {
        let mut guard = self.inner.lock().await;
        if let Some(running) = guard.take() {
            if let Some(fullname) = running.registered_fullname {
                let _ = running.daemon.unregister(&fullname);
            }
            let _ = running.daemon.shutdown();
            running.browse_task.abort();
        }
        self.peers.write().await.clear();
        Ok(true)
    }

    pub async fn get_peers(&self) -> Vec<MdnsPeerInfo> {
        self.peers.read().await.values().cloned().collect()
    }

    pub async fn status(&self) -> MdnsStatus {
        let guard = self.inner.lock().await;
        let last_error = self.last_error.lock().await.clone();
        let peer_count = self.peers.read().await.len();
        MdnsStatus {
            active: guard.is_some(),
            advertised: guard
                .as_ref()
                .and_then(|r| r.registered_fullname.as_ref())
                .is_some(),
            service_type: SERVICE_TYPE.to_string(),
            peer_count,
            last_error,
        }
    }
}
