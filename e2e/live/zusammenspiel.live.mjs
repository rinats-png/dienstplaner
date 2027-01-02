/* ==========================================================================
   LIVE-PRÜFUNG BLOCK 3 „ZUSAMMENSPIEL“ — nur in Prüfbetrieb A aus der Zugangsdatei, KEIN Selbststart
   (Regeln: docs/acc45/LIVEPRUEFLISTE.md). Alles Angelegte heißt LIVEPRUEF-… und wird zurückgenommen.

   C1 P12  Tauschbörse: offenes Gesuch der Beschäftigten (aus F7), eine zweite Person im Schichtdienst meldet sich
           („Ich übernehme“), die Leitung sieht die Meldung, die Person nimmt sie zurück. Die zweite Person entsteht über
           Einladung (nur Link) und bekommt danach die Sperre ihres Codes (wie Q2).
   C2 P14  Antrag „Frei“ in den nächsten acht Wochen, die Leitung sieht ihn in der Kapazitätsvorschau, lehnt ab;
           Jahresurlaubsrunde nur ansehen (eine Runde zu eröffnen unterrichtet alle Beschäftigten).
   C3 R11/R12  Vorübergehende Dienstart „LIVEPRUEF-Bedarf-…“ mit Bedarf 1 erzeugt Lücken im übernächsten Monat (nicht freigegeben);
           Planungsassistent rechnet einen Vorschlag, der wird verworfen (Server unverändert). Planvorschlag des Planers ansehen
           (Schalter im Betrieb, Rücknahmebereich). Die Dienstart wird wieder gelöscht.
           Bewusst nicht: die Voraussetzungen des Planers (Erklärung zur Vertretung, Hauptschalter) – das sind Erklärungen der
           Leitung, keine Prüfschritte.

   Bleibt stehen: die Person „LIVEPRUEF-Tausch-…“ (Code gesperrt), der abgelehnte Antrag „LIVEPRUEF-Kapazitaet-…“.
   ========================================================================== */
import { test, expect } from "@playwright/test";
import { BASIS, VIEWPORTS, api, token, warte, maskieren, merkeGeheim, zugaengeLesen, betriebGeprueft, bildPfad, heuteIso, tagPlus } from "./live-umgebung.mjs";
import { probe, probenRahmen, ruhe, tourZu, text, anmeldenUI, neuerKontext } from "./live-browser.mjs";

const Z = zugaengeLesen();
const LAUF = (Date.parse(process.env.CENTRIC_LIVE_LAUFSTART || "") || Date.now()).toString(36).slice(-5);
const BREIT = VIEWPORTS[0];
const TELEFON = VIEWPORTS[1];
const MONATE = ["Januar", "Februar", "März", "April", "Mai", "Juni", "Juli", "August", "September", "Oktober", "November", "Dezember"];
probenRahmen();

const fehlerText = (e) => maskieren(String(e && e.message).split("\n")[0]).slice(0, 180);
let tL = null;
async function leitung() { if (!tL) tL = await token(Z.A.codes.leitung); return tL; }
async function mandant() { return (await api("/api/bestand", { token: await leitung() })).bestand.mandanten[0]; }
async function bisServer(pruef, ms = 20_000) {
  const ende = Date.now() + ms;
  let m;
  for (;;) { m = await mandant(); if (pruef(m)) return { ok: true, m }; if (Date.now() > ende) return { ok: false, m }; await new Promise((r) => setTimeout(r, 1000)); }
}
async function ansicht(page, bereich, name) {
  await page.locator(".bereiche .bpille", { hasText: bereich }).first().click();
  await page.waitForTimeout(200);
  await page.locator(".unterleiste .utab").filter({ hasText: new RegExp(`^${name}(\\s*\\d+)?$`) }).first().click();
  await ruhe(page);
  await tourZu(page);
}
async function bild(page, name) { const p = bildPfad(name); await page.screenshot({ path: p }); return p; }
const reiter = (page, n) => page.locator(".m-tabs button", { hasText: n }).first().click().then(() => ruhe(page));
const kurz = (iso) => `${iso.slice(8, 10)}.${iso.slice(5, 7)}.`;
async function leitungSeite(browser) {
  const k = await neuerKontext(browser, BREIT);
  await anmeldenUI(k.page, Z.A.codes.leitung);
  k.beo.nehmen();
  k.page.on("dialog", (d) => d.accept());
  return k;
}

