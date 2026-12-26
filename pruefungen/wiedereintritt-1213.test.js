/* ==========================================================================
   Wiedereintritt (Betreiberentscheidung 13.12. Nr. 7B): dieselbe Personenkennung, zusätzlicher Beschäftigungszeitraum.
   Regeln, Konto- und Urlaubsrechnung mit Lücke, Weg POST /api/wiedereintritt (Rechte, alte Zugänge, Protokoll) und der
   Schutz des Serverfelds beim Speichern. Synthetische Daten, feste Daten in der Vergangenheit.
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { aufbauen } from "./hilfen/szenario.mjs";
import { beschaeftigungAusGespeichert, beschaeftigungBeiWiederherstellung, wiedereintrittFehler, wiedereintrittPerson, zeitraumImJahr, zeitraeume, neustartIm } from "../server/lib/beschaeftigung.mjs";
import { imDienst, imDienstZeitraum } from "../server/lib/fachpruefung.mjs";
import { sollZeitraum } from "../server/lib/isteinfrieren.mjs";
import { anspruchImJahr } from "../server/lib/urlaubsanspruch.mjs";
import { urlaubskonto } from "../src/lib/fachlogik.js";
import { zugaengeDerPersonZurueckziehen } from "../server/lib/wiedereintritt-zugaenge.mjs";
import { pushSchluessel } from "../server/lib/versand.mjs";
import { urlaubsfristenRechnen } from "../server/lib/urlaubsfristen.mjs";
import { kontoZeitraum, stundenkonto } from "../server/lib/engine/plan.mjs";

const LIMIT = 180000;
const kopie = (x) => JSON.parse(JSON.stringify(x));
const M = { einheiten: [{ id: "e1" }, { id: "e2" }] };
const P = (x = {}) => ({ id: "p1", eintritt: "2023-01-01", austritt: "2024-03-31", rolle: "planer", status: "aktiv",
  zugehoerigkeit: [{ ab: "2023-01-01", einheitId: "e1" }], wochenstunden: 40, ...x });
const NEU = wiedereintrittPerson(P(), { ab: "2025-07-01", einheitId: "e2" });

describe("Wiedereintritt: Regeln und Rechnung", () => {
  it("hält beide Zeiträume, ohne die Lücke als Beschäftigung zu zählen und ohne die alte Rolle", () => {
    expect(NEU).toMatchObject({ id: "p1", eintritt: "2023-01-01", austritt: null, rolle: "mitarbeiter", unterbrechungen: [{ von: "2024-04-01", ab: "2025-07-01" }] });
    expect(zeitraeume(NEU)).toEqual([{ von: "2023-01-01", bis: "2024-03-31" }, { von: "2025-07-01", bis: null }]);
    expect([imDienst(NEU, "2024-03-31"), imDienst(NEU, "2024-04-01"), imDienst(NEU, "2025-06-30"), imDienst(NEU, "2025-07-01")]).toEqual([true, false, false, true]);
    expect(imDienstZeitraum(NEU, "2024-05-01", "2025-05-31")).toBe(false);
    expect(sollZeitraum({ standorte: [], einstellungen: {} }, NEU, "2024-06-01", "2024-06-30")).toBe(0);
    expect(zeitraumImJahr(NEU, 2025)).toEqual({ eintritt: "2025-07-01", austritt: null, weitere: false });
    expect(zeitraumImJahr(NEU, 2024)).toEqual({ eintritt: "2023-01-01", austritt: "2024-03-31", weitere: false });
    expect(neustartIm(NEU, "2025-01-01", "2025-12-31")).toBe("2025-07-01");
    expect(neustartIm(NEU, "2025-01-01", "2025-06-30")).toBeNull();
    expect(neustartIm(NEU, "2026-01-01", "2026-12-31")).toBeNull();
  });

  it("weist anonymisierte, nicht ausgetretene, rückdatierte und in abgeschlossene Monate reichende Fälle ab", () => {
    const f = (p, a, zu = []) => wiedereintrittFehler(M, p, { einheitId: "e1", ...a }, "2025-08-01", zu)?.code ?? null;
    expect(f(P(), { ab: "2025-07-01" })).toBeNull();
    expect(f(P({ anonym: true }), { ab: "2025-07-01" })).toBe("ANONYM");
    expect(f(P({ austritt: null }), { ab: "2025-07-01" })).toBe("ZEITRAUM");
    expect(f(P({ austritt: "2025-12-31" }), { ab: "2026-02-01" })).toBe("NICHT_AUSGETRETEN");
    expect(f(P(), { ab: "2024-03-31" })).toBe("DATUM");
    expect(f(P(), { ab: "2025-02-30" })).toBe("DATUM");
    expect(f(P(), { ab: "2025-07-01" }, ["2025-07"])).toBe("MONAT_ABGESCHLOSSEN");
    expect(f(P(), { ab: "2025-07-01", einheitId: "x" })).toBe("EINHEIT");
  });

  it("die Zeiträume kommen beim Speichern nur aus dem gespeicherten Stand", () => {
    const alt = { personen: [NEU] };
    const geschickt = beschaeftigungAusGespeichert(alt, { personen: [{ ...NEU, eintritt: "2020-01-01", unterbrechungen: [] }] });
    expect(geschickt.personen[0]).toMatchObject({ eintritt: "2023-01-01", unterbrechungen: NEU.unterbrechungen });
    expect(beschaeftigungAusGespeichert({ personen: [P()] }, { personen: [{ ...P(), unterbrechungen: NEU.unterbrechungen }] }).personen[0])
      .not.toHaveProperty("unterbrechungen");
  });

  it("das Stundenkonto beginnt im neuen Zeitraum bei null; der frühere Stand bleibt stehen", () => {
    const betrieb = (personen) => ({ personen, einheiten: [{ id: "e1" }, { id: "e2" }], dienstarten: [], abwesenheiten: [], erfassung: {}, abweichungen: {},
      standorte: [], einstellungen: {}, zyklus: { tage: [] } });
    const alt = P({ stundenuebertrag: 12 }), neu = wiedereintrittPerson(alt, { ab: "2024-07-01", einheitId: "e1" });
    expect(stundenkonto(betrieb([neu]), neu, "2024-03")).toBe(stundenkonto(betrieb([alt]), alt, "2024-03"));
    const z = kontoZeitraum(betrieb([neu]), neu, "2024-07", "2025-08-01");
    expect(z).toMatchObject({ ab: "2024-07-01", uebertrag: 0 });
    expect(stundenkonto(betrieb([neu]), neu, "2024-07")).toBe(-184);   // nur das Soll des neuen Monats (23 Arbeitstage zu 8 h)
  });

  it("alter Jahresanspruch und Übertrag gelten im neuen Zeitraum nicht und stehen am Konto zur Prüfung", () => {
    const betrieb = (p) => ({ personen: [p], einheiten: [], dienstarten: [], abwesenheiten: [], erfassung: {}, abweichungen: {}, standorte: [], einstellungen: {}, zyklus: { tage: [] } });
    const alt = P({ urlaubsanspruch: 30, urlaubsuebertrag: 7, urlaubsanspruchJahr: { 2023: 25, 2025: 12 } });
    const neu = wiedereintrittPerson(alt, { ab: "2025-07-01", einheitId: "e1" });
    expect(neu).toMatchObject({ urlaubsuebertrag: 7, urlaubsanspruchJahr: { 2023: 25, 2025: 12 } });   // nichts geht verloren
    expect([anspruchImJahr(neu, 2023), anspruchImJahr(neu, 2025)]).toEqual([25, 30]);
    const k = urlaubskonto(betrieb(neu), neu, 2025);
    expect(k.anspruch).toBe(30);
    expect(k.pruefen.join(" ")).toMatch(/Übertrag 7 Tage.*Jahresanspruch 12 Tage/);
    expect(urlaubskonto(betrieb(neu), neu, 2023)).toMatchObject({ anspruch: 32 });
    expect(urlaubskonto(betrieb(neu), neu, 2023).pruefen).toBeUndefined();
    /* Danach neu erfasste Werte gelten. */
    const gepflegt = { ...neu, urlaubsuebertrag: 3, urlaubsanspruchJahr: { 2025: 15 } };
    expect(urlaubskonto(betrieb(gepflegt), gepflegt, 2025)).toMatchObject({ anspruch: 18 });
  });

  it("eine Sicherung von vor dem Wiedereintritt dreht Zeitraum und Rolle nicht zurück", () => {
    const sicherung = { personen: [P({ wochenstunden: 20 })] };
    const p = beschaeftigungBeiWiederherstellung({ personen: [NEU] }, sicherung).personen[0];
    expect(p).toMatchObject({ austritt: null, rolle: "mitarbeiter", unterbrechungen: NEU.unterbrechungen, zugehoerigkeit: NEU.zugehoerigkeit, wochenstunden: 20 });
    expect(beschaeftigungBeiWiederherstellung({ personen: [P()] }, sicherung)).toBe(sicherung);
  });

  it("alter Resturlaub geht nicht in die neue Beschäftigung, sondern steht zur Prüfung", () => {
    const r = urlaubsfristenRechnen({ einstellung: { ab: 2024, tilgung: "gesetzlich-zuerst", hinweisVorlaufTage: 60, regeln: {}, altbestandJahr: 2023 },
      stichtag: "2025-08-01", bisJahr: 2025, ansprueche: { 2024: 30, 2025: 30 }, eintritt: "2023-01-01", unterbrechungen: NEU.unterbrechungen });
    expect(r.rest).toBe(30);
    const alt = r.posten.find((p) => p.jahr === 2024);
    expect(alt).toMatchObject({ rest: 0, status: "abgeltung" });
    expect(alt.pruefen.join(" ")).toMatch(/nicht übertragen/);
    expect(r.jahre[2024].rest).toBe(30);   // das frühere Jahr bleibt, wie es war
  });
});

