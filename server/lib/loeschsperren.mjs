/* ==========================================================================
   LÖSCHSPERREN — Rechtliche und betriebliche Aufbewahrungssperren je Mandant

   Reines Modul ohne node:*-Importe, damit Server und Oberfläche dieselbe
   Prüf- und Auswertungslogik verwenden können.

   Sicherheitsregeln:
   - Streng mandantengebunden (`mandantId`).
   - Keine blinden Endlossperren: ohne `gueltigBis` ist `wiedervorlageAm` Pflicht.
   - Keine Steuerzeichen und kein „@“ (keine Klartext-E-Mail/PII) in Feldern
     oder neutralen Protokoll-Zusammenfassungen.
   - Aufgehobene Sperren bleiben als Nachweis erhalten und werden nicht still
     reaktiviert oder gelöscht.
   ========================================================================== */

export const SPERR_UMFAENGE = Object.freeze([
  "betrieb",
  "datenklasse",
  "person",
  "vorgang",
]);

export const SPERR_STATUS = Object.freeze([
  "aktiv",
  "aufgehoben",
  "abgelaufen",
]);

export const SPERR_ARTEN = Object.freeze([
  "rechtsstreit",
  "beweissicherung",
  "aufsicht",
  "weisung",
  "sicherheitsuntersuchung",
]);

const ID_MUSTER = /^[A-Za-z0-9._:-]{1,80}$/;
const hatSteuerzeichen = (s) => {
  for (let i = 0; i < s.length; i += 1) {
    const c = s.charCodeAt(i);
    if (c <= 0x1f || (c >= 0x7f && c <= 0x9f)) return true;
  }
  return false;
};
const ersetzeSteuerzeichen = (s) => {
  let out = "";
  for (let i = 0; i < s.length; i += 1) {
    const c = s.charCodeAt(i);
    out += (c <= 0x1f || (c >= 0x7f && c <= 0x9f)) ? " " : s[i];
  }
  return out;
};
const GEFAHR_SCHLUESSEL = new Set(["__proto__", "constructor", "prototype"]);
const ERLAUBT_AKTUALISIERUNG = new Set([
  "grund",
  "umfang",
  "datenklassen",
  "bezugsIds",
  "personId",
  "vorgangId",
  "verantwortlich",
  "gueltigAb",
  "gueltigBis",
  "wiedervorlageAm",
  "art",
]);

const istObjekt = (x) => !!x && typeof x === "object" && !Array.isArray(x);
const hatEigen = (o, k) => Object.prototype.hasOwnProperty.call(o, k);

function istKalenderTag(s) {
  if (typeof s !== "string") return false;
  const t = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (!t) return false;
  const j = Number(t[1]);
  const mo = Number(t[2]);
  const d = Number(t[3]);
  if (j < 1970 || j > 2999) return false;
  const dt = new Date(Date.UTC(j, mo - 1, d));
  return dt.getUTCFullYear() === j && dt.getUTCMonth() === mo - 1 && dt.getUTCDate() === d;
}

function kalenderTagAus(x) {
  if (typeof x !== "string") return null;
  const t = /^(\d{4}-\d{2}-\d{2})(?:$|T(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d{1,9})?)?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)?)$/.exec(x);
  return t && istKalenderTag(t[1]) ? t[1] : null;
}

function pruefeNeutralText(wert, feld, { min = 1, max = 400 } = {}, fehler) {
  if (typeof wert !== "string") {
    fehler.push(`${feld} muss ein Text sein.`);
    return null;
  }
  if (hatSteuerzeichen(wert)) {
    fehler.push(`${feld} darf keine Steuerzeichen enthalten.`);
    return null;
  }
  if (wert.includes("@")) {
    fehler.push(`${feld} darf kein „@“ bzw. keine E-Mail-Adresse enthalten.`);
    return null;
  }
  const sauber = wert.trim();
  if (sauber.length < min) {
    fehler.push(`${feld} muss mindestens ${min} Zeichen lang sein.`);
    return null;
  }
  if (sauber.length > max) {
    fehler.push(`${feld} darf höchstens ${max} Zeichen lang sein.`);
    return null;
  }
  return sauber;
}

