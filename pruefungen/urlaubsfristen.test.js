/* Urlaubsübertrag und Fristen (Betreiberauftrag 13.12.2026, 13 Uhr): reine Rechnung, feste Stichtage, keine Uhr. */
import { describe, it, expect } from "vitest";
import { urlaubsfristenRechnen, einstellungVon, einstellungFehler, wirksameEreignisse, verfallPruefen, hinweisEntwurf,
  verbrauchAusTagen, EREIGNIS_FORMEN, monatsende } from "../server/lib/urlaubsfristen.mjs";

const EIN = { ab: 2027, tilgung: "fruehesteFrist", hinweisVorlaufTage: 92, regeln: {} };
const tage = (von, n) => Array.from({ length: n }, (_, i) => ({ datum: new Date(Date.UTC(+von.slice(0, 4), +von.slice(5, 7) - 1, +von.slice(8, 10) + i)).toISOString().slice(0, 10), tage: 1 }));
const rechne = (e) => urlaubsfristenRechnen({ einstellung: EIN, stichtag: "2027-06-01", bisJahr: 2027, ansprueche: { 2027: 30, 2028: 30, 2029: 30 },
  arbeitstage: { 2027: 5, 2028: 5, 2029: 5 }, eintritt: "2020-01-01", ...e });
const p = (r, jahr, art) => r.posten.find((x) => x.jahr === jahr && x.art === art);
let n = 0;
const ev = (typ, am, f) => ({ id: `e${++n}`, typ, am: `${am}T09:00:00.000Z`, von: { personId: "L", rolle: "leitung" }, ...f });
const aufteilung = (jahr) => ev("aufteilung", `${jahr}-01-02`, { jahr, tage: { mindest: 20, vertrag: 10 } });
/** Vollständiger Hinweis samt Kenntnisnahme. */
const hinweisMit = (am, posten, kenntnisAm = am, extra = {}) => {
  const h = ev("hinweis", am, { posten, aufforderung: true, belehrung: true, kanal: "mitteilung", ...extra });
  return kenntnisAm ? [h, ev("kenntnisnahme", kenntnisAm, { hinweisId: h.id, weg: "app" })] : [h];
};

describe("Einstellung", () => {
  it("ohne gültige Einstellung führt der Betrieb keine Fristen", () => {
    expect(einstellungVon({ einstellungen: {} })).toBe(null);
    expect(einstellungVon({ einstellungen: { urlaubsfristen: { ab: 1 } } })).toBe(null);
    expect(einstellungVon({ einstellungen: { urlaubsfristen: { ab: 2027 } } })).toEqual({ ab: 2027, tilgung: "gesetzlichZuerst", hinweisVorlaufTage: 92, regeln: {} });
  });
  it("eine Mehrurlaubsregel braucht eine Fundstelle", () => {
    expect(einstellungFehler({ ab: 2027, regeln: { tarif: { verfallMonate: 3 } } })).toMatch(/Fundstelle/);
    expect(einstellungFehler({ ab: 2027, regeln: { tarif: { verfallMonate: 3, fundstelle: "TV § 12" } } })).toBe(null);
    expect(einstellungFehler({ ab: 2027, regeln: { gesetz: {} } })).toMatch(/tarif/);
  });
});