let Z, kontoSchreiben, ablageSchluessel;
beforeAll(async () => {
  Z = await aufbauen("wiedereintritt");
  ({ kontoSchreiben } = await import("../server/lib/konten.mjs"));
  ({ ablageSchluessel } = await import("../server/lib/codes.mjs"));
}, LIMIT);
afterAll(async () => { await Z.abbauen(); });

const senden = (token, rumpf) => Z.bearer(Z.daten, "/api/wiedereintritt", token, { methode: "POST", rumpf });
const gespeichert = async (raum) => (await Z.B.bestandLesenStreng(Z.laden(), raum)).bestand.mandanten[0];

/** Arbeitsbereich, in dem p_2 ausgetreten ist, mit Zugangscode und Konto aus der früheren Beschäftigung. */
async function lage(name, extra = {}) {
  const l = await Z.arbeitsbereich(name, { rolle: "leitung" });
  const mit = await Z.B.bestandLesenStreng(Z.laden(), l.raum);
  const b = kopie(mit.bestand);
  Object.assign(b.mandanten[0].personen[1], { rolle: "planer", eintritt: "2023-01-01", austritt: "2024-03-31", ...extra });
  expect((await Z.B.bestandSchreiben(Z.laden(), l.raum, b, { erwarteterStand: mit.stand, durch: "Pruefung" })).ok).toBe(true);
  const code = `alt-${name}-zugang-1846`;
  await kontoSchreiben(Z.laden(), ablageSchluessel(code), { name: "p_2", bestand: l.raum, rolle: "planer", person: "p_2", betrieb: 0, mandantId: "m1" });
  const k = await Z.kontoAnlegen(`alt-${name}@example.org`);
  await Z.mitgliedAnlegen(k.id, l.raum, "planer", "p_2");
  return { ...l, code, konto: k };
}

