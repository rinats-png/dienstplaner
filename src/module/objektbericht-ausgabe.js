/* ==========================================================================
   OBJEKTBERICHT — AUSGABE ALS CSV (WP-19.3, O4 b)

   Kein JSX (wie posten-pflege.js): objektbericht.jsx (Vorschau) bleibt
   unverändert (V4-Pin). Hängt in index.js unter der Vorschau.

   Die Datei ist genau objektberichtCsv(objektberichtDaten(...)) aus
   server/lib/modul-objektbericht.mjs: aggregiert, ohne Namen und
   Personenkennungen (O1 a), Ereignisse ohne Freitext (O2 b), unbekannte
   Dienstzeit „ungeklärt“ (O3 a). Keine neue Prüfung, kein neues Recht:
     - Zugriff nur „voll“ (Planung, Leitung; zugriff.js berichtZugriffFuer),
     - nur bei wirkendem Modul (modulAktiv: Paket, Schalter, Mitbestimmung,
       Abhängigkeit Posten) — nach dem Abschalten keine Ausgabe,
     - nur der eigene Betrieb (k.m) mit der Dienstzeit aus modulKontext
       (dienstzeit.js: bestätigte Ist-Zeit, nur eigener Betrieb).
   Erzeugt wird vorrangig über den bestehenden Server-Endpunkt
   GET /api/objektbericht (objektberichtLesen in src/speicher.js); nur im
   Offline- oder Demo-Fall greift ein sauber gekennzeichneter lokaler
   Rückfall auf objektberichtDaten/objektberichtCsv. HTTP-Absagen (401/403/
   400/404/422/429/5xx) werden nie durch lokale Daten umgangen.

   Vorschau (17.12.2026): Die Vorschau darüber zeigt nur den heutigen Tag. Vor dem Herunterladen lässt sich hier der gewählte
   Zeitraum für das gewählte Objekt ansehen: je Posten Soll, Ist, Fehlbestand und ungeklärte Zeilen (objektberichtVerdichtung),
   die Ereignisse nach Art (nur Zahlen) und der Hinweis zu kleinen Zahlen. Gleiche Rechnung und gleiche Zugriffsprüfung wie die
   Datei; keine Namen, keine Personenkennungen, kein Freitext.
   ========================================================================== */
import { createElement as h, useEffect, useState } from "react";
import { objektberichtDaten, objektberichtCsv, objektberichtVerdichtung, OBJEKTBERICHT_GRENZEN } from "../../server/lib/modul-objektbericht.mjs";
import { WACHBUCH_ARTEN } from "../../server/lib/modul-wachbuch.mjs";
import { modulAktiv } from "../../server/lib/branchenmodule.mjs";
import { lade } from "../lib/download.js";
import { sichererDateiname } from "../lib/dateiname.js";
import { objektberichtLesen, sitzungsToken, zugangsdaten } from "../speicher.js";
import { RAHMEN, FELD, EINGABE, ZEILE, UEBERSCHRIFT, knopf, liste, meldungZeile, statusZeile } from "./modul-pflege.js";

export const AUSGABE_TEXTE = Object.freeze({
  knopf: "Als CSV herunterladen",
  keinZugriff: "Die Ausgabe des Objektberichts ist nur für Planung und Leitung.",
  modulAus: "Der Objektbericht wirkt in diesem Betrieb nicht.",
  gespeichert: "Objektbericht als CSV gespeichert.",
  gespeichertServer: "Objektbericht vom Server als CSV gespeichert.",
  gespeichertLokal: "Offline oder Demo — Objektbericht als CSV aus dem lokalen Stand gespeichert.",
  vorschauLokalOffline: "Hinweis: Server nicht erreichbar — Vorschau wurde aus dem lokalen Stand berechnet.",
  vorschauLokalDemo: "Hinweis: Demo-Modus — Vorschau wurde aus dem lokalen Stand berechnet.",
  nichtAngemeldet: "Keine gültige Sitzung vorhanden — bitte erneut anmelden.",
  serverUnvollstaendig: "Die Serverantwort zum Objektbericht war unvollständig.",
  serverFehler: "Der Objektbericht konnte nicht vom Server geladen werden.",
  fehlgeschlagen: "Die Datei konnte nicht erstellt werden.",
  vorschauKnopf: "Vorschau für diesen Zeitraum",
  vorschauLeer: "Keine Soll-Werte in diesem Zeitraum: Für dieses Objekt ist kein Soll eingetragen.",
});
const T = AUSGABE_TEXTE;

