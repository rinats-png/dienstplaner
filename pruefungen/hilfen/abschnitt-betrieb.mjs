/* ==========================================================================
   Prüfhilfe PR #809 (abschnittsweise Planung > 2.000 Einteilungen): deterministischer synthetischer Betrieb
   (wie pruefungen/intelligence-planer-speicher-kappe.test.js: leerer Zyklus, `einheiten[].bedarf`, Fachkraftquote,
   ohne Springer) plus Leitung (nicht im Schichtdienst), angeheftete und manuell gesetzte Dienste im Planmonat.
   Nur synthetische Daten, keine echten Personen. Nie im Produktionscode.
   ========================================================================== */
import { baueLeerenBetrieb } from "../../server/lib/leerbetrieb.mjs";

export function baueAbschnittBetrieb(ma, standorte) {
  const m = baueLeerenBetrieb({
    name: `Abschnitt-${ma}`,
    branche: "pflege",
    email: `ab-${ma}@example.invalid`,
    land: "HE",
    raum: `ab-${ma}`,
  }).mandanten[0];
  m.id = `ab-${ma}-m`;
  m.status = "aktiv";
  m.pakete = ["pflege"];
  const q = Object.fromEntries(m.qualifikationen.map((x) => [x.kurz, x.id]));
  const laender = ["HE", "NW", "BY", "BW", "BE"];
  m.standorte = Array.from({ length: standorte }, (_, i) => ({
    id: `st-${String(i + 1).padStart(2, "0")}`,
    name: `Standort ${i + 1}`,
    land: laender[i % laender.length],
  }));
  const jeStandort = Math.max(1, ma / standorte);
  const fBed = Math.max(1, Math.min(4, Math.round(jeStandort * 0.25)));
  const sBed = Math.max(1, Math.min(3, Math.round(jeStandort * 0.20)));
  const nBed = Math.max(1, Math.min(2, Math.round(jeStandort * 0.10)));
  const einhBedarf = {
    F: { mo_do: fBed, fr: fBed, sa: Math.max(1, fBed - 1), so: Math.max(1, fBed - 1) },
    S: { mo_do: sBed, fr: sBed, sa: Math.max(1, sBed - 1), so: Math.max(1, sBed - 1) },
    N: { mo_do: nBed, fr: nBed, sa: nBed, so: nBed },
  };
  m.einheiten = m.standorte.map((st, i) => ({
    id: `E${String(i + 1).padStart(2, "0")}`,
    name: `Bereich ${i + 1}`,
    farbe: "#1D4ED8",
    versatz: i % 5,
    pool: false,
    standortId: st.id,
    bedarf: structuredClone(einhBedarf),
  }));
  const gesamt = (b) => ({
    mo_do: b.mo_do * standorte,
    fr: b.fr * standorte,
    sa: b.sa * standorte,
    so: b.so * standorte,
  });
  m.dienstarten = [
    { id: "F", name: "Früh", kurz: "F", start: "06:00", ende: "14:00", pause: 30, farbe: "#3C7C8C", ort: "", faktor: 1, posten: false, quelle: null, ruhezeitNeutral: false, rufbereitschaft: false, mindest: gesamt(einhBedarf.F), fachkraftQuote: 0.5, mindestQual: { [q.PFK]: Math.max(1, Math.floor(standorte * 0.5)) } },
    { id: "S", name: "Spät", kurz: "S", start: "14:00", ende: "22:00", pause: 30, farbe: "#A8621B", ort: "", faktor: 1, posten: false, quelle: null, ruhezeitNeutral: false, rufbereitschaft: false, mindest: gesamt(einhBedarf.S), fachkraftQuote: 0.5, mindestQual: { [q.PFK]: Math.max(1, Math.floor(standorte * 0.5)) } },
    { id: "N", name: "Nacht", kurz: "N", start: "22:00", ende: "06:00", pause: 45, farbe: "#43507E", ort: "", faktor: 1, posten: false, quelle: null, ruhezeitNeutral: false, rufbereitschaft: false, mindest: gesamt(einhBedarf.N), fachkraftQuote: 0.5, mindestQual: { [q.PFK]: Math.max(1, Math.floor(standorte * 0.5)) } },
  ];
  const beginn = "2026-11-01";
  m.seit = beginn;
  m.anker = beginn;
  m.zyklus = { wochen: 3, tage: new Array(21).fill("-"), vorlage: null };
  const T0 = "2026-11-01T10:00:00.000Z";
  Object.assign(m.einstellungen, {
    ruhezeit: 11,
    maxFolge: 5,
    maxNachtFolge: 3,
    quote: { tag: 0.5, nacht: 0.5 },
    maxUrlaubJeEinheit: 3,
    planFreigabePflicht: true,
    kontobeginn: beginn,
    kiSteuerung: {
      betrieb: { an: true, am: T0, vonRolle: "leitung" },
      betriebsratFrage: { antwort: "nein", am: T0, vonRolle: "leitung" },
      planerSchalter: { an: true, am: T0, vonRolle: "leitung" },
      funktionen: { F3: { an: true, am: T0 } },
    },
  });
  const stunden = [39, 39, 39, 30, 30, 25, 20];
  m.personen = Array.from({ length: ma }, (_, i) => {
    const id = `MIT${String(i + 1).padStart(4, "0")}`;
    const art = (i + 1) % 50 < 23 ? q.PFK : (i + 1) % 50 < 40 ? q.PA : q.BK;
    const eid = m.einheiten[i % m.einheiten.length].id;
    return {
      id,
      vorname: "Synth",
      nachname: `MA${i + 1}`,
      funktion: art === q.PFK ? "Pflegefachkraft" : art === q.PA ? "Pflegeassistenz" : "Betreuungskraft",
      email: `${id.toLowerCase()}@example.invalid`,
      zugehoerigkeit: [{ ab: beginn, einheitId: eid }],
      eintritt: beginn,
      austritt: null,
      wochenstunden: stunden[(i + 1) % stunden.length],
      qualifikationen: [art, q.HYG],
      qualNachweise: [{ qualId: art, ablauf: null, datei: null }, { qualId: q.HYG, ablauf: "2027-09-30", datei: null }],
      einschraenkungen: { keineNacht: i % 23 === 0, keinAlleindienst: false, maxDiensteWoche: null, wiedereingliederung: null },
      teilzeit: null,
      geburtstag: "1986-04-12",
      springer: false,
      rolle: "mitarbeiter",
      bereich: eid,
      verfuegbarkeit: { aktiv: false, raster: Array(21).fill(true) },
      nachweise: [],
      imSchichtdienst: true,
      status: "aktiv",
    };
  });
  m.abweichungen = {};
  m.abwesenheiten = [];
  m.wuensche = [];
  m.freigaben = {};
  return m;
}

