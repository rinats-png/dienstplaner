/* ==========================================================================
   GESPEICHERTE KI-NACHTLAUF-ENTWÜRFE AUSGEBEN (54-F12/F11/F4, fail-closed)

   Ausgelagert aus server/lib/auswertung-aktion.mjs (W32/PR #905), damit der
   Rechenkern (server/lib/*.mjs) keinerlei Imports aus server/lib/intelligence/
   hält (pruefungen/intelligence-vertraege.test.js).
   ========================================================================== */

import { bestandLesenStreng } from "../../bestand.mjs";
import { eigenerMandant } from "../../rechte.mjs";
import { kiBetriebsEntscheidung } from "../../ki-steuerung.mjs";
import { kiNotschalterGreift } from "../../schalter.mjs";
import { betriebIndexAusSitzung } from "../alias.mjs";
import { sperrlisteBilden } from "../leckpruefung.mjs";
import {
  NACHTLAUF_FUNKTIONEN,
  einheitPruefen,
  kalenderTagGueltig,
  nachtlaufErgebnisLesen,
} from "./nachtlauf-speicher.mjs";

const STATUS = {
  "anfrage-ungueltig": 422,
  "datum-ungueltig": 422,
  "betrieb-unbekannt": 404,
  "nicht-gefunden": 404,
  "ki-gesperrt": 404,
  KI_AUS: 404,
  KI_PAUSIERT: 404,
  KI_FUNKTION: 404,
  KI_EINGABE: 404,
  "keine-berechtigung": 403,
  "speicher-nicht-verfuegbar": 503,
  "pruefung-fehlgeschlagen": 500,
};
const nein = (code) => ({ status: STATUS[code] || 409, ausgang: "abgewiesen", daten: { ok: false, code, fehler: code } });
const sitzungOk = (s) => !!s && s.nurSicherung !== true && s.demo !== true && s.intelligence !== true && s.platzhalter !== true && s.support !== true && s.rolle !== "betreiber";
const KI_MODUS_NAME = "CENTRIC_KI_MODUS";
const kiModusAn = (env) => !!env && typeof env === "object" && Object.hasOwn(env, KI_MODUS_NAME) && env[KI_MODUS_NAME] === "an";
const NACHTLAUF_ROLLEN = Object.freeze({ F4: ["leitung"], F11: ["leitung", "planer"], F12: ["leitung", "planer"] });
const NACHTLAUF_QUERY_FELDER = new Set(["funktion", "tag", "einheit"]);

function nachtlaufQueryPruefen(query) {
  if (!query || typeof query.entries !== "function") return { ok: true, funktion: "F12", tag: undefined, einheit: undefined };
  const gesehen = new Map();
  for (const [k, v] of query.entries()) {
    if (!NACHTLAUF_QUERY_FELDER.has(k) || gesehen.has(k)) return { ok: false, code: "anfrage-ungueltig" };
    gesehen.set(k, v);
  }
  const funktion = gesehen.has("funktion") ? gesehen.get("funktion") : "F12";
  if (typeof funktion !== "string" || !NACHTLAUF_FUNKTIONEN.includes(funktion)) return { ok: false, code: "anfrage-ungueltig" };
  const tag = gesehen.has("tag") ? gesehen.get("tag") : undefined;
  if (tag !== undefined && !kalenderTagGueltig(tag)) return { ok: false, code: "datum-ungueltig" };
  const einheit = gesehen.has("einheit") ? gesehen.get("einheit") : undefined;
  if (einheit !== undefined) {
    let p;
    try { p = einheitPruefen(einheit); } catch { return { ok: false, code: "anfrage-ungueltig" }; }
    if ((gesehen.has("funktion") && p.funktion !== funktion) || (tag !== undefined && p.tag !== tag)) {
      return { ok: false, code: "anfrage-ungueltig" };
    }
    return { ok: true, funktion: p.funktion, tag: tag ?? p.tag, einheit };
  }
  return { ok: true, funktion, tag, einheit };
}

async function eigenerBetriebMitIndex(store, sitzung) {
  const g = await bestandLesenStreng(store, sitzung.bestand);
  if (!g || !g.bestand) return null;
  const idx = betriebIndexAusSitzung(sitzung, g.bestand);
  const m = eigenerMandant(g.bestand, sitzung);
  if (idx === null || !m) return null;
  return { mandant: m, betrieb: idx };
}

/** GET /api/leitstand-hinweise — liest ausschließlich gespeicherte `ki:nacht:erg:*`-Entwürfe des eigenen Betriebs (fail-closed, kein Modellaufruf). */
export async function nachtlaufErgebnisAusgeben({ store, kiStore, sitzung, query, jetzt, env = process.env }) {
  const q = nachtlaufQueryPruefen(query);
  if (!q.ok) return nein(q.code);
  if (!sitzungOk(sitzung) || !NACHTLAUF_ROLLEN[q.funktion].includes(sitzung.rolle)) return nein("keine-berechtigung");
  if (!kiModusAn(env)) return nein("KI_AUS");
  let info;
  try { info = await eigenerBetriebMitIndex(store, sitzung); } catch { return nein("pruefung-fehlgeschlagen"); }
  if (!info) return nein("betrieb-unbekannt");
  const { mandant: m, betrieb } = info;
  if (kiNotschalterGreift(sitzung.bestand, m.id)) return nein("ki-gesperrt");
  const entscheidung = kiBetriebsEntscheidung(m.einstellungen, q.funktion);
  if (entscheidung !== "OK") return nein(entscheidung);
  if (!kiStore) return nein("speicher-nicht-verfuegbar");
  let sperrliste;
  try { sperrliste = sperrlisteBilden(m, { raum: sitzung.bestand }); } catch { return nein("pruefung-fehlgeschlagen"); }
  const r = await nachtlaufErgebnisLesen({
    store: kiStore,
    bestand: sitzung.bestand,
    betrieb,
    funktion: q.funktion,
    tag: q.tag,
    einheit: q.einheit,
    sperrliste,
    jetzt: () => (jetzt instanceof Date ? jetzt.getTime() : Date.now()),
  });
  if (!r.ok) {
    const grund = /** @type {{ grund?: string }} */ (r).grund;
    if (grund === "speicher") return nein("speicher-nicht-verfuegbar");
    if (grund === "datum-ungueltig") return nein("datum-ungueltig");
    if (grund === "eingabe") return nein("anfrage-ungueltig");
    return nein("nicht-gefunden");
  }
  if (!r.ergebnis) {
    return {
      status: 200,
      ausgang: "erfolg",
      daten: {
        ok: true,
        funktion: q.funktion,
        ...(q.tag ? { tag: q.tag } : {}),
        ergebnis: null,
        hinweis: "Kein gespeicherter KI-Entwurf vorhanden.",
      },
    };
  }
  return {
    status: 200,
    ausgang: "erfolg",
    daten: {
      ok: true,
      funktion: q.funktion,
      tag: r.ergebnis.tag,
      ergebnis: r.ergebnis,
    },
  };
}