describe("Übertrag ohne doppelte Gutschrift", () => {
  it("der Rest eines Jahres ist der Übertrag des nächsten — abgeleitet, wiederholt gleich", () => {
    const e = { stichtag: "2028-02-01", bisJahr: 2028, verbrauch: tage("2027-07-01", 25) };
    const a = rechne(e), b = rechne(e);
    expect(a).toEqual(b);
    expect(a.jahre[2027]).toMatchObject({ anspruch: 30, rest: 5 });
    expect(a.jahre[2028]).toMatchObject({ uebertrag: 5, anspruch: 30 });
    expect(a.rest).toBe(35);
  });
  it("kein pauschaler Verfall am 31.12., 31.03. oder nach 15 Monaten ohne Hinweis", () => {
    const r = rechne({ stichtag: "2029-06-01", bisJahr: 2029, verbrauch: [] });
    expect(p(r, 2027, "unbestimmt").rest).toBe(30);
    expect(p(r, 2027, "unbestimmt").verfallen).toBe(0);
    expect(p(r, 2027, "unbestimmt").kette.map((s) => s.ergebnis)).toEqual(["uebertragen", "uebertragen", "offen"]);
    expect(p(r, 2027, "unbestimmt").naechsteFrist.am).toBe("2029-12-31");
    expect(r.rest).toBe(90);
  });
  it("Altbestand (bisheriger Urlaubsübertrag) wird einmal übernommen und zur Prüfung gekennzeichnet", () => {
    const r = rechne({ altbestand: 4 });
    expect(p(r, 2026, "unbestimmt")).toMatchObject({ uebernommen: 4, rest: 4 });
    expect(p(r, 2026, "unbestimmt").pruefen.join()).toMatch(/Altbestand/);
    expect(r.jahre[2027].uebertrag).toBe(4);
  });
  it("Übernahme ordnet den Altbestand zu; der Rest bleibt; doppelte Übernahme zählt nur einmal", () => {
    const u = ev("uebernahme", "2027-01-05", { jahr: 2026, art: "mindest", tage: 3, grund: "Bestand Altsystem" });
    const r = rechne({ altbestand: 4, ereignisse: [u, { ...u, id: "zweit" }] });
    expect(p(r, 2026, "mindest").rest).toBe(3);
    expect(p(r, 2026, "unbestimmt").rest).toBe(1);
    expect(r.rest).toBe(34);
    expect(r.pruefen.join()).toMatch(/doppelt/);
  });
  it("Verbrauch tilgt zuerst das älteste Anspruchsjahr", () => {
    const u = ev("uebernahme", "2027-01-05", { jahr: 2026, art: "mindest", tage: 3, grund: "Altsystem" });
    const r = rechne({ ereignisse: [u, aufteilung(2027)], verbrauch: tage("2027-02-01", 5) });
    expect(p(r, 2026, "mindest").rest).toBe(0);
    expect(p(r, 2027, "mindest").rest).toBe(18);
    expect(p(r, 2027, "vertrag").rest).toBe(10);
  });
  it("Tilgung „mehrurlaubZuerst“ belastet zuerst den Mehrurlaub", () => {
    const r = urlaubsfristenRechnen({ einstellung: { ...EIN, tilgung: "mehrurlaubZuerst" }, stichtag: "2027-06-01", bisJahr: 2027,
      ansprueche: { 2027: 30 }, arbeitstage: { 2027: 5 }, ereignisse: [aufteilung(2027)], verbrauch: tage("2027-02-01", 5) });
    expect(p(r, 2027, "vertrag").rest).toBe(5);
    expect(p(r, 2027, "mindest").rest).toBe(20);
  });
  it("mehr genommen als vorhanden: negativ und zur Prüfung, nie still", () => {
    const r = rechne({ verbrauch: tage("2027-02-01", 32) });
    expect(p(r, 2027, "unbestimmt").rest).toBe(-2);
    expect(p(r, 2027, "unbestimmt").pruefen.join()).toMatch(/Mehr Urlaub/);
  });
});

