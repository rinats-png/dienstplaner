/* ==========================================================================
   KANONISCHE PLANER- & BETRIEBSLEITER-ZÄHLUNG (P0-ABRECHNUNG-02)

   Reines, zyklenfreies Modul ohne Importe (verhindert Importzyklen zwischen
   server/lib/rechte.mjs, server/lib/preise.mjs, server/lib/selbstbuchung.mjs
   und src/lib/fachlogik.js).

   Regeln (ab Preisversion 2026-12-19 mit kostenloseBetriebsleiter > 0):
     - 1. aktiver planungsberechtigter Betriebsleiter (`leitung`) kostenlos
       und NICHT gegen die 15/16-Großkundengrenze gezählt.
     - Jeder weitere aktive planungsberechtigte Betriebsleiter zählt (+1).
     - Jeder aktive reguläre Planer (`planer`) zählt (+1).
     - Jeder aktive SUB-Planer (`subplaner`) MIT eigenen Planungsrechten
       zählt (+1; niemals pauschal ohne Rechteprüfung).
     - Jede natürliche Person höchstens 1× je Betrieb (Deduplizierung über
       natuerlichePersonId / personId / id, Mehrfachrollen, Mehrfachzugänge,
       standortübergreifend; Vorrang: leitung > planer > subplaner).
     - Beschäftigte ohne Planungsrecht, noch nicht aktive, deaktivierte,
       archivierte, gesperrte, anonymisierte, ruhende (`zugangRuht`),
       ausgeschiedene (`austritt <= stichtag`), künftige (`eintritt > stichtag`)
       sowie zeitlich abgelaufene Zugänge zählen 0.
     - Historische Preisversionen ohne `kostenloseBetriebsleiter` bleiben
       ohne Rückwirkung (nur reguläre aktive Planer).
   ========================================================================== */

export const PLANUNGSRECHTE = Object.freeze(["plan.edit.unit", "plan.edit.all"]);

/** Spiegel der verbindlichen serverseitigen MATRIX (server/lib/rechte.mjs). */
export const STD_PLANUNGSROLLEN_RECHTE = Object.freeze({
  leitung: Object.freeze(["plan.edit.unit", "plan.edit.all"]),
  planer: Object.freeze(["plan.edit.unit", "plan.edit.all"]),
  subplaner: Object.freeze(["plan.edit.unit"]),
  mitarbeiter: Object.freeze([]),
  betriebsrat: Object.freeze([]),
  kunde: Object.freeze(["plan.edit.unit", "plan.edit.all"]),
});

const ROLLE_PRIORITAET = Object.freeze({
  leitung: 3,
  planer: 2,
  subplaner: 1,
});

const TAG_MUSTER = /^\d{4}-\d{2}-\d{2}/;
const MONAT_MUSTER = /^\d{4}-(0[1-9]|1[0-2])$/;

const istObjekt = (x) => !!x && typeof x === "object" && !Array.isArray(x);

const tagKurz = (wert) => {
  if (typeof wert !== "string") return null;
  const s = wert.trim();
  const treffer = TAG_MUSTER.exec(s);
  return treffer ? treffer[0] : null;
};

/**
 * Stichtag für die Personenzählung im Abrechnungsmonat (JJJJ-MM):
 * - Im laufenden Monat (`monat === heute.slice(0, 7)`) gilt `heute`.
 * - Für abweichende Monate (Vorschau Folgemonat, Nachberechnung) gilt `${monat}-01`
 *   (synchron zu `pilotImZeitraum`, `paketGekuendigtZum`, `abrechnungsGrund`).
 * @param {string|null|undefined} monat
 * @param {string|null|undefined} heute
 * @returns {string}
 */
export function abrechnungsStichtag(monat, heute) {
  const h = tagKurz(heute);
  if (typeof monat === "string" && MONAT_MUSTER.test(monat)) {
    if (h && monat === h.slice(0, 7)) return h;
    return `${monat}-01`;
  }
  return h || "";
}