const ART_TEXT = Object.freeze({ vorkommnis: "Vorkommnis", kontrollgang: "Kontrollgang", uebergabe: "Übergabe", hinweis: "Hinweis" });
const datumKurz = (d) => (typeof d === "string" && /^\d{4}-\d{2}-\d{2}$/.test(d) ? `${d.slice(8, 10)}.${d.slice(5, 7)}.${d.slice(0, 4)}` : String(d));

const dateiteil = (s) => String(s).replace(/[^A-Za-z0-9-]+/g, "_").replace(/^_+|_+$/g, "") || "objekt";

/**
 * Die Datei für Objekt und Zeitraum — oder ein Grund.
 * @param {any} k Kontext der Moduloberfläche (index.js, zugriff.js)
 * @param {{ objektId: string, von: string, bis: string }} wahl
 * @returns {{ name: string, inhalt: string, typ: string } | { grund: string }}
 */
export function objektberichtDatei(k, { objektId, von, bis }) {
  if (!k || k.berichtZugriff !== "voll") return { grund: T.keinZugriff };
  if (!modulAktiv(k.m, "objektbericht")) return { grund: T.modulAus };
  const dienstzeit = typeof k.dienstzeit === "function" ? k.dienstzeit : () => null;
  const b = objektberichtDaten(k.m, { objektId, von, bis, zugriff: k.berichtZugriff, dienstzeit });
  if (b.grund) return { grund: b.grund };
  return { name: `objektbericht_${dateiteil(objektId)}_${von}_${bis}.csv`, inhalt: "\uFEFF" + objektberichtCsv(b), typ: "text/csv;charset=utf-8" };
}

/**
 * Die Vorschau für Objekt und Zeitraum — oder ein Grund. Dieselbe Prüfung und Rechnung wie die Datei (objektberichtDaten); gezeigt
 * werden nur Zahlen: je Posten Soll, bewertetes Soll, Ist, Fehlbestand, ungeklärte Zeilen, dazu die Ereignisse nach Art.
 * @param {any} k @param {{ objektId: string, von: string, bis: string }} wahl
 * @returns {{ objekt: string, von: string, bis: string, zeilen: number, ungeklaert: number, posten: any[], ereignisse: { art: string, anzahl: number }[], hinweise: string[] } | { grund: string }}
 */
export function objektberichtVorschauFuer(k, { objektId, von, bis }) {
  if (!k || k.berichtZugriff !== "voll") return { grund: T.keinZugriff };
  if (!modulAktiv(k.m, "objektbericht")) return { grund: T.modulAus };
  const dienstzeit = typeof k.dienstzeit === "function" ? k.dienstzeit : () => null;
  const b = objektberichtDaten(k.m, { objektId, von, bis, zugriff: k.berichtZugriff, dienstzeit });
  if ("grund" in b) return { grund: b.grund };
  const v = objektberichtVerdichtung(b);
  const ereignisse = WACHBUCH_ARTEN.map((art) => ({ art, anzahl: b.ereignisse.filter((e) => e.art === art).length })).filter((e) => e.anzahl > 0);
  return { objekt: b.objekt, von: b.von, bis: b.bis, zeilen: v.zeilen, ungeklaert: v.ungeklaert, posten: v.posten, ereignisse, hinweise: v.hinweise };
}

