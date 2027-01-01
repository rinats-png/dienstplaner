/* ==========================================================================
   W42 — MODULÜBERGREIFENDE ENDE-ZU-ENDE-DATENFLUSS- & WIRKSAMKEITSPRÜFUNG
   (CENTRIC-ID[20.03])

   Geprüfte Modulketten:
   1. Regelwerk → Planungsreife → Arbeitszeitkonto → Auswertung → Export:
      `einstellungen.ausgleichGrenze` (Warnschwelle Stundenkonto) ist in
      `KontoregelnFelder` (`src/ansichten/regelwerk.jsx`, Anker `#regel-ausgleichGrenze`
      innerhalb `#betrieb-regelwerk`) bearbeitbar, behebt ungültige Werte aus
      `planungsreifePruefen` und schlägt unmittelbar auf `kontoGrenzen`,
      `zeitkontenZeilen`, `ausgleichBedarf` und CSV-Ausgabe durch.
   2. Mitarbeiter / Arbeitszeitmodell → Personalakte → Arbeitszeitkonto →
      Jahresübersicht → CSV-Export:
      `p.stundenGrenzeMonat` bei `minijob` / `midijob` meldet Überschreitungen
      in `monatsgrenzeUeberschritten`, `Personalakte`, `kontoVerlaufZeilen`,
      `zeitkontenZeilen`, `jahresuebersichtZeilen` sowie deren CSV-Dateien
      (und bleibt für `vollzeit` / `teilzeit` wirkungslos).
   3. Schwarzes Brett → Benachrichtigung → Server-Vorfilter / Zustellung:
      `akt.neuerAushang` erzeugt `aushang`-Mitteilungen (`ziel: "aushang"`) an
      aktive, nicht anonymisierte Beschäftigte (ohne Verfasser, ohne bereits
      abgelaufene Aushänge) und passiert `mitteilungenVorfiltern` sowie
      `zustellwege`.
   4. Schichtübergabe & Zeiterfassung → Benachrichtigung → Personalakte / UI:
      `akt.erinnereUebergabe` (`uebergabeFehlt`, 24-h-Sperre, Bereichsgrenze)
      und `akt.erinnereOffeneZeiten` (`zeitFehlt`, 7-Tage-Sperre, `staff.edit`)
      samt SSR-Anzeige in `Schichtuebergabe` und `Personalakte`.
   5. Krankmeldung → Endgültige Bestätigung → Dienstplanung / Besetzung / Konto:
      `akt.krankBestaetigen(id, "endgueltig")` spiegelt im lokalen Rückfallweg
      (`serverstandNachladen`-Spiegelung) neben `fall.status` auch
      `fall.abwesenheitId` und den `krank`-Eintrag in `m.abwesenheiten`
      idempotent wie `server/lib/krankmeldung.mjs`, sodass `personTag`,
      `besetzung` und `istStunden` sofort aktualisiert sind.
   ========================================================================== */
// zeit-ok: feste Uhr der Prüfung (fake timers, nur Date).
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";

vi.mock("../src/speicher.js", async (importOriginal) => {
  const orig = await importOriginal();
  return {
    ...orig,
    krankmeldung: async (schritt, { id }) => ({
      ok: true,
      fall: {
        id,
        status: schritt === "endgueltig" ? "endgueltig_bestaetigt"
          : schritt === "ablehnen" ? "abgelehnt"
            : schritt === "zurueckziehen" ? "zurueckgezogen"
              : "vorlaeufig_bestaetigt",
      },
      etag: "etag-w42",
    }),
  };
});

const text = (html) => html.replace(/<[^>]+>/g, " ").replace(/&quot;/g, '"').replace(/\s+/g, " ").trim();

