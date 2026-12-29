/* ==========================================================================
   PFLEGEPERSONALUNTERGRENZEN — PpUGV

   In pflegesensitiven Krankenhausbereichen gibt die Pflegepersonaluntergrenzen-
   verordnung vor, wie viele Patientinnen und Patienten auf eine Pflegekraft
   kommen dürfen — je Schicht, nicht im Monatsmittel. Und sie deckelt, wie
   viel davon Pflegehilfskräfte sein dürfen.

   Was diese Datei tut und was nicht:

   Sie rechnet. Sie entscheidet nicht. Eine Untergrenze zu unterschreiten hat
   Folgen für die Vergütung und die Meldung an die Kassen — aber sie ist kein
   Grund, eine Schicht ungeplant zu lassen. Deshalb liefert sie ein Urteil mit
   Begründung, und die Anwendung zeigt es an, statt zu blockieren.

   Sie hält die Werte versioniert. Die Verordnung wurde mehrfach geändert,
   und für eine Prüfung zählt, welche Fassung an dem fraglichen Tag galt. Ein
   Regelsatz trägt deshalb `ab` und `bis`; die Rechnung sucht den, der am
   Stichtag galt. Wer eine neue Fassung einpflegt, ergänzt einen Satz und
   ändert keinen bestehenden.

   Und sie sagt „nicht bewertbar", wenn ihr etwas fehlt. Ohne Patientenzahl
   gibt es kein Urteil — weder ein gutes noch ein schlechtes. Ein
   Compliance-Werkzeug, das bei fehlenden Daten grün meldet, ist schlimmer
   als keines.

   Rechtsstand: PpUGV vom 9. November 2020 (§ 6 Abs. 1 und 2, inkl. der
   stufenweisen Erweiterungen bis 1. Januar 2024). Die Sechste Änderungs-
   verordnung (BGBl. 2025 I Nr. 267, in Kraft 7. November 2025) und die
   Siebte Änderungsverordnung (BGBl. 2026 I Nr. 334, in Kraft 10. November
   2026) schreiben die Indikatoren-DRGs zu § 3 Abs. 1 bzw. § 6 Abs. 4 Satz 2
   fort, ohne die Quoten und Höchstanteile in § 6 Abs. 1 und 2 zu ändern.
   Hinweis zu Grenzen dieses Moduls: Die Anrechnung von Hebammen (§ 6
   Abs. 2a), die Mindestbesetzung mit einer Pflegefachkraft bei Rechnergebnis
   unter 1 (§ 6 Abs. 3) und das Nebeneinander von Untergrenzen (§ 6 Abs. 4)
   werden gesondert im Betrieb geprüft. Vor produktivem Einsatz als
   verbindliches Meldewesen gehören die Werte gegen die dann geltende
   Fassung geprüft — dafür sind sie hier getrennt und datiert.

   Quelle: https://www.gesetze-im-internet.de/ppugv_2021/__6.html
           https://www.gesetze-im-internet.de/ppugv_2021/__2.html
   ========================================================================== */

