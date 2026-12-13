use std::sync::Mutex;

use serde::{Deserialize, Serialize};
use tauri::{Emitter, Manager, PhysicalPosition, PhysicalSize};

use crate::screen_pointer::{
    encode_rgb_buffer_to_png, CapturedMonitorBounds, CapturedScreenFrame,
};

pub const SCREEN_TRANSLATE_WINDOW_LABEL: &str = "screen-translate-overlay";

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct ScreenTranslatedBlock {
    #[serde(rename = "boxRect")]
    pub box_rect: [f64; 4],
    pub text: String,
    pub bg: String,
    pub fg: String,
    pub align: String,
}

#[derive(Clone, Debug, Serialize, Deserialize, Default)]
pub struct ScreenTranslatePayload {
    pub generation: u64,
    pub status: String,
    #[serde(rename = "targetLangLabel")]
    pub target_lang_label: String,
    #[serde(rename = "toneLabel")]
    pub tone_label: String,
    pub direction: String,
    pub formality: u32,
    #[serde(rename = "errorMessage", skip_serializing_if = "Option::is_none")]
    pub error_message: Option<String>,
    pub blocks: Vec<ScreenTranslatedBlock>,
}

#[derive(Clone, Debug, Serialize)]
pub struct ScreenTranslateResult {
    pub block_count: usize,
    pub target_lang_label: String,
    pub tone_label: String,
    pub prompt_tokens: u32,
    pub completion_tokens: u32,
    pub total_tokens: u32,
}

#[derive(Default)]
pub struct ScreenTranslateInner {
    payload: ScreenTranslatePayload,
    raw_blocks: Vec<ScreenTranslatedBlock>,
    monitor_bounds: Option<CapturedMonitorBounds>,
}

pub struct ScreenTranslateState(pub Mutex<ScreenTranslateInner>);

impl Default for ScreenTranslateState {
    fn default() -> Self {
        Self(Mutex::new(ScreenTranslateInner::default()))
    }
}

impl ScreenTranslateInner {
    pub fn begin_loading(
        &mut self,
        direction: &str,
        formality: u32,
        bounds: CapturedMonitorBounds,
    ) -> ScreenTranslatePayload {
        self.payload.generation = self.payload.generation.saturating_add(1);
        let (target_lang_label, _) = ScreenTranslateService::describe_direction(direction);
        let (tone_label, _) = ScreenTranslateService::describe_tone(formality);
        self.raw_blocks.clear();
        self.monitor_bounds = Some(bounds);
        self.payload = ScreenTranslatePayload {
            generation: self.payload.generation,
            status: "loading".to_string(),
            target_lang_label: target_lang_label.to_string(),
            tone_label: tone_label.to_string(),
            direction: direction.to_string(),
            formality,
            error_message: None,
            blocks: Vec::new(),
        };
        self.payload.clone()
    }

    pub fn set_ready(
        &mut self,
        generation: u64,
        raw_blocks: Vec<ScreenTranslatedBlock>,
        calibrated_blocks: Vec<ScreenTranslatedBlock>,
    ) -> Option<ScreenTranslatePayload> {
        if self.payload.generation != generation {
            return None;
        }
        self.raw_blocks = raw_blocks;
        self.payload.status = "ready".to_string();
        self.payload.error_message = None;
        self.payload.blocks = calibrated_blocks;
        Some(self.payload.clone())
    }

    pub fn set_error(
        &mut self,
        generation: u64,
        message: String,
    ) -> Option<ScreenTranslatePayload> {
        if self.payload.generation != generation {
            return None;
        }
        self.raw_blocks.clear();
        self.payload.status = "error".to_string();
        self.payload.error_message = Some(message);
        self.payload.blocks.clear();
        Some(self.payload.clone())
    }

    pub fn clear(&mut self) {
        self.payload.generation = self.payload.generation.saturating_add(1);
        self.raw_blocks.clear();
        self.payload.status = "idle".to_string();
        self.payload.error_message = None;
        self.payload.blocks.clear();
    }

    pub fn current_payload(&self) -> ScreenTranslatePayload {
        self.payload.clone()
    }

    pub fn raw_blocks(&self) -> Vec<ScreenTranslatedBlock> {
        self.raw_blocks.clone()
    }

    pub fn monitor_bounds(&self) -> Option<CapturedMonitorBounds> {
        self.monitor_bounds
    }

