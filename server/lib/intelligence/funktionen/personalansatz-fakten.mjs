/* ==========================================================================
   INTELLIGENCE — FAKTEN FÜR F10 (Personalansatz) UND F14 (Was wäre, wenn) (nur für Gateway mit Attrappe)

   Die Zahlen rechnet lib/personalansatz.mjs ohne Modell. Ein Modelltext bekäme nur die Summen des Betriebs: keine Person,
   kein Name, keine Einheit, keine Abwesenheitsart. Nichts ist verdrahtet: keine Route, keine Ablage, kein process.env.
   ========================================================================== */
import { personalansatz, szenarioVergleich, PERSONALANSATZ_KENNZAHLEN, SZENARIO_KENNZAHLEN, TAGE_GRENZEN } from "../../personalansatz.mjs";
import { mitTagesdatum } from "../../engine/zeit.mjs";
import { between } from "../../regelwerk.mjs";
import { funktionEintrag, rolleDarf } from "../positivliste.mjs";
import { sperrlisteBilden, textPruefen, bekannteAliasPlatzhalterEntfernen } from "../leckpruefung.mjs";

const fakt = (ref, wert, einheit) => (einheit === "h" || einheit === "%"
  ? { feld: "kennzahl.wert", ref, wert, einheit }
  : { feld: "kennzahl.wert", ref, wert });

/**
 * Rechnet F10/F14-Kennzahlen geprüft: gibt `null` ohne Tarif, bei ungültiger Eingabe oder bei Rechenfehler zurück
 * (fail closed für P-10-Gegenrechnung, unterscheidet Fehler von leeren gültigen Kennzahlen).
 * @param {string} funktion @param {any} sicht @param {{ von: string, bis: string }} zeitraum @param {string} heute
 * @param {{ parameter?: any, imTarif?: boolean }} [opt]
 * @returns {Array<{ feld: string, ref: string, wert: number, einheit?: "h" | "%" }> | null}
 */
export function personalansatzKennzahlenGeprueft(funktion, sicht, zeitraum, heute, opt = {}) {
  if (!istObj(opt) || opt.imTarif !== true || (funktion !== "F10" && funktion !== "F14")
    || !istObj(zeitraum) || !istIsoDatum(zeitraum.von) || !istIsoDatum(zeitraum.bis) || zeitraum.bis < zeitraum.von
    || !istIsoDatum(heute)) return null;
  const bereich = { von: zeitraum.von, tage: between(zeitraum.von, zeitraum.bis) + 1 };
  if (bereich.tage > TAGE_GRENZEN.max) return null;
  return /** @type {any[] | null} */ (mitTagesdatum(heute, () => {
    if (funktion === "F10") {
      const r = personalansatz(sicht, bereich);
      return r && r.ok
        ? PERSONALANSATZ_KENNZAHLEN.filter((k) => r.gesamt[k.id] !== null).map((k) => fakt(k.id, r.gesamt[k.id], k.einheit))
        : null;
    }
    const r = szenarioVergleich(sicht, opt.parameter, bereich);
    if (!r || !r.ok) return null;
    return SZENARIO_KENNZAHLEN.flatMap((k, i) => (r.unterschiede[i].differenz === null ? [] : [
      fakt(`basis_${k.id}`, r.basis[k.id], k.einheit),
      fakt(`variante_${k.id}`, r.variante[k.id], k.einheit),
      fakt(`differenz_${k.id}`, r.unterschiede[i].differenz, k.einheit),
    ]));
  }));
}

/**
 * Faktenquelle des Gateways (WP-I12). Die Sicht ist die Rollensicht des Faktenpakets; `parameter` (F14) und `imTarif` (Enterprise) legt der Server
 * fest; ohne `imTarif: true` gibt es keine Fakten.
 * @param {() => string} heute JJJJ-MM-TT @param {{ parameter?: any, imTarif?: boolean }} [opt]
 */
export const personalansatzFaktenquelle = (heute, opt = {}) => ({ funktion, sicht, zeitraum }) => {
  const tag = typeof heute === "function" ? heute() : heute;
  return personalansatzKennzahlenGeprueft(funktion, sicht, zeitraum, tag, opt) || [];
};

