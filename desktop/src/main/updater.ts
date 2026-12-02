/**
 * Electron wiring for updates: the state machine lives in shared/update-machine.ts so
 * it can be tested without Electron; this file only connects it to electron-updater.
 */
import { app } from "electron";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { UpdateMachine, type UpdateState } from "../shared/update-machine.ts";

export type ElectronUpdater = {
  autoDownload: boolean;
  autoInstallOnAppQuit: boolean;
  checkForUpdates: () => Promise<unknown>;
  downloadUpdate: () => Promise<unknown>;
  quitAndInstall: (isSilent?: boolean, isForceRunAfter?: boolean) => void;
  on: (event: string, listener: (...args: any[]) => void) => void;
  off?: (event: string, listener: (...args: any[]) => void) => void;
};

/** Portable builds have no installation to replace, so the updater is off. */
export function updaterEnabled(): boolean {
  if (!app.isPackaged) return false;
  return existsSync(join(process.resourcesPath, "app-update.yml"));
}

/** Connect electron-updater to the machine. Never downloads on its own. */
export function attachUpdater(machine: UpdateMachine, updater: ElectronUpdater): () => void {
  updater.autoDownload = false;
  updater.autoInstallOnAppQuit = false;
  const onProgress = (info: { percent?: number }) => { machine.progress(Number(info.percent ?? 0)); };
  const onDownloaded = (info: { version?: string }) => { machine.downloaded(info.version); };
  const onError = (error: Error) => {
    const phase = machine.get().phase;
    if (phase === "downloading") machine.downloadFailed(error.message);
    else if (phase === "available" || phase === "checking") machine.checkFailed(error.message);
    else if (phase === "installing") machine.installFailed(error.message);
  };
  updater.on("download-progress", onProgress);
  updater.on("update-downloaded", onDownloaded);
  updater.on("error", onError);
  return () => {
    updater.off?.("download-progress", onProgress);
    updater.off?.("update-downloaded", onDownloaded);
    updater.off?.("error", onError);
  };
}

export async function checkNow(machine: UpdateMachine, updater: ElectronUpdater): Promise<UpdateState> {
  const before = machine.get();
  if (before.phase === "disabled") return before;
  machine.checkStarted();
  try {
    const result = (await updater.checkForUpdates()) as { updateInfo?: { version?: string } } | undefined;
    const version = result?.updateInfo?.version;
    if (version && version !== machine.get().current) return machine.checkFound(version);
    return machine.checkFinished();
  } catch (error) {
    return machine.checkFailed(error instanceof Error ? error.message : String(error));
  }
}

export async function downloadNow(machine: UpdateMachine, updater: ElectronUpdater): Promise<UpdateState> {
  machine.downloadStarted();
  try {
    await updater.downloadUpdate();
    return machine.get();
  } catch (error) {
    return machine.downloadFailed(error instanceof Error ? error.message : String(error));
  }
}

export function installNow(machine: UpdateMachine, updater: ElectronUpdater): UpdateState {
  machine.installing();
  try {
    updater.quitAndInstall(false, true);
    return machine.get();
  } catch (error) {
    return machine.installFailed(error instanceof Error ? error.message : String(error));
  }
}