const istDemo = (k) => (!!k && k.demo === true) || !!(zugangsdaten() && zugangsdaten().demo === true);
const istOfflineFehler = (e) => !!e && (
  e.offline === true
  || e.status === 0
  || e.name === "AbortError"
  || (e.name === "TypeError" && /fetch|network|load failed/i.test(String(e.message || "")))
);
const istBrowserOffline = () => typeof navigator !== "undefined" && navigator.onLine === false;

function ereignisseAus(bericht) {
  const rohe = Array.isArray(bericht && bericht.ereignisse) ? bericht.ereignisse : [];
  return WACHBUCH_ARTEN.map((art) => ({ art, anzahl: rohe.filter((e) => e && e.art === art).length })).filter((e) => e.anzahl > 0);
}

const TAG_ISO = /^\d{4}-\d{2}-\d{2}$/;
const istEchterTag = (s) => {
  if (typeof s !== "string" || !TAG_ISO.test(s)) return false;
  const t = new Date(`${s}T12:00:00Z`);
  return !Number.isNaN(t.getTime()) && t.toISOString().slice(0, 10) === s;
};
function zeitraumFehler(von, bis) {
  if (!istEchterTag(von) || !istEchterTag(bis) || von > bis) {
    return "Zeitraum: Datum im Format JJJJ-MM-TT, der Anfang vor dem Ende.";
  }
  const tage = Math.round((Date.parse(`${bis}T12:00:00Z`) - Date.parse(`${von}T12:00:00Z`)) / 86_400_000) + 1;
  if (tage > OBJEKTBERICHT_GRENZEN.spanneTage) {
    return `Zeitraum: höchstens ${OBJEKTBERICHT_GRENZEN.spanneTage} Tage.`;
  }
  return null;
}

const OBJEKT_ID_MAX = 100;
function objektIdFehler(objektId) {
  if (typeof objektId !== "string" || !objektId || objektId.length > OBJEKT_ID_MAX) {
    return "Angabe objekt (Kennung des Objekts) fehlt oder ist ungültig.";
  }
  return null;
}

/**
 * Vorschau über GET /api/objektbericht mit sauberem Rückfall auf die lokale
 * Rechnung im Offline- oder Demo-Fall. Server-Absagen (401/403/400/404/422/429/5xx)
 * werden nie lokal umgangen.
 * @param {any} k
 * @param {{ objektId: string, von: string, bis: string }} wahl
 * @param {{ lesen?: (a: { objektId: string, von: string, bis: string, format?: string }) => Promise<any> }} [opt]
 */
export async function objektberichtVorschauServer(k, wahl, { lesen = objektberichtLesen } = {}) {
  if (!k || k.berichtZugriff !== "voll") return { grund: T.keinZugriff };
  if (!modulAktiv(k.m, "objektbericht")) return { grund: T.modulAus };
  if (!wahl || typeof wahl !== "object") return { grund: "Angabe objekt (Kennung des Objekts) fehlt oder ist ungültig." };
  const of = objektIdFehler(wahl.objektId);
  if (of) return { grund: of };
  const zf = zeitraumFehler(wahl.von, wahl.bis);
  if (zf) return { grund: zf };
  const lokal = (hinweis) => {
    const v = objektberichtVorschauFuer(k, wahl);
    return "grund" in v ? v : { ...v, quelle: "lokal", quelleHinweis: hinweis };
  };
  if (istDemo(k)) return lokal(T.vorschauLokalDemo);
  if (istBrowserOffline()) return lokal(T.vorschauLokalOffline);
  if (lesen === objektberichtLesen && !sitzungsToken()) return { grund: T.nichtAngemeldet };
  try {
    const d = await lesen({ objektId: wahl.objektId, von: wahl.von, bis: wahl.bis, format: "json" });
    if (!d || typeof d !== "object" || !d.bericht || typeof d.bericht !== "object"
      || typeof d.bericht.objekt !== "string" || typeof d.bericht.von !== "string" || typeof d.bericht.bis !== "string"
      || !d.verdichtung || typeof d.verdichtung !== "object" || !Array.isArray(d.verdichtung.posten)
      || !Number.isInteger(d.verdichtung.zeilen) || !Number.isInteger(d.verdichtung.ungeklaert)) {
      return { grund: T.serverUnvollstaendig };
    }
    const b = d.bericht;
    const v = d.verdichtung;
    return {
      objekt: b.objekt,
      von: b.von,
      bis: b.bis,
      zeilen: v.zeilen,
      ungeklaert: v.ungeklaert,
      posten: v.posten,
      ereignisse: ereignisseAus(b),
      hinweise: Array.isArray(v.hinweise) ? v.hinweise : [],
      quelle: "server",
    };
  } catch (e) {
    if (istOfflineFehler(e)) return lokal(T.vorschauLokalOffline);
    return { grund: (e && e.message) || T.serverFehler };
  }
}

