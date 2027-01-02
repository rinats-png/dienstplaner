/* Funktionsnachweise der vier produktiv aktiven Schalterfunktionen, mit Anmeldung, auf dem Wegwerfserver (Loopback) mit erfundenen Testkonten:

     F1  Löschlauf je Kategorie, Vorschau (CENTRIC_LOESCHWEG_KONTROLLIERT, CENTRIC_LOESCHBUCH): Vorschau je Kategorie löscht nichts, nur die
         Leitung darf, Fehlerfälle, ohne passende Vorschau-Freigabe kein Löschen; danach bestätigte Ausführung je Kategorie in eigenem Raum
     F2  Anträge segmentweise (CENTRIC_ANTRAG_SEGMENTWEISE): Antrag stellen (Oberfläche, Teilweg mit Einträgen), genehmigen und ablehnen,
         Rückmeldung an die Beschäftigte, Historie, Rechte und Fehlerfälle über den Teilweg, Telefon 390 x 844
     F3  Stapeleinladung (CENTRIC_EINLADUNG_STAPEL): Vorschau, Senden nur an bestätigte Adressen, Fehlerübersicht „adresse-unbestaetigt“,
         Rechte; Mail nur an die lokale Attrappe (nichts verlässt den Rechner)
     F4  Demo-Registrierung (CENTRIC_DEMO_REGISTRIERUNG, CENTRIC_PUBLIC_REGISTRATION): Formular, Bestätigung, Passwort, Anmeldung, Demo-Betrieb
         mit Branche, Missbrauchsschutz (Honigtopf, Marke, Bremse), Fehlerfälle. FREIGEGEBENER_STAND bleibt null.

   Nur über e2e/schalterfunktionen-lauf.mjs unter werkzeug/isoliert.sh (Schalter, lokaler SMTP-Empfänger, feste Abnahmeuhr):

     werkzeug/isoliert.sh --zeit 900 --env E2E_PORT -- node e2e/schalterfunktionen-lauf.mjs

   Ohne diese Umgebung: übersprungen. Erfundene Personen und Adressen (beispiel.invalid, example.org); Zugangscodes werden nie ausgegeben.
   zeit-ok: Raumnamen und Wartezeiten der Zeitmarke nutzen die Wanduhr; die Tage der Daten rechnen nach der Abnahmeuhr. */
import { test, expect, geheZu } from "./hilfen.mjs";
import { BASIS, BETREIBER_VAR } from "./umgebung.mjs";
import { produktivAn } from "./produktiv-schalter.mjs";
import { abnahmeHeute, tagPlus, versatzMs, uhrVersetzen } from "./zeitbasis.mjs";
import { api, anmeldenApi, mandant, fehlerSammler, ohneQuerscrollen, sitzungOeffnen } from "./nutzerablauf-hilfen.mjs";
import { testbetriebBestand, TESTBETRIEBE_PERSONEN } from "../werkzeug/testbetriebe-bestand.mjs";
import { mailsAn, mailAn, tokenAusMail } from "./registrierung-postfach.mjs";
import { DEMO_STAND, DEMO_PFLICHT } from "../src/lib/demo-rechtstexte.js";

const POSTFACH = process.env.E2E_POSTFACH || "";
const AN = process.env.E2E_SCHALTERFUNKTIONEN === "ja" && !!POSTFACH && process.env.CENTRIC_ANTRAG_SEGMENTWEISE === "true";
const heute = abnahmeHeute();
const tag = (n) => tagPlus(heute, n);
const LEITUNG = "le-p01", PLANUNG = "le-p02", SCHICHT = "le-p03", BR = "le-p04", A = "le-p05", B = "le-p06";
const GUT = "Nordwind und Sonne 1846";
const HEX32 = /^[0-9a-f]{32}$/;
let folge = 0;
let rn = 0;

/** Wie testbetriebAnlegen (nutzerablauf-hilfen.mjs), aber mit Änderung am Bestand vor der Anlage und Auswahl der Zugänge. */
async function raumAnlegen(praefix, { aendern, zugang } = {}) {
  const bcode = process.env[BETREIBER_VAR];
  if (!bcode) throw new Error("Kein Betreibercode (global-setup.mjs gelaufen?)");
  const bt = await anmeldenApi(bcode);
  const raum = `${praefix}-${Date.now().toString(36)}${++rn}`;      // zeit-ok: nur eindeutiger Raumname
  const inhalt = testbetriebBestand({ betriebe: ["laden"] });
  if (aendern) aendern(inhalt.mandanten[0]);
  const a = await api("/api/bestand-anlegen", { methode: "POST", token: bt, rumpf: { bestand: raum, inhalt } });
  if (a.status !== 200) throw new Error(`Raum ${praefix}: ${a.status} ${a.fehler || ""} ${a.text || ""}`);
  const personen = TESTBETRIEBE_PERSONEN.filter((p) => p.betrieb === "laden" && (!zugang || zugang.includes(p.personId)));
  const z = await api("/api/zugaenge", { methode: "POST", token: bt, rumpf: { bestand: raum, eintraege: personen.map((p) => ({ rolle: p.rolle, personId: p.personId, name: inhalt.mandanten[0].name })) } });
  if (z.status !== 200) throw new Error(`Zugänge: ${z.status} ${z.fehler || ""}`);
  const codes = {}, token = {};
  personen.forEach((p, i) => { codes[p.personId] = z.zugaenge[i].code; });
  for (const id of Object.keys(codes)) token[id] = await anmeldenApi(codes[id]);
  return { raum, codes, token, bt };
}
const nurTisch = (testInfo) => test.skip(testInfo.project.name !== "1024x768", "nur 1024x768 (Server-Abläufe; das Telefon öffnet der Test selbst)");

