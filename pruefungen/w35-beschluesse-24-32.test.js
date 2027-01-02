/* ==========================================================================
   W35 — Beschlüsse #24–#32 (31.12.2026 16:46 CET)
   Rein synthetische Prüfungen (0 echte Alarme, Verträge, Exporte, Löschungen,
   0 reale Adressen, IDs oder Geheimnisse).
   ========================================================================== */
import { describe, it, expect, afterEach, vi } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import {
  INTERNE_ALARM_KANAELE,
  ANDROID_PUSH_HOSTS,
  PILOT_STOERUNG_SCHWELLE_MINUTEN,
  LOESCHUNG_BERECHTIGTE_MIN,
  alarmAllowlistAktiv,
  internerAlarmEmpfaengerPruefen,
  pilotStoerungsmeldungBewerten,
  pilotBetriebsKontaktePruefen,
  loeschfreigabePruefen,
  exportUebergabePruefen,
  vollausgabeFreigabePruefen,
} from "../server/lib/betriebs-richtlinien.mjs";
import { kanaeleSender } from "../server/lib/alarm-kanaele.mjs";
import { SCHLUESSEL } from "../server/lib/alarm-historie.mjs";
import { loeschlaufVorbereiten } from "../server/lib/loeschlauf.mjs";
import { vollausgabeBetrieb } from "../server/lib/sicherungen.mjs";

const ZEIT = "2026-12-31T16:00:00Z";
const TAG = "2026-12-31";
const OPS_MAIL = "betreiber-synth@example.invalid";
const KUNDE_MAIL = "pilot-synth@example.invalid";
const FCM_ENDPOINT = "https://fcm.googleapis.com/fcm/send/synth-device-token";

const basisKontakte = () => ({
  hauptkontakt: { id: "hk-1", kanal: "email", adresseRef: "hk-ref-1" },
  vertretung: { id: "vt-1", kanal: "telefon", adresseRef: "vt-ref-1" },
});

const basisProfil = (ueberschreiben = {}) => ({
  mandantId: "pilot-synth-01",
  ...basisKontakte(),
  vertragsempfaenger: {
    id: "ve-1",
    kanal: "email",
    adresseRef: "ve-ref-1",
    ausdruecklichBenannt: true,
    getrenntVonRechnungsempfaenger: true,
    benanntAm: TAG,
    benanntDurch: "leitung-synth-1",
  },
  exportberechtigte: [
    {
      id: "exp-1",
      kanal: "email",
      adresseRef: "exp-ref-1",
      ausdruecklichBenannt: true,
      benanntAm: TAG,
      benanntDurch: "leitung-synth-1",
    },
  ],
  loeschberechtigte: [
    {
      id: "del-1",
      kanal: "email",
      adresseRef: "del-ref-1",
      ausdruecklichBenannt: true,
      benanntAm: TAG,
      benanntDurch: "leitung-synth-1",
    },
  ],
  ...ueberschreiben,
});

const memStore = () => {
  const daten = new Map();
  return {
    daten,
    get: async (k) => (daten.has(k) ? JSON.parse(daten.get(k)) : null),
    setJSON: async (k, v) => { daten.set(k, JSON.stringify(v)); },
  };
};

const envKeys = ["CENTRIC_ALARM_EMPFAENGER", "CENTRIC_BETREIBER_MAIL", "CENTRIC_ALARM_MAIL"];
const envSichern = () => Object.fromEntries(envKeys.map((k) => [k, process.env[k]]));
const envWiederherstellen = (snap) => {
  for (const k of envKeys) {
    if (snap[k] === undefined) delete process.env[k];
    else process.env[k] = snap[k];
  }
};

afterEach(() => {
  vi.restoreAllMocks();
});

