import { isMobileHeader, PARTNER_FIELDS } from "./partnerImport";
import type { ImportDataType, JobState } from "../types/import";

const PRODUCT_FIELDS = ["name", "default_code", "barcode", "categ_id", "list_price", "standard_price", "type", "uom_id", "weight", "description"] as const;

const CONTACT_ALIASES: Record<string, string> = {
  name: "name", ref: "ref", vat: "vat", gstin: "vat", email: "email", phone: "phone",
  street: "street", street2: "street2", city: "city", zip: "zip", pincode: "zip",
  state_code: "state_id", state: "state_id", state_id: "state_id",
  country_code: "country_id", country: "country_id", country_id: "country_id",
  parent_ref: "parent_id", parent_name: "parent_id", parent_id: "parent_id", tags: "category_id", category_id: "category_id",
  company_type: "company_type", partner_role: "partner_role", comment: "comment",
};
const PRODUCT_ALIASES: Record<string, string> = {
  "product name": "name", "item name": "name", sku: "default_code", "sku code": "default_code",
  "internal reference": "default_code", "product code": "default_code", "item code": "default_code",
  ean: "barcode", upc: "barcode", gtin: "barcode", "ean upc": "barcode",
  "product category": "categ_id", "product group": "categ_id",
  "sales price": "list_price", "selling price": "list_price", price: "list_price",
  cost: "standard_price", "cost price": "standard_price", "purchase cost": "standard_price",
  "product type": "type", "stock type": "type", "net weight": "weight",
  "unit of measure": "uom_id", uom: "uom_id", notes: "description", remarks: "description", "internal notes": "description",
};

export type MappingDecision = "manual" | "ignored";
export type MappingStatus = "Auto-matched" | "Needs review" | "Mapped manually" | "Ignored";
export interface MappingDraft {
  jobId: string;
  dataType: string;
  mapping: Record<string, string | null>;
  decisions: Record<string, MappingDecision>;
}

export function targetFields(dataType: string): readonly string[] {
  return dataType === "contacts" ? PARTNER_FIELDS : dataType === "products" ? PRODUCT_FIELDS : [];
}

export function requiredTargets(dataType: string): readonly string[] {
  return dataType === "contacts" ? ["name"] : dataType === "products" ? ["name", "default_code"] : [];
}

function normalize(header: string) {
  return header.trim().toLowerCase().replace(/[\s_\-/()]+/g, " ").trim();
}

export function mappingProblems(headers: string[], mapping: Record<string, string | null>, dataType: string) {
  const allowed = new Set(targetFields(dataType));
  const counts = new Map<string, number>();
  for (const header of headers) {
    const field = mapping[header];
    if (field) counts.set(field, (counts.get(field) ?? 0) + 1);
  }
  return {
    missing: requiredTargets(dataType).filter(field => !counts.has(field)),
    duplicates: Array.from(counts).filter(([, count]) => count > 1).map(([field]) => field),
    invalid: Array.from(counts.keys()).filter(field => !allowed.has(field)),
    duplicateHeaders: headers.filter((header, index) => headers.indexOf(header) !== index),
  };
}

export function autoMapping(headers: string[], dataType: string): Record<string, string | null> {
  const fields = targetFields(dataType);
  const aliases = dataType === "contacts" ? CONTACT_ALIASES : dataType === "products" ? PRODUCT_ALIASES : {};
  const exact = new Map(fields.map(field => [normalize(field), field]));
  const normalizedAliases = new Map(Object.entries(aliases).map(([header, field]) => [normalize(header), field]));
  const candidates = headers.map(header => {
    if (dataType === "contacts" && isMobileHeader(header)) return null;
    const key = normalize(header);
    const field = exact.get(key) ?? normalizedAliases.get(key) ?? null;
    if (dataType === "contacts" && field === "category_id") return null;
    return field && fields.includes(field) ? field : null;
  });
  const counts = new Map<string, number>();
  for (const field of candidates) if (field) counts.set(field, (counts.get(field) ?? 0) + 1);
  return Object.fromEntries(headers.map((header, index) => {
    const field = candidates[index];
    return [header, field && counts.get(field) === 1 ? field : null];
  }));
}

export function initialMapping(job: Pick<JobState, "id" | "data_type" | "headers" | "mapping">): MappingDraft {
  const allowed = new Set(targetFields(job.data_type));
  const mapping = job.mapping.confirmed
    ? Object.fromEntries(job.headers.map(header => {
      const field = job.mapping.suggested_mapping[header];
      return [header, field && allowed.has(field) ? field : null];
    }))
    : autoMapping(job.headers, job.data_type);
  return { jobId: job.id, dataType: job.data_type, mapping, decisions: {} };
}

export function mappingStatus(header: string, draft: MappingDraft, auto: Record<string, string | null>, confirmed: boolean, duplicates: string[]): MappingStatus {
  const field = draft.mapping[header];
  if (field && duplicates.includes(field)) return "Needs review";
  if (draft.decisions[header] === "ignored") return "Ignored";
  if (field && draft.decisions[header] === "manual") return "Mapped manually";
  if (field) return field === auto[header] ? "Auto-matched" : "Mapped manually";
  return confirmed && !draft.decisions[header] ? "Ignored" : "Needs review";
}

export function isKnownDataType(value: string): value is ImportDataType {
  return value === "products" || value === "contacts";
}
