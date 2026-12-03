/* ==========================================================================
   LIVE-PRÜFUNG centric-dp:ba1ceff (W1, 03.12.2026) im Prüfbetrieb A — nur erfundene Daten, nie Selbststart, keine Mails

   H-2   Voll-PUT ohne Änderung → 200 (Leitung, Planung); ein weggelassenes Feld bleibt unverändert
   E-14  Resturlaub-Hinweise: Modus nur mit org.edit; Wann/Wer vom Server; bei „aus“ keine neue Mitteilung
   E-15  Schritte 4–5: Bereichsumschalter (Startseite, Lagebild, Prüfung), Marker „~andere-einheit“, Sicht der SV
   M-8   Dienstbuch nur anhängen (feste Codes), Datumsfenster 7 Tage auch für die SV; M-8b Wiederherstellen behält es
   W9-B7 Regelsperre am betroffenen Eintrag (Personaleinsatz), Eingaben bleiben
   B8/B10/Sonntagsnacht/Jetzt-Linie  Zeitachse (Woche) bei 1440 und 390, Jetzt-Linie auch mit Geräte-Zeitzone New York
   W5    Zuschlagsregeln und PpUG-Einstufung ohne org.edit wirkungslos; Wachbuch 403 WACHBUCH_MODUL_WIRKT_NICHT
   W4    Designansichten 35/36/37/38/40/41/42 erreichbar, keine Konsolenfehler, Sel mit Aufklapppfeil
   /gesund ohne Feld zum Probecontainer; /api/kontakt* 404
   W12   Pausenregel geteilter Dienst 06–10 + 10:20–16:30 ohne Pause → Befund

   Rückweg: Zu Beginn eine Betriebssicherung (POST /api/sicherung). Am Ende Prüfeinheit und Tageszuordnungen von Hand
   entfernen, dann POST /api/wiederherstellen auf diese Sicherung. Bleiben dürfen nur, was das Produkt bewusst nicht
   zurücknimmt: Dienstbuch (M-8b), Übergaben, Protokoll und Änderungsspur. Codes und Token stehen nie in einer Ausgabe.
   ========================================================================== */
import { test } from "@playwright/test";
import { writeFileSync } from "node:fs";
import path from "node:path";
import { VIEWPORTS, BASIS, api, token, maskieren, zugaengeLesen, betriebGeprueft, bildPfad, heuteIso, tagPlus, warte, AUSGABE, befundBericht } from "./live-umgebung.mjs";
import { probe, ruhe, anmeldenUI, neuerKontext, nachNamen, schwer } from "./live-browser.mjs";

const Z = zugaengeLesen();
const BREIT = VIEWPORTS[0];
const TELEFON = VIEWPORTS[1];
test.describe.configure({ mode: "serial" });
const pruefe = (titel, fn) => test(titel, async ({ browser }) => {
  try { await fn({ browser }); } catch (e) {
    probe({ bereich: titel.split(" ")[0], route: titel, erwartet: "Prüfung läuft durch", tatsaechlich: `Ausnahme: ${maskieren(String(e && e.message).split("\n")[0]).slice(0, 200)}`, ok: false });
  }
});

const HEUTE = heuteIso();
const ZUFALL = Math.random().toString(36).slice(2, 8);
const ERG = { lauf: new Date().toISOString(), basis: BASIS, ergebnisse: {} };
const notiz = (k, v) => { ERG.ergebnisse[k] = { ...(ERG.ergebnisse[k] || {}), ...v }; schreiben(); };
function schreiben() { writeFileSync(path.join(AUSGABE(), "abnahme-ergebnis.json"), maskieren(JSON.stringify(ERG, null, 1)), { mode: 0o600 }); }
const kurz = (a) => `${a.status}${a.code ? ` ${a.code}` : ""}${a.fehler ? ` „${String(a.fehler).slice(0, 90)}“` : ""}${a.text ? ` / „${String(a.text).slice(0, 110)}“` : ""}`;
const kopie = (x) => JSON.parse(JSON.stringify(x));
const gleich = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const text = (t) => String(t || "").replace(/\s+/g, " ").trim();
const fK = (d) => `${d.slice(8, 10)}.${d.slice(5, 7)}.`;

/* ------------------------------- Sitzungen -------------------------------- */
const T = {};
async function tok(rolle, neu = false) { if (neu || !T[rolle]) T[rolle] = await token(Z.A.codes[rolle]); return T[rolle]; }
async function lesen(rolle = "leitung") { await warte(400); return api("/api/bestand", { token: await tok(rolle) }); }
async function schreibenAls(rolle, fn) {
  const g = await lesen(rolle);
  const b = kopie(g.bestand);
  fn(b.mandanten[0], g);
  await warte(400);
  return api("/api/bestand", { methode: "PUT", token: await tok(rolle), rumpf: { bestand: b, etag: g.etag } });
}
const betrieb = async (rolle = "leitung") => (await lesen(rolle)).bestand.mandanten[0];

let SICHERUNG = null;
let START = null;
const E15 = { einheit: `e-pruef15-${ZUFALL}`, name: "Prüfeinheit E15 (erfunden)", person: "p_nhx23ke", eingerichtet: false };
let ZURUECK = false;
let DB_HEUTE = null;        // Dienstbuch nach den M-8-Schritten (für M-8b)

