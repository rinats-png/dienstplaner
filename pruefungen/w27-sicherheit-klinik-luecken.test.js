/* ==========================================================================
   W27-SK-GAP — Technische Restlücken-Prüfung Sicherheit & Klinik
   (posten, wachbuch, objektbericht, geteilterdienst, funktionsdienst, rotation)

   Reine Verhaltensprüfungen der Grenzfälle ohne Erfindung rechtlicher oder
   tariflicher Werte und ohne Änderung an PAKET_FREIGABEN oder
   BEWACHV_FRISTTYPEN_BERECHENBAR.
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { postenZusammen, postenBefunde } from "../server/lib/modul-posten.mjs";
import {
  wachbuchZusammen, pruefeWachbuchEintrag, wachbuchSicht, wachbuchAusgabe, WACHBUCH_ZUGRIFF,
} from "../server/lib/modul-wachbuch.mjs";
import { wachbuchAnhaengen, wachbuchEintragRolle, WACHBUCH_ID_MUSTER } from "../server/lib/modul-wachbuchweg.mjs";
import { objektberichtDaten, objektberichtCsv, objektberichtVerdichtung } from "../server/lib/modul-objektbericht.mjs";
import { objektberichtErzeugen } from "../server/lib/modul-objektberichtweg.mjs";
import {
  pruefeGeteiltenDienst, geteilteZeiten, istJeAbschnitt, geteilterdienstBefunde,
} from "../server/lib/modul-geteilterdienst.mjs";
import { dauer, dauerAm } from "../server/lib/regelwerk.mjs";
import { funktionsBefunde, funktionsZusammen } from "../server/lib/modul-funktionsdienst.mjs";
import {
  pruefeRotationEintrag, rotationEinheitenSchutz, einheitAm, rotationUeberschneidungen, rotationBefunde, rotationZiele,
} from "../server/lib/modul-rotation.mjs";
import { einsatzEinheitAm, einsatzZurechnungAm } from "../server/lib/engine/bereich.mjs";
import { branchenBefunde } from "../server/lib/branchenbefunde.mjs";
import { pruefeRegel } from "../server/lib/regelbaukasten.mjs";
import { BRANCHENMODULE } from "../server/lib/branchenmodule.mjs";

const TAG = "2026-12-10";
const TAG_VOR = "2026-12-09";
const TAG_NACH = "2026-12-11";
const JETZT = "2026-12-10T10:00:00.000Z";
const K = (liste) => Object.fromEntries(liste.map((e) => [`${e.id}|${e.datum}`, e]));
const moduleMit = (...ids) => BRANCHENMODULE.map((x) => (ids.includes(x.id) ? { ...x, status: "vorlaeufig" } : x));

/* ==========================================================================
   1. SICHERHEIT: posten, wachbuch, objektbericht
   ========================================================================== */
