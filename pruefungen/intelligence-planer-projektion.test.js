/* ==========================================================================
   DATENSPARSAME PLANER-PROJEKTION (Betreiberentscheidung 29.11., Checkpoint 22:44)

   Die Planungsgrundlage, die an den Rechenpool (worker_threads) geht (planer-auftrag.mjs projektionFuerFaden), und der Fingerabdruck
   vorschlagBasis enthalten je Person NUR die Felder der Positivliste PLANER_PERSONENFELDER (engine/planer-uebernahme.mjs). Nie dabei:
   iban, steuerId, sozialversicherung, gehalt, lohn, notiz, notizen, personalnummer (PLANER_NIE_PERSONENFELDER) und die Erreichbarkeit/
   Darstellung (BASIS_OHNE_PERSONENFELDER).
     1. Positivliste: entschieden, disjunkt zu den Ausschlusslisten; die Grundlage enthält nur Felder der Liste. Mutation: `iban` wieder
        durchgelassen ⇒ der Wächter schlägt an.
     2. Lesezugriffe der Rechenkette (Vorschlag mit Bericht, Verbessern) auf Personen ⊆ Positivliste (Aufzeichnung über Proxy, zwei
        Betriebe mit jedem Katalogfeld); die ausgeschlossenen Lohn-/Bankfelder kommen im Importbaum nur an geprüften Stellen vor.
        Mutation: ein gelesenes Feld fehlt auf der Liste ⇒ der Wächter schlägt an.
     3. Ergebnisgleichheit: Vorschlag und Verbessern auf vollem Betrieb, alter Projektion (nur ohne BASIS_OHNE_PERSONENFELDER) und neuer
        Projektion byte-gleich; die Nachricht an den Faden (structured clone, v8.serialize) ist kleiner.
     4. Fingerabdruck v: 3: gleich für vollen Betrieb und Projektion; Lohn-/Bankfelder verbrauchen keinen Vorschlag mehr; ein mit v: 2
        gehaltener Vorschlag ⇒ `seit-vorschlag-geaendert` (kein Absturz, keine Fehlrechnung).
     5. Korrektur nach Review (B-2, C-3): mit ABGESCHLOSSENEM Vormonat steht die Personalnummer (istEingefroren `nm`) nirgends im
        serialisierten Faden (JSON und v8.serialize; Mutation ⇒ rot); Ergebnisgleichheit; `nm`, `einstempeln`, `lohnarten` liest kein
        Rechenweg (tiefe Proxy-Aufzeichnung) und gehen nicht an den Faden; `erfassung` wird gelesen und bleibt; Drift der Lesermodule.
   Nur synthetische Daten. Aufruf: TZ=UTC npx vitest run pruefungen/intelligence-planer-projektion.test.js --maxWorkers=1
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import v8 from "node:v8";
import { kleinerBetrieb, YM, HEUTE } from "./hilfen/rechenpool-betrieb.mjs";
import { rechnen } from "../server/lib/planer-rechenworker.mjs";
import { projektionFuerFaden, FADEN_FELDER, IST_EINGEFROREN_OHNE } from "../server/lib/planer-auftrag.mjs";
import { IST_EINGEFROREN } from "../server/lib/isteinfrieren.mjs";
import { PERSONENFELDER } from "../server/lib/sicht.mjs";
import { PLANER_PERSONENFELDER, PLANER_NIE_PERSONENFELDER, BASIS_OHNE_PERSONENFELDER, personenFuerPlaner, vorschlagBasis, uebernahmePruefen,
  UEBERNAHME_GRENZE } from "../server/lib/engine/planer-uebernahme.mjs";
import { ANGEHEFTET_FELD } from "../server/lib/engine/anheften.mjs";
import { sha256Hex, abschliessen } from "../server/lib/monatsabschluss.mjs";
import { addDays, dim_, pad } from "../server/lib/regelwerk.mjs";

const JETZT = "2026-11-30T10:00:00.000Z";
const LEIT = Object.freeze({ rolle: "leitung", demo: false, jetzt: JETZT, freigabe: true, bestaetigt: true });
const ERLAUBT = new Set(PLANER_PERSONENFELDER);

/** Werte für jedes Katalogfeld (plausibel, synthetisch); ein künftiges Katalogfeld bekommt `null` und ist damit ebenfalls belegt. */
const VOLL = Object.freeze({
  funktion: "Pflege", rolle: "mitarbeiter", bereich: "ALLE", austritt: null, imSchichtdienst: true, springer: false, teilzeit: false, anonym: false,
  qualNachweise: [], kompetenzNachweise: [], einschraenkungen: {}, verfuegbarkeit: {}, wunschfrei: [], stundenuebertrag: 0, urlaubsanspruch: 30,
  urlaubsuebertrag: 0, telefon: "0000", mobil: "0000", email: "person@example.invalid", anschrift: "Prüfweg 1", notfallkontakt: "Kontakt", notfall: "n",
  zustellung: { mail: true }, pushSchluessel: null, kalenderVerweis: "kv", kalenderGeheim: "kg", kalenderStand: 1, weckzeit: null, benachrichtigung: {},
  kontrastmodus: false, feldmodus: false, thema: "hell", dichte: "normal", tour: null, einfuehrung: null, handbuch: null, startansicht: null,
  wenigerBewegung: false, beschaeftigungsmodell: "vollzeit", stundenGrenzeMonat: null, mutterschutzEinwilligungen: [], schichtmodellZuordnungen: [],
  mutterschutz: false, schwerbehindert: false, notiz: "VERTRAULICH-NOTIZ", notizen: "VERTRAULICH-NOTIZEN", emailVorher: null, emailGeaendert: null,
  nachtvorsorge: null, rolleSeit: "2020-01-01", rolleVerlauf: [], urlaubshinweis: "", geburtsdatum: "1980-05-05", personalnummer: "PNR-4711",
  iban: "DE00VERTRAULICH", steuerId: "STEUER-VERTRAULICH", sozialversicherung: "SV-VERTRAULICH", lohn: 4711, gehalt: 4712, zuschlaege: [],
  einarbeitung: [], nachweise: [], neuerZugang: null, anonymSeit: null, schutz: null, sichtbereich: null,
});
const NIE_WERTE = ["VERTRAULICH-NOTIZ", "VERTRAULICH-NOTIZEN", "PNR-4711", "DE00VERTRAULICH", "STEUER-VERTRAULICH", "SV-VERTRAULICH", "person@example.invalid", "Prüfweg 1"];
/** Jede Person bekommt jedes Katalogfeld (vorhandene Werte des Betriebs bleiben), dazu ein unbekanntes Feld. */
const mitAllenFeldern = (m) => {
  m.personen = m.personen.map((p, i) => ({ ...Object.fromEntries(PERSONENFELDER.map((f) => [f, f in VOLL ? structuredClone(VOLL[f]) : null])), ...p,
    personalnummer: `PNR-4711-${i}`, kuenftigesFeld: { geheim: "VERTRAULICH-UNBEKANNT" } }));
  return m;
};

