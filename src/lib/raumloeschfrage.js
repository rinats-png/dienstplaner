/* W14: Der Text der Löschbestätigung aus der Vorschau des Servers (GET /api/raum-loeschen-vorschau). Die Art des Raums
   steht in der ersten Zeile; lange Listen werden gekürzt, weil Browser das Eingabefenster abschneiden. */
const ART = {
  demo: "DEMORAUM",
  test: "TESTRAUM (Selbststart)",
  kunde: "ACHTUNG: ECHTER KUNDENRAUM",
};
const ZEILEN = [["personen", "Personen"], ["monatsstaende", "Monatsstände"], ["sicherungen", "Sicherungen"],
  ["zugaenge", "Zugangscodes"], ["mitgliedschaften", "persönliche Zugänge"], ["plaene", "abgelegte Pläne"],
  ["einsatznachweise", "Einsatznachweise"], ["rueckmeldungen", "Rückmeldungen"], ["weitere", "weitere Einträge"]];
const ZEIGEN = 5;
const istEchterTag = (t) => typeof t === "string" && /^\d{4}-\d{2}-\d{2}$/.test(t)
  && !Number.isNaN(Date.parse(`${t}T00:00:00Z`))
  && new Date(`${t}T00:00:00Z`).toISOString().slice(0, 10) === t;

export function loeschFrage(v, bezeichnung, zusatz = "") {
  const betriebe = (v.betriebe || []).slice(0, ZEIGEN)
    .map((b) => `· ${String(b.name || "ohne Namen").slice(0, 60)} (${b.status || "ohne Status"}, ${b.personen} Personen)`);
  const mehr = (v.betriebe || []).length - betriebe.length;
  if (mehr > 0) betriebe.push(`· und ${mehr} weitere Betriebe`);
  const umfang = ZEILEN.filter(([k]) => v.umfang[k] > 0).map(([k, t]) => `${v.umfang[k]} ${t}`);
  const s9 = v.s9Hinweis && typeof v.s9Hinweis === "object" ? v.s9Hinweis : null;
  const vertraegeRoh = s9 && Array.isArray(s9.vertraege)
    ? s9.vertraege.filter((x) => x && typeof x === "object" && !Array.isArray(x))
    : [];
  const vertragZeilen = vertraegeRoh.slice(0, ZEIGEN)
    .map((x) => `· Vertrag ${String(x.mandantId || "—").slice(0, 40)}: ${String(x.status || "unbekannt").slice(0, 24)}${istEchterTag(x.vertragsendeAm) ? ` (Ende: ${x.vertragsendeAm})` : ""}`);
  const mehrVertraege = vertraegeRoh.length - vertragZeilen.length;
  if (mehrVertraege > 0) vertragZeilen.push(`· und ${mehrVertraege} weitere Vertragsstände`);
  return [
    `${ART[v.art] || ART.kunde} — „${bezeichnung}“`,
    v.grund,
    "",
    `Unwiderruflich gelöscht wird der Datenraum ${v.raum}:`,
    ...betriebe,
    umfang.length ? umfang.join(" · ") : "Keine Daten gefunden.",
    "Dazu Sitzungen, Sicherungsschlüssel und technische Vermerke.",
    ...(v.nichtLesbar ? [`${v.nichtLesbar} Einträge waren nicht lesbar; die Zahlen sind unvollständig.`] : []),
    ...vertragZeilen,
    ...(s9 && s9.nichtLesbar > 0 ? [`${s9.nichtLesbar} Vertragsstände waren nicht lesbar.`] : []),
    ...(s9 && s9.hinweis ? [s9.hinweis] : []),
    ...(zusatz ? [zusatz] : []),
    "",
    `Zur Bestätigung eingeben: ${v.bestaetigung}`,
  ].join("\n");
}
