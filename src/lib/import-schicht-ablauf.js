/* ==========================================================================
   A2 — Ablauf „Schichtmodelle aus Datei“ in der Oberfläche (reine Logik, ohne React)

   Schritte: wahl → zeitraum (Strukturvorschau aus der Analyse, Prüfzeitraum wählen) → vorschau (arbeitszeitrechtlich
   geprüft, Wahlen je Modell und Zeile) → fertig.

   Maßgeblich ist der Server (server/funktionen/import.mjs, server/lib/import/schichtuebernahme.mjs). Diese Datei
   bietet nur an, was der Server erlaubt:
     - Gewählt wird nur aus `erlaubt` der letzten Vorschau; jede Wahl rechnet die Vorschau am Server neu (der Server
       prüft Wahl, Kette und Rückwirkung) und macht das Häkchen ungültig.
     - Die Übernahme braucht die Vorschau mit Prüfzeitraum, ihren Bestätigungscode UND das ausdrückliche Häkchen.
     - Ein geänderter Zeitraum macht die Vorschau ungültig (zurück zum Schritt „zeitraum“).
     - Doppelklick: Während ein Schritt läuft, wird kein zweiter gestartet.
   Keine Personendaten: Der Server liefert Modelle nur als Nummer und Zuordnungen nur als Zeilennummer.
   ========================================================================== */

import { uebernahmeOffen, fehlerText } from "./import-ablauf.js";
import { heute as heuteBerlin } from "../../server/lib/engine/zeit.mjs";

export const SCHICHT_AKTIONEN = Object.freeze(["uebernehmen", "ueberspringen", "klaeren"]);
export const SCHICHT_AKTION_TEXT = Object.freeze({
  uebernehmen: "Übernehmen",
  ueberspringen: "Überspringen",
  klaeren: "Noch klären (wird nicht übernommen)",
});

/** Deutsche Texte zu den Konfliktarten (Server: schichtmodelle.mjs, schichtuebernahme.mjs). Unbekanntes bleibt als Code sichtbar. */
export const KONFLIKT_TEXT = Object.freeze({
  "modell-mit-konflikt": "Modell fehlerhaft (Lücke, doppelter Tag oder unbekannter Dienst)",
  "name-zu-lang": "Modellname länger als 80 Zeichen",
  "zu-viele-tage": "mehr als 1000 Zyklustage",
  "name-vorhanden": "gleichnamiges Modell mit anderen Tagen gibt es schon",
  "person-unbekannt": "Personalnummer im Betrieb unbekannt",
  "person-mehrdeutig": "Personalnummer im Betrieb mehrdeutig",
  "modell-unbekannt": "Modell steht nicht in der Modelltabelle",
  "zuordnung-doppelt": "gleiche Person mit gleichem Beginn mehrfach",
  "ausserhalb-pruefzeitraum": "Beginn liegt außerhalb des Prüfzeitraums",
  "modell-nicht-uebernommen": "Modell wird nicht übernommen",
  "rueckwirkend": "wirkt auf heute, die Vergangenheit oder einen abgeschlossenen/freigegebenen Monat",
  "zuordnung-ungueltig": "Zuordnungen der Person wären ungültig oder überschneiden sich",
  "person-nicht-im-dienst": "Person ist im Zeitraum nicht beschäftigt",
  "geschuetzt-tausch": "berührt einen genehmigten Schichttausch",
  "geschuetzt-abwesenheit": "berührt eine aktive oder genehmigte Abwesenheit",
});
/** Deutsche Texte zu den Befundarten der Planprüfung (schichtpruefung.mjs ARBEITSZEIT_ARTEN). */
export const BEFUND_TEXT = Object.freeze({
  ruhezeit: "Ruhezeit", folge: "Dienste in Folge", nachtfolge: "Nachtdienste in Folge", pause: "Pause", tagesgrenze: "Tagesgrenze",
  ersatzruhe: "Ersatzruhetag", sonntagsfrei: "freie Sonntage", schutz: "Schutzvorschrift", einschraenkung: "Einsatzeinschränkung", istdaten: "Ist-Daten",
});

