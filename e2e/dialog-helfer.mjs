/* Helfer für Crystal-1.5-Rückfrage- und Eingabedialoge (<Fenster role="dialog">)
   in der E2E-Suite (Ersatz für native page.on("dialog")-Listener). */
import { expect } from "@playwright/test";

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
