/* ==========================================================================
   INTELLIGENCE — F13 PLANVORSCHLAG: VORGABENERFÜLLUNG JE MONAT,
   VARIANTENVERGLEICH, FAKTENQUELLE, P-10-GEGENRECHNUNG & DISPATCHER-BRÜCKE

   Schließt die internen Code- und Integrationslücken für 54-F13:
   - Serverseitige, deterministische Aufbereitung der Erfüllung je Vorgabe/Monat
     (einzeln und mehr-monatlich) mit striktem Kleingruppenschutz und ohne
     Gesamtnote, Prozente oder Personenwerte.
   - Serverseitiger, deterministischer Variantenvergleich (ausgewogen, wunschnah,
     stabil) in der Rangfolge des Rechenkerns (`BERICHT_RANGFOLGE`) mit neutraler
     Abwägung (ohne Empfehlung oder automatische Übernahme).
   - Geprüfte unpersönliche `kennzahl.wert`-Faktenquelle und P-10-Gegenrechnung
     (sperrt Prozente, Scores, Personenbewertungen und ungeprüfte Zahlen).
   - Fail-closed Dispatcher-Brücke für Gemini Developer API / Vertex AI (Stufe 2:
     Gemini Neon im Qualitätsprofil, Eskalation Stufe 3: Gemini Carbon).
     `PLANERTEXT_AN=true` öffnet das F13-Funktions-/E-17-Gate (deterministisch
     sofort nutzbar; Live-LLM bleibt strikt getrennt hinter `CENTRIC_KI_ANBIETER_LIVE=ja`
     + W112-B-Gates + `CENTRIC_KI_MODUS=an` + Betriebssteuerung + Credits).

   Strang-C-konform: kein Import aus `gateway/`, keine Umgebungsvariablen, kein Netz,
   kein Schreiben in den Bestand.
   ========================================================================== */

import { BERICHT_RANGFOLGE, BERICHT_STATUS } from "../../engine/erfuellungsbericht.mjs";
import { faktenquelleErzeugen } from "../../engine/rechenkern.mjs";
import { bestandFuerRolle } from "../../rechte.mjs";
import { PLANERTEXT_AN, vorschlagText, variantenVergleichText } from "../../planer-erklaerung.mjs";
import { kiBetriebsEntscheidung } from "../../ki-steuerung.mjs";
import { dim_ } from "../../regelwerk.mjs";
import { FELDNAMEN } from "../felder.mjs";
import { funktionEintrag, rolleDarf } from "../positivliste.mjs";
import { sperrlisteBilden, leckPruefen, textPruefen, bekannteAliasPlatzhalterEntfernen, schemaFelderNeutralisieren } from "../leckpruefung.mjs";

const FELDNAMEN_SET = new Set(FELDNAMEN);
import { ausgabeZahlenInMenge } from "./personalansatz-fakten.mjs";

const tief = (o) => {
  if (!o || typeof o !== "object") return o;
  for (const v of Object.values(o)) if (v && typeof v === "object") tief(v);
  return Object.freeze(o);
};

export const F13_VARIANTEN_SCHLUESSEL = Object.freeze(["ausgewogen", "wunschnah", "stabil"]);

export const F13_TRANSPARENZ = tief({
  funktion: "F13",
  datenbasis: "berechnet",
  e17Status: "ausstehend",
  planertextGateOffen: PLANERTEXT_AN === true,
  rechtlichGeprueft: false,
  personenScoring: false,
  autoUebernahme: false,
  klarnamenZulaessig: true,
  gesundheitsdatenZulaessig: false,
  hinweis: "Erfüllungsbericht und Variantenvergleich beruhen ausschließlich auf Zählwerten des Rechenkerns. Rechtlich nicht geprüft; keine Personenbewertung; keine automatische Übernahme.",
});

export const F13_VERGLEICH_KENNZAHLEN = tief([
  { feld: "gesetzVerletzt", kategorie: "gesetz", label: "Gesetzesbefunde (im Vorschlag)" },
  { feld: "qualOffen", kategorie: "qualifikation", label: "Offene Qualifikationsstellen" },
  { feld: "besetzungOffen", kategorie: "besetzung", label: "Offene Besetzungsstellen" },
  { feld: "fehltPersonen", kategorie: "besetzung", label: "Fehlende Personenbesetzungen" },
  { feld: "mussVerletzt", kategorie: "muss", label: "Muss-Befunde (im Vorschlag)" },
  { feld: "sollVerletzt", kategorie: "soll", label: "Soll-Befunde (im Vorschlag)" },
  { feld: "verteilungVerletzt", kategorie: "verteilung", label: "Verletzte Verteilungsvorgaben" },
  { feld: "wunschNichtErfuellt", kategorie: "wunsch", label: "Nicht erfüllte Wunschtage" },
  { feld: "konflikteGesamt", kategorie: "besetzung", label: "Offene Konflikte gesamt" },
]);

const F13_GEMINI_TEXT_MAX = 4000;
const YM_RE = /^20\d{2}-(0[1-9]|1[0-2])$/;
const TAG_RE = /^\d{4}-\d{2}-\d{2}$/;
const istIsoTag = (s) => typeof s === "string" && TAG_RE.test(s)
  && !Number.isNaN(Date.parse(`${s}T00:00:00Z`))
  && new Date(`${s}T00:00:00Z`).toISOString().slice(0, 10) === s;
