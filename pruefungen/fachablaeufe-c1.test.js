/* ==========================================================================
   W6-A Fachabläufe (C1): Ende-zu-Ende-Nachweis (Server + Client) für die
   vier bereits aktiven Bereiche:
     1. planhistorie (PLANHISTORIE_FREIGEGEBEN)
     2. urlaubsverfall (VERFALL_FESTSTELLUNG_AN)
     3. bereitschaft-kern (Bereitschafts-/Rufbereitschafts-Kernablauf außerhalb B-05)
     4. einladungen (Stapeleinladung bestätigter Adressen; unbestätigte bleiben gesperrt)

   Nur synthetische Daten, feste Uhr (Date), Wegwerfablage.
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from "vitest";
import { mkdtemp, rm, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { mappe } from "./import-parser-hilfen.mjs";

const post = vi.hoisted(() => ({ mails: [] }));
vi.mock("../server/lib/post.mjs", async (original) => ({
  ...(await original()),
  sendeMail: async (an, betreff, text) => { post.mails.push({ an, betreff, text }); return { ok: true }; },
}));

vi.setConfig({ testTimeout: 60000, hookTimeout: 60000 });

const WIRT = "127.0.0.1:3000";
let wurzel, laden, B, V, S, E, MB, schutz, sitzungAnlegen, kontoSchreiben, ablageSchluessel;
let daten, imp, hist, einladung, stapel, zustellung;
let nr = 0;

const kopf = (token, extra = {}) => {
  nr += 1;
  return {
    host: WIRT,
    origin: `http://${WIRT}`,
    "x-forwarded-for": `10.76.${Math.floor(nr / 250) % 250}.${nr % 250}`,
    ...(token ? { authorization: `Bearer ${token}` } : {}),
    ...extra,
  };
};
const lese = async (a) => { let d = {}; try { d = await a.json(); } catch { /* leer */ } return { status: a.status, ...d }; };
const basisPerson = (id, rolle, mehr = {}) => ({
  id, vorname: `Vorname${id}`, nachname: `Nachname${id}`, rolle, bereich: "e1", status: "aktiv",
  email: "", funktion: "Fachkraft", eintritt: "2020-01-01", wochenstunden: 38.5, urlaubsanspruch: 30, urlaubsuebertrag: 0,
  qualifikationen: [], zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }], ...mehr,
});
const basisBetrieb = (id, personen, mehr = {}) => ({
  id, name: `Testbetrieb ${id}`, status: "aktiv", einheiten: [{ id: "e1", name: "Bereich 1", versatz: 0 }],
  standorte: [], zyklus: { wochen: 1, tage: ["-", "-", "-", "-", "-", "-", "-"] },
  dienstarten: [{ id: "F", kurz: "F", name: "Früh", start: "06:00", ende: "14:00", pause: 30, mindest: { mo_do: 0, fr: 0, sa: 0, so: 0 } }],
  qualifikationen: [], einstellungen: { ruhezeit: 11, maxFolge: 6, maxNachtFolge: 4 }, personen,
  abweichungen: {}, abwesenheiten: [], erfassung: {}, einstempeln: {}, anfragen: [], nachrichten: [], bestaetigungen: [], ...mehr,
});
const tokenFuer = async (raum, personId, rolle, mandantId = "m1") =>
  (await sitzungAnlegen({ bestand: raum, name: `Test ${personId}`, rolle, person: personId, betrieb: 0, mandantId, einheit: null }, 2 * 3600 * 1000)).token;