function pruefeKennung(wert, feld, fehler) {
  if (typeof wert !== "string" || hatSteuerzeichen(wert) || wert.includes("@") || !ID_MUSTER.test(wert.trim())) {
    fehler.push(`${feld} ist keine gültige Kennung (erlaubt: Buchstaben, Ziffern, . _ : -, max. 80 Zeichen, ohne „@“).`);
    return null;
  }
  const k = wert.trim();
  if (GEFAHR_SCHLUESSEL.has(k)) {
    fehler.push(`${feld} enthält einen unzulässigen Namen.`);
    return null;
  }
  return k;
}

function pruefeIdListe(wert, feld, { pflicht = false } = {}, fehler) {
  if (wert === undefined || wert === null) {
    if (pflicht) fehler.push(`${feld} darf nicht leer sein.`);
    return [];
  }
  if (!Array.isArray(wert)) {
    fehler.push(`${feld} muss eine Liste sein.`);
    return [];
  }
  const raus = [];
  const gesehen = new Set();
  for (const eintrag of wert) {
    const sauber = pruefeKennung(eintrag, feld, fehler);
    if (sauber && !gesehen.has(sauber)) {
      gesehen.add(sauber);
      raus.push(sauber);
    }
  }
  if (pflicht && raus.length === 0) {
    fehler.push(`${feld} muss mindestens einen gültigen Eintrag enthalten.`);
  }
  return raus;
}

/**
 * Erzeugt eine einzeilige, neutrale Zusammenfassung ohne PII/Steuerzeichen.
 * @param {any} sperre
 * @returns {string}
 */
export function sperreZusammenfassung(sperre) {
  if (!istObjekt(sperre)) return "Sperre (ungültig)";
  const sauber = (x) => ersetzeSteuerzeichen(String(x || ""))
    .replace(/@/g, "")
    .trim();
  const klassen = Array.isArray(sperre.datenklassen) && sperre.datenklassen.length
    ? sperre.datenklassen.map(sauber).join(",")
    : "alle";
  return `Sperre ${sauber(sperre.id)} [${sauber(sperre.mandantId)}] art=${sauber(sperre.art)} umfang=${sauber(sperre.umfang)} status=${sauber(sperre.status)} klassen=${klassen} ab=${sauber(sperre.gueltigAb)}${sperre.gueltigBis ? ` bis=${sauber(sperre.gueltigBis)}` : ""}${sperre.wiedervorlageAm ? ` wiedervorlage=${sauber(sperre.wiedervorlageAm)}` : ""}`;
}