const inLueckeAm = (p, stichtag) => {
  if (!Array.isArray(p.luecken) || !stichtag) return false;
  for (const l of p.luecken) {
    if (!istObjekt(l)) continue;
    const von = tagKurz(l.von);
    const bis = tagKurz(l.bis);
    if (!von) continue;
    if (von <= stichtag && (!bis || stichtag <= bis)) return true;
  }
  return false;
};

/**
 * Ist ein Personeneintrag am Stichtag aktiv und planungsfähig?
 * @param {any} p
 * @param {string} stichtag JJJJ-MM-TT
 * @returns {boolean}
 */
export function personAktivAm(p, stichtag) {
  if (!istObjekt(p)) return false;
  if (p.anonym === true) return false;
  if (p.zugangRuht === true) return false;
  if (p.aktiv === false) return false;
  if (p.deaktiviert === true) return false;
  if (p.archiviert === true) return false;
  if (p.gesperrt === true) return false;
  if (p.status !== undefined && p.status !== null && p.status !== "aktiv") return false;

  const tag = tagKurz(stichtag);
  /* Explizit fehlender Eintritt (null / "") gilt wie in fachpruefung.mjs nicht als beschäftigt. */
  if (p.eintritt === null || p.eintritt === "") return false;
  if (tag) {
    const eintritt = tagKurz(p.eintritt);
    if (eintritt && eintritt > tag) return false;
    const austritt = tagKurz(p.austritt);
    if (austritt && austritt <= tag) return false;
    if (inLueckeAm(p, tag)) return false;

    const gueltigAb = tagKurz(p.gueltigAb ?? p.zugangGueltigAb);
    if (gueltigAb && gueltigAb > tag) return false;
    const gueltigBis = tagKurz(p.gueltigBis ?? p.zugangGueltigBis);
    if (gueltigBis && gueltigBis < tag) return false;
    const ablauf = tagKurz(p.ablauf ?? p.zugangAblauf);
    if (ablauf && ablauf <= tag) return false;
  }
  return true;
}

/**
 * Ermittelt alle am Stichtag wirksamen Rollen eines Personeneintrags (inkl. `rolleVerlauf`,
 * `rolleSeit` und optionalem Mehrfachrollen-Array `rollen`).
 * @param {any} p
 * @param {string} stichtag
 * @returns {string[]}
 */
export function personenRollenAm(p, stichtag) {
  if (!istObjekt(p)) return [];
  const tag = tagKurz(stichtag);
  /** @type {Set<string>} */
  const rollen = new Set();

  if (Array.isArray(p.rolleVerlauf) && p.rolleVerlauf.length) {
    let treffer = null;
    for (const z of p.rolleVerlauf) {
      if (!istObjekt(z)) continue;
      const ab = tagKurz(z.ab);
      if (!ab || !tag || ab <= tag) treffer = z;
    }
    const r = treffer ? treffer.rolle : p.rolle;
    if (typeof r === "string" && r) rollen.add(r);
  } else {
    const seit = tagKurz(p.rolleSeit);
    if (!seit || !tag || seit <= tag) {
      if (typeof p.rolle === "string" && p.rolle) rollen.add(p.rolle);
    } else {
      rollen.add("mitarbeiter");
    }
  }

  if (Array.isArray(p.rollen)) {
    for (const r of p.rollen) {
      if (typeof r === "string" && r) rollen.add(r);
    }
  }
  return [...rollen];
}

const listeHatPlanungsrecht = (rechte) =>
  Array.isArray(rechte) && rechte.some((r) => typeof r === "string" && PLANUNGSRECHTE.includes(r));

/**
 * Prüft anhand des realen Rollen-/Berechtigungsmodells, ob ein Personeneintrag unter `rolleId`
 * eigene Planungsrechte besitzt (`plan.edit.unit` oder `plan.edit.all`).
 *
 * Hinweis zur Sicherheit (server/lib/rechte.mjs): `m.matrix` wird serverseitig beim Autorisieren
 * NICHT ausgewertet — daher ist `matrixBeachten` standardmäßig `false`, damit niemand sich über
 * eine manipulierte Client-Matrix der Abrechnung entziehen kann.
 *
 * @param {any} m Mandant
 * @param {any} p Personeneintrag
 * @param {string} rolleId
 * @param {{ matrixBeachten?: boolean, darfPlanen?: (m: any, p: any, rolleId: string) => boolean }} [opts]
 * @returns {boolean}
 */