/** Betrieb A: 12 Personen, Schutzmerkmale (Mutterschutz, Einschränkung keine Nacht, Schwerbehinderung, Teilzeit). */
function betriebA() {
  const m = mitAllenFeldern(kleinerBetrieb(12));
  Object.assign(m.personen[1], { mutterschutz: true, einschraenkungen: { keineNacht: true } });
  Object.assign(m.personen[2], { schwerbehindert: true, teilzeit: true, wochenstunden: 20 });
  Object.assign(m.personen[3], { einschraenkungen: { keinAlleindienst: true } });
  return m;
}
/** Betrieb B: 24 Personen, Abwesenheiten, eine jugendliche Person, ein Austritt im Monat, mehr Lücken im Bestandsplan. */
function betriebB() {
  const m = mitAllenFeldern(kleinerBetrieb(24));
  m.abwesenheiten = [{ id: "ab1", personId: "tp-1004", art: "urlaub", von: `${YM}-07`, bis: `${YM}-13` },
    { id: "ab2", personId: "tp-1009", art: "krank", von: `${YM}-02`, bis: `${YM}-04` }];
  Object.assign(m.personen[5], { geburtstag: "2009-06-01", geburtsdatum: "2009-06-01" });
  Object.assign(m.personen[6], { austritt: `${YM}-20` });
  Object.assign(m.personen[7], { springer: true });
  for (const k of Object.keys(m.abweichungen)) if (k.endsWith("-1") || k.endsWith("-5")) delete m.abweichungen[k];
  return m;
}
const BETRIEBE = { "A (12, Schutzmerkmale)": betriebA, "B (24, Abwesenheiten, Lücken)": betriebB };
const ARTEN = { vorschlag: { freigabe: true }, verbessern: {} };
const lauf = (art, bestand) => rechnen({ art, bestand, ym: YM, heute: HEUTE, optionen: ARTEN[art] });

/** Wächter: Personenfelder der Grundlage, die nicht auf der Positivliste stehen oder nie an den Planer dürfen. */
const verstoesse = (b) => [...new Set((b.personen || []).flatMap((p) => Object.keys(p)).filter((k) => !ERLAUBT.has(k) || PLANER_NIE_PERSONENFELDER.includes(k)))].sort();

