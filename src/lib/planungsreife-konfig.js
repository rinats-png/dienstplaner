/* ==========================================================================
   P0-A — Kundenverständliche Planungsreife- und Konfigurationsprüfung (UI)

   Prüft Pflichtgrenzen der Planung (`ruhezeit`, `maxFolge`, `maxNachtFolge`)
   ohne erfundene Standardwerte (kein stilles 11/6/4!) und übersetzt sowohl
   diese Befunde als auch die strukturierten Lücken aus `planungsreife.mjs`
   in klare Kundenhinweise mit direktem Sprungziel („Jetzt festlegen“).

   Rein (keine Uhr, kein Netz, keine Ablage, keine Namen).
   ========================================================================== */

import { RUHEZEIT_GESETZ, RUHEZEIT_EINSTELLUNG_MAX, FOLGE_EINSTELLUNG_MAX } from "../regelwerk.js";

const PRIO_RANG = Object.freeze({ kritisch: 0, hoch: 1, hinweis: 2 });

/** Exakte Metadaten der Pflichtfelder im Regelwerk (Betrieb → Regelwerk). */
export const PLANUNGS_FELD_INFO = Object.freeze({
  ruhezeit: Object.freeze({
    feld: "ruhezeit",
    feldLabel: "Mindestruhezeit zwischen Diensten in Stunden",
    kurzLabel: "Mindestruhezeit",
    bereichText: `${RUHEZEIT_GESETZ} bis ${RUHEZEIT_EINSTELLUNG_MAX} Stunden (§ 5 Abs. 1 ArbZG)`,
    view: "betrieb",
    anker: "regel-ruhezeit",
    recht: "org.edit",
  }),
  maxFolge: Object.freeze({
    feld: "maxFolge",
    feldLabel: "Höchstzahl Dienste in Folge",
    kurzLabel: "Dienste in Folge",
    bereichText: `ganze Zahl 1 bis ${FOLGE_EINSTELLUNG_MAX}`,
    view: "betrieb",
    anker: "regel-maxFolge",
    recht: "org.edit",
  }),
  maxNachtFolge: Object.freeze({
    feld: "maxNachtFolge",
    feldLabel: "Höchstzahl Nachtdienste in Folge",
    kurzLabel: "Nachtdienste in Folge",
    bereichText: `ganze Zahl 1 bis ${FOLGE_EINSTELLUNG_MAX}`,
    view: "betrieb",
    anker: "regel-maxNachtFolge",
    recht: "org.edit",
  }),
});

/** Stuft fehlend vs. vorhanden sauber ein (ohne Typ-Raten). @param {unknown} v */
const istLeer = (v) => v === undefined || v === null || (typeof v === "string" && v.trim() === "");

/** Kurze, sichere Darstellung eines gespeicherten Rohwerts ohne Objekt-Dump. @param {unknown} v */
export function wertKurzText(v) {
  if (istLeer(v)) return "nicht hinterlegt";
  if (typeof v === "number") return Number.isFinite(v) ? String(v).replace(".", ",") : "ungültige Zahl";
  if (typeof v === "boolean") return v ? "ja" : "nein";
  if (typeof v === "string") {
    const t = v.trim();
    return t.length > 24 ? `${t.slice(0, 24)}…` : t;
  }
  return "ungültiges Format";
}

function konfigBefund(info, art, titel, text, detail) {
  return {
    id: `konfig-${info.feld}`,
    punkt: "regeln",
    feld: info.feld,
    art,
    prioritaet: "kritisch",
    hinweis: false,
    titel,
    text,
    detail,
    ids: [],
    sprung: {
      view: info.view,
      anker: info.anker,
      feld: info.feld,
      feldLabel: info.feldLabel,
      label: "Jetzt festlegen",
      recht: info.recht,
    },
  };
}

/**
 * Prüft `m.einstellungen` auf fehlende oder ungültige Planungsgrenzen
 * (`ruhezeit`, `maxFolge`, `maxNachtFolge`). Es werden ausdrücklich keine
 * Standardwerte wie 11, 6 oder 4 still vorausgesetzt.
 * @param {any} m Mandantenbestand
 * @returns {Array<ReturnType<typeof konfigBefund>>}
 */