/** Die pflegesensitiven Bereiche gemäß § 6 Abs. 1 PpUGV. */
export const BEREICHE = [
  { id: "intensiv", name: "Intensivmedizin", paragraf: "§ 6 Abs. 1 Nr. 2 PpUGV" },
  { id: "intensiv_paed", name: "Pädiatrische Intensivmedizin", paragraf: "§ 6 Abs. 1 Nr. 2 PpUGV" },
  { id: "geriatrie", name: "Geriatrie", paragraf: "§ 6 Abs. 1 Nr. 3 PpUGV" },
  { id: "allgemeine_chirurgie", name: "Allgemeine Chirurgie", paragraf: "§ 6 Abs. 1 Nr. 5 PpUGV" },
  { id: "unfallchirurgie", name: "Unfallchirurgie", paragraf: "§ 6 Abs. 1 Nr. 5 PpUGV" },
  { id: "orthopaedie", name: "Orthopädie", paragraf: "§ 6 Abs. 1 Nr. 5 PpUGV" },
  { id: "innere", name: "Innere Medizin", paragraf: "§ 6 Abs. 1 Nr. 6 PpUGV" },
  { id: "kardiologie", name: "Kardiologie", paragraf: "§ 6 Abs. 1 Nr. 6 PpUGV" },
  { id: "herzchirurgie", name: "Herzchirurgie", paragraf: "§ 6 Abs. 1 Nr. 7 PpUGV" },
  { id: "neurologie", name: "Neurologie", paragraf: "§ 6 Abs. 1 Nr. 8 PpUGV" },
  { id: "neurologie_schlaganfall", name: "Neurologische Schlaganfalleinheit", paragraf: "§ 6 Abs. 1 Nr. 9 PpUGV" },
  { id: "neurologie_fruehreha", name: "Neurologische Frührehabilitation", paragraf: "§ 6 Abs. 1 Nr. 10 PpUGV" },
  { id: "paediatrie", name: "Allgemeine Pädiatrie", paragraf: "§ 6 Abs. 1 Nr. 12 PpUGV" },
  { id: "paediatrie_speziell", name: "Spezielle Pädiatrie", paragraf: "§ 6 Abs. 1 Nr. 13 PpUGV" },
  { id: "neonatologie", name: "Neonatologie", paragraf: "§ 6 Abs. 1 Nr. 14 PpUGV" },
  { id: "gynaekologie", name: "Gynäkologie und Geburtshilfe", paragraf: "§ 6 Abs. 1 Nr. 15 PpUGV" },
  { id: "hno", name: "Hals-Nasen-Ohren-Heilkunde", paragraf: "§ 6 Abs. 1 Nr. 16 PpUGV" },
  { id: "urologie", name: "Urologie", paragraf: "§ 6 Abs. 1 Nr. 16 PpUGV" },
  { id: "rheumatologie", name: "Rheumatologie", paragraf: "§ 6 Abs. 1 Nr. 17 PpUGV" },
  { id: "neurochirurgie", name: "Neurochirurgie", paragraf: "§ 6 Abs. 1 Nr. 18 PpUGV" },
];

export const bereichVon = (id) => BEREICHE.find((b) => b.id === id) || null;

/* --------------------------------------------------------------------------
   DIE VERHÄLTNISZAHLEN (§ 6 Abs. 1 und 2 PpUGV)

   `tag` / `nacht`: wie viele Patientinnen und Patienten höchstens auf eine
   Pflegekraft kommen dürfen. `hilfskraftTag` / `hilfskraftNacht`: welcher
   Anteil des Personals je Schicht höchstens Pflegehilfskraft sein darf.

   Nach § 2 Abs. 2 PpUGV umfasst die Tagschicht 6–22 Uhr und die Nachtschicht
   22–6 Uhr. Welche Dienstart welcher Schicht entspricht, entscheidet der
   Betrieb.
   -------------------------------------------------------------------------- */
const WERTE_2021_02 = {
  intensiv: { tag: 2, nacht: 3, hilfskraftTag: 0.05, hilfskraftNacht: 0.05 },
  intensiv_paed: { tag: 2, nacht: 3, hilfskraftTag: 0.05, hilfskraftNacht: 0.05 },
  geriatrie: { tag: 10, nacht: 20, hilfskraftTag: 0.15, hilfskraftNacht: 0.20 },
  allgemeine_chirurgie: { tag: 10, nacht: 20, hilfskraftTag: 0.10, hilfskraftNacht: 0.10 },
  unfallchirurgie: { tag: 10, nacht: 20, hilfskraftTag: 0.10, hilfskraftNacht: 0.10 },
  innere: { tag: 10, nacht: 22, hilfskraftTag: 0.10, hilfskraftNacht: 0.10 },
  kardiologie: { tag: 10, nacht: 22, hilfskraftTag: 0.10, hilfskraftNacht: 0.10 },
  herzchirurgie: { tag: 7, nacht: 15, hilfskraftTag: 0.05, hilfskraftNacht: 0.00 },
  neurologie: { tag: 10, nacht: 20, hilfskraftTag: 0.08, hilfskraftNacht: 0.08 },
  neurologie_schlaganfall: { tag: 3, nacht: 5, hilfskraftTag: 0.00, hilfskraftNacht: 0.00 },
  neurologie_fruehreha: { tag: 5, nacht: 12, hilfskraftTag: 0.10, hilfskraftNacht: 0.10 },
  paediatrie: { tag: 6, nacht: 10, hilfskraftTag: 0.05, hilfskraftNacht: 0.05 },
};

const WERTE_2022_01 = {
  ...WERTE_2021_02,
  orthopaedie: { tag: 10, nacht: 20, hilfskraftTag: 0.10, hilfskraftNacht: 0.10 },
  paediatrie_speziell: { tag: 6, nacht: 14, hilfskraftTag: 0.05, hilfskraftNacht: 0.05 },
  neonatologie: { tag: 3.5, nacht: 5, hilfskraftTag: 0.05, hilfskraftNacht: 0.05 },
};

