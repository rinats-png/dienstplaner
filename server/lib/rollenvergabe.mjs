/* ==========================================================================
   WER DARF WELCHE ROLLE VERGEBEN

   Bis hierher hing das Vergeben an einem einzigen Recht: `roles.assign`.
   Wer es hatte, durfte jede Rolle setzen — auch eine zweite
   Organisationsleitung. Wer es nicht hatte, durfte gar nichts. Das sind
   zwei Stufen für eine Frage, die vier hat.

   Die Regel ist einfach und in jedem Betrieb dieselbe: **Niemand vergibt
   die eigene Rolle oder eine darüber.** Eine Planung kann Leute unter sich
   einsetzen, aber keine zweite Planung neben sich stellen und erst recht
   keine Leitung. Sonst genügt ein einziger nachlässig vergebener Zugang,
   damit sich jemand auf Leitungsebene hochzieht.

   Die Leitung ist davon nicht ausgenommen. Auch sie vergibt keine zweite
   Leitung über diesen Weg — dafür gibt es den Betreiber, der den Betrieb
   einrichtet. Eine Leitung, die versehentlich eine zweite ernennt, kann
   sich anschließend selbst herabsetzen lassen; das ist eine
   Vertragsfrage, keine Bedienfrage.

   ---------------------------------------------------------------------------
   Warum das hier liegt und nicht in App.jsx

   Weil es der Server durchsetzen muss. Eine Auswahlliste, die nur die
   erlaubten Rollen anzeigt, ist Bedienkomfort — kein Schutz. Wer die
   Anfrage von Hand stellt, umgeht sie. Dieselbe Funktion beantwortet
   deshalb beide Fragen: Was zeigt die Oberfläche an, und was lässt der
   Server durch.
   ========================================================================== */

/* Von oben nach unten. Der Rang entscheidet, nichts sonst. */
export const RANG = {
  betreiber: 100,
  leitung: 40,
  planer: 30,
  subplaner: 20,
  mitarbeiter: 10,
  betriebsrat: 10,
};

/* Der Betriebsrat steht bewusst auf derselben Stufe wie eine beschäftigte
   Person: Sein Zugang ist rein lesend und kostenfrei, er führt keine
   Planung. Vergeben werden darf er von allen, die überhaupt vergeben
   dürfen — die Arbeitnehmervertretung soll nicht daran scheitern, dass
   gerade niemand aus der Leitung greifbar ist. */

/** Welche Rollen darf jemand mit dieser Rolle vergeben? */
export function vergebbareRollen(vergeber) {
  const meiner = RANG[vergeber];
  if (!meiner) return [];
  /* Der Betreiber richtet den Betrieb ein und setzt die erste Leitung. */
  if (vergeber === "betreiber") return ["leitung", "planer", "subplaner", "mitarbeiter", "betriebsrat"];
  return Object.keys(RANG).filter((r) => r !== "betreiber" && RANG[r] < meiner);
}

/** Rollenname für Meldungen; fehlt die Angabe, steht kein „undefined“ im Text. */
const rolleText = (r) => (typeof r === "string" && r ? `„${r}"` : "Eine fehlende Rollenangabe");

/**
 * Darf `vergeber` jemandem die Rolle `ziel` geben?
 *
 * `bisher` ist die Rolle, die die Person heute trägt. Sie zählt mit: Wer
 * eine Rolle nicht vergeben darf, darf sie auch niemandem *wegnehmen* —
 * sonst setzt eine Planung die Leitung auf „Beschäftigte" herab und
 * übernimmt den Betrieb von unten.
 *
 * @returns {{ok: boolean, grund: (string|null)}}
 */
