/* L-03: Stapeleinladung in der Oberfläche der Leitung (CENTRIC_EINLADUNG_STAPEL), mit Anmeldung, auf dem Wegwerfserver (Loopback) mit erfundenen
   Testkonten und der lokalen Mail-Attrappe (nichts verlässt den Rechner). Die Server-Abläufe belegt e2e/schalterfunktionen-nachweis.spec.mjs (F3, API);
   hier die Bedienung: Vorschau (Stand je Person), Auswahl und Zurück, Senden mit Bestätigung, Fehlerübersicht („adresse-unbestaetigt“,
   „keine-adresse“), Wiederholen, Abbrechen — in 1024x768 und am Telefon 390x844 ohne waagrechtes Scrollen.

   Nur über e2e/schalterfunktionen-lauf.mjs unter werkzeug/isoliert.sh:
     werkzeug/isoliert.sh --zeit 1200 --env E2E_PORT -- node e2e/schalterfunktionen-lauf.mjs e2e/stapel-oberflaeche.spec.mjs --workers=1 --trace off
   zeit-ok: Raumname und Wartezeiten nutzen die Wanduhr (Takt des Servers). */
import { test, expect, geheZu } from "./hilfen.mjs";
import { BETREIBER_VAR } from "./umgebung.mjs";
import { produktivAn } from "./produktiv-schalter.mjs";
import { versatzMs } from "./zeitbasis.mjs";
import { api, anmeldenApi, mandant, fehlerSammler, ohneQuerscrollen, sitzungOeffnen } from "./nutzerablauf-hilfen.mjs";
import { testbetriebBestand, TESTBETRIEBE_PERSONEN } from "../werkzeug/testbetriebe-bestand.mjs";
import { mailsAn, mailAn } from "./registrierung-postfach.mjs";

const POSTFACH = process.env.E2E_POSTFACH || "";
const AN = process.env.E2E_SCHALTERFUNKTIONEN === "ja" && !!POSTFACH && process.env.CENTRIC_EINLADUNG_STAPEL === "true";
const LEITUNG = "le-p01", PLANUNG = "le-p02", SCHICHT = "le-p03", A = "le-p05", B = "le-p06";
let rn = 0;
let folge = 100;

async function raumAnlegen(praefix, { aendern, zugang } = {}) {
  const bcode = process.env[BETREIBER_VAR];
  if (!bcode) throw new Error("Kein Betreibercode (global-setup.mjs gelaufen?)");
  const bt = await anmeldenApi(bcode);
  const raum = `${praefix}-${Date.now().toString(36)}${++rn}`;      // zeit-ok: nur eindeutiger Raumname
  const inhalt = testbetriebBestand({ betriebe: ["laden"] });
  if (aendern) aendern(inhalt.mandanten[0]);
  const a = await api("/api/bestand-anlegen", { methode: "POST", token: bt, rumpf: { bestand: raum, inhalt } });
  if (a.status !== 200) throw new Error(`Raum ${praefix}: ${a.status} ${a.fehler || ""}`);
  const personen = TESTBETRIEBE_PERSONEN.filter((p) => p.betrieb === "laden" && (!zugang || zugang.includes(p.personId)));
  const z = await api("/api/zugaenge", { methode: "POST", token: bt, rumpf: { bestand: raum, eintraege: personen.map((p) => ({ rolle: p.rolle, personId: p.personId, name: inhalt.mandanten[0].name })) } });
  if (z.status !== 200) throw new Error(`Zugänge: ${z.status} ${z.fehler || ""}`);
  const codes = {}, token = {};
  personen.forEach((p, i) => { codes[p.personId] = z.zugaenge[i].code; });
  for (const id of Object.keys(codes)) token[id] = await anmeldenApi(codes[id]);
  return { raum, codes, token, bt };
}

test.describe.configure({ timeout: 600000 });
test.beforeEach(() => {
  test.skip(!AN, "nur über e2e/schalterfunktionen-lauf.mjs (Schalter an, lokaler Mailweg)");
  test.skip(!produktivAn(), "Schalter der produktiven Funktionen nicht gesetzt");
  test.skip(!versatzMs(), "braucht die feste Abnahmeuhr des eigenen Testservers");
});

