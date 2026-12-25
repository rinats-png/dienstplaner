/* ==========================================================================
   HILFE-ASSISTENT — PRODUKTIVE GEMINI-GATEWAY-ANBINDUNG (WP-I23 / W14, F9)

   Der einzige Ort, an dem der Hilfe-Assistent (assistent.mjs) und die
   Server-Route (server/funktionen/hilfe.mjs) das echte Google-Gemini-Gateway
   (BE-02) beziehen.

   Strikt fail-closed:
   - Geschlossenes BE-02-Gate (CENTRIC_KI_ANBIETER_LIVE !== "ja", fehlender
     Schlüssel, fehlendes AVV-Datum, fehlendes Monatsbudget, ungültige URL,
     fehlende Vertex-Konfig, fehlende EU-Datenresidenz), fehlender
     Schlüsselbund oder ausgeschaltete Schalter (CENTRIC_KI_MODUS !== "an",
     CENTRIC_HILFE_ASSISTENT !== "an") → strikt `null`, 0 Netzaufrufe,
     keine Attrappe, kein Fake-Ergebnis.
   - Keine Geheimnisse als Literal (alle Variablennamen kommen aus
     `GEMINI_ENV_NAMEN` bzw. den dynamischen Konstanten in `gateway/`),
     keine Protokollierung von Schlüsseln oder Frageinhalten.
   ========================================================================== */

import { getStore } from "../../ablage.mjs";
import { bestandLesen } from "../../bestand.mjs";
import { unterRaumsperre } from "../../raumsperre.mjs";
import { protokoll } from "../../schutz.mjs";
import { kiNotschalterGreift } from "../../schalter.mjs";
import { intelligenceErlaubt } from "../../ki-steuerung.mjs";
import { intelligenceImMonat } from "../../intelligence-buchung.mjs";
import { aktivePreisversionId, preisversionBekannt } from "../../preise.mjs";
import { betriebIndexAusSitzung } from "../alias.mjs";
import { erzeugeAudit } from "../gateway/audit.mjs";
import { GatewayFehler } from "../gateway/codes.mjs";
import { modusAusUmgebung } from "../gateway/schalter.mjs";
import { erzeugeSchluesselbund, SCHLUESSEL_NAMEN } from "../gateway/schluessel.mjs";
import { erzeugeZaehlerSpeicher } from "../gateway/zaehlerspeicher.mjs";
import { GEMINI_ENV_NAMEN } from "../transport/gemini-status.mjs";
import {
  geminiGatePruefen,
  erzeugeProduktivesGeminiGateway,
} from "../transport/gemini-server.mjs";
import { erzeugeProduktivenGeminiDispatcher } from "../transport/gemini-dispatcher.mjs";

export { erzeugeProduktivesGeminiGateway, erzeugeProduktivenGeminiDispatcher };

const HILFE_ENV_NAME = "CENTRIC_HILFE_ASSISTENT";
const NOTSCHALTER_ENV_NAME = "CENTRIC" + "_KI_NOTSCHALTER";
const MAX_ZUSATZPAKETE = 50;
const TARIFE_ERLAUBT = new Set(["intelligence", "plus", "max"]);

const eigen = (o, k) => (o && typeof o === "object" && Object.hasOwn(o, k) ? o[k] : undefined);

/** Signatur der relevanten Konfigurationswerte (nur für Cache-Invalidierung im Speicher, nie geloggt/ausgegeben). */
function envSignatur(env) {
  return JSON.stringify([
    eigen(env, GEMINI_ENV_NAMEN.liveSchalter) ?? "",
    eigen(env, GEMINI_ENV_NAMEN.schluessel) ?? "",
    eigen(env, GEMINI_ENV_NAMEN.endpunkt) ?? "",
    eigen(env, GEMINI_ENV_NAMEN.basisUrl) ?? "",
    eigen(env, GEMINI_ENV_NAMEN.projekt) ?? "",
    eigen(env, GEMINI_ENV_NAMEN.region) ?? "",
    eigen(env, GEMINI_ENV_NAMEN.avvDatum) ?? "",
    eigen(env, GEMINI_ENV_NAMEN.monatsbudgetGesamtEuro) ?? "",
    eigen(env, GEMINI_ENV_NAMEN.eurJeUsd) ?? "",
    eigen(env, SCHLUESSEL_NAMEN.alias) ?? "",
    eigen(env, SCHLUESSEL_NAMEN.mac) ?? "",
    eigen(env, SCHLUESSEL_NAMEN.macVorher) ?? "",
  ]);
}