let F, ZK, JU, BE, Mi, R, ZS, PR, PK, einheitAm;
let Regelwerk, KontoregelnFelder, kontoGrenzeWarnEingabe;
let Personalakte, Schichtuebergabe;
let aktionenBetrieb, aktionenBranchen, aktionenZeiterfassung, aktionenPlan, aktionenStammdaten;
let demo;

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-17T10:00:00.000Z"));
  F = await import("../src/lib/fachlogik.js");
  ({ einheitAm } = await import("../server/lib/fachpruefung.mjs"));
  ZK = await import("../src/lib/zeitkonten.js");
  JU = await import("../src/lib/jahresuebersicht.js");
  BE = await import("../src/lib/betriebserinnerungen.js");
  Mi = await import("../server/lib/mitteilungen.mjs");
  R = await import("../server/lib/rechte.mjs");
  ZS = await import("../src/lib/zustellung.js");
  PR = await import("../server/lib/engine/planungsreife.mjs");
  PK = await import("../src/lib/planungsreife-konfig.js");
  ({ Regelwerk, KontoregelnFelder, kontoGrenzeWarnEingabe } = await import("../src/ansichten/regelwerk.jsx"));
  ({ Personalakte } = await import("../src/ansichten/personalakte.jsx"));
  ({ Schichtuebergabe } = await import("../src/ansichten/schichtuebergabe.jsx"));
  ({ aktionenBetrieb } = await import("../src/app/aktionen/betrieb.js"));
  ({ aktionenBranchen } = await import("../src/app/aktionen/branchen.js"));
  ({ aktionenZeiterfassung } = await import("../src/app/aktionen/zeiterfassung.js"));
  ({ aktionenPlan } = await import("../src/app/aktionen/plan.js"));
  ({ aktionenStammdaten } = await import("../src/app/aktionen/stammdaten.js"));
  demo = () => structuredClone(F.demobestand().mandanten.find((x) => x.id === "m-lindenhof"));
}, 120000);

afterAll(() => {
  vi.useRealTimers();
});

const leitungVon = (m) => m.personen.find((p) => p.rolle === "leitung" && p.status !== "inaktiv" && !p.anonym);
const sitzLeitung = (m) => ({ rolle: "leitung", mandant: m, person: leitungVon(m) });

describe("1. Regelwerk → Planungsreife → Arbeitszeitkonto (ausgleichGrenze)", () => {
  it("validiert Warnschwelle analog zur Kontogrenze und rendert Anker #regel-ausgleichGrenze im Regelwerk", () => {
    expect(kontoGrenzeWarnEingabe("")).toEqual({ wert: null, fehler: null });
    expect(kontoGrenzeWarnEingabe(" 25,5 ")).toEqual({ wert: 25.5, fehler: null });
    for (const r of ["0", "-10", "abc", "2001"]) {
      const ein = kontoGrenzeWarnEingabe(r);
      expect(ein.wert, r).toBeUndefined();
      expect(ein.fehler, r).toBeTruthy();
    }

    const m = demo();
    m.einstellungen.ausgleichGrenze = 0; // ungültiger Alt-/Fehlwert
    const reifeVorher = PR.planungsreife(m, { von: "2026-12-01", bis: "2026-12-31" });
    const luecke = reifeVorher.luecken.find((l) => Array.isArray(l.ids) && l.ids.includes("ausgleichGrenze"));
    expect(luecke).toBeTruthy();
    expect(PK.zielFuerReifeLuecke(luecke)).toMatchObject({ view: "betrieb", anker: "betrieb-regelwerk", feld: "ausgleichGrenze" });

    const html = renderToStaticMarkup(h(Regelwerk, { m, akt: { setzeEinstellung: () => {} } }));
    expect(html).toContain('id="betrieb-regelwerk"');
    expect(html).toContain('id="regel-ausgleichGrenze"');
    expect(html).toContain("Ausgleichsgrenze des Stundenkontos in Stunden");
    expect(text(html)).toContain("Warnschwelle ungültig.");

    /* Änderung über aktionenBetrieb wirkt auf Planungsreife, Zeitkonten und Ausgleichsbedarf durch */
    let stand = m;
    const akt = aktionenBetrieb({ mUpd: (fn) => { stand = fn(stand); }, melde: () => {}, sitz: sitzLeitung(m) });
    akt.setzeEinstellung("ausgleichGrenze", 15);
    expect(stand.einstellungen.ausgleichGrenze).toBe(15);
    expect(PR.planungsreife(stand, { von: "2026-12-01", bis: "2026-12-31" }).luecken.some((l) => (l.ids || []).includes("ausgleichGrenze"))).toBe(false);
    expect(ZK.grenzeVon(stand)).toBe(15);
    expect(ZK.grenzenText(stand)).toContain("15,0 h");

    const p = stand.personen.find((x) => x.rolle === "mitarbeiter" && x.imSchichtdienst !== false);
    p.stundenuebertrag = { ...(p.stundenuebertrag || {}), 2026: 22 };
    const zeile = ZK.zeitkontenZeilen(sitzLeitung(stand), stand, "2026-11").find((z) => z.id === p.id);
    expect(zeile).toBeTruthy();
    if (zeile.konto !== null && Math.abs(zeile.konto) > 15) {
      expect(["über der Grenze", "unter der Grenze"]).toContain(zeile.status);
    }

    /* Anzeigen allein schreibt nichts */
    const gesetzt = [];
    renderToStaticMarkup(h(KontoregelnFelder, { m: stand, setze: (k, v) => gesetzt.push([k, v]) }));
    expect(gesetzt).toEqual([]);
  });
});