export function darfVergeben(vergeber, ziel, bisher) {
  const erlaubt = vergebbareRollen(vergeber);
  if (!erlaubt.length)
    return { ok: false, grund: "Diese Rolle vergibt keine Zugänge." };

  /* Fehlt die Rolle oder ist sie keine bekannte Bezeichnung, nennt der Satz das — statt „undefined" oder beliebigen
     Text der Anfrage zu wiederholen. */
  if (typeof ziel !== "string" || !Object.hasOwn(RANG, ziel))
    return { ok: false, grund: "Unbekannte oder fehlende Rolle." };
  if (!erlaubt.includes(ziel))
    return { ok: false, grund: `${rolleText(ziel)} liegt nicht unterhalb der eigenen Rolle.` };

  /* Die bisherige Rolle muss ebenfalls im eigenen Bereich liegen. */
  if (bisher && bisher !== ziel && !erlaubt.includes(bisher))
    return { ok: false, grund: `${rolleText(bisher)} liegt nicht unterhalb der eigenen Rolle und lässt sich nicht ändern.` };

  return { ok: true, grund: null };
}

const tag = (w) => (w === undefined || w === null || w === "" ? null : w);
const statusWert = (w) => tag(w) ?? "aktiv";

/* Lesbare Rollennamen für die Austritts-Absage (wie ROLLENBEZEICHNUNG der Oberfläche). */
const AUSTRITT_NAME = { leitung: "Organisationsleitung", planer: "Planung", subplaner: "Schichtverantwortung", mitarbeiter: "Beschäftigte", betriebsrat: "Betriebsrat" };

const STAMM_KENNUNG = ["vorname", "nachname", "personalnummer"];

/* Grund der Absage für Austritt, Status und Anonymisierung einer bestehenden Person, sonst null. */
function rangGrund(vorher, neu, vergeber, nurVonOben) {
  const leitungVonUnten = vorher.rolle === "leitung" && !((RANG[vergeber] || 0) >= RANG.leitung);
  /* Die Kennungsangaben einer Leitung (Name, Personalnummer) ändert ebenfalls niemand mit niedrigerem Rang: Die Personalnummer
     bindet die Identität einer Leitung (zweite Zustimmung, Lohnfreigabe), und die Stammdaten-Maske der Personalakte (staff.edit) ist
     für die Planung offen. Gilt immer, auch ohne die Lohnschalter. */
  /* Die Personalnummer sehen nur Planung und höher (sicht.mjs); fehlt sie in den Daten einer Rolle darunter, hat diese sie nicht
     geändert, sondern nie gesehen (der Server stellt verdeckte Felder wieder her). Ein vorhandener, abweichender Wert zählt immer. */
  const sieht = (RANG[vergeber] || 0) >= RANG.planer;
  if (leitungVonUnten && STAMM_KENNUNG.some((k) => (sieht || k !== "personalnummer" || Object.prototype.hasOwnProperty.call(neu, k)) && tag(neu[k]) !== tag(vorher[k])))
    return `Name und Personalnummer von ${rolleText(AUSTRITT_NAME[vorher.rolle] || vorher.rolle)} ändert nur eine Leitung oder eine höhere Rolle.`;
  if (!leitungVonUnten && !nurVonOben) return null;
  const austrittOderAnonym = tag(neu.austritt) !== tag(vorher.austritt) || !!neu.anonym !== !!vorher.anonym;
  if (nurVonOben && austrittOderAnonym)
    return `Austritt und Anonymisierung von ${rolleText(AUSTRITT_NAME[vorher.rolle] || vorher.rolle)} ändert nur, wer über dieser Rolle steht.`;
  if (leitungVonUnten && (austrittOderAnonym || statusWert(neu.status) !== statusWert(vorher.status)))
    return `Austritt und Status von ${rolleText(AUSTRITT_NAME[vorher.rolle] || vorher.rolle)} ändert nur eine Leitung oder eine höhere Rolle.`;
  return null;
}

/**
 * Prüft alle Rollenänderungen zwischen zwei Personenlisten.
 *
 * Der Server bekommt nicht „setze Rolle X", sondern einen ganzen Betrieb.
 * Was sich geändert hat, muss er selbst herausfinden — auch das Anlegen
 * einer neuen Person mit einer Rolle, die der Anlegende nicht vergeben
 * dürfte.
 *
 * Austritt, Status und Anonymisierung einer Leitung ändert immer nur, wer mindestens ihren Rang hat.
 *
 * `opt.rangStatus` (W10 M-15, nur mit den Lohnschaltern; der Aufrufer liest den Schalter, diese Datei läuft auch im
 * Browser): Austritt und Anonymisierung zählen dann für jede Rolle wie eine Rollenänderung (nur wer darüber steht).
 *
 * @param {any} alt
 * @param {any} neu
 * @param {string} vergeber
 * @param {{rangStatus?: boolean}} [opt]
 * @returns {{ok: boolean, grund: (string|null), person: (string|null)}}
 */
