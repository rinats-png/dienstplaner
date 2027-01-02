/* ==========================================================================
   INTELLIGENCE — F7A: SERVERSEITIGE TABELLEN-MASKIERUNG VOR DER LECK-PRÜFUNG
   (FB4-02; die Voraussetzung der früheren Entwicklungssperre FREISCHALTUNG_GESPERRT.F7A ist mit diesem Modul erfüllt)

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

   6  f7aPaketPruefen: strenge Gegenprobe des maskierten Pakets. Der Faktenpaket-Bildner (faktenpaket.mjs)
      lässt für F7A NUR noch Fremdtext zu, der diese Prüfung besteht — nie rohe Zellen, nie freie Überschriften.

   WICHTIG:
   - Kein Netz, kein Gateway, keine Umgebungsvariable, kein Dateizugriff.
   - Die frühere Sperre FREISCHALTUNG_GESPERRT.F7A ist aufgehoben, weil dieser Maskierungsweg nun existiert und
     erzwungen wird. Externe, bezahlte Modellaufrufe bleiben davon unberührt: ohne apiBudget (Gate WP-I18) und
     ohne Freigabevermerk E-25/E-26 gibt es keinen Anbieteraufruf (KI_PORT_AUS, Live-Adapter fail closed).
   - `freischaltungGesperrt` in den Ergebnissen bleibt als festes Feld der Antwortform erhalten (immer true =
     „externer Weg nicht freigeschaltet“); der lokale Weg braucht es nicht.
   ========================================================================== */
import { zellText, datumAusZelle, kopfNormalisieren } from "../../import/personen.mjs";
import { ALTPLAN_SYN, KOPF_SUCHE, tagMonatOhneJahrLesen, kombiDatumUndWochentag, wochentagAbgleichen } from "./altplan-tabelle.mjs";
import { norm as bezNorm, abwesend } from "../../bezeichnungen.mjs";
import { istAbwesenheitsHinweis } from "../../import/altplan-modell.mjs";
import { fremdtextBloecke, FREMDTEXT_GRENZEN } from "../kapsel.mjs";
import { leckPruefen } from "../leckpruefung.mjs";

export const F7A_MASKIERUNG_VERSION = "1";
export const F7A_MASKIERUNG_GRENZEN = Object.freeze({
  spalten: 128,
  zeilen: 1600,
  chunkZeilen: 1500,
  gesamtZeilen: 20_100,
  proben: 3,
  probeZeichen: 24,
  kopfSuche: KOPF_SUCHE,
  kopfZeichen: 100,
  paketBytes: 32_768,
});

const PERSONENFELDER = Object.freeze(["personalnummer", "vorname", "nachname", "name"]);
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

