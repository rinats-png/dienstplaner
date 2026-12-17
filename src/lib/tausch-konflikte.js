/* ==========================================================================
   TAUSCHANTRAG: KONFLIKTE FÜR DIE ENTSCHEIDUNG DER PLANUNG

   Die Planung entschied über einen Tausch mit fester Gegenseite, ohne zu sehen, was er für die beiden bedeutet: Das Gesuch aus
   der Tauschbörse zeigte Konflikte (und sperrte harte Schutzbefunde), „Genehmigen“ in den Anträgen nicht. Hier stehen die
   Befunde beider Seiten — wer nach dem Tausch welchen Dienst hat und was dagegen spricht. „Warnen statt sperren“ (E-19):
   Befunde der Stufe Achtung und Recht sind Hinweise; nur ein harter Schutzbefund (sperrt) verhindert die Genehmigung.
   ========================================================================== */
import { hindernisse, schutzSperre, personTag } from "./fachlogik.js";

/**
 * @param {any} m Betrieb
 * @param {any} a Tauschantrag
 * @param {any} [opt] Optionen für hindernisse (z. B. vorgabenBudget)
 * @returns {{ hinweise: Array<{ wer: string, personId: any, dienst: string, texte: string[] }>, sperre: string|null }|null} null: kein Tausch mit
 *   fester Gegenseite oder ein Dienst fehlt
 */
export function tauschKonflikte(m, a, opt) {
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
  for (const [p, da] of seiten) {
    if (!da) continue;
    const texte = hindernisse(m, p, a.von, da, opt);
    if (texte.length) hinweise.push({ wer: name(p), personId: p.id, dienst: da.name, texte });
    const s = schutzSperre(m, p, a.von, da);
    if (s && !sperre) sperre = `${name(p)}: ${s.text}`;
  }
  return { hinweise, sperre };
}

/**
 * Vorwarnung für die Person, die einen Tausch anfragt oder annimmt (Telefon: Rückfrage vor „Anfrage senden“, „Ich übernehme“):
 * dieselben Befunde wie bei der Entscheidung der Planung (tauschKonflikte), ohne etwas zu sperren — gesperrt wird nur
 * serverseitig bzw. bei der Genehmigung. Was bei der anderen Person gegen den Dienst spricht, nennt der Text nur als Regelbefund
 * (Ruhezeit, Arbeitszeit, Qualifikation, Besetzung); der Grund einer Abwesenheit der anderen Person bleibt verborgen (Datenschutz).
 * @param {any} m Betrieb @param {any} a Tauschantrag (Person, Gegenseite, Tag) @param {any} ichId die Person, die die Vorwarnung liest
 * @param {any} [opt] Optionen für hindernisse
 * @returns {{ hinweise: Array<{ wer: string, dienst: string, eigen: boolean, texte: string[] }>, sperre: string|null }|null}
 */
export function tauschVorwarnung(m, a, ichId, opt) {
  const r = tauschKonflikte(m, a, opt);
  if (!r) return null;
  const hinweise = r.hinweise.map((h) => {
    const eigen = String(h.personId) === String(ichId);
    const texte = eigen ? h.texte : h.texte.map((t) => (/^abwesend \(/.test(t) ? "an diesem Tag nicht verfügbar" : t));
    return { wer: h.wer, dienst: h.dienst, eigen, texte: [...new Set(texte)] };
  });
  return { hinweise, sperre: r.sperre };
}
