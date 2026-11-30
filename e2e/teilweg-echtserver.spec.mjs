/* WP-48 Freigabebedingung (docs/acc45/WP48-TEILSPEICHERUNG.md 7.11): Browser-Abnahme der Teilspeicherung gegen den ECHTEN Server
   mit Schalter AN — ohne gestellte Antworten.

   e2e/teilkonflikt.spec.mjs prüft das Konfliktfenster mit gestellten Antworten (page.route) gegen den Testserver mit Schalter AUS.
   Diese Spec läuft gegen den dritten, isolierten Testserver aus e2e/teilweg-testumgebung.mjs: unveränderter Produktions-Einstieg
   `node server.mjs`, reguläre Oberfläche, CENTRIC_TEILSPEICHERUNG=true NUR in diesem Kindprozess, synthetischer Seed (Betrieb A und B).
   Keine Route wird umgeleitet oder beantwortet: jede Fähigkeit, jede Version, jeder 200/409 kommt vom Server.

   Ablauf (ein Test, nacheinander; die zweite „Sitzung“ ist die Leitung über die Anfrage-Schnittstelle, wie ein zweites Gerät):
     G  Gegenprobe Schalter AUS: der reguläre Testserver liefert kein `teile` im GET und beantwortet POST /api/bestand/teile mit 404.
     F  Fähigkeit: der Teilweg-Server meldet `teile` (Format 1, Epoche, Versionen) im GET der Planung.
     A  Getrennte Änderungen: Leitung ändert eine Planzelle, die Planung (Browser, alter Stand) danach ihre Anzeigedichte →
        POST /api/bestand/teile 200, KEIN Konfliktfenster, kein Voll-PUT; beide Änderungen liegen auf dem Server.
     K  Echter Konflikt im selben Kernfeld (Personal): Leitung ändert Stammdaten einer Person, die Planung (alter Stand) ihre Dichte →
        409 TEILE_KONFLIKT vom Server → Fenster „gleichzeitig geändert“ mit der Frage je Feld, kein „alles übernehmen“;
        „Fremdes übernehmen“ → die Änderung der Leitung bleibt, die verworfene der Planung wird nicht geschrieben; die nächste
        Änderung der Planung geht danach ohne Fenster durch (200), die der Leitung bleibt erhalten.
     M  „Meins setzen“: wie K, Entscheidung für den eigenen Wert → 200, der eigene Wert steht auf dem Server.
     R  Rechte: Beschäftigte ändern eine Zelle einer anderen Person → 403, nichts geschrieben.
     T  Mandantentrennung: Leitung von Betrieb B sieht keinen Namen aus A; ihr Teil-PUT ändert nur B (A: Zelle und Versionen gleich).
   Am Ende: kein einziger Voll-PUT der Seite (PUT /api/bestand), jeder Teil-PUT der Seite beantwortet.
   Nur ein Viewport-Projekt (TEILWEG_PROJEKT); gegen einen fremden Container (Staging-Gate) und im Echtserver-Modus übersprungen
   (dort gibt es die Testumgebung nicht). Zugangscodes nur aus der Umgebung, nie ausgegeben. */
import { test, expect, anmeldenMitCode, geheZu, zugangscode } from "./hilfen.mjs";
import { BASIS, E2E_MODUS } from "./umgebung.mjs";
import { teilwegUmgebung, TEILWEG_PROJEKT } from "./teilweg-testumgebung.mjs";

const U = teilwegUmgebung();
test.use({ baseURL: U ? U.basis : undefined });

const MANDANT_A = "m-a";
const MANDANT_B = "m-b";
/** Planzellen im Planungsmonat des Seeds (Dezember 2026, nach dem Abnahmetag 2026-11-14). */
const ZELLE_A = "p1|2026-12-07";
const ZELLE_R = "p1|2026-12-08";
const ZELLE_T = "p1|2026-12-09";

