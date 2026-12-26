/* ==========================================================================
   LIVE-PRÜFUNG „NUR LESEN“ — Ansichten der Liveprüfliste (docs/acc45/LIVEPRUEFLISTE.md, Spalte „nur lesen“ und lesende
   Teile von „ja“), nur in Prüfbetrieb A aus der Zugangsdatei, KEIN Selbststart, nichts wird geschrieben.

   Je Ansicht: öffnen, Überschrift, erwarteter Inhalt, Ansichtsreiter umschalten (reiner Anzeigezustand), keine Fehlerseite,
   keine Konsolen-/Netzfehler. Bewusst NICHT geklickt: Schichtfolge-Modelle (P4, Vorschau würde übernommen), Geo-Schalter
   (T8), Lohnexport bestätigen (S6), Planer-Übernahme.
   ========================================================================== */
import { test, expect } from "@playwright/test";
import { VIEWPORTS, api, token, maskieren, zugaengeLesen, betriebGeprueft, bildPfad } from "./live-umgebung.mjs";
import { probe, probenRahmen, schwer, ruhe, tourZu, text, anmeldenUI, neuerKontext, fehlerseite, navZiele, oeffne } from "./live-browser.mjs";

const Z = zugaengeLesen();
const BREIT = VIEWPORTS[0];
probenRahmen();
const fehlerText = (e) => maskieren(String(e && e.message).split("\n")[0]).slice(0, 180);

/** nr, Bereich, Ansicht, Überschrift, Reiter zum Umschalten, erwarteter Text (RegExp; "MA" = Nachname der Beschäftigten-Platzhalterperson) */
const ZIELE = [
  ["P2", "Planen", "Jahresansicht", /Jahresansicht/, ["Abweichung", "Säulen"], "MA"],
  ["P8", "Planen", "Bereitschaft", /Bereitschaft/, [], null],
  ["P4", "Planen", "Schichtfolge", /Schichtfolge/, [], /Zyklus|Woche|Gruppe/],
  ["P5", "Planen", "Schichtfolge", /Schichtfolge/, [], /Schichtmodelle je Person/],
  ["T4", "Team", "Kompetenzen", /Kompetenzen/, [], /Gerät|Anlage/],
  ["T7", "Team", "Verteilung", /Verteilung/, ["Diagramm", "Tabelle", "6 Monate", "90 Tage"], "MA"],
  ["T8", "Verwaltung", "Betrieb", /Betrieb/, [], /Einheit|Standort/],
  ["R2", "Prüfung", "Untergrenzen", /Untergrenzen/, [/^PPP-RL/, /^(PpUGV|Pflegepersonaluntergrenzen)$/], null],
  ["R3", "Prüfung", "Lenkzeiten", /Lenkzeiten/, [], null],
  ["R4", "Prüfung", "Belastung", /Belastung/, ["14 Tage", "8 Wochen", "28 Tage"], /Verteilung im Betrieb/],
  ["R4", "Prüfung", "Belastbarkeit", /Belastbarkeit/, ["Quartal", "8 Wochen"], /Krankheitswelle/],
  ["R5", "Heute", "Lagebild", /Lagebild/, [], /Besetzung heute/],
  ["R5", "Heute", "Zeitachse", /Woche ab|Tag|Personen/, ["Tag", "Personen", "Woche"], null],
  ["R5", "Prüfung", "Planstand", /Planstand/, [], null],
  ["S6", "Prüfung", "Abrechnungsdaten", /Abrechnungsdaten/, ["Lohnausgabe", "Freizeitausgleich", "Stempelbefunde", "Zuschläge"], null],
  ["S11", "Prüfung", "Leistungsnachweis", /Leistungsnachweis/, [], null],
  ["R10", "Verwaltung", "Einstellungen", /Einstellungen/, [], /Vorgaben|Regelwerk|Tarif/],
  ["R15", "Verwaltung", "Einstellungen", /Einstellungen/, [], /Intelligence/],
];

async function ansicht(page, bereich, name) {
  await page.locator(".bereiche .bpille", { hasText: bereich }).first().click();
  await page.waitForTimeout(200);
  await page.locator(".unterleiste .utab").filter({ hasText: new RegExp(`^${name}(\\s*\\d+)?$`) }).first().click();
  await ruhe(page);
  await tourZu(page);
}

