/* ==========================================================================
   S-9 VOLLSTÄNDIGE PRÜFUNG — Verbindlicher Betreiberbeschluss 01.01.2027
   (Blöcke 1–6, §7 Demo-14-Tage, §10 Selbstverwaltung & Sperren, §11 Vorlage)

   Prüft alle S-9-Module deterministisch ohne Netz, ohne echte Kundendaten und
   ohne dauerhafte Aktivierung produktiver Löschschalter.
   Enthält Pflicht-Sonden mit literalen Routenpfaden für routen-inventar.test.js:
     - "/api/aufbewahrung-verwaltung"
     - "/api/betreiber/s9-erstfreigabe-vorlage"
   ========================================================================== */
// zeit-ok: Feste Stichtage und ISO-Zeitstempel werden explizit übergeben.

import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import {
  LOESCHREGELN,
  LOESCHREGEL_GRUPPEN,
  datenklassenUebersicht,
  regelStatus,
  loeschtRegel,
  vorlaeufigeRegeln,
  gesperrteArten,
  aufbewahrungNachRaeumen,
} from "../server/lib/loeschregeln.mjs";
import {
  FRIST_FELDER,
  KARENZ_TAGE,
  LOESCHWIRKUNG_FREIGEGEBEN,
  REGELREGISTER_WIRKSAM,
  loeschwirkungFreigegeben,
  regelregisterWirksam,
  antragPruefen,
  registerLeer,
} from "../server/lib/regelregister.mjs";
import {
  PLANDATEN_MINDEST,
  LOHN_AUFBEWAHRUNGSKLASSEN,
  kommunikationFaellig,
  branchenUndQualiFaellig,
  raeumen,
  aufbewahrungSetzen,
} from "../server/lib/aufbewahrung.mjs";
import {
  BETRIEB_FRIST_KLASSEN,
  NICHT_LOESCHGRUENDE,
  validiereBetriebsFristen,
  fristenAufStandard,
  fristenAenderungVorschau,
  fristenHistorieAnhaengen,
} from "../server/lib/betrieb-fristen.mjs";
import {
  sperreAnlegen,
  sperreAktualisieren,
  sperreAufheben,
  sperrenAktivFuerKlasse,
  sperrenWiedervorlageFaellig,
} from "../server/lib/loeschsperren.mjs";
import {
  BUCHHALTUNG_KLASSE,
  kalenderjahresEndePlusJahre,
  klassifiziereVertragsDokument,
  aufbewahrungssperrePruefen,
  betreiberNachweisZugriffPruefen,
  aufbewahrungsfristBerechnen,
} from "../server/lib/vertrag-aufbewahrung.mjs";
import {
  SICHERHEITSPUFFER_TAGE,
  SICHERUNGS_STAFFEL_VARIANTE_1,
  RESTIC_STAFFEL_VARIANTE_1_OPTIONEN,
  ACRONIS_IONOS_OP10,
  RESTORE_NEBENABLAGEN,
  sperrmerkerMindestTage,
  berechneEffektiveAuslaufzeit,
  bewerteSicherungsAlter,
} from "../server/lib/sicherungs-staffel.mjs";
import {
  SICHERUNGS_PLAN_VARIANTE_1,
  sicherungsPlan,
} from "../server/lib/datenschutzlauf.mjs";
import {
  loeschbuchBereinigungsPlan,
  loeschbuchErfassungSetzen,
} from "../server/lib/loeschbuch.mjs";
import { widerrufbuchMarkerBewertung } from "../server/lib/widerrufbuch.mjs";
import {
  RESTORE_SCHUTZ_KATEGORIEN,
  restoreSchutzCheckliste,
  betriebWiederherstellen,
} from "../server/lib/sicherungen.mjs";
import {
  S9_ERSTFREIGABE_FORMAT,
  S9_ERSTFREIGABE_PARAGRAPH,
  erstelleErstfreigabeVorlage,
  erstelleErstfreigabeHinweis,
} from "../server/lib/s9-erstfreigabe-vorlage.mjs";
import { DEMO_STAND } from "../server/lib/einwilligung.mjs";
import { DEMO_AUFBEWAHRUNG_TAGE } from "../server/lib/demo-registrierung.mjs";
import { demoFriststatus } from "../server/lib/demo-friststatus.mjs";
import { bereinigeIndividuelleDemo } from "../server/lib/demo-loeschung.mjs";
import { aufbewahrungVerwaltungBehandeln, sperreEingabePruefen } from "../server/funktionen/aufbewahrung-verwaltung.mjs";

const HEUTE = "2027-01-15";
const PFEFFER = "pfeffer-s9-vollstaendig-nur-synthetisch-0123456789";

const ALLE_48_VORLAEUFIGEN = [
  "abwesenheitsantraege",
  "aenderungsuebersicht",
  "antraegeZurueckgezogen",
  "aushaenge",
  "aushaengeOhneAblauf",
  "beauftragungen",
  "fehlerprotokoll",
  "inAppSicherungen",
  "interessenten",
  "korrekturabrechnungen",
  "loeschSperrmerker",
  "loeschVollzugsnachweis",
  "lohnunterlagen",
  "lokaleServerkopien",
  "mitteilungen",
  "moduldaten",
  "modulprotokoll",
  "notrufe",
  "objektberichte",
  "objektversionenAlt",
  "oeffentlicheDemo",
  "pilotbetrieb",
  "planerRueckgaengig",
  "qualifikationenAbgelaufen",
  "resticTaeglich",
  "resticWoechentlich",
  "restoreTemp",
  "rueckwegkopien",
  "schichttausch",
  "selbststartHerkunft",
  "spur",
  "supportOhneVertrag",
  "systembenachrichtigungen",
  "tarifversionen",
  "testanspruch",
  "testbetriebRegulaer",
  "uebergaben",
  "unterweisungen",
  "uploadNachweisE26",
  "uploadOriginalE26",
  "vertragsAlarmStand",
  "vertragsKommunikation",
  "vorfallErstinformation",
  "vorfallUntersuchung",
  "wachbuch",
  "wiedervorlagen",
  "wuensche",
  "zustellprotokoll",
];

const RECHT = {
  quelle: "Interne Betreiberprüfung",
  fundstelle: "S-9 Beschlussvermerk 2027-01-01",
  fassung: "1",
  geprueftAm: "2027-01-01",
};

