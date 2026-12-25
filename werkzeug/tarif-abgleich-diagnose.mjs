/* ==========================================================================
   TARIF-ABGLEICH-DIAGNOSE (ID 08.03 / 59 / 61 / 63)

   Rein lesendes Diagnosemodul ohne Seiteneffekte, ohne Speicher, ohne Netz
   und ohne Änderung an `server/lib/preise.mjs` oder bestehenden Tarifmodulen:
     1. `tarifAbgleichBericht()`: strukturierter Soll/Ist-Abgleich zwischen
        `PREISVERSION_2027` (`2026-12-21`: assist/smart/intel_pro/advanced/
        intel_enterprise) und `BE-02` (`intelligence`/`plus`/`max` + Zusatzpaket).
        Erfindet und überschreibt keine Werte; markiert jede Abweichung als
        `klaerungsbeduerftig: true`.
     2. `shadowModusBereitschaft(env, shadowStats)`: reine, fail-closed
        Bereitschaftsprüfung vor dem Wechsel von `CENTRIC_TARIFDURCHSETZUNG`
        von `"protokoll"` (Shadow-Mode) auf `"strikt"`. Liest `process.env`
        niemals implizit.
   ========================================================================== */

import { PREISVERSIONEN, PREISVERSION_2027 } from "../server/lib/preise.mjs";
import { TARIF_DURCHSETZUNG_MODI, tarifDurchsetzungModus } from "../server/lib/tarifzugriff.mjs";
import {
  MIKRO_JE_EURO,
  NACHBUCHUNGEN_2027,
  TARIFE,
  TARIFE_2027,
  WARNSTUFEN,
  WARNSTUFEN_2027,
  ZUSATZPAKET,
} from "../server/lib/intelligence/credits-vorgaben.mjs";
import { GEMINI_TARIF_DECKEL_BE02 } from "../server/lib/intelligence/transport/gemini-konstanten.mjs";

/** Mindest-Beobachtungsdauer in Tagen gemäß `server/lib/tarif-weg.mjs` (`tarifDurchsetzungBereitschaft`). */
export const STANDARD_SHADOW_MINDESTTAGE = 14;

const BE02_TARIF_IDS = Object.freeze(["intelligence", "plus", "max"]);
const FLAG_FORM = /^[A-Za-z0-9_.:-]{1,64}$/;
const ERLAUBTE_MODI_SET = new Set(TARIF_DURCHSETZUNG_MODI);

const istEinfachesObjekt = (x) => !!x && typeof x === "object" && !Array.isArray(x);
const eigen = (o, k) => (istEinfachesObjekt(o) && Object.hasOwn(o, k) ? o[k] : undefined);

function tiefEinfrieren(wert) {
  if (!wert || typeof wert !== "object") return wert;
  if (Object.isFrozen(wert)) return wert;
  for (const v of Object.values(wert)) {
    if (v && typeof v === "object") tiefEinfrieren(v);
  }
  return Object.freeze(wert);
}

const sortiereWerte = (werte) => [...werte].sort((a, b) => {
  if (a === b) return 0;
  if (a === null) return 1;
  if (b === null) return -1;
  return a - b;
});

const zahlenListeGleich = (a, b) => (
  Array.isArray(a)
  && Array.isArray(b)
  && a.length === b.length
  && a.every((wert, i) => wert === b[i])
);