    pub fn recalibrate_blocks(
        &mut self,
        calibrated: Vec<ScreenTranslatedBlock>,
    ) -> ScreenTranslatePayload {
        self.payload.blocks = calibrated;
        self.payload.clone()
    }
}

pub struct ScreenTranslateService;

impl ScreenTranslateService {
    pub fn describe_direction(direction: &str) -> (&'static str, &'static str) {
        match direction.trim().to_lowercase().as_str() {
            "pt-en" => (
                "English",
                "Translate ALL visible text on the screen into English. Skip text that is already natural English.",
            ),
            "en-pt" => (
                "Português",
                "Translate ALL visible text on the screen into Brazilian Portuguese (pt-BR). Skip text that is already natural Portuguese.",
            ),
            _ => (
                "Auto (PT ↔ EN)",
                "Detect the dominant language on the screen. If the screen is mostly in English (or another foreign language), translate ALL visible text into Brazilian Portuguese (pt-BR). If the screen is mostly in Portuguese, translate ALL visible text into English.",
            ),
        }
    }

    pub fn describe_tone(formality: u32) -> (&'static str, &'static str) {
        let f = formality.min(100);
        match f {
            0..=20 => (
                "Casual",
                "Use a very casual, relaxed, natural everyday tone.",
            ),
            21..=45 => (
                "Natural",
                "Use a natural, friendly, conversational tone.",
            ),
            46..=70 => (
                "Equilibrado",
                "Use a clear, balanced, neutral tone.",
            ),
            71..=85 => (
                "Formal",
                "Use a formal, polite, professional tone.",
            ),
            _ => (
                "Executivo",
                "Use a highly formal, polished, executive tone.",
            ),
        }
    }

    pub fn encode_frame_for_vision(frame: &CapturedScreenFrame, max_width: u32) -> String {
        if frame.width <= max_width || frame.width == 0 || frame.height == 0 {
            return frame.overview_png_base64.clone();
        }
        let scale = (max_width as f64) / (frame.width as f64);
        let dst_w = max_width.max(1);
        let dst_h = ((frame.height as f64) * scale).round().max(1.0) as u32;
        let src_w = frame.width as usize;
        let src_h = frame.height as usize;

        let mut scaled = Vec::with_capacity((dst_w as usize) * (dst_h as usize) * 3);
        for dy in 0..dst_h {
            let sy = (((dy as f64 + 0.5) / scale) as usize).min(src_h - 1);
            for dx in 0..dst_w {
                let sx = (((dx as f64 + 0.5) / scale) as usize).min(src_w - 1);
                let idx = (sy * src_w + sx) * 3;
                if idx + 2 < frame.rgb.len() {
                    scaled.push(frame.rgb[idx]);
                    scaled.push(frame.rgb[idx + 1]);
                    scaled.push(frame.rgb[idx + 2]);
                } else {
                    scaled.extend_from_slice(&[0, 0, 0]);
                }
            }
        }

        match encode_rgb_buffer_to_png(&scaled, dst_w, dst_h) {
            Ok(png_bytes) => crate::encode_base64(&png_bytes),
            Err(_) => frame.overview_png_base64.clone(),
        }
    }

    pub fn build_vision_payload(
        overview_png_b64: &str,
        direction: &str,
        formality: u32,
    ) -> serde_json::Value {
        let (_, dir_instruction) = Self::describe_direction(direction);
        let (_, tone_instruction) = Self::describe_tone(formality);

        let prompt = format!(
            "You are a fast, accurate visual screen translator (like Google Translate / Google Lens AR on Android).\n\
             Task:\n\
             - {dir_instruction}\n\
             - Tone/Formality level ({formality}/100): {tone_instruction}\n\
             - Detect visible readable text blocks on this screenshot (headings, paragraphs, buttons, menu items, labels, tabs, cards, captions).\n\
             - Group multi-line sentences that belong to the same paragraph or UI element into ONE block (max 80 blocks total, prioritizing main readable content and UI labels).\n\
             - Keep translations concise enough to fit cleanly inside each original bounding box.\n\
             - Skip pure numbers, timestamps, single icons/symbols, URLs, and code syntax.\n\
             - Return strict JSON in this exact format:\n\
               {{\"blocks\":[{{\"box_2d\":[ymin,xmin,ymax,xmax],\"text\":\"Translated text\",\"align\":\"left\"}}]}}\n\
             Strict coordinate rules:\n\
             - `box_2d` MUST be 4 integers `[ymin, xmin, ymax, xmax]` in normalized 0..1000 scale ([0,0] top-left, [1000,1000] bottom-right).\n\
             - Tightly enclose the original text region.\n\
             - `align` is \"left\", \"center\", or \"right\" matching the original alignment."
        );

        serde_json::json!({
            "contents": [{
                "role": "user",
                "parts": [
                    {
                        "inlineData": {
                            "mimeType": "image/png",
                            "data": overview_png_b64
                        }
                    },
                    { "text": prompt }
                ]
            }],
            "generationConfig": {
                "temperature": 0.1,
                "maxOutputTokens": 8192,
                "responseMimeType": "application/json"
            }
        })
    }

