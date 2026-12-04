import * as yup from "yup";

/** Yup schemas. Messages are i18n keys (translated in the field component). Mirrors the API validators. */
export const emailField = yup.string().trim().required("validation.emailRequired").email("validation.email").max(190, "validation.email");
export const phoneField = yup
  .string()
  .trim()
  .required("validation.phoneRequired")
  .test("mx-phone", "validation.phone", (v) => {
    const d = String(v || "").replace(/\D/g, "");
    const local = d.length === 10 ? d : d.length === 12 && d.startsWith("52") ? d.slice(2) : d.length === 13 && d.startsWith("521") ? d.slice(3) : "";
    return /^[1-9]\d{9}$/.test(local);
  });
export const postalCodeField = yup.string().trim().required("validation.required").matches(/^\d{5}$/, "validation.postalCode");
export const rfcField = yup
  .string()
  .trim()
  .uppercase()
  .required("validation.required")
  .matches(/^([A-ZÑ&]{3,4})(\d{2})(0[1-9]|1[0-2])(0[1-9]|[12]\d|3[01])([A-Z\d]{2})([A\d])$/, "validation.rfc");

export const contactSchema = yup.object({
  first_name: yup.string().trim().required("validation.required").max(80),
  last_name: yup.string().trim().required("validation.required").max(80),
  phone: phoneField,
});

export const shippingSchema = yup.object({
  street: yup.string().trim().required("validation.required"),
  ext_number: yup.string().trim().required("validation.required"),
  int_number: yup.string().trim(),
  neighborhood: yup.string().trim().required("validation.required"),
  city: yup.string().trim().required("validation.required"),
  state: yup.string().trim().required("validation.required"),
  postal_code: postalCodeField,
  references: yup.string().trim().max(255),
});

export const invoiceSchema = yup.object({
  rfc: rfcField,
  legal_name: yup.string().trim().required("validation.required"),
  tax_regime: yup.string().required("validation.required"),
  postal_code: postalCodeField,
  cfdi_use: yup.string().required("validation.required"),
});

export const leadSchema = yup.object({ email: emailField, first_name: yup.string().trim().max(80) });

export const contactFormSchema = yup.object({
  name: yup.string().trim().required("validation.required").max(160),
  email: emailField,
  phone: yup.string().trim().max(30),
  topic: yup.string().oneOf(["consulta", "libro", "empresas", "otro"], "validation.topic").required("validation.topic"),
  message: yup.string().trim().required("validation.required").min(10, "validation.messageShort").max(5000),
});

export const corporateCompanySchema = yup.object({
  company: yup.string().trim().required("validation.required").max(160),
  employees_range: yup.string().oneOf(["1-50", "51-200", "201-500", "500+"], "validation.employees").required("validation.employees"),
  city: yup.string().trim().required("validation.required").max(120),
});
export const corporateProgramSchema = yup.object({
  format: yup.string().oneOf(["presencial", "en_linea", "platica", "multisesion"], "validation.format").required("validation.format"),
  topics: yup.array().of(yup.string()).min(1, "validation.topicsRequired"),
  tentative_date: yup.string(),
  message: yup.string().max(3000),
});
export const corporateContactSchema = yup.object({
  contact_name: yup.string().trim().required("validation.required").max(160),
  email: emailField,
  phone: yup.string().trim().max(30),
});

/** SAT catalogs (subset most used by individuals and small businesses). */
export const TAX_REGIMES: Array<[string, string]> = [
  ["601", "601 · General de Ley Personas Morales"],
  ["603", "603 · Personas Morales con Fines no Lucrativos"],
  ["605", "605 · Sueldos y Salarios"],
  ["606", "606 · Arrendamiento"],
  ["608", "608 · Demás ingresos"],
  ["612", "612 · Actividades Empresariales y Profesionales"],
  ["616", "616 · Sin obligaciones fiscales"],
  ["621", "621 · Incorporación Fiscal"],
  ["625", "625 · Plataformas Tecnológicas"],
  ["626", "626 · Régimen Simplificado de Confianza (RESICO)"],
];
export const CFDI_USES: Array<[string, string]> = [
  ["G03", "G03 · Gastos en general"],
  ["D10", "D10 · Pagos por servicios educativos"],
  ["S01", "S01 · Sin efectos fiscales"],
  ["CP01", "CP01 · Pagos"],
];
export const MX_STATES = [
  "Aguascalientes", "Baja California", "Baja California Sur", "Campeche", "Chiapas", "Chihuahua", "Ciudad de México", "Coahuila", "Colima", "Durango", "Estado de México", "Guanajuato", "Guerrero", "Hidalgo", "Jalisco", "Michoacán", "Morelos", "Nayarit", "Nuevo León", "Oaxaca", "Puebla", "Querétaro", "Quintana Roo", "San Luis Potosí", "Sinaloa", "Sonora", "Tabasco", "Tamaulipas", "Tlaxcala", "Veracruz", "Yucatán", "Zacatecas",
];
