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
     M4  Netzfehler beim Speichern (Route bricht ab), Planung (Teilweg) und Leitung (Voll-PUT): „Keine Verbindung“, Eingabe bleibt,
         „Noch einmal senden“ speichert.

   Nur über e2e/schalterfunktionen-lauf.mjs unter werkzeug/isoliert.sh:
     werkzeug/isoliert.sh --zeit 1200 --env E2E_PORT -- node e2e/schalterfunktionen-lauf.mjs e2e/mehrbenutzer-fachablauf.spec.mjs --project=1024x768 --workers=1 --trace off
   Erfundene Personen; Zugangscodes werden nie ausgegeben. zeit-ok: Raumname und Wartezeiten nutzen die Wanduhr. */
import { test, expect, geheZu } from "./hilfen.mjs";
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

async function raumAnlegen(praefix, zugang) {
  const bcode = process.env[BETREIBER_VAR];
  if (!bcode) throw new Error("Kein Betreibercode (global-setup.mjs gelaufen?)");
  const bt = await anmeldenApi(bcode);
  const raum = `${praefix}-${Date.now().toString(36)}${++rn}`;      // zeit-ok: nur eindeutiger Raumname
  const inhalt = testbetriebBestand({ betriebe: ["laden"] });
  const a = await api("/api/bestand-anlegen", { methode: "POST", token: bt, rumpf: { bestand: raum, inhalt } });
  if (a.status !== 200) throw new Error(`Raum ${praefix}: ${a.status} ${a.fehler || ""}`);
  const personen = TESTBETRIEBE_PERSONEN.filter((p) => p.betrieb === "laden" && zugang.includes(p.personId));
  const z = await api("/api/zugaenge", { methode: "POST", token: bt, rumpf: { bestand: raum, eintraege: personen.map((p) => ({ rolle: p.rolle, personId: p.personId, name: inhalt.mandanten[0].name })) } });
  if (z.status !== 200) throw new Error(`Zugänge: ${z.status} ${z.fehler || ""}`);
  const codes = {}, token = {};
  personen.forEach((p, i) => { codes[p.personId] = z.zugaenge[i].code; });
  for (const id of Object.keys(codes)) token[id] = await anmeldenApi(codes[id]);
  return { raum, codes, token };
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
      await funktionSetzen(l.s, C.BR, "Verkauf Spät");
      /* Befund M1-B: Der Server fragt für die FREMDE Zelle nach einer Bestätigung („Mindestbesetzung unterschritten“) und weist die Änderung
         danach als „Stammdaten gleichzeitig geändert“ ab (kern:aenderungen, vom Server geführt, ist seit dem Lesen der Leitung gewachsen).
         Kein Verlust auf beiden Seiten: die Änderung der Leitung steht in der Leiste „nicht gespeichert“, nach Neuladen trägt sie sie neu ein. */
      const frage = l.s.getByRole("dialog").filter({ hasText: "braucht eine Bestätigung" });
      const gefragt = await frage.waitFor({ timeout: 8000 }).then(() => true, () => false);
      if (gefragt) await frage.getByRole("button", { name: "Bestätigen und speichern" }).click();
      const leiste = l.s.getByRole("alert").filter({ hasText: "Gleichzeitig bearbeitet" });
      const abgewiesen = await leiste.first().waitFor({ timeout: 10000 }).then(() => true, () => false);
      testInfo.annotations.push({ type: "M1-B", description: `Rückfrage ${gefragt ? "ja" : "nein"}, als gleichzeitig geändert abgewiesen: ${abgewiesen ? "ja" : "nein"}` });
      expect(await zelleAuf(tl, B, "2026-11-20"), "die Zelle der Planung steht unverändert da").toBe("S");
      expect(await funktionAuf(tl, A), "die frühere Änderung der Leitung steht unverändert da").toBe("Verkauf Früh");
      if (abgewiesen) {
        expect(await funktionAuf(tl, BR), "abgewiesen heißt: nicht geschrieben").not.toBe("Verkauf Spät");
        await expect(leiste.first().getByRole("button", { name: "Als Datei sichern" }), "Ausweg: als Datei sichern").toBeVisible();
        await l.s.reload();
        await funktionSetzen(l.s, C.BR, "Verkauf Spät");
      }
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
});
