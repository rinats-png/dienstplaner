/* W35 (D15, WP-40): Matrix der Hauptansichten je Rolle × Breite × Thema mit axe (WCAG 2.2 AA, Regelsätze aus
   e2e/umgebung.mjs AXE_TAGS: wcag2a, wcag2aa, wcag21a, wcag21aa, wcag22a, wcag22aa) und drei eigenen Proben:
     - 2.5.8 Zielgröße (Minimum): jedes sichtbare Bedienziel mindestens 24 × 24 CSS-px, sonst die Abstandsausnahme
       (Kreis von 24 px um die Zielmitte schneidet kein anderes Ziel und keinen anderen solchen Kreis). Ausgenommen wie in
       der Norm: Verweise im Fließtext (display inline innerhalb eines Textblocks).
     - 2.4.11 Fokus nicht verdeckt (Minimum): Tab durch die Ansicht; jedes Fokusziel muss an mindestens einem Messpunkt
       (Mitte, vier eingerückte Ecken) im Bild und obenauf liegen — nicht ganz unter Kopfleiste, Reitern oder Schichten.
     - 1.4.10 Umfließen: Die Seite (documentElement) scrollt bei keiner Breite quer; Datentabellen mit eigenem Rollbereich
       sind nach 1.4.10 zulässig und werden nicht gemessen.
   Breiten 320, 390, 768, 1440 (Höhe je Gerät), Thema hell und dunkel (Farbvorgabe des Browsers; die Anwendung folgt ihr,
   data-thema). Rollen Leitung, Planung, Beschäftigte, Betriebsrat. Die Spec setzt Breite und Thema selbst und läuft nur im
   Projekt 1024x768 (ohne Berührung, ein Lauf genügt). Nur lesend: Anmelden, Navigieren, Tab.
   Bremsen-Bilanz: eine Anmeldung je Rolle; Breitenwechsel über Neuladen der Seite (Sitzung bleibt).
   Gate: axe serious/critical wie e2e/hilfen.mjs (axePruefen, Ausnahmen nur begründet in e2e/axe-ausnahmen.json); die drei
   Proben ohne Ausnahmen. Alle Funde einer Rolle werden gesammelt und am Ende gemeinsam gemeldet. */
import { test, expect, anmelden, geheZu, axePruefen, tourZu } from "./hilfen.mjs";

const PROJEKT = "1024x768";
export const MATRIX_BREITEN = Object.freeze([
  Object.freeze({ width: 320, height: 640 }), Object.freeze({ width: 390, height: 844 }),
  Object.freeze({ width: 768, height: 1024 }), Object.freeze({ width: 1440, height: 900 }),
]);
export const MATRIX_THEMEN = Object.freeze(["hell", "dunkel"]);

/** Ansichten je Rolle: [Telefonschale (Reiter unten), breite Oberfläche (Seitenleiste)]. Welche gilt, entscheidet die Seite. */
export const MATRIX_ANSICHTEN = Object.freeze({
  leitung: { schmal: ["Start", "Monatsplan", "Personal", "Prüfung", "Einstellungen"], breit: ["Start", "Monatsplan", "Personal", "Prüfung", "Einstellungen"] },
  planer: { schmal: ["Start", "Monatsplan", "Personaleinsatz", "Anträge"], breit: ["Start", "Monatsplan", "Personaleinsatz", "Anträge"] },
  mitarbeiter: { schmal: ["Heute", "Mein Plan", "Anliegen", "Mehr"], breit: ["Heute", "Mein Plan", "Anliegen", "Mehr"] },
  betriebsrat: { schmal: ["Start", "Monatsplan", "Auswertung (Betriebsrat)"], breit: ["Start", "Monatsplan", "Auswertung (Betriebsrat)"] },
});

const ZIEL = 24;

