/* W56-C15-GESAMT-SPEC (Crystal 1.5 Phase 3, Track 3C):
   Vollständiger E2E-Nachweis der neuen Crystal-1.5-Funktionen (Phase 1+2) in echtem Chromium:

   1. Glasintensität (dezent / standard / intensiv) auf Desktop (1440×900) und Mobil
      (390×844 hoch, 844×390 quer, 320×568 schmal) in beiden Themen (hell = Crystal Light,
      dunkel = Midnight Amber):
      - Umschalten in Einstellungen → Darstellung (bzw. Mehr auf Telefon).
      - Prüfen: data-c15-glas an <html>, localStorage["centric.glas"], reale berechnete
        backdrop-filter-Werte, Persistenz über page.reload() UND frischen Login hinweg,
        kein FOUC, 0 px horizontaler Überlauf, 0 Konsolen-/Seitenfehler, axe 0 Verstöße.
      - Barrierefreiheits-Vorrang: Erhöhter Kontrast (.feldmodus) bzw.
        prefers-reduced-transparency: reduce erzwingt opake Flächen (backdrop-filter: none)
        trotz data-c15-glas="intensiv".
   2. Alle neuen/erweiterten Crystal-1.5-Glasansichten in beiden Themen (hell & dunkel):
      - Einstiegs-/Loginseite (html[data-v4-aktiv], .v4-karte, .c15-hintergrund/body Verlauf,
        opake .v4-feld-eingabe/.inp, Crystal-Primärknopf).
      - Kernansichten als Leitung (Start, Monatsplan, Anträge, Personal, Einstellungen,
        Betrieb mit Branchenmodule-Region) + Modal/Blatt (.blatt mit Glas).
      - Branchenmodule (Betriebsrat brmodule lesend über moduleUmgebung(), sofern gestartet;
        module/modulplan dynamisch geprüft sofern per Rolle erreichbar).
      - Betreiberkonsole (Mandanten, Mandantendetail, Meldungen, Rückmeldungen).

   Läuft einmal je Suite im Projekt 1024x768 und stellt die Breiten selbst ein.
   Keine Bildschirmfotos, keine Spuren, keine Änderungen an src/server/website. */
import { test, expect, anmelden, anmeldenMitCode, geheZu, axePruefen, zugangscode } from "./hilfen.mjs";
import { BETREIBER_VAR } from "./umgebung.mjs";
import { moduleUmgebung } from "./module-testumgebung.mjs";
import { V4_FARBEN } from "../src/v4/tokens.js";

const PROJEKT = "1024x768";
const THEMEN = [["hell", "light"], ["dunkel", "dark"]];
const DESKTOP = { width: 1440, height: 900 };
const MOBIL_ANSICHTEN = [
  ["mobil-hoch-390x844", { width: 390, height: 844 }],
  ["mobil-quer-844x390", { width: 844, height: 390 }],
  ["mobil-schmal-320x568", { width: 320, height: 568 }],
];
const GLAS_STUFEN_JE_THEMA = {
  hell: [
    ["dezent", "Dezent", "dezent", "blur(8px)", 8, 1.08],
    ["standard", "Standard", null, "blur(16px) saturate(112%)", 16, 1.12],
    ["intensiv", "Intensiv", "intensiv", "blur(32px)", 32, 2.15],
  ],
  dunkel: [
    ["dezent", "Dezent", "dezent", "blur(8px)", 8, 1.08],
    ["standard", "Standard", null, "blur(19px) saturate(150%)", 19, 1.5],
    ["intensiv", "Intensiv", "intensiv", "blur(32px)", 32, 2.15],
  ],
};

const rgb = (hex) => `rgb(${[1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)).join(", ")})`;
const alphaListe = (css) => {
  const out = [];
  for (const m of String(css || "").matchAll(/rgba?\(\s*[\d.]+\s*,\s*[\d.]+\s*,\s*[\d.]+(?:\s*,\s*([\d.]+))?\s*\)/g)) {
    out.push(m[1] === undefined ? 1 : parseFloat(m[1]));
  }
  for (const m of String(css || "").matchAll(/#[0-9a-f]{6}([0-9a-f]{2})?\b/gi)) {
    out.push(m[1] ? parseInt(m[1], 16) / 255 : 1);
  }
  return out;
};
const mittleresAlpha = (css) => {
  const werte = alphaListe(css);
  return werte.length ? werte.reduce((a, b) => a + b, 0) / werte.length : null;
};
const hatDurchscheinendenVerlauf = (css) => /gradient\(/.test(String(css || ""))
  && alphaListe(css).some((a) => a > 0 && a < 0.99);
const istAuroraVerlauf = (css) => {
  const s = String(css || "");
  return (s.match(/radial-gradient\(/g) || []).length >= 3 && s.includes("linear-gradient(");
};
const blurWertPx = (s) => {
  const m = String(s || "").match(/blur\(\s*([\d.]+)px\s*\)/);
  return m ? parseFloat(m[1]) : null;
};
const saettigungFaktor = (s) => {
  const m = String(s || "").match(/saturate\(\s*([\d.]+)(%?)\s*\)/);
  if (!m) return null;
  const v = parseFloat(m[1]);
  return m[2] === "%" ? v / 100 : v;
};
function pruefeAktivesGlas(m, gl, filter, ort) {
  if (m.renderer === "webgl" && gl === "1") {
    expect(m.canvasAktiv, `${ort}: WebGL-Canvas aktiv`).toBe("true");
    expect(m.canvasFrameOk, `${ort}: WebGL-Frame gültig`).toBe("true");
    expect(m.canvasOpacity, `${ort}: WebGL-Canvas sichtbar`).toBe("1");
    expect(m.canvasBreite, `${ort}: WebGL-Canvas Breite > 0`).toBeGreaterThan(0);
    expect(m.canvasHoehe, `${ort}: WebGL-Canvas Höhe > 0`).toBeGreaterThan(0);
    expect(filter, `${ort}: WebGL-Hybrid ohne doppeltes backdrop-filter`).toBe("none");
  } else {
    expect(filter, `${ort}: CSS-Glas backdrop-filter`).toMatch(/blur\(\s*[1-9]\d*(?:\.\d+)?px\s*\)/);
  }
}

const BEKANNTE_404_PFADE = new Set([
  "/api/registrierung/angebot",
  "/api/einladung/stapel",
  "/api/vertragsunterlagen",
  "/api/selbstbuchung",
]);

/** Hängt Fehlerbeobachter an die Seite und liefert eine Auswertungsfunktion. */
function fehlerBeobachten(page, testInfo) {
  const konsolenFehler = [];
  const seitenFehler = [];
  const httpFehler = [];
  const bekannte404 = [];
  const aufKonsole = (msg) => {
    if (msg.type() !== "error") return;
    const text = msg.text();
    let urlPfad = "";
    try { urlPfad = new URL(msg.location().url || "").pathname; } catch { /* ohne URL */ }
    if (text.includes("status of 404") && BEKANNTE_404_PFADE.has(urlPfad)) {
      bekannte404.push(urlPfad);
      return;
    }
    konsolenFehler.push(urlPfad ? `${text} (${urlPfad})` : text);
  };
  const aufFehler = (err) => seitenFehler.push(String((err && err.message) || err));
  const aufAntwort = (res) => {
    if (res.status() < 400) return;
    const pfad = new URL(res.url()).pathname;
    if (res.status() === 404 && BEKANNTE_404_PFADE.has(pfad)) return;
    httpFehler.push(`${res.status()} ${pfad}`);
  };
  page.on("console", aufKonsole);
  page.on("pageerror", aufFehler);
  page.on("response", aufAntwort);
  return {
    pruefe(ort) {
      if (bekannte404.length && testInfo) {
        testInfo.annotations.push({
          type: "bekannte-schalter-404",
          description: `${ort}: ${[...new Set(bekannte404)].join(", ")} (${bekannte404.length}x, deaktivierte Feature-Flags im E2E-Server)`,
        });
      }
      expect(seitenFehler, `${ort}: Seitenfehler (pageerror)`).toEqual([]);
      expect(konsolenFehler, `${ort}: Konsolenfehler (console.error); HTTP>=400: ${JSON.stringify(httpFehler)}`).toEqual([]);
    },
    loesen() {
      page.off("console", aufKonsole);
      page.off("pageerror", aufFehler);
      page.off("response", aufAntwort);
    },
  };
}

/** Prüft 0 px horizontalen Überlauf (mit 0 px Toleranz laut Vorgabe). */
async function pruefeKeinUeberlauf(page, ort) {
  const werte = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth,
  }));
  expect(werte.scrollWidth, `${ort}: horizontaler Überlauf (${werte.scrollWidth} > ${werte.innerWidth})`)
    .toBeLessThanOrEqual(werte.innerWidth);
}