export function pruefePlanungsKonfig(m) {
  const einst = m && typeof m === "object" && m.einstellungen && typeof m.einstellungen === "object" && !Array.isArray(m.einstellungen)
    ? m.einstellungen
    : {};
  const aus = [];

  /* 1. Mindestruhezeit zwischen Diensten (Stunden, endliche Zahl 11..24) */
  const rz = einst.ruhezeit;
  const rzInfo = PLANUNGS_FELD_INFO.ruhezeit;
  if (istLeer(rz)) {
    aus.push(konfigBefund(
      rzInfo,
      "fehlt",
      `${rzInfo.kurzLabel} fehlt`,
      `Die Einstellung „${rzInfo.feldLabel}“ ist nicht hinterlegt. Es wird kein Standardwert still vorausgesetzt.`,
      `Bitte ausdrücklich festlegen (${rzInfo.bereichText}).`,
    ));
  } else if (typeof rz !== "number" || !Number.isFinite(rz) || rz <= 0 || rz > RUHEZEIT_EINSTELLUNG_MAX) {
    aus.push(konfigBefund(
      rzInfo,
      "ungueltig",
      `${rzInfo.kurzLabel} ungültig`,
      `Der gespeicherte Wert für „${rzInfo.feldLabel}“ (${wertKurzText(rz)}) ist ungültig.`,
      `Bitte einen gültigen Wert eintragen (${rzInfo.bereichText}).`,
    ));
  } else if (rz < RUHEZEIT_GESETZ) {
    aus.push(konfigBefund(
      rzInfo,
      "unter_minimum",
      `${rzInfo.kurzLabel} unter ${RUHEZEIT_GESETZ} Stunden`,
      `Der gespeicherte Wert für „${rzInfo.feldLabel}“ (${wertKurzText(rz)} h) liegt unter dem gesetzlichen Minimum von ${RUHEZEIT_GESETZ} Stunden (§ 5 Abs. 1 ArbZG).`,
      `Bitte auf ${RUHEZEIT_GESETZ} bis ${RUHEZEIT_EINSTELLUNG_MAX} Stunden korrigieren.`,
    ));
  }

  /* 2. Höchstzahl Dienste in Folge (ganze Zahl 1..FOLGE_EINSTELLUNG_MAX) */
  const mf = einst.maxFolge;
  const mfInfo = PLANUNGS_FELD_INFO.maxFolge;
  if (istLeer(mf)) {
    aus.push(konfigBefund(
      mfInfo,
      "fehlt",
      `${mfInfo.kurzLabel} fehlt`,
      `Die Einstellung „${mfInfo.feldLabel}“ ist nicht hinterlegt. Es wird kein Standardwert still vorausgesetzt.`,
      `Bitte ausdrücklich festlegen (${mfInfo.bereichText}).`,
    ));
  } else if (typeof mf !== "number" || !Number.isInteger(mf) || mf < 1 || mf > FOLGE_EINSTELLUNG_MAX) {
    aus.push(konfigBefund(
      mfInfo,
      "ungueltig",
      `${mfInfo.kurzLabel} ungültig`,
      `Der gespeicherte Wert für „${mfInfo.feldLabel}“ (${wertKurzText(mf)}) ist ungültig.`,
      `Bitte eine ganze Zahl von 1 bis ${FOLGE_EINSTELLUNG_MAX} eintragen.`,
    ));
  }

  /* 3. Höchstzahl Nachtdienste in Folge (ganze Zahl 1..FOLGE_EINSTELLUNG_MAX; 0 macht Nachtdienste nicht bewertbar) */
  const mnf = einst.maxNachtFolge;
  const mnfInfo = PLANUNGS_FELD_INFO.maxNachtFolge;
  if (istLeer(mnf)) {
    aus.push(konfigBefund(
      mnfInfo,
      "fehlt",
      `${mnfInfo.kurzLabel} fehlt`,
      `Die Einstellung „${mnfInfo.feldLabel}“ ist nicht hinterlegt. Es wird kein Standardwert still vorausgesetzt.`,
      `Bitte ausdrücklich festlegen (${mnfInfo.bereichText}).`,
    ));
  } else if (mnf === 0) {
    aus.push(konfigBefund(
      mnfInfo,
      "nicht_bewertbar",
      `${mnfInfo.kurzLabel} ist 0 (nicht bewertbar)`,
      `Der gespeicherte Wert für „${mnfInfo.feldLabel}“ ist 0. So kann die Planung Nachtdienste nicht bewerten.`,
      `Bitte eine ganze Zahl von 1 bis ${FOLGE_EINSTELLUNG_MAX} eintragen.`,
    ));
  } else if (typeof mnf !== "number" || !Number.isInteger(mnf) || mnf < 1 || mnf > FOLGE_EINSTELLUNG_MAX) {
    aus.push(konfigBefund(
      mnfInfo,
      "ungueltig",
      `${mnfInfo.kurzLabel} ungültig`,
      `Der gespeicherte Wert für „${mnfInfo.feldLabel}“ (${wertKurzText(mnf)}) ist ungültig.`,
      `Bitte eine ganze Zahl von 1 bis ${FOLGE_EINSTELLUNG_MAX} eintragen.`,
    ));
  } else if (typeof mf === "number" && Number.isInteger(mf) && mf >= 1 && mf <= FOLGE_EINSTELLUNG_MAX && mnf > mf) {
    aus.push(konfigBefund(
      mnfInfo,
      "ungueltig",
      `${mnfInfo.kurzLabel} größer als ${mfInfo.kurzLabel}`,
      `Die Einstellung „${mnfInfo.feldLabel}“ (${mnf}) darf nicht größer sein als „${mfInfo.feldLabel}“ (${mf}).`,
      `Bitte auf höchstens ${mf} korrigieren.`,
    ));
  }

  return aus;
}