describe("1. Positivliste und Wächter", () => {
  it("die Positivliste ist entschieden: disjunkt zu den Ausschlusslisten; jedes Katalogfeld ist entweder an den Planer gegeben oder ausdrücklich nicht", () => {
    for (const f of [...PLANER_NIE_PERSONENFELDER, ...BASIS_OHNE_PERSONENFELDER]) expect(ERLAUBT.has(f), f).toBe(false);
    expect([...PLANER_NIE_PERSONENFELDER].sort()).toEqual(["gehalt", "iban", "lohn", "notiz", "notizen", "personalnummer", "sozialversicherung", "steuerId"]);
    /* Katalogfelder ohne Lesezugriff des Planers (geht nicht an den Planer). Ein neues Katalogfeld muss hier ODER auf der Positivliste stehen. */
    const NICHT_GELESEN = ["anonymSeit", "beschaeftigungsmodell", "einarbeitung", "nachweise", "neuerZugang", "rolleSeit", "rolleVerlauf", "stundenGrenzeMonat",
      "urlaubsanspruch", "urlaubshinweis", "urlaubsuebertrag", "wunschfrei", "zuschlaege"];
    const entschieden = new Set([...PLANER_PERSONENFELDER, ...PLANER_NIE_PERSONENFELDER, ...BASIS_OHNE_PERSONENFELDER, ...NICHT_GELESEN]);
    expect(PERSONENFELDER.filter((f) => !entschieden.has(f))).toEqual([]);
    /* Positivliste nur aus dem Katalog, dazu das abgeleitete `planungsregeln` (planungsregeln.mjs, vom Regelwerk gelesen). */
    expect(PLANER_PERSONENFELDER.filter((f) => !PERSONENFELDER.includes(f))).toEqual(["planungsregeln"]);
  });
  it("die Grundlage für den Faden enthält je Person nur Felder der Positivliste — keine Lohn-, Bank-, Notiz-, Kontakt- oder unbekannten Angaben", () => {
    for (const [name, bau] of Object.entries(BETRIEBE)) {
      const m = bau();
      const b = projektionFuerFaden(m);
      expect(verstoesse(b), name).toEqual([]);
      const text = JSON.stringify(b);
      for (const w of [...NIE_WERTE, "VERTRAULICH-UNBEKANNT"]) expect(text.includes(w), `${name}: ${w}`).toBe(false);
      expect(b.personen.length).toBe(m.personen.length);
      expect(b.personen.every((p, i) => p.id === m.personen[i].id && p.wochenstunden === m.personen[i].wochenstunden)).toBe(true);
      expect(verstoesse(m).sort(), name).toEqual(expect.arrayContaining(["iban", "steuerId", "sozialversicherung", "gehalt", "lohn", "notiz", "notizen", "personalnummer"]));
    }
  });
  it("Mutation: wird `iban` wieder durchgelassen, schlägt der Wächter an (auch für jedes andere ausgeschlossene Feld)", () => {
    const m = betriebA();
    const mut = (f) => verstoesse({ ...m, personen: personenFuerPlaner(m.personen, [...PLANER_PERSONENFELDER, f]) });
    expect(mut("iban")).toEqual(["iban"]);
    for (const f of [...PLANER_NIE_PERSONENFELDER, "email", "kuenftigesFeld"]) expect(mut(f), f).toEqual([f]);
    expect(verstoesse({ ...m, personen: personenFuerPlaner(m.personen) })).toEqual([]);
  });
});