/* Gegenprobe (f7aPaketPruefen): erlaubte Überschriften und Form-Alphabet der Proben. */
const ERLAUBTE_FELDNAMEN = new Set([...SYN_ZU_FELD.keys()].map(kanonisch));
const PLATZHALTER_MUSTER = /^Spalte ([1-9]\d{0,2})$/;
const TAGESSPALTE_MUSTER = /^Tag ([1-9]\d{0,2})$/;
const PROBE_MUSTER = /^[Aa9 .,:;\-/()#+%?]{1,24}$/;
const PAKET_SCHLUESSEL = ["aufbau", "funktion", "schemaVersion", "spalten"];
const SPALTEN_SCHLUESSEL = ["art", "index", "personenSpalte", "proben", "ueberschrift"];
const gleicheSchluessel = (o, erlaubt, pflicht) => {
  const k = Object.keys(o).sort();
  return k.every((x) => erlaubt.includes(x)) && pflicht.every((x) => k.includes(x));
};

/**
 * Strenge Gegenprobe: Ist `text` GENAU ein von altplanTabelleMaskieren erzeugtes, maskiertes Paket?
 * Prüft Form, Schlüssel, Überschriften (nur kanonische Feldnamen, „Tag N“, „Spalte N“), Proben (nur Formmaske) und
 * dass Personenspalten keine Proben tragen. Alles andere (rohe Zellen, freie Überschriften, Zusatzfelder) → false.
 * @param {unknown} text
 * @returns {boolean}
 */
export function f7aPaketPruefen(text) {
  try {
    if (typeof text !== "string" || text.length < 2 || new TextEncoder().encode(text).length > F7A_MASKIERUNG_GRENZEN.paketBytes) return false;
    const p = JSON.parse(text);
    if (!p || typeof p !== "object" || Array.isArray(p) || !gleicheSchluessel(p, PAKET_SCHLUESSEL, PAKET_SCHLUESSEL)) return false;
    if (p.schemaVersion !== F7A_MASKIERUNG_VERSION || p.funktion !== "F7A") return false;
    if (!["liste", "matrix", "unbekannt"].includes(p.aufbau)) return false;
    if (!Array.isArray(p.spalten) || p.spalten.length < 1 || p.spalten.length > F7A_MASKIERUNG_GRENZEN.spalten) return false;
    let letzter = -1;
    const geseheneKoepfe = new Set();
    const geseheneFelder = new Set();
    for (const s of p.spalten) {
      if (!s || typeof s !== "object" || Array.isArray(s) || !gleicheSchluessel(s, SPALTEN_SCHLUESSEL, ["art", "index", "personenSpalte", "ueberschrift"])) return false;
      if (!Number.isInteger(s.index) || s.index <= letzter || s.index >= F7A_MASKIERUNG_GRENZEN.spalten) return false;
      letzter = s.index;
      if (typeof s.personenSpalte !== "boolean" || typeof s.ueberschrift !== "string") return false;
      if (s.art === "platzhalter") {
        const m = PLATZHALTER_MUSTER.exec(s.ueberschrift);
        if (!m || Number(m[1]) !== s.index + 1 || s.personenSpalte) return false;
      } else if (s.art === "tagesspalte") {
        if (!TAGESSPALTE_MUSTER.test(s.ueberschrift) || s.personenSpalte || p.aufbau !== "matrix") return false;
        if (geseheneKoepfe.has(`tag:${s.ueberschrift}`)) return false;
        geseheneKoepfe.add(`tag:${s.ueberschrift}`);
      } else if (s.art === "feldname") {
        if (!ERLAUBTE_FELDNAMEN.has(s.ueberschrift) || p.aufbau === "unbekannt") return false;
        const feld = SYN_ZU_FELD.get(s.ueberschrift.charAt(0).toLowerCase() + s.ueberschrift.slice(1));
        if (s.personenSpalte !== PERSONENFELDER.includes(feld)) return false;
        if (geseheneKoepfe.has(`f:${s.ueberschrift}`) || geseheneFelder.has(feld)) return false;
        geseheneKoepfe.add(`f:${s.ueberschrift}`);
        geseheneFelder.add(feld);
      } else return false;
      if (s.proben !== undefined) {
        if (!Array.isArray(s.proben) || s.proben.length > F7A_MASKIERUNG_GRENZEN.proben) return false;
        if (s.personenSpalte || s.art === "platzhalter") { if (s.proben.length) return false; }
        if (!s.proben.every((x) => typeof x === "string" && x.trim().length > 0 && PROBE_MUSTER.test(x))) return false;
      }
    }
    return true;
  } catch {
    return false;
  }
}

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

function istGesundheitsOderAbwesenheitsZelle(wert) {
  try {
    if (typeof wert !== "string") return false;
    const t = wert.trim();
    if (!t) return false;
    return abwesend(bezNorm(t)) || istAbwesenheitsHinweis(t);
  } catch {
    return true;
  }
}

function feldVonRoh(roh) {
  if (!roh || roh.length > F7A_MASKIERUNG_GRENZEN.kopfZeichen) return null;
  const norm = kopfNormalisieren(roh);
  if (!norm || !SYN_ZU_FELD.has(norm)) return null;
  return { feld: SYN_ZU_FELD.get(norm), norm };
}

function tagVonEinmal(zelle, roh, jahr) {
  if (zelle && typeof zelle === "object" && zelle.typ === "datum") {
    const dObj = datumAusZelle(zelle);
    return dObj.wert ? { datum: dObj.wert, wtKonflikt: false } : null;
  }
  if (!roh) return null;
  const { datumText, wtTxt } = kombiDatumUndWochentag(roh);
  const pruefeWt = (iso) => {
    if (!wtTxt) return false;
    const pr = wochentagAbgleichen(iso, wtTxt);
    return Boolean(pr && !pr.ok);
  };
  const d = datumAusZelle(datumText);
  if (d.wert) return { datum: d.wert, wtKonflikt: pruefeWt(d.wert) };
  const m = tagMonatOhneJahrLesen(datumText);
  if (!m) return null;
  if (!jahr) return { ohneJahr: true };
  const w = datumAusZelle(`${m.tag}.${m.monat}.${jahr}`);
  return w.wert ? { datum: w.wert, wtKonflikt: pruefeWt(w.wert) } : null;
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
    let wtKonflikt = false;
    for (let s = 0; s < z.length; s += 1) {
      const zelle = z[s];
      const istDatumObj = Boolean(zelle && typeof zelle === "object" && zelle.typ === "datum");
      const roh = istDatumObj ? "" : zellText(zelle);
      const f = istDatumObj ? null : feldVonRoh(roh);
      if (f) {
        if (felder.has(f.feld)) doppelt = true;
        else {
          felder.add(f.feld);
          spaltenFelder.set(s, f);
        }
      } else {
        const t = tagVonEinmal(zelle, roh, jahr);
        if (t && t.ohneJahr) ohneJahr = true;
        else if (t) {
          if (t.wtKonflikt) wtKonflikt = true;
          tage.add(s);
          tagDaten.add(t.datum);
        }
      }
    }
    if (!PERSONENFELDER.some((pf) => felder.has(pf))) continue;
    const liste = felder.has("datum") && felder.has("kuerzel");
    const matrix = !felder.has("datum") && !felder.has("kuerzel") && (tage.size > 0 || ohneJahr);
    if (!liste && !matrix) continue;
    if (doppelt || (matrix && (ohneJahr || wtKonflikt || tagDaten.size !== tage.size))) return null;
    return { aufbau: liste ? "liste" : "matrix", zeile: i, felder: spaltenFelder, tage: liste ? new Set() : tage };
  }
  return null;
}