/**
 * Kurzer Statushinweis für das gespeicherte Feld in `Regelwerk` (`maxFolge` / `maxNachtFolge`),
 * null wenn gültig. Gibt nie erfundene Standardwerte zurück.
 * @param {"maxFolge" | "maxNachtFolge"} feld
 * @param {unknown} wert
 * @returns {string | null}
 */
export function regelFeldBestandHinweis(feld, wert) {
  if (feld !== "maxFolge" && feld !== "maxNachtFolge") return null;
  const info = PLANUNGS_FELD_INFO[feld];
  if (istLeer(wert)) {
    return `Gespeichert: fehlt. Für „${info.feldLabel}“ ist eine ganze Zahl von 1 bis ${FOLGE_EINSTELLUNG_MAX} erforderlich — es wird kein Standardwert still vorausgesetzt.`;
  }
  if (feld === "maxNachtFolge" && wert === 0) {
    return `Gespeichert: 0. Mit 0 kann die automatische Planung Nachtdienste nicht bewerten — erforderlich ist eine ganze Zahl von 1 bis ${FOLGE_EINSTELLUNG_MAX}.`;
  }
  if (typeof wert !== "number" || !Number.isInteger(wert) || wert < 1 || wert > FOLGE_EINSTELLUNG_MAX) {
    return `Gespeichert: ${wertKurzText(wert)} (ungültig). Für „${info.feldLabel}“ ist eine ganze Zahl von 1 bis ${FOLGE_EINSTELLUNG_MAX} erforderlich.`;
  }
  return null;
}

/**
 * Ordnet eine Lücke aus `planungsreife.mjs` (oder Legacy-Text) dem exakten
 * Navigationsziel, Feldnamen und Aktionsknopf der Anwendung zu.
 * @param {any} luecke
 * @returns {{ view: string, anker: string | null, feld: string | null, feldLabel: string, label: string, recht: string }}
 */
