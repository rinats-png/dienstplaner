/* ==========================================================================
   TESTBETRIEBE: vollständig synthetische Bestandsdaten für fünf Testunternehmen

   Betreiberfreigabe für synthetische Testunternehmen vom 17.12.2026 (Aktivierungsfreigabe). Reine Funktionen: kein Netz,
   keine Ablage, keine Uhr, keine Geheimnisse, keine Zahlungs- und keine Mailwirkung. Dieselbe Eingabe ergibt byte-gleiche
   Ausgabe (kein Date, kein Zufall außer einem festen Startwert).

   Betriebe (Kennung, Funktion):
     sicherheit  m-testwache-nord   Testwache Nord     testwacheNord()
     pflege      m-testhaus-linde   Testhaus Linde     testhausLinde()
     klinik      m-testklinik-mitte Testklinik Mitte   testklinikMitte()
     laden       m-testladen-eck    Testladen Eck      testladenEck()
     industrie   m-testwerk-ost     Testwerk Ost       testwerkOst()

   Jede Funktion liefert ein Mandant-Objekt in der Form des Bestands (src/lib/fachlogik.js baueMandant,
   server/lib/leerbetrieb.mjs): Standorte, Einheiten, Dienstarten mit Pausen nach § 4 ArbZG, Qualifikationen mit
   Ablaufdaten, Personen mit Rollen (leitung, planer, subplaner, mitarbeiter, betriebsrat), Abwesenheiten und einen
   vollständig geplanten Plan für Dezember 2026 und Januar 2027 (m.abweichungen, je Person und Tag der Dienst).
   testbetriebBestand() fasst Betriebe zu einem Bestandsobjekt zusammen (für POST /api/bestand-anlegen mit eigenem Inhalt).

   Der Plan entsteht aus einem kleinen, deterministischen Planungslauf (Ruhezeit, Dienstfolge, Wochenstunden, Mindest-
   besetzung, Qualifikations- und Fachkraftbedarf). Danach setzt je Betrieb eine kurze Liste bewusster Eingriffe
   einzelne, verständliche Beispielbefunde (BEWUSSTE_BEFUNDE); sonst meldet die Prüfengine nichts. Die Befunde gelten
   am Stichtag STICHTAG (Ablaufdaten der Nachweise werden gegen den Tag der Prüfung gerechnet).

   Branchenmodule: Pakete und Pilot stehen im Betrieb; die Schalter (einstellungen.branchenmodule) entfernt
   POST /api/bestand-anlegen aus übermitteltem Inhalt — sie setzt die Leitung nach der Anlage (siehe modulSchalter()).
   ========================================================================== */
import { MATRIX } from "../server/lib/rechte.mjs";
import { AKTUELLE_PREISVERSION } from "../server/lib/preise.mjs";
import { qualifikationenFuer, quoteFuer } from "../server/lib/branchen.mjs";
import { pauseGenuegt } from "../server/lib/regelwerk.mjs";
import { feiertag } from "../server/lib/feiertage.mjs";
import { addDays, dow, toMin, nachtAnteil, nachtschwelle } from "../server/lib/schutzpruefung.mjs";

/* -------------------------------------------------------------------------- Konstanten */

/** Tag, gegen den die Befunde gelten (Nachweisablauf und Fristen rechnen mit „heute“). */
export const STICHTAG = "2026-12-17";
export const PLAN_VON = "2026-12-01";
export const PLAN_BIS = "2027-01-31";
export const BESTAND_VERSION = 9;   // wie VERSION in server/lib/leerbetrieb.mjs und src/migration.js
/** Anfang der Anwesenheit (Montag vor dem Planbeginn) als Schichtanker. */
const ANKER = "2026-11-30";

const TAGE = (() => { const l = []; for (let d = PLAN_VON; d <= PLAN_BIS; d = addDays(d, 1)) l.push(d); return l; })();
const FARBEN = ["#2C5A8A", "#5B4A87", "#2C6B63", "#9A4A22", "#96335C", "#4A6B2E", "#2A5C77", "#8A5518", "#7A3B8A", "#1E6B8C"];
const FARBE_DA = { F: "#1D4ED8", S: "#B03A0A", N: "#7C3AED", T: "#1D4ED8", NA: "#7C3AED", AD: "#2C6B63", OP: "#0F766E", RB: "#8A5309" };

/* Erfundene Namen. Kombination Vorname/Nachname nach festem Schlüssel; E-Mail nur auf der reservierten Endung .invalid. */
const VORNAMEN = ["Anja", "Bernd", "Carsten", "Dilara", "Emre", "Frieda", "Gero", "Hannelore", "Ilkay", "Jörg", "Katja", "Lennart", "Mareike", "Nuri",
  "Oskar", "Petra", "Quirin", "Rahel", "Stefan", "Tessa", "Udo", "Vanessa", "Wilhelm", "Xenia", "Yusuf", "Zoe", "Arne", "Birte", "Cem", "Dörte",
  "Elmar", "Fenja", "Gunnar", "Hedda", "Ingo", "Jule", "Kerem", "Lotte"];
const NACHNAMEN = ["Auenhagen", "Bärwinkel", "Callenfels", "Dornbusch", "Eckhoff", "Feldtmann", "Gerlinger", "Hasselbring", "Imhoff", "Jürgensee",
  "Kampsmeier", "Lindenbrink", "Möllerhaus", "Nordmeyer", "Oldenfeld", "Plettenau", "Quellbrock", "Reinkemeier", "Sandkuhl", "Tiedemeyer",
  "Uhlenbrock", "Vogelsang", "Wedderkopp", "Ziegenhain", "Abendroth", "Brinkhaus", "Claasen", "Detmering", "Elsholz", "Finkenwerder",
  "Grotewohl", "Heidkamp", "Ihnen", "Jastram", "Kirschning", "Lüthjohann", "Muhlenstedt", "Nienaber", "Ostendorp", "Pagenkopf",
  "Rodewald", "Steenbock", "Thalmann", "Uckermann", "Voßkuhle", "Warnstedt", "Ahlers", "Bockelmann", "Cordsen", "Dierksen",
  "Egestorf", "Fahrenholz", "Gesenhues", "Hinrichsen", "Isermann", "Jacobsmeyer", "Knoopmann", "Lampe", "Meinecke", "Nölting"];
const ascii = (s) => s.toLowerCase().replace(/ä/g, "ae").replace(/ö/g, "oe").replace(/ü/g, "ue").replace(/ß/g, "ss").replace(/[^a-z]/g, "");

/* -------------------------------------------------------------------------- Hilfen */

const tagNr = (d) => { const [y, m, t] = d.split("-").map(Number); return Math.floor(Date.UTC(y, m - 1, t) / 86400000); };
const montagVon = (d) => addDays(d, -dow(d));
const kopie = (x) => JSON.parse(JSON.stringify(x));
const pad2 = (n) => String(n).padStart(2, "0");

/** Kleinste übliche Pause (0, 30, 45 min), die § 4 ArbZG genügt — dieselbe Regel wie dienstartPause() in src/lib/fachlogik.js. */
export function pauseNachArbZG(start, ende) {
  for (const pause of [0, 30, 45]) if (pauseGenuegt({ start, ende, pause })) return pause;
  return 45;
}

/** Fenster eines Dienstes eines Tages in Minuten (absolut). */
function fenster(da, tag) {
  const s = toMin(da.start);
  let e = toMin(da.ende);
  if (e <= s) e += 1440;
  const b = tagNr(tag) * 1440;
  return [b + s, b + e];
}
const nettoStd = (da) => { const [s, e] = fenster(da, "2026-01-05"); return (e - s - (da.pause || 0)) / 60; };

/** Bedarf einer Einheit an einem Tag: wie mindestFuer (Wochentagsgruppe, am Feiertag mindestens der Sonntagswert). */
function bedarfAm(satz, tag, land) {
  const w = dow(tag);
  const wt = w === 6 ? satz.so : w === 5 ? satz.sa : w === 4 ? satz.fr : satz.mo_do;
  return Math.max(wt, feiertag(tag, land) ? satz.so : 0);
}
const satz = (mo_do, fr = mo_do, sa = mo_do, so = sa) => ({ mo_do, fr, sa, so });

/* -------------------------------------------------------------------------- Aufbau eines Betriebs */

/**
 * Personenvorlage:  { k, rolle, funktion, einheit, ws, tage, q:{qualId: true|"JJJJ-MM-TT"}, schicht, erlaubt, springer, eintritt,
 *                     uebertrag, notiz, abw:[[art, von, bis]], einschr }
 * Die Reihenfolge der Vorlagen bestimmt Kennung und Namen.
 */
function personenVorlagen(cfg) {
  return cfg.personen.map((v, i) => ({ ...v, nr: i + 1 }));
}

function baueQualifikationen(cfg) {
  const katalog = qualifikationenFuer(cfg.branche).map((q, i) => ({
    farbe: FARBEN[i % FARBEN.length], harteSperre: false, ...q,
  }));
  for (const [i, extra] of (cfg.zusatzQualifikationen || []).entries())
    katalog.push({ id: `q${katalog.length + 1}`, farbe: FARBEN[(katalog.length + i) % FARBEN.length], harteSperre: false, ...extra });
  for (const [id, aender] of Object.entries(cfg.qualifikationAnpassen || {})) Object.assign(katalog.find((q) => q.id === id), aender);
  return katalog;
}

function baueDienstarten(cfg, einheiten) {
  return cfg.dienstarten.map((d) => {
    const pause = d.pause !== undefined ? d.pause : pauseNachArbZG(d.start, d.ende);
    const summe = { mo_do: 0, fr: 0, sa: 0, so: 0 };
    for (const e of einheiten) {
      const b = e.bedarf && e.bedarf[d.id];
      if (b) for (const f of Object.keys(summe)) summe[f] += b[f];
    }
    const ruf = d.form === "ruf";
    return {
      id: d.id, name: d.name, kurz: d.kurz || d.id, start: d.start, ende: d.ende, pause,
      farbe: d.farbe || FARBE_DA[d.id] || "#3C7C8C", ort: d.ort || "", faktor: ruf ? 0.125 : 1, posten: false, quelle: null,
      ruhezeitNeutral: ruf, rufbereitschaft: ruf, form: ruf ? "ruf" : "regel",
      fachkraftQuote: d.fachkraftQuote === undefined ? null : d.fachkraftQuote, zweiterAbschnitt: null,
      mindest: summe, mindestQual: d.mindestQual ? { ...d.mindestQual } : {},
      ...(d.s34a ? { s34a: d.s34a } : {}),
    };
  });
}

function qualNachweise(quals, spec) {
  return Object.entries(spec || {}).map(([qid, wert]) => {
    const q = quals.find((x) => x.id === qid);
    if (!q) throw new Error(`Unbekannte Qualifikation ${qid}`);
    if (q.nurStatus) return { qualId: qid, ablauf: null, datei: null, vorhanden: true };
    if (q.gueltigMonate) return { qualId: qid, ablauf: typeof wert === "string" ? wert : "2027-10-31", datei: null };
    return { qualId: qid, ablauf: null, datei: null };
  });
}

