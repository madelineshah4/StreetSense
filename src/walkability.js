export async function fetchWalkabilityReport(address) {
  const params = new URLSearchParams({ address });
  const response = await fetch(`/api/report?${params}`);

  if (!response.ok) {
    const errorBody = await response.json().catch(() => null);
    throw new Error(errorBody?.error || "The report service is temporarily unavailable.");
  }

  return response.json();
}