/** 2.5.8 in der Seite: Ziele unter 24 px ohne ausreichenden Abstand. */
function zielgroessenMessen(ziel) {
  const sel = 'button, a[href], input:not([type="hidden"]), select, textarea, summary, [role="button"], [role="tab"], [role="link"], [role="checkbox"], [role="switch"], [role="radio"], [role="menuitem"], [role="option"], [tabindex]:not([tabindex="-1"])';
  const vw = window.innerWidth, vh = window.innerHeight;
  const sichtbar = (e) => {
    const r = e.getBoundingClientRect();
    if (r.width < 1 || r.height < 1) return false;
    if (r.bottom <= 0 || r.right <= 0 || r.top >= vh || r.left >= vw) return false;
    const s = getComputedStyle(e);
    if (s.visibility === "hidden" || s.pointerEvents === "none" || Number(s.opacity) === 0) return false;
    if (e.closest("[inert], [aria-hidden='true']")) return false;
    return true;
  };
  const imText = (e) => {
    if (getComputedStyle(e).display !== "inline") return false;
    const p = e.parentElement;
    if (!p) return false;
    const text = [...p.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent).join("").trim();
    return text.length > 0;
  };
  /* Ein Ziel, das ganz in einem anderen Ziel liegt (Knopf im Knopf), zählt nicht doppelt; gemessen wird das äußere. */
  let alle = [...document.querySelectorAll(sel)].filter(sichtbar);
  alle = alle.filter((e) => !alle.some((o) => o !== e && o.contains(e)));
  const boxen = alle.map((e) => ({ e, r: e.getBoundingClientRect() }));
  const klein = boxen.filter((b) => (b.r.width < ziel - 0.5 || b.r.height < ziel - 0.5) && !imText(b.e));
  const mitte = (r) => [r.left + r.width / 2, r.top + r.height / 2];
  const kreisSchneidetRechteck = ([cx, cy], rad, r) => {
    const dx = Math.max(r.left - cx, 0, cx - r.right), dy = Math.max(r.top - cy, 0, cy - r.bottom);
    return dx * dx + dy * dy < rad * rad;
  };
  const befunde = [];
  for (const b of klein) {
    const c = mitte(b.r), rad = ziel / 2;
    const stoesst = boxen.some((o) => o !== b && kreisSchneidetRechteck(c, rad, o.r))
      || klein.some((o) => o !== b && Math.hypot(c[0] - mitte(o.r)[0], c[1] - mitte(o.r)[1]) < ziel);
    if (stoesst) {
      const name = (b.e.getAttribute("aria-label") || b.e.innerText || b.e.getAttribute("title") || "").trim().replace(/\s+/g, " ").slice(0, 30);
      befunde.push(`${b.e.tagName.toLowerCase()}${b.e.className && typeof b.e.className === "string" ? "." + b.e.className.trim().split(/\s+/).slice(0, 2).join(".") : ""} „${name}“ ${Math.round(b.r.width)}×${Math.round(b.r.height)}`);
    }
  }
  return [...new Set(befunde)];
}

/** 2.4.11 in der Seite: Ist das fokussierte Element an mindestens einem Messpunkt sichtbar und obenauf? */
function fokusMessen() {
  const e = document.activeElement;
  if (!e || e === document.body || e === document.documentElement) return { leer: true };
  const r = e.getBoundingClientRect();
  const name = `${e.tagName.toLowerCase()} „${(e.getAttribute("aria-label") || e.innerText || e.value || "").trim().replace(/\s+/g, " ").slice(0, 30)}“`;
  if (r.width < 1 || r.height < 1) return { name, ok: true, flaechenlos: true };
  const vw = window.innerWidth, vh = window.innerHeight;
  /* Gemessen wird der Teil im Bild (ein Rollbereich kann höher sein als das Fenster); ganz außerhalb = verdeckt. */
  const k = { l: Math.max(0, r.left), t: Math.max(0, r.top), r: Math.min(vw, r.right), b: Math.min(vh, r.bottom) };
  if (k.r - k.l < 1 || k.b - k.t < 1) return { name, ok: false, oben: "außerhalb des Bildes", lage: `${Math.round(r.left)},${Math.round(r.top)} ${Math.round(r.width)}×${Math.round(r.height)}` };
  const ein = Math.min(4, (k.r - k.l) / 4, (k.b - k.t) / 4);
  const punkte = [[(k.l + k.r) / 2, (k.t + k.b) / 2], [k.l + ein, k.t + ein], [k.r - ein, k.t + ein],
    [k.l + ein, k.b - ein], [k.r - ein, k.b - ein]];
  const sichtbar = punkte.some(([x, y]) => {
    const h = document.elementFromPoint(x, y);
    return h && (h === e || e.contains(h) || h.contains(e) && h.getBoundingClientRect().width <= r.width + 2);
  });
  let oben = "";
  if (!sichtbar) {
    const h = document.elementFromPoint(punkte[0][0], punkte[0][1]);
    oben = h ? `${h.tagName.toLowerCase()}.${String(h.className || "").trim().split(/\s+/).slice(0, 2).join(".")}` : "nichts";
  }
  return { name, ok: sichtbar, oben, lage: `${Math.round(r.left)},${Math.round(r.top)} ${Math.round(r.width)}×${Math.round(r.height)}` };
}

/** Ab breiter Oberfläche (V4-Rahmen) stehen die Ansichten unter Bereichspillen (.bereiche .bpille, .unterleiste .utab);
    sonst wie geheZu (Reiter unten oder Seitenleiste). */
async function oeffne(page, ansicht) {
  const pillen = page.locator(".bereiche .bpille");
  if (!(await pillen.first().isVisible().catch(() => false))) return geheZu(page, ansicht);
  const re = new RegExp("^\\s*" + ansicht.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "\\s*\\d*\\s*$");
  const n = await pillen.count();
  for (let i = 0; i < n; i++) {
    await pillen.nth(i).click();
    const tab = page.locator(".unterleiste .utab").filter({ hasText: re }).first();
    if (await tab.count()) {
      await tab.click();
      await page.waitForLoadState("networkidle", { timeout: 15000 }).catch(() => {});
      await page.waitForTimeout(300);
      return;
    }
  }
  throw new Error(`Ansicht ${ansicht} unter keiner Bereichspille`);
}

