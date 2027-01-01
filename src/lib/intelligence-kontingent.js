/* ==========================================================================
   INTELLIGENCE — KONTINGENT, PREISE & ZUKAUF-VORSCHAU (WP-I35, rein lesend)

   Grundlage: die eine versionierte Preisquelle server/lib/preise.mjs (Standard
   PREISVERSION_1219 = „2026-12-19“, bei Bestandsverträgen deren eigene Version
   ohne Rückwirkung), server/lib/intelligence-buchung.mjs und intelligence/credits-vorgaben.mjs.

   Streng rein & browserfähig (keine node:-Importe, kein Netz, kein Speicher,
   keine Buchungs- oder Schreibfunktion). Der Zukauf bleibt fail-closed gesperrt,
   solange nicht alle Freigaben ausdrücklich über Server-Status (`freigabenStatus` /
   `sperren` / `selbstbuchungFreigegeben`) als aktiv übermittelt wurden
   (Standard: `false`, `ZUSATZPAKET.buchbar = false`, `FREIGABE_STAND = "geplant"`).
   ========================================================================== */
import {
  PREISVERSION_1219,
  FREIGABE_STAND,
  preisversion,
  preisversionImMonat,
  preisRechnen,
} from "../../server/lib/preise.mjs";
import {
  intelligenceImMonat,
  intelligenceRechnungsEingaben,
  ZUSATZPAKETE_JE_EINTRAG_MAX,
} from "../../server/lib/intelligence-buchung.mjs";
import {
  ZUSATZPAKET,
  WARNSTUFEN,
  BESTAETIGUNG_AB_CREDITS,
  warnstufe,
  vorabanzeige,
} from "../../server/lib/intelligence/credits-vorgaben.mjs";

const MONAT = /^\d{4}-(0[1-9]|1[0-2])$/;
const istObjekt = (x) => !!x && typeof x === "object" && !Array.isArray(x);
const nichtNegativZahl = (x) => (typeof x === "number" && Number.isFinite(x) && x >= 0 ? x : null);

/** Verbindliche Preisstufen-Hinweise für die lesende Anzeige (P-7). */
export const KONTINGENT_STUFEN_HINWEIS = Object.freeze({
  geplant: "Geplant — noch nicht freigegeben und nicht buchbar.",
  "technisch verfügbar": "Technisch verfügbar, noch nicht freigegeben — nicht buchbar.",
  freigegeben: "Freigegeben — Zukauf noch nicht aktiviert.",
  buchbar: "Buchbar.",
});

/** Zentrale Sperrtexte des Zukauf-Guards (WP-I35). */
export const ZUKAUF_SPERRGRUENDE = Object.freeze({
  selbstbuchung: "Die Selbstbuchung ist noch gesperrt.",
  zusatzpaket: "Das Credit-Zusatzpaket ist nur vorbereitet und nicht buchbar.",
  freigabePaket: "Das Credit-Zusatzpaket ist noch nicht kommerziell freigegeben.",
  freigabeIntelligence: "Die Intelligence-Tarife sind noch nicht kommerziell freigegeben.",
  keinTarif: "Zusatzcredits setzen einen aktiven Intelligence-Tarif im gewählten Monat voraus.",
  versionOhneZusatzpaket: "Die Preisversion dieses Vertrags kennt kein Zusatzpaket mit bestätigtem Budget.",
});

/**
 * Ermittelt `SELBSTBUCHUNG_FREIGEGEBEN` fail-closed aus direktem Boolean,
 * `sperren`-Objekt oder einer `/api/betreiber/freigaben`-Antwort (`freigabenStatus` / `betreiberFreigaben` / `freigaben`).
 * Bei `notAus === true`, `integritaetOk === false`, explizitem `false` oder fehlenden Angaben immer `false`.
 * @param {{ selbstbuchungFreigegeben?: boolean, sperren?: any, freigabenStatus?: any, betreiberFreigaben?: any, freigaben?: any }} [opt]
 * @returns {boolean}
 */
