/* Nutzerabläufe 2 am Telefon (360 px und 390 px): die Funktionen aus e2e/nutzerablaeufe-2.spec.mjs, die dort nur im Tischformat laufen,
   werden mit Telefonbreite geöffnet und gemessen: kein waagrechtes Scrollen, nichts über dem Rand, Tippziele mindestens 44 px (außer Links
   im Fließtext), kein abgeschnittener Text. Gemessen wird mit telefonMessen (e2e/telefon-messung.mjs); der Grenzwert 44 px ist hier strenger
   als der Pin der Suite (WCAG 2.5.8: 24 px). Eigener Betrieb je Projekt über die API (Testladen Eck, nur erfundene Namen); der Demo-Betrieb
   bleibt unberührt. Nur gegen den Wegwerfserver aus e2e/global-setup.mjs (Loopback, nur über werkzeug/isoliert.sh) mit den Schaltern aus
   e2e/produktiv-schalter.mjs:

     werkzeug/isoliert.sh --env E2E_PORT --env E2E_DIST -- node e2e/produktiv-lauf.mjs e2e/nutzerablaeufe-2-telefon.spec.mjs --project=390x844 --project=360x740 --workers=1 --trace off

     T0  Einrichtung: Testladen Eck mit Zugängen je Person
     T1  Monatsklärung (Leitung): Eröffnen mit Abbrechen, Verlauf
     T5  Planmuster-Import (Planung): „Alte Dienstpläne auswerten“, „Andere Datei wählen“
     T6  Altplan-Vorschau (Leitung)
     T7  Lohnarten-Editor (Leitung)
     T8  Art der Vertretung (Leitung)
   Nicht am Telefon gefahren: B2 (Korrektur nach Lohnexport: Lohnausgabe herunterladen), B3 (Fragen an die Daten: Einrichtung der Intelligence
   durch die Leitung) und B9 (Tarifwechsel: Betreiber mit zweitem Faktor); sie laufen in e2e/nutzerablaeufe-2.spec.mjs im Tischformat.
   Specs unter e2e/ laufen nur von Hand und isoliert (docs/acc45/CI-ABDECKUNG.md). Ohne die Schalter der Produktivfunktionen übersprungen. */
import { test, expect, geheZu } from "./hilfen.mjs";
import { produktivAn } from "./produktiv-schalter.mjs";
import { abnahmeHeute, versatzMs } from "./zeitbasis.mjs";
import { api, anmeldenApi, mandant, schreiben, testbetriebAnlegen, fehlerSammler, sitzungOeffnen } from "./nutzerablauf-hilfen.mjs";
import { telefonMessen } from "./telefon-messung.mjs";

/** Kleinste Seite eines Tippziels in CSS-px (Telefon). */
const ZIEL_44 = 44;
const PROJEKTE = ["390x844", "360x740"];
const heute = abnahmeHeute();
const LEITUNG = "le-p01", PLANUNG = "le-p02", A = "le-p05";
const OKT = "2026-10";
const C = { funde: [] };
let folge = 0;
const ERLAUBT = [{ pfad: "GET /api/klaerungsbericht", status: 404 }];
const reiter = (page, name) => page.getByRole("radio", { name }).or(page.getByRole("tab", { name })).or(page.getByRole("button", { name, exact: true })).first();
const sitzung = (browser, projekt, code) => sitzungOeffnen(browser, projekt, code, ++folge, "10.79");

/** Läuft IN der Seite: Tippziele im Bereich um `start` (der kleinste Vorfahr mit mindestens `mindestens` Bedienelementen), kleiner als `min` px. */
function zieleImBereich(start, { min, mindestens }) {
  const IA = "button, a[href], input:not([type=hidden]), select, textarea, [role=button], [role=tab], [role=switch], [role=checkbox], [role=radio]";
  let wurzel = start;
  while (wurzel.parentElement && wurzel.querySelectorAll(IA).length < mindestens && wurzel.tagName !== "MAIN") wurzel = wurzel.parentElement;
  const aus = [];
  for (const e of wurzel.querySelectorAll(IA)) {
    const cs = getComputedStyle(e), r = e.getBoundingClientRect();
    if (cs.display === "none" || cs.visibility === "hidden" || Number(cs.opacity) === 0 || r.width <= 1 || r.height <= 1) continue;
    if (e.disabled || e.getAttribute("aria-disabled") === "true" || e.matches(".sprung")) continue;
    let b = r.width, h = r.height;
    if (e.matches("input[type=checkbox], input[type=radio], input[type=file]") && e.labels && e.labels.length) {
      const l = e.labels[0].getBoundingClientRect();
      b = Math.max(r.right, l.right) - Math.min(r.left, l.left); h = Math.max(r.bottom, l.bottom) - Math.min(r.top, l.top);
    }
    if (e.tagName === "A" && cs.display === "inline") continue;                    // Link im Fließtext
    if (Math.min(b, h) >= min - 0.5) continue;
    const t = (e.getAttribute("aria-label") || e.textContent || e.getAttribute("placeholder") || "").replace(/\s+/g, " ").trim().slice(0, 30);
    aus.push(`${e.tagName.toLowerCase()}${typeof e.className === "string" && e.className.trim() ? "." + e.className.trim().split(/\s+/).slice(0, 2).join(".") : ""}${t ? ` „${t}“` : ""} (${Math.round(b)}×${Math.round(h)} px)`);
  }
  return [...new Set(aus)];
}

