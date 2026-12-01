import { invoke, clamp } from "../utils/common.js";
import { appPersistence } from "../intelligence/persistenceService.js";
import { AlarmSoundPlayer, ALARM_SOUND_KEY, getSelectedAlarmSound } from "../intelligence/reminderService.js";
import {
  AI_ICON_STYLE_KEY,
  AI_ICON_COLOR_KEY,
  AI_ICON_STYLES,
  DEFAULT_AI_ICON_STYLE,
  DEFAULT_AI_ICON_COLOR,
  getSelectedAiIconStyle,
  getSelectedAiIconColor
} from "../grokDodecahedronLoader.js";

export const SETTINGS_KEYS = Object.freeze({
  LINK_STYLE: "todocompanion.settings.linkStyle",
  LINK_ARROWS: "todocompanion.settings.linkArrows",
  THEME: "todocompanion.settings.theme",
  CARD_FONT_SIZE: "todocompanion.settings.cardFontSize",
  TRANSLATOR_MODE: "todocompanion.settings.translatorMode",
  OPERATOR_PROFILE: "todocompanion.settings.aiOperatorProfile",
  SCREEN_SHARE_PROTECTION: "todocompanion.settings.hideFromScreenShare",
  TASKS_STATUS_FILTER: "todocompanion.settings.tasksStatusFilter",
  LIVE_COACH_MODE: "todocompanion.settings.liveCoachMode",
  LIVE_COACH_OUTPUT_MODE: "todocompanion.settings.liveCoachOutputMode"
});

const OPERATOR_PROFILE_MAX_LEN = 100;
const THEMES = ["claude-dark", "light-claude", "dracula"];
const DEFAULT_THEME = "claude-dark";
const MIN_CARD_FONT_SIZE = 10;
const MAX_CARD_FONT_SIZE = 36;
const DEFAULT_CARD_FONT_SIZE = 14;

export const sharedAlarmSoundPlayer = new AlarmSoundPlayer();

const $ = sel => (typeof document !== "undefined" ? document.querySelector(sel) : null);

function readLocal(key) {
  try {
    return typeof localStorage !== "undefined" ? localStorage.getItem(key) : null;
  } catch (_) {
    return null;
  }
}

function writeSetting(key, value) {
  appPersistence.saveSetting(key, String(value));
}

export function currentTheme() {
  const stored = readLocal(SETTINGS_KEYS.THEME);
  return THEMES.includes(stored) ? stored : DEFAULT_THEME;
}

export function applyTheme(theme) {
  if (typeof document === "undefined") return;
  if (theme === DEFAULT_THEME) delete document.documentElement.dataset.theme;
  else document.documentElement.dataset.theme = theme;
}

function parseCardFontSize(val) {
  const num = parseInt(val, 10);
  return Number.isNaN(num) ? DEFAULT_CARD_FONT_SIZE : clamp(num, MIN_CARD_FONT_SIZE, MAX_CARD_FONT_SIZE);
}

export function currentCardFontSize() {
  const stored = readLocal(SETTINGS_KEYS.CARD_FONT_SIZE);
  return stored !== null ? parseCardFontSize(stored) : DEFAULT_CARD_FONT_SIZE;
}

export function getAppSettingsSnapshot() {
  return {
    operatorProfile: readLocal(SETTINGS_KEYS.OPERATOR_PROFILE) || "",
    settings: {
      theme: currentTheme(),
      cardFontSize: currentCardFontSize(),
      linkStyle: readLocal(SETTINGS_KEYS.LINK_STYLE) || "orthogonal",
      linkArrows: readLocal(SETTINGS_KEYS.LINK_ARROWS) !== "false",
      translatorMode: readLocal(SETTINGS_KEYS.TRANSLATOR_MODE) || "manual"
    }
  };
}

function currentScreenShareProtection() {
  return readLocal(SETTINGS_KEYS.SCREEN_SHARE_PROTECTION) === "true";
}

async function applyScreenShareProtection(enabled) {
  if (!invoke) return;
  try {
    await invoke("set_screen_share_protection", { enabled: Boolean(enabled) });
  } catch (err) {
    console.warn("[settings] set_screen_share_protection failed", err);
  }
}