const STATUS_SET = new Set(BERICHT_STATUS);
const KENNUNG_RE = /^[A-Za-z0-9_.-]{1,64}$/;
const SPERRWOERTER_F13 = /%|prozent|punktzahl|\bscore\b|gesamtnote|schulnote|rangliste|bester?\s+mitarbeiter|schlechtester?\s+mitarbeiter|automatisch\s+[üu]e?bernommen|rechtssicher|rechtskonform|gesetzeskonform/i;

const istObj = (x) => !!x && typeof x === "object" && !Array.isArray(x);
const zahl = (x) => (typeof x === "number" && Number.isInteger(x) && x >= 0 ? x : null);
const mass = (x) => (typeof x === "number" && Number.isFinite(x) && x >= 0 ? x : null);
const istKennung = (x) => typeof x === "string" && KENNUNG_RE.test(x);
const statusSicher = (s) => (typeof s === "string" && STATUS_SET.has(s) ? s : "nicht-bewertbar");
const fremdeSitzung = (s) => s.demo === true || s.nurSicherung === true || s.intelligence === true || s.platzhalter === true;
const istDispatcher = (d) => istObj(d) && typeof d.status === "function" && typeof d.ausfuehren === "function";

/**
 * Serverseitige, datensparsame Aufbereitung der Erfüllung je Vorgabe und Monat
 * aus einem geprüften `erfuellungsbericht`.
 * Keine Personennamen, keine Personen-IDs, keine Prozente, keine Gesamtnote;
 * Kleingruppenschutz (`kleineGruppe: true`) unterdrückt Zahlen strikt.
 * @param {any} bericht
 * @param {{ ym?: string | null }} [opt]
 */
export function planvorschlagVorgabenJeMonat(bericht, opt = {}) {
  if (!istObj(bericht) || bericht.ok !== true || !Array.isArray(bericht.kategorien)
    || typeof bericht.ym !== "string" || !YM_RE.test(bericht.ym)) {
    return Object.freeze({ verfuegbar: false, grund: "bericht_ungueltig", ym: null, vorgaben: [], kategorieSummen: [], zaehler: null });
  }
  if (opt && typeof opt.ym === "string" && bericht.ym !== opt.ym) {
    return Object.freeze({ verfuegbar: false, grund: "anderer_monat", ym: null, vorgaben: [], kategorieSummen: [], zaehler: null });
  }

  /** @type {any[]} */
  const vorgaben = [];
  const zaehler = { erfuellt: 0, verletzt: 0, offen: 0, nichtBewertbar: 0, nichtImPlan: 0 };
  const zaehlen = (st) => {
    if (st === "erfuellt") zaehler.erfuellt += 1;
    else if (st === "verletzt") zaehler.verletzt += 1;
    else if (st === "offen") zaehler.offen += 1;
    else zaehler.nichtBewertbar += 1;
  };

  const vt = bericht.kategorien.find((k) => istObj(k) && k.kategorie === "verteilung");
  if (vt && Array.isArray(vt.vorgaben)) {
    for (const x of vt.vorgaben) {
      if (!istObj(x)) continue;
      const status = statusSicher(x.status);
      const klein = x.kleineGruppe === true;
      zaehlen(status);
      vorgaben.push({
        ym: bericht.ym,
        kategorie: "verteilung",
        vorgabeId: istKennung(x.vorgabeId) ? x.vorgabeId : null,
        staerke: istKennung(x.staerke) ? x.staerke : null,
        status,
        ...(istKennung(x.grund) ? { grund: x.grund } : {}),
        kleineGruppe: klein,
        spannweite: klein ? null : mass(x.spannweite),
        maxAbweichung: mass(x.maxAbweichung),
        ueberschreitung: klein ? null : mass(x.ueberschreitung),
        personen: zahl(x.personen) ?? 0,
      });
    }
  }

  const wu = bericht.kategorien.find((k) => istObj(k) && k.kategorie === "wunsch");
  if (wu && Array.isArray(wu.vorgaben)) {
    for (const x of wu.vorgaben) {
      if (!istObj(x)) continue;
      const status = statusSicher(x.status);
      const klein = x.kleineGruppe === true;
      zaehlen(status);
      vorgaben.push({
        ym: bericht.ym,
        kategorie: "wunsch",
        vorgabeId: istKennung(x.vorgabeId) ? x.vorgabeId : null,
        staerke: istKennung(x.staerke) ? x.staerke : null,
        status,
        ...(istKennung(x.grund) ? { grund: x.grund } : {}),
        kleineGruppe: klein,
        erfuellt: klein ? null : zahl(x.erfuellt),
        nichtErfuellt: klein ? null : zahl(x.nichtErfuellt),
        unbekannt: klein ? null : zahl(x.unbekannt),
        personen: zahl(x.personen) ?? 0,
      });
    }
  }

  const zf = istObj(bericht.zusammenfassung) ? bericht.zusammenfassung : {};
  if (Array.isArray(zf.vorgabenNichtImPlan)) {
    for (const x of zf.vorgabenNichtImPlan) {
      if (!istObj(x)) continue;
      zaehler.nichtBewertbar += 1;
      zaehler.nichtImPlan += 1;
      vorgaben.push({
        ym: bericht.ym,
        kategorie: "nicht-im-plan",
        vorgabeId: istKennung(x.vorgabeId) ? x.vorgabeId : null,
        regelart: istKennung(x.regelart) ? x.regelart : null,
        staerke: istKennung(x.staerke) ? x.staerke : null,
        status: "nicht-bewertbar",
        grund: istKennung(x.grund) ? x.grund : "nicht_im_plan",
        kleineGruppe: false,
      });
    }
  }

  const kategorieSummen = BERICHT_RANGFOLGE.map((katName) => {
    const k = bericht.kategorien.find((x) => istObj(x) && x.kategorie === katName);
    if (!k) return null;
    const status = statusSicher(k.status);
    return {
      kategorie: katName,
      rang: BERICHT_RANGFOLGE.indexOf(katName),
      status,
      umfang: k.umfang === "vorschlag" ? "vorschlag" : "plan",
      rechtlichGeprueft: false,
      ...(zahl(k.vorgaben) !== null ? { aktiveVorgaben: k.vorgaben } : {}),
      ...(zahl(k.geprueft) !== null ? { geprueft: k.geprueft } : {}),
      ...(zahl(k.verletzt) !== null ? { verletzt: k.verletzt } : {}),
      ...(zahl(k.stellen) !== null ? { stellen: k.stellen } : {}),
      ...(zahl(k.voll) !== null ? { voll: k.voll } : {}),
      ...(zahl(k.offen) !== null ? { offen: k.offen } : {}),
      ...(istKennung(k.grund) ? { grund: k.grund } : {}),
    };
  }).filter(Boolean);

  let tageswuensche = null;
  if (wu && istObj(wu.tageswuensche)) {
    const tw = wu.tageswuensche;
    const klein = tw.kleineGruppe === true;
    tageswuensche = {
      status: statusSicher(tw.status),
      kleineGruppe: klein,
      personen: zahl(tw.personen) ?? 0,
      erfuellt: klein ? null : zahl(tw.erfuellt),
      nichtErfuellt: klein ? null : zahl(tw.nichtErfuellt),
      unbekannt: klein ? null : zahl(tw.unbekannt),
    };
  }

  return tief({
    verfuegbar: true,
    ym: bericht.ym,
    vorgaben,
    kategorieSummen,
    ...(tageswuensche ? { tageswuensche } : {}),
    zaehler,
  });
}