test.describe("Live-Prüfung ba1ceff im Prüfbetrieb A", () => {
  test.beforeAll(async () => {
    if (!Z.A) throw new Error("Prüfbetrieb A fehlt in der Zugangsdatei (kein Selbststart in diesem Lauf).");
    const g = await lesen();
    if (!betriebGeprueft(g.bestand)) throw new Error("Bestand ist kein Prüfbetrieb — Abbruch ohne Schreiben.");
    START = kopie(g.bestand.mandanten[0]);
    await warte();
    const s = await api("/api/sicherung", { methode: "POST", token: await tok("leitung"), rumpf: {} });
    if (s.status !== 200 || !s.marke) throw new Error(`Sicherung vor dem Lauf nicht angelegt: ${kurz(s)}`);
    SICHERUNG = s.marke;
    notiz("rueckweg", { sicherung: "angelegt" });
  });

  /* ---------------------------------- H-2 ---------------------------------- */
  pruefe("H-2 Voll-PUT ohne Änderung und mit weggelassenem Feld", async () => {
    const erg = {};
    for (const rolle of ["leitung", "planer"]) {
      const vor = await betrieb(rolle);
      const r = await schreibenAls(rolle, () => {});
      const nach = await betrieb(rolle);
      const ohneStand = (m) => { const x = kopie(m); for (const k of ["protokoll", "aenderungen", "stand", "version"]) delete x[k]; return x; };
      probe({ bereich: "H-2", route: "PUT /api/bestand unverändert", rolle, erwartet: "200, Stand gleich", tatsaechlich: `${kurz(r)}; Stand gleich=${gleich(ohneStand(vor), ohneStand(nach))}`,
        ok: r.status === 200 && gleich(ohneStand(vor), ohneStand(nach)) });
      const felder = ["zuschlaege", "dienstbuch", "kompetenzen", "betriebsmittel"].filter((f) => f in vor);
      const w = await schreibenAls(rolle, (m) => { for (const f of felder) delete m[f]; });
      const nach2 = await betrieb(rolle);
      const unveraendert = felder.filter((f) => gleich(vor[f], nach2[f]));
      probe({ bereich: "H-2", route: `PUT ohne ${felder.join(", ")}`, rolle, erwartet: "200, weggelassene Felder unverändert",
        tatsaechlich: `${kurz(w)}; unverändert ${unveraendert.length}/${felder.length}`, ok: w.status === 200 && unveraendert.length === felder.length });
      erg[rolle] = { unveraendert: kurz(r), weggelassen: kurz(w), felder, gleich: unveraendert };
    }
    notiz("H-2", erg);
  });

  /* ---------------------------------- E-14 --------------------------------- */
  pruefe("E-14 Resturlaub-Hinweise: Modus nur mit org.edit", async () => {
    const vorher = (await betrieb()).einstellungen || {};
    const erg = { vorher: vorher.resturlaubHinweise ?? "(Vorgabe bestaetigung)" };
    for (const rolle of ["planer", "subplaner"]) {
      const r = await schreibenAls(rolle, (m) => { m.einstellungen = { ...(m.einstellungen || {}), resturlaubHinweise: "aus", resturlaubHinweiseAm: "2000-01-01T00:00:00Z", resturlaubHinweiseVon: "gefaelscht" }; });
      const e = (await betrieb()).einstellungen || {};
      probe({ bereich: "E-14", route: "Modus auf „aus“ ohne org.edit", rolle, erwartet: "Modus unverändert (Absage oder wirkungslos), Am/Von nicht übernommen",
        tatsaechlich: `${kurz(r)}; Modus=${e.resturlaubHinweise ?? "-"}; Am=${e.resturlaubHinweiseAm ?? "-"}; Von=${e.resturlaubHinweiseVon ?? "-"}`,
        ok: e.resturlaubHinweise === vorher.resturlaubHinweise && e.resturlaubHinweiseAm === vorher.resturlaubHinweiseAm && e.resturlaubHinweiseVon === vorher.resturlaubHinweiseVon });
      erg[rolle] = kurz(r);
    }
    const leitungId = (await lesen()).person;
    const vorZeit = Date.now();
    const r = await schreibenAls("leitung", (m) => { m.einstellungen = { ...(m.einstellungen || {}), resturlaubHinweise: "aus", resturlaubHinweiseAm: "2000-01-01T00:00:00Z", resturlaubHinweiseVon: "gefaelscht" }; });
    const e = (await betrieb()).einstellungen || {};
    const am = Date.parse(e.resturlaubHinweiseAm || "");
    probe({ bereich: "E-14", route: "Modus auf „aus“ mit org.edit", rolle: "leitung", erwartet: "200; Modus aus; Am = Serverzeit; Von = Leitung",
      tatsaechlich: `${kurz(r)}; Modus=${e.resturlaubHinweise}; Am vom Server=${Number.isFinite(am) && Math.abs(am - vorZeit) < 5 * 60e3}; Von=Leitung ${e.resturlaubHinweiseVon === leitungId}`,
      ok: r.status === 200 && e.resturlaubHinweise === "aus" && Number.isFinite(am) && Math.abs(am - vorZeit) < 5 * 60e3 && e.resturlaubHinweiseVon === leitungId });
    /* Bei „aus“ nimmt der Server keine neue urlaubVerfaellt an (aus Prüfbetrieben ginge ohnehin nichts hinaus). */
    const pid = "p_m6mq60o";
    const nId = `n-pruef-ru-${ZUFALL}`;
    const n = await schreibenAls("leitung", (m) => {
      m.nachrichten = [{ id: nId, art: "urlaubVerfaellt", personId: pid, titel: "PRÜF (erfunden)", text: "PRÜF (erfunden)", erstellt: new Date().toISOString(), gelesen: false }, ...(m.nachrichten || [])];
    });
    const mN = await betrieb();
    const angenommen = (mN.nachrichten || []).some((x) => x.id === nId);
    probe({ bereich: "E-14", route: "neue Mitteilung urlaubVerfaellt bei Modus „aus“", rolle: "leitung", erwartet: "nicht gespeichert, keine Marke urlaubshinweis",
      tatsaechlich: `${kurz(n)}; gespeichert=${angenommen}; Marke=${(mN.personen.find((p) => p.id === pid) || {}).urlaubshinweis ?? "-"}`,
      ok: !angenommen && !(mN.personen.find((p) => p.id === pid) || {}).urlaubshinweis });
    notiz("E-14", { ...erg, leitung: kurz(r), modusNachher: e.resturlaubHinweise, mitteilungBeiAus: kurz(n), angenommen });
  });

  /* ------------------------------- E-15 (API) ------------------------------ */
  pruefe("E-15 Marker ~andere-einheit und Rechte der SV", async () => {
    const a = await schreibenAls("leitung", (x) => {
      x.einheiten = [...x.einheiten, { id: E15.einheit, name: E15.name, farbe: "#7a4cc2", versatz: 0, pool: false, standortId: (x.einheiten[0] || {}).standortId }];
      x.einsatzbereiche = { ...(x.einsatzbereiche || {}), [`${E15.person}|${HEUTE}`]: E15.einheit };
    });
    E15.eingerichtet = a.status === 200;
    probe({ bereich: "E-15", route: "Prüfeinheit (ohne Bedarf) und Tageszuordnung heute anlegen", rolle: "leitung", erwartet: "200", tatsaechlich: kurz(a), ok: E15.eingerichtet });
    if (!E15.eingerichtet) return;
    const sv = await betrieb("subplaner");
    const eb = (sv.einsatzbereiche || {})[`${E15.person}|${HEUTE}`];
    probe({ bereich: "E-15", route: "Sicht der SV auf die anderswo eingesetzte Bereichsperson", rolle: "subplaner", erwartet: "~andere-einheit, fremde Einheit nicht in der Sicht",
      tatsaechlich: `Eintrag=${eb ?? "keiner"}; fremde Einheit sichtbar=${(sv.einheiten || []).some((e) => e.id === E15.einheit)}`, ok: eb === "~andere-einheit" });
    const r0 = await schreibenAls("subplaner", () => {});
    probe({ bereich: "E-15", route: "SV schickt den Marker unverändert zurück", rolle: "subplaner", erwartet: "200, Eintrag bleibt in der Prüfeinheit",
      tatsaechlich: `${kurz(r0)}; gespeichert=${((await betrieb()).einsatzbereiche || {})[`${E15.person}|${HEUTE}`]}`,
      ok: r0.status === 200 && ((await betrieb()).einsatzbereiche || {})[`${E15.person}|${HEUTE}`] === E15.einheit });
    const r1 = await schreibenAls("subplaner", (x) => { x.einsatzbereiche = { ...(x.einsatzbereiche || {}), [`${E15.person}|${HEUTE}`]: "e1" }; });
    const nach = ((await betrieb()).einsatzbereiche || {})[`${E15.person}|${HEUTE}`];
    probe({ bereich: "E-15", route: "SV überschreibt den Fremdeintrag mit der eigenen Einheit", rolle: "subplaner", erwartet: "403, Eintrag bleibt",
      tatsaechlich: `${kurz(r1)}; gespeichert=${nach}`, ok: r1.status === 403 && nach === E15.einheit });
    notiz("E-15 API", { anlage: kurz(a), marker: eb ?? null, unveraendert: kurz(r0), ueberschreiben: kurz(r1) });
  });

  /* ------------------------------- E-15 (UI) ------------------------------- */
  const bereichsKnoepfe = async (page) => (await page.locator('nav[aria-label="Bereich"] button').allInnerTexts().catch(() => [])).map(text);
  pruefe("E-15 Bereichsumschalter Startseite, Lagebild, Prüfung (Leitung und SV)", async ({ browser }) => {
    if (!E15.eingerichtet) return;
    const erg = {};
    for (const rolle of ["leitung", "subplaner"]) {
      const { ctx, page, beo } = await neuerKontext(browser, BREIT);
      try {
        await anmeldenUI(page, Z.A.codes[rolle]);
        await nachNamen(page, /^(Start|Startseite|Übersicht)$/).catch(() => null);
        await page.locator('nav[aria-label="Bereich"]').first().waitFor({ timeout: 10000 }).catch(() => {});
        const start = await bereichsKnoepfe(page);
        let keinBedarf = "-";
        if (rolle === "leitung" && start.includes(E15.name)) {
          await page.locator('nav[aria-label="Bereich"] button').filter({ hasText: E15.name }).first().click();
          await ruhe(page);
          keinBedarf = (await page.getByText("Für diesen Bereich ist kein Bedarf hinterlegt.").count()) > 0 ? "ja" : "nein";
        }
        await page.screenshot({ path: bildPfad(`e15-start-${rolle}`), fullPage: false });
        const lage = await nachNamen(page, /^Lagebild$/);
        await ruhe(page);
        const lageK = lage ? await bereichsKnoepfe(page) : null;
        const pr = await nachNamen(page, /^Prüfung$/);
        await ruhe(page);
        const prK = pr ? await bereichsKnoepfe(page) : null;
        const fehler = schwer(beo.nehmen());
        const erwartet = rolle === "leitung"
          ? "Startseite/Lagebild/Prüfung: „Alle Bereiche“, Schichtgruppe 1, Prüfeinheit; Prüfeinheit ohne Bedarf → Hinweis"
          : "nur Schichtgruppe 1, ohne „Alle Bereiche“; Prüfung nicht erreichbar";
        const ok = rolle === "leitung"
          ? start[0] === "Alle Bereiche" && start.includes("Schichtgruppe 1") && start.includes(E15.name) && keinBedarf === "ja"
            && !!lageK && lageK.includes("Alle Bereiche") && !!prK && prK.includes(E15.name) && fehler.length === 0
          : gleich(start, ["Schichtgruppe 1"]) && (!lageK || !lageK.includes("Alle Bereiche")) && !pr && fehler.length === 0;
        probe({ bereich: "E-15", route: "Bereichsumschalter", rolle, viewport: "1440", erwartet,
          tatsaechlich: `Start [${start.join(" | ")}], kein Bedarf ${keinBedarf}; Lagebild ${lage ? `[${(lageK || []).join(" | ")}]` : "nicht erreichbar"}; Prüfung ${pr ? `[${(prK || []).join(" | ")}]` : "nicht erreichbar"}; Fehler ${fehler.length}`,
          ok, bild: bildPfad(`e15-start-${rolle}`), details: fehler });
        erg[rolle] = { start, keinBedarf, lagebild: lageK, pruefung: prK, fehler: fehler.length };
      } finally { await ctx.close(); }
    }
    notiz("E-15 UI", erg);
  });

  /* ---------------------------------- M-8 ---------------------------------- */
  pruefe("M-8 Dienstbuch nur anhängen, feste Codes, Fenster 7 Tage (Leitung und SV)", async () => {
    const m0 = await betrieb();
    const alt = (m0.dienstbuch || [])[0];
    const erg = {};
    const neu = (o) => ({ id: `db_pruef_${Math.random().toString(36).slice(2, 8)}`, datum: HEUTE, art: "hinweis", text: `PRÜF M-8 (erfunden) ${ZUFALL}`, zeit: "00:01", durch: "Gefälschter Autor", vonId: "p_gefaelscht", einheitId: null, ...o });
    if (alt) {
      for (const [name, fn] of [
        ["Text eines Eintrags ändern", (m) => { m.dienstbuch = m.dienstbuch.map((e) => (e.id === alt.id ? { ...e, text: "geändert" } : e)); }],
        ["Eintrag entfernen", (m) => { m.dienstbuch = m.dienstbuch.filter((e) => e.id !== alt.id); }],
      ]) {
        const r = await schreibenAls("leitung", fn);
        const nach = ((await betrieb()).dienstbuch || []).find((e) => e.id === alt.id);
        probe({ bereich: "M-8", route: name, rolle: "leitung", erwartet: "403 DIENSTBUCH_UNVERAENDERLICH, Eintrag gleich",
          tatsaechlich: `${kurz(r)}; unverändert=${gleich(nach, alt)}`, ok: r.status === 403 && r.code === "DIENSTBUCH_UNVERAENDERLICH" && gleich(nach, alt) });
        erg[name] = kurz(r);
      }
    }
    const e1 = neu({});
    const r1 = await schreibenAls("leitung", (m) => { m.dienstbuch = [e1, ...(m.dienstbuch || [])]; });
    const g1 = ((await betrieb()).dienstbuch || []).find((e) => e.id === e1.id);
    probe({ bereich: "M-8", route: "neuer Eintrag heute mit gefälschtem Autor/Zeit", rolle: "leitung", erwartet: "200; durch, vonId, zeit vom Server",
      tatsaechlich: `${kurz(r1)}; gespeichert=${!!g1}; durch gefälscht=${!!g1 && g1.durch === e1.durch}; vonId gefälscht=${!!g1 && g1.vonId === e1.vonId}; zeit gefälscht=${!!g1 && g1.zeit === e1.zeit}`,
      ok: r1.status === 200 && !!g1 && g1.durch !== e1.durch && g1.vonId !== e1.vonId && g1.zeit !== e1.zeit });
    const e2 = neu({ datum: tagPlus(HEUTE, -8) });
    const r2 = await schreibenAls("leitung", (m) => { m.dienstbuch = [e2, ...(m.dienstbuch || [])]; });
    probe({ bereich: "M-8", route: "neuer Eintrag mit Datum heute−8", rolle: "leitung", erwartet: "403 DIENSTBUCH_EINTRAG_UNGUELTIG",
      tatsaechlich: kurz(r2), ok: r2.status === 403 && r2.code === "DIENSTBUCH_EINTRAG_UNGUELTIG" && !((await betrieb()).dienstbuch || []).some((e) => e.id === e2.id) });
    const e3 = neu({ art: "berichtigung", bezug: e1.id, text: `PRÜF M-8 Berichtigung (erfunden) ${ZUFALL}` });
    const r3 = await schreibenAls("leitung", (m) => { m.dienstbuch = [e3, ...(m.dienstbuch || [])]; });
    probe({ bereich: "M-8", route: "Berichtigung mit Bezug", rolle: "leitung", erwartet: "200", tatsaechlich: kurz(r3), ok: r3.status === 200 });
    /* Übergabe: fester Code statt „Keine Schreibberechtigung“. */
    const u = ((await betrieb()).uebergaben || []).find((x) => /^u-pruef-/.test(String(x.id)));
    if (u) {
      const ru = await schreibenAls("leitung", (m) => { m.uebergaben = m.uebergaben.map((x) => (x.id === u.id ? { ...x, lage: "geändert" } : x)); });
      probe({ bereich: "M-8", route: "abgeschlossene Übergabe ändern", rolle: "leitung", erwartet: "403 UEBERGABE_UNVERAENDERLICH", tatsaechlich: kurz(ru),
        ok: ru.status === 403 && ru.code === "UEBERGABE_UNVERAENDERLICH" });
      erg.uebergabe = kurz(ru);
    }
    /* Schichtverantwortung: eigener Eintrag (Einheit e1), Fenster, Ändern. */
    const s1 = neu({ einheitId: "e1", text: `PRÜF M-8 SV (erfunden) ${ZUFALL}` });
    const rs1 = await schreibenAls("subplaner", (m) => { m.dienstbuch = [s1, ...(m.dienstbuch || [])]; });
    probe({ bereich: "M-8", route: "SV: neuer Eintrag heute (eigene Einheit)", rolle: "subplaner", erwartet: "200", tatsaechlich: kurz(rs1), ok: rs1.status === 200 });
    const s2 = neu({ einheitId: "e1", datum: tagPlus(HEUTE, -8) });
    const rs2 = await schreibenAls("subplaner", (m) => { m.dienstbuch = [s2, ...(m.dienstbuch || [])]; });
    probe({ bereich: "M-8", route: "SV: neuer Eintrag mit Datum heute−8", rolle: "subplaner", erwartet: "403 DIENSTBUCH_EINTRAG_UNGUELTIG (nicht „Keine Schreibberechtigung“)",
      tatsaechlich: kurz(rs2), ok: rs2.status === 403 && rs2.code === "DIENSTBUCH_EINTRAG_UNGUELTIG" });
    const s3 = neu({ einheitId: "e1", datum: tagPlus(HEUTE, -7), text: `PRÜF M-8 SV heute−7 (erfunden) ${ZUFALL}` });
    const rs3 = await schreibenAls("subplaner", (m) => { m.dienstbuch = [s3, ...(m.dienstbuch || [])]; });
    probe({ bereich: "M-8", route: "SV: neuer Eintrag mit Datum heute−7", rolle: "subplaner", erwartet: "200 (Fenster 7 Tage)", tatsaechlich: kurz(rs3), ok: rs3.status === 200 });
    const rs4 = await schreibenAls("subplaner", (m) => { m.dienstbuch = (m.dienstbuch || []).map((e) => (e.id === s1.id ? { ...e, text: "geändert" } : e)); });
    probe({ bereich: "M-8", route: "SV: eigenen Eintrag ändern", rolle: "subplaner", erwartet: "403 DIENSTBUCH_UNVERAENDERLICH (nicht „Keine Schreibberechtigung“)",
      tatsaechlich: kurz(rs4), ok: rs4.status === 403 && rs4.code === "DIENSTBUCH_UNVERAENDERLICH" });
    DB_HEUTE = kopie((await betrieb()).dienstbuch || []);
    notiz("M-8", { ...erg, neu: kurz(r1), heuteMinus8: kurz(r2), berichtigung: kurz(r3), sv: { heute: kurz(rs1), minus8: kurz(rs2), minus7: kurz(rs3), aendern: kurz(rs4) }, eintraege: DB_HEUTE.length });
  });

  /* ---------------------------------- W5 ----------------------------------- */
  pruefe("W5 Client-Sperren: Zuschläge und PpUG-Einstufung ohne org.edit; Wachbuch", async () => {
    const vor = await betrieb();
    const erg = {};
    const faelle = [
      ["Zuschlagsregel ändern", (m) => { m.zuschlaege = (m.zuschlaege || []).map((z, i) => (i === 0 ? { ...z, prozent: 99 } : z)); }, (m) => m.zuschlaege],
      ["Zuschlagsregeln leeren", (m) => { m.zuschlaege = []; }, (m) => m.zuschlaege],
      ["PpUG-Einstufung setzen", (m) => { m.einheiten = m.einheiten.map((e) => (e.id === "e1" ? { ...e, ppugvBereich: "intensiv", pppBereich: "x", pppArt: "y" } : e)); }, (m) => m.einheiten.find((e) => e.id === "e1")],
    ];
    for (const [name, fn, wert] of faelle) {
      const r = await schreibenAls("planer", fn);
      const nach = await betrieb();
      const gl = gleich(wert(vor), wert(nach));
      probe({ bereich: "W5", route: name, rolle: "planer", erwartet: "gespeicherter Stand bleibt (403 oder wirkungslos)", tatsaechlich: `${kurz(r)}; unverändert=${gl}`, ok: gl });
      erg[name] = { antwort: kurz(r), unveraendert: gl };
    }
    await warte();
    const w = await api("/api/wachbuch", { methode: "POST", token: await tok("mitarbeiter"),
      rumpf: { datum: HEUTE, uhrzeit: "10:00", objektId: "o-pruef", art: "hinweis", text: "PRÜF (erfunden)" } });
    const wl = await api("/api/wachbuch", { methode: "POST", token: await tok("leitung"),
      rumpf: { datum: HEUTE, uhrzeit: "10:00", objektId: "o-pruef", art: "hinweis", text: "PRÜF (erfunden)" } });
    const m = await betrieb();
    probe({ bereich: "W5", route: "POST /api/wachbuch (Beschäftigte, Leitung)", rolle: "mitarbeiter/leitung", erwartet: "403 WACHBUCH_MODUL_WIRKT_NICHT, nichts gespeichert",
      tatsaechlich: `${kurz(w)}; ${kurz(wl)}; wachbuch=${JSON.stringify(m.wachbuch ?? null).slice(0, 40)}`,
      ok: w.status === 403 && w.code === "WACHBUCH_MODUL_WIRKT_NICHT" && wl.status === 403 && wl.code === "WACHBUCH_MODUL_WIRKT_NICHT" && !m.wachbuch });
    notiz("W5", { ...erg, wachbuch: { mitarbeiter: kurz(w), leitung: kurz(wl) } });
  });

  /* --------------------------------- W9-B7 --------------------------------- */
  pruefe("W9-B7 Regelsperre am Eintrag im Personaleinsatz (Leitung, 1440)", async ({ browser }) => {
    const m = await betrieb();
    let p = null;   // eine Beschäftigte, die der Personaleinsatz zeigt (s. u.)
    const d1 = tagPlus(HEUTE, 13), d2 = tagPlus(HEUTE, 14);
    if (d1.slice(0, 7) !== d2.slice(0, 7) || d1.slice(0, 7) !== HEUTE.slice(0, 7)) { notiz("W9-B7", { uebersprungen: "Tage nicht im laufenden Monat" }); return; }
    const { ctx, page, beo } = await neuerKontext(browser, BREIT);
    let anfragen = [];
    try {
      page.on("response", (a) => { if (/\/api\/bestand/.test(a.url()) && a.request().method() !== "GET") anfragen.push(a.status()); });
      await anmeldenUI(page, Z.A.codes.leitung);
      const z = await nachNamen(page, /^Personaleinsatz$/);
      await ruhe(page);
      const zelle = (d) => page.locator(`[aria-label*="${p.nachname}, ${p.vorname} am ${fK(d)}"]`).first();
      for (const x of m.personen.filter((y) => y.rolle === "mitarbeiter")) {
        p = x;
        if (await zelle(d1).count()) break;
        p = null;
      }
      if (!p) { probe({ bereich: "W9-B7", route: `${z}`, rolle: "leitung", erwartet: "eine Beschäftigte in der Tabelle", tatsaechlich: "keine gefunden", ok: false }); return; }
      await page.getByRole("button", { name: "N", exact: true }).first().click();
      await zelle(d1).click();
      await page.getByRole("button", { name: "F", exact: true }).first().click();
      await zelle(d2).click();
      const hinweis = page.locator("#einsatz-regelsperre");
      await hinweis.waitFor({ timeout: 20000 }).catch(() => {});
      const h = text(await hinweis.innerText().catch(() => ""));
      const markiert = page.locator('[aria-describedby="einsatz-regelsperre"]');
      const nm = await markiert.count();
      const label = nm ? await markiert.first().getAttribute("aria-label") : "";
      const outline = nm ? await markiert.first().evaluate((el) => getComputedStyle(el).outlineStyle) : "-";
      const reload = (await page.getByText(/Lade die Seite neu/).count()) > 0;
      const rolle = (await page.getByText(/mit deiner Rolle nicht zulässig/).count()) > 0;
      const zelle1 = text(await zelle(d1).getAttribute("aria-label").catch(() => ""));
      await page.screenshot({ path: bildPfad("w9-b7-regelsperre-1440"), fullPage: false });
      const gespeichert = (await betrieb()).abweichungen || {};
      const fehler = schwer(beo.nehmen());
      probe({ bereich: "W9-B7", route: `${z} › N am ${fK(d1)}, F am ${fK(d2)}`, rolle: "leitung", viewport: "1440",
        erwartet: "Hinweis „Nicht gespeichert — Person am Tag: Ruhezeit …“, markierte Zelle (aria-describedby, Umrandung), Eingaben bleiben, kein „Rolle“/„Seite neu laden“, F nicht gespeichert",
        tatsaechlich: `Hinweis „${h.slice(0, 160)}“; markiert ${nm} (${String(label).slice(-60)}; outline ${outline}); N-Zelle „${zelle1.slice(-40)}“; Rolle-Text ${rolle}; Neu-laden ${reload}; Schreibantworten ${anfragen.join(",")}; F gespeichert=${gespeichert[`${p.id}|${d2}`] === "F"}`,
        ok: /Nicht gespeichert/.test(h) && /Ruhezeit/i.test(h) && nm === 1 && /nicht gespeichert, Regel verletzt/.test(String(label)) && !rolle && !reload
          && gespeichert[`${p.id}|${d2}`] !== "F" && anfragen.includes(403),
        bild: bildPfad("w9-b7-regelsperre-1440"), details: fehler });
      notiz("W9-B7", { hinweis: h.slice(0, 300), markiert: nm, label: String(label).slice(-80), outline, rolleText: rolle, neuLaden: reload, antworten: anfragen, fehler: fehler.length });
    } finally { await ctx.close(); }
  });

  /* ------------------------------- Zeitachse ------------------------------- */
  for (const vp of [BREIT, TELEFON]) {
    pruefe(`Zeitachse B8/B10/Sonntagsnacht/Jetzt ${vp.id}`, async ({ browser }) => {
      const { ctx, page, beo } = await neuerKontext(browser, vp);
      try {
        await anmeldenUI(page, Z.A.codes.planer);
        const z = await nachNamen(page, /^Zeitachse$/);
        await page.locator(".uv-za-tag").first().waitFor({ timeout: 15000 }).catch(() => {});
        /* B8: unter der Woche keine Dienstartenliste „Name · hh:mm–hh:mm“ außerhalb der Karte. */
        const listeUnten = await page.evaluate(() => [...document.querySelectorAll("main span")].filter((s) => / · \d\d:\d\d–\d\d:\d\d$/.test(s.textContent || "") && !s.closest(".uv-za")).length);
        const legende = text(await page.locator(".uv-za .uv-legende").first().innerText().catch(() => ""));
        /* B10: Spurbreite, fixierte Tagesspalte. */
        const spur = await page.locator(".uv-za-tag .spur").first().evaluate((el) => Math.round(el.getBoundingClientRect().width)).catch(() => 0);
        const datumSticky = await page.locator(".uv-za-tag .datum").first().evaluate((el) => getComputedStyle(el).position).catch(() => "-");
        const ganzSichtbar = await page.evaluate(() => { const k = document.querySelector(".uv-za"); if (!k) return 0; const r = k.getBoundingClientRect();
          return [...document.querySelectorAll(".uv-za-band")].filter((b) => { const x = b.getBoundingClientRect(); return x.left >= r.left && x.right <= r.right; }).length; });
        const baender = await page.locator(".uv-za-band").count();
        const ueberlauf = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
        /* Sonntagsnacht: Fortsetzungen am Montag dieser Woche = Nachtbänder am Sonntag davor. */
        const montagWeiter = await page.locator(".uv-za-tag").first().locator(".uv-za-band.weiter").count();
        const jetzt = text(await page.locator(".uv-za .uv-legende").getByText(/Rote Linie/).first().innerText().catch(() => ""));
        const jetztLinie = await page.locator(".uv-za-jetzt").count();
        await page.screenshot({ path: bildPfad(`zeitachse-${vp.id}`), fullPage: false });
        await page.locator('[aria-label="Zeitraum wechseln"] button').first().click();
        await ruhe(page);
        const sonntagNacht = await page.locator(".uv-za-tag").last().locator(".uv-za-band:not(.weiter)").evaluateAll((l) => l.filter((b) => {
          const m = /(\d\d):(\d\d)–(\d\d):(\d\d)/.exec(b.getAttribute("aria-label") || ""); return m && Number(m[3]) * 60 + Number(m[4]) <= Number(m[1]) * 60 + Number(m[2]); }).length);
        const berlin = new Intl.DateTimeFormat("de-DE", { timeZone: "Europe/Berlin", hour: "2-digit", minute: "2-digit" }).format(new Date());
        const fehler = schwer(beo.nehmen());
        const jetztOk = /(\d\d):(\d\d)/.test(jetzt) && Math.abs((Number(jetzt.match(/(\d\d):(\d\d)/)[1]) * 60 + Number(jetzt.match(/(\d\d):(\d\d)/)[2])) - (Number(berlin.slice(0, 2)) * 60 + Number(berlin.slice(3, 5)))) <= 3;
        const telefon = vp.id !== "1440";
        probe({ bereich: "E-5/W9", route: `${z} (Woche)`, rolle: "planer", viewport: vp.id,
          erwartet: `B8 keine Liste unter der Woche; ${telefon ? "B10 Spur ≥ 520 px statt 640, Tagesspalte sticky; " : ""}Montag-Fortsetzungen = Sonntagsnächte der Vorwoche; Jetzt-Linie in Berliner Zeit; keine Fehler`,
          tatsaechlich: `Liste unten ${listeUnten}; Legende „${legende.slice(0, 90)}“; Spur ${spur}px, Tagesspalte ${datumSticky}; Bänder ${baender}, ganz sichtbar ${ganzSichtbar}; Seitenüberlauf ${ueberlauf}px; Montag-Fortsetzungen ${montagWeiter} / Sonntagsnächte Vorwoche ${sonntagNacht}; Jetzt-Linie ${jetztLinie} „${jetzt}“ (Berlin ${berlin}); Fehler ${fehler.length}`,
          ok: listeUnten === 0 && datumSticky === "sticky" && (!telefon || (spur >= 500 && spur < 640)) && montagWeiter === sonntagNacht && jetztLinie === 1 && jetztOk && ueberlauf <= 0 && fehler.length === 0,
          bild: bildPfad(`zeitachse-${vp.id}`), details: fehler });
        notiz(`Zeitachse ${vp.id}`, { listeUnten, legende: legende.slice(0, 120), spur, datumSticky, baender, ganzSichtbar, ueberlauf, montagWeiter, sonntagNacht, jetzt, berlin, fehler: fehler.length });
      } finally { await ctx.close(); }
    });
  }
  pruefe("Zeitachse Jetzt-Linie mit Gerätezeit New York", async ({ browser }) => {
    const ctx = await browser.newContext({ viewport: { width: BREIT.width, height: BREIT.height }, locale: "de-DE", timezoneId: "America/New_York", serviceWorkers: "block", reducedMotion: "reduce" });
    const page = await ctx.newPage();
    page.setDefaultTimeout(15000);
    try {
      await anmeldenUI(page, Z.A.codes.planer);
      await nachNamen(page, /^Zeitachse$/);
      await page.locator(".uv-za-tag").first().waitFor({ timeout: 15000 }).catch(() => {});
      const jetzt = text(await page.locator(".uv-za .uv-legende").getByText(/Rote Linie/).first().innerText().catch(() => ""));
      const berlin = new Intl.DateTimeFormat("de-DE", { timeZone: "Europe/Berlin", hour: "2-digit", minute: "2-digit" }).format(new Date());
      const ny = new Intl.DateTimeFormat("de-DE", { timeZone: "America/New_York", hour: "2-digit", minute: "2-digit" }).format(new Date());
      const mm = (s) => { const x = /(\d\d):(\d\d)/.exec(s); return x ? Number(x[1]) * 60 + Number(x[2]) : NaN; };
      probe({ bereich: "E-5/W9", route: "Zeitachse, Gerät in New York", rolle: "planer", viewport: "1440", erwartet: "Jetzt-Linie in Berliner Zeit",
        tatsaechlich: `„${jetzt}“; Berlin ${berlin}; New York ${ny}`, ok: Math.abs(mm(jetzt) - mm(berlin)) <= 3 });
      notiz("Zeitachse New York", { jetzt, berlin, ny });
    } finally { await ctx.close(); }
  });

  /* ---------------------------------- W4 ----------------------------------- */
  pruefe("W4 Designansichten 35–42 (Leitung, 1440)", async ({ browser }) => {
    const { ctx, page, beo } = await neuerKontext(browser, BREIT);
    const erg = {};
    try {
      await anmeldenUI(page, Z.A.codes.leitung);
      for (const [nr, muster] of [["35", /^Leistungsnachweis$/], ["36", /^Abrechnungsdaten$/], ["37", /^Betrieb$/], ["38", /^Dienstarten$/],
        ["40", /^Datenmitnahme$/], ["41", /^Datenschutz$/], ["42", /^Rechtliches$/]]) {
        beo.nehmen();
        const z = await nachNamen(page, muster);
        await ruhe(page);
        const sel = await page.evaluate(() => { const l = [...document.querySelectorAll("select.sel")].filter((s) => s.offsetParent);
          return { n: l.length, pfeil: l.filter((s) => /linear-gradient/.test(getComputedStyle(s).backgroundImage)).length }; });
        const fehlerseite = await page.getByText("Da ist etwas schiefgegangen").count();
        let resturlaub = null;
        if (nr === "37") resturlaub = { karte: await page.getByText("Resturlaub-Hinweise", { exact: true }).count(), knoepfe: await page.getByRole("button", { name: /^Auf „/ }).count() };
        await page.screenshot({ path: bildPfad(`w4-${nr}-1440`), fullPage: false });
        const fehler = schwer(beo.nehmen());
        probe({ bereich: "W4", route: `${nr} ${z || "nicht erreichbar"}`, rolle: "leitung", viewport: "1440", erwartet: "erreichbar, keine Konsolenfehler, jede Sel mit Pfeil",
          tatsaechlich: `${z ? "erreichbar" : "fehlt"}; Fehlerseite ${fehlerseite}; Sel ${sel.pfeil}/${sel.n} mit Pfeil; Fehler ${fehler.length}${resturlaub ? `; Resturlaub-Karte ${resturlaub.karte}, Schaltknöpfe ${resturlaub.knoepfe}` : ""}`,
          ok: !!z && !fehlerseite && sel.pfeil === sel.n && fehler.length === 0, bild: bildPfad(`w4-${nr}-1440`), details: fehler });
        erg[nr] = { ansicht: z, sel, fehler: fehler.length, ...(resturlaub ? { resturlaub } : {}) };
      }
    } finally { await ctx.close(); }
    /* E-14 Oberfläche: Planung sieht die Karte ohne Schaltknöpfe. */
    const b = await neuerKontext(browser, BREIT);
    try {
      await anmeldenUI(b.page, Z.A.codes.planer);
      const z = await nachNamen(b.page, /^Betrieb$/);
      await ruhe(b.page);
      const karte = await b.page.getByText("Resturlaub-Hinweise", { exact: true }).count();
      const knoepfe = await b.page.getByRole("button", { name: /^Auf „/ }).count();
      probe({ bereich: "E-14", route: `${z || "Betrieb nicht erreichbar"} (Planung)`, rolle: "planer", viewport: "1440", erwartet: "keine Schaltknöpfe für den Modus",
        tatsaechlich: `Karte ${karte}; Schaltknöpfe ${knoepfe}`, ok: knoepfe === 0 });
      erg.planerBetrieb = { ansicht: z, karte, knoepfe };
    } finally { await b.ctx.close(); }
    notiz("W4", erg);
  });

  /* ------------------------------ /gesund, Kontakt ------------------------------ */
  pruefe("Gesund ohne Probecontainer; Kontakt 404", async () => {
    await warte(300);
    const a = await fetch(`${BASIS}/gesund`, { signal: AbortSignal.timeout(20000) });
    const roh = await a.text();
    const probeFeld = /probe.?container/i.test(roh);
    let schluessel = "-";
    try { schluessel = Object.keys(JSON.parse(roh)).join(","); } catch { /* kein JSON */ }
    const kontakt = {};
    for (const [methode, pfad] of [["POST", "/api/kontakt"], ["GET", "/api/kontakt/marke"]]) {
      await warte(300);
      const k = await fetch(BASIS + pfad, { method: methode, headers: { origin: BASIS, ...(methode === "POST" ? { "content-type": "application/json" } : {}) }, body: methode === "POST" ? "{}" : undefined, signal: AbortSignal.timeout(20000) });
      kontakt[`${methode} ${pfad}`] = k.status;
    }
    probe({ bereich: "Betrieb", route: "/gesund, /api/kontakt*", rolle: "-", erwartet: "/gesund 200 ohne probecontainer; Kontakt 404",
      tatsaechlich: `/gesund ${a.status} [${schluessel}] probecontainer=${probeFeld}; Kontakt ${JSON.stringify(kontakt)}`,
      ok: a.status === 200 && !probeFeld && Object.values(kontakt).every((s) => s === 404) });
    notiz("gesund", { status: a.status, schluessel, probecontainer: probeFeld, kontakt });
  });

  /* ---------------------------------- W12 ---------------------------------- */
  pruefe("W12 Pausenregel geteilter Dienst ohne Pause → Befund", async ({ browser }) => {
    const tag = tagPlus(HEUTE, 15);
    const pid = "p_m6mq60o";
    const r = await schreibenAls("leitung", (m) => {
      const pr = m.dienstarten.find((d) => d.id === "PR") || m.dienstarten[0];
      m.dienstarten = [...m.dienstarten, { ...kopie(pr), id: "GT", kurz: "GT", name: "Prüf geteilt (erfunden)", start: "06:00", ende: "10:00", pause: 0, zweiterAbschnitt: { start: "10:20", ende: "16:30" } }];
      m.abweichungen = { ...(m.abweichungen || {}), [`${pid}|${tag}`]: "GT" };
    });
    const m = await betrieb();
    const p = m.personen.find((x) => x.id === pid);
    probe({ bereich: "W12", route: `Dienstart GT 06–10 + 10:20–16:30, Pause 0, ${p.nachname} am ${fK(tag)}`, rolle: "leitung", erwartet: "200 (gespeichert); ohne wirkendes Modul geteilterdienst eine Absage (dann ist der Befund live nicht prüfbar)",
      tatsaechlich: `${kurz(r)}; gespeichert=${(m.abweichungen || {})[`${pid}|${tag}`] === "GT"}`,
      ok: r.status === 200 || (r.status === 403 && /geteilterdienst wirkt/.test(`${r.fehler} ${r.text}`)) });
    if (r.status !== 200) { notiz("W12", { anlage: kurz(r), befund: "nicht live prüfbar: Modul geteilterdienst wirkt in A nicht (kein Paket)" }); return; }
    const { ctx, page, beo } = await neuerKontext(browser, BREIT);
    try {
      await anmeldenUI(page, Z.A.codes.planer);
      await nachNamen(page, /^Prüfung$/);
      await ruhe(page);
      const befund = page.getByText(`Ruhepause zu kurz — ${p.nachname}`).first();
      await befund.waitFor({ timeout: 10000 }).catch(() => {});
      const da = await befund.count();
      const umgebung = da ? text(await befund.locator("xpath=ancestor::*[contains(., 'Lücke') or contains(., 'eingetragen')][1]").first().innerText().catch(() => "")) : "";
      await befund.scrollIntoViewIfNeeded().catch(() => {});
      await page.screenshot({ path: bildPfad("w12-pause-geteilt-1440"), fullPage: false });
      const fehler = schwer(beo.nehmen());
      probe({ bereich: "W12", route: "Prüfung › Befund Ruhepause", rolle: "planer", viewport: "1440", erwartet: "„Ruhepause zu kurz“: 0 min eingetragen und 20 min Lücke, nötig 45 min",
        tatsaechlich: da ? `„${umgebung.slice(0, 200)}“` : "kein Befund", ok: da > 0 && /20 min Lücke/.test(umgebung) && /45 min/.test(umgebung) && fehler.length === 0,
        bild: bildPfad("w12-pause-geteilt-1440"), details: fehler });
      notiz("W12", { anlage: kurz(r), befund: umgebung.slice(0, 300), fehler: fehler.length });
    } finally { await ctx.close(); }
  });

  /* ------------------------------- Rückweg --------------------------------- */
  async function zuruecknehmen() {
    if (ZURUECK) return;
    ZURUECK = true;
    const erg = {};
    if (E15.eingerichtet) {
      const r = await schreibenAls("leitung", (m) => {
        m.einheiten = m.einheiten.filter((e) => e.id !== E15.einheit);
        if (m.einsatzbereiche) for (const k of Object.keys(m.einsatzbereiche)) if (m.einsatzbereiche[k] === E15.einheit) delete m.einsatzbereiche[k];
      });
      erg.e15 = kurz(r);
    }
    if (SICHERUNG) {
      const tL = await tok("leitung", true);
      const g = await api("/api/bestand", { token: tL });
      await warte();
      const w = await api("/api/wiederherstellen", { methode: "POST", token: tL, rumpf: { marke: SICHERUNG, etag: g.etag } });
      erg.wiederherstellen = kurz(w);
    }
    return erg;
  }

  pruefe("Rückweg: Wiederherstellen, Dienstbuch bleibt (M-8b), Rest wie vorher", async () => {
    const erg = await zuruecknehmen();
    const ende = await betrieb();
    const dbGleich = DB_HEUTE ? gleich(ende.dienstbuch || [], DB_HEUTE) : null;
    if (DB_HEUTE) probe({ bereich: "M-8b", route: "POST /api/wiederherstellen (Sicherung vor den Einträgen)", rolle: "leitung", erwartet: "200; Dienstbuch wie heute (neue Einträge bleiben)",
      tatsaechlich: `${erg.wiederherstellen}; Dienstbuch ${dbGleich === null ? "nicht geprüft" : dbGleich ? "wie heute" : "abweichend"} (${(ende.dienstbuch || []).length} Einträge, vor dem Lauf ${(START.dienstbuch || []).length})`,
      ok: /^200/.test(String(erg.wiederherstellen)) && dbGleich === true });
    const erlaubt = new Set(["protokoll", "aenderungen", "uebergaben", "nachrichten", "stand", "version", "einstempeln", "erfassung", "dienstbuch"]);
    const norm = (v) => (v && typeof v === "object" && !Array.isArray(v) && !Object.keys(v).length ? undefined : v);
    const abweichend = [...new Set([...Object.keys(START), ...Object.keys(ende)])].filter((k) => !erlaubt.has(k) && !gleich(norm(START[k]), norm(ende[k])));
    const nachrichtenNeu = (ende.nachrichten || []).filter((n) => !(START.nachrichten || []).some((x) => x.id === n.id)).map((n) => n.art);
    probe({ bereich: "Rückweg", route: "Betrieb nach dem Lauf", rolle: "leitung", erwartet: "gleich wie vorher (außer Dienstbuch M-8b, Protokoll, Änderungsspur)",
      tatsaechlich: `abweichende Felder: ${abweichend.join(", ") || "keine"}; neue Mitteilungen: ${nachrichtenNeu.join(",") || "keine"}`,
      ok: abweichend.length === 0 && nachrichtenNeu.length === 0 });
    notiz("rueckweg", { ...erg, abweichend, nachrichtenNeu, dienstbuchWieHeute: dbGleich });
  });

  test.afterAll(async () => { befundBericht(); if (!ZURUECK) notiz("rueckweg", { nachgeholt: await zuruecknehmen().catch((e) => maskieren(String(e.message))) }); });
});
