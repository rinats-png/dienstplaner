/* Bedienbarkeit jenseits des Telefons (Tablet 768 x 1024 und 1024 x 768, Desktop 1440 x 900): Hilfen der Messspec
   e2e/bedienbarkeit-messung.spec.mjs. Die Messfunktionen der Telefonmessung (e2e/telefon-messung.mjs: Querscrollen, Ziele ab 24 px,
   beschnittener und gekürzter Text) gelten unverändert für jede Breite und werden hier nur um die Dinge ergänzt, die erst bei größeren
   Fenstern und mit der Tastatur auftreten:
     fokus      Tab-Lauf: der fokussierte Punkt liegt ganz außerhalb des Fensters oder ist (Mitte) von etwas anderem verdeckt
                (WCAG 2.2, 2.4.11 Fokus nicht verdeckt; 2.4.3);
     dialog     Dialog (role=dialog, aria-modal): Fokus im Dialog beim Öffnen, Tab und Umschalt-Tab bleiben darin, Escape schließt,
                der Fokus kehrt zum Auslöser zurück, und der Dialog passt in das Fenster oder rollt (Ende erreichbar).
   Alles Weitere (axe WCAG 2.2 AA serious/critical, Kontrast in Hell und Dunkel) läuft wie in e2e/telefon-messung.spec.mjs.
   Reine Auswertung ohne Browser: pruefungen/bedienbarkeit-messung.test.js. */
import { expect, ausnahmeFuer } from "./hilfen.mjs";
import { BASIS, AXE_GATE } from "./umgebung.mjs";
import { telefonMessen, zielGroesseBewerten } from "./telefon-messung.mjs";
import { BREITEN, KLEIN, THEMEN, fokusBewerten } from "./bedienbarkeit-bewertung.mjs";
export { BREITEN, KLEIN, THEMEN, fokusBewerten };

/** Thema vor der Anmeldung festlegen (wie e2e/telefon-messung.spec.mjs). */
export async function themaWaehlen(page, { thema, system }) {
  await page.emulateMedia({ colorScheme: system });
  await page.addInitScript((w) => { try { localStorage.setItem("centric.thema", w); } catch { /* ohne Speicher */ } }, thema);
}

/** Fenstergröße wechseln und die Anwendung neu ausrichten lassen (Größenänderung, zwei Bilder). */
export async function breiteSetzen(page, b) {
  await page.setViewportSize({ width: b.w, height: b.h });
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
  await page.waitForTimeout(200);
}

/** Läuft IN der Seite: Zustand des fokussierten Elements. */
export function fokusZustand() {
  const e = document.activeElement;
  if (!e || e === document.body || e === document.documentElement) return null;
  const t = (e.getAttribute("aria-label") || e.textContent || e.getAttribute("placeholder") || e.id || "").replace(/\s+/g, " ").trim().slice(0, 40);
  const name = `${e.tagName.toLowerCase()}${e.className && typeof e.className === "string" ? "." + e.className.trim().split(/\s+/).slice(0, 2).join(".") : ""}${t ? ` „${t}“` : ""}`;
  const r = e.getBoundingClientRect();
  const sichtbar = r.width > 0 && r.height > 0;
  const bx = Math.max(0, Math.min(r.right, innerWidth) - Math.max(r.left, 0)), by = Math.max(0, Math.min(r.bottom, innerHeight) - Math.max(r.top, 0));
  const innen = sichtbar && bx * by >= (r.width * r.height) / 2;
  let verdeckt = null;
  if (innen) {
    const x = Math.min(Math.max(r.left + r.width / 2, 1), innerWidth - 1), y = Math.min(Math.max(r.top + r.height / 2, 1), innerHeight - 1);
    const o = document.elementFromPoint(x, y);
    if (o && o !== e && !e.contains(o) && !o.contains(e) && !(o.closest && o.closest("label") && o.closest("label").contains(e))) {
      verdeckt = `${o.tagName.toLowerCase()}${o.className && typeof o.className === "string" ? "." + o.className.trim().split(/\s+/).slice(0, 2).join(".") : ""}`;
    }
  }
  return { name, innen, verdeckt, sichtbar };
}

/** Tab-Lauf über die ersten `anzahl` Stationen der Seite (oder des offenen Dialogs); Funde als Texte. */
export async function fokusLauf(page, anzahl = 60) {
  const schritte = [];
  await page.evaluate(() => { if (document.activeElement && document.activeElement !== document.body) document.activeElement.blur(); window.scrollTo(0, 0); });
  for (let i = 0; i < anzahl; i++) {
    await page.keyboard.press("Tab");
    const z = await page.evaluate(fokusZustand);
    if (z) schritte.push(z);
  }
  /* Der Lauf endet irgendwo (bei wenigen Stationen nach dem Umlauf am Sprunglink, das beim Fokus über die Kopfzeile ragt): Fokus wieder lösen. */
  await page.evaluate(() => { if (document.activeElement && document.activeElement !== document.body) document.activeElement.blur(); window.scrollTo(0, 0); });
  return fokusBewerten(schritte);
}

