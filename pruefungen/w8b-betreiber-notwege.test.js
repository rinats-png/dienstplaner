/* ==========================================================================
   W8-B: Betreiber-Notwege (Rückrufweg / Vier-Augen-Rückruf & Notweg Datenrettung)
   Ende-zu-Ende über src/speicher.js + echte Server-Handler (daten.mjs, vertretung.mjs)
   sowie Render- und Quellcodeprüfungen der Karten in src/komponenten/betreiber-notwege.jsx
   und ihrer Einbindung in src/ansichten/lohnfreigabe-freigaben.jsx.
   Nur synthetische Daten, Wegwerfablage im Temp-Verzeichnis, kein Netz.
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { mkdtemp, rm, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { hotp, base32Dekodieren, schrittZu } from "../server/lib/zweifaktor.mjs";
import { abloesebuchWirksam } from "./hilfen/abloesebuch-wirksam.mjs";

vi.mock("node:crypto", async (original) => {
  const o = /** @type {any} */ (await original());
  const scrypt = (wert, salz, laenge, kennwerte, fertig) => o.scrypt(wert, salz, laenge, { ...kennwerte, N: 2, r: 1, p: 1 }, fertig);
  return { ...o, default: { ...o, scrypt }, scrypt };
});

vi.mock("node:fs/promises", async (original) => {
  const o = /** @type {any} */ (await original());
  const open = async (...a) => Object.assign(await o.open(...a), { sync: async () => {} });
  return { ...o, default: { ...o, open }, open };
});

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const WIRT = "127.0.0.1:3000";
const T0 = Date.UTC(2026, 11, 4, 9, 0, 15);
const H = 60 * 60 * 1000;
const D = 24 * H;
const GRUND_NOT = "Datenrettung: Stempel nach Gerätedefekt nachweislich verloren, Beleg liegt vor (erfunden)";
const GRUND_AUFTRAG = "Auftrag der Leitung: Stempeldaten nach Tabletausfall prüfen und sichern (erfunden)";

let wurzel, zustand, laden, daten, vertretungWeg, B, K, CODES, V, SP, abloesebuchProbe, originalFetch;
let nr = 0;
let jetzt = T0;
const uhr = (ms) => { jetzt = ms; vi.setSystemTime(new Date(ms)); };
const weiter = (s = 30) => uhr(jetzt + s * 1000);
const totp = (b32) => hotp(base32Dekodieren(b32), schrittZu(jetzt));
const kopf = (extra = {}) => ({
  host: WIRT, origin: `http://${WIRT}`, "content-type": "application/json",
  "x-forwarded-for": `10.88.${Math.floor(nr / 250) % 250}.${nr % 250}`, ...extra,
});
const lies = async (a) => {
  const roh = await a.text();
  let d = {};
  try { d = JSON.parse(roh); } catch { /* leer */ }
  return { status: a.status, roh, ...d };
};
const direkt = async (handler, pfad, rumpf, token = null) => {
  nr += 1;
  return lies(await handler(new Request(`http://${WIRT}${pfad}`, {
    method: "POST", headers: kopf(token ? { authorization: `Bearer ${token}` } : {}),
    body: JSON.stringify(rumpf),
  }), {}));
};
const person = (id, rolle, pnr) => ({
  id, vorname: "Test", nachname: `N${id}`, rolle, bereich: "ALLE", status: "aktiv",
  geburtstag: "1985-01-01", personalnummer: pnr, eintritt: "2020-01-01",
  zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }], angelegtAm: "2026-01-01T00:00:00.000Z",
});
const mandant = (id, personen, extra = {}) => ({
  id, name: `Haus ${id}`, status: "aktiv", kontakt: `vertrag@${id}.test`,
  einheiten: [{ id: "e1", name: "WB 1", versatzTage: 0 }],
  dienstarten: [{ id: "F", name: "Früh", start: "06:00", ende: "14:00", pause: 30 }],
  qualifikationen: [], einstellungen: { ruhezeit: 11, maxFolge: 6 },
  personen, abweichungen: {}, abwesenheiten: [], erfassung: {}, einstempeln: {},
  anfragen: [], nachrichten: [], bestaetigungen: [], ...extra,
});

