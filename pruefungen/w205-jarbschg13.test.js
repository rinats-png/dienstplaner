/* ==========================================================================
   W205 / E7.2 (A-7, JArbSchG § 13, 05.01 & PB-33): Verbindliche 12-Stunden-
   Ruhezeit (720 min) als harte Sperre für Jugendliche (< 18 Jahre am Schichttag).

   Betreiberentscheidung E7.2 (2026-12-31): Die konservative 12-h-Regel für
   Minderjährige gilt hart und durchgängig über alle Planungs-, Prüf-, Tausch-
   und Übernahmepfade — unabhängig vom Alt-Schalter CENTRIC_JARBSCHG13_HINWEIS
   (dieser bleibt als rückwärtskompatible Kennung/GET-Feld sauber registriert).
   Erwachsene (>= 18) bleiben bei 11 h (660 min); § 5 Abs. 2 ArbZG (10 h mit
   Ausgleich) lockert Minderjährige nie unter 12 h. Fehlendes Geburtsdatum
   sperrt Erwachsene nicht pauschal. Synthetische Daten.
   ========================================================================== */
// zeit-ok: feste Kalendertage und Zeitstempel.
import { describe, it, expect, afterEach } from "vitest";
import { readFileSync } from "node:fs";
import { demobestand, pruefen, hindernisBefunde, ersatzVorschlaege } from "../src/lib/fachlogik.js";
import { jugendfreizeitAn, jugendfreizeitSetzen, JUGEND_FREIZEIT_STUNDEN } from "../server/lib/jarbschg13.mjs";
import { istMinderjaehrigAm } from "../server/lib/schutzpruefung.mjs";
import { ruhezeitLageFuer, ruhezeitWirksamFuer, ruhezeitVerletzt, ruhezeitStunden } from "../server/lib/regelwerk.mjs";
import { ruhezeitStufe, einteilungsBefunde } from "../server/lib/fachpruefung.mjs";
import { fachpruefungUebermittlung } from "../server/lib/schutzdurchsetzung.mjs";
import { ersatzKandidaten, ruheZuNachbarn } from "../server/lib/engine/ersatzfakten.mjs";
import { ersatzZaehlen } from "../server/lib/engine/einsatz.mjs";
import { selbstEintragPruefen, ruhezeitVerletzt as selbstRuhezeitVerletzt } from "../server/lib/selbstplanung-sperre.mjs";
import { ruheNachEinsatz, ruheFolge, EINSATZ_BEFUND } from "../server/lib/einsatz.mjs";
import { einsatzUebersicht } from "../server/lib/einsatz-uebersicht.mjs";
import { regelHinweise } from "../server/lib/zeitregeln.mjs";
import { ruhezeitUnterschreitungen } from "../server/lib/ruhezeit-freigabe.mjs";
import { ruheHinweiseIst } from "../src/lib/ruhe-ist.js";
import { tauschKonflikte } from "../src/lib/tausch-konflikte.js";
import { betriebsratAuswertung } from "../server/lib/br-auswertung.mjs";
import { personenzuordnungPruefen, ARBGZ_MIN_RUHEZEIT_MIN, JUGEND_MIN_RUHEZEIT_MIN } from "../server/lib/intelligence/funktionen/personenzuordnung-pruefung.mjs";
import { ABS2_FELD, abs2Entfaellt } from "../server/lib/ruhezeit-ausnahme.mjs";

const S = "CENTRIC_JARBSCHG13_HINWEIS";
afterEach(() => { delete process.env[S]; jugendfreizeitSetzen(undefined); });