/** Liest Glas-Metriken für Wurzel, Hintergrund, Karte und opake Felder/Tabellen. */
async function leseGlasMetriken(page) {
  return page.evaluate(() => {
    const html = document.documentElement;
    const body = document.body;
    const root = document.querySelector(".sw-root");
    const kopf = document.querySelector(".kopfblock");
    const glasKarte = document.querySelector(".v4-karte, .karte, .kachel-karte, .planer-panel, .c15-glas");
    const blatt = document.querySelector(".blatt");
    const blattStil = blatt ? getComputedStyle(blatt) : null;
    const karteStil = glasKarte ? getComputedStyle(glasKarte) : null;
    const hintergrundEl = root || body;
    const hgStil = getComputedStyle(hintergrundEl);
    const kopfStil = kopf ? getComputedStyle(kopf) : null;

    const istOpak = (farbe) => {
      if (!farbe || farbe === "transparent") return false;
      const m = farbe.match(/rgba?\(([^)]+)\)/);
      if (!m) return false;
      const teile = m[1].split(",").map((x) => parseFloat(x.trim()));
      const a = teile.length > 3 ? teile[3] : 1;
      return a >= 0.99;
    };

    const felder = [...document.querySelectorAll(".v4-feld-eingabe, .inp, .sel, textarea.inp")]
      .filter((el) => {
        if (el.disabled) return false;
        const r = el.getBoundingClientRect();
        return r.width > 0 && r.height > 0;
      })
      .slice(0, 6)
      .map((el) => {
        const s = getComputedStyle(el);
        return {
          tag: el.tagName.toLowerCase(),
          cls: el.className,
          bg: s.backgroundColor,
          opak: istOpak(s.backgroundColor),
          filter: s.backdropFilter || s.webkitBackdropFilter || "none",
        };
      });

    const tabellen = [...document.querySelectorAll("table, .plan-tabelle")]
      .filter((el) => {
        const r = el.getBoundingClientRect();
        return r.width > 0 && r.height > 0;
      })
      .slice(0, 4)
      .map((el) => {
        const s = getComputedStyle(el);
        return {
          cls: el.className,
          bg: s.backgroundColor,
          opak: istOpak(s.backgroundColor),
          filter: s.backdropFilter || s.webkitBackdropFilter || "none",
        };
      });

    const primaerKnoepfe = [...document.querySelectorAll(".v4-knopf-primaer, .btn-primary, .btn-ok, .c15-knopf")]
      .filter((el) => {
        if (el.disabled) return false;
        const r = el.getBoundingClientRect();
        return r.width > 0 && r.height > 0;
      })
      .slice(0, 4)
      .map((el) => {
        const s = getComputedStyle(el);
        return {
          text: (el.textContent || "").trim().slice(0, 40),
          bgImage: s.backgroundImage,
          bgColor: s.backgroundColor,
          borderColor: s.borderTopColor,
          boxShadow: s.boxShadow,
        };
      });

    const canvas = document.querySelector(".c15-webgl-ebene");
    const cr = canvas ? canvas.getBoundingClientRect() : null;
    return {
      v4Aktiv: html.hasAttribute("data-v4-aktiv"),
      v4App: html.hasAttribute("data-v4-app"),
      thema: html.getAttribute("data-thema") || html.getAttribute("data-v4-thema"),
      glasAttr: html.getAttribute("data-c15-glas"),
      glasSpeicher: (() => { try { return localStorage.getItem("centric.glas"); } catch { return null; } })(),
      renderer: root ? root.getAttribute("data-c15-renderer") : null,
      canvasAktiv: canvas ? canvas.getAttribute("data-aktiv") : null,
      canvasFrameOk: canvas ? canvas.getAttribute("data-frame-ok") : null,
      canvasOpacity: canvas ? getComputedStyle(canvas).opacity : null,
      canvasBreite: cr ? Math.round(cr.width) : 0,
      canvasHoehe: cr ? Math.round(cr.height) : 0,
      c15FilterToken: getComputedStyle(html).getPropertyValue("--c15-filter").trim(),
      c15GrundToken: getComputedStyle(html).getPropertyValue("--c15-grund").trim(),
      c15KopfToken: getComputedStyle(html).getPropertyValue("--c15-kopf").trim(),
      c15GlasStarkToken: getComputedStyle(html).getPropertyValue("--c15-glas-stark").trim(),
      hintergrundHatKlasse: !!(root && root.classList.contains("c15-hintergrund")),
      hintergrundBild: hgStil.backgroundImage,
      hintergrundFarbe: hgStil.backgroundColor,
      bodyBild: getComputedStyle(body).backgroundImage,
      kopfFilter: kopfStil ? (kopfStil.backdropFilter || kopfStil.webkitBackdropFilter || "none") : null,
      kopfGl: kopf ? kopf.getAttribute("data-c15-gl") : null,
      kopfBg: kopfStil ? kopfStil.backgroundColor : null,
      kopfBild: kopfStil ? kopfStil.backgroundImage : null,
      karteGefunden: !!glasKarte,
      karteKlasse: glasKarte ? String(glasKarte.className) : "",
      karteGl: glasKarte ? glasKarte.getAttribute("data-c15-gl") : null,
      karteFilter: karteStil ? (karteStil.backdropFilter || karteStil.webkitBackdropFilter || "none") : null,
      karteBild: karteStil ? karteStil.backgroundImage : null,
      karteBg: karteStil ? karteStil.backgroundColor : null,
      karteInlineBg: glasKarte ? glasKarte.style.backgroundColor || "" : "",
      karteOpak: karteStil ? istOpak(karteStil.backgroundColor) : null,
      blattGefunden: !!blatt,
      blattFilter: blattStil ? (blattStil.backdropFilter || blattStil.webkitBackdropFilter || "none") : null,
      blattBild: blattStil ? blattStil.backgroundImage : null,
      blattBg: blattStil ? blattStil.backgroundColor : null,
      feldmodus: !!(root && root.classList.contains("feldmodus")),
      felder,
      tabellen,
      primaerKnoepfe,
    };
  });
}

