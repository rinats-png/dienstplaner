/* ==========================================================================
   TEIL-, MINDEST- UND ZUSATZURLAUB (Betreiberentscheidung 2026-12-12, 19:00, Abschnitt 4)

   §§ 3–6 BUrlG und § 208 SGB IX als reine Rechnung mit Herleitung. Das Ergebnis ist
   ein VORSCHLAG; gespeichert wird nur, was die Leitung ausdrücklich übernimmt.
   - Gesetzlicher Mindesturlaub: 24 Werktage der Sechstagewoche, also 4 Tage je
     Arbeitstag der Woche (§ 3).
   - Voller Anspruch nach sechs Monaten (§ 4); Zwölftel nur in den Fällen des
     § 5 Abs. 1 a–c, je vollem Monat des Arbeitsverhältnisses.
   - Gerundet wird nur gesetzlicher Teilurlaub: ab einem halben Tag aufwärts
     (§ 5 Abs. 2, § 208 Abs. 2); kleinere Bruchteile bleiben stehen.
   - Mehrurlaub (Referenzwert über dem Minimum) getrennt; ohne Vertragsregel wird
     bei Ein- oder Austritt nichts gekürzt und nichts angenommen (null = offen).
   Feldformen an der Person:
     zusatzurlaubSbv: { ab: "JJJJ-MM-TT", bis?: "JJJJ-MM-TT" }   nur Leitung (Art. 9 DSGVO)
     urlaubVorarbeitgeber: { "<Jahr>": Tage }                    nur Leitung
     urlaubsanspruchJahr: { "<Jahr>": Tage }                     übernommen; schreibt nur die Leitung

   Rein: kein Netz, keine Ablage.
   ========================================================================== */
import { urlaubAusFruehererZeit } from "./beschaeftigung.mjs";
export const SBV_FELD = "zusatzurlaubSbv";
export const VORURLAUB_FELD = "urlaubVorarbeitgeber";
export const JAHRESANSPRUCH_FELD = "urlaubsanspruchJahr";
export const URLAUB_UNGUELTIG_CODE = "URLAUBSANGABE_UNGUELTIG";

const TAG_RE = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
const istTag = (s) => {
  if (typeof s !== "string" || !TAG_RE.test(s)) return false;
  const [j, m, t] = s.split("-").map(Number);
  return new Date(Date.UTC(j, m - 1, t)).toISOString().slice(0, 10) === s;
};
const istObjekt = (x) => !!x && typeof x === "object" && !Array.isArray(x);
const iso = (ms) => new Date(ms).toISOString().slice(0, 10);
const runde2 = (x) => Math.round(x * 100) / 100;
const zahl = (x) => String(runde2(x)).replace(".", ",");
const de = (d) => `${d.slice(8, 10)}.${d.slice(5, 7)}.${d.slice(0, 4)}`;

/** Letzter Tag der Frist von k Monaten ab dem Tag s (§§ 187 Abs. 2, 188 Abs. 2 und 3 BGB). @param {string} s @param {number} k */
export function monatsfristEnde(s, k) {
  const [j, m, t] = s.split("-").map(Number);
  const letzter = new Date(Date.UTC(j, m - 1 + k + 1, 0)).getUTCDate();
  return t > letzter ? iso(Date.UTC(j, m - 1 + k, letzter)) : iso(Date.UTC(j, m - 1 + k, t - 1));
}
/** Volle Monate von s bis einschließlich e (0, wenn e vor dem Ende des ersten Monats liegt). */
export function volleMonate(s, e) {
  let k = 0;
  while (k < 1200 && monatsfristEnde(s, k + 1) <= e) k++;
  return k;
}
/** § 5 Abs. 2 BUrlG: ab einem halben Tag aufrunden, sonst den Bruchteil behalten. */
export function teilurlaubRunden(x) {
  return x - Math.floor(x + 1e-9) >= 0.5 - 1e-9 ? Math.ceil(x - 1e-9) : runde2(x);
}

const alsZahl = (x) => {
  if (typeof x === "number") return Number.isFinite(x) ? x : null;
  if (typeof x === "string" && x.trim() !== "") {
    const n = Number(x);
    return Number.isFinite(n) ? n : null;
  }
  return null;
};

/**
 * @param {object} e
 * @param {number} e.jahr
 * @param {string} [e.eintritt]  erster Tag des Arbeitsverhältnisses
 * @param {string|null} [e.austritt]  letzter Tag
 * @param {number|null} e.arbeitstage  Arbeitstage je Woche (über 0 bis 7)
 * @param {number} e.referenz  betrieblicher Jahresurlaub bei Fünftagewoche
 * @param {{ab: string, bis?: string|null}|null} [e.sbv]  Zeitraum der anerkannten Schwerbehinderung
 * @param {number|null} [e.vorurlaub]  vom früheren Arbeitgeber für das Jahr gewährte Tage
 * @param {number|null} [e.mehrurlaub]  von der Leitung nach Vertrag/Tarif angegebener Mehrurlaub für das Jahr
 * @param {string|null} [e.geburtstag]
 */
