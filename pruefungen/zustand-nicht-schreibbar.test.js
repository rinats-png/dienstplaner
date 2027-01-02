/* ==========================================================================
   ZUSTANDSVERZEICHNIS NICHT NUTZBAR — kein stiller Weiterbetrieb

   Befund (Probecontainer, 2026-12-03): /data auf anonymem Volume, /zustand nicht
   gemountet (Root read-only). Der Server startete, /gesund sagte 200, die
   Registrierung nahm an und verschickte Bestätigungsmails — jeder Link scheiterte
   beim Einlösen. Ursache: Ohne schreibbares CENTRIC_ZUSTAND ist das
   Konto-Widerrufbuch nicht prüfbar (fail-closed, BE-1), also gilt kein
   Konto-Zugang; der erste Klick verbrauchte den Link trotzdem („gesperrt“ im
   Protokoll), jeder weitere hieß „unbekannt“.

   Zugesagt wird hier:
     1. /gesund: Prüfung „zustand“ kritisch (HTTP 503, Container unhealthy), wenn
        das Verzeichnis nicht schreibbar ist, fehlt und nicht anlegbar ist oder in
        der Ablage liegt. Ohne es gilt weder Zugangscode noch Konto-Zugang — der
        Dienst IST gestört. Eine beschädigte Epochendatei bleibt eine Warnung
        (betrifft nur Sicherungsschlüssel; sicherungsschluessel-wiederherstellung).
     2. Registrierung: Ist das Konto-Widerrufbuch nicht prüfbar, entsteht weder
        Konto noch Token noch Mail; die Absage ist für jede Adresse gleich.
     3. Bestätigungslink: Buch nicht prüfbar → Absage OHNE den Link zu verbrauchen;
        nach Behebung gilt derselbe Link. Grund im Protokoll „nicht-pruefbar“.

   Aufruf: npx vitest run pruefungen/zustand-nicht-schreibbar.test.js
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { mkdtemp, mkdir, chmod, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

const LIMIT = 60000;
/* Als root greift chmod nicht (root darf trotzdem schreiben). */
const alsRoot = typeof process.getuid === "function" && process.getuid() === 0;

let wurzel, gut, nurLesen, R, G, A, K, getStore;
const PROFIL = { vorname: "Rina", nachname: "Probe", betriebsname: "Probebetrieb" };

beforeAll(async () => {
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-zustand-ro-"));
  await mkdir(path.join(wurzel, "data"));
  gut = path.join(wurzel, "zustand");
  await mkdir(gut);
  nurLesen = path.join(wurzel, "nur-lesen");
  await mkdir(nurLesen);
  await chmod(nurLesen, 0o555);
  process.env.CENTRIC_DATEN = path.join(wurzel, "data");
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = "pfeffer-nur-zum-pruefen-0123456789";
  process.env.CENTRIC_ZUSTAND = nurLesen;
  delete process.env.RESEND_API_KEY;
  ({ getStore } = await import("../server/lib/ablage.mjs"));
  R = await import("../server/lib/registrierung.mjs");
  G = await import("../server/lib/gesund.mjs");
  A = await import("../server/lib/accounts.mjs");
  K = await import("../server/lib/kontowiderrufbuch.mjs");
}, LIMIT);

afterAll(async () => {
  await chmod(nurLesen, 0o755).catch(() => {});
  delete process.env.CENTRIC_ZUSTAND;
  await rm(wurzel, { recursive: true, force: true });
});

const laden = () => getStore({ name: "centric", consistency: "strong" });
const zustandSetzen = (verz) => { process.env.CENTRIC_ZUSTAND = verz; K.kontowiderrufbuchVergessen(); };

async function starten(email, versand) {
  return R.registrierungStarten(laden(), { ...PROFIL, email, versand });
}

describe.skipIf(alsRoot)("Zustandsverzeichnis nicht nutzbar", () => {
  it("/gesund: Prüfung „zustand“ kritisch und HTTP 503 bei nicht schreibbarem Verzeichnis", async () => {
    zustandSetzen(nurLesen);
    const g = await G.zustand({ frisch: true });
    expect(g.pruefungen.zustand).toMatchObject({ stufe: "kritisch", text: "Zustandsverzeichnis nicht schreibbar" });
    expect(G.oeffentlich(g)).toEqual({ status: 503, inhalt: { status: "kritisch" } });
  }, LIMIT);

  it("/gesund: kritisch, wenn es fehlt und sich nicht anlegen lässt", async () => {
    zustandSetzen(path.join(nurLesen, "darunter"));
    const g = await G.zustand({ frisch: true });
    expect(g.pruefungen.zustand).toMatchObject({ stufe: "kritisch", text: "Zustandsverzeichnis fehlt und lässt sich nicht anlegen" });
    expect(G.oeffentlich(g).status).toBe(503);
  }, LIMIT);

  it("/gesund: kritisch, wenn es in der Ablage liegt", async () => {
    zustandSetzen(path.join(wurzel, "data", "zustand"));
    const g = await G.zustand({ frisch: true });
    expect(g.pruefungen.zustand.stufe).toBe("kritisch");
    expect(G.oeffentlich(g).status).toBe(503);
  }, LIMIT);

  it("/gesund: „zustand“ ok bei schreibbarem und bei noch nicht angelegtem Verzeichnis", async () => {
    zustandSetzen(gut);
    expect((await G.zustand({ frisch: true })).pruefungen.zustand.stufe).toBe("ok");
    zustandSetzen(path.join(wurzel, "spaeter"));
    expect((await G.zustand({ frisch: true })).pruefungen.zustand.stufe).toBe("ok");
  }, LIMIT);

  it("Registrierung: Buch nicht prüfbar → kein Konto, kein Token, keine Mail; gleiche Absage für jede Adresse", async () => {
    zustandSetzen(nurLesen);
    const post = [];
    const versand = async (an, betreff, text) => { post.push(text); return { ok: true, trocken: true }; };
    const e = await starten("neu-ro@example.org", versand);
    expect(e).toMatchObject({ ok: false, grund: "nicht-pruefbar" });
    expect(post).toEqual([]);
    expect(await A.accountLesenPerMail(laden(), "neu-ro@example.org")).toBeFalsy();
    expect((await laden().list({ prefix: "t:" })).blobs.length).toBe(0);
  }, LIMIT);

  it("Bestätigungslink: Buch nicht prüfbar → Absage „nicht-pruefbar“ ohne den Link zu verbrauchen; danach gilt er", async () => {
    zustandSetzen(gut);
    const post = [];
    const versand = async (an, betreff, text) => { post.push(text); return { ok: true, trocken: true }; };
    const e = await starten("link@example.org", versand);
    expect(e.ok, String(e.grund)).toBe(true);
    const token = /#token=([A-Za-z0-9_-]+)/.exec(post.at(-1))[1];

    zustandSetzen(nurLesen);
    const v1 = await R.emailVerifizieren(laden(), { token });
    expect(v1).toMatchObject({ ok: false, grund: "nicht-pruefbar" });

    zustandSetzen(gut);
    const v2 = await R.emailVerifizieren(laden(), { token });
    expect(v2.ok, String(v2.grund)).toBe(true);
  }, LIMIT);
});