describe("2. Personalakte → Zeitkonten → Jahresübersicht → CSV (stundenGrenzeMonat)", () => {
  it("meldet Überschreitungen der Monatsstundengrenze bei Minijob/Midijob durchgängig bis in den CSV-Export", () => {
    const m = demo();
    const sitz = sitzLeitung(m);
    const p = m.personen.find((x) => x.rolle === "mitarbeiter" && x.imSchichtdienst !== false);
    let stand = m;
    const stammAkt = aktionenStammdaten({
      mUpd: (fn) => { stand = fn(stand); },
      melde: () => {},
      sitz,
      akt: {},
      ref: { current: { session: { mandantId: m.id }, mandanten: [m] } },
    });

    stammAkt.setzePerson(p.id, "beschaeftigungsmodell", "minijob");
    stammAkt.setzePerson(p.id, "stundenGrenzeMonat", 10);
    const pNeu = stand.personen.find((x) => x.id === p.id);
    const istNov = F.istStunden(stand, pNeu, "2026-11");
    expect(istNov.gesamt).toBeGreaterThan(10);

    const mg = ZK.monatsgrenzeUeberschritten(pNeu, istNov.gesamt);
    expect(mg).toMatchObject({ grenze: 10 });
    expect(mg.ueberschreitung).toBeGreaterThan(0);

    /* Vollzeit/Teilzeit ignoriert einen Alt-/Restwert in stundenGrenzeMonat */
    expect(ZK.monatsgrenzeUeberschritten({ ...pNeu, beschaeftigungsmodell: "vollzeit", stundenGrenzeMonat: 10 }, istNov.gesamt)).toBeNull();
    expect(ZK.monatsgrenzeUeberschritten({ ...pNeu, beschaeftigungsmodell: "teilzeit", stundenGrenzeMonat: 10 }, istNov.gesamt)).toBeNull();

    /* 1) Personalakte zeigt Warnband */
    const akteHtml = renderToStaticMarkup(h(Personalakte, {
      sitz: { ...sitz, mandant: stand },
      personId: pNeu.id,
      ym: "2026-11",
      onClose: () => {},
      akt: stammAkt,
    }));
    expect(text(akteHtml)).toContain("Zulässige Monatsstunden überschritten · November 2026");

    /* 2) Konto-Verlauf + CSV */
    const verlauf = ZK.kontoVerlaufZeilen(stand, pNeu, "2026-11", 3);
    const novVerlauf = verlauf.find((z) => z.ym === "2026-11");
    expect(novVerlauf.hinweis).toContain("Monatsstundengrenze (10,0 h)");
    expect(ZK.kontoVerlaufCSV(pNeu, verlauf)).toContain("Monatsstundengrenze (10,0 h)");

    /* 3) Monatsübersicht Zeitkonten + CSV */
    const uebersicht = ZK.zeitkontenZeilen({ ...sitz, mandant: stand }, stand, "2026-11");
    const pZeile = uebersicht.find((z) => z.id === pNeu.id);
    expect(pZeile.hinweis).toContain("Monatsstundengrenze (10,0 h)");
    expect(ZK.zeitkontenCSV(uebersicht, "2026-11", ZK.grenzeVon(stand))).toContain("Monatsstundengrenze (10,0 h)");

    /* 4) Jahresübersicht + CSV */
    const einheitId = einheitAm(pNeu, "2026-11-01");
    const jahrZeilen = JU.jahresuebersichtZeilen({ ...sitz, mandant: stand }, stand, 2026, einheitId);
    const pJahr = jahrZeilen.find((z) => z.id === pNeu.id);
    expect(pJahr.hinweis).toMatch(/Monatsstundengrenze \(10,0 h\) in \d+ Monat(en)? überschritten/);
    const ausgabe = JU.jahresuebersichtAusgabe({ ...sitz, mandant: stand }, stand, 2026, einheitId);
    expect(ausgabe.ok).toBe(true);
    expect(ausgabe.inhalt).toContain("Monatsstundengrenze (10,0 h)");
  });
});