/** Misst die geöffnete Ansicht und hängt die Funde als „[Ort @ Breite] Klasse: Text“ an `funde`. Seite, Rand und Text: ganze Seite; Tippziele: der Bereich um `wurzel`. */
async function messen(page, projekt, ort, funde, wurzel, mindestens = 2) {
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
  await page.waitForTimeout(250);
  const m = await page.evaluate(telefonMessen);
  const f = (klasse, liste) => liste.forEach((x) => funde.push(`[${ort} @ ${projekt}] ${klasse}: ${x}`));
  if (m.seite.scrollWidth > m.seite.clientWidth + 1) f("seite", [`${m.seite.scrollWidth} px breit bei ${m.seite.clientWidth} px Fenster`]);
  f("ausserhalb", m.ausserhalb);
  f("ziel", await wurzel.first().evaluate(zieleImBereich, { min: ZIEL_44, mindestens }));
  f("abgeschnitten", m.abgeschnitten);
}

test.describe.serial("Nutzerabläufe 2 am Telefon", () => {
  test.beforeEach(async ({}, testInfo) => {
    test.skip(!produktivAn(), "Schalter der produktiven Funktionen nicht gesetzt (nur über e2e/produktiv-lauf.mjs)");
    test.skip(!PROJEKTE.includes(testInfo.project.name), "nur Telefonbreiten 390 und 360 px");
    test.skip(!versatzMs(), "braucht die feste Abnahmeuhr des eigenen Testservers");
  });

  test("T0 Einrichtung: Testladen Eck mit Zugängen je Person", async ({}, testInfo) => {
    expect(heute, "fester Abnahmetag").toBe("2026-11-14");
    const e = await testbetriebAnlegen("laden", `nutzer2-tel-${testInfo.project.name.split("x")[0]}`);
    C.codes = e.codes;
    C.leitungT = await anmeldenApi(C.codes[LEITUNG]);
    expect((await mandant(C.leitungT)).name).toBe("Testladen Eck");
    /* Oktober abschließen, danach eine Person mit früherem Eintritt anlegen: im abgeschlossenen Monat fehlt ihr das eingefrorene Ist (Anlass ZEILEN_FEHLEN). */
    await schreiben(C.leitungT, (m) => {
      m.personen = m.personen.map((p) => (p.id === A ? { ...p, personalnummer: "P-0005" } : p));
      m.abweichungen = { ...(m.abweichungen || {}), [`${A}|2026-10-25`]: "F" };
      m.erfassung = { ...(m.erfassung || {}), [`${A}|2026-10-25`]: { start: null, ende: null, bestaetigt: true, grund: "" } };
    }, { [`${A}|2026-10-25`]: "Einrichtung des Prüfbetriebs" });
    const r = await api("/api/monatsabschluss", { methode: "POST", token: C.leitungT, rumpf: { monat: OKT, aktion: "abschliessen", trotzPrueffaellen: true,
      trotzVormonat: true, vormonatKategorie: "vor_inbetriebnahme", vormonatGrund: "Vormonate ohne Zeitdaten vor dem Start" } });
    expect(r.status, JSON.stringify(r).slice(0, 300)).toBe(200);
    await schreiben(C.leitungT, (m) => {
      m.personen = [...m.personen, { ...JSON.parse(JSON.stringify(m.personen.find((p) => p.id === A))), id: "le-p91", vorname: "Sina", nachname: "Spaeteinstieg",
        personalnummer: "S-91", rolle: "mitarbeiter", eintritt: "2020-01-01" }];
    });
  });

  test("T1 Monatsklärung am Telefon: Karte, Eröffnen mit Abbrechen, Verlauf", async ({ browser }, testInfo) => {
    const projekt = testInfo.project.name;
    const funde = [];
    const l = await sitzung(browser, projekt, C.codes[LEITUNG]);
    try {
      const fehler = fehlerSammler(l.s, ERLAUBT);
      await geheZu(l.s, "Abrechnungsdaten");
      await l.s.getByRole("button", { name: "Monat zurück" }).click();
      await reiter(l.s, "Stempelbefunde").click();
      const karte = l.s.locator('[data-vermerk="klaerung"]');
      await karte.scrollIntoViewIfNeeded();
      await expect(karte).toBeVisible();
      await messen(l.s, projekt, "Monatsklärung", funde, karte);
      await karte.getByRole("button", { name: "Klärungsvorgang eröffnen" }).click();
      await karte.getByLabel("Beschreibung des Klärungsvorgangs").fill("Eine Person fehlt im eingefrorenen Ist des Oktobers, Rückfrage läuft.");
      await messen(l.s, projekt, "Monatsklärung, Eingabe", funde, karte);
      await karte.getByRole("button", { name: "Abbrechen" }).click();
      await expect(karte.getByLabel("Beschreibung des Klärungsvorgangs")).toHaveCount(0);
      await karte.getByRole("button", { name: "Klärungsvorgang eröffnen" }).click();
      await karte.getByLabel("Beschreibung des Klärungsvorgangs").fill("Eine Person fehlt im eingefrorenen Ist des Oktobers, Rückfrage beim Lohnbüro läuft.");
      await karte.getByRole("button", { name: "Eröffnen", exact: true }).click();
      await expect(karte).toContainText("offen (Zeilen fehlen)");
      await karte.getByRole("button", { name: "Vermerk oder Abschluss" }).click();
      await karte.getByLabel("Beschreibung des Klärungsvorgangs").fill("Lohnbüro bestätigt: die Person ist nachträglich angelegt worden.");
      await karte.getByRole("button", { name: "Vermerk speichern" }).click();
      await expect(karte.getByRole("list", { name: "Verlauf des Klärungsvorgangs" })).toContainText("Lohnbüro bestätigt");
      await messen(l.s, projekt, "Monatsklärung, Verlauf", funde, karte);
      expect(fehler.filter((f) => !/^antwort 403: POST \/api\/monatsabschluss$/.test(f)), "Konsole und Netz").toEqual([]);
    } finally { await l.cx.close(); }
    C.funde.push(...funde);   // bewertet erst T9, damit ein Fund die übrigen Abläufe nicht überspringt
  });

  test("T5 Planmuster-Import am Telefon: Alte Dienstpläne auswerten, „Andere Datei wählen“", async ({ browser }, testInfo) => {
    const projekt = testInfo.project.name;
    const funde = [];
    const p = await sitzung(browser, projekt, C.codes[PLANUNG]);
    try {
      await geheZu(p.s, "Personal");
      await p.s.getByRole("button", { name: "Importieren" }).first().click();
      await p.s.getByRole("button", { name: "Schichtmodelle aus Datei" }).click();
      await p.s.getByRole("button", { name: "Alte Dienstpläne auf Muster auswerten" }).click();
      const alt = p.s.getByRole("dialog", { name: "Alte Dienstpläne auswerten" });
      await expect(alt).toBeVisible();
      await messen(p.s, projekt, "Alte Dienstpläne auswerten", funde, alt);
      await alt.getByLabel("Datei mit alten Dienstplänen").setInputFiles({ name: "kaputt.xlsx", mimeType: "application/octet-stream", buffer: Buffer.from("das ist keine Tabelle") });
      await expect(alt.getByRole("alert")).toBeVisible({ timeout: 20000 });
      await alt.getByRole("button", { name: "Andere Datei wählen" }).scrollIntoViewIfNeeded();
      await messen(p.s, projekt, "Alte Dienstpläne, Fehler mit „Andere Datei wählen“", funde, alt);
      await alt.getByRole("button", { name: "Andere Datei wählen" }).click();
      await expect(alt.getByLabel("Datei mit alten Dienstplänen")).toBeEnabled();
      const beginn = "2026-09-07";
      const tage = [...Array(28)].map((_, i) => { const d = new Date(Date.parse(`${beginn}T12:00:00Z`) + i * 86400000).toISOString().slice(0, 10); return [d, i % 7 < 5 ? "F" : "-"]; });
      await alt.getByLabel("Datei mit alten Dienstplänen").setInputFiles({ name: "alt.csv", mimeType: "text/csv",
        buffer: Buffer.from(`Personalnummer;Datum;Schicht\n${tage.map(([d, k]) => `P-0005;${d};${k}`).join("\n")}\n`) });
      await expect(alt.getByRole("region", { name: "Erkannte Muster" })).toContainText("Muster 1", { timeout: 20000 });
      await messen(p.s, projekt, "Alte Dienstpläne, Erkannte Muster", funde, alt);
    } finally { await p.cx.close(); }
    C.funde.push(...funde);   // bewertet erst T9, damit ein Fund die übrigen Abläufe nicht überspringt
  });

  test("T6 Altplan-Vorschau am Telefon (Leitung)", async ({ browser }, testInfo) => {
    const projekt = testInfo.project.name;
    const funde = [];
    const l = await sitzung(browser, projekt, C.codes[LEITUNG]);
    try {
      await geheZu(l.s, "Lagebild");
      const karte = l.s.locator("[data-altplan-vorschau]");
      await karte.scrollIntoViewIfNeeded();
      await expect(karte).toContainText("Altplan prüfen");
      await messen(l.s, projekt, "Altplan prüfen", funde, karte);
      await karte.getByText("Altplan einlesen").click();
      await karte.getByLabel("Oder Tabelle hier einfügen").fill("Personalnummer;12.12.;14.12.\nP-0005;S;F\n");
      await karte.getByRole("button", { name: "Vorschau anzeigen" }).click();
      await expect(karte.getByRole("alert")).toContainText("keine Jahreszahl", { timeout: 20000 });
      await messen(l.s, projekt, "Altplan-Vorschau, Hinweis", funde, karte);
      await karte.getByLabel("Jahr").fill("2026");
      await karte.getByRole("button", { name: "Vorschau anzeigen" }).click();
      await expect(karte.getByRole("status").filter({ hasText: /^Vorschau, nichts übernommen\./ })).toBeVisible({ timeout: 20000 });
      await messen(l.s, projekt, "Altplan-Vorschau, Ergebnis", funde, karte);
    } finally { await l.cx.close(); }
    C.funde.push(...funde);   // bewertet erst T9, damit ein Fund die übrigen Abläufe nicht überspringt
  });

  test("T7 Lohnarten-Editor am Telefon (Leitung)", async ({ browser }, testInfo) => {
    const projekt = testInfo.project.name;
    const funde = [];
    const l = await sitzung(browser, projekt, C.codes[LEITUNG]);
    try {
      await geheZu(l.s, "Abrechnungsdaten");
      await reiter(l.s, "Lohnausgabe").click();
      await l.s.getByText("Lohnarten des Betriebs", { exact: true }).scrollIntoViewIfNeeded();
      await expect(l.s.getByText("Lohnarten des Betriebs", { exact: true })).toBeVisible();
      await messen(l.s, projekt, "Lohnarten-Editor", funde, l.s.getByText("Lohnarten des Betriebs", { exact: true }), 8);
    } finally { await l.cx.close(); }
    C.funde.push(...funde);   // bewertet erst T9, damit ein Fund die übrigen Abläufe nicht überspringt
  });

  test("T8 Art der Vertretung am Telefon (Leitung)", async ({ browser }, testInfo) => {
    const projekt = testInfo.project.name;
    const funde = [];
    const l = await sitzung(browser, projekt, C.codes[LEITUNG]);
    try {
      await geheZu(l.s, "Betrieb");
      const titel = l.s.getByText("Art der Vertretung", { exact: true });
      await titel.scrollIntoViewIfNeeded();
      await expect(titel).toBeVisible();
      await messen(l.s, projekt, "Art der Vertretung", funde, l.s.getByText("Art der Vertretung", { exact: true }), 3);
    } finally { await l.cx.close(); }
    C.funde.push(...funde);   // bewertet erst T9, damit ein Fund die übrigen Abläufe nicht überspringt
  });

  test("T9 Telefonmessung: keine Funde in den Abläufen T1 bis T8", async () => {
    expect(C.funde, "Telefonmessung (Querscrollen, Rand, Tippziele ab 44 px, abgeschnittener Text)").toEqual([]);
  });
});
