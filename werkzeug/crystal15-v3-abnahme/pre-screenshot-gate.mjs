/* global document, window */
/* ==========================================================================
   CRYSTAL-R7 (V3 § 14) — Hartes Pre-Screenshot-Gate (fail-closed)

   Jede Aufnahme wird vor dem Speichern gegen verbindliche Qualitäts- und
   Inhaltsregeln geprüft. Ein einziger Befund ergibt ok: false (FAIL).
   Keine Aufnahme darf stillschweigend einen Splash, eine falsche Ansicht,
   einen schwarzen Frame oder eine Überlagerung durchlassen.
   ========================================================================== */

/** Erkennt einen schwarzen/leeren Frame über mittlere Luminanz und Streuung (RGBA-Image). */
export function istSchwarzerFrame(img, schwelleMittel = 4, schwelleStd = 1.5) {
  if (!img || !img.daten || !img.breite || !img.hoehe) return true;
  const d = img.daten;
  const schritt = Math.max(1, Math.floor((img.breite * img.hoehe) / 4000));
  let sum = 0;
  let sum2 = 0;
  let n = 0;
  for (let p = 0; p < img.breite * img.hoehe; p += schritt) {
    const i = p * 4;
    const lum = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
    sum += lum;
    sum2 += lum * lum;
    n++;
  }
  if (!n) return true;
  const mean = sum / n;
  const variance = Math.max(0, sum2 / n - mean * mean);
  const std = Math.sqrt(variance);
  return mean < schwelleMittel && std < schwelleStd;
}

/**
 * Reine, deterministisch prüfbare Gate-Auswertung (ohne Chromium nutzbar).
 * @param {object} snap - Erfasster Zustand vor dem Screenshot
 * @param {object} erwartung - Erwartete Route/Rolle/Firma/Ansichtstyp
 */
export function pruefeScreenshotGate(snap, erwartung = {}) {
  const fehler = [];
  if (!snap || typeof snap !== "object") {
    return { ok: false, fehler: ["Snapshot fehlt oder ist ungültig"] };
  }
  if (snap.splashDetached !== true) fehler.push("Splashscreen noch vorhanden (splashDetached !== true)");
  if (snap.fontsReady !== true) fehler.push("Schriften nicht bereit (document.fonts.ready fehlt)");
  if (snap.datenGeladen !== true) fehler.push("Daten nicht vollständig geladen (datenGeladen !== true)");
  if (snap.fehlerseite === true) fehler.push("Fehlerseite erkannt");
  if ((snap.unerwarteteDialoge || 0) > 0) fehler.push(`${snap.unerwarteteDialoge} unerwartete(r) Dialog(e) offen`);
  if ((snap.ueberlagerungen || 0) > 0) fehler.push(`${snap.ueberlagerungen} blockierende Überlagerung(en) aktiv (z. B. Tour-Overlay)`);
  if ((snap.defekteBilder || 0) > 0) fehler.push(`${snap.defekteBilder} fehlende Textur(en)/defekte(s) Bild(er)`);
  if (snap.schwarzerFrame === true) fehler.push("Schwarzer oder leerer Frame erkannt");
  if (typeof snap.overflowPx === "number" && snap.overflowPx > 1) {
    fehler.push(`Horizontaler Überlauf erkannt: ${snap.overflowPx} px`);
  }

  if (erwartung.route && snap.route !== erwartung.route) {
    fehler.push(`Falsche Route: erwartet "${erwartung.route}", erhalten "${snap.route}"`);
  }
  if (erwartung.rolle && snap.rolle !== erwartung.rolle) {
    fehler.push(`Falsche Rolle: erwartet "${erwartung.rolle}", erhalten "${snap.rolle}"`);
  }
  if (erwartung.firma && snap.firma !== erwartung.firma) {
    fehler.push(`Falsche Testfirma: erwartet "${erwartung.firma}", erhalten "${snap.firma}"`);
  }

  const typ = erwartung.typ || snap.typ || "standard";
  if (typ === "login") {
    if (!snap.hatCodeInput) fehler.push("Login-Gate: echtes Eingabefeld fehlt");
    if (!snap.hatSubmitButton) fehler.push("Login-Gate: echter Anmelden-Knopf fehlt");
  } else if (typ === "monatsplan") {
    const erwarteteTage = erwartung.tagesKoepfe || 31;
    if ((snap.kalenderZellen || 0) <= 0) fehler.push("Monatsplan-Gate: keine Kalenderzellen sichtbar");
    if ((snap.tagesKoepfe || 0) !== erwarteteTage) {
      fehler.push(`Monatsplan-Gate: erwartet exakt ${erwarteteTage} Tagesköpfe, gefunden ${snap.tagesKoepfe || 0}`);
    }
  } else if (!snap.hauptinhaltSichtbar) {
    fehler.push(`Hauptinhalt nicht sichtbar (typ="${typ}")`);
  }

  return { ok: fehler.length === 0, fehler };
}