/** Person p16 (Standard 16 Jahre): Dienst J1 bis 18:30, am Folgetag Beginn um `start` — Freizeit dazwischen. */
function betrieb(start, geburtstag = "2010-06-01", extra = {}) {
  const m = structuredClone(demobestand().mandanten[0]);
  m.einstellungen = { ...(m.einstellungen || {}), ruhezeit: 11, maxFolge: 6, ...(extra.einstellungen || {}) };
  m.dienstarten.push(
    { ...m.dienstarten[0], id: "J1", name: "Jugend lang", kurz: "J1", start: "08:00", ende: "18:30", pause: 60 },
    { ...m.dienstarten[0], id: "J2", name: "Jugend früh", kurz: "J2", start, ende: "12:00", pause: 30 },
    { ...m.dienstarten[0], id: "J1_18", name: "Abend 18", kurz: "J18", start: "10:00", ende: "18:00", pause: 45 },
    { ...m.dienstarten[0], id: "J1_19", name: "Abend 19", kurz: "J19", start: "11:00", ende: "19:00", pause: 45 },
    { ...m.dienstarten[0], id: "J1_1930", name: "Abend 1930", kurz: "J193", start: "11:30", ende: "19:30", pause: 45 },
    { ...m.dienstarten[0], id: "GT", name: "Geteilt", kurz: "GT", start: "06:00", ende: "10:00", pause: 0, zweiterAbschnitt: { start: "14:00", ende: "19:00" } },
  );
  const p = m.personen[1];
  if (extra.ohnebirt === true) delete p.geburtstag;
  else p.geburtstag = geburtstag;
  delete p.geburtsdatum;
  p.qualifikationen = m.qualifikationen.map((q) => q.id);
  p.qualNachweise = m.qualifikationen.map((q) => ({ qualId: q.id, ablauf: "2099-01-01", vorhanden: true }));
  p.einschraenkungen = {};
  p.mutterschutz = false;
  p.schwerbehindert = false;
  for (const d of ["2026-12-05", "2026-12-06", "2026-12-09"]) m.abweichungen[`${p.id}|${d}`] = "-";
  m.abweichungen[`${p.id}|2026-12-07`] = "J1";
  m.abweichungen[`${p.id}|2026-12-08`] = "J2";
  if (extra.patchPerson) extra.patchPerson(p);
  return { m, p };
}

const jugendBefund = (m, p, von = "2026-12-07", bis = "2026-12-08") =>
  pruefen(m, von, bis).filter((b) => b.personId === p.id && b.art === "ruhezeit" && b.datum === bis);

const ABS2_GULTIG = {
  [ABS2_FELD]: { bereich: "krankenhaus", nachweis: "Akutpflege § 5 Abs. 2 ArbZG", von: "l1", am: "2026-01-01T10:00:00.000Z" },
};