function normalisiereUndPruefe(daten, { mandantIdErwartet = null, statusErzwungen = null } = {}) {
  /** @type {string[]} */
  const fehler = [];
  const id = pruefeKennung(daten.id, "id", fehler);
  const mandantQuelle = mandantIdErwartet !== null && mandantIdErwartet !== undefined
    ? mandantIdErwartet
    : daten.mandantId;
  const mandantId = pruefeKennung(mandantQuelle, "mandantId", fehler);
  if (mandantIdErwartet !== null && mandantIdErwartet !== undefined && daten.mandantId !== undefined
      && String(daten.mandantId).trim() !== String(mandantIdErwartet).trim()) {
    fehler.push("mandantId stimmt nicht mit dem Zielmandanten überein.");
  }

  const grund = pruefeNeutralText(daten.grund, "grund", { min: 3, max: 400 }, fehler);
  const verantwortlich = pruefeNeutralText(daten.verantwortlich, "verantwortlich", { min: 2, max: 120 }, fehler);

  const umfang = typeof daten.umfang === "string" && SPERR_UMFAENGE.includes(daten.umfang)
    ? daten.umfang
    : null;
  if (!umfang) {
    fehler.push(`umfang muss einer der Werte sein: ${SPERR_UMFAENGE.join(", ")}.`);
  }

  const art = typeof daten.art === "string" && SPERR_ARTEN.includes(daten.art)
    ? daten.art
    : null;
  if (!art) {
    fehler.push(`art muss einer der Werte sein: ${SPERR_ARTEN.join(", ")}.`);
  }

  const datenklassen = pruefeIdListe(
    daten.datenklassen,
    "datenklassen",
    { pflicht: umfang === "datenklasse" },
    fehler,
  );

  const rohBezugsIds = Array.isArray(daten.bezugsIds)
    ? daten.bezugsIds
    : (daten.personId !== undefined && daten.personId !== null && daten.personId !== ""
      ? [daten.personId]
      : (daten.vorgangId !== undefined && daten.vorgangId !== null && daten.vorgangId !== ""
        ? [daten.vorgangId]
        : []));
  const bezugsIds = pruefeIdListe(
    rohBezugsIds,
    "bezugsIds",
    { pflicht: umfang === "person" || umfang === "vorgang" },
    fehler,
  );

  const gueltigAb = kalenderTagAus(daten.gueltigAb);
  if (!gueltigAb) {
    fehler.push("gueltigAb muss ein gültiger Kalendertag (JJJJ-MM-TT) sein.");
  }

  let gueltigBis = null;
  if (daten.gueltigBis !== undefined && daten.gueltigBis !== null && daten.gueltigBis !== "") {
    gueltigBis = kalenderTagAus(daten.gueltigBis);
    if (!gueltigBis) {
      fehler.push("gueltigBis muss ein gültiger Kalendertag (JJJJ-MM-TT) sein.");
    } else if (gueltigAb && gueltigBis < gueltigAb) {
      fehler.push("gueltigBis darf nicht vor gueltigAb liegen.");
    }
  }

  let wiedervorlageAm = null;
  if (daten.wiedervorlageAm !== undefined && daten.wiedervorlageAm !== null && daten.wiedervorlageAm !== "") {
    wiedervorlageAm = kalenderTagAus(daten.wiedervorlageAm);
    if (!wiedervorlageAm) {
      fehler.push("wiedervorlageAm muss ein gültiger Kalendertag (JJJJ-MM-TT) sein.");
    } else if (gueltigAb && wiedervorlageAm < gueltigAb) {
      fehler.push("wiedervorlageAm darf nicht vor gueltigAb liegen.");
    } else if (gueltigBis && wiedervorlageAm > gueltigBis) {
      fehler.push("wiedervorlageAm darf nicht nach gueltigBis liegen.");
    }
  } else if (!gueltigBis) {
    fehler.push("wiedervorlageAm ist für fortlaufende Sperren ohne gueltigBis Pflicht (keine blinde Endlossperre).");
  }

  const rohStatus = statusErzwungen !== null ? statusErzwungen : (daten.status || "aktiv");
  const status = typeof rohStatus === "string" && SPERR_STATUS.includes(rohStatus) ? rohStatus : null;
  if (!status) {
    fehler.push(`status muss einer der Werte sein: ${SPERR_STATUS.join(", ")}.`);
  }

  if (fehler.length > 0) {
    return { ok: false, fehler, sperre: null };
  }

  const sperre = {
    id,
    mandantId,
    grund,
    umfang,
    datenklassen: Object.freeze(datenklassen),
    bezugsIds: Object.freeze(bezugsIds),
    verantwortlich,
    gueltigAb,
    gueltigBis,
    wiedervorlageAm,
    status,
    art,
    erstelltAm: daten.erstelltAm || gueltigAb,
    aktualisiertAm: daten.aktualisiertAm || gueltigAb,
    aufgehobenAm: daten.aufgehobenAm || null,
    aufgehobenVon: daten.aufgehobenVon || null,
    aufhebungsgrund: daten.aufhebungsgrund || null,
  };
  return {
    ok: true,
    fehler: [],
    sperre: Object.freeze({ ...sperre, zusammenfassung: sperreZusammenfassung(sperre) }),
  };
}

