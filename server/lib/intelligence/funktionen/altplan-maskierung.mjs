/* ==========================================================================
   INTELLIGENCE — F7A: SERVERSEITIGE TABELLEN-MASKIERUNG VOR DER LECK-PRÜFUNG
   (FB4-02 technische Vorarbeit; kein Entsperren von F7A / KI_PORT_AUS!)

   Zweck:
   Bereitet eine fremde Altplan-Tabelle (Liste oder Monatsmatrix) serverseitig
   so auf, dass vor der Leck-Prüfung (leckPruefen) und vor der Kapselung als
   Fremdtext (fremdtextBloecke) weder Klarnamen noch Rohzellen noch freie
   Überschriften oder Datenzeilen ohne erkannte Kopfzeile durchrutschen:
     1  Pflicht-Sperrliste (fehlt/ungültig -> KI_LECK, fail closed).
     2  Kopfzeile nur bei eindeutiger Erkennung (mindestens ein Personenfeld
        und entweder Datum+Kürzel [liste] oder Tagesspalte(n) [matrix]).
        Ohne erkannte Kopfzeile oder mit kopfzeile:false werden ALLE Köpfe zu
        neutralen Platzhaltern („Spalte N“).
     3  Überschriften-Positivliste (ALTPLAN_SYN aus altplan-tabelle.mjs):
        nur kanonische Feldnamen im Klartext; Tagesspalten werden neutral zu
        „Tag N“ (kein Rohdatum/Geburtsdatum); alles andere zu „Spalte N“.
     4  Beispiele (proben, 0..3): nur für NICHT-Personenspalten und nur als
        reine Formmaske (A, a, 9, Leerzeichen, wenige Satzzeichen, sonst ?),
        zusammengefasst und längenbegrenzt — nie Rohinhalt, nie Länge.
     5  Jede Spalte, das Gesamtpaket und der gekapselte Fremdtextblock laufen
        durch leckPruefen (fail closed).

   WICHTIG:
   - Kein Netz, kein Gateway, keine Umgebungsvariable, kein Dateizugriff.
   - Hebt FREISCHALTUNG_GESPERRT.F7A, KI_GESPERRT.F7A oder KI_PORT_AUS NICHT auf
     (produktive Freigabe bleibt bis E-25/E-26/BE-02 hart gesperrt).
   ========================================================================== */
import { zellText, datumAusZelle, kopfNormalisieren } from "../../import/personen.mjs";
import { ALTPLAN_SYN } from "./altplan-tabelle.mjs";
import { fremdtextBloecke } from "../kapsel.mjs";
import { leckPruefen } from "../leckpruefung.mjs";

export const F7A_MASKIERUNG_VERSION = "1";
export const F7A_MASKIERUNG_GRENZEN = Object.freeze({
  spalten: 128,
  zeilen: 1600,
  proben: 3,
  probeZeichen: 24,
  kopfSuche: 10,
  kopfZeichen: 100,
  paketBytes: 32_768,
});

const PERSONENFELDER = Object.freeze(["personalnummer", "vorname", "nachname", "name"]);
const TAG_OHNE_JAHR = /^(\d{1,2})\.(\d{1,2})\.$/;
const SYN_ZU_FELD = new Map();
for (const [feld, synonyme] of Object.entries(ALTPLAN_SYN)) {
  for (const s of synonyme) SYN_ZU_FELD.set(s, feld);
}
const kanonisch = (norm) => (norm ? norm.charAt(0).toUpperCase() + norm.slice(1) : "");
const tief = (o) => {
  Object.freeze(o);
  for (const v of Object.values(o)) if (v && typeof v === "object" && !Object.isFrozen(v)) tief(v);
  return o;
};

const TEXTE = Object.freeze({
  KI_EINGABE: "Für die Maskierung der Tabelle fehlen verwertbare Angaben.",
  KI_LECK: "Die Tabellenangaben enthalten möglicherweise Personendaten und werden nicht weitergegeben.",
  KI_GROESSE: "Die maskierte Tabellenbeschreibung ist zu groß und wird nicht weitergegeben.",
});
const nein = (code) => Object.freeze({ ok: false, code, text: TEXTE[code], maskiert: false, freischaltungGesperrt: true });

