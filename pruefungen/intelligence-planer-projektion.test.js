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
     6. Korrektur nach Review (B-3, generisch statt Einzelloch): MAXIMAL befüllter Betrieb (jedes Personen- und Freitextfeld, verschachtelte
        Strukturen, Vormonat abgeschlossen, Lohnexport bestätigt, Korrektur begonnen, Verlauf mit Begründung, Abwesenheiten/Erfassung/
        Unterschreitungen/Bestätigungen/Freigaben mit Freitext und Namen) — NIE-Wächter über den GANZEN serialisierten Faden (JSON, v8.serialize):
        erlaubte Marker nur an erlaubten Pfaden; Mutation je bisherigem Leck (`nm`, `monatsabschluss.revisionen`, Freitext-Grund) ⇒ rot;
        alles, was die Rechenkette liest, bleibt in der Projektion (tiefe Aufzeichnung aller Faden-Felder); Ergebnisgleichheit (Vorschlag mit
        Bericht, mit Aggregaten, Verbessern) voll/alt/neu; Fingerabdruck; Drift der Kennungs- und Art.-9-Listen.
     7. Folgepunkte des Reviews zu PR #687 (im Abschnitt 6 eingebettet): FADEN_FELDER als feste Liste; künftiges Namens-/Freitextfeld in
        JEDEM Objekt jedes Faden-Felds ⇒ nach der Projektion nur an begründet durchgereichten Stellen (C-1; Mutation je Eintrag ⇒ rot);
        Mitbestimmungsgrundlage nur als Kennung, Betriebsmittel ohne Träger/Kennung, `qualNachweise[].datei` nur als Kennung (C-3 und #692 B-1/C-2, tiefe
        Aufzeichnung, Gleichwertigkeit für modulAktiv); Zeitumstellungsfall (C-5).
   Nur synthetische Daten. Aufruf: TZ=UTC npx vitest run pruefungen/intelligence-planer-projektion.test.js --maxWorkers=1
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import v8 from "node:v8";
import { kleinerBetrieb, YM, HEUTE } from "./hilfen/rechenpool-betrieb.mjs";
import { rechnen } from "../server/lib/planer-rechenworker.mjs";
import { projektionFuerFaden, FADEN_FELDER, IST_EINGEFROREN_OHNE, FADEN_FORMEN, ABSCHLUSS_FADEN_FELDER, ERFASSUNG_GRUND_KENNUNGEN,
  ERFASSUNG_FADEN_FELDER, BETRIEBSMITTEL_OHNE } from "../server/lib/planer-auftrag.mjs";
import { IST_EINGEFROREN } from "../server/lib/isteinfrieren.mjs";
import { PERSONENFELDER, ART9_FELDER } from "../server/lib/sicht.mjs";
import { PLANER_PERSONENFELDER, PLANER_NIE_PERSONENFELDER, BASIS_OHNE_PERSONENFELDER, personenFuerPlaner, vorschlagBasis, uebernahmePruefen,
  UEBERNAHME_GRENZE, PLANER_ABWESENHEIT_OHNE, MITBESTIMMUNG_GRUNDLAGE_HINTERLEGT, NACHWEIS_DATEI_HINTERLEGT, einstellungenFuerPlaner } from "../server/lib/engine/planer-uebernahme.mjs";
import { ANGEHEFTET_FELD } from "../server/lib/engine/anheften.mjs";
import { BRANCHENMODULE, modulAktiv, mitbestimmungBestaetigt } from "../server/lib/branchenmodule.mjs";
import { sha256Hex, abschliessen, lohnexportBestaetigen, korrekturBeginnen, abschlussEintrag, exportZeilenFuer, datevZeilenAbdruck,
  ABSCHLUSS_FELD } from "../server/lib/monatsabschluss.mjs";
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
  wenigerBewegung: false, beschaeftigungsmodell: "vollzeit", stundenGrenzeMonat: null, mutterschutzEinwilligungen: [], bereitschaftOptOut: null, schichtmodellZuordnungen: [],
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
    const NICHT_GELESEN = ["anonymSeit", "beschaeftigungsmodell", "einarbeitung", "nachweise", "neuerZugang", "rolleSeit", "rolleVerlauf", "s34aRuht", "stundenGrenzeMonat",
      "urlaubsanspruch", "urlaubsanspruchJahr", "urlaubshinweis", "urlaubsuebertrag", "urlaubFrueher", "wunschfrei", "zuschlaege", "arbeitszeitverteilung",
      "frueherePersonalnummern"];   // W204: Serverfeld der Identitätsprüfung (personalnummer.mjs), Positivliste lässt es weg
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
    /* 17.12.2026: rollenvergabe.mjs vergleicht beim Schreiben die Kennungsfelder einer Leitung (Rangprüfung, keine Rechnung, kein Planerbezug). */
    /* 19.12.2026: teilweg.mjs nennt `notiz` nur in der Liste der BETRIEBSfelder, die der Teilweg nie annimmt (Kaufmännisches/Vertragliches, sicht.mjs BETRIEB) —
       kein Personenfeld, kein Lesezugriff des Planers. */
    expect(treffer).toEqual({ personalnummer: ["server/lib/isteinfrieren.mjs", "server/lib/monatsabschluss.mjs", "server/lib/rollenvergabe.mjs"],
      notiz: ["server/lib/krankmeldung.mjs", "server/lib/paketstand.mjs", "server/lib/teilweg.mjs"] });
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
    expect(Object.keys(b.erfassung)).toEqual(Object.keys(m.erfassung));            // je Personentag projiziert (Review B-3, Abschnitt 6)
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

