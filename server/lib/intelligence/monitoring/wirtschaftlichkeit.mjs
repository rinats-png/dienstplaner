/* ==========================================================================
   INTELLIGENCE-MONITORING — §-10-WIRTSCHAFTLICHKEITS- & P1-ANALYSATOR (W-KIM-02)

   Prüft für sämtliche aktiven Intelligence-Tarife, das Zusatzpaket und alle
   `creditNachbuchungen` (`zusatz_500`, `nach_1000..nach_10000`) direkt aus
   `server/lib/preise.mjs` (`aktivePreisversionId()`), ob das zugesagte
   Credit-Kontingent innerhalb des harten API-Budgets vollständig erreichbar ist.

   STRANG C: KEINE Importe aus `gateway/`, `anbieter-live.mjs`,
   `http-transport.mjs`, `gemini-laufzeit.mjs`, `gemini-katalog.mjs` oder
   `gemini-status.mjs`. Kein Netz, kein Dateisystem, kein `process.env`.

   WICHTIG: Dieses Modul ÄNDERT niemals Preise, Budgets oder Credits.
   Es meldet P1-Befunde und liefert kostenbelegte Lösungsvorschläge zur
   Betreiberentscheidung. Für nicht freigegebene 2027-Tarife (`apiBudget: null`)
   werden keine Budgets erfunden (fail-closed `null`).
   ========================================================================== */

import {
  aktivePreisversionId,
  preisversion,
  preisversionBekannt,
} from "../../preise.mjs";
import {
  MIKRO_JE_EURO,
  CREDITS_JE_ART,
  ART_JE_STUFE,
} from "../credits-vorgaben.mjs";
import {
  GEMINI_PREISFAKTOREN,
  GEMINI_WECHSELKURS_VORGABE,
  geminiKatalogFuerProfil,
} from "../transport/gemini-konstanten.mjs";

const PROFILE_ERLAUBT = new Set(["standard", "qualitaet"]);
const REGIONEN_FAKTOR = Object.freeze({
  global: GEMINI_PREISFAKTOREN.global.faktor,
  eu: GEMINI_PREISFAKTOREN.datenresidenzEu.faktor,
});

/** Referenz-Anfragegrößen (Input-/Output-Token inkl. Thinking als Ausgabe). */
export const PROMPT_PROFILE = Object.freeze({
  typisch: Object.freeze({
    1: Object.freeze({ eingabe: 2_500, ausgabe: 600 }),
    2: Object.freeze({ eingabe: 6_000, ausgabe: 1_500 }),
    3: Object.freeze({ eingabe: 12_000, ausgabe: 3_000 }),
  }),
  schwer: Object.freeze({
    1: Object.freeze({ eingabe: 10_000, ausgabe: 1_500 }),
    2: Object.freeze({ eingabe: 20_000, ausgabe: 3_000 }),
    3: Object.freeze({ eingabe: 40_000, ausgabe: 6_000 }),
  }),
});

const euroZuMikro = (euro) => {
  if (typeof euro !== "number" || !Number.isFinite(euro) || euro < 0) return null;
  const mikro = Math.round(euro * MIKRO_JE_EURO);
  return Number.isSafeInteger(mikro) ? mikro : null;
};

const mikroZuEuro = (mikro) => Number((mikro / MIKRO_JE_EURO).toFixed(6));

const divAufrundenBig = (zaehler, nenner) => {
  const n = BigInt(nenner);
  if (n <= 0n) return null;
  const z = BigInt(zaehler);
  if (z <= 0n) return 0;
  const erg = (z + n - 1n) / n;
  const num = Number(erg);
  return Number.isSafeInteger(num) ? num : null;
};

const tiefFreeze = (wert) => {
  if (wert && typeof wert === "object") {
    for (const v of Object.values(wert)) tiefFreeze(v);
    Object.freeze(wert);
  }
  return wert;
};

