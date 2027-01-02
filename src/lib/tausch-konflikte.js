/* ==========================================================================
   TAUSCHANTRAG: KONFLIKTE FÜR DIE ENTSCHEIDUNG DER PLANUNG

   Die Planung entschied über einen Tausch mit fester Gegenseite, ohne zu sehen, was er für die beiden bedeutet: Das Gesuch aus
   der Tauschbörse zeigte Konflikte (und sperrte harte Schutzbefunde), „Genehmigen“ in den Anträgen nicht. Hier stehen die
   Befunde beider Seiten — wer nach dem Tausch welchen Dienst hat und was dagegen spricht. „Warnen statt sperren“ (E-19):
   Befunde der Stufe Achtung und Recht sind Hinweise; nur ein harter Schutzbefund (sperrt) verhindert die Genehmigung.
   ========================================================================== */
import { hindernisBefunde, schutzSperre, personTag } from "./fachlogik.js";
import { stufeRang } from "../warnstufen.js";

const FREMDE_SPERRE_TEXT = "Die Gegenseite darf diesen Dienst aus Schutz- oder Einsatzgründen nicht übernehmen";
const FREMDE_UNBEKANNT_TEXT = "Einsatzhindernis (nicht näher benannt)";
const FREMD_NICHT_VERFUEGBAR_REGELN = new Set(["abwesend", "verfuegbarkeit", "teilzeit"]);
const FREMD_OFFENE_REGELN = new Set([
  "ruhezeitGesetz", "ruhezeitAbs2", "ruhezeitAbs2Ausgleich",
  "ruhezeitBetrieb", "ruhezeitGeteilt", "ruhezeitGeteiltBetrieb",
  "tagesgrenze", "folge",
]);
const SCHUTZ_REGELN = new Set([
  "bestand", "schutz", "schutzWeich", "schutzOffen", "schutzHinweis",
  "keineNacht", "keinAlleindienst", "maxDiensteWoche", "maxDiensteWocheBetrieb",
]);
const EIGNUNG_REGELN = new Set(["qualifikationGesetzlich", "qualifikationBetrieblich", "bewachungNachweis", "kompetenz"]);
const SCHUTZ_TEXT_RE = /MuSchG|Mutterschutz|schwanger|JArbSchG|Jugendlich|SGB\s*IX|Schwerbehind|Einsatzeinschränkung|Schutzvorschrift|Schutz-|nicht im Bestand|darf nicht allein|keine Nacht|Nachteinsatz|Kein Nachtdienst|Einwilligung|Wochenstundengrenze|bereits\s+\d+\s+von\s+\d+\s+Diensten/i;
const EIGNUNG_TEXT_RE = /Qualifikation|Einweisung am Gerät|Bewachungsaufgabe|§\s*34a|MPBetreibV|BetrSichV/i;

