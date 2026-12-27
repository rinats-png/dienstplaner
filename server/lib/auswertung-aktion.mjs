/* ==========================================================================
   LESENDE AUSWERTUNGEN AM SERVER (WP-I4 Plan-Probelauf; WP-I29 Leitstand-Hinweise)

   Rechte immer hier: Rolle aus der Sitzung, nie Demo, nie Sicherungsschlüssel, immer der eigene Betrieb. Nur lesen —
   kein Schreiben, kein Netz, kein Modell. Der Weg selbst existiert nur mit seinem Schalter (daten.mjs).
   ========================================================================== */
import { bestandLesenStreng } from "./bestand.mjs";
import { eigenerMandant, darf } from "./rechte.mjs";
import { betriebSichtVoll } from "./sicht.mjs";
import { fruehwarnungen, abschlussPruefliste, wochenbriefing } from "./leitstand-hinweise.mjs";
import { betriebstag } from "./betriebszeit.mjs";
import { mitTagesdatum } from "./engine/zeit.mjs";
import { vorgabeProbelauf } from "./vorgaben-probelauf.mjs";
import { kiBetriebsEntscheidung } from "./ki-steuerung.mjs";
import { kiNotschalterGreift } from "./schalter.mjs";
import { sperrlisteBilden } from "./intelligence/leckpruefung.mjs";
import {
  NACHTLAUF_FUNKTIONEN,
  einheitPruefen,
  kalenderTagGueltig,
  nachtlaufErgebnisLesen,
} from "./intelligence/funktionen/nachtlauf-speicher.mjs";

const STATUS = { "anfrage-ungueltig": 422, "datum-ungueltig": 422, "monat-ungueltig": 422, "vorgabe-ungueltig": 422, "betrieb-ungueltig": 422, aufwand: 422,
  "vorgabe-unbekannt": 404, "betrieb-unbekannt": 404, "nicht-gefunden": 404, "ki-gesperrt": 404,
  KI_AUS: 404, KI_PAUSIERT: 404, KI_FUNKTION: 404, KI_EINGABE: 404,
  "keine-berechtigung": 403, "speicher-nicht-verfuegbar": 503, "pruefung-fehlgeschlagen": 500 };
const nein = (code) => ({ status: STATUS[code] || 409, ausgang: "abgewiesen", daten: { ok: false, code, fehler: code } });
const rumpfNur = (r, felder) => !!r && typeof r === "object" && !Array.isArray(r) && Object.keys(r).every((k) => felder.includes(k));
const sitzungOk = (s) => !!s && s.nurSicherung !== true && s.demo !== true && s.intelligence !== true && s.platzhalter !== true && s.rolle !== "betreiber";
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

async function eigenerBetrieb(store, sitzung) {
  const g = await bestandLesenStreng(store, sitzung.bestand);
  return g && g.bestand ? eigenerMandant(g.bestand, sitzung) : null;
}

/** POST /api/vorgaben-probelauf — nur wer Vorgaben ändern darf (org.edit). */
export async function probelaufAusgeben({ store, sitzung, rumpf, jetzt }) {
  if (!sitzungOk(sitzung) || !darf(sitzung.rolle, "org.edit")) return nein("keine-berechtigung");
  if (!rumpfNur(rumpf, ["id", "ym"]) || typeof rumpf.id !== "string") return nein("anfrage-ungueltig");
  let m;
  try { m = await eigenerBetrieb(store, sitzung); } catch { return nein("pruefung-fehlgeschlagen"); }
  if (!m) return nein("betrieb-unbekannt");
  const e = mitTagesdatum(betriebstag(jetzt), () => vorgabeProbelauf(m, rumpf.id, rumpf.ym));
  if (!e.ok) return nein(String(/** @type {any} */ (e).grund));
  return { status: 200, ausgang: "erfolg", daten: e };
}

/* F11/F12: Leitung und Planung; F4: nur Leitung (Spezifikation Abschnitt 7.0). */
const HINWEIS_ROLLEN = Object.freeze({ fruehwarnungen: ["leitung", "planer"], abschluss: ["leitung", "planer"], briefing: ["leitung"] });

/** POST /api/leitstand-hinweise — gerechnet auf der Sicht der Rolle: Leitung und Planung wie GET /api/bestand (betriebSichtVoll). */
export async function hinweiseAusgeben({ store, sitzung, rumpf, jetzt }) {
  if (!sitzungOk(sitzung) || !["leitung", "planer"].includes(sitzung.rolle)) return nein("keine-berechtigung");
  if (!rumpfNur(rumpf, ["art", "ym"]) || typeof rumpf.art !== "string" || !Object.hasOwn(HINWEIS_ROLLEN, rumpf.art)) return nein("anfrage-ungueltig");
  if (!HINWEIS_ROLLEN[rumpf.art].includes(sitzung.rolle)) return nein("keine-berechtigung");
  let m;
  try { m = await eigenerBetrieb(store, sitzung); } catch { return nein("pruefung-fehlgeschlagen"); }
  if (!m) return nein("betrieb-unbekannt");
  const sicht = betriebSichtVoll(m, sitzung);
  const heute = betriebstag(jetzt);
  const e = mitTagesdatum(heute, () => (rumpf.art === "fruehwarnungen" ? fruehwarnungen(sicht, heute)
    : rumpf.art === "abschluss" ? abschlussPruefliste(sicht, rumpf.ym) : wochenbriefing(sicht, heute)));
  if (!e.ok) return nein(String(/** @type {any} */ (e).grund));
  return { status: 200, ausgang: "erfolg", daten: { ...e, art: rumpf.art } };
}

/** GET /api/leitstand-hinweise — liest ausschließlich gespeicherte `ki:nacht:erg:*`-Entwürfe des eigenen Betriebs (fail-closed, kein Modellaufruf). */
export async function nachtlaufErgebnisAusgeben({ store, kiStore, sitzung, query, jetzt, env = process.env }) {
  const q = nachtlaufQueryPruefen(query);
  if (!q.ok) return nein(q.code);
  if (!sitzungOk(sitzung) || !NACHTLAUF_ROLLEN[q.funktion].includes(sitzung.rolle)) return nein("keine-berechtigung");
  if (!kiModusAn(env)) return nein("KI_AUS");
  let m;
  try { m = await eigenerBetrieb(store, sitzung); } catch { return nein("pruefung-fehlgeschlagen"); }
  if (!m) return nein("betrieb-unbekannt");
  if (kiNotschalterGreift(sitzung.bestand, m.id)) return nein("ki-gesperrt");
  const entscheidung = kiBetriebsEntscheidung(m.einstellungen, q.funktion);
  if (entscheidung !== "OK") return nein(entscheidung);
  if (!kiStore) return nein("speicher-nicht-verfuegbar");
  let sperrliste;
  try { sperrliste = sperrlisteBilden(m, { raum: sitzung.bestand }); } catch { return nein("pruefung-fehlgeschlagen"); }
  const r = await nachtlaufErgebnisLesen({
    store: kiStore,
    bestand: sitzung.bestand,
    betrieb: sitzung.betrieb,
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