/**
 * Aggregiert mehrere Monatsberichte sortiert nach Monat aufsteigend.
 * Ungültige Berichte werden ehrlich als `monateNichtVerfuegbar` gezählt.
 * @param {any[]} berichte
 */
export function planvorschlagVorgabenUeberMonate(berichte) {
  const liste = Array.isArray(berichte) ? berichte : [];
  const monate = [];
  const gesamt = { monateVerfuegbar: 0, monateNichtVerfuegbar: 0, erfuellt: 0, verletzt: 0, offen: 0, nichtBewertbar: 0, nichtImPlan: 0 };
  for (const b of liste) {
    const m = planvorschlagVorgabenJeMonat(b);
    if (!m.verfuegbar || !m.zaehler) {
      gesamt.monateNichtVerfuegbar += 1;
      continue;
    }
    gesamt.monateVerfuegbar += 1;
    gesamt.erfuellt += m.zaehler.erfuellt;
    gesamt.verletzt += m.zaehler.verletzt;
    gesamt.offen += m.zaehler.offen;
    gesamt.nichtBewertbar += m.zaehler.nichtBewertbar;
    gesamt.nichtImPlan += m.zaehler.nichtImPlan;
    monate.push(m);
  }
  monate.sort((a, b) => (a.ym < b.ym ? -1 : a.ym > b.ym ? 1 : 0));
  return tief({ monate, gesamt });
}

/** Extrahiert reine Zählwerte je Bericht; „nicht-bewertbar“ und kleine Gruppen liefern strikt null (nie 0). */
function berichtKennzahlen(bericht) {
  const kat = (n) => (Array.isArray(bericht.kategorien) ? bericht.kategorien.find((k) => istObj(k) && k.kategorie === n) : null);
  const wert = (n, feld) => {
    const k = kat(n);
    if (!k || statusSicher(k.status) === "nicht-bewertbar") return null;
    return zahl(k[feld]);
  };
  const wu = kat("wunsch");
  const wuListe = wu && Array.isArray(wu.vorgaben) ? wu.vorgaben.filter(istObj) : [];
  const wunschKleineGruppe = wuListe.some((x) => x.kleineGruppe === true);
  let wunschNichtErfuellt = null;
  if (wu && statusSicher(wu.status) !== "nicht-bewertbar" && wuListe.length > 0 && !wunschKleineGruppe) {
    const werte = wuListe.map((x) => zahl(x.nichtErfuellt));
    if (werte.every((v) => v !== null)) wunschNichtErfuellt = werte.reduce((s, v) => s + v, 0);
  }
  const zk = istObj(bericht.zusammenfassung) && istObj(bericht.zusammenfassung.konflikte) ? bericht.zusammenfassung.konflikte : {};
  const konflikteGesamt = zahl(zk.gesamt) !== null ? zahl(zk.gesamt) : (Array.isArray(bericht.konflikte) ? bericht.konflikte.length : null);
  return {
    gesetzVerletzt: wert("gesetz", "verletzt"),
    qualOffen: wert("qualifikation", "offen"),
    besetzungOffen: wert("besetzung", "offen"),
    fehltPersonen: wert("besetzung", "fehlt"),
    mussVerletzt: wert("muss", "verletzt"),
    sollVerletzt: wert("soll", "verletzt"),
    verteilungVerletzt: wert("verteilung", "verletzt"),
    wunschNichtErfuellt,
    wunschKleineGruppe,
    konflikteGesamt,
  };
}

