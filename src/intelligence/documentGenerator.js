import { decodeTableData } from "../cardTable.js";
import { routeLinkPath } from "../linkRouting.js";

const FORMAT_MIME_MAP = Object.freeze({
  pdf: "application/pdf",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  md: "text/markdown",
  csv: "text/csv",
  html: "text/html",
  txt: "text/plain",
  json: "application/json"
});

const CARD_COLOR_RGB = Object.freeze({
  default: [0.18, 0.21, 0.28],
  blue: [0.15, 0.39, 0.72],
  emerald: [0.06, 0.52, 0.38],
  amber: [0.75, 0.48, 0.08],
  orange: [0.80, 0.35, 0.10],
  rose: [0.76, 0.18, 0.30],
  violet: [0.45, 0.25, 0.74],
  slate: [0.30, 0.36, 0.44]
});

function escapeXml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function escapeHtml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export function normalizeDocumentFormat(rawFormat, fileName = "") {
  const candidate = String(rawFormat || "").trim().toLowerCase().replace(/^\./, "");
  const aliasMap = {
    pdf: "pdf",
    xlsx: "xlsx",
    excel: "xlsx",
    xls: "xlsx",
    planilha: "xlsx",
    spreadsheet: "xlsx",
    pptx: "pptx",
    ppt: "pptx",
    powerpoint: "pptx",
    slides: "pptx",
    apresentacao: "pptx",
    "apresentação": "pptx",
    docx: "docx",
    doc: "docx",
    word: "docx",
    md: "md",
    markdown: "md",
    csv: "csv",
    html: "html",
    htm: "html",
    txt: "txt",
    text: "txt",
    json: "json"
  };
  if (aliasMap[candidate]) return aliasMap[candidate];
  const extMatch = String(fileName || "").toLowerCase().match(/\.([a-z0-9]+)$/);
  if (extMatch && aliasMap[extMatch[1]]) return aliasMap[extMatch[1]];
  return "pdf";
}