let xff = 0;
/** Anfrage an eine Basis, eigene Herkunft je Anfrage (Bremsen je Herkunft), Ursprung wie der Browser. */
async function api(basis, pfad, { methode = "GET", token, rumpf } = {}) {
  const a = await fetch(basis + pfad, { method: methode,
    headers: { "content-type": "application/json", origin: basis, "x-forwarded-for": `10.48.250.${(++xff % 250) + 1}`,
      ...(token ? { authorization: "Bearer " + token } : {}) },
    body: rumpf === undefined ? undefined : JSON.stringify(rumpf) });
  return { status: a.status, d: await a.json().catch(() => ({})) };
}
async function anmeldenApi(basis, code) {
  const a = await api(basis, "/api/anmelden", { methode: "POST", rumpf: { zugangscode: code } });
  if (!a.d.token) throw new Error(`Anmeldung über die Schnittstelle gescheitert (Status ${a.status})`);
  return a.d.token;
}
const lesen = (token) => api(U.basis, "/api/bestand", { token });
const betrieb = (g, id) => (g.d.bestand.mandanten || []).find((m) => m && m.id === id);
const person = (m, id) => (m.personen || []).find((p) => p && p.id === id);
/** Teil-PUT über die Schnittstelle: Basisversionen und Erwartungswerte aus dem frisch gelesenen Stand. */
async function teilPut(token, mid, { kern = {}, zellen = [] }) {
  const g = await lesen(token);
  expect(g.status).toBe(200);
  const m = betrieb(g, mid);
  const k = {};
  for (const [feld, fn] of Object.entries(kern)) k[feld] = { basis: g.d.teile.versionen[`kern:${feld}`], wert: fn(structuredClone(m[feld])) };
  const z = zellen.map(({ feld, k: s, neu }) => ({ feld, k: s, alt: Object.prototype.hasOwnProperty.call(m[feld] || {}, s) ? m[feld][s] : null, neu }));
  return api(U.basis, "/api/bestand/teile", { methode: "POST", token,
    rumpf: { format: 1, epoche: g.d.teile.epoche, durch: "E2E Teilweg", ...(Object.keys(k).length ? { kern: k } : {}), ...(z.length ? { zellen: z } : {}) } });
}
/** Nachname einer Person im Personal setzen (Stammdaten, Leitung; für die Planung sichtbar — die eigene Anzeigedichte einer
    anderen Person dagegen sieht die Planung nicht, server/lib/sicht.mjs EIGENE_PERSON, sie gäbe also keinen Konflikt). */
const nachnameVon = (pid, wert) => (personen) => personen.map((p) => (p && p.id === pid ? { ...p, nachname: wert } : p));

