/* ==========================================================================
   CRYSTAL 1.5 — Gemeinsame Marke & Druck-Tokens für eigenständige Dokumente

   Reines ESM-Modul ohne Node-/Browser-Abhängigkeiten (läuft in Node, Vite und
   Vitest). Das eingebettete Logo ist byte-identisch zu
   public/marke/centric15-logo.svg (Base64 als data:-URI, keine Netzabrufe,
   keine SVG-ID-Kollisionen, keine Hex-Literale in der SVG-Zeichenkette).
   ========================================================================== */

/** Restriktive CSP für eingebettete HTML-Druckseiten (keine Skripte, kein Netz). */
export const CRYSTAL_DRUCK_CSP = "default-src 'none'; style-src 'unsafe-inline'; img-src data:";

/** Verschärfte CSP für herunterladbare/per API gelieferte Rechnungs- und Angebotsseiten. */
export const CRYSTAL_DRUCK_CSP_STRENG =
  "default-src 'none'; style-src 'unsafe-inline'; img-src data:; base-uri 'none'; form-action 'none'";

/** Geist zuerst, mit ruhigen System-Rückfällen (kein Instrument Sans). */
export const CRYSTAL_DRUCK_FONT =
  "Geist, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, system-ui, sans-serif";

/** Schriftstapel für Word-kompatible HTML-.doc-Ausgaben. */
export const CRYSTAL_WORD_FONT = "Geist, 'Segoe UI', Calibri, Arial, sans-serif";