describe("Mitwirkung und Fristen (gesetzlicher Urlaub)", () => {
  const posten27 = [{ jahr: 2027, art: null, tage: 20, fristEnde: "2027-12-31" }];
  it("vollständiger, rechtzeitiger Hinweis mit Kenntnisnahme: Verfall zum 31.12. möglich, aber nicht vollzogen", () => {
    const r = rechne({ stichtag: "2028-01-10", bisJahr: 2028, ereignisse: [aufteilung(2027), ...hinweisMit("2027-09-01", posten27)] });
    const m = p(r, 2027, "mindest");
    expect(m.status).toBe("verfallReif");
    expect(m.verfallReif).toEqual([{ frist: "2027-12-31", tage: 20, regel: "gesetzlich" }]);
    expect(m.rest).toBe(20);   // nichts verfällt ohne Feststellung
    expect(m.verfallen).toBe(0);
  });
  it("versendet ohne Kenntnisnahme genügt nicht — der Urlaub wird übertragen", () => {
    const r = rechne({ stichtag: "2028-01-10", bisJahr: 2028, ereignisse: [aufteilung(2027), ...hinweisMit("2027-09-01", posten27, null)] });
    const m = p(r, 2027, "mindest");
    expect(m.kette[0]).toMatchObject({ frist: "2027-12-31", ergebnis: "uebertragen" });
    expect(m.kette[0].gruende.join()).toMatch(/Versand allein genügt nicht/);
    expect(m.naechsteFrist.am).toBe("2028-12-31");
  });
  it("ohne Aufforderung oder Belehrung kein Verfall", () => {
    const r = rechne({ stichtag: "2028-01-10", bisJahr: 2028, ereignisse: [aufteilung(2027), ...hinweisMit("2027-09-01", posten27, "2027-09-01", { belehrung: false })] });
    expect(p(r, 2027, "mindest").kette[0].ergebnis).toBe("uebertragen");
  });
  it("zu später Hinweis ist nicht rechtzeitig", () => {
    const r = rechne({ stichtag: "2028-01-10", bisJahr: 2028, ereignisse: [aufteilung(2027), ...hinweisMit("2027-12-20", posten27)] });
    expect(p(r, 2027, "mindest").kette[0].gruende.join()).toMatch(/Nicht rechtzeitig/);
  });
  it("ohne Arbeitstage je Woche ist Rechtzeitigkeit nicht prüfbar — Anspruch bleibt", () => {
    const r = rechne({ arbeitstage: {}, stichtag: "2028-01-10", bisJahr: 2028, ereignisse: [aufteilung(2027), ...hinweisMit("2027-09-01", posten27)] });
    expect(p(r, 2027, "mindest").kette[0].ergebnis).toBe("uebertragen");
  });
  it("Hinweis nennt zu wenige Tage: nur der genannte Teil ist abgedeckt", () => {
    const r = rechne({ stichtag: "2028-01-10", bisJahr: 2028, ereignisse: [aufteilung(2027), ...hinweisMit("2027-09-01", [{ jahr: 2027, art: "mindest", tage: 12, fristEnde: "2027-12-31" }])] });
    const m = p(r, 2027, "mindest");
    expect(m.verfallReif[0].tage).toBe(12);
    expect(m.kette[1]).toMatchObject({ frist: "2028-12-31", ergebnis: "offen" });
  });
  it("dokumentierter Übertragungsgrund verschiebt die Frist auf den 31.03.", () => {
    const g = ev("uebertragungsgrund", "2027-11-01", { jahr: 2027, grund: "betrieblich", text: "Personalengpass Station 3" });
    const r = rechne({ stichtag: "2027-11-15", ereignisse: [aufteilung(2027), g] });
    expect(p(r, 2027, "mindest").naechsteFrist).toMatchObject({ am: "2028-03-31", regel: "uebertragungsgrund" });
  });
  it("Hinweis fällig im Vorlauf vor der Frist, mit Entwurfstext", () => {
    const r = rechne({ stichtag: "2027-10-01", ereignisse: [aufteilung(2027)], verbrauch: tage("2027-03-01", 10) });
    expect(r.hinweiseFaellig.map((f) => [f.art, f.tage, f.fristEnde])).toEqual([["mindest", 10, "2027-12-31"], ["vertrag", 10, "2027-12-31"]]);
    const t = hinweisEntwurf(r.hinweiseFaellig, "2027-10-01");
    expect(t.entwurf).toBe(true);
    expect(t.text).toMatch(/10 Tage gesetzlicher Mindesturlaub, zu nehmen bis 31\.12\.2027/);
    expect(rechne({ stichtag: "2027-06-01", ereignisse: [aufteilung(2027)] }).hinweiseFaellig).toEqual([]);
  });
});

describe("Mehrurlaub nach Tarif oder Vertrag", () => {
  it("ohne hinterlegte Regel gilt das Gesetz", () => {
    const r = rechne({ ereignisse: [aufteilung(2027)] });
    expect(p(r, 2027, "vertrag").gesetzlich).toBe(true);
    expect(p(r, 2027, "vertrag").hinweisRegel).toMatch(/Gesetz/);
  });
  it("Regel ohne Hinweispflicht: Frist nach Fundstelle, aber zur Prüfung", () => {
    const ein = { ...EIN, regeln: { vertrag: { verfallMonate: 3, mitwirkung: false, fundstelle: "AV § 7 Abs. 2" } } };
    const r = urlaubsfristenRechnen({ einstellung: ein, stichtag: "2028-04-02", bisJahr: 2028, ansprueche: { 2027: 30, 2028: 30 }, arbeitstage: { 2027: 5 }, ereignisse: [aufteilung(2027)] });
    const v = p(r, 2027, "vertrag");
    expect(v.kette[0]).toMatchObject({ frist: "2028-03-31", regel: "regel", ergebnis: "verfallReif" });
    expect(v.pruefen.join()).toMatch(/Wirksamkeit prüfen/);
    expect(verfallPruefen(r, { jahr: 2027, art: "vertrag", fristEnde: "2028-03-31", tage: 10 }, "2028-04-02")).toMatch(/Prüfung offen/);
  });
});

