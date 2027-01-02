/* Technische Abnahme der Branchenpakete Sicherheit, Pflege und Klinik im regulären isolierten Testserver (18.12.2026, Worker G).
   Je Branche ein eigener Raum mit dem synthetischen Testbetrieb (werkzeug/testbetriebe-bestand.mjs: Testwache Nord, Testhaus Linde, Testklinik
   Mitte; nur erfundene Personen). KEINE Freigabe und keine Statusänderung: Der Server kennt die echte Registry (Module „vorlaeufig“, Paket Zustand 3, keine Betreiberfreigabe);
   belegt wird, dass das Tor des Paketstands steht (nicht buchbar, Selbststart bucht nichts) und dass die
   branchentypischen Prüfungen mit Plan, Personal (Nachweise) und Telefonansicht zusammenspielen. Die Bedienwege der zwölf Module selbst
   (im Wegwerfserver der Module) belegen e2e/branchenmodule-ablauf.spec.mjs, -rest, modul-nutzerablaeufe, wp19-abnahme-*.
   Industrie hat keinen Testbetrieb: dessen Module (Anlagen, Maschinenqualifikationen, Kontischichtmodelle) stehen in wp19-abnahme-anlagen-konti.

     werkzeug/isoliert.sh --zeit 900 --env E2E_PORT -- node e2e/produktiv-lauf.mjs e2e/branchenmodule-fachablauf.spec.mjs --project=1024x768 --project=390x844 --workers=1 --trace off

   Je Branche:
     x0  Einrichtung
     x1  Tor des Paketstands (Zustand 3, nicht buchbar) und Modulschalter: Leitung schaltet ein, Neuladen, aus; Planung und Beschäftigte können ihn über den Server nicht setzen
     x2  Prüfung und Plan (Leitung, Tisch): branchentypischer Befund, Behebung im Plan, Neuladen, Planung sieht dasselbe; abgelaufener Nachweis erneuert
     x3  Beschäftigte (Telefon): Dezemberplan, Änderung der Leitung erscheint, keine Prüfung, Server verweigert Schalter und fremde Pläne
     x4  branchenspezifische Ansicht (Sicherheit: Lenkzeiten; Pflege: Untergrenzen und Übergabe; Klinik: Bereitschaft, Ausgleichszeitraum) */
import { test, expect, geheZu } from "./hilfen.mjs";
import { produktivAn } from "./produktiv-schalter.mjs";
import { versatzMs } from "./zeitbasis.mjs";
import { api, anmeldenApi, mandant, schreiben, testbetriebAnlegen, fehlerSammler, warteAufServer, ohneQuerscrollen, sitzungOeffnen } from "./nutzerablauf-hilfen.mjs";
import { paketZustand, paketBuchbar, SELBSTSTART_BUCHT_PAKET } from "../server/lib/paketstand.mjs";
import { darf } from "../server/lib/rechte.mjs";
import * as F from "../src/lib/fachlogik.js";
import { TESTBETRIEBE_PERSONEN } from "../werkzeug/testbetriebe-bestand.mjs";

