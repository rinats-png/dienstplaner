/* ==========================================================================
   S-4 (Betreiberentscheidung 2026-12-03): Löschbuch unter CENTRIC_ZUSTAND — HMAC-Kennungen mit Epoche, je Raum und
   Betrieb gebunden, nur anhängen (Kette + MAC + Siegel), eigene Sicherung. Hier die Bausteine:
     Kette und Siegel (Manipulation erkannt), keine Klartext-Kennungen, Erkennen der Löschungen beim Schreiben,
     Anwenden auf einen Bestand (kein mandanten- oder raumübergreifender Effekt, idempotent), Vereinigen nur als
     Fortsetzung, Fehlen erkannt, Schalter (Vorgabe aus), Freigabe eines Raums (gekürzt, fremd), Ausnahmeweg.
   Das Zusammenspiel mit Wiederherstellungen prüft pruefungen/s5-loeschungen-nach-restore.test.js.
   Synthetische Daten, Temp-Verzeichnisse.
   ========================================================================== */
// zeit-ok: Tage werden fest übergeben; die Uhr bestimmt nur Zeitstempel als Datenwert.

import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { mkdtemp, rm, readFile, readdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

const P = "pfeffer-s4-loeschbuch-0123456789abcdef";
let L, verz, wurzel, zustand, laden;

beforeAll(async () => {
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-s4-"));
  zustand = `${wurzel}-zustand`;
  verz = `${wurzel}-buch`;
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ZUSTAND = zustand;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = P;
  L = await import("../server/lib/loeschbuch.mjs");
  const { getStore } = await import("../server/lib/ablage.mjs");
  laden = () => getStore({ name: "centric", consistency: "strong" });
});
afterAll(async () => {
  delete process.env.CENTRIC_LOESCHBUCH;
  L.loeschbuchVergessen();
  for (const d of [wurzel, zustand, verz]) await rm(d, { recursive: true, force: true });
});

const raeumen = (m, tag) => ({ mandant: { ...m, aufbewahrung: { ...(m.aufbewahrung || {}), zuletztGeraeumt: tag },
  geraeumt: (m.geraeumt || 0) + 1 } });
const anonymisiere = (p) => ({ ...p, vorname: "", nachname: "Ehemalig", email: null, anonym: true });
const person = (id, vorname) => ({ id, vorname, nachname: `Probe-${id}` });
const bestand = () => ({ version: 9, mandanten: [
  { id: "haus-eins", personen: [person("pers-1", "Annegret"), person("pers-2", "Bertram")] },
  { id: "haus-zwei", personen: [person("pers-1", "Annegret")] } ] });

function buchMit(...eintraege) {
  const b = L.loeschbuchNeu();
  for (const e of eintraege) L.eintragAnhaengen(b, e, "2026-12-03", P);
  return b;
}

describe("S-4 Kette und Siegel", () => {
  it("geschrieben und gelesen: gültig; jede Änderung, Lücke, fremder Pfeffer oder falsches Siegel wirft", async () => {
    const b = buchMit({ art: "person", raum: "raum-a", mandantId: "haus-eins", personId: "pers-1" },
      { art: "loeschlauf", raum: "raum-a", mandantId: "haus-eins", tag: "2026-12-03" },
      { art: "konto", accountId: "konto-xyz-1" });
    await L.loeschbuchSchreiben(verz, b, { pfeffer: P });
    const gelesen = await L.loeschbuchLesen(verz, { pfeffer: P });
    expect(gelesen.eintraege).toHaveLength(3);
    const roh = JSON.parse(await readFile(path.join(verz, L.LOESCHBUCH_DATEI), "utf8"));

    const geaendert = structuredClone(roh); geaendert.eintraege[1].am = "2026-01-01";
    expect(() => L.loeschbuchPruefen(geaendert, P)).toThrow(/falschen Eintrag/);
    const luecke = structuredClone(roh); luecke.eintraege.splice(1, 1);
    expect(() => L.loeschbuchPruefen(luecke, P)).toThrow(/Kette/);
    const gekuerzt = structuredClone(roh); gekuerzt.eintraege.pop();
    expect(() => L.loeschbuchPruefen(gekuerzt, P)).toThrow(/Siegel/);
    expect(() => L.loeschbuchPruefen(roh, "anderer-pfeffer-0123456789")).toThrow();
    const siegel = structuredClone(roh); siegel.siegel = "0".repeat(64);
    expect(() => L.loeschbuchPruefen(siegel, P)).toThrow(/Siegel/);
    expect(() => L.loeschbuchPruefen({ fassung: 1 }, P)).toThrow(/beschädigt/);
  });

  it("nur HMAC-Kennungen, an Raum und Betrieb gebunden, Epoche je Buch; derselbe Eintrag zweimal: einmal", () => {
    const e = { art: "person", raum: "raum-a", mandantId: "haus-eins", personId: "pers-1" };
    const b = buchMit(e);
    expect(L.eintragAnhaengen(b, e, "2026-12-04", P)).toBe(false);
    expect(b.eintraege).toHaveLength(1);
    const text = JSON.stringify(b);
    for (const klar of ["raum-a", "haus-eins", "pers-1", "Annegret"]) expect(text).not.toContain(klar);
    for (const f of ["raum", "mandant", "ziel", "vor", "mac"]) expect(b.eintraege[0][f]).toMatch(/^[0-9a-f]{64}$/);
    const andererBetrieb = L.kennungen(b, { ...e, mandantId: "haus-zwei" }, P);
    const andererRaum = L.kennungen(b, { ...e, raum: "raum-b" }, P);
    expect(andererBetrieb.ziel).not.toBe(b.eintraege[0].ziel);
    expect(andererRaum.ziel).not.toBe(b.eintraege[0].ziel);
    expect(L.kennungen(L.loeschbuchNeu(), e, P).ziel).not.toBe(b.eintraege[0].ziel);   // andere Epoche
  });
});

describe("S-4 Erkennen und Anwenden", () => {
  it("loeschungenAusSchreiben: neu anonym und neuer Löschlauf; schon anonym, neue Betriebe: nichts", () => {
    const alt = bestand();
    const neu = structuredClone(alt);
    neu.mandanten[0].personen[0] = anonymisiere(neu.mandanten[0].personen[0]);
    neu.mandanten[1].aufbewahrung = { zuletztGeraeumt: "2026-12-03" };
    neu.mandanten.push({ id: "haus-neu", personen: [{ ...person("pers-9", "Neu"), anonym: true }] });
    expect(L.loeschungenAusSchreiben(alt, neu)).toEqual([
      { art: "person", mandantId: "haus-eins", personId: "pers-1" },
      { art: "loeschlauf", mandantId: "haus-zwei", tag: "2026-12-03" }]);
    expect(L.loeschungenAusSchreiben(neu, neu)).toEqual([]);
  });

  it("bestandBereinigen: nur Raum + Betrieb + Person des Eintrags; Löschlauf nur, wenn der Stand dahinter liegt; idempotent", () => {
    const b = buchMit({ art: "person", raum: "raum-a", mandantId: "haus-eins", personId: "pers-1" },
      { art: "loeschlauf", raum: "raum-a", mandantId: "haus-eins", tag: "2026-12-03" });
    const w = { raeumen, anonymisiere, pfeffer: P };
    const r = L.bestandBereinigen(b, bestand(), "raum-a", w);
    expect(r.geaendert).toBe(2);
    const [m1, m2] = r.bestand.mandanten;
    expect(m1.personen[0]).toMatchObject({ anonym: true, vorname: "", anonymSeit: "2026-12-03" });
    expect(m1.personen[1].vorname).toBe("Bertram");
    expect(m1.geraeumt).toBe(1);
    expect(m2.personen[0].vorname).toBe("Annegret");                    // gleiche Kennung, anderer Betrieb
    expect(m2.geraeumt).toBeUndefined();
    expect(L.bestandBereinigen(b, bestand(), "raum-b", w).geaendert).toBe(0);   // anderer Raum
    expect(L.bestandBereinigen(b, r.bestand, "raum-a", w).geaendert).toBe(0);   // idempotent
    const voraus = bestand(); voraus.mandanten[0].aufbewahrung = { zuletztGeraeumt: "2026-12-05" };
    expect(L.bestandBereinigen(b, voraus, "raum-a", w).bestand.mandanten[0].geraeumt).toBeUndefined();
  });
});

describe("S-4 Vereinen und Fehlen", () => {
  it("Fortsetzung wird vereinigt; verschiedene Ketten oder Epochen: nichts; fehlende Einträge gezählt", () => {
    const kurz = buchMit({ art: "konto", accountId: "konto-1" });
    const lang = structuredClone(kurz);
    L.eintragAnhaengen(lang, { art: "konto", accountId: "konto-2" }, "2026-12-03", P);
    expect(L.loeschbuchFehlend(kurz, lang)).toBe(1);
    expect(L.loeschbuchFehlend(null, lang)).toBe(2);
    expect(L.loeschbuchFehlend(lang, kurz)).toBe(0);
    const ziel = structuredClone(kurz);
    expect(L.loeschbuchVereinen(ziel, lang)).toBe(1);
    expect(L.loeschbuchFehlend(ziel, lang)).toBe(0);
    const anders = structuredClone(kurz);
    L.eintragAnhaengen(anders, { art: "konto", accountId: "konto-3" }, "2026-12-03", P);
    expect(() => L.loeschbuchVereinen(structuredClone(lang), anders)).toThrow(/widersprechen/);
    expect(() => L.loeschbuchVereinen(structuredClone(lang), L.loeschbuchNeu())).toThrow(/Epoche/);
  });
});

describe("S-4 Schalter, Freigabe, Ausnahme", () => {
  it("Schalter nur bei genau `true`; aus: immer frei, nichts angewandt", async () => {
    for (const w of [undefined, "", "1", "TRUE", "ja", " true"]) expect(L.loeschbuchAn({ CENTRIC_LOESCHBUCH: w })).toBe(false);
    expect(L.loeschbuchAn({ CENTRIC_LOESCHBUCH: "true" })).toBe(true);
    delete process.env.CENTRIC_LOESCHBUCH;
    expect(await L.raumFreigabe(laden(), "raum-s4")).toEqual({ frei: true, angewandt: 0 });
  });

  it("an: Stand der Ablage zeigt mehr Einträge als das Buch → buch-kuerzer; Stand eines fremden Buchs → buch-fremd", async () => {
    process.env.CENTRIC_LOESCHBUCH = "true";
    try {
      const st = laden();
      const KB = await import("../server/lib/kontowiderrufbuch.mjs");
      const WB = await import("../server/lib/widerrufbuch.mjs");
      await KB.kontobuchGeprueft(st); await WB.buchGeprueft(st);
      expect(await L.raumFreigabe(st, "raum-s4")).toEqual({ frei: true, angewandt: 0 });
      const b = await L.loeschbuchGeprueft(st);
      await st.setJSON(L.LOESCHBUCH_STAND("raum-s4"), { id: b.id, n: 5 });
      expect(await L.raumFreigabe(st, "raum-s4")).toEqual({ frei: false, grund: "buch-kuerzer" });
      await st.setJSON(L.LOESCHBUCH_STAND("raum-s4"), { id: "f".repeat(32), n: 0 });
      expect(await L.raumFreigabe(st, "raum-s4")).toEqual({ frei: false, grund: "buch-fremd" });
      await st.setJSON(L.LOESCHBUCH_ANKER, { id: "e".repeat(32) });
      L.loeschbuchVergessen();
      expect(await L.raumFreigabe(st, "raum-s4")).toEqual({ frei: false, grund: "buch" });
      expect(L.loeschbuchLage()).toMatchObject({ stufe: "warnung" });
      await st.setJSON(L.LOESCHBUCH_ANKER, { id: b.id });
    } finally { delete process.env.CENTRIC_LOESCHBUCH; }
  });

  it("Ausnahme nur mit Betreibercode UND frischem TOTP-Code und Begründung — die Leitung allein genügt nie", async () => {
    const st = laden();
    const g = "Wiederanlauf nach Plattenschaden, Ticket 4711";
    expect(await L.ausnahmeFreigeben({ store: st, raum: "raum-s4", betreiberCode: "", zweifaktor: "123456", grund: g }))
      .toEqual({ ok: false, grund: "betreibercode" });
    expect(await L.ausnahmeFreigeben({ store: st, raum: "raum-s4", betreiberCode: "kein-code", zweifaktor: "12345", grund: g }))
      .toEqual({ ok: false, grund: "zweifaktor" });
    expect(await L.ausnahmeFreigeben({ store: st, raum: "raum-s4", betreiberCode: "kein-code", zweifaktor: "123456", grund: "kurz" }))
      .toEqual({ ok: false, grund: "begruendung" });
  });
});

describe("S-4 Ausnahmeweg mit gültigem Betreibercode und TOTP (Fixture wie betreiber-zweifaktor.test.js)", () => {
  const CODE = "BTR4-LOES-CH01";
  async function alleDateien(dir) {
    const aus = [];
    for (const e of await readdir(dir, { withFileTypes: true }).catch(() => [])) {
      const q = path.join(dir, e.name);
      if (e.isDirectory()) aus.push(await alleDateien(q)); else aus.push(await readFile(q, "utf8"));
    }
    return aus.join("\n");
  }

  it("wirkt genau für diesen Raum, wird protokolliert; derselbe Code kein zweites Mal; ein fremder Raum bleibt gesperrt", async () => {
    process.env.CENTRIC_LOESCHBUCH = "true";
    const st = laden();
    const { kontoSchreiben } = await import("../server/lib/konten.mjs");
    const { ablageSchluessel } = await import("../server/lib/codes.mjs");
    const Z = await import("../server/lib/zweifaktor.mjs");
    const { betreiberZweifaktorId } = await import("../server/lib/betreiber-zweifaktor.mjs");
    const b = await L.loeschbuchGeprueft(st);
    try {
      await kontoSchreiben(st, ablageSchluessel(CODE), { name: "Betreiber Probe", bestand: "betreiber-probe",
        rolle: "betreiber", person: null, betrieb: 0, mandantId: null, angelegt: "2026-01-01T00:00:00.000Z" });
      const id = betreiberZweifaktorId(ablageSchluessel(CODE));
      const t0 = Date.now();
      const ein = await Z.zweifaktorBeginnen(st, id, { name: "Betreiber Probe" });
      const code = (ms) => Z.hotp(Z.base32Dekodieren(ein.geheimnis), Z.schrittZu(ms));
      expect((await Z.zweifaktorBestaetigen(st, id, code(t0), t0)).ok ?? true).toBeTruthy();

      /* Buch gehört nicht zu dieser Ablage → beide Räume gesperrt. */
      await st.setJSON(L.LOESCHBUCH_ANKER, { id: "e".repeat(32) });
      L.loeschbuchVergessen();
      const ms = t0 + 60_000;
      expect(await L.raumFreigabe(st, "raum-ausnahme", { ms })).toEqual({ frei: false, grund: "buch" });
      expect(await L.raumFreigabe(st, "raum-fremd", { ms })).toEqual({ frei: false, grund: "buch" });

      const c = code(ms);
      const g = "Wiederanlauf nach Plattenschaden, Vorgang S4-Probe";
      const a = await L.ausnahmeFreigeben({ store: st, raum: "raum-ausnahme", betreiberCode: CODE, zweifaktor: c, grund: g, stunden: 2, ms });
      expect(a).toEqual({ ok: true, bisMs: ms + 2 * 3600_000 });
      expect(await L.raumFreigabe(st, "raum-ausnahme", { ms: ms + 1000 })).toEqual({ frei: true, angewandt: 0, ausnahme: true });
      expect(await L.raumFreigabe(st, "raum-fremd", { ms: ms + 1000 })).toEqual({ frei: false, grund: "buch" });
      expect(await L.raumFreigabe(st, "raum-ausnahme", { ms: ms + 2 * 3600_000 + 1 })).toEqual({ frei: false, grund: "buch" });
      /* derselbe Code noch einmal (auch für einen anderen Raum): abgelehnt */
      expect(await L.ausnahmeFreigeben({ store: st, raum: "raum-fremd", betreiberCode: CODE, zweifaktor: c, grund: g, ms: ms + 2000 }))
        .toEqual({ ok: false, grund: "zweifaktor" });
      expect(await L.raumFreigabe(st, "raum-fremd", { ms: ms + 3000 })).toEqual({ frei: false, grund: "buch" });
      /* protokolliert, ohne Raumnamen */
      const spur = await alleDateien(wurzel);
      expect(spur).toContain("Ausnahme: Raum ohne prüfbares Löschbuch freigegeben");
      const datei = await readFile(path.join(zustand, L.AUSNAHME_DATEI), "utf8");
      expect(datei).not.toContain("raum-ausnahme");
    } finally {
      await st.setJSON(L.LOESCHBUCH_ANKER, { id: b.id });
      L.loeschbuchVergessen();
      delete process.env.CENTRIC_LOESCHBUCH;
    }
  });
});

