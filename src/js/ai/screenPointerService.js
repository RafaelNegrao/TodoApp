import { invoke as defaultInvoke, clamp } from "../utils/common.js";

const DEFAULT_POINTER_DURATION_MS = 7500;
const MIN_POINTER_DURATION_MS = 3000;
const MAX_POINTER_DURATION_MS = 20000;
const GEMINI_GRID_SCALE = 1000;

export class ScreenPointerService {
  constructor(invokeFn = defaultInvoke) {
    this.invokeFn = invokeFn;
    this.lastCapturedPreviewUrl = null;
  }

  setLastCapturedPreview(dataUrl) {
    this.lastCapturedPreviewUrl = typeof dataUrl === "string" && dataUrl.startsWith("data:image/")
      ? dataUrl
      : null;
  }

  async pointOnScreen(action) {
    const targets = this.extractTargetsFromAction(action);
    if (!targets.length) {
      throw new Error("Nenhuma coordenada válida fornecida para indicar na tela.");
    }

    const durationMs = this.resolveDurationMs(action?.durationMs);
    const [annotatedUrl] = await Promise.all([
      this.bakeAnnotatedSnapshot(this.lastCapturedPreviewUrl, targets),
      this.dispatchOverlay(targets, durationMs)
    ]);

    return {
      targets,
      durationMs,
      ...(annotatedUrl ? { snapshotDataUrl: annotatedUrl, baked: true } : {})
    };
  }

  async showBackendTargets(rawBackendTargets, rawDurationMs = DEFAULT_POINTER_DURATION_MS) {
    const targets = (Array.isArray(rawBackendTargets) ? rawBackendTargets : [])
      .map(item => this.normalizeSingleTarget(item))
      .filter(Boolean)
      .slice(0, 4);
    if (!targets.length) return null;

    const durationMs = this.resolveDurationMs(rawDurationMs);
    const [annotatedUrl] = await Promise.all([
      this.bakeAnnotatedSnapshot(this.lastCapturedPreviewUrl, targets),
      this.dispatchOverlay(targets, durationMs)
    ]);

    return {
      targets,
      durationMs,
      ...(annotatedUrl ? { snapshotDataUrl: annotatedUrl, baked: true } : {})
    };
  }