export function pruefeRollenwechsel(alt, neu, vergeber, opt = {}) {
  const alteRollen = new Map((Array.isArray(alt) ? alt : [])
    .filter(Boolean).map((p) => [String(p.id), p.rolle]));
  const altePersonen = new Map((Array.isArray(alt) ? alt : []).filter(Boolean).map((p) => [String(p.id), p]));
  const erlaubtFuerStatus = vergebbareRollen(vergeber);
  const geseheneIds = new Set();

  for (const p of (Array.isArray(neu) ? neu : []).filter(Boolean)) {
    const id = String(p.id);
    if (geseheneIds.has(id))
      return { ok: false, grund: "Doppelte Personenkennung in der Liste.", person: p.id };
    geseheneIds.add(id);
    const bisher = alteRollen.get(id);
    /* Mit den Lohnschaltern (W10 M-15): Austritt und Anonymisierung einer Person mit gleichem oder höherem Rang (auch der
       eigenen) ändert nur, wer über ihr steht. Immer: an einer Leitung ändert niemand mit niedrigerem Rang etwas daran. */
    const vorher = altePersonen.get(id);
    if (vorher) {
      const grund = rangGrund(vorher, p, vergeber, opt.rangStatus === true && !erlaubtFuerStatus.includes(vorher.rolle));
      if (grund) return { ok: false, grund, person: p.id };
    }
    /* Unverändert? Dann gibt es nichts zu prüfen — sonst könnte niemand
       mehr eine Person speichern, deren Rolle über der eigenen liegt. */
    if (bisher === p.rolle) continue;

    const urteil = darfVergeben(vergeber, p.rolle, bisher);
    if (!urteil.ok)
      return { ok: false, grund: urteil.grund, person: p.id };
  }

  /* Entfernte Personen: Wer eine Rolle nicht vergeben darf, darf ihre
     Trägerin auch nicht löschen. */
  const erlaubt = vergebbareRollen(vergeber);
  for (const [id, r] of alteRollen) {
    if (geseheneIds.has(id)) continue;
    if (!erlaubt.includes(r))
      return { ok: false, grund: `${rolleText(r)} liegt nicht unterhalb der eigenen Rolle und lässt sich nicht entfernen.`,
        person: id };
  }

  return { ok: true, grund: null, person: null };
}

/* --------------------------------------------------------------------------
   EIGENE ROLLENBEZEICHNUNGEN

   „Sub-Planer" heißt in einer Klinik Stationsleitung, im Wachdienst
   Objektleiter und in der Pflege Wohnbereichsleitung. Die Rolle bleibt
   dieselbe, ihr Name nicht. Umbenannt wird deshalb nur die Anzeige — die
   Kennung `subplaner` und alles, was daran hängt, rührt sich nicht.
   -------------------------------------------------------------------------- */

/** Nur die Anzeige, nie die Kennung. Leerer Name heißt: Vorgabe. */
export function rollennamen(m, vorgabe) {
  const eigen = (m && m.rollennamen) || {};
  const aus = {};
  for (const id of Object.keys(vorgabe)) {
    const name = String(eigen[id] || "").trim();
    aus[id] = name || vorgabe[id];
  }
  return aus;
}

/** Prüft einen eingegebenen Namen, bevor er in den Bestand geht. */
export function nameGueltig(name) {
  const s = String(name || "").trim();
  if (!s) return { ok: true, wert: "" };            // leeren heißt zurücksetzen
  if (s.length < 2) return { ok: false, grund: "Mindestens zwei Zeichen." };
  if (s.length > 40) return { ok: false, grund: "Höchstens vierzig Zeichen." };
  return { ok: true, wert: s };
}
