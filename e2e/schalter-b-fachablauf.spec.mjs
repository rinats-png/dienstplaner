/* Fachabläufe der fünf noch nicht produktiv geschalteten Funktionen, jeweils mit eingeschaltetem Schalter, auf dem Wegwerfserver
   (Loopback, erfundene Personen und Adressen, Mail nur an die lokale Attrappe):

     A  Alarm „anmeldebremse“ (CENTRIC_ALARM_ANMELDEBREMSE): Prüfung steht in /gesund und ist im Ruhezustand ok; nach einer Anmeldeflut
        aus vielen Herkünften an der Gesamtgrenze → Warnung (nie kritisch), öffentlich nur der Status, angemeldete Sitzungen laufen weiter
        (Projekt 1024x768, zuletzt: die Flut füllt die Gesamtgrenze der Anmeldung für fünf Minuten; die Telefonläufe stehen im Projekt 390x844, das zuerst läuft)
     S  Stempeln segmentweise (CENTRIC_STEMPEL_SEGMENTWEISE): Einstempeln/Ausstempeln über Oberfläche und API, Neuladen, Wiederholung mit
        derselben Kennung, Doppelstempel, Offline-Ereignis, Fremdstempel, gleichzeitige Stempel, Zusammenspiel mit dem Vollweg
     E  Erstleitung streng (CENTRIC_ERSTLEITUNG_STRENG): Erstanmeldecode legt die Leitungsperson an, Leitungscode ohne Person öffnet keinen
        Zugang, übrige Rollen und Zugänge mit Person unberührt
     M  Mailbestätigung (CENTRIC_MAILBESTAETIGUNG=angebot): Code per Mail, Einlösen, Fehlbedienung, Adresswechsel, Rechte, Oberfläche, Neuladen
     (Ablösebuch: im Wegwerfserver nicht gebunden — Nachweis über die Vitest-Prüfungen, siehe e2e/schalter-b-lauf.mjs)

   Nur über e2e/schalter-b-lauf.mjs unter werkzeug/isoliert.sh:

     werkzeug/isoliert.sh --zeit 900 --env E2E_PORT -- node e2e/schalter-b-lauf.mjs

   Ohne diese Umgebung: übersprungen. Zugangscodes werden nie ausgegeben.
   zeit-ok: Raumnamen und Wartezeiten nutzen die Wanduhr; die Tage der Daten rechnen nach der Abnahmeuhr. */
import { randomUUID } from "node:crypto";
import { test, expect } from "./hilfen.mjs";
import { BASIS, BETREIBER_VAR } from "./umgebung.mjs";
import { abnahmeHeute, versatzMs } from "./zeitbasis.mjs";
import { api, anmeldenApi, mandant, schreiben, testbetriebAnlegen, fehlerSammler, warteAufServer, sitzungOeffnen } from "./nutzerablauf-hilfen.mjs";
import { testbetriebBestand } from "../werkzeug/testbetriebe-bestand.mjs";
import { mailsAn, mailAn } from "./registrierung-postfach.mjs";

const POSTFACH = process.env.E2E_POSTFACH || "";
const AN = process.env.E2E_SCHALTER_B === "ja" && !!POSTFACH
  && ["CENTRIC_ALARM_ANMELDEBREMSE", "CENTRIC_STEMPEL_SEGMENTWEISE", "CENTRIC_ERSTLEITUNG_STRENG"].every((n) => process.env[n] === "true")
  && process.env.CENTRIC_MAILBESTAETIGUNG === "angebot";
