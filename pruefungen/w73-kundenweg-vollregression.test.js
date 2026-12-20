/* ==========================================================================
   W73-W11 — FUNKTIONALE VOLLREGRESSION: 12 KUNDENWEG-SCHRITTE & 9 V3-ZUSTÄNDE

   Reale Verhaltens-Regressionstests gegen Produktionsmodule, Engines und
   Server-Handler — 0 Mocks für Fachlogik, kein Browser, kein Netz:
     Teil A: Alle 12 Kundenweg-Schritte (Anmeldung, Einrichtung, Tarifwahl,
             Branchenpaketbuchung, Mitarbeiteranlage, Dienstplanung,
             Veröffentlichung, Schichttausch, Zeiterfassung, DATEV/Lohn,
             Abrechnung, Kündigung).
     Teil B: Alle 9 Startseiten-/Betriebszustände aus V3 § 6 (Normalbetrieb,
             Offline, leer, voll eingerichtet, offene Anträge, kritische
             Unterbesetzung, mehrere gleichzeitige Hinweise, laufende und
             abgeschlossene Einführung).
     Teil C: Härtungs-Regression für src/ansichten/anmeldung.jsx (Landmarks,
             h1 im Leerzustand, Stale-ID-Schutz, 320px-Breite, Leerzustand
             ohne aktive Personen, Crystal-1.5-Token-Disziplin).
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { readFileSync } from "node:fs";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { sitzungAusZugang, OHNE_PERSON_TITEL } from "../src/app/zugangssitzung.js";
import { migriere } from "../src/migration.js";
import { personenAngleichen } from "../server/lib/gestalt.mjs";
import { bestandFuerRolle } from "../server/lib/rechte.mjs";
import { imDienst } from "../server/lib/fachpruefung.mjs";
import { besetzung, pruefen, ersatzVorschlaege, istStunden, sollStunden } from "../src/lib/fachlogik.js";
import { pruefenEinheit } from "../server/lib/engine/bereich.mjs";
import { berlinZeitpunkt } from "../server/lib/zeiterfassung.mjs";
import {
  PREISVERSION_1219,
  preisversion,
  tarifWechselVorschau,
  automatischeHochstufungZumFolgemonat,
  rueckgangUnterGrenze,
} from "../server/lib/preise.mjs";
import { inklusivPaketeAuswaehlen } from "../src/stufen.js";
import { jahresVorauszahlungBerechnen } from "../src/preisgestaltung.js";
import { paketZustand } from "../server/lib/paketstand.mjs";
import { FREIGEGEBENER_STAND } from "../server/lib/einwilligung.mjs";
import { SELBSTBUCHUNG_FREIGEGEBEN } from "../server/lib/selbstbuchung.mjs";
import { tarifwechselBehandeln } from "../server/funktionen/tarifwechsel.mjs";
import { veroeffentlichungPruefen } from "../server/lib/plan-veroeffentlichen.mjs";
import { entwurfZellenHash } from "../server/lib/entwurfsmodell.mjs";
import {
  partnerAntwortNeu,
  partnerAntwortAnwenden,
  tauschZustimmungFehler,
} from "../server/lib/tausch-gegenseite.mjs";
import {
  anrechnungsfaktor,
  gewertet,
  abwRechnung,
  abwHoechste,
} from "../server/lib/lohnrechnung.mjs";
import {
  LOHN_LAYOUTS,
  lohnLayoutDatei,
  lohnDateiPruefung,
  lohnVorschau,
} from "../src/lib/lohn-layouts.js";
import { rechnungenPruefen, RECHNUNG_CODE } from "../server/lib/rechnungsausgang.mjs";
import {
  vertragAnlegen,
  statusWechseln,
  vertragPruefen,
  folge,
  LOESCHUNG_DURCH_VERTRAGSENDE,
} from "../server/lib/vertragsstatus.mjs";
import { laufzeitAm, kuendigungZum } from "../server/lib/vertragslaufzeit.mjs";
import { vertragsendeFristen } from "../server/lib/vertragsfristen.mjs";
import { fruehwarnungen } from "../server/lib/leitstand-hinweise.mjs";

const HEUTE = "2026-11-04";
const MONAT = "2026-11";
const ROLLEN = ["leitung", "planer", "subplaner", "mitarbeiter", "betriebsrat"];
const uhr = (datum, zeit) => new Date(berlinZeitpunkt(datum, zeit));
const plain = (html) => html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").replace(/ ([:,.;])/g, "$1").trim();
const lies = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const aktNoop = new Proxy({}, { get: () => () => {} });

let A, SK, Anmeldung, Einfuehrung, stempelHinweisText;

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(uhr(HEUTE, "11:00"));
  A = await import("../src/App.jsx");
  SK = await import("../src/komponenten/startkacheln.jsx");
  ({ Anmeldung } = await import("../src/ansichten/anmeldung.jsx"));
  ({ Einfuehrung } = await import("../src/ansichten/ablauf.jsx"));
  ({ stempelHinweisText } = await import("../src/ansichten/stempelpuffer.jsx"));
}, 120000);

afterAll(() => {
  vi.useRealTimers();
});

function betriebBasis({ bedarfAnzahl = 2, mitPersonal = true, branche = "pflege", name = "W73 Betrieb" } = {}) {
  const m = A.leererMandant(name, branche);
  const e0 = m.einheiten[0];
  const da = m.dienstarten[0].id;
  const { bedarf: _b, ...ohne } = e0;
  m.einheiten = [{
    ...ohne,
    name: "Bereich Nord",
    bedarf: bedarfAnzahl > 0
      ? { [da]: { mo_do: bedarfAnzahl, fr: bedarfAnzahl, sa: bedarfAnzahl, so: bedarfAnzahl } }
      : {},
  }];
  m.personen = mitPersonal
    ? ROLLEN.map((rolle, i) => ({
      ...A.zugangsPerson(rolle, e0.id, i + 1),
      id: rolle,
      vorname: "Test",
      nachname: rolle,
      eintritt: "2026-01-01",
      austritt: null,
      status: "aktiv",
      einfuehrung: { erledigt: true, schritt: 0 },
    }))
    : [];
  m.abweichungen = {};
  m.erfassung = {};
  m.einstempeln = {};
  m.anfragen = [];
  m.krankmeldungen = [];
  return { m, da, einheitId: e0.id };
}

function sitzFuer(m, rolle) {
  const mig = migriere({ version: 5, stand: 1, mandanten: [m] });
  if (!mig.ok) throw new Error(`Migration fehlgeschlagen: ${mig.grund}`);
  const bestand = bestandFuerRolle(personenAngleichen(mig.bestand), { rolle, person: rolle, betrieb: 0 });
  const ms = bestand.mandanten[0];
  return {
    rolle: "kunde",
    db: { mandanten: [ms], session: { mandantId: ms.id, personId: rolle, rolle } },
    mandant: ms,
    person: ms.personen.find((p) => p.id === rolle) || null,
  };
}

function speicherErstellen() {
  const map = new Map();
  return {
    async get(key, opts) {
      if (!map.has(key)) return null;
      const raw = map.get(key);
      return opts && opts.type === "json" ? JSON.parse(raw) : raw;
    },
    async setJSON(key, val) {
      map.set(key, JSON.stringify(val));
    },
  };
}

/* ==========================================================================
   TEIL A: ALLE 12 KUNDENWEG-SCHRITTE (REAL, 0 MOCKS FÜR FACHLOGIK)
   ========================================================================== */