export function sanitizeDocumentFileName(rawName, format) {
  const ext = `.${format}`;
  const base = String(rawName || "documento")
    .trim()
    .replace(/[<>:"/\\|?*\x00-\x1f]/g, "-")
    .replace(/\s+/g, " ")
    .replace(/\.+$/, "")
    .slice(0, 96);
  const clean = base || "documento";
  if (clean.toLowerCase().endsWith(ext)) return clean;
  const withoutOldExt = clean.replace(/\.(pdf|xlsx|xls|pptx|ppt|docx|doc|md|csv|html|txt|json)$/i, "");
  return `${withoutOldExt || "documento"}${ext}`;
}

export function getDocumentMimeType(format) {
  return FORMAT_MIME_MAP[format] || "application/octet-stream";
}

// =========================================================================
// Minimal Spec-Compliant ZIP Archive Builder (Store method + CRC32)
// Used for .xlsx, .pptx, and .docx OpenXML packages.
// =========================================================================
class ZipArchiveBuilder {
  constructor() {
    this.entries = [];
    this.encoder = new TextEncoder();
  }

  static crcTable = null;

  static getCrcTable() {
    if (ZipArchiveBuilder.crcTable) return ZipArchiveBuilder.crcTable;
    const table = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) {
        c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
      }
      table[n] = c >>> 0;
    }
    ZipArchiveBuilder.crcTable = table;
    return table;
  }

  static crc32(bytes) {
    const table = ZipArchiveBuilder.getCrcTable();
    let crc = 0xffffffff;
    for (let i = 0; i < bytes.length; i++) {
      crc = table[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
    }
    return (crc ^ 0xffffffff) >>> 0;
  }

  addTextFile(path, text) {
    const normalizedPath = String(path).replace(/^\/+/, "");
    const nameBytes = this.encoder.encode(normalizedPath);
    const dataBytes = this.encoder.encode(String(text));
    const crc = ZipArchiveBuilder.crc32(dataBytes);
    this.entries.push({ nameBytes, dataBytes, crc });
  }

  build() {
    const localParts = [];
    const centralParts = [];
    let offset = 0;

    for (const entry of this.entries) {
      const { nameBytes, dataBytes, crc } = entry;
      const size = dataBytes.length;

      const localHeader = new Uint8Array(30 + nameBytes.length);
      const lv = new DataView(localHeader.buffer);
      lv.setUint32(0, 0x04034b50, true);
      lv.setUint16(4, 20, true);
      lv.setUint16(6, 0x0800, true); // UTF-8 filename flag
      lv.setUint16(8, 0, true); // Store (no compression)
      lv.setUint16(10, 0, true);
      lv.setUint16(12, 0, true);
      lv.setUint32(14, crc, true);
      lv.setUint32(18, size, true);
      lv.setUint32(22, size, true);
      lv.setUint16(26, nameBytes.length, true);
      lv.setUint16(28, 0, true);
      localHeader.set(nameBytes, 30);

      localParts.push(localHeader, dataBytes);

      const centralHeader = new Uint8Array(46 + nameBytes.length);
      const cv = new DataView(centralHeader.buffer);
      cv.setUint32(0, 0x02014b50, true);
      cv.setUint16(4, 20, true);
      cv.setUint16(6, 20, true);
      cv.setUint16(8, 0x0800, true);
      cv.setUint16(10, 0, true);
      cv.setUint16(12, 0, true);
      cv.setUint16(14, 0, true);
      cv.setUint32(16, crc, true);
      cv.setUint32(20, size, true);
      cv.setUint32(24, size, true);
      cv.setUint16(28, nameBytes.length, true);
      cv.setUint16(30, 0, true);
      cv.setUint16(32, 0, true);
      cv.setUint16(34, 0, true);
      cv.setUint16(36, 0, true);
      cv.setUint32(38, 0, true);
      cv.setUint32(42, offset, true);
      centralHeader.set(nameBytes, 46);

      centralParts.push(centralHeader);
      offset += localHeader.length + dataBytes.length;
    }

    const centralOffset = offset;
    let centralSize = 0;
    for (const part of centralParts) centralSize += part.length;

    const eocd = new Uint8Array(22);
    const ev = new DataView(eocd.buffer);
    ev.setUint32(0, 0x06054b50, true);
    ev.setUint16(4, 0, true);
    ev.setUint16(6, 0, true);
    ev.setUint16(8, this.entries.length, true);
    ev.setUint16(10, this.entries.length, true);
    ev.setUint32(12, centralSize, true);
    ev.setUint32(16, centralOffset, true);
    ev.setUint16(20, 0, true);

    const totalSize = centralOffset + centralSize + eocd.length;
    const out = new Uint8Array(totalSize);
    let cursor = 0;
    for (const part of localParts) {
      out.set(part, cursor);
      cursor += part.length;
    }
    for (const part of centralParts) {
      out.set(part, cursor);
      cursor += part.length;
    }
    out.set(eocd, cursor);
    return out;
  }
}

// =========================================================================
// Native PDF 1.4 Builder (WinAnsi Latin-1 accents, Flowchart, Tables, Multi-page)
// =========================================================================
class PdfDocumentBuilder {
  constructor() {
    this.pageWidth = 595.28; // A4 width in pt
    this.pageHeight = 841.89; // A4 height in pt
    this.marginX = 48;
    this.marginTop = 52;
    this.marginBottom = 52;
    this.contentWidth = this.pageWidth - this.marginX * 2;
    this.pages = [];
    this.currentOps = [];
    this.cursorY = this.pageHeight - this.marginTop;
  }

  static encodeWinAnsi(text) {
    const str = String(text ?? "")
      .replace(/[\u2018\u2019]/g, "'")
      .replace(/[\u201C\u201D]/g, '"')
      .replace(/[\u2013\u2014]/g, "-")
      .replace(/\u2022/g, "-")
      .replace(/\u2192/g, "->")
      .replace(/\u2193/g, "v")
      .replace(/\u2026/g, "...");
    let out = "";
    for (let i = 0; i < str.length; i++) {
      const code = str.charCodeAt(i);
      if (code === 0x5c) out += "\\\\";
      else if (code === 0x28) out += "\\(";
      else if (code === 0x29) out += "\\)";
      else if (code >= 0x20 && code <= 0x7e) out += str[i];
      else if (code >= 0xa0 && code <= 0xff) out += `\\${code.toString(8).padStart(3, "0")}`;
      else if (code === 0x20ac) out += "\\200"; // Euro in WinAnsi
      else out += " ";
    }
    return out;
  }

  static wrapText(text, maxWidthPt, fontSize) {
    const approxCharW = fontSize * 0.53;
    const maxChars = Math.max(12, Math.floor(maxWidthPt / approxCharW));
    const lines = [];
    const paragraphs = String(text ?? "").split(/\r?\n/);

    for (const para of paragraphs) {
      const trimmed = para.trimEnd();
      if (!trimmed) {
        lines.push("");
        continue;
      }
      const words = trimmed.split(/\s+/);
      let current = "";
      for (const word of words) {
        if (!current) {
          current = word;
        } else if (current.length + 1 + word.length <= maxChars) {
          current += ` ${word}`;
        } else {
          lines.push(current);
          current = word;
        }
        while (current.length > maxChars) {
          lines.push(current.slice(0, maxChars));
          current = current.slice(maxChars);
        }
      }
      if (current) lines.push(current);
    }
    return lines;
  }

  newPage(width = 595.28, height = 841.89) {
    if (this.currentOps.length > 0) {
      this.pages.push({
        width: this.pageWidth,
        height: this.pageHeight,
        marginX: this.marginX,
        ops: this.currentOps.join("\n")
      });
    }
    this.pageWidth = width;
    this.pageHeight = height;
    this.marginX = width > height ? 36 : 48;
    this.marginTop = width > height ? 36 : 52;
    this.marginBottom = width > height ? 38 : 52;
    this.contentWidth = this.pageWidth - this.marginX * 2;
    this.currentOps = [];
    this.cursorY = this.pageHeight - this.marginTop;
  }

  ensureSpace(neededHeight) {
    if (this.cursorY - neededHeight < this.marginBottom) {
      this.newPage(595.28, 841.89);
    }
  }

  drawRect(x, y, w, h, { fillRgb = null, strokeRgb = null, lineWidth = 1 } = {}) {
    this.currentOps.push("q");
    if (fillRgb) this.currentOps.push(`${fillRgb[0].toFixed(3)} ${fillRgb[1].toFixed(3)} ${fillRgb[2].toFixed(3)} rg`);
    if (strokeRgb) {
      this.currentOps.push(`${strokeRgb[0].toFixed(3)} ${strokeRgb[1].toFixed(3)} ${strokeRgb[2].toFixed(3)} RG`);
      this.currentOps.push(`${lineWidth} w`);
    }
    this.currentOps.push(`${x.toFixed(2)} ${y.toFixed(2)} ${w.toFixed(2)} ${h.toFixed(2)} re`);
    if (fillRgb && strokeRgb) this.currentOps.push("B");
    else if (fillRgb) this.currentOps.push("f");
    else if (strokeRgb) this.currentOps.push("S");
    this.currentOps.push("Q");
  }

  drawLine(x1, y1, x2, y2, strokeRgb = [0.75, 0.78, 0.84], lineWidth = 1) {
    this.currentOps.push(
      `q ${strokeRgb[0].toFixed(3)} ${strokeRgb[1].toFixed(3)} ${strokeRgb[2].toFixed(3)} RG ${lineWidth} w ` +
      `${x1.toFixed(2)} ${y1.toFixed(2)} m ${x2.toFixed(2)} ${y2.toFixed(2)} l S Q`
    );
  }

  drawText(x, y, text, { font = "F1", size = 10.5, rgb = [0.12, 0.14, 0.18] } = {}) {
    const encoded = PdfDocumentBuilder.encodeWinAnsi(text);
    this.currentOps.push(
      `BT /${font} ${size} Tf ${rgb[0].toFixed(3)} ${rgb[1].toFixed(3)} ${rgb[2].toFixed(3)} rg ` +
      `1 0 0 1 ${x.toFixed(2)} ${y.toFixed(2)} Tm (${encoded}) Tj ET`
    );
  }

  addHeaderBanner(title, subtitle = "", metadata = "") {
    const titleLines = PdfDocumentBuilder.wrapText(title || "Documento", this.contentWidth - 28, 18);
    const subLines = subtitle ? PdfDocumentBuilder.wrapText(subtitle, this.contentWidth - 28, 10.5) : [];
    const bannerH = 26 + titleLines.length * 22 + subLines.length * 14 + (metadata ? 16 : 0);
    this.ensureSpace(bannerH + 14);
    const topY = this.cursorY;
    const bottomY = topY - bannerH;

    this.drawRect(this.marginX, bottomY, this.contentWidth, bannerH, {
      fillRgb: [0.10, 0.13, 0.20]
    });
    this.drawRect(this.marginX, bottomY, 5, bannerH, {
      fillRgb: [0.22, 0.56, 0.96]
    });

    let ty = topY - 24;
    for (const line of titleLines) {
      this.drawText(this.marginX + 18, ty, line, { font: "F2", size: 17, rgb: [0.97, 0.98, 1.0] });
      ty -= 21;
    }
    for (const line of subLines) {
      this.drawText(this.marginX + 18, ty, line, { font: "F1", size: 10.5, rgb: [0.78, 0.84, 0.94] });
      ty -= 14;
    }
    if (metadata) {
      this.drawText(this.marginX + 18, bottomY + 10, metadata, { font: "F1", size: 8.5, rgb: [0.60, 0.68, 0.80] });
    }
    this.cursorY = bottomY - 18;
  }

  addHeading(text) {
    const lines = PdfDocumentBuilder.wrapText(text, this.contentWidth, 13);
    const needed = lines.length * 17 + 16;
    this.ensureSpace(needed);
    for (const line of lines) {
      this.drawText(this.marginX, this.cursorY, line, { font: "F2", size: 13, rgb: [0.10, 0.20, 0.36] });
      this.cursorY -= 17;
    }
    this.drawLine(this.marginX, this.cursorY + 6, this.marginX + this.contentWidth, this.cursorY + 6, [0.84, 0.87, 0.92], 0.8);
    this.cursorY -= 8;
  }

  addParagraph(text) {
    const lines = PdfDocumentBuilder.wrapText(text, this.contentWidth, 10);
    for (const line of lines) {
      this.ensureSpace(15);
      if (line) {
        this.drawText(this.marginX, this.cursorY, line, { font: "F1", size: 10, rgb: [0.16, 0.19, 0.24] });
      }
      this.cursorY -= 14;
    }
    this.cursorY -= 4;
  }

  addBullets(items = []) {
    for (const raw of items) {
      const text = String(raw || "").trim();
      if (!text) continue;
      const isChecked = /^\[x\]\s*/i.test(text);
      const isUnchecked = /^\[\s*\]\s*/.test(text);
      const clean = text.replace(/^\[[ xX]\]\s*/, "");
      const prefix = isChecked ? "[x]" : isUnchecked ? "[ ]" : "-";
      const lines = PdfDocumentBuilder.wrapText(clean, this.contentWidth - 24, 10);
      for (let i = 0; i < lines.length; i++) {
        this.ensureSpace(15);
        if (i === 0) {
          this.drawText(this.marginX + 6, this.cursorY, prefix, {
            font: "F2",
            size: 10,
            rgb: isChecked ? [0.06, 0.52, 0.36] : [0.22, 0.48, 0.86]
          });
        }
        this.drawText(this.marginX + 24, this.cursorY, lines[i], { font: "F1", size: 10, rgb: [0.16, 0.19, 0.24] });
        this.cursorY -= 14;
      }
    }
    this.cursorY -= 6;
  }

  drawPolyline(points = [], strokeRgb = [0.58, 0.66, 0.78], lineWidth = 1.15) {
    if (points.length < 2) return;
    const cmds = points
      .map((pt, idx) => `${pt.x.toFixed(2)} ${pt.y.toFixed(2)} ${idx === 0 ? "m" : "l"}`)
      .join(" ");
    this.currentOps.push(
      `q ${strokeRgb[0].toFixed(3)} ${strokeRgb[1].toFixed(3)} ${strokeRgb[2].toFixed(3)} RG ` +
      `${lineWidth.toFixed(2)} w 1 J 1 j ${cmds} S Q`
    );
  }

  drawPolygonFill(points = [], fillRgb = [0.58, 0.66, 0.78]) {
    if (points.length < 3) return;
    const cmds = points
      .map((pt, idx) => `${pt.x.toFixed(2)} ${pt.y.toFixed(2)} ${idx === 0 ? "m" : "l"}`)
      .join(" ");
    this.currentOps.push(
      `q ${fillRgb[0].toFixed(3)} ${fillRgb[1].toFixed(3)} ${fillRgb[2].toFixed(3)} rg ${cmds} h f Q`
    );
  }

  add2dCanvasDiagram(diagram, docTitle = "", docMetadata = "") {
    const nodes = Array.isArray(diagram?.nodes) ? diagram.nodes : [];
    const links = Array.isArray(diagram?.links) ? diagram.links : [];
    if (!nodes.length) return;

    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const n of nodes) {
      minX = Math.min(minX, n.x);
      minY = Math.min(minY, n.y);
      maxX = Math.max(maxX, n.x + n.w);
      maxY = Math.max(maxY, n.y + n.h);
    }
    const padWorld = 44;
    minX -= padWorld;
    minY -= padWorld;
    maxX += padWorld;
    maxY += padWorld;
    const worldW = Math.max(200, maxX - minX);
    const worldH = Math.max(200, maxY - minY);

    const isLandscape = worldW >= worldH * 0.85;
    this.newPage(isLandscape ? 841.89 : 595.28, isLandscape ? 595.28 : 841.89);

    // Compact header bar on diagram page
    const headerH = 44;
    const headerBottom = this.cursorY - headerH;
    this.drawRect(this.marginX, headerBottom, this.contentWidth, headerH, { fillRgb: [0.09, 0.12, 0.19] });
    this.drawRect(this.marginX, headerBottom, 4.5, headerH, { fillRgb: [0.22, 0.56, 0.96] });
    this.drawText(this.marginX + 14, this.cursorY - 18, docTitle || "Mapa do Fluxo 2D", {
      font: "F2",
      size: 13.5,
      rgb: [0.97, 0.98, 1.0]
    });
    if (docMetadata) {
      this.drawText(this.marginX + 14, headerBottom + 9, docMetadata, {
        font: "F1",
        size: 8,
        rgb: [0.64, 0.72, 0.84]
      });
    }

    const canvasTop = headerBottom - 10;
    const canvasBottom = this.marginBottom + 4;
    const canvasH = Math.max(180, canvasTop - canvasBottom);
    const canvasW = this.contentWidth;
    const canvasLeft = this.marginX;

    // Dark canvas board surface (matching TODOCompanion 2D canvas)
    this.drawRect(canvasLeft, canvasBottom, canvasW, canvasH, {
      fillRgb: [0.085, 0.095, 0.12],
      strokeRgb: [0.20, 0.23, 0.30],
      lineWidth: 0.9
    });

    const innerPad = 14;
    const availW = canvasW - innerPad * 2;
    const availH = canvasH - innerPad * 2;
    const scale = Math.min(availW / worldW, availH / worldH);
    const offsetX = canvasLeft + innerPad + (availW - worldW * scale) / 2;
    const offsetTopY = canvasTop - innerPad - (availH - worldH * scale) / 2;

    const toPdfPoint = (wx, wy) => ({
      x: offsetX + (wx - minX) * scale,
      y: offsetTopY - (wy - minY) * scale
    });

    // Subtle dot grid on dark canvas
    const gridStepPt = Math.max(16, Math.round(48 * scale));
    for (let gx = canvasLeft + 12; gx < canvasLeft + canvasW - 8; gx += gridStepPt) {
      for (let gy = canvasBottom + 12; gy < canvasTop - 8; gy += gridStepPt) {
        this.drawRect(gx, gy, 0.9, 0.9, { fillRgb: [0.18, 0.20, 0.26] });
      }
    }

    const byId = new Map(nodes.map(n => [n.id, n]));
    const obstacles = nodes.map(n => ({
      x1: n.x - 16,
      y1: n.y - 16,
      x2: n.x + n.w + 16,
      y2: n.y + n.h + 16
    }));

    const getPortWorld = (node, port) => {
      switch (port) {
        case "in": return { x: node.x, y: node.y + node.h / 2 };
        case "out": return { x: node.x + node.w, y: node.y + node.h / 2 };
        case "top": return { x: node.x + node.w / 2, y: node.y };
        case "bottom": return { x: node.x + node.w / 2, y: node.y + node.h };
        default: return { x: node.x + node.w, y: node.y + node.h / 2 };
      }
    };

    const parseSvgPolyline = d => {
      const pts = [];
      const re = /[ML]\s*(-?\d+(?:\.\d+)?)\s+(-?\d+(?:\.\d+)?)/g;
      let m;
      while ((m = re.exec(d)) !== null) {
        pts.push({ x: parseFloat(m[1]), y: parseFloat(m[2]) });
      }
      return pts;
    };

    // 1. Draw A* orthogonal routed links + arrowheads
    for (const link of links) {
      const from = byId.get(link.from);
      const to = byId.get(link.to);
      if (!from || !to) continue;
      const fromPort = link.fromPort || "out";
      const toPort = link.toPort || "in";
      const startW = getPortWorld(from, fromPort);
      const endW = getPortWorld(to, toPort);
      const pathStr = routeLinkPath({
        start: startW,
        end: endW,
        startPort: fromPort,
        endPort: toPort,
        obstacles,
        margin: 16,
        curved: false
      });
      const worldPts = parseSvgPolyline(pathStr);
      const pdfPts = (worldPts.length >= 2 ? worldPts : [startW, endW]).map(p => toPdfPoint(p.x, p.y));

      const isDoneLink = to.rawStatus === "complete" || to.color === "emerald";
      const lineColor = isDoneLink ? [0.16, 0.74, 0.50] : [0.52, 0.60, 0.74];
      this.drawPolyline(pdfPts, lineColor, Math.max(0.85, Math.min(1.5, 2.2 * scale)));

      // Arrowhead at target port
      const tip = toPdfPoint(endW.x, endW.y);
      const arrowLen = Math.max(3.8, Math.min(6.5, 11 * scale));
      const arrowHalf = arrowLen * 0.52;
      let dx = 1;
      let dy = 0;
      if (toPort === "in") { dx = 1; dy = 0; }
      else if (toPort === "out") { dx = -1; dy = 0; }
      else if (toPort === "top") { dx = 0; dy = -1; } // PDF Y is inverted vs world Y
      else if (toPort === "bottom") { dx = 0; dy = 1; }
      const base = { x: tip.x - dx * arrowLen, y: tip.y - dy * arrowLen };
      const px = -dy;
      const py = dx;
      this.drawPolygonFill(
        [
          tip,
          { x: base.x + px * arrowHalf, y: base.y + py * arrowHalf },
          { x: base.x - px * arrowHalf, y: base.y - py * arrowHalf }
        ],
        lineColor
      );
    }

    // 2. Draw all cards at their exact 2D positions
    for (const node of nodes) {
      const topLeft = toPdfPoint(node.x, node.y);
      const boxW = Math.max(24, node.w * scale);
      const boxH = Math.max(14, node.h * scale);
      const boxX = topLeft.x;
      const boxBottomY = topLeft.y - boxH;

      const isComplete = node.rawStatus === "complete" || node.color === "emerald";
      const hasCustomColor = node.color && node.color !== "default" && CARD_COLOR_RGB[node.color];
      const accent = isComplete
        ? CARD_COLOR_RGB.emerald
        : hasCustomColor
          ? CARD_COLOR_RGB[node.color]
          : [0.32, 0.42, 0.58];

      const fillRgb = isComplete
        ? [0.06, 0.49, 0.35]
        : node.isRoot
          ? [0.14, 0.17, 0.25]
          : hasCustomColor
            ? [
                0.12 + accent[0] * 0.22,
                0.13 + accent[1] * 0.22,
                0.17 + accent[2] * 0.22
              ]
            : [0.145, 0.16, 0.205];

      const strokeRgb = isComplete
        ? [0.18, 0.76, 0.53]
        : node.isRoot
          ? [0.38, 0.52, 0.78]
          : hasCustomColor
            ? accent
            : [0.27, 0.31, 0.40];

      this.drawRect(boxX, boxBottomY, boxW, boxH, {
        fillRgb,
        strokeRgb,
        lineWidth: node.isRoot ? 1.2 : 0.85
      });

      // Top status/accent bar inside card
      const stripH = Math.max(1.6, Math.min(3.2, boxH * 0.06));
      this.drawRect(boxX, topLeft.y - stripH, boxW, stripH, { fillRgb: strokeRgb });

      // Scaled typography inside card box
      const padX = Math.max(3.5, Math.min(8, boxW * 0.07));
      const titleSize = Math.max(5.4, Math.min(9.5, boxW * 0.078));
      const bodySize = Math.max(4.8, Math.min(7.8, titleSize * 0.84));
      const titleLead = titleSize * 1.22;
      const bodyLead = bodySize * 1.2;

      const titleLines = PdfDocumentBuilder.wrapText(node.title || "Card", boxW - padX * 2, titleSize);
      const bodyLines = node.description
        ? PdfDocumentBuilder.wrapText(node.description, boxW - padX * 2, bodySize)
        : [];

      let ty = topLeft.y - stripH - titleSize - 2.5;
      if (node.isRoot && !bodyLines.length) {
        const totalTitleH = titleLines.length * titleLead;
        ty = boxBottomY + (boxH + totalTitleH) / 2 - titleSize;
      }

      for (const line of titleLines) {
        if (ty < boxBottomY + 3) break;
        this.drawText(boxX + padX, ty, line, {
          font: "F2",
          size: Number(titleSize.toFixed(2)),
          rgb: [0.97, 0.98, 1.0]
        });
        ty -= titleLead;
      }

      ty -= 1.5;
      for (const line of bodyLines) {
        if (ty < boxBottomY + 3) break;
        if (line) {
          this.drawText(boxX + padX, ty, line, {
            font: "F1",
            size: Number(bodySize.toFixed(2)),
            rgb: isComplete ? [0.88, 0.98, 0.93] : [0.76, 0.81, 0.89]
          });
        }
        ty -= bodyLead;
      }
    }

    this.cursorY = canvasBottom - 4;
  }

  addGraphStepsBreakdown(steps = []) {
    if (!steps.length) return;
    const boxW = this.contentWidth;
    const boxX = this.marginX;

    steps.forEach((step, idx) => {
      const title = String(step.title || step.label || `Etapa ${idx + 1}`).trim();
      const desc = String(step.description || step.body || "").trim();
      const badge = String(step.status || "").trim();
      const prevLabels = Array.isArray(step.prev) ? step.prev.filter(Boolean) : [];
      const nextLabels = Array.isArray(step.next) ? step.next.filter(Boolean) : [];
      const isBranch = nextLabels.length > 1;
      const accent = isBranch
        ? CARD_COLOR_RGB.amber
        : step.rawStatus === "complete" || step.color === "emerald"
          ? CARD_COLOR_RGB.emerald
          : CARD_COLOR_RGB[step.color] || CARD_COLOR_RGB.blue;

      const titleLines = PdfDocumentBuilder.wrapText(title, boxW - 108, 10.5);
      const descLines = desc ? PdfDocumentBuilder.wrapText(desc, boxW - 24, 9.2) : [];

      const connParts = [];
      if (prevLabels.length > 0) {
        connParts.push(`Entrada: ${prevLabels.join(" | ")}`);
      }
      if (nextLabels.length > 1) {
        connParts.push(`Ramifica para: ${nextLabels.join("  ||  ")}`);
      } else if (nextLabels.length === 1) {
        connParts.push(`Segue para: ${nextLabels[0]}`);
      } else {
        connParts.push("Fim deste ramo");
      }
      const connLines = PdfDocumentBuilder.wrapText(connParts.join("   ·   "), boxW - 24, 8.3);

      const boxH = 16 + titleLines.length * 14 + descLines.length * 12.5 + connLines.length * 11.5;
      this.ensureSpace(boxH + 8);
      const topY = this.cursorY;
      const bottomY = topY - boxH;

      this.drawRect(boxX, bottomY, boxW, boxH, {
        fillRgb: [0.97, 0.98, 0.995],
        strokeRgb: [0.83, 0.86, 0.92],
        lineWidth: 0.75
      });
      this.drawRect(boxX, bottomY, 4, boxH, { fillRgb: accent });

      let ty = topY - 13;
      for (const line of titleLines) {
        this.drawText(boxX + 12, ty, line, { font: "F2", size: 10.5, rgb: [0.10, 0.14, 0.22] });
        ty -= 14;
      }
      if (badge) {
        this.drawText(boxX + boxW - 88, topY - 13, badge.toUpperCase().slice(0, 14), {
          font: "F2",
          size: 7.5,
          rgb: accent
        });
      }
      for (const line of descLines) {
        if (line) {
          this.drawText(boxX + 12, ty, line, { font: "F1", size: 9.2, rgb: [0.24, 0.28, 0.35] });
        }
        ty -= 12.5;
      }
      for (const line of connLines) {
        this.drawText(boxX + 12, ty, line, { font: "F3", size: 8.3, rgb: accent });
        ty -= 11.5;
      }

      this.cursorY = bottomY - 7;
    });
    this.cursorY -= 6;
  }

  addTable(headers = [], rows = []) {
    const allRows = headers.length ? [headers, ...rows] : rows;
    if (!allRows.length) return;
    const colCount = Math.max(1, ...allRows.map(r => (Array.isArray(r) ? r.length : 1)));
    const colW = this.contentWidth / colCount;
    const rowH = 22;

    allRows.forEach((row, rIdx) => {
      this.ensureSpace(rowH + 4);
      const isHeader = rIdx === 0 && headers.length > 0;
      const bottomY = this.cursorY - rowH;
      const fillRgb = isHeader
        ? [0.13, 0.18, 0.28]
        : rIdx % 2 === 0
          ? [0.97, 0.98, 0.995]
          : [1, 1, 1];

      this.drawRect(this.marginX, bottomY, this.contentWidth, rowH, {
        fillRgb,
        strokeRgb: [0.82, 0.85, 0.90],
        lineWidth: 0.6
      });

      const cells = Array.isArray(row) ? row : [row];
      for (let c = 0; c < colCount; c++) {
        const cellX = this.marginX + c * colW;
        if (c > 0) {
          this.drawLine(cellX, bottomY, cellX, bottomY + rowH, [0.82, 0.85, 0.90], 0.5);
        }
        const raw = String(cells[c] ?? "").replace(/\s+/g, " ").trim();
        const maxChars = Math.max(6, Math.floor((colW - 10) / 5.2));
        const clipped = raw.length > maxChars ? `${raw.slice(0, maxChars - 1)}...` : raw;
        this.drawText(cellX + 5, bottomY + 7, clipped, {
          font: isHeader ? "F2" : "F1",
          size: isHeader ? 9 : 8.5,
          rgb: isHeader ? [0.98, 0.99, 1] : [0.16, 0.19, 0.24]
        });
      }
      this.cursorY = bottomY;
    });
    this.cursorY -= 12;
  }

  build(doc) {
    const hasDiagram = Array.isArray(doc.diagram?.nodes) && doc.diagram.nodes.length >= 2;
    if (hasDiagram) {
      this.add2dCanvasDiagram(doc.diagram, doc.title, doc.metadata);
      const hasMoreContent =
        (Array.isArray(doc.flow) && doc.flow.length > 0) ||
        (Array.isArray(doc.sections) && doc.sections.length > 0) ||
        Boolean(doc.table && (doc.table.headers?.length || doc.table.rows?.length));
      if (hasMoreContent) {
        this.newPage(595.28, 841.89);
        this.addHeaderBanner(doc.title, doc.subtitle || "Detalhamento de Etapas e Ramificações", doc.metadata);
      }
    } else {
      this.addHeaderBanner(doc.title, doc.subtitle, doc.metadata);
    }

    if (Array.isArray(doc.flow) && doc.flow.length > 0) {
      this.addHeading(doc.flowTitle || "Etapas e Conexões do Processo");
      this.addGraphStepsBreakdown(doc.flow);
    }

    for (const section of doc.sections || []) {
      if (section.heading) this.addHeading(section.heading);
      if (section.body) this.addParagraph(section.body);
      if (Array.isArray(section.paragraphs)) {
        section.paragraphs.forEach(p => this.addParagraph(p));
      }
      if (Array.isArray(section.bullets) && section.bullets.length > 0) {
        this.addBullets(section.bullets);
      }
      if (Array.isArray(section.flow) && section.flow.length > 0) {
        this.addGraphStepsBreakdown(section.flow);
      }
      if (section.table) {
        this.addTable(section.table.headers || [], section.table.rows || []);
      }
    }

    if (doc.table && (doc.table.headers?.length || doc.table.rows?.length)) {
      this.addHeading(doc.table.title || "Tabela");
      this.addTable(doc.table.headers || [], doc.table.rows || []);
    }

    if (this.currentOps.length > 0 || this.pages.length === 0) {
      this.pages.push({
        width: this.pageWidth,
        height: this.pageHeight,
        marginX: this.marginX,
        ops: this.currentOps.join("\n")
      });
    }

    const totalPages = this.pages.length;
    const finalizedPages = this.pages.map((page, idx) => {
      const footerText = PdfDocumentBuilder.encodeWinAnsi(`TODOCompanion - Página ${idx + 1} de ${totalPages}`);
      const footer =
        `BT /F1 8 Tf 0.500 0.540 0.620 rg 1 0 0 1 ${page.marginX} 18 Tm ` +
        `(${footerText}) Tj ET`;
      return {
        ...page,
        stream: `${page.ops}\n${footer}`
      };
    });

    // Build PDF object table
    const objects = [];
    const addObj = body => {
      objects.push(body);
      return objects.length;
    };

    const catalogId = addObj(""); // placeholder 1
    const pagesId = addObj(""); // placeholder 2
    const f1Id = addObj("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>");
    const f2Id = addObj("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>");
    const f3Id = addObj("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Oblique /Encoding /WinAnsiEncoding >>");

    const pageIds = [];
    for (const page of finalizedPages) {
      const contentId = addObj(`<< /Length ${page.stream.length} >>\nstream\n${page.stream}\nendstream`);
      const pageId = addObj(
        `<< /Type /Page /Parent ${pagesId} 0 R /MediaBox [0 0 ${page.width.toFixed(2)} ${page.height.toFixed(2)}] ` +
        `/Resources << /Font << /F1 ${f1Id} 0 R /F2 ${f2Id} 0 R /F3 ${f3Id} 0 R >> >> /Contents ${contentId} 0 R >>`
      );
      pageIds.push(pageId);
    }

    objects[catalogId - 1] = `<< /Type /Catalog /Pages ${pagesId} 0 R >>`;
    objects[pagesId - 1] = `<< /Type /Pages /Kids [${pageIds.map(id => `${id} 0 R`).join(" ")}] /Count ${pageIds.length} >>`;

    let pdf = "%PDF-1.4\n%\xE2\xE3\xCF\xD3\n";
    const offsets = [0];
    for (let i = 0; i < objects.length; i++) {
      offsets.push(pdf.length);
      pdf += `${i + 1} 0 obj\n${objects[i]}\nendobj\n`;
    }
    const xrefOffset = pdf.length;
    pdf += `xref\n0 ${objects.length + 1}\n`;
    pdf += "0000000000 65535 f \n";
    for (let i = 1; i <= objects.length; i++) {
      pdf += `${String(offsets[i]).padStart(10, "0")} 00000 n \n`;
    }
    pdf += `trailer\n<< /Size ${objects.length + 1} /Root ${catalogId} 0 R >>\nstartxref\n${xrefOffset}\n%%EOF`;

    const bytes = new Uint8Array(pdf.length);
    for (let i = 0; i < pdf.length; i++) {
      bytes[i] = pdf.charCodeAt(i) & 0xff;
    }
    return bytes;
  }
}

