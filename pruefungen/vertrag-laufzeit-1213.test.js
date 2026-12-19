/* ==========================================================================
   Nr. 65/66: Monats- und Jahresabonnement, alle Übergänge (server/lib/vertragslaufzeit.mjs) und Preisfolge (preise.mjs).
   Rein, feste Daten; keine Uhr, keine Ablage.
   ========================================================================== */
// zeit-ok: alle Tage sind feste Angaben, die Bibliothek liest keine Uhr.
import { describe, it, expect } from "vitest";
import { laufzeitAm, kuendigungZum } from "../server/lib/vertragslaufzeit.mjs";
import { rabattEingaben, AKTUELLE_PREISVERSION } from "../server/lib/preise.mjs";

const monat = { vertragsbeginn: "2027-01-15", jahresAb: null };
const jahr = { vertragsbeginn: "2027-01-15", jahresAb: "2027-01-15" };
const bis = (a, t) => kuendigungZum(a, t).wirksamZum;

describe("Nr. 65 Monatsabonnement", () => {
  it("Mindestlaufzeit ein Monat; Kündigung zum jeweiligen Laufzeitende", () => {
    expect(laufzeitAm(monat, "2027-01-15")).toEqual({ art: "monat", von: "2027-01-15", bis: "2027-02-14", jahresbindungAbgelaufen: false });
    expect(bis(monat, "2027-01-15")).toBe("2027-02-14");
    expect(bis(monat, "2027-02-14")).toBe("2027-02-14");
    expect(bis(monat, "2027-02-15")).toBe("2027-03-14");
    expect(kuendigungZum(monat, "2027-02-04").restTage).toBe(10);
  });
  it("Monatsende wird gekappt, der Ankertag bleibt", () => {
    const a = { vertragsbeginn: "2027-01-31" };
    expect(laufzeitAm(a, "2027-02-27")).toMatchObject({ von: "2027-01-31", bis: "2027-02-27" });
    expect(laufzeitAm(a, "2027-02-28")).toMatchObject({ von: "2027-02-28", bis: "2027-03-30" });
    expect(laufzeitAm(a, "2027-04-30")).toMatchObject({ von: "2027-04-30", bis: "2027-05-30" });
  });
});

describe("Nr. 65/66 Jahresabonnement und Übergänge", () => {
  it("im ersten Jahr Kündigung nur zum Ende der zwölf Monate", () => {
    expect(bis(jahr, "2027-01-15")).toBe("2028-01-14");
    expect(bis(jahr, "2028-01-14")).toBe("2028-01-14");
  });
  it("danach monatlich, ohne neue Jahresbindung, auch Jahre später", () => {
    expect(laufzeitAm(jahr, "2028-01-15")).toEqual({ art: "monat", von: "2028-01-15", bis: "2028-02-14", jahresbindungAbgelaufen: true });
    expect(laufzeitAm(jahr, "2030-06-20")).toMatchObject({ art: "monat", von: "2030-06-15", bis: "2030-07-14" });
  });
  it("Schaltjahr: Beginn 29.02. endet am 27.02. des Folgejahres", () => {
    expect(bis({ vertragsbeginn: "2028-02-29", jahresAb: "2028-02-29" }, "2028-03-01")).toBe("2029-02-27");
  });
  it("freiwillig erneut zwölf Monate: neues Jahr ab dem neuen Beginn", () => {
    const neu = { vertragsbeginn: "2027-01-15", jahresAb: "2028-06-15" };
    expect(laufzeitAm(neu, "2028-07-01")).toMatchObject({ art: "jahr", von: "2028-06-15", bis: "2029-06-14" });
  });
  it("Wechsel monatlich → Jahr: davor monatlich bis höchstens zum Vortag; Kündigung eines noch nicht begonnenen Jahres bleibt offen", () => {
    const a = { vertragsbeginn: "2027-01-15", jahresAb: "2027-04-01" };
    expect(laufzeitAm(a, "2027-03-20")).toMatchObject({ art: "monat", von: "2027-03-15", bis: "2027-03-31" });
    expect(kuendigungZum(a, "2027-03-20")).toMatchObject({ ok: false, code: "VORAUSJAHR_OFFEN" });
    expect(bis(a, "2027-04-01")).toBe("2028-03-31");
  });
  it("vor Vertragsbeginn und ungültige Angaben: nichts gerechnet", () => {
    expect(laufzeitAm(monat, "2027-01-14")).toBe(null);
    expect(laufzeitAm({ vertragsbeginn: "2027-02-30" }, "2027-03-01")).toBe(null);
    expect(laufzeitAm({ vertragsbeginn: "2027-01-01", jahresAb: "bald" }, "2027-03-01")).toBe(null);
    expect(kuendigungZum(monat, "2026-12-01").ok).toBe(false);
  });
  it("Preis: Jahresrabatt nur in den zwölf Monaten, danach regulärer Monatspreis; neue Vorauszahlung bringt ihn zurück", () => {
    const m = (ab) => ({ preisgestaltung: { jahresvorauszahlung: { ab } } });
    const zw = (ab, mon) => rabattEingaben(AKTUELLE_PREISVERSION, m(ab), mon).zahlweise;
    expect(zw("2027-01-15", "2027-12")).toBe("jahr");
    expect(zw("2027-01-15", "2028-01")).toBe(undefined);
    expect(zw("2028-06-15", "2028-07")).toBe("jahr");
  });
});
