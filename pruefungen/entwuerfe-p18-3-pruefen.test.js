/* ==========================================================================
   P18-3 — VERÖFFENTLICHEN, PRÜFMODUS (WP-23 Option C, T2 Teil 1)

   docs/acc45/P18-SCHNITT.md, Paket P18-3; Vorlage 2.4 Schritte 1–3 und 2.5.
   POST /api/plan-veroeffentlichen { ym, basisVersion, entwurf } prüft und zählt nur:
   - Rechte: plan.publish UND eine Person der Sitzung, die es im Betrieb gibt (Review I-1);
     nie Demo, nie Sicherungsschlüssel, nie die Altrolle „kunde“ ohne Personenzuordnung (RB-3; ein Kundenkonto mit
     Zuordnung handelt über wirksameRolle als Leitung — das ist kein Umweg).
   - Basisversion und Entwurf-Hash (409 veroeffentlichung-geaendert / entwurf-geaendert, S4);
     der gespeicherte Entwurf-Hash muss zu den gespeicherten Zellen passen (entwurf-unstimmig).
   - Nur Monate mit einem Tag nach heute, nicht abgeschlossen.
   - Antwort nur Zahlen (Änderungen, Betroffene, Konflikte nach 2.5); Spur ohne Person und Tag.
   - bestaetigt: true schreibt seit P18-4 (pruefungen/entwuerfe-p18-4-schreiben.test.js); die reine Prüfung schreibt nie.
   Dunkel: Mit ENTWURFSMODELL_AN = false gibt es die Route nicht (dieselbe Antwort wie ein
   unbekannter Pfad); die Aktion antwortet entwurfsmodell-aus, ohne zu lesen.
   Alles synthetisch.
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { entwurfZellenHash, aufgeloesterMonat, planInhaltHash } from "../server/lib/entwurfsmodell.mjs";
import { veroeffentlichungPruefen, veroeffentlichenAktion, VEROEFFENTLICHEN_STATUS } from "../server/lib/plan-veroeffentlichen.mjs";

const WURZEL = path.resolve(import.meta.dirname, "..");
const WIRT = "127.0.0.1:3000";
const R = "p18-3-raum";
const YM = "2099-05";
const HEUTE = "2099-05-10";
let wurzel, laden, daten, sitzungAnlegen, B;

const person = (id, rolle = "mitarbeiter") => ({ id, vorname: `V${id}`, nachname: `N${id}`, rolle, bereich: "e1",
  eintritt: "2020-01-01", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] });
const zelle = (wert, basis, extra = {}) => ({ wert, basis, herkunft: "mensch", am: "2099-05-01T08:00:00Z", von: "p1", ...extra });
const VERSION_HASH = `sha256:${"c".repeat(64)}`;   // wird in betrieb() durch den echten Inhalt ersetzt
/* Folge F F S frei ab 2099-05-01 (12. frei, 13. F). Entwurf: a1 am 12. S (war frei), b1 am 13. frei (war F), a1 am 05. (vergangen) S. */
function betrieb({ zellen, extra = {}, einstellungen } = {}) {
  const m = { id: "m1", name: "Haus", einheiten: [{ id: "e1", name: "WB" }],
    dienstarten: [{ id: "F", name: "Früh", start: "06:00", ende: "14:00" }, { id: "S", name: "Spät", start: "14:00", ende: "22:00" }],
    zyklus: { tage: ["F", "F", "S", "-"] }, anker: "2099-05-01",
    personen: [person("a1"), person("b1"), person("p1", "planer"), person("l1", "leitung")],
    abweichungen: {}, abwesenheiten: [], erfassung: {}, einstempeln: {}, anfragen: [], aenderungen: [], nachrichten: [],
    einstellungen: einstellungen || { entwurfsmodell: { aktiv: true, am: "2099-04-01T08:00:00Z", von: "l1" } },
    veroeffentlichung: { [YM]: { version: 3, inhalt: VERSION_HASH, am: "2099-05-01T08:00:00Z", von: "p1", rolle: "planer", art: "veroeffentlichung",
      verlauf: [{ version: 3, art: "veroeffentlichung", am: "2099-05-01T08:00:00Z", von: "p1", inhalt: VERSION_HASH, geaendert: 0 }] } },
    entwurfAbweichungen: zellen || { "a1|2099-05-12": zelle("S", "-"), "b1|2099-05-13": zelle("-", "F"), "a1|2099-05-05": zelle("S", "F") },
    ...extra };
  /* Inhalt der Version = heutiger aufgelöster Stand ohne Überlagerung (keine Stammdatenänderung seit der Basis). */
  const inhalt = planInhaltHash(aufgeloesterMonat(m, YM));
  m.veroeffentlichung[YM].inhalt = inhalt; m.veroeffentlichung[YM].verlauf[0].inhalt = inhalt;
  m.entwuerfe = { [YM]: { status: "offen", basisVersion: 3, entwurf: entwurfZellenHash(m, YM), geaendertAm: "2099-05-01T09:00:00Z", zurPruefung: null } };
  return m;
}
const PL = { rolle: "planer", person: "p1", bestand: R, betrieb: 0, mandantId: "m1" };
const rumpf = (m, extra = {}) => ({ ym: YM, basisVersion: 3, entwurf: m.entwuerfe[YM].entwurf, ...extra });
const pruefen = (m, r, sitzung = PL, heute = HEUTE) => veroeffentlichungPruefen(m, r, { sitzung, heute }, true);