test.describe("WP-48 Teilspeicherung gegen den echten Server (Schalter AN)", () => {
  test("getrennte Änderungen ohne Fenster, echter Konflikt je Feld, Rechte und Mandantentrennung", async ({ page }, testInfo) => {
    test.skip(E2E_MODUS !== "lokal" || !U, "Testumgebung der Teilspeicherung nur am lokalen Testlauf (nicht Echtserver/Staging-Gate)");
    test.skip(testInfo.project.name !== TEILWEG_PROJEKT, `nur ${TEILWEG_PROJEKT}: eine Breite genügt für den Speicherweg`);
    test.setTimeout(180_000);

    /* G — Gegenprobe am regulären Testserver (Schalter AUS). */
    const tAus = await anmeldenApi(BASIS, zugangscode("leitung"));
    const gAus = await api(BASIS, "/api/bestand", { token: tAus });
    expect(gAus.status).toBe(200);
    expect(gAus.d.teile, "Schalter AUS: keine Fähigkeit im GET").toBeUndefined();
    expect((await api(BASIS, "/api/bestand/teile", { methode: "POST", token: tAus, rumpf: { format: 1, epoche: "x", zellen: [] } })).status,
      "Schalter AUS: Teilweg gibt es nicht").toBe(404);

    const tL = await anmeldenApi(U.basis, U.codes.leitung);
    const tPL = await anmeldenApi(U.basis, U.codes.planer);

    /* F — Fähigkeit kommt vom Server. */
    const gF = await lesen(tPL);
    expect(gF.status).toBe(200);
    expect(gF.d.teile && gF.d.teile.format, "Fähigkeit teile (Format 1)").toBe(1);
    expect(typeof gF.d.teile.epoche).toBe("string");
    expect(typeof gF.d.teile.versionen["kern:personen"]).toBe("string");

    /* Browser: Planung, Einstellungen. Jeder Schreibweg der Seite wird mitgeschrieben. */
    let puts = 0;
    const teilAntworten = [];
    page.on("request", (r) => { if (r.method() === "PUT" && new URL(r.url()).pathname === "/api/bestand") puts += 1; });
    page.on("response", async (r) => {
      if (r.request().method() !== "POST" || new URL(r.url()).pathname !== "/api/bestand/teile") return;
      let rumpf = null;
      try { rumpf = r.request().postDataJSON(); } catch { /* kein JSON */ }
      teilAntworten.push({ status: r.status(), code: await r.json().then((j) => j.code || null).catch(() => null), rumpf });
    });
    await anmeldenMitCode(page, U.codes.planer);
    await geheZu(page, "Einstellungen");
    const fenster = page.getByRole("dialog", { name: /gleichzeitig geändert/ });
    /** Den nicht gewählten Reiter der Dichte wählen; gibt den neuen Wert zurück. */
    const dichteUmschalten = async () => {
      await expect(page.getByRole("tab", { name: /^(Kompakt|Komfortabel)$/ })).toHaveCount(2);
      const nicht = page.getByRole("tab", { name: /^(Kompakt|Komfortabel)$/, selected: false }).first();
      const wert = String(await nicht.textContent()).trim().toLowerCase();
      await nicht.click();
      return wert;
    };
    /** Die Antwort auf den Teil-PUT der Seite, der die eigene Dichte auf `wert` setzt (nach Index `vorher`). Gesucht wird nach dem
        Inhalt, nicht nach der Reihenfolge: ein anderer Schreibvorgang der Seite (z. B. Tourzustand nach der Anmeldung) zählt nicht. */
    const naechsteAntwort = async (vorher, wert) => {
      const passt = (x) => { const w = x.rumpf && x.rumpf.kern && x.rumpf.kern.personen && x.rumpf.kern.personen.wert;
        return Array.isArray(w) && w.some((q) => q && q.id === "pl1" && q.dichte === wert); };
      let treffer = null;
      await expect.poll(() => { treffer = teilAntworten.slice(vorher).find(passt) || null; return !!treffer; },
        { timeout: 20000, message: `Teil-PUT der Seite mit Dichte ${wert} beantwortet` }).toBe(true);
      return { status: treffer.status, code: treffer.code };
    };
    /* Erst wenn die Seite nach der Anmeldung nichts mehr schreibt: Stand zweimal hintereinander gleich (Bedingung, höchstens 15 s). */
    let vorStand = null;
    await expect.poll(async () => { const e = (await lesen(tPL)).d.etag; const ruhig = e != null && e === vorStand; vorStand = e; return ruhig; },
      { timeout: 15000, intervals: [1500], message: "Stand nach der Anmeldung ruhig" }).toBe(true);
    /** Stand von A aus Sicht der Leitung bzw. der Planung (die eigene Dichte der Planung sieht nur die Planung selbst). */
    const serverA = async () => betrieb(await lesen(tL), MANDANT_A);
    const dichtePL = async () => person(betrieb(await lesen(tPL), MANDANT_A), "pl1").dichte;

    /* A — getrennte Änderungen: zuerst die Leitung (Zelle), dann die Planung mit altem Stand (Personal). */
    expect((await teilPut(tL, MANDANT_A, { zellen: [{ feld: "abweichungen", k: ZELLE_A, neu: "-" }] })).status, "Leitung: Zelle").toBe(200);
    let n = teilAntworten.length;
    const wertA = await dichteUmschalten();
    const a = await naechsteAntwort(n, wertA);
    expect(a, "getrennte Änderungen: angenommen").toEqual({ status: 200, code: null });
    await expect(fenster).toHaveCount(0);
    let mA = await serverA();
    expect(await dichtePL(), "Dichte der Planung gespeichert").toBe(wertA);
    expect(mA.abweichungen[ZELLE_A], "Zelle der Leitung erhalten").toBe("-");

    /* K — echter Konflikt im Kernfeld Personal, Entscheidung „Fremdes übernehmen“. */
    const lWert1 = `${person(mA, "p1").nachname}-K`;
    expect((await teilPut(tL, MANDANT_A, { kern: { personen: nachnameVon("p1", lWert1) } })).status, "Leitung: Stammdaten").toBe(200);
    n = teilAntworten.length;
    const verworfen = await dichteUmschalten();
    expect(await naechsteAntwort(n, verworfen), "Konflikt vom Server").toEqual({ status: 409, code: "TEILE_KONFLIKT" });
    await expect(fenster).toBeVisible({ timeout: 20000 });
    const gruppe = fenster.getByRole("group", { name: "Stammdaten: Personal" });
    await expect(gruppe).toBeVisible();
    await expect(fenster.getByRole("button", { name: /übernehmen/i }), "kein blindes „alles übernehmen“").toHaveCount(0);
    const speichern = fenster.getByRole("button", { name: "Entscheidungen speichern" });
    await expect(speichern).toBeDisabled();
    await gruppe.getByRole("radio", { name: /Fremdes übernehmen/ }).check();
    await expect(speichern).toBeEnabled();
    await speichern.click();
    await expect(fenster).toBeHidden();
    mA = await serverA();
    expect(person(mA, "p1").nachname, "Änderung der Leitung bleibt (kein stiller Verlust)").toBe(lWert1);
    expect(await dichtePL(), "verworfene Änderung der Planung nicht geschrieben").toBe(wertA);
    expect(verworfen).not.toBe(wertA);
    /* Danach ohne Fenster: die nächste Änderung der Planung beruht auf dem übernommenen Stand. */
    n = teilAntworten.length;
    const wertK = await dichteUmschalten();
    expect(await naechsteAntwort(n, wertK), "nach der Entscheidung: angenommen").toEqual({ status: 200, code: null });
    await expect(fenster).toHaveCount(0);
    mA = await serverA();
    expect(await dichtePL()).toBe(wertK);
    expect(person(mA, "p1").nachname, "Leitung weiter erhalten").toBe(lWert1);

    /* M — derselbe Konflikt, Entscheidung „Meins setzen“. */
    const lWert2 = `${lWert1}M`;
    expect((await teilPut(tL, MANDANT_A, { kern: { personen: nachnameVon("p1", lWert2) } })).status, "Leitung: Stammdaten erneut").toBe(200);
    n = teilAntworten.length;
    const meins = await dichteUmschalten();
    expect(await naechsteAntwort(n, meins), "Konflikt vom Server").toEqual({ status: 409, code: "TEILE_KONFLIKT" });
    await expect(fenster).toBeVisible({ timeout: 20000 });
    n = teilAntworten.length;
    await fenster.getByRole("group", { name: "Stammdaten: Personal" }).getByRole("radio", { name: /Meins setzen/ }).check();
    await fenster.getByRole("button", { name: "Entscheidungen speichern" }).click();
    await expect(fenster).toBeHidden();
    expect(await naechsteAntwort(n, meins), "„Meins setzen“: angenommen").toEqual({ status: 200, code: null });
    mA = await serverA();
    expect(await dichtePL(), "eigener Wert auf dem Server").toBe(meins);
    /* Befund (Ist-Verhalten, festgehalten, keine Wertung als richtig): Die Entscheidung gilt je KERNFELD (Betreiberentscheidung
       2026-11-18, 6.4 Option A) — `personen` ist EIN Feld für alle Personen. „Meins setzen“ schreibt daher das ganze Personal aus
       der eigenen Basis; die zwischenzeitliche Stammdatenänderung der Leitung an einer ANDEREN Person ist danach überschrieben.
       Das Fenster nennt nur „Stammdaten: Personal“. Eine feinere Wahl (je Person) wäre eine neue Produktentscheidung
       (docs/acc45/WP48-TEILSPEICHERUNG.md 7.12). Ändert sich das Verhalten, muss dieser Test bewusst angepasst werden. */
    expect(person(mA, "p1").nachname, "Befund: „Meins setzen“ ersetzt das ganze Kernfeld personen").toBe(lWert1);

    /* R — Rechte: Beschäftigte ändern die Zelle einer anderen Person. */
    const tMA = await anmeldenApi(U.basis, U.codes.mitarbeiter);
    const vorR = (await lesen(tL)).d.etag;
    const r = await teilPut(tMA, MANDANT_A, { zellen: [{ feld: "abweichungen", k: ZELLE_R, neu: "F" }] });
    expect(r.status, `Beschäftigte, fremde Zelle (${r.d.code || ""})`).toBe(403);
    const nachR = await lesen(tL);
    expect(nachR.d.etag, "nichts geschrieben").toBe(vorR);
    expect(betrieb(nachR, MANDANT_A).abweichungen[ZELLE_R]).toBeUndefined();

    /* T — Mandantentrennung: Leitung von Betrieb B. */
    const tLB = await anmeldenApi(U.basis, U.codes.leitungB);
    const gB = await lesen(tLB);
    expect(gB.status).toBe(200);
    expect(JSON.stringify(gB.d.bestand), "B sieht keinen Namen aus A").not.toMatch(/Testperson|Amselstab|Testhaus Amselweg/);
    expect(betrieb(gB, MANDANT_A), "B bekommt Betrieb A nicht").toBeUndefined();
    const vorT = await lesen(tL);
    expect((await teilPut(tLB, MANDANT_B, { zellen: [{ feld: "abweichungen", k: ZELLE_T, neu: "-" }] })).status, "B: eigene Zelle").toBe(200);
    expect(betrieb(await lesen(tLB), MANDANT_B).abweichungen[ZELLE_T]).toBe("-");
    const nachT = await lesen(tL);
    expect(betrieb(nachT, MANDANT_A).abweichungen[ZELLE_T], "A unberührt").toBeUndefined();
    expect(nachT.d.teile.versionen["kern:personen"], "Versionen von A unverändert").toBe(vorT.d.teile.versionen["kern:personen"]);

    expect(puts, "kein Voll-PUT auf dem Teilweg").toBe(0);
  });
});