function basisPerson(cfg, v, quals, einheitIds) {
  const nr = v.nr;
  const name = { vorname: VORNAMEN[(cfg.namenStart + nr - 1) % VORNAMEN.length], nachname: NACHNAMEN[(cfg.namenStart + nr - 1) % NACHNAMEN.length] };
  const id = `${cfg.praefix}-p${pad2(nr)}`;
  const einheit = v.einheit;
  if (!einheitIds.includes(einheit)) throw new Error(`${id}: unbekannte Einheit ${einheit}`);
  const alleBereich = v.rolle === "leitung" || v.rolle === "planer" || v.rolle === "betriebsrat";
  const tage = v.tage || 5;
  const wochentage = [0, 1, 2, 3, 4, 5, 6].slice(0, tage);
  const schicht = v.schicht !== false;
  return {
    id, vorname: name.vorname, nachname: name.nachname, funktion: v.funktion,
    email: `${ascii(name.vorname)}.${ascii(name.nachname)}@beispiel.invalid`,
    /* Erfundenes Geburtsdatum (alle volljährig); ohne Angabe meldet die Schutzprüfung je Dienst „nicht prüfbar“. */
    geburtstag: `${1966 + ((cfg.namenStart + nr) * 7) % 32}-${pad2(1 + ((cfg.namenStart + nr) * 5) % 12)}-${pad2(1 + ((cfg.namenStart + nr) * 11) % 27)}`,
    zugehoerigkeit: v.zugehoerigkeit || [{ ab: "2024-01-01", einheitId: einheit }],
    eintritt: v.eintritt || "2024-01-01", austritt: null,
    wochenstunden: v.ws, urlaubsanspruch: v.urlaub !== undefined ? v.urlaub : tage * 6, urlaubsuebertrag: v.uebertrag || 0,
    stundenuebertrag: v.stunden !== undefined ? v.stunden : ((nr * 7) % 25) - 12,
    qualifikationen: Object.keys(v.q || {}), qualNachweise: qualNachweise(quals, v.q),
    einschraenkungen: { keineNacht: false, keinAlleindienst: false, maxDiensteWoche: null, wiedereingliederung: null, ...(v.einschr || {}) },
    teilzeit: null, springer: !!v.springer,
    rolle: v.rolle, bereich: alleBereich ? "ALLE" : einheit,
    verfuegbarkeit: { aktiv: false, raster: Array(21).fill(true) },
    nachweise: [], kontrastmodus: false, einfuehrung: { erledigt: true, schritt: 0 },
    notiz: v.notiz || "", einarbeitung: null,
    benachrichtigung: { push: false, briefing: true, briefingZeit: "06:30" },
    rolleSeit: v.eintritt || "2024-01-01", status: "aktiv", imSchichtdienst: schicht,
    /* Ohne Schichtfolge im Betrieb gilt die Arbeitszeitverteilung für die Gutschrift bezahlter Abwesenheit (Entscheidung 12.12.2026). */
    arbeitszeitverteilung: [{ ab: "2024-01-01", tage: wochentage }],
  };
}

/* -------------------------------------------------------------------------- Planungslauf */

/** Einmal je Betrieb: die Zuteilung aller Personen und Tage nach den Regeln des Betriebs. */
function planen(cfg, m, vorlagen) {
  const land = m.bundesland;
  const einst = m.einstellungen;
  const personen = m.personen;
  const dienstarten = new Map(m.dienstarten.map((d) => [d.id, d]));
  const nacht = new Map(m.dienstarten.map((d) => [d.id, nachtAnteil(d, einst) >= nachtschwelle(einst)]));
  const netto = new Map(m.dienstarten.map((d) => [d.id, d.form === "ruf" ? nettoStd(d) * d.faktor : nettoStd(d)]));
  const abwesend = new Map(personen.map((p) => [p.id, new Set()]));
  for (const a of m.abwesenheiten) for (let d = a.von; d <= a.bis; d = addDays(d, 1)) abwesend.get(a.personId).add(d);
  const vorl = new Map(vorlagen.map((v) => [`${cfg.praefix}-p${pad2(v.nr)}`, v]));
  const zuteilung = new Map(personen.map((p) => [p.id, new Map()]));
  const stand = new Map(personen.map((p) => [p.id, { ziel: 0, ist: 0, woche: new Map() }]));
  const einsatzbereiche = {};
  const luecken = [];
  const einheitAm = (p, d) => { let e = null; for (const z of p.zugehoerigkeit) if (!z.ab || z.ab <= d) e = z.einheitId; return e; };
  const einheitenOhnePool = m.einheiten.filter((e) => !e.pool);
  const qualGueltig = (p, qid) => {
    if (!p.qualifikationen.includes(qid)) return false;
    const q = m.qualifikationen.find((x) => x.id === qid);
    const n = p.qualNachweise.find((x) => x.qualId === qid);
    if (q.nurStatus) return !!(n && n.vorhanden);
    if (!q.gueltigMonate) return true;
    return !!(n && n.ablauf && n.ablauf >= STICHTAG);
  };
  const fachkraft = (p) => m.qualifikationen.some((q) => q.fachkraft && qualGueltig(p, q.id));

  const schrittLimit = cfg.planung || {};
  const maxFolgeGeplant = schrittLimit.maxFolge || 5;
  const maxNachtGeplant = schrittLimit.maxNacht || 3;
  const wochenSpielraum = schrittLimit.spielraum !== undefined ? schrittLimit.spielraum : 2.5;

  const hat = (p, d) => zuteilung.get(p.id).get(d);
  const folgeVor = (p, d) => { let n = 0; for (let t = addDays(d, -1); hat(p, t); t = addDays(t, -1)) n++; return n; };
  const nachtVor = (p, d) => { let n = 0; for (let t = addDays(d, -1); hat(p, t) && nacht.get(hat(p, t)); t = addDays(t, -1)) n++; return n; };

  const darf = (p, d, da, einheitId, spring, locker = false) => {
    const v = vorl.get(p.id);
    if (v.schicht === false) return false;
    if (p.eintritt > d || abwesend.get(p.id).has(d) || hat(p, d)) return false;
    const erlaubt = v.erlaubt || cfg.erlaubtJeEinheit[v.einheit] || [];
    if (!erlaubt.includes(da.id)) return false;
    if (!spring && einheitAm(p, d) !== einheitId) return false;
    if (spring && !p.springer) return false;
    const vorher = hat(p, addDays(d, -1));
    /* Rufbereitschaft ist von der Ruhezeitprüfung ausgenommen (ruhezeitAusgenommen). */
    if (vorher && da.form !== "ruf" && dienstarten.get(vorher).form !== "ruf") {
      const [, ende] = fenster(dienstarten.get(vorher), addDays(d, -1));
      const [start] = fenster(da, d);
      if ((start - ende) / 60 < 11.5) return false;
    }
    if (folgeVor(p, d) >= (locker ? einst.maxFolge : maxFolgeGeplant)) return false;
    if (nacht.get(da.id) && nachtVor(p, d) >= (locker ? einst.maxNachtFolge : maxNachtGeplant)) return false;
    const st = stand.get(p.id);
    const wk = montagVon(d);
    if ((st.woche.get(wk) || 0) + netto.get(da.id) > p.wochenstunden + wochenSpielraum + (locker ? 8 : 0)) return false;
    return true;
  };

  const bewertung = (p, d, da, spring) => {
    const st = stand.get(p.id);
    let s = st.ziel - st.ist;
    const gestern = hat(p, addDays(d, -1));
    if (gestern === da.id) s += 6;
    else if (gestern) s -= 2;
    const folge = folgeVor(p, d);
    if (folge >= 4) s -= 6;
    if (nacht.get(da.id) && nachtVor(p, d) >= 2) s -= 6;
    if (spring) s -= 1;
    return s;
  };

  for (const d of TAGE) {
    for (const p of personen) if (!abwesend.get(p.id).has(d) && p.eintritt <= d && vorl.get(p.id).schicht !== false) stand.get(p.id).ziel += p.wochenstunden / 7;
    for (const daId of cfg.reihenfolge) {
      const da = dienstarten.get(daId);
      const slots = [];
      for (const e of einheitenOhnePool) {
        const b = e.bedarf && e.bedarf[daId];
        if (!b) continue;
        const n = bedarfAm(b, d, land);
        if (n > 0) slots.push({ einheit: e.id, n });
      }
      const gesamt = slots.reduce((s, x) => s + x.n, 0);
      if (!gesamt) continue;
      /* Qualifikationsbedarf des Dienstes (Betrieb) und Fachkraftquote werden auf die Einheiten verteilt, reihum je nach
         Tag, damit nicht immer dieselbe Einheit die Fachkräfte oder Nachweise stellen muss. */
      const brauch = { ...(da.mindestQual || {}) };
      if (da.fachkraftQuote) brauch.__fk = Math.ceil(gesamt * da.fachkraftQuote - 1e-9);
      const reihum = slots.map((_, i) => slots[(i + tagNr(d)) % slots.length]);
      for (const slot of slots) slot.bedarf = {};
      for (const [q, k] of Object.entries(brauch)) {
        let offen = k;
        for (const slot of reihum) { const x = Math.min(slot.n, offen); if (x > 0) slot.bedarf[q] = x; offen -= x; }
      }
      const gewaehlt = [];
      for (const slot of slots) {
        const hat = (c, q) => (q === "__fk" ? fachkraft(c.p) : qualGueltig(c.p, q));
        const eigene = personen.filter((p) => darf(p, d, da, slot.einheit, false)).map((p) => ({ p, spring: false }));
        const fremde = personen.filter((p) => p.springer && darf(p, d, da, slot.einheit, true)).map((p) => ({ p, spring: true }));
        const kandidaten = [...eigene, ...fremde];
        for (let i = 0; i < slot.n; i++) {
          const offen = Object.entries(slot.bedarf).filter(([, k]) => k > 0).map(([q]) => q);
          const frei = (liste) => liste.filter((c) => !gewaehlt.some((g) => g.p === c.p));
          let pool = frei(kandidaten);
          const decke = (liste) => {
            const wert = (c) => offen.filter((q) => hat(c, q)).length;
            const best = Math.max(0, ...liste.map(wert));
            return best > 0 ? liste.filter((c) => wert(c) === best) : liste;
          };
          if (offen.length) pool = decke(pool);
          if (!pool.length) {
            /* Notfall: Überstunden und längere Serien bis an die Grenzen der Prüfung, bevor eine Lücke bleibt. */
            pool = frei([...personen.filter((p) => darf(p, d, da, slot.einheit, false, true)).map((p) => ({ p, spring: false })),
              ...personen.filter((p) => p.springer && darf(p, d, da, slot.einheit, true, true)).map((p) => ({ p, spring: true }))]);
            if (offen.length) pool = decke(pool);
          }
          if (!pool.length) { luecken.push({ tag: d, dienst: daId, einheit: slot.einheit }); continue; }
          const wert = (c) => bewertung(c.p, d, da, c.spring) + offen.filter((q) => hat(c, q)).length * 2;
          pool.sort((x, y) => wert(y) - wert(x) || (x.p.id < y.p.id ? -1 : 1));
          const c = pool[0];
          gewaehlt.push(c);
          zuteilung.get(c.p.id).set(d, daId);
          const st = stand.get(c.p.id);
          const wk = montagVon(d);
          st.woche.set(wk, (st.woche.get(wk) || 0) + netto.get(daId));
          st.ist += netto.get(daId);
          for (const q of offen) if (hat(c, q)) slot.bedarf[q] -= 1;
          if (c.spring || einheitAm(c.p, d) !== slot.einheit) einsatzbereiche[`${c.p.id}|${d}`] = slot.einheit;
        }
      }
    }
  }
  return { zuteilung, einsatzbereiche, luecken, einheitAm, qualGueltig, fachkraft, abwesend, dienstarten, netto, nacht };
}

/* -------------------------------------------------------------------------- Eingriffe (bewusste Beispielbefunde) */

/**
 * Werkzeug für die bewussten Eingriffe: ändert die Zuteilung nach dem Planungslauf. Jeder Eingriff sucht seine Stelle
 * deterministisch (erste passende Person und Tag) und trägt an der Person einen Hinweis in der Notiz ein.
 */
function eingriffsWerkzeug(cfg, m, lauf) {
  const personen = new Map(m.personen.map((p) => [p.id, p]));
  const hat = (pid, d) => lauf.zuteilung.get(pid).get(d);
  const frei = (pid, d) => !hat(pid, d) && !lauf.abwesend.get(pid).has(d) && personen.get(pid).eintritt <= d;
  const folgeLaenge = (pid, d) => { let n = 0; for (let t = addDays(d, -1); hat(pid, t); t = addDays(t, -1)) n++; for (let t = d; hat(pid, t); t = addDays(t, 1)) n++; return n; };
  const notiz = (pid, text) => { const p = personen.get(pid); p.notiz = p.notiz ? `${p.notiz} ${text}` : text; };
  const kurz = (d) => `${d.slice(8, 10)}.${d.slice(5, 7)}.`;
  const setze = (pid, d, daId) => { if (daId) lauf.zuteilung.get(pid).set(d, daId); else lauf.zuteilung.get(pid).delete(d); };
  const pids = (menge) => m.personen.filter((p) => menge(p)).map((p) => p.id);
  return { personen, hat, frei, folgeLaenge, notiz, kurz, setze, pids };
}

