use serde::{Deserialize, Serialize};
use std::sync::{Arc, Mutex};
use std::time::Duration;
use tauri::{Emitter, Manager, PhysicalPosition, PhysicalSize};

pub const SCREEN_POINTER_WINDOW_LABEL: &str = "screen-pointer-overlay";

#[derive(Debug, Clone, Copy, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CapturedMonitorBounds {
    pub left: i32,
    pub top: i32,
    pub width: i32,
    pub height: i32,
}

impl Default for CapturedMonitorBounds {
    fn default() -> Self {
        Self {
            left: 0,
            top: 0,
            width: 1920,
            height: 1080,
        }
    }
}

pub struct CapturedScreenFrame {
    pub rgb: Vec<u8>,
    pub width: u32,
    pub height: u32,
    pub overview_png_base64: String,
    pub bounds: CapturedMonitorBounds,
}

impl CapturedScreenFrame {
    pub fn crop_png_base64(
        &self,
        crop_x: u32,
        crop_y: u32,
        crop_w: u32,
        crop_h: u32,
    ) -> Result<String, String> {
        if self.width == 0 || self.height == 0 || crop_w < 8 || crop_h < 8 {
            return Err("Dimensoes invalidas para recorte".to_string());
        }
        let x0 = crop_x.min(self.width.saturating_sub(1));
        let y0 = crop_y.min(self.height.saturating_sub(1));
        let w = crop_w.min(self.width.saturating_sub(x0)).max(1);
        let h = crop_h.min(self.height.saturating_sub(y0)).max(1);

        let stride = (self.width as usize) * 3;
        let row_bytes = (w as usize) * 3;
        let mut sub_rgb = Vec::with_capacity((w as usize) * (h as usize) * 3);

        for row in 0..(h as usize) {
            let src_start = ((y0 as usize) + row) * stride + (x0 as usize) * 3;
            let src_end = src_start + row_bytes;
            if src_end <= self.rgb.len() {
                sub_rgb.extend_from_slice(&self.rgb[src_start..src_end]);
            }
        }

        if sub_rgb.len() != (w as usize) * (h as usize) * 3 {
            return Err("Buffer RGB insuficiente para recorte".to_string());
        }

        let png_bytes = encode_rgb_buffer_to_png(&sub_rgb, w, h)?;
        Ok(super::encode_base64(&png_bytes))
    }
}