// =========================================================================
// Native Excel (.xlsx) OpenXML Builder
// =========================================================================
class XlsxDocumentBuilder {
  static colLetter(index) {
    let n = index;
    let out = "";
    while (n >= 0) {
      out = String.fromCharCode((n % 26) + 65) + out;
      n = Math.floor(n / 26) - 1;
    }
    return out;
  }

  static sanitizeSheetName(name, fallback) {
    const clean = String(name || fallback)
      .replace(/[\\/?*[\]:]/g, " ")
      .trim()
      .slice(0, 31);
    return clean || fallback;
  }

  buildSheetXml(sheet) {
    const headers = Array.isArray(sheet.headers) ? sheet.headers : [];
    const rows = Array.isArray(sheet.rows) ? sheet.rows : [];
    const allRows = headers.length ? [headers, ...rows] : rows;
    const colWidths = [];

    const rowXml = allRows.map((row, rIdx) => {
      const cells = Array.isArray(row) ? row : [row];
      const isHeader = rIdx === 0 && headers.length > 0;
      const cellXml = cells.map((rawVal, cIdx) => {
        const ref = `${XlsxDocumentBuilder.colLetter(cIdx)}${rIdx + 1}`;
        const strVal = String(rawVal ?? "");
        colWidths[cIdx] = Math.max(colWidths[cIdx] || 12, Math.min(48, strVal.length + 4));
        const styleAttr = isHeader ? ' s="1"' : "";

        if (!isHeader && strVal.startsWith("=") && strVal.length > 1) {
          return `<c r="${ref}"${styleAttr}><f>${escapeXml(strVal.slice(1))}</f></c>`;
        }
        if (!isHeader && strVal !== "" && Number.isFinite(Number(strVal)) && !/^0\d+/.test(strVal)) {
          return `<c r="${ref}"${styleAttr}><v>${Number(strVal)}</v></c>`;
        }
        return `<c r="${ref}" t="inlineStr"${styleAttr}><is><t xml:space="preserve">${escapeXml(strVal)}</t></is></c>`;
      }).join("");
      return `<row r="${rIdx + 1}">${cellXml}</row>`;
    }).join("");

    const colsXml = colWidths.length
      ? `<cols>${colWidths.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join("")}</cols>`
      : "";

    return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  ${colsXml}
  <sheetData>${rowXml}</sheetData>
</worksheet>`;
  }

  extractSheets(doc) {
    if (Array.isArray(doc.sheets) && doc.sheets.length > 0) {
      return doc.sheets;
    }
    const sheets = [];
    if (doc.table && (doc.table.headers?.length || doc.table.rows?.length)) {
      sheets.push({
        name: doc.table.title || "Dados",
        headers: doc.table.headers || [],
        rows: doc.table.rows || []
      });
    }
    if (Array.isArray(doc.flow) && doc.flow.length > 0) {
      sheets.push({
        name: "Fluxo",
        headers: ["Etapa", "Titulo", "Descricao", "Status", "Proximo"],
        rows: doc.flow.map((s, idx) => [
          idx + 1,
          s.title || s.label || `Etapa ${idx + 1}`,
          s.description || s.body || "",
          s.status || "",
          Array.isArray(s.next) ? s.next.join(", ") : ""
        ])
      });
    }
    for (const sec of doc.sections || []) {
      if (sec.table && (sec.table.headers?.length || sec.table.rows?.length)) {
        sheets.push({
          name: sec.heading || `Tabela ${sheets.length + 1}`,
          headers: sec.table.headers || [],
          rows: sec.table.rows || []
        });
      }
    }
    if (!sheets.length) {
      const rows = [];
      for (const sec of doc.sections || []) {
        const text = [sec.body, ...(sec.paragraphs || []), ...(sec.bullets || [])].filter(Boolean).join("\n");
        rows.push([sec.heading || "Item", text]);
      }
      sheets.push({
        name: doc.title || "Resumo",
        headers: ["Secao", "Conteudo"],
        rows: rows.length ? rows : [[doc.title || "Documento", doc.subtitle || ""]]
      });
    }
    return sheets;
  }

  build(doc) {
    const sheets = this.extractSheets(doc);
    const zip = new ZipArchiveBuilder();

    const sheetOverrides = sheets
      .map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`)
      .join("");