  async bakeAnnotatedSnapshot(rawDataUrl, targets) {
    if (!rawDataUrl || typeof document === "undefined") return rawDataUrl || null;
    try {
      const img = await new Promise((resolve, reject) => {
        const el = new Image();
        el.onload = () => resolve(el);
        el.onerror = reject;
        el.src = rawDataUrl;
      });
      const srcW = img.naturalWidth || img.width;
      const srcH = img.naturalHeight || img.height;
      if (!srcW || !srcH) return rawDataUrl;

      const MAX_SNAPSHOT_DIM = 3840;
      const downscale = Math.min(1, MAX_SNAPSHOT_DIM / Math.max(srcW, srcH));
      const w = Math.max(1, Math.round(srcW * downscale));
      const h = Math.max(1, Math.round(srcH * downscale));

      const canvas = document.createElement("canvas");
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext("2d");
      if (!ctx) return rawDataUrl;

      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = "high";
      ctx.drawImage(img, 0, 0, w, h);

      const encodeSharpSnapshot = () => canvas.toDataURL("image/png");

      const scale = Math.max(1, w / 1280);
      const list = Array.isArray(targets) ? targets : [];
      if (!list.length) return encodeSharpSnapshot();

      // Camada sutil de spotlight: escurece levemente o resto da tela para destacar os alvos imediatamente
      const maskCanvas = document.createElement("canvas");
      maskCanvas.width = w;
      maskCanvas.height = h;
      const mctx = maskCanvas.getContext("2d");
      if (mctx) {
        mctx.fillStyle = "rgba(6, 10, 18, 0.42)";
        mctx.fillRect(0, 0, w, h);
        mctx.globalCompositeOperation = "destination-out";

        list.forEach(target => {
          const xRatio = Number.isFinite(Number(target?.xRatio)) ? Number(target.xRatio) : null;
          const yRatio = Number.isFinite(Number(target?.yRatio)) ? Number(target.yRatio) : null;
          const box = Array.isArray(target?.boxRect) && target.boxRect.length === 4 ? target.boxRect : null;
          if (box) {
            const [ymin, xmin, ymax, xmax] = box;
            const pad = 14 * scale;
            const bx = Math.max(0, xmin * w - pad);
            const by = Math.max(0, ymin * h - pad);
            const bw = Math.max(48 * scale, (xmax - xmin) * w + pad * 2);
            const bh = Math.max(48 * scale, (ymax - ymin) * h + pad * 2);
            const r = 14 * scale;
            mctx.beginPath();
            mctx.moveTo(bx + r, by);
            mctx.arcTo(bx + bw, by, bx + bw, by + bh, r);
            mctx.arcTo(bx + bw, by + bh, bx, by + bh, r);
            mctx.arcTo(bx, by + bh, bx, by, r);
            mctx.arcTo(bx, by, bx + bw, by, r);
            mctx.closePath();
            mctx.fill();
          } else if (xRatio !== null && yRatio !== null) {
            mctx.beginPath();
            mctx.arc(xRatio * w, yRatio * h, 46 * scale, 0, Math.PI * 2);
            mctx.fill();
          }
        });

        ctx.drawImage(maskCanvas, 0, 0);
      }

      list.forEach(target => {
        const box = Array.isArray(target?.boxRect) && target.boxRect.length === 4 ? target.boxRect : null;
        if (box) {
          const [ymin, xmin, ymax, xmax] = box;
          const pad = 6 * scale;
          const bx = xmin * w - pad;
          const by = ymin * h - pad;
          const bw = Math.max(24 * scale, (xmax - xmin) * w + pad * 2);
          const bh = Math.max(24 * scale, (ymax - ymin) * h + pad * 2);
          const r = 9 * scale;

          ctx.save();
          ctx.beginPath();
          ctx.moveTo(bx + r, by);
          ctx.arcTo(bx + bw, by, bx + bw, by + bh, r);
          ctx.arcTo(bx + bw, by + bh, bx, by + bh, r);
          ctx.arcTo(bx, by + bh, bx, by, r);
          ctx.arcTo(bx, by, bx + bw, by, r);
          ctx.closePath();
          ctx.lineWidth = 5.5 * scale;
          ctx.strokeStyle = "rgba(0, 0, 0, 0.72)";
          ctx.stroke();
          ctx.lineWidth = 3.2 * scale;
          ctx.strokeStyle = "#00f0ff";
          ctx.shadowColor = "rgba(0, 240, 255, 0.9)";
          ctx.shadowBlur = 14 * scale;
          ctx.stroke();
          ctx.restore();
        }

        const xRatio = Number.isFinite(Number(target?.xRatio)) ? Number(target.xRatio) : null;
        const yRatio = Number.isFinite(Number(target?.yRatio)) ? Number(target.yRatio) : null;
        if (xRatio === null || yRatio === null) return;

        const cx = xRatio * w;
        const cy = yRatio * h;
        const baseR = 22 * scale;

        ctx.save();
        // Ondas concêntricas de propagação (sem seta)
        [
          { radius: baseR * 2.15, width: 2.0 * scale, alpha: 0.24 },
          { radius: baseR * 1.55, width: 2.6 * scale, alpha: 0.48 }
        ].forEach(wave => {
          ctx.beginPath();
          ctx.arc(cx, cy, wave.radius, 0, Math.PI * 2);
          ctx.lineWidth = wave.width;
          ctx.strokeStyle = `rgba(56, 189, 248, ${wave.alpha})`;
          ctx.stroke();
        });

        // Contorno escuro para contraste em fundos claros
        ctx.beginPath();
        ctx.arc(cx, cy, baseR, 0, Math.PI * 2);
        ctx.lineWidth = 6.2 * scale;
        ctx.strokeStyle = "rgba(15, 23, 42, 0.72)";
        ctx.stroke();

        // Anel central de propagação ciano nítido
        ctx.beginPath();
        ctx.arc(cx, cy, baseR, 0, Math.PI * 2);
        ctx.lineWidth = 3.4 * scale;
        ctx.strokeStyle = "#38bdf8";
        ctx.shadowColor = "rgba(56, 189, 248, 0.9)";
        ctx.shadowBlur = 12 * scale;
        ctx.stroke();
        ctx.restore();
      });

      return encodeSharpSnapshot();
    } catch (_) {
      return rawDataUrl;
    }
  }

  purgeSessionSnapshots(session) {
    if (!session || !Array.isArray(session.messages)) return;
    session.messages.forEach(msg => {
      if (Array.isArray(msg?.screenPointers)) {
        msg.screenPointers.forEach(ptr => {
          if (ptr && "snapshotDataUrl" in ptr) {
            delete ptr.snapshotDataUrl;
          }
        });
      }
      if (Array.isArray(msg?.proposal?.results)) {
        msg.proposal.results.forEach(res => {
          if (res?.screenPointer && "snapshotDataUrl" in res.screenPointer) {
            delete res.screenPointer.snapshotDataUrl;
          }
        });
      }
    });
    this.setLastCapturedPreview(null);
  }