let codeNr = 0;
async function zugang(raum, rolle, personId, { betrieb = 0, mandantId = "m1", angelegt = "2026-01-01T00:00:00.000Z" } = {}) {
  codeNr += 1;
  const z = { code: `W8B-Z${String(codeNr).padStart(3, "0")}-${String(codeNr).padStart(4, "0")}`, person: personId };
  await K.kontoSchreiben(laden(), CODES.ablageSchluessel(z.code), {
    name: `Probe ${personId || rolle}`, bestand: raum, rolle, person: personId, betrieb, mandantId, angelegt,
  });
  return z;
}
async function einrichten(z) {
  weiter();
  const b = await direkt(daten, "/api/anmelden", { zugangscode: z.code, zweifaktorAktion: "beginnen" });
  expect(b.status, b.roh).toBe(200);
  const f = await direkt(daten, "/api/anmelden", { zugangscode: z.code, zweifaktorAktion: "bestaetigen", zweifaktor: totp(b.geheimnis) });
  expect(f.status, f.roh).toBe(200);
  z.geheimnis = b.geheimnis;
}
async function sitzung(z) {
  weiter();
  const a = await direkt(daten, "/api/anmelden", { zugangscode: z.code, zweifaktor: totp(z.geheimnis) });
  expect(a.status, a.roh).toBe(200);
  return a.token;
}
async function alsLeitung(z, pfad, rumpf) {
  const t = await sitzung(z);
  weiter();
  return direkt(vertretungWeg, pfad, { ...rumpf, bestaetigung: { zweifaktor: totp(z.geheimnis) } }, t);
}

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  uhr(T0);
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-w8b-"));
  zustand = await mkdtemp(path.join(tmpdir(), "centric-w8b-zustand-"));
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ZUSTAND = zustand;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = "pfeffer-w8b-nur-zum-pruefen-0123456789";
  delete process.env.CENTRIC_ROLLEN_ZWEIFAKTOR_PFLICHT;
  delete process.env.CENTRIC_BETREIBER_ZWEIFAKTOR_PFLICHT;
  process.env.CENTRIC_KONTOWIEDERHERSTELLUNG = "1";
  process.env.CENTRIC_KONTOWIEDERHERSTELLUNG_VERTRETUNG = "true";
  process.env.CENTRIC_KORREKTUR_KLAERUNGSFRIST = "true";
  delete process.env.RESEND_API_KEY;

  const { getStore } = await import("../server/lib/ablage.mjs");
  laden = () => getStore({ name: "centric", consistency: "strong" });
  const schutz = await import("../server/lib/schutz.mjs");
  for (const art of Object.keys(schutz.GRENZEN)) schutz.GRENZEN[art] = { ...schutz.GRENZEN[art], versuche: 100000 };
  schutz.WEITERE.anmelden = { ziel: { versuche: 100000, fenster: 300 }, gesamt: { versuche: 100000, fenster: 300 } };
  schutz.NOTGRENZEN.anmelden = { versuche: 100000, fenster: 300, gesamt: 100000 };

  daten = (await import("../server/funktionen/daten.mjs")).default;
  vertretungWeg = (await import("../server/funktionen/vertretung.mjs")).default;
  B = await import("../server/lib/bestand.mjs");
  K = await import("../server/lib/konten.mjs");
  CODES = await import("../server/lib/codes.mjs");
  V = await import("../server/lib/kontowiederherstellung-vertretung.mjs");
  SP = await import("../src/speicher.js");
  abloesebuchProbe = await abloesebuchWirksam({ laden, wurzel });

  originalFetch = globalThis.fetch;
  globalThis.fetch = async (url, init = {}) => {
    nr += 1;
    const ziel = String(url).startsWith("http") ? String(url) : `http://${WIRT}${url}`;
    const pfad = new URL(ziel).pathname;
    const headers = new Headers(init.headers || {});
    headers.set("host", WIRT);
    headers.set("origin", `http://${WIRT}`);
    headers.set("x-forwarded-for", `10.89.${Math.floor(nr / 250) % 250}.${nr % 250}`);
    const req = new Request(ziel, { method: init.method || "GET", headers, ...(init.body !== undefined ? { body: init.body } : {}) });
    if (pfad.startsWith("/api/vertretung/")) return vertretungWeg(req);
    return daten(req, {});
  };
}, 300000);

