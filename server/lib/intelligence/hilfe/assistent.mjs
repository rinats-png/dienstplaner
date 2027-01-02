/* ==========================================================================
   HILFE-ASSISTENT (WP-I23, F9) — Ablauf einer Frage

   1  Frage bereinigen (Kontaktdaten, Kontonummern raus) und Grenzen prüfen
   2  Korpus nach der Rolle filtern (Rechtetabelle), dann deterministisch suchen
   3  Antwort NUR über das Gateway (WP-I13) — und nur, wenn
        · der Schalter auf „an“ steht,
        · die Rolle die Funktion F9 auslösen darf (Positivliste),
        · ein Gateway eingehängt ist (gateway.mjs; heute nie),
        · weder ein Treffer (modell: false) noch die Frage selbst ein Gesundheitsthema
        berührt (Wortliste der Leck-Prüfung des Gateways, I11; ohne sie fiele das erst dort auf).
      Zum Gateway gehen ausschließlich die bereinigte Frage und die gefundenen
      Hilfetexte als Fremdtext-Blöcke — kein Plan, keine Person, kein Betrieb.
   4  Jeder Fehler des Gateways (aus, Limit, Leck, Prüfer, Anbieter …) ist für die
      Person dasselbe: „nicht verfügbar“; die gefundenen Hilfetexte bleiben.

   Dieses Modul schreibt nichts, protokolliert nichts und kennt keinen Speicher.
   Die Frage lebt nur in dieser Funktion.
   ========================================================================== */

import { korpusFuerRolle } from "./korpus.mjs";
import { frageBereinigen, frageGesundheit, suchen, FRAGE_MIN, FRAGE_MAX } from "./suche.mjs";
import { funktionEintrag, rolleDarf } from "../positivliste.mjs";
import { wegZu } from "./wege.mjs";

export const HILFE_TEXT_NICHT_VERFUEGBAR = "nicht verfügbar";
export const HILFE_TEXT_KEIN_TREFFER = "Das steht nicht in der Hilfe.";
/** Wie die Treffer entstehen — immer dabei, damit die Oberfläche es ehrlich ausweisen kann. */
export const HILFE_ART = "regelbasiert";

/**
 * @param {{ rolle: string, frage: unknown, modus: string, gateway: { ausfuehren: Function } | null, sitzung?: any }} o
 * @returns {Promise<any>}  { ok: true, treffer, passagen, keinTreffer, hinweis?, modell: { status, text?, kennzeichnung? } }
 *                          oder { ok: false, code, text }
 */
export async function hilfeBeantworten({ rolle, frage, modus, gateway, sitzung }) {
  if (typeof frage !== "string") return { ok: false, code: "FRAGE_FORM", text: "Bitte eine Frage als Text stellen." };
  if ([...frage].length > FRAGE_MAX) return { ok: false, code: "FRAGE_LANG", text: `Die Frage ist zu lang (höchstens ${FRAGE_MAX} Zeichen).` };
  const { text: bereinigt } = frageBereinigen(frage);
  if ([...bereinigt].length < FRAGE_MIN) return { ok: false, code: "FRAGE_KURZ", text: "Bitte eine Frage in einem Satz stellen." };

  const korpus = korpusFuerRolle(rolle);
  const treffer = suchen(bereinigt, korpus);
  const nachId = new Map(korpus.map((t) => [t.id, t]));
  const gefunden = treffer.map((t) => /** @type {any} */ (nachId.get(t.id)));
  const passagen = gefunden.map((t) => { const w = wegZu(t.id); return { id: t.id, titel: t.titel, text: t.text, ...(w ? { weg: w } : {}) }; });
  if (!passagen.length) return { ok: true, art: HILFE_ART, treffer: 0, passagen, keinTreffer: true, hinweis: HILFE_TEXT_KEIN_TREFFER, modell: { status: "aus" } };

  /* Kein Modell: Schalter nicht „an“ — die Hilfetexte allein, ohne ein Wort von KI. */
  if (modus !== "an") return { ok: true, art: HILFE_ART, treffer: passagen.length, passagen, keinTreffer: false, modell: { status: "aus" } };

  const eintrag = funktionEintrag("F9");
  const darfFrage = !!eintrag && rolleDarf(eintrag, rolle);
  /* BE-10A: Beschäftigte und reine Kundenkonten erhalten die normale deterministische Hilfe-Suche ohne KI. */
  if (!darfFrage && (rolle === "mitarbeiter" || rolle === "kunde"))
    return { ok: true, art: HILFE_ART, treffer: passagen.length, passagen, keinTreffer: false, modell: { status: "aus" } };
  const topPunkte = treffer[0]?.punkte ?? 0;
  const gesundheit = frageGesundheit(bereinigt)
    || gefunden[0]?.modell === false
    || gefunden.some((t, i) => i > 0 && t.modell === false && topPunkte > 0 && (treffer[i]?.punkte ?? 0) >= topPunkte * 0.5);
  const modellGefunden = gefunden.filter((t) => t.modell !== false);
  if (!gateway || typeof gateway.ausfuehren !== "function" || !darfFrage || gesundheit || !modellGefunden.length)
    return { ok: true, art: HILFE_ART, treffer: passagen.length, passagen, keinTreffer: false, modell: { status: "nicht_verfuegbar", text: HILFE_TEXT_NICHT_VERFUEGBAR } };

  /* Nur Frage und modellgeeignete Hilfetexte. Der erste Block ist die Frage, danach die Texte. */
  const fremdtext = [`Frage: ${bereinigt}`, ...modellGefunden.map((t) => `Hilfetext ${t.id} – ${t.titel}: ${t.text}`)];
  try {
    const r = await gateway.ausfuehren(sitzung, { funktion: "F9", eingabe: { fremdtext } });
    const t = r && r.status === "fertig" && r.ergebnis && typeof r.ergebnis.text === "string" ? r.ergebnis.text.trim() : "";
    const k = r && r.kennzeichnung;
    if (t && k && k.kiGestuetzt === true && k.entwurf === true && k.veroeffentlicht !== true)
      return { ok: true, art: HILFE_ART, treffer: passagen.length, passagen, keinTreffer: false,
        modell: { status: "fertig", quelle: "gemini", text: t, kennzeichnung: { kiGestuetzt: true, entwurf: true, veroeffentlicht: false, geprueft: k.geprueft === true } } };
  } catch { /* der Text der Ausnahme verlässt das Modul nie: er könnte die Frage tragen */ }
  return { ok: true, art: HILFE_ART, treffer: passagen.length, passagen, keinTreffer: false, modell: { status: "nicht_verfuegbar", text: HILFE_TEXT_NICHT_VERFUEGBAR } };
}