    zip.addTextFile(
      "[Content_Types].xml",
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
  <Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>
  ${sheetOverrides}
</Types>`
    );

    zip.addTextFile(
      "_rels/.rels",
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>
</Relationships>`
    );

    const usedNames = new Set();
    const sheetTags = sheets.map((s, i) => {
      let name = XlsxDocumentBuilder.sanitizeSheetName(s.name, `Planilha${i + 1}`);
      if (usedNames.has(name.toLowerCase())) {
        name = XlsxDocumentBuilder.sanitizeSheetName(`${name.slice(0, 27)}_${i + 1}`, `Planilha${i + 1}`);
      }
      usedNames.add(name.toLowerCase());
      return `<sheet name="${escapeXml(name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`;
    }).join("");

    zip.addTextFile(
      "xl/workbook.xml",
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <sheets>${sheetTags}</sheets>
</workbook>`
    );

    const wbRels = sheets
      .map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`)
      .join("");

    zip.addTextFile(
      "xl/_rels/workbook.xml.rels",
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  ${wbRels}
  <Relationship Id="rId${sheets.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
</Relationships>`
    );

    zip.addTextFile(
      "xl/styles.xml",
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <fonts count="2">
    <font><sz val="11"/><name val="Calibri"/></font>
    <font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font>
  </fonts>
  <fills count="3">
    <fill><patternFill patternType="none"/></fill>
    <fill><patternFill patternType="gray125"/></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FF1F2937"/><bgColor indexed="64"/></patternFill></fill>
  </fills>
  <borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>
  <cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
  <cellXfs count="2">
    <xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>
    <xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1"/>
  </cellXfs>
</styleSheet>`
    );

