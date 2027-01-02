/* ==========================================================================
   EINSATZANGEBOT — Herkunftsmarke und Verfall (Review W10 H-3, L-24; Entscheidung 4)

   Eine Einsatzanfrage (anfragen[], typ "einsatz") ist für POST /api/einsatz-zusagen nur dann ein Angebot, wenn der
   Server sie beim Anlegen durch eine Sitzung mit plan.edit markiert hat: `angebotVon` (Person der Sitzung) und
   `angebotAm` (Zeit). Die Marke ist ein Serverfeld — vom Client weder setzbar noch änderbar:
   - Ein mitgeschickter Wert zählt nie. Ein bestehendes Angebot behält die gespeicherte Marke, solange Art, Person,
     Tag und Dienst gleich bleiben.
   - Wieder auf „offen“ gesetzt (vorher abgelehnt oder verfallen) gilt es als neu angelegt (Review W10 Low 2).
   - Neu angelegt (oder im Kern geändert) bekommt eine Einsatzanfrage die Marke nur von einer Sitzung mit plan.edit
     (plan.edit.all oder plan.edit.unit); sonst keine.
   Verfall (L-24): Ändert sich die Zelle eines offenen Angebots (abweichungen[person|tag]), verfällt es — Status
   „abgelehnt“, Antwort „Plan geändert“. Gilt für den PUT (rechte.mjs zusammenfuehren), die Sofortänderung und das
   Veröffentlichen.
   ========================================================================== */

export const ANGEBOT_MARKE = Object.freeze(["angebotVon", "angebotAm", "angebotTyp", "angebotDienst", "ketteId", "freigabeRef", "fristBis"]);
const KERN = ["typ", "personId", "von", "bis", "dienstId"];
const istObjekt = (x) => !!x && typeof x === "object" && !Array.isArray(x);
const gleichKern = (a, b) => KERN.every((f) => Object.is(a[f], b[f]));

/** Trägt die Einsatzanfrage die Herkunftsmarke des Servers (menschliches plan.edit oder autorisierter system:ausfallkette-Dienst)? */
export const hatAngebotsmarke = (a) => istObjekt(a) && typeof a.angebotVon === "string" && a.angebotVon !== ""
  && typeof a.angebotAm === "string" && a.angebotAm !== ""
  && (a.angebotTyp === undefined || a.angebotTyp === "person"
    || (a.angebotTyp === "system" && a.angebotDienst === "ausfallkette"
      && typeof a.ketteId === "string" && a.ketteId !== ""
      && typeof a.freigabeRef === "string" && a.freigabeRef !== ""));

/** Ist das Angebot eine systemseitig erzeugte Ausfallketten-Anfrage (keine persönliche Benutzersitzung)? */
export const istSystemAngebot = (a) => hatAngebotsmarke(a) && a.angebotTyp === "system" && a.angebotDienst === "ausfallkette";

/** Erstellt die unveränderliche Server-Herkunftsmarke für ein System-Angebot der Ausfallkette (P0-C § 6.9). */
export const systemAngebotsmarke = ({ ketteId, freigabeRef, am, fristBis }) => ({
  angebotTyp: "system",
  angebotDienst: "ausfallkette",
  angebotVon: "system:ausfallkette",
  angebotAm: am,
  ketteId: String(ketteId),
  freigabeRef: String(freigabeRef),
  ...(fristBis ? { fristBis: String(fristBis) } : {}),
});

/**
 * Marken der Einsatzanfragen nach dem Zusammenführen setzen (rein). `darfAnbieten`: Sitzung mit plan.edit.
 * @param {any} altM gespeicherter Betrieb (oder null) @param {any} neuM zusammengeführter Betrieb
 * @param {{ darfAnbieten: boolean, von: any, am: string }} o
 */
export function angebotsmarken(altM, neuM, { darfAnbieten, von, am }) {
  if (!istObjekt(neuM) || !Array.isArray(neuM.anfragen)) return neuM;
  const alt = new Map((istObjekt(altM) && Array.isArray(altM.anfragen) ? altM.anfragen : []).filter(istObjekt).map((a) => [String(a.id), a]));
  let anders = false;
  const anfragen = neuM.anfragen.map((x) => {
    if (!istObjekt(x)) return x;
    const v = alt.get(String(x.id));
    let marke = null;
    /* Review W10 Low 2: ein abgelehntes oder verfallenes Angebot, das wieder „offen“ wird, ist ein neues Angebot. */
    const wiederOffen = !!v && v.status !== "offen" && x.status === "offen";
    if (v && hatAngebotsmarke(v) && gleichKern(v, x) && !wiederOffen) {
      marke = Object.fromEntries(ANGEBOT_MARKE.filter((f) => v[f] !== undefined).map((f) => [f, v[f]]));
    }
    else if (x.typ === "einsatz" && darfAnbieten && von !== undefined && von !== null && (!v || !gleichKern(v, x) || wiederOffen))
      marke = { angebotVon: String(von), angebotAm: am };
    const ohne = { ...x };
    for (const f of ANGEBOT_MARKE) delete ohne[f];
    const y = marke ? { ...ohne, ...marke } : ohne;
    if (ANGEBOT_MARKE.every((f) => Object.is(x[f], y[f])) && Object.keys(x).length === Object.keys(y).length) return x;
    anders = true;
    return y;
  });
  return anders ? { ...neuM, anfragen } : neuM;
}

/** Offene Angebote, deren Zelle sich geändert hat, verfallen (rein). */
export function angeboteVerfallen(altM, neuM) {
  if (!istObjekt(neuM) || !Array.isArray(neuM.anfragen)) return neuM;
  const vorher = istObjekt(altM) && istObjekt(altM.abweichungen) ? altM.abweichungen : {};
  const nachher = istObjekt(neuM.abweichungen) ? neuM.abweichungen : {};
  let anders = false;
  const anfragen = neuM.anfragen.map((a) => {
    if (!istObjekt(a) || a.typ !== "einsatz" || a.status !== "offen") return a;
    const k = `${a.personId}|${a.von}`;
    if (Object.is(vorher[k], nachher[k])) return a;
    anders = true;
    return { ...a, status: "abgelehnt", antwort: "Plan geändert" };
  });
  return anders ? { ...neuM, anfragen } : neuM;
}