describe("S-9 Datenklassenkatalog (55 Klassen, 8 Gruppen)", () => {
  it("enthält exakt 55 Klassen, alle 18 Originalschlüssel und bestätigt individuelleDemo (§ 9.2)", () => {
    expect(LOESCHREGEL_GRUPPEN).toEqual([
      "kern",
      "protokolle",
      "kommunikation",
      "branchen_lohn",
      "vertrag_vorfall",
      "demo_test_pilot",
      "sicherungen",
      "sperrmerker",
    ]);

    const ueb = datenklassenUebersicht(LOESCHREGELN, HEUTE);
    expect(ueb.gesamt).toBe(55);
    expect(ueb.fachlichBestaetigt).toBe(52);
    expect(ueb.kundenseitigEinstellbar).toBe(22);
    expect(ueb.nachStatus).toEqual({ bestaetigt: 7, vorlaeufig: 48 });
    expect(ueb.nachGruppe).toEqual({
      kern: 3,
      protokolle: 10,
      kommunikation: 10,
      branchen_lohn: 10,
      vertrag_vorfall: 6,
      demo_test_pilot: 4,
      sicherungen: 8,
      sperrmerker: 4,
    });
    expect(ueb.urspruenglicheSchluessel).toHaveLength(18);
    for (const k of ueb.urspruenglicheSchluessel) {
      expect(Object.prototype.hasOwnProperty.call(LOESCHREGELN, k), k).toBe(true);
    }

    expect(LOESCHREGELN.individuelleDemo).toMatchObject({
      regelId: "AUFB-DEMO-INDIVIDUELL-01",
      status: "bestaetigt",
      gruppe: "demo_test_pilot",
      beschluss: "2027-01-01",
    });
    expect(regelStatus(LOESCHREGELN.individuelleDemo, HEUTE)).toBe("bestaetigt");
    expect(loeschtRegel(LOESCHREGELN, "individuelleDemo", HEUTE)).toBe(true);

    expect(vorlaeufigeRegeln(LOESCHREGELN, HEUTE)).toEqual(ALLE_48_VORLAEUFIGEN);
    expect([...gesperrteArten(LOESCHREGELN, HEUTE)]).toEqual(["planerRueckgaengig"]);

    const fachlichOffen = Object.entries(LOESCHREGELN)
      .filter(([, r]) => r.fachlichBestaetigt === false)
      .map(([k]) => k)
      .sort();
    expect(fachlichOffen).toEqual(["lohnunterlagen", "objektberichte", "wachbuch"]);

    for (const [k, r] of Object.entries(LOESCHREGELN)) {
      expect(r.regelId, k).toMatch(/^AUFB-/);
      expect(LOESCHREGEL_GRUPPEN, k).toContain(r.gruppe);
      expect(Array.isArray(r.arten) && r.arten.length > 0, k).toBe(true);
      expect(Array.isArray(r.speicherorte) && r.speicherorte.length > 0, k).toBe(true);
      expect(r.beschlussBestaetigt, k).toBe(true);
      expect(r.beschluss, k).toBe("2027-01-01");
    }
  });
});

describe("S-9 Regelregister (23 FRIST_FELDER, Untergrenze 24 Monate, Karenz 30 Tage)", () => {
  it("hält Schutzschalter geschlossen und prüft 23 Betriebsfristen samt Untergrenzen", () => {
    expect(LOESCHWIRKUNG_FREIGEGEBEN).toBe(false);
    expect(REGELREGISTER_WIRKSAM).toBe(false);
    expect(loeschwirkungFreigegeben()).toBe(false);
    expect(regelregisterWirksam()).toBe(false);
    expect(PLANDATEN_MINDEST).toBe(24);
    expect(KARENZ_TAGE).toBe(30);
    expect(Object.keys(FRIST_FELDER)).toHaveLength(23);
    expect(FRIST_FELDER.uebergaben).toBe("uebergabenMonate");
    expect(FRIST_FELDER.planhistorie).toBe("planhistorieMonate");

    const pruefe = (a) => antragPruefen(a, { register: registerLeer(), regeln: LOESCHREGELN, heute: HEUTE });
    expect(pruefe({
      name: "uebergaben", status: "bestaetigt", monate: 24,
      begruendung: "Mindestfrist für Übergaben nach Beschluss geprüft.",
      rechtsgrundlage: RECHT, gueltigAb: "2027-02-20",
    }).ok).toBe(true);

    for (const name of ["plandaten", "lohnunterlagen", "moduldaten", "uebergaben"]) {
      const r = pruefe({
        name, status: "bestaetigt", monate: 23,
        begruendung: "Unzulässige Verkürzung unter 24 Monate testen.",
        rechtsgrundlage: RECHT, gueltigAb: "2027-02-20",
      });
      expect(r.ok, name).toBe(false);
      expect(r.code, name).toBe("FRIST");
    }

    const nichtEinstellbar = pruefe({
      name: "vorlauf", status: "vorlaeufig", monate: 24,
      begruendung: "Nicht kundenseitig einstellbare Regel testen.",
      gueltigAb: "2027-02-20",
    });
    expect(nichtEinstellbar.ok).toBe(false);
    expect(nichtEinstellbar.code).toBe("FRIST");

    const zuFrueh = pruefe({
      name: "mitteilungen", status: "vorlaeufig", monate: 12,
      begruendung: "Karenzzeit von dreißig Tagen darf nicht unterschritten werden.",
      gueltigAb: "2027-02-01",
    });
    expect(zuFrueh.ok).toBe(false);
    expect(zuFrueh.code).toBe("KARENZ");
  });
});