const heute = abnahmeHeute();
const LEITUNG = "le-p01", PLANER = "le-p02", SCHICHT = "le-p03", BR = "le-p04", MA = "le-p05", MA2 = "le-p06";
let folge = 300;
const nurTisch = (testInfo) => test.skip(testInfo.project.name !== "1024x768", "nur 1024x768 (Server-Abläufe)");
const nurTelefon = (testInfo) => test.skip(testInfo.project.name !== "390x844", "nur 390x844");
const eintrag = (m, id) => (m.einstempeln || {})[`${id}|${heute}`];
/** Aufruf mit frei gewählter Herkunft (die Bremsen zählen je Herkunft). */
async function mit(pfad, { methode = "GET", rumpf, token, xff } = {}) {
  const a = await fetch(BASIS + pfad, { method: methode, headers: { "content-type": "application/json", origin: BASIS, ...(xff ? { "x-forwarded-for": xff } : {}),
    ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: methode === "GET" ? undefined : JSON.stringify(rumpf || {}) });
  return { status: a.status, ...(await a.json().catch(() => ({}))) };
}
/** /gesund?detail=1: nur direkt von der eigenen Maschine, ohne Weiterleitungskopf. */
const gesundDetail = async () => { const a = await fetch(`${BASIS}/gesund?detail=1`); return { status: a.status, ...(await a.json().catch(() => ({}))) }; };

test.describe.configure({ timeout: 300000 });
test.beforeEach(() => {
  test.skip(!AN, "nur über e2e/schalter-b-lauf.mjs (Schalter an, lokaler Mailweg)");
  test.skip(!versatzMs(), "braucht die feste Abnahmeuhr des eigenen Testservers");
});

/* ============================================================== S Stempeln */
test.describe.serial("S Stempeln segmentweise", () => {
  const S = {};
  const stempeln = (token, rumpf) => api("/api/stempeln", { methode: "POST", token, rumpf: { datum: heute, ...rumpf } });

  test("S0 Einrichtung", async ({}, testInfo) => {
    nurTisch(testInfo);
    const e = await testbetriebAnlegen("laden", "schalterb-stempel", { nurPersonen: [LEITUNG, PLANER, SCHICHT, MA, MA2] });
    S.codes = e.codes;
    S.t = {};
    for (const id of [LEITUNG, PLANER, SCHICHT, MA, MA2]) S.t[id] = await anmeldenApi(S.codes[id]);
  });

  test("S1 Einstempeln und Ausstempeln über die API, Leitung sieht es, Fremde bleiben unberührt, Neuladen behält es", async ({}, testInfo) => {
    nurTisch(testInfo);
    const id = randomUUID();
    const a = await stempeln(S.t[MA2], { art: "start", clientEventId: id });
    expect(a.status, JSON.stringify(a).slice(0, 300)).toBe(200);
    const m = await mandant(S.t[LEITUNG]);
    expect(eintrag(m, MA2), "Beginn steht am Server").toMatchObject({ start: expect.stringMatching(/^\d{2}:\d{2}$/) });
    expect(eintrag(m, MA2).ende, "noch kein Ende").toBeFalsy();
    expect(eintrag(m, MA), "andere Person bleibt ohne Stempel").toBeUndefined();
    /* Wiederholung nach verlorener Antwort: dieselbe Kennung, kein zweiter Stempel. */
    const w = await stempeln(S.t[MA2], { art: "start", clientEventId: id });
    expect(w.status, "Wiederholung mit derselben Kennung").toBe(200);
    expect(eintrag(await mandant(S.t[LEITUNG]), MA2).start, "Beginn unverändert").toBe(eintrag(m, MA2).start);
    /* Anderer Art unter derselben Kennung: Widerspruch. */
    const x = await stempeln(S.t[MA2], { art: "ende", clientEventId: id });
    expect(x.status, "dieselbe Kennung für eine andere Art").toBe(422);
    expect(x.code).toBe("STEMPEL_EREIGNIS_WIDERSPRUCH");
    /* Doppelstempel: zweites Einstempeln ohne Ende. */
    const d = await stempeln(S.t[MA2], { art: "start", clientEventId: randomUUID() });
    expect(d.status, "zweites Einstempeln ohne Ausstempeln").toBe(409);
    expect(eintrag(await mandant(S.t[LEITUNG]), MA2).start, "Beginn bleibt").toBe(eintrag(m, MA2).start);
    /* Ausstempeln. */
    const e = await stempeln(S.t[MA2], { art: "ende", clientEventId: randomUUID() });
    expect(e.status, JSON.stringify(e).slice(0, 300)).toBe(200);
    expect(eintrag(await mandant(S.t[MA2]), MA2), "Ende am Server, auch aus Sicht der Person selbst").toMatchObject({ ende: expect.stringMatching(/^\d{2}:\d{2}$/) });
    /* Nach dem Ende ist das Ausstempeln kein zweites Mal möglich. */
    const e2 = await stempeln(S.t[MA2], { art: "ende", clientEventId: randomUUID() });
    expect(e2.status, "zweites Ausstempeln").toBeGreaterThanOrEqual(400);
    /* Neue Sitzung (wie Neuladen): derselbe Stand. */
    const neu = await anmeldenApi(S.codes[MA2]);
    expect(eintrag(await mandant(neu), MA2), "nach neuer Anmeldung derselbe Eintrag").toMatchObject({ start: eintrag(m, MA2).start, ende: expect.any(String) });
  });

  test("S2 Rechte und Fehlerfälle am Server: ohne Anmeldung, ohne Person, falsche Angaben, fremde Person", async ({}, testInfo) => {
    nurTisch(testInfo);
    expect((await api("/api/stempeln", { methode: "POST", rumpf: { datum: heute, art: "start" } })).status, "ohne Anmeldung").toBe(401);
    const bt = await anmeldenApi(process.env[BETREIBER_VAR]);
    expect((await stempeln(bt, { art: "start" })).status, "Betreiber ohne Person").toBe(400);
    expect((await stempeln(S.t[SCHICHT], { art: "pause" })).status, "Art ungültig").toBe(400);
    expect((await stempeln(S.t[SCHICHT], { art: "start", clientEventId: "kein-uuid" })).status, "Kennung ungültig").toBe(400);
    expect(eintrag(await mandant(S.t[LEITUNG]), SCHICHT), "nach Fehlversuchen kein Stempel").toBeUndefined();
    /* Eine mitgesendete fremde Person wird ignoriert: gestempelt wird nur die angemeldete Person. */
    const f = await stempeln(S.t[SCHICHT], { art: "start", personId: MA, person: MA });
    expect(f.status, JSON.stringify(f).slice(0, 200)).toBe(200);
    const m = await mandant(S.t[LEITUNG]);
    expect(eintrag(m, MA), "fremde Person unberührt").toBeUndefined();
    expect(eintrag(m, SCHICHT), "eigener Stempel").toBeTruthy();
    /* Eine Beschäftigte sieht keine fremden Stempel. */
    expect(Object.keys((await mandant(S.t[MA2])).einstempeln || {}).filter((k) => !k.startsWith(`${MA2}|`)), "fremde Stempel nicht sichtbar").toEqual([]);
    /* Schreiben der Stempeltafel über den Vollweg ist keiner Beschäftigten erlaubt. */
    const g = await api("/api/bestand", { token: S.t[MA2] });
    const b = JSON.parse(JSON.stringify(g.bestand));
    b.mandanten[0].einstempeln = { ...(b.mandanten[0].einstempeln || {}), [`${MA}|${heute}`]: { start: "06:00", ende: "14:00" } };
    await api("/api/bestand", { methode: "PUT", token: S.t[MA2], rumpf: { bestand: b, etag: g.etag } });
    expect(eintrag(await mandant(S.t[LEITUNG]), MA), "Stempel einer anderen Person lässt sich nicht über den Vollweg setzen").toBeUndefined();
  });

  test("S3 Gleichzeitige Stempel mehrerer Personen gehen nicht verloren; Offline-Ereignis trägt die Markierung; Vollweg danach intakt", async ({}, testInfo) => {
    nurTisch(testInfo);
    const rs = await Promise.all([PLANER, LEITUNG].map((id) => stempeln(S.t[id], { art: "start", clientEventId: randomUUID() })));
    expect(rs.map((r) => r.status), JSON.stringify(rs).slice(0, 300)).toEqual([200, 200]);
    const m = await mandant(S.t[LEITUNG]);
    for (const id of [PLANER, LEITUNG, SCHICHT, MA2]) expect(eintrag(m, id), `Stempel von ${id} vorhanden`).toBeTruthy();
    /* Offline erfasstes Ausstempeln (Gerätezeit eine Minute vor dem Senden). */
    const jetzt = Date.now() + versatzMs();
    const o = await stempeln(S.t[PLANER], { art: "ende", clientEventId: randomUUID(), offline: true,
      erfasstAm: new Date(jetzt - 60000).toISOString(), gesendetAm: new Date(jetzt).toISOString() });
    expect(o.status, JSON.stringify(o).slice(0, 300)).toBe(200);
    const m2 = await mandant(S.t[LEITUNG]);
    expect(eintrag(m2, PLANER).ende, "Ende gesetzt").toBeTruthy();
    expect(JSON.stringify([eintrag(m2, PLANER), (m2.erfassung || {})[`${PLANER}|${heute}`]]), "Markierung OFFLINE_ERFASST").toContain("OFFLINE_ERFASST");
    /* Zusammenspiel: Die Leitung schreibt über den Vollweg; die Stempel bleiben, danach stempelt jemand weiter. */
    const vorher = JSON.stringify(["start", "ende"].map((f) => [PLANER, LEITUNG, SCHICHT, MA2].map((id) => (eintrag(m2, id) || {})[f])));
    await schreiben(S.t[LEITUNG], (mm) => { mm.aushang = [...(mm.aushang || []), { id: "au-schalter-b", titel: "Hinweis", text: "Test", wichtig: false }]; });
    const m3 = await mandant(S.t[LEITUNG]);
    expect(JSON.stringify(["start", "ende"].map((f) => [PLANER, LEITUNG, SCHICHT, MA2].map((id) => (eintrag(m3, id) || {})[f]))), "Stempel nach dem Vollweg unverändert").toBe(vorher);
    expect((m3.aushang || []).some((x) => x.id === "au-schalter-b"), "Vollweg hat gespeichert").toBe(true);
    const e = await stempeln(S.t[LEITUNG], { art: "ende", clientEventId: randomUUID() });
    expect(e.status, "Stempeln nach dem Vollweg").toBe(200);
    expect((await mandant(S.t[PLANER])).aushang.some((x) => x.id === "au-schalter-b"), "Aushang bleibt nach dem Stempel").toBe(true);
  });

  test("S4 Oberfläche am Telefon: Einstempeln, Neuladen, Ausstempeln, Neuladen; Leitung und Server sehen es", async ({ browser }, testInfo) => {
    nurTelefon(testInfo);
    const e = await testbetriebAnlegen("laden", "schalterb-stempel-ui", { nurPersonen: [LEITUNG, MA] });
    const lt = await anmeldenApi(e.codes[LEITUNG]);
    /* Plan und Freigabe durch die Leitung: Frühdienst heute für die Beschäftigte. */
    await schreiben(lt, (m) => {
      m.abweichungen = { ...(m.abweichungen || {}), [`${MA}|${heute}`]: "F" };
      m.freigaben = { ...(m.freigaben || {}), [heute.slice(0, 7)]: { stand: 1, zeit: "01.11.2026, 09:00:00", durch: "Zoe Steenbock" } };
    });
    const t = await sitzungOeffnen(browser, "390x844", e.codes[MA], ++folge, "10.88");
    const fehler = fehlerSammler(t.s);
    const held = () => t.s.getByRole("region", { name: "Dein Dienst heute" });
    const neuLaden = async () => { await t.s.reload({ waitUntil: "load" }); await t.s.waitForSelector(".m-tabs, .kopfleiste, .tc-kopf", { timeout: 30000 }); await t.s.waitForTimeout(1500); };
    await expect(held()).toContainText("Frühdienst");
    await held().getByRole("button", { name: "Einstempeln", exact: true }).click();
    await expect(held().getByText(/^Eingestempelt \d\d:\d\d/)).toBeVisible();
    await warteAufServer(lt, (m) => !!(eintrag(m, MA) || {}).start, true);
    await neuLaden();
    await expect(held().getByText(/^Eingestempelt \d\d:\d\d/), "nach dem Neuladen noch eingestempelt").toBeVisible();
    await held().getByRole("button", { name: "Ausstempeln", exact: true }).click();
    await expect(held().getByText("Dienst erfasst")).toBeVisible();
    await warteAufServer(lt, (m) => !!(eintrag(m, MA) || {}).ende, true);
    await neuLaden();
    await expect(held().getByText("Dienst erfasst"), "nach dem Neuladen erfasst").toBeVisible();
    expect(fehler, "keine Konsolen-, Seiten- oder Netzfehler").toEqual([]);
    await t.cx.close();
  });
});

/* ============================================================== E Erstleitung streng */
test.describe.serial("E Erstleitung streng", () => {
  const E = {};
  const zugaenge = (bt, bestand, eintraege) => api("/api/zugaenge", { methode: "POST", token: bt, rumpf: { bestand, eintraege } });

  test("E1 Erstanmeldecode: legt die Leitungsperson an, zweite Anmeldung dieselbe Person, kein zweiter Erstanmeldecode", async ({}, testInfo) => {
    nurTisch(testInfo);
    const bt = await anmeldenApi(process.env[BETREIBER_VAR]);
    const raum = `schalterb-erst-${Date.now().toString(36)}`;
    const inhalt = testbetriebBestand({ betriebe: ["laden"] });
    inhalt.mandanten[0].personen = [];
    const a = await api("/api/bestand-anlegen", { methode: "POST", token: bt, rumpf: { bestand: raum, inhalt } });
    expect(a.status, JSON.stringify(a).slice(0, 300)).toBe(200);
    const z = await zugaenge(bt, raum, [{ rolle: "leitung", personId: null, name: inhalt.mandanten[0].name }]);
    expect(z.status, JSON.stringify(z).slice(0, 300)).toBe(200);
    const code = z.zugaenge[0].code;
    const l = await api("/api/anmelden", { methode: "POST", rumpf: { zugangscode: code } });
    expect(l.status, JSON.stringify(l).slice(0, 300)).toBe(200);
    expect(l.token, "Sitzung entsteht erst mit der Person").toBeTruthy();
    const m = await mandant(l.token);
    expect(m.personen.map((p) => p.rolle), "genau eine Leitungsperson, serverseitig angelegt").toEqual(["leitung"]);
    const id = m.personen[0].id;
    /* Wieder anmelden: dieselbe Person, keine zweite. */
    const l2 = await api("/api/anmelden", { methode: "POST", rumpf: { zugangscode: code } });
    expect(l2.status).toBe(200);
    expect((await mandant(l2.token)).personen.map((p) => p.id), "dieselbe Person nach erneuter Anmeldung").toEqual([id]);
    /* Die Erstanmeldung ist festgelegt: ein neuer Erstanmeldecode wird nicht mehr ausgestellt, ein Code ohne Person ebenso wenig. */
    const z2 = await zugaenge(bt, raum, [{ rolle: "leitung", personId: null, name: "Zweiter Versuch" }]);
    E.zweiter = { status: z2.status, text: JSON.stringify(z2).slice(0, 200) };
    if (z2.status === 200) {
      const l3 = await api("/api/anmelden", { methode: "POST", rumpf: { zugangscode: z2.zugaenge[0].code } });
      expect(l3.status, "zweiter Leitungscode ohne Person öffnet keinen Zugang").toBe(403);
      expect(l3.token).toBeUndefined();
    } else expect(z2.status, "zweiter Erstanmeldecode wird abgewiesen").toBeGreaterThanOrEqual(400);
    expect((await mandant(l2.token)).personen.length, "keine zweite Person durch den zweiten Versuch").toBe(1);
  });

  test("E2 Betrieb mit Personen: Leitungscode ohne Person öffnet keinen Zugang; alle Zugänge mit Person und der Betriebsrat ohne Person laufen", async ({}, testInfo) => {
    nurTisch(testInfo);
    const e = await testbetriebAnlegen("laden", "schalterb-streng", { nurPersonen: [LEITUNG, PLANER, SCHICHT, MA], ohnePerson: ["betriebsrat", "leitung"] });
    E.e = e;
    for (const id of [LEITUNG, PLANER, SCHICHT, MA]) {
      const r = await api("/api/anmelden", { methode: "POST", rumpf: { zugangscode: e.codes[id] } });
      expect(r.status, `Zugang mit Person ${id}`).toBe(200);
      expect((await mandant(r.token)).personen.length, "Bestand unverändert").toBeGreaterThan(5);
    }
    const [brCode, leitCode] = e.codes.ohnePerson;
    const br = await api("/api/anmelden", { methode: "POST", rumpf: { zugangscode: brCode } });
    expect(br.status, "Betriebsrat ohne Person (gemeinsamer Zugang)").toBe(200);
    const lo = await api("/api/anmelden", { methode: "POST", rumpf: { zugangscode: leitCode } });
    expect(lo.status, "Leitungscode ohne Person").toBe(403);
    expect(lo.token, "keine Sitzung").toBeUndefined();
    expect(JSON.stringify(lo), "Absage nennt nichts Fremdes").not.toMatch(/beispiel\.invalid/);
    const m = await mandant(await anmeldenApi(e.codes[LEITUNG]));
    expect(m.personen.filter((p) => p.rolle === "leitung").length, "es entsteht keine zusätzliche Leitungsperson").toBe(1);
  });

  test("E3 Falsche und fremde Codes: gleiche Absage wie ohne den Schalter, keine Sitzung", async ({}, testInfo) => {
    nurTisch(testInfo);
    const r = await api("/api/anmelden", { methode: "POST", rumpf: { zugangscode: "AAAA-BBBB-CCCC" } });
    expect(r.status).toBe(401);
    expect(r.token).toBeUndefined();
  });
});

/* ============================================================== M Mailbestätigung */
test.describe.serial("M Mailbestätigung (angebot)", () => {
  const M = {};
  const stand = (id) => mit("/zustellung/mailbestaetigung", { token: M.t[id], xff: `10.89.0.${++folge % 250}` });
  const anfordern = (id) => mit("/zustellung/mailbestaetigung/anfordern", { methode: "POST", token: M.t[id], xff: `10.89.1.${++folge % 250}` });
  const einloesen = (id, code) => mit("/zustellung/mailbestaetigung/bestaetigen", { methode: "POST", token: M.t[id], rumpf: { code }, xff: `10.89.2.${++folge % 250}` });
  const adresse = (m, id) => m.personen.find((p) => p.id === id).email;
  const codeAus = (text) => (/Bestätigungscode:\s*([A-Z0-9-]+)/i.exec(text) || [])[1];

  test("M0 Einrichtung", async ({}, testInfo) => {
    nurTisch(testInfo);
    const e = await testbetriebAnlegen("laden", "schalterb-mail", { nurPersonen: [LEITUNG, PLANER, SCHICHT, BR, MA, MA2] });
    M.codes = e.codes;
    M.t = {};
    for (const id of [LEITUNG, PLANER, SCHICHT, BR, MA, MA2]) M.t[id] = await anmeldenApi(M.codes[id]);
    /* Das Postfach der Attrappe und die Tagesgrenze je Adresse gelten über alle Räume: eigene, eindeutige Adressen je Lauf. */
    M.lauf = Date.now().toString(36);   // zeit-ok: nur eindeutige Adresse
    await schreiben(M.t[LEITUNG], (m) => {
      m.personen.find((p) => p.id === SCHICHT).email = "";
      m.personen.find((p) => p.id === MA).email = `sb-ma-${M.lauf}@beispiel.invalid`;
      m.personen.find((p) => p.id === MA2).email = `sb-ma2-${M.lauf}@beispiel.invalid`;
    });
  });

  test("M1 Ohne Anmeldung kein Zugriff; Person ohne Adresse kann nichts anfordern", async ({}, testInfo) => {
    nurTisch(testInfo);
    expect((await mit("/zustellung/mailbestaetigung", { xff: "10.89.9.1" })).status, "Stand ohne Anmeldung").toBeGreaterThanOrEqual(401);
    expect((await mit("/zustellung/mailbestaetigung/anfordern", { methode: "POST", xff: "10.89.9.2" })).status, "Anfordern ohne Anmeldung").toBeGreaterThanOrEqual(401);
    expect((await stand(SCHICHT)), "Person ohne Adresse").toMatchObject({ status: 200, adresse: false, bestaetigt: false, modus: "angebot" });
    const a = await anfordern(SCHICHT);
    expect(a.status, "ohne Adresse kein Code").toBe(400);
    expect(a.grund).toBe("keineAdresse");
    expect((await mailsAn(POSTFACH, "")).length, "keine Mail ohne Adresse").toBe(0);
  });

  test("M2 Code anfordern, falscher Code, richtiger Code, Wiederverwendung, Doppelanforderung", async ({}, testInfo) => {
    nurTisch(testInfo);
    const mail = adresse(await mandant(M.t[MA]), MA);
    expect(await stand(MA), "vorher unbestätigt").toMatchObject({ status: 200, adresse: true, bestaetigt: false, ausstehend: false });
    const an = await anfordern(MA);
    expect(an.status, JSON.stringify(an).slice(0, 200)).toBe(200);
    expect(JSON.stringify(an), "Der Code steht nie in der Antwort").not.toMatch(/[A-Z0-9]{4}-[A-Z0-9]{4}-[A-Z0-9]{4}/);
    const text = await mailAn(POSTFACH, mail, 1);
    const code = codeAus(text);
    expect(code, "Code in der Mail").toBeTruthy();
    expect(text, "Inhalt fest: kein Name, kein Betrieb").not.toMatch(/Hartmann|Laden|Dienstplan Test/i);
    expect(await stand(MA), "angefordert, noch nicht bestätigt").toMatchObject({ adresse: true, bestaetigt: false, ausstehend: true });
    expect((await anfordern(MA)).status, "ein neuer Code frühestens nach einer Minute").toBe(429);
    expect((await mailsAn(POSTFACH, mail)).length, "keine zweite Mail").toBe(1);
    expect((await einloesen(MA, "AAAA-BBBB-CCCC")).status, "falscher Code").toBe(400);
    expect((await einloesen(MA, "")).status, "leerer Code").toBe(400);
    expect((await einloesen(MA2, code)).status, "der Code einer anderen Person gilt nicht").toBe(400);
    expect((await einloesen(PLANER, code)).status, "auch die Planung kann den Code nicht einlösen").toBe(400);
    expect((await einloesen(MA, code)).status, "richtiger Code").toBe(200);
    expect(await stand(MA), "bestätigt").toMatchObject({ adresse: true, bestaetigt: true, ausstehend: false });
    expect((await einloesen(MA, code)).status, "Code ist verbraucht").toBe(400);
    expect((await anfordern(MA)).status, "bestätigte Adresse braucht keinen neuen Code").toBe(409);
    /* Neue Sitzung (wie Neuladen): weiterhin bestätigt. */
    M.t[MA] = await anmeldenApi(M.codes[MA]);
    expect(await stand(MA)).toMatchObject({ bestaetigt: true });
    expect(await stand(MA2), "die andere Person bleibt unbestätigt").toMatchObject({ bestaetigt: false });
  });

  test("M3 Fünf falsche Eingaben verbrauchen den Code; die Bremse hält Codeanforderungen je Person in Grenzen", async ({}, testInfo) => {
    nurTisch(testInfo);
    const mail = adresse(await mandant(M.t[MA2]), MA2);
    expect((await anfordern(MA2)).status).toBe(200);
    const code = codeAus(await mailAn(POSTFACH, mail, 1));
    /* Der Fehlversuch aus M2 (Code einer anderen Person) zählt mit: Die Bremse „mailbestaetigen“ je Sitzung und der Code selbst (fünf Fehlversuche)
       setzen beide Grenzen — jede Antwort ist eine Absage, nie ein Erfolg. */
    for (let i = 0; i < 6; i++) expect([400, 429], `Fehlversuch ${i + 1}`).toContain((await einloesen(MA2, `ZZZZ-ZZZZ-ZZ${i}${i}`)).status);
    expect([400, 429], "nach den Fehlversuchen gilt der Code nicht mehr").toContain((await einloesen(MA2, code)).status);
    expect(await stand(MA2), "weiterhin unbestätigt").toMatchObject({ bestaetigt: false });
  });

  test("M4 Adresswechsel durch die Leitung macht die Bestätigung ungültig; Beschäftigte sieht die Quote nicht, Leitung schon", async ({}, testInfo) => {
    nurTisch(testInfo);
    const alt = adresse(await mandant(M.t[LEITUNG]), MA);
    await schreiben(M.t[LEITUNG], (m) => { m.personen.find((p) => p.id === MA).email = "neue.adresse@beispiel.invalid"; });
    expect(await stand(MA), "neue Adresse ist unbestätigt").toMatchObject({ adresse: true, bestaetigt: false });
    expect(alt).not.toBe("neue.adresse@beispiel.invalid");
    const l = await stand(LEITUNG);
    expect(l.quote, "Leitung sieht die Quote (nur Zähler)").toMatchObject({ mitAdresse: expect.any(Number), unbestaetigt: expect.any(Number) });
    expect(Object.keys(l.quote).sort(), "nur Zähler, keine Namen oder Adressen").toEqual(["mitAdresse", "unbestaetigt"]);
    expect((await stand(MA)).quote, "Beschäftigte sieht keine Quote").toBeUndefined();
    expect((await stand(BR)).quote, "Betriebsrat sieht keine Quote").toBeUndefined();
    /* Der Code geht an die gespeicherte Adresse, nie an eine in der Anfrage genannte (die Planung, eigene Adresse; die Bremse je Person hat bei MA
       schon gegriffen). */
    const neu = `sb-pl-${M.lauf}@beispiel.invalid`;
    await schreiben(M.t[LEITUNG], (m) => { m.personen.find((p) => p.id === PLANER).email = neu; });
    const an = await mit("/zustellung/mailbestaetigung/anfordern", { methode: "POST", token: M.t[PLANER], rumpf: { adresse: "fremd@beispiel.invalid", email: "fremd@beispiel.invalid" }, xff: "10.89.3.1" });
    expect(an.status, JSON.stringify(an).slice(0, 200)).toBe(200);
    expect(await mailAn(POSTFACH, neu, 1)).toBeTruthy();
    expect((await mailsAn(POSTFACH, "fremd@beispiel.invalid")).length, "nichts an eine in der Anfrage genannte Adresse").toBe(0);
  });

  test("M5 Oberfläche am Telefon: Code anfordern, einlösen, Neuladen zeigt „Adresse bestätigt.“", async ({ browser }, testInfo) => {
    nurTelefon(testInfo);
    const e = await testbetriebAnlegen("laden", "schalterb-mail-ui", { nurPersonen: [LEITUNG, MA] });
    const lt = await anmeldenApi(e.codes[LEITUNG]);
    const mail = `sb-ui-${Date.now().toString(36)}@beispiel.invalid`;   // zeit-ok: nur eindeutige Adresse
    await schreiben(lt, (m) => { m.personen.find((p) => p.id === MA).email = mail; });
    const t = await sitzungOeffnen(browser, "390x844", e.codes[MA], ++folge, "10.90");
    /* Der absichtlich falsche Code unten wird mit 400 beantwortet. */
    const fehler = fehlerSammler(t.s, [{ pfad: "POST /zustellung/mailbestaetigung/bestaetigen", status: 400 }]);
    await t.s.locator(".m-tabs button", { hasText: "Mehr" }).first().click();
    await t.s.getByRole("button", { name: /^Benachrichtigungen/ }).click();
    const senden = t.s.getByRole("button", { name: "Code per E-Mail senden" });
    await expect(senden).toBeVisible({ timeout: 15000 });
    await expect(t.s.getByText(/Noch nicht bestätigt/)).toBeVisible();
    await senden.click();
    await expect(t.s.getByText("Code verschickt. Er gilt 30 Minuten.")).toBeVisible();
    const code = codeAus(await mailAn(POSTFACH, mail, 1));
    expect(code).toBeTruthy();
    /* Falscher Code zuerst: verständliche Meldung, nichts bestätigt. */
    await t.s.getByLabel("Bestätigungscode").fill("AAAA-BBBB-CCCC");
    await t.s.getByRole("button", { name: "Bestätigen", exact: true }).click();
    await expect(t.s.getByText(/ungültig oder abgelaufen/)).toBeVisible();
    await t.s.getByLabel("Bestätigungscode").fill(code);
    await t.s.getByRole("button", { name: "Bestätigen", exact: true }).click();
    await expect(t.s.getByText("Adresse bestätigt.")).toBeVisible();
    await t.s.reload({ waitUntil: "load" });
    await t.s.waitForSelector(".m-tabs, .kopfleiste, .tc-kopf", { timeout: 30000 });
    await t.s.locator(".m-tabs button", { hasText: "Mehr" }).first().click();
    await t.s.getByRole("button", { name: /^Benachrichtigungen/ }).click();
    await expect(t.s.getByText("Adresse bestätigt."), "nach dem Neuladen weiterhin bestätigt").toBeVisible({ timeout: 20000 });
    expect(await t.s.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), "ohne Querscroll").toBeLessThanOrEqual(1);
    expect(fehler, "keine Konsolen-, Seiten- oder Netzfehler").toEqual([]);
    await t.cx.close();
  });
});