describe("P18-3 Entwurf-Hash", () => {
  it("über die Zellen des Monats: Reihenfolge egal, jede Änderung zählt, andere Monate nicht", () => {
    const m = betrieb();
    const h = entwurfZellenHash(m, YM);
    expect(h).toMatch(/^sha256:[0-9a-f]{64}$/);
    expect(entwurfZellenHash({ entwurfAbweichungen: Object.fromEntries(Object.entries(m.entwurfAbweichungen).reverse()) }, YM)).toBe(h);
    expect(entwurfZellenHash({ entwurfAbweichungen: { ...m.entwurfAbweichungen, "a1|2099-05-12": zelle("-", "F") } }, YM)).not.toBe(h);
    expect(entwurfZellenHash({ entwurfAbweichungen: { ...m.entwurfAbweichungen, "a1|2099-06-12": zelle("S", "F") } }, YM)).toBe(h);
    expect(entwurfZellenHash({ entwurfAbweichungen: { ...m.entwurfAbweichungen, "a1|2099-05-12": zelle("S", "-", { am: "2099-05-02T08:00:00Z", herkunft: "centric-vorschlag" }) } }, YM)).toBe(h);
  });
});

describe("P18-3 Prüfung: Zahlen", () => {
  it("zählt nur Tage nach heute: 2 Änderungen, 2 Betroffene, keine Konflikte", () => {
    expect(pruefen(betrieb(), rumpf(betrieb()))).toEqual({ status: 200, daten: { ok: true, ym: YM, version: 3,
      aenderungen: 2, betroffene: 2, konflikte: 0, stammdatenGeaendert: false } });
  });

  it("Stammdaten seit der Basis geändert (Inhalt der Version ≠ heutiger Stand ohne Überlagerung): nur ein Hinweis (2.5)", () => {
    const m = betrieb();
    m.veroeffentlichung[YM].inhalt = `sha256:${"c".repeat(64)}`;
    expect(pruefen(m, rumpf(m)).daten).toMatchObject({ ok: true, aenderungen: 2, stammdatenGeaendert: true });
  });

  it("Konfliktmodell 2.5: veröffentlichter Wert ≠ Basis und ≠ Entwurfswert → Konflikt; = Entwurfswert → kein Streit", () => {
    /* a1 am 12.: veröffentlicht inzwischen F (Sofortänderung), Entwurf S, Basis frei → Konflikt.
       b1 am 13.: veröffentlicht inzwischen „-“, Entwurf „-“ → kein Streit, keine Änderung. */
    const m = betrieb({ extra: { abweichungen: { "a1|2099-05-12": "F", "b1|2099-05-13": "-" } } });
    const r = pruefen(m, rumpf(m));
    expect(r.daten).toMatchObject({ aenderungen: 1, betroffene: 1, konflikte: 1 });
  });

  it("die Antwort trägt nur Zahlen — keine Person, kein Tag, kein Dienst", () => {
    const s = JSON.stringify(pruefen(betrieb(), rumpf(betrieb())));
    expect(s).not.toMatch(/a1|b1|2099-05-1|"S"|"F"/);
  });

  it("verändert den Betrieb nicht", () => {
    const m = betrieb(); const vorher = JSON.stringify(m);
    pruefen(m, rumpf(m));
    expect(JSON.stringify(m)).toBe(vorher);
  });

  it("erste Version (Monat ohne Version, Basis 0, kein Entwurf): alle Tage nach heute zählen", () => {
    const m = betrieb({ zellen: {} });
    delete m.veroeffentlichung; delete m.entwuerfe;
    const r = pruefen(m, { ym: YM, basisVersion: 0, entwurf: null });
    const nachHeute = Object.keys(aufgeloesterMonat(m, YM)).filter((k) => k.split("|")[1] > HEUTE);
    expect(r).toEqual({ status: 200, daten: { ok: true, ym: YM, version: 0, aenderungen: nachHeute.length, betroffene: 4, konflikte: 0,
      stammdatenGeaendert: false } });
  });
});