/** Prüft, dass sichtbare Eingabefelder und Tabellen opak bleiben (kein Glas). */
function pruefeOpakeFelderUndTabellen(metriken, ort) {
  for (const f of metriken.felder) {
    expect(f.filter, `${ort}: Feld ${f.tag}.${f.cls} ohne backdrop-filter`).toBe("none");
    expect(f.opak, `${ort}: Feld ${f.tag}.${f.cls} opak (bg=${f.bg})`).toBe(true);
  }
  for (const t of metriken.tabellen) {
    expect(t.filter, `${ort}: Tabelle ${t.cls} ohne backdrop-filter`).toBe("none");
    expect(t.opak, `${ort}: Tabelle ${t.cls} opak (bg=${t.bg})`).toBe(true);
  }
}

/** Öffnet das Konto-Menü (oben rechts) und meldet ab. */
async function abmelden(page) {
  const avatar = page.locator("button.avatarknopf:visible").first();
  await expect(avatar, "Konto-Knopf zum Abmelden").toBeVisible({ timeout: 15000 });
  await avatar.click();
  const punkt = page.getByRole("menuitem", { name: "Abmelden" });
  await expect(punkt, "Menüpunkt Abmelden").toBeVisible({ timeout: 10000 });
  await punkt.click();
  await page.waitForSelector("#code, .v4-karte", { timeout: 30000 });
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
}

/** Wählt die Glasintensität in Einstellungen → Darstellung und wartet auf PUT /api/bestand (wenn nicht Betreiber). */
async function glasIntensitaetSetzen(page, label, erwarteSpeichern = true) {
  const gruppe = page.getByRole("group", { name: "Glasintensität" });
  const knopf = gruppe.getByRole("tab", { name: label, exact: true }).first();
  await expect(knopf, `Glasintensität-Tab ${label}`).toBeVisible({ timeout: 15000 });
  if (erwarteSpeichern) {
    const warten = page.waitForResponse(
      (r) => r.request().method() === "PUT" && new URL(r.url()).pathname === "/api/bestand",
      { timeout: 15000 },
    ).catch(() => null);
    await knopf.click();
    await warten;
  } else {
    await knopf.click();
  }
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
}

/** Setzt Erhöhten Kontrast (Schalter in Einstellungen → Darstellung) und wartet auf Speichern. */
async function erhoehterKontrastSetzen(page, an) {
  const schalter = page.getByRole("switch", { name: "Erhöhter Kontrast" });
  await expect(schalter, "Schalter Erhöhter Kontrast").toBeVisible({ timeout: 15000 });
  const aktuell = (await schalter.getAttribute("aria-checked")) === "true";
  if (aktuell === an) return;
  const warten = page.waitForResponse(
    (r) => r.request().method() === "PUT" && new URL(r.url()).pathname === "/api/bestand",
    { timeout: 15000 },
  ).catch(() => null);
  await schalter.click();
  await warten;
  await expect(schalter).toHaveAttribute("aria-checked", an ? "true" : "false");
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
}

/** Öffnet eine Ansicht in der Betreiberkonsole (Desktop-Bereiche oder Schublade). */
async function betreiberOeffne(page, name) {
  await page.waitForSelector(".kopfleiste, header, .tc-kopf", { timeout: 30000 });
  const schublade = page.locator(".seitenleiste .slink", { hasText: name }).first();
  if (await schublade.isVisible().catch(() => false)) {
    await schublade.click();
  } else {
    const menue = page.locator("header button.kopf-menue:visible, header button.leiste-knopf:visible").first();
    if (await menue.count()) {
      const istSchublade = await menue.evaluate((el) => el.classList.contains("kopf-menue"));
      await menue.click();
      if (istSchublade) {
        await expect(page.locator(".seitenleiste.offen")).toBeVisible({ timeout: 5000 });
      } else {
        await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
      }
    }
    const eintrag = page.locator(".seitenleiste .slink", { hasText: name }).first();
    if (await eintrag.isVisible().catch(() => false)) {
      await eintrag.click();
    } else {
      await geheZu(page, name);
      return;
    }
  }
  await expect(page.locator("main h1", { hasText: name }).first()).toBeVisible({ timeout: 15000 });
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
}