beforeAll(async () => {
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-fachablaeufe-c1-"));
  Object.assign(process.env, {
    CENTRIC_DATEN: wurzel,
    CENTRIC_ABLAGE: "dateien",
    CENTRIC_ZUSTAND: `${wurzel}-zustand`,
    CENTRIC_PFEFFER: "pfeffer-nur-zum-pruefen-0123456789",
    CENTRIC_IMPORT_AKTIV: "true",
    CENTRIC_IMPORT_PLANMUSTER: "true",
    CENTRIC_EINLADUNG_STAPEL: "true",
    CENTRIC_MAILBESTAETIGUNG: "pflicht",
  });
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-18T10:00:00Z"));
  const { getStore } = await import("../server/lib/ablage.mjs");
  laden = () => getStore({ name: "centric", consistency: "strong" });
  schutz = await import("../server/lib/schutz.mjs");
  for (const art of Object.keys(schutz.GRENZEN)) {
    if (art === "einladung" || art === "einladung-nachweis") continue;
    schutz.GRENZEN[art] = { ...schutz.GRENZEN[art], versuche: 100000 };
  }
  B = await import("../server/lib/bestand.mjs");
  V = await import("../server/lib/import/vorgaenge.mjs");
  S = await import("../server/lib/einladung-stapel.mjs");
  E = await import("../server/lib/einladungen.mjs");
  MB = await import("../server/lib/mailbestaetigung.mjs");
  ({ sitzungAnlegen } = await import("../server/lib/sitzungen.mjs"));
  ({ kontoSchreiben } = await import("../server/lib/konten.mjs"));
  ({ ablageSchluessel } = await import("../server/lib/codes.mjs"));
  daten = (await import("../server/funktionen/daten.mjs")).default;
  imp = (await import("../server/funktionen/import.mjs")).default;
  hist = (await import("../server/funktionen/planhistorie.mjs")).default;
  einladung = (await import("../server/funktionen/einladung.mjs")).default;
  stapel = (await import("../server/funktionen/einladung-stapel.mjs")).default;
  zustellung = (await import("../server/funktionen/zustellung.mjs")).default;
  S.stapelMailWeg(async (an, betreff, text) => { post.mails.push({ an, betreff, text }); return { ok: true }; }, () => true);
});

afterAll(async () => {
  vi.useRealTimers();
  S.stapelMailWeg();
  for (const k of ["CENTRIC_IMPORT_AKTIV", "CENTRIC_IMPORT_PLANMUSTER", "CENTRIC_EINLADUNG_STAPEL", "CENTRIC_MAILBESTAETIGUNG"]) delete process.env[k];
  if (wurzel) for (const d of [wurzel, `${wurzel}-zustand`]) await rm(d, { recursive: true, force: true });
});

beforeEach(() => {
  post.mails.length = 0;
  V._zuruecksetzen();
  vi.setSystemTime(new Date("2026-12-18T10:00:00Z"));
});