export function urlaubsBerechnung({ jahr, eintritt, austritt = null, arbeitstage, referenz, sbv = null, vorurlaub = null, mehrurlaub = null, geburtstag = null }) {
  const fehlt = [];
  if (!istTag(eintritt)) fehlt.push("Eintrittsdatum fehlt.");
  const n = alsZahl(arbeitstage);
  if (!(n !== null && n > 0 && n <= 7)) fehlt.push("Arbeitstage je Woche fehlen (Arbeitszeitverteilung hinterlegen oder hier angeben).");
  if (austritt && (!istTag(austritt) || (istTag(eintritt) && austritt < eintritt))) fehlt.push("Austrittsdatum liegt vor dem Eintritt oder ist ungültig.");
  if (fehlt.length) return { fehlt };

  const von = `${jahr}-01-01`, bis = `${jahr}-12-31`;
  const start = eintritt > von ? eintritt : von;
  const ende = austritt && austritt < bis ? austritt : bis;
  const beschaeftigt = start <= ende;
  const wartezeitEnde = monatsfristEnde(eintritt, 6);
  const mindestVoll = runde2(4 * n);
  const schritte = [], hinweise = [];
  schritte.push(`Gesetzlicher Jahresmindesturlaub (§ 3 BUrlG): 24 Werktage × ${zahl(n)} Arbeitstage / 6 = ${zahl(mindestVoll)} Tage.`);

  /* Voll oder Zwölftel (§§ 4, 5 Abs. 1 BUrlG). */
  let voll = false, monate = 0, grund = "";
  if (!beschaeftigt) grund = `Im Jahr ${jahr} besteht kein Arbeitsverhältnis.`;
  else if (austritt && austritt < bis && austritt >= von) {   // Ende zum 31.12. rechnet wie das ganze Jahr (sonst 1.7.–31.12. voll)
    if (wartezeitEnde > austritt) grund = `Ausscheiden am ${de(austritt)} vor erfüllter Wartezeit (sie liefe bis ${de(wartezeitEnde)}): Zwölftel (§ 5 Abs. 1 b).`;
    else if (austritt <= `${jahr}-06-30`) grund = `Ausscheiden am ${de(austritt)} nach erfüllter Wartezeit in der ersten Jahreshälfte: Zwölftel (§ 5 Abs. 1 c).`;
    else { voll = true; grund = `Ausscheiden am ${de(austritt)} nach erfüllter Wartezeit in der zweiten Jahreshälfte: voller Mindesturlaub.`; }
  } else if (wartezeitEnde < bis) {
    voll = true;
    grund = wartezeitEnde < von ? "Wartezeit in einem früheren Jahr erfüllt: voller Mindesturlaub."
      : `Wartezeit endet mit dem ${de(wartezeitEnde)}: voller Mindesturlaub (§ 4).`;
  } else grund = `Wartezeit (bis ${de(wartezeitEnde)}) wird im Jahr ${jahr} nicht so erfüllt, dass der volle Anspruch entsteht: Zwölftel (§ 5 Abs. 1 a).`;
  if (beschaeftigt && !voll) monate = volleMonate(start, ende);
  schritte.push(grund);
  let mindest = !beschaeftigt ? 0 : voll ? mindestVoll : teilurlaubRunden(mindestVoll * monate / 12);
  if (beschaeftigt && !voll)
    schritte.push(`${monate} volle Monate vom ${de(start)} bis ${de(ende)}: ${zahl(mindestVoll)} × ${monate}/12 = ${zahl(mindestVoll * monate / 12)}${mindest !== runde2(mindestVoll * monate / 12) ? `, aufgerundet ${zahl(mindest)} (§ 5 Abs. 2)` : ""} Tage.`);

  /* § 6 Abs. 1: kein doppelter Urlaub. Angerechnet wird, was zusammen mit dem hiesigen Anspruch den Jahresmindesturlaub übersteigt. */
  const vorRoh = alsZahl(vorurlaub);
  const vor = vorRoh !== null && vorRoh > 0 ? vorRoh : 0;
  const anrechnung = runde2(Math.min(mindest, Math.max(0, vor + mindest - mindestVoll)));
  if (vor) {
    schritte.push(`Früherer Arbeitgeber gewährte ${zahl(vor)} Tage (§ 6): angerechnet ${zahl(anrechnung)} Tage, soweit beides zusammen den Jahresmindesturlaub von ${zahl(mindestVoll)} Tagen übersteigt.`);
    if (!voll) hinweise.push("Offene Rechtsfrage: Ob Urlaub des früheren Arbeitgebers auch dann voll auf diesen Teilurlaub angerechnet wird, wenn er andere Monate betrifft, ist nicht entschieden. Gerechnet ist nur die Anrechnung des Überschneidenden — bitte prüfen.");
    if (vor > mindestVoll) hinweise.push("Der frühere Urlaub übersteigt den Mindesturlaub. Eine Anrechnung auf Zusatz- oder Mehrurlaub ist nicht gerechnet — bitte nach Vertrag prüfen.");
  }
  mindest = runde2(mindest - anrechnung);

  /* § 208 SGB IX. */
  const gerechnet = (roh, rund) => (rund === runde2(roh) ? zahl(rund) : `${zahl(roh)}, aufgerundet ${zahl(rund)}`);
  let zusatz = 0;
  if (sbv && istTag(sbv.ab) && beschaeftigt) {
    const sbvBis = istTag(sbv.bis) ? sbv.bis : null;
    const ganzesJahr = sbv.ab <= von && (!sbvBis || sbvBis >= bis);
    if (ganzesJahr) {
      zusatz = voll ? runde2(n) : teilurlaubRunden(n * monate / 12);
      schritte.push(`Zusatzurlaub (§ 208 Abs. 1 SGB IX): ${zahl(n)} Tage je Jahr${voll ? "" : ` × ${monate}/12`} = ${voll ? zahl(zusatz) : gerechnet(n * monate / 12, zusatz)} Tage.`);
    } else {
      const a = sbv.ab > start ? sbv.ab : start;
      const b = sbvBis && sbvBis < ende ? sbvBis : ende;
      const sm = a <= b ? volleMonate(a, b) : 0;
      zusatz = teilurlaubRunden(n * sm / 12);
      schritte.push(`Zusatzurlaub (§ 208 Abs. 2 SGB IX): ${sm} volle Monate mit Schwerbehinderung im Beschäftigungsverhältnis: ${zahl(n)} × ${sm}/12 = ${gerechnet(n * sm / 12, zusatz)} Tage; keine weitere Kürzung.`);
    }
    hinweise.push("Gleichgestellte erhalten keinen Zusatzurlaub (§ 151 Abs. 3 SGB IX). Eine rückwirkende Feststellung (§ 208 Abs. 3) und längerer tariflicher oder betrieblicher Zusatzurlaub sind nicht gerechnet.");
  }

  /* Mehrurlaub getrennt: nur im ungekürzten Jahr vorbelegt. */
  const ref = alsZahl(referenz);
  const mehrVoll = ref !== null ? Math.max(0, runde2(ref * n / 5 - mindestVoll)) : 0;
  const mehrRoh = alsZahl(mehrurlaub);
  const angegeben = mehrRoh !== null && mehrRoh >= 0;
  const gekuerztOffen = !voll || start > von || ende < bis || vor > 0;   // Ein-/Austritt im Jahr oder Vorurlaub
  const mehr = !beschaeftigt ? 0 : angegeben ? runde2(mehrRoh) : mehrVoll === 0 ? 0 : gekuerztOffen ? null : mehrVoll;
  if (ref !== null && ref * n / 5 < mindestVoll) hinweise.push("Der betriebliche Referenzwert liegt unter dem gesetzlichen Mindesturlaub; gerechnet ist das Gesetz.");
  if (beschaeftigt) {
    if (angegeben) schritte.push(`Mehrurlaub nach Angabe der Leitung: ${zahl(mehr)} Tage.`);
    else if (mehr === null) hinweise.push(`Mehrurlaub offen: Bei vollem Jahr wären es ${zahl(mehrVoll)} Tage. Ob er bei Ein- oder Austritt oder wegen früheren Urlaubs gekürzt wird, regeln Vertrag oder Tarif — CENTRIC kennt die Regel nicht. Bitte den Wert angeben.`);
    else schritte.push(`Mehrurlaub: ${zahl(ref ?? 0)} Tage Referenz bei fünf Tagen × ${zahl(n)}/5 − ${zahl(mindestVoll)} = ${zahl(mehr)} Tage.`);
  }

  if (austritt && austritt >= von && austritt <= bis) hinweise.push("Beim Ausscheiden ist eine Bescheinigung über gewährten Urlaub auszustellen (§ 6 Abs. 2 BUrlG). Bereits zu viel gewährter Urlaub wird im Fall § 5 Abs. 1 c nicht zurückgefordert (§ 5 Abs. 3).");
  if (istTag(geburtstag) && `${Number(geburtstag.slice(0, 4)) + 18}${geburtstag.slice(4)}` > von)
    hinweise.push("Zu Jahresbeginn noch nicht 18: Der höhere Jugendurlaub (§ 19 JArbSchG) ist nicht gerechnet.");
  hinweise.push("Nicht berücksichtigt: Kürzungen (z. B. Elternzeit, § 17 BEEG), unbezahlte Freistellung, frühere Beschäftigungen im selben Betrieb, tarifliche Sonderregeln.");

  const gesetzlich = runde2(mindest + zusatz);
  if (beschaeftigt) schritte.push(`Gesetzlich zusammen: ${zahl(gesetzlich)} Tage${mehr === null ? "" : `; mit Mehrurlaub ${zahl(gesetzlich + mehr)} Tage`}.`);
  return { fehlt: null, jahr, voll, monate: voll ? 12 : monate, mindest, anrechnung, zusatz, gesetzlich, mehrVoll, mehr,
    gesamt: mehr === null ? null : runde2(gesetzlich + mehr), schritte, hinweise };
}