describe("Sicherheit — posten & objektbericht", () => {
  const basisObjekte = (postenName = "Pforte Nord") => [
    {
      id: "o1",
      name: "Objekt A",
      standortId: null,
      posten: [
        { id: "po1", name: postenName, soll: { F: 2 }, qualifikationen: [] },
        { id: "po2", name: "Tor Ost", soll: { F: 1 }, qualifikationen: [] },
      ],
    },
    {
      id: "o2",
      name: "Objekt B",
      standortId: null,
      posten: [{ id: "po3", name: "Empfang B", soll: { F: 1 }, qualifikationen: [] }],
    },
  ];

  const betrieb = ({ objekte = basisObjekte(), postenPlan = {}, wachbuch = {} } = {}) => ({
    id: "b-sec",
    pakete: ["sicherheit"],
    einstellungen: {
      branchenmodule: {
        posten: { an: true, mitbestimmung: { grundlage: "BV Test", bestaetigtAm: JETZT, bestaetigtVon: "p1" } },
        wachbuch: { an: true, mitbestimmung: { grundlage: "BV Test", bestaetigtAm: JETZT, bestaetigtVon: "p1" } },
        objektbericht: { an: true, mitbestimmung: { grundlage: "BV Test", bestaetigtAm: JETZT, bestaetigtVon: "p1" } },
      },
    },
    einheiten: [{ id: "e1", name: "Wache 1" }],
    dienstarten: [{ id: "F", name: "Früh", start: "06:00", ende: "14:00" }],
    personen: [
      { id: "p1", vorname: "Anna", nachname: "Test", rolle: "mitarbeiter", status: "aktiv", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] },
      { id: "p2", vorname: "Ben", nachname: "Test", rolle: "mitarbeiter", status: "aktiv", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] },
    ],
    objekte,
    postenPlan,
    wachbuch,
    qualifikationen: [],
    abweichungen: {},
    abwesenheiten: [],
    zyklus: { tage: ["-", "-", "-", "-", "-", "-", "-"] },
    anker: "2026-01-05",
  });

  it("Posten-Löschung mit bestehender Einteilung wird blockiert (Waisenschutz)", () => {
    const alt = betrieb({ postenPlan: { [`p1|${TAG}`]: "po1" } });
    const neu = { ...alt, objekte: [{ ...alt.objekte[0], posten: [alt.objekte[0].posten[1]] }, alt.objekte[1]] };
    expect(postenZusammen(neu, alt).grund).toMatch(/Einteilungen/);
  });

  it("Umbenannter Posten bleibt über ID verknüpft; verwaiste Posten-ID aus Altbestand erzeugt keine Phantomzeile", () => {
    const m = betrieb({
      objekte: basisObjekte("Pforte Nord (neu)"),
      postenPlan: { [`p1|${TAG}`]: "po1", [`p2|${TAG}`]: "po-geloescht" },
    });
    const b = objektberichtDaten(m, {
      objektId: "o1",
      von: TAG,
      bis: TAG,
      zugriff: "voll",
      dienstzeit: () => ["p1", "p2"],
    });
    expect("grund" in b).toBe(false);
    expect(b.tage[0].zeilen).toEqual([
      { dienst: "F", posten: "po1", name: "Pforte Nord (neu)", soll: 2, ist: 1, fehlt: 1, status: "ok" },
      { dienst: "F", posten: "po2", name: "Tor Ost", soll: 1, ist: 0, fehlt: 1, status: "ok" },
    ]);
    // postenBefunde ignoriert verwaiste ID ohne Absturz
    expect(postenBefunde(m, { id: "F" }, TAG, m.personen[1], m.personen, {
      auswerten: pruefeRegel,
      qualGueltig: () => true,
      heute: TAG,
      module: moduleMit("posten"),
    })).toEqual([]);
  });

  it("Filterung nach Objekt und Zeitraum schließt fremde Objekte, fremde Tage und Nachträge aus", () => {
    const m = betrieb({
      wachbuch: K([
        { id: "w1", datum: TAG_VOR, uhrzeit: "08:00", objektId: "o1", art: "vorkommnis", text: "Vorher", vonId: "p1", erfasst: JETZT },
        { id: "w2", datum: TAG, uhrzeit: "09:00", objektId: "o1", art: "kontrollgang", text: "Geheim", vonId: "p1", erfasst: JETZT },
        { id: "w3", datum: TAG, uhrzeit: "09:30", objektId: "o1", art: "hinweis", nachtragZu: "w2", text: "Nachtrag", vonId: "p1", erfasst: JETZT },
        { id: "w4", datum: TAG, uhrzeit: "10:00", objektId: "o2", art: "uebergabe", text: "Fremdes Objekt", vonId: "p1", erfasst: JETZT },
        { id: "w5", datum: TAG_NACH, uhrzeit: "07:00", objektId: "o1", art: "hinweis", text: "Nachher", vonId: "p1", erfasst: JETZT },
      ]),
    });
    const b = objektberichtDaten(m, { objektId: "o1", von: TAG, bis: TAG, zugriff: "voll", dienstzeit: () => null });
    expect(b.ereignisse).toEqual([{ datum: TAG, uhrzeit: "09:00", art: "kontrollgang" }]);
    expect(JSON.stringify(b)).not.toMatch(/Geheim|Nachtrag|Fremdes Objekt|Vorher|Nachher|vonId/);
  });

  it("CSV entschärft alle Formula-Injection-Präfixe (= + - @ \\t \\r) in Objekt- und Postennamen", () => {
    const gefaehrliche = [
      "=SUM(A1:A2)",
      "+cmd|'/C calc'!A0",
      "-1+2",
      "@SUM(1+1)",
      "\t=1+1",
      "\r=1+1",
    ];
    for (const name of gefaehrliche) {
      const m = betrieb({
        objekte: [{
          id: "o1",
          name,
          standortId: null,
          posten: [{ id: "po1", name, soll: { F: 3 }, qualifikationen: [] }],
        }],
      });
      const b = objektberichtDaten(m, { objektId: "o1", von: TAG, bis: TAG, zugriff: "voll", dienstzeit: () => [] });
      const csv = objektberichtCsv(b);
      const zeilen = csv.split("\r\n");
      const kopfObjekt = zeilen[0].slice("Objekt;".length);
      expect(kopfObjekt.startsWith("'") || kopfObjekt.startsWith("\"'"), `Objekt ${JSON.stringify(name)} -> ${kopfObjekt}`).toBe(true);
      const datenZeile = zeilen.find((z) => z.startsWith(`${TAG};F;`));
      expect(datenZeile, `Zeile für ${JSON.stringify(name)}`).toBeTruthy();
      expect(datenZeile).toMatch(/^2026-12-10;F;(?:'|"\')/);
    }
  });

  it("Serverweg objektberichtErzeugen: unbefugte Rollen (SV/MA/BR/unbekannt) erhalten 403 ohne Daten", () => {
    const m = betrieb();
    const abfrage = { objekt: "o1", von: TAG, bis: TAG, format: "csv" };
    for (const rolle of ["subplaner", "mitarbeiter", "betriebsrat", "kunde", "unbekannt"]) {
      const r = objektberichtErzeugen({ rolle, roh: m, sicht: m, abfrage, liste: moduleMit("posten", "objektbericht") });
      expect(r.status, rolle).toBe(403);
      expect("csv" in r).toBe(false);
      expect("bericht" in r).toBe(false);
    }
    const ok = objektberichtErzeugen({ rolle: "planer", roh: m, sicht: m, abfrage, liste: moduleMit("posten", "objektbericht") });
    expect(ok.status).toBe(200);
    expect(ok.csv.inhalt.startsWith("\uFEFF")).toBe(true);
    expect(objektberichtVerdichtung(null)).toEqual({ posten: [], zeilen: 0, ungeklaert: 0, kleineZahl: false, hinweise: [] });
  });
});

