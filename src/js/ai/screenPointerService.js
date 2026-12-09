import { invoke as defaultInvoke, clamp } from "../utils/common.js";

const DEFAULT_POINTER_DURATION_MS = 7500;
const MIN_POINTER_DURATION_MS = 3000;
const MAX_POINTER_DURATION_MS = 20000;
const GEMINI_GRID_SCALE = 1000;

export class ScreenPointerService {
  constructor(invokeFn = defaultInvoke) {
    this.invokeFn = invokeFn;
  }

  async pointOnScreen(action) {
    const targets = this.extractTargetsFromAction(action);
    if (!targets.length) {
      throw new Error("Nenhuma coordenada válida fornecida para indicar na tela.");
    }

    const durationMs = this.resolveDurationMs(action?.durationMs);
    await this.dispatchOverlay(targets, durationMs);

    return {
      targets,
      durationMs
    };
  }

  async showBackendTargets(rawBackendTargets, rawDurationMs = DEFAULT_POINTER_DURATION_MS) {
    const targets = (Array.isArray(rawBackendTargets) ? rawBackendTargets : [])
      .map(item => this.normalizeSingleTarget(item))
      .filter(Boolean)
      .slice(0, 8);
    if (!targets.length) return null;

    const durationMs = this.resolveDurationMs(rawDurationMs);
    await this.dispatchOverlay(targets, durationMs);

    return {
      targets,
      durationMs
    };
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
      .slice(0, 8);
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

  toClampedRatio(value, isRatioScale, min = 0.002, max = 0.998) {
    const scaled = isRatioScale ? value : value / GEMINI_GRID_SCALE;
    return clamp(scaled, min, max);
  }
}

export const sharedScreenPointerService = new ScreenPointerService();