describe("S-9 §7 / §9.2 Dedizierte 14-Tage-Demo-Löschung (fail-closed)", () => {
  let wurzel, zustandVerz, laden, B;
  let altDaten, altZustand, altAblage, altPfeffer, altDs, altLw, altLb;

  beforeAll(async () => {
    altDaten = process.env.CENTRIC_DATEN;
    altZustand = process.env.CENTRIC_ZUSTAND;
    altAblage = process.env.CENTRIC_ABLAGE;
    altPfeffer = process.env.CENTRIC_PFEFFER;
    altDs = process.env.CENTRIC_DATENSCHUTZLAUF;
    altLw = process.env.CENTRIC_LOESCHWIRKUNG_FREIGABE;
    altLb = process.env.CENTRIC_LOESCHBUCH;

    wurzel = await mkdtemp(path.join(tmpdir(), "centric-s9-voll-"));
    zustandVerz = await mkdtemp(path.join(tmpdir(), "centric-s9-zust-"));
    process.env.CENTRIC_DATEN = wurzel;
    process.env.CENTRIC_ZUSTAND = zustandVerz;
    process.env.CENTRIC_ABLAGE = "dateien";
    process.env.CENTRIC_PFEFFER = PFEFFER;
    delete process.env.CENTRIC_DATENSCHUTZLAUF;
    delete process.env.CENTRIC_LOESCHWIRKUNG_FREIGABE;
    delete process.env.CENTRIC_LOESCHBUCH;

    const { getStore } = await import("../server/lib/ablage.mjs");
    laden = () => getStore({ name: "centric", consistency: "strong" });
    B = await import("../server/lib/bestand.mjs");
  });

  afterAll(async () => {
    loeschbuchErfassungSetzen(undefined);
    if (altDaten === undefined) delete process.env.CENTRIC_DATEN; else process.env.CENTRIC_DATEN = altDaten;
    if (altZustand === undefined) delete process.env.CENTRIC_ZUSTAND; else process.env.CENTRIC_ZUSTAND = altZustand;
    if (altAblage === undefined) delete process.env.CENTRIC_ABLAGE; else process.env.CENTRIC_ABLAGE = altAblage;
    if (altPfeffer === undefined) delete process.env.CENTRIC_PFEFFER; else process.env.CENTRIC_PFEFFER = altPfeffer;
    if (altDs === undefined) delete process.env.CENTRIC_DATENSCHUTZLAUF; else process.env.CENTRIC_DATENSCHUTZLAUF = altDs;
    if (altLw === undefined) delete process.env.CENTRIC_LOESCHWIRKUNG_FREIGABE; else process.env.CENTRIC_LOESCHWIRKUNG_FREIGABE = altLw;
    if (altLb === undefined) delete process.env.CENTRIC_LOESCHBUCH; else process.env.CENTRIC_LOESCHBUCH = altLb;
    if (wurzel) await rm(wurzel, { recursive: true, force: true });
    if (zustandVerz) await rm(zustandVerz, { recursive: true, force: true });
  });

  const demoFixture = (raum = "t-s9demo01") => {
    const angelegt = "2027-01-01T12:00:00.000Z";
    const laeuftAb = "2027-01-31T12:00:00.000Z";
    const eintrag = { raum, demo: true, angelegt, laeuftAb, einwilligung: { stand: DEMO_STAND } };
    const betrieb = { id: "m1", name: "Demo Synth", status: "test", selbstAngelegt: true, seit: "2027-01-01", laeuftAb, personen: [] };
    return { raum, eintrag, betrieb, reifMs: Date.parse("2027-01-16T12:00:00.000Z"), jungMs: Date.parse("2027-01-10T12:00:00.000Z") };
  };

  it("sperrt bei aktiver Wirkungssperre, geteilten demo-*-Räumen und Verträgen; erlaubt erst bei bestätigter individuelleDemo-Regel", async () => {
    expect(DEMO_AUFBEWAHRUNG_TAGE).toBe(14);
    const fx = demoFixture("t-s9demo01");
    await B.bestandSchreiben(laden(), fx.raum, { version: 9, mandanten: [fx.betrieb] }, { durch: "Pruefung" });

    expect(await demoFriststatus(laden(), {
      raum: fx.raum, eintraege: [fx.eintrag], betriebe: [fx.betrieb], mitgliederStatus: "demo",
      jetztMs: fx.jungMs, modus: "an",
    })).toBe("fristLaeuft");

    expect(await demoFriststatus(laden(), {
      raum: fx.raum, eintraege: [fx.eintrag], betriebe: [fx.betrieb], mitgliederStatus: "demo",
      jetztMs: fx.reifMs, modus: "an",
    })).toBe("wirkungGesperrt");

    const gesperrt = await bereinigeIndividuelleDemo(laden(), {
      raum: fx.raum, eintraege: [fx.eintrag], betriebe: [fx.betrieb], mitgliederStatus: "demo",
      jetztMs: fx.reifMs, modus: "an",
      loeschenFn: async () => { throw new Error("darf nicht aufgerufen werden"); },
    });
    expect(gesperrt).toMatchObject({ ausgefuehrt: false, grund: "wirkungGesperrt", geloescht: 0 });

    /* Temporäre, isolierte Laufzeitprüfung in try/finally — globale Defaults bleiben unverändert geschlossen. */
    const fxVertrag = demoFixture("t-s9vertrag");
    await B.bestandSchreiben(laden(), fxVertrag.raum, { version: 9, mandanten: [fxVertrag.betrieb] }, { durch: "Pruefung" });
    await laden().setJSON(`vertrag:${fxVertrag.raum}:m1`, { status: "aktiv" });

    try {
      process.env.CENTRIC_DATENSCHUTZLAUF = "an";
      process.env.CENTRIC_LOESCHWIRKUNG_FREIGABE = "true";
      process.env.CENTRIC_LOESCHBUCH = "true";
      loeschbuchErfassungSetzen(true);

      expect(await demoFriststatus(laden(), {
        raum: fx.raum, eintraege: [fx.eintrag], betriebe: [fx.betrieb], mitgliederStatus: "demo",
        jetztMs: fx.reifMs, modus: "an",
        regeln: { ...LOESCHREGELN, individuelleDemo: { ...LOESCHREGELN.individuelleDemo, status: "vorlaeufig" } },
      })).toBe("klassenfreigabeOffen");

      expect(await demoFriststatus(laden(), {
        raum: fx.raum, eintraege: [fx.eintrag], betriebe: [fx.betrieb], mitgliederStatus: "demo",
        jetztMs: fx.reifMs, modus: "an",
      })).toBe("bereitZurLoeschung");

      const geteilt = await bereinigeIndividuelleDemo(laden(), {
        raum: "demo-pflege", eintraege: [fx.eintrag], betriebe: [fx.betrieb], mitgliederStatus: "demo",
        jetztMs: fx.reifMs, modus: "an",
        loeschenFn: async () => { throw new Error("geteilte Demo darf nie gelöscht werden"); },
      });
      expect(geteilt).toMatchObject({ ausgefuehrt: false, grund: "zuordnungOffen", geloescht: 0 });

      const mitVertrag = await bereinigeIndividuelleDemo(laden(), {
        raum: fxVertrag.raum, eintraege: [fxVertrag.eintrag], betriebe: [fxVertrag.betrieb], mitgliederStatus: "demo",
        jetztMs: fxVertrag.reifMs, modus: "an",
        loeschenFn: async () => { throw new Error("Vertragsraum darf nie gelöscht werden"); },
      });
      expect(mitVertrag).toMatchObject({ ausgefuehrt: false, grund: "zuordnungOffen", geloescht: 0 });

      let aufgerufen = 0;
      const erledigt = await bereinigeIndividuelleDemo(laden(), {
        raum: fx.raum, eintraege: [fx.eintrag], betriebe: [fx.betrieb], mitgliederStatus: "demo",
        jetztMs: fx.reifMs, modus: "an",
        loeschenFn: async () => { aufgerufen += 1; return { geloescht: 3, vollstaendig: true, fehler: [] }; },
      });
      expect(aufgerufen).toBe(1);
      expect(erledigt).toMatchObject({ ausgefuehrt: true, grund: "geloescht", raum: fx.raum, geloescht: 3 });
    } finally {
      delete process.env.CENTRIC_DATENSCHUTZLAUF;
      delete process.env.CENTRIC_LOESCHWIRKUNG_FREIGABE;
      delete process.env.CENTRIC_LOESCHBUCH;
      loeschbuchErfassungSetzen(undefined);
    }
  });

  it("routen-inventar: unauthentifizierte Anfragen an beide S-9-Routen antworten fail-closed mit 401", async () => {
    const rVerwaltung = await aufbewahrungVerwaltungBehandeln(
      new Request("http://127.0.0.1:3000/api/aufbewahrung-verwaltung", { method: "GET" }),
      { store: laden(), jetztMs: Date.parse("2027-01-15T12:00:00.000Z") },
    );
    expect(rVerwaltung.status).toBe(401);
    expect((await rVerwaltung.json()).ok).toBe(false);

    const rVorlage = await aufbewahrungVerwaltungBehandeln(
      new Request("http://127.0.0.1:3000/api/betreiber/s9-erstfreigabe-vorlage", { method: "GET" }),
      { store: laden(), jetztMs: Date.parse("2027-01-15T12:00:00.000Z") },
    );
    expect(rVorlage.status).toBe(401);
    expect((await rVorlage.json()).ok).toBe(false);

    const rMethode = await aufbewahrungVerwaltungBehandeln(
      new Request("http://127.0.0.1:3000/api/betreiber/s9-erstfreigabe-vorlage", { method: "DELETE" }),
      { store: laden(), jetztMs: Date.parse("2027-01-15T12:00:00.000Z") },
    );
    expect(rMethode.status).toBe(405);
  });
});

