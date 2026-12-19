/* ==========================================================================
   W29-VERTRAG-GRAN: Tagesgranularität bei Kündigung → Rücknahme → erneuter Kündigung
   am selben Kalendertag (server/lib/vertragsannahme.mjs, server/lib/vertragsstatus.mjs).
   Streng abwärtskompatibel: Alt-Einträge ohne `nachRuecknahmeNr` behalten denselben SHA-256-Hash.
   Rein synthetisch; feste Stichtage.
   ========================================================================== */
// zeit-ok: Stichtage und ISO-Zeitstempel fest übergeben.
import { describe, it, expect } from "vitest";
import { createHash } from "node:crypto";
import * as VA from "../server/lib/vertragsannahme.mjs";
import * as VS from "../server/lib/vertragsstatus.mjs";

const TAG = "2026-12-19";
const NULL_HASH = "0".repeat(64);
const hashAlt = (e) => createHash("sha256").update(JSON.stringify([
  e.nr, e.art, e.am, e.person, e.fassung,
  (e.dokumente || []).map((d) => [d.id, d.sha256]),
  e.wirksamZum, e.vertretung, e.vorher,
])).digest("hex");

const vertragAktiv = (raum = "w29-r", mandantId = "m1", tag = TAG) => {
  const a = VS.vertragAnlegen({ raum, mandantId, heute: "2026-10-01", durch: "betreiber-1" });
  expect(a.ok).toBe(true);
  const b = VS.statusWechseln(a.vertrag, { nach: "aktiv", am: "2026-10-01", heute: tag, durch: "betreiber-1", vertragsbeginn: "2026-10-01" });
  expect(b.ok).toBe(true);
  return b.vertrag;
};

const ruecknahmeAmTag = (v, tag = TAG) => {
  const g = VS.statusWechseln(v, { nach: "gekuendigt", am: tag, heute: tag, durch: "betreiber-1", vertragsendeAm: "2026-12-31" });
  expect(g.ok).toBe(true);
  const a = VS.statusWechseln(g.vertrag, { nach: "aktiv", am: tag, heute: tag, durch: "betreiber-1", vermerk: "Kündigung zurückgenommen" });
  expect(a.ok).toBe(true);
  return a.vertrag;
};

const kuend = (kette, am, vertrag, heute = TAG) =>
  VA.kuendigen(kette, { person: "l1", am, heute, vertrag, jahresAb: null, vertretungsberechtigt: true });