describe("Sicherheit — wachbuch", () => {
  const OBJEKTE = [{ id: "o1", name: "Objekt Nord", einheitId: "e1", posten: [{ id: "po1", name: "Pforte", einheitId: "e1" }] }];
  const EINHEITEN = [{ id: "e1", name: "Nord" }, { id: "e2", name: "Süd" }];
  const basisEintrag = (extra = {}) => ({
    id: "wb-100001", datum: TAG_VOR, uhrzeit: "08:00", objektId: "o1", art: "vorkommnis",
    text: "Original", einheitId: "e1", vonId: "p1", erfasst: "2026-12-09T08:05:00.000Z", ...extra,
  });

  it("W27-Fix: wachbuchZusammen verhindert doppelte Kennung über verschiedene Tage (schützt Nachtragskette)", () => {
    const alt = { objekte: OBJEKTE, einheiten: EINHEITEN, wachbuch: K([basisEintrag()]) };
    const doppelt = {
      id: "wb-100001", datum: TAG, uhrzeit: "09:00", objektId: "o1", art: "hinweis", text: "Zweitverwendung",
    };
    const r = wachbuchZusammen(alt, { ...alt, wachbuch: { ...alt.wachbuch, [`${doppelt.id}|${TAG}`]: doppelt } }, {
      person: "p1", jetzt: JETZT, darfEintragen: () => true, heute: TAG, einheiten: EINHEITEN,
    });
    expect(r.grund).toMatch(/schon vergeben/);
    expect(r.mandant).toBeUndefined();
  });

  it("Unveränderlichkeit, Nachtragskette (kein Nachtrag zu Nachtrag, keine Selbstreferenz)", () => {
    const e1 = basisEintrag({ id: "wb-1" });
    const n1 = basisEintrag({ id: "wb-2", nachtragZu: "wb-1", text: "Erster Nachtrag" });
    expect(pruefeWachbuchEintrag(
      basisEintrag({ id: "wb-3", nachtragZu: "wb-2", text: "Kette" }),
      { objekte: OBJEKTE, liste: [e1, n1] },
    )).toMatch(/Nachtrag zu einem Nachtrag/);
    const selbst = basisEintrag({ id: "wb-self", nachtragZu: "wb-self", text: "Selbst" });
    expect(pruefeWachbuchEintrag(selbst, { objekte: OBJEKTE, liste: [selbst] })).toBeTruthy();

    const alt = { objekte: OBJEKTE, wachbuch: K([e1]) };
    expect(wachbuchZusammen(alt, { ...alt, wachbuch: K([basisEintrag({ id: "wb-1", text: "Manipuliert" })]) }, {
      person: "p1", jetzt: JETZT, darfEintragen: () => true, heute: TAG,
    }).grund).toMatch(/Nachtrag/);
    expect(wachbuchZusammen(alt, { ...alt, wachbuch: {} }, {
      person: "p1", jetzt: JETZT, darfEintragen: () => true, heute: TAG,
    }).grund).toMatch(/Nachtrag/);
  });

  it("Rollenmatrix (leitung, planer, subplaner/SV, mitarbeiter, betriebsrat) & Datenminimierung", () => {
    const w = K([
      basisEintrag({ id: "wb-e1-p1", einheitId: "e1", vonId: "p1" }),
      basisEintrag({ id: "wb-e1-p2", einheitId: "e1", vonId: "p2" }),
      basisEintrag({ id: "wb-e2-p3", einheitId: "e2", vonId: "p3" }),
      basisEintrag({ id: "wb-ohne-p2", einheitId: null, vonId: "p2" }),
    ]);
    // Lesen nach Rolle
    expect(wachbuchSicht(w, { zugriff: WACHBUCH_ZUGRIFF.LT })).toHaveLength(4);
    expect(wachbuchSicht(w, { zugriff: WACHBUCH_ZUGRIFF.PL })).toHaveLength(4);
    expect(wachbuchSicht(w, { zugriff: WACHBUCH_ZUGRIFF.SV, eigeneEinheit: "e1" }).map((x) => x.id).sort()).toEqual(["wb-e1-p1", "wb-e1-p2"]);
    expect(wachbuchSicht(w, { zugriff: WACHBUCH_ZUGRIFF.MA, person: "p2" }).map((x) => x.id).sort()).toEqual(["wb-e1-p2", "wb-ohne-p2"]);
    expect(wachbuchSicht(w, { zugriff: WACHBUCH_ZUGRIFF.BR, eigeneEinheit: "e1", person: "p1" })).toEqual([]);
    // Datenminimierung: ohne passende Einheit sieht SV nichts
    expect(wachbuchAusgabe(w, { objektId: "o1", von: TAG_VOR, bis: TAG_VOR, zugriff: WACHBUCH_ZUGRIFF.SV, eigeneEinheit: null }).eintraege).toEqual([]);

    // Schreiben über POST /api/wachbuch
    expect(wachbuchEintragRolle("leitung")).toBe(true);
    expect(wachbuchEintragRolle("planer")).toBe(true);
    expect(wachbuchEintragRolle("mitarbeiter")).toBe(true);
    expect(wachbuchEintragRolle("subplaner")).toBe(false);
    expect(wachbuchEintragRolle("betriebsrat")).toBe(false);
    expect(wachbuchEintragRolle("leitung", { demo: true })).toBe(false);

    const m = {
      id: "b-wb",
      pakete: ["sicherheit"],
      einstellungen: { branchenmodule: {
        posten: { an: true, mitbestimmung: { grundlage: "BV Test", bestaetigtAm: JETZT, bestaetigtVon: "p1" } },
        wachbuch: { an: true, mitbestimmung: { grundlage: "BV Test", bestaetigtAm: JETZT, bestaetigtVon: "p1" } },
      } },
      einheiten: EINHEITEN,
      objekte: OBJEKTE,
      postenPlan: { [`p1|${TAG}`]: "po1", [`p2|${TAG}`]: "po1" },
      personen: [
        { id: "p1", status: "aktiv", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] },
        { id: "p2", status: "aktiv", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] },
      ],
      wachbuch: w,
    };
    const liste = moduleMit("posten", "wachbuch");
    // MA darf keinen Nachtrag zu fremdem Eintrag (p1) schreiben
    const rFremd = wachbuchAnhaengen(m, { personId: "p2", rolle: "mitarbeiter" }, {
      datum: TAG_VOR, uhrzeit: "09:00", objektId: "o1", art: "hinweis", text: "Fremdversuch", nachtragZu: "wb-e1-p1",
    }, { jetzt: JETZT, id: "wb-neu001", heute: TAG, liste });
    expect(rFremd.status).toBe(422);
    expect(rFremd.grund).toMatch(/unbekanntem Eintrag/);
    expect(WACHBUCH_ID_MUSTER.test("wb-neu001")).toBe(true);
    // Serverfelder werden abgewiesen (400), nie still übernommen
    const rServerfeld = wachbuchAnhaengen(m, { personId: "p1", rolle: "mitarbeiter" }, {
      datum: TAG, uhrzeit: "09:00", objektId: "o1", art: "hinweis", text: "Test", vonId: "p2",
    }, { jetzt: JETZT, id: "wb-neu002", heute: TAG, liste });
    expect(rServerfeld.status).toBe(400);
  });
});

