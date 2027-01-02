/* WP40-TEXTABSTAND: WCAG 1.4.12 Textabstand und 1.3.1 Überschriftenstruktur im Browser.
   1.4.12: Die Spec setzt die Mindestwerte der Norm per Stilblatt (Zeilenhöhe 1,5, Absatzabstand 2 x Schrift, Buchstabenabstand
   0,12 em, Wortabstand 0,16 em, jeweils !important) und misst je Ansicht
     - abgeschnittenen Text: Element mit overflow hidden/clip und scrollWidth/scrollHeight > client* (+2 px), das Text trägt;
     - überlappenden Text: Textblätter (Element mit eigenem Text, ohne Textkinder) mit überschneidenden Rechtecken (> 4 px²),
       sofern sie nicht ineinander liegen.
   Messung vor und nach dem Setzen: gemeldet wird nur, was erst durch den Textabstand neu entsteht (Differenz), damit bereits
   vorhandene Beschneidung (z. B. bewusste Auslassungspunkte mit text-overflow) nicht dem Textabstand angelastet wird;
   dieselbe Differenz zeigt aber auch, was dadurch neu abgeschnitten wird.
   1.3.1: Jede Ansicht hat genau eine sichtbare h1 und keine übersprungenen Ebenen (h1 -> h3 ohne h2).
   Rollen wie e2e/wcag-matrix.spec.mjs, je Rolle ALLE Ansichten ihrer Navigation; Breiten 320 und 1280 px. Nur lesend. Läuft nur im Projekt 1024x768.
   Mutationsprobe (Selbsttest, ohne Anmeldung): ein Baustein mit fester Höhe und verdecktem Überlauf muss die Messung rot machen. */
import { test, expect, anmelden, geheZu } from "./hilfen.mjs";

const PROJEKT = "1024x768";
export const TEXTABSTAND_BREITEN = Object.freeze([{ width: 320, height: 640 }, { width: 1280, height: 800 }]);
export const TEXTABSTAND_ANSICHTEN = Object.freeze({
  leitung: ["Start", "Monatsplan", "Personal", "Prüfung", "Einstellungen"],
  planer: ["Start", "Monatsplan", "Personaleinsatz", "Anträge"],
  mitarbeiter: ["Heute", "Mein Plan", "Anliegen", "Mehr"],
  betriebsrat: ["Start", "Monatsplan", "Auswertung (Betriebsrat)"],
});

/** WCAG 1.4.12: Mindestwerte, die Inhalte ohne Verlust vertragen müssen. */
export const TEXTABSTAND_CSS = "*{line-height:1.5 !important;letter-spacing:0.12em !important;word-spacing:0.16em !important}"
  + "p{margin-bottom:2em !important}";

/** In der Seite: Messung von Beschneidung und Überlappung. Gibt Schlüssel -> Beschreibung zurück. */
export function textabstandMessen() {
  const aus = {};
  const sichtbar = (e) => { const r = e.getBoundingClientRect(); const s = getComputedStyle(e);
    return r.width > 0 && r.height > 0 && s.visibility !== "hidden" && s.display !== "none"; };
  const name = (e) => `${e.tagName.toLowerCase()}${e.className && typeof e.className === "string" ? "." + e.className.trim().split(/\s+/)[0] : ""}`;
  const eigenerText = (e) => [...e.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim());
  const tragtText = (e) => (e.textContent || "").trim().length > 0;
  const alle = [...document.body.querySelectorAll("*")].filter((e) => !["SCRIPT", "STYLE", "SVG", "PATH"].includes(e.tagName.toUpperCase()) && sichtbar(e));
  for (const e of alle) {
    const s = getComputedStyle(e);
    const abgeschnitten = (a) => a === "hidden" || a === "clip";
    const x = abgeschnitten(s.overflowX), y = abgeschnitten(s.overflowY);
    if (!(x || y) || !tragtText(e) || e === document.body || e === document.documentElement) continue;
    if (x && e.scrollWidth > e.clientWidth + 2 && s.textOverflow !== "ellipsis") aus[`abg-b ${name(e)} "${(e.textContent || "").trim().slice(0, 30)}"`] = `${e.scrollWidth}>${e.clientWidth}`;
    if (y && e.scrollHeight > e.clientHeight + 2) aus[`abg-h ${name(e)} "${(e.textContent || "").trim().slice(0, 30)}"`] = `${e.scrollHeight}>${e.clientHeight}`;
  }
  /* Nur Text, der tatsächlich zu sehen ist: im Bild, in derselben Schicht (Text unter einer festen Leiste oder einem Dialog
     ist Schichtung, kein Textabstandsproblem) und an der Schnittstelle liegt einer der beiden obenauf. Beide zugleich können
     nie obenauf liegen. */
  const schicht = (e) => { for (let k = e; k; k = k.parentElement) if (/fixed|sticky/.test(getComputedStyle(k).position)) return k; return null; };
  const obenauf = (e, x, y) => {
    if (x < 0 || y < 0 || x > innerWidth || y > innerHeight) return false;
    const t = document.elementFromPoint(x, y); return !!t && (e.contains(t) || t.contains(e)); };
  /* Nur für Vorleseprogramme (auf 1 px zugeschnitten, .nurLeser): nicht sichtbar, also weder überlappend noch abgeschnitten. */
  const nurVorgelesen = (e) => { for (let k = e; k && k !== document.body; k = k.parentElement) if (k.clientWidth <= 1 && k.clientHeight <= 1 && getComputedStyle(k).overflow !== "visible") return true; return false; };
  const blaetter = alle.filter((e) => eigenerText(e) && !nurVorgelesen(e))
    /* je Zeilenkasten ein Rechteck: das umschließende Rechteck eines umbrochenen Fließtextstücks deckt auch fremden Text ab */
    /* nur die eigenen Textknoten: Kinder (auch die nur vorgelesenen) sind eigene Blätter oder unsichtbar */
    .flatMap((e) => [...e.childNodes].filter((n) => n.nodeType === 3 && n.textContent.trim())
      .flatMap((n) => { const rg = document.createRange(); rg.selectNodeContents(n); return [...rg.getClientRects()].map((r) => ({ e, r })); }))
    .filter(({ r }) => r.width > 0 && r.height > 0);
  blaetter.sort((a, b) => a.r.top - b.r.top);
  for (let i = 0; i < blaetter.length; i++) {
    for (let j = i + 1; j < blaetter.length; j++) {
      if (blaetter[j].r.top >= blaetter[i].r.bottom) break;
      const a = blaetter[i], b = blaetter[j];
      if (a.e === b.e) continue;
      const w = Math.min(a.r.right, b.r.right) - Math.max(a.r.left, b.r.left);
      const h = Math.min(a.r.bottom, b.r.bottom) - Math.max(a.r.top, b.r.top);
      const mx = Math.max(a.r.left, b.r.left) + w / 2, my = Math.max(a.r.top, b.r.top) + h / 2;
      if (w > 2 && h > 2 && w * h > 4 && schicht(a.e) === schicht(b.e) && (obenauf(a.e, mx, my) || obenauf(b.e, mx, my))) aus[`ueb ${name(a.e)} "${a.e.textContent.trim().slice(0, 20)}" x ${name(b.e)} "${b.e.textContent.trim().slice(0, 20)}"`] = `${Math.round(w)}x${Math.round(h)}`;
    }
  }
  return aus;
}