describe("S-9 Kundenseitige Aufbewahrungs-Selbstverwaltung & Löschsperren", () => {
  it("validiert 24 Betriebsklassen, blockiert Nicht-Löschgründe und erzwingt keine sofortige Massenlöschung", () => {
    expect(Object.keys(BETRIEB_FRIST_KLASSEN)).toHaveLength(24);
    expect(NICHT_LOESCHGRUENDE).toEqual([
      "zahlungsverzug",
      "tarifueberschreitung",
      "mitarbeiterueberschreitung",
      "vertragskuendigung",
      "vertragsende",
      "paketwechsel",
      "nichtnutzung",
    ]);

    const std = fristenAufStandard("alle");
    expect(std.plandatenMonate).toBe(24);
    expect(std.lohnunterlagenMonate).toBeNull();
    expect(std.korrekturabrechnungenFolgtLohn).toBe(true);

    expect(validiereBetriebsFristen({ plandatenMonate: 23 }).ok).toBe(false);
    expect(validiereBetriebsFristen({ plandatenMonate: null }).ok).toBe(false);
    expect(validiereBetriebsFristen({ plandatenMonate: 0 }).ok).toBe(false);
    expect(validiereBetriebsFristen({ korrekturabrechnungenFolgtLohn: false }).ok).toBe(false);
    expect(validiereBetriebsFristen({ lohnunterlagenMonate: null }).ok).toBe(true);

    const m = {
      id: "m-self",
      aufbewahrung: { mitteilungenMonate: 24, plandatenMonate: 24, stammdatenMonate: 6, gruendeMonate: 3 },
      nachrichten: [{ id: "n1", datum: "2025-06-01", text: "Synth" }],
    };
    const vorherJson = JSON.stringify(m);
    const vorschau = fristenAenderungVorschau(m, { mitteilungenMonate: 6 }, HEUTE);
    expect(vorschau.ok).toBe(true);
    expect(vorschau.keineMassenloeschung).toBe(true);
    expect(vorschau.klassen.mitteilungenMonate.loeschbarSofort).toBe(0);
    expect(JSON.stringify(m)).toBe(vorherJson);

    const hist = fristenHistorieAnhaengen(m, {
      vorher: m.aufbewahrung,
      nachher: { ...m.aufbewahrung, mitteilungenMonate: 6 },
      durch: "leitung@invalid.test",
      rolle: "leitung",
      grundlage: "Pruefung token=abc123 geheim",
      bestaetigt: true,
      zeitIso: "2027-01-15T10:00:00.000Z",
    });
    expect(hist.ok).toBe(true);
    expect(hist.eintrag.version).toBe(1);
    expect(hist.eintrag.aenderungen).toEqual([
      { klasse: "mitteilungenMonate", einheit: "monate", vorher: 24, nachher: 6 },
    ]);
    expect(JSON.stringify(hist.eintrag)).not.toContain("@"); // kollision-ok: prueft explizit Abwesenheit von @ (E-Mail-Zeichen) im Audit-Eintrag
    expect(JSON.stringify(hist.eintrag)).not.toContain("abc123");

    /* Tageseinheiten bleiben über Katalog, Validierung, Vorschau und Historie eindeutig getrennt. */
    for (const key of ["aushaengeTageNachAblauf", "notrufeTageNachAbschluss", "systembenachrichtigungenTage"]) {
      expect(BETRIEB_FRIST_KLASSEN[key].einheit).toBe("tage");
    }
    const vTag = validiereBetriebsFristen({ aushaengeTageNachAblauf: 5 });
    expect(vTag.ok).toBe(false);
    expect(vTag.fehler[0]).toContain("Tage");
    const mTag = {
      id: "m-tage",
      aufbewahrung: {
        plandatenMonate: 24,
        stammdatenMonate: 6,
        gruendeMonate: 3,
        aushaengeTageNachAblauf: 60,
        notrufeTageNachAbschluss: 120,
        systembenachrichtigungenTage: 45,
        modulprotokollMonate: 36,
        lohnunterlagenMonate: 36,
        individuell: { notiz: "erhalten", tage: 14 },
      },
      aushaenge: [{ id: "au1", gueltigBis: "2026-11-01" }],
      personen: [],
      loeschsperren: [],
    };
    const tagVorschau = fristenAenderungVorschau(mTag, { aushaengeTageNachAblauf: 14 }, HEUTE);
    expect(tagVorschau.ok).toBe(true);
    expect(tagVorschau.verkuerzungen[0]).toMatchObject({ klasse: "aushaengeTageNachAblauf", einheit: "tage", vorher: 60, nachher: 14 });
    expect(tagVorschau.klassen.aushaengeTageNachAblauf).toMatchObject({ einheit: "tage", vorherFrist: 60, nachherFrist: 14 });
    const histTag = fristenHistorieAnhaengen(mTag, {
      vorher: mTag.aufbewahrung,
      nachher: { ...mTag.aufbewahrung, aushaengeTageNachAblauf: 14, lohnunterlagenMonate: null },
      durch: "leitung",
      rolle: "leitung",
      grundlage: "Tagesfrist angepasst",
      bestaetigt: true,
      zeitIso: "2027-01-15T10:05:00.000Z",
    });
    expect(histTag.ok).toBe(true);
    expect(histTag.eintrag.aenderungen).toEqual([
      { klasse: "lohnunterlagenMonate", einheit: "monate", vorher: 36, nachher: null },
      { klasse: "aushaengeTageNachAblauf", einheit: "tage", vorher: 60, nachher: 14 },
    ]);

    /* Erweiterte und verschachtelte Individualwerte bleiben bei aufbewahrungSetzen, raeumen und aufbewahrungNachRaeumen erhalten. */
    const gesetzt = aufbewahrungSetzen(mTag, "aushaengeTageNachAblauf", 90);
    expect(gesetzt.aufbewahrung.aushaengeTageNachAblauf).toBe(90);
    expect(gesetzt.aufbewahrung.individuell).toEqual({ notiz: "erhalten", tage: 14 });
    const geraeumt = raeumen(mTag, HEUTE);
    expect(geraeumt.mandant.aufbewahrung).toMatchObject({
      aushaengeTageNachAblauf: 60,
      notrufeTageNachAbschluss: 120,
      systembenachrichtigungenTage: 45,
      modulprotokollMonate: 36,
      lohnunterlagenMonate: 36,
      individuell: { notiz: "erhalten", tage: 14 },
      zuletztGeraeumt: HEUTE,
    });
    const nachRegel = aufbewahrungNachRaeumen(geraeumt.mandant, mTag);
    expect(nachRegel.aufbewahrung).toMatchObject({
      aushaengeTageNachAblauf: 60,
      notrufeTageNachAbschluss: 120,
      systembenachrichtigungenTage: 45,
      modulprotokollMonate: 36,
      lohnunterlagenMonate: 36,
      individuell: { notiz: "erhalten", tage: 14 },
      zuletztGeraeumt: HEUTE,
    });
    /* Halte-Priorität: Sperren unter aufbewahrung.loeschsperren wirken auch in fristenAenderungVorschau. */
    const mAufbSperre = {
      id: "m-aufb-sp",
      aufbewahrung: {
        plandatenMonate: 24,
        mitteilungenMonate: 24,
        loeschsperren: [{
          id: "sp-aufb-1",
          mandantId: "m-aufb-sp",
          status: "aktiv",
          umfang: "datenklasse",
          datenklassen: ["mitteilungenMonate"],
          gueltigAb: "2027-01-01",
        }],
      },
      nachrichten: [{ id: "n1", datum: "2025-06-01", text: "Synth" }],
    };
    const spVorschau = fristenAenderungVorschau(mAufbSperre, { mitteilungenMonate: 6 }, HEUTE);
    expect(spVorschau.ok).toBe(true);
    expect(spVorschau.klassen.mitteilungenMonate.aktiveSperren).toBe(1);
    expect(spVorschau.klassen.mitteilungenMonate.gesperrtDurchSperre).toBe(1);
  });

  it("verwaltet Löschsperren mandantengebunden, ohne Endlossperren und fail-closed bei ungültigem Datum", () => {
    const ohneWv = sperreAnlegen([], {
      id: "sp-1", mandantId: "m1", grund: "Rechtsverfahren dokumentiert",
      umfang: "datenklasse", datenklassen: ["mitteilungen"], verantwortlich: "leitung",
      gueltigAb: "2027-01-01", art: "rechtsstreit",
    }, { heuteIso: HEUTE, mandantId: "m1" });
    expect(ohneWv.ok).toBe(false);

    const angelegt = sperreAnlegen([], {
      id: "sp-2", mandantId: "m1", grund: "Beweissicherung Betrieb",
      umfang: "datenklasse", datenklassen: ["mitteilungen"], verantwortlich: "leitung",
      gueltigAb: "2027-01-01", wiedervorlageAm: "2027-01-10", art: "beweissicherung",
    }, { heuteIso: HEUTE, mandantId: "m1" });
    expect(angelegt.ok).toBe(true);
    expect(sperrenAktivFuerKlasse(angelegt.liste, "mitteilungen", HEUTE, { mandantId: "m1" })).toHaveLength(1);
    expect(sperrenAktivFuerKlasse(angelegt.liste, "mitteilungen", "ungueltig", { mandantId: "m1" })).toHaveLength(1);
    expect(sperrenWiedervorlageFaellig(angelegt.liste, HEUTE).map((s) => s.id)).toEqual(["sp-2"]);

    const aufgehoben = sperreAufheben(angelegt.liste, "sp-2", {
      grund: "Verfahren abgeschlossen", durch: "leitung", am: HEUTE,
    }, { heuteIso: HEUTE, mandantId: "m1" });
    expect(aufgehoben.ok).toBe(true);
    expect(aufgehoben.sperre.status).toBe("aufgehoben");
    expect(sperrenAktivFuerKlasse(aufgehoben.liste, "mitteilungen", HEUTE, { mandantId: "m1" })).toHaveLength(0);
    expect(sperreAktualisieren(aufgehoben.liste, "sp-2", { status: "aktiv" }, { heuteIso: HEUTE, mandantId: "m1" }).ok).toBe(false);
  });
});

