/* ==========================================================================
   INTELLIGENCE-GATEWAY — MODELLKATALOG UND KOSTENRECHNER (Stufe 2, nur Konfiguration)

   Modellkennungen und Preise stammen AUSSCHLIESSLICH aus der offiziellen
   Anthropic-Dokumentation; jeder Eintrag nennt seine Fundstelle (URL) und das
   Abrufdatum. Nichts aus dem Gedächtnis. Ändert Anthropic Preise oder
   Kennungen, wird der Katalog mit neuer Fundstelle und neuem Datum
   nachgetragen — nie stillschweigend.

     Preise:   https://platform.claude.com/docs/en/about-claude/pricing     (abgerufen 2026-12-03)
     Modelle:  https://platform.claude.com/docs/en/models/overview          (abgerufen 2026-12-03)

   Kunden-Backend ist allein die Claude API mit dem Schlüssel des Betreibers
   (Stufe 3, nur aus der .env). Das persönliche Claude-Code-Abo ist KEIN
   Kunden-Backend und wird nirgends verwendet.

   DUNKEL: Dieses Modul liest keine Umgebung, kennt keinen Schlüssel, keine
   Adresse, kein Netz und keine AVV. Registry und Kostenrechner entstehen rein
   aus Konfiguration; ob je ein Anbieter gerufen wird, entscheidet allein das
   Freigabe-Gate des Live-Adapters (Stufe 3).

   KONSERVATIV (B9, €-Budget):
   K1  Höchstwert je Aufruf = größte zulässige Eingabe (EINGABE_GRENZEN.gross)
       × Eingabepreis + Ausgabegrenze × Ausgabepreis, × Aufschlag (Vorgabe 1,1 =
       Datenresidenz-Faktor der Doku), × Kurs €/USD, auf ganze Mikroeuro AUFgerundet.
   K2  Haiku 5.5 wird immer mit der Preisstufe „über 100.000 Eingabetoken“
       gerechnet (die höhere der beiden belegten Stufen).
   K3  Der Wechselkurs ist KEIN Anthropic-Wert: Vorgabe 1,00 € je USD,
       ausdrücklich unbestätigt, vom Betreiber konfigurierbar.
   K4  Unbestätigte Katalogeinträge (bestaetigt: false) nur mit ausdrücklicher
       Zulassung; sonst liefert der Rechner null → das Gateway sperrt (fail closed).
   K5  (L-30b) Die Eingabe, gegen die K1 rechnet, ist im Gateway eine echte Obergrenze:
       UTF-8-Bytes des Faktenpakets + fester Zuschlag (limits.eingabeTokenObergrenze,
       EINGABE_ZUSCHLAG_TOKEN für Systemtext, Schema, Kapsel). Der Live-Adapter hält den
       Zuschlag ein und begrenzt zusätzlich hart per Tokenzählung.
   K6  (Hinweis W10 für Stufe 3) kostenIst bildet Prompt-Caching NICHT ab (nur
       eingabeToken/ausgabeToken). Der Live-Adapter arbeitet ohne Caching — oder rechnet
       Cache-Schreib- und -Lesetoken vollständig in eingabeToken ein (nie zu wenig).
   ========================================================================== */

import { erzeugeRegistry } from "../gateway/registry.mjs";
import { EINGABE_GRENZEN } from "../gateway/limits.mjs";
import { MIKRO_JE_EURO } from "../gateway/credits.mjs";

export const ABRUFDATUM = "2026-12-03";
export const QUELLEN = Object.freeze({
  preise: "https://platform.claude.com/docs/en/about-claude/pricing",
  modelle: "https://platform.claude.com/docs/en/models/overview",
});
const DOKU = "https://platform.claude.com/docs/";
const QUELLE = Object.freeze({ preis: QUELLEN.preise, kennung: QUELLEN.modelle, abgerufen: ABRUFDATUM });