describe("P18-3 Prüfung: Absagen", () => {
  const fall = (name, code, status, m, r, sitzung = PL, heute = HEUTE) => it(`${name} → ${status} ${code}`, () => {
    expect(pruefen(m, r, sitzung, heute)).toEqual({ status, daten: { ok: false, code } });
    expect(VEROEFFENTLICHEN_STATUS[code]).toBe(status);
  });
  const m = betrieb();
  fall("Beschäftigte", "keine-berechtigung", 403, m, rumpf(m), { ...PL, rolle: "mitarbeiter", person: "a1" });
  fall("Schichtverantwortung", "keine-berechtigung", 403, m, rumpf(m), { ...PL, rolle: "subplaner", person: "a1" });
  fall("Betriebsrat", "keine-berechtigung", 403, m, rumpf(m), { ...PL, rolle: "betriebsrat", person: "a1" });
  fall("Altrolle kunde ohne Personenzuordnung, kein plan.publish (RB-3)", "keine-berechtigung", 403, m, rumpf(m), { ...PL, rolle: "kunde", person: "l1" });
  fall("Demo-Sitzung", "keine-berechtigung", 403, m, rumpf(m), { ...PL, demo: true });
  fall("Sicherungsschlüssel", "keine-berechtigung", 403, m, rumpf(m), { ...PL, nurSicherung: true });
  fall("Planungscode ohne Person", "benutzerkennung-fehlt", 409, m, rumpf(m), { ...PL, person: null });
  fall("Person gibt es im Betrieb nicht (I-1)", "benutzerkennung-fehlt", 409, m, rumpf(m), { ...PL, person: "zz9" });
  fall("unbekanntes Feld im Rumpf", "anfrage-ungueltig", 400, m, rumpf(m, { von: "p1" }));
  fall("Monat ungültig", "anfrage-ungueltig", 400, m, rumpf(m, { ym: "2099-13" }));
  fall("Basisversion keine Zahl", "anfrage-ungueltig", 400, m, rumpf(m, { basisVersion: "3" }));
  fall("Entwurf kein Hash", "anfrage-ungueltig", 400, m, rumpf(m, { entwurf: "abc" }));
  fall("bestätigt kein Wahrheitswert", "anfrage-ungueltig", 400, m, rumpf(m, { bestaetigt: "ja" }));
  fall("Betrieb nicht aktiviert", "entwurfsmodell-aus", 409, betrieb({ einstellungen: {} }), rumpf(m));
  fall("Monat abgeschlossen", "monat-abgeschlossen", 409, betrieb({ extra: { monatsabschluss: { [YM]: { abgeschlossen: true } } } }), rumpf(m));
  fall("kein Tag nach heute", "vergangen", 409, m, rumpf(m), PL, "2099-05-31");
  fall("Pflicht-Mutation: Basisversion veraltet (S4)", "veroeffentlichung-geaendert", 409, m, rumpf(m, { basisVersion: 2 }));
  fall("Pflicht-Mutation: Entwurf-Hash veraltet", "entwurf-geaendert", 409, m, rumpf(m, { entwurf: `sha256:${"d".repeat(64)}` }));
  fall("kein Entwurf zum Monat mit Version", "entwurf-geaendert", 409, (() => { const x = betrieb(); delete x.entwuerfe; return x; })(), rumpf(m));
  fall("gespeicherter Hash passt nicht zu den Zellen", "entwurf-unstimmig", 409,
    (() => { const x = betrieb(); x.entwurfAbweichungen["a1|2099-05-20"] = zelle("S", "F"); return x; })(), rumpf(m));
  fall("Strukturen unlesbar (Formprüfung)", "entwurf-unstimmig", 409,
    (() => { const x = betrieb(); x.entwurfAbweichungen["a1|2099-05-21"] = zelle("krank", "F"); x.entwuerfe[YM].entwurf = entwurfZellenHash(x, YM); return x; })(),
    (() => { const x = betrieb(); x.entwurfAbweichungen["a1|2099-05-21"] = zelle("krank", "F"); return rumpf(m, { entwurf: entwurfZellenHash(x, YM) }); })());

  it("Schalter aus (Parameter false; die Vorgabe ist die Konstante, seit 17.12.2026 true): entwurfsmodell-aus, auch für berechtigte Sitzungen und aktivierte Betriebe", () => {
    expect(veroeffentlichungPruefen(m, rumpf(m), { sitzung: PL, heute: HEUTE }, false)).toEqual({ status: 409, daten: { ok: false, code: "entwurfsmodell-aus" } });
  });
});

