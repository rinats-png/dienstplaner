/* ==========================================================================
   LIVE-PRÜFUNG EINZELNER FUNKTIONEN — nur in Prüfbetrieb A aus der Zugangsdatei, KEIN Selbststart.
   Rahmen wie produktion.live.mjs (e2e/live/live-umgebung.mjs, live-browser.mjs); Playwright führt diese Datei vor
   produktion.live.mjs aus. Alles, was hier entsteht, trägt die Laufkennung und liegt in der Zukunft (ab heute + 14 Tage).

   F1  Plan bearbeiten: Einteilung setzen, ändern, nach Neuladen lesen; Entwurf für Beschäftigte unsichtbar; Planfreigabe (P1/P3/P18)
   F2  Prüfung: Ruhezeitverstoß → Befund und Sperre des Servers; Neuladen → Befund weg; Einteilung entfernen (R1, P1)
   F3  Stunden und Exporte: Ist/Soll, Abrechnungsdaten, Export-CSV, Datenmitnahme-CSV (S8/S10)
   F4  Krankmeldung → Lücke → Ersatzvorschlag → Zurückziehen durch die meldende Person (P15)
   F5  Antrag „Frei“ → Ablehnung (P14; Rücknahme nach Liveprüfliste)
   F6  Wunschdienste (P13)
   F7  Tauschgesuch → Tauschbörse (P12)
   F8  Notruf → Quittung (P16)
   F9  Schwarzes Brett und Dienstbuch (D2/D1)
   F10 Einwilligungen in der Personalakte (T1)
   F11 Datenmitnahme: Vollausgabe vollständig gegenüber dem Bestand (B3)
   F12 Aufräumen: übrige Einteilungen dieses Laufs über die Oberfläche entfernen (P1/P3)

   Nichts Destruktives: kein Löschlauf, keine Paketbuchung, keine Zugangsschlüssel; die Platzhalterpersonen haben keine
   E-Mail-Adresse, Mitteilungen gehen also nur in die Anwendung.
   ========================================================================== */
import { test, expect } from "@playwright/test";
import { VIEWPORTS, api, token, warte, maskieren, heuteIso, tagPlus, zugaengeLesen, betriebGeprueft, bildPfad } from "./live-umgebung.mjs";
import { probe, probenRahmen, schwer, ruhe, tourZu, text, anmeldenUI, neuGeladen, neuerKontext } from "./live-browser.mjs";
import { readFileSync } from "node:fs";

const Z = zugaengeLesen();
/* Laufkennung aus dem Laufbeginn der Konfiguration: bleibt gleich, wenn Playwright den Arbeiter nach einem Fehlschlag neu startet. */
const LAUF = (Date.parse(process.env.CENTRIC_LIVE_LAUFSTART || "") || Date.now()).toString(36).slice(-5);
const TELEFON = VIEWPORTS[1];
const BREIT = VIEWPORTS[0];
probenRahmen();

/* Tage dieses Laufs (Berliner Kalender), alle im NÄCHSTEN Monat ab dem 10.: Der Personaleinsatz zeigt nur Personen, die am
   Monatsersten schon eingetreten sind (Platzhalter des Selbststarts treten am Starttag ein). T Einteilung (wird zur
   Krankmeldung), T+1 Tausch (höchstens 45 Tage voraus), T+2/T+3 Ruhezeitprobe, T+4 zweite Einteilung, T+6..T+7 Antrag,
   T+8/T+9 Wünsche, T+30 Ende der Einwilligung. */
const T0 = (() => { const [y, m] = heuteIso().split("-").map(Number); return new Date(Date.UTC(y, m, 10)).toISOString().slice(0, 10); })();
const T = (n) => tagPlus(T0, n);
const ym = (iso) => iso.slice(0, 7);
const kurz = (iso) => `${iso.slice(8, 10)}.${iso.slice(5, 7)}.`;
const MONATE = ["Januar", "Februar", "März", "April", "Mai", "Juni", "Juli", "August", "September", "Oktober", "November", "Dezember"];
const WTAG = ["So", "Mo", "Di", "Mi", "Do", "Fr", "Sa"];
/** „Mo, 11. Januar 2027“ wie in den Kalendern der Oberfläche. */
const langDe = (iso) => { const d = new Date(`${iso}T12:00:00Z`); return `${WTAG[d.getUTCDay()]}, ${d.getUTCDate()}. ${MONATE[d.getUTCMonth()]} ${d.getUTCFullYear()}`; };
const fehlerText = (e) => maskieren(String(e && e.message).split("\n")[0]).slice(0, 180);

/* ------------------------------- Hilfen ---------------------------------- */
let tL = null;
async function leitung() { if (!tL) tL = await token(Z.A.codes.leitung); return tL; }
async function mandant(tok) { const g = await api("/api/bestand", { token: tok || await leitung() }); return g.bestand.mandanten[0]; }
async function beschaeftigte() {
  const m = await mandant();
  return m.personen.find((p) => p.rolle === "mitarbeiter" && p.imSchichtdienst !== false && /bitte umbenennen/.test(p.nachname || ""))
    || m.personen.find((p) => p.rolle === "mitarbeiter" && p.imSchichtdienst !== false);
}
/** Ansicht über Bereichspille und Unterreiter öffnen (V4-Rahmen ab 900 px). */
async function ansicht(page, bereich, name) {
  await page.locator(".bereiche .bpille", { hasText: bereich }).first().click();
  await page.waitForTimeout(200);
  await page.locator(".unterleiste .utab").filter({ hasText: new RegExp(`^${name}(\\s*\\d+)?$`) }).first().click();
  await ruhe(page);
  await tourZu(page);
}
/** Den Monat der Ansicht (oder des Dialogs) auf den von iso stellen: liest „<Monat> <Jahr>“ und blättert. Der Monat ist
    zwischen den Ansichten geteilt, deshalb nicht blind blättern. */