describe("6. Generischer Nie-Wächter: maximal befüllter Betrieb, ganzer Faden (Review B-3)", { timeout: 600000 }, () => {
  const OKT = "2026-10", NOV = "2026-11";
  const HANDELND = Object.freeze({ personId: "tp-1000", name: "HANDELNDX-Leitung", rolle: "leitung" });
  /** Marker, die NIE im Faden stehen dürfen (Personalnummer, Bank, Steuer, SV, Lohn, Notizen, Freitext-Gründe, Kontakt, Namen Handelnder,
      Nachweise, unbekannte Felder, Nachrichten). */
  const NIE = ["PNRX", "IBANX", "STEUERX", "SVNRX", "LOHNX", "NOTIZX", "GRUNDX", "KONTAKTX", "HANDELNDX", "NACHWEISX", "UNBEKANNTX", "NACHRICHTX",
    "KENNUNGX", "DATEIX"];
  /** Erlaubte Marker NUR an diesen Pfaden: Vor- und Nachname der Personen (Befundtexte der Ausgabe enthalten sie; bewusst im Faden) und der
      Grund einer dokumentierten Unterschreitung (engine/befunde.mjs schreibt ihn in den Befundtext „begründet: …“; gelesen ⇒ bleibt). */
  const ERLAUBT_AN = Object.freeze({ PERSONNAMEX: /^personen\.\[\]\.(vorname|nachname)$/, BEGRUENDETX: /^unterschreitungen\.\[\]\.grund$/ });
  const ALLE = [...NIE, ...Object.keys(ERLAUBT_AN)];
  const schritt = (r) => { if ("status" in r) throw new Error(`${r.code || ""} ${r.grund}`); return r.mandant; };
  const exportieren = (x, mon, id, t) => {
    const a = abschlussEintrag(x, mon);
    return schritt(lohnexportBestaetigen(x, { monat: mon, abdruck: a.abdruck, stand: a.stand, revision: a.revision ?? 1,
      zeilen: datevZeilenAbdruck(exportZeilenFuer(x, mon).zeilen), trotzVormonat: true, vormonatKategorie: "sonstiges",
      vormonatGrund: "GRUNDX-Vormonat wegen Krankheit" }, HANDELND, new Date(t), id));
  };
  /** Betrieb A (jedes Katalogfeld) mit Markern in jedem Personen- und Freitextfeld und jeder verschachtelten Struktur; Oktober abgeschlossen
      und exportiert (eingefrorenes Ist mit `nm`), November abgeschlossen, exportiert und in Korrektur (Revision mit Lohnzeilen
      [Personalnummer, Lohnart, Stunden], Verlauf mit Begründung, Namen Handelnder). */
  function maximalerBetrieb() {
    const m = betriebA();
    const P = m.personen.map((p) => p.id), D = m.dienstarten.map((d) => d.id);
    m.personen.forEach((p, i) => Object.assign(p, { vorname: `PERSONNAMEX-V-${i}`, nachname: `PERSONNAMEX-N-${i}`, personalnummer: `PNRX-${i}`,
      iban: `IBANX-${i}`, steuerId: `STEUERX-${i}`, sozialversicherung: `SVNRX-${i}`, gehalt: `LOHNX-G-${i}`, lohn: `LOHNX-L-${i}`, notiz: `NOTIZX-P-${i}`,
      notizen: `NOTIZX-PN-${i}`, email: `KONTAKTX-${i}@example.invalid`, telefon: `KONTAKTX-T-${i}`, mobil: `KONTAKTX-M-${i}`, anschrift: `KONTAKTX-A-${i}`,
      notfallkontakt: `KONTAKTX-N-${i}`, notfall: `KONTAKTX-NF-${i}`, urlaubshinweis: `NOTIZX-UH-${i}`, kuenftigesFeld: { geheim: `UNBEKANNTX-${i}` },
      kompetenzNachweise: [{ kompetenzId: i % 2 ? "k-x" : "k-y", ab: "2026-01-01", bis: null, zurueckgenommen: null, durch: `HANDELNDX-KN-${i}` }],
      qualifikationen: [...(p.qualifikationen || []), "q-x"],
      qualNachweise: [{ qualId: "q-x", vorhanden: true, ablauf: "2027-01-01", durch: `HANDELNDX-QN-${i}`, notiz: `NOTIZX-QN-${i}`, datei: `DATEIX-${i}.pdf` }],
      rolleVerlauf: [{ rolle: "mitarbeiter", ab: "2020-01-01", durch: `HANDELNDX-RV-${i}` }] }));
    /* Review C-3: nachweispflichtige Qualifikation mit Gültigkeit (nachweisStand liest den Nachweis bis `datei`), Geräteeinweisung an einem
       Betriebsmittel (fehlt bei geraden Personen ⇒ der Name des Betriebsmittels wird gelesen), Betriebsmittel mit Träger und Kennung, alle
       Pakete gebucht und alle Branchenmodule eingeschaltet mit Mitbestimmungsgrundlage (Freitext). */
    m.qualifikationen.push({ id: "q-x", name: "Nachweis X", kurz: "NX", ebene: "betrieb", bezug: "person", gueltigMonate: 12, nachweisPflicht: true });
    m.kompetenzen = [{ id: "k-x", name: "Einweisung X", art: "geraet", betriebsmittelId: "bm-1", pflichtFuer: [D[0]], grundlage: "§ 4", freigabeStelle: "x" }];
    m.betriebsmittel = [{ id: "bm-1", art: "anlage", name: "Anlage 1", kennung: "KENNUNGX-1", grundlage: "GRUNDX-ANLAGE-1", personId: P[0], mindestBesetzung: { [D[0]]: 1 },
      laufzeit: { wochentage: [true, true, true, true, true, true, true], ausnahmen: [] } },
    { id: "bm-2", art: "schluessel", name: "Schlüssel 2", kennung: "KENNUNGX-2", personId: P[1] }];
    m.pakete = ["pflege", "sicherheit", "klinik", "industrie"];
    m.einstellungen.branchenmodule = Object.fromEntries(BRANCHENMODULE.map((x) => [x.id, { an: true, geaendertAm: JETZT, geaendertVon: P[0],
      mitbestimmung: { grundlage: `GRUNDX-BV-${x.id} Betriebsvereinbarung`, bestaetigtAm: JETZT, bestaetigtVon: P[0] } }]));
    /* Review #692 C-3: KI-Steuerung mit Funktionsschaltern und Protokoll (Stempel mit Rolle und Personenkennung, wie ki-steuerung.mjs sie schreibt). */
    const stempel = { am: JETZT, vonRolle: "leitung", vonPerson: P[0] };
    m.einstellungen.kiSteuerung = { ...m.einstellungen.kiSteuerung, funktionen: { F1: { an: true, ...stempel }, F2: { an: false, ...stempel } },
      protokoll: [{ art: "funktion-an", ziel: "F1", wert: true, ...stempel }, { art: "planer-an", ziel: "planer", wert: true, ...stempel }] };
    m.zuschlaege = [{ id: "z-sa", art: "samstag", name: "Samstag", prozent: 10, aktiv: true }, { id: "z-so", art: "sonntag", name: "Sonntag", prozent: 50, aktiv: true }];
    m.erfassung = {}; m.einstempeln = {};
    for (const mon of [OKT, NOV]) for (const p of P) for (const t of ["13", "14", "15"]) {
      m.abweichungen[`${p}|${mon}-${t}`] = D[0];
      m.erfassung[`${p}|${mon}-${t}`] = { start: null, ende: null, bestaetigt: true, grund: "" };
    }
    let x = schritt(abschliessen(m, { monat: OKT, trotzPrueffaellen: true }, HANDELND, new Date("2026-11-02T10:00:00.000Z"), "ma-okt", "2026-11-02"));
    x = exportieren(x, OKT, "le-okt", "2026-11-03T10:00:00.000Z");
    x = schritt(abschliessen(x, { monat: NOV, trotzPrueffaellen: true }, HANDELND, new Date("2026-12-02T10:00:00.000Z"), "ma-nov", "2026-12-02"));
    x = exportieren(x, NOV, "le-nov", "2026-12-03T10:00:00.000Z");
    x = schritt(korrekturBeginnen(x, { monat: NOV, anlass: "fehler", grund: "GRUNDX-Korrektur wegen Krankheit" }, HANDELND,
      new Date("2026-12-04T10:00:00.000Z"), "kb-nov"));
    const sa = (i) => ({ id: `sa-${i}`, status: "offen", von: { personId: P[i], name: `HANDELNDX-SA-${i}`, rolle: "mitarbeiter" }, grund: `GRUNDX-SA-${i}`,
      entschieden: { durch: { personId: P[0], name: "HANDELNDX-ENT", rolle: "leitung" }, wann: JETZT, begruendung: "GRUNDX-ABGELEHNT" } });
    Object.assign(x.erfassung, {
      [`${P[0]}|${NOV}-20`]: { start: "06:00", ende: "17:30", bestaetigt: false, pause: 30, grund: "LANGER_DIENST GRUNDX-ERF-lang", korrigiert: true, selbstauskunft: sa(0) },
      [`${P[1]}|${NOV}-21`]: { start: "06:00", ende: "14:00", bestaetigt: true, grund: "GRUNDX-ERF-frei", korrigiert: true, selbstauskunft: sa(1) },
      [`${P[2]}|${NOV}-22`]: { start: "06:00", ende: "14:00", bestaetigt: false, ungeplant: true, grund: "GRUNDX-ERF-ungeplant" },
      [`${P[3]}|${NOV}-23`]: { start: "22:00", ende: "06:00", bestaetigt: false, grund: "OFFLINE_PRUEFEN GRUNDX-ERF-offline" },
      [`${P[4]}|${YM}-02`]: { start: "06:00", ende: "15:00", bestaetigt: false, grund: "PAUSE_ZU_LANG GRUNDX-ERF-pause" },
      /* Review C-5: Nachtdienst über die Zeitumstellung (25.10.2026, 03:00 → 02:00). */
      [`${P[5]}|${OKT}-25`]: { start: "22:00", ende: "06:00", bestaetigt: false, grund: "ZEITUMSTELLUNG GRUNDX-ERF-zeit" },
    });
    x.einstempeln[`${P[0]}|${NOV}-20`] = { startAm: `${NOV}-20T06:00:00.000Z`, endeAm: `${NOV}-20T17:30:00.000Z`, markierungen: [], notiz: "NOTIZX-STEMPEL" };
    x.abwesenheiten = [{ id: "ab1", personId: P[3], art: "krank", von: `${YM}-07`, bis: `${YM}-09`, notiz: "NOTIZX-AB-krank", grund: "GRUNDX-AB",
      anmerkung: "GRUNDX-AB-anm", nachweis: "NACHWEISX-AB" }, { id: "ab2", personId: P[4], art: "urlaub", von: `${YM}-14`, bis: `${YM}-18`, notiz: "NOTIZX-AB-urlaub" }];
    x.einspruenge = [{ id: "e1", personId: P[5], datum: `${YM}-03`, dienstId: D[0], zeit: "03.12. 10:00", text: "GRUNDX-EINSPRUCH" }];
    x.unterschreitungen = [{ id: "u1", datum: `${YM}-02`, dienstId: D[2], grund: "BEGRUENDETX-Unterschreitung", durch: "HANDELNDX-U", zeit: "02.12. 08:00" }];
    x.bestaetigungen = [{ id: "b1", personId: P[1], datum: `${YM}-05`, dienstId: D[0], aktion: "zuweisen", stufe: "warn", befunde: [{ regel: "ruhezeit", stufe: "warn" }],
      regelIds: ["ruhezeit"], grundArt: "sonstiges", grund: "GRUNDX-BEST", ohneGrund: false, gelesen: false, durch: "HANDELNDX-BEST", durchId: P[0], rolle: "leitung",
      zeit: JETZT, regelstand: null, behoben: null }];
    x.freigaben = { [NOV]: { stand: 1, zeit: "01.11. 10:00", durch: "HANDELNDX-FREIGABE" } };
    /* Tageswünsche der Beschäftigten (weiches Ziel des Planers): an den Faden nur personId, datum, art — Freitext, Kennung des Eintrags und
       Unlesbares nie (FADEN_FORMEN.wuensche). Ein Wunsch im Planmonat und einer im Vormonat (Rückblick der Fairness). */
    x.wuensche = [{ id: "w1", personId: P[2], datum: `${YM}-10`, art: "lieber_nicht", notiz: "NOTIZX-WUNSCH", grund: "GRUNDX-WUNSCH", durch: "HANDELNDX-WUNSCH" },
      { id: "w2", personId: P[6], datum: `${YM}-21`, art: "moechte", notiz: "NOTIZX-WUNSCH-2" }, { id: "w3", personId: P[2], datum: `${NOV}-12`, art: "moechte" },
      { id: "w4", personId: P[7], datum: `${YM}-11`, art: "NOTIZX-ART" }, "NOTIZX-WUNSCH-TEXT"];
    /* Tageszuordnung zum Einsatzbereich und Rotation (Bedarf je Einheit im Planer): an den Faden nur „Person|Tag“ → Kennung bzw. die gerechneten
       Schlüssel der Rotation — ein Eintrag in anderer Form, der Vermerk der Bestätigung und Ziele nie (FADEN_FORMEN.einsatzbereiche/rotationen). */
    x.einsatzbereiche = { [`${P[2]}|${YM}-08`]: x.einheiten[0].id, [`${P[3]}|${YM}-09`]: { einheit: x.einheiten[0].id, notiz: "NOTIZX-EINSATZ" }, "NOTIZX-EINSATZ-SCHLUESSEL": "x" };
    x.rotationen = { [`ro1|${YM}-01`]: { id: "ro1", personId: P[4], art: "zugehoerigkeit", einheitId: x.einheiten[0].id, von: `${YM}-01`, bestaetigt: "2026-11-20", vermerk: "GRUNDX-ROTATION Vermerk der Leitung" },
      [`ro2|${YM}-01`]: { id: "ro2", personId: P[5], art: "ziel", einheitId: x.einheiten[0].id, von: `${YM}-01`, pflicht: true, notiz: "NOTIZX-ZIEL" } };
    x.paketGrundlage = [{ paket: "pflege", datum: "2026-01-01", preis: 1, intervall: "monatlich", von: "HANDELNDX-PG", notiz: "NOTIZX-PAKET" }];
    x.paketZustimmungen = [{ paket: "pflege", datum: "2026-01-01", preis: 1, intervall: "monatlich", von: "HANDELNDX-PZ" }];
    x.einstellungen = { ...x.einstellungen, modulprotokoll: [{ am: JETZT, text: "GRUNDX-MODUL", durch: "HANDELNDX-MODUL" }] };
    Object.assign(x, { nachrichten: [{ id: "n1", text: "NACHRICHTX" }], anfragen: [{ id: "a1", personId: P[0], text: "GRUNDX-ANFRAGE" }],
      krankmeldungen: [{ id: "k1", personId: P[0], notiz: "NOTIZX-KRANK" }], dienstbuch: [{ id: "d1", text: "NOTIZX-DIENSTBUCH", durch: "HANDELNDX-DB" }],
      kontakt: "KONTAKTX-BETRIEB", lohnarten: { mehrarbeit: { nr: "LOHNX-ART" } } });
    return x;
  }
  /** Jede Fundstelle eines Markers (Wert oder Schlüssel) mit Pfad (Listenindex `[]`). */
  const fundstellen = (x, pfad, aus) => {
    if (typeof x === "string") { for (const mk of ALLE) if (x.includes(mk)) aus.push({ pfad, mk }); }
    else if (Array.isArray(x)) x.forEach((e) => fundstellen(e, `${pfad}.[]`, aus));
    else if (x && typeof x === "object")
      for (const [k, v] of Object.entries(x)) {
        for (const mk of ALLE) if (k.includes(mk)) aus.push({ pfad: `${pfad}.<schluessel>`, mk });
        fundstellen(v, `${pfad}.${k}`, aus);
      }
    return aus;
  };
  /** Verstöße im GANZEN Faden: Marker außerhalb ihrer erlaubten Pfade (Struktur) und NIE-Marker im serialisierten Text (JSON, v8.serialize
      als Latin-1 und UTF-16 — v8 schreibt Zeichenketten ein- oder zweibytig). */
  const verstoesseFaden = (b) => {
    const v = fundstellen(b, "", []).map((f) => ({ ...f, pfad: f.pfad.slice(1) }))
      .filter((f) => !(f.mk in ERLAUBT_AN && ERLAUBT_AN[f.mk].test(f.pfad))).map((f) => `${f.mk} @ ${f.pfad}`);
    const roh = v8.serialize(b);
    const texte = [JSON.stringify(b), roh.toString("latin1"), roh.toString("utf16le")];
    for (const mk of NIE) if (texte.some((t) => t.includes(mk))) v.push(`${mk} (serialisiert)`);
    return [...new Set(v)].sort();
  };
  /** Die Projektion bis zu dieser Korrektur (Kopf af9ef42d): die neu geformten Felder unprojiziert, die drei entfernten Felder dabei,
      verschachtelte Personeneinträge unverändert; dazu (Review C-3, Kopf c4630384) die Betriebsmittel unprojiziert und die Einstellungen
      nur ohne Modulprotokoll (Mitbestimmungsgrundlage als Freitext). */
  const altePfadProjektion = (m, b) => ({ ...b, personen: m.personen.map((p) => Object.fromEntries(Object.entries(p).filter(([k]) => ERLAUBT.has(k)))),
    ...Object.fromEntries(["abwesenheiten", ABSCHLUSS_FELD, "erfassung", "unterschreitungen", "einspruenge", "freigaben", "bestaetigungen", "paketGrundlage",
      "paketZustimmungen", "betriebsmittel"].map((f) => [f, m[f]])),
    einstellungen: Object.fromEntries(Object.entries(m.einstellungen).filter(([k]) => k !== "modulprotokoll")) });
  const LAEUFE = [["vorschlag", { freigabe: true }], ["vorschlag", { freigabe: true, aggregate: true }], ["verbessern", {}]];
  const rechne = (bestand, [art, optionen]) => rechnen({ art, bestand, ym: YM, heute: HEUTE, optionen });

  it("Voraussetzungen: der volle Betrieb trägt jedes bisherige Leck (nm, Revisions-Lohnzeilen mit Personalnummer, Freitext-Gründe, Namen)", () => {
    const m = maximalerBetrieb();
    const nov = m[ABSCHLUSS_FELD][NOV];
    expect(nov.korrektur && nov.korrektur.offen).toBe(true);
    expect(nov.revisionen[0].zeilen.length).toBeGreaterThan(0);
    expect(nov.revisionen[0].zeilen.every((z) => /^PNRX-\d+$/.test(z[0]))).toBe(true);           // [Personalnummer, Lohnart, Stunden]
    expect(nov.verlauf.some((e) => /GRUNDX/.test(e.grund || ""))).toBe(true);
    expect(m[ABSCHLUSS_FELD][OKT]).toMatchObject({ abgeschlossen: true, schema: 3 });
    expect(Object.values(m[IST_EINGEFROREN]).some((e) => e && Array.isArray(e.nm) && /^PNRX/.test(e.nm[0]))).toBe(true);
    const voll = verstoesseFaden(m);
    for (const mk of NIE) expect(voll.some((v) => v.startsWith(`${mk} `)), mk).toBe(true);           // jeder Marker ist wirklich im Bestand
  });

  it("NIE-Wächter: im ganzen Faden keine Personalnummer, IBAN, Steuer-ID, SV-Nr., Lohn, Notiz, Freitext-Grund, Kontakt, Name Handelnder; Namen nur an personen[].vorname/nachname", () => {
    const m = maximalerBetrieb();
    const b = projektionFuerFaden(m);
    expect(verstoesseFaden(b)).toEqual([]);
    const erlaubt = fundstellen(b, "", []).map((f) => `${f.mk} @ ${f.pfad.slice(1)}`);
    expect([...new Set(erlaubt)].sort()).toEqual(["BEGRUENDETX @ unterschreitungen.[].grund", "PERSONNAMEX @ personen.[].nachname", "PERSONNAMEX @ personen.[].vorname"]);
    expect(["bestaetigungen", "paketGrundlage", "paketZustimmungen", "einstempeln", "lohnarten", "nachrichten", "anfragen", "krankmeldungen", "dienstbuch", "kontakt"]
      .filter((f) => f in b)).toEqual([]);
    /* Monatsabschluss je Monat nur die gelesenen Schlüssel; Erfassung nur Zeiten und Grund-Kennung. */
    for (const e of Object.values(b[ABSCHLUSS_FELD])) expect(Object.keys(e).every((k) => ABSCHLUSS_FADEN_FELDER.includes(k))).toBe(true);
    expect(b[ABSCHLUSS_FELD][OKT]).toEqual({ abgeschlossen: true, schema: 3, lohnexport: {} });
    expect(Object.values(b.erfassung).every((e) => Object.keys(e).every((k) => ERFASSUNG_FADEN_FELDER.includes(k) || k === "grund"))).toBe(true);
    expect([...new Set(Object.values(b.erfassung).map((e) => e.grund))].sort()).toEqual(["", "LANGER_DIENST", "OFFLINE_PRUEFEN", "PAUSE_ZU_LANG", "ZEITUMSTELLUNG"]);
  });

  it("Mutation: jedes der drei bisherigen Lecks einzeln durchgelassen (nm, monatsabschluss.revisionen, Freitext-Grund) ⇒ rot; ebenso jedes andere Formfeld", () => {
    const m = maximalerBetrieb();
    const b = projektionFuerFaden(m);
    const mit = (f, w = m[f]) => verstoesseFaden({ ...b, [f]: w });
    /* 1. nm (Review B-2) */
    expect(mit(IST_EINGEFROREN)).toEqual(expect.arrayContaining([expect.stringMatching(/^PNRX @ istEingefroren\..*\.nm\.\[\]$/)]));
    /* 2. monatsabschluss.revisionen (Review B-3): nur die Revisionen zurück ⇒ Personalnummer aus den Lohnzeilen */
    const nurRev = Object.fromEntries(Object.entries(b[ABSCHLUSS_FELD]).map(([mon, e]) => [mon, { ...e, revisionen: m[ABSCHLUSS_FELD][mon].revisionen }]));
    expect(mit(ABSCHLUSS_FELD, nurRev)).toEqual(expect.arrayContaining([`PNRX @ monatsabschluss.${NOV}.revisionen.[].zeilen.[].[]`]));
    expect(mit(ABSCHLUSS_FELD)).toEqual(expect.arrayContaining([expect.stringMatching(/^GRUNDX @ monatsabschluss\..*\.verlauf\.\[\]\.grund$/),
      expect.stringMatching(/^HANDELNDX @ monatsabschluss\./)]));
    /* 3. Freitext-Grund: Ist-Erfassung und Abwesenheit unprojiziert */
    expect(mit("erfassung")).toEqual(expect.arrayContaining([expect.stringMatching(/^GRUNDX @ erfassung\..*\.grund$/)]));
    expect(mit("abwesenheiten")).toEqual(expect.arrayContaining(["GRUNDX @ abwesenheiten.[].grund", "NOTIZX @ abwesenheiten.[].notiz", "NACHWEISX @ abwesenheiten.[].nachweis"]));
    /* Jedes Formfeld und jedes entfernte Feld: unprojiziert ⇒ rot (der Wächter ist generisch, nicht auf die drei Fälle zugeschnitten). */
    for (const f of [...Object.keys(FADEN_FORMEN), "bestaetigungen", "paketGrundlage", "paketZustimmungen"]) expect(mit(f).length, f).toBeGreaterThan(0);
    expect(mit("personen", m.personen.map((p) => Object.fromEntries(Object.entries(p).filter(([k]) => ERLAUBT.has(k))))))
      .toEqual(expect.arrayContaining(["HANDELNDX @ personen.[].kompetenzNachweise.[].durch", "NOTIZX @ personen.[].qualNachweise.[].notiz"]));
  });

  it("alles, was die Rechenkette liest, bleibt in der Projektion (tiefe Aufzeichnung ALLER Faden-Felder auf dem alten Pfad); Mutation ⇒ rot", () => {
    const m = maximalerBetrieb();
    const b = projektionFuerFaden(m);
    const alt = altePfadProjektion(m, b);
    /** Gelesene Pfade (nur vorhandene eigene Schlüssel) über alle Faden-Einstiege. */
    const gelesen = new Map();
    const huelle = (o, pfad) => new Proxy(o, {
      get: (t, k, r) => {
        const w = Reflect.get(t, k, r);
        if (typeof k !== "string" || !Object.prototype.hasOwnProperty.call(t, k)) return w;
        const p = [...pfad, k];
        gelesen.set(p.join("\u0000"), p);
        return w && typeof w === "object" ? huelle(w, p) : w;
      },
    });
    for (const lauf of LAEUFE) {
      const c = structuredClone(alt);
      for (const f of Object.keys(c)) if (c[f] && typeof c[f] === "object") c[f] = huelle(c[f], [f]);
      expect(rechne(c, lauf).ok, lauf[0]).toBe(true);
    }
    const fehlt = (ziel) => [...gelesen.values()].filter((p) => {
      let o = ziel;
      for (const k of p) { if (!o || typeof o !== "object" || !Object.prototype.hasOwnProperty.call(o, k)) return true; o = o[k]; }
      return false;
    }).map((p) => p.join("."));
    expect(gelesen.size).toBeGreaterThan(200);
    expect(fehlt(b)).toEqual([]);
    /* Die Aufzeichnung greift in den neu geformten Feldern (sonst bewiese sie nichts). */
    const felder = new Set([...gelesen.values()].map((p) => p[0]));
    for (const f of ["personen", "abwesenheiten", ABSCHLUSS_FELD, "erfassung", "unterschreitungen", "einspruenge", "freigaben", IST_EINGEFROREN])
      expect(felder.has(f), f).toBe(true);
    const imAbschluss = new Set([...gelesen.values()].filter((p) => p[0] === ABSCHLUSS_FELD && p.length > 2).map((p) => p[2]));
    expect([...imAbschluss].filter((k) => !ABSCHLUSS_FADEN_FELDER.includes(k))).toEqual([]);
    expect(imAbschluss.has("abgeschlossen")).toBe(true);
    for (const f of ["bestaetigungen", "paketGrundlage", "paketZustimmungen"]) expect(felder.has(f), f).toBe(false);
    /* Mutation: fehlt ein gelesener Schlüssel in der Projektion (z. B. `abgeschlossen`), schlägt der Wächter an. */
    const ohne = { ...b, [ABSCHLUSS_FELD]: Object.fromEntries(Object.entries(b[ABSCHLUSS_FELD]).map(([mon, e]) => {
      const { abgeschlossen: _x, ...r } = e; void _x; return [mon, r]; })) };
    expect(fehlt(ohne).some((p) => p.startsWith(`${ABSCHLUSS_FELD}.`) && p.endsWith(".abgeschlossen"))).toBe(true);
  });

  it("Ergebnisgleichheit (Vorschlag mit Bericht, mit Aggregaten, Verbessern): voller Betrieb, alter und neuer Pfad byte-gleich; Nachricht kleiner", () => {
    const m = maximalerBetrieb();
    const b = projektionFuerFaden(m);
    const alt = altePfadProjektion(m, b);
    for (const lauf of LAEUFE) {
      const voll = rechne(structuredClone(m), lauf);
      expect(voll.ok, lauf[0]).toBe(true);
      const text = JSON.stringify(voll);
      expect(JSON.stringify(rechne(structuredClone(alt), lauf)), `${lauf[0]} alt`).toBe(text);
      expect(JSON.stringify(rechne(structuredClone(b), lauf)), `${lauf[0]} neu`).toBe(text);
      if (lauf[0] === "vorschlag") expect(voll.ergebnis.planer.status).toBe("ok");
    }
    expect(v8.serialize(b).length).toBeLessThan(v8.serialize(alt).length);
  });

  it("Fingerabdruck v: 3: gleich für vollen Betrieb und Projektion; Monatsabschluss, Erfassung, Unterschreitungen, Einsprüche, Freigaben und Abwesenheits-Freitexte ändern ihn nicht", () => {
    const m = maximalerBetrieb();
    const basis = vorschlagBasis(m, YM);
    expect(vorschlagBasis(projektionFuerFaden(m), YM)).toBe(basis);
    expect(vorschlagBasis({ ...m, [ABSCHLUSS_FELD]: {}, [IST_EINGEFROREN]: {}, erfassung: {}, unterschreitungen: [], einspruenge: [], freigaben: {} }, YM)).toBe(basis);
    const abw = (f) => vorschlagBasis({ ...m, abwesenheiten: m.abwesenheiten.map((a, i) => (i === 0 ? f(a) : a)) }, YM);
    for (const k of PLANER_ABWESENHEIT_OHNE) expect(abw((a) => ({ ...a, [k]: "anders" })), k).toBe(basis);
    expect(abw((a) => ({ ...a, art: "urlaub" }))).not.toBe(basis);
    const durch = structuredClone(m);
    durch.personen[0].kompetenzNachweise[0].durch = "anders";
    expect(vorschlagBasis(durch, YM)).toBe(basis);
  });

  it("Drift: Grund-Kennungen = die Präfixe, nach denen istdaten.mjs fragt; Abwesenheits-Ausschluss = Art.-9-Katalog (sicht.mjs)", () => {
    const t = readFileSync(new URL("../server/lib/istdaten.mjs", import.meta.url), "utf8");
    const gefragt = new Set([...t.matchAll(/grund\.startsWith\("([A-Z_]+)"\)/g)].map((x) => x[1]));
    for (const x of t.matchAll(/\/\^\(([A-Z_|]+)\)\//g)) for (const k of x[1].split("|")) gefragt.add(k);
    expect([...gefragt].sort()).toEqual([...ERFASSUNG_GRUND_KENNUNGEN].sort());
    expect([...PLANER_ABWESENHEIT_OHNE].sort()).toEqual(ART9_FELDER.abwesenheit.map((f) => f.feld).sort());
  });

  describe("7. Folgepunkte des Reviews zu PR #687: feste Feldliste, künftige Felder in durchgereichten Strukturen (C-1), Freitexte C-3", () => {
    /** FADEN_FELDER als feste Liste (C-1): ein neues Faden-Feld macht diese Prüfung rot, bis bewusst entschieden ist, ob es gelesen wird
        und in welcher Form es hinausgeht (FADEN_FORMEN oder unten in DURCHGEREICHT begründet). */
    const FADEN_FELDER_FEST = ["id", "branche", "bundesland", "anker", "zyklus", "personen", "abwesenheiten", "abweichungen", ANGEHEFTET_FELD,
      ABSCHLUSS_FELD, IST_EINGEFROREN, "aufgaben", "bereichsPlan", "betriebsmittel", "dienstarten", "einheiten", "einspruenge", "einstellungen",
      "erfassung", "freigaben", "funktionsbereiche", "kompetenzen", "objekte", "pakete", "postenPlan", "qualifikationen", "sichtEntwuerfe",
      "sichtIstDaten", "standorte", "unterschreitungen", "vorgaben", "zuschlaege", "belegung",
      "wuensche",   // Tageswünsche der Beschäftigten (weiches Ziel des Planers): Positivliste je Eintrag (FADEN_FORMEN.wuensche: personId, datum, art)
      /* Bedarf je Einheit im Planer (engine/planer-einheit.mjs): Die Einheit einer Person am Tag rechnet bereich.mjs aus Tageszuordnung, Rotation
         und Zugehörigkeit. Beide geformt: `einsatzbereiche` nur Einträge „Person|Tag“ → Kennung (FADEN_FORMEN.einsatzbereiche), `rotationen` nur
         die gerechneten Schlüssel je Eintrag, ohne Vermerk und ohne Ziele (FADEN_FORMEN.rotationen, ROTATION_PLANER_FELDER). */
      "einsatzbereiche", "rotationen",
      /* W11 / 4-BP Parität zu MODUL_ZUSATZFELDER (planer-modulfelder.mjs, PR #959): Jedes in modulPlananteil() gehashte Modulfeld muss an den
         Faden gehen, sonst bricht r.basis !== e.basis (HTTP 500 pruefung-fehlgeschlagen). Bereitschaft, Pflegequal und Funktionsplan liest die
         Rechenkette zudem direkt. */
      "pflegeNiveaus", "bereitschaftStufen", "bereitschaft", "funktionsPlan",
      "touren", "tourenPlan", "lagerbereiche", "wellenPlan", "reviere", "revierPlan", "wechselgruppen", "wechselPlan"];
    /** Skalare Faden-Felder (Kennung, Branche, Land, Ankertag): keine Struktur, in der ein künftiges Feld stecken kann. */
    const SKALAR = ["id", "branche", "bundesland", "anker"];
    /** Ein künftiges Feld mit Namens-/Freitextanteil. */
    const KUENFTIG = "KUENFTIGX";
    const SCHICHTMODELL = "schichtmodelle";   // steht für jedes Feld mit „schichtmodell“ im Namen (geht wie vorschlagBasis mit)
    /**
     * Wo ein künftiges Feld NACH der Projektion noch steht — bewusst entschieden und begründet (C-1). Pfade mit `[]` für Listeneinträge und
     * `*` für Schlüssel von Schlüssel-Wert-Tabellen (Person|Tag, Monat, Kennungen). Alles hier geht unverändert (oder nur per Ausschlussliste
     * geformt) an den Faden: Stamm- und Plandaten des Betriebs, deren Struktur die Rechenkette liest (Dienstarten, Einheiten, Qualifikationen,
     * Zyklus, Bestandsplan …). Heute trägt keines dieser Felder einen bekannten Personen- oder Freitextanteil außer den in FADEN_FORMEN
     * geformten. Ein künftiges Feld darin ginge mit — wer eines mit Personen-/Freitextanteil einführt, muss es hier (Begründung) oder in
     * FADEN_FORMEN (Projektion) entscheiden; diese Prüfung zeigt die Stelle. Gemessen (nicht angenommen) auf dem maximal befüllten Betrieb.
     */
    const DURCHGEREICHT = Object.freeze([
      /* Durchgereicht ohne Form (Stamm- und Plandaten; Schlüssel-Wert-Tabellen des Plans; sichtEntwuerfe/sichtIstDaten nur als
         Vorhandensein-Wächter, gespeichert nie vorhanden; jedes Feld mit „schichtmodell“ im Namen wie in vorschlagBasis). */
      "abweichungen", "abweichungen.*", "angeheftet.[]", "aufgaben.[]", "belegung", "belegung.*", "bereichsPlan.[]",
      "bereitschaft.[]", "bereitschaftStufen.[]", "dienstarten.[]",
      "dienstarten.[].mindest", "dienstarten.[].mindestQual", "einheiten.[]", "funktionsPlan.[]", "funktionsbereiche.[]", "kompetenzen.[]",
      "lagerbereiche.[]", "objekte.[]", "pakete.[]", "pflegeNiveaus.[]",
      "postenPlan.[]", "qualifikationen.[]", "revierPlan.[]", "reviere.[]", "schichtmodelle.[]", "sichtEntwuerfe.[]", "sichtIstDaten.[]",
      "standorte.[]", "touren.[]", "tourenPlan.[]", "vorgaben.[]", "wechselPlan.[]", "wechselgruppen.[]", "wellenPlan.[]",
      "zuschlaege.[]", "zyklus", "zyklus.*",
      /* Nur per Ausschlussliste geformt — unbekannte Schlüssel gehen mit: abwesenheiten (PLANER_ABWESENHEIT_OHNE), betriebsmittel
         (BETRIEBSMITTEL_OHNE; Unterstrukturen unverändert), einstellungen (ohne Modulprotokoll, Mitbestimmungsgrundlage als Kennung; sonst
         unverändert — die Rechenkette liest Einstellungen breit), istEingefroren (ohne IST_EINGEFROREN_OHNE), verschachtelte Listen zugelassener
         Personenfelder (ohne PLANER_VERSCHACHTELT_OHNE) und Objekt-Personenfelder (einschraenkungen, verfuegbarkeit: unverändert). */
      "abwesenheiten.[]", "betriebsmittel.[]", "betriebsmittel.[].laufzeit", "betriebsmittel.[].mindestBesetzung", "einstellungen", "einstellungen.*",
      "einstellungen.branchenmodule", "einstellungen.branchenmodule.*", "einstellungen.branchenmodule.*.mitbestimmung", "einstellungen.kiSteuerung",
      "einstellungen.kiSteuerung.betrieb", "einstellungen.kiSteuerung.betriebsratFrage", "einstellungen.kiSteuerung.funktionen",
      "einstellungen.kiSteuerung.funktionen.*", "einstellungen.kiSteuerung.planerSchalter", "einstellungen.kiSteuerung.protokoll.[]",
      "einstellungen.pausen", "einstellungen.quote", "istEingefroren", "istEingefroren.*", "istEingefroren.*.da", "istEingefroren.*.da.*",
      "istEingefroren.*.zs.[]", "personen.[].einschraenkungen", "personen.[].kompetenzNachweise.[]", "personen.[].qualNachweise.[]",
      "personen.[].verfuegbarkeit", "personen.[].zugehoerigkeit.[]",
      /* Kopfebene der Schlüssel-Wert-Tabellen mit Positivliste je Eintrag: ein Eintrag, der KEIN Objekt ist, bleibt unverändert („Unlesbares
         bleibt“, gleiche Wirkung in der Rechenkette) — ein künftiger Text-Eintrag ginge darum mit (offener Punkt, Bericht). */
      "erfassung", "monatsabschluss"]);
    /* Entfernt (Positivliste): Kopfebene der Personen, Einträge von monatsabschluss, erfassung, unterschreitungen, einspruenge, freigaben. */
    /** Normierter Pfad: Listeneintrag `[]`, Schlüssel ohne Namensform (Kennung, Person|Tag, Monat) `*`. */
    const teil = (k) => (/^[a-z][A-Za-z_]*$/.test(k) ? k : "*");
    /** Setzt in JEDES Objekt (auch verschachtelt und in Schlüssel-Wert-Tabellen) `kuenftigX` ein; leere/fehlende Strukturen bekommen einen
        Eintrag, damit jedes Feld eines trägt. Nur für die reine Projektion (es wird damit nicht gerechnet). */
    const mitKuenftigemFeld = (m) => {
      const x = structuredClone(m);
      x[SCHICHTMODELL] = [{ id: "sm-k" }];
      for (const f of [...FADEN_FELDER_FEST.filter((k) => !SKALAR.includes(k)), SCHICHTMODELL]) {
        if (Array.isArray(x[f])) x[f].push({ id: "eintrag-kuenftig" });
        else if (x[f] && typeof x[f] === "object") x[f]["eintrag-kuenftig"] = {};
        else x[f] = [{ id: "eintrag-kuenftig" }];
      }
      const setzen = (o) => {
        if (Array.isArray(o)) o.forEach(setzen);
        else if (o && typeof o === "object") { for (const v of Object.values(o)) setzen(v); o.kuenftigX = `${KUENFTIG}-Name und Freitext`; }
      };
      for (const f of Object.keys(x)) setzen(x[f]);
      return x;
    };
    /** Normierte Pfade (des tragenden Objekts), an denen das künftige Feld steht. */
    const kuenftigAn = (b) => {
      const aus = new Set();
      const gehen = (o, pfad) => {
        if (Array.isArray(o)) o.forEach((e) => gehen(e, [...pfad, "[]"]));
        else if (o && typeof o === "object")
          for (const [k, v] of Object.entries(o)) {
            if (typeof v === "string" && v.startsWith(KUENFTIG)) aus.add(pfad.join("."));
            gehen(v, [...pfad, pfad.length ? teil(k) : k]);
          }
      };
      gehen(b, []);
      /* Kennungen der Branchenmodule sind Schlüssel einer Tabelle (Namensform, daher hier eigens als `*`). */
      return [...new Set([...aus].map((p) => p.replace(/^einstellungen\.branchenmodule\.[a-z]+/, "einstellungen.branchenmodule.*")))].sort();
    };

    it("FADEN_FELDER ist als feste Liste entschieden; Mutation: ein neues Feld ⇒ rot", () => {
      expect([...FADEN_FELDER]).toEqual(FADEN_FELDER_FEST);
      expect([...FADEN_FELDER, "neuesFeld"]).not.toEqual(FADEN_FELDER_FEST);
      /* Jedes Faden-Feld ist skalar, geformt (FADEN_FORMEN) oder durchgereicht (unten geprüft) — keine dritte Art. */
      expect(Object.keys(FADEN_FORMEN).filter((f) => !FADEN_FELDER_FEST.includes(f))).toEqual([]);
    });

    it("künftiges Namens-/Freitextfeld in JEDEM Objekt jedes Faden-Felds: nach der Projektion nur an den begründet durchgereichten Stellen; Mutation ⇒ rot", () => {
      const voll = mitKuenftigemFeld(maximalerBetrieb());
      /* Die Einsetzung greift: jedes nicht skalare Faden-Feld (und ein Schichtmodell-Feld) trägt das künftige Feld im vollen Bestand. */
      const imVollen = new Set(kuenftigAn(voll).map((p) => p.split(".")[0]));
      for (const f of [...FADEN_FELDER_FEST.filter((k) => !SKALAR.includes(k)), SCHICHTMODELL]) expect(imVollen.has(f), f).toBe(true);
      const b = projektionFuerFaden(voll);
      const an = kuenftigAn(b);
      console.log("künftiges Feld nach der Projektion an:", JSON.stringify(an));
      expect(an).toEqual([...DURCHGEREICHT].sort());
      /* Positivlisten entfernen es (Kopfebene der Person, Monatsabschluss, Erfassung, Unterschreitungen, Einsprüche, Freigaben). */
      for (const f of ["personen.[]", `${ABSCHLUSS_FELD}.*`, "erfassung.*", "unterschreitungen.[]", "einspruenge.[]", "freigaben.*"])
        expect(an.includes(f), f).toBe(false);
      /* Mutation: ohne Erweiterung der begründeten Liste (ein Eintrag fehlt) bzw. ohne Projektion (Feld unprojiziert) ⇒ rot. */
      const ungeklaert = (liste, x) => kuenftigAn(x).filter((p) => !liste.includes(p));
      expect(ungeklaert(DURCHGEREICHT, b)).toEqual([]);
      for (const p of DURCHGEREICHT) expect(ungeklaert(DURCHGEREICHT.filter((q) => q !== p), b), p).toEqual([p]);
      expect(ungeklaert(DURCHGEREICHT, { ...b, einspruenge: voll.einspruenge })).toEqual(["einspruenge.[]"]);
      expect(ungeklaert(DURCHGEREICHT, { ...b, erfassung: voll.erfassung })).toEqual(expect.arrayContaining(["erfassung.*", "erfassung.*.selbstauskunft"]));
      expect(ungeklaert(DURCHGEREICHT, { ...b, personen: voll.personen })).toEqual(expect.arrayContaining(["personen.[]"]));
      expect(ungeklaert(DURCHGEREICHT, { ...b, neuesFeld: [{ kuenftigX: `${KUENFTIG}-neu` }] })).toEqual(["neuesFeld.[]"]);
    });

    /** Tiefe Aufzeichnung aller gelesenen Pfade (normiert) über alle Faden-Einstiege auf dem VOLLEN Bestand. */
    const gelesenePfade = (m) => {
      const gelesen = new Set();
      const huelle = (o, pfad) => new Proxy(o, {
        get: (t, k, r) => {
          const w = Reflect.get(t, k, r);
          if (typeof k !== "string" || !Object.prototype.hasOwnProperty.call(t, k)) return w;
          const p = [...pfad, Array.isArray(t) ? "[]" : teil(k)];
          gelesen.add(p.join("."));
          return w && typeof w === "object" ? huelle(w, p) : w;
        },
      });
      const ergebnisse = [];
      for (const lauf of LAEUFE) {
        const c = structuredClone(m);
        for (const f of Object.keys(c)) if (c[f] && typeof c[f] === "object") c[f] = huelle(c[f], [f]);
        const r = rechne(c, lauf);
        expect(r.ok, lauf[0]).toBe(true);
        ergebnisse.push(JSON.stringify(r));
      }
      return { gelesen, ergebnisse };
    };

    it("C-3: Mitbestimmungsgrundlage, Betriebsmittel-Träger und -Kennung liest kein Rechenweg ⇒ projiziert; `qualNachweise[].datei` wird gelesen, aber nie verwendet ⇒ nur als Kennung", () => {
      const m = maximalerBetrieb();
      const { gelesen, ergebnisse } = gelesenePfade(m);
      const g = [...gelesen];
      /* Die Aufzeichnung greift in den betroffenen Strukturen (sonst bewiese sie nichts). */
      for (const p of ["einstellungen.branchenmodule", "betriebsmittel.[].id", "betriebsmittel.[].name", "personen.[].qualNachweise.[].ablauf"])
        expect(gelesen.has(p), p).toBe(true);
      expect(g.filter((p) => /^einstellungen\.branchenmodule\..*\.(grundlage|bestaetigtVon)$/.test(p))).toEqual([]);
      expect(g.filter((p) => /^betriebsmittel\.\[\]\.(personId|kennung)$/.test(p))).toEqual([]);
      /* `datei`: fachpruefung.mjs nachweisStand kopiert ihn in seinen Rückgabewert (gelesen); dessen Leser im Rechenweg (engine/befunde.mjs,
         engine/einsatz.mjs) nutzen nur `stand`/`ablauf` — im Ergebnis steht er nie. Leser in der Oberfläche bekommen den vollen Bestand. */
      expect(gelesen.has("personen.[].qualNachweise.[].datei")).toBe(true);
      for (const t of ergebnisse) expect(/DATEIX|KENNUNGX|GRUNDX/.test(t)).toBe(false);
      /* Projiziert: Grundlage und Dateiname nur als Kennung, Betriebsmittel ohne Träger und Kennung; der Bestand bleibt unverändert. */
      const b = projektionFuerFaden(m);
      expect(b.personen.flatMap((p) => p.qualNachweise.map((n) => n.datei))).toEqual(m.personen.map(() => NACHWEIS_DATEI_HINTERLEGT));
      expect(m.personen[0].qualNachweise[0].datei).toBe("DATEIX-0.pdf");
      /* Mutation: Dateiname unprojiziert ⇒ Nie-Wächter rot. */
      expect(verstoesseFaden({ ...b, personen: b.personen.map((p, i) => ({ ...p, qualNachweise: m.personen[i].qualNachweise.map((n) => ({ ...n, durch: undefined, notiz: undefined })) })) }))
        .toEqual(["DATEIX (serialisiert)", "DATEIX @ personen.[].qualNachweise.[].datei"]);
      /* Byte-gleiches Ergebnis mit vollem Bestand und Projektion (zusätzlich zur Ergebnisgleichheit oben). */
      for (const [i, lauf] of LAEUFE.entries()) expect(JSON.stringify(rechne(structuredClone(b), lauf)), lauf[0]).toBe(ergebnisse[i]);
      /* Fingerabdruck: Projektion = voller Bestand für jede Form des Dateinamens; ein anderer Dateiname verbraucht keinen Vorschlag mehr. */
      const mitDatei = (d) => { const x = structuredClone(m); for (const p of x.personen) p.qualNachweise[0].datei = d; return x; };
      for (const d of ["DATEIX-anders.pdf", " ", "", null, 7, {}]) expect(vorschlagBasis(projektionFuerFaden(mitDatei(d)), YM), String(d)).toBe(vorschlagBasis(mitDatei(d), YM));
      expect(vorschlagBasis(b, YM)).toBe(vorschlagBasis(m, YM));
      expect(vorschlagBasis(mitDatei("DATEIX-anders.pdf"), YM)).toBe(vorschlagBasis(m, YM));
      expect(vorschlagBasis(mitDatei(""), YM)).not.toBe(vorschlagBasis(m, YM));
      for (const e of Object.values(b.einstellungen.branchenmodule)) expect(e.mitbestimmung.grundlage).toBe(MITBESTIMMUNG_GRUNDLAGE_HINTERLEGT);
      expect(b.betriebsmittel.every((x) => BETRIEBSMITTEL_OHNE.every((f) => !(f in x)))).toBe(true);
      expect(b.betriebsmittel.map((x) => x.name)).toEqual(m.betriebsmittel.map((x) => x.name));
      expect(m.betriebsmittel[0].kennung).toBe("KENNUNGX-1");
      expect(m.betriebsmittel[0].grundlage).toBe("GRUNDX-ANLAGE-1");
      expect(b.betriebsmittel[0].grundlage, "WP-19.10: nur die Kennung, nicht der Freitext der Anlagen-Grundlage").toBe("(hinterlegt)");
      expect(b.betriebsmittel[1]).not.toHaveProperty("grundlage");
      expect(Object.values(m.einstellungen.branchenmodule)[0].mitbestimmung.grundlage).toMatch(/^GRUNDX-BV-/);
      expect([...BETRIEBSMITTEL_OHNE]).toEqual(["personId", "kennung"]);
    });

    it("C-3: die Grundlage-Kennung ist für mitbestimmungBestaetigt/modulAktiv gleichwertig — auch wenn die Module wirksam würden (Status „vorlaeufig“)", () => {
      const m = maximalerBetrieb();
      const wirksam = BRANCHENMODULE.map((x) => ({ ...x, status: "vorlaeufig" }));
      const mitGrundlage = (g) => { const x = structuredClone(m); for (const e of Object.values(x.einstellungen.branchenmodule)) e.mitbestimmung.grundlage = g; return x; };
      let aktivMitBestimmung = 0;
      for (const g of [`GRUNDX-BV Betriebsvereinbarung`, "   ", "", null, 7, {}, undefined]) {
        const voll = g === undefined ? (() => { const x = structuredClone(m); for (const e of Object.values(x.einstellungen.branchenmodule)) delete e.mitbestimmung.grundlage; return x; })() : mitGrundlage(g);
        const b = projektionFuerFaden(voll);
        for (const mod of wirksam) {
          const e = voll.einstellungen.branchenmodule[mod.id], eb = b.einstellungen.branchenmodule[mod.id];
          expect(mitbestimmungBestaetigt(eb), `${mod.id} ${String(g)}`).toBe(mitbestimmungBestaetigt(e));
          expect(modulAktiv(b, mod.id, wirksam), `${mod.id} ${String(g)}`).toBe(modulAktiv(voll, mod.id, wirksam));
          if (mod.mitbestimmung && modulAktiv(b, mod.id, wirksam)) aktivMitBestimmung++;
        }
        expect(vorschlagBasis(b, YM), String(g)).toBe(vorschlagBasis(voll, YM));
      }
      expect(aktivMitBestimmung).toBeGreaterThan(0);                                   // die Prüfung erreicht ein wirksames Mitbestimmungsmodul
      /* Mutation: Grundlage ersatzlos entfernt ⇒ modulAktiv weicht ab (deshalb Kennung statt Entfernen). */
      const ohne = projektionFuerFaden(m);
      for (const e of Object.values(ohne.einstellungen.branchenmodule)) delete e.mitbestimmung.grundlage;
      expect(wirksam.filter((x) => x.mitbestimmung).some((x) => modulAktiv(ohne, x.id, wirksam) !== modulAktiv(m, x.id, wirksam))).toBe(true);
      /* Fingerabdruck: der Freitext der Grundlage ändert ihn nicht mehr, leer/nicht leer schon. */
      expect(vorschlagBasis(mitGrundlage("GRUNDX-anders"), YM)).toBe(vorschlagBasis(m, YM));
      expect(vorschlagBasis(mitGrundlage(""), YM)).not.toBe(vorschlagBasis(m, YM));
      /* Ohne Branchenmodule ist die Form der Einstellungen unverändert (nur ohne Modulprotokoll; gleiche Schlüsselfolge). */
      const ohneModule = { a: 1, modulprotokoll: [], b: { c: 2 } };
      expect(JSON.stringify(einstellungenFuerPlaner(ohneModule))).toBe(JSON.stringify({ a: 1, b: { c: 2 } }));
    });

    it("C-5: der Zeitumstellungsfall geht nur als Kennung `ZEITUMSTELLUNG` hinaus (Freitext weg); Ergebnisgleichheit gilt mit ihm (Test oben)", () => {
      const m = maximalerBetrieb();
      const k = Object.keys(m.erfassung).find((x) => /^ZEITUMSTELLUNG /.test(m.erfassung[x].grund || ""));
      expect(k).toBeTruthy();
      expect(k.endsWith("-10-25")).toBe(true);
      expect(projektionFuerFaden(m).erfassung[k]).toEqual({ start: "22:00", ende: "06:00", bestaetigt: false, grund: "ZEITUMSTELLUNG" });
    });
  });
});
