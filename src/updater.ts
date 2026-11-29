import { check } from "@tauri-apps/plugin-updater";
import { relaunch } from "@tauri-apps/plugin-process";
import { useStore } from "./store";

export async function checkForUpdate(manual = false) {
  const s = useStore.getState();
  let update;
  try {
    update = await check();
  } catch (e) {
    if (manual) s.toast("error", `Update-Check fehlgeschlagen: ${e}`);
    return;
  }
  if (!update) {
    if (manual) s.toast("info", "Du hast schon die neueste Version");
    return;
  }

  const open = useStore.getState().tabs.length;
  const ok = await s.confirm({
    title: `iPxSSH ${update.version} ist da`,
    message:
      (update.body?.trim() ? update.body.trim() + "\n\n" : "") +
      (open ? `Offene Verbindungen (${open}) werden dabei getrennt.` : "Die App startet danach neu."),
    confirmText: "Jetzt updaten",
  });
  if (!ok) return;

  s.toast("info", "Update wird geladen…");
  try {
    await update.downloadAndInstall();
    await relaunch();
  } catch (e) {
    s.toast("error", `Update fehlgeschlagen: ${e}`);
  }
}
