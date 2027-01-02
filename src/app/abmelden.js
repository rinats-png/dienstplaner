/* WP-39: aus src/App.jsx herausgeloest (Text unveraendert). */
import * as SP from "../speicher.js";
import { vergissSchutzkonflikte } from "../schutzkonflikte-hook.js";
import { sitzungsResteLeeren, ansichtVorNeuladenLeeren } from "../lib/demo-auswahl.js";
import { arbeitsbereichWechselMerken } from "./sitzungsende.js";
import { bestaetigeDialog, rueckfrageVerfuegbar } from "../ui/rueckfrage.jsx";


/* WP-07 (Review A2): Abmelden mit Hinweis, wenn Stempel noch auf das Netz
   warten. Sie bleiben auf dem Gerät und werden nach der nächsten Anmeldung
   derselben Person gesendet; eine andere Person sieht und sendet sie nicht. */
export function abmeldenMitHinweis() {
  const n = SP.stempelWartendAnzahl();
  if (n && typeof window !== "undefined" && typeof window.confirm === "function"
    && !window.confirm(`${n === 1 ? "Ein Stempel wartet" : `${n} Stempel warten`} noch auf das Netz. `
      + "Er bleibt auf diesem Gerät gespeichert und wird gesendet, sobald du dich wieder anmeldest. Trotzdem abmelden?")) return;
  /* N14-REST: Erst senden, was noch wartet — nach dem Abmelden ginge es nie mehr hinaus. */
  if (SP.schreibenAusstehend() || SP.ausstehend()) { SP.schreibenAbschliessen().catch(() => {}).then(abmeldenJetzt); return; }
  abmeldenJetzt();
}

function abmeldenJetzt() {
  if (SP.schreibenAusstehend() || SP.ausstehend()) {
    if (!window.confirm("Nicht alle Änderungen sind gespeichert. Beim Abmelden gehen sie verloren — vorher kannst du sie "
      + "in der Leiste „Nicht gespeichert“ als Datei sichern. Trotzdem abmelden?")) return;
    SP.allesAusstehendeVerwerfen();
  }
  /* Gemerkte Schutzkonflikte gehören zur Sitzung (WP-22b): vor dem Abmelden leeren. */
  vergissSchutzkonflikte();
  SP.abmelden();
  /* PROD-18: Reiter-Merker und gerenderte Ansicht synchron leeren, damit keine Altdaten bis zum Neuladen aufblitzen. */
  sitzungsResteLeeren();
  ansichtVorNeuladenLeeren();
  window.location.reload();
}

/* 03.03 / Z21: Verlässt den aktuell geöffneten Betrieb mit Stempel- und Speicher-Schutzprüfungen
   über Crystal-1.5-Dialoge (<Fenster> via bestaetigeDialog), lässt aber die Kontositzung
   (__Host-centric_konto) aktiv und öffnet nach dem Neuladen direkt die Konto-Arbeitsbereichsauswahl. */
export async function arbeitsbereichWechselnMitHinweis() {
  const n = SP.stempelWartendAnzahl();
  if (n && rueckfrageVerfuegbar() && !(await bestaetigeDialog(
    `${n === 1 ? "Ein Stempel wartet" : `${n} Stempel warten`} noch auf das Netz. `
      + "Er bleibt auf diesem Gerät gespeichert und wird gesendet, sobald du dich wieder anmeldest. Trotzdem den Arbeitsbereich wechseln?",
    { titel: "Arbeitsbereich wechseln?", jaText: "Trotzdem wechseln" },
  ))) return false;
  if (SP.schreibenAusstehend() || SP.ausstehend()) await SP.schreibenAbschliessen().catch(() => {});
  if (SP.schreibenAusstehend() || SP.ausstehend()) {
    if (!rueckfrageVerfuegbar() || !(await bestaetigeDialog(
      "Nicht alle Änderungen sind gespeichert. Beim Wechsel des Arbeitsbereichs gehen sie verloren — vorher kannst du sie "
        + "in der Leiste „Nicht gespeichert“ als Datei sichern. Trotzdem wechseln?",
      { titel: "Ungespeicherte Änderungen", jaText: "Verwerfen und wechseln", gefahr: true },
    ))) return false;
    SP.allesAusstehendeVerwerfen();
  }
  vergissSchutzkonflikte();
  SP.arbeitsbereichVerlassen();
  arbeitsbereichWechselMerken();
  ansichtVorNeuladenLeeren();
  window.location.reload();
  return true;
}