export function zielFuerReifeLuecke(luecke) {
  if (luecke && typeof luecke === "object" && luecke.sprung && typeof luecke.sprung.view === "string") {
    return {
      view: luecke.sprung.view,
      anker: luecke.sprung.anker || null,
      feld: luecke.sprung.feld || null,
      feldLabel: luecke.sprung.feldLabel || "Einstellung",
      label: luecke.sprung.label || "Jetzt festlegen",
      recht: luecke.sprung.recht || "org.edit",
    };
  }
  const ziel = luecke && typeof luecke === "object" && luecke.ziel && typeof luecke.ziel === "object" ? luecke.ziel : null;
  const ansicht = ziel && typeof ziel.ansicht === "string" ? ziel.ansicht : "";
  const bereich = ziel && typeof ziel.bereich === "string" ? ziel.bereich : "";

  if (ansicht === "dienstarten" || ansicht === "dienste") {
    if (bereich === "zeiten") return { view: "dienste", anker: null, feld: "zeiten", feldLabel: "Schichtzeiten (Beginn / Ende)", label: "Jetzt festlegen", recht: "org.edit" };
    if (bereich === "pause") return { view: "dienste", anker: null, feld: "pause", feldLabel: "Pausenzeit je Dienstart", label: "Jetzt festlegen", recht: "org.edit" };
    if (bereich === "fachkraftQuote") return { view: "dienste", anker: null, feld: "fachkraftQuote", feldLabel: "Fachkraftquote", label: "Jetzt festlegen", recht: "org.edit" };
    if (bereich === "mindestQual") return { view: "dienste", anker: null, feld: "mindestQual", feldLabel: "Qualifikationsbedarf je Dienst", label: "Jetzt festlegen", recht: "org.edit" };
    if (bereich === "mindest") return { view: "dienste", anker: null, feld: "mindest", feldLabel: "Besetzungsbedarf je Dienst", label: "Jetzt festlegen", recht: "org.edit" };
    return { view: "dienste", anker: null, feld: "dienstarten", feldLabel: "Dienstarten", label: "Jetzt festlegen", recht: "org.edit" };
  }
  if (ansicht === "einstellungen") {
    if (Object.hasOwn(PLANUNGS_FELD_INFO, bereich)) {
      const i = PLANUNGS_FELD_INFO[bereich];
      return { view: i.view, anker: i.anker, feld: i.feld, feldLabel: i.feldLabel, label: "Jetzt festlegen", recht: i.recht };
    }
    const einstLabels = {
      maxUrlaubJeEinheit: "Max. Urlaube je Einheit",
      nachtFenster: "Nachtfenster (Beginn / Ende)",
      nachtschichtAbStunden: "Schwelle Nachtschicht (Stunden)",
      ausgleichGrenze: "Warnschwelle Stundenkonto",
      kontoGrenzeHart: "Harte Grenze Stundenkonto",
      wochenstunden: "Betriebliche Wochenstunden",
      sollWochenstunden: "Soll-Wochenarbeitszeit",
      maxTagesstunden: "Tageshöchstarbeitszeit",
      ausgleichWochen: "Ausgleichszeitraum (Wochen)",
      ausgleichFristMonate: "Ausgleichsfrist (Monate)",
      urlaubsanspruch: "Betrieblicher Urlaubsanspruch",
      maxVerschiebungMin: "Max. Verschiebung (Minuten)",
      pausen: "Pausenregelung (§ 4 ArbZG)",
      einstellungen: "Betriebseinstellungen",
    };
    return {
      view: "betrieb",
      anker: "betrieb-regelwerk",
      feld: bereich || "einstellungen",
      feldLabel: (bereich && Object.hasOwn(einstLabels, bereich) ? einstLabels[bereich] : "Betriebseinstellungen"),
      label: "Jetzt festlegen",
      recht: "org.edit",
    };
  }
  if (ansicht === "qualifikationen") {
    return { view: "betrieb", anker: "betrieb-qualifikationen", feld: "qualifikationen", feldLabel: "Qualifikationen", label: "Jetzt festlegen", recht: "org.edit" };
  }
  if (ansicht === "personal") {
    if (bereich === "vertragsstunden") return { view: "personal", anker: null, feld: "wochenstunden", feldLabel: "Vertragsstunden", label: "Jetzt festlegen", recht: "staff.view" };
    if (bereich === "einheit") return { view: "personal", anker: null, feld: "einheit", feldLabel: "Einheit / Bereich", label: "Jetzt festlegen", recht: "staff.view" };
    if (bereich === "qualifikationen") return { view: "personal", anker: null, feld: "qualifikationen", feldLabel: "Qualifikationen im Team", label: "Personal öffnen", recht: "staff.view" };
    if (bereich === "eintritt") return { view: "personal", anker: null, feld: "eintritt", feldLabel: "Eintrittsdatum", label: "Jetzt festlegen", recht: "staff.view" };
    if (bereich === "zugehoerigkeit") return { view: "personal", anker: null, feld: "zugehoerigkeit", feldLabel: "Zugehörigkeit ab Eintritt", label: "Jetzt festlegen", recht: "staff.view" };
    if (bereich === "einschraenkungen") return { view: "personal", anker: null, feld: "einschraenkungen", feldLabel: "Einsatzgrenzen / Einschränkungen", label: "Personal öffnen", recht: "staff.view" };
    return { view: "personal", anker: null, feld: "personal", feldLabel: "Personal", label: "Personal öffnen", recht: "staff.view" };
  }
  if (ansicht === "schichtsystem") {
    return { view: "folge", anker: null, feld: "zyklus", feldLabel: "Schichtsystem / Schichtfolge", label: "Jetzt festlegen", recht: "pattern.edit" };
  }
  if (ansicht === "abwesenheiten") {
    return { view: "antraege", anker: null, feld: "abwesenheiten", feldLabel: "Abwesenheiten", label: "Abwesenheiten prüfen", recht: "req.approve.unit" };
  }
  if (ansicht === "vorgaben") {
    return { view: "einstellungen", anker: "einstellungen-vorgaben", feld: "vorgaben", feldLabel: "Interne Vorgaben", label: "Vorgaben öffnen", recht: "org.edit" };
  }
  if (ansicht === "freigabe") {
    return { view: "plan", anker: null, feld: "freigabe", feldLabel: "Monatsfreigabe", label: "Monatsplan öffnen", recht: "plan.view.all" };
  }

  /* Rückfall für ältere/reine Text-Einträge ohne strukturiertes `ziel` */
  const s = typeof luecke === "string" ? luecke : String((luecke && (luecke.text || luecke.titel || luecke.code)) || "");
  if (/maxNachtFolge|nachtdienst.*folge|nachtfolge/i.test(s)) {
    const i = PLANUNGS_FELD_INFO.maxNachtFolge;
    return { view: i.view, anker: i.anker, feld: i.feld, feldLabel: i.feldLabel, label: "Jetzt festlegen", recht: i.recht };
  }
  if (/maxFolge|dienste.*folge/i.test(s)) {
    const i = PLANUNGS_FELD_INFO.maxFolge;
    return { view: i.view, anker: i.anker, feld: i.feld, feldLabel: i.feldLabel, label: "Jetzt festlegen", recht: i.recht };
  }
  if (/ruhezeit/i.test(s)) {
    const i = PLANUNGS_FELD_INFO.ruhezeit;
    return { view: i.view, anker: i.anker, feld: i.feld, feldLabel: i.feldLabel, label: "Jetzt festlegen", recht: i.recht };
  }
  if (/dienstart|bedarf|schichtzeit|zeiten/i.test(s)) {
    return { view: "dienste", anker: null, feld: "dienstarten", feldLabel: "Dienstarten & Schichtzeiten", label: "Jetzt festlegen", recht: "org.edit" };
  }
  if (/qualifikation/i.test(s)) {
    return { view: "betrieb", anker: "betrieb-qualifikationen", feld: "qualifikationen", feldLabel: "Qualifikationen", label: "Jetzt festlegen", recht: "org.edit" };
  }
  if (/vertragsstunde|wochenstunde/i.test(s)) {
    return { view: "personal", anker: null, feld: "wochenstunden", feldLabel: "Vertragsstunden", label: "Jetzt festlegen", recht: "staff.view" };
  }
  if (/personal|person|einheit|eintritt/i.test(s)) {
    return { view: "personal", anker: null, feld: "personal", feldLabel: "Personal", label: "Personal öffnen", recht: "staff.view" };
  }
  if (/zyklus|schichtsystem|schichtfolge|modell/i.test(s)) {
    return { view: "folge", anker: null, feld: "zyklus", feldLabel: "Schichtfolge", label: "Jetzt festlegen", recht: "pattern.edit" };
  }
  if (/vorgabe/i.test(s)) {
    return { view: "einstellungen", anker: "einstellungen-vorgaben", feld: "vorgaben", feldLabel: "Interne Vorgaben", label: "Vorgaben öffnen", recht: "org.edit" };
  }
  return { view: "betrieb", anker: "betrieb-regelwerk", feld: "regelwerk", feldLabel: "Regelwerk & Betrieb", label: "Betrieb öffnen", recht: "org.edit" };
}