/** Zwei Bilder abwarten: Stil und Übergänge (auch 0,01 ms bei reduzierter Bewegung) sind dann angewandt. */
const zweiBilder = (page) => page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));

async function themaSetzen(page, thema) {
  await page.emulateMedia({ colorScheme: thema === "dunkel" ? "dark" : "light" });
  /* Der Wechsel rendert die Ansicht neu. „Prüfung“ blockierte dabei den Hauptthread unter Last bis zu 17 s (Ursache: ein
     Übergang an jedem Element bei reduzierter Bewegung, behoben 12.12.2026). Die Grenze bleibt als Reserve für ausgelastete
     Läufer über der 5-s-Vorgabe von expect.poll; zugesichert wird unverändert dasselbe Thema. */
  await expect.poll(() => page.evaluate(() => document.documentElement.getAttribute("data-thema")), { timeout: 60_000 }).toBe(thema);
}

test.describe("W35: WCAG 2.2 AA je Rolle × Breite × Thema (axe, 2.5.8, 2.4.11, 1.4.10)", () => {
  for (const rolle of Object.keys(MATRIX_ANSICHTEN)) {
    test(`${rolle}: Hauptansichten bei 320/390/768/1440 px, hell und dunkel`, async ({ page }, testInfo) => {
      test.skip(testInfo.project.name !== PROJEKT, "Breite und Thema setzt die Spec selbst; ein Projekt genügt");
      test.setTimeout(900_000);
      await page.setViewportSize(MATRIX_BREITEN[0]);
      await anmelden(page, rolle);
      const befunde = [];
      for (const breite of MATRIX_BREITEN) {
        await page.setViewportSize(breite);
        await page.reload({ waitUntil: "load" });
        await page.waitForSelector(".m-tabs, .kopfleiste, .tc-kopf", { timeout: 30000 });
        await tourZu(page);
        const schmal = (await page.locator(".m-tabs button:visible").count()) > 0;
        const ansichten = MATRIX_ANSICHTEN[rolle][schmal ? "schmal" : "breit"];
        for (const ansicht of ansichten) {
          const ort = `${rolle} ${ansicht} @ ${breite.width}`;
          try { await oeffne(page, ansicht); } catch (e) { befunde.push(`${ort}: Navigation: ${String(e.message).split("\n")[0]}`); continue; }
          for (const thema of MATRIX_THEMEN) {
            await themaSetzen(page, thema);
            const flaeche = `matrix-${rolle}-${ansicht.toLowerCase().replace(/[^a-zäöüß0-9]+/g, "-")}-${breite.width}-${thema}`;
            /* Von oben messen: Die Scrollposition der vorigen Ansicht bleibt sonst stehen, und die feststehende Kopfzeile
               verdeckt je nach Inhaltshöhe zufällig eine Zeile (Meldung „Ziel teilweise verdeckt“). */
            await page.evaluate(() => window.scrollTo(0, 0));
            try { await axePruefen(page, testInfo, flaeche); }
            catch (e) { befunde.push(`${ort} ${thema}: axe: ${String(e.message).split("\n").filter((z) => /serious|critical/.test(z)).join(" / ").slice(0, 600)}`); }
            const klein = await page.evaluate(zielgroessenMessen, ZIEL);
            if (klein.length) befunde.push(`${ort} ${thema}: 2.5.8 Ziel < ${ZIEL} px ohne Abstand: ${klein.slice(0, 8).join("; ")}${klein.length > 8 ? ` (+${klein.length - 8})` : ""}`);
          }
          await themaSetzen(page, "hell");
          const quer = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
          if (quer > 1) befunde.push(`${ort}: 1.4.10 Seite ${quer} px breiter als ${breite.width} px`);
          /* 2.4.11: von oben durch die Ansicht tabben (höchstens 50 Stopps). */
          await page.evaluate(() => { window.scrollTo(0, 0); if (document.activeElement && document.activeElement.blur) document.activeElement.blur(); });
          const verdeckt = [];
          for (let i = 0; i < 50; i++) {
            await page.keyboard.press("Tab");
            await zweiBilder(page);
            const f = await page.evaluate(fokusMessen);
            if (f.leer) continue;
            if (!f.ok) verdeckt.push(`${f.name} (${f.lage}, oben: ${f.oben})`);
          }
          if (verdeckt.length) befunde.push(`${ort}: 2.4.11 Fokus verdeckt: ${[...new Set(verdeckt)].slice(0, 6).join("; ")}`);
          await page.keyboard.press("Escape");
        }
      }
      expect(befunde, `Befunde ${rolle}:\n${befunde.join("\n")}`).toEqual([]);
    });
  }
});