describe("S-9 Blöcke 3 & 4 (Kommunikation, Branchen/Qualifikation & Lohnklassen)", () => {
  it("Block 3: prüft alle 10 Kommunikationsklassen, schützt offene Notrufe, BewachV und hält Vorläufiges zurück", () => {
    const m = {
      id: "m-b3",
      nachrichten: [
        { id: "n1", datum: "2022-01-01", text: "Alt" },
        { id: "n2", datum: "2022-01-01", art: "wachbuch", text: "Wachbucheintrag" },
      ],
      notrufe: [{ id: "nr1", offen: true, datum: "2022-01-01" }],
      anfragen: [{ id: "a1", typ: "abwesenheit", status: "genehmigt", von: "2026-01-01", bis: "2026-01-02", text: "Grund" }],
      loeschsperren: [],
    };
    const res = kommunikationFaellig(m, HEUTE);
    expect(res.ok).toBe(true);
    expect(res.nurVorschau).toBe(true);
    expect(res.verknuepfteDatenGeschuetzt).toBe(true);
    expect(Object.keys(res.klassen)).toHaveLength(10);
    expect(res.gesamtFaellig).toBe(0);
    expect(res.klassen.mitteilungen.zurueckgehalten).toBe(1);
    expect(res.klassen.mitteilungen.geschuetztBewachv).toBe(1);
    expect(res.klassen.notrufe.geschuetztOffen).toBe(1);
    expect(res.freitexteGruendeFrist).toBe(1);
  });

  it("Block 4: prüft alle 10 Branchen-/Qualifikations-/Lohnklassen samt 6 getrennter LOHN_AUFBEWAHRUNGSKLASSEN", () => {
    expect(Object.keys(LOHN_AUFBEWAHRUNGSKLASSEN)).toHaveLength(6);
    for (const def of Object.values(LOHN_AUFBEWAHRUNGSKLASSEN)) {
      expect(def.loeschbarOhnePruefung).toBe(false);
    }

    const m = {
      id: "m-b4",
      personen: [{
        id: "p1",
        qualifikationsnachweise: [
          { id: "q-gueltig", ablauf: "2028-01-01" },
          { id: "q-abgelaufen", ablauf: "2023-01-01" },
        ],
        beauftragungen: [{ id: "b-aktiv", status: "aktiv" }],
      }],
      wachbuch: { "w1|2020-01-01": { id: "w1", text: "Eintrag" } },
      objektberichte: [{ id: "ob1", datum: "2020-01-01" }],
      tarifVerlauf: [{ id: "tv1", gueltigBis: "2022-01-01" }],
      monatsabschluss: { "2020-01": { abgeschlossen: true, lohnexportiert: true, revisionen: [{ zeilen: [{ a: 1 }] }] } },
    };
    const res = branchenUndQualiFaellig(m, HEUTE);
    expect(res.ok).toBe(true);
    expect(res.wechselLoeschtNichts).toBe(true);
    expect(Object.keys(res.klassen)).toHaveLength(10);
    expect(res.gesamtFaellig).toBe(0);
    expect(res.klassen.qualifikationenAbgelaufen.geschuetzt).toBe(1);
    expect(res.klassen.qualifikationenAbgelaufen.zurueckgehalten).toBe(1);
    expect(res.klassen.beauftragungen.geschuetzt).toBe(1);
    expect(res.klassen.unterweisungen.getrenntVonBeauftragung).toBe(true);
    expect(res.klassen.beauftragungen.getrenntVonUnterweisung).toBe(true);
    expect(res.klassen.tarifversionen.wechselLoeschtNichts).toBe(true);
    expect(res.klassen.wachbuch.bewachvSonderregel).toBe(true);
    expect(res.klassen.objektberichte.bewachvSonderregel).toBe(true);
    expect(res.klassen.korrekturabrechnungen.folgtLohnklasse).toBe(true);
    expect(res.lohnNachRechtsklasse.unklar.zurueckgehalten).toBeGreaterThanOrEqual(1);
  });
});