/* ============================================================== A Alarm Anmeldebremse (zuletzt) */
test.describe.serial("A Alarm anmeldebremse", () => {
  test("A1 Ruhezustand: die Prüfung steht in /gesund (nur Einzelheiten von der eigenen Maschine) und ist ok; öffentlich nur der Status", async ({}, testInfo) => {
    nurTisch(testInfo);
    const d = await gesundDetail();
    expect(d.status, JSON.stringify(d).slice(0, 300)).toBe(200);
    expect(d.pruefungen.anmeldebremse, "Prüfung vorhanden und ruhig").toMatchObject({ stufe: "ok", fensterMinuten: 15, abweisungenGesamt: 0, abweisungenEinloesenGesamt: 0 });
    /* Von außen (mit Weiterleitungskopf): keine Einzelheiten. */
    const a = await fetch(`${BASIS}/gesund?detail=1`, { headers: { "x-forwarded-for": "203.0.113.9" } });
    const o = await a.json();
    expect(Object.keys(o), "öffentlich nur der Status").toEqual(["status"]);
  });

  test("A2 Anmeldeflut aus vielen Herkünften → Warnung (nie kritisch); nur Zahlen; Sitzungen laufen weiter; einzelne Herkunft allein löst nichts aus", async ({}, testInfo) => {
    nurTisch(testInfo);
    test.setTimeout(280000);
    const e = await testbetriebAnlegen("laden", "schalterb-alarm", { nurPersonen: [LEITUNG, MA] });
    const lt = await anmeldenApi(e.codes[LEITUNG]);
    /* Eine einzelne Herkunft mit vielen Fehlversuchen sperrt nur sich selbst und löst den Alarm nicht aus. */
    const ein = [];
    for (let i = 0; i < 12; i++) ein.push((await mit("/api/anmelden", { methode: "POST", rumpf: { zugangscode: `EINZ-ELNE-H${String(i).padStart(3, "0")}` }, xff: "10.91.250.1" })).status);
    expect(ein.includes(429), "Die einzelne Herkunft wird gebremst").toBe(true);
    expect((await gesundDetail()).pruefungen.anmeldebremse.stufe, "eine Herkunft allein: kein Alarm").toBe("ok");
    /* Die Flut: viele Herkünfte, jede im freien Rahmen — zusammen über der Gesamtgrenze (400 je 5 Minuten). */
    const herkuenfte = Array.from({ length: 70 }, (_, i) => `10.92.${Math.floor(i / 250)}.${(i % 250) + 1}`);
    const stati = [];
    let weiter = 0;
    const arbeiter = async () => {
      while (weiter < herkuenfte.length) {
        const xff = herkuenfte[weiter++];
        for (let v = 0; v < 8; v++) stati.push((await mit("/api/anmelden", { methode: "POST", rumpf: { zugangscode: `FLUT-${String(v).padStart(4, "0")}-XXXX` }, xff })).status);
      }
    };
    await Promise.all(Array.from({ length: 16 }, arbeiter));
    expect(stati.every((s) => s === 401 || s === 429), "nur Absagen, keine Sitzung").toBe(true);
    expect(stati.includes(429), "an der Gesamtgrenze wird abgewiesen").toBe(true);
    /* /gesund zwischenspeichert zehn Sekunden. */
    await expect.poll(async () => (await gesundDetail()).pruefungen.anmeldebremse.stufe, { timeout: 40000, intervals: [2000] }).toBe("warnung");
    const w = await gesundDetail();
    expect(w.pruefungen.anmeldebremse.abweisungenGesamt, "Anzahl, keine Herkunft").toBeGreaterThanOrEqual(1);
    expect(Object.keys(w.pruefungen.anmeldebremse).sort(), "nur Zähler und Stufe").toEqual(["abweisungenEinloesenGesamt", "abweisungenGesamt", "fensterMinuten", "stufe"]);
    expect(w.pruefungen.anmeldebremse.stufe, "nie kritisch").not.toBe("kritisch");
    expect(JSON.stringify(w), "keine Herkunft und kein Code im Befund").not.toMatch(/10\.92\.|FLUT-/);
    const a = await fetch(`${BASIS}/gesund`);
    expect(a.status, "Dienst bleibt erreichbar (nur kritisch stört den Dienst)").toBe(200);
    expect(await a.json(), "öffentlich nur der Status").toEqual({ status: "warnung" });
    /* Die bereits angemeldete Leitung arbeitet weiter; die Bremse selbst ist unverändert (neue Anmeldungen werden gebremst). */
    expect((await api("/api/bestand", { token: lt })).status, "bestehende Sitzung läuft weiter").toBe(200);
    /* Die Bremse ist unverändert: ein Fehlversuch aus einer neuen Herkunft wird an der Gesamtgrenze abgewiesen, ein gültiger Code kommt durch
       (Betreiber und Beschäftigte werden von der Flut nicht ausgesperrt; schutz.mjs gueltigeDurchlassen). */
    expect((await mit("/api/anmelden", { methode: "POST", rumpf: { zugangscode: "NEUE-HERK-UNFT" }, xff: "10.93.0.2" })).status, "Fehlversuch während der Flut gebremst").toBe(429);
    const gueltig = await mit("/api/anmelden", { methode: "POST", rumpf: { zugangscode: e.codes[MA] }, xff: "10.93.0.1" });
    expect(gueltig.status, "gültiger Code kommt während der Flut durch").toBe(200);
    expect(gueltig.token).toBeTruthy();
  });
});