/**
 * Effektiver Sperrstatus an einem Stichtag (leitet „abgelaufen“ fail-closed ab).
 * @param {any} sperre
 * @param {string} [heuteIso]
 * @returns {"aktiv" | "aufgehoben" | "abgelaufen"}
 */
export function sperreEffektivStatus(sperre, heuteIso) {
  if (!istObjekt(sperre)) return "aufgehoben";
  if (sperre.status === "aufgehoben") return "aufgehoben";
  if (sperre.status === "abgelaufen") return "abgelaufen";
  const heute = kalenderTagAus(heuteIso);
  const bis = sperre.gueltigBis ? kalenderTagAus(sperre.gueltigBis) : null;
  if (heute && bis && heute > bis) return "abgelaufen";
  return "aktiv";
}

/**
 * Legt eine neue Löschsperre für einen Mandanten an (rein).
 * @param {any[]} liste
 * @param {any} eingabe
 * @param {{ heuteIso?: string, mandantId?: string }} [optionen]
 */
export function sperreAnlegen(liste, eingabe, { heuteIso = "", mandantId = undefined } = {}) {
  if (!Array.isArray(liste)) {
    return { ok: false, fehler: ["Sperrenliste muss ein Array sein."], liste: [], sperre: null };
  }
  if (!istObjekt(eingabe)) {
    return { ok: false, fehler: ["Sperreneingabe muss ein Objekt sein."], liste, sperre: null };
  }
  if (eingabe.status !== undefined && eingabe.status !== "aktiv") {
    return { ok: false, fehler: ["Eine neue Sperre muss mit status „aktiv“ angelegt werden."], liste, sperre: null };
  }
  const stempel = kalenderTagAus(heuteIso) || kalenderTagAus(eingabe.gueltigAb);
  const ergebnis = normalisiereUndPruefe(
    { ...eingabe, erstelltAm: stempel, aktualisiertAm: stempel },
    { mandantIdErwartet: mandantId ?? null, statusErzwungen: "aktiv" },
  );
  if (!ergebnis.ok || !ergebnis.sperre) {
    return { ok: false, fehler: ergebnis.fehler, liste, sperre: null };
  }
  if (liste.some((s) => istObjekt(s) && String(s.id) === ergebnis.sperre.id)) {
    return { ok: false, fehler: [`Eine Sperre mit der Kennung ${ergebnis.sperre.id} existiert bereits.`], liste, sperre: null };
  }
  return {
    ok: true,
    fehler: [],
    liste: [...liste, ergebnis.sperre],
    sperre: ergebnis.sperre,
  };
}

/**
 * Aktualisiert eine bestehende Sperre (mandantengebunden, ohne Reaktivierung
 * aufgehobener Sperren).
 * @param {any[]} liste
 * @param {string} id
 * @param {any} aenderung
 * @param {{ heuteIso?: string, mandantId?: string }} [optionen]
 */