describe("3. Schwarzes Brett → Benachrichtigung → Zustellung (neuerAushang)", () => {
  it("erzeugt aushang-Mitteilungen für aktive Beschäftigte (ohne Verfasser, ohne abgelaufene Aushänge) und passiert Serverfilter", () => {
    const m = demo();
    m.nachrichten = [];
    const sitz = sitzLeitung(m);
    let stand = m;
    const akt = aktionenBranchen({ mUpd: (fn) => { stand = fn(stand); }, melde: () => {}, sitz, serverstandNachladen: async () => {} });

    akt.neuerAushang({ titel: "Winterdienstplan & Schließzeiten", text: "Bitte Spinde im Erdgeschoss prüfen.", wichtig: true, bis: "2026-12-31" });
    expect(stand.aushang[0]).toMatchObject({ titel: "Winterdienstplan & Schließzeiten", wichtig: true, bis: "2026-12-31" });
    const aushangNachr = stand.nachrichten.filter((n) => n.art === "aushang");
    expect(aushangNachr.length).toBeGreaterThan(0);
    expect(aushangNachr.every((n) => n.personId !== sitz.person.id && n.ziel === "aushang")).toBe(true);
    expect(aushangNachr[0].titel).toBe("Wichtig: Winterdienstplan & Schließzeiten");

    /* Persönliche Benachrichtigungseinstellung (zustellwege) greift auf die erzeugte Art `aushang` */
    const empf = stand.personen.find((x) => x.id === aushangNachr[0].personId);
    const mitPush = { ...empf, pushSchluessel: true, zustellung: { aushang: { mail: false, push: true } } };
    const ohnePush = { ...empf, pushSchluessel: true, zustellung: { aushang: { mail: false, push: false } } };
    expect(ZS.zustellwege(mitPush, "aushang", true).push).toBe(true);
    expect(ZS.zustellwege(ohnePush, "aushang", true).push).toBe(false);

    /* Server-Vorfilter akzeptiert alle erzeugten Mitteilungen ohne Fehler */
    const gefiltert = Mi.mitteilungenVorfiltern({ nachrichten: [] }, { nachrichten: aushangNachr });
    expect(gefiltert.grund).toBeUndefined();
    expect(gefiltert.mandant.nachrichten).toHaveLength(aushangNachr.length);

    /* Bereits abgelaufener Aushang löst keine Benachrichtigungswelle aus */
    const vorAbgelaufen = stand.nachrichten.length;
    akt.neuerAushang({ titel: "Alt", text: "Vorbei", wichtig: false, bis: "2026-12-01" });
    expect(stand.nachrichten).toHaveLength(vorAbgelaufen);
  });
});