/** Stufe 1 = Haiku-, 2 = Sonnet-, 3 = Opus-Klasse (router.mjs). Preise in USD je Million Token (Basis-Eingabe, Ausgabe). */
export const MODELLKATALOG = Object.freeze({
  "claude-haiku-5-5": Object.freeze({ stufe: 1, eingabeUsdJeMTok: 0.5, ausgabeUsdJeMTok: 2.5, bestaetigt: true, quelle: QUELLE,
    hinweis: "Preisstufe für Eingaben über 100.000 Token (konservativ; darunter 0,10 / 0,50 USD je MTok)." }),
  "claude-sonnet-5-5": Object.freeze({ stufe: 2, eingabeUsdJeMTok: 2, ausgabeUsdJeMTok: 10, bestaetigt: true, quelle: QUELLE }),
  "claude-opus-5-5": Object.freeze({ stufe: 3, eingabeUsdJeMTok: 4, ausgabeUsdJeMTok: 20, bestaetigt: true, quelle: QUELLE }),
});

/** Belegte Preisfaktoren der Doku. */
export const PREISFAKTOREN = Object.freeze({
  datenresidenzUs: Object.freeze({ faktor: 1.1, quelle: `${QUELLEN.preise}#data-residency-pricing`, abgerufen: ABRUFDATUM }),
});

/** K3: kein Anthropic-Wert, deshalb unbestätigt; konservativ hoch angesetzt. */
export const WECHSELKURS_VORGABE = Object.freeze({ euroJeUsd: 1, bestaetigt: false, quelle: null,
  hinweis: "Kein Wert aus der Anthropic-Doku; vom Betreiber zu bestätigen oder zu setzen." });

const KENNUNG = /^[a-z0-9][a-z0-9._-]{0,63}$/;
const DATUM = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
const ganzePlus = (v) => Number.isInteger(v) && v > 0;
const preis = (v) => typeof v === "number" && Number.isFinite(v) && v > 0 && v < 1000;
const nurEigene = (o, erlaubt) => !!o && typeof o === "object" && !Array.isArray(o)
  && Object.getOwnPropertyNames(o).every((k) => erlaubt.includes(k));
const fehler = (was) => new Error(`Modellkatalog ungültig: ${was}`);

/** Prüft einen Katalog (eigener oder vom Betreiber gesetzter); wirft bei jeder Abweichung. */
/** K5/K6: Annahmen des Kostenrechners, die der Live-Adapter (Stufe 3) einhalten muss. */
export const KOSTEN_ANNAHMEN = Object.freeze({
  promptCaching: false,
  cacheHinweis: "kostenIst kennt keine Cache-Token: Adapter ohne Prompt-Caching, oder Cache-Token vollständig in eingabeToken einrechnen.",
  eingabeObergrenze: "UTF-8-Bytes des Faktenpakets + EINGABE_ZUSCHLAG_TOKEN (limits.eingabeTokenObergrenze); Adapter begrenzt zusätzlich per Tokenzählung.",
});

export function katalogPruefen(k) {
  if (!nurEigene(k, Object.getOwnPropertyNames(k || {})) || !Object.keys(k).length) throw fehler("leer oder kein Objekt");
  const stufen = new Map();
  for (const [id, e] of Object.entries(k)) {
    if (!KENNUNG.test(id)) throw fehler("Kennung");
    if (!nurEigene(e, ["stufe", "eingabeUsdJeMTok", "ausgabeUsdJeMTok", "bestaetigt", "quelle", "hinweis"])) throw fehler("Felder");
    if (![1, 2, 3].includes(e.stufe)) throw fehler("Stufe");
    if (!preis(e.eingabeUsdJeMTok) || !preis(e.ausgabeUsdJeMTok)) throw fehler("Preis");
    if (typeof e.bestaetigt !== "boolean") throw fehler("bestaetigt");
    if (e.hinweis !== undefined && typeof e.hinweis !== "string") throw fehler("Hinweis");
    const q = e.quelle;
    if (!nurEigene(q, ["preis", "kennung", "abgerufen"]) || typeof q.preis !== "string" || typeof q.kennung !== "string"
      || !q.preis.startsWith(DOKU) || !q.kennung.startsWith(DOKU) || typeof q.abgerufen !== "string" || !DATUM.test(q.abgerufen)) throw fehler("Fundstelle");
    if (stufen.has(e.stufe)) throw fehler("Stufe doppelt");
    stufen.set(e.stufe, id);
  }
  const vorhanden = [...stufen.keys()].sort();
  if (vorhanden.some((s, i) => s !== i + 1)) throw fehler("Stufen lückenhaft");
  return stufen;
}

/**
 * Model Registry (registry.mjs) aus dem Katalog: Stufe → Kennung, Ort „extern“.
 * @param {{ version: string, hoechsteStufe?: number, katalog?: object, unbestaetigteZulassen?: boolean }} a
 */