describe("1. planhistorie (Ende-zu-Ende Server + Client)", () => {
  it("läuft von Import-Upload über Analyse, Zeitraumvorschau, Speichern, CSV-Export und Löschen bis zur sauberen Auskunft", async () => {
    const { erzeugeImportSchnittstelle } = await import("../src/lib/import-schnittstelle.js");
    const { erzeugePlanhistorieAblauf } = await import("../src/lib/import-planhistorie-ablauf.js");
    const { PlanhistorieListe } = await import("../src/ansichten/import-schicht.jsx");
    const { pruefTerminAnzeige, planhistorieCsv } = await import("../src/komponenten/datenschutz-zusatz.jsx");
    const { pruefTermin } = await import("../server/lib/planhistorie.mjs");

    const raum = "c1-planhistorie";
    const personen = [
      basisPerson("l1", "leitung"),
      basisPerson("a1", "mitarbeiter", { personalnummer: "PN-1" }),
      basisPerson("a2", "mitarbeiter", { personalnummer: "PN-2" }),
    ];
    const m = basisBetrieb("m1", personen, { aufbewahrung: { planhistorieMonate: 6 } });
    await B.bestandSchreiben(laden(), raum, { version: 9, mandanten: [m] }, { durch: "Prüfung" });
    const tL = await tokenFuer(raum, "l1", "leitung");
    const tA = await tokenFuer(raum, "a1", "mitarbeiter");

    const zeilen = [["Personalnummer", "Datum", "Dienst"]];
    for (let i = 0; i < 14; i += 1) {
      const tag = new Date(Date.UTC(2025, 2, 1 + i)).toISOString().slice(0, 10);
      zeilen.push(["PN-1", tag, i % 7 < 5 ? "F" : "-"]);
    }
    zeilen.push(["PN-2", "2025-03-01", "F"]);
    const xlsx = mappe({ H: zeilen });

    const schnittstelle = erzeugeImportSchnittstelle({
      fetchFn: (url, init) => imp(new Request(`http://${WIRT}${url}`, {
        method: init.method || "POST",
        headers: kopf(tL, init.headers),
        body: init.body,
      }), {}),
    });
    const ablauf = erzeugePlanhistorieAblauf(schnittstelle);
    expect(await ablauf.hochladen(new File([xlsx], "alt.xlsx"))).toBe(true);
    expect(ablauf.zustand().schritt).toBe("ergebnis");
    ablauf.zeitraumSetzen("2025-03-01", "2025-03-14");
    expect(await ablauf.zeitraumAuswerten()).toBe(true);
    expect(ablauf.zustand().zeitraum).toEqual({ von: "2025-03-01", bis: "2025-03-14" });

    const speichern = await lese(await hist(new Request(`http://${WIRT}/api/planhistorie`, {
      method: "POST",
      headers: kopf(tL, { "content-type": "application/json" }),
      body: JSON.stringify({ aktion: "speichern", vorgang: ablauf.zustand().vorgang, von: "2025-03-01", bis: "2025-03-14" }),
    }), {}));
    expect(speichern).toMatchObject({ status: 201, zaehler: { personen: 2, tage: 15, ohneZuordnung: 0 } });

    const geladen = await lese(await hist(new Request(`http://${WIRT}/api/planhistorie`, { headers: kopf(tL) }), {}));
    expect(geladen.aufbewahrung).toMatchObject({ monate: 6, automatischeLoeschung: false });
    expect(geladen.eintraege).toHaveLength(1);
    const eintrag = geladen.eintraege[0];
    expect(eintrag.pruefTermin).toBe(pruefTermin("2025-03-14", 6));
    expect(pruefTerminAnzeige(eintrag.bis, 6)).toBe(eintrag.pruefTermin);
    expect(eintrag.pruefFaellig).toBe(true);

    const html = renderToStaticMarkup(h(PlanhistorieListe, { eintraege: geladen.eintraege, personen }));
    expect(html).toContain("01.03.2025 bis 14.03.2025");
    expect(html).toContain("Prüftermin erreicht");
    const csv = planhistorieCsv(geladen.eintraege, personen);
    expect(csv).toContain("Nachnamea1;Vornamea1;PN-1;2025-03-01;Früh");
    expect(csv).toContain("Nachnamea1;Vornamea1;PN-1;2025-03-06;frei");

    const auskunft = await lese(await daten(new Request(`http://${WIRT}/api/auskunft`, { headers: kopf(tA) }), {}));
    expect(auskunft.historischeDienstplaene).toHaveLength(1);
    expect(auskunft.historischeDienstplaene[0].pruefterminAufbewahrung).toBe(eintrag.pruefTermin);

    const geloescht = await lese(await hist(new Request(`http://${WIRT}/api/planhistorie`, {
      method: "POST",
      headers: kopf(tL, { "content-type": "application/json" }),
      body: JSON.stringify({ aktion: "loeschen", id: eintrag.id }),
    }), {}));
    expect(geloescht).toMatchObject({ status: 200, entfernt: 15 });
    expect((await lese(await hist(new Request(`http://${WIRT}/api/planhistorie`, { headers: kopf(tL) }), {}))).eintraege).toEqual([]);
    expect((await lese(await daten(new Request(`http://${WIRT}/api/auskunft`, { headers: kopf(tA) }), {}))).historischeDienstplaene).toBeFalsy();
  });

  it("PlanhistorieArchiv übernimmt aufbewahrung.monate vom Server statt fest 24 Monate zu zeigen", async () => {
    const src = await readFile(new URL("../src/ansichten/import-schicht.jsx", import.meta.url), "utf8");
    expect(src).toContain("d.aufbewahrung.monate");
    expect(src).toContain("{` ${monate}`} Monaten");
    expect(src).not.toContain("24 Monaten ist vorläufig");
  });
});