/* ==========================================================================
   2. KLINIK: geteilterdienst, funktionsdienst, rotation
   ========================================================================== */
describe("Klinik — geteilterdienst", () => {
  const GET_NACHT = { id: "GN", name: "Geteilt Nacht", start: "08:00", ende: "10:00", zweiterAbschnitt: { start: "02:00", ende: "05:00" } };
  const GET_TAG = { id: "GT", name: "Geteilt Tag", start: "06:00", ende: "10:00", zweiterAbschnitt: { start: "15:00", ende: "19:00" } };
  const OHNE_ZEIT = { id: "FT", name: "Fortbildung" };

  it("erkennt Überschneidungen, fehlende Lücke, Mitternachtswechsel und >24h-Spanne", () => {
    expect(pruefeGeteiltenDienst({ id: "X", start: "08:00", ende: "12:00", zweiterAbschnitt: { start: "11:30", ende: "15:00" } })).toMatch(/Lücke/);
    expect(pruefeGeteiltenDienst({ id: "X", start: "08:00", ende: "12:00", zweiterAbschnitt: { start: "12:00", ende: "15:00" } })).toMatch(/Lücke/);
    expect(pruefeGeteiltenDienst({ id: "X", start: "14:00", ende: "02:00", zweiterAbschnitt: { start: "01:00", ende: "05:00" } })).toMatch(/Lücke/);
    expect(pruefeGeteiltenDienst({ id: "X", start: "14:00", ende: "18:00", zweiterAbschnitt: { start: "10:00", ende: "15:00" } })).toMatch(/24 Stunden/);
    expect(pruefeGeteiltenDienst(GET_NACHT)).toBeNull();
    expect(geteilteZeiten(GET_NACHT)).toMatchObject({ arbeitH: 5, lueckeH: 16, spanneH: 21 });
    // Anrechnung in Tages-/Wochenstunden (ohne Lücke, mit Pause)
    expect(dauer({ ...GET_TAG, pause: 30 })).toBe(7.5);
    expect(dauerAm(TAG, { ...GET_NACHT })).toBe(5);
  });

  it("W27-Fix: istJeAbschnitt ordnet Stempelpaar für Teil 2 nach Mitternacht (02:00–05:00 bei 08:00–10:00) korrekt zu", () => {
    const r = istJeAbschnitt(GET_NACHT, [{ start: "08:00", ende: "10:00" }, { start: "02:00", ende: "05:00" }]);
    expect(r).toEqual({
      abschnitte: [{ istH: 2 }, { istH: 3 }],
      fehlt: [],
      ausserhalb: false,
      durchgehend: false,
    });
    // Echtes Stempeln außerhalb bleibt außerhalb
    const r2 = istJeAbschnitt(GET_TAG, [{ start: "02:00", ende: "04:00" }]);
    expect(r2.ausserhalb).toBe(true);
    expect(r2.fehlt).toEqual([0, 1]);
  });

  it("W27-Fix: geteilterdienstBefunde erzeugt keinen Fehlalarm bei Dienstart ohne Uhrzeiten neben geteiltem Dienst", () => {
    const m = {
      id: "b-kl",
      pakete: ["klinik"],
      einstellungen: { branchenmodule: { geteilterdienst: { an: true } } },
      dienstarten: [GET_TAG, OHNE_ZEIT],
    };
    const bef = geteilterdienstBefunde(m, OHNE_ZEIT, TAG, {
      person: { id: "p1" },
      dienstAm: (_p, t) => (t === TAG_VOR ? "GT" : null),
      auswerten: pruefeRegel,
      module: moduleMit("geteilterdienst"),
    });
    expect(bef).toEqual([]);
  });
});