const WERTE_2023_01 = {
  ...WERTE_2022_01,
  gynaekologie: { tag: 7.5, nacht: 15, hilfskraftTag: 0.05, hilfskraftNacht: 0.00 },
  hno: { tag: 10, nacht: 22, hilfskraftTag: 0.10, hilfskraftNacht: 0.05 },
  urologie: { tag: 10, nacht: 22, hilfskraftTag: 0.10, hilfskraftNacht: 0.05 },
  rheumatologie: { tag: 13, nacht: 30, hilfskraftTag: 0.10, hilfskraftNacht: 0.05 },
};

const WERTE_2024_01 = {
  ...WERTE_2023_01,
  neurochirurgie: { tag: 9, nacht: 18, hilfskraftTag: 0.10, hilfskraftNacht: 0.05 },
};

/* Hinweis: Für 2021-Stichtage nutzt BEREICHE bereits die konsolidierte Nummerierung (Nr. 2–18) aus § 6 Abs. 1 PpUGV. */
const SAETZE = [
  {
    ab: "2021-02-01", bis: "2021-12-31",
    fassung: "PpUGV § 6 Abs. 1/2, Stand ab 01.02.2021",
    werte: WERTE_2021_02,
  },
  {
    ab: "2022-01-01", bis: "2022-12-31",
    fassung: "PpUGV § 6 Abs. 1/2, Stand ab 01.01.2022",
    werte: WERTE_2022_01,
  },
  {
    ab: "2023-01-01", bis: "2023-12-31",
    fassung: "PpUGV § 6 Abs. 1/2, Stand ab 01.01.2023",
    werte: WERTE_2023_01,
  },
  {
    ab: "2024-01-01", bis: null,
    fassung: "PpUGV § 6 Abs. 1/2, Stand ab 01.01.2024 (zuletzt 7. PpUGVÄndV, BGBl. 2026 I Nr. 334, Quoten unverändert)",
    werte: WERTE_2024_01,
  },
];

/** Der Regelsatz, der an diesem Tag galt. */
export function satzAm(datum) {
  const d = String(datum || "");
  return SAETZE.find((s) => s.ab <= d && (!s.bis || s.bis >= d)) || null;
}

/** Die Verhältniszahlen eines Bereichs an einem Tag — oder null. */
export function grenzeFuer(bereichId, schicht, datum) {
  const satz = satzAm(datum);
  const w = satz && satz.werte[bereichId];
  if (!w) return null;
  const istNacht = schicht === "nacht";
  const je = istNacht ? w.nacht : w.tag;
  const hkAnteil = istNacht ? w.hilfskraftNacht : w.hilfskraftTag;
  return {
    patientenJeKraft: je,
    hilfskraftAnteil: hkAnteil,
    hilfskraftAnteilTag: w.hilfskraftTag,
    hilfskraftAnteilNacht: w.hilfskraftNacht,
    fassung: satz.fassung,
    paragraf: (bereichVon(bereichId) || {}).paragraf || "§ 6 PpUGV",
    ab: satz.ab,
  };
}

/**
 * Prüft eine Schicht gegen die Untergrenze.
 *
 * @param {object} lage
 * @param {string} lage.bereich      Kennung aus BEREICHE
 * @param {string} lage.schicht      "tag" | "nacht"
 * @param {string} lage.datum
 * @param {number|null} lage.patienten   Ist-Zahl; null heißt „nicht erhoben"
 * @param {number} lage.fachkraefte  Pflegefachkräfte im Dienst
 * @param {number} lage.hilfskraefte Pflegehilfskräfte im Dienst
 * @returns {{urteil: string, text: string, ...}}
 *   urteil: "gruen" | "rot" | "grau"
 */