    pub fn parse_translated_blocks(
        raw_json: &str,
        frame: &CapturedScreenFrame,
    ) -> Vec<ScreenTranslatedBlock> {
        let entries: Vec<serde_json::Value> = if let Some(parsed) = parse_first_json_object(raw_json) {
            if let Some(arr) = parsed.get("blocks").and_then(|v| v.as_array()) {
                arr.clone()
            } else if parsed.is_array() {
                parsed.as_array().cloned().unwrap_or_default()
            } else {
                Vec::new()
            }
        } else {
            recover_partial_block_objects(raw_json)
        };

        entries
            .iter()
            .filter_map(|entry| {
                let text = entry
                    .get("text")
                    .and_then(|v| v.as_str())
                    .map(|s| s.trim().to_string())
                    .filter(|s| !s.is_empty())?;
                let box_rect = extract_normalized_box(entry)?;
                let (bg, fg) = Self::sample_box_colors(frame, box_rect);
                let align = match entry
                    .get("align")
                    .and_then(|v| v.as_str())
                    .unwrap_or("left")
                    .trim()
                    .to_lowercase()
                    .as_str()
                {
                    "center" => "center",
                    "right" => "right",
                    _ => "left",
                }
                .to_string();

                Some(ScreenTranslatedBlock {
                    box_rect,
                    text,
                    bg,
                    fg,
                    align,
                })
            })
            .take(120)
            .collect()
    }

    pub fn sample_box_colors(
        frame: &CapturedScreenFrame,
        box_rect: [f64; 4],
    ) -> (String, String) {
        let w = frame.width as i32;
        let h = frame.height as i32;
        if w <= 2 || h <= 2 || frame.rgb.len() < (w as usize * h as usize * 3) {
            return ("#18181b".to_string(), "#f8fafc".to_string());
        }

        let x0 = ((box_rect[1] * w as f64).round() as i32).clamp(0, w - 1);
        let x1 = ((box_rect[3] * w as f64).round() as i32).clamp(0, w - 1);
        let y0 = ((box_rect[0] * h as f64).round() as i32).clamp(0, h - 1);
        let y1 = ((box_rect[2] * h as f64).round() as i32).clamp(0, h - 1);

        let pad_x0 = (x0 - 2).max(0);
        let pad_x1 = (x1 + 2).min(w - 1);
        let pad_y0 = (y0 - 2).max(0);
        let pad_y1 = (y1 + 2).min(h - 1);

        let mut rs: Vec<u8> = Vec::with_capacity(64);
        let mut gs: Vec<u8> = Vec::with_capacity(64);
        let mut bs: Vec<u8> = Vec::with_capacity(64);

        let mut push_px = |px: i32, py: i32| {
            let idx = ((py as usize) * (w as usize) + (px as usize)) * 3;
            if idx + 2 < frame.rgb.len() {
                rs.push(frame.rgb[idx]);
                gs.push(frame.rgb[idx + 1]);
                bs.push(frame.rgb[idx + 2]);
            }
        };

        let step_x = ((pad_x1 - pad_x0) / 14).max(1);
        let mut x = pad_x0;
        while x <= pad_x1 {
            push_px(x, pad_y0);
            push_px(x, pad_y1);
            x += step_x;
        }

        let step_y = ((pad_y1 - pad_y0) / 8).max(1);
        let mut y = pad_y0;
        while y <= pad_y1 {
            push_px(pad_x0, y);
            push_px(pad_x1, y);
            y += step_y;
        }

        if rs.is_empty() {
            return ("#18181b".to_string(), "#f8fafc".to_string());
        }

        rs.sort_unstable();
        gs.sort_unstable();
        bs.sort_unstable();
        let mid = rs.len() / 2;
        let r = rs[mid];
        let g = gs[mid];
        let b = bs[mid];

        let luminance = 0.2126 * (r as f64) + 0.7152 * (g as f64) + 0.0722 * (b as f64);
        let fg = if luminance > 142.0 {
            "#0f172a".to_string()
        } else {
            "#f8fafc".to_string()
        };
        let bg = format!("#{r:02x}{g:02x}{b:02x}");
        (bg, fg)
    }