describe("S-9 Block 5 (Vertrags-, Vorfalls- und Support-Aufbewahrung)", () => {
  it("rechnet 31.12. + 6 Jahre, trennt Rechnungen strikt und setzt AUFB-VERTRAG-*/VORFALL-* um", () => {
    expect(kalenderjahresEndePlusJahre("2027-03-15", 6)).toBe("2033-12-31");

    const rechnung = klassifiziereVertragsDokument({ typ: "rechnung", erstelltAm: "2027-03-15" });
    expect(rechnung).toMatchObject({ ok: true, klasse: BUCHHALTUNG_KLASSE, alsKommunikationGruppierbar: false });

    const overrideAbgewiesen = klassifiziereVertragsDokument({
      typ: "rechnung",
      manuelleKlasse: "vertragskorrespondenz",
      ueberschriebenDurch: "betreiber-1",
      ueberschriebenGrund: "Darf nicht als Kommunikation eingestuft werden",
    });
    expect(overrideAbgewiesen).toMatchObject({ ok: false, code: "BUCHHALTUNG_NICHT_ALS_KOMMUNIKATION" });

    const komm = aufbewahrungsfristBerechnen(
      { typ: "vertragskorrespondenz", erstelltAm: "2027-03-15" },
      { heute: "2034-01-01" },
    );
    expect(komm).toMatchObject({
      ok: true,
      fristEnde: "2033-12-31",
      status: "regel_vorlaeufig",
      darfAutomatischLoeschen: false,
    });
    expect(komm.klassifizierung.regelId).toBe("AUFB-VERTRAG-KOMM-01");

    const vorfall = aufbewahrungsfristBerechnen(
      { typ: "vorfall_dokumentation", abgeschlossenAm: "2027-03-10" },
      { heute: "2030-03-11" },
    );
    expect(vorfall).toMatchObject({
      ok: true,
      fristEnde: "2030-03-10",
      erforderlichkeitsPruefung: true,
      erforderlichkeitsPruefungFaellig: true,
      status: "regel_vorlaeufig",
      darfAutomatischLoeschen: false,
    });
    expect(vorfall.klassifizierung.regelId).toBe("AUFB-VORFALL-INFO-01");

    const alarmOffen = aufbewahrungsfristBerechnen(
      { schluessel: "vertragsalarm:1", verarbeitetAm: "2027-01-01", neuzustellungAusgeschlossen: false },
      { heute: "2027-03-01" },
    );
    expect(alarmOffen).toMatchObject({
      ok: true,
      fristEnde: null,
      status: "NEUZUSTELLUNG_NICHT_AUSGESCHLOSSEN",
      darfAutomatischLoeschen: false,
    });

    const alarmBereit = aufbewahrungsfristBerechnen(
      { schluessel: "vertragsalarm:1", verarbeitetAm: "2027-01-01", neuzustellungAusgeschlossen: true },
      { heute: "2027-02-05" },
    );
    expect(alarmBereit).toMatchObject({
      ok: true,
      fristEnde: "2027-01-31",
      status: "regel_vorlaeufig",
      darfAutomatischLoeschen: false,
    });
    expect(alarmBereit.klassifizierung.regelId).toBe("AUFB-VERTRAG-ALARM-01");

    expect(aufbewahrungssperrePruefen([{ grund: "beweissicherung", umfang: "gesamtkundenbestand" }]).ok).toBe(false);
    expect(betreiberNachweisZugriffPruefen({ akteurRolle: "leitung", klasse: "vertragskorrespondenz" })).toMatchObject({
      ok: false, code: "NUR_BETREIBER_STEUERUNG",
    });
    expect(betreiberNachweisZugriffPruefen({ akteurRolle: "betreiber", klasse: "vertragskorrespondenz" }).ok).toBe(true);
  });
});