export function sperreAktualisieren(liste, id, aenderung, { heuteIso = "", mandantId = undefined } = {}) {
  if (!Array.isArray(liste)) {
    return { ok: false, fehler: ["Sperrenliste muss ein Array sein."], liste: [], sperre: null };
  }
  if (!istObjekt(aenderung)) {
    return { ok: false, fehler: ["Änderungseingabe muss ein Objekt sein."], liste, sperre: null };
  }
  const idx = liste.findIndex((s) => istObjekt(s) && String(s.id) === String(id));
  if (idx < 0) {
    return { ok: false, fehler: [`Sperre ${String(id)} nicht gefunden.`], liste, sperre: null };
  }
  const vorher = liste[idx];
  if (mandantId !== undefined && mandantId !== null && String(vorher.mandantId) !== String(mandantId)) {
    return { ok: false, fehler: ["Mandantenzuordnung stimmt nicht überein."], liste, sperre: null };
  }
  if (vorher.status === "aufgehoben") {
    return { ok: false, fehler: ["Eine aufgehobene Sperre darf nicht geändert oder reaktiviert werden."], liste, sperre: null };
  }
  if (hatEigen(aenderung, "status") && aenderung.status !== vorher.status) {
    return { ok: false, fehler: ["Statuswechsel auf „aufgehoben“ nur über sperreAufheben; Reaktivierung ist nicht zulässig."], liste, sperre: null };
  }
  const unerlaubt = Object.keys(aenderung).filter((k) => !ERLAUBT_AKTUALISIERUNG.has(k) && k !== "status");
  if (unerlaubt.length > 0) {
    return { ok: false, fehler: [`Nicht änderbare Felder: ${unerlaubt.join(", ")}.`], liste, sperre: null };
  }

  const zusammen = {
    ...vorher,
    ...aenderung,
    id: vorher.id,
    mandantId: vorher.mandantId,
    erstelltAm: vorher.erstelltAm,
    aktualisiertAm: kalenderTagAus(heuteIso) || vorher.aktualisiertAm,
  };
  const ergebnis = normalisiereUndPruefe(zusammen, {
    mandantIdErwartet: vorher.mandantId,
    statusErzwungen: vorher.status,
  });
  if (!ergebnis.ok || !ergebnis.sperre) {
    return { ok: false, fehler: ergebnis.fehler, liste, sperre: null };
  }
  const neuListe = liste.slice();
  neuListe[idx] = ergebnis.sperre;
  return { ok: true, fehler: [], liste: neuListe, sperre: ergebnis.sperre };
}

/**
 * Hebt eine aktive Sperre nachvollziehbar auf (Eintrag bleibt erhalten).
 * @param {any[]} liste
 * @param {string} id
 * @param {{ grund?: string, aufhebungsgrund?: string, durch?: string, aufgehobenVon?: string, am?: string }} [aufhebung]
 * @param {{ heuteIso?: string, mandantId?: string }} [optionen]
 */
export function sperreAufheben(liste, id, aufhebung = {}, { heuteIso = "", mandantId = undefined } = {}) {
  if (!Array.isArray(liste)) {
    return { ok: false, fehler: ["Sperrenliste muss ein Array sein."], liste: [], sperre: null };
  }
  if (!istObjekt(aufhebung)) {
    return { ok: false, fehler: ["Aufhebungsangaben müssen ein Objekt sein."], liste, sperre: null };
  }
  const idx = liste.findIndex((s) => istObjekt(s) && String(s.id) === String(id));
  if (idx < 0) {
    return { ok: false, fehler: [`Sperre ${String(id)} nicht gefunden.`], liste, sperre: null };
  }
  const vorher = liste[idx];
  if (mandantId !== undefined && mandantId !== null && String(vorher.mandantId) !== String(mandantId)) {
    return { ok: false, fehler: ["Mandantenzuordnung stimmt nicht überein."], liste, sperre: null };
  }
  if (vorher.status === "aufgehoben") {
    return { ok: false, fehler: ["Die Sperre ist bereits aufgehoben."], liste, sperre: null };
  }
  /** @type {string[]} */
  const fehler = [];
  const grund = pruefeNeutralText(aufhebung.aufhebungsgrund ?? aufhebung.grund, "aufhebungsgrund", { min: 3, max: 400 }, fehler);
  const durch = pruefeNeutralText(aufhebung.aufgehobenVon ?? aufhebung.durch, "aufgehobenVon", { min: 2, max: 120 }, fehler);
  const am = kalenderTagAus(aufhebung.am || heuteIso);
  if (!am) {
    fehler.push("aufgehobenAm muss ein gültiger Kalendertag (JJJJ-MM-TT) sein.");
  }
  if (fehler.length > 0) {
    return { ok: false, fehler, liste, sperre: null };
  }
  const roh = {
    ...vorher,
    status: "aufgehoben",
    aktualisiertAm: am,
    aufgehobenAm: am,
    aufgehobenVon: durch,
    aufhebungsgrund: grund,
  };
  const aufgehoben = Object.freeze({ ...roh, zusammenfassung: sperreZusammenfassung(roh) });
  const neuListe = liste.slice();
  neuListe[idx] = aufgehoben;
  return { ok: true, fehler: [], liste: neuListe, sperre: aufgehoben };
}