/** Spätdienst, am Folgetag Frühdienst (acht Stunden Ruhezeit): Befund „Ruhezeit unterschritten“. */
function eingriffRuhezeit(w, lauf, { aus, ab, spaet, frueh }) {
  for (const d of w.zeitraum(ab)) for (const pid of aus) {
    if (w.hat(pid, d) !== spaet || !w.frei(pid, addDays(d, 1))) continue;
    const dann = addDays(d, 2);
    if (w.hat(pid, dann) && lauf.nacht.get(w.hat(pid, dann))) continue;
    if (w.folgeLaenge(pid, addDays(d, 1)) + w.folgeLaenge(pid, addDays(d, 2)) + 1 > 5) continue;
    w.setze(pid, addDays(d, 1), frueh);
    w.notiz(pid, `Beispielbefund: ${w.kurz(d)} ${spaet}-Dienst, am ${w.kurz(addDays(d, 1))} ${frueh}-Dienst (nur 8 h Ruhezeit).`);
    return { pid, tag: addDays(d, 1) };
  }
  throw new Error("Eingriff Ruhezeit: keine Stelle gefunden");
}

/** Dieselbe Dienstart so oft anhängen, bis sieben Dienste in Folge stehen: Befund „7 Dienste in Folge“. */
function eingriffFolge(w, lauf, { aus, ab }) {
  for (const d of w.zeitraum(ab)) for (const pid of aus) {
    const da = w.hat(pid, d);
    if (!da || w.hat(pid, addDays(d, -1)) || lauf.nacht.get(da)) continue;
    let n = 0;
    while (w.hat(pid, addDays(d, n)) === da) n++;
    if (n < 3 || n > 5 || addDays(d, 6) > PLAN_BIS) continue;
    const ziel = [];
    for (let k = n; k < 7; k++) ziel.push(addDays(d, k));
    if (!ziel.every((t) => w.frei(pid, t)) || w.hat(pid, addDays(d, 7)) || w.hat(pid, addDays(d, -1))) continue;
    for (const t of ziel) w.setze(pid, t, da);
    w.notiz(pid, `Beispielbefund: sieben ${da}-Dienste in Folge ab ${w.kurz(d)}.`);
    return { pid, tag: addDays(d, 6) };
  }
  throw new Error("Eingriff Folge: keine Stelle gefunden");
}

/** Nachtdienste auf fünf in Folge verlängern: Befund „5 Nachtdienste in Folge“. */
function eingriffNachtfolge(w, lauf, { aus, ab }) {
  for (const d of w.zeitraum(ab)) for (const pid of aus) {
    const da = w.hat(pid, d);
    if (!da || !lauf.nacht.get(da) || w.hat(pid, addDays(d, -1))) continue;
    let n = 0;
    while (w.hat(pid, addDays(d, n)) === da) n++;
    if (n < 2 || n > 4 || addDays(d, 4) > PLAN_BIS) continue;
    const ziel = [];
    for (let k = n; k < 5; k++) ziel.push(addDays(d, k));
    if (!ziel.every((t) => w.frei(pid, t)) || w.hat(pid, addDays(d, 5)) || w.hat(pid, addDays(d, -1))) continue;
    for (const t of ziel) w.setze(pid, t, da);
    w.notiz(pid, `Beispielbefund: fünf Nachtdienste in Folge ab ${w.kurz(d)}.`);
    return { pid, tag: addDays(d, 4) };
  }
  throw new Error("Eingriff Nachtfolge: keine Stelle gefunden");
}

/** Kurzfristige Krankmeldung ohne Ersatz: ein Dienst bleibt unterbesetzt (Befund „unterbesetzt“). */
function eingriffUnterbesetzung(w, lauf, m, { aus, ab, dienst, einheit }) {
  for (const d of w.zeitraum(ab)) for (const pid of aus) {
    if (w.hat(pid, d) !== dienst) continue;
    const p = w.personen.get(pid);
    if (einheit && lauf.einheitAm(p, d) !== einheit) continue;
    /* Der Rest des Dienstes soll Qualifikation und Fachkraftquote weiter erfüllen. */
    const da = lauf.dienstarten.get(dienst);
    const andere = w.pids((x) => x.id !== pid && w.hat(x.id, d) === dienst).map((id) => w.personen.get(id));
    const quote = da.fachkraftQuote ? Math.ceil(andere.length * da.fachkraftQuote - 1e-9) : 0;
    if (da.fachkraftQuote && andere.filter((x) => lauf.fachkraft(x)).length < quote) continue;
    if (Object.entries(da.mindestQual || {}).some(([q, k]) => andere.filter((x) => lauf.qualGueltig(x, q)).length < k)) continue;
    m.abwesenheiten.push({ id: `${m.id}-a-ein1`, personId: pid, art: "krank", von: d, bis: d, notiz: "Kurzfristig, kein Ersatz gefunden." });
    w.setze(pid, d, null);
    w.notiz(pid, `Beispielbefund: am ${w.kurz(d)} kurzfristig krank, ${dienst}-Dienst unterbesetzt.`);
    return { pid, tag: d };
  }
  throw new Error("Eingriff Unterbesetzung: keine Stelle gefunden");
}

/** Eine Fachkraft durch eine Person ohne Fachkraftnachweis tauschen: Befund „Fachkraftquote unterschritten“. */
function eingriffFachkraft(w, lauf, m, { ab, dienst }) {
  for (const d of w.zeitraum(ab)) {
    const da = lauf.dienstarten.get(dienst);
    if (!da.fachkraftQuote) continue;
    const dran = w.pids((x) => w.hat(x.id, d) === dienst).map((id) => w.personen.get(id));
    const fk = dran.filter((x) => lauf.fachkraft(x));
    const noetig = Math.ceil(dran.length * da.fachkraftQuote - 1e-9);
    if (fk.length !== noetig || fk.length < 2) continue;
    const mindestQual = Object.entries(da.mindestQual || {});
    for (const raus of fk) {
      const rest = dran.filter((x) => x !== raus);
      if (mindestQual.some(([q, k]) => rest.filter((x) => lauf.qualGueltig(x, q)).length < k)) continue;
      const v = w.pids((x) => !lauf.fachkraft(x) && !x.springer && w.frei(x.id, d)).map((id) => w.personen.get(id))
        .filter((x) => lauf.einheitAm(x, d) === lauf.einheitAm(raus, d)
          && mindestQual.every(([q, k]) => [...rest, x].filter((y) => lauf.qualGueltig(y, q)).length >= k)
          && !w.hat(x.id, addDays(d, -1)) && !w.hat(x.id, addDays(d, 1)) && !w.hat(x.id, addDays(d, 2)));
      if (!v.length) continue;
      const rein = v[0];
      w.setze(raus.id, d, null);
      w.setze(rein.id, d, dienst);
      w.notiz(rein.id, `Beispielbefund: ${w.kurz(d)} ${dienst}-Dienst statt einer Fachkraft; die Fachkraftquote ist unterschritten.`);
      return { pid: rein.id, tag: d };
    }
  }
  throw new Error("Eingriff Fachkraft: keine Stelle gefunden");
}

/* -------------------------------------------------------------------------- Betrieb zusammensetzen */

function baueBetrieb(cfg) {
  const vorlagen = personenVorlagen(cfg);
  const quals = baueQualifikationen(cfg);
  const standorte = cfg.standorte.map((s) => ({ id: s.id, name: s.name, bundesland: s.bundesland, land: s.bundesland, lat: s.lat, lon: s.lon, radius: s.radius || 200 }));
  const einheiten = cfg.einheiten.map((e, i) => ({
    id: e.id, name: e.name, versatz: 0, versatzTage: 0, pool: !!e.pool, standortId: e.standortId || standorte[0].id,
    farbe: e.farbe || FARBEN[i % FARBEN.length], ...(e.bedarf ? { bedarf: kopie(e.bedarf) } : {}),
  }));
  const dienstarten = baueDienstarten(cfg, einheiten);
  const einheitIds = einheiten.map((e) => e.id);
  const personen = vorlagen.map((v) => basisPerson(cfg, v, quals, einheitIds));
  const abwesenheiten = [];
  for (const [i, v] of vorlagen.entries())
    for (const [art, von, bis] of v.abw || [])
      abwesenheiten.push({ id: `${cfg.praefix}-a${pad2(abwesenheiten.length + 1)}`, personId: personen[i].id, art, von, bis, notiz: "" });

  const m = {
    id: cfg.id, name: cfg.name, branche: cfg.branche, einheitLabel: cfg.einheitLabel, bundesland: cfg.land,
    tarif: "pro", preisversion: AKTUELLE_PREISVERSION, preisversionZustimmungen: [], status: "test", seit: PLAN_VON, stichtag: null,
    kontakt: cfg.kontakt, anschrift: cfg.anschrift, anker: ANKER,
    zyklus: { wochen: 3, tage: new Array(21).fill("-"), vorlage: null },
    personen, abwesenheiten, abweichungen: {}, anfragen: [], nachrichten: [], aenderungen: [], protokoll: [], freigaben: {},
    einspruenge: [], kompetenzen: [], belegung: {}, aufgaben: [], fahrzeiten: {}, unterschreitungen: [], bestaetigungen: [],
    dienstbuch: [], erfassung: {}, einstempeln: {}, urlaubsrunde: null,
    zuschlaege: [
      { id: "z1", name: "Nachtarbeit", art: "nacht", prozent: 25, aktiv: true },
      { id: "z2", name: "Sonntagsarbeit", art: "sonntag", prozent: 50, aktiv: true },
      { id: "z3", name: "Feiertagsarbeit", art: "feiertag", prozent: 125, aktiv: true },
    ],
    standorte, einheiten, matrix: kopie(MATRIX), dienstarten, qualifikationen: quals,
    einstellungen: {
      geoPruefung: false, planFreigabePflicht: true, wochenstunden: cfg.sollWochenstunden, sollWochenstunden: cfg.sollWochenstunden,
      maxUrlaubJeEinheit: cfg.maxUrlaub, ausgleichGrenze: 40, ausgleichFristMonate: 6, aufbewahrungMonate: 24, ruhezeit: 11,
      maxFolge: 6, maxNachtFolge: 4, urlaubsanspruch: 30, ausgleichWochen: 24, maxTagesstunden: 10, pausen: { ab6h: 30, ab9h: 45 },
      quote: quoteFuer(cfg.branche),
    },
    aufbewahrung: { plandatenMonate: 24, stammdatenMonate: 6, gruendeMonate: 3, zuletztGeraeumt: null },
    selbstAngelegt: false, laeuftAb: null,
    pakete: [...(cfg.pakete || [])],
    ...(cfg.pakete && cfg.pakete.length ? { preisgestaltung: { pilot: { seit: PLAN_VON, von: "Betreiber", grund: "Synthetischer Testbetrieb, keine Berechnung" } } } : {}),
    wuensche: [], tagesnotizen: {}, planstaende: {},
    stand: 0, betriebsmittel: [], aushang: [], notizen: {}, uebergaben: [], lohnarten: null, genehmigungsstufen: null, ansichten: [], einarbeitung: [],
    briefing: { aktiv: true, uhrzeit: "06:00" },
  };
  for (const e of cfg.einstellungenZusatz ? [cfg.einstellungenZusatz] : []) Object.assign(m.einstellungen, e);
  if (cfg.s34a) m.einstellungen.s34a = { aktiv: true, seit: PLAN_VON, von: "anlage" };

  const lauf = planen(cfg, m, vorlagen);
  const w = eingriffsWerkzeug(cfg, m, lauf);
  w.zeitraum = function* zeitraum(ab) { for (const d of TAGE) if (d >= ab) yield d; };
  const eingriffe = cfg.eingriffe ? cfg.eingriffe({ w, lauf, m, eingriffRuhezeit, eingriffFolge, eingriffNachtfolge, eingriffUnterbesetzung, eingriffFachkraft }) : [];

  for (const [pid, tage] of lauf.zuteilung) for (const [d, da] of tage) m.abweichungen[`${pid}|${d}`] = da;
  m.abweichungen = Object.fromEntries(Object.entries(m.abweichungen).sort(([a], [b]) => (a < b ? -1 : 1)));
  m.einsatzbereiche = lauf.einsatzbereiche;
  /* Dezember ist freigegeben, Januar ein Entwurf — so sieht ein Betrieb in Benutzung aus. */
  const planer = m.personen.find((p) => p.rolle === "planer");
  m.freigaben = { "2026-12": { stand: 1, zeit: "10.12.2026, 09:00:00", durch: `${planer.vorname} ${planer.nachname}` } };
  m.planstaende = { "2026-12": Object.fromEntries(Object.entries(m.abweichungen).filter(([k]) => k.split("|")[1].startsWith("2026-12"))) };
  if (cfg.nachher) cfg.nachher(m, lauf, w);
  return { m, lauf, eingriffe };
}

