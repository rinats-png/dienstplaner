/* ==========================================================================
   INTELLIGENCE — P-10 GEGENRECHNUNG FÜR UNPERSÖNLICHE KENNZAHLEN (WP-I12 / WP-I21)

   Reines Modul außerhalb von gateway/: keine Importe aus gateway/ oder anbieter/,
   kein Netz, kein Dateizugriff, keine Umgebungsvariable. Bildet `gegenrechnungErzeugen`
   (engine/rechenkern.mjs) auf unpersönliche `kennzahl.wert`-Fakten (plan.*, F4, F10,
   F11, F12, F14) sowie aliasfreie Prüfzahlen ab — strikt fail closed bei fehlenden,
   ungültigen, widersprüchlichen oder abweichenden Fakten und Zahlen.
   ========================================================================== */
import { gegenrechnungErzeugen, KENNZAHLEN } from "../../engine/rechenkern.mjs";
import { leitstandKennzahlenGeprueft } from "./leitstand-fakten.mjs";
import { personalansatzKennzahlenGeprueft, personalansatzGegenrechnung, ausgabeZahlenInMenge } from "./personalansatz-fakten.mjs";
import { schichtmodellKennzahlenGeprueft } from "./schichtmodell-fakten.mjs";
import { gutachtenKennzahlenGeprueft, gutachtenGegenrechnung, gutachtenTextZulaessig } from "./gutachten.mjs";
import { planvorschlagKennzahlenGeprueft, planvorschlagGegenrechnung, planvorschlagTextZulaessig } from "./planvorschlag-fakten.mjs";
import { regelKonflikteFakten } from "../../vorgaben-konflikte.mjs";
import { personenzuordnungPruefen, rueckzuordnungPruefen, ARBGZ_MIN_RUHEZEIT_MIN } from "./personenzuordnung-pruefung.mjs";

export { personenzuordnungPruefen, rueckzuordnungPruefen, ARBGZ_MIN_RUHEZEIT_MIN };

const LEITSTAND_FUNKTIONEN = new Set(["F4", "F11", "F12"]);
const PERSONALANSATZ_FUNKTIONEN = new Set(["F10", "F14"]);
const KENNZAHL_FUNKTIONEN = new Set([...LEITSTAND_FUNKTIONEN, ...PERSONALANSATZ_FUNKTIONEN]);
const STRENGE_AUSGABE_ZAHLEN = new Set([...KENNZAHL_FUNKTIONEN, "F6"]);
const WERT_BETRAG_MAX = 1_000_000;
const TAG = /^\d{4}-\d{2}-\d{2}$/;

const istObj = (w) => !!w && typeof w === "object" && !Array.isArray(w);
const istThenable = (w) => (typeof w === "object" || typeof w === "function") && w !== null && typeof w.then === "function";
const normNull = (n) => (Object.is(n, -0) ? 0 : n);
const istDatum = (s) => typeof s === "string" && TAG.test(s) && !Number.isNaN(Date.parse(`${s}T00:00:00Z`))
  && new Date(`${s}T00:00:00Z`).toISOString().slice(0, 10) === s;
const istZeitraum = (z) => istObj(z) && istDatum(z.von) && istDatum(z.bis) && z.bis >= z.von;

/**
 * Validiert und indexiert unpersönliche `kennzahl.wert`-Fakten nach `ref`.
 * @param {any} liste
 * @returns {Map<string, number> | null}
 */
function kennzahlMap(liste) {
  if (!Array.isArray(liste)) return null;
  /** @type {Map<string, number>} */
  const map = new Map();
  for (const f of liste) {
    if (!istObj(f) || f.feld !== "kennzahl.wert") return null;
    if (f.art !== undefined && f.art !== "zahl") return null;
    if (f.alias !== undefined || f.person !== undefined || f.datum !== undefined || f.bezugAlias !== undefined) return null;
    if (typeof f.ref !== "string" || f.ref.length === 0) return null;
    if (typeof f.wert !== "number" || !Number.isFinite(f.wert) || Math.abs(f.wert) > WERT_BETRAG_MAX) return null;
    if (map.has(f.ref)) return null;
    map.set(f.ref, normNull(f.wert));
  }
  return map;
}

/** @param {Map<string, number>} a @param {Map<string, number>} b */
function mapsGleich(a, b) {
  if (a.size !== b.size) return false;
  for (const [k, v] of a) if (!b.has(k) || !Object.is(b.get(k), v)) return false;
  return true;
}

