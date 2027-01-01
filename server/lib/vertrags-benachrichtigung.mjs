/* ==========================================================================
   BE-18 / BE-19 — VERTRAGS-BENACHRICHTIGUNGEN (6 Ereignisse, Deduplizierung)

   Verbindet die bestätigten Fristen aus `vertragsfristen.mjs` (`mitnahmeTermine`)
   und den hashverketteten Vertragsstand aus `vertragsstatus.mjs`
   (`kuendigungsVorgangId`, `genehmigteExportVerlaengerungTage`) mit einer
   mandantengetrennten Versand-/Planungsablage (`vertragsbenachr:<raum>:<mandantId>`).

   SICHERHEITSSPERRE (fail-closed):
   - `VERTRAGS_BENACHRICHTIGUNG_VERSAND_AKTIV === false`
   - `VERTRAGS_LOESCHLAUF_AKTIV === false`
   Aus diesem Modul wird KEIN realer E-Mail-Versand und KEIN Löschlauf aktiv
   ausgelöst. Eine Zustellung erfolgt erst, wenn ein autorisierter Aufrufer
   ausdrücklich die Freigabe aktiviert und eine Versandfunktion übergibt.
   ========================================================================== */

import { createHash } from "node:crypto";
import { mitnahmeTermine } from "./vertragsfristen.mjs";
import {
  genehmigteExportVerlaengerungTage,
  kuendigungsVorgangId,
  vertragPruefen,
} from "./vertragsstatus.mjs";
import { unterRaumsperre } from "./raumsperre.mjs";

/** Harte Codesperre: kein automatischer Versand aus diesem Codepfad. */
export const VERTRAGS_BENACHRICHTIGUNG_VERSAND_AKTIV = false;
/** Harte Codesperre: kein automatischer Löschlauf aus diesem Codepfad. */
export const VERTRAGS_LOESCHLAUF_AKTIV = false;

/** Die sechs BE-18/19-Ereignisse je Kündigungsvorgang. */
export const VERTRAGS_EREIGNISSE = Object.freeze([
  "kuendigung_eingang",
  "vertragsende",
  "export_erinnerung_14",
  "export_erinnerung_3",
  "loeschung_vorwarnung_7",
  "loeschung_bestaetigt",
]);
export const VERTRAGS_EMPFAENGER_ROLLEN = Object.freeze(["hauptkontakt", "vertretung"]);
export const VERTRAGS_KANAELE = Object.freeze(["mail", "in_app"]);
export const VERTRAGS_BENACHR_PRAEFIX = "vertragsbenachr:";

const TAG_RE = /^\d{4}-\d{2}-\d{2}$/;
const tagGueltig = (t) => typeof t === "string" && TAG_RE.test(t) && !Number.isNaN(Date.parse(`${t}T00:00:00Z`))
  && new Date(`${t}T00:00:00Z`).toISOString().slice(0, 10) === t;
const objekt = (x) => !!x && typeof x === "object" && !Array.isArray(x);
const kennungOk = (x) => typeof x === "string" && /^[A-Za-z0-9._-]{1,120}$/.test(x);

export const vertragsBenachrSchluessel = (raum, mandantId) => `${VERTRAGS_BENACHR_PRAEFIX}${raum}:${mandantId}`;

/**
 * Deterministischer Deduplizierungsschlüssel je Kündigungsvorgang, Ereignis, Empfängerrolle und Kanal.
 * Enthält keine Klartext-Adresse und keinen Personennamen.
 * @param {{raum: string, mandantId: string, vorgangId: string, ereignis: string, empfaengerRolle: string, kanal: string}} a
 */
export function zustellSchluessel(a) {
  const roh = `${a.raum}|${a.mandantId}|${a.vorgangId}|${a.ereignis}|${a.empfaengerRolle}|${a.kanal}`;
  return createHash("sha256").update(roh).digest("hex").slice(0, 32);
}

/**
 * Normiert die Empfänger (Hauptkontakt + Vertretung) ohne Klartext-Geheimnisse.
 * @param {any} eingabe
 */