afterAll(async () => {
  globalThis.fetch = originalFetch;
  if (abloesebuchProbe) await abloesebuchProbe.aufraeumen();
  vi.useRealTimers();
  delete process.env.CENTRIC_KONTOWIEDERHERSTELLUNG_VERTRETUNG;
  delete process.env.CENTRIC_KORREKTUR_KLAERUNGSFRIST;
  await rm(wurzel, { recursive: true, force: true });
  await rm(zustand, { recursive: true, force: true });
});

describe("W8-B Ende-zu-Ende: Betreiber-Notwege über src/speicher.js", { timeout: 240000 }, () => {
  it("(1) Rückrufweg hinterlegen → bestätigen → benennen → Rückruf vermerken → gegenzeichnen (inkl. 2FA-Ablehnungen & 404 bei Schalter aus)", async () => {
    const raum = "w8b-rueckruf";
    const betr = await zugang(raum, "betreiber", null, { mandantId: null });
    await einrichten(betr);

    await B.bestandSchreiben(laden(), raum, {
      version: 9,
      mandanten: [mandant("m1", [
        person("t", "leitung", "PN-T"),
        person("l1", "leitung", "PN-L1"),
        person("lb", "leitung", "PN-LB"),
        person("ma", "mitarbeiter", "PN-MA"),
      ])],
    }, { durch: "W8B" });
    const zT = await zugang(raum, "leitung", "t");
    const zL1 = await zugang(raum, "leitung", "l1");
    const zLB = await zugang(raum, "leitung", "lb");
    for (const z of [zT, zL1, zLB]) await einrichten(z);

    weiter();
    await SP.anmelden(betr.code, false, totp(betr.geheimnis));
    expect(SP.angemeldet()).toBe(true);

    // Ablehnung ohne 2FA und mit falschem Code beendet die Betreibersitzung NICHT
    await expect(SP.vertretungRueckrufwegHinterlegen({
      bestand: raum, mandantId: "m1", bezug: "VERTRAG-W8B", person: "gf-w8b", zweifaktor: "",
    })).rejects.toMatchObject({ status: 401, zweifaktor: "erforderlich" });
    expect(SP.angemeldet()).toBe(true);

    weiter();
    await expect(SP.vertretungRueckrufwegHinterlegen({
      bestand: raum, mandantId: "m1", bezug: "VERTRAG-W8B", person: "gf-w8b", zweifaktor: "000000",
    })).rejects.toMatchObject({ status: 401, zweifaktor: "falsch" });
    expect(SP.angemeldet()).toBe(true);

    // Rückrufweg hinterlegen
    weiter();
    const wegErg = await SP.vertretungRueckrufwegHinterlegen({
      bestand: raum, mandantId: "m1", bezug: "VERTRAG-W8B", person: "gf-w8b", zweifaktor: totp(betr.geheimnis),
    });
    expect(wegErg.ok).toBe(true);
    expect(wegErg.id).toMatch(/^R-/);

    // Leitung bestätigt den Rückrufweg; Karenz abwarten; dritte Leitung benennt Vertretung
    const best = await alsLeitung(zT, "/api/vertretung/rueckrufweg-bestaetigen", { id: wegErg.id });
    expect(best.status, best.roh).toBe(200);
    uhr(jetzt + 8 * D);
    const ben = await alsLeitung(zLB, "/api/vertretung/benennen", {});
    expect(ben.status, ben.roh).toBe(200);
    expect(ben.id).toMatch(/^B-/);

    // Betreiber vermerkt Rückruf: erst Ablehnungen ohne/falscher 2FA (Sitzung bleibt aktiv!)
    weiter();
    await SP.anmelden(betr.code, false, totp(betr.geheimnis));
    await expect(SP.vertretungRueckrufVermerken({
      id: ben.id, rueckrufweg: wegErg.id, zweifaktor: "",
    })).rejects.toMatchObject({ status: 401, zweifaktor: "erforderlich" });
    weiter();
    await expect(SP.vertretungRueckrufVermerken({
      id: ben.id, rueckrufweg: wegErg.id, zweifaktor: "000000",
    })).rejects.toMatchObject({ status: 401, zweifaktor: "falsch" });
    expect(SP.angemeldet()).toBe(true);

    // Gültiger Vermerk des Rückrufs
    weiter();
    const vermerk = await SP.vertretungRueckrufVermerken({
      id: ben.id, rueckrufweg: wegErg.id, zweifaktor: totp(betr.geheimnis),
    });
    expect(vermerk.ok).toBe(true);
    expect(vermerk.id).toBe(ben.id);
    expect(vermerk.hinweis).toMatch(/Gegenzeichnung/);

    // Zweite Leitung zeichnet gegen
    const gegen = await alsLeitung(zL1, "/api/vertretung/gegenzeichnen", { id: ben.id });
    expect(gegen.status, gegen.roh).toBe(200);
    const gelesen = await V.benennungLesen(laden(), ben.id);
    expect(gelesen.rueckruf).toMatchObject({ rueckrufweg: wegErg.id, zweitesAugeVon: "l1" });
    expect(gelesen.rueckruf.verifiziertVon).toMatch(/^betreiber:/);

    // Schalter aus → 404 „Unbekannter Weg.“
    delete process.env.CENTRIC_KONTOWIEDERHERSTELLUNG_VERTRETUNG;
    try {
      await expect(SP.vertretungRueckrufwegHinterlegen({
        bestand: raum, mandantId: "m1", bezug: "VERTRAG-X", person: "gf-x", zweifaktor: "123456",
      })).rejects.toMatchObject({ status: 404, message: "Unbekannter Weg." });
      await expect(SP.vertretungRueckrufVermerken({
        id: ben.id, rueckrufweg: wegErg.id, zweifaktor: "123456",
      })).rejects.toMatchObject({ status: 404, message: "Unbekannter Weg." });
    } finally {
      process.env.CENTRIC_KONTOWIEDERHERSTELLUNG_VERTRETUNG = "true";
    }
  });

  it("(2) Leitung beauftragt Datenrettung → Betreiber vermerkt Notweg Datenrettung mit 2FA (inkl. Ablehnungen)", async () => {
    const raum = "w8b-datenrettung";
    const datum = "2026-11-21";
    const ist = { start: "06:02", ende: "14:01", bestaetigt: true, grund: "" };
    await B.bestandSchreiben(laden(), raum, {
      version: 9,
      mandanten: [mandant("m1", [
        person("l9", "leitung", "9000"),
        person("l7", "leitung", "9007"),
      ], {
        einstempeln: { [`l9|${datum}`]: { start: "06:02", startAm: `${datum}T05:02:00.000Z`, ende: "14:01", endeAm: `${datum}T13:01:00.000Z` } },
        erfassung: { [`l9|${datum}`]: { ...ist } },
      })],
    }, { durch: "W8B" });

    // l7 erst heute angelegt: darf keinen Antrag von l9 entscheiden (Klärungsfall bleibt), darf aber Auftrag zur Datenrettung setzen
    const zL9 = await zugang(raum, "leitung", "l9");
    await einrichten(zL9);
    const zL7 = await zugang(raum, "leitung", "l7", { angelegt: new Date(jetzt).toISOString() });
    await einrichten(zL7);
    const betr = await zugang(raum, "betreiber", null, { mandantId: null });
    await einrichten(betr);

    const rohP = await B.bestandLesen(laden(), raum);
    rohP.bestand.mandanten[0].personen.find((p) => p.id === "l7").angelegtAm = new Date(jetzt).toISOString();
    await B.bestandSchreiben(laden(), raum, rohP.bestand, { durch: "W8B" });

    const tL9 = await sitzung(zL9);
    weiter();
    const antrag = await direkt(daten, "/api/korrektur-antrag", {
      datum, start: "05:55", ende: "14:30", pause: 30, grund: "Übergabe dauerte länger als geplant",
    }, tL9);
    expect(antrag.status, antrag.roh).toBe(200);
    expect(antrag.antrag).toMatchObject({ status: "offen", selbstKlaerung: true });

    weiter();
    await SP.anmelden(betr.code, false, totp(betr.geheimnis));
    const basis = { mandantId: "m1", personId: "l9", datum, antragId: antrag.antrag.id };

    // Ohne notweg → 409 BETREIBERWEG_GESPERRT
    weiter();
    await expect(SP.korrekturBetreiberfreigabe({
      ...basis, grund: GRUND_NOT, zweifaktor: totp(betr.geheimnis),
    })).rejects.toMatchObject({ status: 409, code: "BETREIBERWEG_GESPERRT" });

    // Zu kurzer Grund → 422 BETREIBERFREIGABE_GRUND
    weiter();
    await expect(SP.korrekturBetreiberfreigabe({
      ...basis, notweg: "datenrettung", grund: "Zu kurz", zweifaktor: totp(betr.geheimnis),
    })).rejects.toMatchObject({ status: 422, code: "BETREIBERFREIGABE_GRUND" });

    // Ohne Leitungsauftrag / Integritätsbefund → 409 NOTWEG_OHNE_KRITERIUM
    weiter();
    await expect(SP.korrekturBetreiberfreigabe({
      ...basis, notweg: "datenrettung", grund: GRUND_NOT, zweifaktor: totp(betr.geheimnis),
    })).rejects.toMatchObject({ status: 409, code: "NOTWEG_OHNE_KRITERIUM" });

    // Zweite Leitung beauftragt Datenrettung
    const tL7 = await sitzung(zL7);
    weiter();
    const auftrag = await direkt(daten, "/api/korrektur-datenrettungsauftrag", {
      personId: "l9", datum, antragId: antrag.antrag.id, grund: GRUND_AUFTRAG,
    }, tL7);
    expect(auftrag.status, auftrag.roh).toBe(200);

    // Falscher 2FA-Code → 401, Sitzung bleibt aktiv
    weiter();
    await expect(SP.korrekturBetreiberfreigabe({
      ...basis, notweg: "datenrettung", grund: GRUND_NOT, zweifaktor: "000000",
    })).rejects.toMatchObject({ status: 401, zweifaktor: "falsch" });
    expect(SP.angemeldet()).toBe(true);

    // Gültiger Notweg Datenrettung
    weiter();
    const erg = await SP.korrekturBetreiberfreigabe({
      ...basis, notweg: "datenrettung", grund: GRUND_NOT, zweifaktor: totp(betr.geheimnis),
    });
    expect(erg.ok).toBe(true);
    expect(erg.datenrettung).toBe(true);
    expect(erg.antrag).toMatchObject({
      status: "offen", entschieden: null,
      datenrettung: { grund: GRUND_NOT, kriterium: "auftrag", durch: { rolle: "betreiber" } },
    });
    const m = (await B.bestandLesen(laden(), raum)).bestand.mandanten[0];
    expect(m.erfassung[`l9|${datum}`]).toEqual(ist);
  });
});