const wertVon = (x, a) => (typeof x === "function" ? x(a) : x);

/** Extrahiert streng fail-closed nur die im F5-Fremdtext enthaltenen nicht-negativen Zahlen und ISO-Daten. */
function f5FremdtextZahlen(fremdtext) {
  const zahlen = new Set();
  const daten = [];
  for (const block of fremdtext) {
    const t = typeof block === "string" ? block : (istObj(block) && typeof block.text === "string" ? block.text : null);
    if (t === null) return null;
    const s = t.normalize("NFKC");
    let bereinigt = s;
    for (const m of s.matchAll(/\b\d{4}-\d{2}-\d{2}\b/g)) {
      if (istDatum(m[0])) {
        daten.push(m[0]);
        bereinigt = bereinigt.replace(m[0], " ");
      }
    }
    for (const m of bereinigt.matchAll(/\d+(?:[.,]\d+)?/g)) {
      const n = Number(m[0].replace(",", "."));
      if (Number.isFinite(n) && Math.abs(n) <= WERT_BETRAG_MAX) zahlen.add(normNull(n));
    }
  }
  return { zahlen, daten };
}

/**
 * Erzeugt einen synchronen P-10-Gegenrechnungshaken (`{ ausgabe, paket } => { ok }`).
 * `sichtFuer` liefert die Rollensicht des Betriebs; `heute` das Tagesdatum (JJJJ-MM-TT).
 * Abgrenzung (P2-6): Funktionen außerhalb von `F4`/`F6`/`F10`/`F11`/`F12`/`F14` ohne
 * `kennzahl.wert`-Fakten werden hier (bei `zeitraum !== null`) ohne Sichtabruf durchgelassen
 * und verbleiben bei den Prüfregeln P-01…P-09 in `gateway/pruefer.mjs`.
 * @param {{
 *   sichtFuer: (a: { ausgabe: any, paket: any }) => any,
 *   heute: string | (() => string),
 *   merkmale?: string[] | ((a: { ausgabe: any, paket: any }) => string[]),
 *   ausfaelle?: any[] | ((a: { ausgabe: any, paket: any }) => any[]),
 *   vergleich?: any | ((a: { ausgabe: any, paket: any }) => any),
 *   personalansatz?: { parameter?: any, imTarif?: boolean } | ((a: { ausgabe: any, paket: any }) => { parameter?: any, imTarif?: boolean }),
 *   planvorschlag?: { bericht: any, varianten?: any[] } | ((a: { ausgabe: any, paket: any }) => { bericht: any, varianten?: any[] } | null),
 *   personenzuordnung?: Record<string, any> | ((a: { ausgabe: any, paket: any }) => Record<string, any> | null),
 * }} o
 */