    sheets.forEach((sheet, i) => {
      zip.addTextFile(`xl/worksheets/sheet${i + 1}.xml`, this.buildSheetXml(sheet));
    });

    return zip.build();
  }
}

// =========================================================================
// Native PowerPoint (.pptx) OpenXML Builder (16:9 Widescreen)
// =========================================================================
class PptxDocumentBuilder {
  extractSlides(doc) {
    if (Array.isArray(doc.slides) && doc.slides.length > 0) {
      return doc.slides;
    }
    const slides = [
      {
        title: doc.title || "Apresentacao",
        subtitle: doc.subtitle || doc.metadata || "",
        isCover: true
      }
    ];
    if (Array.isArray(doc.flow) && doc.flow.length > 0) {
      const chunkSize = 5;
      for (let i = 0; i < doc.flow.length; i += chunkSize) {
        const slice = doc.flow.slice(i, i + chunkSize);
        slides.push({
          title: i === 0 ? (doc.flowTitle || "Fluxo da Task") : `${doc.flowTitle || "Fluxo da Task"} (cont.)`,
          bullets: slice.map((s, idx) => {
            const desc = s.description || s.body ? ` — ${String(s.description || s.body).replace(/\s+/g, " ").slice(0, 140)}` : "";
            return `${i + idx + 1}. ${s.title || s.label || "Etapa"}${desc}`;
          })
        });
      }
    }
    for (const sec of doc.sections || []) {
      const bullets = [];
      if (sec.body) bullets.push(sec.body);
      if (Array.isArray(sec.paragraphs)) bullets.push(...sec.paragraphs);
      if (Array.isArray(sec.bullets)) bullets.push(...sec.bullets);
      slides.push({
        title: sec.heading || doc.title || "Detalhes",
        bullets: bullets.slice(0, 8)
      });
    }
    return slides;
  }