/**
 * Serverseitiger, rein zählwertbasierter Variantenvergleich (54-F13).
 * Streng nach Rangfolge (`BERICHT_RANGFOLGE`); „nicht-bewertbar“ wird nie als 0 gezählt;
 * keine Gesamtnote, keine Prozente, keine Personenwerte, keine Empfehlung zur Übernahme.
 * @param {any} basisBericht
 * @param {Array<{ schluessel?: string, bericht?: any, berichtGrund?: string | null }>} [varianten]
 * @param {{ ym?: string | null }} [opt]
 */
export function planvorschlagVariantenVergleich(basisBericht, varianten = [], opt = {}) {
  const zielYm = opt && typeof opt.ym === "string"
    ? opt.ym
    : (istObj(basisBericht) && typeof basisBericht.ym === "string" && YM_RE.test(basisBericht.ym) ? basisBericht.ym : null);

  const eintragBauen = (schluessel, bericht, grund) => {
    const ok = istObj(bericht) && bericht.ok === true && Array.isArray(bericht.kategorien)
      && typeof bericht.ym === "string" && YM_RE.test(bericht.ym)
      && (!zielYm || bericht.ym === zielYm);
    if (!ok) {
      return {
        schluessel,
        verfuegbar: false,
        grund: typeof grund === "string" && istKennung(grund) ? grund : (zielYm && istObj(bericht) && bericht.ym && bericht.ym !== zielYm ? "anderer_monat" : "bericht_ungueltig"),
        ym: null,
        massgeblich: null,
        erstesProblem: null,
        kennzahlen: null,
      };
    }
    return {
      schluessel,
      verfuegbar: true,
      grund: null,
      ym: bericht.ym,
      massgeblich: istObj(bericht.massgeblich) && istKennung(bericht.massgeblich.kategorie)
        ? { kategorie: bericht.massgeblich.kategorie, status: statusSicher(bericht.massgeblich.status) }
        : null,
      erstesProblem: istObj(bericht.erstesProblem) && istKennung(bericht.erstesProblem.kategorie)
        ? { kategorie: bericht.erstesProblem.kategorie, status: statusSicher(bericht.erstesProblem.status) }
        : null,
      kennzahlen: berichtKennzahlen(bericht),
    };
  };

  const spalten = [];
  const gesehen = new Set();
  if (basisBericht !== null && basisBericht !== undefined) {
    spalten.push(eintragBauen("ausgewogen", basisBericht, null));
    gesehen.add("ausgewogen");
  }
  for (const v of Array.isArray(varianten) ? varianten : []) {
    if (!istObj(v) || typeof v.schluessel !== "string" || !F13_VARIANTEN_SCHLUESSEL.includes(v.schluessel)) continue;
    if (gesehen.has(v.schluessel)) continue;
    gesehen.add(v.schluessel);
    spalten.push(eintragBauen(v.schluessel, v.bericht, v.berichtGrund ?? v.grund ?? null));
  }

  const verfuegbare = spalten.filter((s) => s.verfuegbar && s.kennzahlen);
  const vergleichbar = verfuegbare.length >= 2;
  const unterschiede = F13_VERGLEICH_KENNZAHLEN.map(({ feld, kategorie, label }) => {
    const werte = spalten.map((s) => ({
      schluessel: s.schluessel,
      wert: s.verfuegbar && s.kennzahlen ? s.kennzahlen[feld] : null,
      kleineGruppe: feld === "wunschNichtErfuellt" && Boolean(s.kennzahlen && s.kennzahlen.wunschKleineGruppe),
    }));
    const zahlen = verfuegbare.map((s) => s.kennzahlen[feld]);
    if (!vergleichbar || zahlen.some((z) => z === null)) {
      return { feld, kategorie, label, status: "nicht-vergleichbar", kleinsterWert: null, groessterWert: null, niedrigsteVarianten: [], werte };
    }
    const min = Math.min(...zahlen);
    const max = Math.max(...zahlen);
    const gleich = min === max;
    const niedrigsteVarianten = gleich
      ? []
      : verfuegbare.filter((s) => s.kennzahlen[feld] === min).map((s) => s.schluessel);
    return { feld, kategorie, label, status: gleich ? "gleich" : "unterschied", kleinsterWert: min, groessterWert: max, niedrigsteVarianten, werte };
  });

  const abwaegung = unterschiede
    .filter((u) => u.status === "unterschied")
    .map((u) => ({
      feld: u.feld,
      kategorie: u.kategorie,
      label: u.label,
      kleinsterWert: u.kleinsterWert,
      groessterWert: u.groessterWert,
      niedrigsteVarianten: u.niedrigsteVarianten,
    }));

  const saetze = vergleichbar ? variantenVergleichText(basisBericht, varianten) : [];

  return tief({
    ym: zielYm,
    anzahl: spalten.length,
    verfuegbarAnzahl: verfuegbare.length,
    nichtVerfuegbarAnzahl: spalten.length - verfuegbare.length,
    vergleichbar,
    autoUebernahme: false,
    rechtlichGeprueft: false,
    spalten,
    unterschiede,
    abwaegung,
    saetze,
  });
}

