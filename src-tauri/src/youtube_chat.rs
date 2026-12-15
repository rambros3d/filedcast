//! Native YouTube Live Chat polling helper for Tauri Desktop.
//!
//! Validates a strict 11-character YouTube video ID and polls either the official
//! YouTube Data API v3 (when `YOUTUBE_API_KEY` is set in the process environment)
//! or YouTube's public live-chat continuation endpoint without requiring any cloud relay.

use serde::Serialize;
use serde_json::{json, Value};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

const YT_USER_AGENT: &str = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36";

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct YoutubeChatMessageDto {
    pub id: String,
    pub author_name: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub role_badge: Option<String>,
    pub text: String,
    pub timestamp: u64,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct YoutubePollResponse {
    pub ok: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub mode: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub messages: Option<Vec<YoutubeChatMessageDto>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub continuation: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub api_key: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub live_chat_id: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub poll_interval_ms: Option<u64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub channel_title: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
}

fn is_valid_video_id(video_id: &str) -> bool {
    video_id.len() == 11
        && video_id
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-')
}

fn now_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

fn extract_quoted_field(haystack: &str, marker: &str) -> Option<String> {
    let idx = haystack.find(marker)?;
    let rest = &haystack[idx + marker.len()..];
    let end = rest.find('"')?;
    let val = &rest[..end];
    if val.is_empty() {
        None
    } else {
        Some(val.to_string())
    }
}

fn extract_runs_text(message_obj: &Value) -> String {
    if let Some(simple) = message_obj.get("simpleText").and_then(|v| v.as_str()) {
        return simple.trim().to_string();
    }
    let Some(runs) = message_obj.get("runs").and_then(|v| v.as_array()) else {
        return String::new();
    };
    let mut out = String::new();
    for run in runs {
        if let Some(t) = run.get("text").and_then(|v| v.as_str()) {
            out.push_str(t);
        } else if let Some(shortcut) = run
            .get("emoji")
            .and_then(|e| e.get("shortcuts"))
            .and_then(|s| s.as_array())
            .and_then(|arr| arr.first())
            .and_then(|v| v.as_str())
        {
            out.push_str(shortcut);
        }
    }
    out.trim().to_string()
}

fn err_response(msg: impl Into<String>, mode: Option<&str>) -> YoutubePollResponse {
    YoutubePollResponse {
        ok: false,
        mode: mode.map(|s| s.to_string()),
        messages: None,
        continuation: None,
        api_key: None,
        live_chat_id: None,
        poll_interval_ms: None,
        channel_title: None,
        error: Some(msg.into()),
    }
}

pub async fn poll_live_chat(
    video_id: String,
    continuation: Option<String>,
    api_key: Option<String>,
    live_chat_id: Option<String>,
) -> YoutubePollResponse {
    let vid = video_id.trim().to_string();
    if !is_valid_video_id(&vid) {
        return err_response("Invalid YouTube videoId (must be 11 alphanumeric/_/- characters).", None);
    }

    let client = match reqwest::Client::builder()
        .timeout(Duration::from_secs(10))
        .user_agent(YT_USER_AGENT)
        .build()
    {
        Ok(c) => c,
        Err(e) => return err_response(format!("HTTP client initialization failed: {e}"), None),
    };

    // Mode 1: Official YouTube Data API v3 when YOUTUBE_API_KEY is configured in environment
    if let Ok(official_key) = std::env::var("YOUTUBE_API_KEY") {
        let trimmed_key = official_key.trim();
        if !trimmed_key.is_empty() {
            return poll_official_api(&client, &vid, trimmed_key, live_chat_id, continuation).await;
        }
    }

    // Mode 2: Zero-key public live-chat continuation polling directly to youtube.com
    poll_public_live_chat(&client, &vid, continuation, api_key).await
}

async fn poll_official_api(
    client: &reqwest::Client,
    video_id: &str,
    api_key: &str,
    existing_live_chat_id: Option<String>,
    page_token: Option<String>,
) -> YoutubePollResponse {
    let mut chat_id = existing_live_chat_id.unwrap_or_default();
    let mut channel_title: Option<String> = None;

    if chat_id.is_empty() {
        let res = match client
            .get("https://www.googleapis.com/youtube/v3/videos")
            .query(&[
                ("part", "liveStreamingDetails,snippet"),
                ("id", video_id),
                ("key", api_key),
            ])
            .send()
            .await
        {
            Ok(r) => r,
            Err(e) => return err_response(format!("YouTube API request failed: {e}"), Some("official-api")),
        };

        let Ok(body) = res.json::<Value>().await else {
            return err_response("Invalid JSON returned by YouTube Data API.", Some("official-api"));
        };

        let first = body.get("items").and_then(|v| v.as_array()).and_then(|a| a.first());
        chat_id = first
            .and_then(|i| i.get("liveStreamingDetails"))
            .and_then(|d| d.get("activeLiveChatId"))
            .and_then(|s| s.as_str())
            .unwrap_or("")
            .to_string();
        channel_title = first
            .and_then(|i| i.get("snippet"))
            .and_then(|s| s.get("channelTitle"))
            .and_then(|s| s.as_str())
            .map(|s| s.to_string());

        if chat_id.is_empty() {
            return err_response(
                "No active live chat found for this YouTube video.",
                Some("official-api"),
            );
        }
    }

    let mut params: Vec<(&str, String)> = vec![
        ("liveChatId", chat_id.clone()),
        ("part", "snippet,authorDetails".to_string()),
        ("key", api_key.to_string()),
    ];
    if let Some(tok) = page_token.filter(|s| !s.is_empty()) {
        params.push(("pageToken", tok));
    }

    let res = match client
        .get("https://www.googleapis.com/youtube/v3/liveChat/messages")
        .query(&params)
        .send()
        .await
    {
        Ok(r) => r,
        Err(e) => return err_response(format!("YouTube liveChat poll failed: {e}"), Some("official-api")),
    };

    let Ok(body) = res.json::<Value>().await else {
        return err_response("Invalid JSON returned by YouTube liveChat API.", Some("official-api"));
    };

    if let Some(err_msg) = body
        .get("error")
        .and_then(|e| e.get("message"))
        .and_then(|m| m.as_str())
    {
        return err_response(err_msg, Some("official-api"));
    }

    let mut messages = Vec::new();
    if let Some(items) = body.get("items").and_then(|v| v.as_array()) {
        for item in items {
            let text = item
                .get("snippet")
                .and_then(|s| s.get("displayMessage"))
                .and_then(|v| v.as_str())
                .unwrap_or("")
                .trim()
                .to_string();
            if text.is_empty() {
                continue;
            }
            let author = item.get("authorDetails");
            let author_name = author
                .and_then(|a| a.get("displayName"))
                .and_then(|v| v.as_str())
                .unwrap_or("Viewer")
                .to_string();
            let role_badge = if author
                .and_then(|a| a.get("isChatOwner"))
                .and_then(|v| v.as_bool())
                .unwrap_or(false)
            {
                Some("Host".to_string())
            } else if author
                .and_then(|a| a.get("isChatModerator"))
                .and_then(|v| v.as_bool())
                .unwrap_or(false)
            {
                Some("Mod".to_string())
            } else if author
                .and_then(|a| a.get("isChatSponsor"))
                .and_then(|v| v.as_bool())
                .unwrap_or(false)
            {
                Some("Member".to_string())
            } else {
                None
            };
            let id = item
                .get("id")
                .and_then(|v| v.as_str())
                .map(|s| format!("yt-{s}"))
                .unwrap_or_else(|| format!("yt-{}-{}", now_ms(), messages.len()));
            messages.push(YoutubeChatMessageDto {
                id,
                author_name,
                role_badge,
                text,
                timestamp: now_ms(),
            });
        }
    }

    let poll_ms = body
        .get("pollingIntervalMillis")
        .and_then(|v| v.as_u64())
        .unwrap_or(4000)
        .clamp(2500, 15000);

    YoutubePollResponse {
        ok: true,
        mode: Some("official-api".to_string()),
        messages: Some(messages),
        continuation: body
            .get("nextPageToken")
            .and_then(|v| v.as_str())
            .map(|s| s.to_string()),
        api_key: None,
        live_chat_id: Some(chat_id),
        poll_interval_ms: Some(poll_ms),
        channel_title,
        error: None,
    }
}

async fn poll_public_live_chat(
    client: &reqwest::Client,
    video_id: &str,
    existing_continuation: Option<String>,
    existing_api_key: Option<String>,
) -> YoutubePollResponse {
    let mut continuation = existing_continuation.unwrap_or_default();
    let mut client_key = existing_api_key.unwrap_or_default();
    let mut channel_title: Option<String> = None;

    if continuation.is_empty() || client_key.is_empty() {
        let watch_url = format!("https://www.youtube.com/watch?v={video_id}");
        let res = match client
            .get(&watch_url)
            .header("Accept-Language", "en-US,en;q=0.9")
            .send()
            .await
        {
            Ok(r) => r,
            Err(e) => return err_response(format!("Failed to reach YouTube: {e}"), Some("public-poll")),
        };

        if !res.status().is_success() {
            return err_response(
                format!("YouTube watch page returned HTTP {}.", res.status().as_u16()),
                Some("public-poll"),
            );
        }

        let Ok(html) = res.text().await else {
            return err_response("Failed to read YouTube watch page.", Some("public-poll"));
        };

        let Some(found_key) = extract_quoted_field(&html, "\"INNERTUBE_API_KEY\":\"") else {
            return err_response("Could not extract YouTube Innertube client key.", Some("public-poll"));
        };
        let found_cont = extract_quoted_field(&html, "\"liveChatRenderer\":")
            .and_then(|_| None)
            .or_else(|| {
                let live_idx = html.find("\"liveChatRenderer\"")?;
                let slice = &html[live_idx..(live_idx + 12000).min(html.len())];
                extract_quoted_field(slice, "\"continuation\":\"")
            });

        let Some(valid_cont) = found_cont else {
            return err_response(
                "No active YouTube Live Chat found on this video (confirm the stream is live with chat enabled).",
                Some("public-poll"),
            );
        };

        client_key = found_key;
        continuation = valid_cont;
        channel_title = extract_quoted_field(&html, "\"ownerChannelName\":\"");
    }

    let endpoint = format!(
        "https://www.youtube.com/youtubei/v1/live_chat/get_live_chat?key={}",
        client_key
    );

    let payload = json!({
        "context": {
            "client": {
                "clientName": "WEB",
                "clientVersion": "2.20250101.00.00"
            }
        },
        "continuation": continuation
    });

    let res = match client.post(&endpoint).json(&payload).send().await {
        Ok(r) => r,
        Err(e) => return err_response(format!("YouTube live chat poll failed: {e}"), Some("public-poll")),
    };

    if !res.status().is_success() {
        return err_response(
            format!("YouTube live chat endpoint returned HTTP {}.", res.status().as_u16()),
            Some("public-poll"),
        );
    }

    let Ok(data) = res.json::<Value>().await else {
        return err_response("Invalid JSON returned from YouTube live chat.", Some("public-poll"));
    };

    let live_chat_cont = data
        .get("continuationContents")
        .and_then(|c| c.get("liveChatContinuation"));

    let mut next_continuation: Option<String> = None;
    let mut poll_interval_ms: u64 = 3500;

    if let Some(conts) = live_chat_cont
        .and_then(|c| c.get("continuations"))
        .and_then(|v| v.as_array())
    {
        if let Some(first) = conts.first() {
            let holder = first
                .get("invalidationContinuationData")
                .or_else(|| first.get("timedContinuationData"))
                .or_else(|| first.get("reloadContinuationData"));
            if let Some(h) = holder {
                next_continuation = h
                    .get("continuation")
                    .and_then(|v| v.as_str())
                    .map(|s| s.to_string());
                if let Some(ms) = h.get("timeoutMs").and_then(|v| v.as_u64()) {
                    poll_interval_ms = ms.clamp(2500, 15000);
                }
            }
        }
    }

    let mut messages = Vec::new();
    if let Some(actions) = live_chat_cont
        .and_then(|c| c.get("actions"))
        .and_then(|v| v.as_array())
    {
        for action in actions {
            let item = action
                .get("addChatItemAction")
                .and_then(|a| a.get("item"));
            let Some(renderer) = item.and_then(|i| {
                i.get("liveChatTextMessageRenderer")
                    .or_else(|| i.get("liveChatPaidMessageRenderer"))
            }) else {
                continue;
            };
            let text = renderer
                .get("message")
                .map(extract_runs_text)
                .unwrap_or_default();
            if text.is_empty() {
                continue;
            }
            let author_name = renderer
                .get("authorName")
                .and_then(|a| a.get("simpleText"))
                .and_then(|v| v.as_str())
                .unwrap_or("Viewer")
                .to_string();
            let id = renderer
                .get("id")
                .and_then(|v| v.as_str())
                .map(|s| format!("yt-{s}"))
                .unwrap_or_else(|| format!("yt-{}-{}", now_ms(), messages.len()));
            let role_badge = renderer
                .get("authorBadges")
                .and_then(|v| v.as_array())
                .and_then(|badges| {
                    for b in badges {
                        let icon = b
                            .get("liveChatAuthorBadgeRenderer")
                            .and_then(|r| r.get("icon"))
                            .and_then(|i| i.get("iconType"))
                            .and_then(|v| v.as_str())
                            .unwrap_or("");
                        if icon == "OWNER" {
                            return Some("Host".to_string());
                        }
                        if icon == "MODERATOR" {
                            return Some("Mod".to_string());
                        }
                        if b.get("liveChatAuthorBadgeRenderer")
                            .and_then(|r| r.get("customThumbnail"))
                            .is_some()
                        {
                            return Some("Member".to_string());
                        }
                    }
                    None
                });
            let timestamp = renderer
                .get("timestampUsec")
                .and_then(|v| v.as_str())
                .and_then(|s| s.parse::<u64>().ok())
                .map(|usec| usec / 1000)
                .unwrap_or_else(now_ms);

            messages.push(YoutubeChatMessageDto {
                id,
                author_name,
                role_badge,
                text,
                timestamp,
            });
        }
    }

    YoutubePollResponse {
        ok: true,
        mode: Some("public-poll".to_string()),
        messages: Some(messages),
        continuation: next_continuation.or(Some(continuation)),
        api_key: Some(client_key),
        live_chat_id: None,
        poll_interval_ms: Some(poll_interval_ms),
        channel_title,
        error: None,
    }
}
