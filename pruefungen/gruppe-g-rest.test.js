/* ==========================================================================
   GRUPPE G RESTARBEITEN — Pflichtprüfung
   - ID 63: Pilotstart einmalig nach Einrichtung & Dublettenklärung
   - ID 04.04 / 72: BE-18/19 einmalige Exportverlängerung (V4 Hashkette),
     mitnahmeTermine (62ee1de1f), 6 Ereignisse & Deduplizierung (kein Versand,
     keine Löschung)
   - ID 69: W30-F5 HMAC-Bindung für Mailbestätigungscodes, 2FA-Pflichtschalter,
     WR-4 fail-closed, Container-Core-Limit (O-2 Defense-in-Depth)
   Rein synthetische Daten, kein realer Versand, keine realen Löschungen.
   ========================================================================== */
// zeit-ok: alle Stichtage fest übergeben.
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { createHash } from "node:crypto";

import { pilotBeginn, pilotStartInfo } from "../server/lib/rueckmeldung.mjs";
import {
  PREISVERSION_2027,
  pilotVertragsbeginn,
  pilotFolgerabattAusPilot,
} from "../server/lib/preise.mjs";
import { SELBSTSTART_BUCHT_PAKET } from "../server/lib/paketstand.mjs";
import {
  VERTRAG_FORMAT_EXPORTVERLAENGERUNG,
  vertragAnlegen,
  statusWechseln,
  exportVerlaengerungSetzen,
  kuendigungsVorgangId,
  genehmigteExportVerlaengerungTage,
  exportVerlaengerungZugriff,
  vertragPruefen,
  abrechnungPruefen,
} from "../server/lib/vertragsstatus.mjs";
import { mitnahmeTermine } from "../server/lib/vertragsfristen.mjs";
import {
  VERTRAGS_BENACHRICHTIGUNG_VERSAND_AKTIV,
  VERTRAGS_LOESCHLAUF_AKTIV,
  VERTRAGS_EREIGNISSE,
  zustellSchluessel,
  vertragsEreignissePlanen,
  vertragsBenachrichtigungenLesen,
  vertragsBenachrichtigungenAbgleichen,
  vertragsBenachrichtigungZustellen,
} from "../server/lib/vertrags-benachrichtigung.mjs";
import { wr4SchalterAn } from "../server/lib/betreiber-wiederherstellung.mjs";
import { betreiberPflicht, rollenPflicht } from "../server/lib/betreiber-zweifaktor.mjs";

const WURZEL = path.join(import.meta.dirname, "..");
const T0 = "2027-01-01";
const PFEFFER_TEST = "synthetischer-testpfeffer-gruppe-g-rest-0123456789";

let verzeichnis;
let store;
let PROV;
let B;
let MB;

beforeAll(async () => {
  verzeichnis = await mkdtemp(path.join(tmpdir(), "centric-g3-rest-"));
  process.env.CENTRIC_DATEN = verzeichnis;
  process.env.CENTRIC_ZUSTAND = `${verzeichnis}-zustand`;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = PFEFFER_TEST;
  process.env.CENTRIC_ZWEIFAKTOR_PFLICHT = "1";
  process.env.CENTRIC_BETREIBER_ZWEIFAKTOR_PFLICHT = "1";
  process.env.CENTRIC_ROLLEN_ZWEIFAKTOR_PFLICHT = "1";
  const { getStore } = await import("../server/lib/ablage.mjs");
  store = getStore({ name: "centric", consistency: "strong" });
  PROV = await import("../server/lib/provisionierung.mjs");
  B = await import("../server/lib/bestand.mjs");
  MB = await import("../server/lib/mailbestaetigung.mjs");
});

afterAll(async () => {
  for (const d of [verzeichnis, `${verzeichnis}-zustand`]) {
    await rm(d, { recursive: true, force: true });
  }
});

