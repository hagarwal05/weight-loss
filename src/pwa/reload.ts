/** Full page reload, behind a module seam so unit tests can observe it (jsdom can't navigate). */
export function reloadPage(): void {
  window.location.reload()
}