    pub fn calibrate_blocks(
        raw_blocks: &[ScreenTranslatedBlock],
        monitor_bounds: CapturedMonitorBounds,
        client_bounds: Option<CapturedMonitorBounds>,
    ) -> Vec<ScreenTranslatedBlock> {
        let Some(client) = client_bounds else {
            return raw_blocks.to_vec();
        };
        if client.width <= 0 || client.height <= 0 || monitor_bounds.width <= 0 || monitor_bounds.height <= 0 {
            return raw_blocks.to_vec();
        }

        let mon_left = monitor_bounds.left as f64;
        let mon_top = monitor_bounds.top as f64;
        let mon_w = monitor_bounds.width as f64;
        let mon_h = monitor_bounds.height as f64;

        let cli_left = client.left as f64;
        let cli_top = client.top as f64;
        let cli_w = client.width as f64;
        let cli_h = client.height as f64;

        raw_blocks
            .iter()
            .map(|b| {
                let [ymin, xmin, ymax, xmax] = b.box_rect;
                let cy0 = ((mon_top + ymin * mon_h - cli_top) / cli_h).clamp(0.0, 1.0);
                let cx0 = ((mon_left + xmin * mon_w - cli_left) / cli_w).clamp(0.0, 1.0);
                let cy1 = ((mon_top + ymax * mon_h - cli_top) / cli_h).clamp(0.0, 1.0);
                let cx1 = ((mon_left + xmax * mon_w - cli_left) / cli_w).clamp(0.0, 1.0);
                let mut cloned = b.clone();
                cloned.box_rect = [cy0.min(cy1), cx0.min(cx1), cy0.max(cy1), cx0.max(cx1)];
                cloned
            })
            .collect()
    }
}

fn parse_first_json_object(raw: &str) -> Option<serde_json::Value> {
    let trimmed = raw.trim();
    if let Ok(v) = serde_json::from_str::<serde_json::Value>(trimmed) {
        return Some(v);
    }
    let start = trimmed.find('{')?;
    let end = trimmed.rfind('}')?;
    if end <= start {
        return None;
    }
    serde_json::from_str::<serde_json::Value>(&trimmed[start..=end]).ok()
}

fn recover_partial_block_objects(raw: &str) -> Vec<serde_json::Value> {
    let mut recovered = Vec::new();
    let bytes = raw.as_bytes();
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'{' {
            let start = i;
            let mut depth = 0i32;
            let mut in_str = false;
            let mut esc = false;
            let mut j = i;
            while j < bytes.len() {
                let c = bytes[j];
                if in_str {
                    if esc {
                        esc = false;
                    } else if c == b'\\' {
                        esc = true;
                    } else if c == b'"' {
                        in_str = false;
                    }
                } else if c == b'"' {
                    in_str = true;
                } else if c == b'{' {
                    depth += 1;
                } else if c == b'}' {
                    depth -= 1;
                    if depth == 0 {
                        if let Ok(val) = serde_json::from_str::<serde_json::Value>(&raw[start..=j]) {
                            if val.get("box_2d").is_some() && val.get("text").is_some() {
                                recovered.push(val);
                                i = j + 1;
                                break;
                            }
                        }
                        break;
                    }
                }
                j += 1;
            }
        }
        i += 1;
    }
    recovered
}