test.describe("Live-Ansichten (nur lesen) im Prüfbetrieb A", () => {
  test("A1 Ansichten der Leitung lesen", async ({ browser }) => {
    test.skip(!Z.A || !Z.A.codes.leitung, "Prüfbetrieb A fehlt");
    const g = await api("/api/bestand", { token: await token(Z.A.codes.leitung) });
    expect(betriebGeprueft(g.bestand), "nur Prüfbetriebe").toBe(true);
    const ma = g.bestand.mandanten[0].personen.find((p) => p.rolle === "mitarbeiter");
    const { ctx, page, beo } = await neuerKontext(browser, BREIT);
    await anmeldenUI(page, Z.A.codes.leitung);
    beo.nehmen();
    for (const [nr, bereich, name, h1, reiter, erwartet] of ZIELE) {
      let s = "", h = "", inhalt = "";
      const geklickt = [];
      try {
        await ansicht(page, bereich, name);
        h = text(await page.locator("main h1").first().innerText());
        for (const r of reiter) {
          await page.locator("main").getByRole("tab", { name: r, exact: typeof r === "string" }).first().click();
          await ruhe(page);
          geklickt.push(r);
        }
        inhalt = text(await page.locator("main").innerText());
      } catch (e) { s = fehlerText(e); }
      const muster = erwartet === "MA" ? new RegExp(ma.nachname.replace(/[()]/g, "\\$&")) : erwartet;
      if (nr === "P2" && !s) {
        /* Die Jahresansicht nennt nur Personen, die am 15.06. des Jahres aktiv sind: Platzhalter, die im Dezember eintreten,
           erscheinen erst im Folgejahr. Das laufende Jahr wird als Befund festgehalten, das Folgejahr belegt die Funktion. */
        const imJahr = muster.test(inhalt);
        await page.locator("main").getByRole("group", { name: "Zeitraum wechseln" }).getByRole("button").last().click();
        await ruhe(page);
        const folge = text(await page.locator("main").innerText());
        probe({ bereich: `Lesen ${nr}`, route: `${bereich} › ${name} › laufendes Jahr`, rolle: "leitung", viewport: "1440",
          erwartet: "Person, die im laufenden Jahr eingetreten ist, steht in der Jahresansicht", tatsaechlich: imJahr ? "ja" : "fehlt (Stichtag 15.06., Eintritt danach)", ok: imJahr });
        inhalt = folge;
      }
      const kaputt = await fehlerseite(page);
      const f = beo.nehmen();
      const bild = bildPfad(`A1-${nr}-${name}`);
      await page.screenshot({ path: bild });
      probe({ bereich: `Lesen ${nr}`, route: `${bereich} › ${name}${reiter.length ? ` (Reiter ${reiter.join(", ")})` : ""}`, rolle: "leitung", viewport: "1440",
        erwartet: `Überschrift ${h1}${muster ? `, Inhalt ${muster}` : ""}, Reiter schaltbar, keine Fehler`,
        tatsaechlich: s || `„${h.slice(0, 60)}“; Inhalt ${muster ? (muster.test(inhalt) ? "ja" : "fehlt") : "—"}; Reiter ${geklickt.length}/${reiter.length}; Fehler ${schwer(f).length}${kaputt ? "; FEHLERSEITE" : ""}`,
        ok: !s && h1.test(h) && (!muster || muster.test(inhalt)) && geklickt.length === reiter.length && !schwer(f).length && !kaputt, bild, details: f });
    }
    await ctx.close();
  });

  test("A2 Auswertung für den Betriebsrat lesen (R6)", async ({ browser }) => {
    test.skip(!Z.A || !Z.A.codes.betriebsrat, "Betriebsratscode fehlt");
    const { ctx, page, beo } = await neuerKontext(browser, BREIT);
    await anmeldenUI(page, Z.A.codes.betriebsrat);
    beo.nehmen();
    let s = "", name = "", inhalt = "";
    try {
      const z = (await navZiele(page)).find((x) => /Auswertung|Betriebsrat/.test(x.name));
      if (!z) throw new Error("keine Ansicht „Auswertung“ in der Navigation des Betriebsrats");
      name = z.name;
      await oeffne(page, z);
      /* Der Server rechnet im Hintergrund; die Seite aktualisiert sich selbst */
      await expect(page.locator("main")).not.toContainText("wird berechnet", { timeout: 60_000 });
      await ruhe(page);
      inhalt = text(await page.locator("main").innerText());
    } catch (e) { s = fehlerText(e); }
    const kaputt = await fehlerseite(page);
    const f = beo.nehmen();
    const bild = bildPfad("A2-R6-betriebsrat-auswertung");
    await page.screenshot({ path: bild });
    probe({ bereich: "Lesen R6", route: name || "(Auswertung)", rolle: "betriebsrat", viewport: "1440", erwartet: "Auswertung lädt mit Inhalt, keine Fehler",
      tatsaechlich: s || `${inhalt.length} Zeichen; Fehler ${schwer(f).length}${kaputt ? "; FEHLERSEITE" : ""}`, ok: !s && inhalt.length > 200 && !schwer(f).length && !kaputt, bild, details: f });
    await ctx.close();
  });
});