describe("2. Lesezugriffe der Rechenkette ⊆ Positivliste (Drift)", { timeout: 300000 }, () => {
  /** Rechnet mit Personen hinter einem Proxy und gibt die gelesenen Feldnamen zurück. */
  const gelesen = (m, art) => {
    const namen = new Set();
    const b = structuredClone(m);
    b.personen = b.personen.map((p) => new Proxy(p, {
      get: (t, k, r) => { if (typeof k === "string") namen.add(k); return Reflect.get(t, k, r); },
      has: (t, k) => { if (typeof k === "string") namen.add(k); return Reflect.has(t, k); },
      ownKeys: (t) => { namen.add("<alle Schlüssel>"); return Reflect.ownKeys(t); },
      getOwnPropertyDescriptor: (t, k) => { if (typeof k === "string") namen.add(k); return Reflect.getOwnPropertyDescriptor(t, k); },
    }));
    expect(lauf(art, b).ok, art).toBe(true);
    return namen;
  };
  it("Vorschlag (mit Erfüllungsbericht) und Verbessern lesen auf beiden Betrieben nur Felder der Positivliste; Mutation: fehlt ein gelesenes Feld, schlägt der Wächter an", () => {
    const alle = new Set();
    for (const [name, bau] of Object.entries(BETRIEBE))
      for (const art of Object.keys(ARTEN)) {
        const namen = gelesen(bau(), art);
        expect([...namen].filter((k) => !ERLAUBT.has(k)), `${name} ${art}`).toEqual([]);
        for (const k of namen) alle.add(k);
      }
    /* Die Aufzeichnung greift wirklich (Regel-, Schutz- und Besetzungsfelder werden gelesen). */
    for (const f of ["id", "nachname", "wochenstunden", "zugehoerigkeit", "einschraenkungen", "mutterschutz", "qualifikationen", "status"]) expect(alle.has(f), f).toBe(true);
    const ohne = PLANER_PERSONENFELDER.filter((f) => f !== "wochenstunden");
    expect([...alle].filter((k) => !ohne.includes(k))).toEqual(["wochenstunden"]);
  });
  it("die ausgeschlossenen Lohn-, Bank- und Notizfelder kommen im Importbaum des Rechenwegs nur an geprüften Stellen ohne Planerbezug vor", () => {
    const wurzel = new URL("../", import.meta.url);
    const offen = ["server/lib/planer-rechenworker.mjs", "server/lib/engine/planer-uebernahme.mjs"];
    const gesehen = new Set();
    while (offen.length) {
      const f = /** @type {string} */ (offen.pop());
      if (gesehen.has(f)) continue;
      gesehen.add(f);
      const t = readFileSync(new URL(f, wurzel), "utf8");
      for (const x of t.matchAll(/(?:import|export)[^"';]*?from\s*["'](\.{1,2}\/[^"']+)["']/g)) offen.push(new URL(x[1], new URL(f, wurzel)).href.slice(wurzel.href.length));
    }
    expect(gesehen.size).toBeGreaterThan(30);
    /* Sicht, Schreibrecht, Mitteilungen, Aufbewahrung (dafür sind die Felder da) und die Datei mit der Liste selbst. */
    const OHNE = new Set(["server/lib/sicht.mjs", "server/lib/rechte.mjs", "server/lib/mitteilungen.mjs", "server/lib/aufbewahrung.mjs", "server/lib/engine/planer-uebernahme.mjs"]);
    const treffer = {};
    for (const f of [...gesehen].filter((x) => !OHNE.has(x))) {
      const t = readFileSync(new URL(f, wurzel), "utf8");   // roh, auch Kommentare: im Zweifel ein Treffer mehr
      for (const k of PLANER_NIE_PERSONENFELDER) if (new RegExp(`(?<![A-Za-z0-9_])${k}(?![A-Za-z0-9_])`).test(t)) (treffer[k] ||= []).push(f);
    }
    for (const v of Object.values(treffer)) v.sort();
    /* personalnummer: nur der Lohnexport (istEinfrieren beim Monatsabschluss, DATEV-Zeilen) — vom Planer nie aufgerufen (Aufzeichnung oben);
       notiz: Paketgrundlage (paketstand.mjs) und Krankmeldung (krankmeldung.mjs), keine Personenfelder. */
    expect(treffer).toEqual({ personalnummer: ["server/lib/isteinfrieren.mjs", "server/lib/monatsabschluss.mjs"],
      notiz: ["server/lib/krankmeldung.mjs", "server/lib/paketstand.mjs"] });
  });
});

describe("3. Ergebnisgleichheit und Nachrichtengröße", { timeout: 300000 }, () => {
  /** Alte Projektion (bis zu diesem Schritt): Personen nur ohne BASIS_OHNE_PERSONENFELDER. */
  const alteProjektion = (m) => {
    const b = projektionFuerFaden(m);
    const ohne = new Set(BASIS_OHNE_PERSONENFELDER);
    return { ...b, personen: m.personen.map((p) => Object.fromEntries(Object.entries(p).filter(([k]) => !ohne.has(k)))) };
  };
  it("Vorschlag und Verbessern: voller Betrieb, alte und neue Projektion ergeben byte-gleiche Ergebnisse; die Nachricht an den Faden ist kleiner", () => {
    const groessen = {};
    for (const [name, bau] of Object.entries(BETRIEBE)) {
      const m = bau();
      const alt = alteProjektion(m), neu = projektionFuerFaden(m);
      expect(Object.keys(alt).sort()).toEqual(Object.keys(neu).sort());
      for (const art of Object.keys(ARTEN)) {
        const voll = lauf(art, structuredClone(m));
        expect(voll.ok, `${name} ${art}`).toBe(true);
        const ergebnis = JSON.stringify(voll);
        expect(JSON.stringify(lauf(art, structuredClone(alt))), `${name} ${art} alt`).toBe(ergebnis);
        expect(JSON.stringify(lauf(art, structuredClone(neu))), `${name} ${art} neu`).toBe(ergebnis);
        if (art === "vorschlag") expect(voll.ergebnis.planer.status, name).toBe("ok");
      }
      /* Gemessen wird, was der Pool wirklich verschickt: structured clone (v8.serialize). */
      const g = { voll: v8.serialize(m).length, alt: v8.serialize(alt).length, neu: v8.serialize(neu).length };
      expect(g.neu, name).toBeLessThan(g.alt);
      expect(g.alt, name).toBeLessThan(g.voll);
      groessen[name] = g;
    }
    console.log("Nachricht an den Faden (Byte, v8.serialize):", JSON.stringify(groessen));
  });
});

describe("4. Fingerabdruck vorschlagBasis (v: 3)", { timeout: 300000 }, () => {
  /** Kleiner fester Betrieb für die festen Fingerabdrücke (unabhängig vom Leerbetrieb). */
  const mini = () => ({ id: "m1", branche: "pflege", bundesland: "HE",
    personen: [{ id: "p1", vorname: "A", nachname: "B", wochenstunden: 40, status: "aktiv", iban: "DE00", personalnummer: "4711", notiz: "x", urlaubsanspruch: 30, email: "a@example.invalid" }],
    dienstarten: [{ id: "F", name: "Früh", beginn: "06:00", ende: "14:00" }], einheiten: [{ id: "e1" }],
    abweichungen: { "p1|2026-12-01": "F" }, abwesenheiten: [], einstellungen: { maxFolge: 6 } });
  /** Nachbau des Fingerabdrucks v: 2 (bis zu diesem Schritt), belegt durch den festen Wert aus dem alten Code (unten). */
  const stabil = (x) => {
    if (x === null || typeof x !== "object") return JSON.stringify(x === undefined ? null : x);
    if (Array.isArray(x)) return `[${x.map(stabil).join(",")}]`;
    return `{${Object.keys(x).sort().map((k) => `${JSON.stringify(k)}:${stabil(x[k])}`).join(",")}}`;
  };
  const basisV2 = (m, ym) => {
    const ende = `${ym}-${pad(dim_(Number(ym.slice(0, 4)), Number(ym.slice(5, 7)) - 1))}`;
    const von = addDays(`${ym}-01`, -UEBERNAHME_GRENZE.fensterTage), bis = addDays(ende, UEBERNAHME_GRENZE.fensterTage);
    const imFenster = (k) => { const d = k.slice(-10); return d >= von && d <= bis; };
    const ohne = new Set(BASIS_OHNE_PERSONENFELDER);
    const regeln = {};
    for (const f of ["personen", "dienstarten", "einheiten", "zyklus", "vorgaben", "qualifikationen", "kompetenzen", "bundesland", "anker", "standorte", "belegung"])
      if (f in m) regeln[f] = f === "personen" ? m.personen.map((p) => Object.fromEntries(Object.entries(p).filter(([k]) => !ohne.has(k)))) : m[f];
    for (const f of Object.keys(m).filter((k) => /schichtmodell/i.test(k))) regeln[f] = m[f];
    const anh = ANGEHEFTET_FELD in m ? Object.fromEntries(Object.entries(m[ANGEHEFTET_FELD]).filter(([k]) => imFenster(k))) : null;
    const text = stabil({ v: 2, ym, abweichungen: Object.fromEntries(Object.entries(m.abweichungen).filter(([k]) => imFenster(k))), angeheftet: anh,
      abwesenheiten: m.abwesenheiten.filter((a) => a.von <= bis && a.bis >= von).map(stabil).sort(),
      einstellungen: Object.fromEntries(Object.entries(m.einstellungen).filter(([k]) => k !== "modulprotokoll")), regeln });
    return `sha256:${sha256Hex(text)}`;
  };
  /* Mit dem Code VOR diesem Schritt berechnet (v: 2) bzw. mit dem neuen (v: 3) — eine Änderung des Fingerabdrucks fällt hier auf. */
  const MINI_V2 = "sha256:2233bf5b777076894e201b7e87d42c3449a891f91285634cf96d8316cfd7da4d";
  const MINI_V3 = "sha256:4fa2fd0e9d9048dfce6de99c747cac03b84822a1f207d7c202a79f96e1e65f30";

  it("feste Werte: v: 2 nachgebaut = alter Code; v: 3 weicht ab und ist fest", () => {
    expect(basisV2(mini(), YM)).toBe(MINI_V2);
    expect(vorschlagBasis(mini(), YM)).not.toBe(MINI_V2);
    expect(vorschlagBasis(mini(), YM)).toBe(MINI_V3);
  });
  it("voller Betrieb und Projektion haben dieselbe Basis (Bedingung des Rechenpools); Lohn-/Bank-/Notizfelder und nicht gelesene Felder verbrauchen keinen Vorschlag, Planerfelder schon", () => {
    for (const bau of Object.values(BETRIEBE)) {
      const m = bau();
      expect(vorschlagBasis(projektionFuerFaden(m), YM)).toBe(vorschlagBasis(m, YM));
    }
    const m = betriebA();
    const b = vorschlagBasis(m, YM);
    const mit = (f) => { const x = structuredClone(m); f(x.personen[0]); return vorschlagBasis(x, YM); };
    for (const k of [...PLANER_NIE_PERSONENFELDER, "urlaubsanspruch", "rolleVerlauf", "email", "kuenftigesFeld"]) {
      expect(mit((p) => { p[k] = `neu-${k}`; }), k).toBe(b);
      expect(mit((p) => { delete p[k]; }), `${k} entfernt`).toBe(b);
    }
    for (const k of ["wochenstunden", "qualifikationen", "einschraenkungen", "mutterschutz", "zugehoerigkeit", "status", "nachname", "planungsregeln"])
      expect(mit((p) => { p[k] = { anders: k }; }), k).not.toBe(b);
  });
  it("ein mit v: 2 gehaltener Vorschlag wird nicht übernommen (`seit-vorschlag-geaendert`), wirft nicht; derselbe Vorschlag mit v: 3 geht", () => {
    const m = betriebA();
    const r = lauf("vorschlag", structuredClone(m));
    const planer = r.ok ? r.ergebnis.planer : null;
    expect(planer && planer.status).toBe("ok");
    expect(planer.gesetzt.length).toBeGreaterThan(0);
    const auswahl = planer.gesetzt.slice(0, 1);
    const alt = { ...planer, basis: basisV2(m, YM) };
    expect(alt.basis).not.toBe(vorschlagBasis(m, YM));
    expect(uebernahmePruefen(m, YM, alt, auswahl, LEIT)).toMatchObject({ ok: false, grund: "seit-vorschlag-geaendert" });
    const neu = { ...planer, basis: vorschlagBasis(m, YM) };
    expect(uebernahmePruefen(m, YM, neu, auswahl, LEIT).ok).toBe(true);
  });
});

describe("5. Abgeschlossener Monat: eingefrorenes Ist ohne Personalnummer (Review B-2); Ist- und Lohnfelder im Faden (Review C-3)", { timeout: 300000 }, () => {
  const VORMONAT = "2026-11";
  /** Betrieb A (jedes Katalogfeld, Personalnummern PNR-4711-i) mit ABGESCHLOSSENEM Vormonat: Plan, bestätigte Ist-Zeit, Stempel (auch ein
      DAUER_NULL-Prüffall mit UNGEPLANTER_DIENST), eigene Lohnarten; abgeschlossen über monatsabschluss.mjs ⇒ istEinfrieren schreibt `nm`. */
  const mitAbschluss = () => {
    const m = betriebA();
    const da = m.dienstarten[0].id;
    m.erfassung = {}; m.einstempeln = {};
    for (const p of m.personen) for (const t of ["10", "11", "12"]) {
      const k = `${p.id}|${VORMONAT}-${t}`;
      m.abweichungen[k] = da;
      m.erfassung[k] = { start: null, ende: null, bestaetigt: true, grund: "" };
      m.einstempeln[k] = { startAm: `${VORMONAT}-${t}T06:00:00.000Z`, endeAm: `${VORMONAT}-${t}T14:00:00.000Z`, markierungen: [] };
    }
    const k0 = `tp-1000|${VORMONAT}-20`;
    m.erfassung[k0] = { start: null, ende: null, bestaetigt: false, grund: "DAUER_NULL: Prüffall" };
    m.einstempeln[k0] = { startAm: `${VORMONAT}-20T06:00:00.000Z`, endeAm: `${VORMONAT}-20T06:00:00.000Z`, markierungen: ["UNGEPLANTER_DIENST"] };
    m.lohnarten = { mehrarbeit: { nr: "LOHNART-VERTRAULICH" } };
    const r = abschliessen(m, { monat: VORMONAT, trotzPrueffaellen: true }, { personId: "tp-1000", name: "L", rolle: "leitung" },
      new Date("2026-12-02T10:00:00.000Z"), "ma-pruef", "2026-12-02");
    if ("status" in r) throw new Error(r.grund);
    return r.mandant;
  };
  const PNR = /PNR-4711/;
  /** Alle NIE-Werte, die im GANZEN Text der Grundlage stehen — JSON und das, was der Pool wirklich verschickt (v8.serialize). */
  const nieWerteIn = (b) => {
    const texte = [JSON.stringify(b), v8.serialize(b).toString("latin1")];
    const werte = [...NIE_WERTE, "VERTRAULICH-UNBEKANNT", "LOHNART-VERTRAULICH"].filter((w) => texte.some((t) => t.includes(w)));
    if (texte.some((t) => PNR.test(t))) werte.push("Personalnummer PNR-4711-*");
    return [...new Set(werte)].sort();
  };
  /** Rechnet mit tief aufzeichnenden Proxys auf den genannten Feldern; gibt je Feld die gelesenen Eigenschaftsnamen zurück. */
  const gelesenTief = (m, art, felder) => {
    const b = structuredClone(m);
    /** @type {Record<string, Set<string>>} */
    const namen = {};
    const huelle = (o, s) => new Proxy(o, {
      get: (t, k, r) => { if (typeof k === "string") s.add(k); const w = Reflect.get(t, k, r); return w && typeof w === "object" ? huelle(w, s) : w; },
      has: (t, k) => { if (typeof k === "string") s.add(k); return Reflect.has(t, k); },
      ownKeys: (t) => { s.add("<alle Schlüssel>"); return Reflect.ownKeys(t); },
      getOwnPropertyDescriptor: (t, k) => { if (typeof k === "string") s.add(k); return Reflect.getOwnPropertyDescriptor(t, k); },
    });
    for (const f of felder) { namen[f] = new Set(); b[f] = huelle(b[f], namen[f]); }
    expect(lauf(art, b).ok, art).toBe(true);
    return namen;
  };

  it("die Personalnummer steht im eingefrorenen Ist (Voraussetzung), aber nirgends im serialisierten Faden; Mutation: `nm` wieder durchgelassen ⇒ rot", () => {
    const m = mitAbschluss();
    const ist = m[IST_EINGEFROREN];
    const mitNm = Object.values(ist).filter((e) => e && typeof e === "object" && Array.isArray(e.nm));
    expect(mitNm.length).toBe(m.personen.length);                                   // je Person ein Monatseintrag mit nm
    expect(mitNm.every((e) => PNR.test(String(e.nm[0])))).toBe(true);
    expect(nieWerteIn(m)).toContain("Personalnummer PNR-4711-*");                    // der volle Bestand trägt sie (Prüfung greift)
    const b = projektionFuerFaden(m);
    expect(nieWerteIn(b)).toEqual([]);
    expect(Object.keys(b[IST_EINGEFROREN]).length).toBe(Object.keys(ist).length);    // nur `nm` fehlt, kein Eintrag
    expect(Object.values(b[IST_EINGEFROREN]).some((e) => e && typeof e === "object" && ("nm" in e || "la" in e))).toBe(false);
    expect(Object.values(ist).some((e) => e && typeof e === "object" && "la" in e)).toBe(true);   // der Betriebseintrag trägt die Lohnarten
    expect([...IST_EINGEFROREN_OHNE]).toEqual(["nm", "la"]);
    expect(mitNm.every((e) => Array.isArray(e.nm))).toBe(true);                      // die Projektion verändert den Bestand nicht
    /* Mutation: das eingefrorene Ist unprojiziert ⇒ Personalnummer (nm) und Lohnarten (la) sind wieder im Faden; nur `nm` zurück ⇒ rot. */
    expect(nieWerteIn({ ...b, [IST_EINGEFROREN]: ist })).toEqual(["LOHNART-VERTRAULICH", "PNR-4711", "Personalnummer PNR-4711-*"]);
    const nurNm = Object.fromEntries(Object.entries(ist).map(([s, e]) => [s, e && typeof e === "object" && "la" in e ? { ...e, la: undefined } : e]));
    expect(nieWerteIn({ ...b, [IST_EINGEFROREN]: nurNm })).toEqual(["PNR-4711", "Personalnummer PNR-4711-*"]);
    /* C-3: Stempelereignisse und Lohnarten gehen nicht an den Faden; die bestätigte Ist-Zeit (erfassung) schon. */
    expect(["einstempeln", "lohnarten"].filter((f) => f in b || FADEN_FELDER.includes(f))).toEqual([]);
    expect(b.erfassung).toBe(m.erfassung);
    expect(nieWerteIn({ ...b, lohnarten: m.lohnarten })).toEqual(["LOHNART-VERTRAULICH"]);   // Mutation Lohnarten ⇒ rot
  });

  it("Ergebnisgleichheit mit abgeschlossenem Vormonat (Vorschlag mit Bericht, Verbessern); gleiche Basis; gelesen wird `istEingefroren` ohne `nm`, `erfassung` ja, `einstempeln`/`lohnarten` nie", () => {
    const m = mitAbschluss();
    const b = projektionFuerFaden(m);
    expect(vorschlagBasis(b, YM)).toBe(vorschlagBasis(m, YM));                       // istEingefroren/erfassung/einstempeln/lohnarten nicht in REGELFELDER
    /** @type {Record<string, Set<string>>} */
    const alle = { [IST_EINGEFROREN]: new Set(), erfassung: new Set(), einstempeln: new Set(), lohnarten: new Set() };
    for (const art of Object.keys(ARTEN)) {
      const voll = lauf(art, structuredClone(m));
      expect(voll.ok, art).toBe(true);
      expect(JSON.stringify(lauf(art, structuredClone(b))), art).toBe(JSON.stringify(voll));
      const namen = gelesenTief(m, art, Object.keys(alle));
      for (const [f, s] of Object.entries(namen)) for (const k of s) alle[f].add(k);
    }
    /* Der Vorschlag liest das eingefrorene Ist (darum bleibt der Eintrag), nie `nm`; die Ist-Zeit liest die Planrechnung (istdaten.mjs). */
    expect(alle[IST_EINGEFROREN].size).toBeGreaterThan(0);
    expect(alle[IST_EINGEFROREN].has("nm")).toBe(false);
    expect(alle[IST_EINGEFROREN].has("la")).toBe(false);
    expect(alle.erfassung.size).toBeGreaterThan(0);
    expect([...alle.einstempeln]).toEqual([]);
    expect([...alle.lohnarten]).toEqual([]);
  });

  it("Drift: im Importbaum des Rechenwegs nennen nur die geprüften Module `einstempeln` bzw. `lohnarten` (deren Leser ruft die Rechenkette nicht auf)", () => {
    const wurzel = new URL("../", import.meta.url);
    const offen = ["server/lib/planer-rechenworker.mjs"];
    const gesehen = new Set();
    while (offen.length) {
      const f = /** @type {string} */ (offen.pop());
      if (gesehen.has(f)) continue;
      gesehen.add(f);
      const t = readFileSync(new URL(f, wurzel), "utf8");
      for (const x of t.matchAll(/(?:import|export)[^"';]*?from\s*["'](\.{1,2}\/[^"']+)["']/g)) offen.push(new URL(x[1], new URL(f, wurzel)).href.slice(wurzel.href.length));
    }
    /** @type {Record<string, string[]>} */
    const treffer = { einstempeln: [], lohnarten: [] };
    for (const f of gesehen) {
      const t = readFileSync(new URL(f, wurzel), "utf8");
      for (const k of Object.keys(treffer)) if (new RegExp(`(?<![A-Za-z0-9_])${k}(?![A-Za-z0-9_])`).test(t)) treffer[k].push(f);
    }
    for (const v of Object.values(treffer)) v.sort();
    /* Leser: Monatsabschluss/Korrektur (abschliessen, offenePunkte, laufendAmMonatsletzten, korrekturAutoren), Aufbewahrung (vorschau, raeumen),
       Stempelziel/Nachtdienst (zeiterfassung), Stempelintegrität, Prüfhinweis der Lohnausgabe (istdaten ohnePlanDauerNull), das Einfrieren
       selbst (isteinfrieren: Lohnarten, Stempel ohne Eintritt) — keiner im Rechenweg aufgerufen (Aufzeichnung oben). Ein neues Modul hier ⇒
       neu entscheiden, ob das Feld zurück in FADEN_FELDER muss. */
    expect(treffer).toEqual({
      einstempeln: ["server/lib/aufbewahrung.mjs", "server/lib/istdaten.mjs", "server/lib/isteinfrieren.mjs", "server/lib/monatsabschluss.mjs",
        "server/lib/stempelintegritaet.mjs", "server/lib/zeiterfassung.mjs"],
      lohnarten: ["server/lib/isteinfrieren.mjs"] });
  });
});