/** Fail-closed-Maskierung eines fremden Regelbefunds (Allowlist). */
export function fremderHinweisText(b) {
  const t = b && typeof b.text === "string" ? b.text : "";
  const regel = b && typeof b.regel === "string" ? b.regel : "";
  const art = b && typeof b.art === "string" ? b.art : "";
  if (FREMD_NICHT_VERFUEGBAR_REGELN.has(regel) || art === "abwesend" || /^abwesend \(/i.test(t)) {
    return "an diesem Tag nicht verfügbar";
  }
  if (SCHUTZ_REGELN.has(regel) || art === "schutz" || art === "bestand" || SCHUTZ_TEXT_RE.test(t)) {
    return "Einsatzhindernis (Schutz- oder Einsatzregel)";
  }
  if (EIGNUNG_REGELN.has(regel) || art === "kompetenz" || EIGNUNG_TEXT_RE.test(t)) {
    return "Einsatzhindernis (Qualifikation oder Nachweis)";
  }
  if (FREMD_OFFENE_REGELN.has(regel)) {
    return t;
  }
  return FREMDE_UNBEKANNT_TEXT;
}

function tauschKonflikteIntern(m, a, opt) {
  if (!a || a.typ !== "tausch" || a.partnerId === null || a.partnerId === undefined || a.partnerId === "") return null;
  const pA = (m.personen || []).find((x) => String(x.id) === String(a.personId));
  const pB = (m.personen || []).find((x) => String(x.id) === String(a.partnerId));
  if (!pA || !pB) return null;
  const dienst = (p) => (m.dienstarten || []).find((x) => x.id === personTag(m, p, a.von).dienstId) || null;
  const dA = dienst(pA), dB = dienst(pB);
  const name = (p) => `${p.vorname} ${p.nachname}`.trim();
  /* A übernimmt den Dienst von B und umgekehrt. Ein freier Tag ist kein Dienst und bringt keinen Befund. */
  const seiten = [[pA, dB], [pB, dA]];
  const hinweise = [];
  let sperre = null;
  let sperrePersonId = null;
  for (const [p, da] of seiten) {
    if (!da) continue;
    const befunde = hindernisBefunde(m, p, a.von, da, opt).filter((b) => stufeRang(b.stufe) >= 2);
    if (befunde.length) hinweise.push({ wer: name(p), personId: p.id, dienst: da.name, texte: befunde.map((b) => b.text), befunde });
    const s = schutzSperre(m, p, a.von, da);
    if (s && !sperre) {
      sperre = `${name(p)}: ${s.text}`;
      sperrePersonId = p.id;
    }
  }
  return { hinweise, sperre, sperrePersonId };
}

/**
 * @param {any} m Betrieb
 * @param {any} a Tauschantrag
 * @param {any} [opt] Optionen für hindernisse (z. B. vorgabenBudget)
 * @returns {{ hinweise: Array<{ wer: string, personId: any, dienst: string, texte: string[] }>, sperre: string|null }|null} null: kein Tausch mit
 *   fester Gegenseite oder ein Dienst fehlt
 */
export function tauschKonflikte(m, a, opt) {
  const r = tauschKonflikteIntern(m, a, opt);
  if (!r) return null;
  return {
    hinweise: r.hinweise.map(({ wer, personId, dienst, texte }) => ({ wer, personId, dienst, texte })),
    sperre: r.sperre,
  };
}

/**
 * Vorwarnung für die Person, die einen Tausch anfragt oder annimmt (Telefon: Rückfrage vor „Anfrage senden“, „Ich übernehme“):
 * dieselben Befunde wie bei der Entscheidung der Planung (tauschKonflikte), ohne etwas zu sperren — gesperrt wird nur
 * serverseitig bzw. bei der Genehmigung. Bei der anderen Person werden Abwesenheitsgrund, Schutz-/Einsatzgründe und
 * Qualifikations-/Nachweisdetails neutralisiert (Datenschutz).
 * @param {any} m Betrieb @param {any} a Tauschantrag (Person, Gegenseite, Tag) @param {any} ichId die Person, die die Vorwarnung liest
 * @param {any} [opt] Optionen für hindernisse
 * @returns {{ hinweise: Array<{ wer: string, dienst: string, eigen: boolean, texte: string[] }>, sperre: string|null }|null}
 */
export function tauschVorwarnung(m, a, ichId, opt) {
  const r = tauschKonflikteIntern(m, a, opt);
  if (!r) return null;
  const hinweise = r.hinweise.map((h) => {
    const eigen = String(h.personId) === String(ichId);
    const texte = eigen ? h.texte : h.befunde.map(fremderHinweisText);
    return { wer: h.wer, dienst: h.dienst, eigen, texte: [...new Set(texte)] };
  });
  const sperre = r.sperre && String(r.sperrePersonId) !== String(ichId) ? FREMDE_SPERRE_TEXT : r.sperre;
  return { hinweise, sperre };
}