describe("W8-B Oberfläche und Quellcodeprüfungen", () => {
  it("(3) Renderprüfung: eingeklappt, aufgeklappt, 404-Schalter-aus, Fehlerhinweise, Einbindung bei lohnfreigabe-wartend null/leer", async () => {
    const { VertretungBetreiberKarte, DatenrettungNotwegKarte } = await import("../src/komponenten/betreiber-notwege.jsx");
    const { LohnfreigabeFreigaben } = await import("../src/ansichten/lohnfreigabe-freigaben.jsx");

    // VertretungBetreiberKarte eingeklappt & aufgeklappt
    const vZu = renderToStaticMarkup(h(VertretungBetreiberKarte));
    expect(vZu).toContain("data-vertretung-betreiber");
    expect(vZu).toContain("Vertretung: Rückrufweg und Rückruf");
    expect(vZu).not.toMatch(/<details[^>]*open=/);
    expect(vZu).not.toMatch(/<(?:details|summary|section|form|p)[^>]*\sstyle=/);

    const vAuf = renderToStaticMarkup(h(VertretungBetreiberKarte, { offenVorgabe: true }));
    expect(vAuf).toContain("Datenraum (Kennung)");
    expect(vAuf).toContain("Betrieb (Kennung)");
    expect(vAuf).toContain("Vertragsbezug (Aktenzeichen)");
    expect(vAuf).toContain("Pseudonyme Personenkennung");
    expect(vAuf).toContain("Kennung der Benennung");
    expect(vAuf).toContain("Kennung des Rückrufwegs");
    expect(vAuf).toContain("Rückrufweg hinterlegen");
    expect(vAuf).toContain("Rückruf vermerken");
    expect(vAuf).not.toMatch(/<(?:details|summary|section|form|p)[^>]*\sstyle=/);

    // 404 (Schalter aus) & Fehler
    const vAus = renderToStaticMarkup(h(VertretungBetreiberKarte, { ausVorgabe: true }));
    expect(vAus).toContain("data-vertretung-aus");
    expect(vAus).toContain('role="status"');
    expect(vAus).toContain("nicht aktiviert");
    const vFehler = renderToStaticMarkup(h(VertretungBetreiberKarte, { offenVorgabe: true, fehlerVorgabe: "Code ungültig." }));
    expect(vFehler).toContain('role="alert"');
    expect(vFehler).toContain("Code ungültig.");

    // DatenrettungNotwegKarte eingeklappt & aufgeklappt & 404 & Fehler
    const dZu = renderToStaticMarkup(h(DatenrettungNotwegKarte));
    expect(dZu).toContain("data-datenrettung-notweg");
    expect(dZu).toContain("Klärungsfall: Notweg Datenrettung");
    expect(dZu).not.toMatch(/<details[^>]*open=/);
    expect(dZu).not.toMatch(/<(?:details|summary|section|form|p)[^>]*\sstyle=/);

    const dAuf = renderToStaticMarkup(h(DatenrettungNotwegKarte, { offenVorgabe: true }));
    expect(dAuf).toContain("Betrieb (Kennung)");
    expect(dAuf).toContain("Person (Kennung)");
    expect(dAuf).toContain("Datum des Falls");
    expect(dAuf).toContain("Antrag oder Selbstauskunft (Kennung)");
    expect(dAuf).toContain("Begründung des Notwegs");
    expect(dAuf).toContain("genehmigt keinen Antrag");
    expect(dAuf).not.toMatch(/<(?:details|summary|section|form|p)[^>]*\sstyle=/);

    const dAus = renderToStaticMarkup(h(DatenrettungNotwegKarte, { ausVorgabe: true }));
    expect(dAus).toContain("data-datenrettung-aus");
    expect(dAus).toContain('role="status"');
    expect(dAus).toContain("nicht aktiviert");
    const dFehler = renderToStaticMarkup(h(DatenrettungNotwegKarte, { offenVorgabe: true, fehlerVorgabe: "Begründung zu kurz." }));
    expect(dFehler).toContain('role="alert"');
    expect(dFehler).toContain("Begründung zu kurz.");

    // Auch wenn lohnfreigabe-wartend null (404) oder leer ist, erscheinen beide Karten
    const lNull = renderToStaticMarkup(h(LohnfreigabeFreigaben, { vorgabe: null }));
    expect(lNull).not.toContain("data-lohnfreigabe-freigaben");
    expect(lNull).toContain("data-vertretung-betreiber");
    expect(lNull).toContain("data-datenrettung-notweg");

    const lLeer = renderToStaticMarkup(h(LohnfreigabeFreigaben, { vorgabe: { vergaben: [] } }));
    expect(lLeer).toContain("data-lohnfreigabe-freigaben");
    expect(lLeer).toContain("data-vertretung-betreiber");
    expect(lLeer).toContain("data-datenrettung-notweg");
  });

  it("Quellcode-Vorgaben: keine Inline-Stile, keine Form-/Farbliterale, kein transition, 2FA-Felder geleert", async () => {
    const q = await readFile(path.join(WURZEL, "src/komponenten/betreiber-notwege.jsx"), "utf8");
    expect(q).not.toMatch(/style=/);
    expect(q).not.toMatch(/#[0-9a-fA-F]{3,8}\b|rgba?\(|borderRadius|boxShadow/);
    expect(q).not.toMatch(/transition/i);
    expect(q).toContain("CODEFELD");
    expect(q).toContain('setWegCode("")');
    expect(q).toContain('setRueckrufCode("")');
    expect(q).toContain('setCode("")');
    expect(q).not.toContain(">Freigeben<");
    expect(q).not.toContain(">Ablehnen<");
    expect(q).not.toContain(">Öffnen<");
  });
});