describe("Beschluss #24: Interne Ausfallalarme nur an Betreiber (E-Mail + Android-Push)", () => {
  it("erlaubt ausschließlich email und android_push und blockiert Kundenadressen / Nicht-Allowlist", () => {
    expect(INTERNE_ALARM_KANAELE).toEqual(["email", "android_push"]);
    expect(ANDROID_PUSH_HOSTS).toContain("fcm.googleapis.com");

    expect(internerAlarmEmpfaengerPruefen({ kanal: "webhook", empfaenger: OPS_MAIL }).ok).toBe(false);
    expect(internerAlarmEmpfaengerPruefen({ kanal: "sms", empfaenger: OPS_MAIL }).ok).toBe(false);
    expect(internerAlarmEmpfaengerPruefen({ kanal: "email", empfaenger: "a@example.invalid, b@example.invalid" }).ok).toBe(false);

    // Kundenadresse wird selbst ohne Env-Allowlist gesperrt (kein Mail-Echo im Fehlerobjekt)
    const kundenBlock = internerAlarmEmpfaengerPruefen({
      kanal: "email",
      empfaenger: ` ${KUNDE_MAIL.toUpperCase()} `,
      kundenAdressen: [KUNDE_MAIL],
      env: {},
      konfig: {},
    });
    expect(kundenBlock).toMatchObject({ ok: false, grund: "KUNDENADRESSE_GESPERRT", kundenSperreGeprueft: true });
    expect(JSON.stringify(kundenBlock)).not.toContain(KUNDE_MAIL);

    // Allowlist-Pflicht ohne gesetzte Allowlist: fail-closed
    expect(alarmAllowlistAktiv({}, {})).toBe(false);
    expect(internerAlarmEmpfaengerPruefen({
      kanal: "email",
      empfaenger: OPS_MAIL,
      env: {},
      konfig: {},
      allowlistPflicht: true,
    })).toMatchObject({ ok: false, grund: "NICHT_IN_BETREIBER_ALLOWLIST", allowlistGeprueft: true });

    // Aktive Allowlist: nur eingetragene Betreiberadresse erlaubt
    const env = { CENTRIC_ALARM_EMPFAENGER: OPS_MAIL };
    expect(alarmAllowlistAktiv({}, env)).toBe(true);
    expect(internerAlarmEmpfaengerPruefen({ kanal: "email", empfaenger: KUNDE_MAIL, env, konfig: {} })).toMatchObject({
      ok: false,
      grund: "NICHT_IN_BETREIBER_ALLOWLIST",
    });
    expect(internerAlarmEmpfaengerPruefen({ kanal: "email", empfaenger: OPS_MAIL, env, konfig: {} })).toMatchObject({
      ok: true,
      kanal: "email",
      allowlistGeprueft: true,
      kundenSperreGeprueft: true,
    });

    // Android-Push: nur FCM/Android-Hosts erlaubt; Apple/Mozilla/HTTP/localhost gesperrt
    expect(internerAlarmEmpfaengerPruefen({ kanal: "android_push", endpoint: FCM_ENDPOINT })).toMatchObject({
      ok: true,
      androidPushHost: true,
    });
    expect(internerAlarmEmpfaengerPruefen({ kanal: "android_push", endpoint: "https://web.push.apple.com/synth" })).toMatchObject({
      ok: false,
      grund: "KEIN_ANDROID_PUSH_HOST",
    });
    expect(internerAlarmEmpfaengerPruefen({ kanal: "android_push", endpoint: "http://fcm.googleapis.com/fcm/send/x" })).toMatchObject({
      ok: false,
      grund: "PUSH_ENDPUNKT_UNGUELTIG",
    });
  });

  it("alarm-kanaele.mjs blockiert Nicht-Allowlist- und Kundenadressen für ALLE internen Alarme sowie Nicht-Android-Push (opt-in)", async () => {
    const snap = envSichern();
    const errSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      for (const k of envKeys) delete process.env[k];
      process.env.CENTRIC_ALARM_EMPFAENGER = OPS_MAIL;

      const store = memStore();
      await store.setJSON(SCHLUESSEL, {
        mail: KUNDE_MAIL,
        push: [
          { endpoint: "https://web.push.apple.com/synth" },
          { endpoint: FCM_ENDPOINT },
        ],
      });
      const mail = vi.fn(async () => ({ ok: true }));
      const push = vi.fn(async () => ({ ok: true }));

      await kanaeleSender({ store, mail, push, nurAndroidPush: true })({
        dienst: "CENTRIC",
        art: "technik_ausfall",
        stufe: "kritisch",
        betroffen: ["ablage"],
        zeit: ZEIT,
      });
      expect(mail).not.toHaveBeenCalled();
      expect(push).toHaveBeenCalledTimes(1);
      expect(push.mock.calls[0][0].endpoint).toBe(FCM_ENDPOINT);
      expect(errSpy.mock.calls.flat().join(" ")).not.toContain(KUNDE_MAIL);

      // Auch ohne Env-Allowlist werden explizit bekannte Kundenadressen abgewiesen
      delete process.env.CENTRIC_ALARM_EMPFAENGER;
      await kanaeleSender({ store, mail, push, kundenAdressen: [KUNDE_MAIL] })({
        dienst: "CENTRIC",
        art: "technik_ausfall",
        stufe: "warnung",
        betroffen: ["platz"],
        zeit: ZEIT,
      });
      expect(mail).not.toHaveBeenCalled();

      // Mit erlaubter Betreiberadresse wird genau 1x versendet (Mock)
      process.env.CENTRIC_ALARM_EMPFAENGER = OPS_MAIL;
      await store.setJSON(SCHLUESSEL, { mail: OPS_MAIL, push: [] });
      await kanaeleSender({ store, mail, push })({
        dienst: "CENTRIC",
        art: "technik_ausfall",
        stufe: "kritisch",
        betroffen: ["sperre"],
        zeit: ZEIT,
      });
      expect(mail).toHaveBeenCalledTimes(1);
      expect(mail.mock.calls[0][0]).toBe(OPS_MAIL);
    } finally {
      envWiederherstellen(snap);
    }
  });

  it("POST /lage weist bei aktiver Betreiber-Allowlist fremde Alarm-Adressen mit 422 ab", async () => {
    const snap = envSichern();
    const altDaten = process.env.CENTRIC_DATEN;
    const altAblage = process.env.CENTRIC_ABLAGE;
    const altPfeffer = process.env.CENTRIC_PFEFFER;
    const dir = await mkdtemp(path.join(tmpdir(), "centric-w35-lage-"));
    let tMs = Date.parse("2026-12-31T15:00:15.000Z");
    vi.useFakeTimers({ now: tMs, toFake: ["Date"] });
    try {
      process.env.CENTRIC_DATEN = dir;
      process.env.CENTRIC_ABLAGE = "dateien";
      process.env.CENTRIC_PFEFFER = "w35-synth-pfeffer-nur-fuer-pruefung-0123456789";
      for (const k of envKeys) delete process.env[k];
      process.env.CENTRIC_ALARM_EMPFAENGER = OPS_MAIL;

      const { getStore } = await import("../server/lib/ablage.mjs");
      const K = await import("../server/lib/konten.mjs");
      const ZF = await import("../server/lib/zweifaktor.mjs");
      const BZ = await import("../server/lib/betreiber-zweifaktor.mjs");
      const { sitzungAnlegen } = await import("../server/lib/sitzungen.mjs");
      const lage = (await import("../server/funktionen/lage.mjs")).default;
      const store = getStore({ name: "centric", consistency: "strong" });
      const btSchluessel = "pruef-w35-bt";
      await K.kontoSchreiben(store, btSchluessel, {
        bestand: "betreiber-w35",
        name: "betreiber",
        rolle: "betreiber",
        person: null,
        betrieb: 0,
        mandantId: null,
        angelegt: new Date(tMs).toISOString(),
      });
      const btFid = BZ.betreiberZweifaktorId(btSchluessel);
      const btEin = await ZF.zweifaktorBeginnen(store, btFid, { name: "betreiber" });
      const btGeheim = ZF.base32Dekodieren(btEin.geheimnis);
      await ZF.zweifaktorBestaetigen(store, btFid, ZF.hotp(btGeheim, ZF.schrittZu(tMs)), tMs);
      const { token } = await sitzungAnlegen({
        bestand: "betreiber-w35",
        name: "betreiber",
        rolle: "betreiber",
        person: null,
        betrieb: 0,
        mandantId: null,
        konto: btSchluessel,
        zweifaktor: true,
      }, 600000);
      const naechsterCode = () => {
        tMs += 30_000;
        vi.setSystemTime(tMs);
        return ZF.hotp(btGeheim, ZF.schrittZu(tMs));
      };
      const post = (adresse) => lage(new Request("http://pruef.invalid/lage", {
        method: "POST",
        headers: {
          host: "pruef.invalid",
          origin: "http://pruef.invalid",
          "x-forwarded-for": "10.35.0.1",
          "content-type": "application/json",
          authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ aktion: "mail", adresse, zweifaktor: naechsterCode() }),
      }), {});

      const rAbgewiesen = await post(KUNDE_MAIL);
      expect(rAbgewiesen.status).toBe(422);
      const rOk = await post(OPS_MAIL);
      expect(rOk.status).toBe(200);
      const rLeer = await post("");
      expect(rLeer.status).toBe(200);
    } finally {
      vi.useRealTimers();
      envWiederherstellen(snap);
      if (altDaten === undefined) delete process.env.CENTRIC_DATEN; else process.env.CENTRIC_DATEN = altDaten;
      if (altAblage === undefined) delete process.env.CENTRIC_ABLAGE; else process.env.CENTRIC_ABLAGE = altAblage;
      if (altPfeffer === undefined) delete process.env.CENTRIC_PFEFFER; else process.env.CENTRIC_PFEFFER = altPfeffer;
      await rm(dir, { recursive: true, force: true });
    }
  });
});