/**
 * Reduziert einen Zellwert auf seine reine FORM (Gross -> A, Klein -> a,
 * Ziffer -> 9, Leerraum -> " ", wenige Satzzeichen bleiben, sonst -> ?;
 * gleiche aufeinanderfolgende Klassen fallen zusammen, max. 24 Zeichen).
 */
export function f7aWertMaskieren(wert) {
  let t = "";
  try {
    if (typeof wert === "string") t = wert;
    else if (typeof wert === "number" && Number.isFinite(wert)) t = String(wert);
    else if (wert && typeof wert === "object" && wert.typ === "datum") {
      const text = wert.text;
      if (typeof text === "string") t = text;
    }
  } catch {
    return "";
  }
  let aus = "";
  for (const z of t.normalize("NFC").slice(0, 200)) {
    let m;
    if (/\p{Lu}/u.test(z)) m = "A";
    else if (/[\p{Ll}\p{Lo}\p{Lm}]/u.test(z)) m = "a";
    else if (/\p{Nd}/u.test(z)) m = "9";
    else if (/\s/u.test(z)) m = " ";
    else if (".,:;-/()#+%".includes(z)) m = z;
    else m = "?";
    if (aus[aus.length - 1] !== m) aus += m;
    if (aus.length >= F7A_MASKIERUNG_GRENZEN.probeZeichen) break;
  }
  return aus.trim();
}

function feldVon(zelle) {
  const roh = zellText(zelle);
  if (!roh || roh.length > F7A_MASKIERUNG_GRENZEN.kopfZeichen) return null;
  const norm = kopfNormalisieren(roh);
  if (!norm || !SYN_ZU_FELD.has(norm)) return null;
  return { feld: SYN_ZU_FELD.get(norm), norm };
}

function tagVon(zelle, jahr) {
  const d = datumAusZelle(zelle);
  if (d.wert) return { datum: d.wert };
  const m = TAG_OHNE_JAHR.exec(zellText(zelle));
  if (!m) return null;
  if (!jahr) return { ohneJahr: true };
  const w = datumAusZelle(`${m[1]}.${m[2]}.${jahr}`);
  return w.wert ? { datum: w.wert } : null;
}

function kopfErkennen(tabelle, jahr) {
  const grenze = Math.min(tabelle.length, F7A_MASKIERUNG_GRENZEN.kopfSuche);
  for (let i = 0; i < grenze; i += 1) {
    const z = tabelle[i];
    if (!Array.isArray(z) || !z.length || z.length > F7A_MASKIERUNG_GRENZEN.spalten) continue;
    const felder = new Set();
    const spaltenFelder = new Map();
    const tage = new Set();
    const tagDaten = new Set();
    let doppelt = false;
    let ohneJahr = false;
    for (let s = 0; s < z.length; s += 1) {
      const zelle = z[s];
      const f = feldVon(zelle);
      if (f) {
        if (felder.has(f.feld)) doppelt = true;
        else {
          felder.add(f.feld);
          spaltenFelder.set(s, f);
        }
      } else {
        const t = tagVon(zelle, jahr);
        if (t && t.ohneJahr) ohneJahr = true;
        else if (t) {
          tage.add(s);
          tagDaten.add(t.datum);
        }
      }
    }
    if (!PERSONENFELDER.some((pf) => felder.has(pf))) continue;
    const liste = felder.has("datum") && felder.has("kuerzel");
    const matrix = !felder.has("datum") && !felder.has("kuerzel") && (tage.size > 0 || ohneJahr);
    if (!liste && !matrix) continue;
    if (doppelt || (matrix && (ohneJahr || tagDaten.size !== tage.size))) return null;
    return { aufbau: liste ? "liste" : "matrix", zeile: i, felder: spaltenFelder, tage: liste ? new Set() : tage };
  }
  return null;
}

/**
 * Maskiert Spaltenköpfe und optionale Form-Proben einer Altplan-Tabelle vor
 * der Leck-Prüfung und Kapselung. Verändert die Eingabe nicht.
 * @param {{ tabelle: unknown[][], sperrliste: any, proben?: number, jahr?: number, kopfzeile?: boolean }} o
 */