describe("S-9 Block 6 (Staffel Variante 1, OP-10, Auslaufzeit, Bücher & Restore-Schutz)", () => {
  it("bildet Variante 1, OP-10 ohne belegte Endlöschfrist und +30d-Sperrmerkerpuffer ab", () => {
    expect(SICHERUNGS_STAFFEL_VARIANTE_1).toMatchObject({
      id: "variante1",
      inApp: 30,
      inAppMaxNeueste: 20,
      datenschutzVorlauf: 7,
      resticTaeglich: 14,
      resticWoechentlich: 18,
      resticMonatlich: 0,
      objektversionenAlt: 5,
      lokaleServerkopien: 7,
      rueckwegkopien: 14,
      restoreTemp: 1,
      restoreTempStunden: 24,
      gesamtzielNachLoeschungTage: 60,
      letzteBrauchbareSicherungSchuetzen: true,
    });
    expect(RESTIC_STAFFEL_VARIANTE_1_OPTIONEN).toEqual(["--keep-daily", "14", "--keep-within-weekly", "18d"]);

    expect(ACRONIS_IONOS_OP10).toMatchObject({
      quelle: "OP-10",
      versionen: 14,
      unveraenderlichTage: 14,
      modus: "governance",
      speicherRegion: "Europa",
      kennungen: ["BER1-ARP-01", "FRA2"],
      maxEndloeschungBelegt: false,
      offeneFragen: ["Q4", "Q5"],
      darfEndloeschfristZusagen: false,
    });

    expect(SICHERHEITSPUFFER_TAGE).toBe(30);
    expect(sperrmerkerMindestTage(60)).toBe(90);
    expect(sperrmerkerMindestTage(null)).toBeNull();
    expect(sperrmerkerMindestTage(-1)).toBeNull();

    const intern = berechneEffektiveAuslaufzeit({
      ketten: [{
        name: "restic-kette",
        inAppTage: 30,
        laufIntervallTage: 1,
        resticTage: 18,
        rotationsVerzugTage: 2,
        objektversionenTage: 7,
        acronisAktiv: false,
      }],
    });
    expect(intern).toMatchObject({
      belegteMaxTage: 58,
      imGesamtziel: true,
      sperrmerkerMindestTage: 88,
      darfEndloeschfristZusagen: true,
    });

    const mitAcronis = berechneEffektiveAuslaufzeit({
      ketten: [{ name: "vps-acronis", inAppTage: 30, laufIntervallTage: 1, acronisAktiv: true }],
    });
    expect(mitAcronis).toMatchObject({
      belegteMaxTage: null,
      offenDurchExterne: true,
      acronisAktiv: true,
      darfEndloeschfristZusagen: false,
      offeneFragen: ["Q4", "Q5"],
    });

    const alter = bewerteSicherungsAlter([
      { kategorie: "resticMonatlich", erstelltAm: "2027-01-10T00:00:00.000Z" },
      { kategorie: "inApp", erstelltAm: "2026-11-01T00:00:00.000Z", letzteBrauchbare: true },
      { kategorie: "inApp", erstelltAm: "2026-11-02T00:00:00.000Z" },
    ], "2027-01-15T00:00:00.000Z");
    expect(alter.ok).toBe(false);
    expect(alter.verstoesse.map((v) => v.code)).toContain("monatssicherung_unzulaessig");
    expect(alter.verstoesse.map((v) => v.code)).toContain("letzte_brauchbare_ueberaltert");
    expect(alter.verstoesse.map((v) => v.code)).toContain("ablauf_ueberschritten");
    expect(alter.geschuetzteAusnahmen).toHaveLength(1);
    expect(alter.geschuetzteAusnahmen[0].darfLoeschen).toBe(false);
  });

  it("deckelt SICHERUNGS_PLAN_VARIANTE_1 auch die 20 neuesten auf 30 Tage — außer der letzten brauchbaren Sicherung", () => {
    expect(SICHERUNGS_PLAN_VARIANTE_1).toEqual({
      neuesteBehalten: 20,
      taeglichTage: 14,
      woechentlichTage: 18,
      hoechstalterTage: 30,
      neuesteDeckeltHoechstalter: true,
    });
    const jetzt = new Date("2027-01-15T00:00:00.000Z");
    const eintraege = Array.from({ length: 20 }, (_, i) => ({
      key: `sicherung:r1:alt-${i}`,
      marke: `2026-12-01-00-00-${String(i).padStart(2, "0")}`,
      meta: {
        zeit: new Date(jetzt.getTime() - (35 + i) * 86400000).toISOString(),
        automatisch: "ja",
        durch: "automatisch",
        ...(i === 0 ? { verwendbar: true } : {}),
      },
    }));
    const plan = sicherungsPlan(eintraege, jetzt, SICHERUNGS_PLAN_VARIANTE_1);
    expect(plan.letzteVerwendbareGeschuetzt).toEqual(["sicherung:r1:alt-0"]);
    expect(plan.weg).toHaveLength(19);
    expect(plan.alterWarnung).toBe(true);
  });

  it("hält Löschbuch-Bereinigung, Widerrufbuch-Marker und 10-Kategorien-Restore-Checkliste fail-closed", () => {
    const lb = loeschbuchBereinigungsPlan({ eintraege: [] }, {
      nichtKettenMetadaten: [{ schluessel: "s9:nachweis-1", erstelltAm: "2020-01-01T00:00:00.000Z" }],
      jetzt: "2027-01-15T00:00:00.000Z",
    });
    expect(lb).toMatchObject({ automatischAusfuehren: false, darfKuerzen: false, mitteGeloescht: 0 });
    expect(lb.blockiertDurch).toContain("sicherung_auslauf_unbelegt");
    expect(lb.blockiertDurch).toContain("checkpoint_fehlt");
    expect(lb.geschuetzteNebenablagen).toEqual(["s9:nachweis-1"]);

    const wb = widerrufbuchMarkerBewertung(
      { eintraege: { a: { am: "2020-01-01T00:00:00.000Z" } }, verwalter: {}, betriebe: { b1: {} }, regime: { r1: {} } },
      {
        nichtKettenMetadaten: [{ schluessel: "sla:vertrag:1", erstelltAm: "2020-01-01T00:00:00.000Z" }],
        jetzt: "2027-01-15T00:00:00.000Z",
      },
    );
    expect(wb).toMatchObject({
      automatischAusfuehren: false,
      darfEntfernen: false,
      mitteGeloescht: 0,
      dauerhaftGeschuetzt: { betriebe: 1, regime: 1 },
    });
    expect(wb.blockiertDurch).toContain("sicherung_auslauf_unbelegt");
    expect(wb.blockiertDurch).toContain("zugang_oder_token_potenziell_nutzbar");
    expect(wb.geschuetzteNebenablagen).toEqual(["sla:vertrag:1"]);

    const checkOffen = restoreSchutzCheckliste();
    expect(RESTORE_SCHUTZ_KATEGORIEN).toHaveLength(10);
    expect(checkOffen.alleGeprueft).toBe(false);
    expect(checkOffen.fehlendeKategorien).toHaveLength(10);
    expect(checkOffen.letzteBrauchbareSicherungSchuetzen).toBe(true);
    expect(checkOffen.nebenablagenPraefixe).toBe(RESTORE_NEBENABLAGEN);

    const alleOk = Object.fromEntries(RESTORE_SCHUTZ_KATEGORIEN.map((k) => [k.schluessel, "geprueft"]));
    expect(restoreSchutzCheckliste({ schutzStatus: alleOk }).alleGeprueft).toBe(true);
    const mitUngeklaert = restoreSchutzCheckliste({ schutzStatus: alleOk, ungeklaerteKategorien: ["op09Nebenablagen"] });
    expect(mitUngeklaert.alleGeprueft).toBe(false);
    expect(mitUngeklaert.fehlendeKategorien).toEqual(["op09Nebenablagen"]);
    expect(mitUngeklaert.kategorien.find((k) => k.schluessel === "op09Nebenablagen")?.status).toBe("ungeklaert");

    /* betriebWiederherstellen: fehlender externer Beleg, ungeklärter Zustand & Individualwerte. */
    const basisAlt = {
      id: "m-r1",
      personen: [{ id: "l1", rolle: "leitung", vorname: "L", nachname: "E" }],
      aufbewahrung: {
        plandatenMonate: 24,
        aushaengeTageNachAblauf: 90,
        individuell: { nested: true, tage: 30 },
        fristenHistorie: [{ version: 1, zeitIso: "2027-01-01T10:00:00.000Z" }],
      },
    };
    const sicherungR = {
      umfang: "betrieb",
      mandantId: "m-r1",
      mandant: {
        id: "m-r1",
        personen: [{ id: "l1", rolle: "leitung", vorname: "L", nachname: "E" }],
        aufbewahrung: { plandatenMonate: 24, aushaengeTageNachAblauf: 14 },
      },
      erzeugt: "2027-01-01T08:00:00.000Z",
    };
    const sitzR = { rolle: "leitung", person: "l1", betrieb: 0 };
    const wOhneNachweis = betriebWiederherstellen(
      { version: 9, stand: 1, session: null, mandanten: [basisAlt] },
      sicherungR,
      sitzR,
      { marke: "2027-01-01-08-00-00-0001", heute: new Date("2027-01-15T10:00:00.000Z"), datenschutz: "an" },
    );
    expect(wOhneNachweis.wiederaufnahmeGesperrt).toBe(true);
    expect(wOhneNachweis.zurueckgehalteneKategorien).toContain("op09Nebenablagen");
    expect(wOhneNachweis.schutzCheckliste.kategorien.find((k) => k.schluessel === "op09Nebenablagen")?.status).toBe("erforderlich_extern");
    expect(wOhneNachweis.bestand.mandanten[0].aufbewahrung).toMatchObject({
      aushaengeTageNachAblauf: 90,
      individuell: { nested: true, tage: 30 },
      fristenHistorie: [{ version: 1, zeitIso: "2027-01-01T10:00:00.000Z" }],
    });

    const wTeilweise = betriebWiederherstellen(
      { version: 9, stand: 1, session: null, mandanten: [{ id: "m-r1", personen: basisAlt.personen }] },
      sicherungR,
      sitzR,
      {
        marke: "2027-01-01-08-00-00-0001",
        heute: new Date("2027-01-15T10:00:00.000Z"),
        datenschutz: "aus",
        schutzNachweis: { loeschbuchPruefbar: true, kontobuchPruefbar: true },
      },
    );
    expect(wTeilweise.bestand.mandanten[0].aufbewahrung).toBeUndefined();
    expect(wTeilweise.schutzCheckliste.kategorien.find((k) => k.schluessel === "geloeschteKonten")?.status).toBe("erforderlich_extern");
    expect(wTeilweise.schutzCheckliste.kategorien.find((k) => k.schluessel === "widerrufeneZweifaktoren")?.status).toBe("erforderlich_extern");

    const wDefektSperre = betriebWiederherstellen(
      { version: 9, stand: 1, session: null, mandanten: [{ ...basisAlt, loeschsperren: "kaputt" }] },
      sicherungR,
      sitzR,
      { marke: "2027-01-01-08-00-00-0001", heute: new Date("2027-01-15T10:00:00.000Z"), datenschutz: "aus" },
    );
    expect(wDefektSperre.wiederaufnahmeGesperrt).toBe(true);
    expect(wDefektSperre.schutzCheckliste.kategorien.find((k) => k.schluessel === "sperrenVertragsstaende")?.status).toBe("fehler");

    for (const nachweis of [
      { ungeklaerteKategorien: ["op09Nebenablagen"] },
      { zustellstandGeklaert: false },
      { kategorienStatus: { sperrenVertragsstaende: "ungeklaert" } },
    ]) {
      const abgewiesen = betriebWiederherstellen(
        { version: 9, stand: 1, session: null, mandanten: [basisAlt] },
        sicherungR,
        sitzR,
        { marke: "2027-01-01-08-00-00-0001", heute: new Date("2027-01-15T10:00:00.000Z"), datenschutz: "aus", schutzNachweis: nachweis },
      );
      expect(abgewiesen).toMatchObject({ status: 503, code: "RESTORE_SCHUTZ_UNPRUEFBAR" });
    }
  });
});