/** Messung der geöffneten Ansicht bei Breite `b`; Funde als „[fläche @ breite] klasse: text“ in `funde`. */
export async function messen(page, b, flaeche, funde, { tab = 0 } = {}) {
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
  await page.waitForTimeout(250);
  const m = await page.evaluate(telefonMessen);
  const ort = `${flaeche} @ ${b.id}`;
  const f = (klasse, liste) => liste.forEach((x) => funde.push(`[${ort}] ${klasse}: ${x}`));
  if (m.seite.scrollWidth > m.seite.clientWidth + 1) f("seite", [`${m.seite.scrollWidth} px breit bei ${m.seite.clientWidth} px Fenster`]);
  f("ausserhalb", m.ausserhalb);
  f("ziel", zielGroesseBewerten(m.ziele));
  f("abgeschnitten", m.abgeschnitten);
  f("gekuerzt", m.gekuerzt);
  const erg = await page.evaluate(() => window.__axeLauf(document));
  for (const v of erg.violations.filter((x) => AXE_GATE.includes(x.impact) && !ausnahmeFuer(x.id, flaeche, b.id)))
    f("axe", [`${v.id} (${v.impact}): ${v.nodes.slice(0, 4).map((n) => n.target.join(" ") + (v.id === "color-contrast" && n.any[0] && n.any[0].data ? ` [${n.any[0].data.fgColor} auf ${n.any[0].data.bgColor}, ${n.any[0].data.contrastRatio}:1, ${String(n.html).slice(0, 70)}]` : "")).join(" | ")}${v.nodes.length > 4 ? ` (+${v.nodes.length - 4})` : ""}`]);
  if (tab) f("fokus", await fokusLauf(page, tab));
  return m;
}

/* ---- Dialoge ------------------------------------------------------------------------------------------------------------- */

/** Läuft IN der Seite: Maße des offenen Dialogs und seines Rollbereichs. */
export function dialogMasse() {
  /* Bei übereinander liegenden Dialogen zählt der oberste (letzter im Dokument). */
  const d = [...document.querySelectorAll('[role="dialog"][aria-modal="true"]')].pop();
  if (!d) return null;
  const r = d.getBoundingClientRect();
  /* Der Behälter, der bei zu wenig Höhe rollt: der Dialog selbst oder der erste Vorfahr/Nachfahr mit overflow-y auto/scroll und Überhang. */
  const kandidaten = [d, ...d.querySelectorAll("*"), ...(() => { const a = []; for (let p = d.parentElement; p && p !== document.body; p = p.parentElement) a.push(p); return a; })()];
  const roller = kandidaten.find((e) => /(auto|scroll)/.test(getComputedStyle(e).overflowY) && e.scrollHeight > e.clientHeight + 1) || null;
  const felder = [...d.querySelectorAll('button:not([disabled]), [href], input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])')]
    .filter((e) => { const q = e.getBoundingClientRect(); return q.width > 0 && q.height > 0; });
  return {
    name: d.getAttribute("aria-label") || (d.getAttribute("aria-labelledby") && document.getElementById(d.getAttribute("aria-labelledby")) ? document.getElementById(d.getAttribute("aria-labelledby")).textContent.trim() : "") || "(ohne Namen)",
    oben: r.top, unten: r.bottom, links: r.left, rechts: r.right, fenster: { b: innerWidth, h: innerHeight },
    rollt: !!roller, rollerNimmtFenster: !!roller && roller.getBoundingClientRect().bottom <= innerHeight + 1,
    felder: felder.length,
    fokusImDialog: d.contains(document.activeElement),
  };
}

/**
 * Prüft den geöffneten Dialog `name` (Auslöser `ausloeser`: Locator, dessen Klick den Dialog öffnet — schon geschehen; hier nur für die Rückgabe des Fokus):
 * Fokus beim Öffnen im Dialog, Tab/Umschalt-Tab bleiben im Dialog, Rand im Fenster, rollt oder passt, Escape schließt (ohne Verwerfen-Rückfrage),
 * Fokus zurück beim Auslöser. Liefert Funde als Texte.
 */
