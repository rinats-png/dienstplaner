/* ==========================================================================
   W14-B — Tiefenprüfung P1-Kernabläufe:
   1. Planentwurf & Veröffentlichung (RB-3 kunde gesperrt, Entwurf vs. veröffentlicht,
      aenderungsuebersicht Entwurfsfilter, Wiederholung/Konflikt)
   2. Jahresansicht & Schichtfolge (200 Personen, leere Einheiten/Dienstarten,
      partieller null-Ist-Wert, Soll null, archiviert-Filter)
   3. Urlaubsrunde, Tauschbörse & Wunschdienste (Sperre gegen doppelte Genehmigung,
      Selbstservice-Grenzen in urlaubsrundeZusammen, Partnerwechsel-Schutz in
      tauschZustimmungFehler, fail-closed wartetAufGegenseite/genehmigungVeraltet,
      null-sichere Aktionen und Wunschdienste-Anzeige)
   4. AusfallVorschlag-UI-Restpunkt (Hauptperson aus `weitere` bereinigen)
   ========================================================================== */
import { describe, it, expect, vi, afterEach } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { planFreigabeAktiv, istEntwurfstag, entwurfVerbergenFuer } from "../server/lib/planfreigabe.mjs";
import { darfPlanFreigeben, zusammenfuehren, PLAN_FREIGEBEN_GRUND } from "../server/lib/rechte.mjs";
import { veroeffentlichenAktion } from "../server/lib/plan-veroeffentlichen.mjs";
import { entwurfZellenHash, aufgeloesterMonat, planInhaltHash } from "../server/lib/entwurfsmodell.mjs";
import { tauschZustimmungFehler } from "../server/lib/tausch-gegenseite.mjs";
import { meineAenderungen } from "../server/lib/intelligence/funktionen/aenderungsuebersicht.mjs";
import { planZellen } from "../server/lib/engine/aenderungen.mjs";
import { genehmigungVeraltet } from "../src/lib/veraltet.js";
import { aktionenAssistenz } from "../src/app/aktionen/assistenz.js";
import { aktionenPlan } from "../src/app/aktionen/plan.js";
import { Jahresansicht } from "../src/ansichten/jahresansicht.jsx";
import { JahresKarten } from "../src/komponenten/uebersichten-2.jsx";
import { Schichtfolge } from "../src/ansichten/schichtfolge.jsx";
import { Tauschboerse } from "../src/ansichten/tauschboerse.jsx";
import { AntraegeGeteilt } from "../src/ansichten/antraegegeteilt.jsx";
import { Wunschdienste } from "../src/ansichten/wunschdienste.jsx";
import { AusfallFormular, AUSFALL_TEXTE } from "../src/ansichten/intelligence/AusfallVorschlag.jsx";
import { MATRIX_STD } from "../src/lib/rollen.js";
import { heute } from "../src/lib/datum.js";
import { addDays } from "../src/regelwerk.js";

afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

const kopie = (x) => JSON.parse(JSON.stringify(x));
const person = (id, rolle = "mitarbeiter", extra = {}) => ({
  id, vorname: `V${id}`, nachname: `N${id}`, rolle, bereich: "e1", status: "aktiv",
  eintritt: "2020-01-01", wochenstunden: 40, qualifikationen: [],
  zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }], ...extra,
});
const basisBetrieb = (extra = {}) => ({
  id: "m1", name: "Haus", bundesland: "BY", einheitLabel: "Wohnbereich",
  einheiten: [{ id: "e1", name: "WB 1", versatz: 0, versatzTage: 0, farbe: "#336699" }],
  dienstarten: [
    { id: "F", name: "Früh", kurz: "F", start: "06:00", ende: "14:00", pause: 30, farbe: "#226688" },
    { id: "S", name: "Spät", kurz: "S", start: "14:00", ende: "22:00", pause: 30, farbe: "#885522" },
  ],
  zyklus: { wochen: 1, tage: ["F", "F", "S", "S", "-", "-", "-"], vorlage: null },
  anker: "2026-01-05",
  personen: [person("a1"), person("a2"), person("a3"), person("l1", "leitung", { bereich: "ALLE" }), person("p1", "planer", { bereich: "ALLE" })],
  abweichungen: {}, abwesenheiten: [], erfassung: {}, einstempeln: {}, anfragen: [],
  aenderungen: [], nachrichten: [], bestaetigungen: [], wuensche: [], freigaben: {}, qualifikationen: [],
  einstellungen: { planFreigabePflicht: true, sollWochenstunden: 38.5, maxFolge: 6, maxUrlaubJeEinheit: 1 },
  matrix: MATRIX_STD,
  ...extra,
});

