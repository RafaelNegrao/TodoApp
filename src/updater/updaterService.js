import { getTauriEvent } from "../utils/common.js";

function ipcInvoke(cmd, args) {
  const core = typeof window !== "undefined" ? window.__TAURI__?.core : null;
  if (!core?.invoke) throw new Error("Tauri IPC not available");
  return core.invoke(cmd, args);
}

export function isUpdaterAvailable() {
  return Boolean(typeof window !== "undefined" && window.__TAURI__?.core?.invoke);
}

export async function checkForUpdate() {
  const meta = await ipcInvoke("check_for_update");
  if (!meta) return null;
  return {
    currentVersion: meta.current_version,
    latestVersion: meta.latest_version,
    downloadUrl: meta.download_url,
    assetName: meta.asset_name,
    size: meta.size ?? 0
  };
}

export async function downloadAndApplyUpdate(update, onProgress) {
  const ev = getTauriEvent();
  let unlisten = null;

  if (ev?.listen && onProgress) {
    unlisten = await ev.listen("update-progress", ({ payload }) => {
      if (!payload || !["started", "progress", "finished"].includes(payload.phase)) return;
      onProgress({
        phase: payload.phase,
        downloaded: payload.downloaded ?? 0,
        total: payload.total ?? 0
      });
    });
  }

  try {
    await ipcInvoke("download_and_apply_update", {
      info: {
        current_version: update.currentVersion,
        latest_version: update.latestVersion,
        download_url: update.downloadUrl,
        asset_name: update.assetName,
        size: update.size ?? 0
      }
    });
  } finally {
    if (typeof unlisten === "function") {
      try {
        unlisten();
      } catch {}
    }
  }
}