describe("Langandauernde Arbeitsunfähigkeit", () => {
  it("ganzes Urlaubsjahr arbeitsunfähig: 15-Monats-Frist, ohne Hinweis möglich, stets zur Prüfung, nie festgestellt", () => {
    const au = ev("arbeitsunfaehigkeit", "2027-02-01", { vonTag: "2026-11-01", bisTag: null, nachweis: true, langandauernd: true });
    const r = rechne({ stichtag: "2029-04-02", bisJahr: 2029, ereignisse: [au] });
    const x = p(r, 2027, "unbestimmt");
    expect(x.kette.at(-1)).toMatchObject({ frist: "2029-03-31", regel: "arbeitsunfaehigkeit", ergebnis: "verfallReif" });
    expect(x.pruefen.join()).toMatch(/gesondert prüfen/);
    expect(x.rest).toBe(30);
    expect(verfallPruefen(r, { jahr: 2027, art: "unbestimmt", fristEnde: "2029-03-31", tage: 30 }, "2029-04-02")).toBeTruthy();
  });
  it("AU beginnt im Jahr ohne vorherigen Hinweis: kein Verfall nach 15 Monaten (9 AZR 401/19)", () => {
    const au = ev("arbeitsunfaehigkeit", "2027-08-01", { vonTag: "2027-07-01", bisTag: null, nachweis: true, langandauernd: true });
    const r = rechne({ stichtag: "2029-04-02", bisJahr: 2029, ereignisse: [au] });
    expect(p(r, 2027, "unbestimmt").kette.at(-1).ergebnis).toBe("erhalten");
  });
  it("AU endet vor Ablauf der 15 Monate: Frist des Genesungsjahres mit Hinweis", () => {
    const au = ev("arbeitsunfaehigkeit", "2027-02-01", { vonTag: "2026-11-01", bisTag: "2028-05-31", nachweis: true, langandauernd: true });
    const r = rechne({ stichtag: "2028-07-01", bisJahr: 2028, ereignisse: [au] });
    const x = p(r, 2027, "unbestimmt");
    expect(x.kette[0].ergebnis).toBe("uebertragen");
    expect(x.naechsteFrist.am).toBe("2028-12-31");
  });
  it("15-Monats-Frist am Fristtag selbst noch offen, erst ab dem Folgetag verfallReif (wie reguläre Fristen)", () => {
    const au = ev("arbeitsunfaehigkeit", "2027-02-01", { vonTag: "2026-11-01", bisTag: null, nachweis: true, langandauernd: true });
    const amTag = p(rechne({ stichtag: "2029-03-31", bisJahr: 2029, ereignisse: [au] }), 2027, "unbestimmt");
    expect(amTag.kette.at(-1)).toMatchObject({ frist: "2029-03-31", regel: "arbeitsunfaehigkeit", ergebnis: "offen" });
    expect(amTag.verfallReif).toEqual([]);
    expect(amTag.naechsteFrist).toMatchObject({ am: "2029-03-31", regel: "arbeitsunfaehigkeit" });
    const danach = p(rechne({ stichtag: "2029-04-01", bisJahr: 2029, ereignisse: [au] }), 2027, "unbestimmt");
    expect(danach.kette.at(-1)).toMatchObject({ frist: "2029-03-31", regel: "arbeitsunfaehigkeit", ergebnis: "verfallReif" });
    expect(danach.verfallReif).toEqual([{ frist: "2029-03-31", tage: 30, regel: "arbeitsunfaehigkeit" }]);
  });
});

describe("§ 9 BUrlG, Austritt, Arbeitszeitmodell", () => {
  it("nachgewiesene AU im Urlaub: Tage gutgeschrieben ab Erfassung; ohne Nachweis zur Prüfung", () => {
    const au = ev("arbeitsunfaehigkeit", "2027-03-10", { vonTag: "2027-03-02", bisTag: "2027-03-03", nachweis: true, langandauernd: false });
    const r = rechne({ ereignisse: [au], verbrauch: tage("2027-03-01", 5), krankImUrlaub: ["2027-03-02", "2027-03-03", "2027-03-04"] });
    expect(p(r, 2027, "unbestimmt")).toMatchObject({ verbraucht: 5, gutschrift9: 2, rest: 27 });
    expect(r.pruefen.join()).toMatch(/ohne erfassten ärztlichen Nachweis an 1 Tag/);
  });
  it("Austritt: Abgeltung statt Verfall, zur Prüfung", () => {
    const r = rechne({ austritt: "2027-08-31", stichtag: "2027-09-15" });
    const x = p(r, 2027, "unbestimmt");
    expect(x.status).toBe("abgeltung");
    expect(x.kette[0]).toMatchObject({ frist: "2027-08-31", ergebnis: "abgeltung" });
    expect(r.posten.some((y) => y.jahr === 2028)).toBe(false);
  });
  it("unterjähriger Eintritt: Jahre vor dem Eintritt haben keinen Posten", () => {
    const r = rechne({ eintritt: "2028-04-01", stichtag: "2028-06-01", bisJahr: 2028 });
    expect(r.posten.map((x) => x.jahr)).toEqual([2028]);
  });
  it("Wechsel der Arbeitstage je Woche: Rest wird nicht umgerechnet, nur gekennzeichnet", () => {
    const r = rechne({ arbeitstage: { 2027: 5, 2028: 3 }, stichtag: "2028-02-01", bisJahr: 2028 });
    expect(p(r, 2027, "unbestimmt").pruefen.join()).toMatch(/nicht automatisch/);
    expect(p(r, 2027, "unbestimmt").rest).toBe(30);
  });
});