/**
 * Extrahiert geprüfte, rein unpersönliche `kennzahl.wert`-Fakten aus einem
 * Planvorschlag-Erfüllungsbericht (plus optionalen Varianten) für das Gateway
 * und die P-10-Gegenrechnung. Fail-closed `null` bei ungültigem Bericht.
 * @param {any} bericht
 * @param {Array<{ schluessel?: string, bericht?: any, berichtGrund?: string | null }>} [varianten]
 * @returns {Array<{ feld: "kennzahl.wert", ref: string, wert: number }> | null}
 */
export function planvorschlagKennzahlenGeprueft(bericht, varianten = []) {
  const vm = planvorschlagVorgabenJeMonat(bericht);
  if (!vm.verfuegbar || !vm.zaehler) return null;
  const zf = istObj(bericht.zusammenfassung) ? bericht.zusammenfassung : {};
  const stellen = istObj(zf.stellen) ? zf.stellen : {};
  const konflikte = istObj(zf.konflikte) ? zf.konflikte : {};

  /** @type {Array<{ feld: "kennzahl.wert", ref: string, wert: number }>} */
  const fakten = [];
  const dazu = (ref, w) => {
    if (typeof w === "number" && Number.isFinite(w)) fakten.push({ feld: "kennzahl.wert", ref, wert: w });
  };

  dazu("f13.eigene_einteilungen", zahl(zf.eigeneEinteilungen));
  dazu("f13.stellen_gesamt", zahl(stellen.gesamt));
  dazu("f13.stellen_voll", zahl(stellen.voll));
  dazu("f13.stellen_offen", zahl(stellen.offen));
  dazu("f13.konflikte_gesamt", zahl(konflikte.gesamt));
  dazu("f13.vorgaben_erfuellt", vm.zaehler.erfuellt);
  dazu("f13.vorgaben_verletzt", vm.zaehler.verletzt);
  dazu("f13.vorgaben_nicht_bewertbar", vm.zaehler.nichtBewertbar);
  dazu("f13.vorgaben_nicht_im_plan", vm.zaehler.nichtImPlan);

  const vg = planvorschlagVariantenVergleich(bericht, varianten, { ym: vm.ym });
  dazu("f13.varianten_verfuegbar", vg.verfuegbarAnzahl);
  if (vg.vergleichbar) {
    for (const s of vg.spalten) {
      if (!s.verfuegbar || !s.kennzahlen) continue;
      dazu(`f13.var_${s.schluessel}_besetzung_offen`, s.kennzahlen.besetzungOffen);
      dazu(`f13.var_${s.schluessel}_konflikte_gesamt`, s.kennzahlen.konflikteGesamt);
      dazu(`f13.var_${s.schluessel}_verteilung_verletzt`, s.kennzahlen.verteilungVerletzt);
    }
  }
  return fakten;
}

/**
 * Faktenquelle des Gateways für F13 (WP-I12-Schnittstelle).
 * @param {(a: any) => { bericht: any, varianten?: any[] } | null} kontextFuer
 */
export const planvorschlagFaktenquelle = (kontextFuer) => (a) => {
  if (!a || a.funktion !== "F13" || typeof kontextFuer !== "function") return [];
  const ctx = kontextFuer(a);
  if (!istObj(ctx) || !ctx.bericht) return [];
  return planvorschlagKennzahlenGeprueft(ctx.bericht, ctx.varianten) || [];
};

/**
 * Prüft einen F13-Ausgabetext gegen das Verbot von Prozenten, Gesamtnoten,
 * Personen-Scoring und Rechtsgarantie-Behauptungen (EU-KI-VO / D-16 / D-01).
 * @param {unknown} text
 */
export function planvorschlagTextZulaessig(text) {
  if (typeof text !== "string") return false;
  const nfkc = text.normalize("NFKC");
  if (/(?![\t\n\r])\p{Cc}/u.test(nfkc) || /[\u034f\u180e]/u.test(nfkc)) return false;
  const ohneCf = nfkc.replace(/\p{Cf}/gu, "");
  const s = ohneCf.normalize("NFC").trim();
  if (!s || [...s].length > F13_GEMINI_TEXT_MAX) return false;
  const ohneKombinierend = ohneCf.replace(/\p{Mn}/gu, "").normalize("NFC");
  const nfdBasis = ohneCf.normalize("NFD").replace(/\p{Mn}/gu, "");
  return !SPERRWOERTER_F13.test(s) && !SPERRWOERTER_F13.test(ohneKombinierend) && !SPERRWOERTER_F13.test(nfdBasis);
}

/**
 * P-10-Gegenrechnung für F13: sperrt Prozente, Scores, Noten, Personenbewertungen
 * und prüft (sofern `kennzahl.wert`-Fakten im Paket stehen) jede Zahl im Text.
 * @param {{ ausgabe: any, paket: any }} a
 * @returns {{ ok: boolean }}
 */
