/* Mehrbenutzer-Alltag im selben Betrieb (Leitung, Planung): echte Browser-Sitzungen (zwei Kontexte), 1024x768, gegen den Wegwerfserver mit den
   Schaltern der Produktion (CENTRIC_TEILSPEICHERUNG, CENTRIC_ANTRAG_SEGMENTWEISE). Nichts wird gestellt außer dem Netzabbruch in M4.

     M1  Verschiedene Bereiche gleichzeitig: Leitung ändert Stammdaten, Planung trägt eine Abweichung ein (beide mit altem Stand); nichts
         geht verloren, nach Neuladen beider sehen beide alles. Zugleich der Befund zum Voll-PUT der Leitung (Änderungen mit Protokolltext
         gehen nicht über den Teilweg): mit altem Stand fragt der Server nach einer Bestätigung für die FREMDE Zelle und weist die Änderung dann
         als „gleichzeitig geändert“ ab (kern:aenderungen wuchs mit der Zelle). Die Änderung der Leitung ist nicht geschrieben, aber sichtbar
         in der Leiste „nicht gespeichert“ (als Datei sichern); nach Neuladen trägt sie sie neu ein. Kein Verlust, kein Überschreiben.
     M2a Dieselbe Planzelle, zwei Sitzungen: Rückfrage (TEILE_KONFLIKT), bis zur Entscheidung gilt die Fassung des Servers; „Fremdes
         übernehmen“ und „Meins setzen“ je ausdrücklich; beide Seiten nach Neuladen gleich.
     M2b Dieselbe Eigenschaft derselben Person in zwei Leitungs-Sitzungen: Rückfrage nur nach der Angabe; das Betriebsprotokoll behält die
         Einträge beider Sitzungen (Korrektur in src/app/teilkonflikt.js logMischen; vorher löschte „Meins“ den Eintrag der anderen).
     M5  Beschäftigte als zweite Sitzung (Antrag über den Teilweg) gleichzeitig zu Stammdaten der Leitung (Voll-PUT, alter Stand).
     M6  Betrieb mit mehreren Einheiten: zwei Planer (Schichtführung Einheit 1 und 2) in verschiedenen Monaten, beide mit altem Stand.
     M7  Zugang wird entzogen, während die Planung bearbeitet: Hinweis „Sitzung abgelaufen“, Eingabe bleibt sichtbar, nichts geschrieben,
         auch nicht nach Anmeldung mit dem Code einer anderen Person.
     M4  Netzfehler beim Speichern (Route bricht ab), Planung (Teilweg) und Leitung (Voll-PUT): „Keine Verbindung“, Eingabe bleibt,
         „Noch einmal senden“ speichert.

   Nur über e2e/schalterfunktionen-lauf.mjs unter werkzeug/isoliert.sh:
     werkzeug/isoliert.sh --zeit 1200 --env E2E_PORT -- node e2e/schalterfunktionen-lauf.mjs e2e/mehrbenutzer-fachablauf.spec.mjs --project=1024x768 --workers=1 --trace off
   Erfundene Personen; Zugangscodes werden nie ausgegeben. zeit-ok: Raumname und Wartezeiten nutzen die Wanduhr. */
import { test, expect, geheZu } from "./hilfen.mjs";
import { dialogBestaetigen } from "./dialog-helfer.mjs";
import { BETREIBER_VAR } from "./umgebung.mjs";
import { produktivAn } from "./produktiv-schalter.mjs";
import { versatzMs } from "./zeitbasis.mjs";
import { api, anmeldenApi, mandant, fehlerSammler, ohneQuerscrollen, sitzungOeffnen } from "./nutzerablauf-hilfen.mjs";
import { testbetriebBestand, TESTBETRIEBE_PERSONEN } from "../werkzeug/testbetriebe-bestand.mjs";

const AN = process.env.E2E_SCHALTERFUNKTIONEN === "ja" && process.env.CENTRIC_TEILSPEICHERUNG === "true";
const LEITUNG = "le-p01", PLANUNG = "le-p02", A = "le-p05", B = "le-p06", BR = "le-p04";
/** Erwartete Abweisungen des Servers bei gleichzeitiger Arbeit (kein Fehler der Oberfläche). */
const ABWEISUNGEN = ["PUT /api/bestand", "POST /api/bestand/teile"].map((pfad) => ({ pfad, status: 409 }));
let rn = 0;
let folge = 200;