/* Sperrwörter F10/F14 (Spezifikation: kein Personalabbau-Vokabular, keine Euro-Beträge). */
const SPERRWOERTER = /zu viel|überflüssig|überbesetz|einspar|abbau|\bstellen\b|planstelle|euro|€/i;
const WERT_BETRAG_MAX = 1_000_000;
const STEUER_OHNE_WS = /(?![\t\n\r])\p{Cc}/u;
const FORMATZEICHEN = /\p{Cf}/u;
const UNSICHTBAR_ZAHL_UMGEBUNG = /[\u034f\u180e]|[\d.,+\-\u2212\p{Pd}]\p{Mn}|\p{Mn}[\d.,]/u;
const NICHT_ASCII_ZIFFER = /(?![0-9])\p{Nd}/u;
const ZAHL_NOTATION = /\d[eExXbBoO][+-]?\d|\b0[xX][0-9A-Fa-f]+\b/;
const TAUSENDER_TRENNER = /\d[ \u00A0\u202F'’_]\d{3}(?!\d)/;
const TAUSENDER_MUSTER = /^\d{1,3}(?:[.,]\d{3})+$/;
const FUNKTIONS_ID_MUSTER = /\bF(?:1[0-8]|[1-9]|7[AB])\b/g;
const ZAHL_MUSTER = /(?<!\d)([-+\u2212\p{Pd}]?)(\d+(?:[.,]\d+)*|[.,]\d+)/gu;
const MINUS_ZEICHEN = /[-\u2212\p{Pd}]/u;
const TAG = /^\d{4}-\d{2}-\d{2}$/;
const AUSGABE_SCHLUESSEL = new Set(["text", "bausteine"]);
const BAUSTEIN_SCHLUESSEL = new Set(["id", "parameter"]);
const PARAM_SCHLUESSEL = new Set(["name", "wert", "ref", "kennzahl"]);
const GANZZAHL_IDS = new Set(["unterbesetzt", "qualOhneReserve", "befundeSchwer", "befundeRuhezeit"]);
const PROZENT_IDS = new Set(["deckungsgrad"]);
const NICHT_NEGATIV_IDS = new Set(["bedarfStunden", "kapazitaetStunden", "kapazitaetsgrad"]);
const PERSONALANSATZ_IDS = new Set(PERSONALANSATZ_KENNZAHLEN.map((k) => k.id));
const SZENARIO_IDS = new Set(SZENARIO_KENNZAHLEN.map((k) => k.id));
const EINHEIT_JE_ID = new Map(SZENARIO_KENNZAHLEN.map((k) => [k.id, k.einheit]));

const istObj = (w) => !!w && typeof w === "object" && !Array.isArray(w);
const nurSchluessel = (obj, erlaubt) => {
  const proto = Object.getPrototypeOf(obj);
  if (proto !== Object.prototype && proto !== null) return false;
  if (Object.getOwnPropertySymbols(obj).length > 0) return false;
  return Object.getOwnPropertyNames(obj).every((k) => erlaubt.has(k));
};
const normNull = (n) => (Object.is(n, -0) ? 0 : n);
const runden = (x) => normNull(Math.round(x * 10) / 10);
const normSperrtext = (s) => {
  const ohneCf = s.normalize("NFKC").replace(/[\p{Cf}\u034f\u180e]/gu, "");
  return `${ohneCf.normalize("NFC")}\n${ohneCf.replace(/\p{Mn}/gu, "").normalize("NFC")}\n${ohneCf.normalize("NFD").replace(/\p{Mn}/gu, "")}`;
};
const istIsoDatum = (s) => typeof s === "string" && TAG.test(s) && !Number.isNaN(Date.parse(`${s}T00:00:00Z`))
  && new Date(`${s}T00:00:00Z`).toISOString().slice(0, 10) === s;
const reEscape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

function grenzeOk(id, wert) {
  if (PROZENT_IDS.has(id)) return wert >= 0 && wert <= 100;
  if (GANZZAHL_IDS.has(id)) return Number.isInteger(wert) && wert >= 0;
  if (NICHT_NEGATIV_IDS.has(id)) return wert >= 0;
  return true;
}

function einheitOk(id, einheit) {
  if (einheit === undefined) return true;
  const soll = EINHEIT_JE_ID.get(id);
  if (soll === "h") return einheit === "h";
  if (soll === "%") return einheit === "%" || einheit === "prozent";
  return false;
}

const UHRZEIT_MUSTER = /^([01]?\d|2[0-3]):([0-5]\d)$/;
const REF_MUSTER = /^[A-Za-z][A-Za-z0-9_.-]{0,120}$/;
const MONAT_MUSTER = /^\d{4}-(?:0[1-9]|1[0-2])$/;

/**
 * Prüft einen String gegen den gehärteten Zahlen-Parser.
 * Restgrenze (P2-8/P2-9): Zahlwörter („fünf“, „Dutzend“) prüft vorgeschaltet `gateway/pruefer.mjs` (P-02);
 * im Freitext erfolgt hier Mengenabgleich gegen `erlaubteWerte` (keine Zuordnung zu einem Satzsubjekt).
 * @param {unknown} text
 * @param {ReadonlySet<number>} erlaubteWerte
 * @param {readonly string[]} [erlaubteDaten]
 * @param {boolean} [mindestensEineZahl]
 * @param {readonly string[]} [erlaubteZeiten]
 * @param {readonly string[]} [erlaubteRefs]
 * @param {readonly string[]} [erlaubteMonate]
 */
function zahlenAusTextPruefen(text, erlaubteWerte, erlaubteDaten = [], mindestensEineZahl = false, erlaubteZeiten = [], erlaubteRefs = [], erlaubteMonate = []) {
  if (typeof text !== "string") return false;
  const s = text.normalize("NFKC").normalize("NFC");
  if (FORMATZEICHEN.test(s) || STEUER_OHNE_WS.test(s) || UNSICHTBAR_ZAHL_UMGEBUNG.test(s) || NICHT_ASCII_ZIFFER.test(s)) return false;
  let bereinigt = s;
  for (const d of erlaubteDaten) {
    if (!istIsoDatum(d)) continue;
    bereinigt = bereinigt.replace(new RegExp(`(?<![\\d-])${reEscape(d)}(?![\\d-])`, "g"), " ");
    const [jj, mm, tt] = d.split("-");
    const tMuster = tt.startsWith("0") ? `0?${tt.slice(1)}` : tt;
    const mMuster = mm.startsWith("0") ? `0?${mm.slice(1)}` : mm;
    bereinigt = bereinigt.replace(new RegExp(`(?<![\\d-]|\\d\\.)${tMuster}\\.${mMuster}\\.${jj}(?!\\d|\\.\\d)`, "g"), " ");
  }
  for (const ym of erlaubteMonate) {
    if (typeof ym !== "string" || !MONAT_MUSTER.test(ym)) continue;
    bereinigt = bereinigt.replace(new RegExp(`(?<![\\d-])${reEscape(ym)}(?![\\d-])`, "g"), " ");
  }
  for (const z of erlaubteZeiten) {
    if (typeof z !== "string") continue;
    const m = UHRZEIT_MUSTER.exec(z);
    if (!m) continue;
    const std = m[1].padStart(2, "0");
    const stdMuster = std.startsWith("0") ? `0?${std.slice(1)}` : std;
    bereinigt = bereinigt.replace(new RegExp(`(?<![\\d:])${stdMuster}:${m[2]}(?![\\d:])`, "g"), " ");
  }
  const refsBereinigt = [...new Set(erlaubteRefs.filter((r) => typeof r === "string" && /\d/.test(r) && REF_MUSTER.test(r)))]
    .sort((a, b) => b.length - a.length);
  for (const ref of refsBereinigt) {
    bereinigt = bereinigt.replace(new RegExp(`(?<![A-Za-z0-9_.-])${reEscape(ref)}(?![A-Za-z0-9_.-])`, "gi"), " ");
  }
  bereinigt = bereinigt.replace(FUNKTIONS_ID_MUSTER, " ");
  if (ZAHL_NOTATION.test(bereinigt) || TAUSENDER_TRENNER.test(bereinigt)) return false;
  const mitVz = bereinigt.replace(/\bminus\s+(?=\d|[.,]\d)/gi, "-").replace(/\bplus\s+(?=\d|[.,]\d)/gi, "+");
  let treffer = 0;
  for (const m of mitVz.matchAll(ZAHL_MUSTER)) {
    const [, vz, ziffern] = m;
    if (TAUSENDER_MUSTER.test(ziffern)) return false;
    if ((ziffern.match(/[.,]/g) || []).length > 1) return false;
    const betrag = Number(ziffern.replace(",", "."));
    if (!Number.isFinite(betrag)) return false;
    const wert = normNull(MINUS_ZEICHEN.test(vz) ? -betrag : betrag);
    if (!erlaubteWerte.has(wert)) return false;
    treffer++;
  }
  return !mindestensEineZahl || treffer >= 1;
}

/**
 * Prüft fail-closed mit strikter Schlüssel- und Typ-Allowlist (`text`, `bausteine[].{id,parameter}`,
 * `parameter[].{name?,ref?,kennzahl?,wert}` mit `wert` ∈ `number | string`), dass jede Zahl exakt in
 * `erlaubteWerte` bzw. (bei `ref`/`kennzahl` oder passendem `name`) exakt an `jeRef` gebunden ist.
 * @param {any} ausgabe
 * @param {ReadonlySet<number>} erlaubteWerte
 * @param {{ jeRef?: ReadonlyMap<string, number>, erlaubteDaten?: readonly string[], erlaubteZeiten?: readonly string[], erlaubteRefs?: readonly string[], erlaubteMonate?: readonly string[] }} [opt]
 */
export function ausgabeZahlenInMenge(ausgabe, erlaubteWerte, opt = {}) {
  if (!istObj(ausgabe) || !nurSchluessel(ausgabe, AUSGABE_SCHLUESSEL)) return false;
  if (ausgabe.text === undefined && ausgabe.bausteine === undefined) return false;
  const erlaubteDaten = Array.isArray(opt.erlaubteDaten) ? opt.erlaubteDaten : [];
  const erlaubteZeiten = Array.isArray(opt.erlaubteZeiten) ? opt.erlaubteZeiten : [];
  const erlaubteMonate = Array.isArray(opt.erlaubteMonate) ? opt.erlaubteMonate : [];
  const jeRef = opt.jeRef instanceof Map ? opt.jeRef : null;
  const erlaubteRefs = [
    ...(Array.isArray(opt.erlaubteRefs) ? opt.erlaubteRefs : []),
    ...(jeRef ? [...jeRef.keys()].filter((k) => typeof k === "string" && /\d/.test(k)) : []),
  ];
  if (ausgabe.text !== undefined && !zahlenAusTextPruefen(ausgabe.text, erlaubteWerte, erlaubteDaten, false, erlaubteZeiten, erlaubteRefs, erlaubteMonate)) return false;
  if (ausgabe.bausteine !== undefined) {
    if (!Array.isArray(ausgabe.bausteine)) return false;
    for (const b of ausgabe.bausteine) {
      if (!istObj(b) || !nurSchluessel(b, BAUSTEIN_SCHLUESSEL)) return false;
      if (typeof b.id !== "string" || b.id.length === 0) return false;
      if (b.parameter === undefined) continue;
      if (!Array.isArray(b.parameter)) return false;
      for (const p of b.parameter) {
        if (!istObj(p) || !nurSchluessel(p, PARAM_SCHLUESSEL)) return false;
        const hatName = typeof p.name === "string" && p.name.length > 0;
        if (p.name !== undefined && !hatName) return false;
        const hatRef = p.ref !== undefined;
        const hatKz = p.kennzahl !== undefined;
        if (hatRef && (typeof p.ref !== "string" || p.ref.length === 0)) return false;
        if (hatKz && (typeof p.kennzahl !== "string" || p.kennzahl.length === 0)) return false;
        if (hatRef && hatKz && p.ref !== p.kennzahl) return false;
        if (!hatName && !hatRef && !hatKz) return false;
        const expliziterBezug = hatRef ? p.ref : hatKz ? p.kennzahl : null;
        let zielWerte = erlaubteWerte;
        let gebunden = false;
        if (expliziterBezug !== null) {
          if (!jeRef || !jeRef.has(expliziterBezug)) return false;
          zielWerte = new Set([/** @type {number} */ (jeRef.get(expliziterBezug))]);
          gebunden = true;
        } else if (jeRef && hatName && jeRef.has(p.name)) {
          zielWerte = new Set([/** @type {number} */ (jeRef.get(p.name))]);
          gebunden = true;
        }
        /* Strikte Typ-Allowlist für Kennzahl-Parameter: nur endliche number oder string (kein boolean/null/Array/Objekt). */
        if (typeof p.wert === "number") {
          if (!Number.isFinite(p.wert) || !zielWerte.has(normNull(p.wert))) return false;
        } else if (typeof p.wert === "string") {
          if (!zahlenAusTextPruefen(p.wert, zielWerte, erlaubteDaten, gebunden, erlaubteZeiten, erlaubteRefs, erlaubteMonate)) return false;
        } else {
          return false;
        }
      }
    }
  }
  return true;
}

/**
 * Einhängbar als `gegenrechnung` des Gateways: verwirft zu F10/F14 normalisierte Sperrwörter,
 * verletzte Kennzahl-Grenzen, inkonsistente F14-Differenzen sowie Zahlen in der Ausgabe, die nicht
 * exakt als `kennzahl.wert` im Paket stehen.
 * @param {{ ausgabe: any, paket: any }} eingabe
 */
export const personalansatzGegenrechnung = (eingabe) => {
  try {
    if (!istObj(eingabe) || !istObj(eingabe.paket) || typeof eingabe.paket.funktion !== "string") return { ok: false };
    const { ausgabe, paket } = eingabe;
    if (paket.funktion !== "F10" && paket.funktion !== "F14") return { ok: true };
    if (!istObj(ausgabe)) return { ok: false };
    const roh = JSON.stringify(ausgabe);
    if (typeof roh !== "string" || SPERRWOERTER.test(normSperrtext(roh))) return { ok: false };
    if (paket.fakten !== undefined && !Array.isArray(paket.fakten)) return { ok: false };
    /** @type {Map<string, number>} */
    const jeRef = new Map();
    /** @type {Set<number>} */
    const erlaubteWerte = new Set();
    for (const f of paket.fakten || []) {
      if (!istObj(f)) return { ok: false };
      if (f.feld !== "kennzahl.wert") continue;
      if (f.art !== undefined && f.art !== "zahl") return { ok: false };
      if (f.alias !== undefined || f.person !== undefined || f.datum !== undefined || f.bezugAlias !== undefined) return { ok: false };
      if (typeof f.ref !== "string" || f.ref.length === 0) return { ok: false };
      if (typeof f.wert !== "number" || !Number.isFinite(f.wert) || Math.abs(f.wert) > WERT_BETRAG_MAX) return { ok: false };
      if (jeRef.has(f.ref)) return { ok: false };
      const wert = normNull(f.wert);
      if (paket.funktion === "F10" && PERSONALANSATZ_IDS.has(f.ref) && (!grenzeOk(f.ref, wert) || !einheitOk(f.ref, f.einheit))) {
        return { ok: false };
      }
      if (paket.funktion === "F14") {
        const m = /^(basis|variante|differenz)_(.+)$/.exec(f.ref);
        if (m && SZENARIO_IDS.has(m[2])) {
          if (!einheitOk(m[2], f.einheit)) return { ok: false };
          if (m[1] === "differenz") {
            if (GANZZAHL_IDS.has(m[2]) && !Number.isInteger(wert)) return { ok: false };
          } else if (!grenzeOk(m[2], wert)) return { ok: false };
        }
      }
      jeRef.set(f.ref, wert);
      erlaubteWerte.add(wert);
    }
    if (paket.funktion === "F14") {
      for (const k of SZENARIO_KENNZAHLEN) {
        const b = `basis_${k.id}`, v = `variante_${k.id}`, d = `differenz_${k.id}`;
        if (jeRef.has(b) && jeRef.has(v) && jeRef.has(d)
          && !Object.is(jeRef.get(d), runden(/** @type {number} */ (jeRef.get(v)) - /** @type {number} */ (jeRef.get(b))))) {
          return { ok: false };
        }
      }
    }
    /** @type {string[]} */
    const erlaubteDaten = [];
    /** @type {string[]} */
    const erlaubteMonate = [];
    const datumDazu = (d) => { if (istIsoDatum(d) && !erlaubteDaten.includes(d)) erlaubteDaten.push(d); };
    const monatDazu = (m) => { if (typeof m === "string" && MONAT_MUSTER.test(m) && !erlaubteMonate.includes(m)) erlaubteMonate.push(m); };
    if (istObj(paket.zeitraum)) {
      datumDazu(paket.zeitraum.von);
      datumDazu(paket.zeitraum.bis);
      if (istIsoDatum(paket.zeitraum.von)) monatDazu(paket.zeitraum.von.slice(0, 7));
      if (istIsoDatum(paket.zeitraum.bis)) monatDazu(paket.zeitraum.bis.slice(0, 7));
    }
    monatDazu(paket.regelstand);
    monatDazu(paket.tarifstand);
    if (istObj(paket.versionen)) {
      monatDazu(paket.versionen.regelstand);
      monatDazu(paket.versionen.tarifstand);
    }
    for (const f of paket.fakten || []) {
      if (!istObj(f)) continue;
      if (f.art === "datum") datumDazu(f.wert);
      datumDazu(f.datum);
      datumDazu(f.bis);
    }
    return { ok: ausgabeZahlenInMenge(ausgabe, erlaubteWerte, { jeRef, erlaubteDaten, erlaubteMonate }) };
  } catch { return { ok: false }; }
};

/**
 * Rechnet F10/F14 deterministisch und ergänzt optional einen gegengerechneten Gemini-Entwurfstext.
 * Ohne `imTarif: true`, bei geschlossenem Gate, bei fehlgeschlagener Gegenrechnung oder unvollständiger
 * Kennzeichnung bleibt der deterministische Kern unverändert (`zusammenfassung: null`, 0 Netzaufrufe).
 * @param {{
 *   dispatcher?: { status: () => any, ausfuehren: Function } | null,
 *   sitzung?: any,
 *   funktion: "F10" | "F14",
 *   sicht: any,
 *   rohMandant?: any,
 *   zeitraum: { von: string, bis: string },
 *   heute: string,
 *   parameter?: any,
 *   imTarif?: boolean,
 * }} o
 */
const PERSONALANSATZ_GEMINI_TEXT_MAX = 4000;
const fremdeSitzung = (s) => s.demo === true || s.nurSicherung === true || s.intelligence === true || s.platzhalter === true || s.support === true;

export async function personalansatzMitDispatcher(o) {
  if (!istObj(o) || (o.funktion !== "F10" && o.funktion !== "F14") || !istObj(o.zeitraum)
    || !istIsoDatum(o.zeitraum.von) || !istIsoDatum(o.zeitraum.bis) || o.zeitraum.bis < o.zeitraum.von
    || !istIsoDatum(o.heute)) {
    return { ok: false, grund: "eingabe", zusammenfassung: null };
  }
  const bereich = { von: o.zeitraum.von, tage: between(o.zeitraum.von, o.zeitraum.bis) + 1 };
  if (bereich.tage > TAGE_GRENZEN.max) return { ok: false, grund: "eingabe", zusammenfassung: null };
  const basis = /** @type {any} */ (mitTagesdatum(o.heute, () => (
    o.funktion === "F10"
      ? personalansatz(o.sicht, bereich)
      : szenarioVergleich(o.sicht, o.parameter, bereich)
  )));
  if (!basis || basis.ok !== true) return { ...basis, zusammenfassung: null };
  const d = o.dispatcher;
  if (o.sitzung !== undefined && o.sitzung !== null) {
    if (!istObj(o.sitzung) || fremdeSitzung(o.sitzung) || !rolleDarf(funktionEintrag(o.funktion), o.sitzung.rolle)) {
      return { ...basis, zusammenfassung: null };
    }
  }
  if (o.imTarif !== true || !d || typeof d.status !== "function" || typeof d.ausfuehren !== "function") {
    return { ...basis, zusammenfassung: null };
  }
  try {
    const st = d.status();
    if (!st || st.bereit !== true) return { ...basis, zusammenfassung: null };
    const fakten = personalansatzFaktenquelle(() => o.heute, { parameter: o.parameter, imTarif: true })({
      funktion: o.funktion,
      sicht: o.sicht,
      zeitraum: o.zeitraum,
    });
    if (!fakten.length) return { ...basis, zusammenfassung: null };
    const r = await d.ausfuehren({
      funktion: o.funktion,
      sitzung: o.sitzung,
      ...(o.parameter !== undefined ? { parameter: o.parameter } : {}),
      anfrage: { funktion: o.funktion, eingabe: { zeitraum: o.zeitraum } },
    });
    if (!r || r.ok !== true || r.modus !== "gemini_gateway" || !istObj(r.ergebnis)) return { ...basis, zusammenfassung: null };
    const e = r.ergebnis;
    const text = e.status === "fertig" && istObj(e.ergebnis) && typeof e.ergebnis.text === "string" ? e.ergebnis.text.trim() : "";
    const k = e.kennzeichnung;
    if (!text || [...text].length > PERSONALANSATZ_GEMINI_TEXT_MAX || !istObj(k) || k.kiGestuetzt !== true || k.entwurf !== true || k.veroeffentlicht !== false) {
      return { ...basis, zusammenfassung: null };
    }
    if (SPERRWOERTER.test(normSperrtext(text))) {
      return { ...basis, zusammenfassung: null };
    }
    const aktivePersonen = Array.isArray(o.sicht && o.sicht.personen)
      ? o.sicht.personen.filter((p) => istObj(p)
        && !(typeof p.eintritt === "string" && istIsoDatum(p.eintritt) && p.eintritt > o.zeitraum.bis)
        && !(typeof p.austritt === "string" && istIsoDatum(p.austritt) && p.austritt < o.zeitraum.von))
      : [];
    const platzhalterSicht = istObj(o.sicht)
      ? (o.funktion === "F14"
        ? { personen: aktivePersonen, dienstarten: o.sicht.dienstarten, einheiten: o.sicht.einheiten }
        : { einheiten: o.sicht.einheiten })
      : null;
    const pruefText = platzhalterSicht ? bekannteAliasPlatzhalterEntfernen(text, platzhalterSicht) : text;
    if (/[{}]/.test(pruefText)) {
      return { ...basis, zusammenfassung: null };
    }
    const faktenPruef = [...fakten];
    if (o.funktion === "F14" && istObj(o.sicht) && istObj(o.sicht.abweichungen)) {
      const aktiveIds = new Set(aktivePersonen.filter((p) => p.id !== undefined && p.id !== null).map((p) => String(p.id)));
      const geseheneTage = new Set();
      for (const k of Object.keys(o.sicht.abweichungen)) {
        const [pid, tag] = String(k).split("|");
        if (!aktiveIds.has(pid) || !istIsoDatum(tag) || tag < o.zeitraum.von || tag > o.zeitraum.bis) continue;
        if (!geseheneTage.has(tag)) {
          geseheneTage.add(tag);
          faktenPruef.push({ feld: "schicht.dienst", datum: tag });
        }
      }
    }
    if (personalansatzGegenrechnung({ ausgabe: { text: pruefText }, paket: { funktion: o.funktion, zeitraum: o.zeitraum, fakten: faktenPruef } }).ok !== true) {
      return { ...basis, zusammenfassung: null };
    }
    const rohBasis = istObj(o.rohMandant) && ((o.rohMandant.id === undefined && o.sicht && o.sicht.id === undefined)
      || (o.sicht && String(o.rohMandant.id) === String(o.sicht.id)))
      ? o.rohMandant
      : o.sicht;
    const sperrliste = sperrlisteBilden(rohBasis, o.sitzung && typeof o.sitzung.bestand === "string" ? { raum: o.sitzung.bestand } : {});
    if (!textPruefen(pruefText, sperrliste).ok) {
      return { ...basis, zusammenfassung: null };
    }
    return {
      ...basis,
      zusammenfassung: {
        verfuegbar: true,
        quelle: "gemini",
        text,
        kennzeichnung: { kiGestuetzt: true, entwurf: true, veroeffentlicht: false, geprueft: k.geprueft === true },
      },
    };
  } catch {
    return { ...basis, zusammenfassung: null };
  }
}