export function planvorschlagGegenrechnung(a) {
  try {
    if (!istObj(a) || !istObj(a.ausgabe) || !istObj(a.paket)) return { ok: false };
    const { ausgabe, paket } = a;
    if (paket.funktion !== "F13" || !Array.isArray(paket.fakten)) return { ok: false };
    if (ausgabe.text !== undefined && !planvorschlagTextZulaessig(ausgabe.text)) return { ok: false };
    const jeRef = new Map();
    const erlaubteWerte = new Set();
    const erlaubteDaten = [];
    const erlaubteZeiten = [];
    const erlaubteMonate = [];
    const datumDazu = (d) => { if (typeof d === "string" && /^\d{4}-\d{2}-\d{2}$/.test(d) && !erlaubteDaten.includes(d)) erlaubteDaten.push(d); };
    const monatDazu = (m) => { if (typeof m === "string" && /^\d{4}-(?:0[1-9]|1[0-2])$/.test(m) && !erlaubteMonate.includes(m)) erlaubteMonate.push(m); };
    const zeitDazu = (z) => { if (typeof z === "string" && /^\d{1,2}:\d{2}$/.test(z) && !erlaubteZeiten.includes(z)) erlaubteZeiten.push(z); };
    if (istObj(paket.zeitraum)) {
      datumDazu(paket.zeitraum.von);
      datumDazu(paket.zeitraum.bis);
      if (istIsoTag(paket.zeitraum.von)) monatDazu(paket.zeitraum.von.slice(0, 7));
      if (istIsoTag(paket.zeitraum.bis)) monatDazu(paket.zeitraum.bis.slice(0, 7));
    }
    monatDazu(paket.regelstand);
    monatDazu(paket.tarifstand);
    if (istObj(paket.versionen)) {
      monatDazu(paket.versionen.regelstand);
      monatDazu(paket.versionen.tarifstand);
    }
    for (const f of paket.fakten) {
      if (!istObj(f)) continue;
      if (f.feld === "kennzahl.wert" && typeof f.ref === "string" && typeof f.wert === "number" && Number.isFinite(f.wert)) {
        jeRef.set(f.ref, f.wert);
        erlaubteWerte.add(Object.is(f.wert, -0) ? 0 : f.wert);
      } else if (f.art === "zahl" && typeof f.wert === "number" && Number.isFinite(f.wert)) {
        erlaubteWerte.add(Object.is(f.wert, -0) ? 0 : f.wert);
      } else if (f.art === "zeit") {
        zeitDazu(f.wert);
      } else if (f.art === "datum") {
        datumDazu(f.wert);
      }
      datumDazu(f.datum);
      datumDazu(f.bis);
    }
    if (jeRef.size > 0) {
      if (!ausgabeZahlenInMenge(ausgabe, erlaubteWerte, { jeRef, erlaubteDaten, erlaubteZeiten, erlaubteMonate })) {
        return { ok: false };
      }
    }
    return { ok: true };
  } catch {
    return { ok: false };
  }
}

/**
 * F13-Gesamtorchestrierung: deterministischer Erklärtext, Vorgabenerfüllung je Monat,
 * Variantenvergleich und optionaler Gemini-Entwurf über den Dispatcher.
 *
 * Strikt fail-closed:
 * - Bei gesperrtem Gate (`planertextFreigegeben !== true`):
 *   0 Dispatcher-Aufrufe, `e17Gesperrt: true`, `zusammenfassung: null`.
 * - Ohne gültige Sitzung/Rolle (`leitung`/`planer`), bei Demo-/Fremdsitzung, Notschalter,
 *   deaktivierter Betriebssteuerung (`F13`) oder geschlossenem Gate: 0 Dispatcher-Aufrufe.
 * - Stufe 2 (Gemini Neon im Qualitätsprofil) verlangt am Gateway `creditsFreigabe >= 8`.
 * - Jede LLM-Antwort wird auf Pflichtkennzeichnung, Sperrwörter und Zahlentreue geprüft.
 * @param {{
 *   sitzung?: any,
 *   bericht: any,
 *   varianten?: Array<{ schluessel?: string, bericht?: any, berichtGrund?: string | null }>,
 *   ym?: string,
 *   freigegeben?: boolean,
 *   planertextFreigegeben?: boolean,
 *   kiSteuerung?: any,
 *   notschalter?: boolean,
 *   dispatcher?: { status: () => any, ausfuehren: Function } | null,
 *   creditsFreigabe?: number,
 *   rohMandant?: any,
 *   sperrliste?: any,
 * }} o
 */