describe("Beschlüsse #25–#27: Pilot-Störungsmeldungen (0/30 min, gleichzeitig, Zwischenmeldung, Entwarnung)", () => {
  it("#25: akute Blockade sofort (0 min), fortdauernde Störung erst ab 30 min", () => {
    expect(PILOT_STOERUNG_SCHWELLE_MINUTEN).toBe(30);

    const akut = pilotStoerungsmeldungBewerten({
      stoerungKlasse: "akut_blockade",
      dauerMinuten: 0,
      meldungArt: "erstinformation",
      kontakte: basisKontakte(),
    });
    expect(akut).toMatchObject({ ok: true, schwelleMinuten: 0, sofort: true, gleichzeitig: true, autoVersand: false });
    expect(akut.empfaenger).toEqual(["hauptkontakt", "vertretung"]);

    const zuFrueh = pilotStoerungsmeldungBewerten({
      stoerungKlasse: "fortdauernd",
      dauerMinuten: 29,
      meldungArt: "erstinformation",
      kontakte: basisKontakte(),
    });
    expect(zuFrueh).toMatchObject({ ok: false, code: "SCHWELLE_30_MIN_NICHT_ERREICHT", warteMinuten: 1, autoVersand: false });

    const ab30 = pilotStoerungsmeldungBewerten({
      stoerungKlasse: "fortdauernd",
      dauerMinuten: 30,
      meldungArt: "erstinformation",
      kontakte: basisKontakte(),
    });
    expect(ab30).toMatchObject({ ok: true, schwelleMinuten: 30, sofort: false, autoVersand: false });
  });

  it("#26: Hauptkontakt und Vertretung müssen beide vorhanden und verschieden sein", () => {
    expect(pilotStoerungsmeldungBewerten({
      stoerungKlasse: "akut_blockade",
      meldungArt: "erstinformation",
      kontakte: { hauptkontakt: { id: "hk-1", kanal: "email" } },
    })).toMatchObject({ ok: false, code: "KONTAKTE_UNVOLLSTAENDIG" });

    expect(pilotStoerungsmeldungBewerten({
      stoerungKlasse: "akut_blockade",
      meldungArt: "erstinformation",
      kontakte: {
        hauptkontakt: { id: "hk-1", kanal: "email", adresseRef: "ref-gleich" },
        vertretung: { id: "vt-1", kanal: "telefon", adresseRef: "REF-GLEICH" },
      },
    })).toMatchObject({ ok: false, code: "KONTAKTE_UNVOLLSTAENDIG" });

    expect(pilotStoerungsmeldungBewerten({
      stoerungKlasse: "akut_blockade",
      meldungArt: "erstinformation",
      kontakte: {
        hauptkontakt: { id: "gleich", kanal: "email" },
        vertretung: { id: "gleich", kanal: "telefon" },
      },
    })).toMatchObject({ ok: false, code: "KONTAKTE_UNVOLLSTAENDIG" });
  });

  it("#27: Zwischenmeldung nur bei wesentlicher Änderung; Entwarnung erst nach überprüfter Behebung", () => {
    expect(pilotStoerungsmeldungBewerten({
      stoerungKlasse: "fortdauernd",
      dauerMinuten: 45,
      meldungArt: "zwischenmeldung",
      kontakte: basisKontakte(),
      wesentlicheAenderung: false,
      aenderungsgrund: "Status unverändert",
    })).toMatchObject({ ok: false, code: "KEINE_WESENTLICHE_AENDERUNG" });

    expect(pilotStoerungsmeldungBewerten({
      stoerungKlasse: "fortdauernd",
      dauerMinuten: 45,
      meldungArt: "zwischenmeldung",
      kontakte: basisKontakte(),
      wesentlicheAenderung: true,
      aenderungsgrund: "Ersatzinstanz aktiv, Schreibbetrieb wiederhergestellt, Prüfung läuft.",
    })).toMatchObject({ ok: true, meldungArt: "zwischenmeldung", gleichzeitig: true, autoVersand: false });

    expect(pilotStoerungsmeldungBewerten({
      stoerungKlasse: "akut_blockade",
      dauerMinuten: 20,
      meldungArt: "entwarnung",
      kontakte: basisKontakte(),
      behebungGeprueft: false,
      geprueftAm: ZEIT,
      geprueftDurch: "betreiber-1",
    })).toMatchObject({ ok: false, code: "BEHEBUNG_NICHT_GEPRUEFT" });

    expect(pilotStoerungsmeldungBewerten({
      stoerungKlasse: "akut_blockade",
      dauerMinuten: 20,
      meldungArt: "entwarnung",
      kontakte: basisKontakte(),
      behebungGeprueft: true,
      geprueftDurch: "betreiber-1",
    })).toMatchObject({ ok: false, code: "BEHEBUNG_NICHT_GEPRUEFT" });

    expect(pilotStoerungsmeldungBewerten({
      stoerungKlasse: "akut_blockade",
      dauerMinuten: 20,
      meldungArt: "entwarnung",
      kontakte: basisKontakte(),
      behebungGeprueft: true,
      geprueftAm: ZEIT,
      geprueftDurch: "betreiber-1",
    })).toMatchObject({ ok: true, meldungArt: "entwarnung", behebungGeprueft: true, gleichzeitig: true, autoVersand: false });
  });
});

