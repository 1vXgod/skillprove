import type { CompanyRecord } from "@skillprove/database";
import { companySchema, type Company } from "@skillprove/validation";

/** The company as the API sends it: dates as ISO strings, checked against the response schema. */
export function toCompany(record: CompanyRecord): Company {
  return companySchema.parse({
    ...record,
    verifiedAt: record.verifiedAt?.toISOString() ?? null,
    createdAt: record.createdAt.toISOString(),
    updatedAt: record.updatedAt.toISOString(),
  });
}