describe("E7.2 / W205 JArbSchG § 13: harte 12-Stunden-Sperre für Jugendliche", () => {
  it("J1 Schalter-Kompatibilität: `jugendfreizeitAn` nur bei genau `true`; 12 h Konstante", () => {
    expect(JUGEND_FREIZEIT_STUNDEN).toBe(12);
    for (const w of [undefined, "", "1", "TRUE", " true", "ja"]) expect(jugendfreizeitAn({ [S]: w }), String(w)).toBe(false);
    expect(jugendfreizeitAn({ [S]: "true" })).toBe(true);
  });

  it("J2 < 18 bei 11,5 h und 11 h hart gesperrt in pruefen() — auch ohne Schalter und bei jugendfreizeitSetzen(false)", () => {
    jugendfreizeitSetzen(false);
    const { m, p } = betrieb("06:00"); // 11,5 h
    const b = jugendBefund(m, p);
    expect(b).toHaveLength(1);
    expect(b[0]).toMatchObject({ art: "ruhezeit", schwere: "danger", datum: "2026-12-08", ref: `${p.id}|jarbschg13` });
    expect(b[0].titel).toContain("§ 13 JArbSchG");
    expect(b[0].text).toContain("11,5 h");

    const elf = betrieb("05:30"); // 11,0 h
    const bElf = jugendBefund(elf.m, elf.p);
    expect(bElf).toHaveLength(1);
    expect(bElf[0]).toMatchObject({ art: "ruhezeit", schwere: "danger" });

    // Kein zweiter doppelter Befund unter 11 h
    const kurz = betrieb("05:00"); // 10,5 h
    const bKurz = jugendBefund(kurz.m, kurz.p);
    expect(bKurz).toHaveLength(1);
    expect(bKurz[0]).toMatchObject({ art: "ruhezeit", schwere: "danger" });
  });

  it("J3 < 18 bei 12 h erlaubt; >= 18 bei 11 h erlaubt; strengere Betriebsgrenze (14 h) bleibt Warnung über 12 h", () => {
    const zwoelf = betrieb("06:30"); // 12,0 h
    expect(jugendBefund(zwoelf.m, zwoelf.p)).toEqual([]);

    const erwachsen = betrieb("05:30", "1990-01-01"); // 11,0 h
    expect(jugendBefund(erwachsen.m, erwachsen.p)).toEqual([]);

    const streng115 = betrieb("06:00", "2010-06-01", { einstellungen: { ruhezeit: 14 } }); // 11,5 h < 12 h -> danger
    expect(jugendBefund(streng115.m, streng115.p)[0]).toMatchObject({ art: "ruhezeit", schwere: "danger" });

    const streng125 = betrieb("07:00", "2010-06-01", { einstellungen: { ruhezeit: 14 } }); // 12,5 h < 14 h -> warn
    expect(jugendBefund(streng125.m, streng125.p)[0]).toMatchObject({ art: "ruhezeit", schwere: "warn" });

    const streng14 = betrieb("08:30", "2010-06-01", { einstellungen: { ruhezeit: 14 } }); // 14 h -> ok
    expect(jugendBefund(streng14.m, streng14.p)).toEqual([]);
  });

  it("J4 Kernfunktionen (regelwerk, fachpruefung, schutzdurchsetzung) blockieren < 18 unter 12 h hart und neutral", () => {
    const { m, p } = betrieb("06:00"); // 11,5 h
    const j1 = m.dienstarten.find((x) => x.id === "J1");
    const j2 = m.dienstarten.find((x) => x.id === "J2");
    const j2_12 = { ...j2, start: "06:30" };

    expect(ruhezeitLageFuer(11, p, "2026-12-07")).toMatchObject({ stunden: 12, gesetzlich: 12, jugendlich: true, angehoben: "jugendschutz" });
    expect(ruhezeitWirksamFuer(11, p, "2026-12-07")).toBe(12);
    expect(ruhezeitVerletzt({ ruhezeit: 11 }, "2026-12-07", j1, j2, 1, p)).toBe(true);
    expect(ruhezeitVerletzt({ ruhezeit: 11 }, "2026-12-07", j1, j2_12, 1, p)).toBe(false);
    expect(ruhezeitStufe(11.5, 11, p, "2026-12-07")).toBe("recht");
    expect(ruhezeitStufe(12, 11, p, "2026-12-07")).toBeNull();
    expect(ruhezeitStufe(12.5, 14, p, "2026-12-07")).toBe("achtung");

    // Einteilungsbefunde & Hindernisbefunde
    const eBef = einteilungsBefunde(m, p, j2, "2026-12-08", {
      dienstAm: (px, d) => (m.abweichungen[`${px.id}|${d}`] && m.abweichungen[`${px.id}|${d}`] !== "-" ? m.abweichungen[`${px.id}|${d}`] : null),
      alleinOhnePartner: () => false,
      heute: "2026-12-01",
    });
    expect(eBef.find((b) => b.regel === "ruhezeitGesetz")).toMatchObject({ stufe: "recht", quelle: "§ 13 JArbSchG" });

    // Server-Übernahme (apply / PUT): harte 403 REGEL_SPERRE mit neutralem Text (kein Alters-/Gesetzesleak)
    const alt = structuredClone(m);
    alt.abweichungen[`${p.id}|2026-12-08`] = "-";
    const erg = fachpruefungUebermittlung(alt, m, "2026-12-01");
    expect(erg).toMatchObject({ code: "REGEL_SPERRE", ziel: { personId: p.id, datum: "2026-12-08" } });
    expect(erg.sperre).toContain("gesetzliche Mindestruhezeit unterschritten");
    expect(erg.sperre).not.toMatch(/JArbSchG|Jugend|Alter|Geburt/i);

    // 12,0 h: keine Sperre
    const ok12 = betrieb("06:30");
    const alt12 = structuredClone(ok12.m);
    alt12.abweichungen[`${ok12.p.id}|2026-12-08`] = "-";
    expect(fachpruefungUebermittlung(alt12, ok12.m, "2026-12-01")).toBeNull();
  });

  it("J5 Parität über § 5 Abs. 2 ArbZG und geteilten Dienst: Minderjährige nie unter 12 h", () => {
    const mAbs2 = betrieb("05:00", "2010-06-01", { einstellungen: { ruhezeit: 11, ...ABS2_GULTIG } }); // 10,5 h
    mAbs2.m.abweichungen[`${mAbs2.p.id}|2026-12-04`] = "-";
    const altAbs2 = structuredClone(mAbs2.m);
    altAbs2.abweichungen[`${mAbs2.p.id}|2026-12-08`] = "-";
    expect(fachpruefungUebermittlung(altAbs2, mAbs2.m, "2026-12-01")?.code).toBe("REGEL_SPERRE");
    expect(jugendBefund(mAbs2.m, mAbs2.p)[0]).toMatchObject({ art: "ruhezeit", schwere: "danger" });

    // Auch 11,5 h trotz § 5 Abs. 2 Hinterlegung bleibt hart gesperrt
    const mAbs2_115 = betrieb("06:00", "2010-06-01", { einstellungen: { ruhezeit: 11, ...ABS2_GULTIG } });
    const hAbs2 = hindernisBefunde(mAbs2_115.m, mAbs2_115.p, "2026-12-08", mAbs2_115.m.dienstarten.find((x) => x.id === "J2"));
    expect(hAbs2.some((b) => b.regel === "ruhezeitGesetz" && b.sperrt === true)).toBe(true);

    // Geteilter Dienst (2. Abschnitt endet 19:00 -> 06:00 = 11 h): für Minderjährige hart sperrend
    const mSplit = betrieb("06:00");
    mSplit.m.abweichungen[`${mSplit.p.id}|2026-12-07`] = "GT";
    const hSplit = hindernisBefunde(mSplit.m, mSplit.p, "2026-12-08", mSplit.m.dienstarten.find((x) => x.id === "J2"));
    expect(hSplit.some((b) => b.regel === "ruhezeitGesetz" && b.sperrt === true)).toBe(true);
    const altSplit = structuredClone(mSplit.m);
    altSplit.abweichungen[`${mSplit.p.id}|2026-12-08`] = "-";
    expect(fachpruefungUebermittlung(altSplit, mSplit.m, "2026-12-01")?.code).toBe("REGEL_SPERRE");
  });

  it("J6 Parität: Ersatzsuche, Near-Miss, Ausfall, Tausch und Selbstplanung blockieren < 18 unter 12 h", () => {
    const { m, p } = betrieb("06:00");
    const j2 = m.dienstarten.find((x) => x.id === "J2");
    m.abweichungen[`${p.id}|2026-12-08`] = "-";

    const rn = ruheZuNachbarn(m, p, "2026-12-08", j2);
    expect(rn).toMatchObject({ verletzt: true, gesetzVerletzt: true, spielraumMin: 30, vor: 690 });

    const ek = ersatzKandidaten(m, "2026-12-08", "J2");
    expect(ek.direkt.some((x) => x.personId === String(p.id))).toBe(false);
    expect(ek.nahe.find((x) => x.personId === String(p.id))).toMatchObject({ hinderung: "ruhezeitGesetz", spielraumMin: 30, ruheVorMin: 690 });

    const vorschlag = ersatzVorschlaege(m, "2026-12-08", "J2").find((x) => x.person.id === p.id);
    expect(vorschlag?.moeglich).toBe(false);
    expect(ersatzZaehlen(m, "2026-12-08", "J2")).toBeLessThan(m.personen.length);

    // Tausch: p soll J2 (06:00) nach J1 (18:30) übernehmen -> harte Sperre
    const partner = m.personen[2];
    partner.geburtstag = "1990-01-01";
    m.abweichungen[`${partner.id}|2026-12-08`] = "J2";
    m.abweichungen[`${p.id}|2026-12-08`] = "-";
    const tausch = { id: "t1", typ: "tausch", personId: partner.id, partnerId: p.id, partnerAntwort: "zugestimmt", von: "2026-12-08", bis: "2026-12-08", status: "offen" };
    // A hat J2, B hat J1_18 -> Tausch bringt p (16) auf J2 (11,5 h)
    m.abweichungen[`${p.id}|2026-12-08`] = "J1_18";
    const tk = tauschKonflikte(m, tausch);
    expect(tk?.sperre).toBeTruthy();

    // Selbstplanung: gegen eigene Eintragung am Vortag (11,5 h) gesperrt
    const runde = { id: "r1", monat: "2026-12", status: "offen", eintraege: [{ personId: p.id, datum: "2026-12-07", dienstId: "J1" }] };
    const sp = selbstEintragPruefen(m, runde, p.id, "2026-12-08", "J2");
    expect(sp.grund).toMatch(/12 Stunden|§ 13 JArbSchG/);
    expect(selbstRuhezeitVerletzt(m, m.dienstarten.find((x) => x.id === "J1"), j2, "2026-12-07", p)).toBe(true);
  });

  it("J7 Parität: Einsatz, Einsatzübersicht, Zeitregeln, ruhe-ist, Planfreigabe, BR-Auswertung & KI-Gegenrechnung", () => {
    const { m, p } = betrieb("06:00");
    // ruheNachEinsatz / ruheFolge (Winterzeit UTC+1: 17:30Z = 18:30 CET, 05:00Z = 06:00 CET -> 11,5 h)
    const ende = "2026-12-07T17:30:00Z", start115 = "2026-12-08T05:00:00Z", start120 = "2026-12-08T05:30:00Z";
    const r115 = ruheNachEinsatz(ende, start115, { jugendlich: true });
    expect(r115).toMatchObject({
      bewertbar: true, stunden: 11.5, noetigStunden: 12, unterschritten: true,
      befund: { art: "schutz", schwere: "danger", code: EINSATZ_BEFUND.JUGEND_FREIZEIT },
    });
    expect(ruheNachEinsatz(ende, start120, { jugendlich: true })).toMatchObject({ unterschritten: false });
    expect(ruheNachEinsatz(ende, start120, { jugendlich: true }).befund).toBeUndefined();
    expect(ruheNachEinsatz(ende, start115, { person: p })).toMatchObject({ unterschritten: true, noetigStunden: 12 });
    expect(ruheNachEinsatz(ende, start115, { jugendlich: false })).toMatchObject({ unterschritten: false, noetigStunden: 11 });
    expect(ruheFolge([{ startAm: "2026-12-07T07:00:00Z", endeAm: ende }, { startAm: start115, endeAm: "2026-12-08T11:00:00Z" }], { person: p })[0])
      .toMatchObject({ unterschritten: true, noetigStunden: 12 });

    // einsatzUebersicht
    m.erfassung = {
      [`${p.id}|2026-12-07`]: { start: "08:00", ende: "18:30", pause: 60, bestaetigt: true },
      [`${p.id}|2026-12-08`]: { start: "06:00", ende: "12:00", pause: 30, bestaetigt: true },
    };
    const eu = einsatzUebersicht(m, p, "2026-12");
    expect(eu.ruhe.some((r) => r.bewertbar && r.stunden === 11.5 && r.unterschritten === true && r.noetigStunden === 12)).toBe(true);

    // zeitregeln
    const zr = regelHinweise(m, p.id, "2026-12-08", { start: "06:00", ende: "12:00", pause: 30 });
    expect(zr.some((h) => h.code === "RUHEZEIT" && h.text.includes("12 h") && h.text.includes("§ 13 JArbSchG"))).toBe(true);

    // ruhe-ist
    const ri = ruheHinweiseIst(m, "2026-12", "2026-12-10");
    expect(ri.some((h) => String(h.personId) === String(p.id) && h.tag === "2026-12-08" && h.stunden === 11.5)).toBe(true);

    // Planfreigabe
    const rf = ruhezeitUnterschreitungen(m, "2026-12", { heute: "2026-12-01" });
    expect(rf.liste.some((x) => x.personId === p.id && x.tag === "2026-12-08" && x.stunden === 11.5)).toBe(true);

    // BR-Auswertung (Einheit der minderjährigen Person)
    const br = betriebsratAuswertung(m, "2026-12-20");
    const einheitId = p.zugehoerigkeit[0].einheitId;
    expect(br.zeilen.find((z) => z.monat === "2026-12" && z.einheitId === einheitId).ruhezeitUnter11).toBe(1);

    // KI-Gegenrechnung (personenzuordnungPruefen): 660 min und 690 min blockiert für < 18, 720 min erlaubt, 660 min für >= 18 erlaubt
    expect(ARBGZ_MIN_RUHEZEIT_MIN).toBe(660);
    expect(JUGEND_MIN_RUHEZEIT_MIN).toBe(720);
    const kiPruef = (geb, startStr, endeStr) => personenzuordnungPruefen({
      kontext: { raum: "r1", betriebId: "m1" },
      personen: [{ id: "u1", raum: "r1", betriebId: "m1", klarname: "Test Person", geburtstag: geb }],
      schichten: [
        { id: "s1", start: "2026-12-07T07:00:00Z", ende: "2026-12-07T17:30:00Z", zugewiesenePersonId: "u1", offen: false },
        { id: "s2", start: startStr, ende: endeStr, offen: true },
      ],
      zuordnungen: [{ shiftId: "s2", personId: "u1" }],
    });
    expect(kiPruef("2010-06-01", "2026-12-08T04:30:00Z", "2026-12-08T10:30:00Z").fehler.some((f) => f.code === "RUHEZEIT_VERSTOSS")).toBe(true); // 660 min
    expect(kiPruef("2010-06-01", "2026-12-08T05:00:00Z", "2026-12-08T11:00:00Z").fehler.some((f) => f.code === "RUHEZEIT_VERSTOSS" && f.detail.includes("JArbSchG § 13"))).toBe(true); // 690 min
    expect(kiPruef("2010-06-01", "2026-12-08T05:30:00Z", "2026-12-08T11:30:00Z").ok).toBe(true); // 720 min
    expect(kiPruef("1990-01-01", "2026-12-08T04:30:00Z", "2026-12-08T10:30:00Z").ok).toBe(true); // adult 660 min
  });

  it("J8 Grenze 18. Geburtstag (inkl. Schaltjahr & Europe/Berlin-Mitternacht)", () => {
    const geb = "2008-12-08"; // 18. Geburtstag am 2026-12-08
    expect(istMinderjaehrigAm({ geburtstag: geb }, "2026-12-07")).toBe(true);
    expect(istMinderjaehrigAm({ geburtstag: geb }, "2026-12-08")).toBe(false);
    // UTC 22:30 = Berlin 23:30 (07.12., noch 17); UTC 23:30 = Berlin 00:30 (08.12., schon 18)
    expect(istMinderjaehrigAm({ geburtstag: geb }, "2026-12-07T22:30:00Z")).toBe(true);
    expect(istMinderjaehrigAm({ geburtstag: geb }, "2026-12-07T23:30:00Z")).toBe(false);
    // Schaltjahr 29.02.2008 -> 2026-02-28 noch 17, 2026-03-01 bereits 18
    expect(istMinderjaehrigAm({ geburtstag: "2008-02-29" }, "2026-02-28")).toBe(true);
    expect(istMinderjaehrigAm({ geburtstag: "2008-02-29" }, "2026-03-01")).toBe(false);

    // Schichtende am Tag vor dem 18. Geburtstag (17) -> 12 h erforderlich
    const vor18 = betrieb("06:00", geb);
    expect(jugendBefund(vor18.m, vor18.p, "2026-12-07", "2026-12-08")).toHaveLength(1);

    // Beide Schichten ab dem 18. Geburtstag (18) -> 11 h erlaubt
    const ab18 = betrieb("05:30", geb);
    for (const d of ["2026-12-07", "2026-12-08", "2026-12-09", "2026-12-10"]) ab18.m.abweichungen[`${ab18.p.id}|${d}`] = "-";
    ab18.m.abweichungen[`${ab18.p.id}|2026-12-08`] = "J1";
    ab18.m.abweichungen[`${ab18.p.id}|2026-12-09`] = "J2";
    expect(jugendBefund(ab18.m, ab18.p, "2026-12-08", "2026-12-09")).toEqual([]);

    // Mitternachtsüberschreitende Schicht in den 18. Geburtstag (Beginn 07.12. 22:00 CET = 17, Ende 08.12. 02:00 CET = 18):
    // ruheNachEinsatz / ruheFolge prüfen gegen bezugsTag ?? startAm ?? endeAm (Parität zu allen übrigen Modulen).
    const p18 = { geburtstag: geb };
    const startVor18 = "2026-12-07T21:00:00Z";
    const endeAm18 = "2026-12-08T01:00:00Z";
    const folge115 = "2026-12-08T12:30:00Z"; // 11,5 h
    expect(ruheNachEinsatz(endeAm18, folge115, { person: p18, startAm: startVor18 })).toMatchObject({
      unterschritten: true, noetigStunden: 12, befund: { art: "schutz", schwere: "danger", code: EINSATZ_BEFUND.JUGEND_FREIZEIT },
    });
    expect(ruheNachEinsatz(endeAm18, folge115, { person: p18, bezugsTag: "2026-12-07" })).toMatchObject({
      unterschritten: true, noetigStunden: 12,
    });
    expect(ruheNachEinsatz(endeAm18, folge115, { person: p18 })).toMatchObject({ unterschritten: false, noetigStunden: 11 });
    expect(ruheFolge([{ startAm: startVor18, endeAm: endeAm18 }, { startAm: folge115, endeAm: "2026-12-08T18:30:00Z" }], { person: p18 })[0])
      .toMatchObject({ unterschritten: true, noetigStunden: 12, befund: { art: "schutz", schwere: "danger", code: EINSATZ_BEFUND.JUGEND_FREIZEIT } });

    // abs2Entfaellt: 17->18-Grenze (vorTag 2026-12-07 = 17, tag 2026-12-08 = 18) schließt § 5 Abs. 2 ArbZG wie alle übrigen Module aus
    const arten = new Map([
      ["S", { id: "S", start: "11:30", ende: "19:30" }],
      ["F", { id: "F", start: "06:00", ende: "14:00" }],
      ["FR", { id: "FR", start: "01:00", ende: "09:00" }],
    ]);
    const art = (id) => arten.get(id) || null;
    const planAlt = { "2026-12-07": "S", "2026-12-08": "F", "2026-12-09": "S" }; // 07->08: 10,5 h; 08->09: 21,5 h Ausgleich
    const planNeu = { "2026-12-07": "S", "2026-12-08": "F", "2026-12-09": "FR" }; // 08->09: 11 h -> Ausgleich entfällt
    expect(abs2Entfaellt(ABS2_GULTIG, { geburtstag: geb }, { dienstId: (t) => planAlt[t] || null, art }, { dienstId: (t) => planNeu[t] || null, art }, "2026-12-09", "2026-12-01")).toEqual([]);
    expect(abs2Entfaellt(ABS2_GULTIG, { geburtstag: "1990-01-01" }, { dienstId: (t) => planAlt[t] || null, art }, { dienstId: (t) => planNeu[t] || null, art }, "2026-12-09", "2026-12-01"))
      .toMatchObject([{ verkuerzt: "2026-12-08", ausgleich: "2026-12-09", zustand: "offen" }]);
  });

  it("J9 Mitternacht & Zeitumstellung (Europe/Berlin DST Frühjahr & Herbst)", () => {
    // Frühjahr 2027-03-27 18:00 -> 2027-03-28 06:00: Uhr 12 h, real 11 h
    expect(ruhezeitStunden("2027-03-27", { start: "10:00", ende: "18:00" }, { start: "06:00", ende: "14:00" }, 1)).toBe(11);
    const frueh = betrieb("06:00", "2010-06-01");
    for (const d of ["2027-03-25", "2027-03-26", "2027-03-29"]) frueh.m.abweichungen[`${frueh.p.id}|${d}`] = "-";
    frueh.m.abweichungen[`${frueh.p.id}|2027-03-27`] = "J1_18";
    frueh.m.abweichungen[`${frueh.p.id}|2027-03-28`] = "J2";
    expect(jugendBefund(frueh.m, frueh.p, "2027-03-27", "2027-03-28")[0]).toMatchObject({ art: "ruhezeit", schwere: "danger" });

    // Erwachsener bei real 11 h im Frühjahr: erlaubt
    const fruehErw = betrieb("06:00", "1990-01-01");
    for (const d of ["2027-03-25", "2027-03-26", "2027-03-29"]) fruehErw.m.abweichungen[`${fruehErw.p.id}|${d}`] = "-";
    fruehErw.m.abweichungen[`${fruehErw.p.id}|2027-03-27`] = "J1_18";
    fruehErw.m.abweichungen[`${fruehErw.p.id}|2027-03-28`] = "J2";
    expect(jugendBefund(fruehErw.m, fruehErw.p, "2027-03-27", "2027-03-28")).toEqual([]);

    // Herbst 2027-10-30 19:00 -> 2027-10-31 06:00: Uhr 11 h, real 12 h -> erlaubt
    expect(ruhezeitStunden("2027-10-30", { start: "10:00", ende: "19:00" }, { start: "06:00", ende: "14:00" }, 1)).toBe(12);
    const herbstOk = betrieb("06:00", "2010-06-01");
    for (const d of ["2027-10-28", "2027-10-29", "2027-11-01"]) herbstOk.m.abweichungen[`${herbstOk.p.id}|${d}`] = "-";
    herbstOk.m.abweichungen[`${herbstOk.p.id}|2027-10-30`] = "J1_19";
    herbstOk.m.abweichungen[`${herbstOk.p.id}|2027-10-31`] = "J2";
    expect(jugendBefund(herbstOk.m, herbstOk.p, "2027-10-30", "2027-10-31")).toEqual([]);

    // Herbst 2027-10-30 19:30 -> 2027-10-31 06:00: real 11,5 h -> hart gesperrt
    const herbstFail = betrieb("06:00", "2010-06-01");
    for (const d of ["2027-10-28", "2027-10-29", "2027-11-01"]) herbstFail.m.abweichungen[`${herbstFail.p.id}|${d}`] = "-";
    herbstFail.m.abweichungen[`${herbstFail.p.id}|2027-10-30`] = "J1_1930";
    herbstFail.m.abweichungen[`${herbstFail.p.id}|2027-10-31`] = "J2";
    expect(jugendBefund(herbstFail.m, herbstFail.p, "2027-10-30", "2027-10-31")[0]).toMatchObject({ art: "ruhezeit", schwere: "danger" });
  });

  it("J10 Fehlendes oder ungültiges Geburtsdatum sperrt Erwachsene nicht pauschal; Fallback auf geburtsdatum", () => {
    for (const geb of [undefined, null, "", "2008-02-30", "ungueltig"]) {
      expect(istMinderjaehrigAm({ geburtstag: geb }, "2026-12-07"), String(geb)).toBe(false);
      const { m, p } = betrieb("05:30", geb, geb === undefined ? { ohnebirt: true } : {}); // 11,0 h
      expect(jugendBefund(m, p), String(geb)).toEqual([]);
    }
    expect(istMinderjaehrigAm({ geburtstag: "ungueltig", geburtsdatum: "2010-06-01" }, "2026-12-07")).toBe(true);
    const fb = betrieb("06:00", "ungueltig", { patchPerson: (p) => { p.geburtsdatum = "2010-06-01"; } });
    expect(jugendBefund(fb.m, fb.p)[0]).toMatchObject({ art: "ruhezeit", schwere: "danger" });
  });

  it("J11 Oberfläche/Server-Kompatibilität: GET-Feld, RELEASE-SCHALTER (schalter-aus), Handbuch, .env.example, Härtung, Inventur, NACH_E8", () => {
    jugendfreizeitSetzen(true);
    expect(jugendfreizeitAn()).toBe(true);
    jugendfreizeitSetzen(false);
    process.env[S] = "true";
    expect(jugendfreizeitAn()).toBe(false);
    const lies = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
    expect(lies("server/funktionen/daten.mjs")).toMatch(/\.\.\.\(jugendfreizeitAn\(\) \? \{ jugendFreizeitHinweis: true \} : \{\}\)/);
    expect(lies("src/speicher.js")).toContain("jugendfreizeitSetzen(daten.jugendFreizeitHinweis === true);");
    expect(JSON.parse(lies("docs/acc45/RELEASE-SCHALTER.json")).variablen[S]).toMatchObject({ klasse: "schalter-aus" });
    expect(lies("server/lib/schalter.mjs")).toContain("E7.2 (2026-12-31)");
    expect(lies("server/lib/schalter.mjs")).not.toContain("Ob die Regel hart gilt");
    expect(lies("server/lib/schalter.mjs")).not.toContain("Kein Sperren.");
    expect(lies("server/lib/schalter.mjs")).toContain("CENTRIC_SCHICHTMODELL_WIRKUNG (Vorgabe an)");
    expect(lies("server/lib/schalter.mjs")).not.toContain("CENTRIC_SCHICHTMODELL_WIRKUNG=true");
    expect(lies("docs/BETRIEBSHANDBUCH.md")).toContain(`| \`${S}\` |`);
    expect(lies(".env.example")).toContain(`# ${S}=true`);
    expect(JSON.parse(lies("deploy/haertung-soll.json")).umgebung).toContain(S);
    expect(lies("deploy/inventur-konsole.sh")).toMatch(new RegExp(`^${S}$`, "m"));
    expect(lies("pruefungen/w113-auslieferung.test.js")).toMatch(new RegExp(`const NACH_E8 = Object\\.freeze\\(\\[[^\\]]*"${S}"`));
  });
});