  buildSlideXml(slide) {
    const title = escapeXml(slide.title || "");
    const subtitle = escapeXml(slide.subtitle || "");
    const bullets = Array.isArray(slide.bullets) ? slide.bullets.filter(Boolean) : [];

    if (slide.isCover) {
      return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<p:sld xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main">
  <p:cSld>
    <p:bg><p:bgPr><a:solidFill><a:srgbClr val="111827"/></a:solidFill><a:effectLst/></p:bgPr></p:bg>
    <p:spTree>
      <p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr>
      <p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr>
      <p:sp>
        <p:nvSpPr><p:cNvPr id="2" name="Title"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr>
        <p:spPr><a:xfrm><a:off x="820000" y="2100000"/><a:ext cx="10550000" cy="1400000"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr>
        <p:txBody><a:bodyPr wrap="square"/><a:lstStyle/><a:p><a:r><a:rPr lang="pt-BR" sz="4000" b="1"><a:solidFill><a:srgbClr val="F8FAFC"/></a:solidFill></a:rPr><a:t>${title}</a:t></a:r></a:p></p:txBody>
      </p:sp>
      <p:sp>
        <p:nvSpPr><p:cNvPr id="3" name="Subtitle"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr>
        <p:spPr><a:xfrm><a:off x="820000" y="3650000"/><a:ext cx="10550000" cy="900000"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr>
        <p:txBody><a:bodyPr wrap="square"/><a:lstStyle/><a:p><a:r><a:rPr lang="pt-BR" sz="2000"><a:solidFill><a:srgbClr val="94A3B8"/></a:solidFill></a:rPr><a:t>${subtitle}</a:t></a:r></a:p></p:txBody>
      </p:sp>
    </p:spTree>
  </p:cSld>
</p:sld>`;
    }

    const bulletParagraphs = (bullets.length ? bullets : [subtitle || ""])
      .filter(Boolean)
      .map(item =>
        `<a:p><a:pPr marL="228600" indent="-228600"><a:spcAft><a:spcPts val="1000"/></a:spcAft><a:buChar char="•"/></a:pPr>` +
        `<a:r><a:rPr lang="pt-BR" sz="1800"><a:solidFill><a:srgbClr val="1E293B"/></a:solidFill></a:rPr><a:t>${escapeXml(item)}</a:t></a:r></a:p>`
      )
      .join("");

    return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<p:sld xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main">
  <p:cSld>
    <p:bg><p:bgPr><a:solidFill><a:srgbClr val="F8FAFC"/></a:solidFill><a:effectLst/></p:bgPr></p:bg>
    <p:spTree>
      <p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr>
      <p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr>
      <p:sp>
        <p:nvSpPr><p:cNvPr id="2" name="HeaderBg"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr>
        <p:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="12192000" cy="1150000"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:solidFill><a:srgbClr val="111827"/></a:solidFill></p:spPr>
        <p:txBody><a:bodyPr/><a:lstStyle/><a:p/></p:txBody>
      </p:sp>
      <p:sp>
        <p:nvSpPr><p:cNvPr id="3" name="SlideTitle"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr>
        <p:spPr><a:xfrm><a:off x="620000" y="260000"/><a:ext cx="10950000" cy="650000"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr>
        <p:txBody><a:bodyPr wrap="square"/><a:lstStyle/><a:p><a:r><a:rPr lang="pt-BR" sz="2800" b="1"><a:solidFill><a:srgbClr val="FFFFFF"/></a:solidFill></a:rPr><a:t>${title}</a:t></a:r></a:p></p:txBody>
      </p:sp>
      <p:sp>
        <p:nvSpPr><p:cNvPr id="4" name="Body"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr>
        <p:spPr><a:xfrm><a:off x="680000" y="1480000"/><a:ext cx="10830000" cy="4900000"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr>
        <p:txBody><a:bodyPr wrap="square"/><a:lstStyle/>${bulletParagraphs || "<a:p/>"}</p:txBody>
      </p:sp>
    </p:spTree>
  </p:cSld>
</p:sld>`;
  }

  build(doc) {
    const slides = this.extractSlides(doc);
    const zip = new ZipArchiveBuilder();

    const slideOverrides = slides
      .map((_, i) => `<Override PartName="/ppt/slides/slide${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slide+xml"/>`)
      .join("");

    zip.addTextFile(
      "[Content_Types].xml",
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/ppt/presentation.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.presentation.main+xml"/>
  <Override PartName="/ppt/slideMasters/slideMaster1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slideMaster+xml"/>
  <Override PartName="/ppt/slideLayouts/slideLayout1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slideLayout+xml"/>
  <Override PartName="/ppt/theme/theme1.xml" ContentType="application/vnd.openxmlformats-officedocument.theme+xml"/>
  ${slideOverrides}
</Types>`
    );

    zip.addTextFile(
      "_rels/.rels",
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="ppt/presentation.xml"/>
</Relationships>`
    );

    const sldIds = slides
      .map((_, i) => `<p:sldId id="${256 + i}" r:id="rId${i + 2}"/>`)
      .join("");

    zip.addTextFile(
      "ppt/presentation.xml",
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<p:presentation xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main">
  <p:sldMasterIdLst><p:sldMasterId id="2147483648" r:id="rId1"/></p:sldMasterIdLst>
  <p:sldIdLst>${sldIds}</p:sldIdLst>
  <p:sldSz cx="12192000" cy="6858000"/>
  <p:notesSz cx="6858000" cy="9144000"/>
</p:presentation>`
    );

    const presRels = slides
      .map((_, i) => `<Relationship Id="rId${i + 2}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide" Target="slides/slide${i + 1}.xml"/>`)
      .join("");

    zip.addTextFile(
      "ppt/_rels/presentation.xml.rels",
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideMaster" Target="slideMasters/slideMaster1.xml"/>
  ${presRels}
</Relationships>`
    );

    zip.addTextFile(
      "ppt/slideMasters/slideMaster1.xml",
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<p:sldMaster xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main">
  <p:cSld><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/></p:spTree></p:cSld>
  <p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/>
  <p:sldLayoutIdLst><p:sldLayoutId id="2147483649" r:id="rId1"/></p:sldLayoutIdLst>
</p:sldMaster>`
    );

    zip.addTextFile(
      "ppt/slideMasters/_rels/slideMaster1.xml.rels",
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideLayout" Target="../slideLayouts/slideLayout1.xml"/>
  <Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/theme" Target="../theme/theme1.xml"/>
</Relationships>`
    );

    zip.addTextFile(
      "ppt/slideLayouts/slideLayout1.xml",
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<p:sldLayout xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" type="blank">
  <p:cSld name="Blank"><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/></p:spTree></p:cSld>
</p:sldLayout>`
    );

    zip.addTextFile(
      "ppt/slideLayouts/_rels/slideLayout1.xml.rels",
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideMaster" Target="../slideMasters/slideMaster1.xml"/>
</Relationships>`
    );

    zip.addTextFile(
      "ppt/theme/theme1.xml",
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<a:theme xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" name="TODOCompanion">
  <a:themeElements>
    <a:clrScheme name="TODOCompanion">
      <a:dk1><a:srgbClr val="111827"/></a:dk1><a:lt1><a:srgbClr val="FFFFFF"/></a:lt1>
      <a:dk2><a:srgbClr val="1F2937"/></a:dk2><a:lt2><a:srgbClr val="F8FAFC"/></a:lt2>
      <a:accent1><a:srgbClr val="3B82F6"/></a:accent1><a:accent2><a:srgbClr val="10B981"/></a:accent2>
      <a:accent3><a:srgbClr val="F59E0B"/></a:accent3><a:accent4><a:srgbClr val="EF4444"/></a:accent4>
      <a:accent5><a:srgbClr val="8B5CF6"/></a:accent5><a:accent6><a:srgbClr val="06B6D4"/></a:accent6>
      <a:hlink><a:srgbClr val="2563EB"/></a:hlink><a:folHlink><a:srgbClr val="7C3AED"/></a:folHlink>
    </a:clrScheme>
    <a:fontScheme name="Default"><a:majorFont><a:latin typeface="Calibri"/></a:majorFont><a:minorFont><a:latin typeface="Calibri"/></a:minorFont></a:fontScheme>
    <a:fmtScheme name="Default"><a:fillStyleLst><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:fillStyleLst><a:lnStyleLst><a:ln w="9525"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln></a:lnStyleLst><a:effectStyleLst><a:effectStyle><a:effectLst/></a:effectStyle></a:effectStyleLst><a:bgFillStyleLst><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:bgFillStyleLst></a:fmtScheme>
  </a:themeElements>
</a:theme>`
    );

    slides.forEach((slide, i) => {
      zip.addTextFile(`ppt/slides/slide${i + 1}.xml`, this.buildSlideXml(slide));
      zip.addTextFile(
        `ppt/slides/_rels/slide${i + 1}.xml.rels`,
        `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideLayout" Target="../slideLayouts/slideLayout1.xml"/>
</Relationships>`
      );
    });

    return zip.build();
  }
}

// =========================================================================
// Native Word (.docx) OpenXML Builder
// =========================================================================
class DocxDocumentBuilder {
  paragraphXml(text, { bold = false, sizeHalfPt = 22, color = "1F2937", spaceAfter = 120 } = {}) {
    return `<w:p><w:pPr><w:spacing w:after="${spaceAfter}"/></w:pPr><w:r><w:rPr>${bold ? "<w:b/>" : ""}<w:color w:val="${color}"/><w:sz w:val="${sizeHalfPt}"/></w:rPr><w:t xml:space="preserve">${escapeXml(text)}</w:t></w:r></w:p>`;
  }

  tableXml(headers = [], rows = []) {
    const allRows = headers.length ? [headers, ...rows] : rows;
    if (!allRows.length) return "";
    const rowsXml = allRows.map((row, rIdx) => {
      const isHeader = rIdx === 0 && headers.length > 0;
      const cells = (Array.isArray(row) ? row : [row]).map(cell =>
        `<w:tc><w:tcPr>${isHeader ? '<w:shd w:val="clear" w:color="auto" w:fill="1F2937"/>' : ""}</w:tcPr>` +
        this.paragraphXml(String(cell ?? ""), {
          bold: isHeader,
          sizeHalfPt: 20,
          color: isHeader ? "FFFFFF" : "1F2937",
          spaceAfter: 40
        }) + `</w:tc>`
      ).join("");
      return `<w:tr>${cells}</w:tr>`;
    }).join("");
    return `<w:tbl><w:tblPr><w:tblBorders><w:top w:val="single" w:sz="4" w:color="CBD5E1"/><w:bottom w:val="single" w:sz="4" w:color="CBD5E1"/><w:left w:val="single" w:sz="4" w:color="CBD5E1"/><w:right w:val="single" w:sz="4" w:color="CBD5E1"/><w:insideH w:val="single" w:sz="4" w:color="E2E8F0"/><w:insideV w:val="single" w:sz="4" w:color="E2E8F0"/></w:tblBorders></w:tblPr>${rowsXml}</w:tbl>`;
  }

  build(doc) {
    const bodyParts = [];
    bodyParts.push(this.paragraphXml(doc.title || "Documento", { bold: true, sizeHalfPt: 36, color: "0F172A", spaceAfter: 80 }));
    if (doc.subtitle) bodyParts.push(this.paragraphXml(doc.subtitle, { sizeHalfPt: 24, color: "475569", spaceAfter: 160 }));
    if (doc.metadata) bodyParts.push(this.paragraphXml(doc.metadata, { sizeHalfPt: 18, color: "64748B", spaceAfter: 200 }));

    if (Array.isArray(doc.flow) && doc.flow.length > 0) {
      bodyParts.push(this.paragraphXml(doc.flowTitle || "Fluxo da Task", { bold: true, sizeHalfPt: 28, color: "1D4ED8", spaceAfter: 120 }));
      doc.flow.forEach((step, idx) => {
        const title = `${idx + 1}. ${step.title || step.label || `Etapa ${idx + 1}`}`;
        bodyParts.push(this.paragraphXml(title, { bold: true, sizeHalfPt: 23, color: "0F172A", spaceAfter: 40 }));
        if (step.description || step.body) {
          bodyParts.push(this.paragraphXml(step.description || step.body, { sizeHalfPt: 21, color: "334155", spaceAfter: 60 }));
        }
        if (Array.isArray(step.next) && step.next.length) {
          bodyParts.push(this.paragraphXml(`-> Próximo: ${step.next.join(", ")}`, { sizeHalfPt: 19, color: "2563EB", spaceAfter: 120 }));
        }
      });
    }

    for (const sec of doc.sections || []) {
      if (sec.heading) bodyParts.push(this.paragraphXml(sec.heading, { bold: true, sizeHalfPt: 28, color: "1E3A8A", spaceAfter: 100 }));
      if (sec.body) bodyParts.push(this.paragraphXml(sec.body));
      for (const p of sec.paragraphs || []) bodyParts.push(this.paragraphXml(p));
      for (const b of sec.bullets || []) bodyParts.push(this.paragraphXml(`• ${b}`, { spaceAfter: 60 }));
      if (sec.table) bodyParts.push(this.tableXml(sec.table.headers || [], sec.table.rows || []));
    }

    if (doc.table) {
      if (doc.table.title) bodyParts.push(this.paragraphXml(doc.table.title, { bold: true, sizeHalfPt: 28, color: "1E3A8A", spaceAfter: 100 }));
      bodyParts.push(this.tableXml(doc.table.headers || [], doc.table.rows || []));
    }

    const zip = new ZipArchiveBuilder();
    zip.addTextFile(
      "[Content_Types].xml",
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
</Types>`
    );
    zip.addTextFile(
      "_rels/.rels",
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
</Relationships>`
    );
    zip.addTextFile(
      "word/document.xml",
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:body>${bodyParts.join("")}<w:sectPr/></w:body>
</w:document>`
    );
    return zip.build();
  }
}

// =========================================================================
// Text / Markdown / CSV / HTML / JSON Builders
// =========================================================================
class TextDocumentBuilder {
  constructor() {
    this.encoder = new TextEncoder();
  }

  buildMarkdown(doc) {
    const lines = [`# ${doc.title || "Documento"}`];
    if (doc.subtitle) lines.push("", `_${doc.subtitle}_`);
    if (doc.metadata) lines.push("", `> ${doc.metadata}`);
    if (Array.isArray(doc.flow) && doc.flow.length) {
      lines.push("", `## ${doc.flowTitle || "Fluxo da Task"}`, "");
      doc.flow.forEach((s, idx) => {
        lines.push(`### ${idx + 1}. ${s.title || s.label || `Etapa ${idx + 1}`}`);
        if (s.description || s.body) lines.push(String(s.description || s.body));
        if (Array.isArray(s.next) && s.next.length) lines.push(`- **Próximo:** ${s.next.join(", ")}`);
        lines.push("");
      });
    }
    for (const sec of doc.sections || []) {
      if (sec.heading) lines.push("", `## ${sec.heading}`);
      if (sec.body) lines.push("", sec.body);
      for (const p of sec.paragraphs || []) lines.push("", p);
      for (const b of sec.bullets || []) lines.push(`- ${b}`);
      if (sec.table?.headers?.length) {
        lines.push("", `| ${sec.table.headers.join(" | ")} |`, `| ${sec.table.headers.map(() => "---").join(" | ")} |`);
        for (const r of sec.table.rows || []) lines.push(`| ${(Array.isArray(r) ? r : [r]).join(" | ")} |`);
      }
    }
    return this.encoder.encode(lines.join("\n"));
  }