describe("Feststellung, Korrektur und Historie", () => {
  const posten27 = [{ jahr: 2027, art: null, tage: 20, fristEnde: "2027-12-31" }];
  it("Feststellung nur bei verfallReif ohne Prüfpunkte, nach Fristablauf, im abgedeckten Umfang", () => {
    const evs = [aufteilung(2027), ...hinweisMit("2027-09-01", posten27)];
    const r = rechne({ stichtag: "2028-01-10", bisJahr: 2028, ereignisse: evs });
    expect(verfallPruefen(r, { jahr: 2027, art: "mindest", fristEnde: "2027-12-31", tage: 21 }, "2028-01-10")).toMatch(/Höchstens/);
    expect(verfallPruefen(r, { jahr: 2027, art: "mindest", fristEnde: "2027-12-31", tage: 20 }, "2027-12-31")).toMatch(/nicht abgelaufen/);
    expect(verfallPruefen(r, { jahr: 2027, art: "mindest", fristEnde: "2028-12-31", tage: 1 }, "2028-01-10")).toBeTruthy();
    expect(verfallPruefen(r, { jahr: 2027, art: "mindest", fristEnde: "2027-12-31", tage: 20 }, "2028-01-10")).toBe(null);
    const v = ev("verfall", "2028-01-10", { jahr: 2027, art: "mindest", fristEnde: "2027-12-31", tage: 20, begruendung: "Hinweis 01.09., bestätigt" });
    const r2 = rechne({ stichtag: "2028-01-10", bisJahr: 2028, ereignisse: [...evs, v] });
    expect(p(r2, 2027, "mindest")).toMatchObject({ verfallen: 20, rest: 0, status: "verfallen" });
    expect(r2.jahre[2028].uebertrag).toBe(10);
    /* Storno hebt die Feststellung auf; beide bleiben in der Liste. */
    const s = ev("storno", "2028-01-11", { bezug: v.id, grund: "irrtümlich" });
    const r3 = rechne({ stichtag: "2028-01-11", bisJahr: 2028, ereignisse: [...evs, v, s] });
    expect(p(r3, 2027, "mindest").rest).toBe(20);
    expect(wirksameEreignisse([...evs, v, s]).map((x) => x.id)).not.toContain(v.id);
  });
  it("Korrektur wirkt ab ihrem Zeitpunkt, nicht rückwirkend", () => {
    const k = ev("korrektur", "2028-02-01", { jahr: 2027, art: "unbestimmt", tage: 2, grund: "Nachberechnung" });
    const r = rechne({ stichtag: "2028-03-01", bisJahr: 2028, ereignisse: [k] });
    expect(r.jahre[2027].rest).toBe(30);
    expect(p(r, 2027, "unbestimmt").rest).toBe(32);
  });
  it("Jahresstand: Abweichung vom festgehaltenen Stand wird gemeldet", () => {
    const j = ev("jahresstand", "2028-01-02", { jahr: 2027, posten: [{ jahr: 2027, art: "unbestimmt", rest: 28 }] });
    expect(rechne({ stichtag: "2028-01-05", bisJahr: 2028, ereignisse: [j] }).pruefen.join()).toMatch(/weicht/);
  });
  it("Ereignisformen", () => {
    expect(EREIGNIS_FORMEN.korrektur({ jahr: 2027, art: "mindest", tage: 0, grund: "x" })).toMatch(/ungleich 0/);
    expect(EREIGNIS_FORMEN.kenntnisnahme({ hinweisId: "h1", weg: "unterschrift" })).toMatch(/Nachweis/);
    expect(EREIGNIS_FORMEN.kenntnisnahme({ hinweisId: "h1", weg: "app" })).toBe(null);
    expect(EREIGNIS_FORMEN.hinweis({ posten: [{ jahr: 2027, tage: 3, fristEnde: "2027-12-31" }], aufforderung: true, belehrung: true, kanal: "papier" })).toBe(null);
    for (const d of ["2026-02-30", "2026-02-29", "2026-04-31"]) {
      expect(EREIGNIS_FORMEN.halbtag({ datum: d })).toBeTruthy();
      expect(EREIGNIS_FORMEN.arbeitsunfaehigkeit({ vonTag: d, bisTag: null, nachweis: true, langandauernd: false })).toBeTruthy();
      expect(EREIGNIS_FORMEN.hinweis({ posten: [{ jahr: 2027, tage: 3, fristEnde: d }], aufforderung: true, belehrung: true, kanal: "papier" })).toBeTruthy();
      expect(verbrauchAusTagen([d])).toEqual([]);
    }
    expect(EREIGNIS_FORMEN.halbtag({ datum: "2024-02-29" })).toBe(null);
    expect(verbrauchAusTagen(["2024-02-29", "2026-02-30"])).toEqual([{ datum: "2024-02-29", tage: 1 }]);
    expect(monatsende(2027, 3)).toBe("2028-03-31");
  });
});