/* ==========================================================================
   TESTWACHE NORD — Sicherheitsdienst, drei Objekte, zwei Schichtmodelle
   ========================================================================== */
const WACHE = {
  schluessel: "sicherheit", praefix: "wn", namenStart: 0,
  id: "m-testwache-nord", name: "Testwache Nord", branche: "sicherheit", einheitLabel: "Objekt", land: "NI",
  kontakt: "leitung@beispiel.invalid", anschrift: "Beispielweg 1\n00000 Teststadt Nord\n(synthetischer Testbetrieb)",
  sollWochenstunden: 40, maxUrlaub: 3, s34a: true, pakete: ["sicherheit"],
  standorte: [
    { id: "st1", name: "Leitstelle Teststadt Nord", bundesland: "NI", lat: 52.37, lon: 9.73 },
    { id: "st2", name: "Niederlassung Teststadt Küste", bundesland: "HH", lat: 53.55, lon: 9.99 },
  ],
  einheiten: [
    { id: "e1", name: "Objekt Hafenpark (12-h-Schichten)", standortId: "st1",
      bedarf: { T: satz(2), NA: satz(2) } },
    { id: "e2", name: "Objekt Logistikzentrum (8-h-Wechsel)", standortId: "st1",
      bedarf: { F: satz(2, 2, 1, 1), S: satz(2, 2, 1, 1), N: satz(1) } },
    { id: "e3", name: "Objekt Einkaufszentrum Süd (8-h-Wechsel)", standortId: "st2",
      bedarf: { F: satz(1), S: satz(2, 2, 2, 1), N: satz(1) } },
    { id: "e4", name: "Springerpool", standortId: "st1", pool: true },
  ],
  dienstarten: [
    { id: "T", name: "Tagdienst 12 h", kurz: "T", start: "06:00", ende: "18:00", pause: 120, s34a: "bewachung", mindestQual: { q5: 1 } },
    { id: "NA", name: "Nachtdienst 12 h", kurz: "NA", start: "18:00", ende: "06:00", pause: 120, s34a: "bewachung", mindestQual: { q5: 1 } },
    { id: "F", name: "Frühdienst", kurz: "F", start: "06:00", ende: "14:00", s34a: "bewachung", mindestQual: { q5: 1 } },
    { id: "S", name: "Spätdienst", kurz: "S", start: "14:00", ende: "22:00", s34a: "bewachung", mindestQual: { q5: 1 } },
    { id: "N", name: "Nachtdienst", kurz: "N", start: "22:00", ende: "06:00", s34a: "bewachung", mindestQual: { q5: 1 } },
  ],
  reihenfolge: ["NA", "N", "T", "F", "S"],
  erlaubtJeEinheit: { e1: ["T", "NA"], e2: ["F", "S", "N"], e3: ["F", "S", "N"], e4: ["T", "NA", "F", "S", "N"] },
  /* Qualifikationen (Katalog sicherheit): q1 Unterrichtung, q2 Sachkunde, q3 Zuverlässigkeit, q4 Waffenerlaubnis, q5 Erste Hilfe, … */
  qualifikationAnpassen: { q5: { nachweisPflicht: true } },
  zusatzQualifikationen: [{ name: "Dienstgruppenleitung", kurz: "DGL", ebene: "betrieb", bezug: "person", gueltigMonate: null, nachweisPflicht: false, fachkraft: false,
    grundlage: "Betriebliche Festlegung" }],
  personen: [],
  eingriffe: null,
};
/** Grundausstattung § 34a: Unterrichtung, Zuverlässigkeit (Status), Erste Hilfe mit Ablauf. */
const sk = (ablaufEH, extra = {}) => ({ q1: true, q3: true, q5: ablaufEH, ...extra });
WACHE.personen = [
  { rolle: "leitung", funktion: "Niederlassungsleitung", einheit: "e1", ws: 40, schicht: false, q: sk("2027-08-31", { q2: true, q8: true }), eintritt: "2019-03-01" },
  { rolle: "planer", funktion: "Einsatzplanung", einheit: "e1", ws: 40, schicht: false, q: sk("2027-06-30", { q2: true }), eintritt: "2020-06-01" },
  /* Objekt Hafenpark: 12-h-Tag/Nacht, vier Dienste je Woche */
  { rolle: "subplaner", funktion: "Dienstgruppenleitung", einheit: "e1", ws: 40, q: sk("2027-05-31", { q2: true, q8: true }), eintritt: "2021-02-01" },
  { rolle: "mitarbeiter", funktion: "Objektschutz", einheit: "e1", ws: 40, q: sk("2027-09-30"), abw: [["urlaub", "2026-12-21", "2026-12-31"]] },
  { rolle: "mitarbeiter", funktion: "Objektschutz", einheit: "e1", ws: 40, q: sk("2027-07-31"), abw: [["urlaub", "2027-01-11", "2027-01-17"]] },
  { rolle: "mitarbeiter", funktion: "Objektschutz", einheit: "e1", ws: 40, q: sk("2027-10-31", { q2: true }) },
  { rolle: "mitarbeiter", funktion: "Objektschutz", einheit: "e1", ws: 40, q: sk("2027-11-30"), abw: [["krank", "2026-12-14", "2026-12-18"]] },
  { rolle: "mitarbeiter", funktion: "Objektschutz", einheit: "e1", ws: 40, q: sk("2027-04-30"), abw: [["urlaub", "2026-12-28", "2027-01-08"]] },
  { rolle: "mitarbeiter", funktion: "Objektschutz (Teilzeit)", einheit: "e1", ws: 30, tage: 4, q: sk("2027-05-15"), uebertrag: 2 },
  { rolle: "mitarbeiter", funktion: "Objektschutz", einheit: "e1", ws: 40, q: sk("2027-06-15"), abw: [["urlaub", "2027-01-18", "2027-01-24"]] },
  /* Objekt Logistikzentrum: 8-h-Wechsel */
  { rolle: "subplaner", funktion: "Schichtführung", einheit: "e2", ws: 37.5, q: sk("2027-09-15", { q2: true, q8: true }), eintritt: "2020-09-01" },
  { rolle: "betriebsrat", funktion: "Objektschutz (Betriebsrat)", einheit: "e2", ws: 37.5, q: sk("2027-03-31"), eintritt: "2018-04-01" },
  { rolle: "mitarbeiter", funktion: "Werkschutz", einheit: "e2", ws: 37.5, q: sk("2027-08-15"), abw: [["urlaub", "2026-12-23", "2026-12-31"]] },
  { rolle: "mitarbeiter", funktion: "Werkschutz", einheit: "e2", ws: 37.5, q: sk("2027-10-15") },
  { rolle: "mitarbeiter", funktion: "Werkschutz", einheit: "e2", ws: 37.5, q: sk("2027-05-20"), abw: [["krank", "2027-01-04", "2027-01-07"]] },
  { rolle: "mitarbeiter", funktion: "Werkschutz", einheit: "e2", ws: 37.5, q: sk("2027-07-10"), abw: [["urlaub", "2027-01-11", "2027-01-15"]] },
  { rolle: "mitarbeiter", funktion: "Werkschutz (Teilzeit)", einheit: "e2", ws: 25, tage: 3, q: sk("2027-06-30") },
  /* Objekt Einkaufszentrum Süd: 8-h-Wechsel */
  { rolle: "subplaner", funktion: "Schichtführung", einheit: "e3", ws: 37.5, q: sk("2027-08-20", { q2: true, q8: true }), eintritt: "2021-05-01" },
  { rolle: "mitarbeiter", funktion: "Centerstreife", einheit: "e3", ws: 37.5, q: sk("2027-09-10", { q2: true }), abw: [["urlaub", "2026-12-24", "2026-12-31"]] },
  { rolle: "mitarbeiter", funktion: "Centerstreife", einheit: "e3", ws: 37.5, q: sk("2027-10-25") },
  { rolle: "mitarbeiter", funktion: "Centerstreife", einheit: "e3", ws: 37.5, q: sk("2026-11-30"), abw: [["schulung", "2027-01-12", "2027-01-13"]],
    notiz: "Beispielbefund: Nachweis Erste Hilfe seit 30.11.2026 abgelaufen, wird für die Schichtbesetzung gezählt." },
  { rolle: "mitarbeiter", funktion: "Centerstreife (Teilzeit)", einheit: "e3", ws: 25, tage: 3, q: sk("2027-12-20") },
  { rolle: "mitarbeiter", funktion: "Centerstreife (Neueinsteiger)", einheit: "e3", ws: 37.5, eintritt: "2026-11-16",
    q: { q3: true, q5: "2027-11-20" },
    notiz: "Beispielbefund: Unterrichtung nach § 34a GewO noch nicht abgeschlossen; Einteilung in Bewachungsdienste ohne Nachweis." },
  /* Springer */
  { rolle: "mitarbeiter", funktion: "Springer", einheit: "e4", ws: 30, tage: 4, springer: true, q: sk("2027-09-05", { q2: true }) },
  { rolle: "mitarbeiter", funktion: "Springer", einheit: "e4", ws: 30, tage: 4, springer: true, q: sk("2027-06-05") },
];

WACHE.eingriffe = ({ w, lauf, eingriffRuhezeit }) => [
  { art: "ruhezeit", ...eingriffRuhezeit(w, lauf, { aus: w.pids((p) => p.bereich === "e2" && p.rolle === "mitarbeiter"), ab: "2026-12-09", spaet: "S", frueh: "F" }) },
];

/* ==========================================================================
   TESTHAUS LINDE — Pflegeeinrichtung, drei Wohnbereiche, Früh/Spät/Nacht
   ========================================================================== */