  buildCsv(doc) {
    const xlsx = new XlsxDocumentBuilder();
    const firstSheet = xlsx.extractSheets(doc)[0];
    const allRows = [
      ...(firstSheet.headers?.length ? [firstSheet.headers] : []),
      ...(firstSheet.rows || [])
    ];
    const escapeCell = v => {
      const s = String(v ?? "");
      return /[",;\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    };
    const csv = `\uFEFF${allRows.map(r => (Array.isArray(r) ? r : [r]).map(escapeCell).join(";")).join("\r\n")}`;
    return this.encoder.encode(csv);
  }

  buildHtml(doc) {
    const flowHtml = (doc.flow || []).length
      ? `<section><h2>${escapeHtml(doc.flowTitle || "Fluxo da Task")}</h2><div class="flow">${doc.flow.map((s, idx) => `
          <div class="step">
            <div class="step-title">${idx + 1}. ${escapeHtml(s.title || s.label || `Etapa ${idx + 1}`)}</div>
            ${s.description || s.body ? `<p>${escapeHtml(s.description || s.body)}</p>` : ""}
            ${Array.isArray(s.next) && s.next.length ? `<div class="next">→ ${escapeHtml(s.next.join(", "))}</div>` : ""}
          </div>`).join('<div class="arrow">↓</div>')}</div></section>`
      : "";
    const sectionsHtml = (doc.sections || []).map(sec => `
      <section>
        ${sec.heading ? `<h2>${escapeHtml(sec.heading)}</h2>` : ""}
        ${sec.body ? `<p>${escapeHtml(sec.body)}</p>` : ""}
        ${(sec.paragraphs || []).map(p => `<p>${escapeHtml(p)}</p>`).join("")}
        ${(sec.bullets || []).length ? `<ul>${sec.bullets.map(b => `<li>${escapeHtml(b)}</li>`).join("")}</ul>` : ""}
      </section>`).join("");

    const html = `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"/><title>${escapeHtml(doc.title || "Documento")}</title>
<style>body{font-family:Segoe UI,system-ui,sans-serif;max-width:860px;margin:32px auto;padding:0 20px;color:#0f172a;background:#f8fafc}
header{background:#111827;color:#fff;padding:24px 28px;border-radius:14px;border-left:6px solid #3b82f6;margin-bottom:24px}
header p{color:#cbd5e1;margin:6px 0 0}h2{color:#1e3a8a;border-bottom:1px solid #cbd5e1;padding-bottom:6px}
.step{background:#fff;border:1px solid #cbd5e1;border-left:5px solid #3b82f6;border-radius:10px;padding:12px 16px}
.step-title{font-weight:700}.next{color:#2563eb;font-size:13px;margin-top:6px}.arrow{text-align:center;color:#3b82f6;font-size:20px;margin:4px 0}</style>
</head><body><header><h1>${escapeHtml(doc.title || "Documento")}</h1>${doc.subtitle ? `<p>${escapeHtml(doc.subtitle)}</p>` : ""}${doc.metadata ? `<small>${escapeHtml(doc.metadata)}</small>` : ""}</header>${flowHtml}${sectionsHtml}</body></html>`;
    return this.encoder.encode(html);
  }

  buildText(doc) {
    const md = new TextDecoder().decode(this.buildMarkdown(doc));
    return this.encoder.encode(md.replace(/^#+\s*/gm, "").replace(/[_*`]/g, ""));
  }

  buildJson(doc) {
    return this.encoder.encode(JSON.stringify(doc, null, 2));
  }
}

// =========================================================================
// Task Cards & Flow Extractor (converts active task canvas into structured doc)
// =========================================================================
export class TaskDocumentExtractor {
  static STATUS_LABELS = Object.freeze({
    ongoing: "Em andamento",
    complete: "Concluída",
    stopped: "Pausada"
  });

  static formatStatus(status) {
    const key = String(status || "").trim().toLowerCase();
    return TaskDocumentExtractor.STATUS_LABELS[key] || status || "";
  }

  static cleanCardText(raw) {
    return String(raw || "")
      .replace(/\[\[table:[^\]]+\]\]/g, "")
      .replace(/!\[(video|audio)\]\([^)]+\)/gi, "")
      .replace(/@\[([^\]]+)\]\(attachment:[^)]+\)/g, "Anexo: $1")
      .replace(/<\s*br\s*\/?>/gi, "\n")
      .replace(/<\/\s*(?:p|div|li|tr|h[1-6])\s*>/gi, "\n")
      .replace(/<[^>]+>/g, "")
      .replace(/&nbsp;/gi, " ")
      .replace(/&amp;/gi, "&")
      .replace(/&lt;/gi, "<")
      .replace(/&gt;/gi, ">")
      .replace(/&quot;/gi, '"')
      .replace(/&#39;/gi, "'")
      .replace(/·\s*\d+(?:[.,]\d+)?k?\s*(?:tok|tokens?|toques?)\b/gi, "")
      .replace(/^#{1,6}\s+/gm, "")
      .replace(/\*\*([^*]+)\*\*/g, "$1")
      .replace(/__([^_]+)__/g, "$1")
      .replace(/`([^`]+)`/g, "$1")
      .replace(/[ \t]+\n/g, "\n")
      .replace(/\n{3,}/g, "\n\n")
      .trim();
  }

  static extractTablesFromNode(node) {
    const raw = [node.title, node.body].filter(Boolean).join("\n");
    const tables = [];
    const re = /\[\[table:([A-Za-z0-9_-]+)\]\]/g;
    let match;
    while ((match = re.exec(raw)) !== null) {
      const decoded = decodeTableData(match[1]);
      const rows = Array.isArray(decoded?.rows) ? decoded.rows : [];
      const hasAnyValue = rows.some(row => Array.isArray(row) && row.some(cell => String(cell ?? "").trim() !== ""));
      if (rows.length && hasAnyValue) {
        const cleanTitle = TaskDocumentExtractor.cleanCardText(node.title || "").split(/\r?\n/)[0]?.trim() || "Tabela";
        tables.push({
          title: cleanTitle,
          headers: rows[0] || [],
          rows: rows.slice(1)
        });
      }
    }
    return tables;
  }

  static sortNodesByFlow(nodes, links, rootId = null) {
    const resolvedRootId = rootId || nodes[0]?.id || null;
    const contentNodes = nodes.filter((n, idx) => !n.isRoot && !(idx === 0 && n.id === resolvedRootId));
    const byId = new Map(contentNodes.map(n => [n.id, n]));
    const inDegree = new Map(contentNodes.map(n => [n.id, 0]));
    const adj = new Map(contentNodes.map(n => [n.id, []]));

    for (const link of links || []) {
      if (byId.has(link.from) && byId.has(link.to)) {
        adj.get(link.from).push(link.to);
        inDegree.set(link.to, (inDegree.get(link.to) || 0) + 1);
      }
    }

    const queue = contentNodes
      .filter(n => (inDegree.get(n.id) || 0) === 0)
      .sort((a, b) => (a.y || 0) - (b.y || 0) || (a.x || 0) - (b.x || 0));

    const ordered = [];
    const visited = new Set();
    while (queue.length > 0) {
      const current = queue.shift();
      if (visited.has(current.id)) continue;
      visited.add(current.id);
      ordered.push(current);
      for (const nextId of adj.get(current.id) || []) {
        inDegree.set(nextId, (inDegree.get(nextId) || 1) - 1);
        if ((inDegree.get(nextId) || 0) <= 0 && !visited.has(nextId)) {
          queue.push(byId.get(nextId));
        }
      }
    }

    for (const node of contentNodes) {
      if (!visited.has(node.id)) ordered.push(node);
    }
    return { ordered, adj, byId };
  }

  static extractDiagram(board, taskTitle = "") {
    const rawNodes = Array.isArray(board?.nodes) ? board.nodes : [];
    const rawLinks = Array.isArray(board?.links) ? board.links : [];
    if (!rawNodes.length) return null;

    const resolvedRootId = board?.rootId || rawNodes[0]?.id || null;
    const connectedIds = new Set();
    for (const l of rawLinks) {
      if (l?.from) connectedIds.add(l.from);
      if (l?.to) connectedIds.add(l.to);
    }

    const diagramNodes = [];
    rawNodes.forEach((node, idx) => {
      const isRoot = Boolean(node.isRoot || (idx === 0 && node.id === resolvedRootId));
      if (node.type === "table") return;
      const clean = TaskDocumentExtractor.cleanCardText([node.title, node.body].filter(Boolean).join("\n"));
      if (!isRoot && !clean && node.type !== "image") return;
      if (isRoot && !connectedIds.has(node.id) && rawNodes.length > 1) return;

      const lines = clean.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
      const title = isRoot
        ? (clean || taskTitle || board?.title || "Início")
        : (lines[0] || (node.type === "image" ? "Imagem" : "Card")).replace(/^\[[ xX]\]\s*/, "").replace(/^[-•*]\s*/, "");
      const description = isRoot ? "" : lines.slice(1).join("\n");

      diagramNodes.push({
        id: node.id,
        isRoot,
        x: Number.isFinite(Number(node.x)) ? Number(node.x) : idx * 420,
        y: Number.isFinite(Number(node.y)) ? Number(node.y) : 0,
        w: Number.isFinite(Number(node.w)) && Number(node.w) > 0 ? Number(node.w) : 384,
        h: Number.isFinite(Number(node.h)) && Number(node.h) > 0 ? Number(node.h) : (isRoot ? 96 : 192),
        title: title.slice(0, 100),
        description: description.slice(0, 260),
        rawStatus: String(node.status || "ongoing").toLowerCase(),
        color: node.color || "default"
      });
    });

    const validIds = new Set(diagramNodes.map(n => n.id));
    const diagramLinks = rawLinks
      .filter(l => validIds.has(l.from) && validIds.has(l.to))
      .map(l => ({
        from: l.from,
        to: l.to,
        fromPort: l.fromPort || "out",
        toPort: l.toPort || "in"
      }));

    return diagramNodes.length >= 2 ? { nodes: diagramNodes, links: diagramLinks } : null;
  }

  static buildDiagramFromFlowSteps(steps = []) {
    if (!Array.isArray(steps) || steps.length < 2) return null;
    const norm = s => String(s || "").trim().toLowerCase();
    const idByTitle = new Map();
    const items = steps.map((s, idx) => {
      const id = `step-${idx}`;
      const title = String(s.title || s.label || `Etapa ${idx + 1}`).trim();
      idByTitle.set(norm(title), id);
      return { id, step: s, title, idx };
    });

    const adj = new Map(items.map(it => [it.id, []]));
    const inDeg = new Map(items.map(it => [it.id, 0]));
    const links = [];

    items.forEach((it, idx) => {
      const nextRaw = Array.isArray(it.step.next) ? it.step.next : [];
      if (nextRaw.length > 0) {
        for (const targetName of nextRaw) {
          const targetId = idByTitle.get(norm(targetName));
          if (targetId && targetId !== it.id) {
            adj.get(it.id).push(targetId);
            inDeg.set(targetId, (inDeg.get(targetId) || 0) + 1);
            links.push({ from: it.id, to: targetId, fromPort: "out", toPort: "in" });
          }
        }
      } else if (idx < items.length - 1 && !steps.some(st => Array.isArray(st.next) && st.next.length > 0)) {
        const nextId = items[idx + 1].id;
        adj.get(it.id).push(nextId);
        inDeg.set(nextId, (inDeg.get(nextId) || 0) + 1);
        links.push({ from: it.id, to: nextId, fromPort: "out", toPort: "in" });
      }
    });

    // Assign 2D columns & rows via BFS levels
    const colMap = new Map();
    const queue = items.filter(it => (inDeg.get(it.id) || 0) === 0).map(it => it.id);
    if (!queue.length) queue.push(items[0].id);
    queue.forEach(id => colMap.set(id, 0));

    const visited = new Set();
    while (queue.length > 0) {
      const cur = queue.shift();
      if (visited.has(cur)) continue;
      visited.add(cur);
      const curCol = colMap.get(cur) || 0;
      for (const nxt of adj.get(cur) || []) {
        colMap.set(nxt, Math.max(colMap.get(nxt) || 0, curCol + 1));
        queue.push(nxt);
      }
    }
    items.forEach((it, idx) => {
      if (!colMap.has(it.id)) colMap.set(it.id, idx);
    });

    const rowsInCol = new Map();
    const nodes = items.map(it => {
      const col = colMap.get(it.id) || 0;
      const row = rowsInCol.get(col) || 0;
      rowsInCol.set(col, row + 1);
      return {
        id: it.id,
        isRoot: false,
        x: col * 456,
        y: row * 240,
        w: 360,
        h: 168,
        title: it.title.slice(0, 100),
        description: String(it.step.description || it.step.body || "").slice(0, 220),
        rawStatus: String(it.step.status || "").toLowerCase().includes("conclu") || it.step.status === "complete" ? "complete" : "ongoing",
        color: it.step.color || "blue"
      };
    });

    return { nodes, links };
  }

  static fromTask({ user, task, board, titleOverride = "", subtitleOverride = "" }) {
    const nodes = Array.isArray(board?.nodes) ? board.nodes : [];
    const links = Array.isArray(board?.links) ? board.links : [];
    const rootId = board?.rootId || nodes[0]?.id || null;
    const { ordered, adj, byId } = TaskDocumentExtractor.sortNodesByFlow(nodes, links, rootId);
    const diagram = TaskDocumentExtractor.extractDiagram(board, task?.title || "");

    const prevMap = new Map();
    for (const link of links) {
      if (byId.has(link.from) && byId.has(link.to)) {
        if (!prevMap.has(link.to)) prevMap.set(link.to, []);
        prevMap.get(link.to).push(link.from);
      }
    }

    const nodeLabel = node => {
      if (!node) return "";
      const clean = TaskDocumentExtractor.cleanCardText([node.title, node.body].filter(Boolean).join("\n"));
      const firstLine = clean.split(/\r?\n/).find(l => l.trim()) || "";
      return firstLine.replace(/^\[[ xX]\]\s*/, "").replace(/^[-•*]\s*/, "").slice(0, 80);
    };

    const flow = [];
    const sections = [];
    const sheets = [];

    for (const node of ordered) {
      const tables = TaskDocumentExtractor.extractTablesFromNode(node);
      for (const tbl of tables) {
        sheets.push({ name: tbl.title, headers: tbl.headers, rows: tbl.rows });
        sections.push({ heading: tbl.title, table: tbl });
      }

      if (node.type === "table") continue;

      const clean = TaskDocumentExtractor.cleanCardText([node.title, node.body].filter(Boolean).join("\n"));
      if (!clean) continue;

      const lines = clean.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
      if (!lines.length) continue;

      const stepTitle = lines[0].replace(/^\[[ xX]\]\s*/, "").replace(/^[-•*]\s*/, "").slice(0, 90);
      const restLines = lines.slice(1);
      const prevNames = (prevMap.get(node.id) || []).map(id => nodeLabel(byId.get(id))).filter(Boolean);
      const nextNames = (adj.get(node.id) || []).map(id => nodeLabel(byId.get(id))).filter(Boolean);

      flow.push({
        title: stepTitle,
        description: restLines.join("\n"),
        rawStatus: String(node.status || "ongoing").toLowerCase(),
        status: TaskDocumentExtractor.formatStatus(node.status),
        color: node.color || "default",
        prev: prevNames,
        next: nextNames
      });
    }

    const branchCount = flow.filter(s => (s.next?.length || 0) > 1).length;
    const dateStr = new Date().toLocaleDateString("pt-BR");
    const metaParts = [
      user?.name ? `Projeto: ${user.name}` : "",
      task?.status ? `Status: ${TaskDocumentExtractor.formatStatus(task.status)}` : "",
      task?.priority ? `Prioridade: ${task.priority}` : "",
      `${flow.length} etapas${branchCount ? ` · ${branchCount} decisão(ões)` : ""}`,
      `Gerado em ${dateStr}`
    ].filter(Boolean);

    return {
      title: titleOverride || task?.title || board?.title || "Fluxo da Task",
      subtitle: subtitleOverride || `${flow.length} etapa(s) e conexões reais mapeadas do canvas 2D`,
      metadata: metaParts.join(" · "),
      flowTitle: "Detalhamento de Etapas, Decisões e Ramificações",
      diagram,
      flow,
      sections,
      sheets: sheets.length ? sheets : undefined
    };
  }
}

// =========================================================================
// Main Facade Service
// =========================================================================
export class DocumentGeneratorService {
  constructor() {
    this.textBuilder = new TextDocumentBuilder();
  }

  generate(spec = {}, taskContext = null) {
    const format = normalizeDocumentFormat(spec.format, spec.fileName);
    const flowMatchesBoard = (() => {
      if (spec.fromTaskCards === false || !Array.isArray(spec.flow) || !spec.flow.length || !taskContext?.board?.nodes?.length) {
        return false;
      }
      const boardTitles = new Set(
        taskContext.board.nodes
          .map(n => TaskDocumentExtractor.cleanCardText([n.title, n.body].filter(Boolean).join("\n")).split(/\r?\n/)[0]?.trim().toLowerCase())
          .filter(Boolean)
      );
      if (!boardTitles.size) return false;
      const matches = spec.flow.filter(s => boardTitles.has(String(s?.title || s?.label || "").trim().toLowerCase())).length;
      return matches >= Math.max(1, Math.ceil(spec.flow.length * 0.35));
    })();

    const shouldUseTaskCards =
      spec.fromTaskCards === true ||
      spec.source === "active_task" ||
      spec.source === "task_cards" ||
      flowMatchesBoard ||
      (!spec.sections?.length && !spec.flow?.length && !spec.sheets?.length && !spec.slides?.length && !spec.table && !spec.body && Boolean(taskContext?.board));

    let doc = shouldUseTaskCards && taskContext?.board
      ? TaskDocumentExtractor.fromTask({
          user: taskContext.user,
          task: taskContext.task,
          board: taskContext.board,
          titleOverride: spec.title || "",
          subtitleOverride: spec.subtitle || ""
        })
      : {
          title: spec.title || taskContext?.task?.title || "Documento",
          subtitle: spec.subtitle || "",
          metadata: spec.metadata || `Gerado em ${new Date().toLocaleDateString("pt-BR")}`,
          flowTitle: spec.flowTitle || "Fluxo",
          flow: Array.isArray(spec.flow) ? spec.flow : [],
          sections: Array.isArray(spec.sections) ? spec.sections : [],
          table: spec.table || null,
          sheets: Array.isArray(spec.sheets) ? spec.sheets : null,
          slides: Array.isArray(spec.slides) ? spec.slides : null
        };

    if (spec.body && !doc.sections.length) {
      doc.sections = [{ heading: spec.heading || "", body: String(spec.body) }];
    }
    if (shouldUseTaskCards && Array.isArray(spec.sections) && spec.sections.length) {
      doc.sections = [...spec.sections, ...(doc.sections || [])];
    }
    if (shouldUseTaskCards && Array.isArray(spec.flow) && spec.flow.length) {
      // Preserve real 2D canvas topology & connections, only enriching empty step descriptions from AI summary
      if (Array.isArray(doc.flow) && doc.flow.length > 0) {
        const aiDescByTitle = new Map(
          spec.flow.map(s => [
            String(s?.title || s?.label || "").trim().toLowerCase(),
            String(s?.description || s?.body || "").trim()
          ])
        );
        doc.flow = doc.flow.map(step => {
          const extraDesc = aiDescByTitle.get(String(step.title || "").trim().toLowerCase());
          return !step.description && extraDesc ? { ...step, description: extraDesc } : step;
        });
      } else {
        doc.flow = spec.flow;
      }
    }
    if (!doc.diagram && Array.isArray(doc.flow) && doc.flow.length >= 2) {
      doc.diagram = TaskDocumentExtractor.buildDiagramFromFlowSteps(doc.flow);
    }

    let bytes;
    switch (format) {
      case "pdf":
        bytes = new PdfDocumentBuilder().build(doc);
        break;
      case "xlsx":
        bytes = new XlsxDocumentBuilder().build(doc);
        break;
      case "pptx":
        bytes = new PptxDocumentBuilder().build(doc);
        break;
      case "docx":
        bytes = new DocxDocumentBuilder().build(doc);
        break;
      case "md":
        bytes = this.textBuilder.buildMarkdown(doc);
        break;
      case "csv":
        bytes = this.textBuilder.buildCsv(doc);
        break;
      case "html":
        bytes = this.textBuilder.buildHtml(doc);
        break;
      case "json":
        bytes = this.textBuilder.buildJson(doc);
        break;
      case "txt":
      default:
        bytes = this.textBuilder.buildText(doc);
        break;
    }

    const fileName = sanitizeDocumentFileName(spec.fileName || doc.title || "documento", format);
    return {
      format,
      fileName,
      mimeType: getDocumentMimeType(format),
      bytes
    };
  }
}

export const sharedDocumentGenerator = new DocumentGeneratorService();