/**
 * Zählt eindeutige echte Kalendertage (1..31) aus den `<th>`-Zellen einer Tabellenkopfzeile.
 * Verhindert Doppelzählung von Zusatzzeilen wie `Aufmerksamkeit` (2 × 31 = 62).
 * @param {Array<{ text?: string, ariaLabel?: string, dataTag?: string | null, istMpTag?: boolean }>} koepfe
 */
export function zaehleEchteTagesKoepfe(koepfe = []) {
  const eindeutig = new Set();
  for (const k of koepfe) {
    if (!k || typeof k !== "object") continue;
    const rawTag = (k.dataTag || "").trim();
    if (rawTag) {
      const mIso = rawTag.match(/^\d{4}-\d{2}-(\d{2})$/);
      const num = mIso ? Number(mIso[1]) : Number(rawTag);
      if (Number.isInteger(num) && num >= 1 && num <= 31) {
        eindeutig.add(num);
        continue;
      }
    }
    const text = String(k.text || "").replace(/\u00a0/g, " ").trim();
    const label = String(k.ariaLabel || "").replace(/\u00a0/g, " ").trim();
    // Typische Formatierungen: "Di 01", "So\u200901", "15", "Dienstag, 15. Dezember"
    const mText = text.match(/(?:^|[\s\u2009\u200a])(0?[1-9]|[12]\d|3[01])(?:\.)?$/);
    const mLabel = label.match(/\b(0?[1-9]|[12]\d|3[01])\./) || label.match(/(?:^|\s)(0?[1-9]|[12]\d|3[01])(?:\s|$)/);
    const treffer = (k.istMpTag || label) ? (mText || mLabel) : mText;
    if (treffer) eindeutig.add(Number(treffer[1]));
  }
  return eindeutig.size;
}

/** Misst den DOM-Snapshot in einer laufenden Playwright-Seite (für Runde 2). */
export async function gateInSeiteMessen(page, { typ = "standard", route = null, rolle = null, firma = null } = {}) {
  const dom = await page.evaluate(async () => {
    await document.fonts.ready;
    const splash = document.querySelector('[aria-label="CENTRIC wird gestartet"]');
    const imgs = [...document.querySelectorAll("img")];
    const defekteBilder = imgs.filter((i) => !i.complete || i.naturalWidth === 0).length;
    const dialoge = [...document.querySelectorAll('[role="dialog"], dialog[open]')].filter((el) => el.getBoundingClientRect().width > 0).length;
    const tour = document.querySelector(".tourleiste");
    const tourAktiv = Boolean(tour && tour.getBoundingClientRect().width > 0);
    const codeInput = document.querySelector('input[placeholder="XXXX-XXXX-XXXX"], input[type="text"], input[type="email"]');
    const submitBtn = [...document.querySelectorAll('button[type="submit"], button')].find((b) => /anmelden/i.test(b.textContent || ""));
    const kalenderZellen = document.querySelectorAll("td, [role='gridcell'], .plan-zelle, .mp-zelle").length;
    // Nur die letzte Kopfzeile im thead auswerten (verhindert Doppelzählung der Aufmerksamkeit-Zeile)
    const letzteKopfzeile = document.querySelector("table[role='grid'] thead tr:last-child, thead tr:last-child");
    const kopfRoh = letzteKopfzeile
      ? [...letzteKopfzeile.querySelectorAll("th")].map((th) => ({
          text: (th.textContent || "").trim(),
          ariaLabel: th.getAttribute("aria-label") || "",
          dataTag: th.getAttribute("data-tag"),
          istMpTag: th.classList.contains("mp-tag"),
        }))
      : [];
    const main = document.querySelector("main, .inhalt, .v4-karte, .sw-root");
    const h1 = (document.querySelector("h1")?.textContent || "").trim();
    return {
      splashDetached: !splash,
      fontsReady: document.fonts.status === "loaded",
      datenGeladen: !document.querySelector('[aria-busy="true"], .ladeindikator'),
      fehlerseite: /unerwarteter fehler|nicht gefunden|500|404/i.test(h1),
      unerwarteteDialoge: dialoge,
      ueberlagerungen: tourAktiv ? 1 : 0,
      defekteBilder,
      overflowPx: Math.round(document.documentElement.scrollWidth - window.innerWidth),
      hatCodeInput: Boolean(codeInput),
      hatSubmitButton: Boolean(submitBtn),
      kalenderZellen,
      kopfRoh,
      hauptinhaltSichtbar: Boolean(main && main.getBoundingClientRect().height > 80 && h1.length > 0),
      h1,
    };
  });
  const tagesKoepfe = zaehleEchteTagesKoepfe(dom.kopfRoh);
  delete dom.kopfRoh;
  return { ...dom, tagesKoepfe, typ, route, rolle, firma };
}