export async function dialogProbe(page, ausloeser, { schliessen = "Escape" } = {}) {
  const funde = [];
  const dialog = page.getByRole("dialog").last();
  await expect(dialog).toBeVisible();
  let m = await page.evaluate(dialogMasse);
  if (!m) return ["kein Dialog mit aria-modal"];
  if (m.name === "(ohne Namen)") funde.push("Dialog ohne zugänglichen Namen");
  if (!m.fokusImDialog) funde.push("Fokus liegt nach dem Öffnen nicht im Dialog");
  if (m.links < -1 || m.rechts > m.fenster.b + 1) funde.push(`Dialog ragt seitlich aus dem Fenster (${Math.round(m.links)}…${Math.round(m.rechts)} von ${m.fenster.b})`);
  if (m.oben < -1) funde.push(`Dialog beginnt über dem Fenster (${Math.round(m.oben)} px) — oberer Teil nicht erreichbar`);
  if (m.unten > m.fenster.h + 1 && !m.rollt) funde.push(`Dialog endet bei ${Math.round(m.unten)} px (Fenster ${m.fenster.h}) und rollt nicht — Ende nicht erreichbar`);
  /* Fokusfalle: mehr Tab-Schritte als Felder; der Fokus bleibt im Dialog, vorwärts wie rückwärts. */
  for (const umschalt of [false, true]) {
    for (let i = 0; i < m.felder + 2; i++) {
      await page.keyboard.press(umschalt ? "Shift+Tab" : "Tab");
      if (!(await page.evaluate(() => { const d = [...document.querySelectorAll('[role="dialog"][aria-modal="true"]')].pop(); return !!d && d.contains(document.activeElement); }))) {
        funde.push(`Fokus verlässt den Dialog (${umschalt ? "Umschalt+" : ""}Tab, Schritt ${i + 1})`); break;
      }
    }
  }
  /* Das Ende des Dialogs ist erreichbar: Der letzte Knopf kommt nach dem Fokussieren ins Fenster. */
  const ende = await page.evaluate(() => {
    const d = [...document.querySelectorAll('[role="dialog"][aria-modal="true"]')].pop();
    const f = [...d.querySelectorAll('button:not([disabled]), [href], input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled])')]
      .filter((e) => { const q = e.getBoundingClientRect(); return q.width > 0 && q.height > 0; });
    const l = f[f.length - 1];
    if (!l) return null;
    l.focus();
    const q = l.getBoundingClientRect();
    return { name: (l.textContent || l.getAttribute("aria-label") || "").trim().slice(0, 30), unten: q.bottom, oben: q.top, h: innerHeight };
  });
  if (ende && (ende.unten > ende.h + 1 || ende.oben < -1)) funde.push(`letztes Bedienelement „${ende.name}“ liegt auch nach dem Fokussieren außerhalb (${Math.round(ende.oben)}…${Math.round(ende.unten)} von ${ende.h})`);
  if (schliessen === "Escape") {
    await page.keyboard.press("Escape");
    const frage = page.getByRole("dialog").filter({ hasText: /verwerfen|Änderungen/i });
    if (await frage.count() && await dialog.isVisible().catch(() => false)) funde.push("Escape fragt nach Verwerfen, obwohl nichts eingegeben wurde");
    await expect(page.getByRole("dialog")).toHaveCount(0, { timeout: 5000 }).catch(() => funde.push("Escape schließt den Dialog nicht"));
  }
  /* Rückgabe des Fokus an den Auslöser (oder, wenn dessen Knoten ersetzt wurde, an ein Element an derselben Stelle). */
  if (ausloeser) {
    if (!(await ausloeser.count())) funde.push("Auslöser nach dem Schließen nicht mehr im Dokument (Fokus geht verloren)");
    else if (!(await ausloeser.first().evaluate((e) => document.activeElement === e || e.contains(document.activeElement)))) funde.push("Fokus kehrt nach dem Schließen nicht zum Auslöser zurück");
  }
  return funde;
}

/* ---- Betrieb über die API (erfundene Namen, eigener Wegwerf-Betrieb) ------------------------------------------------------ */
let xff = 0;
export async function api(pfad, { methode = "GET", rumpf, token } = {}) {
  xff += 1;
  const a = await fetch(BASIS + pfad, { method: methode, headers: { "content-type": "application/json",
    "x-forwarded-for": `10.75.${Math.floor(xff / 250) % 250}.${(xff % 250) + 1}`, ...(token ? { authorization: `Bearer ${token}` } : {}) },
  body: methode === "GET" ? undefined : JSON.stringify(rumpf || {}) });
  return { status: a.status, ...(await a.json().catch(() => ({}))) };
}
export const anmeldenApi = async (code) => (await api("/api/anmelden", { methode: "POST", rumpf: { zugangscode: code } })).token;
export const mandant = async (token) => (await api("/api/bestand", { token })).bestand.mandanten[0];
export async function schreiben(token, aendern, nachtrag) {
  const g = await api("/api/bestand", { token });
  const b = JSON.parse(JSON.stringify(g.bestand));
  aendern(b.mandanten[0]);
  const a = await api("/api/bestand", { methode: "PUT", token, rumpf: { bestand: b, etag: g.etag, ...(nachtrag ? { nachtrag } : {}) } });
  if (a.status !== 200) throw new Error(`Speichern ${a.status}: ${a.text || a.fehler}`);
}
export const person = (id, nach, einheit, vor, rolle = "mitarbeiter") => ({ id, vorname: vor, nachname: nach, rolle, bereich: einheit,
  status: "aktiv", geburtstag: "1988-03-03", qualifikationen: [], eintritt: "2020-01-01", urlaubsanspruch: 30, wochenstunden: 39,
  zugehoerigkeit: [{ ab: "2020-01-01", einheitId: einheit }] });