/**
 * Führt Befunde aus `planungsreife.mjs` und `pruefePlanungsKonfig(m)` priorisiert,
 * dedupliziert und ohne Personen-Klartext zusammen.
 * @param {any} reife Ergebnis aus `planungsreife()` oder null
 * @param {any} m Mandantenbestand
 * @param {{ max?: number }} [opt]
 */
export function reifePunkteFuerAnzeige(reife, m, opt = {}) {
  const konfig = pruefePlanungsKonfig(m);
  const geseheneFelder = new Set(konfig.map((k) => k.feld));
  const rohListe = [];

  if (reife && typeof reife === "object") {
    if (Array.isArray(reife.lueckenPriorisiert) && reife.lueckenPriorisiert.length) {
      rohListe.push(...reife.lueckenPriorisiert);
    } else if (Array.isArray(reife.luecken) && reife.luecken.length) {
      rohListe.push(...reife.luecken);
    } else {
      if (Array.isArray(reife.blocker)) rohListe.push(...reife.blocker);
      if (Array.isArray(reife.hinweise)) rohListe.push(...reife.hinweise.map((x) => (typeof x === "object" && x ? { ...x, hinweis: true, prioritaet: "hinweis" } : { text: String(x), hinweis: true, prioritaet: "hinweis" })));
    }
  }

  const normalisiert = [...konfig];
  rohListe.forEach((l, idx) => {
    const sprung = zielFuerReifeLuecke(l);
    const feldAusKern = l && typeof l === "object" && typeof l.feld === "string" ? l.feld : sprung.feld;
    if (feldAusKern && geseheneFelder.has(feldAusKern) && (feldAusKern === "ruhezeit" || feldAusKern === "maxFolge" || feldAusKern === "maxNachtFolge")) {
      return;
    }
    const hinweis = !!(l && typeof l === "object" && l.hinweis === true);
    const prioritaet = (l && typeof l === "object" && typeof l.prioritaet === "string" && Object.hasOwn(PRIO_RANG, l.prioritaet))
      ? l.prioritaet
      : (hinweis ? "hinweis" : "kritisch");
    const text = typeof l === "string" ? l : String((l && (l.text || l.titel || l.code)) || "Voraussetzung prüfen");
    const detail = l && typeof l === "object" && (l.detail || l.behebung) ? String(l.detail || l.behebung) : "";
    const ids = l && typeof l === "object" && Array.isArray(l.ids) ? l.ids : [];
    normalisiert.push({
      id: `reife-${(l && l.punkt) || "punkt"}-${idx}`,
      punkt: (l && l.punkt) || "punkt",
      feld: sprung.feld,
      art: hinweis ? "hinweis" : "fehlt",
      prioritaet,
      hinweis,
      titel: text,
      text,
      detail,
      ids,
      sprung,
    });
  });

  normalisiert.sort((a, b) => (PRIO_RANG[a.prioritaet] ?? 9) - (PRIO_RANG[b.prioritaet] ?? 9));
  const gesamt = normalisiert.length;
  const max = typeof opt.max === "number" && opt.max > 0 ? opt.max : gesamt;
  return {
    eintraege: normalisiert.slice(0, max),
    gesamt,
    weitere: Math.max(0, gesamt - max),
    konfigFehlerAnzahl: konfig.length,
  };
}