export function altplanTabelleMaskieren(o = /** @type {any} */ ({})) {
  try {
    if (!o || typeof o !== "object") return nein("KI_EINGABE");
    if (!o.sperrliste || !leckPruefen({ ok: "probe" }, o.sperrliste).ok) return nein("KI_LECK");
    const tabelle = o.tabelle;
    if (!Array.isArray(tabelle) || tabelle.length < 1 || tabelle.length > F7A_MASKIERUNG_GRENZEN.zeilen) {
      return nein("KI_EINGABE");
    }
    let maxSpalten = 0;
    for (let r = 0; r < tabelle.length; r += 1) {
      const z = tabelle[r];
      if (!Array.isArray(z) || z.length > F7A_MASKIERUNG_GRENZEN.spalten) return nein("KI_EINGABE");
      if (z.length > maxSpalten) maxSpalten = z.length;
    }
    if (maxSpalten < 1) return nein("KI_EINGABE");

    const jahr = Number.isInteger(o.jahr) && o.jahr >= 2000 && o.jahr <= 2199 ? o.jahr : null;
    const nProben = Number.isInteger(o.proben)
      ? Math.min(Math.max(o.proben, 0), F7A_MASKIERUNG_GRENZEN.proben)
      : 0;
    const kopf = o.kopfzeile === false ? null : kopfErkennen(tabelle, jahr);
    const datenStart = kopf ? kopf.zeile + 1 : 0;

    const spalten = [];
    let ausgeschlossen = 0;
    let tagNr = 0;
    for (let s = 0; s < maxSpalten; s += 1) {
      let ueberschrift = `Spalte ${s + 1}`;
      let art = "platzhalter";
      let istPerson = false;
      if (kopf) {
        const f = kopf.felder.get(s);
        if (f) {
          ueberschrift = kanonisch(f.norm);
          art = "feldname";
          istPerson = PERSONENFELDER.includes(f.feld);
        } else if (kopf.aufbau === "matrix" && kopf.tage.has(s)) {
          tagNr += 1;
          ueberschrift = `Tag ${tagNr}`;
          art = "tagesspalte";
        }
      }
      const spalte = { index: s, ueberschrift, art, personenSpalte: istPerson };
      if (nProben > 0 && (art === "feldname" || art === "tagesspalte") && !istPerson) {
        const p = [];
        for (let r = datenStart; r < tabelle.length; r += 1) {
          if (p.length >= nProben) break;
          const zeile = tabelle[r];
          if (!Array.isArray(zeile) || s >= zeile.length) continue;
          const m = f7aWertMaskieren(zeile[s]);
          if (m && !p.includes(m)) p.push(m);
        }
        spalte.proben = p;
      } else if (nProben > 0) {
        spalte.proben = [];
      }
      if (!leckPruefen(spalte, o.sperrliste).ok) {
        ausgeschlossen += 1;
        continue;
      }
      spalten.push(spalte);
    }

    if (!spalten.length) return nein(ausgeschlossen ? "KI_LECK" : "KI_EINGABE");
    const aufbau = kopf ? kopf.aufbau : "unbekannt";
    const paket = tief({
      schemaVersion: F7A_MASKIERUNG_VERSION,
      funktion: "F7A",
      aufbau,
      spalten,
    });
    if (!leckPruefen(paket, o.sperrliste).ok) return nein("KI_LECK");
    const json = JSON.stringify(paket);
    if (new TextEncoder().encode(json).length > F7A_MASKIERUNG_GRENZEN.paketBytes) return nein("KI_GROESSE");
    const bloecke = fremdtextBloecke([json]);
    if (!leckPruefen(bloecke, o.sperrliste).ok) return nein("KI_LECK");
    return tief({
      ok: true,
      aufbau,
      paket,
      fremdtextBloecke: bloecke,
      indizes: spalten.map((x) => x.index),
      ausgeschlossen,
      maskiert: true,
      freischaltungGesperrt: true,
    });
  } catch {
    return nein("KI_EINGABE");
  }
}