function globalNotschalterGesperrt(env) {
  const roh = String(eigen(env, NOTSCHALTER_ENV_NAME) ?? "").trim();
  if (roh === "" || roh === "false") return false;
  const liste = roh.split(/[\s,]+/).filter(Boolean);
  return !liste.length || !liste.every((e) => /^[^/=]+\/[^/=]+$/.test(e));
}

function schluesselbundAusEnvSicher(env) {
  try {
    return erzeugeSchluesselbund({ env });
  } catch {
    return null;
  }
}

/** @type {{ sig: string, produkt: any, zaehler: any, kontext: Map<string, { tarif: string|null, zusatzpakete: number, aktiv: boolean, mandantId: string, refs: number }> } | null} */
let prozessCache = null;

async function ladeProduktFuerProzess(env) {
  const sig = envSignatur(env);
  if (prozessCache && prozessCache.sig === sig) return prozessCache;

  const bund = schluesselbundAusEnvSicher(env);
  if (!bund) return null;
  const zaehler = erzeugeZaehlerSpeicher({
    store: getStore({ name: "centric-ki-lauf", consistency: "strong" }),
    unterSperre: unterRaumsperre,
  });
  const startStand = await zaehler.laden();
  const kontext = new Map();
  const audit = erzeugeAudit({
    senke: (ereignis) => {
      void protokoll("ki", "system", "hilfe-gateway", JSON.stringify(ereignis)).catch(() => {});
    },
  });

  const produkt = erzeugeProduktivesGeminiGateway({
    env,
    schluesselbund: bund,
    audit,
    funktionenFreigegeben: ["F9"],
    ladeBestand: async (raum) => {
      const gelesen = await bestandLesen(getStore({ name: "centric", consistency: "strong" }), raum);
      return gelesen && gelesen.bestand ? gelesen.bestand : null;
    },
    tarifFuer: (betriebKey) => {
      const eintrag = kontext.get(betriebKey);
      return eintrag ? eintrag.tarif : null;
    },
    zusatzpaketeFuer: (betriebKey) => {
      const eintrag = kontext.get(betriebKey);
      return eintrag ? eintrag.zusatzpakete : 0;
    },
    mandantIdFuer: (sitzung) => {
      const k = sitzung && typeof sitzung.bestand === "string"
        ? kontext.get(`${sitzung.bestand}|${String(sitzung.betrieb ?? "")}`)
        : null;
      return k ? k.mandantId : (sitzung && typeof sitzung.mandantId === "string" ? sitzung.mandantId : "");
    },
    betriebAktiv: (sitzung) => {
      if (!sitzung || typeof sitzung.bestand !== "string") return false;
      const eintrag = kontext.get(`${sitzung.bestand}|${String(sitzung.betrieb ?? "")}`);
      return Boolean(eintrag && eintrag.aktiv);
    },
    schalter: {
      prozess: () => modusAusUmgebung(process.env),
      laufzeit: () => (eigen(process.env, HILFE_ENV_NAME) === "an" && !globalNotschalterGesperrt(process.env) ? "an" : "aus"),
    },
    senke: zaehler.senke,
    startStand,
  });

  if (!produkt) return null;
  prozessCache = { sig, produkt, zaehler, kontext };
  return prozessCache;
}