/* ==========================================================================
   1. Planentwurf & Veröffentlichung
   ========================================================================== */
describe("W14-B Planentwurf & Veröffentlichung", () => {
  it("planfreigabe: Entwurfstag fail-closed, Altrolle kunde ohne plan.publish", () => {
    const m = basisBetrieb({ freigaben: { "2099-06": { stand: 1 } } });
    expect(planFreigabeAktiv(m)).toBe(true);
    expect(istEntwurfstag(m, "2099-05-10", "2099-05-01")).toBe(true);
    expect(istEntwurfstag(m, "2099-06-10", "2099-05-01")).toBe(false);
    expect(istEntwurfstag(m, "2099-05-01", "2099-05-01")).toBe(false);
    expect(istEntwurfstag(m, "kaputt", "2099-05-01")).toBe(true);
    expect(entwurfVerbergenFuer(m, "mitarbeiter")).toBe(true);
    expect(entwurfVerbergenFuer(m, "planer")).toBe(false);
    expect(darfPlanFreigeben("kunde")).toBe(false);
    expect(darfPlanFreigeben("leitung")).toBe(true);
    expect(darfPlanFreigeben("planer")).toBe(true);
  });

  it("veroeffentlichenAktion: Altrolle kunde wird mit 403 gesperrt; Leitung prüft und veröffentlicht; Wiederholung -> 409 bereits-veroeffentlicht", async () => {
    const wurzel = await mkdtemp(path.join(tmpdir(), "centric-w14b-"));
    const vorherDaten = process.env.CENTRIC_DATEN;
    const vorherAblage = process.env.CENTRIC_ABLAGE;
    process.env.CENTRIC_DATEN = wurzel;
    process.env.CENTRIC_ABLAGE = "dateien";
    try {
      const { getStore } = await import("../server/lib/ablage.mjs");
      const { bestandSchreiben, bestandLesen } = await import("../server/lib/bestand.mjs");
      const store = getStore({ name: "centric", consistency: "strong" });
      const ym = "2099-07";
      const basisV = basisBetrieb({ abweichungen: { [`a1|${ym}-10`]: "F" } });
      const inhalt1 = planInhaltHash(aufgeloesterMonat(basisV, ym));
      const m0 = basisBetrieb({
        einstellungen: { planFreigabePflicht: true, sollWochenstunden: 38.5, maxFolge: 6, maxUrlaubJeEinheit: 1, entwurfsmodell: { aktiv: true, seit: "2026-01-01", von: "l1" } },
        abweichungen: { [`a1|${ym}-10`]: "F" },
        entwurfAbweichungen: { [`a1|${ym}-10`]: { wert: "S", basis: "F", herkunft: "mensch", am: "2099-06-01T10:00:00.000Z", von: "l1" } },
        veroeffentlichung: { [ym]: { version: 1, inhalt: inhalt1, am: "2099-06-01T09:00:00.000Z", von: "l1", rolle: "leitung", art: "veroeffentlichung",
          verlauf: [{ version: 1, art: "veroeffentlichung", am: "2099-06-01T09:00:00.000Z", von: "l1", inhalt: inhalt1, geaendert: 1 }] } },
        freigaben: { [ym]: { stand: 1, zeit: "2099-06-01T09:00:00.000Z", durch: null } },
      });
      m0.entwuerfe = { [ym]: { status: "offen", basisVersion: 1, entwurf: entwurfZellenHash(m0, ym), geaendertAm: "2099-06-01T10:00:00.000Z", zurPruefung: null } };
      await bestandSchreiben(store, "w14b", { version: 9, stand: 1, mandanten: [m0] }, { durch: "Pruefung" });
      const rumpf = { ym, basisVersion: 1, entwurf: m0.entwuerfe[ym].entwurf };
      const jetzt = new Date("2099-06-02T10:00:00Z");

      const kundeRes = await veroeffentlichenAktion({ store, sitzung: { bestand: "w14b", mandantId: "m1", rolle: "kunde", person: "l1" }, rumpf, jetzt }, true);
      expect(kundeRes.status).toBe(403);
      expect(kundeRes.daten.code).toBe("keine-berechtigung");

      const pruef = await veroeffentlichenAktion({ store, sitzung: { bestand: "w14b", mandantId: "m1", rolle: "leitung", person: "l1" }, rumpf, jetzt }, true);
      expect(pruef.status, JSON.stringify(pruef.daten)).toBe(200);
      expect(pruef.daten).toMatchObject({ ok: true, aenderungen: 1, konflikte: 0 });
      expect((await bestandLesen(store, "w14b")).bestand.mandanten[0].veroeffentlichung[ym].version).toBe(1);

      const pub = await veroeffentlichenAktion({ store, sitzung: { bestand: "w14b", mandantId: "m1", rolle: "leitung", person: "l1" }, rumpf: { ...rumpf, bestaetigt: true }, jetzt }, true);
      expect(pub.status, JSON.stringify(pub.daten)).toBe(200);
      expect(pub.daten).toMatchObject({ ok: true, geschrieben: true, version: 2 });

      const wieder = await veroeffentlichenAktion({ store, sitzung: { bestand: "w14b", mandantId: "m1", rolle: "leitung", person: "l1" }, rumpf: { ...rumpf, bestaetigt: true }, jetzt }, true);
      expect(wieder.status).toBe(409);
      expect(wieder.daten.code).toBe("bereits-veroeffentlicht");

      const alt = { version: 9, stand: 1, mandanten: [basisBetrieb({ einstellungen: { planFreigabePflicht: true } })] };
      const neu = kopie(alt);
      neu.mandanten[0].einstellungen.planFreigabePflicht = false;
      expect(zusammenfuehren(alt, neu, { rolle: "kunde", person: null, betrieb: 0, mandantId: "m1" }).verweigert).toBe(PLAN_FREIGEBEN_GRUND);
    } finally {
      if (vorherDaten === undefined) delete process.env.CENTRIC_DATEN; else process.env.CENTRIC_DATEN = vorherDaten;
      if (vorherAblage === undefined) delete process.env.CENTRIC_ABLAGE; else process.env.CENTRIC_ABLAGE = vorherAblage;
      await rm(wurzel, { recursive: true, force: true });
    }
  });

  it("meineAenderungen blendet unveröffentlichte Entwurfstage aus", async () => {
    const von = "2099-07-09", bis = "2099-07-11";
    const altM = basisBetrieb({ freigaben: {}, abweichungen: { "a1|2099-07-10": "F" }, einstellungen: { planFreigabePflicht: true } });
    const neuM = basisBetrieb({ freigaben: {}, abweichungen: { "a1|2099-07-10": "S" }, einstellungen: { planFreigabePflicht: true } });
    const altZ = planZellen(altM, { von, bis, heute: "2099-07-01" });
    const erg = await meineAenderungen({
      sitzung: { rolle: "mitarbeiter", person: "a1", bestand: "w14b", betrieb: 0 },
      anfrage: { zeitraum: { von, bis } },
      heute: "2099-07-01",
      ladeBestand: async () => ({ version: 9, mandanten: [neuM] }),
      ladeStand: async () => ({ zellen: altZ, am: "2099-07-01T08:00:00Z" }),
      schalter: { prozess: () => "an", laufzeit: () => "an" },
      funktionenFreigegeben: ["F15"],
    });
    expect(erg.status).toBe("ok");
    expect(erg.ereignisse).toEqual([]);
  });
});