/**
 * Konservative Ganzzahl-Mikroeuro-Kostenberechnung je Aufruf (`Math.ceil`),
 * ohne Prompt-Caching und mit Thinking-Token vollständig als Ausgabe.
 *
 * @param {{ modellEintrag: { eingabeUsdJeMTok: number, ausgabeUsdJeMTok: number }, eingabeToken: number, ausgabeToken: number, faktor: number, euroJeUsd: number }} a
 * @returns {number|null}
 */
export function berechneAufrufKostenMikro({ modellEintrag, eingabeToken, ausgabeToken, faktor, euroJeUsd }) {
  if (!modellEintrag || typeof modellEintrag !== "object") return null;
  if (typeof modellEintrag.eingabeUsdJeMTok !== "number" || typeof modellEintrag.ausgabeUsdJeMTok !== "number") return null;
  if (!Number.isSafeInteger(eingabeToken) || eingabeToken < 0 || !Number.isSafeInteger(ausgabeToken) || ausgabeToken < 0) return null;
  if (typeof faktor !== "number" || !Number.isFinite(faktor) || faktor <= 0) return null;
  if (typeof euroJeUsd !== "number" || !Number.isFinite(euroJeUsd) || euroJeUsd <= 0 || euroJeUsd > 5) return null;

  const usd = (eingabeToken * modellEintrag.eingabeUsdJeMTok + ausgabeToken * modellEintrag.ausgabeUsdJeMTok) / 1_000_000;
  const exakt = usd * faktor * euroJeUsd * MIKRO_JE_EURO;
  const mikro = Math.ceil(Math.max(0, exakt - 1e-6));
  return Number.isSafeInteger(mikro) ? mikro : null;
}

function modellFuerStufe(katalog, stufe) {
  for (const [id, eintrag] of Object.entries(katalog)) {
    if (eintrag && eintrag.stufe === stufe) return { id, eintrag };
  }
  return null;
}

function paketeAusPreisversion(v) {
  const pakete = [];
  for (const t of Array.isArray(v.intelligence) ? v.intelligence : []) {
    const budgetEuro = typeof t.apiBudget === "number" && Number.isFinite(t.apiBudget) && t.apiBudget > 0 ? t.apiBudget : null;
    pakete.push({
      id: t.id,
      katalogId: t.id,
      typ: "tarif",
      name: t.name,
      preisNettoEuro: t.preis,
      preisNettoMikro: euroZuMikro(t.preis),
      credits: typeof t.credits === "number" && Number.isFinite(t.credits) ? t.credits : null,
      apiBudgetEuro: budgetEuro,
      apiBudgetMikro: budgetEuro === null ? null : euroZuMikro(budgetEuro),
    });
  }
  if (v.creditZusatzpaket && typeof v.creditZusatzpaket === "object") {
    const zp = v.creditZusatzpaket;
    const budgetEuro = typeof zp.apiBudgetErhoehung === "number" && Number.isFinite(zp.apiBudgetErhoehung) && zp.apiBudgetErhoehung > 0
      ? zp.apiBudgetErhoehung
      : null;
    pakete.push({
      id: "zusatzpaket",
      katalogId: zp.id || "zusatzpaket",
      typ: "zusatzpaket",
      name: "Credit-Zusatzpaket",
      preisNettoEuro: zp.preis,
      preisNettoMikro: euroZuMikro(zp.preis),
      credits: typeof zp.credits === "number" && Number.isFinite(zp.credits) ? zp.credits : null,
      apiBudgetEuro: budgetEuro,
      apiBudgetMikro: budgetEuro === null ? null : euroZuMikro(budgetEuro),
    });
  }
  for (const nb of Array.isArray(v.creditNachbuchungen) ? v.creditNachbuchungen : []) {
    const budgetEuro = typeof nb.apiBudget === "number" && Number.isFinite(nb.apiBudget) && nb.apiBudget > 0
      ? nb.apiBudget
      : (typeof nb.apiBudgetErhoehung === "number" && Number.isFinite(nb.apiBudgetErhoehung) && nb.apiBudgetErhoehung > 0
        ? nb.apiBudgetErhoehung
        : null);
    const credits = typeof nb.einheiten === "number" ? nb.einheiten : (typeof nb.credits === "number" ? nb.credits : null);
    pakete.push({
      id: nb.id,
      katalogId: nb.id,
      typ: "nachbuchung",
      name: `Nachbuchung ${credits ?? nb.id}`,
      preisNettoEuro: nb.preis,
      preisNettoMikro: euroZuMikro(nb.preis),
      credits,
      apiBudgetEuro: budgetEuro,
      apiBudgetMikro: budgetEuro === null ? null : euroZuMikro(budgetEuro),
    });
  }
  return pakete;
}