/**
 * CSV-Download über GET /api/objektbericht?format=csv mit sauberem Rückfall im
 * Offline- oder Demo-Fall. Server-Absagen werden nie lokal umgangen.
 * @param {any} k
 * @param {{ objektId: string, von: string, bis: string }} wahl
 * @param {{ lesen?: (a: { objektId: string, von: string, bis: string, format?: string }) => Promise<any>, laden?: (name: string, inhalt: string, typ: string) => boolean }} [opt]
 */
export async function objektberichtAusgabeServer(k, wahl, { lesen = objektberichtLesen, laden = lade } = {}) {
  if (!k || k.berichtZugriff !== "voll") return { fehler: T.keinZugriff };
  if (!modulAktiv(k.m, "objektbericht")) return { fehler: T.modulAus };
  if (!wahl || typeof wahl !== "object") return { fehler: "Angabe objekt (Kennung des Objekts) fehlt oder ist ungültig." };
  const of = objektIdFehler(wahl.objektId);
  if (of) return { fehler: of };
  const zf = zeitraumFehler(wahl.von, wahl.bis);
  if (zf) return { fehler: zf };
  const lokal = () => {
    const r = ausgabeAusloesen(k, wahl, laden);
    return "fehler" in r ? r : { status: T.gespeichertLokal, quelle: "lokal" };
  };
  if (istDemo(k) || istBrowserOffline()) return lokal();
  if (lesen === objektberichtLesen && !sitzungsToken()) return { fehler: T.nichtAngemeldet };
  try {
    const d = await lesen({ objektId: wahl.objektId, von: wahl.von, bis: wahl.bis, format: "csv" });
    const csv = d && d.csv;
    if (!csv || typeof csv.name !== "string" || typeof csv.inhalt !== "string" || typeof csv.typ !== "string") {
      return { fehler: T.serverUnvollstaendig };
    }
    return laden(sichererDateiname(csv.name, "objektbericht.csv"), csv.inhalt, csv.typ)
      ? { status: T.gespeichertServer, quelle: "server", hinweise: Array.isArray(d.hinweise) ? d.hinweise : [] }
      : { fehler: T.fehlgeschlagen };
  } catch (e) {
    if (istOfflineFehler(e)) return lokal();
    return { fehler: (e && e.message) || T.serverFehler };
  }
}