export function registryAusKatalog(a) {
  if (!nurEigene(a, ["version", "hoechsteStufe", "katalog", "unbestaetigteZulassen"])) throw fehler("Angaben");
  const katalog = a.katalog ?? MODELLKATALOG;
  const stufen = katalogPruefen(katalog);
  const hoechste = a.hoechsteStufe ?? Math.max(...stufen.keys());
  if (![1, 2, 3].includes(hoechste) || !stufen.has(hoechste)) throw fehler("hoechsteStufe");
  /** @type {Record<string, string>} */
  const tabelle = {};
  for (let s = 1; s <= hoechste; s++) {
    const id = stufen.get(s);
    if (!katalog[id].bestaetigt && a.unbestaetigteZulassen !== true) throw fehler(`Stufe ${s} unbestätigt`);
    tabelle[String(s)] = id;
  }
  return erzeugeRegistry({ version: a.version, modellOrt: "extern", stufen: tabelle });
}

/**
 * Kostenrechner für das €-Budget (B9): Höchstwert je Stufe vor dem Aufruf, Istkosten nach der Nutzung.
 * @param {{ registry: any, katalog?: object, ausgabeTokenMax: number, eingabeTokenMax?: number, euroJeUsd?: number,
 *   aufschlag?: number, unbestaetigteZulassen?: boolean }} a
 */
export function erzeugeKostenrechner(a) {
  if (!nurEigene(a, ["registry", "katalog", "ausgabeTokenMax", "eingabeTokenMax", "euroJeUsd", "aufschlag", "unbestaetigteZulassen"])) throw fehler("Angaben");
  const { registry } = a;
  if (!registry || typeof registry !== "object" || typeof registry.modellFuer !== "function") throw fehler("Registry");
  const katalog = a.katalog ?? MODELLKATALOG;
  katalogPruefen(katalog);
  const eingabeMax = a.eingabeTokenMax ?? EINGABE_GRENZEN.gross;
  const kurs = a.euroJeUsd ?? WECHSELKURS_VORGABE.euroJeUsd;
  const aufschlag = a.aufschlag ?? PREISFAKTOREN.datenresidenzUs.faktor;
  if (!ganzePlus(a.ausgabeTokenMax) || !ganzePlus(eingabeMax)) throw fehler("Tokengrenzen");
  if (typeof kurs !== "number" || !Number.isFinite(kurs) || kurs <= 0 || kurs > 10) throw fehler("Kurs");
  if (typeof aufschlag !== "number" || !Number.isFinite(aufschlag) || aufschlag < 1 || aufschlag > 10) throw fehler("Aufschlag");
  const zulassen = a.unbestaetigteZulassen === true;

  const eintrag = (stufe) => {
    if (!Number.isInteger(stufe)) return null;
    const id = registry.modellFuer(stufe);
    const e = typeof id === "string" && Object.hasOwn(katalog, id) ? katalog[id] : null;
    if (!e || e.stufe !== stufe || (!e.bestaetigt && !zulassen)) return null;
    return e;
  };
  /* Aufrunden auf ganze Mikroeuro; das kleine Epsilon fängt Gleitkommareste (0,1045 × 10⁶ = 104500,00000001). */
  const mikro = (e, ein, aus) => Math.ceil(((ein * e.eingabeUsdJeMTok + aus * e.ausgabeUsdJeMTok) / 1e6) * aufschlag * kurs * MIKRO_JE_EURO - 1e-6);
  const tok = (v) => Number.isInteger(v) && v >= 0;

  return Object.freeze({
    /** @param {number} stufe @returns {number|null} */
    kostenMaxJeStufe(stufe) { const e = eintrag(stufe); return e ? mikro(e, eingabeMax, a.ausgabeTokenMax) : null; },
    /** @param {number} stufe @param {{ eingabeToken: number, ausgabeToken: number }} nutzung @returns {number|null} */
    kostenIst(stufe, nutzung) {
      const e = eintrag(stufe);
      if (!e || !nutzung || typeof nutzung !== "object" || !tok(nutzung.eingabeToken) || !tok(nutzung.ausgabeToken)) return null;
      return mikro(e, nutzung.eingabeToken, nutzung.ausgabeToken);
    },
  });
}