function loesungsvorschlagErstellen(befund, standardVergleich) {
  const benoetigtMikro = befund.apiBudgetMikro === null || befund.fehlendeMikroEuroFuerVolleCredits === null
    ? null
    : befund.apiBudgetMikro + befund.fehlendeMikroEuroFuerVolleCredits;
  const optionen = [
    {
      typ: "budget_anheben",
      beschreibung: benoetigtMikro === null
        ? `API-Budget für ${befund.paketId} manuell prüfen (Bedarf nicht als sichere Ganzzahl berechenbar).`
        : `API-Budget für ${befund.paketId} auf mindestens ${mikroZuEuro(benoetigtMikro).toFixed(2)} € erhöhen, damit alle ${befund.creditsGebucht} Credits nutzbar sind.`,
      aktuellesBudgetEuro: befund.apiBudgetEuro,
      vorgeschlagenesBudgetEuro: benoetigtMikro === null ? null : mikroZuEuro(benoetigtMikro),
      erhoehungEuro: befund.fehlendeEuroFuerVolleCredits,
      deckungsbeitragNachAnpassungEuro: befund.deckungsbeitragOhneBudgetDeckelEuro,
      deckungsbeitragPositiv: befund.deckungsbeitragOhneBudgetDeckelEuro === null ? null : befund.deckungsbeitragOhneBudgetDeckelEuro >= 0,
    },
    {
      typ: "credits_anpassen",
      beschreibung: `Zugesagte Credits bei unverändertem Budget (${befund.apiBudgetEuro.toFixed(2)} €) auf ${befund.maxErreichbareCredits} Credits begrenzen.`,
      aktuelleCredits: befund.creditsGebucht,
      vorgeschlageneCredits: befund.maxErreichbareCredits,
      reduktionCredits: befund.creditsGebucht - befund.maxErreichbareCredits,
      deckungsbeitragNachAnpassungEuro: befund.deckungsbeitragBeiVollauslastungEuro,
    },
    {
      typ: "credit_gewicht_anpassen",
      beschreibung: `Credit-Preis je Stufe-${befund.stufe}-Aufruf (${befund.modell}) von ${befund.creditsJeAufruf} auf mindestens ${divAufrundenBig(BigInt(befund.creditsGebucht) * BigInt(befund.kostenMikroJeAufruf), befund.apiBudgetMikro)} Credits anheben.`,
      aktuelleCreditsJeAufruf: befund.creditsJeAufruf,
      vorgeschlageneCreditsJeAufruf: divAufrundenBig(
        BigInt(befund.creditsGebucht) * BigInt(befund.kostenMikroJeAufruf),
        befund.apiBudgetMikro,
      ),
      unveraendertesBudgetEuro: befund.apiBudgetEuro,
      unveraenderterPreisEuro: befund.preisNettoEuro,
    },
  ];

  if (befund.profil === "qualitaet" && standardVergleich && standardVergleich.kostenMikroJeAufruf < befund.kostenMikroJeAufruf) {
    const ersparnisJeAufrufMikro = befund.kostenMikroJeAufruf - standardVergleich.kostenMikroJeAufruf;
    optionen.push({
      typ: "modell_routing",
      beschreibung: `Teilweise Verlagerung von ${befund.modell} auf ${standardVergleich.modell} (Standardprofil) spart ${mikroZuEuro(ersparnisJeAufrufMikro).toFixed(6)} € je Aufruf.`,
      vonModell: befund.modell,
      zuModell: standardVergleich.modell,
      ersparnisEuroJeAufruf: mikroZuEuro(ersparnisJeAufrufMikro),
      standardMaxErreichbareCredits: standardVergleich.maxErreichbareCredits,
      standardP1Befund: standardVergleich.p1Befund,
    });
  }

  return {
    befundId: `${befund.paketId}:${befund.profil}:${befund.promptProfil}:${befund.region}:s${befund.stufe}`,
    paketId: befund.paketId,
    paketTyp: befund.paketTyp,
    profil: befund.profil,
    promptProfil: befund.promptProfil,
    region: befund.region,
    stufe: befund.stufe,
    modell: befund.modell,
    fehlendeEuroFuerVolleCredits: befund.fehlendeEuroFuerVolleCredits,
    erreichbarkeitProzent: befund.erreichbarkeitProzent,
    aendertPreiseOderBudgets: false,
    status: "vorschlag_nur_zur_betreiberentscheidung",
    optionen,
  };
}