describe("Nachprüfung 13.12.: Altbestand, Überziehung, Aufhebung, Formen", () => {
  const E = (x) => ({ ...EIN, ...x });
  it("Teilübernahme verdrängt den Altbestand nicht (10 alt, 2 übernommen → 2 + 8)", () => {
    const r = rechne({ altbestand: 10, einstellung: E({ altbestandJahr: 2027 }), ereignisse: [ev("uebernahme", "2027-02-01", { jahr: 2026, art: "zusatz", tage: 2, grund: "x" })] });
    expect([p(r, 2026, "zusatz").rest, p(r, 2026, "unbestimmt").rest, r.rest]).toEqual([2, 8, 40]);
  });
  it("Übernahmen über dem Altbestand: zur Prüfung, nichts abgezogen", () => {
    const r = rechne({ altbestand: 2, einstellung: E({ altbestandJahr: 2027 }), ereignisse: [ev("uebernahme", "2027-02-01", { jahr: 2026, art: "mindest", tage: 5, grund: "x" })] });
    expect(r.rest).toBe(35);
    expect(r.pruefen.join()).toMatch(/übersteigen/);
  });
  it("negativer Altbestand wird verrechnet, Summe und Jahreswerte stimmen überein", () => {
    const r = rechne({ altbestand: -3, einstellung: E({ altbestandJahr: 2027 }) });
    expect(r.rest).toBe(27);
    expect(r.jahre[2027].rest).toBe(27);
    expect(p(r, 2026, "unbestimmt").pruefen.join()).toMatch(/Negativer Altbestand/);
  });
  it("Überziehung des Vorjahres wird mit dem Anspruch des Folgejahres verrechnet", () => {
    const r = rechne({ stichtag: "2028-06-01", bisJahr: 2028, verbrauch: tage("2027-03-01", 33) });
    expect([r.jahre[2027].rest, r.jahre[2028].uebertrag, r.rest, p(r, 2027, "unbestimmt").rest, p(r, 2028, "unbestimmt").rest]).toEqual([-3, -3, 27, 0, 27]);
  });
  it("Bezugsjahr vor dem Fristenbeginn: Altbestand mit den Jahren dazwischen fortgeschrieben (nichts verloren)", () => {
    const r = urlaubsfristenRechnen({ einstellung: E({ ab: 2028, altbestandJahr: 2027 }), stichtag: "2028-02-01", bisJahr: 2028,
      ansprueche: { 2027: 30, 2028: 30 }, arbeitstage: { 2028: 5 }, eintritt: "2020-01-01", altbestand: 12, verbrauch: tage("2027-03-01", 20) });
    expect(p(r, 2027, "unbestimmt").rest).toBe(22);
    expect(r.jahre[2028].uebertrag).toBe(22);
  });
  it("Bezugsjahr nach dem Fristenbeginn: nicht doppelt angerechnet, zur Prüfung", () => {
    const r = rechne({ altbestand: 5, einstellung: E({ altbestandJahr: 2028 }) });
    expect(r.rest).toBe(30);
    expect(r.pruefen.join()).toMatch(/nicht angerechnet/);
  });
  it("Aufhebung einer Korrektur wirkt ab ihrem Tag, nicht in das abgeschlossene Jahr", () => {
    const k = ev("korrektur", "2027-03-01", { jahr: 2027, art: "unbestimmt", tage: 5, grund: "x" });
    const s = ev("storno", "2028-05-01", { bezug: k.id, grund: "y" });
    const r = rechne({ stichtag: "2028-06-01", bisJahr: 2028, ereignisse: [k, s] });
    expect([r.jahre[2027].rest, r.jahre[2028].uebertrag, r.rest]).toEqual([35, 35, 60]);
  });
  it("Aufhebung einer Arbeitsunfähigkeit nimmt die § 9-Gutschrift ab ihrem Tag zurück", () => {
    const a = ev("arbeitsunfaehigkeit", "2027-03-10", { vonTag: "2027-03-02", bisTag: "2027-03-03", nachweis: true, langandauernd: false });
    const s = ev("storno", "2028-02-01", { bezug: a.id, grund: "Bescheinigung falsch zugeordnet" });
    const r = rechne({ stichtag: "2028-03-01", bisJahr: 2028, verbrauch: tage("2027-03-01", 5), ereignisse: [a, s] });
    expect([r.jahre[2027].rest, r.rest]).toEqual([27, 55]);
  });
  it("Formen: Text und Mitteilungsbezug am Hinweis begrenzt, Art am Prüfvermerk geprüft", () => {
    const h = { posten: [{ jahr: 2027, tage: 3, fristEnde: "2027-12-31" }], aufforderung: true, belehrung: true, kanal: "papier" };
    expect(EREIGNIS_FORMEN.hinweis({ ...h, text: "x".repeat(4001) })).toMatch(/4000/);
    expect(EREIGNIS_FORMEN.hinweis({ ...h, nachrichtId: { a: 1 } })).toMatch(/Mitteilung/);
    expect(EREIGNIS_FORMEN.hinweis({ ...h, posten: Array(51).fill(h.posten[0]) })).toBeTruthy();
    expect(EREIGNIS_FORMEN.pruefvermerk({ art: "erfunden", text: "x" })).toMatch(/Art/);
    expect(einstellungFehler({ ab: 2027, altbestandJahr: "2027" })).toMatch(/Bezugsjahr/);
  });
});