  async replayPointer(pointerInfo) {
    const targets = Array.isArray(pointerInfo?.targets) ? pointerInfo.targets : [];
    if (!targets.length) return;
    const durationMs = this.resolveDurationMs(pointerInfo?.durationMs);
    await this.dispatchOverlay(targets, durationMs);
  }

  async hidePointer() {
    if (typeof this.invokeFn !== "function") return;
    await this.invokeFn("hide_screen_pointer");
  }

  async dispatchOverlay(targets, durationMs) {
    if (typeof this.invokeFn !== "function") return;
    await this.invokeFn("show_screen_pointer", {
      targets,
      durationMs
    });
  }

  resolveDurationMs(rawDuration) {
    const parsed = Number(rawDuration);
    if (!Number.isFinite(parsed) || parsed <= 0) {
      return DEFAULT_POINTER_DURATION_MS;
    }
    return Math.round(clamp(parsed, MIN_POINTER_DURATION_MS, MAX_POINTER_DURATION_MS));
  }

  extractTargetsFromAction(action) {
    if (!action || typeof action !== "object") return [];

    const rawList = Array.isArray(action.targets) && action.targets.length > 0
      ? action.targets
      : [action];

    return rawList
      .map(item => this.normalizeSingleTarget(item))
      .filter(Boolean)
      .slice(0, 4);
  }

  normalizeSingleTarget(rawTarget) {
    if (!rawTarget || typeof rawTarget !== "object") return null;

    const boxCandidate = rawTarget.box_2d ?? rawTarget.box2d ?? rawTarget.box ?? rawTarget.boxRect ?? null;
    const boxRect = this.normalizeBox(boxCandidate);

    const pointCandidate = Array.isArray(rawTarget.point) && rawTarget.point.length >= 2
      ? { y: rawTarget.point[0], x: rawTarget.point[1] }
      : null;

    const rawX = rawTarget.x ?? pointCandidate?.x;
    const rawY = rawTarget.y ?? pointCandidate?.y;
    const hasExplicitPoint = Number.isFinite(Number(rawX)) && Number.isFinite(Number(rawY));

    if (!boxRect && !hasExplicitPoint) {
      return null;
    }

    let x;
    let y;
    if (boxRect) {
      x = clamp((boxRect[1] + boxRect[3]) / 2, 0.002, 0.998);
      y = clamp((boxRect[0] + boxRect[2]) / 2, 0.002, 0.998);
    } else {
      const numX = Number(rawX);
      const numY = Number(rawY);
      const isRatioScale = this.isNormalizedRatioScale([numX, numY]);
      x = this.toClampedRatio(numX, isRatioScale);
      y = this.toClampedRatio(numY, isRatioScale);
    }

    return {
      x,
      y,
      boxRect
    };
  }

  normalizeBox(rawBox) {
    let values = null;
    if (Array.isArray(rawBox) && rawBox.length >= 4) {
      values = rawBox.slice(0, 4).map(Number);
    } else if (rawBox && typeof rawBox === "object") {
      if (rawBox.ymin !== undefined && rawBox.xmin !== undefined) {
        values = [rawBox.ymin, rawBox.xmin, rawBox.ymax, rawBox.xmax].map(Number);
      }
    }

    if (!values || values.some(v => !Number.isFinite(v))) {
      return null;
    }

    const isRatioScale = this.isNormalizedRatioScale(values);
    const r0 = this.toClampedRatio(values[0], isRatioScale, 0, 1);
    const r1 = this.toClampedRatio(values[1], isRatioScale, 0, 1);
    const r2 = this.toClampedRatio(values[2], isRatioScale, 0, 1);
    const r3 = this.toClampedRatio(values[3], isRatioScale, 0, 1);

    const ymin = Math.min(r0, r2);
    const xmin = Math.min(r1, r3);
    const ymax = Math.max(r0, r2);
    const xmax = Math.max(r1, r3);

    if (xmax - xmin < 0.002 && ymax - ymin < 0.002) {
      return null;
    }

    return [ymin, xmin, ymax, xmax];
  }

  isNormalizedRatioScale(numbers) {
    const valid = numbers.filter(n => Number.isFinite(n));
    if (!valid.length) return false;
    const withinUnit = valid.every(n => n >= 0 && n <= 1);
    const hasFraction = valid.some(n => n > 0 && n < 1);
    return withinUnit && hasFraction;
  }

  isExplicitPointerRequest(userPrompt) {
    const lower = String(userPrompt || "").trim().toLowerCase();
    if (!lower) return false;
    const phrases = [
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
      "mark on screen"
    ];
    return phrases.some(phrase => lower.includes(phrase));
  }