describe("2. urlaubsverfall (Ende-zu-Ende HTTP + Rechnung + UI)", () => {
  it("durchläuft Fristenführung, Hinweis, App-Kenntnisnahme, Verfallsfeststellung, Doppel-Schutz und Storno", async () => {
    const { UrlaubsfristenKarte, EigenerUrlaub } = await import("../src/ansichten/urlaubsfristen.jsx");
    const { urlaubsfristen, urlaubskonto } = await import("../src/lib/fachlogik.js");
    const raum = "c1-urlaubsverfall";
    const personen = [
      basisPerson("l1", "leitung"),
      basisPerson("p1", "planer"),
      basisPerson("ma", "mitarbeiter", { arbeitszeitverteilung: [{ ab: "2020-01-01", tage: [1, 2, 3, 4, 5] }] }),
    ];
    await B.bestandSchreiben(laden(), raum, { version: 9, mandanten: [basisBetrieb("m1", personen)] }, { durch: "Prüfung" });
    const postUk = (token, rumpf) => daten(new Request(`http://${WIRT}/api/urlaubskonto`, {
      method: "POST",
      headers: kopf(token, { "content-type": "application/json" }),
      body: JSON.stringify(rumpf),
    }), {}).then(lese);
    const getBestand = (token) => daten(new Request(`http://${WIRT}/api/bestand`, { headers: kopf(token) }), {}).then(lese);

    vi.setSystemTime(new Date("2027-09-01T09:00:00Z"));
    const tL = await tokenFuer(raum, "l1", "leitung");
    const tP = await tokenFuer(raum, "p1", "planer");
    expect((await postUk(tL, { aktion: "einstellung", einstellung: { ab: 2027 } })).status).toBe(200);
    expect((await postUk(tL, { aktion: "ereignis", personId: "ma", ereignis: { typ: "aufteilung", jahr: 2027, tage: { mindest: 20, vertrag: 10 } } })).status).toBe(200);
    const hin = await postUk(tP, {
      aktion: "ereignis", personId: "ma",
      ereignis: { typ: "hinweis", posten: [{ jahr: 2027, art: "mindest", tage: 20, fristEnde: "2027-12-31" }], aufforderung: true, belehrung: true, kanal: "app" },
    });
    expect(hin.status).toBe(200);
    const hinId = hin.ereignisse[0].id;

    vi.setSystemTime(new Date("2027-09-02T09:00:00Z"));
    const tM = await tokenFuer(raum, "ma", "mitarbeiter");
    expect((await postUk(tM, { aktion: "ereignis", personId: "ma", ereignis: { typ: "kenntnisnahme", hinweisId: hinId, weg: "app" } })).status).toBe(200);

    // Vor Fristablauf: weder UI-Knopf noch Server-Feststellung erlaubt
    vi.setSystemTime(new Date("2027-11-15T09:00:00Z"));
    const tLVor = await tokenFuer(raum, "l1", "leitung");
    const verfallRumpf = { aktion: "ereignis", personId: "ma", ereignis: { typ: "verfall", jahr: 2027, art: "mindest", fristEnde: "2027-12-31", tage: 20, begruendung: "Hinweis bestätigt" } };
    expect((await postUk(tLVor, verfallRumpf)).status).toBe(409);
    const bVor = (await getBestand(tLVor)).bestand.mandanten[0];
    expect(renderToStaticMarkup(h(UrlaubsfristenKarte, { sitz: { person: bVor.personen[0], mandant: bVor }, m: bVor, p: bVor.personen[2], akt: {} })))
      .not.toContain("Verfall feststellen");

    // Nach Fristablauf: UI zeigt Knopf nur der Leitung; Planung 403, Leitung 200
    vi.setSystemTime(new Date("2028-01-15T09:00:00Z"));
    const tL2 = await tokenFuer(raum, "l1", "leitung");
    const tP2 = await tokenFuer(raum, "p1", "planer");
    const bNach = (await getBestand(tL2)).bestand.mandanten[0];
    const bPlan = (await getBestand(tP2)).bestand.mandanten[0];
    const bMa = (await getBestand(await tokenFuer(raum, "ma", "mitarbeiter"))).bestand.mandanten[0];
    expect(renderToStaticMarkup(h(UrlaubsfristenKarte, { sitz: { person: bNach.personen[0], mandant: bNach }, m: bNach, p: bNach.personen[2], akt: {} })))
      .toContain("Verfall feststellen");
    expect(renderToStaticMarkup(h(UrlaubsfristenKarte, { sitz: { person: bPlan.personen[1], mandant: bPlan }, m: bPlan, p: bPlan.personen[2], akt: {} })))
      .not.toContain("Verfall feststellen");
    expect(renderToStaticMarkup(h(EigenerUrlaub, { sitz: { person: bMa.personen[2], mandant: bMa }, akt: {} })))
      .not.toContain("Verfall feststellen");

    expect((await postUk(tP2, verfallRumpf)).status).toBe(403);
    const fest = await postUk(tL2, verfallRumpf);
    expect(fest.status).toBe(200);
    const verfallId = fest.ereignisse[0].id;
    expect((await postUk(tL2, verfallRumpf)).status).toBe(409);

    const bVerfallen = (await getBestand(tL2)).bestand.mandanten[0];
    const pVerf = bVerfallen.personen[2];
    const ufNach = urlaubsfristen(bVerfallen, pVerf, "2028-01-15");
    expect(ufNach.posten.find((x) => x.jahr === 2027 && x.art === "mindest")).toMatchObject({ verfallen: 20, rest: 0, status: "verfallen" });
    expect(ufNach.posten.find((x) => x.jahr === 2027 && x.art === "vertrag")).toMatchObject({ rest: 10 });
    expect(urlaubskonto(bVerfallen, pVerf, 2028)).toMatchObject({ anspruch: 40, uebertrag: 10, rest: 40 });

    // Storno hebt den Verfall ab dem Storno-Tag auf, der historische Stand 31.12.2027 bleibt unverändert
    expect((await postUk(tL2, { aktion: "ereignis", personId: "ma", ereignis: { typ: "storno", bezug: verfallId, grund: "Prüfung ergab Nachbesserung" } })).status).toBe(200);
    const bStorno = (await getBestand(tL2)).bestand.mandanten[0];
    const pStorno = bStorno.personen[2];
    const ufStorno = urlaubsfristen(bStorno, pStorno, "2028-01-15");
    expect(ufStorno.posten.find((x) => x.jahr === 2027 && x.art === "mindest")).toMatchObject({ verfallen: 0, rest: 20 });
    expect(ufStorno.jahre[2027].rest).toBe(10);
    expect(ufStorno.jahre[2028].rest).toBe(60);
  });
});