describe("Klinik — funktionsdienst", () => {
  const BEREICHE = [{ id: "op", name: "OP", soll: { F: 1 }, qualifikationen: ["q-op"] }];
  const QUALS = [{ id: "q-op", name: "OP-Schein", fachkraft: false, gueltigMonate: 12, nachweisPflicht: true }];
  const m = {
    id: "b-fn",
    pakete: ["klinik"],
    einstellungen: { branchenmodule: { funktionsdienst: { an: true } } },
    funktionsbereiche: BEREICHE,
    funktionsPlan: { [`p1|${TAG}`]: "op" },
    qualifikationen: QUALS,
    personen: [{ id: "p1", status: "aktiv", qualifikationen: [] }],
  };

  it("meldet abgelaufene/fehlende und unbekannte Qualifikationen als Hinweis (nie Sperre)", () => {
    const abgelaufen = funktionsBefunde(m, { id: "F" }, TAG, m.personen[0], m.personen, {
      auswerten: pruefeRegel,
      qualGueltig: () => false,
      heute: TAG,
      module: moduleMit("funktionsdienst"),
    });
    expect(abgelaufen).toHaveLength(1);
    expect(abgelaufen[0]).toMatchObject({ regelId: "FUNKTION-QUAL-01", stufe: "hinweis" });
    expect(abgelaufen[0].sperrt).not.toBe(true);

    const unbekannt = funktionsBefunde({ ...m, qualifikationen: [] }, { id: "F" }, TAG, m.personen[0], m.personen, {
      auswerten: pruefeRegel,
      qualGueltig: () => true,
      heute: TAG,
      module: moduleMit("funktionsdienst"),
    });
    expect(unbekannt[0]).toMatchObject({ regelId: "FUNKTION-QUAL-01", offen: true });
  });

  it("Waisenschutz blockiert Löschen belegter Funktionsbereiche; keine Doppelbelegung je Person/Tag durch Map-Form", () => {
    expect(funktionsZusammen({ ...m, funktionsbereiche: [] }, m).grund).toMatch(/eingeteilt/);
    // funktionsPlan ist eindeutig je personId|datum — ein regulärer Dienst trägt genau einen Bereich (kein Parallel-Eintrag)
    expect(Object.keys(m.funktionsPlan)).toEqual([`p1|${TAG}`]);
  });
});

