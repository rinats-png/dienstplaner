/* ==========================================================================
   VERTRAGSLAUFZEIT — Monats- und Jahresabonnement (Betreiberbeschlüsse 11.12.2026 Nr. 65 und 66) — BIBLIOTHEK, dunkel

   Monat: Mindestlaufzeit ein Monat, kündbar jederzeit zum jeweiligen Laufzeitende. Jahr: zwölf Monate im Voraus, kündbar zum
   Ende der zwölf Monate. Danach unbefristet und monatlich kündbar zum regulären Monatspreis; KEINE automatische neue
   Jahresbindung. Ein neues Jahr beginnt nur mit einer neuen Vorauszahlung (`preisgestaltung.jahresvorauszahlung.ab`).

   Die Monatsabschnitte zählen taggenau ab dem Vertragsbeginn beziehungsweise ab dem Beginn des Vorausjahres (Monatsende wird
   gekappt, der Ankertag bleibt). Die Rechnung des Monatspreises rechnet dagegen nach Kalendermonaten (preise.mjs).

   NICHT festgelegt und deshalb nicht gerechnet: Kündigungsfrist vor dem Laufzeitende, der anteilige Betrag angebrochener
   Zeiträume (Nr. 65: „gemäß der endgültigen Vertragsregelung“) und die Kündigung eines gebuchten, noch nicht begonnenen
   Vorausjahres. Hier stehen nur Tage, keine Beträge. Rein: keine Ablage, keine Uhr, keine Preise.
   ========================================================================== */

export const JAHRES_MONATE = 12;
export const LAUFZEIT_HINWEIS = "Ungeprüfter Entwurf: Kündigungsfrist und anteilige Abrechnung sind vertraglich noch nicht festgelegt.";

const TAG = /^\d{4}-\d{2}-\d{2}$/;
const tagGueltig = (t) => typeof t === "string" && TAG.test(t) && !Number.isNaN(Date.parse(`${t}T00:00:00Z`))
  && new Date(`${t}T00:00:00Z`).toISOString().slice(0, 10) === t;
const tageBis = (von, bis) => Math.round((Date.parse(`${bis}T00:00:00Z`) - Date.parse(`${von}T00:00:00Z`)) / 86400000);
const vortag = (t) => new Date(Date.parse(`${t}T00:00:00Z`) - 86400000).toISOString().slice(0, 10);

/** Beginn des n-ten Monatsabschnitts ab dem Anker; fehlt der Ankertag im Monat, der Monatsletzte (null bei Jahr > 9999). */
function abschnittBeginn(anker, n) {
  const [j, m, t] = anker.split("-").map(Number);
  const zielIndex = m - 1 + n;
  const zielJahr = j + Math.floor(zielIndex / 12);
  if (zielJahr < 1 || zielJahr > 9999) return null;
  const letzter = new Date(Date.UTC(j, zielIndex + 1, 0)).getUTCDate();
  return new Date(Date.UTC(j, zielIndex, Math.min(t, letzter))).toISOString().slice(0, 10);
}

function monatsAbschnitt(anker, tag) {
  let n = (Number(tag.slice(0, 4)) - Number(anker.slice(0, 4))) * 12 + Number(tag.slice(5, 7)) - Number(anker.slice(5, 7));
  const startKandidat = abschnittBeginn(anker, n);
  if (!startKandidat) return null;
  if (startKandidat > tag) n--;
  const von = abschnittBeginn(anker, n);
  const folge = abschnittBeginn(anker, n + 1);
  if (!von || !folge) return null;
  return { art: "monat", von, bis: vortag(folge) };
}

/**
 * Laufzeitabschnitt, in dem `tag` liegt. `jahresAb`: Beginn der zuletzt vereinbarten Jahresvorauszahlung oder null.
 * @param {{vertragsbeginn: string, jahresAb?: string|null}} a @param {string} tag
 * @returns {{art: "monat"|"jahr", von: string, bis: string, jahresbindungAbgelaufen: boolean} | null} null: vor Vertragsbeginn oder Angaben ungültig
 */
export function laufzeitAm(a, tag) {
  if (!a || typeof a !== "object" || Array.isArray(a) || !tagGueltig(a.vertragsbeginn) || !tagGueltig(tag) || tag < a.vertragsbeginn) return null;
  const jahresAb = a.jahresAb ?? null;
  if (jahresAb !== null && (!tagGueltig(jahresAb) || jahresAb < a.vertragsbeginn)) return null;
  if (jahresAb === null) {
    const m = monatsAbschnitt(a.vertragsbeginn, tag);
    return m ? { ...m, art: "monat", jahresbindungAbgelaufen: false } : null;
  }
  const nachJahr = abschnittBeginn(jahresAb, JAHRES_MONATE);
  if (!nachJahr) return null;
  const jahresEnde = vortag(nachJahr);
  if (tag >= jahresAb && tag <= jahresEnde) return { art: "jahr", von: jahresAb, bis: jahresEnde, jahresbindungAbgelaufen: false };
  if (tag > jahresEnde) {
    const m = monatsAbschnitt(jahresAb, tag);
    return m ? { ...m, art: "monat", jahresbindungAbgelaufen: true } : null;
  }
  /* Monatlich vor einem später beginnenden Vorausjahr: der letzte Monatsabschnitt endet am Vortag des Jahresbeginns. */
  const m = monatsAbschnitt(a.vertragsbeginn, tag);
  if (!m) return null;
  return { art: "monat", von: m.von, bis: m.bis < jahresAb ? m.bis : vortag(jahresAb), jahresbindungAbgelaufen: false };
}

/** Kein Wechsel durch bloße Veröffentlichung oder das heutige Datum. */
export function monatsendeVereinbart(kette) {
  return Array.isArray(kette) && kette.some(e => e?.art === "annahme" && /^R4\.\d+-[a-f0-9]{8}$/.test(e.fassung));
}

/**
 * Frühestes Vertragsende bei Eingang der Kündigung am Tag `eingang` (ohne Kündigungsfrist, siehe Kopf).
 * @param {{vertragsbeginn: string, jahresAb?: string|null, zumMonatsende?: boolean}} a @param {string} eingang
 * @returns {{ok: true, wirksamZum: string, abschnitt: any, restTage: number} | {ok: false, code: string, grund: string}}
 */
export function kuendigungZum(a, eingang) {
  const abschnitt = laufzeitAm(a, eingang);
  if (!abschnitt) return { ok: false, code: "ANGABEN", grund: "Vertragsbeginn und Eingang: gültig, Eingang nicht vor dem Vertragsbeginn." };
  if (a.jahresAb && eingang < a.jahresAb)
    return { ok: false, code: "VORAUSJAHR_OFFEN", grund: "Ein Vorausjahr ist vereinbart, aber noch nicht begonnen. Wie es gekündigt wird, ist vertraglich nicht festgelegt." };
  if (a.zumMonatsende === true && abschnitt.art === "monat") {
    const [jahr, monat] = eingang.split("-").map(Number);
    const bis = new Date(Date.UTC(jahr, monat, 0)).toISOString().slice(0, 10);
    const anfang = eingang.slice(0, 8) + "01";
    const von = a.jahresAb ? abschnittBeginn(a.jahresAb, JAHRES_MONATE) : a.vertragsbeginn;
    return { ok: true, wirksamZum: bis, abschnitt: { ...abschnitt, von: von && von > anfang ? von : anfang, bis },
      restTage: tageBis(eingang, bis) };
  }
  return { ok: true, wirksamZum: abschnitt.bis, abschnitt, restTage: tageBis(eingang, abschnitt.bis) };
}