const LINDE = {
  schluessel: "pflege", praefix: "hl", namenStart: 25,
  id: "m-testhaus-linde", name: "Testhaus Linde", branche: "pflege", einheitLabel: "Wohnbereich", land: "NW",
  kontakt: "leitung@beispiel.invalid", anschrift: "Beispielallee 2\n00000 Teststadt West\n(synthetischer Testbetrieb)",
  sollWochenstunden: 38.5, maxUrlaub: 3, pakete: ["pflege"],
  standorte: [{ id: "st1", name: "Haupthaus Teststadt West", bundesland: "NW", lat: 51.51, lon: 7.46 }],
  einheiten: [
    { id: "e1", name: "Wohnbereich Eiche", bedarf: { F: satz(3, 3, 2, 2), S: satz(2), N: satz(1) } },
    { id: "e2", name: "Wohnbereich Buche", bedarf: { F: satz(3, 3, 2, 2), S: satz(2), N: satz(1) } },
    { id: "e3", name: "Wohnbereich Ahorn", bedarf: { F: satz(2), S: satz(2, 2, 1, 1), N: satz(1) } },
    { id: "e4", name: "Springerpool", pool: true },
  ],
  /* Katalog pflege: q1 Pflegefachkraft, q2 Betreuungskraft § 43b, q3 Pflegeassistenz, q4 Erste Hilfe, q5 Hygieneunterweisung, q6 Masernschutz */
  dienstarten: [
    { id: "F", name: "Frühdienst", kurz: "F", start: "06:00", ende: "14:15", fachkraftQuote: 0.4, mindestQual: { q5: 1 } },
    { id: "S", name: "Spätdienst", kurz: "S", start: "13:45", ende: "22:00", fachkraftQuote: 0.4, mindestQual: { q5: 1 } },
    { id: "N", name: "Nachtdienst", kurz: "N", start: "21:45", ende: "06:15", fachkraftQuote: 0.5, mindestQual: { q5: 1 } },
  ],
  reihenfolge: ["N", "F", "S"],
  erlaubtJeEinheit: { e1: ["F", "S", "N"], e2: ["F", "S", "N"], e3: ["F", "S", "N"], e4: ["F", "S", "N"] },
  qualifikationAnpassen: { q3: { laender: ["NW"] } },
  personen: [],
  eingriffe: null,
};
const fkr = (hyg, extra = {}) => ({ q1: true, q4: "2027-09-30", q5: hyg, q6: true, ...extra });
const hilf = (hyg, extra = {}) => ({ q3: true, q5: hyg, q6: true, ...extra });
LINDE.personen = [
  { rolle: "leitung", funktion: "Einrichtungsleitung", einheit: "e1", ws: 40, schicht: false, q: fkr("2027-08-31"), eintritt: "2018-01-01" },
  { rolle: "planer", funktion: "Pflegedienstleitung", einheit: "e1", ws: 40, schicht: false, q: fkr("2027-07-31"), eintritt: "2019-04-01" },
  /* Wohnbereich Eiche */
  { rolle: "subplaner", funktion: "Wohnbereichsleitung", einheit: "e1", ws: 38.5, q: fkr("2027-06-30"), eintritt: "2020-03-01" },
  { rolle: "mitarbeiter", funktion: "Pflegefachkraft", einheit: "e1", ws: 38.5, q: fkr("2027-10-31"), abw: [["urlaub", "2026-12-21", "2026-12-31"]] },
  { rolle: "mitarbeiter", funktion: "Pflegefachkraft", einheit: "e1", ws: 30, tage: 4, q: fkr("2027-11-30"), abw: [["krank", "2026-12-02", "2026-12-04"]] },
  { rolle: "mitarbeiter", funktion: "Pflegefachkraft", einheit: "e1", ws: 38.5, q: fkr("2027-05-31"), abw: [["urlaub", "2027-01-04", "2027-01-15"]] },
  { rolle: "mitarbeiter", funktion: "Pflegefachkraft", einheit: "e1", ws: 38.5, q: fkr("2027-09-15") },
  { rolle: "mitarbeiter", funktion: "Pflegeassistenz", einheit: "e1", ws: 30, tage: 4, q: hilf("2027-04-30"), abw: [["urlaub", "2026-12-28", "2027-01-08"]] },
  { rolle: "mitarbeiter", funktion: "Betreuungskraft", einheit: "e1", ws: 25, tage: 3, q: { q2: true, q5: "2027-08-31", q6: true }, abw: [["urlaub", "2027-01-18", "2027-01-22"]] },
  { rolle: "mitarbeiter", funktion: "Pflegefachkraft", einheit: "e1", ws: 38.5, q: fkr("2027-12-15") },
  { rolle: "mitarbeiter", funktion: "Pflegeassistenz", einheit: "e1", ws: 38.5, q: hilf("2027-07-15"), abw: [["krank", "2027-01-11", "2027-01-14"]] },
  /* Wohnbereich Buche */
  { rolle: "subplaner", funktion: "Wohnbereichsleitung", einheit: "e2", ws: 38.5, q: fkr("2027-06-15"), eintritt: "2019-09-01" },
  { rolle: "betriebsrat", funktion: "Pflegefachkraft (Betriebsrat)", einheit: "e2", ws: 38.5, q: fkr("2027-03-31"), eintritt: "2017-02-01" },
  { rolle: "mitarbeiter", funktion: "Pflegefachkraft", einheit: "e2", ws: 38.5, q: fkr("2027-09-30"), abw: [["urlaub", "2026-12-23", "2027-01-03"]] },
  { rolle: "mitarbeiter", funktion: "Pflegefachkraft", einheit: "e2", ws: 30, tage: 4, q: fkr("2027-08-31") },
  { rolle: "mitarbeiter", funktion: "Pflegefachkraft", einheit: "e2", ws: 38.5, q: fkr("2027-10-15"), abw: [["krank", "2026-12-09", "2026-12-11"]] },
  { rolle: "mitarbeiter", funktion: "Pflegefachkraft", einheit: "e2", ws: 38.5, q: fkr("2027-05-20") },
  { rolle: "mitarbeiter", funktion: "Pflegeassistenz", einheit: "e2", ws: 25, tage: 3, q: hilf("2026-11-30"), abw: [["urlaub", "2027-01-11", "2027-01-15"]],
    notiz: "Beispielbefund: Hygieneunterweisung seit 30.11.2026 abgelaufen, wird für die Schichtbesetzung gezählt." },
  { rolle: "mitarbeiter", funktion: "Betreuungskraft", einheit: "e2", ws: 19.25, tage: 2, q: { q2: true, q5: "2027-06-30", q6: true } },
  { rolle: "mitarbeiter", funktion: "Pflegefachkraft", einheit: "e2", ws: 38.5, q: fkr("2027-11-15") },
  /* Wohnbereich Ahorn */
  { rolle: "subplaner", funktion: "Wohnbereichsleitung", einheit: "e3", ws: 38.5, q: fkr("2027-07-31"), eintritt: "2021-01-01" },
  { rolle: "mitarbeiter", funktion: "Pflegefachkraft", einheit: "e3", ws: 38.5, q: fkr("2027-09-10"), abw: [["urlaub", "2026-12-28", "2027-01-08"]] },
  { rolle: "mitarbeiter", funktion: "Pflegefachkraft", einheit: "e3", ws: 30, tage: 4, q: fkr("2027-10-05") },
  { rolle: "mitarbeiter", funktion: "Pflegefachkraft", einheit: "e3", ws: 38.5, q: fkr("2027-06-10"), abw: [["urlaub", "2026-12-21", "2026-12-24"]] },
  { rolle: "mitarbeiter", funktion: "Pflegeassistenz", einheit: "e3", ws: 38.5, q: hilf("2027-12-10"), abw: [["krank", "2027-01-19", "2027-01-22"]] },
  { rolle: "mitarbeiter", funktion: "Pflegefachkraft", einheit: "e3", ws: 38.5, q: fkr("2027-08-15") },
  { rolle: "mitarbeiter", funktion: "Betreuungskraft", einheit: "e3", ws: 25, tage: 3, q: { q2: true, q5: "2027-05-31", q6: true } },
  /* Springer */
  { rolle: "mitarbeiter", funktion: "Springer (Pflegefachkraft)", einheit: "e4", ws: 30, tage: 4, springer: true, q: fkr("2027-09-05") },
  { rolle: "mitarbeiter", funktion: "Springer (Pflegeassistenz)", einheit: "e4", ws: 30, tage: 4, springer: true, q: hilf("2027-06-05") },
  { rolle: "mitarbeiter", funktion: "Springer (Pflegefachkraft)", einheit: "e4", ws: 30, tage: 4, springer: true, q: fkr("2027-10-05") },
];
LINDE.eingriffe = ({ w, lauf, m, eingriffFolge, eingriffFachkraft }) => [
  { art: "fachkraft", ...eingriffFachkraft(w, lauf, m, { ab: "2026-12-10", dienst: "N" }) },
  { art: "folge", ...eingriffFolge(w, lauf, { aus: w.pids((p) => p.rolle === "mitarbeiter" && !p.springer && p.bereich === "e3"), ab: "2026-12-14" }) },
];

/* ==========================================================================
   TESTKLINIK MITTE — Krankenhaus, Stationen, Ärztlicher Dienst, Funktionsdienst
   ========================================================================== */
