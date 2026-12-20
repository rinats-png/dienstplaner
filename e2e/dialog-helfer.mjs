/* Helfer für Crystal-1.5-Rückfrage- und Eingabedialoge (<Fenster role="dialog">)
   in der E2E-Suite (Ersatz für native page.on("dialog")-Listener). */
import { expect } from "@playwright/test";
import { ZUSCHLAGSBASIS_HINWEIS } from "../server/lib/monatsabschluss.mjs";

async function pruefeDialogInhalt(dlg, titel, text) {
  const teile = Array.isArray(text) ? text : [text];
  for (const teil of teile) {
    if (teil) await expect(dlg, `Dialog „${titel}“ enthält erwarteten Inhalt`).toContainText(teil);
  }
}

/**
 * Wartet auf einen sichtbaren Crystal-1.5-Dialog mit exaktem Titel, prüft
 * optionale Textbestandteile, klickt explizit `knopf` und wartet auf das
 * Schließen des Dialogs.
 */
export async function dialogBestaetigen(page, { titel, knopf, text = [], timeout = 15_000 }) {
  const dlg = page.getByRole("dialog", { name: titel, exact: true });
  await expect(dlg, `Dialog „${titel}“ sichtbar`).toBeVisible({ timeout });
  await pruefeDialogInhalt(dlg, titel, text);
  await dlg.getByRole("button", { name: knopf, exact: true }).click();
  await expect(dlg, `Dialog „${titel}“ geschlossen`).toBeHidden({ timeout });
}

/**
 * Wartet auf einen sichtbaren Crystal-1.5-Eingabedialog mit exaktem Titel,
 * prüft optionale Textbestandteile, füllt das Eingabefeld mit `wert`, klickt
 * explizit `knopf` und wartet auf das Schließen des Dialogs.
 */
export async function dialogEingeben(page, { titel, wert, knopf, text = [], feldLabel = null, timeout = 15_000 }) {
  const dlg = page.getByRole("dialog", { name: titel, exact: true });
  await expect(dlg, `Dialog „${titel}“ sichtbar`).toBeVisible({ timeout });
  await pruefeDialogInhalt(dlg, titel, text);
  const feld = feldLabel ? dlg.getByLabel(feldLabel) : dlg.locator("input, textarea").first();
  await feld.fill(wert);
  await dlg.getByRole("button", { name: knopf, exact: true }).click();
  await expect(dlg, `Dialog „${titel}“ geschlossen`).toBeHidden({ timeout });
}

/**
 * Wartet auf einen sichtbaren Crystal-1.5-Dialog mit exaktem Titel, prüft
 * optionale Textbestandteile und bricht ihn explizit über `knopf` ab.
 */
export async function dialogAbbrechen(page, { titel, knopf = "Abbrechen", text = [], timeout = 15_000 }) {
  const dlg = page.getByRole("dialog", { name: titel, exact: true });
  await expect(dlg, `Dialog „${titel}“ sichtbar`).toBeVisible({ timeout });
  await pruefeDialogInhalt(dlg, titel, text);
  await dlg.getByRole("button", { name: knopf, exact: true }).click();
  await expect(dlg, `Dialog „${titel}“ geschlossen`).toBeHidden({ timeout });
}

/**
 * Erlaubt ausschließlich den noch nativen `window.confirm`-Dialog von `exportDATEV`
 * (`src/app/aktionen/stammdaten.js:295`). Jeder andere native Browser-Dialog wird
 * abgelehnt (`dismiss()`) und als Fehler gesammelt; die zurückgegebene Funktion
 * prüft, dass keine unerwarteten nativen Dialoge auftraten.
 */
export function exportDATEVDialogErlauben(page) {
  const unerwartet = [];
  page.on("dialog", (d) => {
    const msg = d.message();
    if (d.type() === "confirm" && msg.includes(ZUSCHLAGSBASIS_HINWEIS) && msg.includes("Dieser Hinweis steht nicht in der CSV-Datei.")) {
      d.accept().catch(() => {});
      return;
    }
    unerwartet.push(`${d.type()}: ${msg}`);
    d.dismiss().catch(() => {});
  });
  return () => {
    expect(unerwartet, "Unerwartete native Browser-Dialoge").toEqual([]);
  };
}