export function applySettingsUpdates(updates = {}) {
  if (updates.theme && THEMES.includes(updates.theme)) {
    writeSetting(SETTINGS_KEYS.THEME, updates.theme);
    applyTheme(updates.theme);
  }
  if (updates.cardFontSize) {
    const sz = parseCardFontSize(updates.cardFontSize);
    writeSetting(SETTINGS_KEYS.CARD_FONT_SIZE, sz);
    if (typeof document !== "undefined") {
      document.documentElement.style.setProperty("--card-font-size", `${sz}px`);
      const valEl = $("#settingsCardFontSizeValue");
      if (valEl) valEl.textContent = `${sz}px`;
    }
    if (typeof window !== "undefined") {
      window.dispatchEvent(new CustomEvent("app:card-font-size-changed", { detail: { fontSize: sz } }));
    }
  }
  if (updates.linkStyle === "orthogonal" || updates.linkStyle === "bezier") {
    writeSetting(SETTINGS_KEYS.LINK_STYLE, updates.linkStyle);
    if (typeof window !== "undefined") window.dispatchEvent(new CustomEvent("app:link-style-changed"));
  }
  if (typeof updates.linkArrows === "boolean") {
    writeSetting(SETTINGS_KEYS.LINK_ARROWS, updates.linkArrows);
    if (typeof window !== "undefined") window.dispatchEvent(new CustomEvent("app:link-style-changed"));
  }
  if (updates.translatorMode === "auto" || updates.translatorMode === "manual") {
    writeSetting(SETTINGS_KEYS.TRANSLATOR_MODE, updates.translatorMode);
    if (typeof window !== "undefined") window.dispatchEvent(new CustomEvent("app:translator-mode-changed"));
  }
  if (updates.aiIconStyle && AI_ICON_STYLES.includes(updates.aiIconStyle)) {
    writeSetting(AI_ICON_STYLE_KEY, updates.aiIconStyle);
    if (typeof window !== "undefined") {
      window.dispatchEvent(new CustomEvent("app:ai-icon-style-changed", { detail: { style: updates.aiIconStyle } }));
    }
  }
  if (updates.aiIconColor && /^#[0-9a-f]{6}$/i.test(String(updates.aiIconColor))) {
    const color = String(updates.aiIconColor);
    writeSetting(AI_ICON_COLOR_KEY, color);
    if (typeof window !== "undefined") {
      window.dispatchEvent(new CustomEvent("app:ai-icon-style-changed", { detail: { color } }));
    }
  }
  if (updates.alarmSound) {
    writeSetting(ALARM_SOUND_KEY, String(updates.alarmSound));
  }
  if (typeof updates.screenShareProtection === "boolean") {
    writeSetting(SETTINGS_KEYS.SCREEN_SHARE_PROTECTION, updates.screenShareProtection);
    applyScreenShareProtection(updates.screenShareProtection);
  }
}