  createAnnotatedPreviewElement(pointerInfo, { isLightbox = false } = {}) {
    const wrap = document.createElement("div");
    wrap.className = isLightbox ? "ai-chat-pointer-preview is-lightbox" : "ai-chat-pointer-preview";

    const img = document.createElement("img");
    img.src = pointerInfo.snapshotDataUrl;
    img.alt = "Captura de tela com indicador visual";
    img.loading = "lazy";
    wrap.appendChild(img);

    if (pointerInfo.baked) {
      return wrap;
    }

    const targets = Array.isArray(pointerInfo?.targets) ? pointerInfo.targets : [];
    targets.forEach((target, idx) => {
      const box = Array.isArray(target?.boxRect) && target.boxRect.length === 4 ? target.boxRect : null;
      if (box) {
        const [ymin, xmin, ymax, xmax] = box;
        const boxEl = document.createElement("span");
        boxEl.className = "ai-chat-pointer-box";
        boxEl.style.left = `${(xmin * 100).toFixed(2)}%`;
        boxEl.style.top = `${(ymin * 100).toFixed(2)}%`;
        boxEl.style.width = `${Math.max(1.2, (xmax - xmin) * 100).toFixed(2)}%`;
        boxEl.style.height = `${Math.max(1.2, (ymax - ymin) * 100).toFixed(2)}%`;
        wrap.appendChild(boxEl);
      }

      const xRatio = Number.isFinite(Number(target?.xRatio)) ? Number(target.xRatio) : null;
      const yRatio = Number.isFinite(Number(target?.yRatio)) ? Number(target.yRatio) : null;
      if (xRatio === null || yRatio === null) return;

      const marker = document.createElement("span");
      marker.className = "ai-chat-pointer-marker";
      marker.style.left = `${(xRatio * 100).toFixed(2)}%`;
      marker.style.top = `${(yRatio * 100).toFixed(2)}%`;
      marker.style.animationDelay = `${idx * 110}ms`;
      marker.innerHTML = `<span class="ai-chat-pointer-marker-pulse"></span><span class="ai-chat-pointer-marker-ring"></span><span class="ai-chat-pointer-marker-dot"></span>`;
      wrap.appendChild(marker);
    });

    return wrap;
  }