/** Roher Aufruf mit Herkunftskopf und Origin (Registrierung: zustandsändernd, Herkunft zählt für die Bremsen). */
async function roh(pfad, { methode = "POST", rumpf, xff, token } = {}) {
  const a = await fetch(BASIS + pfad, { method: methode, headers: { "content-type": "application/json", origin: BASIS, "x-forwarded-for": xff,
    ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: methode === "GET" ? undefined : JSON.stringify(rumpf || {}) });
  return { status: a.status, ...(await a.json().catch(() => ({}))) };
}

test.describe.configure({ timeout: 300000 });
test.beforeEach(() => {
  test.skip(!AN, "nur über e2e/schalterfunktionen-lauf.mjs (Schalter an, lokaler Mailweg)");
  test.skip(!produktivAn(), "Schalter der produktiven Funktionen nicht gesetzt");
  test.skip(!versatzMs(), "braucht die feste Abnahmeuhr des eigenen Testservers");
});

/* ======================================================================== F1 */
test.describe.serial("F1 Löschlauf je Kategorie: Vorschau", () => {
  const L = {};
  /** Die Bremse des Löschlaufs (10 je Minute und Person) bleibt an; bei 429 wartet der Aufruf das Fenster ab und fragt noch einmal. */
  const lauf = async (token, rumpf) => {
    let a = await api("/api/loeschlauf", { methode: "POST", token, rumpf });
    for (let i = 0; i < 2 && a.status === 429; i++) { await new Promise((r) => setTimeout(r, 62000)); a = await api("/api/loeschlauf", { methode: "POST", token, rumpf }); }   // zeit-ok: Bremsfenster
    return a;
  };
  const stand = async (token) => { const g = await api("/api/bestand", { token }); return JSON.stringify({ e: g.etag, m: g.bestand.mandanten[0] }); };
  const alt = (m) => Object.keys(m.abweichungen || {}).filter((k) => k.endsWith(tag(-1000)) || k.endsWith(tag(-900)));

  test("F1.0 Einrichtung: Betrieb mit fälligen Altdaten (Plan, ausgeschiedene Person, Abwesenheitsgrund)", async ({}, testInfo) => {
    nurTisch(testInfo);
    const aendern = (m) => {
      const d = m.dienstarten[0].id;
      m.abweichungen = { ...(m.abweichungen || {}), [`${A}|${tag(-1000)}`]: d, [`${A}|${tag(-900)}`]: d };
      m.abwesenheiten = [...(m.abwesenheiten || []), { id: "ab-alt", personId: A, von: tag(-400), bis: tag(-398), art: "krank", grund: "Synthetischer Grund" }];
      const ex = JSON.parse(JSON.stringify(m.personen.find((p) => p.id === B)));
      Object.assign(ex, { id: "le-x1", vorname: "Erika", nachname: "Ausgeschieden", rolle: "mitarbeiter", eintritt: tag(-3600), austritt: tag(-3000),
        zugehoerigkeit: [{ ab: tag(-3600), einheitId: ex.zugehoerigkeit[0].einheitId }], email: "erika.ausgeschieden@beispiel.invalid" });
      m.personen = [...m.personen, ex];
    };
    L.r = await raumAnlegen("loesch", { aendern });
    const g = await api("/api/bestand", { token: L.r.token[LEITUNG] });
    expect(g.status, "Raum frei trotz Löschbuch-Tor").toBe(200);
    expect(g.loeschlaufKategorien, "Fähigkeit nur für die Leitung").toBe(true);
    expect((await api("/api/bestand", { token: L.r.token[PLANUNG] })).loeschlaufKategorien).toBeUndefined();
    expect(alt(g.bestand.mandanten[0]).length).toBe(2);
    L.vorher = await stand(L.r.token[LEITUNG]);
  });

  test("F1.1 Vorschau gesamt und je Kategorie: stimmige Zahlen, Kennung je Auswahl, nichts gelöscht", async ({}, testInfo) => {
    nurTisch(testInfo);
    const t = L.r.token[LEITUNG];
    const alle = await lauf(t, { vorschau: true });
    expect(alle, JSON.stringify(alle).slice(0, 300)).toMatchObject({ status: 200, ok: true, ausgefuehrt: false, faellig: true });
    expect(alle.kennung).toMatch(HEX32);
    expect(alle.zahlen && typeof alle.zahlen).toBe("object");
    expect(alle.personen.map((p) => p.id || p.name).join(" ")).toMatch(/le-x1|Ausgeschieden/);
    const nochmal = await lauf(t, { vorschau: true });
    expect(nochmal.kennung, "gleiche Vorschau, gleiche Kennung").toBe(alle.kennung);
    const kennungen = new Set([alle.kennung]);
    for (const k of ["plan", "stamm", "grund"]) {
      const v = await lauf(t, { vorschau: true, kategorien: [k] });
      expect(v, `Kategorie ${k}: ${JSON.stringify(v).slice(0, 300)}`).toMatchObject({ status: 200, ok: true, ausgefuehrt: false, gewaehlt: [k] });
      if (v.faellig) { expect(v.kennung).toMatch(HEX32); kennungen.add(v.kennung); }
    }
    expect(kennungen.size, "jede Auswahl hat ihre eigene Kennung").toBeGreaterThan(2);
    const zwei = await lauf(t, { vorschau: true, kategorien: ["plan", "grund"] });
    expect(zwei).toMatchObject({ status: 200, gewaehlt: ["plan", "grund"] });
    expect(await stand(t), "die Vorschau hat nichts geändert (Stand, ETag, Plan, Personen, Gründe)").toBe(L.vorher);
  });

  test("F1.2 Rechte: nur die Leitung; Planung, Schichtführung, Betriebsrat, Beschäftigte und ohne Anmeldung nicht", async ({}, testInfo) => {
    nurTisch(testInfo);
    for (const p of [PLANUNG, SCHICHT, BR, A, B]) {
      const r = await lauf(L.r.token[p], { vorschau: true });
      expect(r.status, `${p}`).toBe(403);
      expect(r.ausgefuehrt).toBeUndefined();
    }
    expect((await lauf(undefined, { vorschau: true })).status, "ohne Anmeldung").toBe(401);
    expect(await stand(L.r.token[LEITUNG]), "nichts geändert").toBe(L.vorher);
  });

  test("F1.3 Fehlerfälle und Freigabe: ohne passende Vorschau-Kennung wird nichts gelöscht", async ({}, testInfo) => {
    nurTisch(testInfo);
    const t = L.r.token[LEITUNG];
    const ungueltig = [
      {}, { vorschau: false }, { vorschau: true, bestaetigt: "0".repeat(32) }, { bestaetigt: "keine-kennung" }, { vorschau: true, x: 1 },
      { vorschau: true, kategorien: [] }, { vorschau: true, kategorien: ["unbekannt"] }, { vorschau: true, kategorien: ["plan", "plan"] },
      { vorschau: true, kategorien: "plan" }, { bestaetigt: "A".repeat(32) },
    ];
    for (const r of ungueltig) {
      const a = await lauf(t, r);
      expect(a.status, JSON.stringify(r)).toBe(422);
      expect(a.code).toBe("LOESCHLAUF_UNGUELTIG");
    }
    /* Formal gültig, aber keine Vorschau mit dieser Kennung: nichts gelöscht, Konflikt. */
    for (const kat of [undefined, ["plan"], ["stamm"], ["grund"]]) {
      const a = await lauf(t, { bestaetigt: "0123456789abcdef0123456789abcdef", ...(kat ? { kategorien: kat } : {}) });
      expect(a.status, `${kat}`).toBe(409);
      expect(a.code).toBe("LOESCHLAUF_VORSCHAU_VERALTET");
    }
    /* Kennung einer anderen Auswahl gilt nicht für diese. */
    const vPlan = await lauf(t, { vorschau: true, kategorien: ["plan"] });
    const vStamm = await lauf(t, { vorschau: true, kategorien: ["stamm"] });
    expect(vPlan.kennung).not.toBe(vStamm.kennung);
    const falsch = await lauf(t, { bestaetigt: vPlan.kennung, kategorien: ["stamm"] });
    expect(falsch.status).toBe(409);
    expect(await stand(t), "kein Löschen ohne Freigabe").toBe(L.vorher);
    expect((await api("/api/bestand", { token: t })).status, "Löschbuch-Tor: Raum bleibt frei").toBe(200);
  });

  test("F1.4 nichts fällig: ein Betrieb ohne Altdaten meldet es und löscht nichts", async ({}, testInfo) => {
    nurTisch(testInfo);
    const r = await raumAnlegen("loesch-leer", { zugang: [LEITUNG] });
    const v = await lauf(r.token[LEITUNG], { vorschau: true });
    expect(v, JSON.stringify(v).slice(0, 300)).toMatchObject({ status: 200, ok: true, ausgefuehrt: false, faellig: false });
    expect(v.kennung).toBeUndefined();
    const v2 = await lauf(r.token[LEITUNG], { vorschau: true, kategorien: ["plan"] });
    expect(v2).toMatchObject({ status: 200, faellig: false });
  });

  test("F1.5 bestätigte Ausführung je Kategorie (eigener Raum): nur die gewählte Kategorie, Wiederholung ohne Wirkung", async ({}, testInfo) => {
    nurTisch(testInfo);
    const aendern = (m) => {
      const d = m.dienstarten[0].id;
      m.abweichungen = { ...(m.abweichungen || {}), [`${A}|${tag(-1000)}`]: d };
      m.abwesenheiten = [...(m.abwesenheiten || []), { id: "ab-alt", personId: A, von: tag(-400), bis: tag(-398), art: "krank", grund: "Synthetischer Grund" }];
      const ex = JSON.parse(JSON.stringify(m.personen.find((p) => p.id === B)));
      Object.assign(ex, { id: "le-x1", vorname: "Erika", nachname: "Ausgeschieden", rolle: "mitarbeiter", eintritt: tag(-3600), austritt: tag(-3000),
        zugehoerigkeit: [{ ab: tag(-3600), einheitId: ex.zugehoerigkeit[0].einheitId }], email: "erika.ausgeschieden@beispiel.invalid" });
      m.personen = [...m.personen, ex];
    };
    const r = await raumAnlegen("loesch-lauf", { aendern, zugang: [LEITUNG] });
    const t = r.token[LEITUNG];
    const m0 = await mandant(t);
    expect(alt(m0).length).toBe(1);
    const v = await lauf(t, { vorschau: true, kategorien: ["plan"] });
    expect(v.faellig, JSON.stringify(v).slice(0, 300)).toBe(true);
    const ok = await lauf(t, { bestaetigt: v.kennung, kategorien: ["plan"] });
    expect(ok, JSON.stringify(ok).slice(0, 400)).toMatchObject({ status: 200, ok: true, ausgefuehrt: true });
    const m1 = await mandant(t);
    expect(alt(m1), "Plandaten dieser Kategorie sind gelöscht").toEqual([]);
    expect(m1.personen.find((p) => p.id === "le-x1").nachname, "Stammdaten (andere Kategorie) bleiben").toBe("Ausgeschieden");
    expect(m1.abwesenheiten.some((a) => a.id === "ab-alt" && a.grund === "Synthetischer Grund"), "Abwesenheitsgrund (andere Kategorie) bleibt").toBe(true);
    const nochmal = await lauf(t, { bestaetigt: v.kennung, kategorien: ["plan"] });
    expect(nochmal.ausgefuehrt, "dieselbe Bestätigung löscht nichts ein zweites Mal").not.toBe(true);
    expect((await mandant(t)).abweichungen && alt(await mandant(t))).toEqual([]);
    /* Zweite Kategorie, eigene Vorschau. */
    const vs = await lauf(t, { vorschau: true, kategorien: ["stamm"] });
    expect(vs.faellig).toBe(true);
    expect(await lauf(t, { bestaetigt: vs.kennung, kategorien: ["stamm"] })).toMatchObject({ status: 200, ausgefuehrt: true });
    const m2 = await mandant(t);
    expect(m2.personen.find((p) => p.id === "le-x1").nachname, "ausgeschiedene Person anonymisiert").not.toBe("Ausgeschieden");
    expect(m2.abwesenheiten.some((a) => a.id === "ab-alt" && a.grund === "Synthetischer Grund"), "Grund (dritte Kategorie) bleibt").toBe(true);
    expect((await api("/api/bestand", { token: t })).status, "Löschbuch-Tor: Raum bleibt nach dem Löschen frei").toBe(200);
  });
});

/* ======================================================================== F2 */
test.describe.serial("F2 Anträge segmentweise", () => {
  const C = {};
  const VON1 = "2027-03-08", BIS1 = "2027-03-10", VON2 = "2027-03-22", BIS2 = "2027-03-24";
  /** Merkt jede Anfrage der Seite an den Teilweg. */
  const teileMerken = (s) => { const l = []; l.pfade = []; s.on("request", (r) => { if (r.method() === "GET") return; const p = new URL(r.url()).pathname; l.pfade.push(`${r.method()} ${p}`); if (r.method() === "POST" && p === "/api/bestand/teile") l.push(JSON.parse(r.postData() || "{}")); }); return l; };
  const antraege = async (t, p) => ((await mandant(t)).anfragen || []).filter((x) => x.typ === "abwesenheit" && x.personId === p);

  test("F2.0 Einrichtung und Fähigkeit: der Server meldet die Einträge je Kennung", async () => {
    C.r = await raumAnlegen("antrag", { zugang: [LEITUNG, PLANUNG, BR, A, B] });
    const g = await api("/api/bestand", { token: C.r.token[B] });
    expect(g.teile, "Teilweg für Beschäftigte").toBeTruthy();
    expect(g.teile.eintraege).toEqual(["anfragen"]);
    expect((await api("/api/bestand", { token: C.r.token[LEITUNG] })).teile.eintraege).toEqual(["anfragen"]);
    C.fmt = g.teile.format; C.epoche = g.teile.epoche;
  });

  test("F2.1 Beschäftigte stellt einen Antrag (Teilweg mit Eintrag), Leitung genehmigt mit Anmerkung, Rückmeldung sichtbar", async ({ browser }, testInfo) => {
    const projekt = testInfo.project.name;
    const offen = [];
    try {
      /* Erste Anmeldung: der Betrieb wird auf den aktuellen Stand gehoben und gespeichert (Voll-PUT, kein Teilweg nach einer Migration). */
      const warm = await sitzungOeffnen(browser, projekt, C.r.codes[B], ++folge, "10.81"); await warm.cx.close();
      const b = await sitzungOeffnen(browser, projekt, C.r.codes[B], ++folge, "10.81"); offen.push(b.cx);
      const fehlerB = fehlerSammler(b.s);
      const teile = teileMerken(b.s);
      await geheZu(b.s, "Anliegen");
      await b.s.getByRole("button", { name: "Frei beantragen", exact: true }).first().click();
      const blatt = b.s.getByRole("dialog").first();
      await blatt.getByLabel("Art").selectOption({ label: "Urlaub" });
      await blatt.getByLabel("Von").fill(VON1);
      await blatt.getByLabel("Bis").fill(BIS1);
      await blatt.getByLabel("Anmerkung").fill("Familienbesuch");
      await expect(blatt.getByText("Was dieser Antrag bewirkt")).toBeVisible();
      await ohneQuerscrollen(b.s, "Antrag stellen");
      await blatt.getByRole("button", { name: "Antrag stellen" }).click();
      await expect.poll(async () => (await antraege(C.r.token[LEITUNG], B)).length, { timeout: 20000 }).toBe(1);
      const a1 = (await antraege(C.r.token[LEITUNG], B))[0];
      expect(a1).toMatchObject({ art: "urlaub", von: VON1, bis: BIS1, status: "offen" });
      /* Welchen Weg die Oberfläche nimmt, wird vermerkt (der Teilweg selbst ist in F2.3 über die API belegt). */
      const mitEintrag = teile.filter((x) => x.eintraege && x.eintraege.anfragen);
      testInfo.annotations.push({ type: "antrag-weg", description: mitEintrag.length ? "Teilweg mit Eintrag" : `Voll-PUT (${[...new Set(teile.pfade)].join(", ")})` });
      /* L-01: Der Antrag geht über den Teilweg (Ursache des früheren Voll-PUT: der lokale Protokolleintrag der Oberfläche, teilkonflikt.js). */
      expect(mitEintrag.length, `Antrag über den Teilweg, nicht per Voll-PUT (${[...new Set(teile.pfade)].join(", ")})`).toBeGreaterThan(0);
      expect(teile.pfade, "kein Voll-PUT beim Antrag").not.toContain("PUT /api/bestand");
      expect(mitEintrag[0].eintraege.anfragen[0]).toMatchObject({ id: a1.id, alt: null });
      expect(teile.every((x) => !(x.kern && x.kern.anfragen)), "nie die ganze Liste über den Teilweg").toBe(true);
      C.a1 = a1;

      const l = await sitzungOeffnen(browser, projekt, C.r.codes[LEITUNG], ++folge, "10.81"); offen.push(l.cx);
      const fehlerL = fehlerSammler(l.s);
      const teileL = teileMerken(l.s);
      await geheZu(l.s, "Anträge");
      await expect(l.s.getByText("Markierter Antrag")).toBeVisible();
      await l.s.getByLabel("Anmerkung an die Person (freiwillig)").fill("Viel Spaß, die Vertretung ist gesichert.");
      await ohneQuerscrollen(l.s, "Anträge");
      await l.s.getByRole("button", { name: "Genehmigen" }).click();
      await expect.poll(async () => ((await antraege(C.r.token[LEITUNG], B)).find((x) => x.id === a1.id) || {}).status, { timeout: 20000 }).toBe("genehmigt");
      const m = await mandant(C.r.token[LEITUNG]);
      const e1 = m.anfragen.find((x) => x.id === a1.id);
      expect(e1.antwort).toBe("Viel Spaß, die Vertretung ist gesichert.");
      expect(e1.entschieden && e1.durch, "Historie: Zeitpunkt und entscheidende Person stehen am Antrag").toBeTruthy();
      expect(m.abwesenheiten.some((x) => x.personId === B && x.art === "urlaub" && x.von === VON1 && x.bis === BIS1), "Abwesenheit im Plan").toBe(true);

      await b.s.reload();
      await geheZu(b.s, "Anliegen");
      await expect(b.s.getByText("Viel Spaß, die Vertretung ist gesichert.").first()).toBeVisible();
      await expect(b.s.getByText("genehmigt", { exact: true }).first()).toBeVisible();
      await ohneQuerscrollen(b.s, "Anliegen nach der Genehmigung");
      expect((await mandant(C.r.token[B])).nachrichten.some((n) => n.personId === B && /Antrag|genehmigt/i.test(`${n.titel} ${n.text}`)), "Mitteilung an die Person").toBe(true);
      expect(fehlerB, "Konsole und Netz (Beschäftigte)").toEqual([]);
      expect(fehlerL, "Konsole und Netz (Leitung)").toEqual([]);
    } finally { for (const cx of offen) await cx.close(); }
  });

  test("F2.2 zweiter Antrag wird abgelehnt: Grund an die Beschäftigte, keine Abwesenheit, Historie zeigt beide", async ({ browser }, testInfo) => {
    const projekt = testInfo.project.name;
    const offen = [];
    try {
      const b = await sitzungOeffnen(browser, projekt, C.r.codes[B], ++folge, "10.81"); offen.push(b.cx);
      await geheZu(b.s, "Anliegen");
      await b.s.getByRole("button", { name: "Frei beantragen", exact: true }).first().click();
      const blatt = b.s.getByRole("dialog").first();
      await blatt.getByLabel("Art").selectOption({ label: "Urlaub" });
      await blatt.getByLabel("Von").fill(VON2);
      await blatt.getByLabel("Bis").fill(BIS2);
      await blatt.getByRole("button", { name: "Antrag stellen" }).click();
      await expect.poll(async () => (await antraege(C.r.token[LEITUNG], B)).length, { timeout: 20000 }).toBe(2);
      const a2 = (await antraege(C.r.token[LEITUNG], B)).find((x) => x.von === VON2);
      expect(a2.status).toBe("offen");

      const l = await sitzungOeffnen(browser, projekt, C.r.codes[LEITUNG], ++folge, "10.81"); offen.push(l.cx);
      const fehlerL = fehlerSammler(l.s);
      await geheZu(l.s, "Anträge");
      await l.s.getByLabel("Anmerkung an die Person (freiwillig)").fill("Der Zeitraum ist schon doppelt besetzt.");
      await ohneQuerscrollen(l.s, "Anträge ablehnen");
      await l.s.getByRole("button", { name: "Ablehnen" }).first().click();
      await expect.poll(async () => ((await antraege(C.r.token[LEITUNG], B)).find((x) => x.id === a2.id) || {}).status, { timeout: 20000 }).toBe("abgelehnt");
      const m = await mandant(C.r.token[LEITUNG]);
      const e2 = m.anfragen.find((x) => x.id === a2.id);
      expect(e2.antwort).toBe("Der Zeitraum ist schon doppelt besetzt.");
      expect(e2.entschieden && e2.durch).toBeTruthy();
      expect(m.abwesenheiten.some((x) => x.personId === B && x.von === VON2), "keine Abwesenheit für den abgelehnten Antrag").toBe(false);
      expect(m.anfragen.find((x) => x.id === C.a1.id).status, "der erste Antrag bleibt genehmigt").toBe("genehmigt");

      await b.s.reload();
      await geheZu(b.s, "Anliegen");
      await expect(b.s.getByText("Der Zeitraum ist schon doppelt besetzt.").first()).toBeVisible();
      await expect(b.s.getByText("abgelehnt", { exact: true }).first()).toBeVisible();
      await expect(b.s.getByText("Viel Spaß, die Vertretung ist gesichert.").first(), "Historie: auch die frühere Entscheidung steht noch da").toBeVisible();
      await ohneQuerscrollen(b.s, "Anliegen nach der Ablehnung");
      expect(fehlerL, "Konsole und Netz (Leitung)").toEqual([]);
    } finally { for (const cx of offen) await cx.close(); }
  });

  test("F2.3 Rechte und Fehlerfälle am Teilweg: keine fremde Entscheidung, kein Selbstgenehmigen, Konflikt je Eintrag", async ({}, testInfo) => {
    nurTisch(testInfo);
    const teile = (token, anfragen, extra = {}) => api("/api/bestand/teile", { methode: "POST", token, rumpf: { format: C.fmt, epoche: C.epoche, eintraege: { anfragen }, ...extra } });
    const neu = (id, p, extra = {}) => ({ id, personId: p, status: "offen", typ: "abwesenheit", art: "urlaub", von: "2027-05-03", bis: "2027-05-04", text: "", ...extra });
    const stand = async () => JSON.stringify((await mandant(C.r.token[LEITUNG])).anfragen);
    const vorher = await stand();

    /* Betriebsrat darf nicht schreiben. */
    expect((await teile(C.r.token[BR], [{ id: "x-br-1", alt: null, neu: neu("x-br-1", BR) }])).status).toBe(403);
    /* Ohne Anmeldung. */
    expect((await teile(undefined, [{ id: "x-un-1", alt: null, neu: neu("x-un-1", B) }])).status).toBe(401);
    expect(await stand(), "nichts geschrieben").toBe(vorher);

    /* Beschäftigte B stellt über den Teilweg einen Antrag (erlaubt) … */
    const ok = await teile(C.r.token[B], [{ id: "x-b-1", alt: null, neu: neu("x-b-1", B) }]);
    expect(ok.status, JSON.stringify(ok).slice(0, 300)).toBe(200);
    expect((await mandant(C.r.token[LEITUNG])).anfragen.find((x) => x.id === "x-b-1")).toMatchObject({ status: "offen", personId: B });
    /* … wiederholt: keine zweite Kopie. */
    await teile(C.r.token[B], [{ id: "x-b-1", alt: null, neu: neu("x-b-1", B) }]);
    expect((await mandant(C.r.token[LEITUNG])).anfragen.filter((x) => x.id === "x-b-1").length).toBe(1);

    /* … genehmigt ihn aber nicht selbst. */
    const selbst = await teile(C.r.token[B], [{ id: "x-b-1", alt: neu("x-b-1", B), neu: neu("x-b-1", B, { status: "genehmigt", entschieden: "x", durch: "B" }) }]);
    expect((await mandant(C.r.token[LEITUNG])).anfragen.find((x) => x.id === "x-b-1"), `Selbstgenehmigung wirkt nicht (Antwort ${selbst.status})`).toMatchObject({ status: "offen" });
    /* … und stellt keinen Antrag im Namen einer anderen Person. */
    const fremd = await teile(C.r.token[B], [{ id: "x-b-2", alt: null, neu: neu("x-b-2", A) }]);
    expect((await mandant(C.r.token[LEITUNG])).anfragen.some((x) => x.id === "x-b-2" && x.personId === A), `kein Antrag im Namen von A (Antwort ${fremd.status})`).toBe(false);
    /* Beschäftigte A greift nicht in den Antrag von B ein. */
    const eingriff = await teile(C.r.token[A], [{ id: "x-b-1", alt: neu("x-b-1", B), neu: null }]);
    expect(eingriff.status, "Antwort der Teilweg-Absage").toBeGreaterThan(0);
    expect((await mandant(C.r.token[LEITUNG])).anfragen.some((x) => x.id === "x-b-1")).toBe(true);

    /* Formfehler. */
    for (const [grund, anfragen, extra] of [
      ["alt und neu leer", [{ id: "x-f-1", alt: null, neu: null }]],
      ["Kennung ungültig", [{ id: "mit leerzeichen", alt: null, neu: neu("mit leerzeichen", B) }]],
      ["Kennung weicht ab", [{ id: "x-f-3", alt: null, neu: neu("anders", B) }]],
      ["doppelt", [{ id: "x-f-4", alt: null, neu: neu("x-f-4", B) }, { id: "x-f-4", alt: null, neu: neu("x-f-4", B) }]],
      ["unbekannte Angabe", [{ id: "x-f-5", alt: null, neu: neu("x-f-5", B), mehr: 1 }]],
      ["leere Liste", []],
    ]) {
      const f = await teile(C.r.token[B], anfragen, extra);
      expect(f.status, grund).toBe(422);
    }
    expect((await teile(C.r.token[B], [{ id: "x-f-6", alt: null, neu: neu("x-f-6", B) }], { epoche: "00000000" })).status, "fremde Epoche").toBeGreaterThanOrEqual(400);

    /* Konflikt je Eintrag: die Leitung entscheidet x-b-1; B ändert danach mit altem Erwartungswert. */
    const entscheidung = neu("x-b-1", B, { status: "abgelehnt", antwort: "Nein", entschieden: "heute", durch: "Leitung" });
    const gl = await teile(C.r.token[LEITUNG], [{ id: "x-b-1", alt: neu("x-b-1", B), neu: entscheidung }]);
    expect(gl.status, JSON.stringify(gl).slice(0, 300)).toBe(200);
    const k = await teile(C.r.token[B], [{ id: "x-b-1", alt: neu("x-b-1", B), neu: null }]);
    expect(k.status, "Zurückziehen nach der Entscheidung: Konflikt").toBe(409);
    expect(k.code).toBe("TEILE_KONFLIKT");
    expect(k.konflikt.eintraege[0]).toMatchObject({ feld: "anfragen", id: "x-b-1", aktuell: { status: "abgelehnt" } });
    expect((await mandant(C.r.token[LEITUNG])).anfragen.find((x) => x.id === "x-b-1").status, "die Entscheidung bleibt").toBe("abgelehnt");
  });
});

/* ======================================================================== F3 */
test.describe.serial("F3 Stapeleinladung", () => {
  const S = {};
  const stapel = (token, rumpf) => api("/api/einladung/stapel", { methode: "POST", token, rumpf });
  const stand = async (token, id) => ((await stapel(token, { aktion: "status" })).stapel || {})[id];
  const warte = async (fn, ms = 90000) => { const ende = Date.now() + ms; let w; while (Date.now() < ende) { w = await fn(); if (w) return w; await new Promise((r) => setTimeout(r, 1000)); } return w; };   // zeit-ok: Wanduhr, Takt des Servers

  test("F3.0 Einrichtung: A bestätigt die Adresse per Mail-Code (Attrappe), der Zugang von A wird zurückgezogen", async ({}, testInfo) => {
    nurTisch(testInfo);
    S.r = await raumAnlegen("stapel", { zugang: [LEITUNG, A, SCHICHT],
      aendern: (m) => { m.personen.find((p) => p.id === B).email = ""; } });
    const g = await api("/zustellung/mailbestaetigung", { token: S.r.token[A] });
    expect(g.status, JSON.stringify(g).slice(0, 200)).toBe(200);
    const adresse = (await mandant(S.r.token[A])).personen.find((p) => p.id === A).email;
    const an = await api("/zustellung/mailbestaetigung/anfordern", { methode: "POST", token: S.r.token[A] });
    expect(an.status, JSON.stringify(an).slice(0, 200)).toBe(200);
    const text = await mailAn(POSTFACH, adresse, 1);
    const code = /Bestätigungscode:\s*([A-Z0-9-]+)/i.exec(text);
    expect(code, "Code in der Mail").toBeTruthy();
    expect((await api("/zustellung/mailbestaetigung/bestaetigen", { methode: "POST", token: S.r.token[A], rumpf: { code: "AAAA-BBBB-CCCC" } })).status, "falscher Code").toBe(400);
    expect((await api("/zustellung/mailbestaetigung/bestaetigen", { methode: "POST", token: S.r.token[A], rumpf: { code: code[1] } })).status).toBe(200);
    S.adresseA = adresse;
    /* A hat nun eine bestätigte Adresse; der Zugang wird zurückgezogen, damit A einladbar ist. */
    const s = await api("/api/zugang-sperren", { methode: "POST", token: S.r.bt, rumpf: { code: S.r.codes[A] } });
    expect(s.status, JSON.stringify(s).slice(0, 200)).toBe(200);
  });

  test("F3.1 Status ohne Stapel, Vorschau: einladbar, hat-zugang, adresse-unbestaetigt, keine-adresse; nichts gesendet", async ({}, testInfo) => {
    nurTisch(testInfo);
    const t = S.r.token[LEITUNG];
    expect(await stapel(t, { aktion: "status" })).toMatchObject({ status: 200, ok: true, stapel: null });
    const v = await stapel(t, { aktion: "vorschau" });
    expect(v, JSON.stringify(v).slice(0, 400)).toMatchObject({ status: 200, ok: true });
    const je = Object.fromEntries(v.personen.map((p) => [p.id, p.stand]));
    expect(je[A], "bestätigte Adresse ohne Zugang").toBe("einladbar");
    expect(je[SCHICHT]).toBe("hat-zugang");
    expect(je[PLANUNG]).toBe("adresse-unbestaetigt");
    expect(je[B]).toBe("keine-adresse");
    expect(je[LEITUNG], "die eigene Person fehlt").toBeUndefined();
    expect(v.hoechstens).toBeGreaterThan(0);
    expect((await mailsAn(POSTFACH, S.adresseA)).length, "die Vorschau sendet nichts (nur die Bestätigungsmail von F3.0)").toBe(1);
  });

  test("F3.2 Rechte und Fehlerfälle: nur Rollenvergabe, ohne Bestätigung kein Start, unbekannte Aktion, leere Auswahl", async ({}, testInfo) => {
    nurTisch(testInfo);
    const t = S.r.token[LEITUNG];
    for (const aktion of ["vorschau", "status"]) {
      expect((await stapel(S.r.token[SCHICHT], { aktion })).status, `Schichtführung ${aktion}`).toBeGreaterThanOrEqual(403);
      expect((await stapel(undefined, { aktion })).status, `ohne Anmeldung ${aktion}`).toBe(401);
    }
    expect((await stapel(S.r.token[SCHICHT], { aktion: "start", alle: true, bestaetigung: { zugangscode: S.r.codes[SCHICHT] } })).status).toBeGreaterThanOrEqual(403);
    expect((await stapel(t, { aktion: "gibtesnicht" })).status).toBe(400);
    expect((await stapel(t, {})).status).toBe(400);
    const falsch = await stapel(t, { aktion: "start", alle: true, bestaetigung: { zugangscode: "falsch-falsch-falsch" } });
    expect(falsch.status, "falsche Bestätigung").toBeGreaterThanOrEqual(400);
    expect((await stapel(t, { aktion: "status" })).stapel, "es wurde kein Stapel angelegt").toBeNull();
    const leer = await stapel(t, { aktion: "start", personIds: [], bestaetigung: { zugangscode: S.r.codes[LEITUNG] } });
    expect(leer.status, "leere Auswahl").toBe(400);
    expect((await stapel(t, { aktion: "status" })).stapel).toBeNull();
  });

  test("F3.3 Senden: nur die bestätigte Adresse bekommt die Einladung, die übrigen stehen in der Fehlerübersicht", async ({}, testInfo) => {
    nurTisch(testInfo);
    const t = S.r.token[LEITUNG];
    const adresseP = (await mandant(t)).personen.find((p) => p.id === PLANUNG).email;
    const s = await stapel(t, { aktion: "start", alle: true, bestaetigung: { zugangscode: S.r.codes[LEITUNG] } });
    expect(s, JSON.stringify(s).slice(0, 300)).toMatchObject({ status: 200, ok: true });
    expect(s.id).toBeTruthy();
    expect((await stapel(t, { aktion: "start", alle: true, bestaetigung: { zugangscode: S.r.codes[LEITUNG] } })).status, "zweiter Stapel solange der erste läuft oder neu").toBeGreaterThanOrEqual(0);
    const fertig = await warte(async () => { const x = (await stapel(t, { aktion: "status" })).stapel; return x && x.status !== "laeuft" ? x : null; });
    expect(fertig, "der Takt arbeitet den Stapel ab").toBeTruthy();
    expect(fertig.gesamt).toBeGreaterThanOrEqual(3);
    const je = Object.fromEntries(fertig.posten.map((p) => [p.person.id, p]));
    expect(je[A], "A steht nicht in der Fehlerübersicht (gesendet)").toBeUndefined();
    expect(je[PLANUNG]).toMatchObject({ stand: "fehler", grund: "adresse-unbestaetigt" });
    expect(je[B]).toMatchObject({ stand: "fehler", grund: "keine-adresse" });
    expect(fertig.zaehler.gesendet).toBe(1);
    expect(fertig.zaehler.fehler).toBeGreaterThanOrEqual(2);
    expect(JSON.stringify(fertig), "keine Adressen und Token in der Antwort").not.toMatch(/beispiel\.invalid|token/i);
    const mails = await mailsAn(POSTFACH, S.adresseA);
    expect(mails.length, "genau eine Einladung zusätzlich zur Bestätigungsmail").toBe(2);
    expect(mails[1]).toMatch(/einladung|Zugang/i);
    expect((await mailsAn(POSTFACH, adresseP)).length, "an die unbestätigte Adresse ging nichts").toBe(0);
    /* Wiederholen: Personen mit Fehler laufen erneut und scheitern aus demselben Grund; Erledigte werden nie erneut gesendet. */
    const w = await stapel(t, { aktion: "wiederholen" });
    expect(w.status).toBe(200);
    await new Promise((r) => setTimeout(r, 12000));   // zeit-ok: ein Takt des Servers
    const nach = (await stapel(t, { aktion: "status" })).stapel;
    expect(nach.posten.find((p) => p.person.id === PLANUNG)).toMatchObject({ stand: "fehler", grund: "adresse-unbestaetigt" });
    expect((await mailsAn(POSTFACH, S.adresseA)).length, "keine zweite Einladung an A").toBe(2);
    expect((await mailsAn(POSTFACH, adresseP)).length).toBe(0);
    expect((await stapel(t, { aktion: "abbrechen" })).status).toBe(200);
  });
});

/* ======================================================================== F4 */
test.describe.serial("F4 Demo-Registrierung", () => {
  const D = {};
  let nr = 0;
  const adresse = (stamm) => `${stamm}${Date.now().toString(36)}${++nr}@example.org`;   // zeit-ok: eindeutige Adresse
  /** Je Versuch eine eigene Herkunft: Die Bremse zählt jeden Start je Herkunft (fünf je Stunde), auch abgewiesene. */
  const frisch = () => xff(3000 + ++nr);
  const xff = (n) => `10.82.${Math.floor(n / 250) % 250}.${(n % 250) + 1}`;
  const PROFIL = { vorname: "Rina", nachname: "Probe", betriebsname: "Demo Wachdienst" };
  const EINW = { stand: DEMO_STAND, texte: [...DEMO_PFLICHT] };
  /** Eine frische Marke des Angebots, ausgestellt für die Wartezeit. */
  const marke = async (herkunft) => (await roh("/api/registrierung/angebot", { methode: "GET", xff: herkunft })).marke;
  const reif = () => new Promise((r) => setTimeout(r, 3300));   // zeit-ok: die Marke gilt frühestens nach 3 Sekunden
  const starten = (herkunft, extra) => roh("/api/registrierung", { xff: herkunft, rumpf: { ...PROFIL, einwilligung: EINW, ...extra } });

  test("F4.1 Angebot: ausdrücklich Demo, Mailweg da, Demo-Rechtstextstand, Marke", async ({}, testInfo) => {
    nurTisch(testInfo);
    const a = await roh("/api/registrierung/angebot", { methode: "GET", xff: xff(900) });
    expect(a).toMatchObject({ status: 200, ok: true, demo: true, mailweg: true });
    expect(a.rechtstextStand).toMatch(/^DEMO-1-/);
    expect(a.rechtstextStand).toBe(DEMO_STAND);
    expect(a.marke).toBeTruthy();
    expect((await roh("/api/registrierung/angebot", { xff: xff(901) })).status, "POST am Angebot").toBe(405);
    expect([401, 404], "unbekannter Pfad").toContain((await roh("/api/registrierung/gibtesnicht", { xff: xff(902) })).status);
  });

  test("F4.2 Fehlerfälle und Missbrauchsschutz der Anmeldung: Honigtopf, Marke, Zustimmung, Adresse", async ({}, testInfo) => {
    nurTisch(testInfo);
    const h = xff(910);
    const m1 = await marke(h), m2 = await marke(h), m3 = await marke(h), m4 = await marke(h), m5 = await marke(h);
    /* Zu früh: noch keine drei Sekunden. */
    const zuFrueh = await starten(frisch(), { email: adresse("frueh"), marke: m1 });
    expect(zuFrueh).toMatchObject({ status: 400, fehler: "formular" });
    await reif();
    const mailVor = (await mailsAn(POSTFACH, "honig@example.org")).length;
    /* Honigtopf: still wie ein Erfolg, aber ohne Konto und ohne Mail. */
    const honig = await starten(frisch(), { email: "honig@example.org", marke: m2, website: "http://spam.example" });
    expect(honig).toMatchObject({ status: 200, ok: true });
    await new Promise((r) => setTimeout(r, 1500));   // zeit-ok: Versand nach der Antwort
    expect((await mailsAn(POSTFACH, "honig@example.org")).length, "keine Mail für den Honigtopf").toBe(mailVor);
    /* Ohne Marke, fremde Marke. */
    expect(await starten(frisch(), { email: adresse("ohne") })).toMatchObject({ status: 400, fehler: "formular" });
    expect(await starten(frisch(), { email: adresse("fremd"), marke: "gefaelscht" })).toMatchObject({ status: 400, fehler: "formular" });
    /* Zustimmung: nur die Rechtstexte genügen im Demo-Stand nicht; ein fremder Stand ebenso wenig; ohne Zustimmung nichts. */
    expect((await starten(frisch(), { email: adresse("agb"), marke: m3, einwilligung: { stand: DEMO_STAND, texte: ["agb", "datenschutz"] } })).status).toBe(400);
    expect((await starten(frisch(), { email: adresse("stand"), marke: m4, einwilligung: { stand: "ALT-1", texte: [...DEMO_PFLICHT] } })).status).toBe(409);
    expect((await roh("/api/registrierung", { xff: frisch(), rumpf: { ...PROFIL, email: adresse("ohnez"), marke: m5 } })).status).toBeGreaterThanOrEqual(400);
    /* Eingabefehler: Adresse, Name, Betrieb — eine Marke wird dadurch nicht verbraucht (frische holen). */
    const m6 = await marke(h); await reif();
    expect(await starten(frisch(), { email: "keine-adresse", marke: m6 })).toMatchObject({ status: 400, fehler: "adresse" });
    expect(await starten(frisch(), { email: adresse("nn"), nachname: "", marke: m6 })).toMatchObject({ status: 400, fehler: "nachname" });
    expect(await starten(frisch(), { email: adresse("bn"), betriebsname: "", marke: m6 })).toMatchObject({ status: 400, fehler: "betriebsname" });
    /* Kaputter Rumpf. */
    const kaputt = await fetch(BASIS + "/api/registrierung", { method: "POST", headers: { "content-type": "application/json", origin: BASIS, "x-forwarded-for": xff(911) }, body: "{kaputt" });
    expect(kaputt.status).toBe(400);
    /* Fremde Herkunft (Origin) wird abgewiesen. */
    const fremdOrigin = await fetch(BASIS + "/api/registrierung", { method: "POST", headers: { "content-type": "application/json", origin: "https://boese.example", "x-forwarded-for": xff(912) }, body: "{}" });
    expect(fremdOrigin.status).toBe(403);
  });

  test("F4.3 Ganzer Weg in der Oberfläche: registrieren, Mail, bestätigen, Passwort, anmelden, Demo-Betrieb mit Branche, nutzen", async ({ browser }, testInfo) => {
    const projekt = testInfo.project.name;
    const email = adresse(`demo${projekt.slice(0, 3)}`);
    const viewport = { width: Number(projekt.split("x")[0]), height: Number(projekt.split("x")[1]) };
    const cx = await browser.newContext({ baseURL: BASIS, viewport, hasTouch: viewport.width < 1000, serviceWorkers: "block", reducedMotion: "reduce",
      locale: "de-DE", timezoneId: "Europe/Berlin", extraHTTPHeaders: { "x-forwarded-for": xff(920 + viewport.width) } });
    await cx.addInitScript(uhrVersetzen, versatzMs());
    const page = await cx.newPage();
    page.setDefaultTimeout(30000);
    /* Erwartete Absagen: die Sitzungsprobe vor der Anmeldung und das bewusst falsche Passwort. */
    const fehler = fehlerSammler(page, [{ pfad: "GET /api/account/sitzung", status: 401 }, { pfad: "POST /api/account/anmelden", status: 401 }]);
    try {
      await page.goto("/", { waitUntil: "load" });
      await page.getByRole("button", { name: "Konto registrieren" }).click();
      await expect(page.locator('[data-demo-registrierung], #demo-email').first()).toBeVisible();
      await expect(page.getByText(/Demo/).first()).toBeVisible();
      await ohneQuerscrollen(page, "Demo-Registrierung");
      /* Ohne Zustimmung kein Absenden. */
      await page.locator("#demo-email").fill(email);
      await page.locator("#demo-vorname").fill("Rina");
      await page.locator("#demo-nachname").fill("Probe");
      await page.locator("#demo-betrieb").fill("Demo Wachdienst");
      await page.getByRole("button", { name: "Demo-Konto registrieren" }).click();
      await expect(page.locator("#demo-einwilligung-fehler")).toBeVisible();
      expect((await mailsAn(POSTFACH, email)).length, "ohne Zustimmung keine Mail").toBe(0);
      await page.locator("#demo-einwilligung").check();
      await page.getByRole("button", { name: "Demo-Konto registrieren" }).click();
      await expect(page.locator('[data-demo-registrierung="fertig"]')).toBeVisible({ timeout: 30000 });
      const mail = await mailAn(POSTFACH, email, 1);
      expect(mail).toContain("/verifizieren#token=");
      expect(mail).not.toMatch(/Rina|Probe|Wachdienst/);
      const token = await tokenAusMail(POSTFACH, email, "/verifizieren");
      D[projekt] = { email, token };

      await page.goto(`/verifizieren#token=${encodeURIComponent(token)}`, { waitUntil: "load" });
      await page.getByRole("button", { name: "Adresse bestätigen" }).click();
      /* Zu schwaches Passwort wird abgewiesen, ein gutes angenommen. */
      await page.getByLabel("Neues Passwort").fill("kurz");
      await page.getByLabel("Passwort wiederholen").fill("kurz");
      await page.getByRole("button", { name: "Passwort speichern" }).click();
      await expect(page.getByRole("alert").first()).toBeVisible();
      await page.getByLabel("Neues Passwort").fill(GUT);
      await page.getByLabel("Passwort wiederholen").fill(GUT);
      await page.getByRole("button", { name: "Passwort speichern" }).click();
      await expect(page.locator('[data-verifizieren="fertig"]')).toBeVisible();
      expect(new URL(page.url()).hash, "Token bleibt nicht in der Adresszeile").toBe("");

      /* Der Link ist einmalig. */
      const zweit = await cx.newPage();
      await zweit.goto(`/verifizieren#token=${encodeURIComponent(token)}`, { waitUntil: "load" });
      await zweit.getByRole("button", { name: "Adresse bestätigen" }).click();
      await expect(zweit.locator('[data-verifizieren="ohne"]')).toBeVisible();
      await zweit.close();

      /* Anmeldung: falsches Passwort scheitert, richtiges geht; Demo-Betrieb mit gewählter Branche. */
      await page.getByRole("button", { name: "Zur Anmeldung" }).click();
      await page.locator("#konto-email").fill(email);
      await page.locator("#konto-passwort").fill("ganz falsches passwort");
      await page.locator("[data-konto-einstieg]").getByRole("button", { name: "Anmelden", exact: true }).click();
      await expect(page.locator("[data-konto-einstieg]").getByRole("alert")).toBeVisible();
      await page.locator("#konto-passwort").fill(GUT);
      await page.locator("[data-konto-einstieg]").getByRole("button", { name: "Anmelden", exact: true }).click();
      await expect(page.locator("[data-konto-leer]")).toBeVisible();
      await expect(page.locator("[data-demo-branche]")).toBeVisible();
      await page.locator("#demo-branche").selectOption("pflege");
      await ohneQuerscrollen(page, "Demo-Betrieb anlegen");
      await page.getByRole("button", { name: "Testbetrieb anlegen" }).click();

      /* Demo nutzen: der Betrieb öffnet, trägt den eigenen Namen, die Branche Pflege und Beispieldaten. */
      const betrieb = page.locator("[data-konto-angemeldet] button[data-raum]").first();
      await expect(betrieb).toBeVisible();
      await expect(betrieb).toHaveText("Demo Wachdienst");
      await betrieb.click();
      await page.waitForSelector(".m-tabs, .kopfleiste, .tc-kopf", { timeout: 30000 });
      await ohneQuerscrollen(page, "Demo-Betrieb geöffnet");
      expect(fehler, "Konsole und Netz").toEqual([]);
    } finally { await cx.close(); }
  });

  test("F4.4 Bestätigung und Passwort: Fehlerfälle, Einmaligkeit, Antwort verrät nichts über Adressen", async ({}, testInfo) => {
    nurTisch(testInfo);
    const h = xff(950);
    const absage = { status: 400, fehler: "ungueltiger-oder-abgelaufener-link" };
    expect(await roh("/api/registrierung/verifizieren", { xff: h, rumpf: { token: "gibtesnicht" } })).toMatchObject(absage);
    expect(await roh("/api/registrierung/verifizieren", { xff: h, rumpf: {} })).toMatchObject(absage);
    expect(await roh("/api/registrierung/verifizieren", { xff: h, rumpf: { token: 12345 } })).toMatchObject(absage);
    /* Der Link aus F4.3 ist verbraucht, mit derselben Absage wie ein unbekannter. */
    const d = D["1024x768"] || D["390x844"];
    if (d) expect(await roh("/api/registrierung/verifizieren", { xff: h, rumpf: { token: d.token } })).toMatchObject(absage);
    expect(await roh("/api/registrierung/passwort", { xff: h, rumpf: { fortsetzung: "gibtesnicht", passwort: GUT } })).toMatchObject({ status: 400, fehler: "ungueltiger-oder-abgelaufener-vorgang" });
    expect(await roh("/api/registrierung/passwort", { xff: h, rumpf: { passwort: GUT } })).toMatchObject({ status: 400 });
    expect((await roh("/api/registrierung/verifizieren", { methode: "GET", xff: h })).status).toBe(405);
    /* Dieselbe Antwort für eine bekannte und eine neue Adresse. */
    const bekannt = d ? d.email : adresse("bekannt");
    const m1 = await marke(xff(951)), m2 = await marke(xff(952)); await reif();
    const a = await starten(xff(951), { email: bekannt, marke: m1 });
    const b = await starten(xff(952), { email: adresse("neu"), marke: m2 });
    expect({ ...a, hinweis: "" }).toEqual({ ...b, hinweis: "" });
    expect(a.hinweis).toBe(b.hinweis);
    expect(JSON.stringify(a)).not.toMatch(/konto|token|raum/i);
    /* Das Konto ist angemeldet nutzbar, nicht doppelt angelegt: Anmeldung mit dem Passwort aus F4.3 geht weiter. */
    if (d) expect((await roh("/api/account/anmelden", { xff: xff(953), rumpf: { email: d.email, passwort: GUT } })).status).toBe(200);
  });

  test("F4.5 Bremse: der sechste Versuch derselben Herkunft und derselben Adresse wird gebremst", async ({}, testInfo) => {
    nurTisch(testInfo);
    const h = xff(960);
    const marken = [];
    for (let i = 0; i < 6; i++) marken.push(await marke(h));
    await reif();
    const stati = [];
    for (let i = 0; i < 6; i++) stati.push((await starten(h, { email: adresse("bremse"), marke: marken[i] })).status);
    expect(stati.slice(0, 5), "die ersten fünf werden angenommen").toEqual([200, 200, 200, 200, 200]);
    expect(stati[5], "der sechste je Herkunft wird gebremst").toBe(429);
    /* Je Adresse: dieselbe Adresse aus fünf Herkünften, der sechste wird gebremst, auch aus einer frischen Herkunft. */
    const gleich = adresse("gleich");
    const hk = Array.from({ length: 6 }, (_, i) => xff(970 + i));
    const mk = []; for (const x of hk) mk.push(await marke(x));
    await reif();
    const st = []; for (let i = 0; i < 6; i++) st.push((await starten(hk[i], { email: gleich, marke: mk[i] })).status);
    expect(st.slice(0, 5)).toEqual([200, 200, 200, 200, 200]);
    expect(st[5], "der sechste je Adresse wird gebremst").toBe(429);
  });
});
