interface EnsureLeadsResponse {
  results?: unknown[];
  failures?: { contactId: string; error: string }[];
  error?: string;
}

export async function ensurePipelineLeads(contactIds: string[]): Promise<void> {
  for (let index = 0; index < contactIds.length; index += 50) {
    const response = await fetch("/api/pipelines/ensure-lead", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "same-origin",
      body: JSON.stringify({ contactIds: contactIds.slice(index, index + 50) }),
    });

    const body: unknown = await response.json().catch(() => null);
    const result =
      typeof body === "object" && body !== null
        ? (body as EnsureLeadsResponse)
        : null;
    if (!response.ok) {
      throw new Error(result?.error || "Failed to add contacts to Pipeline.");
    }

    const failures = Array.isArray(result?.failures) ? result.failures : [];
    if (failures.length > 0) {
      throw new Error(
        `Failed to add ${failures.length} contact(s) to Pipeline.`,
      );
    }
  }
}