export function initSettings() {
  const modal = $("#settingsModal");
  if (!modal) return;

  const openButton = $("#openSettingsButton");
  const closeIcon = $("#settingsCloseIcon");
  const versionEl = $("#settingsVersionValue");
  const autostartInput = $("#settingsAutostartInput");
  const screenShareProtectionInput = $("#settingsScreenShareProtectionInput");
  const linkStyleInput = $("#settingsLinkStyleInput");
  const linkArrowsInput = $("#settingsLinkArrowsInput");
  const themeInput = $("#settingsThemeInput");
  const cardFontSizeInput = $("#settingsCardFontSizeInput");
  const cardFontSizeValue = $("#settingsCardFontSizeValue");
  const translatorAutoInput = $("#settingsTranslatorAutoInput");
  const operatorProfileInput = $("#settingsOperatorProfileInput");
  const operatorProfileCount = $("#settingsOperatorProfileCount");
  const checkUpdateButton = $("#settingsCheckUpdateButton");
  const updateStatusEl = $("#settingsUpdateStatus");
  const alarmSoundInput = $("#settingsAlarmSoundInput");
  const alarmSoundTestBtn = $("#settingsAlarmSoundTestBtn");
  const aiIconStyleInput = $("#settingsAiIconStyleInput");
  const aiIconColorRow = $("#settingsAiIconColorRow");
  const aiIconColorPicker = $("#settingsAiIconColorPicker");

  let autostartBusy = false;

  const applyCardFontSizeUi = fontSize => {
    const size = parseCardFontSize(fontSize);
    document.documentElement.style.setProperty("--card-font-size", `${size}px`);
    if (cardFontSizeValue) cardFontSizeValue.textContent = `${size}px`;
  };

  const syncOperatorProfileCount = len => {
    if (operatorProfileCount) {
      operatorProfileCount.textContent = `${clamp(len, 0, OPERATOR_PROFILE_MAX_LEN)}/${OPERATOR_PROFILE_MAX_LEN}`;
    }
  };

  const syncAiIconSettingsUi = () => {
    const style = getSelectedAiIconStyle();
    const color = getSelectedAiIconColor();
    if (aiIconStyleInput) aiIconStyleInput.value = style;
    if (aiIconColorRow) aiIconColorRow.hidden = style !== "flat-eyes";
    aiIconColorPicker?.querySelectorAll(".settings-icon-color-btn").forEach(btn => {
      const isSelected = String(btn.dataset.iconColor || "").toLowerCase() === color.toLowerCase();
      btn.classList.toggle("active", isSelected);
      btn.setAttribute("aria-checked", String(isSelected));
    });
  };

  const close = () => {
    modal.hidden = true;
  };

  const loadSettings = async () => {
    if (versionEl) versionEl.textContent = "—";
    if (autostartInput) {
      autostartInput.checked = false;
      autostartInput.disabled = true;
    }
    if (linkStyleInput) linkStyleInput.checked = readLocal(SETTINGS_KEYS.LINK_STYLE) !== "bezier";
    if (linkArrowsInput) linkArrowsInput.checked = readLocal(SETTINGS_KEYS.LINK_ARROWS) !== "false";
    if (themeInput) themeInput.value = currentTheme();
    if (cardFontSizeInput) {
      const size = currentCardFontSize();
      cardFontSizeInput.value = String(size);
      if (cardFontSizeValue) cardFontSizeValue.textContent = `${size}px`;
    }
    if (translatorAutoInput) translatorAutoInput.checked = readLocal(SETTINGS_KEYS.TRANSLATOR_MODE) === "auto";
    if (operatorProfileInput) {
      const saved = (readLocal(SETTINGS_KEYS.OPERATOR_PROFILE) || "").slice(0, OPERATOR_PROFILE_MAX_LEN);
      operatorProfileInput.value = saved;
      syncOperatorProfileCount(saved.length);
    }
    if (screenShareProtectionInput) screenShareProtectionInput.checked = currentScreenShareProtection();
    if (alarmSoundInput) alarmSoundInput.value = getSelectedAlarmSound();
    syncAiIconSettingsUi();

    if (!invoke) return;

    try {
      const version = await invoke("get_app_version");
      if (versionEl) versionEl.textContent = version || "—";
    } catch (err) {
      console.warn("[settings] get_app_version failed", err);
    }

    try {
      const enabled = Boolean(await invoke("get_autostart_enabled"));
      if (autostartInput) {
        autostartInput.checked = enabled;
        autostartInput.disabled = false;
      }
    } catch (err) {
      console.warn("[settings] get_autostart_enabled failed", err);
    }
  };

  const open = () => {
    modal.hidden = false;
    loadSettings().catch(err => console.warn("[settings] load failed", err));
  };

  const setUpdateStatus = (text, tone = "", detail = "") => {
    if (!updateStatusEl) return;
    updateStatusEl.textContent = text;
    updateStatusEl.title = detail || "";
    updateStatusEl.classList.remove("status-ok", "status-error");
    if (tone) updateStatusEl.classList.add(tone);
  };

  openButton?.addEventListener("click", open);
  closeIcon?.addEventListener("click", close);
  modal.addEventListener("pointerdown", e => {
    if (e.target === modal) close();
  });

  autostartInput?.addEventListener("change", async e => {
    if (!invoke || autostartBusy) return;
    const checkbox = e.target;
    const desired = checkbox.checked;
    autostartBusy = true;
    checkbox.disabled = true;
    try {
      await invoke("set_autostart_enabled", { enabled: desired });
    } catch (err) {
      console.warn("[settings] set_autostart_enabled failed", err);
      checkbox.checked = !desired;
    } finally {
      autostartBusy = false;
      checkbox.disabled = false;
    }
  });

  screenShareProtectionInput?.addEventListener("change", async e => {
    const checkbox = e.target;
    const desired = Boolean(checkbox.checked);
    checkbox.disabled = true;
    try {
      if (invoke) await invoke("set_screen_share_protection", { enabled: desired });
      writeSetting(SETTINGS_KEYS.SCREEN_SHARE_PROTECTION, desired);
    } catch (err) {
      console.warn("[settings] set_screen_share_protection failed", err);
      checkbox.checked = !desired;
    } finally {
      checkbox.disabled = false;
    }
  });

  linkStyleInput?.addEventListener("change", e =>
    applySettingsUpdates({ linkStyle: e.target.checked ? "orthogonal" : "bezier" })
  );
  linkArrowsInput?.addEventListener("change", e =>
    applySettingsUpdates({ linkArrows: e.target.checked })
  );
  themeInput?.addEventListener("change", e =>
    applySettingsUpdates({ theme: THEMES.includes(e.target.value) ? e.target.value : DEFAULT_THEME })
  );

  const onFontSizeEvent = e => {
    const rawValue = e.target.value;
    if (!rawValue && e.type === "input") return;
    const size = parseCardFontSize(rawValue);
    if (e.type === "change") e.target.value = size;
    applySettingsUpdates({ cardFontSize: size });
  };
  cardFontSizeInput?.addEventListener("change", onFontSizeEvent);
  cardFontSizeInput?.addEventListener("input", onFontSizeEvent);

  translatorAutoInput?.addEventListener("change", e =>
    applySettingsUpdates({ translatorMode: e.target.checked ? "auto" : "manual" })
  );

  const persistOperatorProfile = e => {
    const raw = String(e.target.value || "").slice(0, OPERATOR_PROFILE_MAX_LEN);
    if (e.target.value !== raw) e.target.value = raw;
    writeSetting(SETTINGS_KEYS.OPERATOR_PROFILE, raw.trim());
    syncOperatorProfileCount(raw.length);
  };
  operatorProfileInput?.addEventListener("input", persistOperatorProfile);
  operatorProfileInput?.addEventListener("change", persistOperatorProfile);

  alarmSoundInput?.addEventListener("change", e => {
    const val = String(e.target.value || "classic");
    writeSetting(ALARM_SOUND_KEY, val);
    sharedAlarmSoundPlayer.playChime(true, val);
  });
  alarmSoundTestBtn?.addEventListener("click", () => {
    sharedAlarmSoundPlayer.playChime(true, alarmSoundInput?.value || getSelectedAlarmSound());
  });

  aiIconStyleInput?.addEventListener("change", e => {
    const style = AI_ICON_STYLES.includes(e.target.value) ? e.target.value : DEFAULT_AI_ICON_STYLE;
    applySettingsUpdates({ aiIconStyle: style });
    syncAiIconSettingsUi();
  });
  aiIconColorPicker?.addEventListener("click", e => {
    const btn = e.target.closest(".settings-icon-color-btn");
    if (!btn) return;
    const clean = /^#[0-9a-f]{6}$/i.test(String(btn.dataset.iconColor || ""))
      ? String(btn.dataset.iconColor)
      : DEFAULT_AI_ICON_COLOR;
    applySettingsUpdates({ aiIconColor: clean });
    syncAiIconSettingsUi();
  });

  checkUpdateButton?.addEventListener("click", async () => {
    if (checkUpdateButton.disabled) return;
    checkUpdateButton.disabled = true;
    checkUpdateButton.textContent = "Verificando...";
    setUpdateStatus("Consultando o GitHub...");
    try {
      const { runUpdaterFlow } = await import("../updater/index.js");
      const result = await runUpdaterFlow({ manual: true, onBeforeModal: close });
      if (result?.status === "up-to-date") setUpdateStatus("Você já está na versão mais recente ✓", "status-ok");
      else if (result?.status === "declined") setUpdateStatus(`Nova versão v${result.version} disponível`, "status-ok");
      else if (result?.status === "unavailable") setUpdateStatus("Verificação disponível apenas no app instalado");
      else if (result?.status === "error") setUpdateStatus("Não foi possível verificar agora", "status-error", result.error || "");
      else setUpdateStatus("Verifica automaticamente ao abrir o app");
    } catch (err) {
      console.warn("[settings] manual update check failed", err);
      setUpdateStatus("Não foi possível verificar agora", "status-error", String(err?.message || err));
    } finally {
      checkUpdateButton.disabled = false;
      checkUpdateButton.textContent = "Verificar agora";
    }
  });

  modal.querySelectorAll("[data-settings-tab]").forEach(btn => {
    btn.addEventListener("click", () => {
      const tabName = btn.dataset.settingsTab;
      modal.querySelectorAll("[data-settings-tab]").forEach(b => {
        const isActive = b.dataset.settingsTab === tabName;
        b.classList.toggle("active", isActive);
        b.setAttribute("aria-selected", String(isActive));
      });
      modal.querySelectorAll("[data-settings-pane]").forEach(pane => {
        const isActive = pane.dataset.settingsPane === tabName;
        pane.hidden = !isActive;
        pane.classList.toggle("active", isActive);
      });
    });
  });

  applyTheme(currentTheme());
  applyCardFontSizeUi(currentCardFontSize());
  applyScreenShareProtection(currentScreenShareProtection());

  appPersistence.hydrateSettingsFromDb([
    ...Object.values(SETTINGS_KEYS),
    ALARM_SOUND_KEY,
    AI_ICON_STYLE_KEY,
    AI_ICON_COLOR_KEY
  ]).then(() => {
    applyTheme(currentTheme());
    applyCardFontSizeUi(currentCardFontSize());
    applyScreenShareProtection(currentScreenShareProtection());
    syncAiIconSettingsUi();
  }).catch(() => {});

  window.addEventListener("keydown", e => {
    if (e.key === "Escape" && !modal.hidden) close();
  });
}