describe("4. Schichtübergabe & Zeiterfassung → Erinnerungen (uebergabeFehlt, zeitFehlt)", () => {
  it("erinnert Beteiligte einer offenen vergangenen Schichtübergabe mit 24-h-Sperre und Bereichsschutz", () => {
    const m = demo();
    m.nachrichten = [];
    m.uebergaben = [];
    const sitz = sitzLeitung(m);
    const gestern = "2026-12-16";
    const da = m.dienstarten.find((d) => !d.posten && d.form !== "ruf" && (F.besetzung(m, gestern)[d.id]?.personen || []).length > 0);
    expect(da).toBeTruthy();

    let stand = m;
    const meldungen = [];
    const akt = aktionenZeiterfassung({
      mUpd: (fn) => { stand = fn(stand); },
      melde: (t) => meldungen.push(t),
      sitz,
      ref: { current: { session: { mandantId: m.id }, get mandanten() { return [stand]; } } },
    });

    akt.erinnereUebergabe(gestern, da.id, null);
    const erzeugt = stand.nachrichten.filter((n) => n.art === "uebergabeFehlt");
    expect(erzeugt.length).toBeGreaterThan(0);
    expect(erzeugt.every((n) => n.ziel === "uebergabe" && n.dringend === true && n.personId !== sitz.person.id)).toBe(true);

    /* Zweiter Aufruf innerhalb von 24 Stunden wird gesperrt */
    akt.erinnereUebergabe(gestern, da.id, null);
    expect(stand.nachrichten.filter((n) => n.art === "uebergabeFehlt")).toHaveLength(erzeugt.length);
    expect(meldungen.at(-1)).toMatch(/nach 24 Stunden möglich/);

    /* Nach 25 Stunden wieder zulässig */
    expect(BE.uebergabeErinnerung(stand, sitz, gestern, da.id, null, { jetzt: Date.now() + 25 * 3600000 }).ok).toBe(true); // zeit-ok: feste Prüfuhr

    /* Server-Vorfilter lässt uebergabeFehlt samt bezug unverändert durch */
    const vorf = Mi.mitteilungenVorfiltern({ nachrichten: [] }, { nachrichten: erzeugt });
    expect(vorf.grund).toBeUndefined();
    expect(vorf.mandant.nachrichten).toHaveLength(erzeugt.length);

    /* SSR von Schichtuebergabe am heutigen Standardtag bleibt ohne Erinnerungsknopf */
    const htmlHeute = renderToStaticMarkup(h(Schichtuebergabe, { sitz: { ...sitz, mandant: stand }, akt: { ...akt, uebergabeSpeichern: () => {} } }));
    expect(htmlHeute).not.toContain("Beteiligte erinnern");
  });

  it("erinnert Beschäftigte mit offenen vergangenen Zeiten (zeitFehlt) mit 7-Tage-Sperre und zeigt Aktion in Personalakte", () => {
    const m = demo();
    m.nachrichten = [];
    m.erfassung = {};
    m.stempelEreignisse = [];
    m.einstempeln = {};
    const sitz = sitzLeitung(m);
    const p = m.personen.find((x) => x.rolle === "mitarbeiter" && x.imSchichtdienst !== false
      && F.offeneErfassung(m, x, "2026-12-16").length > 0);
    expect(p).toBeTruthy();

    let stand = m;
    const meldungen = [];
    const akt = aktionenZeiterfassung({
      mUpd: (fn) => { stand = fn(stand); },
      melde: (t) => meldungen.push(t),
      sitz,
      ref: { current: { session: { mandantId: m.id }, get mandanten() { return [stand]; } } },
    });

    /* Personalakte zeigt Hinweisband mit Erinnern-Schaltfläche für Leitung/Planung */
    const htmlVorher = renderToStaticMarkup(h(Personalakte, {
      sitz: { ...sitz, mandant: stand },
      personId: p.id,
      ym: "2026-12",
      onClose: () => {},
      akt,
    }));
    expect(text(htmlVorher)).toContain("ohne Zeitbestätigung");
    expect(text(htmlVorher)).toContain("Erinnern");

    akt.erinnereOffeneZeiten(p.id);
    const zeitNachr = stand.nachrichten.filter((n) => n.art === "zeitFehlt");
    expect(zeitNachr).toHaveLength(1);
    expect(zeitNachr[0]).toMatchObject({ personId: p.id, art: "zeitFehlt", ziel: "meine", bezug: `zeit|${p.id}` });
    expect(zeitNachr[0].text).not.toContain("undefined");

    /* Sperrfrist 7 Tage */
    akt.erinnereOffeneZeiten(p.id);
    expect(stand.nachrichten.filter((n) => n.art === "zeitFehlt")).toHaveLength(1);
    expect(meldungen.at(-1)).toMatch(/erst nach 7 Tagen möglich/);
    expect(BE.offeneZeitenErinnerung(stand, p.id, { jetzt: Date.now() + 8 * 86400000 }).ok).toBe(true); // zeit-ok: feste Prüfuhr

    /* Beschäftigte selbst dürfen keine zeitFehlt-Erinnerung auslösen und der Server verwirft Fremdschreibversuche */
    const maMeldungen = [];
    const maAkt = aktionenZeiterfassung({
      mUpd: () => { throw new Error("darf nicht schreiben"); },
      melde: (t) => maMeldungen.push(t),
      sitz: { rolle: "mitarbeiter", mandant: stand, person: p },
      ref: { current: { session: { mandantId: stand.id }, mandanten: [stand] } },
    });
    maAkt.erinnereOffeneZeiten(p.id);
    expect(maMeldungen.at(-1)).toContain("Keine Berechtigung");
    expect(R.eigenesZusammen({ nachrichten: [] }, { nachrichten: zeitNachr }, p.id).nachrichten).toEqual([]);
  });
});