test.describe("W56 Crystal 1.5 Gesamt-Spec (Phase 1+2)", () => {
  test.setTimeout(300_000);

  for (const [thema, system] of THEMEN) {
    test(`${thema}: Einstiegs-/Loginseite mit Crystal-1.5-Glas, opaken Feldern und Primärknopf`, async ({ page }, testInfo) => {
      test.skip(testInfo.project.name !== PROJEKT, "einmal je Lauf; die Breiten stellt die Spec selbst ein");
      const fehler = fehlerBeobachten(page, testInfo);
      try {
        await page.emulateMedia({ colorScheme: system });
        await page.addInitScript((t) => {
          try { localStorage.setItem("centric.thema", t); localStorage.removeItem("centric.glas"); } catch { /* ohne Speicher */ }
        }, thema);
        await page.setViewportSize(DESKTOP);
        await page.goto("/", { waitUntil: "load" });
        await page.waitForSelector("#code, .v4-karte", { timeout: 30000 });
        await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));

        const m = await leseGlasMetriken(page);
        const loginDiag = await page.evaluate(() => {
          const inp = document.querySelector("#code");
          const btn = document.querySelector("main button");
          const wrap = document.querySelector("#root > div > div");
          const karte = inp ? inp.parentElement : null;
          return {
            hasV4Karte: !!document.querySelector(".v4-karte"),
            hasV4Feld: !!document.querySelector(".v4-feld-eingabe"),
            hasV4Knopf: !!document.querySelector(".v4-knopf-primaer"),
            hasC15Hintergrund: !!document.querySelector(".c15-hintergrund"),
            wrapBg: wrap ? getComputedStyle(wrap).backgroundColor : null,
            wrapBgImage: wrap ? getComputedStyle(wrap).backgroundImage : null,
            karteFilter: karte ? getComputedStyle(karte).backdropFilter : null,
            karteBgImage: karte ? getComputedStyle(karte).backgroundImage : null,
            inpClass: inp ? inp.className : null,
            inpBg: inp ? getComputedStyle(inp).backgroundColor : null,
            btnClass: btn ? btn.className : null,
            btnBgImage: btn ? getComputedStyle(btn).backgroundImage : null,
          };
        });
        testInfo.annotations.push({ type: "login-diag", description: JSON.stringify(loginDiag) });
        await pruefeKeinUeberlauf(page, `${thema} Einstieg Desktop`);
        await axePruefen(page, testInfo, `w56-einstieg-${thema}-desktop`);
        for (const [mName, vp] of MOBIL_ANSICHTEN) {
          await page.setViewportSize(vp);
          await page.evaluate(() => new Promise((r) => { window.scrollTo(0, 0); requestAnimationFrame(() => requestAnimationFrame(r)); }));
          await pruefeKeinUeberlauf(page, `${thema} Einstieg ${mName}`);
        }
        await axePruefen(page, testInfo, `w56-einstieg-${thema}-mobil`);

        expect(m.v4Aktiv, `${thema} Einstieg: html[data-v4-aktiv]`).toBe(true);
        expect(m.thema, `${thema} Einstieg: Thema`).toBe(thema);
        expect(istAuroraVerlauf(m.bodyBild), `${thema} Einstieg: body Aurora-Hintergrundverlauf`).toBe(true);
        expect(m.karteGefunden, `${thema} Einstieg: .v4-karte vorhanden (gefunden: ${JSON.stringify(loginDiag)})`).toBe(true);
        expect(m.karteBg, `${thema} Einstieg: .v4-karte transparent für Glas`).toBe("rgba(0, 0, 0, 0)");
        expect(m.karteFilter, `${thema} Einstieg: .v4-karte backdrop-filter`).toMatch(/blur\(\s*[1-9]\d*(?:\.\d+)?px\s*\)/);
        expect(hatDurchscheinendenVerlauf(m.karteBild), `${thema} Einstieg: .v4-karte durchscheinender Verlauf (${m.karteBild})`).toBe(true);
        pruefeOpakeFelderUndTabellen(m, `${thema} Einstieg Desktop`);

        const knopf = page.locator(".v4-knopf-primaer").first();
        if (await knopf.isVisible().catch(() => false)) {
          const istDeaktiviert = await knopf.isDisabled();
          if (istDeaktiviert) {
            const ds = await knopf.evaluate((el) => {
              const s = getComputedStyle(el);
              return { bild: s.backgroundImage, opacity: s.opacity, color: s.color, bg: s.backgroundColor };
            });
            expect(ds.opacity, `${thema} Einstieg: deaktivierter Primärknopf voll opak`).toBe("1");
            expect(ds.bild, `${thema} Einstieg: deaktivierter Primärknopf ohne Verlauf`).toBe("none");
            const codeFeld = page.locator("#code");
            if (await codeFeld.isVisible().catch(() => false)) {
              await codeFeld.fill("TEST-1234-ABCD");
              const aktivKnopf = page.locator(".v4-knopf-primaer:not(:disabled)").first();
              await expect(aktivKnopf, `${thema} Einstieg: Primärknopf aktiv nach Code-Eingabe`).toBeVisible();
              const ks = await aktivKnopf.evaluate((el) => {
                const s = getComputedStyle(el);
                return { bild: s.backgroundImage, schatten: s.boxShadow };
              });
              expect(ks.bild, `${thema} Einstieg: Crystal-Primärknopf Verlauf`).toMatch(/gradient/);
              await codeFeld.fill("");
              await expect(knopf).toBeDisabled();
            }
          } else {
            const ks = await knopf.evaluate((el) => {
              const s = getComputedStyle(el);
              return { bild: s.backgroundImage, schatten: s.boxShadow };
            });
            expect(ks.bild, `${thema} Einstieg: Crystal-Primärknopf Verlauf`).toMatch(/gradient/);
          }
        }
        fehler.pruefe(`${thema} Einstieg`);
      } finally {
        fehler.loesen();
      }
    });

    test(`${thema}: Glasintensität (dezent/standard/intensiv), Persistenz, kein FOUC, A11y-Vorrang (Desktop & Mobil)`, async ({ page, browser }, testInfo) => {
      test.skip(testInfo.project.name !== PROJEKT, "einmal je Lauf; die Breiten stellt die Spec selbst ein");
      const fehler = fehlerBeobachten(page, testInfo);
      let zweiterKontext = null;
      try {
        await page.setViewportSize(DESKTOP);
        await page.emulateMedia({ colorScheme: system, reducedTransparency: "no-preference" });
        await page.addInitScript((t) => {
          try {
            localStorage.setItem("centric.thema", t);
            if (!sessionStorage.getItem("__w56_glas_reset")) {
              sessionStorage.setItem("__w56_glas_reset", "1");
              localStorage.removeItem("centric.glas");
            }
          } catch { /* ohne Speicher */ }
          window.__foucPruefung = [];
          const festhalten = (phase) => {
            window.__foucPruefung.push({
              phase,
              glas: document.documentElement.getAttribute("data-c15-glas"),
              stil: !!document.getElementById("v4-stil"),
              v4Aktiv: document.documentElement.hasAttribute("data-v4-aktiv"),
              v4App: document.documentElement.hasAttribute("data-v4-app"),
            });
          };
          document.addEventListener("DOMContentLoaded", () => festhalten("DOMContentLoaded"));
          window.addEventListener("load", () => festhalten("load"));
        }, thema);

        await anmelden(page, "leitung");
        await expect.poll(() => page.evaluate(() => document.documentElement.getAttribute("data-thema"))).toBe(thema);
        await geheZu(page, "Einstellungen");
        await expect(page.getByText("Glasintensität", { exact: true }).first()).toBeVisible({ timeout: 15000 });

        // Sicherstellen, dass Kontrastmodus zu Beginn aus ist.
        await erhoehterKontrastSetzen(page, false);

        // 1. Alle drei Stufen auf Desktop durchschalten und messen.
        const gemesseneStufen = {};
        for (const [id, label, erwartetesAttr, erwarteterFilter, erwartetesBlurPx, erwarteteSaettigung] of GLAS_STUFEN_JE_THEMA[thema]) {
          await glasIntensitaetSetzen(page, label, true);
          await expect.poll(() => page.evaluate(() => document.documentElement.getAttribute("data-c15-glas")),
            { message: `${thema}: data-c15-glas nach Wahl ${id}` }).toBe(erwartetesAttr);
          await expect.poll(() => page.evaluate(() => localStorage.getItem("centric.glas")),
            { message: `${thema}: localStorage centric.glas nach Wahl ${id}` }).toBe(id);

          const m = await leseGlasMetriken(page);
          expect(m.karteGefunden, `${thema}/${id}: Glaskarte sichtbar`).toBe(true);
          expect(m.karteBg, `${thema}/${id}: Karte transparent für Glas`).toBe("rgba(0, 0, 0, 0)");
          expect(hatDurchscheinendenVerlauf(m.karteBild), `${thema}/${id}: Karte durchscheinender Verlauf`).toBe(true);
          expect(m.c15FilterToken, `${thema}/${id}: --c15-filter`).toContain(erwarteterFilter);
          expect(blurWertPx(m.karteFilter), `${thema}/${id}: Karte blur px`).toBe(erwartetesBlurPx);
          expect(saettigungFaktor(m.karteFilter), `${thema}/${id}: Karte Sättigung`).toBeCloseTo(erwarteteSaettigung, 2);
          if (m.kopfFilter !== null) pruefeAktivesGlas(m, m.kopfGl, m.kopfFilter, `${thema}/${id} Kopf`);
          expect(m.hintergrundHatKlasse, `${thema}/${id}: .c15-hintergrund`).toBe(true);
          expect(istAuroraVerlauf(m.hintergrundBild), `${thema}/${id}: Aurora-Hintergrundverlauf`).toBe(true);
          pruefeOpakeFelderUndTabellen(m, `${thema}/${id} Einstellungen Desktop`);
          await pruefeKeinUeberlauf(page, `${thema}/${id} Einstellungen Desktop`);
          gemesseneStufen[id] = {
            blur: blurWertPx(m.karteFilter),
            saturate: saettigungFaktor(m.karteFilter),
            alpha: mittleresAlpha(m.c15GlasStarkToken),
          };

          await axePruefen(page, testInfo, `w56-glas-${id}-${thema}-desktop`);
        }
        // Echte Unterscheidbarkeit und Monotonie aller 3 Glasintensitäten (Weichzeichner, Sättigung, Transparenz).
        expect(gemesseneStufen.dezent.blur, `${thema}: Blur dezent < standard`).toBeLessThan(gemesseneStufen.standard.blur);
        expect(gemesseneStufen.standard.blur, `${thema}: Blur standard < intensiv`).toBeLessThan(gemesseneStufen.intensiv.blur);
        expect(gemesseneStufen.dezent.saturate, `${thema}: Sättigung dezent < standard`).toBeLessThan(gemesseneStufen.standard.saturate);
        expect(gemesseneStufen.standard.saturate, `${thema}: Sättigung standard < intensiv`).toBeLessThan(gemesseneStufen.intensiv.saturate);
        expect(gemesseneStufen.dezent.alpha, `${thema}: Deckkraft dezent > standard`).toBeGreaterThan(gemesseneStufen.standard.alpha);
        expect(gemesseneStufen.standard.alpha, `${thema}: Deckkraft standard > intensiv`).toBeGreaterThan(gemesseneStufen.intensiv.alpha);

        // 2. Mobil-Prüfung auf „intensiv“ (hoch, quer, schmal): 0 px Überlauf + axe.
        for (const [mName, vp] of MOBIL_ANSICHTEN) {
          await page.setViewportSize(vp);
          await page.evaluate(() => new Promise((r) => { window.scrollTo(0, 0); requestAnimationFrame(() => requestAnimationFrame(r)); }));
          const mMobil = await leseGlasMetriken(page);
          expect(mMobil.glasAttr, `${thema}/${mName}: data-c15-glas bleibt intensiv`).toBe("intensiv");
          await pruefeKeinUeberlauf(page, `${thema}/intensiv Einstellungen ${mName}`);
          await axePruefen(page, testInfo, `w56-glas-intensiv-${thema}-${mName}`);
        }
        await page.setViewportSize(DESKTOP);

        // 3. Persistenz über page.reload() + kein FOUC.
        await page.reload({ waitUntil: "load" });
        await page.waitForSelector(".kopfleiste, .tc-kopf", { timeout: 30000 });
        await expect.poll(() => page.evaluate(() => document.documentElement.getAttribute("data-c15-glas"))).toBe("intensiv");
        const nachReload = await page.evaluate(() => ({
          glasAttr: document.documentElement.getAttribute("data-c15-glas"),
          glasSpeicher: localStorage.getItem("centric.glas"),
          fouc: window.__foucPruefung || [],
        }));
        const nachReloadMetriken = await leseGlasMetriken(page);
        expect(nachReload.glasAttr, `${thema}: Persistenz data-c15-glas nach Reload`).toBe("intensiv");
        expect(nachReload.glasSpeicher, `${thema}: Persistenz localStorage nach Reload`).toBe("intensiv");
        expect(nachReloadMetriken.c15FilterToken, `${thema}: Reload --c15-filter intensiv`).toContain("blur(32px)");
        if (nachReloadMetriken.karteGefunden) {
          expect(nachReloadMetriken.karteFilter, `${thema}: Reload Karte backdrop-filter intensiv`).toContain("blur(32px)");
        }
        const loadEintrag = nachReload.fouc.find((e) => e.phase === "load");
        const dclEintrag = nachReload.fouc.find((e) => e.phase === "DOMContentLoaded");
        testInfo.annotations.push({
          type: "fouc-messung",
          description: `${thema}: DOMContentLoaded=${JSON.stringify(dclEintrag)} load=${JSON.stringify(loadEintrag)}`,
        });

        // 4. Persistenz über Abmelden + frischen Login (Loginseite zeigt bereits intensiv ohne FOUC).
        await abmelden(page);
        await expect.poll(() => page.evaluate(() => document.documentElement.getAttribute("data-c15-glas"))).toBe("intensiv");
        const loginIntensiv = await leseGlasMetriken(page);
        expect(loginIntensiv.v4Aktiv, `${thema}: Loginseite v4-aktiv`).toBe(true);
        expect(loginIntensiv.c15FilterToken, `${thema}: Loginseite --c15-filter intensiv blur(32px)`).toContain("blur(32px)");
        await page.locator("input").first().fill(zugangscode("leitung"), { timeout: 30000 });
        await page.getByRole("button", { name: /anmelden/i }).first().click();
        await page.waitForSelector(".kopfleiste, .tc-kopf", { timeout: 30000 });
        await expect.poll(() => page.evaluate(() => document.documentElement.getAttribute("data-c15-glas"))).toBe("intensiv");

        // 5. Persistenz über völlig frischen Browserkontext (Server-Einstellung glasIntensitaet).
        zweiterKontext = await browser.newContext({ viewport: DESKTOP, reducedMotion: "reduce", locale: "de-DE" });
        const seite2 = await zweiterKontext.newPage();
        await seite2.emulateMedia({ colorScheme: system });
        await seite2.addInitScript((t) => { try { localStorage.setItem("centric.thema", t); } catch { /* ohne Speicher */ } }, thema);
        await anmeldenMitCode(seite2, zugangscode("leitung"));
        await expect.poll(() => seite2.evaluate(() => document.documentElement.getAttribute("data-c15-glas")),
          { message: `${thema}: frischer Kontext erbt Server-glasIntensitaet="intensiv"` }).toBe("intensiv");
        expect(await seite2.evaluate(() => localStorage.getItem("centric.glas"))).toBe("intensiv");
        await zweiterKontext.close();
        zweiterKontext = null;

        // 6. Barrierefreiheits-Vorrang: Erhöhter Kontrast (.feldmodus) erzwingt opake Flächen trotz „intensiv“.
        await geheZu(page, "Einstellungen");
        await erhoehterKontrastSetzen(page, true);
        try {
          await expect.poll(() => page.evaluate(() => {
            const root = document.querySelector(".sw-root");
            return !!(root && root.classList.contains("feldmodus"));
          }), { message: `${thema}: .feldmodus aktiv` }).toBe(true);
          const mKontrast = await leseGlasMetriken(page);
          expect(mKontrast.glasAttr, `${thema}: data-c15-glas weiterhin intensiv`).toBe("intensiv");
          expect(mKontrast.renderer, `${thema}: .feldmodus schaltet WebGL ab`).not.toBe("webgl");
          expect(mKontrast.canvasAktiv, `${thema}: .feldmodus WebGL-Canvas inaktiv`).not.toBe("true");
          expect(mKontrast.karteFilter, `${thema}: .feldmodus erzwingt backdrop-filter: none`).toBe("none");
          expect(mKontrast.kopfFilter, `${thema}: .feldmodus Kopf ohne Blur`).toBe("none");
          expect(mKontrast.karteBild, `${thema}: .feldmodus ohne Glasverlauf`).toBe("none");
          expect(mKontrast.karteOpak, `${thema}: .feldmodus Karte opak`).toBe(true);
          const erwartetOpak = mKontrast.karteInlineBg || rgb(V4_FARBEN[thema].flaeche);
          expect(mKontrast.karteBg, `${thema}: .feldmodus Karte opake Tokenfarbe`).toBe(erwartetOpak);
          expect(mKontrast.hintergrundBild, `${thema}: .feldmodus Hintergrund ohne Verlauf`).toBe("none");
          await axePruefen(page, testInfo, `w56-a11y-feldmodus-${thema}`);
        } finally {
          await erhoehterKontrastSetzen(page, false);
        }

        // 7. Barrierefreiheits-Vorrang: prefers-reduced-transparency: reduce erzwingt opake Flächen trotz „intensiv“.
        // Hinweis: page.emulateMedia({ reducedTransparency }) wird in dieser Playwright-Version in Chromium ignoriert;
        // daher über CDP Emulation.setEmulatedMedia setzen und per matchMedia verifizieren.
        const cdp = await page.context().newCDPSession(page);
        try {
          await cdp.send("Emulation.setEmulatedMedia", {
            features: [{ name: "prefers-reduced-transparency", value: "reduce" }],
          });
          await expect.poll(() => page.evaluate(() => matchMedia("(prefers-reduced-transparency: reduce)").matches),
            { message: `${thema}: prefers-reduced-transparency aktiv` }).toBe(true);
          await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
          const mReduced = await leseGlasMetriken(page);
          expect(mReduced.glasAttr, `${thema}: data-c15-glas weiterhin intensiv`).toBe("intensiv");
          expect(mReduced.renderer, `${thema}: reducedTransparency schaltet WebGL ab`).not.toBe("webgl");
          expect(mReduced.canvasAktiv, `${thema}: reducedTransparency WebGL-Canvas inaktiv`).not.toBe("true");
          expect(mReduced.karteFilter, `${thema}: reducedTransparency erzwingt backdrop-filter: none`).toBe("none");
          expect(mReduced.kopfFilter, `${thema}: reducedTransparency Kopf ohne Blur`).toBe("none");
          expect(mReduced.karteBild, `${thema}: reducedTransparency ohne Glasverlauf`).toBe("none");
          expect(mReduced.karteOpak, `${thema}: reducedTransparency Karte opak`).toBe(true);
          expect(mReduced.karteBg, `${thema}: reducedTransparency Karte opake Tokenfarbe`).toBe(rgb(V4_FARBEN[thema].flaeche));
          expect(mReduced.hintergrundBild, `${thema}: reducedTransparency Hintergrund ohne Verlauf`).toBe("none");
          await axePruefen(page, testInfo, `w56-a11y-reduced-transparency-${thema}`);
        } finally {
          await cdp.send("Emulation.setEmulatedMedia", {
            features: [{ name: "prefers-reduced-transparency", value: "no-preference" }],
          }).catch(() => {});
          await cdp.detach().catch(() => {});
        }

        // Zurück auf Standard setzen, damit Folgetests sauber starten.
        await glasIntensitaetSetzen(page, "Standard", true);
        await expect.poll(() => page.evaluate(() => document.documentElement.getAttribute("data-c15-glas"))).toBeNull();

        // FOUC-Prüfung erst nach Cleanup auswerten, damit A11y-/Persistenz-Checks vollständig laufen.
        // Hinweis: #v4-stil existiert nur auf der Einstiegsseite; die angemeldete App nutzt bauStyles().
        expect(dclEintrag && dclEintrag.glas, `${thema}: kein FOUC bei DOMContentLoaded (data-c15-glas bereits gesetzt)`).toBe("intensiv");
        expect(loadEintrag && loadEintrag.glas, `${thema}: kein FOUC bei load (data-c15-glas bereits gesetzt)`).toBe("intensiv");
        fehler.pruefe(`${thema} Glasintensität`);
      } finally {
        if (zweiterKontext) await zweiterKontext.close().catch(() => {});
        // Fallback-Bereinigung: Standard-Glas & normaler Kontrast.
        if (!page.isClosed()) {
          await page.emulateMedia({ colorScheme: system, reducedTransparency: "no-preference" }).catch(() => {});
          await page.evaluate(() => {
            try { localStorage.removeItem("centric.glas"); } catch { /* egal */ }
          }).catch(() => {});
        }
        fehler.loesen();
      }
    });

    test(`${thema}: Kernansichten, Betrieb/Branchenmodule & Modal/Blatt mit Crystal-1.5-Glas`, async ({ page }, testInfo) => {
      test.skip(testInfo.project.name !== PROJEKT, "einmal je Lauf; die Breiten stellt die Spec selbst ein");
      const fehler = fehlerBeobachten(page, testInfo);
      try {
        await page.setViewportSize(DESKTOP);
        await page.emulateMedia({ colorScheme: system });
        await page.addInitScript((t) => {
          try { localStorage.setItem("centric.thema", t); localStorage.removeItem("centric.glas"); } catch { /* ohne Speicher */ }
        }, thema);
        await anmelden(page, "leitung");
        await expect.poll(() => page.evaluate(() => document.documentElement.getAttribute("data-thema"))).toBe(thema);

        const ansichten = ["Start", "Monatsplan", "Anträge", "Personal", "Betrieb", "Einstellungen"];
        for (const name of ansichten) {
          await geheZu(page, name);
          const m = await leseGlasMetriken(page);
          expect(m.v4App, `${thema}/${name}: html[data-v4-app]`).toBe(true);
          expect(m.hintergrundHatKlasse, `${thema}/${name}: .c15-hintergrund`).toBe(true);
          expect(istAuroraVerlauf(m.hintergrundBild), `${thema}/${name}: Aurora-Hintergrundverlauf`).toBe(true);
          if (m.kopfFilter !== null) pruefeAktivesGlas(m, m.kopfGl, m.kopfFilter, `${thema}/${name} Kopf`);
          if (m.karteGefunden) {
            expect(m.karteBg, `${thema}/${name}: Glas-Karte transparent`).toBe("rgba(0, 0, 0, 0)");
            expect(hatDurchscheinendenVerlauf(m.karteBild), `${thema}/${name}: Glas-Karte durchscheinender Verlauf`).toBe(true);
            pruefeAktivesGlas(m, m.karteGl, m.karteFilter, `${thema}/${name} Karte`);
          }
          pruefeOpakeFelderUndTabellen(m, `${thema}/${name}`);
          await pruefeKeinUeberlauf(page, `${thema}/${name}`);
          if (name === "Betrieb") {
            const bm = page.getByRole("region", { name: "Branchenmodule", exact: true });
            await expect(bm, `${thema}: Branchenmodule-Region in Betrieb`).toBeVisible({ timeout: 15000 });
            expect(await bm.locator("article").count(), `${thema}: mindestens 12 Branchenmodule`).toBeGreaterThanOrEqual(12);
          }
          const slug = name.toLowerCase().replace(/ä/g, "ae").replace(/[^a-z0-9]+/g, "-");
          await axePruefen(page, testInfo, `w56-ansicht-${slug}-${thema}`);
        }

        // Dynamisch prüfen, ob module/modulplan in dieser Rolle/Umgebung erreichbar sind.
        const erreichbareModule = await page.evaluate(() => {
          const texte = [...document.querySelectorAll(".unterleiste .utab, .seitenleiste .slink")]
            .map((el) => (el.textContent || "").trim());
          return texte.filter((t) => /^Branchenmodule/.test(t));
        });
        testInfo.annotations.push({
          type: "c15-module-sichtbar",
          description: `${thema} Leitung (Standard-Server): ${erreichbareModule.length ? erreichbareModule.join(", ") : "keine aktiven module/modulplan-Reiter (Registry auf geplant)"}`,
        });

        // Modal/Blatt (.blatt mit Crystal-Glas) über die Suche/Kommandoleiste öffnen.
        const suche = page.locator("button.suchknopf:visible").first();
        await expect(suche, `${thema}: Suchknopf für .blatt`).toBeVisible({ timeout: 15000 });
        await suche.click();
        const blatt = page.locator(".blatt").first();
        await expect(blatt, `${thema}: .blatt sichtbar`).toBeVisible({ timeout: 10000 });
        await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
        const mBlatt = await leseGlasMetriken(page);
        expect(mBlatt.blattGefunden, `${thema}: .blatt gefunden`).toBe(true);
        expect(mBlatt.blattBg, `${thema}: .blatt transparent für Glas`).toBe("rgba(0, 0, 0, 0)");
        expect(mBlatt.blattFilter, `${thema}: .blatt backdrop-filter`).toMatch(/blur\(\s*[1-9]\d*(?:\.\d+)?px\s*\)/);
        expect(hatDurchscheinendenVerlauf(mBlatt.blattBild), `${thema}: .blatt durchscheinender Crystal-Verlauf`).toBe(true);
        pruefeOpakeFelderUndTabellen(mBlatt, `${thema}/Modal-Blatt`);
        await pruefeKeinUeberlauf(page, `${thema}/Modal-Blatt`);
        await axePruefen(page, testInfo, `w56-blatt-${thema}`);
        await page.keyboard.press("Escape");
        await expect(blatt).toHaveCount(0);

        fehler.pruefe(`${thema} Kernansichten & Blatt`);
      } finally {
        fehler.loesen();
      }
    });

    test(`${thema}: Betreiberkonsole (Mandanten, Detail, Meldungen, Rückmeldungen) mit Crystal-1.5-Glas`, async ({ page }, testInfo) => {
      test.skip(testInfo.project.name !== PROJEKT, "einmal je Lauf; die Breiten stellt die Spec selbst ein");
      const bcode = process.env[BETREIBER_VAR];
      test.skip(!bcode, "Kein Betreibercode verfügbar (global-setup.mjs gelaufen?)");
      const fehler = fehlerBeobachten(page, testInfo);
      try {
        await page.setViewportSize(DESKTOP);
        await page.emulateMedia({ colorScheme: system });
        await page.addInitScript((t) => {
          try { localStorage.setItem("centric.thema", t); localStorage.removeItem("centric.glas"); } catch { /* ohne Speicher */ }
        }, thema);
        await anmeldenMitCode(page, bcode);
        await expect.poll(() => page.evaluate(() => document.documentElement.getAttribute("data-thema"))).toBe(thema);

        // Mandanten
        await betreiberOeffne(page, "Mandanten");
        const mMandanten = await leseGlasMetriken(page);
        expect(mMandanten.v4App, `${thema}/Mandanten: data-v4-app`).toBe(true);
        expect(mMandanten.hintergrundHatKlasse, `${thema}/Mandanten: .c15-hintergrund`).toBe(true);
        expect(istAuroraVerlauf(mMandanten.hintergrundBild), `${thema}/Mandanten: Aurora-Hintergrundverlauf`).toBe(true);
        expect(mMandanten.karteGefunden, `${thema}/Mandanten: Glaskarte vorhanden`).toBe(true);
        expect(mMandanten.karteBg, `${thema}/Mandanten: Karte transparent`).toBe("rgba(0, 0, 0, 0)");
        expect(hatDurchscheinendenVerlauf(mMandanten.karteBild), `${thema}/Mandanten: Karte durchscheinender Verlauf`).toBe(true);
        pruefeAktivesGlas(mMandanten, mMandanten.karteGl, mMandanten.karteFilter, `${thema}/Mandanten Karte`);
        pruefeOpakeFelderUndTabellen(mMandanten, `${thema}/Betreiber Mandanten`);
        await pruefeKeinUeberlauf(page, `${thema}/Betreiber Mandanten`);
        await axePruefen(page, testInfo, `w56-betreiber-mandanten-${thema}`);

        // Mandantendetail
        const detailKnopf = page.getByRole("button", { name: "Details" }).first();
        if (await detailKnopf.isVisible().catch(() => false)) {
          await detailKnopf.click();
          await expect(page.getByText("Aktuelle Abrechnung").first()).toBeVisible({ timeout: 15000 });
          const mDetail = await leseGlasMetriken(page);
          if (mDetail.karteGefunden) {
            expect(mDetail.karteBg, `${thema}/Mandantendetail: Karte transparent`).toBe("rgba(0, 0, 0, 0)");
            expect(hatDurchscheinendenVerlauf(mDetail.karteBild), `${thema}/Mandantendetail: Karte durchscheinender Verlauf`).toBe(true);
            pruefeAktivesGlas(mDetail, mDetail.karteGl, mDetail.karteFilter, `${thema}/Mandantendetail Karte`);
          }
          pruefeOpakeFelderUndTabellen(mDetail, `${thema}/Betreiber Mandantendetail`);
          await pruefeKeinUeberlauf(page, `${thema}/Betreiber Mandantendetail`);
          await axePruefen(page, testInfo, `w56-betreiber-detail-${thema}`);
        }

        // Meldungen & Rückmeldungen
        for (const [slug, label] of [["meldungen", "Meldungen"], ["rueckmeldungen", "Rückmeldungen"]]) {
          await betreiberOeffne(page, label);
          const m = await leseGlasMetriken(page);
          expect(m.hintergrundHatKlasse, `${thema}/${label}: .c15-hintergrund`).toBe(true);
          expect(istAuroraVerlauf(m.hintergrundBild), `${thema}/${label}: Aurora-Hintergrundverlauf`).toBe(true);
          if (m.karteGefunden) {
            expect(m.karteBg, `${thema}/${label}: Karte transparent`).toBe("rgba(0, 0, 0, 0)");
            expect(hatDurchscheinendenVerlauf(m.karteBild), `${thema}/${label}: Karte durchscheinender Verlauf`).toBe(true);
            pruefeAktivesGlas(m, m.karteGl, m.karteFilter, `${thema}/${label} Karte`);
          }
          pruefeOpakeFelderUndTabellen(m, `${thema}/Betreiber ${label}`);
          await pruefeKeinUeberlauf(page, `${thema}/Betreiber ${label}`);
          await axePruefen(page, testInfo, `w56-betreiber-${slug}-${thema}`);
        }

        fehler.pruefe(`${thema} Betreiberkonsole`);
      } finally {
        fehler.loesen();
      }
    });
  }
});