/** In der Seite: 1.3.1 Überschriftenstruktur. Liefert Befundtexte. */
export function ueberschriftenMessen() {
  const sichtbar = (e) => { const r = e.getBoundingClientRect(); const s = getComputedStyle(e);
    return r.width > 0 && r.height > 0 && s.visibility !== "hidden" && s.display !== "none" && !e.closest("[aria-hidden='true']"); };
  const hs = [...document.querySelectorAll("h1,h2,h3,h4,h5,h6,[role='heading']")].filter(sichtbar)
    .map((e) => ({ n: e.tagName.match(/^H(\d)$/) ? Number(e.tagName[1]) : Number(e.getAttribute("aria-level")) || 2, t: (e.textContent || "").trim().slice(0, 30) }));
  const b = [];
  const h1 = hs.filter((h) => h.n === 1);
  if (h1.length !== 1) b.push(`${h1.length} h1 statt 1`);
  for (let i = 1; i < hs.length; i++) if (hs[i].n > hs[i - 1].n + 1) b.push(`Ebene h${hs[i - 1].n} -> h${hs[i].n} ("${hs[i].t}")`);
  if (hs.length && hs[0].n > 1 && !h1.length) b.push(`erste Überschrift h${hs[0].n}`);
  return b;
}

/** Alle Ansichten, die die Navigation dieser Sitzung anbietet (Zähler hinter dem Namen weggelassen). */
async function ansichtenAnbieten(page, rolle) {
  const namen = (l) => l.allInnerTexts().then((t) => t.map((x) => x.replace(/\s*\d+\s*$/, "").trim()).filter(Boolean));
  const pillen = page.locator(".bereiche .bpille");
  if (await pillen.first().isVisible().catch(() => false)) {
    const alle = [];
    for (let i = 0, n = await pillen.count(); i < n; i++) { await pillen.nth(i).click(); alle.push(...await namen(page.locator(".unterleiste .utab"))); }
    return [...new Set(alle)];
  }
  return [...TEXTABSTAND_ANSICHTEN[rolle]]; /* Telefonschale (Beschäftigte): feste Reiter */
}

/** Befunde in Ansichtsdateien (nicht Stil): begründet gelistet, an den Koordinator gemeldet, nicht still ausgenommen.
    Eine Ausnahme gilt nur für die genannte Ansicht und den genannten Fund; verschwindet der Fund, ändert sich nichts. */
const BEKANNT = [];

async function textabstandPruefen(page) {
  const vorher = await page.evaluate(textabstandMessen);
  const stil = await page.addStyleTag({ content: TEXTABSTAND_CSS });
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
  const nachher = await page.evaluate(textabstandMessen);
  await stil.evaluate((el) => el.remove());
  return Object.entries(nachher).filter(([k]) => !(k in vorher)).map(([k, v]) => `${k}: ${v}`);
}