function empfaengerNormieren(eingabe) {
  const quelle = objekt(eingabe) ? eingabe : {};
  const lese = (rolle) => {
    const r = quelle[rolle];
    if (!objekt(r)) return null;
    const mailErreichbar = r.mailErreichbar !== undefined
      ? r.mailErreichbar === true
      : (typeof r.email === "string" && r.email.includes("@") && !/[\r\n\0]/.test(r.email));
    const inAppErreichbar = r.inAppErreichbar === true;
    const ref = typeof r.personId === "string" && r.personId.trim()
      ? r.personId.trim().slice(0, 80)
      : (typeof r.kennung === "string" && r.kennung.trim() ? r.kennung.trim().slice(0, 80) : rolle);
    return { rolle, ref, mailErreichbar, inAppErreichbar };
  };
  const haupt = lese("hauptkontakt");
  const vertr = lese("vertretung");
  return [haupt, vertr].filter(Boolean);
}

/**
 * Prüft, ob ein belastbarer Löschvollzug vorliegt (niemals aus dem Kalender ableiten!).
 * @param {any} loeschNachweis
 */
function loeschNachweisVollzogen(loeschNachweis) {
  if (!objekt(loeschNachweis)) return false;
  if (loeschNachweis.vollzogen !== true) return false;
  if (!tagGueltig(loeschNachweis.am)) return false;
  if (typeof loeschNachweis.umfang !== "string" || loeschNachweis.umfang.trim().length < 3) return false;
  return true;
}

/**
 * Plant die 6 BE-18/19-Ereignisse rein aus Vertrag, bestätigter Verlängerung und Löschstatus.
 * Löst weder Versand noch Löschung aus.
 * @param {{
 *   raum: string, mandantId: string, vertrag: any,
 *   empfaenger?: any, loeschungGesperrt?: boolean, loeschNachweis?: any
 * }} a
 */
export function vertragsEreignissePlanen(a) {
  if (!objekt(a) || !kennungOk(a.raum) || !kennungOk(a.mandantId)) {
    return { ok: false, code: "ANGABEN", grund: "Raum und Betrieb müssen gültige Kennungen sein." };
  }
  if (!objekt(a.vertrag) || !vertragPruefen(a.vertrag).ok) {
    return { ok: false, code: "VERTRAG_UNGUELTIG", grund: "Der Vertragsdatensatz ist nicht unversehrt." };
  }
  const vorgangId = kuendigungsVorgangId(a.vertrag);
  if (!vorgangId) {
    return { ok: true, vorgangId: null, genehmigteTage: 0, termine: [], bereinigt: true };
  }
  const genehmigteTage = genehmigteExportVerlaengerungTage(a.vertrag);
  const plan = mitnahmeTermine(a.vertrag, genehmigteTage);
  if (!plan) {
    return { ok: false, code: "FRISTEN_UNSCHLUESSIG", grund: "Die Vertragsfristen sind widersprüchlich." };
  }
  const gesperrt = a.loeschungGesperrt !== false;
  const vollzogen = !gesperrt && loeschNachweisVollzogen(a.loeschNachweis);
  const empfaenger = empfaengerNormieren(a.empfaenger || a.vertrag.pilotRichtlinie || null);

  const ereignisDaten = [
    ["kuendigung_eingang", plan.eingang, plan.eingang ? "geplant" : "datum_fehlt", false],
    ["vertragsende", plan.ende, "geplant", false],
    ["export_erinnerung_14", plan.erinnerung14, "geplant", false],
    ["export_erinnerung_3", plan.erinnerung3, "geplant", false],
    ["loeschung_vorwarnung_7", plan.vorwarnung, gesperrt ? "gesperrt" : "geplant", gesperrt],
    ["loeschung_bestaetigt", vollzogen ? a.loeschNachweis.am : null, gesperrt ? "gesperrt" : (vollzogen ? "geplant" : "kein_vollzug"), gesperrt],
  ];

  const termine = [];
  const rollenListe = empfaenger.length
    ? empfaenger
    : [{ rolle: "hauptkontakt", ref: "hauptkontakt", mailErreichbar: false, inAppErreichbar: false }];

  for (const [ereignis, datum, basisStatus, istGesperrt] of ereignisDaten) {
    for (const emp of rollenListe) {
      for (const kanal of VERTRAGS_KANAELE) {
        const erreichbar = kanal === "mail" ? emp.mailErreichbar : emp.inAppErreichbar;
        let status = basisStatus;
        if (basisStatus === "geplant" && !erreichbar) {
          status = kanal === "in_app" ? "nicht_erreichbar" : "unzustellbar";
        }
        termine.push({
          schluessel: zustellSchluessel({
            raum: a.raum,
            mandantId: a.mandantId,
            vorgangId,
            ereignis,
            empfaengerRolle: emp.rolle,
            kanal,
          }),
          raum: a.raum,
          mandantId: a.mandantId,
          vorgangId,
          ereignis,
          empfaengerRolle: emp.rolle,
          empfaengerRef: emp.ref,
          kanal,
          faelligAm: datum,
          genehmigteTage,
          erreichbar,
          inAppErreichbar: emp.inAppErreichbar,
          loeschungGesperrt: istGesperrt,
          loeschNachweisVollzogen: ereignis === "loeschung_bestaetigt" ? vollzogen : false,
          ...(ereignis === "loeschung_bestaetigt" && vollzogen ? { loeschUmfang: a.loeschNachweis.umfang.trim().slice(0, 120) } : {}),
          status,
          zugestelltAm: null,
          betreiberGemeldet: status === "unzustellbar",
        });
      }
    }
  }
  return { ok: true, vorgangId, genehmigteTage, termine, bereinigt: false };
}