/** Der für das Jahr übernommene Anspruch, sonst der hinterlegte; null: keiner. @param {any} p @param {number} jahr */
export function anspruchImJahr(p, jahr) {
  const j = p && istObjekt(p[JAHRESANSPRUCH_FELD]) ? p[JAHRESANSPRUCH_FELD][String(jahr)] : undefined;
  /* Nach einem Wiedereintritt gilt ein übernommener Wert aus der früheren Beschäftigung nicht. */
  if (typeof j === "number" && Number.isFinite(j) && urlaubAusFruehererZeit(p, Number(jahr)).anspruch === null) return j;
  return p && typeof p.urlaubsanspruch === "number" ? p.urlaubsanspruch : null;
}

/* ---------------------------- Wertform (Server) --------------------------- */
function jahresWerteFehler(w, was) {
  if (w === undefined || w === null) return null;
  if (!istObjekt(w)) return `${was}: keine gültige Form.`;
  for (const [k, v] of Object.entries(w))
    if (!/^\d{4}$/.test(k) || typeof v !== "number" || !Number.isFinite(v) || v < 0 || v > 366) return `${was}: je Jahr eine Zahl von 0 bis 366.`;
  return null;
}
function sbvFehler(w) {
  if (w === undefined || w === null) return null;
  if (!istObjekt(w) || Object.keys(w).some((k) => k !== "ab" && k !== "bis") || !istTag(w.ab)) return "Zusatzurlaub: nur „ab“ und „bis“ als Datum.";
  if (w.bis !== undefined && w.bis !== null && (!istTag(w.bis) || w.bis < w.ab)) return "Zusatzurlaub: „bis“ liegt vor „ab“.";
  return null;
}
/** @type {[string, (w: any) => (string | null)][]} */
const FORMEN = [[SBV_FELD, sbvFehler], [VORURLAUB_FELD, (w) => jahresWerteFehler(w, "Urlaub vom früheren Arbeitgeber")],
  [JAHRESANSPRUCH_FELD, (w) => jahresWerteFehler(w, "Urlaubsanspruch je Jahr")]];