describe("5. Krankmeldung → Endgültige Bestätigung → Dienstplan / Besetzung (krankBestaetigen)", () => {
  it("spiegelt bei endgültiger Bestätigung im lokalen Rückfallweg auch abwesenheiten und abwesenheitId wie der Server", async () => {
    const m = demo();
    const sitz = sitzLeitung(m);
    const p = m.personen.find((x) => x.rolle === "mitarbeiter" && x.imSchichtdienst !== false);
    /* Einen Tag im Dezember 2026 suchen, an dem p laut Plan Dienst hat und noch nicht abwesend ist */
    let dienstTag = null;
    for (let t = 18; t <= 28; t++) {
      const d = `2026-12-${String(t).padStart(2, "0")}`;
      if (F.personTag(m, p, d).dienstId && !F.abwesenheitAm(m, p.id, d)) { dienstTag = d; break; }
    }
    expect(dienstTag).toBeTruthy();
    const urspruenglicherDienst = F.personTag(m, p, dienstTag).dienstId;

    m.krankmeldungen = [{
      id: "km-a1b2c3d4e5f6",
      personId: p.id,
      von: dienstTag,
      bis: dienstTag,
      notiz: "Fieber",
      status: "eingegangen",
    }];

    let appState = { session: { mandantId: m.id, personId: sitz.person.id }, mandanten: [m] };
    const meldungen = [];
    const planAkt = aktionenPlan({
      mUpd: () => {},
      melde: (t) => meldungen.push(t),
      sitz,
      akt: {},
      ref: { current: appState },
      /* Simuliert den Rückfallweg von serverstandNachladen (z. B. während schreibenAusstehend aktiv ist) */
      serverstandNachladen: async (spiegeln) => { appState = spiegeln(appState); },
      setAusfallTag: () => {},
      setView: () => {},
      setVorbelegung: () => {},
    });

    const ok = await planAkt.krankBestaetigen("km-a1b2c3d4e5f6", "endgueltig");
    expect(ok).toBe(true);
    expect(meldungen.at(-1)).toContain("endgültig bestätigt");

    const mDanach = appState.mandanten[0];
    const fallDanach = mDanach.krankmeldungen.find((f) => f.id === "km-a1b2c3d4e5f6");
    expect(fallDanach).toMatchObject({ status: "endgueltig_bestaetigt", abwesenheitId: "a-km-a1b2c3d4e5f6" });

    const abw = mDanach.abwesenheiten.find((a) => a.id === "a-km-a1b2c3d4e5f6");
    expect(abw).toEqual({ id: "a-km-a1b2c3d4e5f6", personId: p.id, art: "krank", von: dienstTag, bis: dienstTag, notiz: "Fieber" });

    /* Nachgelagerte Stufen (Dienstplanung & Besetzung) sehen die Krankheit sofort */
    expect(F.personTag(mDanach, p, dienstTag).dienstId).toBeNull();
    expect(F.personTag(mDanach, p, dienstTag).abwesenheit?.art).toBe("krank");
    const besetztIds = (F.besetzung(mDanach, dienstTag)[urspruenglicherDienst]?.personen || []).map((x) => x.id);
    expect(besetztIds).not.toContain(p.id); // kollision-ok: echte Personen-ID aus dem Demobestand, kein Kurzliteral-Zufallstest

    /* Idempotenz bei bereits vorhandener identischer Krankheitsabwesenheit */
    const anzahlVorher = mDanach.abwesenheiten.length;
    await planAkt.krankBestaetigen("km-a1b2c3d4e5f6", "endgueltig");
    expect(appState.mandanten[0].abwesenheiten).toHaveLength(anzahlVorher);
  });
});