/**
 * Liest den gespeicherten Planungs-/Zustellstand für Raum und Betrieb (nie als leer maskieren bei Defekt).
 * @param {any} store @param {string} raum @param {string} mandantId
 */
export async function vertragsBenachrichtigungenLesen(store, raum, mandantId) {
  if (!kennungOk(raum) || !kennungOk(mandantId)) {
    throw Object.assign(new Error("Vertragsbenachrichtigungen: ungültige Kennung"), { code: "ANGABEN" });
  }
  const o = await store.get(vertragsBenachrSchluessel(raum, mandantId), { type: "json" });
  if (o === null || o === undefined) return { v: 1, raum, mandantId, eintraege: [], betreiberMeldungen: [] };
  if (!objekt(o) || !Array.isArray(o.eintraege) || !Array.isArray(o.betreiberMeldungen)) {
    throw Object.assign(new Error("Vertragsbenachrichtigungen: Ablage unlesbar"), { code: "BESTAND_UNLESBAR" });
  }
  return o;
}

const OFFENE_STATI = new Set(["geplant", "datum_fehlt", "gesperrt", "kein_vollzug", "nicht_erreichbar", "unzustellbar"]);

/**
 * Gleicht den gespeicherten Plan mit dem aktuellen Vertragsstand ab (unter Raumsperre):
 * - Bei Rücknahme einer Kündigung: alle offenen Einträge entfernen, bestätigte (`zugestellt`) behalten.
 * - Bei genehmigter Verlängerung: offene Termine ersetzen (v. a. `export_erinnerung_14`, `export_erinnerung_3`),
 *   bereits bestätigte Zustellungen NIEMALS duplizieren oder zurücksetzen.
 * - Bei gesperrter Löschung / fehlendem Nachweis: niemals `loeschung_bestaetigt` als Vollzug markieren.
 * - Bei unzustellbaren Pflichtempfängern: neutrale Betreibermeldung ohne PII vormerken.
 * Löst KEINEN Versand und KEINEN Löschlauf aus.
 * @param {any} store
 * @param {{raum: string, mandantId: string, vertrag: any, heute: string, empfaenger?: any, loeschungGesperrt?: boolean, loeschNachweis?: any}} a
 */