async function raumAnlegen(praefix, zugang, betrieb = "laden") {
  const bcode = process.env[BETREIBER_VAR];
  if (!bcode) throw new Error("Kein Betreibercode (global-setup.mjs gelaufen?)");
  const bt = await anmeldenApi(bcode);
  const raum = `${praefix}-${Date.now().toString(36)}${++rn}`;      // zeit-ok: nur eindeutiger Raumname
  const inhalt = testbetriebBestand({ betriebe: [betrieb] });
  const a = await api("/api/bestand-anlegen", { methode: "POST", token: bt, rumpf: { bestand: raum, inhalt } });
  if (a.status !== 200) throw new Error(`Raum ${praefix}: ${a.status} ${a.fehler || ""}`);
  const personen = TESTBETRIEBE_PERSONEN.filter((p) => p.betrieb === betrieb && zugang.includes(p.personId));
  const z = await api("/api/zugaenge", { methode: "POST", token: bt, rumpf: { bestand: raum, eintraege: personen.map((p) => ({ rolle: p.rolle, personId: p.personId, name: inhalt.mandanten[0].name })) } });
  if (z.status !== 200) throw new Error(`Zugänge: ${z.status} ${z.fehler || ""}`);
  const codes = {}, token = {};
  personen.forEach((p, i) => { codes[p.personId] = z.zugaenge[i].code; });
  for (const id of Object.keys(codes)) token[id] = await anmeldenApi(codes[id]);
  return { raum, codes, token, bt };
}

test.describe.configure({ timeout: 600000 });
test.beforeEach(({}, testInfo) => {
  test.skip(!AN, "nur über e2e/schalterfunktionen-lauf.mjs (Schalter an)");
  test.skip(!produktivAn(), "Schalter der produktiven Funktionen nicht gesetzt");
  test.skip(!versatzMs(), "braucht die feste Abnahmeuhr des eigenen Testservers");
  test.skip(testInfo.project.name !== "1024x768", "Mehrbenutzer: nur 1024x768");
});

/** Alle schreibenden Anfragen einer Seite mit Weg und Antwortstatus. */
function wegeMerken(s) {
  const l = [];
  s.on("response", (r) => {
    const q = r.request(), p = new URL(r.url()).pathname;
    if (q.method() === "GET" || !/^\/api\/bestand(\/teile)?$/.test(p)) return;
    l.push({ weg: `${q.method()} ${p}`, status: r.status() });
    if (r.status() >= 400) r.text().then((t) => { l.at(-1).antwort = t.slice(0, 700); l.at(-1).bytes = (q.postData() || "").length; }).catch(() => {});
  });
  return l;
}
const mitName = (m, id) => m.personen.find((p) => p.id === id);