fn extract_normalized_box(value: &serde_json::Value) -> Option<[f64; 4]> {
    let arr = value
        .get("box_2d")
        .or_else(|| value.get("box2d"))
        .or_else(|| value.get("box"))
        .and_then(|v| v.as_array())?;
    if arr.len() < 4 {
        return None;
    }
    let nums: Vec<f64> = arr.iter().take(4).filter_map(|v| v.as_f64()).collect();
    if nums.len() < 4 {
        return None;
    }
    let scale = if nums.iter().any(|n| *n > 1.5) { 1000.0 } else { 1.0 };
    let y0 = (nums[0] / scale).clamp(0.0, 1.0);
    let x0 = (nums[1] / scale).clamp(0.0, 1.0);
    let y1 = (nums[2] / scale).clamp(0.0, 1.0);
    let x1 = (nums[3] / scale).clamp(0.0, 1.0);
    let ymin = y0.min(y1);
    let ymax = y0.max(y1);
    let xmin = x0.min(x1);
    let xmax = x0.max(x1);
    if xmax - xmin < 0.004 || ymax - ymin < 0.004 {
        return None;
    }
    Some([ymin, xmin, ymax, xmax])
}

#[cfg(target_os = "windows")]
pub fn configure_windows_interactive_overlay(
    window: &tauri::WebviewWindow,
    bounds: CapturedMonitorBounds,
) -> Option<CapturedMonitorBounds> {
    use windows::Win32::Foundation::{HWND, POINT, RECT};
    use windows::Win32::Graphics::Gdi::ClientToScreen;
    use windows::Win32::UI::WindowsAndMessaging::{
        GetClientRect, GetWindow, GetWindowLongPtrW, SetWindowDisplayAffinity, SetWindowLongPtrW,
        SetWindowPos, ShowWindow, GWL_EXSTYLE, GWL_STYLE, GW_CHILD, HWND_TOPMOST,
        SWP_FRAMECHANGED, SWP_NOMOVE, SWP_NOSIZE, SWP_NOZORDER, SWP_SHOWWINDOW, SW_SHOW,
        WDA_EXCLUDEFROMCAPTURE, WS_BORDER, WS_CAPTION, WS_DLGFRAME, WS_EX_TOOLWINDOW,
        WS_EX_TOPMOST, WS_POPUP, WS_THICKFRAME,
    };

    let target_w = bounds.width.max(320);
    let target_h = (bounds.height - 1).max(240);

    let Ok(raw_hwnd) = window.hwnd() else {
        return None;
    };
    let hwnd = HWND(raw_hwnd.0);

    unsafe {
        let style = GetWindowLongPtrW(hwnd, GWL_STYLE);
        let strip_frame = (WS_CAPTION.0 | WS_THICKFRAME.0 | WS_BORDER.0 | WS_DLGFRAME.0) as isize;
        let popup_style = (style & !strip_frame) | (WS_POPUP.0 as isize);
        SetWindowLongPtrW(hwnd, GWL_STYLE, popup_style);

        let ex_style = GetWindowLongPtrW(hwnd, GWL_EXSTYLE);
        let desired_ex = (WS_EX_TOPMOST.0 | WS_EX_TOOLWINDOW.0) as isize;
        SetWindowLongPtrW(hwnd, GWL_EXSTYLE, ex_style | desired_ex);

        let _ = SetWindowDisplayAffinity(hwnd, WDA_EXCLUDEFROMCAPTURE);
        let _ = SetWindowPos(
            hwnd,
            Some(HWND_TOPMOST),
            0,
            0,
            0,
            0,
            SWP_FRAMECHANGED | SWP_NOMOVE | SWP_NOSIZE | SWP_SHOWWINDOW,
        );
    }

    let _ = window.set_position(PhysicalPosition::new(bounds.left, bounds.top));
    let _ = window.set_size(PhysicalSize::new(target_w as u32, target_h as u32));

    unsafe {
        let _ = ShowWindow(hwnd, SW_SHOW);
        let _ = SetWindowPos(
            hwnd,
            Some(HWND_TOPMOST),
            bounds.left,
            bounds.top,
            target_w,
            target_h,
            SWP_SHOWWINDOW,
        );

        if let Ok(child_hwnd) = GetWindow(hwnd, GW_CHILD) {
            if !child_hwnd.0.is_null() {
                let _ = SetWindowPos(
                    child_hwnd,
                    None,
                    0,
                    0,
                    target_w,
                    target_h,
                    SWP_NOZORDER,
                );
            }
        }

        let mut client_rect = RECT::default();
        let mut client_origin = POINT { x: 0, y: 0 };
        if GetClientRect(hwnd, &mut client_rect).is_ok()
            && ClientToScreen(hwnd, &mut client_origin).as_bool()
        {
            let cw = client_rect.right - client_rect.left;
            let ch = client_rect.bottom - client_rect.top;
            if cw > 0 && ch > 0 {
                return Some(CapturedMonitorBounds {
                    left: client_origin.x,
                    top: client_origin.y,
                    width: cw,
                    height: ch,
                });
            }
        }
    }

    None
}