function pruefeInterneKonsistenz(v2027) {
  const intel2027 = Array.isArray(v2027.intelligence) ? v2027.intelligence : [];
  const p27Ids = intel2027.map((t) => t.id);
  const cv27Ids = Object.keys(TARIFE_2027);
  const creditsVorgaben2027GleichPreise2027 = (
    p27Ids.length === cv27Ids.length
    && intel2027.every((t) => {
      const c = eigen(TARIFE_2027, t.id);
      if (!c) return false;
      const tBudget = typeof t.apiBudget === "number" ? t.apiBudget * MIKRO_JE_EURO : null;
      return (
        c.preisNettoEuro === t.preis
        && (c.einheiten ?? null) === (t.einheiten ?? null)
        && (c.credits ?? null) === (t.credits ?? null)
        && (c.budgetMikroEuro ?? null) === tBudget
        && Boolean(c.abPreis) === Boolean(t.abPreis)
        && Boolean(c.aufAnfrage) === Boolean(t.aufAnfrage)
      );
    })
  );

  const cvBe02Ids = Object.keys(TARIFE);
  const creditsVorgabenBe02GleichGeminiDeckel = (
    cvBe02Ids.length === BE02_TARIF_IDS.length
    && BE02_TARIF_IDS.every((id) => {
      const c = eigen(TARIFE, id);
      const g = eigen(GEMINI_TARIF_DECKEL_BE02, id);
      return !!c && !!g
        && c.preisNettoEuro === g.preisNettoEuro
        && c.credits === g.credits
        && c.budgetMikroEuro === g.budgetMikroEuro;
    })
  );

  const p27Nachbuchungen = Array.isArray(v2027.creditNachbuchungen) ? v2027.creditNachbuchungen : [];
  const nachbuchungen2027GleichPreise2027 = (
    p27Nachbuchungen.length === NACHBUCHUNGEN_2027.length
    && p27Nachbuchungen.every((p, i) => {
      const n = NACHBUCHUNGEN_2027[i];
      return !!n
        && p.id === n.id
        && p.einheiten === n.einheiten
        && p.preis === n.preisNettoEuro;
    })
  );

  const gz = GEMINI_TARIF_DECKEL_BE02.zusatzpaket;
  const zusatzpaketBe02GleichGeminiDeckel = (
    ZUSATZPAKET.preisNettoEuro === gz.preisNettoEuro
    && ZUSATZPAKET.credits === gz.credits
    && ZUSATZPAKET.budgetErhoehungMikroEuro === gz.budgetErhoehungMikroEuro
  );

  return {
    creditsVorgaben2027GleichPreise2027,
    creditsVorgabenBe02GleichGeminiDeckel,
    nachbuchungen2027GleichPreise2027,
    zusatzpaketBe02GleichGeminiDeckel,
  };
}

/**
 * Erstellt einen rein lesenden, unveränderlichen Vergleichsbericht zwischen
 * `PREISVERSION_2027` (`2026-12-21`) und den `BE-02`-Tarifdeckeln.
 * Überschreibt und erfindet keine Werte.
 */