/**
 * Gesamturteil für die UI unter Einbeziehung der Konfigurationsprüfung
 * (fehlende Pflichtgrenzen `ruhezeit`, `maxFolge`, `maxNachtFolge` verhindern „bereit“).
 * @param {any} reife
 * @param {any} m
 * @returns {"nicht_bereit" | "bereit_mit_hinweisen" | "bereit"}
 */
export function reifeUrteilMitKonfig(reife, m) {
  const konfig = pruefePlanungsKonfig(m);
  if (konfig.length > 0) return "nicht_bereit";
  if (!reife || reife.urteil === "nicht_bereit") return "nicht_bereit";
  if (reife.urteil === "bereit_mit_hinweisen") return "bereit_mit_hinweisen";
  return "bereit";
}

/**
 * Springt zur passenden Ansicht und fokussiert nach dem Rendern optional das
 * exakte Eingabefeld über seinen DOM-Anker. In SSR/Node ein sicherer No-Op nach `gehZu`.
 * @param {((view: string) => void) | null | undefined} gehZu
 * @param {{ view?: string, anker?: string | null } | null | undefined} sprung
 */
export function sprungAusfuehren(gehZu, sprung) {
  if (typeof gehZu !== "function" || !sprung || typeof sprung.view !== "string" || !sprung.view) return false;
  gehZu(sprung.view);
  if (sprung.anker && typeof document !== "undefined" && typeof setTimeout === "function") {
    let versuche = 0;
    const suche = () => {
      const el = document.getElementById(sprung.anker);
      if (el) {
        if (typeof el.scrollIntoView === "function") el.scrollIntoView({ behavior: "smooth", block: "center" });
        const ziel = el.matches && el.matches("input, select, textarea, button")
          ? el
          : (el.querySelector ? el.querySelector("input, select, textarea, button") : null);
        if (ziel && typeof ziel.focus === "function") ziel.focus({ preventScroll: true });
        return;
      }
      if (++versuche < 8) setTimeout(suche, 60);
    };
    setTimeout(suche, 40);
  }
  return true;
}