describe("Beschlüsse #28–#32: Vertragsempfänger, Berechtigte, zweiter Kontaktweg & Übergabe", () => {
  it("#28/#29: verlangt separaten Vertragsempfänger sowie explizite Export- und Löschberechtigte (fail-closed)", () => {
    const ok = pilotBetriebsKontaktePruefen(basisProfil());
    expect(ok.ok).toBe(true);
    expect(Object.isFrozen(ok.profil)).toBe(true);
    expect(ok.profil.vertragsempfaenger.getrenntVonRechnungsempfaenger).toBe(true);

    // Ohne separaten Vertragsempfänger -> abgewiesen
    const ohneVe = basisProfil();
    delete ohneVe.vertragsempfaenger;
    expect(pilotBetriebsKontaktePruefen(ohneVe)).toMatchObject({ ok: false, code: "PROFIL_UNVOLLSTAENDIG" });

    // Nicht als getrennt markiert -> abgewiesen
    expect(pilotBetriebsKontaktePruefen(basisProfil({
      vertragsempfaenger: { ...basisProfil().vertragsempfaenger, getrenntVonRechnungsempfaenger: false },
    }))).toMatchObject({ ok: false, code: "PROFIL_UNVOLLSTAENDIG" });

    // Leere Export- oder Löschberechtigtenlisten -> abgewiesen
    expect(pilotBetriebsKontaktePruefen(basisProfil({ exportberechtigte: [] }))).toMatchObject({ ok: false });
    expect(pilotBetriebsKontaktePruefen(basisProfil({ loeschberechtigte: [] }))).toMatchObject({ ok: false });

    // Prototype-Pollution-Schlüssel -> abgewiesen
    const boese = JSON.parse('{"__proto__":{"polluted":true},"mandantId":"m1"}');
    expect(pilotBetriebsKontaktePruefen(boese)).toMatchObject({ ok: false, code: "PROFIL_UNGUELTIG" });
  });

  it("#30: Löschfreigabe genügt mit 1 berechtigter Person + zweitem getrenntem Kontaktweg", () => {
    expect(LOESCHUNG_BERECHTIGTE_MIN).toBe(1);
    const profil = basisProfil();

    // Nur exportberechtigt != löschberechtigt
    expect(loeschfreigabePruefen(profil, {
      berechtigtePersonId: "exp-1",
      primaerKanal: "email",
      bestaetigungsKanal: "telefon",
      zweiterKontaktwegBestaetigt: true,
      bestaetigtAm: ZEIT,
      bestaetigungsRef: "call-synth-01",
    })).toMatchObject({ ok: false, code: "NICHT_LOESCHBERECHTIGT", autoAusfuehrung: false });

    // Gleicher Kontaktweg -> abgewiesen
    expect(loeschfreigabePruefen(profil, {
      berechtigtePersonId: "del-1",
      primaerKanal: "email",
      bestaetigungsKanal: "email",
      zweiterKontaktwegBestaetigt: true,
      bestaetigtAm: ZEIT,
      bestaetigungsRef: "mail-synth-01",
    })).toMatchObject({ ok: false, code: "ZWEITER_KONTAKTWEG_FEHLT" });

    // In-App ist kein zweiter Kontaktweg
    expect(loeschfreigabePruefen(profil, {
      berechtigtePersonId: "del-1",
      primaerKanal: "email",
      bestaetigungsKanal: "centric_in_app",
      zweiterKontaktwegBestaetigt: true,
      bestaetigtAm: ZEIT,
      bestaetigungsRef: "app-synth-01",
    })).toMatchObject({ ok: false, code: "ZWEITER_KONTAKTWEG_FEHLT" });

    // Gültig: 1 berechtigte Person + getrennter zweiter Kontaktweg
    expect(loeschfreigabePruefen(profil, {
      berechtigtePersonId: "del-1",
      primaerKanal: "centric_in_app",
      bestaetigungsKanal: "telefon",
      zweiterKontaktwegBestaetigt: true,
      bestaetigtAm: ZEIT,
      bestaetigungsRef: "call-synth-02",
    })).toMatchObject({ ok: true, anzahlErforderlich: 1, zweiterKontaktwegBestaetigt: true, autoAusfuehrung: false });
  });

  it("#31/#32: Vollausgabe nur über Betreiber + zweiter Kontaktweg; Download bevorzugt, Archiv nur mit getrenntem Passwortweg", () => {
    const profil = basisProfil();
    const gueltigAntrag = {
      betreiberAbwicklung: true,
      betreiberRef: "op-ticket-synth-1",
      berechtigtePersonId: "exp-1",
      primaerKanal: "email",
      bestaetigungsKanal: "telefon",
      zweiterKontaktwegBestaetigt: true,
      bestaetigtAm: ZEIT,
      bestaetigungsRef: "call-synth-03",
    };

    // Ohne Betreiber-Abwicklung -> abgewiesen
    expect(vollausgabeFreigabePruefen(profil, { ...gueltigAntrag, betreiberAbwicklung: false }))
      .toMatchObject({ ok: false, code: "BETREIBER_ABWICKLUNG_ERFORDERLICH" });

    // Nur löschberechtigt != exportberechtigt
    expect(vollausgabeFreigabePruefen(profil, { ...gueltigAntrag, berechtigtePersonId: "del-1" }))
      .toMatchObject({ ok: false, code: "NICHT_EXPORTBERECHTIGT" });

    // Standardübergabe: Download in CENTRIC bevorzugt
    expect(exportUebergabePruefen(undefined)).toMatchObject({ ok: true, modus: "centric_download", bevorzugt: true });
    expect(vollausgabeFreigabePruefen(profil, gueltigAntrag)).toMatchObject({
      ok: true,
      betreiberAbwicklung: true,
      uebergabe: { modus: "centric_download", bevorzugt: true, passwortGetrennt: null },
      autoAusfuehrung: false,
    });

    // Verschlüsseltes Archiv: Klartext-Passwortfeld, schwaches Format oder gleicher Weg -> abgewiesen
    expect(exportUebergabePruefen({
      modus: "verschluesseltes_archiv",
      verschluesselung: "aes-256",
      archivUebermittlungsKanal: "email",
      passwortGetrennterWeg: true,
      passwortUebermittlungsKanal: "sms",
      passwort: "darf-hier-nie-stehen",
    })).toMatchObject({ ok: false, code: "KLARTEXT_PASSWORT_VERBOTEN" });

    expect(exportUebergabePruefen({
      modus: "verschluesseltes_archiv",
      verschluesselung: "zip-unverschluesselt",
      archivUebermittlungsKanal: "email",
      passwortGetrennterWeg: true,
      passwortUebermittlungsKanal: "sms",
    })).toMatchObject({ ok: false, code: "ARCHIV_PASSWORTWEG_UNGUELTIG" });

    expect(exportUebergabePruefen({
      modus: "verschluesseltes_archiv",
      verschluesselung: "aes-256",
      archivUebermittlungsKanal: "email",
      passwortGetrennterWeg: true,
      passwortUebermittlungsKanal: "email",
    })).toMatchObject({ ok: false, code: "ARCHIV_PASSWORTWEG_UNGUELTIG" });

    // Gültiges verschlüsseltes Archiv mit getrenntem Passwortweg
    expect(vollausgabeFreigabePruefen(profil, {
      ...gueltigAntrag,
      uebergabe: {
        modus: "verschluesseltes_archiv",
        verschluesselung: "age",
        archivUebermittlungsKanal: "email",
        passwortGetrennterWeg: true,
        passwortUebermittlungsKanal: "signal",
      },
    })).toMatchObject({
      ok: true,
      uebergabe: {
        modus: "verschluesseltes_archiv",
        bevorzugt: false,
        verschluesselung: "age",
        passwortGetrennt: true,
        archivUebermittlungsKanal: "email",
        passwortUebermittlungsKanal: "signal",
      },
    });
  });

  it("Integration (opt-in): loeschlaufVorbereiten & vollausgabeBetrieb setzen Richtlinie fail-closed durch ohne Altpfade zu brechen", () => {
    const profil = basisProfil();
    const sicht = {
      version: 9,
      mandanten: [{
        id: "pilot-synth-01",
        name: "Pilot Synth",
        personen: [],
        aufbewahrung: { plandatenMonate: 24, stammdatenMonate: 36, gruendeMonate: 6 },
      }],
    };

    // Ohne pilotRichtlinie: loeschlaufVorbereiten unverändert; vollausgabeBetrieb ist fail-closed (Opt-out nur explizit)
    expect(loeschlaufVorbereiten(sicht, "pilot-synth-01", TAG, { vorschau: true })).toHaveProperty("nichts", true);
    expect(vollausgabeBetrieb(sicht, { rolle: "leitung", mandantId: "pilot-synth-01" })).toMatchObject({
      status: 403,
      code: "BETREIBER_ABWICKLUNG_ERFORDERLICH",
    });
    expect(vollausgabeBetrieb(sicht, { rolle: "leitung", mandantId: "pilot-synth-01" }, { freigabePflicht: false }).modus).toBe("leitung");

    // Mit pilotRichtlinie & ungültiger Bestätigung: fail-closed
    const lBlock = loeschlaufVorbereiten(
      sicht,
      "pilot-synth-01",
      TAG,
      { bestaetigt: "0".repeat(32) },
      {},
      { pilotRichtlinie: { profil, antrag: { berechtigtePersonId: "exp-1" } } },
    );
    expect(lBlock).toMatchObject({ code: "NICHT_LOESCHBERECHTIGT" });

    // Mit gültiger Löschfreigabe: kommt bis zur normalen Fachprüfung durch
    const lFrei = loeschlaufVorbereiten(
      sicht,
      "pilot-synth-01",
      TAG,
      { bestaetigt: "0".repeat(32) },
      {},
      {
        pilotRichtlinie: {
          profil,
          antrag: {
            berechtigtePersonId: "del-1",
            primaerKanal: "centric_in_app",
            bestaetigungsKanal: "telefon",
            zweiterKontaktwegBestaetigt: true,
            bestaetigtAm: ZEIT,
            bestaetigungsRef: "call-synth-04",
          },
        },
      },
    );
    expect(lFrei).toHaveProperty("nichts", true);

    // Vollausgabe mit fehlender Betreiber-Abwicklung: 403 fail-closed
    const vBlock = vollausgabeBetrieb(
      sicht,
      { rolle: "leitung", mandantId: "pilot-synth-01" },
      { pilotRichtlinie: { profil, antrag: { betreiberAbwicklung: false } } },
    );
    expect(vBlock).toMatchObject({ status: 403, code: "BETREIBER_ABWICKLUNG_ERFORDERLICH" });

    // Vollausgabe mit gültiger Freigabe + getrenntem Archiv: erlaubt
    const vOk = vollausgabeBetrieb(
      sicht,
      { rolle: "leitung", mandantId: "pilot-synth-01" },
      {
        pilotRichtlinie: {
          profil,
          antrag: {
            betreiberAbwicklung: true,
            betreiberRef: "op-ticket-synth-2",
            berechtigtePersonId: "exp-1",
            primaerKanal: "email",
            bestaetigungsKanal: "sms",
            zweiterKontaktwegBestaetigt: true,
            bestaetigtAm: ZEIT,
            bestaetigungsRef: "sms-synth-01",
            uebergabe: {
              modus: "verschluesseltes_archiv",
              verschluesselung: "7z-aes-256",
              archivUebermittlungsKanal: "email",
              passwortGetrennterWeg: true,
              passwortUebermittlungsKanal: "telefon",
            },
          },
        },
      },
    );
    expect(vOk).toMatchObject({
      modus: "leitung",
      exportArt: "kunden_vollausgabe",
      uebergabe: { modus: "verschluesseltes_archiv", passwortGetrennt: true },
    });

    // § 13: fehlendes / null-Profil bei pilotRichtlinie oder freigabePflicht schlägt fail-closed fehl (nie überspringen)
    expect(vollausgabeBetrieb(
      sicht,
      { rolle: "leitung", mandantId: "pilot-synth-01" },
      { freigabePflicht: true, pilotRichtlinie: { profil: null, antrag: {} } },
    )).toMatchObject({ status: 403, code: "PROFIL_UNGUELTIG" });
    expect(vollausgabeBetrieb(
      sicht,
      { rolle: "leitung", mandantId: "pilot-synth-01" },
      { freigabePflicht: true },
    )).toMatchObject({ status: 403, code: "BETREIBER_ABWICKLUNG_ERFORDERLICH" });

    // § 13 / W35-31: nur genuine technische Datensicherung (zweck="datensicherung") ist von Kunden-Vollausgabe getrennt
    expect(vollausgabeBetrieb(
      sicht,
      { nurSicherung: true, mandantId: "pilot-synth-01", umfang: "betrieb", zweck: "datensicherung" },
      { freigabePflicht: true },
    )).toMatchObject({ modus: "leitung", exportArt: "technische_sicherung" });
    expect(vollausgabeBetrieb(
      sicht,
      { nurSicherung: true, mandantId: "pilot-synth-01", umfang: "personal", zweck: "lohnabrechnung" },
      { freigabePflicht: true },
    )).toMatchObject({ status: 403, code: "BETREIBER_ABWICKLUNG_ERFORDERLICH" });
    expect(vollausgabeBetrieb(
      sicht,
      { nurSicherung: true, mandantId: "pilot-synth-01" },
      { freigabePflicht: true },
    )).toMatchObject({ status: 403, code: "BETREIBER_ABWICKLUNG_ERFORDERLICH" });
  });

  it("Review-Härtung: Cross-Tenant-Sperre (MANDANT_ABWEICHUNG), 30-min-Bypass, Case-Insensitive-IDs, String-kundenAdressen, C1/Bidi und verschachtelte Passwörter", () => {
    const profilA = basisProfil({ mandantId: "pilot-a" });
    const sicht = {
      version: 9,
      mandanten: [
        { id: "pilot-a", name: "Pilot A", personen: [], aufbewahrung: { plandatenMonate: 24, stammdatenMonate: 36, gruendeMonate: 6 } },
        { id: "pilot-b", name: "Pilot B", personen: [], aufbewahrung: { plandatenMonate: 24, stammdatenMonate: 36, gruendeMonate: 6 } },
      ],
    };
    const delAntragA = {
      berechtigtePersonId: "del-1",
      primaerKanal: "centric_in_app",
      bestaetigungsKanal: "telefon",
      zweiterKontaktwegBestaetigt: true,
      bestaetigtAm: ZEIT,
      bestaetigungsRef: "call-synth-x1",
    };
    const expAntragA = {
      betreiberAbwicklung: true,
      betreiberRef: "op-ticket-synth-x1",
      berechtigtePersonId: "exp-1",
      primaerKanal: "email",
      bestaetigungsKanal: "telefon",
      zweiterKontaktwegBestaetigt: true,
      bestaetigtAm: ZEIT,
      bestaetigungsRef: "call-synth-x2",
    };

    // P1: Cross-Tenant-Wiederverwendung strikt abgewiesen (in Prüffunktionen, loeschlaufVorbereiten & vollausgabeBetrieb)
    expect(loeschfreigabePruefen(profilA, { ...delAntragA, mandantId: "pilot-b" }))
      .toMatchObject({ ok: false, code: "MANDANT_ABWEICHUNG" });
    expect(vollausgabeFreigabePruefen(profilA, { ...expAntragA, mandantId: "pilot-b" }))
      .toMatchObject({ ok: false, code: "MANDANT_ABWEICHUNG" });
    expect(loeschlaufVorbereiten(sicht, "pilot-b", TAG, { bestaetigt: "0".repeat(32) }, {}, {
      pilotRichtlinie: { profil: profilA, antrag: delAntragA },
    })).toMatchObject({ code: "MANDANT_ABWEICHUNG" });
    expect(vollausgabeBetrieb(sicht, { rolle: "leitung", mandantId: "pilot-b" }, {
      pilotRichtlinie: { profil: profilA, antrag: expAntragA },
    })).toMatchObject({ status: 403, code: "MANDANT_ABWEICHUNG" });

    // P2: fortdauernd + zwischenmeldung / ungemeldete entwarnung < 30 min abgewiesen
    expect(pilotStoerungsmeldungBewerten({
      stoerungKlasse: "fortdauernd",
      dauerMinuten: 15,
      meldungArt: "zwischenmeldung",
      kontakte: basisKontakte(),
      wesentlicheAenderung: true,
      aenderungsgrund: "Zwischenstand",
    })).toMatchObject({ ok: false, code: "SCHWELLE_30_MIN_NICHT_ERREICHT", warteMinuten: 15 });
    expect(pilotStoerungsmeldungBewerten({
      stoerungKlasse: "fortdauernd",
      dauerMinuten: 15,
      meldungArt: "entwarnung",
      kontakte: basisKontakte(),
      behebungGeprueft: true,
      geprueftAm: ZEIT,
      geprueftDurch: "betreiber-1",
    })).toMatchObject({ ok: false, code: "SCHWELLE_30_MIN_NICHT_ERREICHT", warteMinuten: 15 });
    expect(pilotStoerungsmeldungBewerten({
      stoerungKlasse: "fortdauernd",
      dauerMinuten: 15,
      meldungArt: "entwarnung",
      erstinfoGesendet: true,
      kontakte: basisKontakte(),
      behebungGeprueft: true,
      geprueftAm: ZEIT,
      geprueftDurch: "betreiber-1",
    })).toMatchObject({ ok: true, meldungArt: "entwarnung", behebungGeprueft: true });

    // P3: Case-Insensitive ID-Dubletten abgewiesen (Kontaktpaar & Berechtigtenlisten)
    expect(pilotStoerungsmeldungBewerten({
      stoerungKlasse: "akut_blockade",
      meldungArt: "erstinformation",
      kontakte: {
        hauptkontakt: { id: "HK-1", kanal: "email" },
        vertretung: { id: "hk-1", kanal: "telefon" },
      },
    })).toMatchObject({ ok: false, code: "KONTAKTE_UNVOLLSTAENDIG" });
    expect(pilotBetriebsKontaktePruefen(basisProfil({
      exportberechtigte: [
        { id: "EXP-1", kanal: "email", ausdruecklichBenannt: true, benanntAm: TAG, benanntDurch: "leitung-1" },
        { id: "exp-1", kanal: "telefon", ausdruecklichBenannt: true, benanntAm: TAG, benanntDurch: "leitung-1" },
      ],
    }))).toMatchObject({ ok: false, code: "PROFIL_UNVOLLSTAENDIG" });

    // P3: String-kundenAdressen darf nicht zeichenweise iteriert werden (fail-closed)
    expect(internerAlarmEmpfaengerPruefen({
      kanal: "email",
      empfaenger: OPS_MAIL,
      kundenAdressen: KUNDE_MAIL,
      env: {},
      konfig: {},
    })).toMatchObject({ ok: false, grund: "KUNDENADRESSEN_UNGUELTIG" });

    // P3: C1- und Bidi-Steuerzeichen abgewiesen (inkl. \u0085, \u202e, \ufeff)
    expect(internerAlarmEmpfaengerPruefen({
      kanal: "email",
      empfaenger: `ops\u202e@example.invalid`,
      env: {},
      konfig: {},
    })).toMatchObject({ ok: false, grund: "EMAIL_UNGUELTIG" });
    expect(pilotStoerungsmeldungBewerten({
      stoerungKlasse: "fortdauernd",
      dauerMinuten: 40,
      meldungArt: "zwischenmeldung",
      kontakte: basisKontakte(),
      wesentlicheAenderung: true,
      aenderungsgrund: "Update\u0085Zeile",
    })).toMatchObject({ ok: false, code: "KEINE_WESENTLICHE_AENDERUNG" });
    expect(pilotStoerungsmeldungBewerten({
      stoerungKlasse: "fortdauernd",
      dauerMinuten: 40,
      meldungArt: "zwischenmeldung",
      kontakte: basisKontakte(),
      wesentlicheAenderung: true,
      aenderungsgrund: "\ufeffUpdate",
    })).toMatchObject({ ok: false, code: "KEINE_WESENTLICHE_AENDERUNG" });

    // P3: Verschachtelte Klartext-Passwortfelder in uebergabe und antrag abgewiesen
    expect(exportUebergabePruefen({
      modus: "verschluesseltes_archiv",
      verschluesselung: "aes-256",
      archivUebermittlungsKanal: "email",
      passwortGetrennterWeg: true,
      passwortUebermittlungsKanal: "sms",
      meta: { nested: [{ password: "darf-nie-hier-stehen" }] },
    })).toMatchObject({ ok: false, code: "KLARTEXT_PASSWORT_VERBOTEN" });
    expect(loeschfreigabePruefen(profilA, {
      ...delAntragA,
      details: { secret: "darf-nie-hier-stehen" },
    })).toMatchObject({ ok: false, code: "KLARTEXT_PASSWORT_VERBOTEN" });
    expect(vollausgabeFreigabePruefen(profilA, {
      ...expAntragA,
      details: [{ token: "darf-nie-hier-stehen" }],
    })).toMatchObject({ ok: false, code: "KLARTEXT_PASSWORT_VERBOTEN" });
    // Zyklische Objekte stürzen nicht ab (WeakSet-Guard)
    const zyklisch = { ...expAntragA };
    zyklisch.self = zyklisch;
    expect(vollausgabeFreigabePruefen(profilA, zyklisch)).toMatchObject({ ok: true });
    // 254-Zeichen-Mail-Limit angeglichen an vorlagen-betrieb.mjs (lokal <= 64, Gesamt <= 254)
    const langeMail = `${"a".repeat(60)}@${"b".repeat(180)}.example`;
    expect(langeMail.length).toBeLessThanOrEqual(254);
    expect(internerAlarmEmpfaengerPruefen({
      kanal: "email",
      empfaenger: langeMail,
      kundenAdressen: [langeMail],
      env: {},
      konfig: {},
    })).toMatchObject({ ok: false, grund: "KUNDENADRESSE_GESPERRT" });
  });
});