const KLINIK = {
  schluessel: "klinik", praefix: "km", namenStart: 55,
  id: "m-testklinik-mitte", name: "Testklinik Mitte", branche: "klinik", einheitLabel: "Station", land: "NW",
  kontakt: "leitung@beispiel.invalid", anschrift: "Beispielplatz 3\n00000 Teststadt Mitte\n(synthetischer Testbetrieb)",
  sollWochenstunden: 38.5, maxUrlaub: 3, pakete: ["klinik"],
  standorte: [{ id: "st1", name: "Hauptgebäude Teststadt Mitte", bundesland: "NW", lat: 51.22, lon: 6.78 }],
  einheiten: [
    { id: "e1", name: "Station 1A Innere", bedarf: { F: satz(2), S: satz(2, 2, 1, 1), N: satz(1) } },
    { id: "e2", name: "Station 2B Chirurgie", bedarf: { F: satz(2), S: satz(2, 2, 1, 1), N: satz(1) } },
    { id: "e3", name: "Intensivstation", bedarf: { F: satz(3, 3, 2, 2), S: satz(2), N: satz(2) } },
    { id: "e4", name: "Springerpool Pflege", pool: true },
    { id: "e5", name: "Zentral-OP (Funktionsdienst)", bedarf: { OP: satz(3, 3, 0, 0) } },
    { id: "e6", name: "Ärztlicher Dienst", bedarf: { AD: satz(5, 5, 1, 1), RB: satz(1) } },
  ],
  /* Katalog klinik: q1 Pflegefachkraft, q2 Approbation, q3 Facharztanerkennung, q4 Fachweiterbildung Intensiv/Anästhesie,
     q5 Geräteeinweisung Medizinprodukte, q6 Hygieneunterweisung, q7 Masernschutz, q8 Erste Hilfe */
  dienstarten: [
    { id: "F", name: "Frühdienst Pflege", kurz: "F", start: "06:00", ende: "14:15", fachkraftQuote: 0.5, mindestQual: { q5: 1 } },
    { id: "S", name: "Spätdienst Pflege", kurz: "S", start: "13:45", ende: "22:00", fachkraftQuote: 0.5, mindestQual: { q5: 1 } },
    { id: "N", name: "Nachtdienst Pflege", kurz: "N", start: "21:45", ende: "06:15", fachkraftQuote: 0.5, mindestQual: { q5: 1 } },
    { id: "AD", name: "Ärztlicher Tagdienst", kurz: "AD", start: "07:30", ende: "16:00", mindestQual: { q2: 1 } },
    { id: "RB", name: "Rufbereitschaft Ärztlicher Dienst", kurz: "RB", start: "16:00", ende: "07:30", form: "ruf", pause: 0, mindestQual: { q3: 1 } },
    { id: "OP", name: "OP-Funktionsdienst", kurz: "OP", start: "07:00", ende: "15:30" },
  ],
  reihenfolge: ["RB", "N", "F", "S", "AD", "OP"],
  erlaubtJeEinheit: { e1: ["F", "S", "N"], e2: ["F", "S", "N"], e3: ["F", "S", "N"], e4: ["F", "S", "N"], e5: ["OP"], e6: ["AD", "RB"] },
  qualifikationAnpassen: { q3: { laender: ["NW"] }, q4: { laender: ["NW"] } },
  personen: [],
  eingriffe: null,
};
const pfk = (hyg, mpg, extra = {}) => ({ q1: true, q6: hyg, q7: true, q8: "2027-09-30", ...(mpg ? { q5: mpg } : {}), ...extra });
const hkr = (hyg, mpg) => ({ q6: hyg, q7: true, ...(mpg ? { q5: mpg } : {}) });
const arzt = (hyg, extra = {}) => ({ q2: true, q6: hyg, q7: true, q8: "2027-07-31", q5: "2027-08-31", ...extra });
KLINIK.personen = [
  { rolle: "leitung", funktion: "Pflegedirektion", einheit: "e1", ws: 40, schicht: false, q: pfk("2027-08-31"), eintritt: "2017-07-01" },
  { rolle: "planer", funktion: "Dienstplanung Pflege", einheit: "e1", ws: 40, schicht: false, q: pfk("2027-06-30"), eintritt: "2019-02-01" },
  /* Station 1A Innere (Berufsgruppe Pflege) */
  { rolle: "subplaner", funktion: "Stationsleitung", einheit: "e1", ws: 38.5, q: pfk("2027-07-31", "2027-10-31"), eintritt: "2018-10-01" },
  { rolle: "mitarbeiter", funktion: "Gesundheits- und Krankenpflege", einheit: "e1", ws: 38.5, q: pfk("2027-09-30", "2027-11-30"), abw: [["urlaub", "2026-12-21", "2026-12-31"]] },
  { rolle: "mitarbeiter", funktion: "Gesundheits- und Krankenpflege", einheit: "e1", ws: 30, tage: 4, q: pfk("2027-10-31"), abw: [["krank", "2026-12-07", "2026-12-09"]] },
  { rolle: "mitarbeiter", funktion: "Gesundheits- und Krankenpflege", einheit: "e1", ws: 38.5, q: pfk("2027-05-31", "2027-06-30"), abw: [["urlaub", "2027-01-04", "2027-01-15"]] },
  { rolle: "mitarbeiter", funktion: "Gesundheits- und Krankenpflege", einheit: "e1", ws: 38.5, q: pfk("2027-08-31"),
    zugehoerigkeit: [{ ab: "2024-01-01", einheitId: "e1" }, { ab: "2027-01-18", einheitId: "e3" }], notiz: "Rotation Innere nach Intensiv ab 18.01.2027." },
  { rolle: "mitarbeiter", funktion: "Pflegehilfe", einheit: "e1", ws: 38.5, q: hkr("2027-09-15"), abw: [["urlaub", "2026-12-28", "2027-01-08"]] },
  { rolle: "mitarbeiter", funktion: "Pflegehilfe", einheit: "e1", ws: 30, tage: 4, q: hkr("2027-04-30") },
  { rolle: "mitarbeiter", funktion: "Pflegehilfe", einheit: "e1", ws: 38.5, q: hkr("2027-12-15") },
  { rolle: "mitarbeiter", funktion: "Pflegehilfe", einheit: "e1", ws: 38.5, q: hkr("2027-10-15"), abw: [["krank", "2027-01-19", "2027-01-22"]] },
  /* Station 2B Chirurgie */
  { rolle: "subplaner", funktion: "Stationsleitung", einheit: "e2", ws: 38.5, q: pfk("2027-06-15", "2027-09-30"), eintritt: "2019-05-01" },
  { rolle: "betriebsrat", funktion: "Gesundheits- und Krankenpflege (Betriebsrat)", einheit: "e2", ws: 38.5, q: pfk("2027-03-31"), eintritt: "2016-04-01" },
  { rolle: "mitarbeiter", funktion: "Gesundheits- und Krankenpflege", einheit: "e2", ws: 38.5, q: pfk("2027-09-30", "2027-10-31"), abw: [["urlaub", "2026-12-23", "2027-01-03"]] },
  { rolle: "mitarbeiter", funktion: "Gesundheits- und Krankenpflege", einheit: "e2", ws: 30, tage: 4, q: pfk("2027-08-31") },
  { rolle: "mitarbeiter", funktion: "Gesundheits- und Krankenpflege", einheit: "e2", ws: 38.5, q: pfk("2027-10-15"), abw: [["krank", "2026-12-14", "2026-12-16"]] },
  { rolle: "mitarbeiter", funktion: "Pflegehilfe", einheit: "e2", ws: 38.5, q: hkr("2027-05-20"), abw: [["urlaub", "2027-01-11", "2027-01-15"]] },
  { rolle: "mitarbeiter", funktion: "Pflegehilfe", einheit: "e2", ws: 38.5, q: hkr("2027-06-25") },
  { rolle: "mitarbeiter", funktion: "Pflegehilfe", einheit: "e2", ws: 25, tage: 3, q: hkr("2027-11-15") },
  /* Intensivstation */
  { rolle: "subplaner", funktion: "Stationsleitung Intensiv", einheit: "e3", ws: 38.5, q: pfk("2027-07-31", "2027-12-15", { q4: true }), eintritt: "2018-03-01" },
  { rolle: "mitarbeiter", funktion: "Fachpflege Intensiv", einheit: "e3", ws: 38.5, q: pfk("2027-09-10", "2027-10-10", { q4: true }), abw: [["urlaub", "2026-12-28", "2027-01-08"]] },
  { rolle: "mitarbeiter", funktion: "Fachpflege Intensiv", einheit: "e3", ws: 38.5, q: pfk("2027-10-05", "2027-11-05", { q4: true }) },
  { rolle: "mitarbeiter", funktion: "Fachpflege Intensiv", einheit: "e3", ws: 30, tage: 4, q: pfk("2027-08-15", "2027-07-15", { q4: true }) },
  { rolle: "mitarbeiter", funktion: "Gesundheits- und Krankenpflege", einheit: "e3", ws: 38.5, q: pfk("2027-06-10", "2026-11-30"), abw: [["urlaub", "2026-12-21", "2026-12-24"]],
    notiz: "Beispielbefund: Geräteeinweisung Medizinprodukte seit 30.11.2026 abgelaufen, wird für die Schichtbesetzung gezählt." },
  { rolle: "mitarbeiter", funktion: "Gesundheits- und Krankenpflege", einheit: "e3", ws: 38.5, q: pfk("2027-12-10", "2027-09-20"), abw: [["krank", "2027-01-05", "2027-01-08"]] },
  { rolle: "mitarbeiter", funktion: "Gesundheits- und Krankenpflege", einheit: "e3", ws: 38.5, q: pfk("2027-08-25", "2027-10-25") },
  { rolle: "mitarbeiter", funktion: "Gesundheits- und Krankenpflege", einheit: "e3", ws: 38.5, q: pfk("2027-05-12", "2027-07-12"), abw: [["urlaub", "2027-01-11", "2027-01-15"]] },
  { rolle: "mitarbeiter", funktion: "Pflegehilfe", einheit: "e3", ws: 30, tage: 4, q: hkr("2027-07-22", "2027-08-22") },
  /* Springer zwischen den Stationen (stationsübergreifende Vertretung) */
  { rolle: "mitarbeiter", funktion: "Springer (Gesundheits- und Krankenpflege)", einheit: "e4", ws: 30, tage: 4, springer: true, q: pfk("2027-09-05", "2027-09-06") },
  { rolle: "mitarbeiter", funktion: "Springer (Gesundheits- und Krankenpflege)", einheit: "e4", ws: 30, tage: 4, springer: true, q: pfk("2027-06-05", "2027-12-06") },
  { rolle: "mitarbeiter", funktion: "Springer (Pflegehilfe)", einheit: "e4", ws: 30, tage: 4, springer: true, q: hkr("2027-10-05") },
  /* Funktionsdienst (OP) */
  { rolle: "subplaner", funktion: "OP-Leitung (Funktionsdienst)", einheit: "e5", ws: 40, q: pfk("2027-08-01", "2027-09-01", { q4: true }), eintritt: "2020-02-01" },
  { rolle: "mitarbeiter", funktion: "OP-Pflege (Funktionsdienst)", einheit: "e5", ws: 40, q: pfk("2027-09-15", "2027-10-15", { q4: true }), abw: [["urlaub", "2026-12-21", "2026-12-23"]] },
  { rolle: "mitarbeiter", funktion: "OP-Pflege (Funktionsdienst)", einheit: "e5", ws: 40, q: pfk("2027-07-20", "2027-08-20"), abw: [["urlaub", "2027-01-04", "2027-01-08"]] },
  { rolle: "mitarbeiter", funktion: "Anästhesiepflege (Funktionsdienst)", einheit: "e5", ws: 40, q: pfk("2027-11-20", "2027-11-21", { q4: true }) },
  { rolle: "mitarbeiter", funktion: "Anästhesiepflege (Funktionsdienst)", einheit: "e5", ws: 30, tage: 4, q: pfk("2027-12-02", "2027-12-03", { q4: true }), abw: [["krank", "2026-12-15", "2026-12-17"]] },
  /* Ärztlicher Dienst */
  { rolle: "mitarbeiter", funktion: "Oberärztin / Oberarzt", einheit: "e6", ws: 40, q: arzt("2027-08-01", { q3: true }), eintritt: "2015-10-01", abw: [["urlaub", "2026-12-28", "2027-01-08"]] },
  { rolle: "mitarbeiter", funktion: "Fachärztin / Facharzt", einheit: "e6", ws: 40, q: arzt("2027-09-01", { q3: true }), eintritt: "2019-04-01", abw: [["urlaub", "2026-12-21", "2026-12-27"]] },
  { rolle: "mitarbeiter", funktion: "Fachärztin / Facharzt", einheit: "e6", ws: 40, q: arzt("2027-10-01", { q3: true }), eintritt: "2021-08-01" },
  { rolle: "mitarbeiter", funktion: "Fachärztin / Facharzt", einheit: "e6", ws: 40, q: arzt("2027-06-01", { q3: true }), eintritt: "2022-01-01", abw: [["urlaub", "2027-01-11", "2027-01-22"]] },
  { rolle: "mitarbeiter", funktion: "Assistenzärztin / Assistenzarzt", einheit: "e6", ws: 40, q: arzt("2027-11-01"), eintritt: "2024-04-01" },
  { rolle: "mitarbeiter", funktion: "Assistenzärztin / Assistenzarzt", einheit: "e6", ws: 40, q: arzt("2027-12-01"), eintritt: "2025-04-01", abw: [["krank", "2026-12-10", "2026-12-12"]] },
  { rolle: "mitarbeiter", funktion: "Assistenzärztin / Assistenzarzt", einheit: "e6", ws: 40, q: arzt("2027-05-01"), eintritt: "2025-10-01" },
  { rolle: "mitarbeiter", funktion: "Assistenzärztin / Assistenzarzt", einheit: "e6", ws: 40, q: arzt("2027-07-01"), eintritt: "2026-04-01" },
  { rolle: "mitarbeiter", funktion: "Assistenzärztin / Assistenzarzt", einheit: "e6", ws: 40, q: arzt("2027-09-21"), eintritt: "2026-10-01", abw: [["schulung", "2027-01-26", "2027-01-27"]] },
];
KLINIK.eingriffe = ({ w, lauf, m, eingriffRuhezeit, eingriffUnterbesetzung }) => [
  { art: "ruhezeit", ...eingriffRuhezeit(w, lauf, { aus: w.pids((p) => p.bereich === "e1" && p.rolle === "mitarbeiter" && !p.springer), ab: "2026-12-09", spaet: "S", frueh: "F" }) },
  { art: "besetzung", ...eingriffUnterbesetzung(w, lauf, m, { aus: w.pids((p) => p.bereich === "e1" && p.rolle === "mitarbeiter"), ab: "2026-12-14", dienst: "S", einheit: "e1" }) },
];

/* ==========================================================================
   TESTLADEN ECK — kleines Unternehmen, ein Standort, einfache Dienstplanung
   ========================================================================== */
const LADEN = {
  schluessel: "laden", praefix: "le", namenStart: 100,
  id: "m-testladen-eck", name: "Testladen Eck", branche: "handel", einheitLabel: "Filialteam", land: "BW",
  kontakt: "leitung@beispiel.invalid", anschrift: "Beispielstraße 4\n00000 Teststadt Süd\n(synthetischer Testbetrieb)",
  sollWochenstunden: 35, maxUrlaub: 1, pakete: [],
  standorte: [{ id: "st1", name: "Laden Teststadt Süd", bundesland: "BW", lat: 48.78, lon: 9.18 }],
  einheiten: [{ id: "e1", name: "Filialteam Eck", bedarf: { F: satz(1, 1, 2, 2), S: satz(2, 2, 2, 1) } }],
  /* Katalog handel: q1 Unterweisung Arbeitsschutz, q2 Jugendschutz-Unterweisung, q3 Kassenverantwortung, q4 Flurförderzeug, q5 Erste Hilfe, q6 Brandschutzhelfer */
  dienstarten: [
    { id: "F", name: "Frühdienst", kurz: "F", start: "07:30", ende: "15:00" },
    { id: "S", name: "Spätdienst", kurz: "S", start: "14:30", ende: "22:00", mindestQual: { q3: 1 } },
  ],
  reihenfolge: ["S", "F"],
  erlaubtJeEinheit: { e1: ["F", "S"] },
  qualifikationAnpassen: {},
  personen: [],
  eingriffe: null,
};
const la = (extra = {}) => ({ q1: "2027-06-30", q2: "2027-05-31", q5: "2027-08-31", ...extra });
LADEN.personen = [
  { rolle: "leitung", funktion: "Marktleitung", einheit: "e1", ws: 35, q: la({ q3: true }), eintritt: "2016-05-01", abw: [["urlaub", "2026-12-27", "2027-01-01"]] },
  { rolle: "planer", funktion: "Dienstplanung und Kasse", einheit: "e1", ws: 35, q: la({ q3: true }), eintritt: "2018-09-01", abw: [["urlaub", "2027-01-11", "2027-01-15"]] },
  { rolle: "subplaner", funktion: "Schichtführung", einheit: "e1", ws: 35, q: la({ q3: true }), eintritt: "2020-01-01", abw: [["urlaub", "2026-12-14", "2026-12-18"]] },
  { rolle: "betriebsrat", funktion: "Verkauf (Betriebsrat)", einheit: "e1", ws: 28, tage: 4, q: la({ q3: true }), eintritt: "2017-03-01" },
  { rolle: "mitarbeiter", funktion: "Verkauf", einheit: "e1", ws: 20, tage: 3, q: la(), eintritt: "2022-06-01", abw: [["krank", "2026-12-03", "2026-12-04"]] },
  { rolle: "mitarbeiter", funktion: "Verkauf (Teilzeit)", einheit: "e1", ws: 24, tage: 3, q: la(), eintritt: "2023-02-01", abw: [["urlaub", "2027-01-18", "2027-01-22"]] },
];
LADEN.eingriffe = ({ w, lauf, m, eingriffRuhezeit, eingriffFolge, eingriffUnterbesetzung }) => [
  { art: "ruhezeit", ...eingriffRuhezeit(w, lauf, { aus: w.pids((p) => p.rolle !== "planer"), ab: "2026-12-09", spaet: "S", frueh: "F" }) },
  { art: "folge", ...eingriffFolge(w, lauf, { aus: w.pids((p) => p.rolle !== "betriebsrat"), ab: "2027-01-04" }) },
  { art: "besetzung", ...eingriffUnterbesetzung(w, lauf, m, { aus: w.pids((p) => p.rolle === "mitarbeiter"), ab: "2026-12-14", dienst: "F" }) },
];

