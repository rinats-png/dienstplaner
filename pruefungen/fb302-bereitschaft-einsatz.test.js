/* ==========================================================================
   FB3-02 — Regressionstests Bereitschaftsdienst in hindernisBefunde / branchenBefunde:
     - keine Duplikate zwischen branchenBefunde und engine/einsatz.mjs
     - G4/G5-Konformität: regelwerte (nur geprüft + achtung, nie sperrt), kein Cross-Modul-verbindlich
     - Rufbereitschaft vs. Bereitschaftsdienst & ruhezeitAusgenommen (form: "ruf")
     - DST-sichere Wochenarbeitszeit (dauerAm) und Ruhezeit nach Inanspruchnahme (uhrversatz)
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { hindernisBefunde, ersatzVorschlaege } from "../server/lib/engine/einsatz.mjs";
import { bereitschaftRuheBefunde } from "../server/lib/modul-bereitschaftsdienst.mjs";
import { pruefeModulEinstellung } from "../server/lib/branchenmodule.mjs";
import { branchenbestand } from "./hilfen/branchenbetrieb.mjs";

const EIN = "2026-01-01T00:00:00.000Z";
const BV_HOECHST = { art: "betriebsvereinbarung", bezeichnung: "BV Test", fundstelle: "§ 1", gueltigVon: "2026-01-01" };

function klinikBetrieb({
  hoechst = 40,
  ruhezeit = 11,
  verbindlich = false,
  regelwerte = undefined,
  extraModule = {},
  dienstarten = null,
} = {}) {
  const parameter = {};
  const grundlagen = {};
  if (hoechst > 0) {
    parameter.hoechstArbeitszeitStunden = hoechst;
    grundlagen.hoechstArbeitszeitStunden = BV_HOECHST;
  }
  if (ruhezeit > 0) parameter.ruhezeitNachEinsatzStunden = ruhezeit;
  const g = branchenbestand({
    pakete: ["klinik", "sicherheit"],
    branchenmodule: {
      bereitschaftsdienst: {
        an: true,
        eingeschaltetAm: EIN,
        ...(verbindlich ? { verbindlich: true } : {}),
        parameter,
        ...(Object.keys(grundlagen).length ? { grundlagen } : {}),
      },
      ...extraModule,
    },
  });
  const m = g.mandanten[0];
  if (regelwerte) m.einstellungen.regelwerte = regelwerte;
  m.bereitschaftStufen = [
    { id: "bd", name: "Bereitschaft", art: "bereitschaft", faktor: 0.25 },
    { id: "ruf", name: "Rufbereitschaft", art: "rufbereitschaft", faktor: 0.125 },
  ];
  m.dienstarten = dienstarten || [
    { id: "F", name: "Früh", kurz: "F", start: "06:00", ende: "14:00" },
    { id: "N", name: "Nacht", kurz: "N", start: "22:00", ende: "06:00" },
    { id: "R", name: "Rufdienst", kurz: "R", form: "ruf", start: "06:00", ende: "14:00" },
  ];
  m.zyklus = null;
  m.bereitschaft = {};
  return m;
}

describe("FB3-02: Keine Duplikate und G4/G5-Konformität (regelwerte & verbindlich)", () => {
  it("liefert BEREIT-HOECHST-01 und BEREITSCHAFT-RUHE-01 jeweils genau einmal als hinweis mit sperrt=false", () => {
    const m = klinikBetrieb({
      hoechst: 40,
      ruhezeit: 11,
    });
    const p = m.personen[0];
    m.bereitschaft = {
      [`${p.id}|2026-12-06`]: { stufe: "bd", beginn: "16:00", ende: "06:00", inanspruchnahmen: [{ von: "23:00", bis: "02:00" }] },
      [`${p.id}|2026-12-08`]: { stufe: "bd", beginn: "00:00", ende: "20:00" },
      [`${p.id}|2026-12-09`]: { stufe: "bd", beginn: "00:00", ende: "20:00" },
    };
    m.abweichungen = { [`${p.id}|2026-12-07`]: "-" };

    const b = hindernisBefunde(m, p, "2026-12-07", m.dienstarten[0]).filter((x) => x.art === "branche");
    const woche = b.filter((x) => x.regelId === "BEREIT-HOECHST-01");
    const ruhe = b.filter((x) => x.regelId === "BEREITSCHAFT-RUHE-01");
    expect(woche).toHaveLength(1);
    expect(ruhe).toHaveLength(1);
    for (const x of [...woche, ...ruhe]) {
      expect(x).toMatchObject({ regel: "branche", stufe: "hinweis", sperrt: false });
    }
    const res = ersatzVorschlaege(m, "2026-12-07", "F");
    expect(res.find((x) => x.person.id === p.id)?.moeglich).toBe(true);
  });

  it("hebt BEREIT-HOECHST-01 nur bei geprüftem, gültigem Regelwert auf achtung (nie sperrt=true) ohne BEREITSCHAFT-RUHE-01 mitzuziehen", () => {
    const basis = { hoechst: 40, ruhezeit: 11 };
    const mitBereit = (m) => {
      const p = m.personen[0];
      m.bereitschaft = {
        [`${p.id}|2026-12-06`]: { stufe: "bd", beginn: "16:00", ende: "06:00", inanspruchnahmen: [{ von: "23:00", bis: "02:00" }] },
        [`${p.id}|2026-12-08`]: { stufe: "bd", beginn: "00:00", ende: "20:00" },
        [`${p.id}|2026-12-09`]: { stufe: "bd", beginn: "00:00", ende: "20:00" },
      };
      m.abweichungen = { [`${p.id}|2026-12-07`]: "-" };
      return p;
    };
    const mVorlaeufig = klinikBetrieb({
      ...basis,
      regelwerte: {
        "BEREIT-HOECHST-01": { pruefstatus: "vorlaeufig", stufe: "hinweis", quelle: "BV", fundstelle: "§ 2", version: "1", gueltigAb: "2026-01-01" },
      },
    });
    const pV = mitBereit(mVorlaeufig);
    const bV = hindernisBefunde(mVorlaeufig, pV, "2026-12-07", mVorlaeufig.dienstarten[0]).filter((x) => x.art === "branche");
    expect(bV.find((x) => x.regelId === "BEREIT-HOECHST-01")).toMatchObject({ stufe: "hinweis", sperrt: false });

    const mGeprueft = klinikBetrieb({
      ...basis,
      regelwerte: {
        "BEREIT-HOECHST-01": {
          pruefstatus: "geprueft",
          stufe: "achtung",
          quelle: "BV Arbeitszeit",
          fundstelle: "§ 4 Abs. 2",
          version: "2026.1",
          gueltigAb: "2026-01-01",
          geprueftAm: EIN,
        },
      },
    });
    const pG = mitBereit(mGeprueft);
    const bG = hindernisBefunde(mGeprueft, pG, "2026-12-07", mGeprueft.dienstarten[0]).filter((x) => x.art === "branche");
    expect(bG.find((x) => x.regelId === "BEREIT-HOECHST-01")).toMatchObject({ regel: "branche", stufe: "achtung", sperrt: false });
    expect(bG.find((x) => x.regelId === "BEREITSCHAFT-RUHE-01")).toMatchObject({ regel: "branche", stufe: "hinweis", sperrt: false });
    expect(ersatzVorschlaege(mGeprueft, "2026-12-07", "F").find((x) => x.person.id === pG.id)?.moeglich).toBe(false);
  });

  it("fremder Regelwert (posten) und nicht speicherbares verbindlich-Flag eskalieren bereitschaftsdienst nicht; erst geprüfter Regelwert BEREITSCHAFT-RUHE-01 hebt auf achtung mit sperrt=false", () => {
    expect(pruefeModulEinstellung("bereitschaftsdienst", { an: true, verbindlich: true })).toBeTruthy();

    const mFremd = klinikBetrieb({
      hoechst: 0,
      ruhezeit: 11,
      extraModule: { posten: { an: true, eingeschaltetAm: EIN } },
      regelwerte: {
        "POSTEN-QUAL-01": {
          pruefstatus: "geprueft",
          stufe: "achtung",
          quelle: "Dienstanweisung Tor",
          fundstelle: "Abschnitt 1",
          version: "2026.1",
          gueltigAb: "2026-01-01",
          geprueftAm: EIN,
        },
      },
    });
    const pF = mFremd.personen[0];
    mFremd.bereitschaft = {
      [`${pF.id}|2026-12-06`]: { stufe: "bd", beginn: "16:00", ende: "06:00", inanspruchnahmen: [{ von: "23:00", bis: "02:00" }] },
    };
    mFremd.abweichungen = { [`${pF.id}|2026-12-07`]: "-" };
    const bF = hindernisBefunde(mFremd, pF, "2026-12-07", mFremd.dienstarten[0]).filter((x) => x.regelId === "BEREITSCHAFT-RUHE-01");
    expect(bF).toHaveLength(1);
    expect(bF[0]).toMatchObject({ regel: "branche", stufe: "hinweis", sperrt: false });

    const mPhantom = klinikBetrieb({ hoechst: 0, ruhezeit: 11, verbindlich: true });
    const pP = mPhantom.personen[0];
    mPhantom.bereitschaft = {
      [`${pP.id}|2026-12-06`]: { stufe: "bd", beginn: "16:00", ende: "06:00", inanspruchnahmen: [{ von: "23:00", bis: "02:00" }] },
    };
    mPhantom.abweichungen = { [`${pP.id}|2026-12-07`]: "-" };
    const bP = hindernisBefunde(mPhantom, pP, "2026-12-07", mPhantom.dienstarten[0]).filter((x) => x.regelId === "BEREITSCHAFT-RUHE-01");
    expect(bP).toHaveLength(1);
    expect(bP[0]).toMatchObject({ regel: "branche", stufe: "hinweis", sperrt: false });

    const mEigen = klinikBetrieb({
      hoechst: 0,
      ruhezeit: 11,
      regelwerte: {
        "BEREITSCHAFT-RUHE-01": {
          pruefstatus: "geprueft",
          stufe: "achtung",
          quelle: "BV Bereitschaft",
          fundstelle: "§ 3 Abs. 2",
          version: "2026.1",
          gueltigAb: "2026-01-01",
          geprueftAm: EIN,
        },
      },
    });
    const pE = mEigen.personen[0];
    mEigen.bereitschaft = {
      [`${pE.id}|2026-12-06`]: { stufe: "bd", beginn: "16:00", ende: "06:00", inanspruchnahmen: [{ von: "23:00", bis: "02:00" }] },
    };
    mEigen.abweichungen = { [`${pE.id}|2026-12-07`]: "-" };
    const bE = hindernisBefunde(mEigen, pE, "2026-12-07", mEigen.dienstarten[0]).filter((x) => x.regelId === "BEREITSCHAFT-RUHE-01");
    expect(bE).toHaveLength(1);
    expect(bE[0]).toMatchObject({ regel: "branche", stufe: "achtung", sperrt: false });
  });
});

describe("FB3-02: Rufbereitschaft vs. Bereitschaftsdienst und ruhezeitAusgenommen", () => {
  it("ignoriert form=ruf als Zieldienst für BEREITSCHAFT-RUHE-01 und Wochenarbeitszeit", () => {
    const m = klinikBetrieb({ hoechst: 12, ruhezeit: 11 });
    const p = m.personen[0];
    m.bereitschaft = {
      [`${p.id}|2026-12-06`]: { stufe: "bd", beginn: "16:00", ende: "06:00", inanspruchnahmen: [{ von: "23:00", bis: "02:00" }] },
    };
    m.abweichungen = { [`${p.id}|2026-12-07`]: "-" };
    // Mit regulärem Früh-Dienst: 6 h BD (Mo 00-06) + 8 h F = 14 h > 12 h + Ruhezeitverstoß
    const bReg = hindernisBefunde(m, p, "2026-12-07", m.dienstarten[0]).filter((x) => x.art === "branche");
    expect(bReg.some((x) => x.regelId === "BEREIT-HOECHST-01")).toBe(true);
    expect(bReg.some((x) => x.regelId === "BEREITSCHAFT-RUHE-01")).toBe(true);
    // Mit Rufbereitschafts-Dienstart (form: "ruf"): 6 h BD + 0 h Ruf = 6 h <= 12 h und KEINE Ruhezeitprüfung
    const bRuf = hindernisBefunde(m, p, "2026-12-07", m.dienstarten[2]).filter((x) => x.art === "branche");
    expect(bRuf).toEqual([]);
  });

  it("unterscheidet Stufenart rufbereitschaft (nur Inanspruchnahme) von bereitschaft (volles Fenster)", () => {
    const mRufOhne = klinikBetrieb({ hoechst: 10, ruhezeit: 11 });
    const p0 = mRufOhne.personen[0];
    mRufOhne.bereitschaft = {
      [`${p0.id}|2026-12-07`]: { stufe: "ruf", beginn: "00:00", ende: "12:00" },
    };
    mRufOhne.abweichungen = { [`${p0.id}|2026-12-08`]: "-" };
    expect(hindernisBefunde(mRufOhne, p0, "2026-12-08", mRufOhne.dienstarten[0]).filter((x) => x.art === "branche")).toEqual([]);

    const mRufMit = klinikBetrieb({ hoechst: 10, ruhezeit: 11 });
    const p1 = mRufMit.personen[0];
    mRufMit.bereitschaft = {
      [`${p1.id}|2026-12-07`]: { stufe: "ruf", beginn: "00:00", ende: "12:00", inanspruchnahmen: [{ von: "00:00", bis: "03:00" }] },
    };
    mRufMit.abweichungen = { [`${p1.id}|2026-12-08`]: "-" };
    // 3 h Inanspruchnahme + 8 h Früh = 11 h > 10 h
    const bMit = hindernisBefunde(mRufMit, p1, "2026-12-08", mRufMit.dienstarten[0]).filter((x) => x.art === "branche");
    expect(bMit.filter((x) => x.regelId === "BEREIT-HOECHST-01")).toHaveLength(1);
    expect(bMit.filter((x) => x.regelId === "BEREITSCHAFT-RUHE-01")).toHaveLength(0);

    const mBdOhne = klinikBetrieb({ hoechst: 10, ruhezeit: 11 });
    const p2 = mBdOhne.personen[0];
    mBdOhne.bereitschaft = {
      [`${p2.id}|2026-12-07`]: { stufe: "bd", beginn: "00:00", ende: "12:00" },
    };
    mBdOhne.abweichungen = { [`${p2.id}|2026-12-08`]: "-" };
    // 12 h BD (volles Fenster) > 10 h, ohne Inanspruchnahme kein Ruhezeitbefund
    const bBd = hindernisBefunde(mBdOhne, p2, "2026-12-08", mBdOhne.dienstarten[0]).filter((x) => x.art === "branche");
    expect(bBd.filter((x) => x.regelId === "BEREIT-HOECHST-01")).toHaveLength(1);
    expect(bBd.filter((x) => x.regelId === "BEREITSCHAFT-RUHE-01")).toHaveLength(0);
  });
});

describe("FB3-02: Sommer- und Winterzeitwechsel (Europe/Berlin)", () => {
  it("bereitschaftRuheBefunde und hindernisBefunde rechnen die reale Ruhezeit über DST-Sprünge", () => {
    // Frühjahr 2026-03-28 -> 2026-03-29: Ende 01:00 MEZ, Dienstbeginn 12:00 MESZ -> Uhr 11 h, real 10 h (< 11 h)
    const mMaerz = klinikBetrieb({
      hoechst: 0,
      ruhezeit: 11,
      dienstarten: [{ id: "M12", name: "Mittag", kurz: "M", start: "12:00", ende: "18:00" }],
    });
    const pM = mMaerz.personen[0];
    mMaerz.bereitschaft = {
      [`${pM.id}|2026-03-28`]: { stufe: "bd", beginn: "16:00", ende: "08:00", inanspruchnahmen: [{ von: "22:00", bis: "01:00" }] },
    };
    mMaerz.abweichungen = { [`${pM.id}|2026-03-29`]: "-" };
    const rM = bereitschaftRuheBefunde(mMaerz, { personId: String(pM.id), von: "2026-03-29", bis: "2026-03-29", dienstStart: () => "12:00" });
    expect(rM).toHaveLength(1);
    expect(rM[0].text).toContain("10 Stunden");
    const hM = hindernisBefunde(mMaerz, pM, "2026-03-29", mMaerz.dienstarten[0]).filter((x) => x.regelId === "BEREITSCHAFT-RUHE-01");
    expect(hM).toHaveLength(1);
    expect(hM[0]).toMatchObject({ regel: "branche", stufe: "hinweis", sperrt: false });

    // Herbst 2026-10-24 -> 2026-10-25: Ende 01:00 MESZ, Dienstbeginn 11:30 MEZ -> Uhr 10,5 h, real 11,5 h (>= 11 h)
    const mOkt = klinikBetrieb({
      hoechst: 0,
      ruhezeit: 11,
      dienstarten: [{ id: "V1130", name: "Vormittag", kurz: "V", start: "11:30", ende: "17:30" }],
    });
    const pO = mOkt.personen[0];
    mOkt.bereitschaft = {
      [`${pO.id}|2026-10-24`]: { stufe: "bd", beginn: "16:00", ende: "08:00", inanspruchnahmen: [{ von: "22:00", bis: "01:00" }] },
    };
    mOkt.abweichungen = { [`${pO.id}|2026-10-25`]: "-" };
    expect(bereitschaftRuheBefunde(mOkt, { personId: String(pO.id), von: "2026-10-25", bis: "2026-10-25", dienstStart: () => "11:30" })).toEqual([]);
    expect(hindernisBefunde(mOkt, pO, "2026-10-25", mOkt.dienstarten[0]).filter((x) => x.regelId === "BEREITSCHAFT-RUHE-01")).toEqual([]);
  });

  it("Wochenarbeitszeit in hindernisBefunde nutzt echte DST-Dauer (dauerAm) für reguläre Nachtdienste", () => {
    // März-Woche ab 2026-03-23: Nacht 2026-03-28 22:00->06:00 dauert real 7 h (nicht 8 h);
    // plus 33 h Bereitschaft = 40 h genau (kein Verstoß; ohne dauerAm wären es 41 h > 40 h).
    const mMaerz = klinikBetrieb({ hoechst: 40, ruhezeit: 0 });
    const pM = mMaerz.personen[0];
    mMaerz.bereitschaft = {
      [`${pM.id}|2026-03-23`]: { stufe: "bd", beginn: "00:00", ende: "18:00" }, // 18 h
      [`${pM.id}|2026-03-24`]: { stufe: "bd", beginn: "00:00", ende: "15:00" }, // 15 h (Summe 33 h)
    };
    mMaerz.abweichungen = { [`${pM.id}|2026-03-28`]: "-" };
    expect(hindernisBefunde(mMaerz, pM, "2026-03-28", mMaerz.dienstarten[1]).filter((x) => x.regelId === "BEREIT-HOECHST-01")).toEqual([]);

    // Oktober-Woche ab 2026-10-19: Nacht 2026-10-24 22:00->06:00 dauert real 9 h (nicht 8 h);
    // plus 32 h Bereitschaft = 41 h > 40 h (Verstoß; ohne dauerAm wären es 40 h <= 40 h).
    const mOkt = klinikBetrieb({ hoechst: 40, ruhezeit: 0 });
    const pO = mOkt.personen[0];
    mOkt.bereitschaft = {
      [`${pO.id}|2026-10-19`]: { stufe: "bd", beginn: "00:00", ende: "18:00" }, // 18 h
      [`${pO.id}|2026-10-20`]: { stufe: "bd", beginn: "00:00", ende: "14:00" }, // 14 h (Summe 32 h)
    };
    mOkt.abweichungen = { [`${pO.id}|2026-10-24`]: "-" };
    const bO = hindernisBefunde(mOkt, pO, "2026-10-24", mOkt.dienstarten[1]).filter((x) => x.regelId === "BEREIT-HOECHST-01");
    expect(bO).toHaveLength(1);
    expect(bO[0].text).toContain("41 Stunden");
  });
});