/* ==========================================================================
   2. Jahresansicht & Schichtfolge
   ========================================================================== */
describe("W14-B Jahresansicht & Schichtfolge", () => {
  it("Jahresansicht paginiert 200 Personen ab 60 Einträgen und verträgt leere Einheiten ohne Absturz", () => {
    const personen = Array.from({ length: 200 }, (_, i) => person(`p${i}`, "mitarbeiter", { vorname: `Vor${i}`, nachname: `Nach${i}` }));
    const m200 = basisBetrieb({ personen });
    const html200 = renderToStaticMarkup(h(Jahresansicht, { sitz: { mandant: m200, person: { ...personen[0], bereich: "e1" }, rolle: "leitung" }, ym: "2026-06", oeffnePerson: () => {} }));
    expect(html200).toContain("Nach0");
    expect(html200).toContain("Nach59");
    expect(html200).not.toContain("Nach60");
    expect(html200).not.toContain("Nach199");
    expect(html200).toContain("60 von 200 Personen angezeigt");
    expect(html200).toContain("Weitere 60 anzeigen");
    expect(html200).toContain("Alle 200 anzeigen");

    const leer = basisBetrieb({ einheiten: [], personen: [person("l1", "leitung", { bereich: "ALLE" })] });
    const htmlLeer = renderToStaticMarkup(h(Jahresansicht, { sitz: { mandant: leer, person: leer.personen[0], rolle: "leitung" }, ym: "2026-06", oeffnePerson: () => {} }));
    expect(htmlLeer).toContain("Jahresansicht");
  });

  it("JahresKarten zeigt '–' statt 0 h, wenn ein einzelner Monat eine Abschlusslücke (gesamt: null) hat", () => {
    const m = basisBetrieb({
      monatsabschluss: { "2026-01": { abgeschlossen: true, schema: 3 } },
      eingefroren: { "2026-01": {} },
      personen: [person("a1")],
    });
    const html = renderToStaticMarkup(h(JahresKarten, { m, leute: m.personen, jahr: 2026, ymHeute: "2026-06", oeffnePerson: () => {} }));
    expect(html).toContain("Saldo –");
  });

  it("Schichtfolge filtert archivierte Dienstarten aus den Pinseln aus und crasht nicht bei leerer Liste", () => {
    const m = basisBetrieb({
      dienstarten: [
        { id: "ALT", name: "Archivdienst", kurz: "ALT", start: "06:00", ende: "14:00", pause: 30, farbe: "#555555", archiviert: true },
        { id: "F", name: "Früh", kurz: "F", start: "06:00", ende: "14:00", pause: 30, farbe: "#226688" },
      ],
    });
    const html = renderToStaticMarkup(h(Schichtfolge, {
      sitz: { mandant: m, person: m.personen[3], rolle: "leitung" },
      akt: { setzeZyklusWochen: () => {}, oeffneWizard: () => {}, setzeZyklusTag: () => {}, ladeVorlage: () => {}, setzeVersatz: () => {} },
    }));
    expect(html).toContain(">F</button>");
    expect(html).not.toContain(">ALT</button>");

    const leer = basisBetrieb({ dienstarten: [], zyklus: { wochen: 1, tage: ["-", "-", "-", "-", "-", "-", "-"], vorlage: null } });
    const htmlLeer = renderToStaticMarkup(h(Schichtfolge, {
      sitz: { mandant: leer, person: leer.personen[3], rolle: "leitung" },
      akt: { setzeZyklusWochen: () => {}, oeffneWizard: () => {}, setzeZyklusTag: () => {}, ladeVorlage: () => {}, setzeVersatz: () => {} },
    }));
    expect(htmlLeer).toContain("Schichtfolge");
  });
});