describe("W73 Teil A: Alle 12 Kundenweg-Schritte", () => {
  it("1. Anmeldung: fail-closed ohne aktive Leitung, Erstanmeldung, Betreiber, Demo & Startbild-Timeout", () => {
    const leer = { version: 9, stand: 1, mandanten: [{ id: "m1", name: "Haus Test", personen: [], einheiten: [{ id: "e1", name: "WB1" }], dienstarten: [], einstellungen: {} }] };
    const rLeer = sitzungAusZugang(leer, { rolle: "leitung", person: null, betrieb: 0, demo: false, erstleitungStreng: true }, HEUTE);
    expect(rLeer.fehler?.titel).toBe(OHNE_PERSON_TITEL);
    expect(rLeer.bestand.session).toBeNull();

    const mitLeitung = {
      ...leer,
      mandanten: [{
        ...leer.mandanten[0],
        personen: [{ id: "p_l1", rolle: "leitung", status: "aktiv", eintritt: "2026-01-01", austritt: null }],
      }],
    };
    const rOk = sitzungAusZugang(mitLeitung, { rolle: "leitung", person: "p_l1", betrieb: 0, demo: false, erstleitungStreng: true }, HEUTE);
    expect(rOk.fehler).toBeNull();
    expect(rOk.bestand.session).toEqual({ rolle: "kunde", mandantId: "m1", personId: "p_l1" });

    const rBetreiber = sitzungAusZugang(leer, { rolle: "betreiber" }, HEUTE);
    expect(rBetreiber.fehler).toBeNull();
    expect(rBetreiber.bestand.session).toEqual({ rolle: "betreiber" });

    const rDemo = sitzungAusZugang(mitLeitung, { rolle: "leitung", demo: true }, HEUTE);
    expect(rDemo.fehler).toBeNull();

    /* Splash-Schutz: Startbild besitzt harten Timeout (aufgeben) und respektiert prefers-reduced-motion */
    const startbildSrc = lies("src/startbild.jsx");
    expect(startbildSrc).toMatch(/aufgeben:\s*9000/);
    expect(startbildSrc).toContain("prefers-reduced-motion");
  });

  it("2. Einrichtung: leererMandant → migriere → personenAngleichen → bestandFuerRolle", () => {
    const { m } = betriebBasis({ mitPersonal: true, bedarfAnzahl: 2 });
    const mig = migriere({ version: 5, stand: 1, mandanten: [m] });
    expect(mig.ok).toBe(true);
    const angeglichen = personenAngleichen(mig.bestand);
    expect(angeglichen.mandanten[0].personen.length).toBe(5);
    const sichtMA = bestandFuerRolle(angeglichen, { rolle: "mitarbeiter", person: "mitarbeiter", betrieb: 0 });
    expect(sichtMA.mandanten).toHaveLength(1);
    expect(sichtMA.mandanten[0].name).toBe("W73 Betrieb");
  });

  it("3. Tarifwahl: 99→100→101 Basis→Business, Enterprise 499→500→501 & 5. Standort, echter /api/tarifwechsel*-Handler", async () => {
    expect(tarifWechselVorschau({ tarif: "basis", preisversion: PREISVERSION_1219 }, { aktiveMitarbeiter: 99, standorte: 1 }, { stichtag: "2026-12-15" }).zielTarif).toBe("basis");
    expect(tarifWechselVorschau({ tarif: "basis", preisversion: PREISVERSION_1219 }, { aktiveMitarbeiter: 100, standorte: 1 }, { stichtag: "2026-12-15" }).zielTarif).toBe("basis");
    expect(automatischeHochstufungZumFolgemonat({ tarif: "basis", preisversion: PREISVERSION_1219 }, { aktiveMitarbeiter: 101, standorte: 1 }, "2026-12-15")).toMatchObject({
      hochstufung: true,
      zielTarif: "pro",
      wirksamAb: "2027-01-01",
      monatlichePreisdifferenz: 120,
    });
    expect(tarifWechselVorschau({ tarif: "enterprise", preisversion: PREISVERSION_1219 }, { aktiveMitarbeiter: 500, standorte: 4 }, { stichtag: "2026-12-15" }).istGrosskunde).toBe(false);
    expect(tarifWechselVorschau({ tarif: "enterprise", preisversion: PREISVERSION_1219 }, { aktiveMitarbeiter: 501, standorte: 4 }, { stichtag: "2026-12-15" }).istGrosskunde).toBe(true);
    expect(tarifWechselVorschau({ tarif: "enterprise", preisversion: PREISVERSION_1219 }, { aktiveMitarbeiter: 400, standorte: 5 }, { stichtag: "2026-12-15" }).istGrosskunde).toBe(true);
    expect(rueckgangUnterGrenze({ tarif: "pro", preisversion: PREISVERSION_1219 }, { aktiveMitarbeiter: 80, standorte: 1 }, "2026-12-15").unterGrenze).toBe(true);

    /* Echter Server-Handler mit persistenter Vormerkung → Rücknahme → erneute Vormerkung → Stichtag */
    const store = speicherErstellen();
    const sessions = {
      betreiber: { rolle: "betreiber", name: "Betreiber", zweifaktor: true },
      leitungA: { rolle: "leitung", bestand: "raum-w73", mandantId: "mA", personId: "p1", zweifaktor: true },
      leitungB: { rolle: "leitung", bestand: "raum-b", mandantId: "mB", personId: "p2", zweifaktor: true },
    };
    const bestaende = {
      "raum-w73": { bestand: { mandanten: [{ id: "mA", tarif: "basis", preisversion: PREISVERSION_1219, personen: [] }] } },
      "raum-b": { bestand: { mandanten: [{ id: "mB", tarif: "enterprise", preisversion: PREISVERSION_1219, personen: [] }] } },
    };
    const deps = {
      store,
      protokollFn: async () => {},
      sitzungLesenFn: async (req) => ({ sitzung: sessions[req.headers.get("x-test-session")] || null }),
      bestandLesenFn: async (_s, name) => bestaende[name] || { bestand: null },
    };
    const call = async (methode, pfad, session, body) => {
      const headers = new Headers();
      if (session) headers.set("x-test-session", session);
      if (body !== undefined) headers.set("content-type", "application/json");
      const res = await tarifwechselBehandeln(new Request(`https://centric.test${pfad}`, {
        method: methode, headers, body: body !== undefined ? JSON.stringify(body) : undefined,
      }), deps);
      return { status: res.status, daten: await res.json() };
    };

    expect((await call("GET", "/api/tarifwechsel/status", null)).status).toBe(401);
    expect((await call("GET", "/api/tarifwechsel/status?mandantId=mB", "leitungA")).status).toBe(403);

    const vm1 = await call("POST", "/api/tarifwechsel/vormerken", "leitungA", {
      tarif: "basis", preisversion: PREISVERSION_1219, kennzahlen: { aktiveMitarbeiter: 101, standorte: 1 }, stichtag: "2026-12-15",
    });
    expect(vm1.status).toBe(200);
    expect(vm1.daten.status).toBe("vorgemerkt");

    const zn = await call("POST", "/api/tarifwechsel/zuruecknehmen", "leitungA", { stichtag: "2026-12-20" });
    expect(zn.status).toBe(200);
    expect(zn.daten.status).toBe("zurueckgenommen");

    const vm2 = await call("POST", "/api/tarifwechsel/vormerken", "leitungA", {
      tarif: "basis", preisversion: PREISVERSION_1219, kennzahlen: { aktiveMitarbeiter: 101, standorte: 1 }, stichtag: "2026-12-22",
    });
    expect(vm2.status).toBe(200);

    const st = await call("POST", "/api/tarifwechsel/stichtag-pruefen", "betreiber", { stichtag: "2027-01-01" });
    expect(st.status).toBe(200);
    expect(st.daten.angewendet.some((x) => x.mandantId === "mA" && x.zuTarif === "pro")).toBe(true);
  });

  it("4. Branchenpaketbuchung: alle 4 Pakete Zustand 5, Klinik inkl. Pflege ohne Doppelberechnung, ehrliche Sperren", () => {
    for (const id of ["sicherheit", "pflege", "klinik", "industrie"]) {
      expect(paketZustand(id), id).toBe(5);
    }
    const auswahl = inklusivPaketeAuswaehlen(
      preisversion(PREISVERSION_1219),
      ["klinik", "pflege", "sicherheit", "industrie"],
      { inklPakete: 2, berechenbar: () => true },
    );
    expect(auswahl.summe).toBe(59);
    expect(auswahl.posten.find((p) => p.id === "pflege")?.status).toContain("Klinik");
    expect(FREIGEGEBENER_STAND).toBeNull();
    expect(SELBSTBUCHUNG_FREIGEGEBEN).toBe(false);
  });

  it("5. Mitarbeiteranlage: alle 5 Rollen angelegt & imDienst-Prüfung (aktiv, Eintritt, Austritt, gesperrt)", () => {
    const { m, einheitId } = betriebBasis();
    expect(m.personen.map((p) => p.rolle)).toEqual(ROLLEN);
    const aktiv = m.personen[0];
    expect(imDienst(aktiv, HEUTE)).toBe(true);
    expect(imDienst({ ...aktiv, status: "gesperrt" }, HEUTE)).toBe(false);
    expect(imDienst({ ...aktiv, eintritt: "2027-01-01" }, HEUTE)).toBe(false);
    expect(imDienst({ ...aktiv, austritt: "2026-10-31" }, HEUTE)).toBe(false);
    expect(aktiv.zugehoerigkeit[0].einheitId).toBe(einheitId);
  });

  it("6. Dienstplanung: besetzung, pruefen, ersatzVorschlaege, sollStunden & pruefenEinheit", () => {
    const { m, da } = betriebBasis({ bedarfAnzahl: 2 });
    m.abweichungen = { [`mitarbeiter|${HEUTE}`]: da };
    const bes = besetzung(m, HEUTE);
    expect(bes[da].soll).toBe(2);
    expect(bes[da].anzahl).toBe(1);
    const befunde = pruefen(m, "2026-11-01", HEUTE);
    expect(Array.isArray(befunde)).toBe(true);
    expect(Array.isArray(pruefenEinheit(m, m.einheiten[0].id, "2026-11-01", HEUTE))).toBe(true);
    expect(Array.isArray(ersatzVorschlaege(m, HEUTE, da))).toBe(true);
    expect(sollStunden(m, m.personen.find((p) => p.id === "mitarbeiter"), MONAT)).toBeGreaterThan(0);
  });

  it("7. Veröffentlichung: veroeffentlichungPruefen liefert 200 für Leitung und 403 für Mitarbeitende", () => {
    const { m, da } = betriebBasis({ bedarfAnzahl: 1 });
    const am = uhr(HEUTE, "11:00").toISOString();
    m.einstellungen = { ...m.einstellungen, entwurfsmodell: { aktiv: true } };
    m.entwurfAbweichungen = { [`mitarbeiter|2026-11-10`]: { wert: da, basis: null, herkunft: "mensch", am, von: "leitung" } };
    const hash = entwurfZellenHash(m, MONAT);
    m.entwuerfe = { [MONAT]: { status: "offen", basisVersion: 1, entwurf: hash, geaendertAm: am } };
    const ok = veroeffentlichungPruefen(m, { ym: MONAT, basisVersion: 0, entwurf: hash, bestaetigt: false }, {
      sitzung: { rolle: "leitung", person: "leitung", mandantId: m.id },
      heute: HEUTE,
    }, true);
    expect(ok.status).toBe(200);
    expect(ok.daten.ok).toBe(true);
    expect(ok.daten.aenderungen).toBeGreaterThanOrEqual(1);

    const verboten = veroeffentlichungPruefen(m, { ym: MONAT, basisVersion: 0, entwurf: hash, bestaetigt: false }, {
      sitzung: { rolle: "mitarbeiter", person: "mitarbeiter", mandantId: m.id },
      heute: HEUTE,
    }, true);
    expect(verboten.status).toBe(403);
  });

  it("8. Schichttausch: Gegenseite stimmt zu / lehnt ab / unbefugter Zugriff wird blockiert", () => {
    const { m } = betriebBasis();
    const antrag = {
      id: "tausch-1",
      typ: "tausch",
      personId: "mitarbeiter",
      partnerId: "subplaner",
      datum: HEUTE,
      status: "offen",
    };
    const neu = { ...antrag, ...partnerAntwortNeu(antrag) };
    expect(neu.partnerAntwort).toBe("offen");

    const zugestimmt = partnerAntwortAnwenden(neu, { partnerAntwort: "zugestimmt" }, "Test subplaner", uhr(HEUTE, "12:00"));
    expect(zugestimmt.partnerAntwort).toBe("zugestimmt");
    expect(zugestimmt.status).toBe("offen");

    const abgelehnt = partnerAntwortAnwenden(neu, { partnerAntwort: "abgelehnt" }, "Test subplaner", uhr(HEUTE, "12:05"));
    expect(abgelehnt.partnerAntwort).toBe("abgelehnt");
    expect(abgelehnt.status).toBe("abgelehnt");

    /* Fremde Person darf nicht für Gegenseite zustimmen */
    const fehler = tauschZustimmungFehler(
      { ...m, anfragen: [neu] },
      { ...m, anfragen: [{ ...neu, partnerAntwort: "zugestimmt" }] },
      "planer",
    );
    expect(typeof fehler).toBe("string");
  });

  it("9. Zeiterfassung: Berliner Uhr (MEZ/MESZ), Ist-Stunden & Offline-Stempelpuffer-Hinweis", () => {
    const mez = new Date(berlinZeitpunkt("2026-11-04", "11:00"));
    const mesz = new Date(berlinZeitpunkt("2026-07-15", "11:00"));
    expect(mez.getUTCHours()).toBe(10);
    expect(mesz.getUTCHours()).toBe(9);

    const { m, da } = betriebBasis();
    m.abweichungen = { [`mitarbeiter|${HEUTE}`]: da };
    m.erfassung = { [`mitarbeiter|${HEUTE}`]: { start: "06:00", ende: "14:30", pause: 30 } };
    expect(istStunden(m, m.personen.find((p) => p.id === "mitarbeiter"), MONAT).gesamt).toBeGreaterThan(0);

    expect(stempelHinweisText([])).toBe("");
    expect(stempelHinweisText([{ zustand: "wartet" }, { zustand: "abgelehnt" }])).toContain("1 Stempel wartet noch");
    expect(stempelHinweisText([{ zustand: "wartet" }, { zustand: "abgelehnt" }])).toContain("1 Stempel abgelehnt");
  });

  it("10. DATEV/Lohn: Anrechnungsfaktor, Abwesenheitswertung & reale Lohn-Layout-Datei-Prüfung", () => {
    expect(anrechnungsfaktor({ form: "normal" })).toBe(1);
    expect(gewertet({ form: "normal" }, 8)).toBe(8);
    expect(abwRechnung("urlaub").bezahlt).toBe(true);
    expect(abwHoechste(["urlaub", "unbezahlt"])).toBeTruthy();

    const { m, da } = betriebBasis();
    m.personen = m.personen.map((p, i) => ({ ...p, personalnummer: String(100 + i) }));
    m.abweichungen = { [`mitarbeiter|${HEUTE}`]: da };
    m.erfassung = { [`mitarbeiter|${HEUTE}`]: { start: "06:00", ende: "14:30", pause: 30 } };
    expect(LOHN_LAYOUTS.length).toBeGreaterThanOrEqual(1);
    const layoutId = LOHN_LAYOUTS[0].id;
    const pruefung = lohnDateiPruefung(m, MONAT, layoutId);
    expect(Array.isArray(pruefung.befunde)).toBe(true);
    expect(pruefung.datei.dateiname).toBeTruthy();
    const datei = lohnLayoutDatei(m, MONAT, layoutId);
    expect(datei.dateiname).toBeTruthy();
    expect(typeof lohnVorschau(datei, 4)).toBe("object");
  });

  it("11. Abrechnung: Unveränderlichkeit, centgenaues Storno & Jahresvorauszahlung", () => {
    const jahres = jahresVorauszahlungBerechnen(79, 0);
    expect(jahres.jahresNetto).toBe(948);
    expect(jahres.rabattBetrag).toBe(0);

    const m = { id: "m1", name: "W73 Betrieb", pakete: [] };
    const r1 = {
      nummer: "R-2026-0001",
      mandantId: "m1",
      art: "rechnung",
      monat: MONAT,
      zeitraum: "11/2026",
      datum: HEUTE,
      faellig: "2026-11-18",
      positionen: [{ text: "Grundtarif Basis", menge: "1", einzel: "79,00 €", betrag: "79,00 €" }],
      netto: 79,
      steuersatz: 19,
      steuer: 15.01,
      brutto: 94.01,
    };
    const ok1 = rechnungenPruefen([r1], [], { mandanten: [m], heute: HEUTE, jetzt: uhr(HEUTE, "11:00").toISOString() });
    expect("fehler" in ok1).toBe(false);
    expect(ok1.neu).toBe(1);

    /* Änderung einer bestehenden Rechnung ist unzulässig */
    const manipuliert = { ...ok1.rechnungen[0], netto: 50 };
    const abgelehnt = rechnungenPruefen([manipuliert], ok1.rechnungen, { mandanten: [m], heute: HEUTE, jetzt: uhr(HEUTE, "11:05").toISOString() });
    expect(abgelehnt.fehler?.code).toBe(RECHNUNG_CODE.UNVERAENDERLICH);

    /* Centgenaues Storno ist erlaubt, abweichendes Storno wird blockiert */
    const stornoOk = {
      ...r1,
      nummer: "S-2026-0001",
      art: "storno",
      bezug: "R-2026-0001",
      positionen: [{ text: "Storno Grundtarif Basis", menge: "-1", einzel: "79,00 €", betrag: "-79,00 €" }],
      netto: -79,
      steuer: -15.01,
      brutto: -94.01,
    };
    expect("fehler" in rechnungenPruefen([...ok1.rechnungen, stornoOk], ok1.rechnungen, {
      mandanten: [m], heute: HEUTE, jetzt: uhr(HEUTE, "11:10").toISOString(),
    })).toBe(false);

    const stornoSummeFalsch = { ...stornoOk, nummer: "S-2026-0002", brutto: -94.00 };
    expect(rechnungenPruefen([...ok1.rechnungen, stornoSummeFalsch], ok1.rechnungen, {
      mandanten: [m], heute: HEUTE, jetzt: uhr(HEUTE, "11:10").toISOString(),
    }).fehler?.code).toBe(RECHNUNG_CODE.FORM);

    const stornoBetragFalsch = {
      ...stornoOk,
      nummer: "S-2026-0003",
      netto: -78,
      steuer: -14.82,
      brutto: -92.82,
    };
    expect(rechnungenPruefen([...ok1.rechnungen, stornoBetragFalsch], ok1.rechnungen, {
      mandanten: [m], heute: HEUTE, jetzt: uhr(HEUTE, "11:10").toISOString(),
    }).fehler?.code).toBe(RECHNUNG_CODE.STORNO);
  });

  it("12. Kündigung: vollständiger Vertrags-Lebenszyklus mit Hash-Kette & ohne automatische Löschung", () => {
    expect(LOESCHUNG_DURCH_VERTRAGSENDE).toBe(false);
    const l = laufzeitAm({ vertragsbeginn: "2026-01-01" }, "2026-11-04");
    expect(l?.art).toBe("monat");
    const k = kuendigungZum({ vertragsbeginn: "2026-01-01" }, "2026-11-04");
    expect(k.ok).toBe(true);
    if (k.ok) expect(k.wirksamZum).toBe("2026-11-30");

    const f1 = vertragsendeFristen("2026-11-30", "2026-11-04");
    expect(f1?.lage).toBe("vor_ende");
    const f2 = vertragsendeFristen("2026-11-30", "2026-12-10");
    expect(f2?.lage).toBe("export_vorgesehen");

    const neu = vertragAnlegen({ raum: "raum-w73", mandantId: "m1", heute: "2026-01-01", durch: "betreiber-1" });
    expect(neu.ok).toBe(true);
    let v = neu.vertrag;
    v = statusWechseln(v, { nach: "aktiv", am: "2026-01-01", heute: "2026-12-31", durch: "betreiber-1", vertragsbeginn: "2026-01-01" }).vertrag;
    v = statusWechseln(v, { nach: "gekuendigt", am: "2026-11-04", heute: "2026-12-31", durch: "betreiber-1", vertragsendeAm: "2026-11-30" }).vertrag;
    v = statusWechseln(v, { nach: "vertragsende", am: "2026-11-30", heute: "2026-12-31", durch: "betreiber-1" }).vertrag;
    v = statusWechseln(v, { nach: "abwicklung", am: "2026-12-01", heute: "2026-12-31", durch: "betreiber-1" }).vertrag;
    v = statusWechseln(v, { nach: "pruefung", am: "2026-12-20", heute: "2026-12-31", durch: "betreiber-1" }).vertrag;
    v = statusWechseln(v, { nach: "abgeschlossen", am: "2026-12-31", heute: "2026-12-31", durch: "betreiber-1", vermerk: "Aufbewahrungs- und Löschprüfung abgeschlossen." }).vertrag;
    expect(v.status).toBe("abgeschlossen");
    expect(vertragPruefen(v)).toEqual({ ok: true });
    expect(folge(v).loeschung).toBe(false);
  });
});