describe("ID 63: Pilotstart einmalig nach Einrichtung und Dublettenklärung", () => {
  it("verknüpft genau einmal, verhindert Neustart und prüft Pilotnummer global", async () => {
    expect(SELBSTSTART_BUCHT_PAKET).toBe(false);
    const a = await PROV.testbetriebAnlegen(store, {
      name: "Pilotbetrieb Eins",
      branche: "sicherheit",
      land: "HE",
      raum: "t-g3-pilot-1",
      durch: "Test",
      jetzt: () => Date.parse("2027-01-01T10:00:00Z"),
    });
    expect(a.ok).toBe(true);

    const b = await PROV.testbetriebAnlegen(store, {
      name: "Pilotbetrieb Zwei",
      branche: "pflege",
      land: "BY",
      raum: "t-g3-pilot-2",
      durch: "Test",
      jetzt: () => Date.parse("2027-01-01T10:05:00Z"),
    });
    expect(b.ok).toBe(true);

    // Ohne Dublettenklärung oder Einrichtung strikt abweisen
    expect((await PROV.pilotStartVerknuepfen(store, {
      raum: a.raum, mandantId: a.mandantId, seit: "2027-01-01",
      von: "betreiber-test", grund: "Pilotvereinbarung", dubletteGeklaert: false,
      einrichtungAbgeschlossen: true, pilotNummer: 1, versionId: PREISVERSION_2027,
    })).grund).toBe("dublette-ungeklaert");
    expect((await PROV.pilotStartVerknuepfen(store, {
      raum: a.raum, mandantId: a.mandantId, seit: "2027-01-01",
      von: "betreiber-test", grund: "Pilotvereinbarung", dubletteGeklaert: true,
      einrichtungAbgeschlossen: false, pilotNummer: 1, versionId: PREISVERSION_2027,
    })).grund).toBe("einrichtung-offen");
    expect((await PROV.pilotStartVerknuepfen(store, {
      raum: "demo-sicherheit", mandantId: "m1", seit: "2027-01-01",
      von: "betreiber-test", grund: "Pilotvereinbarung", dubletteGeklaert: true,
      einrichtungAbgeschlossen: true,
    })).grund).toBe("demo-kein-pilot");

    // Erstmalige Verknüpfung startet 60-Tage-Pilot + Folgerabatt ohne Zahlungsdatenpflicht
    const ok1 = await PROV.pilotStartVerknuepfen(store, {
      raum: a.raum, mandantId: a.mandantId, seit: "2027-01-01",
      von: "betreiber-test", grund: "Pilotvereinbarung B3", dubletteGeklaert: true,
      einrichtungAbgeschlossen: true, pilotNummer: 3, versionId: PREISVERSION_2027,
    });
    expect(ok1).toMatchObject({
      ok: true,
      bereitsGestartet: false,
      seit: "2027-01-01",
      vertragsbeginn: pilotVertragsbeginn(PREISVERSION_2027, "2027-01-01"),
      pilotNummer: 3,
      zahlungsdatenPflicht: false,
      automatischeUmwandlung: false,
      doppelteRabattierung: false,
    });

    // Bestehenden Piloten niemals neu starten
    const ok2 = await PROV.pilotStartVerknuepfen(store, {
      raum: a.raum, mandantId: a.mandantId, seit: "2027-02-15",
      von: "betreiber-test", grund: "Zweiter Versuch", dubletteGeklaert: true,
      einrichtungAbgeschlossen: true, pilotNummer: 4, versionId: PREISVERSION_2027,
    });
    expect(ok2).toMatchObject({
      ok: true,
      bereitsGestartet: true,
      seit: "2027-01-01",
      pilotNummer: 3,
    });

    // Raumübergreifende Pilotnummern-Dublette fail-closed blockieren
    const doppelt = await PROV.pilotStartVerknuepfen(store, {
      raum: b.raum, mandantId: b.mandantId, seit: "2027-01-05",
      von: "betreiber-test", grund: "Pilot Zwei", dubletteGeklaert: true,
      einrichtungAbgeschlossen: true, pilotNummer: 3, versionId: PREISVERSION_2027,
    });
    expect(doppelt).toEqual({ ok: false, grund: "pilotnummer-doppelt" });

    // Rückmeldung & Preislogik lesen exakt dasselbe `preisgestaltung.pilot.seit`
    const gelesen = await B.bestandLesenStreng(store, a.raum);
    const mA = gelesen.bestand.mandanten[0];
    expect(pilotBeginn(mA, "2027-01-10")).toBe("2027-01-01");
    expect(pilotBeginn(mA, "ungueltig")).toBeNull();
    expect(pilotStartInfo(mA)).toEqual({ aktiv: true, seit: "2027-01-01", bereitsGestartet: true });
    expect(pilotFolgerabattAusPilot(PREISVERSION_2027, mA, "2027-04")).toMatchObject({
      pilotSeit: "2027-01-01",
      vertragsbeginn: "2027-03-02",
      pilotNummer: 3,
      zahlungsdatenPflicht: false,
      automatischeUmwandlung: false,
      doppelteRabattierung: false,
    });
  });
});