/** Die Vorschau als Abschnitt (nur Zahlen, ohne Namen von Personen). @param {{ v: any }} p */
export function ObjektberichtZeitraumVorschau({ v }) {
  if (!v) return null;
  if ("grund" in v) return meldungZeile(v.grund);
  return h("section", { "aria-label": `Vorschau ${v.objekt} ${datumKurz(v.von)} bis ${datumKurz(v.bis)}`, style: { ...RAHMEN, display: "grid", gap: 6, maxWidth: "100%" } },
    h("h4", { style: UEBERSCHRIFT }, `${v.objekt}: ${datumKurz(v.von)} bis ${datumKurz(v.bis)}`),
    v.quelleHinweis ? h("p", { role: "note", style: { margin: 0, fontSize: 13 } }, v.quelleHinweis) : null,
    !v.posten.length ? h("p", { style: { margin: 0 } }, T.vorschauLeer)
      : h("ul", { style: { margin: 0, paddingLeft: 18 } }, v.posten.map((p) => h("li", { key: p.posten },
        `${p.name}: Soll ${p.sollBewertet}, Ist ${p.ist}, ${p.fehlt > 0 ? `es fehlen ${p.fehlt}` : "kein Fehlbestand"}`
        + `${p.ungeklaert ? `; ${p.ungeklaert} ${p.ungeklaert === 1 ? "Zeile" : "Zeilen"} mit ungeklärter Dienstzeit (nicht gezählt)` : ""}`))),
    h("p", { style: { margin: 0, fontSize: 13 } },
      v.ereignisse.length ? `Ereignisse im Zeitraum: ${v.ereignisse.map((e) => `${e.anzahl} ${ART_TEXT[e.art] || e.art}`).join(", ")}.` : "Keine Ereignisse im Zeitraum."),
    v.hinweise.map((t, i) => h("p", { key: i, role: "note", style: { margin: 0, fontSize: 13 } }, t)));
}

/**
 * Datei erzeugen und herunterladen.
 * @param {any} k @param {{ objektId: string, von: string, bis: string }} wahl
 * @param {(name: string, inhalt: string, typ: string) => boolean} [laden]
 * @returns {{ status: string } | { fehler: string }}
 */
export function ausgabeAusloesen(k, wahl, laden = lade) {
  const d = objektberichtDatei(k, wahl);
  if ("grund" in d) return { fehler: d.grund };
  return laden(d.name, d.inhalt, d.typ) ? { status: T.gespeichert } : { fehler: T.fehlgeschlagen };
}