/* ==========================================================================
   3. Urlaubsrunde, Tauschbörse & Wunschdienste
   ========================================================================== */
describe("W14-B Urlaubsrunde, Tauschbörse & Wunschdienste", () => {
  it("urlaubsrundeZusammen: Selbstservice kann weder selbst genehmigen noch Entschiedenes ändern/löschen noch in geschlossener Runde schreiben", () => {
    const rundeOffen = { jahr: 2027, phase: "offen", wuensche: [
      { id: "w-gen", personId: "a1", von: "2027-07-01", bis: "2027-07-07", prio: 1, status: "genehmigt" },
      { id: "w-off", personId: "a1", von: "2027-08-01", bis: "2027-08-07", prio: 2, status: "offen" },
    ] };
    const alt = { version: 9, stand: 1, mandanten: [basisBetrieb({ urlaubsrunde: rundeOffen })] };
    const neu = kopie(alt);
    neu.mandanten[0].urlaubsrunde.wuensche = [
      { id: "w-off", personId: "a1", von: "2027-08-01", bis: "2027-08-07", prio: 2, status: "genehmigt" },
      { id: "w-neu", personId: "a1", von: "2027-09-01", bis: "2027-09-07", prio: 1, status: "genehmigt" },
    ];
    const erg = zusammenfuehren(alt, neu, { rolle: "mitarbeiter", person: "a1", betrieb: 0, mandantId: "m1" });
    const wuensche = erg.mandanten[0].urlaubsrunde.wuensche;
    expect(wuensche.find((w) => w.id === "w-gen")?.status).toBe("genehmigt");
    expect(wuensche.find((w) => w.id === "w-off")?.status).toBe("offen");
    expect(wuensche.find((w) => w.id === "w-neu")?.status).toBe("offen");

    const altZu = { version: 9, stand: 1, mandanten: [basisBetrieb({ urlaubsrunde: { ...rundeOffen, phase: "geschlossen" } })] };
    const neuZu = kopie(altZu);
    neuZu.mandanten[0].urlaubsrunde.wuensche.push({ id: "w-spaet", personId: "a1", von: "2027-10-01", bis: "2027-10-05", prio: 1, status: "offen" });
    const ergZu = zusammenfuehren(altZu, neuZu, { rolle: "mitarbeiter", person: "a1", betrieb: 0, mandantId: "m1" });
    expect(ergZu.mandanten[0].urlaubsrunde.wuensche.some((w) => w.id === "w-spaet")).toBe(false);
  });

  it("wunschEntscheiden / wunschEintragen / wunschLoeschen: keine Doppelgenehmigung, kein Absturz bei fehlender Person, Sperre außerhalb offener Phase", () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2099-05-10T10:00:00Z"));
    let m = basisBetrieb({
      urlaubsrunde: { jahr: 2099, phase: "offen", vorjahrZurueck: [], wuensche: [
        { id: "w-weg", personId: "nicht-da", von: "2099-07-01", bis: "2099-07-05", prio: 1, status: "offen" },
        { id: "w-ok", personId: "a1", von: "2099-08-01", bis: "2099-08-05", prio: 1, status: "offen" },
      ] },
    });
    const k = { sitz: { person: m.personen[0], rolle: "leitung" }, ref: { current: { mandanten: [m], session: { mandantId: "m1" } } }, melde: vi.fn(), mUpd: (f) => { m = f(m); } };
    const a = aktionenAssistenz(k);
    expect(() => a.wunschEntscheiden("w-weg", false)).not.toThrow();
    expect(m.urlaubsrunde.wuensche.find((w) => w.id === "w-weg")?.status).toBe("abgelehnt");
    a.wunschEntscheiden("w-ok", true);
    a.wunschEntscheiden("w-ok", true);
    expect(m.abwesenheiten.filter((x) => x.personId === "a1" && x.von === "2099-08-01")).toHaveLength(1);
    a.wunschLoeschen("w-ok");
    expect(m.urlaubsrunde.wuensche.some((w) => w.id === "w-ok")).toBe(true);
    m = { ...m, urlaubsrunde: { ...m.urlaubsrunde, phase: "geschlossen" } };
    a.wunschEintragen({ von: "2099-09-01", bis: "2099-09-02", prio: 1 });
    expect(m.urlaubsrunde.wuensche).toHaveLength(2);
  });

  it("S2-13: wunschEintragen prüft r.jahr, Kalenderdatum und durchgehenden Beschäftigungszeitraum", () => {
    const neu = person("neu", "mitarbeiter", { eintritt: "2099-06-01" });
    const alt = person("alt", "mitarbeiter", { austritt: "2099-05-31" });
    const ohneEintritt = person("leer", "mitarbeiter", { eintritt: null });
    const mitLuecke = person("luecke", "mitarbeiter", { unterbrechungen: [{ von: "2099-07-04", ab: "2099-07-07" }] });
    let m = basisBetrieb({
      personen: [person("a1"), neu, alt, ohneEintritt, mitLuecke],
      urlaubsrunde: { jahr: 2099, phase: "offen", vorjahrZurueck: [], wuensche: [] },
    });
    const macheAkt = (p) => aktionenAssistenz({
      sitz: { person: p, rolle: "mitarbeiter" },
      ref: { current: { mandanten: [m], session: { mandantId: "m1" } } },
      melde: vi.fn(),
      mUpd: (f) => { m = f(m); },
    });
    const a1 = macheAkt(m.personen[0]);
    a1.wunschEintragen({ von: "2098-07-01", bis: "2098-07-05", prio: 1 });
    a1.wunschEintragen({ von: "2099-12-28", bis: "2100-01-02", prio: 1 });
    a1.wunschEintragen({ von: "2099-02-30", bis: "2099-03-02", prio: 1 });
    a1.wunschEintragen({ von: "2099-07-10", bis: "2099-07-05", prio: 1 });
    macheAkt(neu).wunschEintragen({ von: "2099-05-20", bis: "2099-06-05", prio: 1 });
    macheAkt(alt).wunschEintragen({ von: "2099-05-28", bis: "2099-06-02", prio: 1 });
    macheAkt(ohneEintritt).wunschEintragen({ von: "2099-07-01", bis: "2099-07-05", prio: 1 });
    macheAkt(mitLuecke).wunschEintragen({ von: "2099-07-01", bis: "2099-07-10", prio: 1 });
    expect(m.urlaubsrunde.wuensche).toHaveLength(0);
    macheAkt(neu).wunschEintragen({ von: "2099-06-01", bis: "2099-06-05", prio: 1 });
    macheAkt(alt).wunschEintragen({ von: "2099-05-20", bis: "2099-05-25", prio: 2 });
    macheAkt(mitLuecke).wunschEintragen({ von: "2099-07-07", bis: "2099-07-10", prio: 3 });
    expect(m.urlaubsrunde.wuensche.map((x) => [x.personId, x.von, x.bis])).toEqual([
      ["neu", "2099-06-01", "2099-06-05"],
      ["alt", "2099-05-20", "2099-05-25"],
      ["luecke", "2099-07-07", "2099-07-10"],
    ]);
  });

  it("tauschZustimmungFehler sperrt Partnerwechsel auf sich selbst, Betriebsfremde, übernommene Zustimmung und sofortige Genehmigung", () => {
    const m = basisBetrieb({
      anfragen: [{ id: "t1", typ: "tausch", personId: "a1", partnerId: "a2", partnerAntwort: "zugestimmt", status: "offen", von: "2099-07-10", bis: "2099-07-10" }],
    });
    const mit = (patch) => ({ ...m, anfragen: [{ ...m.anfragen[0], ...patch }] });
    expect(tauschZustimmungFehler(m, mit({ partnerId: "a1", partnerAntwort: "offen" }), "p1")).toMatch(/andere Person/);
    expect(tauschZustimmungFehler(m, mit({ partnerId: "fremd", partnerAntwort: "offen" }), "p1")).toMatch(/nicht zu diesem Betrieb/);
    expect(tauschZustimmungFehler(m, mit({ partnerId: "a3", partnerAntwort: "zugestimmt" }), "p1")).toMatch(/nur die Gegenseite/);
    expect(tauschZustimmungFehler(m, mit({ partnerId: "a3", partnerAntwort: "offen", status: "genehmigt" }), "p1")).toMatch(/Zustimmung der Gegenseite/);
  });

  it("genehmigungVeraltet, AntraegeGeteilt, tauschAntworten & Tauschboerse sind fail-closed und null-sicher", () => {
    const tag = addDays(heute(), 10);
    const m = basisBetrieb({
      anfragen: [
        { id: "t-unbek", typ: "tausch", personId: "a1", partnerId: "a2", partnerAntwort: "sonderwert", status: "offen", von: tag, bis: tag },
        { id: "t-waise", typ: "tausch", personId: "entfernt", partnerId: null, interessenten: ["a2"], status: "offen", von: tag, bis: tag },
      ],
    });
    expect(genehmigungVeraltet(m, m.anfragen[0])).toMatch(/noch nicht zugestimmt/);
    const htmlAntr = renderToStaticMarkup(h(AntraegeGeteilt, { sitz: { mandant: m, person: m.personen[4], rolle: "planer" }, akt: {} }));
    expect(htmlAntr).toMatch(/<button[^>]*disabled[^>]*>Genehmigen/);
    expect(() => renderToStaticMarkup(h(Tauschboerse, { sitz: { mandant: m, person: m.personen[4], rolle: "planer" }, akt: {} }))).not.toThrow();

    let standM = basisBetrieb({
      anfragen: [{ id: "t2", typ: "tausch", personId: "a1", partnerId: "a2", partnerAntwort: "offen", status: "offen", von: tag, bis: tag }],
    });
    const planAkt = aktionenPlan({
      sitz: { mandant: standM, person: standM.personen[1], rolle: "mitarbeiter" },
      ref: { current: { mandanten: [standM], session: { mandantId: "m1" } } },
      melde: vi.fn(),
      mUpd: (f) => { standM = f(standM); },
    });
    planAkt.tauschAntworten("t2", true);
    expect(standM.anfragen[0].partnerAntwort).toBe("zugestimmt");
    planAkt.tauschAntworten("t2", false);
    expect(standM.anfragen[0].partnerAntwort).toBe("zugestimmt");

    const assAkt = aktionenAssistenz({
      sitz: { mandant: standM, person: standM.personen[2], rolle: "mitarbeiter" },
      ref: { current: { mandanten: [standM], session: { mandantId: "m1" } } },
      melde: vi.fn(),
      mUpd: (f) => { standM = f(standM); },
    });
    assAkt.tauschMelden("t2");
    expect(standM.anfragen[0].interessenten || []).toEqual([]);
  });

  it("Wunschdienste verträgt unbekannte Wunsch-Art ohne Absturz und sperrt Prüfzugang", () => {
    const monat = heute().slice(0, 7);
    const m = basisBetrieb({
      wuensche: [{ id: "wu1", personId: "a1", datum: `${monat}-15`, art: "unbekannt" }],
    });
    const html = renderToStaticMarkup(h(Wunschdienste, { sitz: { mandant: m, person: m.personen[0], rolle: "betriebsrat", zugangRolle: "betriebsrat" }, akt: {} }));
    expect(html).toContain("unbekannt");
    expect(html).toMatch(/<button[^>]*disabled[^>]*class="wunschtag"/);
  });
});