export async function planvorschlagMitDispatcher(o) {
  if (!istObj(o) || !istObj(o.bericht) || o.bericht.ok !== true || typeof o.bericht.ym !== "string" || !YM_RE.test(o.bericht.ym)) {
    return { ok: false, grund: "bericht_ungueltig", zusammenfassung: null, transparenz: F13_TRANSPARENZ };
  }
  const ym = typeof o.ym === "string" && YM_RE.test(o.ym) ? o.ym : o.bericht.ym;
  if (o.bericht.ym !== ym) {
    return { ok: false, grund: "anderer_monat", zusammenfassung: null, transparenz: F13_TRANSPARENZ };
  }

  const varianten = Array.isArray(o.varianten) ? o.varianten : [];
  const erklaerung = vorschlagText(o.bericht);
  const vorgabenMonat = planvorschlagVorgabenJeMonat(o.bericht, { ym });
  const variantenVergleich = planvorschlagVariantenVergleich(o.bericht, varianten, { ym });
  const planertextFrei = o.planertextFreigegeben === undefined ? PLANERTEXT_AN === true : o.planertextFreigegeben === true;
  const basis = {
    ok: true,
    funktion: "F13",
    quelle: "berechnet",
    ym,
    erklaerung,
    vorgabenMonat,
    variantenVergleich,
    e17Gesperrt: !planertextFrei,
    transparenz: F13_TRANSPARENZ,
    zusammenfassung: null,
  };

  if (!planertextFrei || o.freigegeben !== true || o.notschalter === true) return basis;
  const sitzung = o.sitzung;
  if (!istObj(sitzung) || fremdeSitzung(sitzung) || typeof sitzung.rolle !== "string"
    || !rolleDarf(funktionEintrag("F13"), sitzung.rolle)) {
    return basis;
  }
  if (o.kiSteuerung !== undefined && kiBetriebsEntscheidung({ kiSteuerung: o.kiSteuerung }, "F13") !== "OK") {
    return basis;
  }
  if (!istDispatcher(o.dispatcher)) return basis;

  const creditsFreigabe = Number.isInteger(o.creditsFreigabe) && o.creditsFreigabe >= 0 && o.creditsFreigabe <= 40
    ? o.creditsFreigabe
    : undefined;

  try {
    /** @type {any} */
    let sperrliste = null;
    if (o.sperrliste !== undefined) {
      if (!textPruefen("", o.sperrliste).ok) return basis;
      sperrliste = o.sperrliste;
    } else if (o.rohMandant !== undefined) {
      const idGueltig = (v) => (typeof v === "string" && v.trim().length > 0) || (typeof v === "number" && Number.isFinite(v));
      if (!istObj(o.rohMandant) || !idGueltig(o.rohMandant.id)) return basis;
      if (sitzung.mandantId !== undefined && sitzung.mandantId !== null && String(o.rohMandant.id) !== String(sitzung.mandantId)) {
        return basis;
      }
      sperrliste = sperrlisteBilden(o.rohMandant, typeof sitzung.bestand === "string" ? { raum: sitzung.bestand } : {});
      if (!textPruefen("", sperrliste).ok) return basis;
    } else {
      return basis;
    }
    const grundEntpacken = (eintrag) => {
      if (!istObj(eintrag)) return eintrag;
      const proto = Object.getPrototypeOf(eintrag);
      if (proto !== Object.prototype && proto !== null) return eintrag;
      if (!Object.prototype.hasOwnProperty.call(eintrag, "grund")) return eintrag;
      if (typeof eintrag.grund !== "string" || !KENNUNG_RE.test(eintrag.grund)) return eintrag;
      const { grund, ...rest } = eintrag;
      return [rest, grund];
    };
    const berichtFuerLeckpruefung = (b) => {
      if (!istObj(b)) return b;
      const proto = Object.getPrototypeOf(b);
      if (proto !== Object.prototype && proto !== null) return b;
      const neu = { ...b };
      if (Array.isArray(b.kategorien)) {
        neu.kategorien = b.kategorien.map((k) => {
          if (!istObj(k)) return k;
          const kp = Object.getPrototypeOf(k);
          if (kp !== Object.prototype && kp !== null) return k;
          const kNeu = Array.isArray(k.vorgaben) ? { ...k, vorgaben: k.vorgaben.map(grundEntpacken) } : k;
          return grundEntpacken(kNeu);
        });
      }
      if (Array.isArray(b.konflikte)) {
        neu.konflikte = b.konflikte.map(grundEntpacken);
      }
      if (istObj(b.zusammenfassung) && Array.isArray(b.zusammenfassung.vorgabenNichtImPlan)) {
        const zp = Object.getPrototypeOf(b.zusammenfassung);
        if (zp === Object.prototype || zp === null) {
          neu.zusammenfassung = {
            ...b.zusammenfassung,
            vorgabenNichtImPlan: b.zusammenfassung.vorgabenNichtImPlan.map(grundEntpacken),
          };
        }
      }
      return neu;
    };
    const pruefVarianten = varianten.map((v) => {
      if (!istObj(v)) return v;
      const vp = Object.getPrototypeOf(v);
      if (vp !== Object.prototype && vp !== null) return v;
      const { schluessel, ...rest } = v;
      const mitBericht = Object.prototype.hasOwnProperty.call(rest, "bericht")
        ? { ...rest, bericht: berichtFuerLeckpruefung(rest.bericht) }
        : rest;
      return schluessel !== undefined ? [mitBericht, schluessel] : mitBericht;
    });
    if (!leckPruefen({ bericht: berichtFuerLeckpruefung(o.bericht), varianten: pruefVarianten }, sperrliste).ok) return basis;
    const st = o.dispatcher.status();
    if (!st || st.bereit !== true) return basis;
    const [j, mo] = ym.split("-").map(Number);
    const von = `${ym}-01`;
    const bis = `${ym}-${String(dim_(j, mo - 1)).padStart(2, "0")}`;
    const r = await o.dispatcher.ausfuehren({
      funktion: "F13",
      sitzung,
      planvorschlag: { bericht: o.bericht, varianten },
      anfrage: {
        funktion: "F13",
        eingabe: { zeitraum: { von, bis } },
        ...(creditsFreigabe !== undefined ? { creditsFreigabe } : {}),
      },
    });
    if (!r || r.ok !== true || r.modus !== "gemini_gateway" || !istObj(r.ergebnis)) return basis;
    const e = r.ergebnis;
    const text = e.status === "fertig" && istObj(e.ergebnis) && typeof e.ergebnis.text === "string" ? e.ergebnis.text.trim() : "";
    const k = e.kennzeichnung;
    if (!text || !planvorschlagTextZulaessig(text)
      || !istObj(k) || k.kiGestuetzt !== true || k.entwurf !== true || k.veroeffentlicht !== false) {
      return basis;
    }
    const fakten = planvorschlagKennzahlenGeprueft(o.bericht, varianten) || [];
    const jeRef = new Map(fakten.map((f) => [f.ref, f.wert]));
    const erlaubteWerte = new Set(jeRef.values());
    const erlaubteDaten = [von, bis];
    const datumDazu = (d) => { if (istIsoTag(d) && !erlaubteDaten.includes(d)) erlaubteDaten.push(d); };
    if (Array.isArray(o.bericht.konflikte)) {
      for (const kf of o.bericht.konflikte) if (istObj(kf)) datumDazu(kf.datum);
    }
    const erlaubteZeiten = [];
    const zeitRe = /^([01]?\d|2[0-3]):([0-5]\d)$/;
    const zuMin = (s) => { const [h, mi] = s.split(":").map(Number); return h * 60 + mi; };
    let sichtF13 = null;
    let platzhalterSichtF13 = null;
    if (istObj(o.rohMandant)) {
      try {
        const sbF13 = bestandFuerRolle({ version: 1, mandanten: [o.rohMandant] }, { ...sitzung, betrieb: 0 });
        sichtF13 = sbF13 && Array.isArray(sbF13.mandanten) && istObj(sbF13.mandanten[0])
          ? sbF13.mandanten[0]
          : null;
        if (!sichtF13) throw new Error("sicht");
        if (istIsoTag(o.heute)) {
          const kernFakten = faktenquelleErzeugen({ heute: () => o.heute })({
            funktion: "F13",
            sicht: sichtF13,
            zeitraum: { von, bis },
          });
          for (const f of kernFakten) {
            if (f && f.feld === "kennzahl.wert" && typeof f.ref === "string" && !jeRef.has(f.ref)
              && typeof f.wert === "number" && Number.isFinite(f.wert)) {
              const w = Object.is(f.wert, -0) ? 0 : f.wert;
              jeRef.set(f.ref, w);
              erlaubteWerte.add(w);
            } else if (f && f.feld === "befund.regel" && istIsoTag(f.datum)) {
              datumDazu(f.datum);
            }
          }
        }
        if (Array.isArray(sichtF13.dienstarten)) {
          for (const da of sichtF13.dienstarten) {
            if (!istObj(da)) continue;
            const s = typeof da.start === "string" && zeitRe.test(da.start) ? da.start : null;
            const en = typeof da.ende === "string" && zeitRe.test(da.ende) ? da.ende : null;
            if (s && !erlaubteZeiten.includes(s)) erlaubteZeiten.push(s);
            if (en && !erlaubteZeiten.includes(en)) erlaubteZeiten.push(en);
            if (s && en) {
              let dauer = zuMin(en) - zuMin(s);
              if (dauer <= 0) dauer += 1440;
              erlaubteWerte.add(dauer);
            }
          }
        }
        const aktivePersonen = [];
        const aktiveIds = new Set();
        if (Array.isArray(sichtF13.personen)) {
          for (const p of sichtF13.personen) {
            if (!istObj(p)) continue;
            if (typeof p.eintritt === "string" && istIsoTag(p.eintritt) && p.eintritt > bis) continue;
            if (typeof p.austritt === "string" && istIsoTag(p.austritt) && p.austritt < von) continue;
            aktivePersonen.push(p);
            if (p.id !== undefined && p.id !== null) aktiveIds.add(String(p.id));
            if (typeof p.wochenstunden === "number" && Number.isFinite(p.wochenstunden)) {
              erlaubteWerte.add(Object.is(p.wochenstunden, -0) ? 0 : p.wochenstunden);
            }
          }
        }
        platzhalterSichtF13 = { personen: aktivePersonen, dienstarten: sichtF13.dienstarten, einheiten: sichtF13.einheiten };
        if (istObj(sichtF13.abweichungen)) {
          for (const k of Object.keys(sichtF13.abweichungen)) {
            const [pid, tag] = String(k).split("|");
            if (aktiveIds.has(pid) && istIsoTag(tag) && tag >= von && tag <= bis) datumDazu(tag);
          }
        }
        if (Array.isArray(sichtF13.abwesenheiten)) {
          for (const a of sichtF13.abwesenheiten) {
            if (!istObj(a) || !aktiveIds.has(String(a.personId)) || !istIsoTag(a.von) || !istIsoTag(a.bis) || a.bis < a.von) continue;
            if (a.bis < von || a.von > bis) continue;
            datumDazu(a.von > von ? a.von : von);
            datumDazu(a.bis < bis ? a.bis : bis);
          }
        }
      } catch {
        sichtF13 = null;
        platzhalterSichtF13 = null;
        /* fail-closed: ohne Kernkennzahlen bleiben nur die F13-Fakten erlaubt */
      }
    }
    const pruefText = platzhalterSichtF13 ? bekannteAliasPlatzhalterEntfernen(text, platzhalterSichtF13) : text;
    if (/[{}]/.test(pruefText)) {
      return basis;
    }
    if (!ausgabeZahlenInMenge({ text: pruefText }, erlaubteWerte, { jeRef, erlaubteDaten, erlaubteMonate: [ym], erlaubteZeiten })) {
      return basis;
    }
    const f13SchemaFelder = (funktionEintrag("F13")?.felder || []).filter((f) => typeof f === "string" && FELDNAMEN_SET.has(f));
    if (!textPruefen(schemaFelderNeutralisieren(pruefText, f13SchemaFelder), sperrliste).ok) {
      return basis;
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
    return basis;
  }
}