/* ==========================================================================
   TESTWERK OST — Industrie, drei Linien mit durchgehendem Betrieb (Früh/Spät/Nacht), Anlagen, Maschinenqualifikationen
   ========================================================================== */
const WERK = {
  schluessel: "industrie", praefix: "tw", namenStart: 130,
  id: "m-testwerk-ost", name: "Testwerk Ost", branche: "produktion", einheitLabel: "Schichtgruppe", land: "SN",
  kontakt: "leitung@beispiel.invalid", anschrift: "Beispielweg 5\n00000 Teststadt Ost\n(synthetischer Testbetrieb)",
  sollWochenstunden: 38, maxUrlaub: 4, pakete: ["industrie"],
  standorte: [{ id: "st1", name: "Werk Teststadt Ost", bundesland: "SN", lat: 51.05, lon: 13.74 }],
  /* Durchgehender Betrieb: Montage und Presswerk besetzen alle sieben Tage gleich, die Instandhaltung nur werktags voll. */
  einheiten: [
    { id: "e1", name: "Linie 1 Montage", bedarf: { F: satz(3), S: satz(3), N: satz(2) } },
    { id: "e2", name: "Linie 2 Presswerk", bedarf: { F: satz(3), S: satz(2), N: satz(2) } },
    { id: "e3", name: "Instandhaltung", bedarf: { F: satz(2, 2, 1, 1), S: satz(1, 1, 0, 0) } },
    { id: "e4", name: "Springerpool", pool: true },
  ],
  /* Katalog produktion: q1 Unterweisung Arbeitsschutz, q2 Maschinen- und Anlagenunterweisung, q3 Befähigte Person, q4 Elektrofachkraft,
     q5 Schaltberechtigung, q6 Flurförderzeug, q7 Gefahrstoffunterweisung, q8 Erste Hilfe, q9 Brandschutzhelfer */
  dienstarten: [
    { id: "F", name: "Frühschicht", kurz: "F", start: "06:00", ende: "14:00", mindestQual: { q2: 1 } },
    { id: "S", name: "Spätschicht", kurz: "S", start: "14:00", ende: "22:00", mindestQual: { q2: 1 } },
    { id: "N", name: "Nachtschicht", kurz: "N", start: "22:00", ende: "06:00", mindestQual: { q2: 1 } },
  ],
  reihenfolge: ["N", "F", "S"],
  erlaubtJeEinheit: { e1: ["F", "S", "N"], e2: ["F", "S", "N"], e3: ["F", "S"], e4: ["F", "S", "N"] },
  qualifikationAnpassen: {},
  personen: [],
  eingriffe: null,
};
const wq = (mau, extra = {}) => ({ q1: "2027-06-30", q2: mau, q7: "2027-05-31", q8: "2027-09-30", ...extra });
const MAU_BIS = ["2027-08-31", "2027-09-30", "2027-10-31", "2027-07-31", "2027-11-30", "2027-06-30"];
const werkMitarbeiter = (einheit, funktion, n, ersatz = {}) => Array.from({ length: n }, (_, i) => ({
  rolle: "mitarbeiter", funktion, einheit, ws: i % 5 === 4 ? 30 : 38, ...(i % 5 === 4 ? { tage: 4 } : {}),
  q: wq(MAU_BIS[(i + einheit.length) % MAU_BIS.length], i % 4 === 0 ? { q6: "2027-04-30" } : {}), ...(ersatz[i] || {}),
}));
WERK.personen = [
  { rolle: "leitung", funktion: "Werkleitung", einheit: "e1", ws: 40, schicht: false, q: wq("2027-09-30"), eintritt: "2015-03-01" },
  { rolle: "planer", funktion: "Schichtplanung", einheit: "e1", ws: 40, schicht: false, q: wq("2027-08-31"), eintritt: "2018-06-01" },
  { rolle: "subplaner", funktion: "Schichtführung Linie 1", einheit: "e1", ws: 38, q: wq("2027-10-31", { q3: true }), eintritt: "2017-01-01" },
  { rolle: "subplaner", funktion: "Schichtführung Linie 2", einheit: "e2", ws: 38, q: wq("2027-09-15", { q3: true }), eintritt: "2019-04-01" },
  { rolle: "subplaner", funktion: "Leitung Instandhaltung", einheit: "e3", ws: 38, q: wq("2027-11-15", { q3: true, q4: true, q5: "2028-01-31" }), eintritt: "2016-09-01" },
  { rolle: "betriebsrat", funktion: "Anlagenbedienung (Betriebsrat)", einheit: "e1", ws: 38, q: wq("2027-07-15"), eintritt: "2014-05-01" },
  ...werkMitarbeiter("e1", "Anlagenbedienung Montage", 11, { 2: { abw: [["urlaub", "2026-12-21", "2026-12-23"]] }, 6: { abw: [["urlaub", "2027-01-11", "2027-01-15"]] },
    8: { abw: [["krank", "2026-12-07", "2026-12-09"]] } }),
  ...werkMitarbeiter("e2", "Anlagenbedienung Presswerk", 12, {
    1: { abw: [["urlaub", "2026-12-28", "2027-01-08"]] }, 5: { abw: [["krank", "2026-12-14", "2026-12-16"]] }, 9: { abw: [["urlaub", "2027-01-18", "2027-01-22"]] },
    3: { q: wq("2026-11-30"), notiz: "Beispielbefund: Maschinen- und Anlagenunterweisung seit 30.11.2026 abgelaufen, wird für die Schichtbesetzung gezählt." } }),
  ...Array.from({ length: 5 }, (_, i) => ({ rolle: "mitarbeiter", funktion: i < 2 ? "Elektrofachkraft Instandhaltung" : "Mechatronik Instandhaltung", einheit: "e3",
    ws: 38, q: wq(MAU_BIS[i + 1], i < 2 ? { q3: true, q4: true, q5: "2027-12-31" } : { q3: i === 2 }), ...(i === 3 ? { abw: [["urlaub", "2026-12-21", "2026-12-31"]] } : {}) })),
  { rolle: "mitarbeiter", funktion: "Springer Anlagenbedienung", einheit: "e4", ws: 30, tage: 4, springer: true, q: wq("2027-09-05") },
  { rolle: "mitarbeiter", funktion: "Springer Anlagenbedienung", einheit: "e4", ws: 30, tage: 4, springer: true, q: wq("2027-07-05") },
];
WERK.eingriffe = ({ w, lauf, m, eingriffRuhezeit, eingriffUnterbesetzung }) => [
  { art: "ruhezeit", ...eingriffRuhezeit(w, lauf, { aus: w.pids((p) => p.bereich === "e1" && p.rolle === "mitarbeiter" && !p.springer), ab: "2026-12-09", spaet: "S", frueh: "F" }) },
  { art: "besetzung", ...eingriffUnterbesetzung(w, lauf, m, { aus: w.pids((p) => p.bereich === "e2" && p.rolle === "mitarbeiter"), ab: "2026-12-14", dienst: "S", einheit: "e2" }) },
];
/* Anlagen und Maschinenqualifikationen gehören zum Betrieb (Betriebsmittel der Art „anlage“, Kompetenzen je Anlage); die Schalter der drei
   Industriemodule setzt die Leitung (Oberfläche). Die Anlage „Presse 3“ hat bewusst keinen Laufzeitkalender (Anzeige „nicht bewertbar“).
   Der Server übernimmt Anlagen und Maschinenkompetenzen erst bei eingeschaltetem Modul; darum liegen sie nicht im Anlagebestand, sondern
   in werkModuldatenAnwenden(): nach dem Einschalten schreibt die Leitung sie über den Vollweg (wie moduldaten()). */
export function werkModuldatenAnwenden(m) {
  const wochen = [true, true, true, true, true, true, true];
  m.betriebsmittel = [
    { id: "bm1", art: "anlage", name: "Montagelinie 1", mindestBesetzung: { F: 3, S: 3, N: 2 },
      grundlage: "Gefährdungsbeurteilung GB-2026-01 vom 2026-02-01 (Beispiel)", laufzeit: { wochentage: wochen, ausnahmen: [{ datum: "2026-12-25", laeuft: false }, { datum: "2027-01-01", laeuft: false }] } },
    { id: "bm2", art: "anlage", name: "Presswerk Straße A", mindestBesetzung: { F: 3, S: 2, N: 2 },
      grundlage: "Gefährdungsbeurteilung GB-2026-02 vom 2026-02-01 (Beispiel)", laufzeit: { wochentage: [true, true, true, true, true, true, false], ausnahmen: [] } },
    { id: "bm3", art: "anlage", name: "Presse 3", mindestBesetzung: { F: 1 } },
  ];
  m.kompetenzen = [
    { id: "k1", name: "Bedienung Montagelinie 1", art: "geraet", betriebsmittelId: "bm1", wiederholungMonate: 12, befaehigtePerson: false, stufe: "", freigabeStelle: "",
      grundlage: "§ 12 BetrSichV (zu prüfen)", pflichtFuer: [], zugedacht: [] },
    { id: "k2", name: "Bedienung Presswerk Straße A", art: "geraet", betriebsmittelId: "bm2", wiederholungMonate: 12, befaehigtePerson: false, stufe: "", freigabeStelle: "",
      grundlage: "§ 12 BetrSichV (zu prüfen)", pflichtFuer: [], zugedacht: [] },
    { id: "k3", name: "Befähigte Person Montagelinie 1", art: "geraet", betriebsmittelId: "bm1", wiederholungMonate: 12, befaehigtePerson: true, stufe: "", freigabeStelle: "",
      grundlage: "§ 2 Abs. 6 BetrSichV, TRBS 1203 (zu prüfen)", pflichtFuer: [], zugedacht: [] },
  ];
  for (const p of m.personen) {
    const kn = [];
    if (p.bereich === "e1" || p.rolle === "subplaner") kn.push("k1");
    if (p.bereich === "e2") kn.push("k2");
    if (p.funktion === "Schichtführung Linie 1") kn.push("k3");
    p.kompetenzNachweise = kn.map((kid) => ({ kompetenzId: kid, ab: "2026-06-01", bis: kid === "k3" ? null : "2027-06-01", zurueckgenommen: null, durch: "Testdaten" }));
  }
  return m;
}

/* ==========================================================================
   MODULDATEN UND SCHALTER (Branchenmodule)

   Die Paketbuchung (m.pakete) und der Pilot (m.preisgestaltung.pilot) stehen schon im Betrieb. Schalter, Moduldaten und
   Bestätigungen entstehen sonst nur über die Schreibwege der Leitung; POST /api/bestand-anlegen verwirft sie aus
   übermitteltem Inhalt. Darum liefert dieser Teil sie getrennt: moduldaten(schluessel) für den Schreibweg der Leitung
   und, nur auf ausdrücklichen Wunsch, testbetriebBestand({ mitModulen: true }) für das unmittelbare Schreiben eines
   Bestands (Wiederherstellen, Einspielen in eine Wegwerf-Ablage).
   Die Mitbestimmungs-Bestätigung (§ 87 Abs. 1 Nr. 6 BetrVG) setzt dieser Teil nie: Wachbuch und Objektbericht bleiben
   wirkungslos, bis die Leitung die Grundlage selbst bestätigt. Es wird keine rechtliche Freigabe vorgetäuscht.
   ========================================================================== */