export function selbstbuchungAusStatus(opt = {}) {
  if (!istObjekt(opt)) return false;
  if (opt.selbstbuchungFreigegeben === false) return false;
  const statusQuelle = istObjekt(opt.freigabenStatus)
    ? opt.freigabenStatus
    : (istObjekt(opt.betreiberFreigaben)
      ? opt.betreiberFreigaben
      : (istObjekt(opt.freigaben) ? opt.freigaben : null));
  const sperrenQuelle = istObjekt(opt.sperren) ? opt.sperren : null;
  if (statusQuelle && (statusQuelle.notAus === true || statusQuelle.integritaetOk === false)) return false;
  if (sperrenQuelle && (sperrenQuelle.notAus === true || sperrenQuelle.integritaetOk === false)) return false;

  const hatStatus = statusQuelle !== null && (
    istObjekt(statusQuelle.schalter)
    || Object.prototype.hasOwnProperty.call(statusQuelle, "SELBSTBUCHUNG_FREIGEGEBEN")
  );
  const hatSperren = sperrenQuelle !== null
    && Object.prototype.hasOwnProperty.call(sperrenQuelle, "SELBSTBUCHUNG_FREIGEGEBEN");

  if (!hatStatus && !hatSperren) return opt.selbstbuchungFreigegeben === true;

  let aktiv = true;
  if (hatStatus) {
    if (istObjekt(statusQuelle.schalter)) {
      const eintrag = statusQuelle.schalter.SELBSTBUCHUNG_FREIGEGEBEN;
      aktiv = aktiv && (
        eintrag === true
        || (istObjekt(eintrag) && eintrag.aktiv === true && eintrag.freigegeben !== false && eintrag.wert !== false)
      );
    } else {
      aktiv = aktiv && statusQuelle.SELBSTBUCHUNG_FREIGEGEBEN === true;
    }
  }
  if (hatSperren) {
    aktiv = aktiv && sperrenQuelle.SELBSTBUCHUNG_FREIGEGEBEN === true;
  }
  return aktiv;
}

function freigabeOptionenAus(o) {
  return {
    selbstbuchungFreigegeben: selbstbuchungAusStatus(o),
    ...(istObjekt(o.freigabe) ? { freigabe: o.freigabe } : {}),
    ...(istObjekt(o.zusatzpaket) ? { zusatzpaket: o.zusatzpaket } : {}),
    ...(istObjekt(o.freigabenStatus) ? { freigabenStatus: o.freigabenStatus } : {}),
    ...(istObjekt(o.betreiberFreigaben) ? { betreiberFreigaben: o.betreiberFreigaben } : {}),
    ...(istObjekt(o.freigaben) ? { freigaben: o.freigaben } : {}),
    ...(istObjekt(o.sperren) ? { sperren: o.sperren } : {}),
  };
}

/**
 * Prüft alle Sperren für einen Zukauf von Zusatzcredits (fail closed).
 * Gibt niemals `erlaubt: true`, solange auch nur eine Freigabe fehlt oder Not-Aus aktiv ist.
 * Ohne Server-Status bleibt `selbstbuchungFreigegeben` standardmäßig `false`.
 * @param {{ selbstbuchungFreigegeben?: boolean, sperren?: any, freigabenStatus?: any, betreiberFreigaben?: any, freigaben?: any, freigabe?: { intelligence?: string, creditZusatzpaket?: string }, zusatzpaket?: { buchbar?: boolean } }} [opt]
 * @returns {{ erlaubt: boolean, gruende: string[] }}
 */
export function zukaufGuard(opt = {}) {
  const o = istObjekt(opt) ? opt : {};
  const freigabe = istObjekt(o.freigabe) ? o.freigabe : FREIGABE_STAND;
  const zp = istObjekt(o.zusatzpaket) ? o.zusatzpaket : ZUSATZPAKET;
  const gruende = [];
  if (selbstbuchungAusStatus(o) !== true) gruende.push(ZUKAUF_SPERRGRUENDE.selbstbuchung);
  if (zp.buchbar !== true) gruende.push(ZUKAUF_SPERRGRUENDE.zusatzpaket);
  if (freigabe.creditZusatzpaket !== "buchbar") gruende.push(ZUKAUF_SPERRGRUENDE.freigabePaket);
  if (freigabe.intelligence !== "buchbar") gruende.push(ZUKAUF_SPERRGRUENDE.freigabeIntelligence);
  return Object.freeze({ erlaubt: gruende.length === 0, gruende: Object.freeze(gruende) });
}

/**
 * Lesende Tarif- und Zusatzpaket-Vorschau aus `server/lib/preise.mjs` (Standard: „2026-12-19“).
 * Interne Größen (API-Budget) werden nur bei ausdrücklichem `mitInternBudget: true` ausgegeben.
 * @param {string} [versionId]
 * @param {{ mitInternBudget?: boolean, selbstbuchungFreigegeben?: boolean, sperren?: any, freigabenStatus?: any, betreiberFreigaben?: any, freigaben?: any, freigabe?: { intelligence?: string, creditZusatzpaket?: string }, zusatzpaket?: { buchbar?: boolean, status?: string } }} [opt]
 */