describe("W29 Tagesgranularität bei Kündigung und Rücknahme am selben Tag", () => {
  it("Schutzkonstanten bleiben unverändert", () => {
    expect(VA.FREIGEGEBENE_UNTERLAGEN).toBeNull();
    expect(VA.freigegebeneUnterlagen()).toBeNull();
    expect(VS.LOESCHUNG_DURCH_VERTRAGSENDE).toBe(false);
    expect(VS.folge(vertragAktiv()).loeschung).toBe(false);
  });

  it("gleicher Tag: Kündigung → Rücknahme → erneute Kündigung bleibt wirksam (3. Kündigung abgewiesen)", () => {
    let v = vertragAktiv();
    const k1 = kuend([], `${TAG}T09:00:00.000Z`, v);
    expect(k1.ok).toBe(true);
    expect(k1.kette[0].nachRuecknahmeNr).toBeUndefined();
    expect(VA.kettePruefen(k1.kette)).toBe(true);

    expect(kuend(k1.kette, `${TAG}T09:30:00.000Z`, v))
      .toMatchObject({ ok: false, code: "SCHON_GEKUENDIGT" });

    v = ruecknahmeAmTag(v, TAG);
    expect(VS.vertragPruefen(v)).toEqual({ ok: true });

    const k2 = kuend(k1.kette, `${TAG}T11:00:00.000Z`, v);
    expect(k2.ok).toBe(true);
    expect(k2.kette).toHaveLength(2);
    expect(k2.kette[1].nachRuecknahmeNr).toBe(4);
    expect(VA.kettePruefen(k2.kette)).toBe(true);

    // Kündigung #2 darf NICHT durch die ältere Rücknahme (nr 4) desselben Tages entwertet werden.
    expect(kuend(k2.kette, `${TAG}T12:00:00.000Z`, v))
      .toMatchObject({ ok: false, code: "SCHON_GEKUENDIGT" });
    expect(kuend(k2.kette, `${TAG}T23:59:59.000Z`, v))
      .toMatchObject({ ok: false, code: "SCHON_GEKUENDIGT" });
  });

  it("mehrere Runden Kündigung → Rücknahme am selben Tag bleiben eindeutig getrennt", () => {
    let v = vertragAktiv();
    const k1 = kuend([], `${TAG}T08:00:00.000Z`, v);
    expect(k1.ok).toBe(true);

    v = ruecknahmeAmTag(v, TAG);
    const k2 = kuend(k1.kette, `${TAG}T10:00:00.000Z`, v);
    expect(k2.ok).toBe(true);
    expect(k2.kette[1].nachRuecknahmeNr).toBe(4);
    expect(kuend(k2.kette, `${TAG}T10:30:00.000Z`, v))
      .toMatchObject({ ok: false, code: "SCHON_GEKUENDIGT" });

    v = ruecknahmeAmTag(v, TAG);
    const k3 = kuend(k2.kette, `${TAG}T14:00:00.000Z`, v);
    expect(k3.ok).toBe(true);
    expect(k3.kette[2].nachRuecknahmeNr).toBe(6);
    expect(kuend(k3.kette, `${TAG}T15:00:00.000Z`, v))
      .toMatchObject({ ok: false, code: "SCHON_GEKUENDIGT" });

    expect(VA.kettePruefen(k3.kette)).toBe(true);
    expect(VS.vertragPruefen(v)).toEqual({ ok: true });
  });

  it("Rücknahme einer vorherigen Kündigung am selben Tag blockiert danach die zweite digitale Kündigung", () => {
    let v = vertragAktiv();
    v = ruecknahmeAmTag(v, TAG);

    const k1 = kuend([], `${TAG}T10:00:00.000Z`, v);
    expect(k1.ok).toBe(true);
    expect(k1.kette[0].nachRuecknahmeNr).toBe(4);
    expect(VA.kettePruefen(k1.kette)).toBe(true);

    expect(kuend(k1.kette, `${TAG}T11:00:00.000Z`, v))
      .toMatchObject({ ok: false, code: "SCHON_GEKUENDIGT" });
  });

  it("funktioniert auch bei identischem Zeitstempel (eingefrorene Uhr)", () => {
    let v = vertragAktiv();
    const fest = `${TAG}T09:00:00.000Z`;
    const k1 = kuend([], fest, v);
    expect(k1.ok).toBe(true);
    v = ruecknahmeAmTag(v, TAG);
    const k2 = kuend(k1.kette, fest, v);
    expect(k2.ok).toBe(true);
    expect(kuend(k2.kette, fest, v)).toMatchObject({ ok: false, code: "SCHON_GEKUENDIGT" });
    expect(VA.kettePruefen(k2.kette)).toBe(true);
  });

  it("Alt-Einträge ohne nachRuecknahmeNr behalten exakten SHA-256-Hash und Datums-Fallback", () => {
    const altBasis = {
      nr: 1,
      art: "kuendigung",
      am: "2026-12-10T09:00:00.000Z",
      person: "l1",
      fassung: null,
      dokumente: [],
      wirksamZum: "2026-12-31",
      vertretung: true,
      vorher: NULL_HASH,
    };
    const altKette = [{ ...altBasis, hash: hashAlt(altBasis) }];
    expect(VA.kettePruefen(altKette)).toBe(true);

    // Rücknahme am Vortag: Kündigung bleibt wirksam
    let vVorher = vertragAktiv("w29-r", "m1", "2026-12-09");
    vVorher = ruecknahmeAmTag(vVorher, "2026-12-09");
    expect(kuend(altKette, "2026-12-10T11:00:00.000Z", vVorher, "2026-12-10"))
      .toMatchObject({ ok: false, code: "SCHON_GEKUENDIGT" });

    // Rücknahme am selben Tag (reines YYYY-MM-DD): Fallback lässt erneute Kündigung zu, neue trägt nachRuecknahmeNr
    let vGleich = vertragAktiv("w29-r", "m1", "2026-12-10");
    vGleich = ruecknahmeAmTag(vGleich, "2026-12-10");
    const k2 = kuend(altKette, "2026-12-10T12:00:00.000Z", vGleich, "2026-12-10");
    expect(k2.ok).toBe(true);
    expect(k2.kette[0]).toEqual(altKette[0]);
    expect(k2.kette[1].nachRuecknahmeNr).toBe(4);
    expect(VA.kettePruefen(k2.kette)).toBe(true);

    // Und eine dritte Kündigung am selben Tag wird sauber blockiert
    expect(kuend(k2.kette, "2026-12-10T13:00:00.000Z", vGleich, "2026-12-10"))
      .toMatchObject({ ok: false, code: "SCHON_GEKUENDIGT" });
  });

  it("volle ISO-Zeitstempel in der Historie werden zeitstempelgenau (inkl. Zeitzone) verglichen", () => {
    const kBasis = {
      nr: 1,
      art: "kuendigung",
      am: `${TAG}T10:00:00.000Z`,
      person: "l1",
      fassung: null,
      dokumente: [],
      wirksamZum: "2026-12-31",
      vertretung: true,
      vorher: NULL_HASH,
    };
    const kette = [{ ...kBasis, hash: hashAlt(kBasis) }];
    const mitIso = (am) => ({
      status: "aktiv",
      vertragsbeginn: "2026-10-01",
      historie: [{ nr: 4, von: "gekuendigt", nach: "aktiv", am }],
    });

    // Rücknahme früher am selben Tag (auch über Zeitzone: 11:30+02:00 == 09:30Z < 10:00Z) → bleibt wirksam
    expect(kuend(kette, `${TAG}T12:00:00.000Z`, mitIso(`${TAG}T09:00:00.000Z`)))
      .toMatchObject({ ok: false, code: "SCHON_GEKUENDIGT" });
    expect(kuend(kette, `${TAG}T12:00:00.000Z`, mitIso(`${TAG}T11:30:00+02:00`)))
      .toMatchObject({ ok: false, code: "SCHON_GEKUENDIGT" });
    // Exakt gleicher Zeitpunkt bei Alt-Eintrag ohne nachRuecknahmeNr → fail-closed
    expect(kuend(kette, `${TAG}T12:00:00.000Z`, mitIso(`${TAG}T10:00:00.000Z`)))
      .toMatchObject({ ok: false, code: "SCHON_GEKUENDIGT" });
    // Rücknahme echt später am selben Tag → neue Kündigung erlaubt
    expect(kuend(kette, `${TAG}T12:00:00.000Z`, mitIso(`${TAG}T10:00:01.000Z`)).ok).toBe(true);
  });

  it("Hashkette erkennt Manipulation, Entfernen und Hinzufügen von nachRuecknahmeNr", () => {
    let v = vertragAktiv();
    v = ruecknahmeAmTag(v, TAG);
    const k1 = kuend([], `${TAG}T10:00:00.000Z`, v);
    expect(k1.ok).toBe(true);
    expect(VA.kettePruefen(k1.kette)).toBe(true);

    const geaendert = structuredClone(k1.kette);
    geaendert[0].nachRuecknahmeNr = 0;
    expect(VA.kettePruefen(geaendert)).toBe(false);

    const entfernt = structuredClone(k1.kette);
    delete entfernt[0].nachRuecknahmeNr;
    expect(VA.kettePruefen(entfernt)).toBe(false);

    const nullWert = structuredClone(k1.kette);
    nullWert[0].nachRuecknahmeNr = null;
    expect(VA.kettePruefen(nullWert)).toBe(false);

    const negativ = structuredClone(k1.kette);
    negativ[0].nachRuecknahmeNr = -1;
    expect(VA.kettePruefen(negativ)).toBe(false);

    const text = structuredClone(k1.kette);
    text[0].nachRuecknahmeNr = "4";
    expect(VA.kettePruefen(text)).toBe(false);

    // Alt-Eintrag mit nachträglich angefügter nachRuecknahmeNr wird abgewiesen
    const altBasis = {
      nr: 1, art: "kuendigung", am: `${TAG}T08:00:00.000Z`, person: "l1",
      fassung: null, dokumente: [], wirksamZum: "2026-12-31", vertretung: true, vorher: NULL_HASH,
    };
    const altGefaelscht = [{ ...altBasis, hash: hashAlt(altBasis), nachRuecknahmeNr: 0 }];
    expect(VA.kettePruefen(altGefaelscht)).toBe(false);
  });
});