export function tarifAbgleichBericht() {
  const v2027 = PREISVERSIONEN[PREISVERSION_2027];
  const raw2027 = Array.isArray(v2027.intelligence) ? v2027.intelligence : [];

  const be02Liste = BE02_TARIF_IDS.map((id) => {
    const t = GEMINI_TARIF_DECKEL_BE02[id];
    return {
      id,
      preisNettoEuro: t.preisNettoEuro,
      credits: t.credits,
      budgetMikroEuro: t.budgetMikroEuro,
      apiBudgetEuro: t.budgetMikroEuro / MIKRO_JE_EURO,
      restEuro: t.restEuro,
    };
  });

  const p27IdSet = new Set(raw2027.map((t) => t.id));
  const be02IdSet = new Set(be02Liste.map((t) => t.id));
  const p27Map = new Map(raw2027.map((t) => [t.id, t]));
  const be02Map = new Map(be02Liste.map((t) => [t.id, t]));

  /** @type {Array<{ bereich: string, code: string, schluessel: string, preisversion2027Wert: any, be02Wert: any, klaerungsbeduerftig: true }>} */
  const abweichungen = [];

  const tarifePreisversion2027 = raw2027.map((t) => {
    const apiBudgetEuro = typeof t.apiBudget === "number" && Number.isFinite(t.apiBudget) ? t.apiBudget : null;
    const credits = typeof t.credits === "number" && Number.isFinite(t.credits) ? t.credits : null;
    const einheiten = typeof t.einheiten === "number" && Number.isFinite(t.einheiten) ? t.einheiten : null;
    const befunde = [];
    if (!be02IdSet.has(t.id)) {
      befunde.push("ID_NICHT_IN_BE02");
      abweichungen.push({
        bereich: "id",
        code: "ID_NUR_IN_PREISVERSION_2027",
        schluessel: t.id,
        preisversion2027Wert: t.id,
        be02Wert: null,
        klaerungsbeduerftig: true,
      });
    } else {
      const b = be02Map.get(t.id);
      if (t.preis !== b.preisNettoEuro) {
        befunde.push("PREIS_ABWEICHUNG");
        abweichungen.push({
          bereich: "preis",
          code: "PREIS_ABWEICHUNG",
          schluessel: t.id,
          preisversion2027Wert: t.preis,
          be02Wert: b.preisNettoEuro,
          klaerungsbeduerftig: true,
        });
      }
      if (credits !== b.credits) {
        befunde.push("CREDITS_ABWEICHUNG");
        abweichungen.push({
          bereich: "credits",
          code: "CREDITS_ABWEICHUNG",
          schluessel: t.id,
          preisversion2027Wert: credits,
          be02Wert: b.credits,
          klaerungsbeduerftig: true,
        });
      }
      if (apiBudgetEuro !== b.apiBudgetEuro) {
        befunde.push("API_BUDGET_ABWEICHUNG");
        abweichungen.push({
          bereich: "apiBudget",
          code: "API_BUDGET_ABWEICHUNG",
          schluessel: t.id,
          preisversion2027Wert: apiBudgetEuro,
          be02Wert: b.apiBudgetEuro,
          klaerungsbeduerftig: true,
        });
      }
    }
    if (apiBudgetEuro === null) {
      befunde.push("API_BUDGET_FEHLT");
      abweichungen.push({
        bereich: "apiBudget",
        code: "API_BUDGET_NICHT_FESTGELEGT",
        schluessel: t.id,
        preisversion2027Wert: null,
        be02Wert: be02Map.has(t.id) ? be02Map.get(t.id).apiBudgetEuro : null,
        klaerungsbeduerftig: true,
      });
    }
    if (credits === null) {
      befunde.push("CREDITS_UNBESTIMMT");
    }
    return {
      id: t.id,
      name: t.name,
      preisNettoEuro: t.preis,
      einheiten,
      credits,
      apiBudgetEuro,
      abPreis: t.abPreis === true,
      aufAnfrage: t.aufAnfrage === true,
      inBe02Vorhanden: be02IdSet.has(t.id),
      klaerungsbeduerftig: befunde.length > 0,
      befunde,
    };
  });

  const tarifeBe02 = be02Liste.map((b) => {
    const befunde = [];
    if (!p27IdSet.has(b.id)) {
      befunde.push("ID_NICHT_IN_PREISVERSION_2027");
      abweichungen.push({
        bereich: "id",
        code: "ID_NUR_IN_BE02",
        schluessel: b.id,
        preisversion2027Wert: null,
        be02Wert: b.id,
        klaerungsbeduerftig: true,
      });
    } else {
      const t = p27Map.get(b.id);
      const tBudget = typeof t.apiBudget === "number" && Number.isFinite(t.apiBudget) ? t.apiBudget : null;
      const tCredits = typeof t.credits === "number" && Number.isFinite(t.credits) ? t.credits : null;
      if (t.preis !== b.preisNettoEuro) befunde.push("PREIS_ABWEICHUNG");
      if (tCredits !== b.credits) befunde.push("CREDITS_ABWEICHUNG");
      if (tBudget !== b.apiBudgetEuro) befunde.push("API_BUDGET_ABWEICHUNG");
    }
    return {
      ...b,
      inPreisversion2027Vorhanden: p27IdSet.has(b.id),
      klaerungsbeduerftig: befunde.length > 0,
      befunde,
    };
  });

  const identischePaare = tarifePreisversion2027
    .filter((t) => {
      const b = be02Map.get(t.id);
      return !!b
        && t.preisNettoEuro === b.preisNettoEuro
        && t.credits === b.credits
        && t.apiBudgetEuro === b.apiBudgetEuro;
    })
    .map((t) => t.id);
  const identischSet = new Set(identischePaare);

  const nurInPreisversion2027Ids = tarifePreisversion2027.filter((t) => !be02IdSet.has(t.id)).map((t) => t.id);
  const nurInBe02Ids = be02Liste.filter((b) => !p27IdSet.has(b.id)).map((b) => b.id);
  const gemeinsameIds = tarifePreisversion2027.filter((t) => be02IdSet.has(t.id)).map((t) => t.id);
  const idKlaerung = nurInPreisversion2027Ids.length > 0 || nurInBe02Ids.length > 0;

  const preise2027Set = new Set(tarifePreisversion2027.map((t) => t.preisNettoEuro));
  const preiseBe02Set = new Set(be02Liste.map((b) => b.preisNettoEuro));
  const identischePreise = new Set(tarifePreisversion2027.filter((t) => identischSet.has(t.id)).map((t) => t.preisNettoEuro));
  const preiseNur2027 = sortiereWerte([...preise2027Set].filter((p) => !preiseBe02Set.has(p)));
  const preiseNurBe02 = sortiereWerte([...preiseBe02Set].filter((p) => !preise2027Set.has(p)));
  const preiseOhneDeckung = sortiereWerte([...preise2027Set].filter((p) => preiseBe02Set.has(p) && !identischePreise.has(p)));
  const preisKlaerung = preiseNur2027.length > 0 || preiseNurBe02.length > 0 || preiseOhneDeckung.length > 0;

  for (const p of preiseNur2027) {
    abweichungen.push({
      bereich: "preis",
      code: "PREIS_NUR_IN_PREISVERSION_2027",
      schluessel: String(p),
      preisversion2027Wert: p,
      be02Wert: null,
      klaerungsbeduerftig: true,
    });
  }
  for (const p of preiseNurBe02) {
    abweichungen.push({
      bereich: "preis",
      code: "PREIS_NUR_IN_BE02",
      schluessel: String(p),
      preisversion2027Wert: null,
      be02Wert: p,
      klaerungsbeduerftig: true,
    });
  }
  for (const p of preiseOhneDeckung) {
    abweichungen.push({
      bereich: "preis",
      code: "PREIS_OHNE_ID_UND_LEISTUNGSDECKUNG",
      schluessel: String(p),
      preisversion2027Wert: p,
      be02Wert: p,
      klaerungsbeduerftig: true,
    });
  }

  const credits2027Set = new Set(tarifePreisversion2027.map((t) => t.credits));
  const creditsBe02Set = new Set(be02Liste.map((b) => b.credits));
  const identischeCredits = new Set(tarifePreisversion2027.filter((t) => identischSet.has(t.id)).map((t) => t.credits));
  const creditsNur2027 = sortiereWerte([...credits2027Set].filter((c) => !creditsBe02Set.has(c)));
  const creditsNurBe02 = sortiereWerte([...creditsBe02Set].filter((c) => !credits2027Set.has(c)));
  const creditsOhneDeckung = sortiereWerte([...credits2027Set].filter((c) => creditsBe02Set.has(c) && !identischeCredits.has(c)));
  const creditsKlaerung = creditsNur2027.length > 0 || creditsNurBe02.length > 0 || creditsOhneDeckung.length > 0;

  for (const c of creditsNur2027) {
    abweichungen.push({
      bereich: "credits",
      code: "CREDITS_NUR_IN_PREISVERSION_2027",
      schluessel: c === null ? "null" : String(c),
      preisversion2027Wert: c,
      be02Wert: null,
      klaerungsbeduerftig: true,
    });
  }
  for (const c of creditsNurBe02) {
    abweichungen.push({
      bereich: "credits",
      code: "CREDITS_NUR_IN_BE02",
      schluessel: String(c),
      preisversion2027Wert: null,
      be02Wert: c,
      klaerungsbeduerftig: true,
    });
  }
  for (const c of creditsOhneDeckung) {
    abweichungen.push({
      bereich: "credits",
      code: "CREDITS_OHNE_ID_UND_PREISDECKUNG",
      schluessel: c === null ? "null" : String(c),
      preisversion2027Wert: c,
      be02Wert: c,
      klaerungsbeduerftig: true,
    });
  }

  const tarife2027OhneBudget = tarifePreisversion2027.filter((t) => t.apiBudgetEuro === null).map((t) => t.id);
  const apiBudgetKlaerung = tarife2027OhneBudget.length > 0
    || tarifePreisversion2027.some((t) => {
      const b = be02Map.get(t.id);
      return !!b && t.apiBudgetEuro !== b.apiBudgetEuro;
    });

  const p27Zusatz = v2027.creditZusatzpaket;
  const be02Zusatz = GEMINI_TARIF_DECKEL_BE02.zusatzpaket;
  const p27ZusatzBudget = p27Zusatz && typeof p27Zusatz.apiBudgetErhoehung === "number" && Number.isFinite(p27Zusatz.apiBudgetErhoehung)
    ? p27Zusatz.apiBudgetErhoehung
    : null;
  const be02ZusatzBudget = be02Zusatz.budgetErhoehungMikroEuro / MIKRO_JE_EURO;
  const zusatzPreisGleich = !!p27Zusatz && p27Zusatz.preis === be02Zusatz.preisNettoEuro;
  const zusatzCreditsGleich = !!p27Zusatz && p27Zusatz.credits === be02Zusatz.credits;
  const zusatzBudgetGleich = p27ZusatzBudget === be02ZusatzBudget;
  const zusatzBefunde = [];
  if (!zusatzPreisGleich) {
    zusatzBefunde.push("ZUSATZPAKET_PREIS_ABWEICHUNG");
    abweichungen.push({
      bereich: "zusatzpaket",
      code: "ZUSATZPAKET_PREIS_ABWEICHUNG",
      schluessel: "preisNettoEuro",
      preisversion2027Wert: p27Zusatz ? p27Zusatz.preis : null,
      be02Wert: be02Zusatz.preisNettoEuro,
      klaerungsbeduerftig: true,
    });
  }
  if (!zusatzCreditsGleich) {
    zusatzBefunde.push("ZUSATZPAKET_CREDITS_ABWEICHUNG");
    abweichungen.push({
      bereich: "zusatzpaket",
      code: "ZUSATZPAKET_CREDITS_ABWEICHUNG",
      schluessel: "credits",
      preisversion2027Wert: p27Zusatz ? p27Zusatz.credits : null,
      be02Wert: be02Zusatz.credits,
      klaerungsbeduerftig: true,
    });
  }
  if (!zusatzBudgetGleich) {
    zusatzBefunde.push("ZUSATZPAKET_API_BUDGET_ABWEICHUNG");
    abweichungen.push({
      bereich: "zusatzpaket",
      code: "ZUSATZPAKET_API_BUDGET_ABWEICHUNG",
      schluessel: "apiBudgetErhoehungEuro",
      preisversion2027Wert: p27ZusatzBudget,
      be02Wert: be02ZusatzBudget,
      klaerungsbeduerftig: true,
    });
  }

  const p27Nachbuchungen = Array.isArray(v2027.creditNachbuchungen) ? v2027.creditNachbuchungen : [];
  const nachbuchungIds = p27Nachbuchungen.map((n) => n.id);
  const nachbuchungenOhneBudget = p27Nachbuchungen
    .filter((n) => !(typeof n.apiBudgetErhoehung === "number" && Number.isFinite(n.apiBudgetErhoehung) && n.apiBudgetErhoehung > 0))
    .map((n) => n.id);
  const nachbuchungenKlaerung = nachbuchungIds.length > 0;
  if (nachbuchungenKlaerung) {
    abweichungen.push({
      bereich: "nachbuchungen",
      code: "NACHBUCHUNGEN_OHNE_BE02_DECKEL",
      schluessel: "creditNachbuchungen",
      preisversion2027Wert: nachbuchungIds,
      be02Wert: null,
      klaerungsbeduerftig: true,
    });
  }

  const warnstufen2027 = Array.isArray(v2027.intelligenceWarnstufen) ? [...v2027.intelligenceWarnstufen] : [...WARNSTUFEN_2027];
  const warnstufenAlt = [...WARNSTUFEN];
  const warnstufenGleich = zahlenListeGleich(warnstufen2027, warnstufenAlt);
  if (!warnstufenGleich) {
    abweichungen.push({
      bereich: "warnstufen",
      code: "WARNSTUFEN_ABWEICHUNG",
      schluessel: "intelligenceWarnstufen",
      preisversion2027Wert: warnstufen2027,
      be02Wert: warnstufenAlt,
      klaerungsbeduerftig: true,
    });
  }

  const interneKonsistenz = pruefeInterneKonsistenz(v2027);
  const klaerungsbeduerftig = abweichungen.length > 0
    || idKlaerung
    || preisKlaerung
    || creditsKlaerung
    || apiBudgetKlaerung
    || zusatzBefunde.length > 0
    || nachbuchungenKlaerung
    || !warnstufenGleich;

  return tiefEinfrieren({
    schema: "tarif-abgleich-diagnose/v1",
    nurLesend: true,
    preisversion: PREISVERSION_2027,
    be02Quelle: "GEMINI_TARIF_DECKEL_BE02 / credits-vorgaben.mjs",
    klaerungsbeduerftig,
    abgleichVollstaendig: !klaerungsbeduerftig,
    uebersteuerungErfolgt: false,
    tarifePreisversion2027,
    tarifeBe02,
    idAbgleich: {
      nurInPreisversion2027: nurInPreisversion2027Ids,
      nurInBe02: nurInBe02Ids,
      gemeinsam: gemeinsameIds,
      anzahlPreisversion2027: tarifePreisversion2027.length,
      anzahlBe02: be02Liste.length,
      klaerungsbeduerftig: idKlaerung,
    },
    preisAbgleich: {
      preisePreisversion2027: sortiereWerte([...preise2027Set]),
      preiseBe02: sortiereWerte([...preiseBe02Set]),
      nurInPreisversion2027: preiseNur2027,
      nurInBe02: preiseNurBe02,
      gemeinsameWerteOhneDeckung: preiseOhneDeckung,
      identischePaare,
      klaerungsbeduerftig: preisKlaerung,
    },
    creditAbgleich: {
      creditsPreisversion2027: sortiereWerte([...credits2027Set]),
      creditsBe02: sortiereWerte([...creditsBe02Set]),
      nurInPreisversion2027: creditsNur2027,
      nurInBe02: creditsNurBe02,
      gemeinsameWerteOhneDeckung: creditsOhneDeckung,
      identischePaare,
      klaerungsbeduerftig: creditsKlaerung,
    },
    apiBudgetAbgleich: {
      alle2027BudgetsNull: tarife2027OhneBudget.length === tarifePreisversion2027.length,
      tarife2027OhneBudget,
      be02BudgetsEuro: Object.fromEntries(be02Liste.map((b) => [b.id, b.apiBudgetEuro])),
      klaerungsbeduerftig: apiBudgetKlaerung,
    },
    zusatzpaket: {
      preisversion2027: {
        einheiten: p27Zusatz ? p27Zusatz.einheiten : null,
        credits: p27Zusatz ? p27Zusatz.credits : null,
        preisNettoEuro: p27Zusatz ? p27Zusatz.preis : null,
        apiBudgetErhoehungEuro: p27ZusatzBudget,
      },
      be02: {
        credits: be02Zusatz.credits,
        preisNettoEuro: be02Zusatz.preisNettoEuro,
        apiBudgetErhoehungEuro: be02ZusatzBudget,
        budgetErhoehungMikroEuro: be02Zusatz.budgetErhoehungMikroEuro,
        status: ZUSATZPAKET.status,
        buchbar: ZUSATZPAKET.buchbar,
        budgetErhoehungBestaetigt: ZUSATZPAKET.budgetErhoehungBestaetigt,
      },
      preisGleich: zusatzPreisGleich,
      creditsGleich: zusatzCreditsGleich,
      apiBudgetGleich: zusatzBudgetGleich,
      klaerungsbeduerftig: zusatzBefunde.length > 0,
      befunde: zusatzBefunde,
    },
    nachbuchungen: {
      preisversion2027Ids: nachbuchungIds,
      inBe02Vorhanden: false,
      ohneApiBudgetErhoehung: nachbuchungenOhneBudget,
      klaerungsbeduerftig: nachbuchungenKlaerung,
    },
    warnstufenAbgleich: {
      preisversion2027: warnstufen2027,
      be02Alt: warnstufenAlt,
      gleich: warnstufenGleich,
      klaerungsbeduerftig: !warnstufenGleich,
    },
    interneKonsistenz,
    abweichungen,
    hinweis: "Nur Diagnose ohne Wertänderung. ID-, Preis-, Credit- und API-Budget-Abweichungen zwischen PREISVERSION_2027 und BE-02 müssen vor Freischaltung ausdrücklich geklärt werden.",
  });
}

