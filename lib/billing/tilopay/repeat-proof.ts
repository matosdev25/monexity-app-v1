// El evento solo dispara la consulta. La identidad y referencia deben proceder
// de las dos respuestas autenticadas de Repeat para el mismo plan.
type Row = Record<string, unknown>;
export function repeatMismatch(subscribers: Row[], payments: Row[], email: string,
  order: string, transaction: string, end: string) {
  if (!email || !/^PFC031966-PRE\d+$/.test(order) || !/^[1-9]\d*$/.test(transaction)) return "ORDER";
  const matching = subscribers.filter(s => String(s.email).trim().toLowerCase() === email);
  if (matching.length !== 1) return "SUBSCRIBER_COUNT";
  const s = matching[0];
  if (!/^\d+$/.test(String(s.id)) || !["active","activo"].includes(String(s.status).toLowerCase())
    || String(s.expire).slice(0,10) !== end || Number(s.amount) !== 3.99) return "SUBSCRIBER_DETAILS";
  const rows = payments.filter(p => [order,order.slice("PFC031966-".length),transaction].includes(String(p.reference)));
  if (rows.length !== 1) return "REFERENCE";
  if (String(rows[0].suscriptor_id) !== String(s.id)) return "SUBSCRIBER_ID";
  if (rows[0].currency !== "USD" || Number(rows[0].amount) !== 3.99) return "AMOUNT";
  return null;
}
export function repeatProof(...args: Parameters<typeof repeatMismatch>) {
  return repeatMismatch(...args) === null;
}