/**
 * Wertform an jeder Person: neu gesetzte oder geänderte Werte müssen gültig sein. Gegen einen gespeicherten Stand
 * bleiben außerdem übernommene Ansprüche vergangener Jahre unverändert (heuteJahr). Rein.
 * @param {any} alt @param {any} neu @param {number|null} [heuteJahr] @returns {string | null}
 */
export function urlaubsfelderWertFehler(alt, neu, heuteJahr = null) {
  const liste = (/** @type {any} */ x) => (x && Array.isArray(x.mandanten) ? x.mandanten : []).filter((m) => m && typeof m === "object");
  for (const m of liste(neu)) {
    const altM = liste(alt).find((a) => a.id === m.id);
    const gespeichert = new Map((altM && Array.isArray(altM.personen) ? altM.personen : []).filter(istObjekt).map((p) => [String(p.id), p]));
    for (const p of Array.isArray(m.personen) ? m.personen : []) {
      if (!istObjekt(p)) continue;
      const vorher = gespeichert.get(String(p.id));
      for (const [feld, pruefe] of FORMEN) {
        if (vorher && JSON.stringify(vorher[feld]) === JSON.stringify(p[feld])) continue;
        const f = pruefe(p[feld]);
        if (f) return f;
      }
      if (vorher && heuteJahr) {
        const a = istObjekt(vorher[JAHRESANSPRUCH_FELD]) ? vorher[JAHRESANSPRUCH_FELD] : {};
        const b = istObjekt(p[JAHRESANSPRUCH_FELD]) ? p[JAHRESANSPRUCH_FELD] : {};
        if ([...new Set([...Object.keys(a), ...Object.keys(b)])].some((j) => Number(j) < heuteJahr && a[j] !== b[j]))
          return "Übernommene Urlaubsansprüche vergangener Jahre bleiben unverändert.";
      }
    }
  }
  return null;
}
