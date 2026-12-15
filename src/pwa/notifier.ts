/** UI side-effects of the PWA plumbing, injected so src/pwa/* stays free of UI code. */
export interface PwaNotifier {
  /** A new version is waiting. `apply` sends SKIP_WAITING and reloads. */
  updateAvailable(apply: () => void): void
  /** iOS kept the old version alive after repeated attempts: ask for a manual relaunch. */
  updateStuck(): void
  /** This launch is running a newer build than the one that requested the update. */
  updated(buildId: string): void
  /** Result of the first standalone `navigator.storage.persist()` request (or a changed result). */
  persistResult(granted: boolean): void
}

export const silentNotifier: PwaNotifier = {
  updateAvailable() {},
  updateStuck() {},
  updated() {},
  persistResult() {},
}