/** Objekt und Zeitraum wählen, Vorschau ansehen, CSV herunterladen. Ohne Zugriff, ohne wirkendes Modul oder ohne Objekte: nichts. @param {{ k: any }} p */
export function ObjektberichtAusgabe({ k }) {
  const objekte = liste(k && k.m && k.m.objekte).filter((o) => o.id);
  const heute = (k && k.heute) || "";
  const [objektId, setObjektId] = useState(objekte[0] ? objekte[0].id : "");
  const [von, setVon] = useState(heute);
  const [bis, setBis] = useState(heute);
  const [ergebnis, setErgebnis] = useState(/** @type {any} */ (null));
  const [vorschau, setVorschau] = useState(/** @type {any} */ (null));
  const [laeuft, setLaeuft] = useState(false);
  const [lauf] = useState(() => ({ n: 0 }));
  const erlaubt = k?.berichtZugriff === "voll" && modulAktiv(k.m, "objektbericht");
  useEffect(() => {
    setLaeuft(false);
    setErgebnis(null);
    setVorschau(null);
    return () => { lauf.n += 1; };
  }, [lauf, k?.m, k?.person, k?.demo, erlaubt]);
  if (!k || k.berichtZugriff !== "voll" || !modulAktiv(k.m, "objektbericht") || !objekte.length) return null;
  const gewaehlt = objekte.some((o) => o.id === objektId) ? objektId : objekte[0].id;
  /* Eine andere Auswahl macht die gezeigte Vorschau, laufende Antworten und die Meldung zur Datei ungültig. */
  const aendere = (setze) => (e) => { lauf.n += 1; setLaeuft(false); setze(e.target.value); setVorschau(null); setErgebnis(null); };
  const ladeVorschau = async () => {
    if (laeuft) return;
    const n = ++lauf.n;
    setLaeuft(true);
    setErgebnis(null);
    try {
      const v = await objektberichtVorschauServer(k, { objektId: gewaehlt, von, bis });
      if (lauf.n === n) setVorschau(v);
    } finally {
      if (lauf.n === n) setLaeuft(false);
    }
  };
  const ladePdf = async (e) => {
    if (laeuft) return;
    const knopfPdf = e.currentTarget;
    const n = ++lauf.n;
    const sitzung = sitzungsToken();
    const nochAktuell = () => lauf.n === n && knopfPdf.isConnected &&
      sitzung === sitzungsToken() && k.berichtZugriff === "voll" && modulAktiv(k.m, "objektbericht");
    setLaeuft(true);
    setErgebnis(null);
    try {
      let inhalt = "";
      const r = await objektberichtAusgabeServer(k, { objektId: gewaehlt, von, bis }, {
        laden: (_name, text, typ) => {
          if (!/^text\/csv(?:;|$)/i.test(typ) || !nochAktuell()) return false;
          inhalt = text;
          return true;
        },
      });
      if (!nochAktuell()) return;
      if ("fehler" in r) { setErgebnis({ fehler: r.fehler }); return; }
      const { objektberichtPDF } = await import("./objektbericht-pdf.js");
      if (!nochAktuell()) return;
      const bytes = objektberichtPDF(inhalt, von, bis, r.quelle);
      if (!lade(`objektbericht_${dateiteil(gewaehlt)}_${von}_${bis}.pdf`, bytes, "application/pdf")) throw new Error();
      setErgebnis({ status: r.quelle === "lokal"
        ? "PDF-Download aus dem lokalen Stand gestartet (Offline oder Demo)."
        : "PDF-Download aus dem Serverstand gestartet." });
    } catch {
      if (nochAktuell()) setErgebnis({ fehler: "Der Bericht konnte nicht vollständig als PDF erstellt werden. Bitte die CSV-Ausgabe verwenden." });
    } finally {
      if (lauf.n === n) setLaeuft(false);
    }
  };
  const ladeDatei = async () => {
    if (laeuft) return;
    const n = ++lauf.n;
    setLaeuft(true);
    try {
      const r = await objektberichtAusgabeServer(k, { objektId: gewaehlt, von, bis });
      if (lauf.n === n) setErgebnis(r);
    } finally {
      if (lauf.n === n) setLaeuft(false);
    }
  };
  return h("div", { style: { display: "grid", gap: 8, marginTop: 8 } },
    h("div", { style: ZEILE },
      h("label", { style: FELD }, "Objekt",
        h("select", { value: gewaehlt, onChange: aendere(setObjektId), style: EINGABE },
          objekte.map((o) => h("option", { key: o.id, value: o.id }, o.name || o.id)))),
      h("label", { style: FELD }, "Von", h("input", { type: "date", value: von, onChange: aendere(setVon), style: EINGABE })),
      h("label", { style: FELD }, "Bis", h("input", { type: "date", value: bis, onChange: aendere(setBis), style: EINGABE }))),
    h("p", { style: { margin: 0, fontSize: 13 } },
      `Höchstens ${OBJEKTBERICHT_GRENZEN.spanneTage} Tage. Die Datei enthält nur Soll, Ist und Fehlbestand je Posten sowie die Ereignisse ohne Text, keine Namen.`),
    h("div", { style: ZEILE },
      knopf(T.vorschauKnopf, ladeVorschau, { disabled: laeuft }),
      knopf(T.knopf, ladeDatei, { disabled: laeuft }),
      knopf("Als PDF herunterladen", ladePdf, { disabled: laeuft })),
    h(ObjektberichtZeitraumVorschau, { v: vorschau }),
    ergebnis && ergebnis.fehler ? meldungZeile(ergebnis.fehler) : null,
    ergebnis && ergebnis.status ? statusZeile(ergebnis.status) : null);
}
