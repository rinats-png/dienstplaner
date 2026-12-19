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

export function loeschFrage(v, bezeichnung, zusatz = "") {
  const betriebe = (v.betriebe || []).slice(0, ZEIGEN)
    .map((b) => `· ${String(b.name || "ohne Namen").slice(0, 60)} (${b.status || "ohne Status"}, ${b.personen} Personen)`);
  const mehr = (v.betriebe || []).length - betriebe.length;
  if (mehr > 0) betriebe.push(`· und ${mehr} weitere Betriebe`);
  const umfang = ZEILEN.filter(([k]) => v.umfang[k] > 0).map(([k, t]) => `${v.umfang[k]} ${t}`);
  return [
    `${ART[v.art] || ART.kunde} — „${bezeichnung}“`,
    v.grund,
    "",
    `Unwiderruflich gelöscht wird der Datenraum ${v.raum}:`,
    ...betriebe,
    umfang.length ? umfang.join(" · ") : "Keine Daten gefunden.",
    "Dazu Sitzungen, Sicherungsschlüssel und technische Vermerke.",
    ...(v.nichtLesbar ? [`${v.nichtLesbar} Einträge waren nicht lesbar; die Zahlen sind unvollständig.`] : []),
    ...(zusatz ? [zusatz] : []),
    "",
    `Zur Bestätigung eingeben: ${v.bestaetigung}`,
  ].join("\n");
}