/* ==========================================================================
   4. AusfallVorschlag-UI-Restpunkt (Hauptperson aus `weitere` bereinigen)
   ========================================================================== */
describe("W14-B AusfallVorschlag UI-Restpunkt", () => {
  it("bereinigt `weitere`, wenn eine dort gewählte Person nachträglich als Hauptperson gewählt wird, und blendet Duplikat aus", () => {
    const personen = [
      { id: "a", vorname: "Anna", nachname: "Adler" },
      { id: "b", vorname: "Bea", nachname: "Zander" },
      { id: "c", vorname: "Cem", nachname: "Yilmaz" },
    ];
    const onPerson = vi.fn();
    const onWeitere = vi.fn();
    const tree = AusfallFormular({
      rolle: "leitung", personen, personId: "a", von: "2026-11-04", bis: "",
      busy: false, meldung: "", ergebnis: null, onPerson, onVon() {}, onBis() {}, onLos() {},
      weitere: ["b", "c"], onWeitere,
    });
    const findeErstesSelect = (node) => {
      if (!node || typeof node !== "object") return null;
      if (node.props && typeof node.props.onChange === "function" && node.props.value === "a") return node;
      const ch = node.props ? node.props.children : null;
      const arr = Array.isArray(ch) ? ch : ch ? [ch] : [];
      for (const c of arr) {
        const treffer = findeErstesSelect(c);
        if (treffer) return treffer;
      }
      return null;
    };
    const hauptSel = findeErstesSelect(tree);
    expect(hauptSel).toBeTruthy();
    hauptSel.props.onChange({ target: { value: "b" } });
    expect(onPerson).toHaveBeenCalledWith("b");
    expect(onWeitere).toHaveBeenCalledWith(["c"]);

    const htmlDoppelt = renderToStaticMarkup(h(AusfallFormular, {
      rolle: "leitung", personen, personId: "b", von: "2026-11-04", bis: "",
      busy: false, meldung: "", ergebnis: null, onPerson() {}, onVon() {}, onBis() {}, onLos() {},
      weitere: ["b", "c"], onWeitere() {},
    }));
    const nachWeitere = htmlDoppelt.slice(htmlDoppelt.indexOf(AUSFALL_TEXTE.weitere));
    const listeTeil = nachWeitere.slice(nachWeitere.indexOf("<ul"), nachWeitere.indexOf("</ul>"));
    expect(listeTeil).toContain("Cem Yilmaz");
    expect(listeTeil).not.toContain("Bea Zander");
  });
});