pub fn encode_rgb_buffer_to_png(rgb: &[u8], width: u32, height: u32) -> Result<Vec<u8>, String> {
    let mut out = Vec::with_capacity((width * height) as usize);
    {
        let mut encoder = png::Encoder::new(&mut out, width, height);
        encoder.set_color(png::ColorType::Rgb);
        encoder.set_depth(png::BitDepth::Eight);
        encoder.set_compression(png::Compression::Fast);
        let mut writer = encoder.write_header().map_err(|e| e.to_string())?;
        writer.write_image_data(rgb).map_err(|e| e.to_string())?;
    }
    Ok(out)
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ScreenPointerTarget {
    pub x: f64,
    pub y: f64,
    pub box_rect: Option<[f64; 4]>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ScreenPointerPayload {
    pub targets: Vec<ScreenPointerTarget>,
    pub duration_ms: u64,
    pub generation: u64,
}

impl Default for ScreenPointerPayload {
    fn default() -> Self {
        Self {
            targets: Vec::new(),
            duration_ms: 8000,
            generation: 0,
        }
    }
}

#[derive(Default)]
pub struct ScreenPointerManager {
    last_captured_monitor: Option<CapturedMonitorBounds>,
    last_captured_frame: Option<Arc<CapturedScreenFrame>>,
    raw_targets: Vec<ScreenPointerTarget>,
    current_payload: ScreenPointerPayload,
}

impl ScreenPointerManager {
    pub fn record_captured_frame(&mut self, frame: CapturedScreenFrame) {
        if frame.bounds.width > 0 && frame.bounds.height > 0 {
            self.last_captured_monitor = Some(frame.bounds);
        }
        self.last_captured_frame = Some(Arc::new(frame));
    }

    pub fn last_captured_monitor(&self) -> Option<CapturedMonitorBounds> {
        self.last_captured_monitor
    }

    pub fn last_captured_frame(&self) -> Option<Arc<CapturedScreenFrame>> {
        self.last_captured_frame.clone()
    }

    pub fn set_active_targets(
        &mut self,
        raw_targets: Vec<ScreenPointerTarget>,
        calibrated_targets: Vec<ScreenPointerTarget>,
        duration_ms: u64,
    ) -> ScreenPointerPayload {
        self.current_payload.generation = self.current_payload.generation.wrapping_add(1);
        self.raw_targets = raw_targets;
        self.current_payload.targets = calibrated_targets;
        self.current_payload.duration_ms = duration_ms.clamp(2000, 20000);
        self.current_payload.clone()
    }

    pub fn recalibrate_current_targets(
        &mut self,
        calibrated_targets: Vec<ScreenPointerTarget>,
    ) -> ScreenPointerPayload {
        self.current_payload.targets = calibrated_targets;
        self.current_payload.clone()
    }

    pub fn raw_targets(&self) -> Vec<ScreenPointerTarget> {
        self.raw_targets.clone()
    }

    pub fn current_payload(&self) -> ScreenPointerPayload {
        self.current_payload.clone()
    }

    pub fn clear_targets(&mut self) -> u64 {
        self.current_payload.generation = self.current_payload.generation.wrapping_add(1);
        self.raw_targets.clear();
        self.current_payload.targets.clear();
        self.current_payload.generation
    }
}

#[derive(Default)]
pub struct ScreenPointerState(pub Mutex<ScreenPointerManager>);

struct CoarseTarget {
    box_rect: [f64; 4],
    item: String,
}

pub struct ScreenVisualGrounder;

impl ScreenVisualGrounder {
    pub fn should_attempt_grounding(user_prompt: &str) -> bool {
        let trimmed = user_prompt.trim();
        if trimmed.is_empty() {
            return false;
        }
        let lower = trimmed.to_lowercase();
        const EXPLICIT_VISUAL_POINTER_PHRASES: &[&str] = &[
            // PT-BR: pedido explicito de indicacao/localizacao visual na tela
            "onde fica",
            "onde está",
            "onde esta",
            "onde estão",
            "onde estao",
            "onde clicar",
            "onde clico",
            "onde aperta",
            "onde aperto",
            "onde apertar",
            "onde encontro",
            "onde acho",
            "aponta",
            "aponte",
            "apontar",
            "indica",
            "indique",
            "indicar",
            "indicação visual",
            "indicacao visual",
            "destaca na tela",
            "destaque na tela",
            "destacar na tela",
            "marca na tela",
            "marque na tela",
            "marcar na tela",
            "mostra onde",
            "mostre onde",
            "mostrar onde",
            "me mostra",
            "me mostre",
            "mostra na tela",
            "mostre na tela",
            "sinaliza",
            "sinalize",
            "localiza na tela",
            "localize na tela",
            "acha na tela",
            "ache na tela",
            "qual botão",
            "qual botao",
            "qual ícone",
            "qual icone",
            "ponteiro",
            // EN: explicit visual pointing / locating requests
            "where is",
            "where's",
            "where are",
            "where to click",
            "where do i click",
            "where should i click",
            "point to",
            "point out",
            "point on screen",
            "point at",
            "highlight on screen",
            "highlight where",
            "show me where",
            "show on screen",
            "locate on screen",
            "find on screen",
            "indicate on screen",
            "mark on screen",
        ];
        EXPLICIT_VISUAL_POINTER_PHRASES
            .iter()
            .any(|phrase| lower.contains(phrase))
    }

    pub fn locate_targets<F>(
        frame: &CapturedScreenFrame,
        overview_mime: &str,
        overview_b64: &str,
        user_context: &str,
        run_vision_json: &F,
    ) -> Vec<ScreenPointerTarget>
    where
        F: Fn(serde_json::Value) -> Result<String, String> + Sync,
    {
        let coarse_targets =
            Self::run_coarse_stage(overview_mime, overview_b64, user_context, run_vision_json);
        if coarse_targets.is_empty() {
            return Vec::new();
        }

        let max_targets = if Self::wants_multiple_targets(user_context) { 4 } else { 1 };
        let limited: Vec<CoarseTarget> = coarse_targets.into_iter().take(max_targets).collect();

        std::thread::scope(|scope| {
            let handles: Vec<_> = limited
                .iter()
                .enumerate()
                .map(|(idx, coarse)| {
                    scope.spawn(move || {
                        let bw = coarse.box_rect[3] - coarse.box_rect[1];
                        let bh = coarse.box_rect[2] - coarse.box_rect[0];
                        let should_zoom_refine = idx < 4 && bw < 0.42 && bh < 0.42;

                        let refined_box = if should_zoom_refine {
                            Self::run_fine_crop_stage(
                                frame,
                                coarse.box_rect,
                                &coarse.item,
                                user_context,
                                run_vision_json,
                            )
                            .unwrap_or(coarse.box_rect)
                        } else {
                            coarse.box_rect
                        };

                        let cx = ((refined_box[1] + refined_box[3]) * 0.5).clamp(0.002, 0.998);
                        let cy = ((refined_box[0] + refined_box[2]) * 0.5).clamp(0.002, 0.998);
                        ScreenPointerTarget {
                            x: cx,
                            y: cy,
                            box_rect: Some(refined_box),
                        }
                    })
                })
                .collect();

            handles
                .into_iter()
                .filter_map(|h| h.join().ok())
                .collect()
        })
    }

    fn wants_multiple_targets(user_context: &str) -> bool {
        let current_request = user_context
            .rsplit("Current user request:")
            .next()
            .unwrap_or(user_context)
            .to_lowercase();
        const PLURAL_TARGET_MARKERS: &[&str] = &[
            "todos os",
            "todas as",
            "quais botões",
            "quais botoes",
            "quais ícones",
            "quais icones",
            "quais campos",
            "quais opções",
            "quais opcoes",
            "quais erros",
            "onde estão",
            "onde estao",
            "os dois",
            "as duas",
            "os botões",
            "os botoes",
            "os campos",
            "os erros",
            "vários",
            "varios",
            "ambos",
            "cada um",
            "all errors",
            "all buttons",
            "where are",
            "both buttons",
            "multiple",
            "which buttons",
            "which fields",
        ];
        PLURAL_TARGET_MARKERS
            .iter()
            .any(|marker| current_request.contains(marker))
    }

    fn run_coarse_stage<F>(
        overview_mime: &str,
        overview_b64: &str,
        user_context: &str,
        run_vision_json: &F,
    ) -> Vec<CoarseTarget>
    where
        F: Fn(serde_json::Value) -> Result<String, String>,
    {
        let allow_multiple = Self::wants_multiple_targets(user_context);
        let multiplicity_rule = if allow_multiple {
            "2. The user explicitly asked for multiple items: return ONLY those requested items (max 4), ordered by relevance. Do NOT add extra unrequested UI elements."
        } else {
            "2. CRITICAL: Return ONLY 1 target — the single exact UI element the user asked to locate. NEVER include extra neighboring buttons, headers, parent containers, or unrequested elements."
        };
        let prompt = format!(
            "You are a precision UI screen-grounding model analyzing a live screenshot of the user's computer monitor.\n\
             User request context:\n\"\"\"\n{user_context}\n\"\"\"\n\n\
             Task:\n\
             1. Identify ONLY the exact visible UI element (button, icon, tab, menu, field, error, or text) that directly answers the user's current request.\n\
             {multiplicity_rule}\n\
             3. Return {{\"relevant\": false, \"targets\": []}} if the requested element is NOT visible on this screenshot or the request is unrelated to locating something on screen.\n\
             4. Return JSON in this exact format:\n\
                {{\"relevant\": true, \"targets\": [{{\"box_2d\": [120, 40, 155, 130], \"item\": \"short description of exact target\"}}]}}\n\
             Strict coordinate rules:\n\
             - `box_2d` MUST be 4 integers `[ymin, xmin, ymax, xmax]` in normalized 0..1000 scale ([0,0] = top-left of image, [1000,1000] = bottom-right of image).\n\
             - Order is strictly: top (`ymin`), left (`xmin`), bottom (`ymax`), right (`xmax`).\n\
             - Enclose ONLY the exact target button/icon/field/text tightly.\n\
             - Ignore any TODOCompanion AI Chat panel itself unless the user explicitly asks about the chat interface."
        );

        let payload = serde_json::json!({
            "contents": [{
                "role": "user",
                "parts": [
                    {
                        "inlineData": {
                            "mimeType": overview_mime,
                            "data": overview_b64
                        }
                    },
                    { "text": prompt }
                ]
            }],
            "generationConfig": {
                "temperature": 0.0,
                "responseMimeType": "application/json"
            }
        });

        let Ok(raw_json) = run_vision_json(payload) else {
            return Vec::new();
        };
        let Some(parsed) = parse_first_json_object(&raw_json) else {
            return Vec::new();
        };
        if parsed.get("relevant").and_then(|v| v.as_bool()) == Some(false) {
            return Vec::new();
        }

        let Some(arr) = parsed.get("targets").and_then(|v| v.as_array()) else {
            if let Some(single) = extract_normalized_box_from_value(&parsed) {
                let item = parsed
                    .get("item")
                    .and_then(|v| v.as_str())
                    .unwrap_or("")
                    .trim()
                    .to_string();
                return vec![CoarseTarget {
                    box_rect: single,
                    item,
                }];
            }
            return Vec::new();
        };

        arr.iter()
            .filter_map(|entry| {
                let box_rect = extract_normalized_box_from_value(entry)?;
                let item = entry
                    .get("item")
                    .or_else(|| entry.get("label"))
                    .and_then(|v| v.as_str())
                    .unwrap_or("")
                    .trim()
                    .to_string();
                Some(CoarseTarget { box_rect, item })
            })
            .take(4)
            .collect()
    }

    fn run_fine_crop_stage<F>(
        frame: &CapturedScreenFrame,
        coarse_box: [f64; 4],
        target_item: &str,
        user_context: &str,
        run_vision_json: &F,
    ) -> Option<[f64; 4]>
    where
        F: Fn(serde_json::Value) -> Result<String, String>,
    {
        let fw = frame.width as f64;
        let fh = frame.height as f64;
        if fw < 320.0 || fh < 240.0 {
            return None;
        }

        let cx = (coarse_box[1] + coarse_box[3]) * 0.5;
        let cy = (coarse_box[0] + coarse_box[2]) * 0.5;
        let bw = (coarse_box[3] - coarse_box[1]).max(0.01);
        let bh = (coarse_box[2] - coarse_box[0]).max(0.01);

        let crop_w_ratio = (bw * 3.6).clamp(0.24, 0.48);
        let crop_h_ratio = (bh * 3.6).clamp(0.24, 0.48);

        let crop_w = ((fw * crop_w_ratio).round() as u32).clamp(160, frame.width);
        let crop_h = ((fh * crop_h_ratio).round() as u32).clamp(120, frame.height);

        let ideal_left = (cx * fw - (crop_w as f64) * 0.5).round() as i64;
        let ideal_top = (cy * fh - (crop_h as f64) * 0.5).round() as i64;

        let max_left = (frame.width.saturating_sub(crop_w)) as i64;
        let max_top = (frame.height.saturating_sub(crop_h)) as i64;

        let crop_x = ideal_left.clamp(0, max_left) as u32;
        let crop_y = ideal_top.clamp(0, max_top) as u32;

        let crop_png_b64 = frame.crop_png_base64(crop_x, crop_y, crop_w, crop_h).ok()?;

        let target_focus = if target_item.is_empty() {
            user_context
        } else {
            target_item
        };

        let prompt = format!(
            "This image is a zoomed-in native-resolution crop of the user's screen.\n\
             Specific element to locate: \"{target_focus}\"\n\
             Original user request: \"{user_context}\"\n\
             Return the exact tight bounding box of ONLY that specific element inside THIS cropped image using 0..1000 integers `[ymin, xmin, ymax, xmax]` (order: top, left, bottom, right).\n\
             JSON format: {{\"found\": true, \"box_2d\": [ymin, xmin, ymax, xmax]}}"
        );

        let payload = serde_json::json!({
            "contents": [{
                "role": "user",
                "parts": [
                    {
                        "inlineData": {
                            "mimeType": "image/png",
                            "data": crop_png_b64
                        }
                    },
                    { "text": prompt }
                ]
            }],
            "generationConfig": {
                "temperature": 0.0,
                "responseMimeType": "application/json"
            }
        });

        let raw_json = run_vision_json(payload).ok()?;
        let parsed = parse_first_json_object(&raw_json)?;
        if parsed.get("found").and_then(|v| v.as_bool()) == Some(false) {
            return None;
        }

        let local_box = extract_normalized_box_from_value(&parsed)?;

        let global_ymin = ((crop_y as f64) + local_box[0] * (crop_h as f64)) / fh;
        let global_xmin = ((crop_x as f64) + local_box[1] * (crop_w as f64)) / fw;
        let global_ymax = ((crop_y as f64) + local_box[2] * (crop_h as f64)) / fh;
        let global_xmax = ((crop_x as f64) + local_box[3] * (crop_w as f64)) / fw;

        let ymin = global_ymin.min(global_ymax).clamp(0.0, 1.0);
        let xmin = global_xmin.min(global_xmax).clamp(0.0, 1.0);
        let ymax = global_ymin.max(global_ymax).clamp(0.0, 1.0);
        let xmax = global_xmin.max(global_xmax).clamp(0.0, 1.0);

        if xmax - xmin < 0.002 && ymax - ymin < 0.002 {
            return None;
        }

        Some([ymin, xmin, ymax, xmax])
    }
}

fn parse_first_json_object(raw: &str) -> Option<serde_json::Value> {
    let trimmed = raw
        .trim()
        .trim_start_matches("```json")
        .trim_start_matches("```JSON")
        .trim_start_matches("```")
        .trim_end_matches("```")
        .trim();
    if let Ok(val) = serde_json::from_str::<serde_json::Value>(trimmed) {
        return Some(val);
    }
    let start = trimmed.find('{')?;
    let end = trimmed.rfind('}')?;
    if end <= start {
        return None;
    }
    serde_json::from_str::<serde_json::Value>(&trimmed[start..=end]).ok()
}

fn extract_normalized_box_from_value(val: &serde_json::Value) -> Option<[f64; 4]> {
    let arr = val
        .get("box_2d")
        .or_else(|| val.get("box"))
        .or_else(|| val.get("box2d"))
        .and_then(|v| v.as_array())
        .or_else(|| val.as_array())?;

    if arr.len() < 4 {
        return None;
    }

    let v0 = arr[0].as_f64()?;
    let v1 = arr[1].as_f64()?;
    let v2 = arr[2].as_f64()?;
    let v3 = arr[3].as_f64()?;

    let nums = [v0, v1, v2, v3];
    if nums.iter().any(|n| !n.is_finite()) {
        return None;
    }

    let is_ratio = nums.iter().all(|&n| (0.0..=1.0).contains(&n))
        && nums.iter().any(|&n| n > 0.0 && n < 1.0);
    let scale = if is_ratio { 1.0 } else { 1000.0 };

    let r0 = (v0 / scale).clamp(0.0, 1.0);
    let r1 = (v1 / scale).clamp(0.0, 1.0);
    let r2 = (v2 / scale).clamp(0.0, 1.0);
    let r3 = (v3 / scale).clamp(0.0, 1.0);

    let ymin = r0.min(r2);
    let xmin = r1.min(r3);
    let ymax = r0.max(r2);
    let xmax = r1.max(r3);

    if xmax - xmin < 0.002 && ymax - ymin < 0.002 {
        return None;
    }

    Some([ymin, xmin, ymax, xmax])
}

fn resolve_target_monitor_bounds(
    app: &tauri::AppHandle,
    saved_bounds: Option<CapturedMonitorBounds>,
) -> (CapturedMonitorBounds, f64) {
    let main_win = app.get_webview_window("main");
    let monitor = main_win
        .as_ref()
        .and_then(|w| w.current_monitor().ok().flatten())
        .or_else(|| app.primary_monitor().ok().flatten());

    let scale_factor = monitor
        .as_ref()
        .map(|m| m.scale_factor())
        .unwrap_or(1.0)
        .max(0.5);

    if let Some(bounds) = saved_bounds {
        if bounds.width > 0 && bounds.height > 0 {
            return (bounds, scale_factor);
        }
    }

    if let Some(m) = monitor {
        let pos = m.position();
        let size = m.size();
        return (
            CapturedMonitorBounds {
                left: pos.x,
                top: pos.y,
                width: (size.width as i32).max(640),
                height: (size.height as i32).max(480),
            },
            scale_factor,
        );
    }

    (CapturedMonitorBounds::default(), scale_factor)
}

fn sanitize_raw_targets(targets: Vec<ScreenPointerTarget>) -> Vec<ScreenPointerTarget> {
    targets
        .into_iter()
        .take(8)
        .map(|mut t| {
            t.x = t.x.clamp(0.002, 0.998);
            t.y = t.y.clamp(0.002, 0.998);
            t.box_rect = t.box_rect.map(|b| {
                let ymin = b[0].min(b[2]).clamp(0.0, 1.0);
                let xmin = b[1].min(b[3]).clamp(0.0, 1.0);
                let ymax = b[0].max(b[2]).clamp(0.0, 1.0);
                let xmax = b[1].max(b[3]).clamp(0.0, 1.0);
                [ymin, xmin, ymax, xmax]
            });
            t
        })
        .collect()
}

fn calibrate_targets_to_client_bounds(
    raw_targets: &[ScreenPointerTarget],
    monitor_bounds: CapturedMonitorBounds,
    client_bounds: Option<CapturedMonitorBounds>,
) -> Vec<ScreenPointerTarget> {
    let Some(client) = client_bounds else {
        return raw_targets.to_vec();
    };
    if client.width <= 0 || client.height <= 0 {
        return raw_targets.to_vec();
    }

    let map_x = |nx: f64| -> f64 {
        let screen_px = (monitor_bounds.left as f64) + nx * (monitor_bounds.width as f64);
        ((screen_px - (client.left as f64)) / (client.width as f64)).clamp(0.001, 0.999)
    };
    let map_y = |ny: f64| -> f64 {
        let screen_py = (monitor_bounds.top as f64) + ny * (monitor_bounds.height as f64);
        ((screen_py - (client.top as f64)) / (client.height as f64)).clamp(0.001, 0.999)
    };

    raw_targets
        .iter()
        .map(|t| ScreenPointerTarget {
            x: map_x(t.x),
            y: map_y(t.y),
            box_rect: t.box_rect.map(|b| [map_y(b[0]), map_x(b[1]), map_y(b[2]), map_x(b[3])]),
        })
        .collect()
}

#[cfg(target_os = "windows")]
fn configure_windows_click_through_overlay(
    window: &tauri::WebviewWindow,
    bounds: CapturedMonitorBounds,
) -> Option<CapturedMonitorBounds> {
    use windows::Win32::Foundation::{HWND, POINT, RECT};
    use windows::Win32::Graphics::Gdi::ClientToScreen;
    use windows::Win32::UI::WindowsAndMessaging::{
        GetClientRect, GetWindow, GetWindowLongPtrW, SetWindowDisplayAffinity, SetWindowLongPtrW,
        SetWindowPos, ShowWindow, GWL_EXSTYLE, GWL_STYLE, GW_CHILD, HWND_TOPMOST,
        SWP_FRAMECHANGED, SWP_NOACTIVATE, SWP_NOMOVE, SWP_NOSIZE, SWP_NOZORDER, SWP_SHOWWINDOW,
        SW_SHOWNOACTIVATE, WDA_EXCLUDEFROMCAPTURE, WS_BORDER, WS_CAPTION, WS_DLGFRAME,
        WS_EX_LAYERED, WS_EX_NOACTIVATE, WS_EX_TOOLWINDOW, WS_EX_TOPMOST, WS_EX_TRANSPARENT,
        WS_POPUP, WS_THICKFRAME,
    };

    let target_w = bounds.width.max(320);
    // height - 1 evita que o DWM do Windows promova a janela WS_POPUP para modo fullscreen exclusivo
    let target_h = (bounds.height - 1).max(240);

    let _ = window.set_ignore_cursor_events(true);

    let Ok(raw_hwnd) = window.hwnd() else {
        return None;
    };
    let hwnd = HWND(raw_hwnd.0);

    unsafe {
        // 1. Aplica WS_POPUP sem alterar tamanho ainda (SWP_NOMOVE | SWP_NOSIZE) para que o set_size do Tauri dispare WM_SIZE real no WebView2
        let style = GetWindowLongPtrW(hwnd, GWL_STYLE);
        let strip_frame = (WS_CAPTION.0 | WS_THICKFRAME.0 | WS_BORDER.0 | WS_DLGFRAME.0) as isize;
        let popup_style = (style & !strip_frame) | (WS_POPUP.0 as isize);
        SetWindowLongPtrW(hwnd, GWL_STYLE, popup_style);

        let ex_style = GetWindowLongPtrW(hwnd, GWL_EXSTYLE);
        let desired_ex = (WS_EX_LAYERED.0
            | WS_EX_TRANSPARENT.0
            | WS_EX_TOPMOST.0
            | WS_EX_TOOLWINDOW.0
            | WS_EX_NOACTIVATE.0) as isize;
        SetWindowLongPtrW(hwnd, GWL_EXSTYLE, ex_style | desired_ex);

        let _ = SetWindowDisplayAffinity(hwnd, WDA_EXCLUDEFROMCAPTURE);
        let _ = SetWindowPos(
            hwnd,
            Some(HWND_TOPMOST),
            0,
            0,
            0,
            0,
            SWP_FRAMECHANGED | SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE | SWP_SHOWWINDOW,
        );
    }

    // 2. Redimensiona via API do Tauri apos WS_POPUP para garantir disparo de WM_SIZE no ICoreWebView2Controller
    let _ = window.set_position(PhysicalPosition::new(bounds.left, bounds.top));
    let _ = window.set_size(PhysicalSize::new(target_w as u32, target_h as u32));

    unsafe {
        let _ = ShowWindow(hwnd, SW_SHOWNOACTIVATE);
        let _ = SetWindowPos(
            hwnd,
            Some(HWND_TOPMOST),
            bounds.left,
            bounds.top,
            target_w,
            target_h,
            SWP_NOACTIVATE | SWP_SHOWWINDOW,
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
                    SWP_NOZORDER | SWP_NOACTIVATE,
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
fn configure_windows_click_through_overlay(
    window: &tauri::WebviewWindow,
    bounds: CapturedMonitorBounds,
) -> Option<CapturedMonitorBounds> {
    let _ = window.set_ignore_cursor_events(true);
    let _ = window.set_position(PhysicalPosition::new(bounds.left, bounds.top));
    let _ = window.set_size(PhysicalSize::new(
        bounds.width.max(320) as u32,
        (bounds.height - 1).max(240) as u32,
    ));
    None
}

#[tauri::command]
pub fn get_screen_pointer_payload(
    app: tauri::AppHandle,
    state: tauri::State<'_, ScreenPointerState>,
) -> ScreenPointerPayload {
    let (raw_targets, saved_bounds) = {
        let guard = state.0.lock().unwrap_or_else(|e| e.into_inner());
        (guard.raw_targets(), guard.last_captured_monitor())
    };

    if !raw_targets.is_empty() {
        if let Some(win) = app.get_webview_window(SCREEN_POINTER_WINDOW_LABEL) {
            let (monitor_bounds, _) = resolve_target_monitor_bounds(&app, saved_bounds);
            let client_bounds = configure_windows_click_through_overlay(&win, monitor_bounds);
            let calibrated =
                calibrate_targets_to_client_bounds(&raw_targets, monitor_bounds, client_bounds);
            let mut guard = state.0.lock().unwrap_or_else(|e| e.into_inner());
            return guard.recalibrate_current_targets(calibrated);
        }
    }

    state
        .0
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .current_payload()
}

#[tauri::command]
pub async fn hide_screen_pointer(
    app: tauri::AppHandle,
    state: tauri::State<'_, ScreenPointerState>,
) -> Result<(), String> {
    {
        let mut guard = state.0.lock().unwrap_or_else(|e| e.into_inner());
        guard.clear_targets();
    }
    if let Some(win) = app.get_webview_window(SCREEN_POINTER_WINDOW_LABEL) {
        let _ = win.close();
    }
    Ok(())
}

#[tauri::command]
pub async fn show_screen_pointer(
    app: tauri::AppHandle,
    state: tauri::State<'_, ScreenPointerState>,
    targets: Vec<ScreenPointerTarget>,
    duration_ms: Option<u64>,
) -> Result<(), String> {
    if targets.is_empty() {
        return Ok(());
    }

    let raw_targets = sanitize_raw_targets(targets);
    let saved_bounds = {
        let guard = state.0.lock().unwrap_or_else(|e| e.into_inner());
        guard.last_captured_monitor()
    };

    let (bounds, scale_factor) = resolve_target_monitor_bounds(&app, saved_bounds);
    let logical_x = bounds.left as f64 / scale_factor;
    let logical_y = bounds.top as f64 / scale_factor;
    let logical_w = (bounds.width as f64 / scale_factor).max(320.0);
    let logical_h = ((bounds.height - 1) as f64 / scale_factor).max(240.0);

    let duration = duration_ms.unwrap_or(8000);

    let payload = if let Some(existing) = app.get_webview_window(SCREEN_POINTER_WINDOW_LABEL) {
        let _ = existing.set_always_on_top(true);
        let _ = existing.show();
        let client_bounds = configure_windows_click_through_overlay(&existing, bounds);
        let calibrated = calibrate_targets_to_client_bounds(&raw_targets, bounds, client_bounds);
        let next_payload = {
            let mut guard = state.0.lock().unwrap_or_else(|e| e.into_inner());
            guard.set_active_targets(raw_targets, calibrated, duration)
        };
        let _ = app.emit("screen-pointer-update", &next_payload);
        next_payload
    } else {
        let overlay = tauri::WebviewWindowBuilder::new(
            &app,
            SCREEN_POINTER_WINDOW_LABEL,
            tauri::WebviewUrl::App("overlays/screen-pointer-overlay.html".into()),
        )
        .title("TODOCompanion Screen Pointer")
        .position(logical_x, logical_y)
        .inner_size(logical_w, logical_h)
        .decorations(false)
        .transparent(true)
        .shadow(false)
        .always_on_top(true)
        .skip_taskbar(true)
        .resizable(false)
        .focused(false)
        .visible(true)
        .build()
        .map_err(|err| format!("Falha ao abrir indicador visual na tela: {err}"))?;

        let client_bounds = configure_windows_click_through_overlay(&overlay, bounds);
        let calibrated = calibrate_targets_to_client_bounds(&raw_targets, bounds, client_bounds);
        let next_payload = {
            let mut guard = state.0.lock().unwrap_or_else(|e| e.into_inner());
            guard.set_active_targets(raw_targets.clone(), calibrated, duration)
        };

        let app_reassert = app.clone();
        std::thread::spawn(move || {
            std::thread::sleep(Duration::from_millis(140));
            if let Some(win) = app_reassert.get_webview_window(SCREEN_POINTER_WINDOW_LABEL) {
                let cb = configure_windows_click_through_overlay(&win, bounds);
                let recalibrated = calibrate_targets_to_client_bounds(&raw_targets, bounds, cb);
                let updated = {
                    let st = app_reassert.state::<ScreenPointerState>();
                    let mut guard = st.0.lock().unwrap_or_else(|e| e.into_inner());
                    guard.recalibrate_current_targets(recalibrated)
                };
                let _ = app_reassert.emit("screen-pointer-update", &updated);
            }
        });

        next_payload
    };

    let expected_generation = payload.generation;
    let wait_ms = payload.duration_ms + 380;
    let app_for_cleanup = app.clone();
    std::thread::spawn(move || {
        std::thread::sleep(Duration::from_millis(wait_ms));
        let should_close = {
            let state = app_for_cleanup.state::<ScreenPointerState>();
            let guard = state.0.lock().unwrap_or_else(|e| e.into_inner());
            guard.current_payload().generation == expected_generation
        };
        if should_close {
            if let Some(win) = app_for_cleanup.get_webview_window(SCREEN_POINTER_WINDOW_LABEL) {
                let _ = win.close();
            }
        }
    });

    Ok(())
}