describe("Übertrag: aufgehobene Einträge", () => {
  const au = (am, extra = {}) => ev("arbeitsunfaehigkeit", am, { vonTag: "2027-03-02", bisTag: "2027-03-03", nachweis: true, langandauernd: false, ...extra });
  const urlaub = { verbrauch: tage("2027-03-01", 5), krankImUrlaub: ["2027-03-02", "2027-03-03"] };
  it("§ 9: aufgehobene und neu erfasste Arbeitsunfähigkeit — Gutschrift bleibt, einfach, ohne Prüfpunkt", () => {
    for (const storniertAm of ["2027-03-02", "2027-03-12"]) {
      const a = au("2027-03-02", { bisTag: null });
      const r = rechne({ ...urlaub, ereignisse: [a, ev("storno", storniertAm, { bezug: a.id, grund: "Ende falsch" }), au(storniertAm)] });
      expect(p(r, 2027, "unbestimmt")).toMatchObject({ gutschrift9: 2, rest: 27 });
      expect(r.pruefen).toEqual([]);
    }
  });
  it("§ 9: neu erfasst vor dem Storno der alten — nie doppelt", () => {
    const a = au("2027-03-04");
    const r = rechne({ ...urlaub, ereignisse: [a, au("2027-03-05"), ev("storno", "2027-04-01", { bezug: a.id, grund: "doppelt" })] });
    expect(p(r, 2027, "unbestimmt")).toMatchObject({ gutschrift9: 2, rest: 27 });
  });
  it("§ 9: aufgehoben ohne Ersatz — nichts gutgeschrieben, zur Klärung", () => {
    const a = au("2027-03-10");
    const r = rechne({ ...urlaub, ereignisse: [a, ev("storno", "2027-03-10", { bezug: a.id, grund: "falsch" })] });
    expect(p(r, 2027, "unbestimmt")).toMatchObject({ gutschrift9: 0, rest: 25 });
    expect(r.pruefen.join()).toMatch(/an 2 Tagen/);
  });
  const u = (am, art = "mindest") => ev("uebernahme", am, { jahr: 2026, art, tage: 5, grund: "Altsystem" });
  const einst = { ...EIN, altbestandJahr: 2027 };
  it("aufgehobene Übernahme zählt nicht mehr in die Summe: kein Prüfpunkt, kein doppelter Stand", () => {
    for (const art of ["mindest", "zusatz"]) {
      const a = u("2027-01-05");
      const ereignisse = [a, ev("storno", "2027-04-10", { bezug: a.id, grund: "Art" }), u("2027-04-10", art)];
      for (const stichtag of ["2027-02-01", "2027-06-01"]) {
        const r = rechne({ altbestand: 5, einstellung: einst, stichtag, ereignisse });
        expect([r.rest, r.jahre[2027].rest, r.pruefen]).toEqual([35, 35, []]);
        expect(p(r, 2026, art).rest).toBe(5);
      }
    }
  });
  it("vor Fristenbeginn aufgehoben: wirkt gar nicht", () => {
    const a = u("2026-12-01");
    const r = rechne({ altbestand: 5, einstellung: einst, ereignisse: [a, ev("storno", "2026-12-02", { bezug: a.id, grund: "x" }), u("2026-12-03")] });
    expect([r.rest, p(r, 2026, "mindest").rest, r.pruefen]).toEqual([35, 5, []]);
  });
});