test("L-03 Stapeleinladung: Vorschau, Auswahl, Senden, Fehlerübersicht, Wiederholen, Abbrechen", async ({ browser }, testInfo) => {
  const projekt = testInfo.project.name;
  const r = await raumAnlegen(`stapelui${projekt.slice(0, 3)}`, { zugang: [LEITUNG, A, SCHICHT],
    /* Die Adresse von A ist je Lauf eigen (die Attrappe sammelt alle Mails des Servers; sonst zählten Mails früherer Räume mit). */
    aendern: (m) => { m.personen.find((p) => p.id === B).email = ""; m.personen.find((p) => p.id === A).email = `stapel-${projekt.slice(0, 3)}-${Date.now().toString(36)}@beispiel.invalid`; } });   // zeit-ok: nur eindeutige Adresse
  /* Einrichtung wie F3.0: A bestätigt die Adresse per Mail-Code (Attrappe), der Zugang von A wird zurückgezogen (A ist einladbar). */
  expect((await api("/zustellung/mailbestaetigung", { token: r.token[A] })).status).toBe(200);
  const adresseA = (await mandant(r.token[A])).personen.find((p) => p.id === A).email;
  expect((await api("/zustellung/mailbestaetigung/anfordern", { methode: "POST", token: r.token[A] })).status).toBe(200);
  const code = /Bestätigungscode:\s*([A-Z0-9-]+)/i.exec(await mailAn(POSTFACH, adresseA, 1));
  expect(code, "Code in der Mail").toBeTruthy();
  expect((await api("/zustellung/mailbestaetigung/bestaetigen", { methode: "POST", token: r.token[A], rumpf: { code: code[1] } })).status).toBe(200);
  expect((await api("/api/zugang-sperren", { methode: "POST", token: r.bt, rumpf: { code: r.codes[A] } })).status).toBe(200);
  const adresseP = (await mandant(r.token[LEITUNG])).personen.find((p) => p.id === PLANUNG).email;

  const l = await sitzungOeffnen(browser, projekt, r.codes[LEITUNG], ++folge, "10.83");
  try {
    const s = l.s;
    const fehler = fehlerSammler(s, [400, 401, 403].map((status) => ({ pfad: "POST /api/einladung/stapel", status })));   // erwartete Abweisungen ohne/mit falscher Bestätigung
    await geheZu(s, "Personal");
    const karte = s.locator("[data-einladung-stapel]");
    await karte.scrollIntoViewIfNeeded();
    await expect(karte.getByText("Viele Personen einladen")).toBeVisible();
    await ohneQuerscrollen(s, "Stapel: Ausgangslage");

    /* Vorschau: Stand je Person, nichts gesendet, keine Adresse sichtbar. */
    await karte.locator("[data-stapel-vorbereiten]").click();
    const tabelle = karte.locator("[data-stapel-personen]");
    await expect(tabelle).toBeVisible();
    await expect(tabelle.locator('tr[data-stand="einladbar"]')).toHaveCount(1);
    await expect(tabelle.locator('tr[data-stand="hat-zugang"] input[type=checkbox]')).toBeDisabled();
    const nUnbest = await tabelle.locator('tr[data-stand="adresse-unbestaetigt"]').count();
    const nKeine = await tabelle.locator('tr[data-stand="keine-adresse"]').count();
    expect(nUnbest, "mindestens die Planung mit unbestätigter Adresse").toBeGreaterThanOrEqual(1);
    expect(nKeine, "mindestens die Person ohne Adresse").toBeGreaterThanOrEqual(1);
    for (const z of await tabelle.locator('tr[data-stand="adresse-unbestaetigt"]').all()) await expect(z).toContainText("Adresse noch nicht bestätigt");
    for (const z of await tabelle.locator('tr[data-stand="keine-adresse"]').all()) await expect(z).toContainText("ohne E-Mail-Adresse");
    const nFehler = nUnbest + nKeine, nWaehlbar = 1 + nFehler;
    expect(await karte.innerText(), "keine Adresse in der Oberfläche").not.toContain("@");
    await expect(tabelle.locator("caption")).toContainText("1 von");
    await ohneQuerscrollen(s, "Stapel: Vorschau");
    expect((await mailsAn(POSTFACH, adresseA)).length, "die Vorschau sendet nichts (nur die Bestätigungsmail)").toBe(1);

    /* Abbrechen der Auswahl: zurück zur Ausgangslage, nichts gestartet. */
    await karte.getByRole("button", { name: "Zurück" }).click();
    await expect(karte.locator("[data-stapel-auswahl]")).toHaveCount(0);
    await expect(karte.locator("[data-stapel-vorbereiten]")).toBeVisible();
    expect((await api("/api/einladung/stapel", { methode: "POST", token: r.token[LEITUNG], rumpf: { aktion: "status" } })).stapel).toBeNull();

    /* Zweiter Anlauf: auch die Fehlerfälle mitwählen und senden. */
    await karte.locator("[data-stapel-vorbereiten]").click();
    await expect(tabelle).toBeVisible();
    for (const c of await tabelle.locator('tr[data-stand="adresse-unbestaetigt"] input[type=checkbox], tr[data-stand="keine-adresse"] input[type=checkbox]').all()) await c.check();
    await expect(tabelle.locator("caption")).toContainText(`${nWaehlbar} von ${nWaehlbar}`);
    /* Frisch angemeldet (innerhalb des Bestätigungsfensters des Servers, frischeBestaetigung) verlangt der Server keine zweite Bestätigung;
       das Eingabefeld erscheint nur auf seine Aufforderung (403 mit `bestaetigung`) und ist in pruefungen/ über StapelAuswahl belegt. */
    await karte.locator("[data-stapel-start]").click();
    const anzeige = karte.locator("[data-stapel-stand]");
    await expect(anzeige).toBeVisible();

    /* Der Server arbeitet im Takt ab; die Oberfläche fragt selbst nach, „Aktualisieren“ holt es sofort. */
    const abwarten = async (stand, grenze = 120000) => {
      const ende = Date.now() + grenze;   // zeit-ok: Wanduhr, Takt des Servers
      while (Date.now() < ende) {
        if ((await anzeige.getAttribute("data-stapel-stand").catch(() => null)) === stand) return;
        await karte.getByRole("button", { name: "Aktualisieren" }).click().catch(() => {});
        await s.waitForTimeout(2500);
      }
      throw new Error(`Stapel erreicht „${stand}“ nicht`);
    };
    await abwarten("fertig");
    await expect(karte.locator("[data-stapel-zaehler]")).toContainText("1 gesendet");
    await expect(karte.locator("[data-stapel-zaehler]")).toContainText(`${nFehler} mit Fehler`);
    const fehlertabelle = karte.locator("[data-stapel-fehler]");
    await expect(fehlertabelle.locator('tr[data-stand="fehler"]')).toHaveCount(nFehler);
    expect((await fehlertabelle.locator('tr[data-stand="fehler"] td[data-label="Grund"]').allInnerTexts()).every((t) => t.trim().length > 0), "jeder Fehler nennt einen Grund").toBe(true);
    const status = (await api("/api/einladung/stapel", { methode: "POST", token: r.token[LEITUNG], rumpf: { aktion: "status" } })).stapel;
    expect(Object.fromEntries(status.posten.map((p) => [p.person.id, p.grund]))).toMatchObject({ [PLANUNG]: "adresse-unbestaetigt", [B]: "keine-adresse" });
    expect(await karte.innerText(), "keine Adresse und kein Link in der Oberfläche").not.toMatch(/@|token|\/einladung#/i);
    await ohneQuerscrollen(s, "Stapel: Fehlerübersicht");
    expect((await mailsAn(POSTFACH, adresseA)).length, "genau eine Einladung zusätzlich zur Bestätigungsmail").toBe(2);
    expect((await mailsAn(POSTFACH, adresseP)).length, "an die unbestätigte Adresse ging nichts").toBe(0);

    /* Wiederholen: nur die Fehler laufen erneut und scheitern aus demselben Grund; A bekommt keine zweite Einladung. */
    await karte.locator("[data-stapel-wiederholen]").click();
    await abwarten("fertig");
    await expect(fehlertabelle.locator('tr[data-stand="fehler"]')).toHaveCount(nFehler);
    expect((await mailsAn(POSTFACH, adresseA)).length, "keine zweite Einladung an A").toBe(2);
    expect((await mailsAn(POSTFACH, adresseP)).length).toBe(0);

    /* Abbrechen: ein laufender Stapel (Wiederholen, solange der Takt noch aussteht) lässt sich abbrechen; danach kein Wiederholen mehr. */
    await karte.locator("[data-stapel-wiederholen]").click();
    const abbrechen = karte.locator("[data-stapel-abbrechen]");
    await expect(abbrechen, "während des Laufs steht „Abbrechen“ da").toBeVisible({ timeout: 20000 });
    await ohneQuerscrollen(s, "Stapel: läuft");
    await abbrechen.click();
    await abwarten("abgebrochen", 30000);
    await expect(karte.locator("[data-stapel-wiederholen]")).toHaveCount(0);
    await expect(karte.locator("[data-stapel-abbrechen]")).toHaveCount(0);
    await ohneQuerscrollen(s, "Stapel: abgebrochen");
    expect((await mailsAn(POSTFACH, adresseA)).length, "auch nach dem Abbrechen keine weitere Einladung").toBe(2);
    expect(fehler, "keine Konsolen- oder Seitenfehler").toEqual([]);
  } finally { await l.cx.close(); }
});