export async function vertragsBenachrichtigungenAbgleichen(store, a) {
  if (!objekt(a) || !tagGueltig(a.heute)) {
    return { ok: false, code: "DATUM", grund: "Kein gültiges Stichtagsdatum." };
  }
  const plan = vertragsEreignissePlanen(a);
  if (!plan.ok) return plan;

  return unterRaumsperre(`@vertragsbenachr:${a.raum}:${a.mandantId}`, async () => {
    const bestand = await vertragsBenachrichtigungenLesen(store, a.raum, a.mandantId);
    const altMap = new Map(bestand.eintraege.map((e) => [e.schluessel, e]));
    let neu = 0;
    let ersetzt = 0;
    let bereinigt = 0;
    let uebersprungenBereitsZugestellt = 0;

    if (!plan.vorgangId) {
      const behalten = bestand.eintraege.filter((e) => e.status === "zugestellt");
      bereinigt = bestand.eintraege.length - behalten.length;
      const neuMeldungen = bestand.betreiberMeldungen.filter((m) => m.status === "zugestellt");
      await store.setJSON(vertragsBenachrSchluessel(a.raum, a.mandantId), {
        v: 1,
        raum: a.raum,
        mandantId: a.mandantId,
        eintraege: behalten,
        betreiberMeldungen: neuMeldungen,
        aktualisiertAm: a.heute,
      });
      return {
        ok: true,
        vorgangId: null,
        genehmigteTage: 0,
        neu,
        ersetzt,
        bereinigt,
        uebersprungenBereitsZugestellt,
        versandAktiv: VERTRAGS_BENACHRICHTIGUNG_VERSAND_AKTIV,
        loeschlaufAktiv: VERTRAGS_LOESCHLAUF_AKTIV,
      };
    }

    const planKeys = new Set(plan.termine.map((t) => t.schluessel));
    const naechste = [];

    for (const alt of bestand.eintraege) {
      if (alt.status === "zugestellt") {
        naechste.push(alt);
        if (planKeys.has(alt.schluessel)) uebersprungenBereitsZugestellt += 1;
      } else if (!planKeys.has(alt.schluessel) && OFFENE_STATI.has(alt.status)) {
        bereinigt += 1;
      }
    }

    const meldungen = new Map(bestand.betreiberMeldungen.map((m) => [m.schluessel, m]));
    for (const ziel of plan.termine) {
      const alt = altMap.get(ziel.schluessel);
      if (alt && alt.status === "zugestellt") continue;
      if (!alt) {
        neu += 1;
      } else if (alt.faelligAm !== ziel.faelligAm || alt.genehmigteTage !== ziel.genehmigteTage
        || alt.status !== ziel.status || alt.loeschungGesperrt !== ziel.loeschungGesperrt
        || alt.loeschNachweisVollzogen !== ziel.loeschNachweisVollzogen) {
        ersetzt += 1;
      }
      naechste.push(ziel);
      if (ziel.status === "unzustellbar" && !meldungen.has(ziel.schluessel)) {
        meldungen.set(ziel.schluessel, {
          schluessel: ziel.schluessel,
          raum: ziel.raum,
          mandantId: ziel.mandantId,
          vorgangId: ziel.vorgangId,
          ereignis: ziel.ereignis,
          empfaengerRolle: ziel.empfaengerRolle,
          kanal: ziel.kanal,
          grund: "unzustellbar",
          erfasstAm: a.heute,
          status: "offen",
        });
      }
    }

    await store.setJSON(vertragsBenachrSchluessel(a.raum, a.mandantId), {
      v: 1,
      raum: a.raum,
      mandantId: a.mandantId,
      eintraege: naechste,
      betreiberMeldungen: [...meldungen.values()],
      aktualisiertAm: a.heute,
    });

    return {
      ok: true,
      vorgangId: plan.vorgangId,
      genehmigteTage: plan.genehmigteTage,
      neu,
      ersetzt,
      bereinigt,
      uebersprungenBereitsZugestellt,
      versandAktiv: VERTRAGS_BENACHRICHTIGUNG_VERSAND_AKTIV,
      loeschlaufAktiv: VERTRAGS_LOESCHLAUF_AKTIV,
    };
  });
}

/**
 * Einzelnen geplanten Eintrag zustellen — standardmäßig HART GESPERRT durch
 * `VERTRAGS_BENACHRICHTIGUNG_VERSAND_AKTIV === false`!
 * Dedupliziert streng je (vorgangId, ereignis, empfaengerRolle, kanal).
 * Meldet Unzustellbarkeit neutral an den Betreiber.
 * @param {any} store
 * @param {{
 *   raum: string, mandantId: string, schluessel: string, heute: string,
 *   mailFn?: ((e: any) => Promise<{ok: boolean, grund?: string}>)|null,
 *   inAppFn?: ((e: any) => Promise<{ok: boolean, grund?: string}>)|null,
 *   betreiberMeldenFn?: ((m: any) => Promise<any>)|null,
 *   aktiv?: boolean
 * }} a
 */