async function zuMonat(page, iso, wo = page.locator("main").first()) {
  const [zy, zm] = iso.split("-").map(Number);
  for (let i = 0; i < 24; i++) {
    const g = text(await wo.innerText()).match(new RegExp(`(${MONATE.join("|")}) (\\d{4})`));
    if (!g) throw new Error("Monat der Ansicht nicht lesbar");
    const diff = (zy - Number(g[2])) * 12 + (zm - (MONATE.indexOf(g[1]) + 1));
    if (!diff) return;
    await wo.getByRole("button", { name: diff > 0 ? /^(Weiter|Monat vor)$/ : /^(Zurück|Monat zurück)$/ }).first().click();
    await page.waitForTimeout(300);
  }
  throw new Error("Monat nicht erreicht");
}
/** Zelle im Personaleinsatz: so oft klicken (höchstens drei Mal), bis das gewünschte Ziel steht. ziel: Dienstname oder "frei". */
async function einsatzSetzen(page, person, iso, kuerzel, ziel) {
  await ansicht(page, "Planen", "Personaleinsatz");
  await zuMonat(page, iso);
  if (kuerzel) await page.getByRole("button", { name: kuerzel, exact: true }).click();
  const zelle = page.locator(`[role="button"][aria-label*="${person.nachname}"][aria-label*="am ${kurz(iso)}:"]`).first();
  for (let i = 0; i < 3; i++) {
    const l = await zelle.getAttribute("aria-label");
    if (l.endsWith(`: ${ziel}`)) return l;
    await zelle.click();
    await page.waitForTimeout(400);
  }
  return zelle.getAttribute("aria-label");
}
/** Einteilung zurück auf den Sollplan: Der Zellklick wechselt Abweichung → „frei“ (eigene Abweichung) → Sollplan; geklickt
    wird, bis der Server keine Abweichung mehr hat (höchstens drei Mal). */
async function einsatzEntfernen(page, person, iso) {
  await ansicht(page, "Planen", "Personaleinsatz");
  await zuMonat(page, iso);
  const zelle = page.locator(`[role="button"][aria-label*="${person.nachname}"][aria-label*="am ${kurz(iso)}:"]`).first();
  for (let i = 0; i < 3 && await serverAbw(person.id, iso) !== undefined; i++) {
    const vorher = await serverAbw(person.id, iso);
    await zelle.click();
    await abwarten(() => serverAbw(person.id, iso), (v) => v !== vorher, 10000);
  }
}
async function serverAbw(personId, iso, tok) { const m = await mandant(tok); return (m.abweichungen || {})[`${personId}|${iso}`]; }
async function dienstName(id) { const m = await mandant(); const d = (m.dienstarten || []).find((x) => x.id === id); return d ? d.name : id; }
async function abwarten(fn, ziel, ms = 20000) { const bis = Date.now() + ms; let v; do { v = await fn(); if (ziel(v)) return v; await warte(800); } while (Date.now() < bis); return v; }
async function bild(page, name) { const p = bildPfad(name); await page.screenshot({ path: p, fullPage: false }); return p; }
async function mitarbeiterSeite(browser) {
  const k = await neuerKontext(browser, TELEFON);
  await anmeldenUI(k.page, Z.A.codes.mitarbeiter);
  k.beo.nehmen();
  return k;
}
const reiter = (page, n) => page.locator(".m-tabs button", { hasText: n }).first().click().then(() => ruhe(page));

