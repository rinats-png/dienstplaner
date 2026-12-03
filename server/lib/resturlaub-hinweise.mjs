/* ==========================================================================
   RESTURLAUB-HINWEISE — Betriebsmodi und Versandschutz (E-14, Betreiberentscheidung 03.12.2026)

   Der Hinweis auf verfallenden Urlaub ist eine Pflicht des Arbeitgebers
   (EuGH C-684/16, BAG 9 AZR 541/15; Regel in regelwerk.mjs). Bisher löste ihn
   das Öffnen durch Leitung oder Planung still aus. Jetzt wählt der Betrieb
   (einstellungen.resturlaubHinweise, nur org.edit):
   - "bestaetigung" (Vorgabe, auch ohne oder bei ungültiger Angabe): ein Band
     „N Hinweise fällig – Jetzt verschicken“, verschickt erst auf Klick;
   - "automatisch": wie bisher beim Öffnen;
   - "aus": nichts wird verschickt; die Oberfläche weist auf die eigene Pflicht hin.
   Der Server sichert, was der Client nicht umgehen darf:
   - bei "aus" keine neue Mitteilung `urlaubVerfaellt`;
   - kein Mehrfachversand: höchstens einer je Person und Jahr (gespeicherte
     Marke `urlaubshinweis` der Person) und je Speichern;
   - aus Demo- und Prüfbetrieben geht ein Resturlaub-Hinweis nie hinaus
     (weder Mail noch Push, auch nicht mit Testraum-Mailfreigabe; versand.mjs).
   Rein: keine Ablage, kein Versand.
   ========================================================================== */
import { istTestOderDemoraum } from "./testraum.mjs";

export const RESTURLAUB_MODI = Object.freeze(["bestaetigung", "automatisch", "aus"]);
const FELDER = ["resturlaubHinweise", "resturlaubHinweiseAm", "resturlaubHinweiseVon"];
const istObjekt = (x) => !!x && typeof x === "object" && !Array.isArray(x);
const jahr = (d) => (typeof d === "string" && /^\d{4}-/.test(d) ? d.slice(0, 4) : null);

/** Der wirksame Modus eines Betriebs. */
export function resturlaubModus(m) {
  const w = m && istObjekt(m.einstellungen) ? m.einstellungen.resturlaubHinweise : undefined;
  return RESTURLAUB_MODI.includes(w) ? w : "bestaetigung";
}

/** Einstellung zusammenführen: nur mit org.edit (`darfSchalten`), nur gültige Werte; Wann und Wer setzt der Server. */
export function resturlaubEinstellungZusammen(altM, neuM, sitzung, darfSchalten, jetzt = new Date()) {
  if (!istObjekt(neuM) || !istObjekt(neuM.einstellungen)) return neuM;
  const altE = istObjekt(altM) && istObjekt(altM.einstellungen) ? altM.einstellungen : {};
  const e = { ...neuM.einstellungen };
  for (const f of FELDER) { if (f in altE) e[f] = altE[f]; else delete e[f]; }
  const wunsch = neuM.einstellungen.resturlaubHinweise;
  if (darfSchalten && RESTURLAUB_MODI.includes(wunsch) && wunsch !== altE.resturlaubHinweise) {
    e.resturlaubHinweise = wunsch;
    e.resturlaubHinweiseAm = jetzt.toISOString();
    e.resturlaubHinweiseVon = sitzung && sitzung.person !== undefined ? sitzung.person : null;
  }
  return { ...neuM, einstellungen: e };
}

/**
 * Neue `urlaubVerfaellt`-Mitteilungen prüfen (nach dem Vorfiltern der Mitteilungen):
 * - Modus "aus" (gespeicherter Stand): alle neuen verworfen;
 * - die Person ist im laufenden Jahr schon hingewiesen (gespeicherte Marke): verworfen;
 * - je Person höchstens eine neue je Speichern.
 * Für jede verworfene Mitteilung bleibt die Marke `urlaubshinweis` der Person beim gespeicherten Stand.
 */
export function urlaubshinweiseSchuetzen(altM, neuM, heute) {
  if (!istObjekt(neuM) || !Array.isArray(neuM.nachrichten)) return neuM;
  const alt = new Set((Array.isArray(altM && altM.nachrichten) ? altM.nachrichten : []).filter(istObjekt).map((n) => String(n.id)));
  const altPersonen = new Map((Array.isArray(altM && altM.personen) ? altM.personen : []).filter(istObjekt).map((p) => [String(p.id), p]));
  const aus = resturlaubModus(altM) === "aus";
  const j = jahr(heute);
  const gesehen = new Set();
  const verworfen = new Set();
  const nachrichten = neuM.nachrichten.filter((n) => {
    if (!istObjekt(n) || n.art !== "urlaubVerfaellt" || alt.has(String(n.id))) return true;
    const pid = String(n.personId);
    const vorher = altPersonen.get(pid);
    const schon = vorher && j && jahr(vorher.urlaubshinweis) === j;
    if (aus || schon || gesehen.has(pid)) { if (aus || schon) verworfen.add(pid); return false; }
    gesehen.add(pid);
    return true;
  });
  if (nachrichten.length === neuM.nachrichten.length && !verworfen.size) return neuM;
  const personen = Array.isArray(neuM.personen) ? neuM.personen.map((p) => {
    if (!istObjekt(p) || !verworfen.has(String(p.id))) return p;
    const v = altPersonen.get(String(p.id));
    const r = { ...p };
    if (v && "urlaubshinweis" in v) r.urlaubshinweis = v.urlaubshinweis; else delete r.urlaubshinweis;
    return r;
  }) : neuM.personen;
  return { ...neuM, nachrichten, personen };
}

/** Geht dieser Resturlaub-Hinweis nie hinaus? Aus Test- und Demobetrieben nie (Mail und Push), unabhängig von
    CENTRIC_TESTRAUM_MAIL: keine Nachricht aus Demo- oder Prüfbetrieben an echte Personen (E-14). */
export function resturlaubHinweisNieHinaus(raum, m, n) {
  return istObjekt(n) && n.art === "urlaubVerfaellt" && istTestOderDemoraum(raum, m);
}