describe("S-9 §11 Konsolidierte Erstfreigabe-Vorlage (read-only, zero PII)", () => {
  it("erstellt eine tief eingefrorene, PII-freie Vorlage mit gesperrter Destruktivwirkung", () => {
    const vorlage = erstelleErstfreigabeVorlage({
      laufErgebnis: { raum: "Geheimfirma GmbH", name: "Erika Mustermann", sicherungenFaellig: 2 },
      sicherungen: [{ alterTage: 40, meta: { verwendbar: true, name: "Kundenname" } }],
      loeschsperren: [{ bereich: "mitteilungen", grund: "rechtsstreit", anzahl: 1 }],
      acronisNachweisStatus: ACRONIS_IONOS_OP10,
      jetztIso: "2027-01-15T12:00:00.000Z",
    });

    expect(vorlage.format).toBe(S9_ERSTFREIGABE_FORMAT);
    expect(vorlage.paragraph).toBe(S9_ERSTFREIGABE_PARAGRAPH);
    expect(vorlage.readOnly).toBe(true);
    expect(vorlage.zeroPii).toBe(true);
    expect(Object.isFrozen(vorlage)).toBe(true);
    expect(vorlage.betroffeneDatenklassen).toHaveLength(55);
    expect(vorlage.rechtsgrundlagen).toHaveLength(55);
    expect(vorlage.vorschauLauf).toMatchObject({
      modus: "vorschau",
      freigabeErteilt: false,
      destruktivGesperrt: true,
      resticPruneAutomatisch: false,
    });
    const offeneIds = vorlage.offenePflichtnachweise.map((o) => o.id);
    for (const pflicht of ["ACRONIS-Q4", "ACRONIS-Q5", "OP-02", "OP-03", "GATE-LOESCHWIRKUNG", "GATE-REGELREGISTER", "REGELN-VORLAEUFIG"]) {
      expect(offeneIds, pflicht).toContain(pflicht);
    }
    const text = JSON.stringify(vorlage);
    for (const pii of ["Geheimfirma", "Erika Mustermann", "Kundenname"]) {
      expect(text).not.toContain(pii);
    }

    const hinweis = erstelleErstfreigabeHinweis({ jetztIso: "2027-01-15T12:00:00.000Z" });
    expect(hinweis).toMatchObject({
      destruktivGesperrt: true,
      resticPruneAutomatisch: false,
      betroffeneDatenklassenAnzahl: 55,
      demoAltDatenGeloescht: 0,
    });
  });

  it("Wave F: normiert UI-Umfang mandant -> betrieb (inkl. leer -> [] / alle), klasse -> datenklasse und weist unbekannten Umfang ab", () => {
    const basis = {
      grund: "Laufende Betriebspruefung",
      verantwortlicheRolle: "leitung",
      wiedervorlageAm: "2027-06-01",
    };
    const mandantOhneKlassen = sperreEingabePruefen({ ...basis, umfang: "mandant" });
    expect(mandantOhneKlassen).toMatchObject({ ok: true, umfang: "betrieb", klassen: [] });
    const mandantLeereKlassen = sperreEingabePruefen({ ...basis, umfang: "mandant", klassen: [] });
    expect(mandantLeereKlassen).toMatchObject({ ok: true, umfang: "betrieb", klassen: [] });

    const angelegt = sperreAnlegen([], {
      id: "sp-wavef-1",
      mandantId: "m-wavef",
      grund: mandantOhneKlassen.grund,
      umfang: mandantOhneKlassen.umfang,
      datenklassen: mandantOhneKlassen.klassen,
      verantwortlich: mandantOhneKlassen.verantwortlicheRolle,
      gueltigAb: HEUTE,
      gueltigBis: null,
      wiedervorlageAm: mandantOhneKlassen.wiedervorlageAm,
      art: "weisung",
    }, { heuteIso: HEUTE, mandantId: "m-wavef" });
    expect(angelegt.ok).toBe(true);
    expect(angelegt.sperre.zusammenfassung).toContain("umfang=betrieb");
    expect(angelegt.sperre.zusammenfassung).toContain("klassen=alle");
    expect(sperrenAktivFuerKlasse(angelegt.liste, "plandaten", HEUTE, { mandantId: "m-wavef" })).toHaveLength(1);
    expect(sperrenAktivFuerKlasse(angelegt.liste, "mitteilungen", HEUTE, { mandantId: "m-wavef" })).toHaveLength(1);

    const klasseNorm = sperreEingabePruefen({ ...basis, umfang: "klasse", klassen: ["mitteilungen"] });
    expect(klasseNorm).toMatchObject({ ok: true, umfang: "datenklasse", klassen: ["mitteilungen"] });
    expect(sperreEingabePruefen({ ...basis, umfang: "klasse", klassen: [] })).toMatchObject({ ok: false, code: "KLASSEN_FEHLEN" });
    expect(sperreEingabePruefen({ ...basis, umfang: "unbekannt", klassen: ["mitteilungen"] })).toMatchObject({ ok: false, code: "UMFANG_UNGUELTIG" });
  });
});