/** Kanonisches Crystal-1.5-Logo (public/marke/centric15-logo.svg, 410×100) als data:-URI. */
export const CRYSTAL_LOGO_DATA_URI =
  "data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHdpZHRoPSI0MTAiIGhlaWdodD0iMTAwIiB2aWV3Qm94PSIwIDAgNDEwIDEwMCI+PGRlZnM+CjxsaW5lYXJHcmFkaWVudCBpZD0iY29wcGVyIiB4MT0iMC4xMyIgeTE9IjAiIHgyPSIuOCIgeTI9IjEiPgogPHN0b3Agc3RvcC1jb2xvcj0iI2ZmYWM3OCIvPjxzdG9wIG9mZnNldD0iLjIzIiBzdG9wLWNvbG9yPSIjY2U1NDIxIi8+PHN0b3Agb2Zmc2V0PSIuNTUiIHN0b3AtY29sb3I9IiM4MTJjMTIiLz48c3RvcCBvZmZzZXQ9Ii44MyIgc3RvcC1jb2xvcj0iIzQ4MTkwZSIvPjxzdG9wIG9mZnNldD0iMSIgc3RvcC1jb2xvcj0iI2ExNDAxMCIvPgo8L2xpbmVhckdyYWRpZW50Pgo8cmFkaWFsR3JhZGllbnQgaWQ9ImNvcmUiIGN4PSIuNjIiIGN5PSIuNTEiIHI9Ii41NSI+PHN0b3Agc3RvcC1jb2xvcj0iIzM4MTIwNyIgc3RvcC1vcGFjaXR5PSIuODUiLz48c3RvcCBvZmZzZXQ9Ii44MiIgc3RvcC1jb2xvcj0iIzU3MWEwYiIgc3RvcC1vcGFjaXR5PSIuMTQiLz48c3RvcCBvZmZzZXQ9IjEiIHN0b3AtY29sb3I9IiNmZmIzNjAiIHN0b3Atb3BhY2l0eT0iLjI2Ii8+PC9yYWRpYWxHcmFkaWVudD4KPGxpbmVhckdyYWRpZW50IGlkPSJlZGdlIiB4Mj0iLjQiIHkyPSIxIj48c3RvcCBzdG9wLWNvbG9yPSIjZmZmIi8+PHN0b3Agb2Zmc2V0PSIuMTciIHN0b3AtY29sb3I9IiNmZmRmYjQiLz48c3RvcCBvZmZzZXQ9Ii41MyIgc3RvcC1jb2xvcj0iI2ZmYjU4OSIgc3RvcC1vcGFjaXR5PSIuNDIiLz48c3RvcCBvZmZzZXQ9Ii44NyIgc3RvcC1jb2xvcj0iI2ZmYzU4OSIvPjxzdG9wIG9mZnNldD0iMSIgc3RvcC1jb2xvcj0iI2ZmZWJiYyIvPjwvbGluZWFyR3JhZGllbnQ+CjxsaW5lYXJHcmFkaWVudCBpZD0iZ2xpbnQiIHgyPSIuMyIgeTI9IjEiPjxzdG9wIHN0b3AtY29sb3I9IiNmZmYiIHN0b3Atb3BhY2l0eT0iLjU1Ii8+PHN0b3Agb2Zmc2V0PSIuNiIgc3RvcC1jb2xvcj0iI2ZmZjJkZSIgc3RvcC1vcGFjaXR5PSIuMDkiLz48c3RvcCBvZmZzZXQ9IjEiIHN0b3AtY29sb3I9IiNmZmYiIHN0b3Atb3BhY2l0eT0iMCIvPjwvbGluZWFyR3JhZGllbnQ+CjxsaW5lYXJHcmFkaWVudCBpZD0iaXZvcnkiIHgyPSIuMzUiIHkyPSIxIj48c3RvcCBzdG9wLWNvbG9yPSIjZmZmIi8+PHN0b3Agb2Zmc2V0PSIuNjgiIHN0b3AtY29sb3I9IiNmZmY0ZTIiLz48c3RvcCBvZmZzZXQ9IjEiIHN0b3AtY29sb3I9IiNmZmRmYjciLz48L2xpbmVhckdyYWRpZW50Pgo8cmFkaWFsR3JhZGllbnQgaWQ9InN1biIgY3g9Ii4zIiBjeT0iLjIzIiByPSIuOCI+PHN0b3Agc3RvcC1jb2xvcj0iI2ZmZjRjOSIvPjxzdG9wIG9mZnNldD0iLjQiIHN0b3AtY29sb3I9IiNmZmNlNzQiLz48c3RvcCBvZmZzZXQ9IjEiIHN0b3AtY29sb3I9IiNmZjg0MmMiLz48L3JhZGlhbEdyYWRpZW50Pgo8cGF0aCBpZD0idGlsZSIgZD0iTTUwIDEuNUM5IDEuNSAxLjUgOSAxLjUgNTBTOSA5OC41IDUwIDk4LjUgOTguNSA5MSA5OC41IDUwIDkxIDEuNSA1MCAxLjVaIi8+CjwvZGVmcz4KPHVzZSBocmVmPSIjdGlsZSIgZmlsbD0idXJsKCNjb3BwZXIpIiBmaWxsLW9wYWNpdHk9Ii45NiIvPgo8dXNlIGhyZWY9IiN0aWxlIiBmaWxsPSJ1cmwoI2NvcmUpIiBzdHJva2U9InVybCgjZWRnZSkiIHN0cm9rZS13aWR0aD0iMi40Ii8+CjxwYXRoIGQ9Ik01IDQ1QzUgMTEgMTEgNSA1MCA1UTgzIDUgOTEgMjBDNTggMTIgMzIgNDEgNSA0NSIgZmlsbD0idXJsKCNnbGludCkiLz4KPHBhdGggZD0iTTExIDgxQzI0IDEwMiA4NyAxMDEgOTMgNzNDODUgOTQgMzIgMTAxIDExIDgxIiBmaWxsPSIjZmZiNTYzIiBvcGFjaXR5PSIuNjUiLz4KPHBhdGggZD0iTTEwIDIzUTE0IDUgNDYgNVExNiAzIDEwIDIzIiBmaWxsPSJ3aGl0ZSIvPjxwYXRoIGQ9Ik02Ni43IDM2LjYgQTIwLjUgMjAuNSAwIDEgMCA2Ni43IDYzLjQiIHN0cm9rZT0idXJsKCNpdm9yeSkiIGZpbGw9Im5vbmUiIHN0cm9rZS13aWR0aD0iMTAuNCIgc3Ryb2tlLWxpbmVjYXA9InJvdW5kIi8+PGNpcmNsZSBjeD0iNjkiIGN5PSI1MCIgcj0iNS4xIiBmaWxsPSJ1cmwoI3N1bikiLz48ZyB0cmFuc2Zvcm09InRyYW5zbGF0ZSgxMjcuNSAyOSkiPjxwYXRoIGQ9Ik03ODUgLTIwUTU4OCAtMjAgNDMzLjAgNzAuNVEyNzggMTYxIDE4OC41IDMzMi4wUTk5IDUwMyA5OSA3NDRROTkgOTg2IDE4OS4wIDExNTcuNVEyNzkgMTMyOSA0MzQuNSAxNDE5LjVRNTkwIDE1MTAgNzg1IDE1MTBROTEwIDE1MTAgMTAxOC4wIDE0NzUuMFExMTI2IDE0NDAgMTIxMC4wIDEzNzIuNVExMjk0IDEzMDUgMTM0OC41IDEyMDguMFExNDAzIDExMTEgMTQyMCA5ODdIMTEzMVExMTE5IDEwNTEgMTA4OS41IDExMDAuNVExMDYwIDExNTAgMTAxNS4wIDExODQuNVE5NzAgMTIxOSA5MTMuMCAxMjM3LjBRODU2IDEyNTUgNzkxIDEyNTVRNjcyIDEyNTUgNTgwLjUgMTE5NS4wUTQ4OSAxMTM1IDQzOC41IDEwMjEuNVEzODggOTA4IDM4OCA3NDRRMzg4IDU3OCA0MzkuNSA0NjQuNVE0OTEgMzUxIDU4MS41IDI5My4wUTY3MiAyMzUgNzkwIDIzNVE4NTUgMjM1IDkxMS41IDI1My4wUTk2OCAyNzEgMTAxMy41IDMwNS41UTEwNTkgMzQwIDEwODkuNSAzODkuNVExMTIwIDQzOSAxMTMyIDUwM0gxNDIxUTE0MDcgMzk3IDEzNTcuNSAzMDMuMFExMzA4IDIwOSAxMjI1LjUgMTM2LjBRMTE0MyA2MyAxMDMyLjUgMjEuNVE5MjIgLTIwIDc4NSAtMjBaIiBmaWxsPSIjMzExNzBmIiB0cmFuc2Zvcm09InRyYW5zbGF0ZSgwLjAwMDAsNDIpIHNjYWxlKDAuMDI4MTg3OTIsLTAuMDI4MTg3OTIpIi8+PHBhdGggZD0iTTE0MiAwVjE0OTBIMTEyNVYxMjUxSDQyOVY4NzBIMTA3M1Y2MzVINDI5VjIzOUgxMTI4VjBaIiBmaWxsPSIjMzExNzBmIiB0cmFuc2Zvcm09InRyYW5zbGF0ZSg0NC41MjAxLDQyKSBzY2FsZSgwLjAyODE4NzkyLC0wLjAyODE4NzkyKSIvPjxwYXRoIGQ9Ik0xNDIgMFYxNDkwSDQ2M0w5NTYgNzAzUTk5MCA2NDggMTAyNy4wIDU4Mi4wUTEwNjQgNTE2IDExMDIuNSA0MzQuNVExMTQxIDM1MyAxMTc5IDI1M0gxMTQ5UTExNDIgMzM2IDExMzYuMCA0MjcuNVExMTMwIDUxOSAxMTI3LjAgNjAxLjVRMTEyNCA2ODQgMTEyNCA3NDJWMTQ5MEgxNDE2VjBIMTA5M0w2NDcgNzExUTYwMiA3ODUgNTYyLjAgODU2LjBRNTIyIDkyNyA0NzguMCAxMDE0LjVRNDM0IDExMDIgMzcyIDEyMjRINDEwUTQxNyAxMTE2IDQyMi41IDEwMTcuNVE0MjggOTE5IDQzMS4wIDg0MC41UTQzNCA3NjIgNDM0IDcxMlYwWiIgZmlsbD0iIzMxMTcwZiIgdHJhbnNmb3JtPSJ0cmFuc2xhdGUoODEuNDI5NSw0Mikgc2NhbGUoMC4wMjgxODc5MiwtMC4wMjgxODc5MikiLz48cGF0aCBkPSJNNzkgMTI1MVYxNDkwSDEyODFWMTI1MUg4MjRWMEg1MzdWMTI1MVoiIGZpbGw9IiMzMTE3MGYiIHRyYW5zZm9ybT0idHJhbnNsYXRlKDEyNy4yNDYzLDQyKSBzY2FsZSgwLjAyODE4NzkyLC0wLjAyODE4NzkyKSIvPjxwYXRoIGQ9Ik0xNDIgMFYxNDkwSDcxMlE4ODIgMTQ5MCAxMDAwLjAgMTQzMC4wUTExMTggMTM3MCAxMTc5LjAgMTI2Mi4wUTEyNDAgMTE1NCAxMjQwIDEwMDlRMTI0MCA4NjQgMTE3OC4wIDc1OC41UTExMTYgNjUzIDk5Ny4wIDU5Ni4wUTg3OCA1MzkgNzA2IDUzOUgzMTBWNzc0SDY2NFE3NjEgNzc0IDgyMy41IDgwMS4wUTg4NiA4MjggOTE2LjAgODgwLjVROTQ2IDkzMyA5NDYgMTAwOVE5NDYgMTA4NyA5MTYuMCAxMTQxLjBRODg2IDExOTUgODIzLjUgMTIyMy41UTc2MSAxMjUyIDY2MyAxMjUySDQyOVYwWk05NzYgMCA2MTQgNjc3SDkyNUwxMjk1IDBaIiBmaWxsPSIjMzExNzBmIiB0cmFuc2Zvcm09InRyYW5zbGF0ZSgxNjcuNDgxOSw0Mikgc2NhbGUoMC4wMjgxODc5MiwtMC4wMjgxODc5MikiLz48cGF0aCBkPSJNNDI5IDE0OTBWMEgxNDJWMTQ5MFoiIGZpbGw9IiMzMTE3MGYiIHRyYW5zZm9ybT0idHJhbnNsYXRlKDIwNy4xODE5LDQyKSBzY2FsZSgwLjAyODE4NzkyLC0wLjAyODE4NzkyKSIvPjxwYXRoIGQ9Ik03ODUgLTIwUTU4OCAtMjAgNDMzLjAgNzAuNVEyNzggMTYxIDE4OC41IDMzMi4wUTk5IDUwMyA5OSA3NDRROTkgOTg2IDE4OS4wIDExNTcuNVEyNzkgMTMyOSA0MzQuNSAxNDE5LjVRNTkwIDE1MTAgNzg1IDE1MTBROTEwIDE1MTAgMTAxOC4wIDE0NzUuMFExMTI2IDE0NDAgMTIxMC4wIDEzNzIuNVExMjk0IDEzMDUgMTM0OC41IDEyMDguMFExNDAzIDExMTEgMTQyMCA5ODdIMTEzMVExMTE5IDEwNTEgMTA4OS41IDExMDAuNVExMDYwIDExNTAgMTAxNS4wIDExODQuNVE5NzAgMTIxOSA5MTMuMCAxMjM3LjBRODU2IDEyNTUgNzkxIDEyNTVRNjcyIDEyNTUgNTgwLjUgMTE5NS4wUTQ4OSAxMTM1IDQzOC41IDEwMjEuNVEzODggOTA4IDM4OCA3NDRRMzg4IDU3OCA0MzkuNSA0NjQuNVE0OTEgMzUxIDU4MS41IDI5My4wUTY3MiAyMzUgNzkwIDIzNVE4NTUgMjM1IDkxMS41IDI1My4wUTk2OCAyNzEgMTAxMy41IDMwNS41UTEwNTkgMzQwIDEwODkuNSAzODkuNVExMTIwIDQzOSAxMTMyIDUwM0gxNDIxUTE0MDcgMzk3IDEzNTcuNSAzMDMuMFExMzA4IDIwOSAxMjI1LjUgMTM2LjBRMTE0MyA2MyAxMDMyLjUgMjEuNVE5MjIgLTIwIDc4NSAtMjBaIiBmaWxsPSIjMzExNzBmIiB0cmFuc2Zvcm09InRyYW5zbGF0ZSgyMjUuMTc3Miw0Mikgc2NhbGUoMC4wMjgxODc5MiwtMC4wMjgxODc5MikiLz48L2c+PC9zdmc+Cg==";