export function hatPlanungsrecht(m, p, rolleId, opts = {}) {
  if (!rolleId || typeof rolleId !== "string") return false;
  /* Betriebsrat ist ein reiner Prüfzugang und darf niemals planen (server/lib/rechte.mjs, berechtigung.js). */
  if (rolleId === "betriebsrat") return false;
  if (istObjekt(p) && p.planungsrecht === false) return false;
  if (typeof opts.darfPlanen === "function") return !!opts.darfPlanen(m, p, rolleId);
  if (istObjekt(p) && Array.isArray(p.rechte)) {
    return listeHatPlanungsrecht(p.rechte);
  }
  if (opts.matrixBeachten === true && istObjekt(m) && istObjekt(m.matrix) && Object.hasOwn(m.matrix, rolleId)) {
    return listeHatPlanungsrecht(m.matrix[rolleId]);
  }
  if (Object.hasOwn(STD_PLANUNGSROLLEN_RECHTE, rolleId)) {
    return listeHatPlanungsrecht(STD_PLANUNGSROLLEN_RECHTE[rolleId]);
  }
  return false;
}

const emailNorm = (wert) => {
  if (typeof wert !== "string") return null;
  const s = wert.trim().toLowerCase();
  return s.length >= 3 && s.includes("@") ? s : null;
};

const personenSchluesselListe = (p, index) => {
  const keys = [];
  for (const feld of ["natuerlichePersonId", "personId", "id"]) {
    const wert = p[feld];
    if (typeof wert === "string" && wert.trim() !== "") keys.push(`id:${wert.trim()}`);
    else if (typeof wert === "number" && Number.isFinite(wert)) keys.push(`id:${String(wert)}`);
  }
  const mail = emailNorm(p.email ?? p.mail);
  if (mail) keys.push(`email:${mail}`);
  if (!keys.length) keys.push(`idx:${index}`);
  return [...new Set(keys)];
};

/**
 * Zählt aktive, planungsberechtigte Personen eines Betriebs zum Stichtag — dedupliziert je
 * natürlicher Person (höchstens 1× je Betrieb, über Person-ID/E-Mail, standort- und
 * rollenübergreifend via Union-Find).
 *
 * @param {any} m Mandant
 * @param {string} [stichtag] JJJJ-MM-TT
 * @param {{ kostenloseBetriebsleiter?: number, matrixBeachten?: boolean, darfPlanen?: (m: any, p: any, rolleId: string) => boolean }} [opts]
 */
