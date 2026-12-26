// Synthetischer Pflegebetrieb in Praxisgröße (Standard 200 Beschäftigte) für die Kundenfähigkeitsmessung
// (werkzeug/messung-pflegebetrieb.mjs). Rein, deterministisch, erfundene Namen und Kennungen, keine Ablage, keine Uhr:
// gleiche Eingabe, gleicher Bestand. Grundlage ist der echte Leerbetrieb des Produkts (server/lib/leerbetrieb.mjs).
//
// Inhalt: acht Wohnbereiche (je ein Bedarf je Dienstart und Wochentagsgruppe) und ein Springerpool; Qualifikationen Pflegefachkraft,
// Pflegeassistenz, Betreuungskraft, Hygiene; Fachkraftquote je Dienstart; Vollzeit und Teilzeit (39, 30, 25, 20 Stunden);
// Früh-, Spät-, Nachtdienst und ein Rufbereitschaftsdienst; Rollen Leitung, Planung (2), Schichtverantwortung (je Wohnbereich),
// Betriebsrat (3) und Beschäftigte; Verlauf mit Ist-Zeiten und Stempeln für die Monate vor `heute`; ein offener Planmonat
// (nur Abwesenheiten und Wunschtage, kein Dienst) für die automatische Planung.
import { baueLeerenBetrieb } from "../server/lib/leerbetrieb.mjs";