describe("POST /api/wiedereintritt", () => {
  it("nur die Leitung; alte Codes, Konten und Rechte bleiben tot; Protokoll mit Person", async () => {
    const l = await lage("weg");
    const planung = await Z.arbeitsbereich("wegplanung", { rolle: "planer" });
    expect((await senden(planung.token, { personId: "p_2", ab: "2025-07-01", einheitId: "e1" })).status).toBe(403);
    expect((await senden(null, { personId: "p_2", ab: "2025-07-01", einheitId: "e1" })).status).toBe(401);

    const a = await senden(l.token, { personId: "p_2", ab: "2025-07-01", einheitId: "e1" });
    expect(a.status, JSON.stringify(a.daten)).toBe(200);
    expect(a.daten.zurueckgezogen).toMatchObject({ codes: 1, konten: 1 });
    const p = (await gespeichert(l.raum)).personen[1];
    expect(p).toMatchObject({ id: "p_2", austritt: null, rolle: "mitarbeiter", unterbrechungen: [{ von: "2024-04-01", ab: "2025-07-01" }] });
    expect((await Z.K.kontoLesen(Z.laden(), ablageSchluessel(l.code))).gesperrt).toBeTruthy();
    expect((await Z.bearer(Z.daten, "/api/anmelden", null, { methode: "POST", rumpf: { zugangscode: l.code } })).status).not.toBe(200);
    expect((await Z.A.mitgliedschaftLesen(Z.laden(), l.konto.id, l.raum)).status).toBe("entzogen");
    const s = Z.ablageSpur();
    const zeilen = [];
    for (const b of (await s.list({})).blobs) zeilen.push(...[await s.get(b.key, { type: "json" })].flat());
    expect(zeilen.find((z) => z && z.ausgang === "wiedereintritt").zusatz).toMatch(/2024-03-31 → neu ab 2025-07-01.*Person p_2$/);
    expect((await senden(l.token, { personId: "p_2", ab: "2025-09-01", einheitId: "e1" })).status).toBe(422);

    /* Speichern der Leitung ändert die Zeiträume nicht. */
    const g = await Z.bearer(Z.daten, "/api/bestand", l.token);
    const b = kopie(g.daten.bestand);
    Object.assign(b.mandanten[0].personen[1], { unterbrechungen: [], eintritt: "2020-01-01" });
    const w = await Z.bearer(Z.daten, "/api/bestand", l.token, { methode: "PUT", rumpf: { bestand: b, etag: g.daten.etag } });
    expect(w.status, JSON.stringify(w.daten)).toBe(200);
    expect((await gespeichert(l.raum)).personen[1]).toMatchObject({ eintritt: "2023-01-01", unterbrechungen: [{ von: "2024-04-01", ab: "2025-07-01" }] });
  }, LIMIT);

  it("entfernt Push-Anmeldungen beider Schlüssel und bricht bei jedem Fehler ab", async () => {
    const l = await lage("push");
    const st = Z.laden();
    const schluessel = [pushSchluessel(l.raum, "m1", "p_2"), `push:${l.raum}:p_2`];
    for (const k of schluessel) await st.setJSON(k, [{ endpoint: "https://push.example.org/x" }]);
    const wo = { raum: l.raum, mandantId: "m1", personId: "p_2", durch: "Pruefung" };
    const kaputt = new Proxy(st, { get: (z, n) => (n === "delete" ? async (k) => { if (String(k).startsWith("mailbest")) throw new Error("Ablage"); return z.delete(k); }
      : typeof z[n] === "function" ? z[n].bind(z) : z[n]) });
    await expect(zugaengeDerPersonZurueckziehen(kaputt, wo)).rejects.toThrow("unvollständig");
    await zugaengeDerPersonZurueckziehen(st, wo);
    for (const k of schluessel) expect(await st.get(k, { type: "json" })).toBeFalsy();
  }, LIMIT);

  it("anonymisierte Personen treten nicht wieder ein; nichts wird gesperrt", async () => {
    const l = await lage("anonym", { anonym: true });
    const a = await senden(l.token, { personId: "p_2", ab: "2025-07-01", einheitId: "e1" });
    expect(a.status).toBe(422);
    expect(a.daten.code).toBe("ANONYM");
    expect((await Z.K.kontoLesen(Z.laden(), ablageSchluessel(l.code))).gesperrt).toBeFalsy();
  }, LIMIT);

  it("W45 Personalakte: Wiedereintritt prüft krankRolle(sitz) und Wiedereingliederung bewahrt von sowie 0 Wochenstunden", async () => {
    const { readFileSync } = await import("node:fs");
    const quelle = readFileSync(new URL("../src/ansichten/personalakte.jsx", import.meta.url), "utf8");
    expect(quelle).toContain('!["leitung", "kunde"].includes(krankRolle(sitz))');
    expect(quelle).toContain("von: alt.von || heute(), bis: e.target.value, maxStundenWoche: alt.maxStundenWoche ?? 20");
  });
});