const escAttr = (s) =>
  String(s ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");

/** Erzeugt ein sicheres `<img>`-Tag für die Crystal-1.5-Kombimarke in Druck-/Export-HTML. */
export function crystalLogoImg(hoehe = 26, alt = "CENTRIC") {
  const h = Number.isFinite(hoehe) && hoehe > 0 ? Math.round(hoehe) : 26;
  const w = Math.round(h * 4.1);
  return `<img class="marke-logo" src="${CRYSTAL_LOGO_DATA_URI}" alt="${escAttr(alt)}" width="${w}" height="${h}" style="display:block;height:${h}px;width:auto">`;
}

/** Erzeugt eine eigenständige, XSS-sichere Crystal-1.5-Druckseite für den Urlaubsfristen-Hinweis. */
export function urlaubsfristenDruckHtml(inhalt) {
  return `<!doctype html><html lang="de"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="${CRYSTAL_DRUCK_CSP_STRENG}">
<title>CENTRIC — Hinweis zum Urlaubsanspruch</title><style>
@page{size:A4;margin:18mm}
*{box-sizing:border-box}
body{font-family:${CRYSTAL_DRUCK_FONT};color:#302721;background:#fffbf5;margin:0;padding:24px;font-size:10.5pt;line-height:1.6}
.blatt{max-width:740px;margin:0 auto}
.kopf{display:flex;justify-content:space-between;align-items:flex-end;gap:16px;border-bottom:2px solid #8f412b;padding-bottom:10px;margin-bottom:18px}
.rub{font-size:8pt;font-weight:700;letter-spacing:.14em;text-transform:uppercase;color:#8f412b}
.inhalt{white-space:pre-wrap;overflow-wrap:anywhere;background:#ffffff;border:1px solid #d7cdc0;border-radius:8px;padding:18px 20px}
.fuss{margin-top:18px;padding-top:10px;border-top:1px solid #d7cdc0;font-size:8.5pt;color:#625950}
@media print{body{background:#ffffff;padding:0}.inhalt{border:none;padding:0}}
</style></head><body><main class="blatt">
<header class="kopf"><div>${crystalLogoImg(24)}</div><div class="rub">Hinweis zum Urlaubsanspruch</div></header>
<div class="inhalt">${escAttr(inhalt)}</div>
<footer class="fuss">Erstellt mit CENTRIC. Entwurf — bitte vor der Übergabe rechtlich prüfen.</footer>
</main></body></html>`;
}