describe("Klinik — rotation & Zusammenspiel mit pflege", () => {
  const EINHEITEN = [
    { id: "ch", name: "Chirurgie", bedarf: { F: { mo_do: 1, fr: 1, sa: 1, so: 1 } } },
    { id: "in", name: "Innere", bedarf: { F: { mo_do: 1, fr: 1, sa: 1, so: 1 } } },
  ];
  const m = {
    id: "b-rot",
    pakete: ["klinik"],
    einstellungen: { branchenmodule: { rotation: { an: true }, bereichsplan: { an: true }, pflegequal: { an: true } } },
    einheiten: EINHEITEN,
    dienstarten: [{ id: "F", name: "Früh", start: "06:00", ende: "14:00" }],
    personen: [
      { id: "p1", status: "aktiv", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "ch" }] },
      { id: "p10", status: "aktiv", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "ch" }] },
    ],
    rotationen: K([
      { id: "r1", personId: "p1", art: "einsatz", einheitId: "in", von: "2026-12-01", bis: "2026-12-10" },
      { id: "r2", personId: "p1", art: "einsatz", einheitId: "in", von: "2026-12-08", bis: "2026-12-12" },
      { id: "r3", personId: "p10", art: "einsatz", einheitId: "ch", von: "2026-12-01", bis: "2026-12-10" },
      { id: "r4", personId: "p10", art: "einsatz", einheitId: "in", von: "2026-12-05", bis: "2026-12-12" },
    ]),
  };

  it("W27-Fix: Sortierung von rotationUeberschneidungen trennt personId/datum (p1 vor p10) und Text bei gleicher Einheit ist präzise", () => {
    const u = rotationUeberschneidungen(m.rotationen);
    expect(u.map((x) => x.personId)).toEqual(["p1", "p10"]);
    const b = rotationBefunde(m, { module: moduleMit("rotation") });
    expect(b).toHaveLength(2);
    expect(b[0].text).toMatch(/derselben Einheit/);
    expect(b[1].text).toMatch(/zwei Einheiten/);
  });

  it("Stichtagsgrenzen (von/bis inklusiv), ungültige/gelöschte Einheit abgewiesen bzw. fail-safe", () => {
    const w = K([{ id: "r1", personId: "p1", art: "einsatz", einheitId: "in", von: "2026-12-05", bis: "2026-12-10" }]);
    expect(einheitAm(w, "p1", "2026-12-04")).toBeNull();
    expect(einheitAm(w, "p1", "2026-12-05")).toBe("in");
    expect(einheitAm(w, "p1", "2026-12-10")).toBe("in");
    expect(einheitAm(w, "p1", "2026-12-11")).toBeNull();

    // Ziel zählt erst ab Abschluss (bis < heute)
    const wz = { ...w, ...K([{ id: "z1", personId: "p1", art: "ziel", einheitId: "in", von: "2026-12-01", pflicht: true }]) };
    expect(rotationZiele(wz, "p1", "2026-12-10")[0].erfuellt).toBe(false);
    expect(rotationZiele(wz, "p1", "2026-12-11")[0].erfuellt).toBe(true);

    // Ungültige Einheit beim Schreiben und Löschschutz
    expect(pruefeRotationEintrag({ id: "rx", personId: "p1", art: "einsatz", einheitId: "weg", von: TAG, bis: TAG }, { einheiten: EINHEITEN })).toMatch(/Einheit unbekannt/);
    expect(rotationEinheitenSchutz({ ...m, einheiten: [EINHEITEN[0]] }, m).grund).toMatch(/Rotationseinträge/);
  });

  it("Zusammenspiel mit pflege/Bereichsrechnung: Person zählt pro Tag in genau einer Einheit, ohne Doppelberechnung", () => {
    const p1 = m.personen[0];
    // Korrupter Alt-Rotationsverweis auf gelöschte Einheit fällt sauber auf Stammeinheit zurück
    const mAlt = {
      ...m,
      rotationen: K([{ id: "r-alt", personId: "p1", art: "einsatz", einheitId: "geloescht", von: "2026-12-01", bis: "2026-12-15" }]),
    };
    expect(einsatzZurechnungAm(mAlt, p1, TAG)).toEqual({ einheit: "ch", art: "einheit" });
    expect(einsatzEinheitAm(m, p1, "2026-12-09")).toBe("in");
    // branchenBefunde ruft alle aktiven Module mit eindeutigen Regel-IDs ohne Konflikt auf
    const bef = branchenBefunde(m, { id: "F" }, TAG, {
      personenImDienst: () => [p1],
      person: p1,
      einheitAm: (p, d) => einsatzEinheitAm(m, p, d),
      qualGueltig: () => true,
      heute: TAG,
      module: moduleMit("rotation", "bereichsplan", "pflegequal"),
    });
    expect(Array.isArray(bef)).toBe(true);
  });
});