describe("ID 04.04 / 72: BE-18/19 Exportverlängerung (V4) & 6 Benachrichtigungsereignisse", () => {
  const gekuendigterVertrag = (ende = "2027-03-31", kuendAm = "2027-02-01") => {
    let r = vertragAnlegen({ raum: "raum-be18", mandantId: "m-be18", heute: T0, durch: "betreiber-a1" });
    r = statusWechseln(r.vertrag, { nach: "aktiv", am: T0, heute: T0, durch: "betreiber-a1", vertragsbeginn: T0 });
    r = statusWechseln(r.vertrag, { nach: "gekuendigt", am: kuendAm, heute: kuendAm, durch: "betreiber-a1", vertragsendeAm: ende });
    expect(r.ok).toBe(true);
    return r.vertrag;
  };

  it("persistiert einmalige Exportverlängerung (0–14 Tage) in der Hashkette und begrenzt Zugriff", () => {
    const v = gekuendigterVertrag("2027-03-31", "2027-02-01");
    const vid = kuendigungsVorgangId(v);
    expect(vid).toMatch(/^k-3-2027-02-01-2027-03-31$/);

    expect(exportVerlaengerungSetzen(v, {
      tage: 15, grund: "Zu lang beantragt", am: "2027-02-02", heute: "2027-02-02", durch: "betreiber-a1",
    }).code).toBe("VERLAENGERUNG_TAGE");
    expect(exportVerlaengerungSetzen(v, {
      tage: 1.5, grund: "Keine Ganzzahl", am: "2027-02-02", heute: "2027-02-02", durch: "betreiber-a1",
    }).code).toBe("VERLAENGERUNG_TAGE");
    expect(exportVerlaengerungSetzen(v, {
      tage: 10, grund: "Mit@Adresse", am: "2027-02-02", heute: "2027-02-02", durch: "betreiber-a1",
    }).code).toBe("VERMERK");
    expect(exportVerlaengerungSetzen(v, {
      tage: 10, grund: "Falscher Vorgang", vorgangId: "k-9-2027-01-01-2027-03-31",
      am: "2027-02-02", heute: "2027-02-02", durch: "betreiber-a1",
    }).code).toBe("VORGANG_ABWEICHUNG");

    const erg = exportVerlaengerungSetzen(v, {
      tage: 14, grund: "Datenuebernahme dauert laenger", vorgangId: vid,
      am: "2027-02-02", heute: "2027-02-02", durch: "betreiber-a1",
    });
    expect(erg.ok).toBe(true);
    expect(erg.vertrag.format).toBe(VERTRAG_FORMAT_EXPORTVERLAENGERUNG);
    expect(vertragPruefen(erg.vertrag)).toEqual({ ok: true });
    expect(genehmigteExportVerlaengerungTage(erg.vertrag)).toBe(14);
    expect(abrechnungPruefen(erg.vertrag).ok).toBe(false);

    // Zweite Entscheidung für denselben Kündigungsvorgang strikt abweisen
    expect(exportVerlaengerungSetzen(erg.vertrag, {
      tage: 7, grund: "Noch einmal", am: "2027-02-03", heute: "2027-02-03", durch: "betreiber-a1",
    }).code).toBe("VERLAENGERUNG_BEREITS_ENTSCHIEDEN");

    // mitnahmeTermine (62ee1de1f): regulär +30 vs. genehmigt +44
    expect(mitnahmeTermine(erg.vertrag, 0)).toMatchObject({
      ende: "2027-03-31", erinnerung14: "2027-04-16", erinnerung3: "2027-04-27",
      exportEnde: "2027-04-30", vorwarnung: "2027-05-23", loeschziel: "2027-05-30",
    });
    expect(mitnahmeTermine(erg.vertrag, 14)).toMatchObject({
      ende: "2027-03-31", erinnerung14: "2027-04-30", erinnerung3: "2027-05-11",
      exportEnde: "2027-05-14", vorwarnung: "2027-05-23", loeschziel: "2027-05-30",
    });

    // Verlängerter Zeitraum streng nur Lesen + Export
    const z = exportVerlaengerungZugriff(erg.vertrag, "2027-05-05");
    expect(z).toMatchObject({
      imVerlaengertenExport: true,
      nurLesenUndExport: true,
      schreibGesperrt: true,
      neueAktivierungErlaubt: false,
      gebuehrZulaessig: false,
      automatischeVollausgabe: false,
      genehmigteTage: 14,
      exportEnde: "2027-05-14",
    });

    // Manipulation an exportVerlaengerung wird erkannt
    const manip = structuredClone(erg.vertrag);
    manip.exportVerlaengerung.tage = 10;
    expect(vertragPruefen(manip).ok).toBe(false);
    expect(genehmigteExportVerlaengerungTage(manip)).toBe(0);

    // Rücknahme der Kündigung setzt exportVerlaengerung zurück
    const zurueck = statusWechseln(erg.vertrag, {
      nach: "aktiv", am: "2027-02-10", heute: "2027-02-10", durch: "betreiber-a1", vermerk: "Kuendigung zurueckgenommen",
    });
    expect(zurueck.ok).toBe(true);
    expect(zurueck.vertrag.exportVerlaengerung).toBeNull();
    expect(genehmigteExportVerlaengerungTage(zurueck.vertrag)).toBe(0);
    expect(vertragPruefen(zurueck.vertrag)).toEqual({ ok: true });
  });

  it("plant 6 Ereignisse, dedupliziert, ersetzt bei Verlängerung, bereinigt bei Rücknahme und sperrt Versand/Löschung", async () => {
    expect(VERTRAGS_BENACHRICHTIGUNG_VERSAND_AKTIV).toBe(false);
    expect(VERTRAGS_LOESCHLAUF_AKTIV).toBe(false);
    expect(VERTRAGS_EREIGNISSE).toHaveLength(6);

    const v0 = gekuendigterVertrag("2027-03-31", "2027-02-01");
    const empfaenger = {
      hauptkontakt: { personId: "p-haupt", mailErreichbar: true, inAppErreichbar: true },
      vertretung: { personId: "p-vertr", mailErreichbar: false, inAppErreichbar: false },
    };

    const plan = vertragsEreignissePlanen({
      raum: "raum-be18", mandantId: "m-be18", vertrag: v0, empfaenger, loeschungGesperrt: true,
    });
    expect(plan.ok).toBe(true);
    expect(plan.termine).toHaveLength(6 * 2 * 2);
    expect(plan.termine.filter((t) => t.ereignis === "loeschung_bestaetigt").every((t) => t.status === "gesperrt" && !t.loeschNachweisVollzogen)).toBe(true);
    expect(plan.termine.filter((t) => t.empfaengerRolle === "vertretung" && t.kanal === "mail" && t.ereignis === "vertragsende")[0].status).toBe("unzustellbar");
    expect(plan.termine.filter((t) => t.empfaengerRolle === "vertretung" && t.kanal === "in_app" && t.ereignis === "vertragsende")[0].status).toBe("nicht_erreichbar");

    // Eindeutige Deduplizierungsschlüssel
    const keys = new Set(plan.termine.map((t) => t.schluessel));
    expect(keys.size).toBe(plan.termine.length);
    expect(zustellSchluessel({
      raum: "raum-be18", mandantId: "m-be18", vorgangId: plan.vorgangId,
      ereignis: "vertragsende", empfaengerRolle: "hauptkontakt", kanal: "mail",
    })).toBe(zustellSchluessel({
      raum: "raum-be18", mandantId: "m-be18", vorgangId: plan.vorgangId,
      ereignis: "vertragsende", empfaengerRolle: "hauptkontakt", kanal: "mail",
    }));

    const abg1 = await vertragsBenachrichtigungenAbgleichen(store, {
      raum: "raum-be18", mandantId: "m-be18", vertrag: v0, heute: "2027-02-02", empfaenger, loeschungGesperrt: true,
    });
    expect(abg1).toMatchObject({ ok: true, neu: 24, versandAktiv: false, loeschlaufAktiv: false });

    // Genehmigte Verlängerung ersetzt offene Termine ohne Duplikate
    const vExt = exportVerlaengerungSetzen(v0, {
      tage: 14, grund: "Exportverlaengerung genehmigt", am: "2027-02-03", heute: "2027-02-03", durch: "betreiber-a1",
    }).vertrag;
    const abg2 = await vertragsBenachrichtigungenAbgleichen(store, {
      raum: "raum-be18", mandantId: "m-be18", vertrag: vExt, heute: "2027-02-03", empfaenger, loeschungGesperrt: true,
    });
    expect(abg2.ok).toBe(true);
    expect(abg2.ersetzt).toBeGreaterThan(0);

    // Automatischer Versand bleibt hart gesperrt
    const stand2 = await vertragsBenachrichtigungenLesen(store, "raum-be18", "m-be18");
    const eins = stand2.eintraege[0];
    const versuch = await vertragsBenachrichtigungZustellen(store, {
      raum: "raum-be18", mandantId: "m-be18", schluessel: eins.schluessel, heute: "2027-02-03",
      aktiv: true, mailFn: async () => ({ ok: true }),
    });
    expect(versuch).toMatchObject({ ok: false, gesendet: false, code: "VERSAND_GESPERRT" });

    // Unzustellbar erzeugt Betreibermeldung ohne E-Mail-Klartext
    expect(stand2.betreiberMeldungen.length).toBeGreaterThan(0);
    expect(JSON.stringify(stand2.betreiberMeldungen)).not.toContain("@"); // kollision-ok: prueft Abwesenheit jeder E-Mail-Adresse (Klartextschutz)

    // GET /zustellung/vertragsbenachrichtigungen erfordert Sitzung (fail-closed 401)
    const { default: zustellung } = await import("../server/funktionen/zustellung.mjs");
    const ohneSitzungVB = await zustellung(new Request("https://test.local/zustellung/vertragsbenachrichtigungen?raum=raum-be18&mandantId=m-be18"));
    expect(ohneSitzungVB.status).toBe(401);

    // Rücknahme bereinigt alle offenen Termine
    const vZurueck = statusWechseln(vExt, {
      nach: "aktiv", am: "2027-02-10", heute: "2027-02-10", durch: "betreiber-a1", vermerk: "Kuendigung zurueckgenommen",
    }).vertrag;
    const abg3 = await vertragsBenachrichtigungenAbgleichen(store, {
      raum: "raum-be18", mandantId: "m-be18", vertrag: vZurueck, heute: "2027-02-10", empfaenger,
    });
    expect(abg3).toMatchObject({ ok: true, vorgangId: null, bereinigt: 24 });
    expect((await vertragsBenachrichtigungenLesen(store, "raum-be18", "m-be18")).eintraege).toEqual([]);
  });
});