test.describe("Live-Funktionen im Prüfbetrieb A", () => {
  test.beforeAll(async () => {
    test.skip(!Z.A || !Z.A.codes.leitung || !Z.A.codes.mitarbeiter, "Prüfbetrieb A mit Leitungs- und Beschäftigtencode fehlt");
    const m = await mandant();
    expect(betriebGeprueft({ mandanten: [m] }), "Schreibschutz: nur Prüfbetriebe").toBe(true);
  });

  test("F1 Plan bearbeiten, Entwurf, Freigabe (P1/P3/P18)", async ({ browser }) => {
    const ma = await beschaeftigte();
    const { ctx, page, beo } = await neuerKontext(browser, BREIT);
    await anmeldenUI(page, Z.A.codes.leitung);
    beo.nehmen();
    const nacht = await dienstName("N"), frueh = await dienstName("F");
    const m0 = await mandant();
    const schonFrei = !!(m0.freigaben || {})[ym(T0)];
    /* setzen */
    let s = "";
    try { s = await einsatzSetzen(page, ma, T(0), "N", nacht); } catch (e) { s = fehlerText(e); }
    let srv = await abwarten(() => serverAbw(ma.id, T(0)), (v) => v === "N");
    probe({ bereich: "Plan", route: `Personaleinsatz › ${kurz(T(0))} → N`, rolle: "leitung", viewport: "1440", erwartet: "Zelle zeigt Nachtdienst, Server abweichung = N",
      tatsaechlich: `Zelle „${maskieren(s).slice(-40)}“, Server ${JSON.stringify(srv)}`, ok: srv === "N" && String(s).endsWith(nacht), bild: await bild(page, "F1-einsatz-gesetzt"), details: beo.nehmen() });
    /* Entwurf: Beschäftigte sehen die Einteilung erst nach der Freigabe */
    const tM = await token(Z.A.codes.mitarbeiter);
    const vorFrei = await serverAbw(ma.id, T(0), tM);
    probe({ bereich: "Planfreigabe", route: `GET /api/bestand als Beschäftigte (${ym(T0)})`, rolle: "mitarbeiter", erwartet: schonFrei ? "Monat schon freigegeben: Einteilung sichtbar" : "Entwurf unsichtbar",
      tatsaechlich: `Monat freigegeben: ${schonFrei ? "ja" : "nein"}, sieht Einteilung: ${vorFrei ? "ja" : "nein"}`, ok: schonFrei ? true : !vorFrei });
    /* ändern: N → F */
    try { s = await einsatzSetzen(page, ma, T(0), "F", frueh); } catch (e) { s = fehlerText(e); }
    srv = await abwarten(() => serverAbw(ma.id, T(0)), (v) => v === "F");
    probe({ bereich: "Plan", route: `Personaleinsatz › ${kurz(T(0))} N → F`, rolle: "leitung", viewport: "1440", erwartet: "Server abweichung = F",
      tatsaechlich: `Zelle „${maskieren(s).slice(-40)}“, Server ${JSON.stringify(srv)}`, ok: srv === "F", details: beo.nehmen() });
    for (const d of [T(1), T(4)]) {
      try { s = await einsatzSetzen(page, ma, d, "F", frueh); } catch (e) { s = fehlerText(e); }
      srv = await abwarten(() => serverAbw(ma.id, d), (v) => v === "F");
      probe({ bereich: "Plan", route: `Personaleinsatz › ${kurz(d)} → F`, rolle: "leitung", erwartet: "Server abweichung = F", tatsaechlich: JSON.stringify(srv), ok: srv === "F" });
    }
    /* Neuladen */
    await neuGeladen(page);
    await ansicht(page, "Planen", "Personaleinsatz");
    await zuMonat(page, T(0));
    const nachLaden = await page.locator(`[role="button"][aria-label*="${ma.nachname}"][aria-label*="am ${kurz(T(0))}:"]`).first().getAttribute("aria-label").catch(() => "");
    const istSoll = text(await page.getByRole("row").filter({ hasText: ma.nachname }).first().getByRole("cell").last().innerText().catch(() => ""));
    probe({ bereich: "Plan", route: "Personaleinsatz nach Neuladen", rolle: "leitung", viewport: "1440", erwartet: `Zelle ${kurz(T(0))} zeigt ${frueh}; Ist/Soll gerechnet`,
      tatsaechlich: `Zelle „${maskieren(nachLaden).slice(-30)}“; Ist/Soll „${istSoll}“`, ok: String(nachLaden).endsWith(frueh) && /\d/.test(istSoll), bild: await bild(page, "F1-einsatz-nach-neuladen"), details: beo.nehmen() });
    /* Freigabe */
    let frei = "";
    try {
      await ansicht(page, "Planen", "Monatsplan");
      await zuMonat(page, T(0));
      await page.getByRole("button", { name: /^(Plan freigeben|Erneut freigeben)$/ }).first().click();
      await expect(page.getByText(/Freigegeben · Stand \d+/).first()).toBeVisible({ timeout: 20000 });
    } catch (e) { frei = fehlerText(e); }
    const m1 = await abwarten(() => mandant(), (m) => !!(m.freigaben || {})[ym(T0)]);
    const stand = (m1.freigaben || {})[ym(T0)];
    probe({ bereich: "Planfreigabe", route: `Monatsplan ${ym(T0)} › Plan freigeben`, rolle: "leitung", viewport: "1440", erwartet: "Stand freigegeben (Server freigaben[Monat])",
      tatsaechlich: frei || `Server: ${stand ? "freigegeben" : "fehlt"}`, ok: !frei && !!stand, bild: await bild(page, "F1-freigabe"), details: beo.nehmen() });
    await warte();
    const nachFrei = await abwarten(() => serverAbw(ma.id, T(0), tM), (v) => v === "F", 10000);
    probe({ bereich: "Planfreigabe", route: "GET /api/bestand als Beschäftigte nach Freigabe", rolle: "mitarbeiter", erwartet: "Einteilung F sichtbar",
      tatsaechlich: JSON.stringify(nachFrei), ok: nachFrei === "F" });
    await ctx.close();
    /* Beschäftigte sehen den Dienst in „Mein Plan“ */
    const k = await mitarbeiterSeite(browser);
    let sicht = "";
    try {
      await reiter(k.page, "Plan");
      sicht = text(await k.page.locator("main").innerText());
    } catch (e) { sicht = fehlerText(e); }
    const tagText = `${Number(T(0).slice(8, 10))}`;
    probe({ bereich: "Planfreigabe", route: "Mein Plan (Telefon)", rolle: "mitarbeiter", viewport: "390", erwartet: `nennt ${frueh}`,
      tatsaechlich: sicht.includes(frueh) ? `${frueh} genannt` : `nicht genannt (${sicht.slice(0, 120)})`, ok: sicht.includes(frueh) && sicht.includes(tagText),
      bild: await bild(k.page, "F1-mein-plan-390"), details: k.beo.nehmen() });
    await k.ctx.close();
  });

  test("F2 Prüfung: Ruhezeitverstoß und Entfernen (R1, P1)", async ({ browser }) => {
    const ma = await beschaeftigte();
    const { ctx, page, beo } = await neuerKontext(browser, BREIT);
    await anmeldenUI(page, Z.A.codes.leitung);
    beo.nehmen();
    const nacht = await dienstName("N"), frueh = await dienstName("F");
    /* N am Tag T+2 ist zulässig und wird gespeichert. F am Folgetag unterschreitet die Ruhezeit (11 h): Die Prüfung meldet es
       sofort, der Server weist die Speicherung als sperrende Regel ab (lokal gegen server.mjs beobachtet). Nach dem Neuladen
       gilt der gespeicherte Stand, der Befund ist weg; danach wird N wieder entfernt. */
    let s = "";
    try { await einsatzSetzen(page, ma, T(2), "N", nacht); } catch (e) { s = fehlerText(e); }
    const n = await abwarten(() => serverAbw(ma.id, T(2)), (v) => v === "N");
    probe({ bereich: "Plan", route: `Personaleinsatz › ${kurz(T(2))} → N`, rolle: "leitung", erwartet: "Server abweichung = N", tatsaechlich: s || JSON.stringify(n), ok: !s && n === "N" });
    const ruheBefund = () => page.locator("main").getByText(new RegExp(`Ruhezeit unterschritten — ${ma.nachname.replace(/[()]/g, "\\$&")}`));
    const pruefung = async () => {
      await ansicht(page, "Prüfung", "Prüfung");
      await zuMonat(page, T(3));
      await ruhe(page);
      return ruheBefund().count();
    };
    let e1 = "", sperre = "", vorher = 0;
    try {
      await einsatzSetzen(page, ma, T(3), "F", frueh);
      const hinweis = page.getByText(/Ruhezeit unter 11 Stunden/).first();
      sperre = (await hinweis.waitFor({ timeout: 15000 }).then(() => true).catch(() => false)) ? text(await hinweis.innerText()).slice(0, 160) : "";
      vorher = await pruefung();
    } catch (e) { e1 = fehlerText(e); }
    await warte();
    const f = await serverAbw(ma.id, T(3));
    probe({ bereich: "Prüfung", route: `Personaleinsatz › ${kurz(T(3))} → F nach N (Ruhezeit 0 h)`, rolle: "leitung", viewport: "1440",
      erwartet: "Prüfung meldet „Ruhezeit unterschritten“, der Server speichert nicht und nennt die Ruhezeit",
      tatsaechlich: e1 || `Befund in der Prüfung: ${vorher ? "ja" : "nein"}; Server ${JSON.stringify(f)}; Meldung: ${sperre || "keine"}`,
      ok: !e1 && vorher > 0 && f === undefined && !!sperre, bild: await bild(page, "F2-pruefung-ruhezeit"), details: beo.nehmen() });
    let nachher = -1, e2 = "";
    try { await neuGeladen(page); nachher = await pruefung(); } catch (e) { e2 = fehlerText(e); }
    probe({ bereich: "Prüfung", route: `Prüfung ${ym(T(3))} nach Neuladen`, rolle: "leitung", viewport: "1440", erwartet: "Befund nicht mehr genannt (gespeicherter Stand)",
      tatsaechlich: e2 || (nachher ? "noch genannt" : "nicht mehr genannt"), ok: !e2 && nachher === 0, bild: await bild(page, "F2-pruefung-nach-neuladen"), details: beo.nehmen() });
    let e3 = "";
    try { await einsatzEntfernen(page, ma, T(2)); } catch (e) { e3 = fehlerText(e); }
    const r2 = await abwarten(() => serverAbw(ma.id, T(2)), (v) => v === undefined);
    probe({ bereich: "Plan", route: `Personaleinsatz › ${kurz(T(2))} entfernen`, rolle: "leitung", viewport: "1440", erwartet: "Abweichung entfernt (Server)",
      tatsaechlich: e3 || JSON.stringify(r2), ok: !e3 && r2 === undefined, details: beo.nehmen() });
    await ctx.close();
  });

  test("F3 Stunden und Exporte (S8/S10)", async ({ browser }) => {
    const ma = await beschaeftigte();
    const { ctx, page, beo } = await neuerKontext(browser, BREIT);
    await anmeldenUI(page, Z.A.codes.leitung);
    beo.nehmen();
    /* Abrechnungsdaten: Monat mit den Einteilungen, Zuschläge und Stunden */
    let s = "", inhalt = "";
    try {
      /* Die Abrechnungsdaten folgen dem Monat des Monatsplans. */
      await ansicht(page, "Planen", "Monatsplan");
      await zuMonat(page, T0);
      await ansicht(page, "Prüfung", "Abrechnungsdaten");
      inhalt = text(await page.locator("main").innerText());
    } catch (e) { s = fehlerText(e); }
    probe({ bereich: "Stunden", route: `Abrechnungsdaten ${ym(T0)}`, rolle: "leitung", viewport: "1440", erwartet: "Person mit Stunden genannt",
      tatsaechlich: s || (inhalt.includes(ma.nachname) ? "Person genannt" : `Person fehlt: ${inhalt.slice(0, 160)}`), ok: !s && inhalt.includes(ma.nachname) && /\d+,\d/.test(inhalt),
      bild: await bild(page, "F3-abrechnungsdaten"), details: beo.nehmen() });
    /* Export der Abrechnungsdaten */
    const dl = async (knopf, name) => {
      const warten = page.waitForEvent("download", { timeout: 15000 }).catch(() => null);
      await knopf.click();
      const d = await warten;
      if (!d) { await page.keyboard.press("Escape").catch(() => {}); return { name: null, inhalt: "" }; }
      const p = await d.path();
      return { name: d.suggestedFilename(), inhalt: readFileSync(p, "utf8") };
    };
    let ex = { name: null, inhalt: "" };
    try {
      ex = await dl(page.getByRole("button", { name: "Export", exact: true }));
    } catch (e) { ex = { name: null, inhalt: fehlerText(e) }; }
    probe({ bereich: "Export", route: `Abrechnungsdaten ${ym(T0)} › Export`, rolle: "leitung", viewport: "1440", erwartet: "CSV mit der Person",
      tatsaechlich: ex.name ? `${ex.name}, ${ex.inhalt.length} Zeichen, Person ${ex.inhalt.includes(ma.nachname) ? "enthalten" : "fehlt"}` : `kein Download ${ex.inhalt}`,
      ok: !!ex.name && ex.inhalt.includes(ma.nachname), bild: await bild(page, "F3-abrechnung-export"), details: beo.nehmen() });
    await page.keyboard.press("Escape").catch(() => {});
    /* Datenmitnahme: Einzeltabellen Personalstamm und Dienstplan */
    await ansicht(page, "Verwaltung", "Datenmitnahme");
    for (const [label, muss] of [["Personalstamm einzeln herunterladen", ma.nachname], ["Dienstplan des laufenden Jahres einzeln herunterladen", null]]) {
      const kn = page.getByRole("button", { name: label });
      if (await kn.isDisabled().catch(() => true)) {
        probe({ bereich: "Export", route: `Datenmitnahme › ${label}`, rolle: "leitung", erwartet: "Download", tatsaechlich: "gesperrt (keine Daten im laufenden Jahr)", ok: label.startsWith("Dienstplan") && ym(T0).slice(0, 4) !== heuteIso().slice(0, 4) });
        continue;
      }
      const r = await dl(kn).catch((e) => ({ name: null, inhalt: fehlerText(e) }));
      const zeilen = r.inhalt.split("\n").filter(Boolean).length;
      probe({ bereich: "Export", route: `Datenmitnahme › ${label}`, rolle: "leitung", viewport: "1440", erwartet: `CSV mit Kopf und Zeilen${muss ? ", Person enthalten" : ""}`,
        tatsaechlich: r.name ? `${r.name}, ${zeilen} Zeilen${muss ? `, Person ${r.inhalt.includes(muss) ? "enthalten" : "fehlt"}` : ""}` : "kein Download",
        ok: !!r.name && zeilen >= 2 && (!muss || r.inhalt.includes(muss)), details: beo.nehmen() });
    }
    await ctx.close();
  });

  test("F4 Krankmeldung, Lücke, Ersatzvorschlag (P15)", async ({ browser }) => {
    const ma = await beschaeftigte();
    const k = await mitarbeiterSeite(browser);
    let s = "";
    try {
      await reiter(k.page, "Anliegen");
      await k.page.getByRole("button", { name: "Krank melden" }).click();
      const d = k.page.getByRole("dialog", { name: "Krankmeldung" });
      await d.getByLabel("Von").fill(T(0));
      await d.getByLabel("Voraussichtlich bis").fill(T(0));
      await d.getByLabel("Anmerkung").fill(`LIVEPRUEF-Krankmeldung-${LAUF}`);
      await d.getByRole("button", { name: "Krank melden" }).click();
    } catch (e) { s = fehlerText(e); }
    const fall = await abwarten(async () => ((await mandant()).krankmeldungen || []).find((x) => x.personId === ma.id && x.von === T(0) && x.status === "eingegangen"), Boolean);
    await k.page.keyboard.press("Escape").catch(() => {});
    probe({ bereich: "Krankmeldung", route: `Anliegen › Krank melden ${kurz(T(0))}`, rolle: "mitarbeiter", viewport: "390", erwartet: "Fall „eingegangen“ auf dem Server",
      tatsaechlich: s || (fall ? "eingegangen" : "fehlt"), ok: !s && !!fall, bild: await bild(k.page, "F4-krank-gemeldet-390"), details: k.beo.nehmen() });
    await k.ctx.close();
    const { ctx, page, beo } = await neuerKontext(browser, BREIT);
    await anmeldenUI(page, Z.A.codes.leitung);
    beo.nehmen();
    let luecke = "", ersatz = "", e1 = "";
    try {
      await ansicht(page, "Heute", "Lagebild");
      const eintrag = page.getByRole("listitem").filter({ hasText: ma.nachname }).filter({ hasText: kurz(T(0)) }).first();
      await expect(eintrag).toBeVisible();
      luecke = text(await eintrag.innerText());
      await eintrag.getByRole("button", { name: /^Ersatz für .* vorbereiten$/ }).click();
      ersatz = text(await page.getByRole("region", { name: "Vorbereiteter Ersatz" }).first().innerText());
    } catch (e) { e1 = fehlerText(e); }
    probe({ bereich: "Krankmeldung", route: "Lagebild › Krankmeldungen › Ersatz vorbereiten", rolle: "leitung", viewport: "1440",
      erwartet: "Lücke („Besetzung …“) und Vorschlag mit Kandidaten, ohne Änderung", tatsaechlich: e1 || `Lücke: ${/Besetzung/.test(luecke) ? "ja" : "nein"}; Vorschlag: ${ersatz.slice(0, 120)}`,
      ok: !e1 && /Besetzung/.test(luecke) && /Vorschlag/.test(ersatz) && /Infrage/.test(ersatz), bild: await bild(page, "F4-ersatz-vorbereitet"), details: beo.nehmen() });
    await ctx.close();
    /* Rücknahme (Liveprüfliste): Die meldende Person zieht die Meldung zurück; der Plan bleibt unverändert. Die endgültige
       Bestätigung (trägt „krank“ in den Plan) ist lokal gegen server.mjs belegt, nicht live. */
    const k2 = await mitarbeiterSeite(browser);
    let e2 = "";
    try {
      await reiter(k2.page, "Anliegen");
      await k2.page.getByRole("button", { name: /^Krankmeldung von .* zurückziehen$/ }).first().click();
    } catch (e) { e2 = fehlerText(e); }
    const zurueck = await abwarten(async () => ((await mandant()).krankmeldungen || []).find((x) => fall && x.id === fall.id), (x) => x && x.status !== "eingegangen");
    const abw = ((await mandant()).abwesenheiten || []).some((a) => a.personId === ma.id && a.art === "krank" && a.von === T(0));
    probe({ bereich: "Krankmeldung", route: "Anliegen › Krankmeldung zurückziehen", rolle: "mitarbeiter", viewport: "390", erwartet: "Fall zurückgezogen, keine Abwesenheit im Plan",
      tatsaechlich: e2 || `${zurueck ? zurueck.status : "fehlt"}, Abwesenheit ${abw ? "ja" : "nein"}`, ok: !e2 && !!zurueck && /zurueck/.test(zurueck.status) && !abw,
      bild: await bild(k2.page, "F4-krank-zurueckgezogen-390"), details: k2.beo.nehmen() });
    await k2.ctx.close();
  });

  test("F5 Antrag Frei und Entscheidung (P14)", async ({ browser }) => {
    const ma = await beschaeftigte();
    const notiz = `LIVEPRUEF-Antrag-${LAUF}`;
    const k = await mitarbeiterSeite(browser);
    let s = "";
    try {
      await reiter(k.page, "Anliegen");
      await k.page.getByRole("button", { name: "Frei beantragen" }).click();
      const d = k.page.getByRole("dialog", { name: "Frei beantragen" });
      await d.getByLabel("Von").fill(T(6));
      await d.getByLabel("Bis").fill(T(7));
      await d.getByLabel("Anmerkung").fill(notiz);
      await d.getByRole("button", { name: "Antrag stellen" }).click();
      await expect(d).toBeHidden();
    } catch (e) { s = fehlerText(e); }
    const antrag = await abwarten(async () => ((await mandant()).anfragen || []).find((a) => a.text === notiz), Boolean);
    probe({ bereich: "Anträge", route: `Anliegen › Frei beantragen ${kurz(T(6))}–${kurz(T(7))}`, rolle: "mitarbeiter", viewport: "390", erwartet: "Antrag offen auf dem Server",
      tatsaechlich: s || (antrag ? antrag.status : "fehlt"), ok: !s && !!antrag && antrag.status === "offen", details: k.beo.nehmen() });
    await k.ctx.close();
    const { ctx, page, beo } = await neuerKontext(browser, BREIT);
    await anmeldenUI(page, Z.A.codes.leitung);
    beo.nehmen();
    let e1 = "";
    try {
      await ansicht(page, "Entscheiden", "Anträge");
      const karte = page.getByRole("button", { name: new RegExp(notiz) }).first();
      await karte.click();
      await page.getByRole("button", { name: "Ablehnen", exact: true }).first().click();
    } catch (e) { e1 = fehlerText(e); }
    const nach = await abwarten(async () => ((await mandant()).anfragen || []).find((a) => a.text === notiz), (a) => a && a.status === "abgelehnt");
    const abw = ((await mandant()).abwesenheiten || []).some((a) => a.personId === ma.id && a.von === T(6));
    probe({ bereich: "Anträge", route: "Entscheiden › Anträge › Ablehnen", rolle: "leitung", viewport: "1440", erwartet: "abgelehnt, keine Abwesenheit (Rücknahme nach Liveprüfliste)",
      tatsaechlich: e1 || `${nach ? nach.status : "fehlt"}, Abwesenheit ${abw ? "ja" : "nein"}`, ok: !e1 && nach && nach.status === "abgelehnt" && !abw,
      bild: await bild(page, "F5-antrag-abgelehnt"), details: beo.nehmen() });
    await ctx.close();
  });

  test("F6 Wunschdienste (P13)", async ({ browser }) => {
    const ma = await beschaeftigte();
    const k = await mitarbeiterSeite(browser);
    let s = "";
    try {
      await reiter(k.page, "Mehr");
      await k.page.getByRole("button", { name: /^Wunschdienste/ }).click();
      const d = k.page.getByRole("dialog", { name: "Wunschdienste" });
      await zuMonat(k.page, T(8), d);
      const tag = (iso) => d.getByRole("button", { name: new RegExp(`^${langDe(iso).replace(/\./g, "\\.")}`) }).first();
      const w1 = await d.getByRole("button", { name: new RegExp(langDe(T(8)).replace(/\./g, "\\.")) }).first().getAttribute("aria-label");
      if (!/möchte arbeiten/.test(w1)) await tag(T(8)).click();
      for (let i = 0; i < 3; i++) { if (/lieber nicht/.test(await tag(T(9)).getAttribute("aria-label"))) break; await tag(T(9)).click(); await k.page.waitForTimeout(300); }
    } catch (e) { s = fehlerText(e); }
    const w = await abwarten(async () => ((await mandant()).wuensche || []).filter((x) => x.personId === ma.id && (x.datum === T(8) || x.datum === T(9))),
      (l) => l.some((x) => x.datum === T(8) && x.art === "moechte") && l.some((x) => x.datum === T(9) && x.art === "lieber_nicht"));
    probe({ bereich: "Wunschdienste", route: `Mehr › Wunschdienste ${kurz(T(8))} möchte, ${kurz(T(9))} lieber nicht`, rolle: "mitarbeiter", viewport: "390", erwartet: "beide Wünsche auf dem Server",
      tatsaechlich: s || JSON.stringify(w.map((x) => [x.datum, x.art])), ok: !s && w.length === 2, bild: await bild(k.page, "F6-wunschdienste-390"), details: k.beo.nehmen() });
    /* Rücknahme: weiter tippen, bis der Tag leer ist (möchte → lieber nicht → leer) */
    let r = "";
    try {
      const d = k.page.getByRole("dialog", { name: "Wunschdienste" });
      const tag = (iso) => d.getByRole("button", { name: new RegExp(`^${langDe(iso).replace(/\./g, "\\.")}`) }).first();
      for (const iso of [T(8), T(9)]) for (let i = 0; i < 3 && /möchte arbeiten|lieber nicht/.test(await tag(iso).getAttribute("aria-label")); i++) {
        await tag(iso).click(); await k.page.waitForTimeout(400);
      }
    } catch (e) { r = fehlerText(e); }
    const rest = await abwarten(async () => ((await mandant()).wuensche || []).filter((x) => x.personId === ma.id && (x.datum === T(8) || x.datum === T(9))), (l) => !l.length);
    probe({ bereich: "Wunschdienste", route: "Mehr › Wunschdienste: beide Tage leeren", rolle: "mitarbeiter", viewport: "390", erwartet: "keine Wünsche mehr für die Tage",
      tatsaechlich: r || `${rest.length} übrig`, ok: !r && !rest.length, details: k.beo.nehmen() });
    await k.ctx.close();
  });

  test("F7 Tauschgesuch und Tauschbörse (P12)", async ({ browser }) => {
    const ma = await beschaeftigte();
    const k = await mitarbeiterSeite(browser);
    let s = "";
    try {
      await reiter(k.page, "Plan");
      await k.page.getByRole("tab", { name: "Monat" }).click();
      await zuMonat(k.page, T(1));
      await k.page.getByRole("button", { name: `${kurz(T(1))}: ${await dienstName("F")}` }).first().click();
      await k.page.getByRole("button", { name: "Tausch für diesen Tag suchen" }).click();
      /* stellt das offene Gesuch sofort ein (kein weiterer Dialog) */
      await ruhe(k.page);
    } catch (e) { s = fehlerText(e); }
    const g = await abwarten(async () => ((await mandant()).anfragen || []).find((a) => a.typ === "tausch" && a.personId === ma.id && a.von === T(1)), Boolean);
    probe({ bereich: "Tausch", route: `Mein Plan › Monat › ${kurz(T(1))} › Tausch für diesen Tag suchen`, rolle: "mitarbeiter", viewport: "390", erwartet: "Tauschgesuch offen auf dem Server",
      tatsaechlich: s || (g ? `${g.status}${g.partnerId ? " mit Partner" : ", offenes Gesuch"}` : "fehlt"), ok: !s && !!g, bild: await bild(k.page, "F7-tausch-390"), details: k.beo.nehmen() });
    await k.ctx.close();
    const { ctx, page, beo } = await neuerKontext(browser, BREIT);
    await anmeldenUI(page, Z.A.codes.leitung);
    beo.nehmen();
    await ansicht(page, "Entscheiden", "Tauschbörse");
    const t = text(await page.locator("main").innerText());
    probe({ bereich: "Tausch", route: "Entscheiden › Tauschbörse", rolle: "leitung", viewport: "1440", erwartet: `Gesuch ${kurz(T(1))} sichtbar`,
      tatsaechlich: t.includes(kurz(T(1))) ? "sichtbar" : `nicht sichtbar: ${t.slice(0, 140)}`, ok: t.includes(kurz(T(1))), bild: await bild(page, "F7-tauschboerse"), details: beo.nehmen() });
    await ctx.close();
  });

  test("F8 Notruf und Quittung (P16)", async ({ browser }) => {
    const ma = await beschaeftigte();
    const vorher = new Set(((await mandant()).notrufe || []).map((n) => n.id));
    const k = await mitarbeiterSeite(browser);
    let s = "";
    try {
      await reiter(k.page, "Mehr");
      await k.page.getByRole("button", { name: /^Hilfe anfordern/ }).click();
      await k.page.getByRole("dialog", { name: "Hilfe anfordern" }).getByRole("button", { name: /^Technischer Ausfall/ }).click();
    } catch (e) { s = fehlerText(e); }
    const nr = await abwarten(async () => ((await mandant()).notrufe || []).find((n) => !vorher.has(n.id) && n.personId === ma.id), Boolean);
    probe({ bereich: "Notruf", route: "Mehr › Hilfe anfordern › Technischer Ausfall", rolle: "mitarbeiter", viewport: "390", erwartet: "Notruf auf dem Server, Empfänger gesetzt",
      tatsaechlich: s || (nr ? `erfasst, ${(nr.empfaenger || []).length} Empfänger` : "fehlt"), ok: !s && !!nr && (nr.empfaenger || []).length > 0, bild: await bild(k.page, "F8-notruf-390"), details: k.beo.nehmen() });
    const { ctx, page, beo } = await neuerKontext(browser, BREIT);
    await anmeldenUI(page, Z.A.codes.leitung);
    beo.nehmen();
    let e1 = "";
    try {
      await ansicht(page, "Entscheiden", "Notrufe");
      await page.getByRole("button", { name: "Übernehme ich" }).first().click();
    } catch (e) { e1 = fehlerText(e); }
    const q = nr ? await abwarten(async () => ((await mandant()).notrufe || []).find((n) => n.id === nr.id), (n) => n && n.bestaetigt) : null;
    probe({ bereich: "Notruf", route: "Entscheiden › Notrufe › Übernehme ich", rolle: "leitung", viewport: "1440", erwartet: "Notruf bestätigt (Quittung auf dem Server)",
      tatsaechlich: e1 || (q && q.bestaetigt ? "bestätigt" : "nicht bestätigt"), ok: !e1 && !!(q && q.bestaetigt), bild: await bild(page, "F8-notruf-quittiert"), details: beo.nehmen() });
    await ctx.close();
    /* Die meldende Person sieht die Quittung (eigene Notrufe) */
    const tM = await token(Z.A.codes.mitarbeiter);
    const eigen = nr ? ((await mandant(tM)).notrufe || []).find((n) => n.id === nr.id) : null;
    probe({ bereich: "Notruf", route: "GET /api/bestand als Beschäftigte", rolle: "mitarbeiter", erwartet: "eigener Notruf mit Quittung",
      tatsaechlich: eigen ? (eigen.bestaetigt ? "Quittung sichtbar" : "ohne Quittung") : "fehlt", ok: !!(eigen && eigen.bestaetigt) });
    await k.ctx.close();
  });

  test("F9 Schwarzes Brett und Dienstbuch (D2/D1)", async ({ browser }) => {
    const titel = `LIVEPRUEF-Aushang-${LAUF}`, eintrag = `LIVEPRUEF-Dienstbuch-${LAUF} (Prüfeintrag der Live-Suite)`;
    const { ctx, page, beo } = await neuerKontext(browser, BREIT);
    await anmeldenUI(page, Z.A.codes.leitung);
    beo.nehmen();
    let s = "";
    try {
      await ansicht(page, "Entscheiden", "Schwarzes Brett");
      await page.getByRole("button", { name: "Aushang verfassen" }).click();
      const d = page.getByRole("dialog", { name: "Aushang verfassen" });
      await d.getByLabel("Überschrift").fill(titel);
      await d.getByLabel("Text").fill("Aushang der Live-Prüfung, bitte ignorieren.");
      await d.getByLabel("Aushängen bis").fill(T(1));
      await d.getByRole("button", { name: "Anschlagen" }).click();
      await expect(d).toBeHidden();
    } catch (e) { s = fehlerText(e); }
    const sicht = await page.getByText(titel).count();
    probe({ bereich: "Schwarzes Brett", route: "Entscheiden › Schwarzes Brett › Anschlagen", rolle: "leitung", viewport: "1440", erwartet: "Aushang erscheint",
      tatsaechlich: s || (sicht ? "sichtbar" : "nicht sichtbar"), ok: !s && sicht > 0, bild: await bild(page, "F9-aushang"), details: beo.nehmen() });
    let e2 = "";
    try {
      await ansicht(page, "Entscheiden", "Dienstbuch");
      await page.getByRole("button", { name: "Hinweis", exact: true }).click();
      await page.getByLabel("Eintrag ins Dienstbuch").fill(eintrag);
      await page.getByRole("button", { name: "Eintragen" }).click();
    } catch (e) { e2 = fehlerText(e); }
    const db = await abwarten(async () => ((await mandant()).dienstbuch || []).find((x) => JSON.stringify(x).includes(eintrag)), Boolean);
    await neuGeladen(page);
    await ansicht(page, "Entscheiden", "Dienstbuch");
    const nachLaden = await page.getByText(eintrag).count();
    probe({ bereich: "Dienstbuch", route: "Entscheiden › Dienstbuch › Eintragen → Neuladen", rolle: "leitung", viewport: "1440", erwartet: "Eintrag auf dem Server und nach Neuladen sichtbar",
      tatsaechlich: e2 || `Server ${db ? "ja" : "nein"}, nach Neuladen ${nachLaden ? "sichtbar" : "nicht sichtbar"}`, ok: !e2 && !!db && nachLaden > 0, bild: await bild(page, "F9-dienstbuch"), details: beo.nehmen() });
    await ctx.close();
    const k = await mitarbeiterSeite(browser);
    let t = "";
    try {
      await reiter(k.page, "Mehr");
      await k.page.getByRole("button", { name: /^Schwarzes Brett/ }).click();
      t = text(await k.page.getByRole("dialog", { name: "Schwarzes Brett" }).innerText());
    } catch (e) { t = fehlerText(e); }
    probe({ bereich: "Schwarzes Brett", route: "Mehr › Schwarzes Brett", rolle: "mitarbeiter", viewport: "390", erwartet: "Aushang sichtbar",
      tatsaechlich: t.includes(titel) ? "sichtbar" : `nicht sichtbar: ${t.slice(0, 100)}`, ok: t.includes(titel), bild: await bild(k.page, "F9-aushang-390"), details: k.beo.nehmen() });
    await k.ctx.close();
  });

  test("F10 Einwilligungen in der Personalakte (T1)", async ({ browser }) => {
    const NACH = `LIVEPRUEF-Einwilligung-${LAUF}`;
    const { ctx, page, beo } = await neuerKontext(browser, BREIT);
    await anmeldenUI(page, Z.A.codes.leitung);
    beo.nehmen();
    let s = "";
    try {
      s = "Person anlegen";
      await ansicht(page, "Team", "Personal");
      await page.getByRole("button", { name: "Person hinzufügen" }).first().click();
      const blatt = page.getByRole("dialog", { name: "Person hinzufügen" });
      await blatt.getByLabel("Vorname").fill("Eva");
      await blatt.getByLabel("Nachname").fill(NACH);
      await blatt.getByRole("button", { name: "Hinzufügen" }).click();
      await expect(blatt).toBeHidden();
      s = "Akte";
      await page.getByRole("button", { name: `${NACH}, Eva` }).first().click();
      const akte = page.getByRole("dialog").first();
      await expect(akte).toBeVisible();
      s = "Mutterschutz";
      await akte.locator("label", { hasText: "Mutterschutz" }).first().getByRole("switch").or(akte.locator("label", { hasText: "Mutterschutz" }).first().locator("button")).first().click();
      s = "Einwilligung erfassen";
      await akte.getByRole("button", { name: "Einwilligung erfassen" }).click();
      await akte.getByLabel("gültig bis").last().fill(T(30));
      await akte.getByRole("checkbox", { name: /behördliche Genehmigung/ }).last().check();
      await akte.getByRole("button", { name: "Speichern", exact: true }).click();
      s = "";
    } catch (e) { s = `${s}: ${fehlerText(e)}`; }
    const p = await abwarten(async () => ((await mandant()).personen || []).find((x) => x.nachname === NACH), (x) => x && (x.mutterschutzEinwilligungen || []).length > 0);
    const e = p && (p.mutterschutzEinwilligungen || [])[0];
    probe({ bereich: "Personalakte", route: "Team › Personal › Akte › Einwilligung erfassen", rolle: "leitung", viewport: "1440", erwartet: "Einwilligung (Art, Zeitraum, Genehmigung) auf dem Server",
      tatsaechlich: s || (e ? `${e.art} ${e.ab}…${e.bis}, Genehmigung ${e.genehmigung ? "ja" : "nein"}` : "fehlt"), ok: !s && !!e && e.bis === T(30) && !!e.genehmigung,
      bild: await bild(page, "F10-einwilligung"), details: beo.nehmen() });
    await page.keyboard.press("Escape").catch(() => {});
    let sicht = "";
    try {
      await neuGeladen(page);
      await ansicht(page, "Team", "Personal");
      await page.getByRole("button", { name: `${NACH}, Eva` }).first().click();
      const akte = page.getByRole("dialog").first();
      const bis = await akte.getByLabel("gültig bis").first().inputValue();
      sicht = bis === T(30) ? "ok" : `gültig bis ${bis}`;
    } catch (x) { sicht = fehlerText(x); }
    probe({ bereich: "Personalakte", route: "Akte nach Neuladen", rolle: "leitung", viewport: "1440", erwartet: "Einwilligung mit Zeitraum angezeigt", tatsaechlich: sicht, ok: sicht === "ok",
      bild: await bild(page, "F10-einwilligung-nach-neuladen"), details: beo.nehmen() });
    await ctx.close();
  });

  test("F11 Datenmitnahme: Vollausgabe vollständig (B3)", async ({ browser }) => {
    const { ctx, page, beo } = await neuerKontext(browser, BREIT);
    await anmeldenUI(page, Z.A.codes.leitung);
    beo.nehmen();
    let voll = null, name = "", s = "";
    try {
      await ansicht(page, "Verwaltung", "Datenmitnahme");
      const warten = page.waitForEvent("download", { timeout: 30000 });
      await page.getByRole("button", { name: "Vollausgabe herunterladen" }).click();
      const d = await warten;
      name = d.suggestedFilename();
      voll = JSON.parse(readFileSync(await d.path(), "utf8"));
    } catch (e) { s = fehlerText(e); }
    const m = await mandant();
    const vm = voll && ((voll.bestand && voll.bestand.mandanten) || voll.mandanten || [])[0];
    /* Bewusst nicht in der Vollausgabe: Vertragsfelder des Betreibers (server/lib/sicht.mjs VOLL_BETRIEB_WEG, etwa „tarif“) und
       „klaerung“, eine nur beim Lesen angehängte Markierung offener Krankmeldungen (server/lib/klaerung.mjs). */
    const AUSGENOMMEN = new Set(["tarif", "preisgestaltung", "rabattGrund", "seit", "bis", "testTage", "klaerung"]);
    const fehlend = vm ? Object.keys(m).filter((k) => !(k in vm) && !AUSGENOMMEN.has(k)) : ["(keine Mandantendaten in der Datei)"];
    const vs = JSON.stringify(vm || {});
    const spuren = [`LIVEPRUEF-Aushang-${LAUF}`, `LIVEPRUEF-Dienstbuch-${LAUF} (Prüfeintrag der Live-Suite)`, `LIVEPRUEF-Antrag-${LAUF}`, `LIVEPRUEF-Einwilligung-${LAUF}`, T(0)].filter((x) => !vs.includes(x));
    const zaehl = (k) => `${k} ${((vm || {})[k] || []).length}/${(m[k] || []).length}`;
    probe({ bereich: "Datenmitnahme", route: "Verwaltung › Datenmitnahme › Vollausgabe herunterladen", rolle: "leitung", viewport: "1440",
      erwartet: "JSON mit allen Bereichen des Bestands und den Einträgen dieses Laufs",
      tatsaechlich: s || `${name}; fehlende Bereiche: ${fehlend.join(", ") || "keine"}; fehlende Einträge: ${spuren.join(", ") || "keine"}; ${["personen", "abwesenheiten", "anfragen", "krankmeldungen", "notrufe", "wuensche", "dienstbuch"].map(zaehl).join(", ")}`,
      ok: !s && !fehlend.length && !spuren.length, bild: await bild(page, "F11-datenmitnahme"), details: beo.nehmen() });
    await ctx.close();
  });

  test("F12 Aufräumen: Einteilungen dieses Laufs entfernen (P1/P3)", async ({ browser }) => {
    const ma = await beschaeftigte();
    const { ctx, page, beo } = await neuerKontext(browser, BREIT);
    await anmeldenUI(page, Z.A.codes.leitung);
    beo.nehmen();
    let s = "";
    try { for (const d of [T(0), T(1), T(4)]) await einsatzEntfernen(page, ma, d); } catch (e) { s = fehlerText(e); }
    const r = await abwarten(async () => [await serverAbw(ma.id, T(0)), await serverAbw(ma.id, T(1)), await serverAbw(ma.id, T(4))], (v) => v.every((x) => x === undefined));
    probe({ bereich: "Plan", route: `Personaleinsatz › ${kurz(T(0))}, ${kurz(T(1))}, ${kurz(T(4))} entfernen`, rolle: "leitung", viewport: "1440", erwartet: "Abweichungen entfernt",
      tatsaechlich: s || JSON.stringify(r), ok: !s && r.every((x) => x === undefined), bild: await bild(page, "F12-aufgeraeumt"), details: schwer(beo.nehmen()) });
    /* Aushang dieses Laufs abnehmen (D2: „anlegen, entfernen“) */
    const titel = `LIVEPRUEF-Aushang-${LAUF}`;
    let a = "";
    try {
      await ansicht(page, "Entscheiden", "Schwarzes Brett");
      const kn = page.getByRole("button", { name: `Aushang „${titel}“ abnehmen` });
      if (await kn.count()) await kn.first().click();
      await expect(page.getByText(titel)).toHaveCount(0, { timeout: 15000 });
    } catch (e) { a = fehlerText(e); }
    probe({ bereich: "Schwarzes Brett", route: "Entscheiden › Schwarzes Brett › Abnehmen", rolle: "leitung", viewport: "1440", erwartet: "Aushang dieses Laufs entfernt",
      tatsaechlich: a || "entfernt", ok: !a, details: beo.nehmen() });
    await ctx.close();
  });
});