export const konfliktText = (k) => KONFLIKT_TEXT[k && k.art] || String((k && k.art) || "");
/** Befunde knapp: „Nachtdienste in Folge (2)“ je Art. */
export function befundeText(befunde, gesamt) {
  const z = new Map();
  for (const b of Array.isArray(befunde) ? befunde : []) z.set(b.art, (z.get(b.art) || 0) + 1);
  const teile = [...z.entries()].map(([art, n]) => `${BEFUND_TEXT[art] || art} (${n})`);
  const mehr = Number.isInteger(gesamt) && gesamt > (befunde || []).length ? ` und ${gesamt - befunde.length} weitere` : "";
  return teile.length ? teile.join(", ") + mehr : "keine";
}

const ISO = /^\d{4}-\d{2}-\d{2}$/;
const gueltig = (s) => typeof s === "string" && ISO.test(s) && new Date(`${s}T00:00:00Z`).toISOString().slice(0, 10) === s;
const plusTage = (s, n) => new Date(Date.parse(`${s}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10);

export function zeitraumFehler(von, bis) {
  if (!gueltig(von) || !gueltig(bis)) return "Bitte Beginn und Ende des Prüfzeitraums als Datum angeben.";
  if (von > bis) return "Der Beginn des Prüfzeitraums liegt nach dem Ende.";
  return null;
}

/**
 * @param {any} s Schnittstelle (erzeugeImportSchnittstelle oder Testdouble)
 * @param {{ heute?: () => string }} [opt]
 */
export function erzeugeSchichtAblauf(s, { heute = heuteBerlin } = {}) {
  const start = () => { const von = plusTage(heute(), 1); return { schritt: "wahl", laeuft: false, fehler: null, vorgang: null, analyse: null,
    von, bis: plusTage(von, 27), modelle: {}, entscheidungen: {}, vorschau: null, bestaetigt: false, ergebnis: null,
    uebernimmt: false, ausgangOffen: false }; };
  let z = start();
  // Ein geschlossenes Blatt darf weder die nächste Datei ersetzen noch deren Sperre lösen.
  let generation = 0;
  const aufraeumen = async (vorgang) => {
    if (!vorgang || typeof s.verwerfen !== "function") return;
    try { await s.verwerfen({ vorgang }); } catch { /* Bei Netzverlust greift die serverseitige Frist. */ }
  };
  const hoerer = new Set();
  const setze = (neu) => { z = { ...z, ...neu }; for (const h of hoerer) h(z); };
  const laufen = async (fn) => {
    if (z.laeuft) return;
    const lauf = generation;
    setze({ laeuft: true, fehler: null });
    try { await fn(lauf); } finally { if (lauf === generation) setze({ laeuft: false }); }
  };
  const vorschauRechnen = async (modelle, entscheidungen) => {
    const lauf = generation;
    const r = await s.schichtVorschau({ vorgang: z.vorgang, von: z.von, bis: z.bis, modelle, entscheidungen });
    if (lauf !== generation) return;
    if (!r.ok) { setze({ fehler: fehlerText(r), bestaetigt: false, ...(r.status === 404 ? { schritt: "wahl", vorgang: null } : {}) }); return; }
    setze({ schritt: "vorschau", vorschau: r.daten, modelle, entscheidungen, bestaetigt: false });
  };
  const ablauf = {
    zustand: () => z,
    abonnieren: (h) => { hoerer.add(h); return () => hoerer.delete(h); },
    hochladen: (datei) => laufen(async (lauf) => {
      const up = await s.upload(datei, "schichtzyklus");
      if (lauf !== generation) {
        if (up.ok) await aufraeumen(up.daten.vorgang);
        return;
      }
      if (!up.ok) { setze({ fehler: fehlerText(up) }); return; }
      setze({ vorgang: up.daten.vorgang });
      const an = await s.analyse({ vorgang: up.daten.vorgang });
      if (lauf !== generation) return;
      if (!an.ok) {
        if (an.code !== "NICHT_GEFUNDEN") void aufraeumen(up.daten.vorgang);
        setze({ fehler: fehlerText(an), vorgang: null });
        return;
      }
      setze({ schritt: "zeitraum", vorgang: up.daten.vorgang, analyse: an.daten });
    }),
    zeitraumSetzen: (von, bis) => { if (!z.laeuft) setze({ von, bis, vorschau: null, bestaetigt: false, modelle: {}, entscheidungen: {}, schritt: z.schritt === "vorschau" ? "zeitraum" : z.schritt }); },
    pruefen: () => laufen(async () => {
      const f = zeitraumFehler(z.von, z.bis);
      if (f) { setze({ fehler: f }); return; }
      await vorschauRechnen({}, {});
    }),
    /** Wahl je Modell (Nummer) — nur aus `erlaubt` der letzten Vorschau; rechnet neu. */
    modellWaehlen: (nr, aktion) => laufen(async () => {
      const m = ((z.vorschau && z.vorschau.vorschau && z.vorschau.vorschau.pruefung && z.vorschau.vorschau.pruefung.modelle) || []).find((x) => x.nr === nr);
      if (!m || !m.erlaubt.includes(aktion)) return;
      await vorschauRechnen({ ...z.modelle, [String(nr)]: aktion }, z.entscheidungen);
    }),
    /** Wahl je Zeile der Zuordnungstabelle — nur aus `erlaubt`; rechnet neu. */
    zeileWaehlen: (nr, aktion) => laufen(async () => {
      const d = ((z.vorschau && z.vorschau.vorschau && z.vorschau.vorschau.pruefung && z.vorschau.vorschau.pruefung.zuordnungen) || []).find((x) => x.datensatz === nr);
      if (!d || !d.erlaubt.includes(aktion)) return;
      await vorschauRechnen(z.modelle, { ...z.entscheidungen, [String(nr)]: aktion });
    }),
    bestaetigtSetzen: (an) => { if (!z.laeuft && z.vorschau && z.vorschau.bereit) setze({ bestaetigt: an === true }); },
    zurueck: () => { if (!z.laeuft) setze({ schritt: "zeitraum", vorschau: null, bestaetigt: false }); },
    uebernehmen: () => laufen(async () => {
      const v = z.vorschau;
      if (!v || !v.bereit || !z.bestaetigt || typeof v.bestaetigung !== "string") return;
      setze({ uebernimmt: true });
      let r;
      try { r = await s.uebernahme({ vorgang: z.vorgang, bestaetigung: v.bestaetigung }); }
      finally { setze({ uebernimmt: false }); }
      /* Antwort verloren: Vorschau und Häkchen bleiben, der erneute Versuch nennt das Ergebnis. */
      if (r.ok ? !r.daten.zaehler : uebernahmeOffen(r)) { setze({ fehler: fehlerText({ code: "UEBERNAHME_OFFEN" }), ausgangOffen: true }); return; }
      if (!r.ok && r.code === "BEREITS_UEBERNOMMEN" && r.mehr?.ergebnis?.zaehler) r = { ok: true, daten: r.mehr.ergebnis };
      if (!r.ok) {
        const zurueck = r.code === "NICHT_GEFUNDEN" ? { schritt: "wahl", vorgang: null, vorschau: null }
          : (r.code === "VORSCHAU_VERALTET" || r.code === "VORSCHAU_FEHLT" || r.code === "BESTAETIGUNG_UNGUELTIG") ? { schritt: "zeitraum", vorschau: null } : {};
        setze({ fehler: fehlerText(r), bestaetigt: false, ...zurueck });
        return;
      }
      setze({ schritt: "fertig", ausgangOffen: false, ergebnis: r.daten.zaehler || {}, vorschau: null, analyse: null });
    }),
    verwerfen: () => {
      if (z.uebernimmt) return;
      generation += 1;
      if (z.schritt !== "fertig") void aufraeumen(z.vorgang);
      z = start();
      for (const h of hoerer) h(z);
    },
    /** Blatt schließen, wie im Personalimport (import-ablauf.js, beenden). */
    beenden: () => {
      if (z.uebernimmt) return { zu: false, neuLaden: false };
      const neuLaden = z.schritt === "fertig" || z.ausgangOffen;
      ablauf.verwerfen();
      return { zu: true, neuLaden };
    },
  };
  return ablauf;
}