describe("ID 69: 2FA-Pflichtschalter, W30-F5 HMAC-Mailcode & O-2 Container-Core-Limit", () => {
  it("hält 2FA-Pflichten aktiv, WR-4 geschlossen und begrenzt Core-Dumps in compose.yml", () => {
    expect(betreiberPflicht({ NODE_ENV: "production" })).toBe(true);
    expect(rollenPflicht({ CENTRIC_ROLLEN_ZWEIFAKTOR_PFLICHT: "1" })).toBe(true);
    expect(wr4SchalterAn({})).toBe(false);
    const compose = readFileSync(path.join(WURZEL, "deploy/compose.yml"), "utf8");
    expect(compose).toMatch(/ulimits:\s*\n\s*core:\s*\n\s*soft:\s*0\s*\n\s*hard:\s*0/);
  });

  it("W30-F5: lehnt unsignierte SHA-256-Mailcodes in Produktion ab", async () => {
    const vorherEnv = process.env.NODE_ENV;
    process.env.NODE_ENV = "production";
    try {
      const m = { id: "m-w30f5" };
      const p = { id: "p-1", email: "test@example.invalid" };
      const rohSha = createHash("sha256").update("mailbest|r-w30f5|m-w30f5|p-1|AAAA1111BBBB").digest("hex");
      const ck = MB.codeSchluessel("r-w30f5", m.id, p.id);
      await store.setJSON(ck, {
        hash: rohSha,
        adresse: MB.adressWert(p.email),
        ablauf: "2099-01-01T00:00:00.000Z",
        angefordert: "2027-01-01T00:00:00.000Z",
        fehlversuche: 0,
      });
      const r = await MB.bestaetigen(store, {
        raum: "r-w30f5", m, p, code: "AAAA-1111-BBBB", jetzt: Date.parse("2027-01-01T00:01:00Z"),
      });
      expect(r).toEqual({ ok: false, grund: "ungueltig" });
    } finally {
      if (vorherEnv === undefined) delete process.env.NODE_ENV;
      else process.env.NODE_ENV = vorherEnv;
    }
  });
});
