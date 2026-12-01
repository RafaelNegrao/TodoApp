export const GRID = 24;
export const HEIGHT_GRID = GRID * 2;

export const invoke =
  typeof window !== "undefined"
    ? window.__TAURI__?.core?.invoke || window.__TAURI__?.invoke || null
    : null;

export function getTauriEvent() {
  return typeof window !== "undefined" ? window.__TAURI__?.event ?? null : null;
}

export function clamp(value, min, max) {
  return Math.min(Math.max(value, min), max);
}

export function snapToGrid(value, step = GRID) {
  return Math.round(value / step) * step;
}

export function makeId(prefix = "id") {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

export function escapeHtml(value = "") {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

export function escapeAttr(value = "") {
  return escapeHtml(value).replace(/"/g, "&quot;");
}

export function normalizeText(value = "") {
  return String(value ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
}

export function tokenizeNormalized(text = "", { stripCardTokens = false } = {}) {
  let str = normalizeText(text);
  if (stripCardTokens) {
    str = str.replace(
      /\[\[table:[^\]]+\]\]|!\[(video|audio|image)\]\([^)]+\)|@\[[^\]]+\]\(attachment:[^)]+\)/g,
      " "
    );
  }
  return str
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter(w => w.length >= 3);
}

export function formatFileSize(bytes, { compactLarge = false } = {}) {
  if (!Number.isFinite(bytes) || (compactLarge && bytes <= 0)) return "";
  const units = ["B", "KB", "MB", "GB"];
  let i = 0;
  let v = bytes;
  while (v >= 1024 && i < units.length - 1) {
    v /= 1024;
    i++;
  }
  if (i === 0) return `${v} B`;
  const decimals = compactLarge && v >= 10 ? 0 : 1;
  return `${v.toFixed(decimals)} ${units[i]}`;
}

export function formatCreatedAt(isoString) {
  const d = new Date(isoString);
  if (Number.isNaN(d.getTime())) return "";
  const pad = n => String(n).padStart(2, "0");
  return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function formatTokenCountCompact(count) {
  const n = Math.max(0, Math.round(Number(count) || 0));
  return n >= 1000 ? `${(n / 1000).toFixed(1)}k` : String(n);
}

export function bytesToBase64(bytes) {
  const arr = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes || []);
  if (typeof Buffer !== "undefined" && typeof window === "undefined") {
    return Buffer.from(arr).toString("base64");
  }
  let binary = "";
  const CHUNK_SIZE = 0x8000;
  for (let i = 0; i < arr.length; i += CHUNK_SIZE) {
    binary += String.fromCharCode.apply(null, arr.subarray(i, i + CHUNK_SIZE));
  }
  return btoa(binary);
}

const MIME_BY_EXT = Object.freeze({
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  gif: "image/gif",
  webp: "image/webp",
  svg: "image/svg+xml",
  bmp: "image/bmp",
  pdf: "application/pdf",
  mp3: "audio/mpeg",
  wav: "audio/wav",
  m4a: "audio/mp4",
  ogg: "audio/ogg",
  aac: "audio/aac",
  flac: "audio/flac",
  mp4: "video/mp4",
  m4v: "video/mp4",
  webm: "video/webm",
  mov: "video/quicktime",
  mkv: "video/x-matroska",
  avi: "video/x-msvideo",
  ogv: "video/ogg",
  json: "application/json",
  xml: "application/xml",
  csv: "text/csv",
  md: "text/markdown",
  html: "text/html",
  css: "text/css",
  js: "text/javascript",
  ts: "text/typescript"
});

const TEXTUAL_EXT_RE =
  /\.(txt|md|json|csv|tsv|log|js|ts|jsx|tsx|py|rs|cs|java|c|cpp|h|html|css|scss|sql|xml|yml|yaml|toml|ini|env|sh|bat|ps1)$/i;

export function isTextualAttachment(mimeType, fileName) {
  const mime = String(mimeType || "").toLowerCase();
  if (
    mime.startsWith("text/") ||
    /(json|xml|javascript|typescript|yaml|csv|sql)/.test(mime)
  ) {
    return true;
  }
  return TEXTUAL_EXT_RE.test(String(fileName || ""));
}

export function inferMimeFromFileName(fileName, { fallbackByText = false } = {}) {
  const ext = String(fileName || "").split(".").pop()?.toLowerCase() || "";
  if (MIME_BY_EXT[ext]) return MIME_BY_EXT[ext];
  if (!fallbackByText) return "";
  return isTextualAttachment("", fileName) ? "text/plain" : "application/octet-stream";
}