/**
 * Gibt alle aktiven Sperren zurück, die am Stichtag für eine Datenklasse greifen.
 * Bei ungültigem `heuteIso` wird fail-closed jeder nicht aufgehobene Eintrag
 * als wirksam behandelt.
 * @param {any[]} liste
 * @param {string} klasse
 * @param {string} heuteIso
 * @param {{ mandantId?: string | null, personId?: string | null, vorgangId?: string | null }} [filter]
 * @returns {any[]}
 */
export function sperrenAktivFuerKlasse(liste, klasse, heuteIso, { mandantId = null, personId = null, vorgangId = null } = {}) {
  if (!Array.isArray(liste) || liste.length === 0) return [];
  const heute = kalenderTagAus(heuteIso);
  const klassName = typeof klasse === "string" ? klasse.trim() : "";

  return liste.filter((s) => {
    if (!istObjekt(s)) return false;
    if (s.status !== "aktiv") return false;
    if (mandantId !== null && mandantId !== undefined && String(s.mandantId) !== String(mandantId)) return false;
    if (heute) {
      const ab = kalenderTagAus(s.gueltigAb);
      if (ab && ab > heute) return false;
      const bis = s.gueltigBis ? kalenderTagAus(s.gueltigBis) : null;
      if (bis && heute > bis) return false;
    }
    if (s.umfang === "betrieb") return true;
    const dk = Array.isArray(s.datenklassen) ? s.datenklassen.map(String) : [];
    const klassePasst = !klassName || dk.includes("*") || dk.includes("alle") || dk.includes(klassName);
    if (s.umfang === "datenklasse") return klassePasst;
    const bezug = Array.isArray(s.bezugsIds) ? s.bezugsIds.map(String) : [];
    if (s.umfang === "person") {
      if (personId !== null && personId !== undefined) {
        return bezug.includes(String(personId)) && (!dk.length || klassePasst);
      }
      return !dk.length || klassePasst;
    }
    if (s.umfang === "vorgang") {
      if (vorgangId !== null && vorgangId !== undefined) {
        return bezug.includes(String(vorgangId)) && (!dk.length || klassePasst);
      }
      return !dk.length || klassePasst;
    }
    return true;
  });
}

/**
 * Liefert alle aktiven, nicht abgelaufenen Sperren, deren Wiedervorlage fällig ist.
 * Optional strikt nach `mandantId` gefiltert (Mandantentrennung).
 * @param {any[]} liste
 * @param {string} heuteIso
 * @param {string | null} [mandantId]
 * @returns {any[]}
 */
export function sperrenWiedervorlageFaellig(liste, heuteIso, mandantId = null) {
  if (!Array.isArray(liste) || liste.length === 0) return [];
  const heute = kalenderTagAus(heuteIso);
  if (!heute) return [];
  return liste
    .filter((s) => {
      if (!istObjekt(s) || s.status !== "aktiv") return false;
      if (mandantId !== null && mandantId !== undefined && String(s.mandantId) !== String(mandantId)) return false;
      const bis = s.gueltigBis ? kalenderTagAus(s.gueltigBis) : null;
      if (bis && heute > bis) return false;
      const wv = kalenderTagAus(s.wiedervorlageAm);
      return wv !== null && wv <= heute;
    })
    .sort((a, b) => String(a.wiedervorlageAm).localeCompare(String(b.wiedervorlageAm)) || String(a.id).localeCompare(String(b.id)));
}