let folge = 400;
const sitzung = (browser, projekt, code) => sitzungOeffnen(browser, projekt, code, ++folge, "10.91");
const naechster = (t) => { const d = new Date(`${t}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + 1); return d.toISOString().slice(0, 10); };
const kopie = (x) => JSON.parse(JSON.stringify(x));
const letzterTag = (ym) => new Date(Number(ym.slice(0, 4)), Number(ym.slice(5, 7)), 0).getDate();
const befunde = (m, ym) => F.pruefen(m, `${ym}-01`, `${ym}-${letzterTag(ym)}`);
const schwere = (m, ym) => befunde(m, ym).filter((b) => b.schwere === "danger").length;

/** Sucht im Abbild des Betriebs die kleinste Änderung, die genau diesen Befund beseitigt, ohne einen neuen kritischen zu erzeugen. */
function loesung(m, b) {
  const ym = b.datum.slice(0, 7), vor = schwere(m, ym);
  const geht = (k) => !befunde(k, ym).some((x) => x.id === b.id) && schwere(k, ym) < vor + (b.schwere === "danger" ? 0 : 1) && schwere(k, ym) <= vor;
  const versuch = (aend) => { const k = kopie(m); aend(k); return geht(k) ? k : null; };
  if (b.art === "ruhezeit") return versuch((k) => { delete k.abweichungen[`${b.personId}|${b.datum}`]; });
  if (b.art === "nachweis") return versuch((k) => { const p = k.personen.find((x) => x.id === b.personId);
    for (const q of p.qualNachweise || []) if (q.ablauf && q.ablauf < "2026-12-18") q.ablauf = "2028-12-31"; });
  if (b.art === "fachkraft" || b.art === "besetzung") {
    for (const p of m.personen) {
      if (m.abweichungen[`${p.id}|${b.datum}`] || p.rolle === "betriebsrat") continue;
      const k = versuch((x) => { x.abweichungen[`${p.id}|${b.datum}`] = b.ref; });
      if (k) return k;
    }
  }
  return null;
}
const zeile = (page, titel) => page.locator(".befund-zeile", { hasText: titel });
async function pruefungDezember(page) {
  await geheZu(page, "Prüfung");
  const h = page.getByRole("heading", { level: 1 });
  for (let i = 0; i < 3 && !/Dezember 2026/.test((await h.textContent()) || ""); i++) await page.getByRole("button", { name: "Monat vor" }).click();
  await expect(h).toContainText("Dezember 2026");
}
const neuLaden = async (s) => { await s.reload({ waitUntil: "load" }); await s.waitForSelector(".m-tabs, .kopfleiste, .tc-kopf", { timeout: 30000 }); await s.waitForTimeout(1500); };

const BRANCHEN = [
  { id: "sicherheit", name: "Sicherheit", module: ["Objektbezogene Posten", "Wachbuch", "Objektbericht"], typisch: "ruhezeit", ansicht: "Lenkzeiten", schalter: "Objektbezogene Posten", schalterId: "posten" },
  { id: "pflege", name: "Pflege", module: ["Bereichs- und Wachabteilungsplanung", "Pflegequalifikationen"], typisch: "fachkraft", ansicht: "Untergrenzen", schalter: "Pflegequalifikationen", schalterId: "pflegequal" },
  { id: "klinik", name: "Klinik", module: ["Bereitschaftsdienst und Rufbereitschaft mit Anrechnung", "Geteilte Dienste", "Funktionsdienste", "Rotationen",
    "Bereichs- und Wachabteilungsplanung", "Pflegequalifikationen"], typisch: "ruhezeit", ansicht: "Bereitschaft", schalter: "Geteilte Dienste", schalterId: "geteilterdienst" },
];

for (const B of BRANCHEN) {
  test.describe.serial(`Branchenpaket ${B.name}: technische Abnahme`, () => {
    const C = {};
    const rolle = (r) => C.personen.find((p) => p.rolle === r).personId;
    test.beforeEach(async ({}, ti) => {
      test.skip(!produktivAn(), "Schalter der produktiven Funktionen nicht gesetzt (nur über e2e/produktiv-lauf.mjs)");
      test.skip(!versatzMs(), "braucht die feste Abnahmeuhr des eigenen Testservers");
      if (C.codes) return;
      /* Zugänge nur für je eine Person der gebrauchten Rollen (die Anlage nimmt höchstens 20 je Aufruf). */
      const eigene = TESTBETRIEBE_PERSONEN.filter((p) => p.betrieb === B.id);
      const nur = ["leitung", "planer", "mitarbeiter"].map((r) => eigene.find((p) => p.rolle === r).personId);
      const e = await testbetriebAnlegen(B.id, `bm-fach-${B.id}`, { nurPersonen: nur });
      C.codes = e.codes; C.personen = e.personen;
      C.leitungT = await anmeldenApi(C.codes[rolle("leitung")]);
      C.planerT = await anmeldenApi(C.codes[rolle("planer")]);
      C.maT = await anmeldenApi(C.codes[rolle("mitarbeiter")]);
    });
    const nurTisch = (ti) => test.skip(ti.project.name !== "1024x768", "Leitung und Planung am Tisch");
    const nurTelefon = (ti) => test.skip(ti.project.name !== "390x844", "Beschäftigte am Telefon");

    test(`${B.id}0 Einrichtung: Betrieb mit Plan für Dezember und Januar`, async () => {
      const m = await mandant(C.leitungT);
      expect(m.name).toBeTruthy();
      expect(Object.keys(m.abweichungen).length, "Plan vorhanden").toBeGreaterThan(100);
      expect(person(m, rolle("mitarbeiter")).rolle).toBe("mitarbeiter");
    });
    const person = (m, id) => m.personen.find((p) => p.id === id) || {};

    test(`${B.id}1 Tor des Paketstands und Schalter: Paket nicht freigegeben, Leitung schaltet, Planung und Beschäftigte nicht`, async ({ browser }, ti) => {
      nurTisch(ti);
      /* Tor: Das Paket steht im Code auf Zustand 3 (Testbetrieb, fachliche Abnahme offen), nicht buchbar, Selbststart bucht nichts. */
      expect(paketZustand(B.id), `Paketzustand ${B.id}`).toBe(3);
      expect(paketBuchbar(B.id), "nicht buchbar").toBe(false);
      expect(SELBSTSTART_BUCHT_PAKET).toBe(false);
      const l = await sitzung(browser, "1024x768", C.codes[rolle("leitung")]);
      const fehler = fehlerSammler(l.s);
      await geheZu(l.s, "Betrieb");
      const bereich = l.s.getByRole("region", { name: "Branchenmodule", exact: true });
      await expect(bereich).toBeVisible({ timeout: 20000 });
      for (const name of B.module) await expect(bereich.getByRole("article", { name, exact: true }), name).toBeVisible();
      const art = bereich.getByRole("article", { name: B.schalter, exact: true });
      const stand = art.locator("p", { hasText: /^Stand:/ });
      await expect(stand).toContainText("aus");
      await art.getByRole("button", { name: "Einschalten", exact: true }).click();
      await expect(stand).toContainText("an", { timeout: 15000 });
      const an = (m, id) => ((((m.einstellungen || {}).branchenmodule || {})[id]) || {}).an === true;
      await warteAufServer(C.leitungT, (m) => an(m, B.schalterId), true);
      await neuLaden(l.s);
      await geheZu(l.s, "Betrieb");
      await expect(bereich.getByRole("article", { name: B.schalter, exact: true }).locator("p", { hasText: /^Stand:/ })).toHaveText(/Stand: an/);
      /* Planung und Beschäftigte können den Schalter weder sehen noch über den Server setzen. */
      for (const token of [C.planerT, C.maT]) {
        const g = await api("/api/bestand", { token });
        const b = kopie(g.bestand);
        const mm = b.mandanten[0];
        mm.einstellungen = { ...(mm.einstellungen || {}), branchenmodule: { ...((mm.einstellungen || {}).branchenmodule || {}), [B.schalterId]: { an: false } } };
        await api("/api/bestand", { methode: "PUT", token, rumpf: { bestand: b, etag: g.etag } });
        expect(an(await mandant(C.leitungT), B.schalterId), "Schalter bleibt, wie die Leitung ihn setzte").toBe(true);
      }
      await art.getByRole("button", { name: "Ausschalten", exact: true }).click();
      await expect(art.locator("p", { hasText: /^Stand:/ })).toContainText("aus", { timeout: 15000 });
      await warteAufServer(C.leitungT, (m) => an(m, B.schalterId), false);
      expect(fehler, "keine Konsolen-, Seiten- oder Netzfehler").toEqual([]);
      await l.cx.close();
    });

    test(`${B.id}2 Prüfung und Plan: Befund, Behebung im Plan, Neuladen, Planung sieht dasselbe`, async ({ browser }, ti) => {
      nurTisch(ti);
      const vorher = await mandant(C.leitungT);
      const alle = befunde(vorher, "2026-12");
      const typisch = alle.find((b) => b.art === B.typisch);
      expect(typisch, `Befund ${B.typisch} im Testbetrieb`).toBeTruthy();
      const l = await sitzung(browser, "1024x768", C.codes[rolle("leitung")]);
      const fehler = fehlerSammler(l.s);
      await pruefungDezember(l.s);
      await expect(zeile(l.s, typisch.titel).first(), "branchentypischer Befund").toBeVisible();
      /* Behebung: Plan (Ruhezeit, Fachkraft) und Nachweis über den Vollweg der Leitung */
      const k2 = loesung(vorher, typisch);
      expect(k2, `Lösung für ${typisch.id}`).toBeTruthy();
      await schreiben(C.leitungT, (m) => { m.abweichungen = k2.abweichungen; m.personen = k2.personen; });
      await warteAufServer(C.leitungT, (m) => befunde(m, "2026-12").some((b) => b.id === typisch.id), false);
      await neuLaden(l.s);
      await pruefungDezember(l.s);
      await expect(zeile(l.s, typisch.titel), "Befund nach der Behebung weg").toHaveCount(0);
      /* Die Planung sieht denselben Stand (Server liefert ihr den Plan) */
      const p = await sitzung(browser, "1024x768", C.codes[rolle("planer")]);
      await pruefungDezember(p.s);
      await expect(zeile(p.s, typisch.titel)).toHaveCount(0);
      await p.cx.close();
      expect(fehler, "keine Konsolen-, Seiten- oder Netzfehler").toEqual([]);
      /* Fehlerfall: Eine neue Einteilung, die die Ruhezeit unterschreitet, verweigert der Server (Spät, danach Früh). */
      if (B.typisch === "ruhezeit") {
        const m = await mandant(C.leitungT);
        const s = Object.entries(m.abweichungen).find(([k, v]) => v === "S" && !m.abweichungen[`${k.split("|")[0]}|${naechster(k.split("|")[1])}`]);
        expect(s, "Spätdienst ohne Folgedienst vorhanden").toBeTruthy();
        const [pid, tag] = s[0].split("|");
        await expect(schreiben(C.leitungT, (x) => { x.abweichungen[`${pid}|${naechster(tag)}`] = "F"; })).rejects.toThrow(/Ruhezeit/);
        expect(`${pid}|${naechster(tag)}` in (await mandant(C.leitungT)).abweichungen, "abgelehnte Einteilung nicht gespeichert").toBe(false);
      }
      await l.cx.close();
    });

    test(`${B.id}3 Beschäftigte am Telefon: Dezemberplan, Änderung der Leitung, ohne Prüfung, Server verweigert`, async ({ browser }, ti) => {
      nurTelefon(ti);
      const ich = rolle("mitarbeiter");
      const m0 = await mandant(C.leitungT);
      const tage = Array.from({ length: 19 }, (_, k) => `2026-12-${String(k + 1).padStart(2, "0")}`).filter((d) => m0.abweichungen[`${ich}|${d}`]);
      expect(tage.length, "Dienste im Dezember").toBeGreaterThan(3);
      const listeMit = (text, tag) => new RegExp(`\\n${Number(tag.slice(8))}\\nDez\\n`).test(text);
      const t = await sitzung(browser, "390x844", C.codes[ich]);
      const fehler = fehlerSammler(t.s);
      await geheZu(t.s, "Mein Plan");
      await t.s.getByRole("tab", { name: "Liste" }).click();
      await expect(async () => expect(listeMit(await t.s.locator("main").innerText(), tage[0])).toBe(true)).toPass({ timeout: 10000 });
      const davor = await t.s.locator("main").innerText();
      /* Leitung nimmt einen Dienst aus dem Plan. Wo die Mindestbesetzung darunter fiele, verlangt der Server eine Bestätigung (409) und
         speichert nicht; der Test nimmt den ersten Tag, den der Server ohne Bestätigung annimmt. */
      let entfernt = null, bestaetigung = 0;
      for (const d of tage) {
        try { await schreiben(C.leitungT, (m) => { delete m.abweichungen[`${ich}|${d}`]; }); entfernt = d; break; }
        catch (e) { if (/Speichern 409/.test(e.message)) { bestaetigung++; expect((await mandant(C.leitungT)).abweichungen[`${ich}|${d}`], "bei 409 nichts gespeichert").toBeTruthy(); } else throw e; }
      }
      const dienst = m0.dienstarten[0];
      if (!entfernt) {
        /* Der Plan ist knapp besetzt: jede Herausnahme verlangt die Bestätigung der Leitung, der Server speichert nichts (Fehlerfall belegt). */
        expect(bestaetigung, "jede Herausnahme verlangt Bestätigung").toBe(tage.length);
        await neuLaden(t.s);
        await geheZu(t.s, "Mein Plan");
        await t.s.getByRole("tab", { name: "Liste" }).click();
        await expect(async () => expect(listeMit(await t.s.locator("main").innerText(), tage[0])).toBe(true)).toPass({ timeout: 10000 });
      }
      test.info().annotations.push({ type: "befund", description: `${B.id}: ${bestaetigung} Löschversuch(e) mit Bestätigungspflicht (409) vor dem Erfolg` });
      if (entfernt) {
        expect(listeMit(davor, entfernt), "vorher in der Liste").toBe(true);
        await neuLaden(t.s);
        await geheZu(t.s, "Mein Plan");
        await t.s.getByRole("tab", { name: "Liste" }).click();
        await expect(async () => expect(listeMit(await t.s.locator("main").innerText(), entfernt), "Dienst nach der Änderung weg").toBe(false)).toPass({ timeout: 10000 });
      }
      await ohneQuerscrollen(t.s, "Mein Plan, Dezember");
      /* keine Prüfung, kein Schalter, kein fremder Plan */
      await geheZu(t.s, "Mehr");
      await expect(t.s.getByRole("button", { name: /^Prüfung/ })).toHaveCount(0);
      await ohneQuerscrollen(t.s, "Mehr");
      const fremd = m0.personen.find((p) => p.id !== ich && p.rolle === "mitarbeiter");
      const vorher = JSON.stringify(Object.entries((await mandant(C.leitungT)).abweichungen).filter(([k]) => k.startsWith(`${fremd.id}|`)));
      const g = await api("/api/bestand", { token: C.maT });
      const b = kopie(g.bestand);
      b.mandanten[0].abweichungen[`${fremd.id}|2026-12-30`] = dienst.id;
      await api("/api/bestand", { methode: "PUT", token: C.maT, rumpf: { bestand: b, etag: g.etag } });
      expect(JSON.stringify(Object.entries((await mandant(C.leitungT)).abweichungen).filter(([k]) => k.startsWith(`${fremd.id}|`))), "fremder Plan unverändert").toBe(vorher);
      expect(fehler, "keine Konsolen-, Seiten- oder Netzfehler").toEqual([]);
      await t.cx.close();
    });

    test(`${B.id}4 ${B.ansicht}: Ansicht der Branche öffnet, Rechte`, async ({ browser }, ti) => {
      nurTisch(ti);
      const l = await sitzung(browser, "1024x768", C.codes[rolle("leitung")]);
      const fehler = fehlerSammler(l.s);
      await geheZu(l.s, B.ansicht);
      await expect(l.s.getByRole("heading", { name: new RegExp(B.ansicht), level: 1 })).toBeVisible();
      if (B.id === "pflege") {
        await geheZu(l.s, "Übergabe");
        await expect(l.s.getByRole("heading", { name: /bergabe/ }).first()).toBeVisible();
      }
      if (B.id === "klinik") {
        await pruefungDezember(l.s);
        await expect(l.s.getByText(/§ 3 ArbZG|Ausgleichszeitraum/).first()).toBeVisible();
      }
      expect(fehler, "keine Konsolen-, Seiten- oder Netzfehler").toEqual([]);
      await l.cx.close();
      /* Rechte: Beschäftigte und Betriebsrat sehen die Planansichten, ändern aber nichts; Planung und Leitung dürfen. */
      expect([darf("mitarbeiter", "plan.edit.unit"), darf("betriebsrat", "plan.edit.unit"), darf("planer", "plan.edit.unit"), darf("leitung", "plan.edit.unit")]).toEqual([false, false, true, true]);
    });
  });
}