  openPointerLightbox(pointerInfo) {
    if (!pointerInfo?.snapshotDataUrl) return;
    document.querySelectorAll(".ai-chat-pointer-lightbox").forEach(el => el.remove());

    const MIN_ZOOM = 1;
    const MAX_ZOOM = 6;
    const state = { scale: 1, tx: 0, ty: 0, dragging: false, startX: 0, startY: 0, origTx: 0, origTy: 0 };

    const backdrop = document.createElement("div");
    backdrop.className = "ai-chat-pointer-lightbox";
    backdrop.setAttribute("role", "dialog");
    backdrop.setAttribute("aria-modal", "true");

    const dialog = document.createElement("div");
    dialog.className = "ai-chat-pointer-lightbox-dialog";

    const toolbar = document.createElement("div");
    toolbar.className = "ai-chat-pointer-lightbox-toolbar";

    const zoomOutBtn = document.createElement("button");
    zoomOutBtn.type = "button";
    zoomOutBtn.className = "ai-chat-pointer-lb-btn";
    zoomOutBtn.title = "Diminuir zoom (-)";
    zoomOutBtn.textContent = "−";

    const zoomLabel = document.createElement("span");
    zoomLabel.className = "ai-chat-pointer-lb-zoom";
    zoomLabel.textContent = "100%";

    const zoomInBtn = document.createElement("button");
    zoomInBtn.type = "button";
    zoomInBtn.className = "ai-chat-pointer-lb-btn";
    zoomInBtn.title = "Aumentar zoom (+)";
    zoomInBtn.textContent = "+";

    const resetBtn = document.createElement("button");
    resetBtn.type = "button";
    resetBtn.className = "ai-chat-pointer-lb-btn is-text";
    resetBtn.title = "Resetar visualização (0)";
    resetBtn.textContent = "Reset";

    const closeBtn = document.createElement("button");
    closeBtn.type = "button";
    closeBtn.className = "ai-chat-pointer-lb-btn is-close";
    closeBtn.setAttribute("aria-label", "Fechar visualização");
    closeBtn.title = "Fechar (Esc)";
    closeBtn.textContent = "×";

    toolbar.append(zoomOutBtn, zoomLabel, zoomInBtn, resetBtn, closeBtn);

    const stage = document.createElement("div");
    stage.className = "ai-chat-pointer-lightbox-stage";

    const canvasWrap = document.createElement("div");
    canvasWrap.className = "ai-chat-pointer-lightbox-canvas";

    const preview = this.createAnnotatedPreviewElement(pointerInfo, { isLightbox: true });
    canvasWrap.appendChild(preview);
    stage.appendChild(canvasWrap);
    dialog.append(toolbar, stage);
    backdrop.appendChild(dialog);

    const applyTransform = () => {
      canvasWrap.style.transform = `translate3d(${state.tx.toFixed(1)}px, ${state.ty.toFixed(1)}px, 0) scale(${state.scale.toFixed(3)})`;
      zoomLabel.textContent = `${Math.round(state.scale * 100)}%`;
      stage.classList.toggle("is-zoomed", state.scale > 1.01);
      stage.classList.toggle("is-dragging", state.dragging);
    };

    const setZoomAroundPoint = (nextScale, clientX, clientY) => {
      const clampedScale = clamp(nextScale, MIN_ZOOM, MAX_ZOOM);
      if (Math.abs(clampedScale - state.scale) < 0.001) return;

      if (clampedScale <= 1.001) {
        state.scale = 1;
        state.tx = 0;
        state.ty = 0;
        applyTransform();
        return;
      }

      const rect = stage.getBoundingClientRect();
      const cx = clientX - (rect.left + rect.width / 2);
      const cy = clientY - (rect.top + rect.height / 2);
      const ratio = clampedScale / state.scale;

      state.tx = cx - (cx - state.tx) * ratio;
      state.ty = cy - (cy - state.ty) * ratio;
      state.scale = clampedScale;
      applyTransform();
    };

    const zoomByFactor = factor => {
      const rect = stage.getBoundingClientRect();
      setZoomAroundPoint(state.scale * factor, rect.left + rect.width / 2, rect.top + rect.height / 2);
    };

    const resetView = () => {
      state.scale = 1;
      state.tx = 0;
      state.ty = 0;
      applyTransform();
    };

    stage.addEventListener("wheel", ev => {
      ev.preventDefault();
      const factor = ev.deltaY < 0 ? 1.18 : 1 / 1.18;
      setZoomAroundPoint(state.scale * factor, ev.clientX, ev.clientY);
    }, { passive: false });

    stage.addEventListener("dblclick", ev => {
      ev.preventDefault();
      if (state.scale > 1.15) {
        resetView();
      } else {
        setZoomAroundPoint(2.5, ev.clientX, ev.clientY);
      }
    });

    stage.addEventListener("pointerdown", ev => {
      if (ev.button !== 0) return;
      ev.preventDefault();
      state.dragging = true;
      state.startX = ev.clientX;
      state.startY = ev.clientY;
      state.origTx = state.tx;
      state.origTy = state.ty;
      stage.setPointerCapture?.(ev.pointerId);
      applyTransform();
    });

    stage.addEventListener("pointermove", ev => {
      if (!state.dragging) return;
      state.tx = state.origTx + (ev.clientX - state.startX);
      state.ty = state.origTy + (ev.clientY - state.startY);
      applyTransform();
    });

    const stopDragging = ev => {
      if (!state.dragging) return;
      state.dragging = false;
      try { stage.releasePointerCapture?.(ev.pointerId); } catch (_) {}
      applyTransform();
    };
    stage.addEventListener("pointerup", stopDragging);
    stage.addEventListener("pointercancel", stopDragging);

    zoomInBtn.addEventListener("click", () => zoomByFactor(1.3));
    zoomOutBtn.addEventListener("click", () => zoomByFactor(1 / 1.3));
    resetBtn.addEventListener("click", resetView);

    const close = () => {
      document.removeEventListener("keydown", onKeyDown);
      backdrop.remove();
    };
    const onKeyDown = ev => {
      if (ev.key === "Escape") close();
      else if (ev.key === "+" || ev.key === "=") zoomByFactor(1.25);
      else if (ev.key === "-" || ev.key === "_") zoomByFactor(1 / 1.25);
      else if (ev.key === "0") resetView();
    };

    closeBtn.addEventListener("click", close);
    backdrop.addEventListener("click", ev => {
      if (ev.target === backdrop) close();
    });
    document.addEventListener("keydown", onKeyDown);
    document.body.appendChild(backdrop);
    applyTransform();
  }

  toClampedRatio(value, isRatioScale, min = 0.002, max = 0.998) {
    const scaled = isRatioScale ? value : value / GEMINI_GRID_SCALE;
    return clamp(scaled, min, max);
  }
}

export const sharedScreenPointerService = new ScreenPointerService();