export async function vertragsBenachrichtigungZustellen(store, a) {
  const versandFreigegeben = Boolean(VERTRAGS_BENACHRICHTIGUNG_VERSAND_AKTIV);
  const aktiv = Boolean(a && a.aktiv === true) && versandFreigegeben;
  if (!aktiv) {
    return {
      ok: false,
      gesendet: false,
      code: "VERSAND_GESPERRT",
      grund: "Automatischer Versand von Vertragsbenachrichtigungen ist deaktiviert.",
    };
  }
  if (!objekt(a) || !tagGueltig(a.heute) || typeof a.schluessel !== "string" || !a.schluessel) {
    return { ok: false, gesendet: false, code: "ANGABEN", grund: "Ungültige Zustellangaben." };
  }
  return unterRaumsperre(`@vertragsbenachr:${a.raum}:${a.mandantId}`, async () => {
    const bestand = await vertragsBenachrichtigungenLesen(store, a.raum, a.mandantId);
    const idx = bestand.eintraege.findIndex((e) => e.schluessel === a.schluessel);
    if (idx < 0) return { ok: false, gesendet: false, code: "NICHT_GEFUNDEN", grund: "Eintrag nicht vorhanden." };
    const eintrag = bestand.eintraege[idx];
    if (eintrag.status === "zugestellt") {
      return { ok: true, gesendet: false, uebersprungen: true, grund: "bereits-zugestellt" };
    }
    if (eintrag.ereignis === "loeschung_bestaetigt" && (eintrag.loeschungGesperrt || !eintrag.loeschNachweisVollzogen)) {
      return { ok: false, gesendet: false, code: "LOESCHUNG_GESPERRT", grund: "Kein belegter Löschvollzug." };
    }
    if (eintrag.loeschungGesperrt && eintrag.ereignis === "loeschung_vorwarnung_7") {
      return { ok: false, gesendet: false, code: "LOESCHUNG_GESPERRT", grund: "Löschung ist gesperrt." };
    }
    if (eintrag.kanal === "in_app" && !eintrag.inAppErreichbar) {
      return { ok: false, gesendet: false, code: "NICHT_ERREICHBAR", grund: "In-App-Kanal nicht erreichbar." };
    }
    const sender = eintrag.kanal === "mail" ? a.mailFn : a.inAppFn;
    if (typeof sender !== "function") {
      return { ok: false, gesendet: false, code: "KEIN_SENDER", grund: "Kein Versandweg übergeben." };
    }
    const ergebnis = await sender(eintrag).catch(() => ({ ok: false, grund: "versandfehler" }));
    const kopie = [...bestand.eintraege];
    const meldungen = [...bestand.betreiberMeldungen];
    if (ergebnis && ergebnis.ok === true) {
      kopie[idx] = { ...eintrag, status: "zugestellt", zugestelltAm: a.heute };
      await store.setJSON(vertragsBenachrSchluessel(a.raum, a.mandantId), { ...bestand, eintraege: kopie, betreiberMeldungen: meldungen, aktualisiertAm: a.heute });
      return { ok: true, gesendet: true, status: "zugestellt" };
    }
    const meldung = {
      schluessel: eintrag.schluessel,
      raum: eintrag.raum,
      mandantId: eintrag.mandantId,
      vorgangId: eintrag.vorgangId,
      ereignis: eintrag.ereignis,
      empfaengerRolle: eintrag.empfaengerRolle,
      kanal: eintrag.kanal,
      grund: ergebnis && typeof ergebnis.grund === "string" ? ergebnis.grund.slice(0, 60) : "unzustellbar",
      erfasstAm: a.heute,
      status: "offen",
    };
    kopie[idx] = { ...eintrag, status: "unzustellbar", betreiberGemeldet: true };
    if (!meldungen.some((m) => m.schluessel === meldung.schluessel)) meldungen.push(meldung);
    await store.setJSON(vertragsBenachrSchluessel(a.raum, a.mandantId), { ...bestand, eintraege: kopie, betreiberMeldungen: meldungen, aktualisiertAm: a.heute });
    if (typeof a.betreiberMeldenFn === "function") await a.betreiberMeldenFn(meldung).catch(() => {});
    return { ok: false, gesendet: false, code: "UNZUSTELLBAR", meldung };
  });
}