export function intelligencePreisvorschau(versionId = PREISVERSION_1219, opt = {}) {
  const o = istObjekt(opt) ? opt : {};
  const v = preisversion(versionId);
  const mitIntern = o.mitInternBudget === true;
  const freigabe = istObjekt(o.freigabe) ? o.freigabe : FREIGABE_STAND;
  const zpMeta = istObjekt(o.zusatzpaket) ? o.zusatzpaket : ZUSATZPAKET;
  const guard = zukaufGuard(freigabeOptionenAus(o));
  const intelStufe = freigabe.intelligence || FREIGABE_STAND.intelligence;
  const paketStufe = freigabe.creditZusatzpaket || FREIGABE_STAND.creditZusatzpaket;
  const zp = v.creditZusatzpaket;
  const zusatzMoeglich = !!zp && typeof zp.apiBudgetErhoehung === "number" && Number.isFinite(zp.apiBudgetErhoehung) && zp.apiBudgetErhoehung > 0;
  const warnstufen = Array.isArray(v.intelligenceWarnstufen) && v.intelligenceWarnstufen.length > 0
    ? [...v.intelligenceWarnstufen]
    : [...WARNSTUFEN];
  const nachbuchungen = Array.isArray(v.creditNachbuchungen)
    ? v.creditNachbuchungen.map((nb) => {
      const budget = typeof nb.apiBudgetErhoehung === "number" ? nb.apiBudgetErhoehung : nb.apiBudget;
      const verfuegbar = typeof budget === "number" && Number.isFinite(budget) && budget > 0;
      return {
        id: nb.id,
        credits: typeof nb.credits === "number" ? nb.credits : nb.einheiten,
        preisNetto: nb.preis,
        verfuegbarInVersion: verfuegbar,
        ...(mitIntern && verfuegbar ? { apiBudgetNetto: budget } : {}),
      };
    })
    : [];
  return {
    version: v.id,
    gueltigAb: v.gueltigAb,
    nurLesend: true,
    buchbar: guard.erlaubt,
    tarifStufe: intelStufe,
    tarifHinweis: KONTINGENT_STUFEN_HINWEIS[intelStufe] || KONTINGENT_STUFEN_HINWEIS.geplant,
    paketStufe,
    paketHinweis: KONTINGENT_STUFEN_HINWEIS[paketStufe] || KONTINGENT_STUFEN_HINWEIS.geplant,
    nichtRabattfaehig: true,
    warnstufen,
    bestaetigungAbCredits: BESTAETIGUNG_AB_CREDITS,
    tarife: v.intelligence.map((t) => ({
      id: t.id,
      name: t.name,
      preisNetto: t.preis,
      credits: t.credits,
      ...(t.abPreis ? { abPreis: true } : {}),
      ...(mitIntern ? { apiBudgetNetto: t.apiBudget } : {}),
    })),
    zusatzpaket: zp ? {
      credits: zp.credits,
      preisNetto: zp.preis,
      verfuegbarInVersion: zusatzMoeglich,
      status: zpMeta.status || ZUSATZPAKET.status,
      buchbar: zpMeta.buchbar === true && guard.erlaubt,
      ...(mitIntern && zusatzMoeglich ? { apiBudgetErhoehungNetto: zp.apiBudgetErhoehung } : {}),
    } : null,
    nachbuchungen,
    sperre: guard,
  };
}

/**
 * Rein lesende Kontingentvorschau für einen Betrieb und Monat (JJJJ-MM).
 * Beachtet die Vertragsversion des Betriebs im Monat (`preisversionImMonat`, ohne Rückwirkung);
 * ohne Betrieb (`null`) wird die verbindliche Version „2026-12-19“ als Angebotsvorschau gezeigt.
 * @param {any} m Betrieb oder null
 * @param {string} monat JJJJ-MM
 * @param {{ verbrauchtCredits?: number, verbrauchtMikroEuro?: number, aktionCredits?: number, mitInternBudget?: boolean, selbstbuchungFreigegeben?: boolean, sperren?: any, freigabenStatus?: any, betreiberFreigaben?: any, freigaben?: any, freigabe?: any, zusatzpaket?: any }} [opt]
 */
