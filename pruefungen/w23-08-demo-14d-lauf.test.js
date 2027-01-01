/* ==========================================================================
   W23-08 (B-08 / Beschluss Nr. 83, rechtliches/datenschutz.md § 6):
   14-Tage-Prüfung individuell erzeugter Demodaten — fail-closed Vorgabe „vorschau“.

   Geprüft:
   - < 14 Tage (Europe/Berlin, inkl. UTC/CET-Tagesgrenze) → behalten
   - >= 14 Tage individuell erzeugte Demo-Registrierung (selbststarts demo:true
     oder DEMO-Einwilligungsstand am Konto) → in „vorschau“ gezählt & maskiert
   - Abgelaufener individueller Demoraum (laeuftAb < jetzt) → fällig („abgelaufen“)
   - Geteilte/geseedete Demoräume (demo-pflege, demo-klinik, demo-sicherheit,
     demo-schau) → niemals markiert, niemals gelöscht (selbst mit selbstAngelegt/altem Datum)
   - Nicht-Demo-Räume (Kundenraum, regulärer Selbststart ohne demo, aktiver Betrieb,
     Raum mit vertrag:<raum>:*, gemischte Mitgliedschaften) → niemals markiert, niemals gelöscht
   - LOESCHWIRKUNG_FREIGEGEBEN === false streng eingehalten — auch bei
     CENTRIC_DATENSCHUTZLAUF=an / modus:"an" und alleBestaetigt() bleibt geloescht === 0
   - Fail-closed bei fehlendem/kaputtem Datum, unlesbarem Kern, kaputtem selbststarts-Blob
     oder nicht lesbarer Vertragsliste
   - Keine E-Mail, kein Betriebsname, kein Personenname, kein Herkunftskürzel und keine
     Klartext-Raumkennung in Vorschau, Vermerk oder Protokoll
   - datenschutzlauf.mjs nur inaktiv (REGELREGISTER_WIRKSAM=false) verdrahtet; aufbewahrung/loeschregeln ohne „regelregister“ (W210 W2 / R-1)

   Nur synthetische Daten, Temp-Ordner, feste Uhr.
   ========================================================================== */
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { mkdtemp, rm, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { LOESCHWIRKUNG_FREIGEGEBEN, REGELREGISTER_WIRKSAM } from "../server/lib/regelregister.mjs";
import { DEMO_STAND } from "../server/lib/einwilligung.mjs";
import { alleBestaetigt } from "../server/lib/loeschregeln.mjs";
import {
  DEMO_AUFBEWAHRUNG_TAGE,
  demoLoeschungFreigegeben,
  istGeteilterDemoraum,
  istIndividuelleDemoRegistrierung,
} from "../server/lib/demo-registrierung.mjs";
import {
  datenschutzLauf,
  demoAltDatenPruefen,
  demoRaumMaskieren,
  VERMERK,
} from "../server/lib/datenschutzlauf.mjs";

const JETZT = new Date("2026-12-31T00:30:00.000Z"); // 2026-12-31 01:30 Europe/Berlin
const PII_NAME = "Pflegeheim Sensibel GmbH";
const PII_PERSON_VOR = "Clarissa";
const PII_PERSON_NACH = "Geheimname";
const PII_EMAIL = "clarissa.geheim@example.invalid";
const PII_HERKUNFT = "iphash-supersecret-98765";

let wurzel;
let getStore;
let B;
let A;
let store;
let envVorher;

async function raumAnlegen(raum, mandanten) {
  await B.bestandSchreiben(store, raum, { version: 9, mandanten }, { durch: "Pruefung" });
}

function demoMandant({
  id = "m1",
  status = "test",
  selbstAngelegt = true,
  seit = "2026-12-10",
  laeuftAb = "2027-01-09T10:00:00.000Z",
} = {}) {
  return {
    id,
    name: PII_NAME,
    branche: "pflege",
    status,
    selbstAngelegt,
    seit,
    laeuftAb,
    kontakt: PII_EMAIL,
    einheiten: [{ id: "e1", name: "WB 1" }],
    dienstarten: [{ id: "F", name: "Früh", start: "06:00", ende: "14:00" }],
    personen: [
      { id: "p1", vorname: PII_PERSON_VOR, nachname: PII_PERSON_NACH, email: PII_EMAIL, rolle: "leitung", bereich: "ALLE" },
    ],
    abweichungen: {},
    abwesenheiten: [],
    erfassung: {},
    einstempeln: {},
    anfragen: [],
    aenderungen: [],
    nachrichten: [],
    protokoll: [],
  };
}

function selbststartEintrag({
  raum,
  angelegt = "2026-12-10T10:00:00.000Z",
  laeuftAb = "2027-01-09T10:00:00.000Z",
  demo = true,
  einwilligung = undefined,
} = {}) {
  return {
    raum,
    name: PII_NAME,
    branche: "pflege",
    email: PII_EMAIL,
    zugaenge: 1,
    angelegt,
    laeuftAb,
    herkunft: PII_HERKUNFT,
    ...(demo !== undefined ? { demo } : {}),
    ...(einwilligung !== undefined ? { einwilligung } : {}),
  };
}

async function accountMitMitgliedschaft({ accountId, raum, stand }) {
  const email = `${accountId}@example.invalid`;
  const kSchl = A.accountSchluessel(email);
  await store.setJSON(kSchl, {
    id: accountId,
    email,
    einwilligung: stand ? { stand, texte: ["demo-nutzung", "demo-datenschutz"], am: "2026-12-10T10:00:00.000Z" } : null,
  });
  await store.setJSON(A.kontoIdSchluessel(accountId), { schluessel: kSchl });
  await store.setJSON(A.raummitgliedSchluessel(raum, accountId), { accountId, raum, rolle: "leitung", status: "aktiv" });
  await store.setJSON(A.mitgliedSchluessel(accountId, raum), { accountId, raum, rolle: "leitung", status: "aktiv" });
}

beforeEach(async () => {
  envVorher = {
    CENTRIC_DATEN: process.env.CENTRIC_DATEN,
    CENTRIC_ABLAGE: process.env.CENTRIC_ABLAGE,
    CENTRIC_ZUSTAND: process.env.CENTRIC_ZUSTAND,
    CENTRIC_PFEFFER: process.env.CENTRIC_PFEFFER,
    CENTRIC_DATENSCHUTZLAUF: process.env.CENTRIC_DATENSCHUTZLAUF,
  };
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-w23-08-"));
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_ZUSTAND = `${wurzel}-zustand`;
  process.env.CENTRIC_PFEFFER = "pfeffer-nur-zum-pruefen-0123456789";
  delete process.env.CENTRIC_DATENSCHUTZLAUF;
  ({ getStore } = await import("../server/lib/ablage.mjs"));
  B = await import("../server/lib/bestand.mjs");
  A = await import("../server/lib/accounts.mjs");
  store = getStore({ name: "centric", consistency: "strong" });
});

afterEach(async () => {
  for (const [k, v] of Object.entries(envVorher)) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
  await rm(wurzel, { recursive: true, force: true });
  await rm(`${wurzel}-zustand`, { recursive: true, force: true });
});

describe("W23-08: Konstanten und Klassifizierung in demo-registrierung.mjs", () => {
  it("14-Tage-Frist und fail-closed Löschgate sind an LOESCHWIRKUNG_FREIGEGEBEN=false gekoppelt", () => {
    expect(DEMO_AUFBEWAHRUNG_TAGE).toBe(14);
    expect(LOESCHWIRKUNG_FREIGEGEBEN).toBe(false);
    expect(demoLoeschungFreigegeben()).toBe(false);
  });

  it("erkennt geteilte Demoräume streng und lässt sie nie als individuelle Demo-Registrierung gelten", () => {
    for (const r of ["demo-pflege", "demo-klinik", "demo-sicherheit", "demo-schau", "DEMO-Alt"]) {
      expect(istGeteilterDemoraum(r), r).toBe(true);
      expect(istIndividuelleDemoRegistrierung({ raum: r, demo: true }), r).toBe(false);
    }
    expect(istIndividuelleDemoRegistrierung({ raum: "r-acdefghjkmnpqrtu", demo: true })).toBe(false);
    expect(istIndividuelleDemoRegistrierung({ raum: "t-acdefghjkmnpqrtu", demo: false })).toBe(false);
    expect(istIndividuelleDemoRegistrierung({ raum: "t-acdefghjkmnpqrtu", demo: true, einwilligung: { stand: "R9-echt" } })).toBe(false);
    expect(istIndividuelleDemoRegistrierung({ raum: "t-acdefghjkmnpqrtu", demo: true })).toBe(true);
    expect(istIndividuelleDemoRegistrierung({ raum: "t-acdefghjkmnpqrtu", einwilligung: { stand: DEMO_STAND } })).toBe(true);
  });

  it("maskiert Raumkennungen stabil ohne Klartext-Raumkennung", () => {
    const r = "t-acdefghjkmnpqrtu";
    const m = demoRaumMaskieren(r);
    expect(m).toMatch(/^t-\*\*\*[0-9a-f]{10}$/);
    expect(m).not.toContain("acdefghjkmnpqrtu");
    expect(demoRaumMaskieren(r)).toBe(m);
    expect(demoRaumMaskieren("t-34679acdefghjkmn")).not.toBe(m);
  });
});

describe("W23-08: 14-Tage-Frist (Europe/Berlin), Abgrenzung und Vorschau", () => {
  it("< 14d (inkl. UTC/Berlin-Tageswechsel) behalten, genau 14d & abgelaufen fällig, geteilte & Nicht-Demo unangetastet", async () => {
    const rJung = "t-jung1234567890aa";      // 13d (2026-12-18 Berlin)
    const rGrenzeTz = "t-berlin12345678bb";  // 2026-12-17T23:30:00Z = 2026-12-18 00:30 Berlin → 13d!
    const rAlt14 = "t-alt14tage12345cc";     // 14d (2026-12-17 Berlin) → fällig
    const rAbgelaufen = "t-abgelaufen12dd";  // 5d alt, aber laeuftAb überschritten → fällig (abgelaufen)
    const rKontoDemo = "t-kontodemo123ee";   // ohne selbststarts, aber Konto mit DEMO-Stand → fällig
    const rTestNormal = "t-normaltest12ff";  // regulärer Selbststart (demo: false) → nichtDemo
    const rAktiv = "t-aktivraum12345gg";     // status: "aktiv" → statusNichtTest
    const rVertrag = "t-vertragraum12hh";    // vertrag:<raum>:m1 → vertrag
    const rGemischt = "t-gemischt1234ii";    // selbststarts demo:true, aber Mitglied mit R9-echt → nichtDemo
    const rKunde = "r-kundenraum1234jj";     // kein t- Präfix → nichtDemo
    const rDemoPflege = "demo-pflege";
    const rDemoKlinik = "demo-klinik";
    const rDemoSicherheit = "demo-sicherheit";

    await raumAnlegen(rJung, [demoMandant({ seit: "2026-12-18" })]);
    await raumAnlegen(rGrenzeTz, [demoMandant({ seit: "2026-12-18" })]);
    await raumAnlegen(rAlt14, [demoMandant({ seit: "2026-12-17" })]);
    await raumAnlegen(rAbgelaufen, [demoMandant({ seit: "2026-12-26", laeuftAb: "2026-12-30T23:00:00.000Z" })]);
    await raumAnlegen(rKontoDemo, [demoMandant({ seit: "2026-12-10" })]);
    await accountMitMitgliedschaft({ accountId: "acc-demo-1", raum: rKontoDemo, stand: DEMO_STAND });
    await raumAnlegen(rTestNormal, [demoMandant({ seit: "2026-12-01" })]);
    await raumAnlegen(rAktiv, [demoMandant({ seit: "2026-12-01", status: "aktiv" })]);
    await raumAnlegen(rVertrag, [demoMandant({ seit: "2026-12-01" })]);
    await store.setJSON(`vertrag:${rVertrag}:m1`, { status: "aktiv" });
    await raumAnlegen(rGemischt, [demoMandant({ seit: "2026-12-01" })]);
    await accountMitMitgliedschaft({ accountId: "acc-echt-1", raum: rGemischt, stand: "R9-echt" });
    await raumAnlegen(rKunde, [demoMandant({ seit: "2026-12-01" })]);
    await raumAnlegen(rDemoPflege, [demoMandant({ seit: "2026-01-01" })]);
    await raumAnlegen(rDemoKlinik, [demoMandant({ seit: "2026-01-01" })]);
    await raumAnlegen(rDemoSicherheit, [demoMandant({ seit: "2026-01-01" })]);

    await store.setJSON("selbststarts", [
      selbststartEintrag({ raum: rJung, angelegt: "2026-12-18T10:00:00.000Z", demo: true }),
      selbststartEintrag({ raum: rGrenzeTz, angelegt: "2026-12-17T23:30:00.000Z", demo: true }),
      selbststartEintrag({ raum: rAlt14, angelegt: "2026-12-17T10:00:00.000Z", demo: true }),
      selbststartEintrag({ raum: rAbgelaufen, angelegt: "2026-12-26T10:00:00.000Z", laeuftAb: "2026-12-30T23:00:00.000Z", demo: true }),
      selbststartEintrag({ raum: rTestNormal, angelegt: "2026-12-01T10:00:00.000Z", demo: false }),
      selbststartEintrag({ raum: rAktiv, angelegt: "2026-12-01T10:00:00.000Z", demo: true }),
      selbststartEintrag({ raum: rVertrag, angelegt: "2026-12-01T10:00:00.000Z", demo: true }),
      selbststartEintrag({ raum: rGemischt, angelegt: "2026-12-01T10:00:00.000Z", demo: true }),
      selbststartEintrag({ raum: rKunde, angelegt: "2026-12-01T10:00:00.000Z", demo: true }),
      selbststartEintrag({ raum: rDemoPflege, angelegt: "2026-01-01T10:00:00.000Z", demo: true }),
      selbststartEintrag({ raum: "t-ohnekern12345kk", angelegt: "2026-12-01T10:00:00.000Z", demo: true }),
    ]);

    const erg = await demoAltDatenPruefen(store, { jetzt: JETZT });
    expect(erg.modus).toBe("vorschau");
    expect(erg.loeschwirkungFreigegeben).toBe(false);
    expect(erg.tage).toBe(14);
    expect(erg.stichtag).toBe("2026-12-31");
    expect(erg.geloescht).toBe(0);
    expect(erg.behalten).toBe(2);
    expect(erg.faellig).toBe(3);
    expect(erg.ausgenommen).toMatchObject({
      geteilt: 3,
      nichtDemo: 3,
      vertrag: 1,
      statusNichtTest: 1,
      ohneDatum: 0,
      ohneKern: 1,
      unlesbar: 0,
    });
    expect(erg.kandidaten.map((k) => k.kennung).sort()).toEqual(
      [rAlt14, rAbgelaufen, rKontoDemo].map(demoRaumMaskieren).sort(),
    );
    expect(erg.kandidaten.find((k) => k.kennung === demoRaumMaskieren(rAlt14))).toMatchObject({
      alterTage: 14,
      erstelltAm: "2026-12-17",
      stichtag: "2026-12-31",
      grund: "alter-14-tage",
      aktion: "vorschau",
    });
    expect(erg.kandidaten.find((k) => k.kennung === demoRaumMaskieren(rAbgelaufen))).toMatchObject({
      grund: "abgelaufen",
      aktion: "vorschau",
    });

    /* Null PII und null Klartext-Raumkennungen im gesamten Ergebnis. */
    const json = JSON.stringify(erg);
    for (const verboten of [
      PII_NAME, PII_PERSON_VOR, PII_PERSON_NACH, PII_EMAIL, PII_HERKUNFT,
      rJung, rGrenzeTz, rAlt14, rAbgelaufen, rKontoDemo, rTestNormal, rAktiv,
      rVertrag, rGemischt, rKunde, rDemoPflege, rDemoKlinik, rDemoSicherheit, "t-ohnekern12345kk",
    ]) {
      expect(json, verboten).not.toContain(verboten);
    }
  });

  it("LOESCHWIRKUNG_FREIGEGEBEN=false wird auch bei CENTRIC_DATENSCHUTZLAUF=an / alleBestaetigt() strikt eingehalten", async () => {
    const rAlt = "t-altbleibt12345aa";
    const rDemo = "demo-klinik";
    await raumAnlegen(rAlt, [demoMandant({ seit: "2026-12-01" })]);
    await raumAnlegen(rDemo, [demoMandant({ seit: "2026-01-01" })]);
    await store.setJSON("selbststarts", [
      selbststartEintrag({ raum: rAlt, angelegt: "2026-12-01T10:00:00.000Z", demo: true }),
    ]);

    process.env.CENTRIC_DATENSCHUTZLAUF = "an";
    const vermerk = await datenschutzLauf(store, {
      jetzt: JETZT,
      spur: false,
      modus: "an",
      regeln: alleBestaetigt(),
    });
    expect(vermerk.demoAltDaten).toMatchObject({
      modus: "vorschau",
      loeschwirkungFreigegeben: false,
      tage: 14,
      faellig: 1,
      geloescht: 0,
      behalten: 0,
    });
    expect(await B.bestandLesenStreng(store, rAlt)).not.toBeNull();
    expect(await B.bestandLesenStreng(store, rDemo)).not.toBeNull();

    const gespeichert = await store.get(VERMERK, { type: "json" });
    expect(gespeichert.demoAltDaten).toMatchObject({ modus: "vorschau", faellig: 1, geloescht: 0 });
    const vermerkJson = JSON.stringify(gespeichert.demoAltDaten);
    for (const verboten of [PII_NAME, PII_PERSON_VOR, PII_PERSON_NACH, PII_EMAIL, PII_HERKUNFT, rAlt, rDemo]) {
      expect(vermerkJson, verboten).not.toContain(verboten);
    }

    /* Protokollspur enthält ebenfalls keine Klartext-PII oder Raumkennung. */
    const { getStore: getSpurStore } = await import("../server/lib/ablage.mjs");
    const spur = getSpurStore({ name: "centric-spur" });
    const spurBlobs = (await spur.list({})).blobs;
    let spurText = "";
    for (const b of spurBlobs) {
      spurText += JSON.stringify(await spur.get(b.key, { type: "json" }));
    }
    for (const verboten of [PII_NAME, PII_PERSON_VOR, PII_PERSON_NACH, PII_EMAIL, PII_HERKUNFT, rAlt]) {
      expect(spurText, verboten).not.toContain(verboten);
    }
  });

  it("fail-closed: ungültiges Datum, unlesbarer Kern, kaputtes selbststarts oder Vertragsliste führen nie zu Kandidaten", async () => {
    const rKaputtDatum = "t-kaputtdatum123aa";
    const rKaputtKern = "t-kaputtkern1234bb";
    await raumAnlegen(rKaputtDatum, [demoMandant({ seit: "2026-02-30" })]);
    await raumAnlegen(rKaputtKern, [demoMandant({ seit: "2026-12-01" })]);
    const { dateiname } = await import("../server/lib/ablage.mjs");
    await writeFile(path.join(wurzel, "centric", dateiname(`kern:${rKaputtKern}`)), "{kaputt");
    await store.setJSON("selbststarts", [
      selbststartEintrag({ raum: rKaputtDatum, angelegt: "2026-12-01T10:00:00.000Z", demo: true }),
      selbststartEintrag({ raum: rKaputtKern, angelegt: "2026-12-01T10:00:00.000Z", demo: true }),
    ]);

    const e1 = await demoAltDatenPruefen(store, { jetzt: JETZT });
    expect(e1.faellig).toBe(0);
    expect(e1.ausgenommen.ohneDatum).toBe(1);
    expect(e1.ausgenommen.unlesbar).toBe(1);
    expect(JSON.stringify(e1)).not.toContain(rKaputtKern);

    /* Kaputtes selbststarts-Blob → gesamter Lauf fail-closed ohne Kandidaten. */
    await store.setJSON("selbststarts", { kaputt: true });
    const e2 = await demoAltDatenPruefen(store, { jetzt: JETZT });
    expect(e2.faellig).toBe(0);
    expect(e2.ausgenommen.unlesbar).toBeGreaterThanOrEqual(1);

    /* Fehler beim Auflisten der Verträge → fail-closed ohne Kandidaten. */
    const kaputterStore = {
      list: async ({ prefix }) => {
        if (prefix === "vertrag:") throw new Error("Vertragsablage weg");
        return store.list({ prefix });
      },
      get: (k, o) => store.get(k, o),
      getMetadata: (k) => store.getMetadata(k),
    };
    const e3 = await demoAltDatenPruefen(kaputterStore, { jetzt: JETZT });
    expect(e3.faellig).toBe(0);
    expect(e3.ausgenommen.unlesbar).toBeGreaterThanOrEqual(1);
  });

  it("modus „aus“ überspringt die Prüfung sauber; ungültige Frist oder Zeitstempel bleiben fail-closed", async () => {
    const aus = await datenschutzLauf(store, { jetzt: JETZT, spur: false, modus: "aus" });
    expect(aus.uebersprungen).toBe(true);
    expect(aus.demoAltDaten).toBeNull();

    const fristFehler = await demoAltDatenPruefen(store, { jetzt: JETZT, aufbewahrungTage: 0 });
    expect(fristFehler.faellig).toBe(0);
    expect(fristFehler.fehler.length).toBe(1);

    const zeitFehler = await demoAltDatenPruefen(store, { jetzt: new Date("ungueltig") });
    expect(zeitFehler.faellig).toBe(0);
    expect(zeitFehler.fehler.length).toBe(1);
  });

  it("datenschutzlauf.mjs ist nur inaktiv (REGELREGISTER_WIRKSAM=false) verdrahtet; aufbewahrung/loeschregeln bleiben ohne „regelregister“-Referenz (W210 W2 / R-1)", async () => {
    expect(REGELREGISTER_WIRKSAM).toBe(false);
    expect(LOESCHWIRKUNG_FREIGEGEBEN).toBe(false);
    const wurzel = path.join(import.meta.dirname, "..");
    for (const rel of ["server/lib/aufbewahrung.mjs", "server/lib/loeschregeln.mjs"]) {
      expect(await readFile(path.join(wurzel, rel), "utf8"), rel).not.toMatch(/regelregister/);
    }
    const quelle = await readFile(path.join(wurzel, "server", "lib", "datenschutzlauf.mjs"), "utf8");
    expect(quelle).toMatch(/import \{ regelregisterWirksam, wirksameRegeln(?:, registerAnkerLesen)? \} from "\.\/regelregister\.mjs";/);
    expect(quelle).toMatch(/wirksameRegeln\([^)]*wirksam:\s*(?:rrWirksam|regelregisterWirksam\(\))/);
  });
});