const MODUL_AN = { an: true, eingeschaltetAm: PLAN_VON, geaendertAm: `${STICHTAG}T00:00:00.000Z`, geaendertVon: "Testdaten" };
const MODULE = {
  sicherheit: {
    schalter: { posten: { ...MODUL_AN }, wachbuch: { ...MODUL_AN }, objektbericht: { ...MODUL_AN } },
    offeneBestaetigung: ["wachbuch", "objektbericht"],
    felder: {
      objekte: [
        { id: "ob1", name: "Hafenpark", standortId: "st1", einheitId: "e1", posten: [
          { id: "ob1-p1", name: "Haupttor", einheitId: "e1", soll: { T: 1, NA: 1 }, qualifikationen: ["q5"] },
          { id: "ob1-p2", name: "Streife Außengelände", einheitId: "e1", soll: { T: 1, NA: 1 }, alleinarbeit: true, gefaehrdungsbeurteilung: "GBU Streife Hafenpark (Beispiel)" },
        ] },
        { id: "ob2", name: "Logistikzentrum", standortId: "st1", einheitId: "e2", posten: [
          { id: "ob2-p1", name: "Pforte", einheitId: "e2", soll: { F: 1, S: 1, N: 1 }, qualifikationen: ["q5"] },
          { id: "ob2-p2", name: "Verladehof", einheitId: "e2", soll: { F: 1, S: 1 } },
        ] },
        { id: "ob3", name: "Einkaufszentrum Süd", standortId: "st2", einheitId: "e3", posten: [
          { id: "ob3-p1", name: "Centerstreife", einheitId: "e3", soll: { F: 1, S: 1, N: 1 } },
          { id: "ob3-p2", name: "Leitstand", einheitId: "e3", soll: { S: 1 } },
        ] },
      ],
    },
  },
  pflege: {
    schalter: { bereichsplan: { ...MODUL_AN }, pflegequal: { ...MODUL_AN } },
    offeneBestaetigung: [],
    felder: {
      pflegeNiveaus: [
        { id: "pn1", name: "Pflegefachkräfte", gruppe: "fachkraft", versorgung: "vollstationaer", qualifikationen: ["q1"] },
        { id: "pn2", name: "Pflegeassistenz", gruppe: "assistenz", versorgung: "vollstationaer", qualifikationen: ["q3"] },
        { id: "pn3", name: "Betreuungskräfte § 43b SGB XI", gruppe: "betreuung", versorgung: "vollstationaer", qualifikationen: ["q2"] },
      ],
    },
    einheitenBereiche: {
      e1: [{ id: "b1a", name: "Flur Nord", soll: { F: 2, S: 1 } }, { id: "b1b", name: "Flur Süd", soll: { F: 1, S: 1 } }],
      e2: [{ id: "b2a", name: "Flur Ost", soll: { F: 2, S: 1 } }, { id: "b2b", name: "Flur West", soll: { F: 1, S: 1 } }],
    },
  },
  klinik: {
    schalter: { bereichsplan: { ...MODUL_AN }, pflegequal: { ...MODUL_AN }, bereitschaftsdienst: { ...MODUL_AN },
      funktionsdienst: { ...MODUL_AN }, rotation: { ...MODUL_AN } },
    offeneBestaetigung: [],
    felder: {
      pflegeNiveaus: [
        { id: "pn1", name: "Pflegefachkräfte", gruppe: "fachkraft", versorgung: "vollstationaer", qualifikationen: ["q1"] },
      ],
      /* Anrechnungsfaktoren sind nicht festgelegt (Tarifvertrag des Hauses): ungeklärt, also leer. */
      bereitschaftStufen: [
        { id: "bs1", name: "Rufbereitschaft Ärztlicher Dienst", art: "rufbereitschaft", faktor: null },
        { id: "bs2", name: "Bereitschaftsdienst", art: "bereitschaft", faktor: null },
      ],
      funktionsbereiche: [
        { id: "fb1", name: "OP", soll: { OP: 3 } },
        { id: "fb2", name: "Anästhesie", soll: { OP: 1 }, qualifikationen: ["q4"] },
      ],
      /* Ein Ziel ist eine Checkliste und wirkt nie auf den Plan; sie bleibt hier außerhalb des Planfensters. */
      rotationen: { "r1|2027-03-01": { id: "r1", personId: "km-p07", art: "ziel", einheitId: "e3", von: "2027-03-01", pflicht: false } },
    },
    einheitenBereiche: {
      e3: [{ id: "b3a", name: "Behandlungsplätze 1 bis 6", soll: { F: 2, S: 1, N: 1 } }],
    },
  },
  industrie: { schalter: { anlagen: { ...MODUL_AN }, maschinenqual: { ...MODUL_AN }, kontimodelle: { ...MODUL_AN } }, offeneBestaetigung: [], felder: {} },
  laden: { schalter: {}, offeneBestaetigung: [], felder: {} },
};

/** Moduldaten eines Betriebs: Schalter für einstellungen.branchenmodule und die Betriebsfelder; ohne Wirkung auf den Bestand. */
export function moduldaten(schluessel) {
  const e = MODULE[schluessel];
  if (!e) throw new Error(`Unbekannter Testbetrieb: ${schluessel}`);
  return kopie({ schalter: e.schalter, offeneBestaetigung: e.offeneBestaetigung, felder: e.felder, einheitenBereiche: e.einheitenBereiche || {} });
}

function mitModulenAnreichern(m, schluessel) {
  const d = moduldaten(schluessel);
  m.einstellungen.branchenmodule = d.schalter;
  Object.assign(m, d.felder);
  if (schluessel === "industrie") werkModuldatenAnwenden(m);
  for (const e of m.einheiten) if (d.einheitenBereiche[e.id]) e.bereiche = d.einheitenBereiche[e.id];
  return m;
}

/* ==========================================================================
   EXPORTE
   ========================================================================== */
const BETRIEBE = [
  { schluessel: "sicherheit", cfg: WACHE, beschreibung: "Sicherheitsunternehmen, drei Objekte, 12-h- und 8-h-Schichten, § 34a GewO" },
  { schluessel: "pflege", cfg: LINDE, beschreibung: "Pflegeeinrichtung, drei Wohnbereiche, Früh/Spät/Nacht, Fachkraftquote" },
  { schluessel: "klinik", cfg: KLINIK, beschreibung: "Krankenhaus, drei Stationen, OP, Ärztlicher Dienst, Springer" },
  { schluessel: "laden", cfg: LADEN, beschreibung: "Kleines Unternehmen, ein Standort, einfache Planung" },
  { schluessel: "industrie", cfg: WERK, beschreibung: "Produktionsbetrieb, drei Linien im durchgehenden Betrieb, Anlagen und Maschinenqualifikationen" },
];
const ERGEBNIS = new Map();
function gebaut(cfg) {
  if (!ERGEBNIS.has(cfg.schluessel)) ERGEBNIS.set(cfg.schluessel, baueBetrieb(cfg));
  return ERGEBNIS.get(cfg.schluessel);
}
const betrieb = (cfg, { mitModulen = false } = {}) => {
  const m = kopie(gebaut(cfg).m);
  return mitModulen ? mitModulenAnreichern(m, cfg.schluessel) : m;
};

/** Je Betrieb eine Funktion, die ein Mandant-Objekt liefert (frische Kopie bei jedem Aufruf). */
export const testwacheNord = (o) => betrieb(WACHE, o);
export const testhausLinde = (o) => betrieb(LINDE, o);
export const testklinikMitte = (o) => betrieb(KLINIK, o);
export const testladenEck = (o) => betrieb(LADEN, o);
export const testwerkOst = (o) => betrieb(WERK, o);

/** Kennung, Mandant-Id, Name, Branche und Erzeuger je Betrieb. */
export const TESTBETRIEBE = Object.freeze(BETRIEBE.map(({ schluessel, cfg, beschreibung }) => Object.freeze({
  schluessel, mandantId: cfg.id, name: cfg.name, branche: cfg.branche, beschreibung,
  erzeuge: { sicherheit: testwacheNord, pflege: testhausLinde, klinik: testklinikMitte, laden: testladenEck, industrie: testwerkOst }[schluessel],
})));

/** Bestandsobjekt im Format von POST /api/bestand-anlegen; `betriebe` sind Schlüssel (Vorgabe: alle vier). */
export function testbetriebBestand({ betriebe = BETRIEBE.map((b) => b.schluessel), mitModulen = false } = {}) {
  const mandanten = betriebe.map((k) => {
    const b = TESTBETRIEBE.find((x) => x.schluessel === k);
    if (!b) throw new Error(`Unbekannter Testbetrieb: ${k}`);
    return b.erzeuge({ mitModulen });
  });
  return { version: BESTAND_VERSION, stand: 0, tarife: [], mandanten, rechnungen: [], protokoll: [], session: null };
}

/**
 * Alle Personen mit Rolle und Kennung, damit spätere Zugangscodes an die Personen gebunden werden können
 * (betrieb, mandantId, personId, name, rolle, bereich, einheit, funktion). Ohne Planungslauf berechnet.
 */
export const TESTBETRIEBE_PERSONEN = Object.freeze(BETRIEBE.flatMap(({ schluessel, cfg }) => {
  const quals = baueQualifikationen(cfg);
  const einheitIds = cfg.einheiten.map((e) => e.id);
  return personenVorlagen(cfg).map((v) => {
    const p = basisPerson(cfg, v, quals, einheitIds);
    return Object.freeze({ betrieb: schluessel, mandantId: cfg.id, personId: p.id, name: `${p.vorname} ${p.nachname}`, rolle: p.rolle,
      bereich: p.bereich, einheit: v.einheit, funktion: p.funktion });
  });
}));

/** Die Beispielbefunde, die die Prüfengine am STICHTAG je Betrieb melden soll (Art/Schwere der Engine, verständlicher Anlass). */
export const BEWUSSTE_BEFUNDE = Object.freeze({
  sicherheit: Object.freeze([
    { art: "nachweis", schwere: "danger", anlass: "Nachweis Erste Hilfe seit 30.11.2026 abgelaufen, die Person steht im Spätdienst." },
    { art: "sperre", schwere: "danger", anlass: "Neueinsteigerin oder Neueinsteiger ohne Unterrichtung nach § 34a GewO im Bewachungsdienst." },
    { art: "ruhezeit", schwere: "danger", anlass: "Spätdienst, am nächsten Tag Frühdienst: nur 8 Stunden Ruhezeit." },
  ]),
  pflege: Object.freeze([
    { art: "nachweis", schwere: "danger", anlass: "Hygieneunterweisung seit 30.11.2026 abgelaufen, die Person steht im Frühdienst." },
    { art: "fachkraft", schwere: "danger", anlass: "Ein Nachtdienst ohne die geforderte Fachkraftquote." },
    { art: "folge", schwere: "warn", anlass: "Sieben Dienste in Folge (Grenze sechs)." },
  ]),
  klinik: Object.freeze([
    { art: "nachweis", schwere: "danger", anlass: "Geräteeinweisung Medizinprodukte seit 30.11.2026 abgelaufen, die Person steht im Frühdienst." },
    { art: "ruhezeit", schwere: "danger", anlass: "Spätdienst, am nächsten Tag Frühdienst: nur 8 Stunden Ruhezeit." },
    { art: "besetzung", schwere: "warn", anlass: "Spätdienst auf Station 1A wegen kurzfristiger Krankmeldung um eine Person unterbesetzt." },
  ]),
  industrie: Object.freeze([
    { art: "nachweis", schwere: "danger", anlass: "Maschinen- und Anlagenunterweisung seit 30.11.2026 abgelaufen, die Person steht im Presswerk in der Schicht." },
    { art: "ruhezeit", schwere: "danger", anlass: "Spätschicht, am nächsten Tag Frühschicht: nur 8 Stunden Ruhezeit." },
    { art: "besetzung", schwere: "warn", anlass: "Spätschicht im Presswerk wegen kurzfristiger Krankmeldung um eine Person unterbesetzt." },
  ]),
  laden: Object.freeze([
    { art: "ruhezeit", schwere: "danger", anlass: "Spätdienst, am nächsten Tag Frühdienst: weniger als 11 Stunden Ruhezeit." },
    { art: "folge", schwere: "warn", anlass: "Sieben Dienste in Folge (Grenze sechs)." },
    { art: "besetzung", schwere: "warn", anlass: "Frühdienst wegen kurzfristiger Krankmeldung unbesetzt." },
  ]),
});

/** Befundarten, die die Engine unabhängig von den Daten meldet und die im Test gesondert behandelt werden. */
export const ENGINE_HINWEISE = Object.freeze([
  { art: "sonntagsfrei", schwere: "warn", anlass: "Im Januar zählt die Engine freie Sonntage nur bis zum letzten Sonntag des Prüffensters (höchstens fünf); der Grenzwert 15 ist dann stets unterschritten. Keine Dateneigenschaft." },
  { art: "regelsatz", schwere: "info", anlass: "Hinweis zur Konfiguration des Qualifikationskatalogs (gesetzliche Pflicht mit betrieblich festgelegtem Wiederholungsintervall)." },
]);