/**
 * Wie baueAbschnittBetrieb, dazu im Planmonat `ym`: eine Leitung (nicht im Schichtdienst, für die Sitzung), angeheftete Dienste
 * (auch ein angeheftetes „frei“) und manuell gesetzte, nicht angeheftete Dienste. Gibt Betrieb und die geschützten Schlüssel zurück.
 * @param {number} ma @param {number} standorte @param {string} ym
 */
export function abschnittBetriebMitSperren(ma, standorte, ym) {
  const m = baueAbschnittBetrieb(ma, standorte);
  m.personen.push({ id: "LT01", vorname: "Synth", nachname: "Leitung", funktion: "Leitung", email: "lt01@example.invalid", zugehoerigkeit: [],
    eintritt: m.seit, austritt: null, wochenstunden: 39, qualifikationen: [], qualNachweise: [], einschraenkungen: { keineNacht: false, keinAlleindienst: false, maxDiensteWoche: null, wiedereingliederung: null },
    teilzeit: null, geburtstag: "1980-01-01", springer: false, rolle: "leitung", bereich: "ALLE", verfuegbarkeit: { aktiv: false, raster: Array(21).fill(true) }, nachweise: [],
    imSchichtdienst: false, status: "aktiv" });
  const tag = (n) => `${ym}-${String(n).padStart(2, "0")}`;
  const angeheftet = {};
  const manuell = {};
  const schicht = m.personen.filter((p) => p.imSchichtdienst !== false);
  /* Je Einheit eine angeheftete Frühschicht und ein angeheftetes „frei“, dazu ein manueller Nachtdienst (nicht angeheftet). */
  m.einheiten.forEach((e, i) => {
    const leute = schicht.filter((p) => p.bereich === e.id);
    if (leute.length < 3) return;
    const a = leute[0], b = leute[1], c = leute[2];
    angeheftet[`${a.id}|${tag(5 + (i % 7))}`] = "F";
    angeheftet[`${b.id}|${tag(12 + (i % 7))}`] = "-";
    manuell[`${c.id}|${tag(20 + (i % 5))}`] = c.einschraenkungen && c.einschraenkungen.keineNacht ? "S" : "N";
  });
  m.abweichungen = { ...m.abweichungen, ...angeheftet, ...manuell };
  m.angeheftet = Object.fromEntries(Object.keys(angeheftet).map((k) => [k, { am: "2026-12-01T08:00:00.000Z", vonRolle: "leitung" }]));
  return { m, angeheftet, manuell };
}