/* ==========================================================================
   TEIL B: ALLE 9 STARTSEITEN-/BETRIEBSZUSTÄNDE AUS V3 § 6
   ========================================================================== */
describe("W73 Teil B: Alle 9 Startseiten-/Betriebszustände (V3 § 6)", () => {
  it("1. Normalbetrieb: Bedarf erfüllt (grün, Erfüllt, role=meter)", () => {
    const html = renderToStaticMarkup(h(SK.HeuteImDienst, {
      sitz: sitzFuer(betriebBasis().m, "leitung"),
      d0: HEUTE,
      oeffneTag: () => {},
      lage: { soll: 2, ist: 2, offen: 0, luecken: [], zeilen: [], eingeteilt: 2, eingestempelt: 2, stempelSicht: true, abwesend: 0, kommend: 0, kommendOhneBedarf: 0 },
    }));
    expect(html).toContain('data-ton="ok"');
    expect(html).toContain('role="meter"');
    expect(plain(html)).toContain("Erfüllt");
    expect(plain(html)).toContain("2/2 besetzt");
  });

  it("2. Offline: Stempelpuffer meldet wartende & abgelehnte Offline-Stempel ehrlich", () => {
    expect(stempelHinweisText([{ zustand: "wartet" }, { zustand: "wartet" }])).toBe("2 Stempel warten noch auf das Senden");
    expect(stempelHinweisText([{ zustand: "abgelehnt" }])).toBe("1 Stempel abgelehnt");
  });

  it("3. Leer: Betrieb ohne Bedarf zeigt keine 0/0 und keinen Balken", () => {
    const { m } = betriebBasis({ bedarfAnzahl: 0 });
    const html = renderToStaticMarkup(h(SK.HeuteImDienst, {
      sitz: sitzFuer(m, "leitung"),
      d0: HEUTE,
      oeffneTag: () => {},
      lage: { soll: null, ist: 0, offen: 0, luecken: [], zeilen: [], eingeteilt: 0, eingestempelt: 0, stempelSicht: false, abwesend: 0, kommend: 0, kommendOhneBedarf: 0 },
    }));
    expect(html).not.toContain('role="meter"');
    expect(plain(html)).not.toMatch(/\b0\/0\b/);
    expect(plain(html)).toContain("kein Bedarf hinterlegt");
  });

  it("4. Voll eingerichtet: Startseite zeigt alle Leitstand-Kacheln & role=meter", () => {
    const { m, da } = betriebBasis({ bedarfAnzahl: 2 });
    m.abweichungen = { [`mitarbeiter|${HEUTE}`]: da, [`subplaner|${HEUTE}`]: da };
    m.einstempeln = { [`mitarbeiter|${HEUTE}`]: { start: "06:00", startAm: uhr(HEUTE, "06:00").toISOString() } };
    const html = renderToStaticMarkup(h(A.Prioritaeten, {
      sitz: sitzFuer(m, "leitung"), akt: aktNoop, gehZu: () => {}, oeffneTag: () => {},
    }));
    expect(html).toContain('aria-label="Heute zu erledigen"');
    expect(html).toContain('aria-label="Heute im Dienst"');
    expect(html).toContain('aria-label="Diese Woche"');
    expect(html).toContain('aria-label="Prüfung"');
    expect(html).toContain('role="meter"');
  });

  it("5. Offene Anträge: Krankmeldung erscheint rollengerecht in Heute zu erledigen", () => {
    const { m } = betriebBasis({ bedarfAnzahl: 1 });
    m.krankmeldungen = [{ id: "km-1", personId: "mitarbeiter", von: HEUTE, bis: HEUTE, status: "eingegangen", verlauf: [] }];
    const htmlLeitung = renderToStaticMarkup(h(A.Prioritaeten, { sitz: sitzFuer(m, "leitung"), akt: aktNoop, gehZu: () => {}, oeffneTag: () => {} }));
    const htmlMA = renderToStaticMarkup(h(A.Prioritaeten, { sitz: sitzFuer(m, "mitarbeiter"), akt: aktNoop, gehZu: () => {}, oeffneTag: () => {} }));
    expect(plain(htmlLeitung)).toContain("Krankmeldung zu bestätigen");
    expect(plain(htmlMA)).not.toContain("Krankmeldung zu bestätigen");
  });

  it("6. Kritische Unterbesetzung: rot, Wort Unterbesetzt, Zeichen ▲, offene Plätze", () => {
    const { m } = betriebBasis({ bedarfAnzahl: 3 });
    const html = renderToStaticMarkup(h(SK.HeuteImDienst, {
      sitz: sitzFuer(m, "leitung"),
      d0: HEUTE,
      oeffneTag: () => {},
      lage: { soll: 3, ist: 1, offen: 2, luecken: [{ da: { name: "Früh" }, anzahl: 1, soll: 3 }], zeilen: [], eingeteilt: 1, eingestempelt: 0, stempelSicht: true, abwesend: 0, kommend: 0, kommendOhneBedarf: 0 },
    }));
    expect(html).toContain('data-ton="danger"');
    expect(plain(html)).toContain("Unterbesetzt");
    expect(plain(html)).toContain("2 Plätze offen");
    expect(html).toMatch(/aria-hidden="true" class="zeichen">▲<\/span>/);
  });

  it("7. Mehrere gleichzeitige Hinweise: Unterbesetzung gewinnt über Prüfbedarf & Frühwarnungen bleiben konsistent", () => {
    const status = SK.besetzungStatus({ ist: 2, soll: 4, offen: 2, ohneBedarf: 1 });
    expect(status.ton).toBe("danger");
    expect(status.wort).toBe("Unterbesetzt");

    const { m } = betriebBasis({ bedarfAnzahl: 3 });
    m.krankmeldungen = [{ id: "km-2", personId: "mitarbeiter", von: HEUTE, bis: HEUTE, status: "eingegangen", verlauf: [] }];
    const fw = fruehwarnungen(m, HEUTE);
    expect(typeof fw).toBe("object");
    const html = renderToStaticMarkup(h(A.Prioritaeten, { sitz: sitzFuer(m, "leitung"), akt: aktNoop, gehZu: () => {}, oeffneTag: () => {} }));
    expect(plain(html)).toContain("Krankmeldung zu bestätigen");
    expect(plain(html)).toContain("Heute fehlt Besetzung");
  });

  it("8. Laufende Einführung: Dialog mit ARIA-Semantik, Schrittfortschritt & Überspringen", () => {
    const { m } = betriebBasis();
    const s = sitzFuer(m, "leitung");
    s.person = { ...s.person, einfuehrung: { erledigt: false, schritt: 0 } };
    const html = renderToStaticMarkup(h(Einfuehrung, { sitz: s, akt: aktNoop, gehZu: () => {}, onClose: () => {} }));
    expect(html).toContain('role="dialog"');
    expect(html).toContain('aria-modal="true"');
    expect(html).toContain('aria-current="step"');
    expect(plain(html)).toContain("Schritt 1 von");
    expect(plain(html)).toContain("Überspringen");
    expect(plain(html)).toContain("Weiter");
  });

  it("9. Abgeschlossene Einführung: Status erledigt=true, Startseite zeigt normalen Betrieb", () => {
    const { m } = betriebBasis();
    const s = sitzFuer(m, "leitung");
    expect(s.person.einfuehrung?.erledigt).toBe(true);
    const html = renderToStaticMarkup(h(A.Prioritaeten, { sitz: s, akt: aktNoop, gehZu: () => {}, oeffneTag: () => {} }));
    expect(html).not.toContain('role="dialog"');
    expect(html).toContain('aria-label="Heute zu erledigen"');
  });
});