export function rechenkernGegenrechnungErzeugen(o) {
  if (!istObj(o) || typeof o.sichtFuer !== "function" || !(typeof o.heute === "function" || istDatum(o.heute))) {
    throw new TypeError("Optionen für Gegenrechnung ungültig.");
  }
  const tagLesen = () => (typeof o.heute === "function" ? o.heute() : o.heute);

  return (a) => {
    try {
      if (!istObj(a) || !istObj(a.ausgabe) || !istObj(a.paket)) return { ok: false };
      const { ausgabe, paket } = a;
      if (typeof paket.funktion !== "string" || !Array.isArray(paket.fakten)) return { ok: false };
      const funktion = paket.funktion;
      const zeitraum = paket.zeitraum;

      /* P1-1: Sperrwort-, Struktur- und Grenzprüfungen für F10/F14/F13/F18 immer vor dem zeitraum:null-Ausstieg ausführen. */
      if (PERSONALANSATZ_FUNKTIONEN.has(funktion) && personalansatzGegenrechnung({ ausgabe, paket }).ok !== true) {
        return { ok: false };
      }
      if (funktion === "F13" && ausgabe.text !== undefined && !planvorschlagTextZulaessig(ausgabe.text)) {
        return { ok: false };
      }
      if (funktion === "F18" && ausgabe.text !== undefined && !gutachtenTextZulaessig(ausgabe.text)) {
        return { ok: false };
      }
      /* Unabhängige deterministische Personenzuordnungs- und K04-Prüfung (fail closed bei jeder Abweichung). */
      if (ausgabe.automatischUebernehmen === true || ausgabe.regelUebersteuern === true
        || ausgabe.veroeffentlicht === true || (ausgabe.entscheidungsrecht !== undefined && ausgabe.entscheidungsrecht !== "mensch")) {
        return { ok: false };
      }
      if (ausgabe.zuordnungen !== undefined || o.personenzuordnung !== undefined) {
        const pzRoh = wertVon(o.personenzuordnung, a);
        if (istThenable(pzRoh) || !istObj(pzRoh)) return { ok: false };
        const zuordnungen = ausgabe.zuordnungen !== undefined ? ausgabe.zuordnungen : pzRoh.zuordnungen;
        const pzErg = personenzuordnungPruefen({ ...pzRoh, zuordnungen, oberflaeche: ausgabe });
        if (!pzErg || pzErg.ok !== true) return { ok: false };
      }

      const roheKennzahlen = [];
      for (const f of paket.fakten) {
        if (!istObj(f)) return { ok: false };
        if (f.feld === "kennzahl.wert") roheKennzahlen.push(f);
      }
      const alleKennzahlen = kennzahlMap(roheKennzahlen);
      if (!alleKennzahlen) return { ok: false };

      const planFakten = [];
      const domainFakten = [];
      for (const [ref, wert] of alleKennzahlen) {
        const eintrag = { feld: "kennzahl.wert", ref, wert };
        if (Object.hasOwn(KENNZAHLEN, ref)) planFakten.push(eintrag);
        else domainFakten.push(eintrag);
      }
      if (funktion === "F13" && (domainFakten.length > 0 || planFakten.length === 0)
        && planvorschlagGegenrechnung({ ausgabe, paket }).ok !== true) {
        return { ok: false };
      }
      if (funktion === "F18" && (domainFakten.length > 0 || planFakten.length === 0)
        && gutachtenGegenrechnung({ ausgabe, paket }).ok !== true) {
        return { ok: false };
      }

      if (zeitraum === null) {
        if (planFakten.length > 0 || domainFakten.length > 0) return { ok: false };
        if (funktion === "F5" && Array.isArray(paket.fremdtext) && paket.fremdtext.length > 0) {
          const f5 = f5FremdtextZahlen(paket.fremdtext);
          if (!f5) return { ok: false };
          return { ok: ausgabeZahlenInMenge(ausgabe, f5.zahlen, { jeRef: alleKennzahlen, erlaubteDaten: f5.daten }) };
        }
        return { ok: ausgabeZahlenInMenge(ausgabe, new Set(), { jeRef: alleKennzahlen }) };
      }
      /* P2-6: Funktionen außerhalb F4/F6/F10/F11/F12/F14 ohne kennzahl.wert-Fakten früh durchlassen. */
      if (!STRENGE_AUSGABE_ZAHLEN.has(funktion) && planFakten.length === 0 && domainFakten.length === 0) {
        return { ok: true };
      }
      if (!istZeitraum(zeitraum)) return { ok: false };
      const tag = tagLesen();
      if (istThenable(tag) || !istDatum(tag)) return { ok: false };

      const sicht = o.sichtFuer(a);
      if (istThenable(sicht) || !istObj(sicht)) return { ok: false };

      if (planFakten.length > 0) {
        const merkmale = wertVon(o.merkmale, a);
        const ausfaelle = wertVon(o.ausfaelle, a);
        const vergleich = wertVon(o.vergleich, a);
        if (istThenable(merkmale) || istThenable(ausfaelle) || istThenable(vergleich)) return { ok: false };
        const optionen = {
          zeitraum,
          heute: tag,
          ...(merkmale !== undefined ? { merkmale } : {}),
          ...(ausfaelle !== undefined ? { ausfaelle } : {}),
          ...(vergleich !== undefined ? { vergleich } : {}),
        };
        const kernPruefer = gegenrechnungErzeugen(() => ({ sicht, fakten: planFakten, optionen }));
        if (kernPruefer(a).ok !== true) return { ok: false };
      }

      if (LEITSTAND_FUNKTIONEN.has(funktion) && (domainFakten.length > 0 || planFakten.length === 0)) {
        const sollRoh = leitstandKennzahlenGeprueft(funktion, sicht, tag, zeitraum.von.slice(0, 7));
        const soll = sollRoh ? kennzahlMap(sollRoh) : null;
        const ist = kennzahlMap(domainFakten);
        if (!soll || !ist || !mapsGleich(soll, ist)) return { ok: false };
      } else if (PERSONALANSATZ_FUNKTIONEN.has(funktion) && (domainFakten.length > 0 || planFakten.length === 0)) {
        const paRoh = wertVon(o.personalansatz, a);
        if (istThenable(paRoh) || (paRoh !== undefined && !istObj(paRoh))) return { ok: false };
        const paOpt = paRoh || {};
        const sollRoh = personalansatzKennzahlenGeprueft(funktion, sicht, zeitraum, tag, paOpt);
        const soll = sollRoh ? kennzahlMap(sollRoh) : null;
        const ist = kennzahlMap(domainFakten);
        if (!soll || !ist || !mapsGleich(soll, ist)) return { ok: false };
      } else if (funktion === "F8" && domainFakten.length > 0) {
        const stichtag = istDatum(zeitraum && zeitraum.von) ? zeitraum.von : tag;
        const sollRoh = schichtmodellKennzahlenGeprueft(sicht, stichtag);
        const soll = sollRoh ? kennzahlMap(sollRoh) : null;
        const ist = kennzahlMap(domainFakten);
        if (!soll || !ist || !mapsGleich(soll, ist)) return { ok: false };
      } else if (funktion === "F18" && domainFakten.length > 0) {
        const sollRoh = gutachtenKennzahlenGeprueft(sicht, zeitraum.von.slice(0, 7), tag);
        const soll = sollRoh ? kennzahlMap(sollRoh) : null;
        const ist = kennzahlMap(domainFakten);
        if (!soll || !ist || !mapsGleich(soll, ist)) return { ok: false };
      } else if (funktion === "F13" && domainFakten.length > 0) {
        const pvRoh = wertVon(o.planvorschlag, a);
        if (istThenable(pvRoh) || !istObj(pvRoh) || !pvRoh.bericht) return { ok: false };
        const sollRoh = planvorschlagKennzahlenGeprueft(pvRoh.bericht, pvRoh.varianten);
        const soll = sollRoh ? kennzahlMap(sollRoh) : null;
        const ist = kennzahlMap(domainFakten);
        if (!soll || !ist || !mapsGleich(soll, ist)) return { ok: false };
      } else if (funktion === "F17" && domainFakten.length > 0) {
        const sollRoh = regelKonflikteFakten(sicht, zeitraum).filter((f) => f.feld === "kennzahl.wert");
        const soll = kennzahlMap(sollRoh);
        const ist = kennzahlMap(domainFakten);
        if (!soll || !ist || !mapsGleich(soll, ist)) return { ok: false };
      } else if (domainFakten.length > 0) {
        return { ok: false };
      }

      if (STRENGE_AUSGABE_ZAHLEN.has(funktion)) {
        const erlaubteWerte = new Set(alleKennzahlen.values());
        /* Exakte Paket-/Zeitraumgrenzen, Tagesdatum, Paketmonate und im Paket geführte ISO-Daten vor dem Zahlenscan maskieren. */
        const erlaubteDaten = [];
        const erlaubteMonate = [];
        const datumDazu = (d) => { if (istDatum(d) && !erlaubteDaten.includes(d)) erlaubteDaten.push(d); };
        const monatDazu = (m) => { if (typeof m === "string" && /^\d{4}-(?:0[1-9]|1[0-2])$/.test(m) && !erlaubteMonate.includes(m)) erlaubteMonate.push(m); };
        datumDazu(zeitraum.von);
        datumDazu(zeitraum.bis);
        datumDazu(tag);
        monatDazu(zeitraum.von.slice(0, 7));
        monatDazu(zeitraum.bis.slice(0, 7));
        monatDazu(paket.regelstand);
        monatDazu(paket.tarifstand);
        if (istObj(paket.versionen)) {
          monatDazu(paket.versionen.regelstand);
          monatDazu(paket.versionen.tarifstand);
        }
        for (const f of paket.fakten) {
          if (f.art === "datum") datumDazu(f.wert);
          datumDazu(f.datum);
          datumDazu(f.bis);
        }
        if (!ausgabeZahlenInMenge(ausgabe, erlaubteWerte, { jeRef: alleKennzahlen, erlaubteDaten, erlaubteMonate })) return { ok: false };
      }
      return { ok: true };
    } catch { return { ok: false }; }
  };
}