export function kontingentVorschau(m, monat, opt = {}) {
  const o = istObjekt(opt) ? opt : {};
  const freigabeOpt = freigabeOptionenAus(o);
  const guard = zukaufGuard(freigabeOpt);
  if (typeof monat !== "string" || !MONAT.test(monat)) {
    return { ok: false, grund: "monat-ungueltig", zukaufMoeglich: false, sperre: guard };
  }
  let versionId = typeof o.versionId === "string" && o.versionId ? o.versionId : PREISVERSION_1219;
  try {
    versionId = m && typeof m === "object"
      ? preisversionImMonat(m, monat)
      : (typeof o.versionId === "string" && o.versionId ? o.versionId : PREISVERSION_1219);
  } catch {
    return { ok: false, grund: "version-ungueltig", zukaufMoeglich: false, sperre: guard };
  }
  const preisvorschau = intelligencePreisvorschau(versionId, {
    mitInternBudget: o.mitInternBudget === true,
    ...freigabeOpt,
  });
  const gebucht = m && typeof m === "object" ? intelligenceImMonat(versionId, m, monat) : null;
  const verbrauchtRaw = o.verbrauchtCredits === undefined ? 0 : o.verbrauchtCredits;
  const budgetVerbrauchtRaw = o.verbrauchtMikroEuro === undefined ? 0 : o.verbrauchtMikroEuro;
  const aktionRaw = o.aktionCredits === undefined ? 0 : o.aktionCredits;
  const verbraucht = nichtNegativZahl(verbrauchtRaw);
  const budgetVerbraucht = nichtNegativZahl(budgetVerbrauchtRaw);
  const aktionCredits = nichtNegativZahl(aktionRaw);
  const eingabeGueltig = verbraucht !== null && budgetVerbraucht !== null && aktionCredits !== null;

  if (!gebucht) {
    return {
      ok: true,
      monat,
      version: versionId,
      gebucht: false,
      tarif: null,
      creditsGesamt: 0,
      zusatzpakete: 0,
      zusatzCredits: 0,
      verbrauchtCredits: eingabeGueltig ? verbraucht : null,
      restCredits: 0,
      anteilProzent: null,
      warnstufe: 0,
      vorab: null,
      zukaufMoeglich: false,
      zukaufSperrgruende: [...guard.gruende, ZUKAUF_SPERRGRUENDE.keinTarif],
      preisvorschau,
    };
  }

  if (!eingabeGueltig) {
    return {
      ok: true,
      monat,
      version: versionId,
      gebucht: true,
      tarif: { id: gebucht.tarif, name: gebucht.name, preisNetto: gebucht.preis },
      creditsGesamt: gebucht.creditsGesamt,
      zusatzpakete: gebucht.zusatzpakete,
      zusatzCredits: gebucht.zusatzCredits,
      verbrauchtCredits: null,
      restCredits: 0,
      anteilProzent: null,
      warnstufe: 100,
      vorab: null,
      zukaufMoeglich: false,
      zukaufSperrgruende: [...guard.gruende],
      preisvorschau,
    };
  }

  const anteilCredits = gebucht.creditsGesamt > 0 ? verbraucht / gebucht.creditsGesamt : 1;
  const anteilBudget = gebucht.budgetMikroEuro > 0 ? budgetVerbraucht / gebucht.budgetMikroEuro : 1;
  const anteil = Math.max(anteilCredits, anteilBudget);
  const restCredits = Math.max(0, gebucht.creditsGesamt - verbraucht);
  const vorab = aktionCredits > 0 ? vorabanzeige({
    tarif: gebucht.tarif,
    versionId,
    warnstufen: preisvorschau.warnstufen,
    grenzen: { credits: gebucht.creditsGesamt, budgetMikroEuro: gebucht.budgetMikroEuro },
    verbrauchtCredits: verbraucht,
    verbrauchtMikroEuro: budgetVerbraucht,
    credits: aktionCredits,
  }) : null;
  const zusatzSperren = [...guard.gruende];
  if (!preisvorschau.zusatzpaket || !preisvorschau.zusatzpaket.verfuegbarInVersion) {
    zusatzSperren.push(ZUKAUF_SPERRGRUENDE.versionOhneZusatzpaket);
  }
  return {
    ok: true,
    monat,
    version: versionId,
    gebucht: true,
    tarif: { id: gebucht.tarif, name: gebucht.name, preisNetto: gebucht.preis },
    creditsGesamt: gebucht.creditsGesamt,
    zusatzpakete: gebucht.zusatzpakete,
    zusatzCredits: gebucht.zusatzCredits,
    nachbuchungCredits: gebucht.nachbuchungEinheiten || 0,
    verbrauchtCredits: verbraucht,
    restCredits,
    anteilProzent: Math.min(100, Math.round(anteil * 100)),
    warnstufe: warnstufe(anteil, preisvorschau.warnstufen),
    vorab,
    zukaufMoeglich: zusatzSperren.length === 0,
    zukaufSperrgruende: zusatzSperren,
    preisvorschau,
  };
}

