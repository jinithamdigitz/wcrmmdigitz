import type { Deal } from "@/types";
import { isRecord, parseFiniteNumber } from "@/lib/type-guards";

function isDeal(value: unknown): value is Deal {
  return (
    isRecord(value) &&
    typeof value.id === "string" &&
    typeof value.user_id === "string" &&
    typeof value.pipeline_id === "string" &&
    typeof value.stage_id === "string" &&
    (typeof value.contact_id === "string" || value.contact_id === null) &&
    typeof value.title === "string" &&
    typeof value.value === "number" &&
    typeof value.created_at === "string"
  );
}

export function normalizePipelineDeal(value: unknown): Deal | null {
  if (!isRecord(value)) return null;
  const parsedValue = parseFiniteNumber(value.value);
  if (parsedValue === null) return null;

  const normalized = { ...value, value: parsedValue };
  return isDeal(normalized) ? normalized : null;
}
