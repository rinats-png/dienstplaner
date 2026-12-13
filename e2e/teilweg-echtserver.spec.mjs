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
     K  Unabhängige Änderungen im selben Kernfeld (Personal, B-TW1 behoben, docs/acc45/WP48-KONFLIKT-ARCHITEKTUR.md): Leitung ändert
        Stammdaten einer Person, die Planung (alter Stand) ihre Dichte → 409 TEILE_KONFLIKT vom Server, die Oberfläche führt je
        Person × Eigenschaft zusammen und sendet von selbst erneut → 200, KEIN Fenster; beide Änderungen auf dem Server.
     L  Fremde Anlage und Löschung einer Person während der eigenen Änderung: zusammengeführt, die fremde Löschung wird nicht
        zurückgeschrieben, die fremde Anlage bleibt.
     M  Echter Widerspruch derselben Person × Eigenschaft (eigene Farbstimmung, zweite Sitzung derselben Planung), dazu gleichzeitig
        eine Stammdatenänderung der Leitung: Fenster mit genau einer Frage „Anzeigeeinstellung von …: Farbstimmung“, kein „alles
        übernehmen“; „Meins setzen“ → eigener Wert gespeichert UND die Änderung der Leitung bleibt (vorher Befund B-TW1: überschrieben);
        zweite Runde „Fremdes übernehmen“ → Wert der anderen Sitzung bleibt, die Änderung der Leitung ebenso.
     R  Rechte: Beschäftigte ändern eine Zelle einer anderen Person → 403, nichts geschrieben.
     T  Mandantentrennung: Leitung von Betrieb B sieht keinen Namen aus A; ihr Teil-PUT ändert nur B (A: Zelle und Versionen gleich).
     E  Epochenwechsel: Die Leitung spielt eine Sicherung zurück, die Seite hält den alten Stand → 409 NEU_LADEN vom Server, Fenster
        „neu aufgesetzt“, nichts geschrieben; erst nach „Als Datei sichern“ und „Jetzt neu laden“ wieder 200.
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
  test("getrennte Änderungen ohne Fenster, Zusammenführung je Person × Eigenschaft, echter Widerspruch als Frage, Rechte und Mandantentrennung", async ({ page }, testInfo) => {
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
    /** Teil-PUTs der Seite (nach Index `vorher`), deren eigene Person `pl1` die Eigenschaft `prop` auf `wert` setzt. Gesucht wird nach
        dem Inhalt, nicht nach der Reihenfolge: ein anderer Schreibvorgang der Seite (z. B. Tourzustand nach der Anmeldung) zählt nicht. */
    const mitEigenem = (vorher, prop, wert) => teilAntworten.slice(vorher).filter((x) => {
      const w = x.rumpf && x.rumpf.kern && x.rumpf.kern.personen && x.rumpf.kern.personen.wert;
      return Array.isArray(w) && w.some((q) => q && q.id === "pl1" && q[prop] === wert); });
    /** Die erste Antwort auf einen solchen Teil-PUT. */
    const naechsteAntwort = async (vorher, wert, prop = "dichte") => {
      let treffer = null;
      await expect.poll(() => { treffer = mitEigenem(vorher, prop, wert)[0] || null; return !!treffer; },
        { timeout: 20000, message: `Teil-PUT der Seite mit ${prop} ${wert} beantwortet` }).toBe(true);
      return { status: treffer.status, code: treffer.code };
    };
    /** Zusammengeführt (B-TW1): erst 409 vom Server, dann von selbst derselbe eigene Wert mit 200. Gibt den Rumpf des 200 zurück.
        Geprüft wird der Anfang der Folge („409,200“, Präfix): ein späterer Schreibvorgang der Seite, der denselben eigenen Wert
        mitträgt, hängt hinten an und macht die Prüfung nicht rot; die ersten beiden Antworten bleiben genau 409 und 200. */
    const zusammengefuehrt = async (vorher, wert, prop = "dichte") => {
      await expect.poll(() => { const f = mitEigenem(vorher, prop, wert).map((x) => x.status).join(","); return f === "409,200" || f.startsWith("409,200,") ? "409,200" : f; },
        { timeout: 20000, message: `409, dann 200 mit ${prop} ${wert}` }).toBe("409,200");
      const [erst, dann] = mitEigenem(vorher, prop, wert);
      expect(erst.code).toBe("TEILE_KONFLIKT");
      return dann.rumpf;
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

    /* K — unabhängige Änderungen im Kernfeld Personal. Bis 2026-11-30 war das ein Fenster „Stammdaten: Personal“, und „Meins
       setzen“ überschrieb die Änderung der Leitung (Befund B-TW1, WP48-TEILSPEICHERUNG.md 7.12). Betreiberentscheidung 2026-11-30:
       Zusammenführung je Person × Eigenschaft (docs/acc45/WP48-KONFLIKT-ARCHITEKTUR.md). Erwartung deshalb bewusst umgestellt:
       409 vom Server, dann von selbst 200 mit beiden Änderungen, kein Fenster. */
    const lWert1 = `${person(mA, "p1").nachname}-K`;
    const neuP = (id, nachname) => ({ id, vorname: "Testperson", nachname, rolle: "mitarbeiter", eintritt: "2020-01-01", status: "aktiv",
      wochenstunden: 20, zugehoerigkeit: structuredClone(person(mA, "p1").zugehoerigkeit), qualifikationen: [] });
    /* Dazu legt die Leitung p7 an (für Schritt L). */
    const anK = await teilPut(tL, MANDANT_A, { kern: { personen: (l) => [...nachnameVon("p1", lWert1)(l), neuP("p7", "Lerchenstab")] } });
    expect(anK.status, `Leitung: Stammdaten und Anlage (${JSON.stringify(anK.d).slice(0, 300)})`).toBe(200);
    n = teilAntworten.length;
    const wertK = await dichteUmschalten();
    const rumpfK = await zusammengefuehrt(n, wertK);
    expect(person({ personen: rumpfK.kern.personen.wert }, "p1").nachname, "die zweite Sendung trägt die Änderung der Leitung").toBe(lWert1);
    await expect(fenster).toHaveCount(0);
    mA = await serverA();
    expect(await dichtePL(), "Dichte der Planung gespeichert").toBe(wertK);
    expect(person(mA, "p1").nachname, "Änderung der Leitung erhalten").toBe(lWert1);

    /* L — fremde Löschung (p7, die die Planung über K kennt) und fremde Anlage (p8) während der eigenen Änderung: die Löschung wird
       nicht zurückgeschrieben, die Anlage bleibt. (Personen ohne Rolle — die Seed-Personen p1…p6 — darf auch die Leitung nicht
       entfernen; p7/p8 tragen deshalb eine Rolle.) */
    expect(person(mA, "p7"), "p7 kam mit K zur Planung").toBeTruthy();
    const anL = await teilPut(tL, MANDANT_A, { kern: { personen: (l) => [...l.filter((p) => p.id !== "p7"), neuP("p8", "Meisenstab")] } });
    expect(anL.status, `Leitung: anlegen und entfernen (${JSON.stringify(anL.d).slice(0, 300)})`).toBe(200);
    n = teilAntworten.length;
    const wertL = await dichteUmschalten();
    const rumpfL = await zusammengefuehrt(n, wertL);
    expect(rumpfL.kern.personen.wert.map((p) => p.id), "fremd entfernte Person nicht zurückgeschrieben").not.toContain("p7");
    expect(rumpfL.kern.personen.wert.map((p) => p.id), "fremd angelegte Person bleibt").toContain("p8");
    await expect(fenster).toHaveCount(0);
    mA = await serverA();
    expect([person(mA, "p7"), person(mA, "p8") && person(mA, "p8").nachname, await dichtePL()]).toEqual([undefined, "Meisenstab", wertL]);

    /* M — echter Widerspruch derselben Person × Eigenschaft: die Planung ändert ihre Farbstimmung über eine zweite Sitzung (tPL, wie
       ein zweites Gerät) und im Browser verschieden; gleichzeitig ändert die Leitung Stammdaten. */
    const themaVon = (pid, wert) => (personen) => personen.map((p) => (p && p.id === pid ? { ...p, thema: wert } : p));
    const themaPL = async () => person(betrieb(await lesen(tPL), MANDANT_A), "pl1").thema;
    const themaTab = (name) => page.getByRole("tab", { name, exact: true });
    const speichern = fenster.getByRole("button", { name: "Entscheidungen speichern" });
    const lWert2 = `${lWert1}M`;
    expect((await teilPut(tPL, MANDANT_A, { kern: { personen: themaVon("pl1", "dunkel") } })).status, "zweites Gerät: Farbstimmung").toBe(200);
    expect((await teilPut(tL, MANDANT_A, { kern: { personen: nachnameVon("p1", lWert2) } })).status, "Leitung: Stammdaten erneut").toBe(200);
    n = teilAntworten.length;
    await expect(themaTab("Hell")).toHaveCount(1);
    await themaTab("Hell").click();
    expect(await naechsteAntwort(n, "hell", "thema"), "Konflikt vom Server").toEqual({ status: 409, code: "TEILE_KONFLIKT" });
    await expect(fenster).toBeVisible({ timeout: 20000 });
    await expect(fenster.getByRole("group"), "genau eine Frage: nur der echte Widerspruch").toHaveCount(1);
    const gruppeM = fenster.getByRole("group", { name: /^Anzeigeeinstellung von .+: Farbstimmung$/ });
    await expect(gruppeM).toBeVisible();
    await expect(gruppeM.getByText("Betrifft nur die Darstellung, keine Personaldaten.")).toBeVisible();
    await expect(fenster.getByRole("button", { name: /übernehmen/i }), "kein blindes „alles übernehmen“").toHaveCount(0);
    await expect(speichern).toBeDisabled();
    await gruppeM.getByRole("radio", { name: "Meins setzen: Hell" }).check();
    await expect(speichern).toBeEnabled();
    n = teilAntworten.length;
    await speichern.click();
    await expect(fenster).toBeHidden();
    expect(await naechsteAntwort(n, "hell", "thema"), "„Meins setzen“: angenommen").toEqual({ status: 200, code: null });
    mA = await serverA();
    expect(await themaPL(), "eigener Wert auf dem Server").toBe("hell");
    /* Umgekehrte Erwartung gegenüber dem Befund B-TW1 (vorher: toBe(lWert1), überschrieben): beabsichtigt, behoben. */
    expect(person(mA, "p1").nachname, "„Meins setzen“ überschreibt die gleichzeitige Änderung der Leitung NICHT").toBe(lWert2);

    /* M2 — derselbe Widerspruch, „Fremdes übernehmen“: der Wert der anderen Sitzung bleibt, die Leitung ebenso. */
    const lWert3 = `${lWert2}F`;
    expect((await teilPut(tPL, MANDANT_A, { kern: { personen: themaVon("pl1", "dunkel") } })).status).toBe(200);
    expect((await teilPut(tL, MANDANT_A, { kern: { personen: nachnameVon("p1", lWert3) } })).status).toBe(200);
    n = teilAntworten.length;
    await themaTab("Wie das Gerät").click();
    expect(await naechsteAntwort(n, "auto", "thema"), "Konflikt vom Server").toEqual({ status: 409, code: "TEILE_KONFLIKT" });
    await expect(fenster).toBeVisible({ timeout: 20000 });
    await gruppeM.getByRole("radio", { name: "Fremdes übernehmen: Dunkel" }).check();
    await speichern.click();
    await expect(fenster).toBeHidden();
    await expect.poll(async () => (await themaPL()), { timeout: 10000 }).toBe("dunkel");
    mA = await serverA();
    expect(person(mA, "p1").nachname, "Leitung erhalten").toBe(lWert3);
    expect(mitEigenem(n, "thema", "auto").filter((x) => x.status === 200), "verworfener eigener Wert nie geschrieben").toEqual([]);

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

    /* E — Epochenwechsel (WP48-TEILSPEICHERUNG.md 7.12 „Epochenwechsel/NEU_LADEN im Browser nur gestellt“): Die Leitung spielt über die
       Schnittstelle eine Sicherung zurück, während die Seite der Planung noch den alten Stand hält. Die nächste Änderung der Seite
       bekommt vom echten Server 409 NEU_LADEN; die Seite zeigt „neu aufgesetzt“, sendet keinen Voll-PUT und schreibt nichts in den
       zurückgespielten Stand. Erst nach „Als Datei sichern“ und „Jetzt neu laden“ wird wieder gespeichert (200). */
    const epocheVor = (await lesen(tPL)).d.teile.epoche;
    const sich = await api(U.basis, "/api/sicherung", { methode: "POST", token: tL, rumpf: {} });
    expect(sich.status, `Leitung: Sicherung anlegen (${JSON.stringify(sich.d).slice(0, 200)})`).toBe(200);
    const w = await api(U.basis, "/api/wiederherstellen", { methode: "POST", token: tL,
      rumpf: { marke: sich.d.marke, etag: (await lesen(tL)).d.etag } });
    expect(w.status, `Leitung: zurückspielen (${JSON.stringify(w.d).slice(0, 300)})`).toBe(200);
    const nachW = await lesen(tPL);
    expect(nachW.d.teile.epoche, "Wiederherstellen setzt eine neue Epoche").not.toBe(epocheVor);
    const dichteW = person(betrieb(nachW, MANDANT_A), "pl1").dichte;
    n = teilAntworten.length;
    const wertE = await dichteUmschalten();
    expect(await naechsteAntwort(n, wertE), "alter Stand nach dem Zurückspielen").toEqual({ status: 409, code: "NEU_LADEN" });
    const fensterE = page.getByRole("dialog", { name: "Der gespeicherte Stand wurde neu aufgesetzt" });
    await expect(fensterE).toBeVisible({ timeout: 20000 });
    await expect(fensterE.getByRole("button", { name: "Jetzt neu laden" }), "erst sichern, dann neu laden").toHaveCount(0);
    const nachE = await lesen(tPL);
    expect(nachE.d.etag, "nichts in den zurückgespielten Stand geschrieben").toBe(nachW.d.etag);
    expect(person(betrieb(nachE, MANDANT_A), "pl1").dichte).toBe(dichteW);
    expect(mitEigenem(n, "dichte", wertE).filter((x) => x.status !== 409), "keine weitere Sendung mit dem alten Stand").toEqual([]);
    const datei = page.waitForEvent("download");
    await fensterE.getByRole("button", { name: "Als Datei sichern" }).click();
    await datei;
    /* Auf das Ladeereignis DIESES Neuladens warten: waitForLoadState wäre für die noch stehende alte Seite sofort erfüllt. */
    const neuGeladen = page.waitForEvent("load");
    await fensterE.getByRole("button", { name: "Jetzt neu laden" }).click();
    await neuGeladen;
    const anmeldeKnopf = page.getByRole("button", { name: /^Anmelden$/ });
    await expect(anmeldeKnopf.or(page.locator(".m-tabs, .kopfleiste")).first(), "Seite gerendert").toBeVisible({ timeout: 30000 });
    if (await anmeldeKnopf.count()) await anmeldenMitCode(page, U.codes.planer);
    await geheZu(page, "Einstellungen");
    await expect(fensterE).toHaveCount(0);
    n = teilAntworten.length;
    const wertE2 = await dichteUmschalten();
    expect(await naechsteAntwort(n, wertE2), "nach dem Neuladen: neue Epoche, gespeichert").toEqual({ status: 200, code: null });
    expect(await dichtePL()).toBe(wertE2);

    expect(puts, "kein Voll-PUT auf dem Teilweg").toBe(0);
  });
});