/**
 * Reine, fail-closed Bereitschaftsprüfung vor einem Wechsel von
 * `CENTRIC_TARIFDURCHSETZUNG` von `"protokoll"` (Shadow-Mode) auf `"strikt"`.
 * Greift niemals implizit auf `process.env` zu.
 *
 * @param {Record<string, unknown> | null | undefined} env
 * @param {{
 *   beobachtungsTage?: number,
 *   mindestTage?: number,
 *   waereBlockiert?: number,
 *   prozessBefunde?: number,
 *   offenePilotFlags?: unknown[],
 *   betreiberFreigabe?: boolean,
 *   stichprobeVollstaendig?: boolean,
 * } | null | undefined} shadowStats
 */
export function shadowModusBereitschaft(env, shadowStats) {
  const sicheresEnv = istEinfachesObjekt(env) ? env : {};
  const rohModus = eigen(sicheresEnv, "CENTRIC_TARIFDURCHSETZUNG");
  const rohModusNorm = typeof rohModus === "string" ? rohModus.trim().toLowerCase() : null;
  const aktuellerModus = tarifDurchsetzungModus(/** @type {NodeJS.ProcessEnv} */ (sicheresEnv));

  const fehlend = [];

  let modusProtokoll = true;
  if (rohModus !== undefined && (typeof rohModus !== "string" || !ERLAUBTE_MODI_SET.has(rohModusNorm))) {
    modusProtokoll = false;
    fehlend.push("MODUS_UNGUELTIG");
  } else if (aktuellerModus === "aus") {
    modusProtokoll = false;
    fehlend.push("MODUS_AUS");
  } else if (aktuellerModus === "strikt") {
    modusProtokoll = false;
    fehlend.push("MODUS_BEREITS_STRIKT");
  }

  const stats = istEinfachesObjekt(shadowStats) ? shadowStats : null;
  let beobachtungsTage = null;
  let mindestTage = STANDARD_SHADOW_MINDESTTAGE;
  let waereBlockiert = null;
  let prozessBefunde = null;
  let offenePilotFlagsAnzahl = null;
  let offenePilotFlags = null;
  let betreiberFreigabe = false;

  let beobachtungsdauerErreicht = false;
  let keineWaereBlockiert = false;
  let keineProzessBefunde = false;
  let keineOffenenPilotFlags = false;
  let betreiberFreigabeErteilt = false;

  if (!stats) {
    fehlend.push("SHADOW_STATS_FEHLEN");
  } else {
    const rohMindest = eigen(stats, "mindestTage");
    if (rohMindest !== undefined) {
      if (typeof rohMindest === "number" && Number.isInteger(rohMindest) && rohMindest >= STANDARD_SHADOW_MINDESTTAGE) {
        mindestTage = rohMindest;
      } else {
        mindestTage = STANDARD_SHADOW_MINDESTTAGE;
        fehlend.push("MINDESTDAUER_UNGUELTIG");
      }
    }

    const rohTage = eigen(stats, "beobachtungsTage");
    if (typeof rohTage === "number" && Number.isFinite(rohTage) && rohTage >= 0) {
      beobachtungsTage = Math.floor(rohTage);
      if (beobachtungsTage >= mindestTage) {
        beobachtungsdauerErreicht = true;
      } else {
        fehlend.push("BEOBACHTUNGSZEITRAUM_ZU_KURZ");
      }
    } else {
      fehlend.push("BEOBACHTUNGSDAUER_FEHLT_ODER_UNGUELTIG");
    }

    const rohBlockiert = eigen(stats, "waereBlockiert");
    if (typeof rohBlockiert === "number" && Number.isSafeInteger(rohBlockiert) && rohBlockiert >= 0) {
      waereBlockiert = rohBlockiert;
      if (waereBlockiert === 0) {
        keineWaereBlockiert = true;
      } else {
        fehlend.push("WAERE_BLOCKIERT_OFFEN");
      }
    } else {
      fehlend.push("WAERE_BLOCKIERT_FEHLT_ODER_UNGUELTIG");
    }

    const rohProzess = eigen(stats, "prozessBefunde");
    if (rohProzess === undefined) {
      keineProzessBefunde = true;
    } else if (typeof rohProzess === "number" && Number.isSafeInteger(rohProzess) && rohProzess >= 0) {
      prozessBefunde = rohProzess;
      if (prozessBefunde === 0) {
        keineProzessBefunde = true;
      } else {
        fehlend.push("PROZESS_BEFUNDE_OFFEN");
      }
    } else {
      fehlend.push("PROZESS_BEFUNDE_UNGUELTIG");
    }

    const rohVoll = eigen(stats, "stichprobeVollstaendig");
    if (rohVoll !== undefined && rohVoll !== true) {
      fehlend.push("STICHPROBE_UNVOLLSTAENDIG");
    }

    const rohFlags = eigen(stats, "offenePilotFlags");
    if (Array.isArray(rohFlags)) {
      offenePilotFlagsAnzahl = rohFlags.length;
      let ungueltigesFlag = false;
      offenePilotFlags = rohFlags.map((f) => {
        if (typeof f === "string" && FLAG_FORM.test(f)) return f;
        ungueltigesFlag = true;
        return "UNGUELTIGER_FLAG_EINTRAG";
      });
      if (ungueltigesFlag) fehlend.push("PILOT_FLAGS_UNGUELTIG");
      if (offenePilotFlagsAnzahl === 0) {
        keineOffenenPilotFlags = true;
      } else {
        fehlend.push("OFFENE_PILOT_FLAGS");
      }
    } else {
      fehlend.push("PILOT_FLAGS_FEHLEN_ODER_UNGUELTIG");
    }

    betreiberFreigabe = eigen(stats, "betreiberFreigabe") === true;
    betreiberFreigabeErteilt = betreiberFreigabe;
    if (!betreiberFreigabeErteilt) {
      fehlend.push("BETREIBERFREIGABE_FEHLT");
    }
  }

  return tiefEinfrieren({
    schema: "tarif-shadow-bereitschaft/v1",
    nurLesend: true,
    aktuellerModus,
    zielModus: "strikt",
    bereit: fehlend.length === 0,
    beobachtungsTage,
    mindestTage,
    waereBlockiert,
    prozessBefunde,
    offenePilotFlagsAnzahl,
    offenePilotFlags,
    betreiberFreigabe,
    pruefungen: {
      modusProtokoll,
      beobachtungsdauerErreicht,
      keineWaereBlockiert,
      keineProzessBefunde,
      keineOffenenPilotFlags,
      betreiberFreigabeErteilt,
    },
    fehlend,
    hinweis: "Default bleibt protokoll (Shadow-Mode). Wechsel auf strikt erst ohne offene waere-blockiert-Befunde, ohne offene Pilot-Flags, nach ausreichender Beobachtungsdauer und mit Betreiberfreigabe.",
  });
}