describe("Verrechnung: gesetzlich zuerst, abweichend nur mit Grundlage (8B)", () => {
  const betrieb = (e) => ({ einstellungen: { urlaubsfristen: { ab: 2027, ...e } } });
  it("ohne Grundlage wird eine abweichende Reihenfolge abgewiesen bzw. nicht angewandt; die Fristen bleiben an", () => {
    for (const tilgung of ["fruehesteFrist", "mehrurlaubZuerst"]) {
      expect(einstellungFehler({ ab: 2027, tilgung })).toMatch(/Grundlage/);
      expect(einstellungVon(betrieb({ tilgung })).tilgung).toBe("gesetzlichZuerst");
      expect(einstellungFehler({ ab: 2027, tilgung, tilgungGrundlage: "MTV § 9" })).toBe(null);
      expect(einstellungVon(betrieb({ tilgung, tilgungGrundlage: "MTV § 9" })).tilgung).toBe(tilgung);
    }
    expect(einstellungFehler({ ab: 2027, tilgung: "gesetzlichZuerst" })).toBe(null);
  });
});

describe("Halbe Urlaubstage nur aus Mehrurlaub (6B)", () => {
  const eingabe = { stichtag: "2027-06-01", bisJahr: 2027, ansprueche: { 2027: 30 }, verbrauch: tage("2027-02-01", 2),
    ereignisse: [ev("aufteilung", "2027-01-02", { jahr: 2027, tage: { mindest: 20, vertrag: 10 } })] };
  const r = (extra = [], e = EIN) => urlaubsfristenRechnen({ einstellung: e, ...eingabe, ereignisse: [...eingabe.ereignisse, ...extra] });
  const halb = (datum) => ev("halbtag", "2027-03-01", { datum });
  it("ohne halbe Tage byte-gleich, auch mit eingeschalteter Funktion", () => {
    expect(JSON.stringify(r([], { ...EIN, halbeTage: { grundlage: "TV" } }))).toBe(JSON.stringify(r()));
  });
  it("Einschalten nur mit Rechtsgrundlage", () => {
    expect(einstellungFehler({ ab: 2027, halbeTage: {} })).toMatch(/Rechtsgrundlage/);
    expect(einstellungVon({ einstellungen: { urlaubsfristen: { ab: 2027, halbeTage: { grundlage: "TV § 3" } } } }).halbeTage).toEqual({ grundlage: "TV § 3" });
  });
  it("0,5 Tage aus dem Mehrurlaub, gesetzlicher Urlaub unverändert", () => {
    const x = r([halb("2027-03-02")]);
    const rest = Object.fromEntries(x.posten.map((p) => [p.art, p.rest]));
    expect(rest).toEqual({ mindest: 18, vertrag: 9.5 });
    expect(x.jahre[2027]).toMatchObject({ rest: 27.5, halbeTage: 0.5 });
  });
  it("ohne Mehrurlaub oder neben einem ganzen Tag nicht angerechnet", () => {
    const ohne = urlaubsfristenRechnen({ einstellung: EIN, ...eingabe, ereignisse: [halb("2027-03-02")] });
    expect(ohne.rest).toBe(28);
    expect(ohne.halbUngedeckt).toHaveLength(1);
    expect(r([halb("2027-02-01")]).rest).toBe(28);
  });
});

describe("Halbe Tage nur bis zum gerechneten Jahr (6B)", () => {
  it("ein halber Tag im Folgejahr ändert den Stand bis bisJahr nicht", () => {
    const basis = [ev("aufteilung", "2027-01-02", { jahr: 2027, tage: { mindest: 20, vertrag: 10 } })];
    const r = (extra) => urlaubsfristenRechnen({ einstellung: EIN, stichtag: "2027-06-01", bisJahr: 2027, ansprueche: { 2027: 30, 2028: 30 }, ereignisse: [...basis, ...extra] });
    const spaeter = r([ev("halbtag", "2027-03-01", { datum: "2028-03-01" })]);
    expect(spaeter.rest).toBe(30);
    expect(JSON.stringify(spaeter)).toBe(JSON.stringify(r([])));
  });
});