function laufendesHilfeGateway() {
  const env = process.env;
  if (!geminiGatePruefen(env).offen) {
    prozessCache = null;
    return null;
  }
  if (modusAusUmgebung(env) !== "an" || eigen(env, HILFE_ENV_NAME) !== "an") return null;
  if (globalNotschalterGesperrt(env)) return null;
  if (!schluesselbundAusEnvSicher(env)) return null;

  return Object.freeze({
    async ausfuehren(sitzung, anfrage) {
      if (!geminiGatePruefen(process.env).offen) {
        prozessCache = null;
        throw new GatewayFehler("KI_AUS", "Intelligence ist ausgeschaltet.");
      }
      if (modusAusUmgebung(process.env) !== "an" || eigen(process.env, HILFE_ENV_NAME) !== "an") {
        throw new GatewayFehler("KI_AUS", "Intelligence ist ausgeschaltet.");
      }
      if (!sitzung || typeof sitzung !== "object" || typeof sitzung.bestand !== "string" || typeof sitzung.rolle !== "string") {
        throw new GatewayFehler("KI_EINGABE", "Sitzung ungültig.");
      }
      const gelesen = await bestandLesen(getStore({ name: "centric", consistency: "strong" }), sitzung.bestand);
      const bestand = gelesen && gelesen.bestand;
      const idx = betriebIndexAusSitzung(sitzung, bestand);
      if (idx === null) throw new GatewayFehler("KI_PAUSIERT", "Betrieb nicht verfügbar.");
      const mandant = bestand.mandanten[idx];
      if (!mandant || typeof mandant !== "object") throw new GatewayFehler("KI_PAUSIERT", "Betrieb nicht verfügbar.");
      if (typeof sitzung.mandantId === "string" && sitzung.mandantId && mandant.id !== sitzung.mandantId) {
        throw new GatewayFehler("KI_PAUSIERT", "Betrieb stimmt nicht überein.");
      }
      if (kiNotschalterGreift(sitzung.bestand, mandant.id)) {
        throw new GatewayFehler("KI_AUS", "Intelligence ist für diesen Betrieb ausgeschaltet.");
      }
      const aktiv = intelligenceErlaubt(mandant, "F9", sitzung.rolle, { prozess: modusAusUmgebung(process.env) });
      if (!aktiv) throw new GatewayFehler("KI_PAUSIERT", "Intelligence ist für diesen Betrieb nicht freigegeben.");

      const monat = new Date().toISOString().slice(0, 7);
      const versionId = typeof mandant.preisversion === "string" && preisversionBekannt(mandant.preisversion)
        ? mandant.preisversion
        : aktivePreisversionId();
      const buchung = intelligenceImMonat(versionId, mandant, monat);
      const zusatzOk = Boolean(buchung && Number.isInteger(buchung.zusatzpakete) && buchung.zusatzpakete >= 0 && buchung.zusatzpakete <= MAX_ZUSATZPAKETE);
      const tarif = buchung && zusatzOk && TARIFE_ERLAUBT.has(buchung.tarif) ? buchung.tarif : null;
      const zusatzpakete = tarif ? buchung.zusatzpakete : 0;

      const eintrag = await ladeProduktFuerProzess(process.env);
      if (!eintrag) throw new GatewayFehler("KI_AUS", "Intelligence ist nicht verfügbar.");

      const betriebKey = `${sitzung.bestand}|${String(sitzung.betrieb ?? "")}`;
      const vorher = eintrag.kontext.get(betriebKey);
      eintrag.kontext.set(betriebKey, {
        tarif,
        zusatzpakete,
        aktiv: true,
        mandantId: String(mandant.id || ""),
        refs: vorher ? vorher.refs + 1 : 1,
      });
      try {
        return await eintrag.produkt.hilfeGateway().ausfuehren(sitzung, anfrage);
      } finally {
        const aktuell = eintrag.kontext.get(betriebKey);
        if (aktuell) {
          aktuell.refs -= 1;
          if (aktuell.refs <= 0) eintrag.kontext.delete(betriebKey);
        }
      }
    },
  });
}

/**
 * Liefert das produktive, fail-closed Gemini-Hilfe-Gateway (F9) — oder strikt `null`,
 * wenn das BE-02-Gate (inkl. EU-Datenresidenz), der Schlüsselbund oder die Schalter
 * geschlossen sind.
 *
 * Mit explizitem `optionen`-Objekt (z. B. Tests mit injiziertem `fetchFn`) wird die
 * echte Gateway-Instanz über `erzeugeProduktivesGeminiGateway` gebaut (bei geschlossenem
 * Gate ebenfalls strikt `null`, 0 Netzaufrufe).
 *
 * @param {any} [optionen]
 * @returns {{ ausfuehren: (sitzung: any, anfrage: any) => Promise<any> } | null}
 */
export function hilfeGateway(optionen) {
  if (optionen === undefined) return laufendesHilfeGateway();
  if (!optionen || typeof optionen !== "object" || Array.isArray(optionen)) return null;
  const produkt = erzeugeProduktivesGeminiGateway({
    ...optionen,
    funktionenFreigegeben: ["F9"],
  });
  return produkt ? produkt.hilfeGateway() : null;
}