describe("3. bereitschaft-kern (Server + Client, außerhalb B-05)", () => {
  it("bereitschaftsplan folgt form === 'ruf' (P5) und bereitschaftHinweise erkennt null/leer als fehlende Abrufzeit", async () => {
    const { bereitschaftsplan, bereitschaftHinweise } = await import("../src/lib/fachlogik.js");
    const personen = [basisPerson("p1", "mitarbeiter"), basisPerson("p2", "mitarbeiter")];
    const altMerker = basisBetrieb("m1", personen, {
      dienstarten: [{ id: "ALT", kurz: "A", name: "Alt-Merker", start: "17:00", ende: "07:00", pause: 0, form: "regel", rufbereitschaft: true }],
    });
    expect(bereitschaftsplan(altMerker, "2026-12-21", 7)).toBeNull();

    const nurForm = basisBetrieb("m1", personen, {
      dienstarten: [{ id: "RB", kurz: "RB", name: "Rufbereitschaft", start: "17:00", ende: "07:00", pause: 0, form: "ruf", faktor: 0.125, mindest: { mo_do: 1, fr: 1, sa: 1, so: 1 } }],
      abweichungen: { "p1|2026-12-21": "RB", "p2|2026-12-21": "RB" },
    });
    const plan = bereitschaftsplan(nurForm, "2026-12-21", 7);
    expect(plan).not.toBeNull();
    expect(plan.tage[0].besetzt).toBe(true);
    expect(plan.tage[0].eintraege[0].personen.map((p) => p.id)).toEqual(["p1", "p2"]);
    expect(plan.tage[1].besetzt).toBe(false);

    expect(bereitschaftHinweise({ form: "ruf", aufenthalt: "frei", abrufMinuten: null, einsatzAnteil: null }).map((x) => x.text).join(" "))
      .toContain("Keine Abrufzeit hinterlegt");
    expect(bereitschaftHinweise({ form: "ruf", aufenthalt: "frei", abrufMinuten: "", einsatzAnteil: "" }).map((x) => x.text).join(" "))
      .toContain("Keine Abrufzeit hinterlegt");
    expect(bereitschaftHinweise({ form: "ruf", aufenthalt: "frei", abrufMinuten: 0, einsatzAnteil: 0 }).map((x) => x.text).join(" "))
      .not.toContain("Keine Abrufzeit hinterlegt");
    expect(bereitschaftHinweise({ form: "ruf", aufenthalt: "frei", abrufMinuten: 15, einsatzAnteil: 0.4 }).map((x) => x.text).join(" "))
      .toMatch(/EuGH C-580\/19.*40 Prozent/);
  });

  it("PUT /api/bestand weist fehlerhaften Ruf-Merker ab und speichert gültige Rufbereitschaft bis in die Ansicht", async () => {
    const { Bereitschaft } = await import("../src/ansichten/bereitschaft.jsx");
    const raum = "c1-bereitschaft-kern";
    const personen = [basisPerson("l1", "leitung"), basisPerson("p1", "mitarbeiter"), basisPerson("p2", "mitarbeiter")];
    await B.bestandSchreiben(laden(), raum, { version: 9, mandanten: [basisBetrieb("m1", personen)] }, { durch: "Prüfung" });
    const tL = await tokenFuer(raum, "l1", "leitung");
    const getB = () => daten(new Request(`http://${WIRT}/api/bestand`, { headers: kopf(tL) }), {}).then(lese);
    const putB = (bestand, etag) => daten(new Request(`http://${WIRT}/api/bestand`, {
      method: "PUT",
      headers: kopf(tL, { "content-type": "application/json" }),
      body: JSON.stringify({ bestand, etag }),
    }), {}).then(lese);

    const stand0 = await getB();
    const schlecht = structuredClone(stand0.bestand);
    schlecht.mandanten[0].dienstarten.push({ id: "X", kurz: "X", name: "Falsch", start: "17:00", ende: "07:00", pause: 0, form: "regel", rufbereitschaft: true, mindest: { mo_do: 0, fr: 0, sa: 0, so: 0 } });
    const abgewiesen = await putB(schlecht, stand0.etag);
    expect(abgewiesen.status).toBe(422);
    expect(abgewiesen.code).toBe("DIENSTART_RUFMERKER_OHNE_FORM");

    const gut = structuredClone(stand0.bestand);
    gut.mandanten[0].dienstarten.push({
      id: "RB", kurz: "RB", name: "Rufbereitschaft", start: "17:00", ende: "07:00", pause: 0,
      form: "ruf", rufbereitschaft: true, ruhezeitNeutral: true, faktor: 0.125, mindest: { mo_do: 1, fr: 1, sa: 1, so: 1 },
    });
    gut.mandanten[0].abweichungen["p1|2026-12-18"] = "RB";
    gut.mandanten[0].abweichungen["p2|2026-12-18"] = "RB";
    const ok = await putB(gut, stand0.etag);
    expect(ok.status).toBe(200);

    const geladen = (await getB()).bestand.mandanten[0];
    const html = renderToStaticMarkup(h(Bereitschaft, { sitz: { mandant: geladen, person: geladen.personen[0] }, akt: {}, oeffneTag: () => {} }));
    expect(html).toContain("Diese Woche besetzt");
    expect(html).toContain("13");
    expect(html).toContain("Nachnamep1");
    expect(html).toContain("Rückfall: Nachnamep2");
    expect(html).toContain("nicht besetzt");
  });
});