#[cfg(not(target_os = "windows"))]
pub fn configure_windows_interactive_overlay(
    window: &tauri::WebviewWindow,
    bounds: CapturedMonitorBounds,
) -> Option<CapturedMonitorBounds> {
    let _ = window.set_position(PhysicalPosition::new(bounds.left, bounds.top));
    let _ = window.set_size(PhysicalSize::new(
        bounds.width.max(320) as u32,
        (bounds.height - 1).max(240) as u32,
    ));
    None
}

pub fn open_or_update_screen_translate_window(
    app: &tauri::AppHandle,
    bounds: CapturedMonitorBounds,
    payload: &ScreenTranslatePayload,
) -> Result<Option<CapturedMonitorBounds>, String> {
    let scale_factor = app
        .get_webview_window("main")
        .and_then(|w| w.scale_factor().ok())
        .filter(|s| *s > 0.1)
        .unwrap_or(1.0);
    let logical_x = bounds.left as f64 / scale_factor;
    let logical_y = bounds.top as f64 / scale_factor;
    let logical_w = (bounds.width as f64 / scale_factor).max(320.0);
    let logical_h = ((bounds.height - 1) as f64 / scale_factor).max(240.0);

    if let Some(existing) = app.get_webview_window(SCREEN_TRANSLATE_WINDOW_LABEL) {
        let _ = existing.set_always_on_top(true);
        let _ = existing.show();
        let client_bounds = configure_windows_interactive_overlay(&existing, bounds);
        let _ = existing.set_focus();
        let _ = app.emit("screen-translate-update", payload);
        return Ok(client_bounds);
    }

    let overlay = tauri::WebviewWindowBuilder::new(
        app,
        SCREEN_TRANSLATE_WINDOW_LABEL,
        tauri::WebviewUrl::App("overlays/screen-translate-overlay.html".into()),
    )
    .title("TODOCompanion Screen Translate")
    .position(logical_x, logical_y)
    .inner_size(logical_w, logical_h)
    .decorations(false)
    .transparent(true)
    .shadow(false)
    .always_on_top(true)
    .skip_taskbar(true)
    .resizable(false)
    .focused(true)
    .visible(true)
    .build()
    .map_err(|err| format!("Falha ao abrir overlay de tradução da tela: {err}"))?;

    let client_bounds = configure_windows_interactive_overlay(&overlay, bounds);
    let _ = overlay.set_focus();
    Ok(client_bounds)
}

#[tauri::command]
pub fn get_screen_translate_payload(
    app: tauri::AppHandle,
    state: tauri::State<'_, ScreenTranslateState>,
) -> ScreenTranslatePayload {
    let (raw_blocks, saved_bounds) = {
        let guard = state.0.lock().unwrap_or_else(|e| e.into_inner());
        (guard.raw_blocks(), guard.monitor_bounds())
    };

    if !raw_blocks.is_empty() {
        if let (Some(win), Some(bounds)) = (
            app.get_webview_window(SCREEN_TRANSLATE_WINDOW_LABEL),
            saved_bounds,
        ) {
            let client_bounds = configure_windows_interactive_overlay(&win, bounds);
            let calibrated = ScreenTranslateService::calibrate_blocks(&raw_blocks, bounds, client_bounds);
            let mut guard = state.0.lock().unwrap_or_else(|e| e.into_inner());
            return guard.recalibrate_blocks(calibrated);
        }
    }

    state
        .0
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .current_payload()
}

#[tauri::command]
pub async fn close_screen_translate_overlay(
    app: tauri::AppHandle,
    state: tauri::State<'_, ScreenTranslateState>,
) -> Result<(), String> {
    {
        let mut guard = state.0.lock().unwrap_or_else(|e| e.into_inner());
        guard.clear();
    }
    if let Some(win) = app.get_webview_window(SCREEN_TRANSLATE_WINDOW_LABEL) {
        let _ = win.close();
    }
    let _ = app.emit("screen-translate-closed", ());
    Ok(())
}