test.describe.serial("Mehrbenutzer", () => {
  const C = {};
  /** Anmelden, einmal schließen (erste Anmeldung schreibt den Betrieb auf den aktuellen Stand), dann die echte Sitzung. */
  async function sitzung(browser, projekt, id, herkunft) {
    const warm = await sitzungOeffnen(browser, projekt, C.r.codes[id], ++folge, herkunft); await warm.cx.close();
    return sitzungOeffnen(browser, projekt, C.r.codes[id], ++folge, herkunft);
  }

  test("M0 Einrichtung", async () => {
    C.r = await raumAnlegen("mehrben", [LEITUNG, PLANUNG, A, B]);
    const m = await mandant(C.r.token[LEITUNG]);
    C.A = mitName(m, A); C.B = mitName(m, B); C.BR = mitName(m, BR);
  });

  /** Stammdaten „Funktion“ einer Person in der Personalakte setzen und speichern. */
  async function funktionSetzen(s, person, wert) {
    await geheZu(s, "Personal");
    await s.getByText(person.nachname).first().click();
    const form = s.locator("[data-stammdaten]");
    await expect(form).toBeVisible();
    await form.getByLabel("Funktion").fill(wert);
    await form.getByRole("button", { name: "Stammdaten speichern" }).click();
    await expect(form.getByRole("button", { name: "Stammdaten speichern" })).toBeDisabled();   // übernommen (nichts Offenes mehr)
    await s.keyboard.press("Escape");
    await expect(s.locator(".sheet-back")).toHaveCount(0);
  }
  /** Eine Abweichung in der Planung eintragen: Dienstart wählen, Zelle der Person am Tag (TT.MM.) anklicken. */
  async function zelleSetzen(s, person, tagKurz, dienst) {
    await geheZu(s, "Personaleinsatz");
    await s.getByRole("button", { name: dienst, exact: true }).click();
    const z = s.locator(`td.einsatz-tag[aria-label*="${person.nachname}, ${person.vorname} am ${tagKurz}"]`);
    await z.scrollIntoViewIfNeeded();
    await z.click();
  }
  const funktionAuf = async (t, id) => mitName(await mandant(t), id).funktion;
  const zelleAuf = async (t, id, tag) => (await mandant(t)).abweichungen[`${id}|${tag}`] ?? null;
  const belegt = (t, fn, wert, grund) => expect.poll(fn, { timeout: 25000, message: grund }).toBe(wert);

  test("M1 verschiedene Bereiche gleichzeitig: Stammdaten (Leitung) und Planzelle (Planung), nichts geht verloren", async ({ browser }, testInfo) => {
    const projekt = testInfo.project.name;
    const l = await sitzung(browser, projekt, LEITUNG, "10.84");
    const p = await sitzung(browser, projekt, PLANUNG, "10.85");
    const tl = C.r.token[LEITUNG];
    try {
      const wl = wegeMerken(l.s), wp = wegeMerken(p.s);
      const fl = fehlerSammler(l.s, ABWEISUNGEN), fp = fehlerSammler(p.s, ABWEISUNGEN);
      await geheZu(p.s, "Personaleinsatz");          // beide halten jetzt den Stand vor allen Änderungen unten
      await geheZu(l.s, "Personal");
      /* Leitung zuerst, die Planung (alter Stand) danach. */
      await funktionSetzen(l.s, C.A, "Verkauf Früh");
      await belegt(tl, () => funktionAuf(tl, A), "Verkauf Früh", "Leitung: Funktion gespeichert");
      await zelleSetzen(p.s, C.B, "20.11.", "S");
      await belegt(tl, () => zelleAuf(tl, B, "2026-11-20"), "S", "Planung: Zelle gespeichert");
      expect(await funktionAuf(tl, A), "die Änderung der Leitung blieb erhalten").toBe("Verkauf Früh");
      /* Umgekehrt: die Leitung (ihr Stand kennt die Zelle der Planung nicht) ändert eine zweite Person. */
      /* Die Leitung (alter Stand: die Zelle der Planung kennt sie nicht) ändert die Funktion einer anderen Person (Voll-PUT, Protokolltext). */
      /* M1-B (behoben): Nach dem Rückfall auf den Voll-PUT liest die Oberfläche vor dem nächsten Voll-PUT frisch und gleicht ab
         (vollAbgleichen). Die Leitung bestätigt ggf. die Rückfrage des Servers, ihre Änderung steht danach auf dem Server — ohne
         „Stammdaten gleichzeitig geändert“ und ohne Neuladen. */
      const r = { gefragt: false, abgewiesen: false };
      Object.assign(r, await leitungSpeichertAltenStand(l.s, C.BR, "Verkauf Spät", () => funktionAuf(tl, BR)));
      testInfo.annotations.push({ type: "M1-B", description: `Rückfrage ${r.gefragt ? "ja" : "nein"}` });
      expect(r.abgewiesen, "keine Abweisung als „gleichzeitig geändert“").toBe(false);
      await expect(l.s.getByRole("dialog").filter({ hasText: "gleichzeitig geändert" })).toHaveCount(0);
      expect(await zelleAuf(tl, B, "2026-11-20"), "die Zelle der Planung steht unverändert da").toBe("S");
      expect(await funktionAuf(tl, A), "die frühere Änderung der Leitung steht unverändert da").toBe("Verkauf Früh");
      await belegt(tl, () => funktionAuf(tl, BR), "Verkauf Spät", "Leitung: zweite Funktion gespeichert");
      expect(await zelleAuf(tl, B, "2026-11-20"), "die Zelle der Planung blieb erhalten").toBe("S");
      expect(await funktionAuf(tl, A)).toBe("Verkauf Früh");
      expect(wp.map((x) => x.weg), "Planung: Zelle über den Teilweg").toContain("POST /api/bestand/teile");
      expect(wp.some((x) => x.weg === "PUT /api/bestand"), "Planung: kein Voll-PUT").toBe(false);
      /* Neuladen beider: beide sehen alles. */
      await l.s.reload(); await p.s.reload();
      await geheZu(p.s, "Personal");
      await expect(p.s.getByText("Verkauf Früh").first()).toBeVisible();
      await expect(p.s.getByText("Verkauf Spät").first()).toBeVisible();
      await geheZu(l.s, "Personaleinsatz");
      await expect(l.s.locator(`td.einsatz-tag[aria-label*="${C.B.nachname}, ${C.B.vorname} am 20.11."]`)).not.toHaveAttribute("aria-label", /: frei$/);
      await ohneQuerscrollen(l.s, "Mehrbenutzer M1");
      expect(fl, "Leitung: keine Fehler").toEqual([]);
      expect(fp, "Planung: keine Fehler").toEqual([]);
    } finally { await l.cx.close(); await p.cx.close(); }
  });

  const zellText = async (s, person, tagKurz) => s.locator(`td.einsatz-tag[aria-label*="${person.nachname}, ${person.vorname} am ${tagKurz}"]`).getAttribute("aria-label");
  /** Fachliche Rückfrage des Servers („braucht eine Bestätigung“), falls sie kommt: bestätigen. @returns {Promise<boolean>} gefragt? */
  const bestaetigenFallsGefragt = async (s, ms = 6000) => {
    const frage = s.getByRole("dialog").filter({ hasText: "braucht eine Bestätigung" });
    const gefragt = await frage.waitFor({ timeout: ms }).then(() => true, () => false);
    if (gefragt) await frage.getByRole("button", { name: "Bestätigen und speichern" }).click();
    return gefragt;
  };

  /** Die Leitung speichert mit altem Stand (Voll-PUT): fragt der Server um Bestätigung, wird bestätigt; wird sie als „gleichzeitig geändert“
      abgewiesen, trägt sie nach dem Neuladen neu ein. @returns {Promise<{gefragt: boolean, abgewiesen: boolean}>} */
  async function leitungSpeichertAltenStand(s, person, wert, lesen) {
    await funktionSetzen(s, person, wert);
    const gefragt = await bestaetigenFallsGefragt(s, 8000);
    const leiste = s.getByRole("alert").filter({ hasText: "Gleichzeitig bearbeitet" });
    const abgewiesen = await leiste.first().waitFor({ timeout: 10000 }).then(() => true, () => false);
    if (abgewiesen) {
      expect(await lesen(), "abgewiesen heißt: nicht geschrieben").not.toBe(wert);
      await expect(leiste.first().getByRole("button", { name: "Als Datei sichern" })).toBeVisible();
      await s.reload();
      await funktionSetzen(s, person, wert);
    }
    return { gefragt, abgewiesen };
  }
  const abwarten = async (s, was, ms = 15000) => s.getByRole("dialog").filter({ hasText: was }).waitFor({ timeout: ms }).then(() => true, () => false);

  test("M2a dieselbe Planzelle: zwei Sitzungen, verschiedene Dienste — Rückfrage, nichts still überschrieben, danach gleich", async ({ browser }, testInfo) => {
    const projekt = testInfo.project.name;
    const l = await sitzung(browser, projekt, LEITUNG, "10.86");
    const p = await sitzung(browser, projekt, PLANUNG, "10.87");
    const tl = C.r.token[LEITUNG];
    try {
      const wl = wegeMerken(l.s);
      const fl = fehlerSammler(l.s, ABWEISUNGEN), fp = fehlerSammler(p.s, ABWEISUNGEN);
      await geheZu(l.s, "Personaleinsatz"); await geheZu(p.s, "Personaleinsatz");
      await zelleSetzen(p.s, C.A, "24.11.", "S");
      await belegt(tl, () => zelleAuf(tl, A, "2026-11-24"), "S", "Planung: Zelle gespeichert");
      await zelleSetzen(l.s, C.A, "24.11.", "F");          // alter Stand der Leitung: die Zelle war noch frei
      const frage = await abwarten(l.s, "gleichzeitig geändert");
      expect(frage, "Rückfrage statt stillem Überschreiben").toBe(true);
      const dlg = l.s.getByRole("dialog").filter({ hasText: "gleichzeitig geändert" });
      expect(await zelleAuf(tl, A, "2026-11-24"), "bis zur Entscheidung gilt die Fassung der Planung").toBe("S");
      await ohneQuerscrollen(l.s, "Mehrbenutzer M2a Rückfrage");
      for (const f of await dlg.locator("fieldset").all()) await f.getByRole("radio").first().check();
      await dlg.getByRole("button", { name: "Entscheidungen speichern" }).click();
      await expect(dlg).toHaveCount(0);
      expect(await zelleAuf(tl, A, "2026-11-24"), "Fremdes übernehmen: die Fassung der Planung bleibt").toBe("S");
      await l.s.reload(); await p.s.reload();
      await geheZu(l.s, "Personaleinsatz"); await geheZu(p.s, "Personaleinsatz");
      expect(await zellText(l.s, C.A, "24.11."), "beide sehen dieselbe Zelle").toBe(await zellText(p.s, C.A, "24.11."));
      expect(await zellText(l.s, C.A, "24.11.")).not.toMatch(/: frei$/);

      /* Zweite Runde: dieselbe Lage, diesmal entscheidet die Leitung „Meins setzen“ — ausdrücklich, nie still. Das Protokoll der Planänderungen
         (kern:aenderungen, vom Server geführt) behält die Änderung der Planung trotzdem. */
      await zelleSetzen(p.s, C.B, "25.11.", "S");
      await belegt(tl, () => zelleAuf(tl, B, "2026-11-25"), "S", "Planung: zweite Zelle gespeichert");
      await zelleSetzen(l.s, C.B, "25.11.", "F");
      expect(await abwarten(l.s, "gleichzeitig geändert"), "zweite Rückfrage").toBe(true);
      expect(await zelleAuf(tl, B, "2026-11-25"), "bis zur Entscheidung gilt die Fassung der Planung").toBe("S");
      for (const f of await dlg.locator("fieldset").all()) await f.getByRole("radio").nth(1).check();
      await dlg.getByRole("button", { name: "Entscheidungen speichern" }).click();
      await expect(dlg).toHaveCount(0);
      testInfo.annotations.push({ type: "M2a-Rückfrage-nach-Entscheidung", description: String(await bestaetigenFallsGefragt(l.s)) });
      await belegt(tl, () => zelleAuf(tl, B, "2026-11-25"), "F", "Meins setzen: die Fassung der Leitung gilt");
      /* Das Protokoll der Planänderungen führt die Nettoänderung gegenüber dem Stand davor (die Zwischenfassung der Planung steht nicht mehr
         darin, weil die Leitung sie ausdrücklich ersetzt hat — die Frage warnt davor); die frühere Runde bleibt vollständig. */
      const vermerke = (await mandant(tl)).aenderungen;
      expect(vermerke.filter((x) => x.personId === B && x.datum === "2026-11-25").map((x) => x.nach), "Vermerk zur ersetzten Zelle: genau einer, mit dem gültigen Dienst").toEqual(["F"]);
      expect(vermerke.filter((x) => x.personId === A && x.datum === "2026-11-24").map((x) => x.nach), "Vermerk der ersten Runde bleibt").toEqual(["S"]);
      expect(fp).toEqual([]);
    } finally { await l.cx.close(); await p.cx.close(); }
  });

  test("M2b dieselbe Eigenschaft derselben Person: zwei Leitungs-Sitzungen — Rückmeldung statt stillem Überschreiben, nach Neuladen konsistent", async ({ browser }, testInfo) => {
    const projekt = testInfo.project.name;
    const l = await sitzung(browser, projekt, LEITUNG, "10.88");
    const l2 = await sitzung(browser, projekt, LEITUNG, "10.89");
    const tl = C.r.token[LEITUNG];
    try {
      const wl = wegeMerken(l.s);
      const fl = fehlerSammler(l.s, ABWEISUNGEN), f2 = fehlerSammler(l2.s, ABWEISUNGEN);
      await geheZu(l.s, "Personal"); await geheZu(l2.s, "Personal");     // beide halten den Stand vor den Änderungen
      await funktionSetzen(l2.s, C.A, "Zweite Sitzung");
      await belegt(tl, () => funktionAuf(tl, A), "Zweite Sitzung", "zweite Sitzung: gespeichert");
      await funktionSetzen(l.s, C.A, "Erste Sitzung");                  // alter Stand: kennt „Zweite Sitzung“ nicht
      const dlg = l.s.getByRole("dialog").filter({ hasText: "gleichzeitig geändert" });
      await dlg.waitFor({ timeout: 15000 });
      expect(await funktionAuf(tl, A), "bis zur Entscheidung gilt die Fassung der zweiten Sitzung").toBe("Zweite Sitzung");
      await ohneQuerscrollen(l.s, "Mehrbenutzer M2b Rückfrage");
      const vorherIds = (await mandant(tl)).protokoll.map((x) => x.id);
      expect(await dlg.locator("legend").allInnerTexts(), "gefragt wird nur nach der Angabe, nicht nach dem Betriebsprotokoll").toEqual([`Stammdaten von ${C.A.vorname} ${C.A.nachname}: Funktion`]);
      await dlg.locator("fieldset").getByRole("radio").nth(1).check();           // Meins setzen: ausdrücklich
      await dlg.getByRole("button", { name: "Entscheidungen speichern" }).click();
      await expect(dlg).toHaveCount(0);
      await bestaetigenFallsGefragt(l.s);
      await belegt(tl, () => funktionAuf(tl, A), "Erste Sitzung", "Meins setzen: die Fassung der ersten Sitzung gilt");
      const nachherIds = (await mandant(tl)).protokoll.map((x) => x.id);
      for (const id of vorherIds) expect(nachherIds, `Protokolleintrag ${id} der anderen Sitzung bleibt`).toContain(id);
      expect(nachherIds.length, "und der eigene kommt dazu").toBeGreaterThan(vorherIds.length);
      /* Beide Sitzungen sehen nach dem Neuladen dasselbe. */
      await l.s.reload(); await l2.s.reload();
      for (const sx of [l.s, l2.s]) { await geheZu(sx, "Personal"); await expect(sx.getByText("Erste Sitzung").first()).toBeVisible(); }
      expect(fl).toEqual([]); expect(f2).toEqual([]);
    } finally { await l.cx.close(); await l2.cx.close(); }
  });

  /** Das Netz bricht ab, solange `aus.an` gilt: alle Schreibwege des Bestands (Voll-PUT und Teilweg) werden abgebrochen. */
  async function netzSteuern(s) {
    const aus = { an: false };
    await s.route("**/api/bestand/teile", (r) => (aus.an ? r.abort("connectionreset") : r.fallback()));
    await s.route("**/api/bestand", (r) => (aus.an && r.request().method() === "PUT" ? r.abort("connectionreset") : r.fallback()));
    return aus;
  }

  test("M4 Netzfehler beim Speichern: Meldung, Eingabe bleibt, Wiederholung klappt (Planung über den Teilweg, Leitung über den Voll-PUT)", async ({ browser }, testInfo) => {
    const projekt = testInfo.project.name;
    const p = await sitzung(browser, projekt, PLANUNG, "10.90");
    const l = await sitzung(browser, projekt, LEITUNG, "10.91");
    const tl = C.r.token[LEITUNG];
    try {
      const fp = fehlerSammler(p.s, [{ pfad: "POST /api/bestand/teile", status: 409 }]);
      const netzP = await netzSteuern(p.s), netzL = await netzSteuern(l.s);
      /* Planung: eine Zelle bei abgebrochenem Netz. */
      await geheZu(p.s, "Personaleinsatz");
      netzP.an = true;
      await zelleSetzen(p.s, C.B, "26.11.", "F");
      const leiste = p.s.getByRole("alert").filter({ hasText: "gespeichert" });
      await expect(leiste.first(), "Meldung statt stillem Verlust").toBeVisible({ timeout: 30000 });
      await expect(leiste.first()).toContainText("Keine Verbindung");
      expect(await zellText(p.s, C.B, "26.11."), "die Eingabe bleibt sichtbar").not.toMatch(/: frei$/);
      expect(await zelleAuf(tl, B, "2026-11-26"), "auf dem Server ist nichts angekommen").toBeNull();
      await ohneQuerscrollen(p.s, "Mehrbenutzer M4 Planung");
      netzP.an = false;
      await leiste.first().getByRole("button", { name: "Noch einmal senden" }).click();
      await belegt(tl, () => zelleAuf(tl, B, "2026-11-26"), "F", "Wiederholung: Zelle gespeichert");
      await expect(leiste).toHaveCount(0, { timeout: 20000 });

      /* Leitung: Stammdaten bei abgebrochenem Netz. */
      netzL.an = true;
      const leisteL = l.s.getByRole("alert").filter({ hasText: "gespeichert" });
      await funktionSetzen(l.s, C.A, "Nach Netzfehler");
      await expect(leisteL.first(), "Meldung statt stillem Verlust").toBeVisible({ timeout: 30000 });
      await expect(leisteL.first()).toContainText("Keine Verbindung");
      expect(await funktionAuf(tl, A), "auf dem Server ist nichts angekommen").not.toBe("Nach Netzfehler");
      netzL.an = false;
      await leisteL.first().getByRole("button", { name: "Noch einmal senden" }).click();
      await belegt(tl, () => funktionAuf(tl, A), "Nach Netzfehler", "Wiederholung: Funktion gespeichert");
      await expect(leisteL).toHaveCount(0, { timeout: 20000 });
      expect(await zelleAuf(tl, B, "2026-11-26"), "nichts von beidem ging verloren").toBe("F");
      expect(fp.filter((x) => !/^netz:/.test(x)), "Planung: keine weiteren Fehler").toEqual([]);
    } finally { await p.cx.close(); await l.cx.close(); }
  });

  test("M5 Beschäftigte als zweite Sitzung: Antrag und Leitungsänderung gleichzeitig, nichts geht verloren", async ({ browser }, testInfo) => {
    const projekt = testInfo.project.name;
    const l = await sitzung(browser, projekt, LEITUNG, "10.92");
    const b = await sitzung(browser, projekt, B, "10.93");
    const tl = C.r.token[LEITUNG];
    const antraege = async () => ((await mandant(tl)).anfragen || []).filter((x) => x.typ === "abwesenheit" && x.personId === B);
    const antragStellen = async (von, bis, anmerkung) => {
      await geheZu(b.s, "Anliegen");
      await b.s.getByRole("button", { name: "Frei beantragen", exact: true }).first().click();
      const blatt = b.s.getByRole("dialog").first();
      await blatt.getByLabel("Art").selectOption({ label: "Urlaub" });
      await blatt.getByLabel("Von").fill(von); await blatt.getByLabel("Bis").fill(bis);
      await blatt.getByLabel("Anmerkung").fill(anmerkung);
      await blatt.getByRole("button", { name: "Antrag stellen" }).click();
    };
    try {
      const wb = wegeMerken(b.s);
      const fl = fehlerSammler(l.s, ABWEISUNGEN), fb = fehlerSammler(b.s, ABWEISUNGEN);
      await geheZu(l.s, "Personal");
      await funktionSetzen(l.s, C.A, "Vor dem Antrag");           // erste Leitungsänderung, frischer Stand
      await belegt(tl, () => funktionAuf(tl, A), "Vor dem Antrag", "Leitung: gespeichert");
      await antragStellen("2027-03-08", "2027-03-10", "Erster Antrag");
      await belegt(tl, async () => (await antraege()).length, 1, "Beschäftigte: Antrag gespeichert");
      /* Die Leitung (alter Stand: der Antrag fehlt ihr) speichert eine zweite Änderung. */
      const r = await leitungSpeichertAltenStand(l.s, C.A, "Nach dem Antrag", () => funktionAuf(tl, A));
      testInfo.annotations.push({ type: "M5", description: `Leitung mit altem Stand: Rückfrage ${r.gefragt ? "ja" : "nein"}, abgewiesen ${r.abgewiesen ? "ja" : "nein"}` });
      await belegt(tl, () => funktionAuf(tl, A), "Nach dem Antrag", "Leitung: zweite Änderung gespeichert");
      expect((await antraege()).map((x) => x.anmerkung ?? x.text ?? x.status), "der Antrag blieb erhalten").toHaveLength(1);
      /* Umgekehrt: die Beschäftigte (alter Stand: kennt die Leitungsänderung nicht) stellt einen zweiten Antrag — Teilweg, kein Voll-PUT. */
      await antragStellen("2027-03-22", "2027-03-24", "Zweiter Antrag");
      await belegt(tl, async () => (await antraege()).length, 2, "Beschäftigte: zweiter Antrag gespeichert");
      expect(wb.some((x) => x.weg === "PUT /api/bestand"), "Beschäftigte: kein Voll-PUT").toBe(false);
      expect(await funktionAuf(tl, A), "die Änderung der Leitung blieb erhalten").toBe("Nach dem Antrag");
      await l.s.reload(); await b.s.reload();
      await geheZu(b.s, "Anliegen");
      await expect(b.s.getByText(/Urlaub/).first(), "die Beschäftigte sieht ihre Anträge").toBeVisible();
      expect(fl, "Leitung: keine Fehler").toEqual([]); expect(fb, "Beschäftigte: keine Fehler").toEqual([]);
    } finally { await l.cx.close(); await b.cx.close(); }
  });

  test("M6 zwei Planer in verschiedenen Einheiten und Monaten eines Betriebs mit mehreren Einheiten", async ({ browser }, testInfo) => {
    const projekt = testInfo.project.name;
    const E1 = "hl-p03", E2 = "hl-p12", P1 = "hl-p04", P2 = "hl-p14", LT = "hl-p01";
    const r = await raumAnlegen("mehrben-pflege", [LT, E1, E2], "pflege");
    const t = r.token[LT];
    const m0 = await mandant(t);
    const per1 = mitName(m0, P1), per2 = mitName(m0, P2);
    const dienst = m0.dienstarten.find((d) => d.id === "F").kurz;
    /** Ein Tag des Monats, an dem die Person noch keine Abweichung hat (der Klick setzt dann genau den gewählten Dienst). */
    const freierTag = (id, monat) => { for (let d = 18; d <= 28; d++) { const iso = `${monat}-${String(d).padStart(2, "0")}`; if (m0.abweichungen[`${id}|${iso}`] === undefined) return { iso, kurz: `${String(d).padStart(2, "0")}.${monat.slice(5)}.` }; } throw new Error("kein freier Tag"); };
    const tag1 = freierTag(P1, "2026-11"), tag2 = freierTag(P2, "2026-12");
    const warm = async (id, h) => { const w = await sitzungOeffnen(browser, projekt, r.codes[id], ++folge, h); await w.cx.close(); return sitzungOeffnen(browser, projekt, r.codes[id], ++folge, h); };
    const s1 = await warm(E1, "10.94"), s2 = await warm(E2, "10.95");
    try {
      const f1 = fehlerSammler(s1.s, ABWEISUNGEN), f2 = fehlerSammler(s2.s, ABWEISUNGEN);
      const w1 = wegeMerken(s1.s), w2 = wegeMerken(s2.s);
      await geheZu(s1.s, "Personaleinsatz"); await geheZu(s2.s, "Personaleinsatz");   // beide halten den Stand vor allen Änderungen
      /* Einheit 1, Monat 1 (November) und Einheit 2, Monat 2 (Dezember) nacheinander, jeweils mit altem Stand der anderen Sitzung. */
      await s1.s.getByRole("button", { name: dienst, exact: true }).click();
      await s1.s.locator(`td.einsatz-tag[aria-label*="${per1.nachname}, ${per1.vorname} am ${tag1.kurz}"]`).click();
      await belegt(t, async () => (await mandant(t)).abweichungen[`${P1}|${tag1.iso}`] ?? null, dienst, "Einheit 1: Zelle gespeichert");
      await s2.s.getByRole("group", { name: "Zeitraum wechseln" }).getByRole("button", { name: "Weiter" }).click();
      await s2.s.getByRole("button", { name: dienst, exact: true }).click();
      await s2.s.locator(`td.einsatz-tag[aria-label*="${per2.nachname}, ${per2.vorname} am ${tag2.kurz}"]`).click();
      const fragen = await abwarten(s2.s, "gleichzeitig geändert", 8000);
      testInfo.annotations.push({ type: "M6", description: `zweiter Planer (anderer Monat, andere Einheit) mit altem Stand: Rückfrage ${fragen ? "ja" : "nein"}` });
      if (fragen) {
        const dlg = s2.s.getByRole("dialog").filter({ hasText: "gleichzeitig geändert" });
        console.log("M6-FRAGEN", JSON.stringify(await dlg.locator("legend").allInnerTexts()));
        for (const f of await dlg.locator("fieldset").all()) await f.getByRole("radio").first().check();
        await dlg.getByRole("button", { name: "Entscheidungen speichern" }).click();
        await bestaetigenFallsGefragt(s2.s);
      }
      await belegt(t, async () => (await mandant(t)).abweichungen[`${P2}|${tag2.iso}`] ?? null, dienst, "Einheit 2: Zelle gespeichert");
      expect((await mandant(t)).abweichungen[`${P1}|${tag1.iso}`], "die Zelle der ersten Einheit blieb erhalten").toBe(dienst);
      expect(w1.some((x) => x.weg === "PUT /api/bestand") || w2.some((x) => x.weg === "PUT /api/bestand"), "Planung über den Teilweg, kein Voll-PUT").toBe(false);
      await s1.s.reload(); await s2.s.reload();
      expect(f1).toEqual([]); expect(f2).toEqual([]);
    } finally { await s1.cx.close(); await s2.cx.close(); }
  });

  test("M7 Sitzung läuft ab (Zugang entzogen), während die Planung bearbeitet: Hinweis, Eingabe bleibt, nichts unter fremder Identität", async ({ browser }, testInfo) => {
    const projekt = testInfo.project.name;
    const r = await raumAnlegen("mehrben-ablauf", [LEITUNG, PLANUNG]);
    const tl = r.token[LEITUNG];
    const m0 = await mandant(tl);
    const person = mitName(m0, A);
    const wm = async (id, h) => { const w = await sitzungOeffnen(browser, projekt, r.codes[id], ++folge, h); await w.cx.close(); return sitzungOeffnen(browser, projekt, r.codes[id], ++folge, h); };
    const p = await wm(PLANUNG, "10.96");
    try {
      await geheZu(p.s, "Personaleinsatz");
      const vorher = JSON.stringify([(await mandant(tl)).abweichungen, (await mandant(tl)).aenderungen, (await mandant(tl)).protokoll]);
      /* Der Betreiber entzieht den Zugang der Planung, während sie arbeitet. */
      expect((await api("/api/zugang-sperren", { methode: "POST", token: r.bt, rumpf: { code: r.codes[PLANUNG] } })).status).toBe(200);
      await p.s.getByRole("button", { name: "S", exact: true }).click();
      const z = p.s.locator(`td.einsatz-tag[aria-label*="${person.nachname}, ${person.vorname} am 24.11."]`);
      await z.click();
      const leiste = p.s.getByRole("alert").filter({ hasText: "gespeichert" });
      await expect(leiste.first(), "Hinweis statt stillem Verlust").toBeVisible({ timeout: 30000 });
      await expect(leiste.first()).toContainText("Sitzung ist abgelaufen");
      expect(await zellText(p.s, person, "24.11."), "die Eingabe bleibt sichtbar").not.toMatch(/: frei$/);
      await ohneQuerscrollen(p.s, "Mehrbenutzer M7");
      /* Fremde Identität: der Zugangscode einer ANDEREN Person (Leitung) schickt die Arbeit der Planung nicht ab; der entzogene Code der Planung auch nicht. */
      await leiste.first().getByLabel(/Zugangscode|Code/).first().fill(r.codes[LEITUNG]);
      await leiste.first().getByRole("button", { name: "Anmelden und senden" }).click();
      await dialogBestaetigen(p.s, { titel: "Zugang wechseln?", knopf: "Wechseln und verwerfen" });
      await p.s.waitForTimeout(8000);
      /* Die Anmeldung mit dem Code einer ANDEREN Person macht den Reiter zu deren Sitzung; die offene Eingabe der Planung wird weder unter dieser
         Identität gesendet noch gespeichert (Befund: sie wird dabei ohne Hinweis verworfen). */
      await expect(p.s.getByText(`Guten Morgen, ${mitName(m0, LEITUNG).vorname}`), "der Reiter gehört jetzt der Leitung").toBeVisible();
      expect(JSON.stringify([(await mandant(tl)).abweichungen, (await mandant(tl)).aenderungen, (await mandant(tl)).protokoll]), "nichts unter fremder Identität geschrieben").toBe(vorher);
      const nachher = JSON.stringify([(await mandant(tl)).abweichungen, (await mandant(tl)).aenderungen, (await mandant(tl)).protokoll]);
      expect(nachher, "nichts wurde geschrieben (weder Zelle noch Vermerk noch Protokoll)").toBe(vorher);
      expect((await api("/api/bestand", { token: r.token[PLANUNG] })).status, "der entzogene Zugang hat keinen Zugriff mehr").toBeGreaterThanOrEqual(401);
    } finally { await p.cx.close(); }
  });
});