const tagPlus = (tag, n) => new Date(Date.parse(`${tag}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10);
const tagNr = (tag) => Math.floor(Date.parse(`${tag}T00:00:00Z`) / 86400000);
const nn = (i, s = 3) => String(i).padStart(s, "0");
export const monatTage = (ym) => {
  const [j, m] = ym.split("-").map(Number);
  return Array.from({ length: new Date(Date.UTC(j, m, 0)).getUTCDate() }, (_, i) => `${ym}-${nn(i + 1, 2)}`);
};
const monatPlus = (ym, n) => { const [j, m] = ym.split("-").map(Number); const z = j * 12 + (m - 1) + n; return `${Math.floor(z / 12)}-${nn((z % 12) + 1, 2)}`; };

function zufallsquelle(a) {
  return function zufall() {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const STATIONEN = Object.freeze(["WB1", "WB2", "WB3", "WB4", "WB5", "WB6", "WB7", "WB8"]);
/** Bedarf je Wohnbereich und Tag (Werktag; Wochenende abgesenkt). */
const BEDARF = { F: { mo_do: 4, fr: 4, sa: 3, so: 3 }, S: { mo_do: 3, fr: 3, sa: 3, so: 3 }, N: { mo_do: 2, fr: 2, sa: 2, so: 2 } };
/** Zyklus der Vergangenheit (11 Tage, Ruhezeit und Nachtfolge eingehalten: S→N und N→frei→F). */
const ZYKLUS = ["F", "F", "F", "-", "S", "S", "S", "-", "N", "N", "-"];
const ZEITEN = { F: ["06:00", "14:00", 30], S: ["14:00", "22:00", 30], N: ["22:00", "06:00", 45], R: ["16:00", "08:00", 0] };

/**
 * @param {{ n?: number, heute?: string, planMonat?: string, verlaufMonate?: number, seed?: number, raum?: string }} [opt]
 *   n: Zahl der Personen einschließlich Funktionskonten (Vorgabe 200); heute: Betriebstag (JJJJ-MM-TT);
 *   planMonat: offener Monat nach dem laufenden; verlaufMonate: Monate vor dem laufenden mit Ist-Zeiten.
 */
export function pflegebetriebBauen(opt = {}) {
  const n = opt.n ?? 200, heute = opt.heute ?? "2026-12-17", planMonat = opt.planMonat ?? monatPlus(heute.slice(0, 7), 1);
  const verlauf = opt.verlaufMonate ?? 2, raum = opt.raum ?? "pflege-200";
  const rnd = zufallsquelle(opt.seed ?? 20261217);
  if (!Number.isInteger(n) || n < 40 || n > 2000) throw new Error("n: ganze Zahl von 40 bis 2000");
  const basis = baueLeerenBetrieb({ name: "Seniorenzentrum Testwiese (synthetisch)", branche: "pflege", email: "test@example.invalid", land: "HE", raum });
  const m = basis.mandanten[0];
  m.id = `${raum}-m`;
  m.status = "aktiv"; m.stichtag = null; m.laeuftAb = null; m.selbstAngelegt = false;
  const q = Object.fromEntries(m.qualifikationen.map((x) => [x.kurz, x.id]));
  m.einheiten = [...STATIONEN.map((id, i) => ({ id, name: `Wohnbereich ${i + 1}`, farbe: "#1D4ED8", versatz: 0, pool: false, standortId: "st1",
    bedarf: structuredClone(BEDARF) })),
  { id: "SP", name: "Springerpool", farbe: "#878C93", versatz: 0, pool: true, standortId: "st1" }];
  const da = (id, name, kurz, farbe, mind, extra = {}) => ({ id, name, kurz, start: ZEITEN[id][0], ende: ZEITEN[id][1], pause: ZEITEN[id][2], farbe, ort: "",
    faktor: 1, posten: false, quelle: null, ruhezeitNeutral: false, rufbereitschaft: false, mindest: mind, mindestQual: {}, ...extra });
  const alle = (b) => ({ mo_do: b.mo_do * STATIONEN.length, fr: b.fr * STATIONEN.length, sa: b.sa * STATIONEN.length, so: b.so * STATIONEN.length });
  m.dienstarten = [
    da("F", "Frühdienst", "F", "#3C7C8C", alle(BEDARF.F), { fachkraftQuote: 0.5, mindestQual: { [q.PFK]: STATIONEN.length } }),
    da("S", "Spätdienst", "S", "#A8621B", alle(BEDARF.S), { fachkraftQuote: 0.5, mindestQual: { [q.PFK]: STATIONEN.length } }),
    da("N", "Nachtdienst", "N", "#43507E", alle(BEDARF.N), { fachkraftQuote: 0.5, mindestQual: { [q.PFK]: STATIONEN.length } }),
    da("R", "Rufbereitschaft Pflegedienstleitung", "R", "#878C93", { mo_do: 1, fr: 1, sa: 1, so: 1 }, { rufbereitschaft: true, ruhezeitNeutral: true, faktor: 0.25 }),
  ];
  Object.assign(m.einstellungen, { ruhezeit: 11, maxFolge: 5, maxNachtFolge: 3, quote: { tag: 0.5, nacht: 0.5 }, maxUrlaubJeEinheit: 3, planFreigabePflicht: true });
  /* Freigabe der Planung im Betrieb (Betriebsdaten, kein Schalter des Produkts): wie werkzeug/messung-last-planer.mjs. */
  const T0 = "2026-11-28T10:00:00.000Z";
  m.einstellungen.kiSteuerung = { betrieb: { an: true, am: T0, vonRolle: "leitung" }, betriebsratFrage: { antwort: "nein", am: T0, vonRolle: "leitung" },
    planerSchalter: { an: true, am: T0, vonRolle: "leitung" }, funktionen: { F3: { an: true, am: T0 } } };
  /* Das Pflegepaket ist gebucht (Fachkraftquote, Übergabe, Bereichsplan, Pflegequalifikationen): Buchung durch den Betreiber. */
  m.pakete = ["pflege"];
  m.zyklus = { wochen: 3, tage: new Array(21).fill("-"), vorlage: null };
  m.anker = "2026-11-30";

  /* ---- Personen ---- */
  const personen = [];
  const bauen = (id, vor, nach, o) => ({
    id, vorname: vor, nachname: nach, funktion: o.funktion, email: `${id.toLowerCase()}@example.invalid`, personalnummer: `SYN-${id}`,
    zugehoerigkeit: [{ ab: "2024-01-01", einheitId: o.einheit }], eintritt: "2024-01-01", austritt: null,
    wochenstunden: o.stunden, urlaubsanspruch: 30, urlaubsuebertrag: 0, stundenuebertrag: 0,
    qualifikationen: o.quals, qualNachweise: o.quals.map((qid) => ({ qualId: qid, ablauf: qid === q.HYG ? "2027-09-30" : null, datei: null })),
    einschraenkungen: { keineNacht: !!o.keineNacht, keinAlleindienst: false, maxDiensteWoche: null, wiedereingliederung: null },
    teilzeit: null, geburtstag: "1985-01-01", springer: !!o.springer, rolle: o.rolle, bereich: o.rolle === "mitarbeiter" || o.rolle === "subplaner" ? o.einheit : "ALLE",
    verfuegbarkeit: { aktiv: false, raster: Array(21).fill(true) }, nachweise: [], kontrastmodus: false, einfuehrung: { erledigt: true, schritt: 0 }, notiz: "",
    einarbeitung: null, benachrichtigung: { push: false, briefing: true, briefingZeit: "06:30" }, rolleSeit: "2024-01-01", status: "aktiv",
    imSchichtdienst: o.schicht !== false,
  });
  personen.push(bauen("LEI001", "Testleitung", "Heim", { funktion: "Einrichtungsleitung", einheit: "WB1", stunden: 39, quals: [q.PFK, q.HYG], rolle: "leitung", schicht: false }));
  personen.push(bauen("PLA001", "Testplanung", "Pflegedienstleitung", { funktion: "Pflegedienstleitung", einheit: "WB1", stunden: 39, quals: [q.PFK, q.HYG], rolle: "planer", schicht: false }));
  personen.push(bauen("PLA002", "Testplanung", "Stellvertretung", { funktion: "Stellvertretende Pflegedienstleitung", einheit: "WB1", stunden: 39, quals: [q.PFK, q.HYG], rolle: "planer", schicht: false }));
  for (let i = 1; i <= 3; i++) personen.push(bauen(`BRA${nn(i)}`, "Testbetriebsrat", `Mitglied${i}`, { funktion: "Betriebsrat", einheit: STATIONEN[i], stunden: 30, quals: [q.PA, q.HYG], rolle: "betriebsrat" }));
  STATIONEN.forEach((e, i) => personen.push(bauen(`SVA${nn(i + 1)}`, "Testschicht", `Verantwortung${i + 1}`, { funktion: "Schichtverantwortung", einheit: e, stunden: 39, quals: [q.PFK, q.HYG], rolle: "subplaner" })));
  /* Auffüllen: Vollzeit 35 %, Teilzeit 30 / 25 / 20 Stunden; Fachkraft 46 %, Assistenz 34 %, Betreuung 20 %; 12 Springer. */
  const STUNDEN = [39, 39, 39, 30, 30, 25, 20];
  for (let i = 1; personen.length < n; i++) {
    const springer = i % 16 === 0;
    const einheit = springer ? "SP" : STATIONEN[i % STATIONEN.length];
    const art = i % 50 < 23 ? q.PFK : i % 50 < 40 ? q.PA : q.BK;
    personen.push(bauen(`MIT${nn(i)}`, "Testperson", `Beschäftigte${i}`, { funktion: art === q.PFK ? "Pflegefachkraft" : art === q.PA ? "Pflegeassistenz" : "Betreuungskraft",
      einheit, stunden: STUNDEN[i % STUNDEN.length], quals: [art, q.HYG], rolle: "mitarbeiter", springer, keineNacht: i % 23 === 0 }));
  }
  /* Einführung: Der Betrieb beginnt mit dem ersten Verlaufsmonat (Eintritt aller Personen, Kontobeginn), keine Altlast davor. */
  const beginn = `${monatPlus(heute.slice(0, 7), -verlauf)}-01`;
  for (const p of personen) { p.eintritt = beginn; p.zugehoerigkeit = [{ ab: beginn, einheitId: p.zugehoerigkeit[0].einheitId }]; p.rolleSeit = beginn; }
  m.seit = beginn; m.einstellungen.kontobeginn = beginn;
  m.personen = personen;
  const schicht = personen.filter((p) => p.imSchichtdienst !== false);

  /* ---- Verlauf: Dienste, Ist-Zeiten und Stempel vor heute ---- */
  const laufend = heute.slice(0, 7);
  const monate = [...Array.from({ length: verlauf }, (_, i) => monatPlus(laufend, i - verlauf)), laufend];
  const tageVerlauf = monate.flatMap(monatTage).filter((t) => t < heute);
  const tagesRand = (tag, zeit, plus) => new Date(Date.parse(`${tag}T00:00:00Z`) + (Number(zeit.slice(0, 2)) * 60 + Number(zeit.slice(3)) + plus) * 60000).toISOString();
  m.abweichungen = {}; m.erfassung = {}; m.einstempeln = {}; m.abwesenheiten = [];
  const setzeTag = (p, i, tag, ausDatum) => {
    const dienst = ZYKLUS[((tagNr(tag) + i * 3) % ZYKLUS.length + ZYKLUS.length) % ZYKLUS.length];
    if (dienst === "-" || (p.einschraenkungen.keineNacht && dienst === "N")) return;
    if (p.wochenstunden < 39 && (tagNr(tag) + i) % 7 < (p.wochenstunden >= 30 ? 1 : p.wochenstunden >= 25 ? 2 : 3)) return;   // Teilzeit: weniger Dienste
    const k = `${p.id}|${tag}`;
    m.abweichungen[k] = dienst;
    if (!ausDatum) return;
    const z = ZEITEN[dienst], nacht = z[1] <= z[0];
    m.erfassung[k] = { start: z[0], ende: z[1], bestaetigt: true, grund: "", pause: z[2] };
    m.einstempeln[k] = { start: z[0], startAm: tagesRand(tag, z[0], 0), ende: z[1], endeAm: tagesRand(tag, z[1], nacht ? 1440 : 0), ...(nacht ? { endeDatum: tagPlus(tag, 1) } : {}), pause: z[2] };
  };
  schicht.forEach((p, i) => { for (const tag of tageVerlauf) setzeTag(p, i, tag, true); });
  /* Abwesenheiten: Urlaub (sieben Tage, jede 6. Person je Monat), Krank (zwei bis vier Tage, jede 25. Person), in Verlauf, laufendem und Planmonat. */
  let aid = 0;
  for (const ym of [...monate, planMonat]) {
    const tage = monatTage(ym);
    schicht.forEach((p, i) => {
      if ((i + Number(ym.slice(5))) % 6 === 0) { const v = 1 + Math.floor(rnd() * (tage.length - 8)); m.abwesenheiten.push({ id: `u-${++aid}`, personId: p.id, art: "urlaub", von: tage[v], bis: tage[v + 6], notiz: "" }); }
      if ((i * 7 + Number(ym.slice(5))) % 25 === 0) { const v = Math.floor(rnd() * (tage.length - 5)); const l = 2 + Math.floor(rnd() * 3); if (tage[v] < heute || ym >= planMonat) m.abwesenheiten.push({ id: `k-${++aid}`, personId: p.id, art: "krank", von: tage[v], bis: tage[v + l], notiz: "" }); }
    });
  }
  /* Abwesende Tage tragen keinen Dienst (Plan und Ist). */
  for (const a of m.abwesenheiten) for (let t = a.von; t <= a.bis; t = tagPlus(t, 1)) { const k = `${a.personId}|${t}`; delete m.abweichungen[k]; delete m.erfassung[k]; delete m.einstempeln[k]; }
  /* Der laufende Monat ab heute: Plan nach demselben Zyklus (veröffentlicht). */
  const tageRest = monatTage(laufend).filter((t) => t >= heute);
  const abwTag = new Set(m.abwesenheiten.flatMap((a) => { const l = []; for (let t = a.von; t <= a.bis; t = tagPlus(t, 1)) l.push(`${a.personId}|${t}`); return l; }));
  schicht.forEach((p, i) => { for (const tag of tageRest) if (!abwTag.has(`${p.id}|${tag}`)) setzeTag(p, i, tag, false); });
  /* Rufbereitschaft: eine Fachkraft der Planung oder Schichtverantwortung je Tag im laufenden Monat und Verlauf. */
  const ruf = personen.filter((p) => p.rolle === "subplaner");
  [...tageVerlauf, ...tageRest].forEach((tag, i) => { const p = ruf[i % ruf.length]; const k = `${p.id}|${tag}`; if (!m.abweichungen[k] && !abwTag.has(k)) m.abweichungen[k] = "R"; });
  /* Wunschdienste ("moechte" / "lieber_nicht") im Planmonat: jede 4. Person ein bis zwei Wunschtage. */
  m.wuensche = [];
  schicht.forEach((p, i) => { if (i % 4 === 0) for (let w = 0; w < 1 + (Math.floor(i / 4) % 2); w++) m.wuensche.push({ id: `w-${p.id}-${w}`, personId: p.id, datum: monatTage(planMonat)[(i * 5 + w * 9) % 28], art: w ? "lieber_nicht" : "moechte" }); });
  /* Verlaufsmonate abgeschlossen, der laufende Monat und der Planmonat offen. */
  m.freigaben = Object.fromEntries([...monate].map((ym) => [ym, { stand: 1, zeit: `${ym}-01T08:00:00.000Z`, durch: "Testplanung" }]));
  m.anfragen = []; m.nachrichten = []; m.protokoll = []; m.dienstbuch = [];
  m.seedMarke = { satz: "pflegebetrieb-200", synthetisch: true, n, heute, planMonat };
  return { bestand: basis, mandant: m, monate, planMonat, heute, schicht: schicht.map((p) => p.id), stationen: [...STATIONEN, "SP"] };
}