describe("4. einladungen (Stapeleinladung bestätigter Adressen; B-06 unbestätigte bleiben gesperrt)", () => {
  it("bestätigt über den echten Code-Weg, lädt nur bestätigte Adressen ein, löst Link ein und meldet die Person an", async () => {
    const { tokenAusFragment } = await import("../src/ansichten/einladungen.jsx");
    const raum = "c1-einladung-stapel";
    const personen = [
      basisPerson("l1", "leitung"),
      basisPerson("best1", "mitarbeiter", { email: "best1@example.invalid" }),
      basisPerson("unbest1", "mitarbeiter", { email: "unbest1@example.invalid" }),
    ];
    await B.bestandSchreiben(laden(), raum, { version: 9, mandanten: [basisBetrieb("m1", personen)] }, { durch: "Prüfung" });
    const leitungCode = "C1EA-LEIT-0001";
    await kontoSchreiben(laden(), ablageSchluessel(leitungCode), {
      name: "Test l1", bestand: raum, rolle: "leitung", person: "l1", betrieb: 0, mandantId: "m1", demo: false, angelegt: "2026-01-01T00:00:00.000Z",
    });
    const loginL = await lese(await daten(new Request(`http://${WIRT}/api/anmelden`, {
      method: "POST", headers: kopf(null, { "content-type": "application/json" }), body: JSON.stringify({ zugangscode: leitungCode }),
    }), {}));
    const tL = loginL.token;
    const tBestVor = await tokenFuer(raum, "best1", "mitarbeiter");

    // Vor Bestätigung: beide stehen auf adresse-unbestaetigt
    const vVor = await lese(await stapel(new Request(`http://${WIRT}/api/einladung/stapel`, {
      method: "POST", headers: kopf(tL, { "content-type": "application/json" }), body: JSON.stringify({ aktion: "vorschau" }),
    }), {}));
    expect(vVor.personen.find((p) => p.id === "best1").stand).toBe("adresse-unbestaetigt");
    expect(vVor.personen.find((p) => p.id === "unbest1").stand).toBe("adresse-unbestaetigt");

    // Echte Mailbestätigung für best1 anfordern und einlösen
    const anf = await lese(await zustellung(new Request(`http://${WIRT}/zustellung/mailbestaetigung/anfordern`, {
      method: "POST", headers: kopf(tBestVor, { "content-type": "application/json" }), body: "{}",
    }), {}));
    expect(anf.status).toBe(200);
    const code = /Bestätigungscode:\s*([A-Z0-9-]+)/.exec(post.mails[0].text)[1];
    const conf = await lese(await zustellung(new Request(`http://${WIRT}/zustellung/mailbestaetigung/bestaetigen`, {
      method: "POST", headers: kopf(tBestVor, { "content-type": "application/json" }), body: JSON.stringify({ code }),
    }), {}));
    expect(conf.status).toBe(200);
    post.mails.length = 0;

    // Jetzt ist nur best1 einladbar; unbest1 bleibt strikt gesperrt (B-06 nicht öffnen!)
    const vNach = await lese(await stapel(new Request(`http://${WIRT}/api/einladung/stapel`, {
      method: "POST", headers: kopf(tL, { "content-type": "application/json" }), body: JSON.stringify({ aktion: "vorschau" }),
    }), {}));
    expect(vNach.personen.find((p) => p.id === "best1").stand).toBe("einladbar");
    expect(vNach.personen.find((p) => p.id === "unbest1").stand).toBe("adresse-unbestaetigt");

    const start = await lese(await stapel(new Request(`http://${WIRT}/api/einladung/stapel`, {
      method: "POST", headers: kopf(tL, { "content-type": "application/json" }),
      body: JSON.stringify({ aktion: "start", personIds: ["best1", "unbest1"], bestaetigung: { zugangscode: leitungCode } }),
    }), {}));
    expect(start.status).toBe(200);
    await S.stapelLauf(laden());
    expect(post.mails).toHaveLength(1);
    expect(post.mails[0].an).toBe("best1@example.invalid");

    const status = await lese(await stapel(new Request(`http://${WIRT}/api/einladung/stapel`, {
      method: "POST", headers: kopf(tL, { "content-type": "application/json" }), body: JSON.stringify({ aktion: "status" }),
    }), {}));
    expect(status.stapel.zaehler).toMatchObject({ gesendet: 1, fehler: 1 });
    expect(status.stapel.posten.find((p) => p.person.id === "unbest1")).toMatchObject({ stand: "fehler", grund: "adresse-unbestaetigt" });

    // Token aus Fragment extrahieren, einlösen, mit neuem Zugangscode anmelden
    const fragment = post.mails[0].text.match(/#einladung=[A-Za-z0-9_%-]+/)[0];
    const token = tokenAusFragment(fragment);
    expect(token).toBeTruthy();
    const angenommen = await lese(await einladung(new Request(`http://${WIRT}/api/einladung/annehmen`, {
      method: "POST", headers: kopf(null, { "content-type": "application/json" }), body: JSON.stringify({ einladung: token }),
    }), {}));
    expect(angenommen.status).toBe(200);
    const loginMa = await lese(await daten(new Request(`http://${WIRT}/api/anmelden`, {
      method: "POST", headers: kopf(null, { "content-type": "application/json" }), body: JSON.stringify({ zugangscode: angenommen.zugangscode }),
    }), {}));
    expect(loginMa).toMatchObject({ status: 200, rolle: "mitarbeiter", person: "best1" });
    expect(await E.aktiverZugangVorhanden(laden(), { raum, bestand: (await B.bestandLesen(laden(), raum)).bestand, mandantId: "m1", person: "best1" })).toBe(true);
    expect(await MB.adresseBestaetigt(laden(), raum, "m1", "unbest1", "unbest1@example.invalid")).toBe(false);
  });

  it("kandidaten fällt bei unlesbarer Adressbestätigung fail-closed auf 503 zurück", async () => {
    const bestand = { version: 9, mandanten: [basisBetrieb("m1", [basisPerson("l1", "leitung"), basisPerson("a1", "mitarbeiter", { email: "a1@example.invalid" })])] };
    const kaputt = {
      list: async () => ({ blobs: [] }),
      get: async (k) => { if (String(k).startsWith("mailbest:")) throw new Error("Ablage nicht lesbar"); return null; },
    };
    const r = await S.kandidaten(kaputt, { sitzung: { rolle: "leitung", person: "l1", mandantId: "m1", betrieb: 0, bestand: "c1-kaputt" }, bestand });
    expect(r).toMatchObject({ ok: false, status: 503 });
  });
});