/**
 * Unverbindliche, rein lesende Preisvorschau eines Credit-Zukaufs über `preisRechnen` (keine zweite Arithmetik).
 * Führt niemals eine Buchung aus (`nurVorschau: true, ausfuehrbar: false`); `buchbar` spiegelt nur den Guard-Status (Standard: `false`).
 * @param {any} m Betrieb
 * @param {string} monat JJJJ-MM
 * @param {number} [anzahl]
 * @param {{ selbstbuchungFreigegeben?: boolean, sperren?: any, freigabenStatus?: any, betreiberFreigaben?: any, freigaben?: any, freigabe?: any, zusatzpaket?: any }} [opt]
 */
export function zukaufVorschauRechnen(m, monat, anzahl = 1, opt = {}) {
  const o = istObjekt(opt) ? opt : {};
  const guard = zukaufGuard(freigabeOptionenAus(o));
  const basis = { nurVorschau: true, buchbar: false, ausfuehrbar: false, sperre: guard };
  if (!m || typeof m !== "object") return { ok: false, grund: "betrieb-fehlt", ...basis };
  if (typeof monat !== "string" || !MONAT.test(monat)) return { ok: false, grund: "monat-ungueltig", ...basis };
  if (!Number.isInteger(anzahl) || anzahl < 1 || anzahl > ZUSATZPAKETE_JE_EINTRAG_MAX) {
    return { ok: false, grund: "anzahl-ungueltig", ...basis };
  }
  let versionId;
  try {
    versionId = preisversionImMonat(m, monat);
  } catch {
    return { ok: false, grund: "version-ungueltig", ...basis };
  }
  const v = preisversion(versionId);
  const zp = v.creditZusatzpaket;
  if (!zp || !(typeof zp.apiBudgetErhoehung === "number" && zp.apiBudgetErhoehung > 0)) {
    return { ok: false, grund: "version-ohne-zusatzpaket", hinweis: ZUKAUF_SPERRGRUENDE.versionOhneZusatzpaket, ...basis };
  }
  const gebucht = intelligenceImMonat(versionId, m, monat);
  if (!gebucht) {
    return { ok: false, grund: "kein-tarif", hinweis: ZUKAUF_SPERRGRUENDE.keinTarif, ...basis };
  }
  const rechnungEin = intelligenceRechnungsEingaben(versionId, m, monat);
  const grundtarif = typeof m.tarif === "string" && v.tarife.some((t) => t.id === m.tarif) ? m.tarif : v.tarife[0].id;
  const alt = preisRechnen(versionId, {
    tarif: grundtarif,
    planer: 0,
    standortPersonen: [],
    intelligence: rechnungEin.intelligence,
    creditPakete: rechnungEin.creditPakete || 0,
  });
  const neu = preisRechnen(versionId, {
    tarif: grundtarif,
    planer: 0,
    standortPersonen: [],
    intelligence: rechnungEin.intelligence,
    creditPakete: (rechnungEin.creditPakete || 0) + anzahl,
  });
  const zusatzPosten = neu.posten.find((p) => p.art === "creditZusatzpaket");
  const einzelBetrag = zusatzPosten ? zusatzPosten.einzel : zp.preis;
  return {
    ok: true,
    ...basis,
    buchbar: guard.erlaubt,
    version: versionId,
    monat,
    anzahl,
    creditsDazu: anzahl * zp.credits,
    creditsDanach: gebucht.creditsGesamt + anzahl * zp.credits,
    einzelpreisNetto: einzelBetrag,
    aufpreisNetto: Math.round((neu.festbetrag - alt.festbetrag) * 100) / 100,
    nichtRabattfaehig: true,
    sperrgruende: [...guard.gruende],
    hinweis: `Unverbindliche Vorschau (${guard.erlaubt ? "freigegeben, reine Preisvorschau" : "nicht buchbar"}): ${anzahl} × ${zp.credits} Zusatzcredits für ${monat} (+${(anzahl * einzelBetrag).toFixed(2).replace(".", ",")} € netto, nicht rabattfähig, kein Übertrag).`,
  };
}