/**
 * Führt die §-10-Wirtschaftlichkeits- und P1-Erreichbarkeitsanalyse durch.
 *
 * @param {{
 *   versionId?: string,
 *   profile?: Array<"standard"|"qualitaet">,
 *   promptProfile?: Array<"typisch"|"schwer">,
 *   regionen?: Array<"global"|"eu">,
 *   euroJeUsd?: number,
 * }} [opt]
 */
export function analysiereWirtschaftlichkeit(opt = {}) {
  const o = opt && typeof opt === "object" ? opt : {};
  const versionId = o.versionId ?? aktivePreisversionId();
  if (!preisversionBekannt(versionId)) {
    return tiefFreeze({ ok: false, grund: "preisversion_unbekannt", versionId });
  }
  const euroJeUsd = o.euroJeUsd ?? GEMINI_WECHSELKURS_VORGABE.euroJeUsd;
  if (typeof euroJeUsd !== "number" || !Number.isFinite(euroJeUsd) || euroJeUsd <= 0 || euroJeUsd > 5) {
    return tiefFreeze({ ok: false, grund: "wechselkurs_ungueltig", euroJeUsd });
  }
  const profile = Array.isArray(o.profile) && o.profile.length ? o.profile : ["standard", "qualitaet"];
  const promptProfile = Array.isArray(o.promptProfile) && o.promptProfile.length ? o.promptProfile : ["typisch", "schwer"];
  const regionen = Array.isArray(o.regionen) && o.regionen.length ? o.regionen : ["global", "eu"];

  for (const p of profile) {
    if (!PROFILE_ERLAUBT.has(p)) return tiefFreeze({ ok: false, grund: "profil_ungueltig", profil: p });
  }
  for (const pp of promptProfile) {
    if (!Object.hasOwn(PROMPT_PROFILE, pp)) return tiefFreeze({ ok: false, grund: "prompt_profil_ungueltig", promptProfil: pp });
  }
  for (const r of regionen) {
    if (!Object.hasOwn(REGIONEN_FAKTOR, r)) return tiefFreeze({ ok: false, grund: "region_ungueltig", region: r });
  }

  const v = preisversion(versionId);
  const pakete = paketeAusPreisversion(v);
  const ergebnisse = [];
  const ergebnisIndex = new Map();

  for (const paket of pakete) {
    for (const profil of profile) {
      const katalog = geminiKatalogFuerProfil(profil);
      for (const promptProfil of promptProfile) {
        const refMap = PROMPT_PROFILE[promptProfil];
        for (const region of regionen) {
          const faktor = REGIONEN_FAKTOR[region];
          for (const stufe of [1, 2, 3]) {
            const modell = modellFuerStufe(katalog, stufe);
            if (!modell) {
              return tiefFreeze({ ok: false, grund: "modell_stufe_fehlt", profil, stufe });
            }
            const ref = refMap[stufe];
            const kostenMikroJeAufruf = berechneAufrufKostenMikro({
              modellEintrag: modell.eintrag,
              eingabeToken: ref.eingabe,
              ausgabeToken: ref.ausgabe,
              faktor,
              euroJeUsd,
            });
            if (kostenMikroJeAufruf === null || kostenMikroJeAufruf <= 0) {
              return tiefFreeze({ ok: false, grund: "kostenberechnung_fehlgeschlagen", profil, stufe });
            }
            const creditsJeAufruf = CREDITS_JE_ART[ART_JE_STUFE[stufe]];
            const basisEintrag = {
              paketId: paket.id,
              katalogId: paket.katalogId,
              paketTyp: paket.typ,
              preisNettoEuro: paket.preisNettoEuro,
              creditsGebucht: paket.credits,
              profil,
              promptProfil,
              eingabeToken: ref.eingabe,
              ausgabeToken: ref.ausgabe,
              region,
              faktor,
              euroJeUsd,
              stufe,
              modell: modell.id,
              creditsJeAufruf,
              kostenMikroJeAufruf,
              kostenEuroJeAufruf: mikroZuEuro(kostenMikroJeAufruf),
            };

            if (paket.apiBudgetMikro === null || paket.credits === null || paket.credits <= 0) {
              const e = {
                ...basisEintrag,
                budgetBekannt: false,
                apiBudgetEuro: null,
                apiBudgetMikro: null,
                maxAufrufeImBudget: null,
                maxErreichbareCredits: null,
                maxErreichbareCreditsGekappt: null,
                erreichbarkeitProzent: null,
                budgetErschoepftVorCredits: null,
                p1Befund: null,
                fehlendeMikroEuroFuerVolleCredits: null,
                fehlendeEuroFuerVolleCredits: null,
                deckungsbeitragBeiVollauslastungEuro: null,
                deckungsbeitragOhneBudgetDeckelEuro: null,
                grund: paket.apiBudgetMikro === null ? "api_budget_nicht_freigegeben" : "credits_nicht_definiert",
              };
              ergebnisse.push(e);
              ergebnisIndex.set(`${paket.id}:${profil}:${promptProfil}:${region}:s${stufe}`, e);
              continue;
            }

            const maxAufrufeImBudget = Math.floor(paket.apiBudgetMikro / kostenMikroJeAufruf);
            const maxAufrufeFuerCredits = Math.floor(paket.credits / creditsJeAufruf);
            const maxErreichbareCredits = maxAufrufeImBudget * creditsJeAufruf;
            const maxErreichbareCreditsGekappt = Math.min(paket.credits, maxErreichbareCredits);
            const erreichbarkeitProzent = Math.round((maxErreichbareCreditsGekappt / paket.credits) * 10_000) / 100;

            const benoetigtesBudgetMikro = divAufrundenBig(
              BigInt(paket.credits) * BigInt(kostenMikroJeAufruf),
              creditsJeAufruf,
            );
            const fehlendeMikroEuroFuerVolleCredits = benoetigtesBudgetMikro === null
              ? null
              : Math.max(0, benoetigtesBudgetMikro - paket.apiBudgetMikro);
            /* Bei unteilbarem Rest (z. B. 500 Cr / 40 Cr = 12 Aufrufe = 480 Cr) zählt das Budget nur dann als
               vorzeitig erschöpft, wenn es proportional weniger als 100 % der Credits deckt ODER nicht einmal
               alle ganzzahligen Aufrufe innerhalb der Credits finanzieren kann (keine Fehl-P1 mit 0 € Fehlbetrag). */
            const budgetDecktVolleCreditsAequivalent = fehlendeMikroEuroFuerVolleCredits === null
              ? null
              : fehlendeMikroEuroFuerVolleCredits === 0;
            const budgetErschoepftVorCredits = benoetigtesBudgetMikro === null
              ? null
              : (!budgetDecktVolleCreditsAequivalent || maxAufrufeImBudget < maxAufrufeFuerCredits);
            const p1Befund = budgetErschoepftVorCredits;
            const realisierteKostenMikro = Math.min(maxAufrufeImBudget, maxAufrufeFuerCredits) * kostenMikroJeAufruf;
            const deckungsbeitragBeiVollauslastungMikro = paket.preisNettoMikro === null
              ? null
              : paket.preisNettoMikro - realisierteKostenMikro;
            const deckungsbeitragOhneBudgetDeckelMikro = paket.preisNettoMikro === null || benoetigtesBudgetMikro === null
              ? null
              : paket.preisNettoMikro - benoetigtesBudgetMikro;

            const e = {
              ...basisEintrag,
              budgetBekannt: true,
              apiBudgetEuro: paket.apiBudgetEuro,
              apiBudgetMikro: paket.apiBudgetMikro,
              maxAufrufeImBudget,
              maxErreichbareCredits,
              maxErreichbareCreditsGekappt,
              erreichbarkeitProzent,
              budgetDecktVolleCreditsAequivalent,
              budgetErschoepftVorCredits,
              p1Befund,
              benoetigtesBudgetMikro,
              fehlendeMikroEuroFuerVolleCredits,
              fehlendeEuroFuerVolleCredits: fehlendeMikroEuroFuerVolleCredits === null ? null : mikroZuEuro(fehlendeMikroEuroFuerVolleCredits),
              deckungsbeitragBeiVollauslastungEuro: deckungsbeitragBeiVollauslastungMikro === null ? null : mikroZuEuro(deckungsbeitragBeiVollauslastungMikro),
              deckungsbeitragOhneBudgetDeckelEuro: deckungsbeitragOhneBudgetDeckelMikro === null ? null : mikroZuEuro(deckungsbeitragOhneBudgetDeckelMikro),
              grund: null,
            };
            ergebnisse.push(e);
            ergebnisIndex.set(`${paket.id}:${profil}:${promptProfil}:${region}:s${stufe}`, e);
          }
        }
      }
    }
  }

  const p1Befunde = ergebnisse
    .filter((e) => e.p1Befund === true)
    .sort((a, b) => (b.fehlendeMikroEuroFuerVolleCredits ?? 0) - (a.fehlendeMikroEuroFuerVolleCredits ?? 0)
      || (a.erreichbarkeitProzent ?? 0) - (b.erreichbarkeitProzent ?? 0));

  const loesungsvorschlaege = p1Befunde.map((b) => {
    const standardKey = `${b.paketId}:standard:${b.promptProfil}:${b.region}:s${b.stufe}`;
    const standardVergleich = b.profil === "qualitaet" ? (ergebnisIndex.get(standardKey) || null) : null;
    return loesungsvorschlagErstellen(b, standardVergleich);
  });

  const zaehle = (liste, fn) => {
    const acc = {};
    for (const item of liste) {
      const k = String(fn(item));
      acc[k] = (acc[k] || 0) + 1;
    }
    return acc;
  };

  return tiefFreeze({
    ok: true,
    versionId,
    euroJeUsd,
    aendertPreiseOderBudgets: false,
    pakete,
    ergebnisse,
    p1Befunde,
    loesungsvorschlaege,
    zusammenfassung: {
      anzahlPruefungen: ergebnisse.length,
      anzahlP1Befunde: p1Befunde.length,
      anzahlOhneBudget: ergebnisse.filter((e) => !e.budgetBekannt).length,
      p1BetroffenePakete: [...new Set(p1Befunde.map((b) => b.paketId))],
      p1NachProfil: zaehle(p1Befunde, (b) => b.profil),
      p1NachPromptProfil: zaehle(p1Befunde, (b) => b.promptProfil),
      p1NachRegion: zaehle(p1Befunde, (b) => b.region),
      p1NachStufe: zaehle(p1Befunde, (b) => b.stufe),
    },
  });
}
