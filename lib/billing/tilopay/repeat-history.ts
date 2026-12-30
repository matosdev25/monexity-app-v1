type Row = Record<string, unknown>;
type List = (path: string, field: string, id: string) => Promise<Row[]>;

// Repeat usa el ID del plan para listar y el ID del suscriptor para el historial.
export async function subscriberHistory(planId: string, email: string, list: List): Promise<[Row[], Row[]]> {
  const target = email.trim().toLowerCase();
  if (!target) return [[], []];
  const people = await list("getSuscriptorRepeat", "suscriptor", planId);
  const matches = people.filter(row =>
    typeof row.email === "string" && row.email.trim().toLowerCase() === target
  );
  if (matches.length !== 1) return [[], []];
  const id = matches[0].id;
  if ((typeof id !== "string" && typeof id !== "number") ||
      !/^[1-9]\d*$/.test(String(id)) || !Number.isSafeInteger(Number(id))) return [[], []];
  const payments = await list("getSuscriptorPayments", "data", String(id));
  return [matches, payments];
}