export function pruefeSchicht(lage) {
  const { bereich, schicht, datum, patienten, fachkraefte = 0, hilfskraefte = 0 } = lage || {};

  const b = bereichVon(bereich);
  if (!b)
    return { urteil: "grau", grund: "keinBereich",
      text: "Für diese Einheit ist kein pflegesensitiver Bereich hinterlegt. "
        + "Ohne ihn gilt keine Untergrenze — und es lässt sich auch keine prüfen." };

  const g = grenzeFuer(bereich, schicht, datum);
  if (!g)
    return { urteil: "grau", grund: "keinRegelsatz", bereich: b,
      text: `Für den ${datum} liegt kein Regelsatz der PpUGV vor. `
        + "Die Fassung muss hinterlegt werden, bevor sich etwas beurteilen lässt." };

  /* Der leere String ist keine Null. `Number("")` ergibt 0, und damit
     hätte ein leer gelassenes Eingabefeld als „null Patienten, alles
     eingehalten" gegolten — die gefährlichste Art, grün zu melden.
     Booleans, Arrays, Leerstrings und negative Zahlen sind ebenfalls keine gültige Zahl. */
  const istZahlWert = (x) => (typeof x === "number" || (typeof x === "string" && x.trim() !== ""))
    && Number.isFinite(Number(x));
  if (!istZahlWert(patienten) || Number(patienten) < 0)
    return { urteil: "grau", grund: "keinePatientenzahl", bereich: b, grenze: g,
      text: `${b.name}, ${schicht === "nacht" ? "Nachtschicht" : "Tagschicht"}: `
        + "Ohne die Zahl der Patientinnen und Patienten lässt sich die Untergrenze "
        + "nicht prüfen. Nicht bewertbar ist nicht dasselbe wie eingehalten." };

  const personalWert = (x) => (x === undefined || x === null || x === "" ? 0
    : istZahlWert(x) && Number(x) >= 0 ? Number(x) : null);
  const fk = personalWert(fachkraefte);
  const hk = personalWert(hilfskraefte);
  if (fk === null || hk === null)
    return { urteil: "grau", grund: "ungueltigePersonalzahl", bereich: b, grenze: g,
      text: `${b.name}, ${schicht === "nacht" ? "Nachtschicht" : "Tagschicht"}: `
        + "Ungültige Personalzahl. Nicht bewertbar ist nicht dasselbe wie eingehalten." };

  const pat = Number(patienten) || 0;
  /* Aufgerundet: Ein halber Mensch steht nicht im Dienst. */
  const noetig = pat === 0 ? 0 : Math.ceil(pat / g.patientenJeKraft);
  const gesamt = fk + hk;

  /* Der anrechenbare Hilfskraftanteil ist ein Anteil am Gesamtpersonal.
     Was darüber liegt, zählt für die Untergrenze nicht mit. */
  const hilfskraefteAnrechenbar = Math.min(hk, Math.floor((gesamt * Math.round(g.hilfskraftAnteil * 100)) / 100));
  const angerechnet = fk + hilfskraefteAnrechenbar;

  const erfuellt = angerechnet >= noetig;
  const fehlend = Math.max(0, noetig - angerechnet);

  return {
    urteil: erfuellt ? "gruen" : "rot",
    bereich: b, grenze: g, schicht, datum,
    patienten: pat, noetig, fachkraefte: fk, hilfskraefte: hk,
    hilfskraefteAnrechenbar, angerechnet, fehlend,
    /* Was nicht angerechnet werden konnte — die häufigste Überraschung. */
    hilfskraefteNichtAngerechnet: hk - hilfskraefteAnrechenbar,
    text: erfuellt
      ? `${b.name}, ${schicht === "nacht" ? "Nachtschicht" : "Tagschicht"}: `
        + `${pat} Patienten, ${noetig} Pflegekräfte nötig, ${angerechnet} angerechnet.`
      : `${b.name}, ${schicht === "nacht" ? "Nachtschicht" : "Tagschicht"}: `
        + `${pat} Patienten verlangen ${noetig} Pflegekräfte, angerechnet sind ${angerechnet}. `
        + `Es fehlen ${fehlend}.`
        + (hk > hilfskraefteAnrechenbar
          ? ` ${hk - hilfskraefteAnrechenbar} Hilfskräfte konnten nicht angerechnet werden `
            + `(höchstens ${Math.round(g.hilfskraftAnteil * 100)} Prozent).`
          : ""),
    quelle: `${g.paragraf}, ${g.fassung}`,
  };
}

/** Ein Monat auf einen Blick: wie viele Schichten grün, rot, nicht bewertbar. */
export function monatslage(pruefungen) {
  const aus = { gruen: 0, rot: 0, grau: 0, gesamt: 0, rote: [] };
  for (const p of pruefungen || []) {
    if (!p || typeof p !== "object") continue;
    aus.gesamt++;
    if (p.urteil === "gruen" || p.urteil === "rot" || p.urteil === "grau") aus[p.urteil]++;
    else aus.grau++;
    if (p.urteil === "rot") aus.rote.push(p);
  }
  aus.quote = aus.gesamt ? Math.round(((aus.gruen) / aus.gesamt) * 100) : null;
  return aus;
}