/** Wie in wcag-matrix.spec.mjs: Bereichspillen der breiten Oberfläche, sonst geheZu. */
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

test.describe("WP40-TEXTABSTAND: 1.4.12 Textabstand und 1.3.1 Überschriften", () => {
  test("Mutationsprobe: feste Höhe mit verdecktem Überlauf wird erkannt", async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== PROJEKT, "ein Projekt genügt");
    await page.setContent(`<h1>Titel</h1><div id="k" style="width:120px"><span>Dienst Frühschicht lang</span> <span>zweite Zeile Text</span></div>`);
    const grund = await textabstandPruefen(page); expect(grund, "Grundzustand ohne feste Höhe: " + grund.join(" | ")).toEqual([]);
    /* Die Höhe passt genau zum Grundzustand: abgeschnitten wird erst durch den Textabstand. */
    await page.evaluate(() => { const k = document.getElementById("k"); k.style.height = `${k.offsetHeight}px`; k.style.overflow = "hidden"; });
    const funde = await textabstandPruefen(page);
    expect(funde.length, "Mutation (feste Höhe) muss die Messung rot machen").toBeGreaterThan(0);
    /* Überlappung: zwei fest gesetzte Texte, die erst durch den Textabstand ineinanderlaufen. */
    await page.setContent(`<h1>Titel</h1><p style="position:relative;height:40px"><span id="a" style="position:absolute;white-space:nowrap">Dienst Frühschicht</span><span id="b" style="position:absolute;white-space:nowrap">Spätschicht</span></p>`);
    await page.evaluate(() => { document.getElementById("b").style.left = `${document.getElementById("a").offsetWidth + 4}px`; });
    expect((await textabstandPruefen(page)).filter((f) => f.startsWith("ueb ")).length, "Mutation (Überlappung)").toBeGreaterThan(0);
    await page.setContent("<h1>A</h1><h3>B</h3><h1>C</h1>");
    expect((await page.evaluate(ueberschriftenMessen)).length, "Mutation Überschriften").toBeGreaterThan(0);
  });

  for (const rolle of Object.keys(TEXTABSTAND_ANSICHTEN)) {
    test(`${rolle}: Ansichten bei 320 und 1280 px`, async ({ page }, testInfo) => {
      test.skip(testInfo.project.name !== PROJEKT, "Breite setzt die Spec selbst; ein Projekt genügt");
      test.setTimeout(600_000);
      await page.setViewportSize(TEXTABSTAND_BREITEN[0]);
      await anmelden(page, rolle);
      /* Die Liste der Ansichten steht nur in der breiten Navigation vollständig da: einmal dort lesen, für beide Breiten verwenden. */
      await page.setViewportSize(TEXTABSTAND_BREITEN[1]);
      await page.reload({ waitUntil: "load" });
      await page.waitForSelector(".m-tabs, .kopfleiste, .tc-kopf", { timeout: 30000 });
      const angeboten = await ansichtenAnbieten(page, rolle);
      expect(angeboten.length, `Navigation ${rolle}`).toBeGreaterThanOrEqual(TEXTABSTAND_ANSICHTEN[rolle].length);
      const befunde = [];
      let geprueft = 0;
      for (const breite of TEXTABSTAND_BREITEN) {
        await page.setViewportSize(breite);
        await page.reload({ waitUntil: "load" });
        await page.waitForSelector(".m-tabs, .kopfleiste, .tc-kopf", { timeout: 30000 });
        for (const ansicht of angeboten) {
          const ort = `${rolle} ${ansicht} @ ${breite.width}`;
          try { await oeffne(page, ansicht); } catch (e) { befunde.push(`${ort}: Navigation: ${String(e.message).split("\n")[0]}`); continue; }
          // Ladezustand abwarten („Die Auswertung wird berechnet“ hat keine h1; das ist kein Stand der Ansicht).
          await page.waitForFunction(() => !/wird berechnet|wird geladen/i.test(document.body.innerText), null, { timeout: 15000 }).catch(() => {});
          geprueft++;
          const t0 = await textabstandPruefen(page);
          const t = t0.filter((f) => !BEKANNT.some((b) => b.ort.test(ort) && b.fund.test(f)));
          for (const f of t0) if (!t.includes(f)) testInfo.annotations.push({ type: "bekannt", description: `${ort}: ${f}` });
          if (t.length) befunde.push(`${ort}: 1.4.12 neu abgeschnitten/überlappend: ${t.slice(0, 8).join(" | ")}${t.length > 8 ? ` (+${t.length - 8})` : ""}`);
          const u = await page.evaluate(ueberschriftenMessen);
          if (u.length) befunde.push(`${ort}: 1.3.1 ${u.join("; ")}`);
        }
      }
      testInfo.annotations.push({ type: "geprueft", description: `${rolle}: ${geprueft} Ansichten x Breiten` });
      console.log(`WP40-TEXTABSTAND ${rolle}: ${geprueft} Ansicht/Breite-Paare geprüft, ${befunde.length} Befund(e)`);
      expect(befunde, `Befunde ${rolle}:\n${befunde.join("\n")}`).toEqual([]);
    });
  }
});