test.describe("W56 Crystal 1.5: Branchenmodule Betriebsrat (brmodule, lesend)", () => {
  const U = moduleUmgebung();
  test.use({ baseURL: U ? U.basis : undefined });
  test.setTimeout(180_000);

  for (const [thema, system] of THEMEN) {
    test(`${thema}: Branchenmodule Betriebsrat (brmodule, lesend über moduleUmgebung)`, async ({ page }, testInfo) => {
      test.skip(testInfo.project.name !== PROJEKT, "einmal je Lauf; die Breiten stellt die Spec selbst ein");
      const brCode = U && U.raeume && U.raeume[PROJEKT] && U.raeume[PROJEKT].codes && U.raeume[PROJEKT].codes.betriebsrat;
      test.skip(!U || !brCode, "moduleUmgebung() nicht verfügbar (nur bei lokalem Lauf mit Modul-Testserver)");

      const fehler = fehlerBeobachten(page, testInfo);
      try {
        await page.setViewportSize(DESKTOP);
        await page.emulateMedia({ colorScheme: system });
        await page.addInitScript((t) => {
          try { localStorage.setItem("centric.thema", t); localStorage.removeItem("centric.glas"); } catch { /* ohne Speicher */ }
        }, thema);
        await anmeldenMitCode(page, brCode);
        await expect.poll(() => page.evaluate(() => document.documentElement.getAttribute("data-thema"))).toBe(thema);

        await geheZu(page, "Branchenmodule");
        await expect(page.getByRole("region", { name: "Branchenmodule", exact: true })).toBeVisible({ timeout: 15000 });
        const m = await leseGlasMetriken(page);
        expect(m.v4App, `${thema}/brmodule: data-v4-app`).toBe(true);
        expect(m.hintergrundHatKlasse, `${thema}/brmodule: .c15-hintergrund`).toBe(true);
        expect(istAuroraVerlauf(m.hintergrundBild), `${thema}/brmodule: Aurora-Hintergrundverlauf`).toBe(true);
        pruefeOpakeFelderUndTabellen(m, `${thema}/brmodule`);
        await pruefeKeinUeberlauf(page, `${thema}/brmodule`);
        await axePruefen(page, testInfo, `w56-brmodule-${thema}`);
        fehler.pruefe(`${thema} brmodule`);
      } finally {
        fehler.loesen();
      }
    });
  }
});