/**
 * Maskiert Spaltenköpfe und optionale Form-Proben einer Altplan-Tabelle vor
 * der Leck-Prüfung und Kapselung. Verändert die Eingabe nicht.
 * @param {{ tabelle: unknown[][], sperrliste: any, proben?: number, jahr?: number, kopfzeile?: boolean }} o
 * @returns {{ ok: boolean, code?: string, paket?: any }}
 */
export function altplanTabelleMaskieren(o = /** @type {any} */ ({})) {
  try {
    if (!o || typeof o !== "object") return nein("KI_EINGABE");
    if (!o.sperrliste || !leckPruefen({ ok: "probe" }, o.sperrliste).ok) return nein("KI_LECK");
    const tabelle = o.tabelle;
    if (!Array.isArray(tabelle) || tabelle.length < 1 || tabelle.length > F7A_MASKIERUNG_GRENZEN.gesamtZeilen) {
      return nein("KI_EINGABE");
    }
    let maxSpalten = 0;
    const chunkGroesse = F7A_MASKIERUNG_GRENZEN.chunkZeilen;
    for (let start = 0; start < tabelle.length; start += chunkGroesse) {
      const ende = Math.min(start + chunkGroesse, tabelle.length);
      for (let r = start; r < ende; r += 1) {
        const z = tabelle[r];
        if (!Array.isArray(z) || z.length > F7A_MASKIERUNG_GRENZEN.spalten) return nein("KI_EINGABE");
        if (z.length > maxSpalten) maxSpalten = z.length;
      }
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
        for (let start = datenStart; start < tabelle.length && p.length < nProben; start += chunkGroesse) {
          const ende = Math.min(start + chunkGroesse, tabelle.length);
          for (let r = start; r < ende && p.length < nProben; r += 1) {
            const zeile = tabelle[r];
            if (!Array.isArray(zeile) || s >= zeile.length) continue;
            /* Gesundheits-/Krankheits- und Abwesenheitskürzel (z. B. K, KK, BV, AU) werden nicht einmal als Form-Probe aufgenommen. */
            if (istGesundheitsOderAbwesenheitsZelle(zeile[s])) continue;
            const m = f7aWertMaskieren(zeile[s]);
            if (m && !p.includes(m)) p.push(m);
          }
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
    /* Objektgrenzen-sauberes Splitting zwischen `spalten`-Einträgen, damit fremdtextBereinigen().trim()
       keine Leerzeichen (z. B. "Tag 12") abschneidet. Hinweis: Der optionale Gemini-Zusammenfassungsweg
       (altplan.mjs / faktenpaket.mjs) prüft weiterhin ein einzelnes Paket <= 4000 Zeichen; Tabellen mit
       >= 48 Spalten bleiben dadurch ohne Öffnung von KI-/Schalter-Gates auf dem deterministischen Weg. */
    const blockTeile = [];
    if ([...json].length <= FREMDTEXT_GRENZEN.zeichen) {
      blockTeile.push(json);
    } else {
      const marker = '"spalten":[';
      const kopfEnde = json.indexOf(marker) + marker.length;
      let aktuell = json.slice(0, kopfEnde);
      for (let i = 0; i < spalten.length; i += 1) {
        const stueck = (i === 0 ? "" : ",") + JSON.stringify(spalten[i]) + (i === spalten.length - 1 ? "]}" : "");
        if ([...stueck].length > FREMDTEXT_GRENZEN.zeichen) return nein("KI_GROESSE");
        if ([...aktuell].length + [...stueck].length > FREMDTEXT_GRENZEN.zeichen) {
          blockTeile.push(aktuell);
          aktuell = stueck;
        } else {
          aktuell += stueck;
        }
      }
      if (aktuell) blockTeile.push(aktuell);
    }
    if (blockTeile.length > FREMDTEXT_GRENZEN.bloecke) return nein("KI_GROESSE");
    const bloecke = fremdtextBloecke(blockTeile);
    if (bloecke.map((b) => b.text).join("") !== json) return nein("KI_GROESSE");
    /* Jede Spalte und das strukturierte Gesamtpaket haben leckPruefen bereits bestanden.
       Das Rohtext-Concatenieren der JSON-Blöcke würde sonst {"index":10,"ueberschrift":"Tag 10"}
       zu "1010" (bzw. 99/99 -> "9999", 100/100 -> "100100") verschmelzen und legitime
       31–128-Spalten-Matrizen fälschlich als PERSONALNUMMER abweisen. */
    if (!f7aPaketPruefen(json)) return nein("KI_LECK");
    if (!bloecke.every((b) => {
      if (!b || typeof b !== "object" || Object.keys(b).length !== 2 || typeof b.text !== "string") return false;
      const kMatch = typeof b.kapselId === "string" && /^k(0|[1-9]\d*)$/.exec(b.kapselId);
      return Boolean(kMatch && Number(kMatch[1]) < FREMDTEXT_GRENZEN.bloecke);
    })) {
      return nein("KI_LECK");
    }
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
  } catch (e) {
    if (e && e.code === "KI_GROESSE") return nein("KI_GROESSE");
    return nein("KI_EINGABE");
  }
}
