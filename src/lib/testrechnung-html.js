/* Browser-Reexport der gemeinsamen, XSS-sicheren Rechnungs-HTML-Quelle. */
export {
  htmlEscape,
  euroFormat,
  testrechnungPositionenNormalisieren,
  testrechnungSummenBerechnen,
  testrechnungHtmlErzeugen,
} from "../../server/lib/testrechnung-html.mjs";