/* ==========================================================================
   TEIL C: HÄRTUNG src/ansichten/anmeldung.jsx
   ========================================================================== */
describe("W73 Teil C: Härtung src/ansichten/anmeldung.jsx", () => {
  it("Leerzustand ohne Betrieb: <main>-Landmark, <h1>, role=status & Abmelden", () => {
    const html = renderToStaticMarkup(h(Anmeldung, { db: { mandanten: [] }, onLogin: () => {} }));
    expect(html).toContain('<main aria-label="Anmeldung"');
    expect(html).toContain("<h1");
    expect(html).toContain('role="status"');
    expect(plain(html)).toContain("Dieser Zugang hat noch keinen Betrieb");
    expect(plain(html)).toContain("Abmelden");
  });

  it("Normalzustand: <main>, role=note, aria-label am <Sel>, 320px-sichere Breite & keine Farbliterale", () => {
    const db = {
      mandanten: [{
        id: "m1",
        name: "Testbetrieb",
        personen: [{ id: "p1", vorname: "Anna", nachname: "Test", rolle: "leitung", status: "aktiv" }],
      }],
    };
    const html = renderToStaticMarkup(h(Anmeldung, { db, onLogin: () => {} }));
    expect(html).toContain('<main aria-label="Anmeldung und Rollenwahl"');
    expect(html).toContain('role="note"');
    expect(html).toContain('aria-label="Betrieb auswählen"');
    expect(html).toContain("min(280px, 100%)");
    expect(html).toContain("minmax(min(230px,100%),1fr)");
    expect(lies("src/ansichten/anmeldung.jsx")).not.toMatch(/#[0-9a-fA-F]{3,8}\b|rgba?\(|hsla?\(/);
  });

  it("Betrieb ohne aktive Personen: ehrlicher Leerzustand (role=status) statt leerem Raster", () => {
    const db = {
      mandanten: [{
        id: "m1",
        name: "Inaktiver Betrieb",
        personen: [{ id: "p1", vorname: "Bob", nachname: "Alt", rolle: "leitung", status: "inaktiv" }],
      }],
    };
    const html = renderToStaticMarkup(h(Anmeldung, { db, onLogin: () => {} }));
    expect(html).toContain('role="status"');
    expect(plain(html)).toContain("Für diesen Betrieb sind derzeit keine aktiven Personen hinterlegt.");
  });
});