test.describe("Live-Block 3 (Zusammenspiel) im Prüfbetrieb A", () => {
  test.beforeAll(async () => {
    test.skip(!Z.A || !Z.A.codes.leitung || !Z.A.codes.mitarbeiter, "Prüfbetrieb A mit Leitungs- und Beschäftigtencode fehlt");
    expect(betriebGeprueft((await api("/api/bestand", { token: await leitung() })).bestand), "Schreibschutz: nur Prüfbetriebe").toBe(true);
  });

  test("C1 Tauschbörse: Meldung einer zweiten Person und Rücknahme (P12)", async ({ browser }) => {
    const m0 = await mandant();
    const ma = m0.personen.find((p) => p.rolle === "mitarbeiter");
    const gesuch = (m0.anfragen || []).filter((a) => a.typ === "tausch" && a.status === "offen" && a.personId === ma.id && a.von >= heuteIso())
      .sort((a, b) => a.von.localeCompare(b.von))[0];
    test.skip(!gesuch, "kein offenes Tauschgesuch der Beschäftigten (entsteht in F7)");
    const NACH = `LIVEPRUEF-Tausch-${LAUF}`;
    /* 1. zweite Person anlegen und einladen (nur Link) */
    const L = await leitungSeite(browser);
    let s = "", link = "";
    try {
      s = "Person anlegen";
      await ansicht(L.page, "Team", "Personal");
      await L.page.getByRole("button", { name: "Person hinzufügen" }).first().click();
      const blatt = L.page.getByRole("dialog", { name: "Person hinzufügen" });
      await blatt.getByLabel("Vorname").fill("Tom");
      await blatt.getByLabel("Nachname").fill(NACH);
      await blatt.getByRole("button", { name: "Hinzufügen" }).click();
      await expect(blatt).toBeHidden();
      await L.page.waitForTimeout(1500);
      s = "Einladung ausstellen";
      const wahl = L.page.getByRole("combobox", { name: "Person für die Einladung" });
      await wahl.selectOption(await wahl.locator("option", { hasText: NACH }).first().getAttribute("value"));
      await L.page.getByRole("button", { name: "Einladung ausstellen" }).click();
      const best = L.page.getByLabel("Eigener Zugangscode");
      if (await best.waitFor({ timeout: 4000 }).then(() => true).catch(() => false)) {
        await best.fill(Z.A.codes.leitung);
        await L.page.getByRole("button", { name: "Einladung ausstellen" }).click();
      }
      const l = L.page.locator("code[data-link]").first();
      await l.waitFor({ timeout: 15000 });
      link = (await l.innerText()).trim();
      merkeGeheim(link, (await L.page.locator("code[data-einladung]").first().innerText()).trim());
      s = "";
    } catch (e) { s = `${s}: ${fehlerText(e)}`; }
    await L.ctx.close();
    let code = "";
    if (link) {
      const k = await neuerKontext(browser, TELEFON);
      try {
        await k.page.goto(link.replace(BASIS, ""), { waitUntil: "load" });
        const knopf = k.page.getByRole("button", { name: "Einladung einlösen" });
        if (await knopf.waitFor({ timeout: 15000 }).then(() => true).catch(() => false)) await knopf.click();
        const c = k.page.locator("code[data-zugangscode]").first();
        await c.waitFor({ timeout: 20000 });
        code = (await c.innerText()).trim();
        merkeGeheim(code);
      } catch (e) { s = s || `Einlösen: ${fehlerText(e)}`; }
      await k.ctx.close();
    }
    probe({ bereich: "Tausch", route: "Team › Personal › zweite Person anlegen, Einladung (Link) einlösen", rolle: "leitung / öffentlich", viewport: "1440/390",
      erwartet: "persönlicher Code der zweiten Person", tatsaechlich: s || (code ? "Code erhalten" : "kein Code"), ok: !s && !!code });
    test.skip(!code, "keine zweite Person");
    const zweite = (await mandant()).personen.find((p) => p.nachname === NACH);
    /* 2. die zweite Person meldet sich am Telefon */
    const T = await neuerKontext(browser, TELEFON);
    let s2 = "";
    const karte = () => T.page.locator("main").locator("div").filter({ hasText: "sucht Tausch" }).filter({ hasText: kurz(gesuch.von) })
      .filter({ has: T.page.getByRole("button", { name: /^(Ich übernehme|Meldung zurücknehmen)$/ }) }).last();
    try {
      await anmeldenUI(T.page, code);
      T.beo.nehmen();
      await reiter(T.page, "Anliegen");
      await karte().getByRole("button", { name: "Ich übernehme" }).click();
      await ruhe(T.page);
    } catch (e) { s2 = fehlerText(e); }
    const gemeldet = await bisServer((m) => ((m.anfragen.find((a) => a.id === gesuch.id) || {}).interessenten || []).includes(zweite && zweite.id));
    probe({ bereich: "Tausch", route: `Anliegen › Tauschbörse › ${kurz(gesuch.von)} › Ich übernehme`, rolle: "mitarbeiter (zweite Person)", viewport: "390",
      erwartet: "Meldung auf dem Server am Gesuch", tatsaechlich: s2 || (gemeldet.ok ? "gemeldet" : "keine Meldung"), ok: !s2 && gemeldet.ok,
      bild: await bild(T.page, "C1-tausch-gemeldet"), details: T.beo.nehmen() });
    /* 3. die Leitung sieht die Meldung */
    const L2 = await leitungSeite(browser);
    let sicht = "";
    try {
      await ansicht(L2.page, "Entscheiden", "Tauschbörse");
      sicht = text(await L2.page.locator("main").innerText());
    } catch (e) { sicht = fehlerText(e); }
    const leitungSieht = /1 Meldung/.test(sicht) && sicht.includes(NACH);
    probe({ bereich: "Tausch", route: "Entscheiden › Tauschbörse", rolle: "leitung", viewport: "1440", erwartet: "Gesuch mit „1 Meldung“ und der zweiten Person zur Entscheidung",
      tatsaechlich: leitungSieht ? "Meldung mit Person sichtbar" : `nicht sichtbar: ${sicht.slice(0, 120)}`, ok: leitungSieht, bild: await bild(L2.page, "C1-tausch-leitung"), details: L2.beo.nehmen() });
    await L2.ctx.close();
    /* 4. Rücknahme der Meldung durch die zweite Person */
    let s3 = "";
    try {
      await karte().getByRole("button", { name: "Meldung zurücknehmen" }).click();
      await ruhe(T.page);
    } catch (e) { s3 = fehlerText(e); }
    const zurueck = await bisServer((m) => !((m.anfragen.find((a) => a.id === gesuch.id) || {}).interessenten || []).includes(zweite && zweite.id));
    probe({ bereich: "Tausch", route: "Anliegen › Tauschbörse › Meldung zurücknehmen", rolle: "mitarbeiter (zweite Person)", viewport: "390",
      erwartet: "Meldung vom Gesuch entfernt, Gesuch weiter offen", tatsaechlich: s3 || (zurueck.ok ? "zurückgenommen" : "noch gemeldet"), ok: !s3 && zurueck.ok, details: T.beo.nehmen() });
    await T.ctx.close();
    /* 5. Code der zweiten Person sperren */
    await warte();
    const sp = await api("/api/zugang-sperren", { methode: "POST", token: await leitung(), rumpf: { code } });
    await warte();
    const nachher = await api("/api/anmelden", { methode: "POST", rumpf: { zugangscode: code } });
    probe({ bereich: "Tausch", route: "POST /api/zugang-sperren (Code der zweiten Person)", rolle: "leitung", erwartet: "Sperre 200, Anmeldung abgewiesen",
      tatsaechlich: `Sperre ${sp.status}, Anmeldung ${nachher.status}`, ok: sp.status === 200 && nachher.status >= 400 && !nachher.token });
  });

  test("C2 Antrag in der Kapazitätsvorschau, Ablehnung (P14)", async ({ browser }) => {
    const notiz = `LIVEPRUEF-Kapazitaet-${LAUF}`;
    const VON = tagPlus(heuteIso(), 20), BIS = tagPlus(heuteIso(), 21);
    const k = await neuerKontext(browser, TELEFON);
    let s = "";
    try {
      await anmeldenUI(k.page, Z.A.codes.mitarbeiter);
      k.beo.nehmen();
      await reiter(k.page, "Anliegen");
      await k.page.getByRole("button", { name: "Frei beantragen" }).click();
      const d = k.page.getByRole("dialog", { name: "Frei beantragen" });
      await d.getByLabel("Von").fill(VON);
      await d.getByLabel("Bis").fill(BIS);
      await d.getByLabel("Anmerkung").fill(notiz);
      await d.getByRole("button", { name: "Antrag stellen" }).click();
      await expect(d).toBeHidden();
    } catch (e) { s = fehlerText(e); }
    const offen = await bisServer((m) => (m.anfragen || []).some((a) => a.text === notiz && a.status === "offen"));
    probe({ bereich: "Anträge", route: `Anliegen › Frei beantragen ${kurz(VON)}–${kurz(BIS)}`, rolle: "mitarbeiter", viewport: "390", erwartet: "Antrag offen auf dem Server",
      tatsaechlich: s || (offen.ok ? "offen" : "fehlt"), ok: !s && offen.ok, details: k.beo.nehmen() });
    await k.ctx.close();
    const { ctx, page, beo } = await leitungSeite(browser);
    let kap = "", runde = "", e1 = "";
    try {
      await ansicht(page, "Entscheiden", "Anträge");
      kap = text(await page.locator("main").innerText());
      await page.locator("main").getByRole("tab", { name: "Jahresurlaubsrunde" }).click();
      await ruhe(page);
      runde = text(await page.locator("main").innerText());
      await page.locator("main").getByRole("tab", { name: "Einzelanträge" }).click();
      await ruhe(page);
    } catch (e) { e1 = fehlerText(e); }
    /* Kapazität über acht Wochen; die Woche des Antrags (Montag davor) steht in der Vorschau. Ältere Fassung: „Kapazität der nächsten acht
       Wochen“ mit „n offene Anträge einbezogen“, neuere: Karte „Kapazität · acht Wochen“ mit hervorgehobener Woche des markierten Antrags. */
    const d0 = new Date(`${VON}T12:00:00Z`); d0.setUTCDate(d0.getUTCDate() - ((d0.getUTCDay() + 6) % 7));
    const woche = `ab ${kurz(d0.toISOString().slice(0, 10))}`;
    const m1 = /Kapazität/.test(kap) && /acht Wochen/.test(kap) && (kap.includes(woche) || /[1-9]\d* offene Anträge? einbezogen/.test(kap)) && kap.includes(notiz);
    const zeileWoche = (kap.match(new RegExp(`${woche.replace(/\./g, "\\.")}[^a]{0,40}`)) || [""])[0];
    probe({ bereich: "Anträge", route: "Entscheiden › Anträge › Kapazitätsvorschau; Reiter Jahresurlaubsrunde", rolle: "leitung", viewport: "1440",
      erwartet: "Antrag in der Liste, Kapazität über acht Wochen mit der Woche des Antrags; Jahresurlaubsrunde lesbar",
      tatsaechlich: e1 || `Kapazität ${m1 ? `ja („${zeileWoche.trim()}“)` : "fehlt"}; Runde ${/Runde|Jahresurlaub/.test(runde) ? "lesbar" : "leer"}`,
      ok: !e1 && m1 && /Runde|Jahresurlaub/.test(runde), bild: await bild(page, "C2-kapazitaet"), details: beo.nehmen() });
    let e2 = "";
    try {
      await page.getByRole("button", { name: new RegExp(notiz) }).first().click();
      await page.getByRole("button", { name: "Ablehnen", exact: true }).first().click();
    } catch (e) { e2 = fehlerText(e); }
    const ab = await bisServer((m) => (m.anfragen || []).some((a) => a.text === notiz && a.status === "abgelehnt"));
    probe({ bereich: "Anträge", route: "Entscheiden › Anträge › Ablehnen", rolle: "leitung", viewport: "1440", erwartet: "abgelehnt (Rücknahme nach Liveprüfliste)",
      tatsaechlich: e2 || (ab.ok ? "abgelehnt" : "nicht abgelehnt"), ok: !e2 && ab.ok, details: beo.nehmen() });
    await ctx.close();
  });

  test("C3 Planungsassistent und Planvorschlag (R11, R12)", async ({ browser }) => {
    const NAME = `LIVEPRUEF-Bedarf-${LAUF}`;
    const ziel = new Date(`${heuteIso().slice(0, 7)}-15T12:00:00Z`); ziel.setUTCMonth(ziel.getUTCMonth() + 2);
    const ZIEL = `${MONATE[ziel.getUTCMonth()]} ${ziel.getUTCFullYear()}`;
    const ym = `${ziel.getUTCFullYear()}-${String(ziel.getUTCMonth() + 1).padStart(2, "0")}`;
    const m0 = await mandant();
    test.skip(!!(m0.freigaben || {})[ym], `${ym} ist freigegeben – keine Lücken erzeugen`);
    const { ctx, page, beo } = await leitungSeite(browser);
    let s = "";
    try {
      s = "Dienstart mit Bedarf";
      await ansicht(page, "Verwaltung", "Dienstarten");
      await page.getByRole("button", { name: "Dienstart anlegen" }).click();
      const d = page.getByRole("dialog", { name: "Neue Dienstart" });
      await d.getByRole("textbox", { name: "Bezeichnung" }).fill(NAME);
      await d.getByRole("textbox", { name: "Kürzel" }).fill("LB");
      for (const f of ["Mo – Do", "Freitag", "Samstag", "So / Feiertag"]) await d.getByRole("spinbutton", { name: f }).fill("1");
      await d.getByRole("button", { name: "Speichern" }).click();
      await expect(d).toBeHidden();
      s = "";
    } catch (e) { s = `${s}: ${fehlerText(e)}`; }
    const da = await bisServer((m) => (m.dienstarten || []).some((x) => x.name === NAME));
    const abwVor = JSON.stringify(da.m.abweichungen || {});
    let ergebnis = "", s2 = "";
    try {
      await ansicht(page, "Planen", "Monatsplan");
      for (let i = 0; i < 4 && !(await page.locator("main h1").first().innerText()).includes(ZIEL); i++) {
        await page.locator("main").getByRole("group", { name: "Zeitraum wechseln" }).getByRole("button", { name: "Weiter" }).click();
        await ruhe(page);
      }
      if (!(await page.locator("main h1").first().innerText()).includes(ZIEL)) throw new Error(`Monat ${ZIEL} nicht erreicht`);
      await page.getByRole("button", { name: "Planungsassistent" }).click();
      const dlg = page.getByRole("dialog").last();
      await dlg.getByRole("button", { name: "Vorschlag berechnen" }).click();
      await expect(dlg.getByRole("button", { name: /Einteilungen? übernehmen/ })).toBeVisible({ timeout: 20000 });
      ergebnis = text(await dlg.innerText());
      await bild(page, "C3-assistent");
      await dlg.getByRole("button", { name: "Verwerfen" }).click();
      await ruhe(page);
    } catch (e) { s2 = fehlerText(e); }
    const nachAbw = JSON.stringify((await mandant()).abweichungen || {});
    const vorschlaege = (ergebnis.match(/Vorgeschlagen (\d+)/) || [])[1];
    const ausserDienst = m0.personen.filter((p) => p.imSchichtdienst === false).map((p) => p.nachname).filter((n) => ergebnis.includes(n));
    probe({ bereich: "Planung", route: `Planen › Monatsplan ${ZIEL} › Planungsassistent › Vorschlag berechnen → Verwerfen`, rolle: "leitung", viewport: "1440",
      erwartet: "Vorschläge für die Lücken der Prüf-Dienstart, Verwerfen ändert nichts", tatsaechlich: s || s2 || `${vorschlaege || 0} Vorschläge; Server ${abwVor === nachAbw ? "unverändert" : "VERÄNDERT"}`,
      ok: !s && !s2 && Number(vorschlaege) > 0 && abwVor === nachAbw, details: beo.nehmen() });
    probe({ bereich: "Planung", route: "Planungsassistent › vorgeschlagene Personen", rolle: "leitung", viewport: "1440",
      erwartet: "nur Personen im Schichtdienst vorgeschlagen", tatsaechlich: ausserDienst.length ? `auch außerhalb des Schichtdienstes: ${ausserDienst.join(", ")} (Befund)` : "nur Schichtdienst",
      ok: !ausserDienst.length });
    let planer = "", s3 = "";
    try {
      await page.getByRole("button", { name: "Planvorschlag anzeigen" }).click();
      await ruhe(page);
      planer = text(await page.getByRole("region", { name: /Planvorschlag übernehmen/ }).innerText());
      await page.getByRole("button", { name: "Planvorschlag ausblenden" }).click().catch(() => {});
    } catch (e) { s3 = fehlerText(e); }
    const aus = /derzeit aus/.test(planer);
    probe({ bereich: "Planung", route: `Planen › Monatsplan ${ZIEL} › Planvorschlag anzeigen`, rolle: "leitung", viewport: "1440",
      erwartet: "Planer-Fläche mit Vorschlag/Rücknahme; Schalter im Betrieb erkennbar", tatsaechlich: s3 || `${aus ? "Planer im Betrieb aus" : "Planer verfügbar"}; Rücknahmebereich ${/Frühere Übernahmen zurücknehmen/.test(planer) ? "ja" : "nein"}`,
      ok: !s3 && /Frühere Übernahmen zurücknehmen/.test(planer) });
    /* Prüf-Dienstart wieder löschen */
    let s4 = "";
    try {
      await ansicht(page, "Verwaltung", "Dienstarten");
      const zeile = page.locator("main").locator("div").filter({ hasText: NAME }).filter({ has: page.getByRole("button", { name: "Löschen" }) }).last();
      await zeile.getByRole("button", { name: "Löschen" }).click();
      await ruhe(page);
    } catch (e) { s4 = fehlerText(e); }
    const weg = await bisServer((m) => !(m.dienstarten || []).some((x) => x.name === NAME));
    probe({ bereich: "Planung", route: "Verwaltung › Dienstarten › Prüf-Dienstart löschen", rolle: "leitung", viewport: "1440", erwartet: "Dienstart entfernt",
      tatsaechlich: s4 || (weg.ok ? "entfernt" : "noch vorhanden"), ok: !s4 && weg.ok, details: beo.nehmen() });
    await ctx.close();
  });
});