describe("P18-3 Aktion mit Ablage", () => {
  beforeAll(async () => {
    wurzel = await mkdtemp(path.join(tmpdir(), "centric-p18-3-"));
    process.env.CENTRIC_DATEN = wurzel;
    process.env.CENTRIC_ABLAGE = "dateien";
    process.env.CENTRIC_PFEFFER = "pfeffer-nur-zum-pruefen-0123456789";
    const { getStore } = await import("../server/lib/ablage.mjs");
    laden = () => getStore({ name: "centric", consistency: "strong" });
    daten = (await import("../server/funktionen/daten.mjs")).default;
    ({ sitzungAnlegen } = await import("../server/lib/sitzungen.mjs"));
    B = await import("../server/lib/bestand.mjs");
    await B.bestandSchreiben(laden(), R, { version: 9, mandanten: [betrieb()] }, { durch: "Pruefung" });
  }, 60000);
  afterAll(async () => { await rm(wurzel, { recursive: true, force: true }); });

  it("liest frisch, schreibt nichts, Spur nur mit Monat, Rolle und Ausgang", async () => {
    const vorher = await B.bestandLesen(laden(), R);
    const m = vorher.bestand.mandanten[0];
    const e = await veroeffentlichenAktion({ store: laden(), sitzung: PL, rumpf: rumpf(m), jetzt: new Date("2099-05-10T10:00:00Z") }, true);
    expect(e.status).toBe(200);
    expect(e.daten).toMatchObject({ ok: true, aenderungen: 2, konflikte: 0 });
    expect(e.ausgang).toBe("erfolg");
    expect(e.spur).toBe(`Plan veröffentlichen geprüft · Monat ${YM} · Rolle planer · Änderungen 2 · Konflikte 0 · Befunde sperrend 1 warnend 0`);   // Spät 14–22 vor Früh: Ruhezeit (Review H-1)
    expect(e.spur).not.toMatch(/a1|b1|p1|2099-05-1/);
    const nachher = await B.bestandLesen(laden(), R);
    expect(nachher.stand).toBe(vorher.stand);
    expect(JSON.stringify(nachher.bestand)).toBe(JSON.stringify(vorher.bestand));
  });

  it("Schalter aus (Parameter false): entwurfsmodell-aus, ohne die Ablage zu lesen", async () => {
    const store = { get: () => { throw new Error("gelesen"); }, getWithMetadata: () => { throw new Error("gelesen"); } };
    const e = await veroeffentlichenAktion({ store, sitzung: PL, rumpf: {}, jetzt: new Date("2099-05-10T10:00:00Z") }, false);
    expect(e).toMatchObject({ status: 409, daten: { ok: false, code: "entwurfsmodell-aus" }, ausgang: "abgewiesen" });
  });

  it("Route eingehängt (Konstante an seit 17.12.2026): der Pfad antwortet nicht wie ein unbekannter Pfad; der Auslieferungsstand der Route steht im Quelltext-Test unten", async () => {
    const t = (await sitzungAnlegen({ bestand: R, name: "p1", rolle: "planer", person: "p1", betrieb: 0, mandantId: "m1", einheit: null }, 3600000)).token;
    const frage = async (pfad) => {
      const a = await daten(new Request(`http://${WIRT}/api/${pfad}`, { method: "POST",
        headers: { host: WIRT, origin: `http://${WIRT}`, "content-type": "application/json", authorization: `Bearer ${t}`, "x-forwarded-for": "10.183.0.1" },
        body: JSON.stringify(rumpf(betrieb())) }), {});
      return { status: a.status, text: await a.text() };
    };
    const echt = await frage("plan-veroeffentlichen");
    const unbekannt = await frage("gibt-es-nicht-p18");
    expect(unbekannt.status).toBe(404);
    expect(echt).not.toEqual(unbekannt);
    expect(echt.status).not.toBe(404);
  });

  it("Quelltext: daten.mjs schaltet die Route nur mit der Konstante frei und übergibt keinen Schalterwert", () => {
    const d = readFileSync(path.join(WURZEL, "server/funktionen/daten.mjs"), "utf8");
    expect(d).toMatch(/if \(ENTWURFSMODELL_AN === true && pfad === "plan-veroeffentlichen" && req\.method === "POST"\)/);
    expect(d).toMatch(/veroeffentlichenAktion\(\{ store, sitzung: s, rumpf, jetzt: new Date\(\) \}\)/);
    expect(d).not.toMatch(/veroeffentlichenAktion\([^)]*\}\s*,/);
  });

  it("W44: aktivePerson über personengueltig.mjs — inaktiv, ruhender Zugang, doppelte ID und Nicht-String-ID werden abgewiesen", () => {
    const mInaktiv = betrieb({ extra: { personen: [person("a1"), person("b1"), { ...person("p1", "planer"), status: "inaktiv" }, person("l1", "leitung")] } });
    expect(pruefen(mInaktiv, rumpf(mInaktiv))).toMatchObject({ status: 409, daten: { ok: false, code: "benutzerkennung-fehlt" } });
    const mRuht = betrieb({ extra: { personen: [person("a1"), person("b1"), { ...person("p1", "planer"), zugangRuht: true }, person("l1", "leitung")] } });
    expect(pruefen(mRuht, rumpf(mRuht))).toMatchObject({ status: 409, daten: { ok: false, code: "benutzerkennung-fehlt" } });
    const mDoppelt = betrieb({ extra: { personen: [person("a1"), person("p1", "planer"), person("p1", "planer"), person("l1", "leitung")] } });
    expect(pruefen(mDoppelt, rumpf(mDoppelt))).toMatchObject({ status: 409, daten: { ok: false, code: "benutzerkennung-fehlt" } });
    const mNullId = betrieb({ extra: { personen: [person("a1"), person("null", "planer"), person("l1", "leitung")] } });
    expect(pruefen(mNullId, rumpf(mNullId), { ...PL, person: null })).toMatchObject({ status: 409, daten: { ok: false, code: "benutzerkennung-fehlt" } });
  });
});
