/* OP-09 / B-08 / S-9 § 9.2. Strengere Entscheidung INNERHALB der W23-08-Vorschau und der Demo-Löschprüfung.
   Eine abgelaufene Anmeldung, die globale Löschwirkung und ein passendes Alter sind allein keine Einzelfreigabe.
   Geprüft wird ausschließlich die eigene Regel `individuelleDemo` (AUFB-DEMO-INDIVIDUELL-01), niemals `testanspruch`. */
import { betriebstag } from "./betriebszeit.mjs";
import { datenschutzModus } from "./aufbewahrung.mjs";
import { DEMO_AUFBEWAHRUNG_TAGE, istIndividuelleDemoRegistrierung, demoLoeschungFreigegeben } from "./demo-registrierung.mjs";
import { LOESCHREGELN, loeschtRegel } from "./loeschregeln.mjs";
import { loeschbuchAn, erfassungAn, loeschbuchGeprueft, eintraegeDesRaums } from "./loeschbuch.mjs";
import { loeschVorschau } from "./loeschvorschau.mjs";
import { vertragLesen } from "./vertragsstatus-ablage.mjs";

const frist = DEMO_AUFBEWAHRUNG_TAGE * 86400000;
/**
 * @param {any} store
 * @param {{ raum: string, eintraege: any[], betriebe: any[], mitgliederStatus: string, jetztMs: number, modus: string, regeln?: Record<string, any> }} o
 */
export async function demoFriststatus(store, { raum, eintraege, betriebe, mitgliederStatus, jetztMs, modus, regeln = LOESCHREGELN }) {
  // Konto-Demo: Genauer Zeitpunkt aus der Nachfassliste, serverseitig
  // nach Anlage geschrieben. Das Tagesdatum allein wäre zu früh.
  if (eintraege.length !== 1 || betriebe.length !== 1 || mitgliederStatus !== "demo") return "zuordnungOffen";
  const [e] = eintraege, [m] = betriebe;
  if (!istIndividuelleDemoRegistrierung(e) || e.demo !== true || e.raum !== raum ||
      m.status !== "test" || m.selbstAngelegt !== true || !m.id || m.laeuftAb !== e.laeuftAb) return "zuordnungOffen";
  const start = Date.parse(e.angelegt);
  if (!Number.isFinite(jetztMs) || !Number.isFinite(start) || new Date(start).toISOString() !== e.angelegt ||
      betriebstag(new Date(start)) !== m.seit || !(Date.parse(e.laeuftAb) > start)) return "zeitpunktOffen";
  if (jetztMs - start < frist) return "fristLaeuft";
  if (modus !== "an" || datenschutzModus() !== "an" || !demoLoeschungFreigegeben()) return "wirkungGesperrt";
  if (!loeschbuchAn() || !erfassungAn()) return "buchGesperrt";
  try {
    const buch = await loeschbuchGeprueft(store, { lesend: true });
    if (!buch || eintraegeDesRaums(buch, raum).some((x) => x.art === "raum")) return "buchGesperrt";
    const vertrag = await vertragLesen(store, raum, m.id, { mitAnker: true });
    if (!vertrag.ok || vertrag.vertrag) return "zuordnungOffen";
    const v = await loeschVorschau(store, raum);
    if (v.art !== "test" || v.nichtLesbar !== 0 || v.betriebe.length !== 1 ||
        v.s9Hinweis.nichtLesbar !== 0 || v.s9Hinweis.vertraege.length ||
        v.pilotRichtlinie.erforderlich !== false) return "zuordnungOffen";
    // Ausschließlich die bestätigte Regel AUFB-DEMO-INDIVIDUELL-01 prüfen.
    // Weder die Freigabe für Testanspruch noch eine andere Datenklasse ersatzweise anwenden.
    if (!loeschtRegel(regeln, "individuelleDemo", betriebstag(new Date(jetztMs)))) return "klassenfreigabeOffen";
    return "bereitZurLoeschung";
  } catch { return "pruefungOffen"; }
}