export function planerZugaengeZaehlen(m, stichtag = "", opts = {}) {
  const tag = tagKurz(stichtag) || "";
  const kostenloseBetriebsleiter = Math.max(
    0,
    Math.round(Number(opts.kostenloseBetriebsleiter ?? 1) || 0),
  );
  const personen = istObjekt(m) && Array.isArray(m.personen) ? m.personen : [];

  /** @type {Array<{ rolle: string|null, hatteSubOhneRecht: boolean }>} */
  const eintraege = [];
  /** @type {number[]} */
  const eltern = [];
  /** @type {Map<string, number>} */
  const schluesselZuIdx = new Map();

  const finde = (i) => {
    let wurzel = i;
    while (eltern[wurzel] !== wurzel) wurzel = eltern[wurzel];
    let cur = i;
    while (eltern[cur] !== wurzel) {
      const next = eltern[cur];
      eltern[cur] = wurzel;
      cur = next;
    }
    return wurzel;
  };

  const vereine = (a, b) => {
    const wa = finde(a);
    const wb = finde(b);
    if (wa === wb) return wa;
    eltern[wb] = wa;
    const altPrio = eintraege[wa].rolle ? ROLLE_PRIORITAET[eintraege[wa].rolle] : 0;
    const neuPrio = eintraege[wb].rolle ? ROLLE_PRIORITAET[eintraege[wb].rolle] : 0;
    if (neuPrio > altPrio) eintraege[wa].rolle = eintraege[wb].rolle;
    if (eintraege[wb].hatteSubOhneRecht) eintraege[wa].hatteSubOhneRecht = true;
    return wa;
  };

  for (let i = 0; i < personen.length; i++) {
    const p = personen[i];
    if (!personAktivAm(p, tag)) continue;
    const rollen = personenRollenAm(p, tag);
    if (!rollen.length) continue;

    let rolle = null;
    let hatteSubOhneRecht = false;
    for (const r of rollen) {
      if (!Object.hasOwn(ROLLE_PRIORITAET, r)) continue;
      if (hatPlanungsrecht(m, p, r, opts)) {
        const neuPrio = ROLLE_PRIORITAET[r];
        const altPrio = rolle ? ROLLE_PRIORITAET[rolle] : 0;
        if (neuPrio > altPrio) rolle = r;
      } else if (r === "subplaner") {
        hatteSubOhneRecht = true;
      }
    }

    const idx = eintraege.length;
    eintraege.push({ rolle, hatteSubOhneRecht });
    eltern.push(idx);
    for (const key of personenSchluesselListe(p, i)) {
      if (schluesselZuIdx.has(key)) vereine(schluesselZuIdx.get(key), idx);
      else schluesselZuIdx.set(key, idx);
    }
  }

  let betriebsleiter = 0;
  let planer = 0;
  let subplaner = 0;
  let subplanerOhneRecht = 0;
  const gezielt = new Set();

  for (let i = 0; i < eintraege.length; i++) {
    const wurzel = finde(i);
    if (gezielt.has(wurzel)) continue;
    gezielt.add(wurzel);
    const e = eintraege[wurzel];
    if (e.rolle === "leitung") betriebsleiter++;
    else if (e.rolle === "planer") planer++;
    else if (e.rolle === "subplaner") subplaner++;
    else if (e.hatteSubOhneRecht) subplanerOhneRecht++;
  }

  const gezaehltePlanerOhneBL = planer + subplaner;
  const gezaehltePlaner = gezaehltePlanerOhneBL + Math.max(0, betriebsleiter - kostenloseBetriebsleiter);

  return {
    stichtag: tag,
    betriebsleiter,
    planer,
    subplaner,
    subplanerOhneRecht,
    personenGesamt: betriebsleiter + planer + subplaner,
    gezaehltePlanerOhneBL,
    kostenloseBetriebsleiter,
    gezaehltePlaner,
  };
}

/**
 * Übersetzt die kanonische Zählung in die Eingaben (`planer`, `betriebsleiter`) für
 * `preisRechnen` — abhängig davon, ob die Preisversion/der Tarif `kostenloseBetriebsleiter`
 * definiert (ab 2026-12-19) oder historisch (ohne Rückwirkung: nur reguläre `planer`).
 *
 * @param {any} m Mandant
 * @param {any} tarifObj Tarifobjekt aus `tarifVon(v, id)`
 * @param {string} [stichtag] JJJJ-MM-TT
 * @param {{ matrixBeachten?: boolean, darfPlanen?: (m: any, p: any, rolleId: string) => boolean }} [opts]
 */
export function planerEingabenFuerTarif(m, tarifObj, stichtag = "", opts = {}) {
  const mitBLRegel = !!tarifObj && typeof tarifObj.kostenloseBetriebsleiter === "number";
  const kostenloseBL = mitBLRegel ? Math.max(0, tarifObj.kostenloseBetriebsleiter) : 0;
  const zaehlung = planerZugaengeZaehlen(m, stichtag, { ...opts, kostenloseBetriebsleiter: kostenloseBL });
  if (mitBLRegel) {
    return {
      planer: zaehlung.gezaehltePlanerOhneBL,
      betriebsleiter: zaehlung.betriebsleiter,
      gezaehltePlaner: zaehlung.gezaehltePlaner,
      zaehlung,
    };
  }
  return {
    planer: zaehlung.planer,
    betriebsleiter: 0,
    gezaehltePlaner: zaehlung.planer,
    zaehlung,
  };
}
