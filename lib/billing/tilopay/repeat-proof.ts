// El evento solo dispara la consulta. La identidad y referencia deben proceder
// de las dos respuestas autenticadas de Repeat para el mismo plan.
type Row = Record<string, unknown>;
export function repeatProof(subscribers: Row[], payments: Row[], email: string,
  order: string, transaction: string, end: string) {
  if (!email || !/^PFC031966-PRE\d+$/.test(order) || !/^\d+$/.test(transaction)) return false;
  const matching = subscribers.filter(s => String(s.email).trim().toLowerCase() === email);
  if (matching.length !== 1) return false;
  const s = matching[0];
  if (!/^\d+$/.test(String(s.id)) || !["active","activo"].includes(String(s.status).toLowerCase())
    || String(s.expire).slice(0,10) !== end || Number(s.amount) !== 3.99) return false;
  const rows = payments.filter(p => [order,order.slice("PFC031966-".length),transaction].includes(String(p.reference)));
  return rows.length === 1 && String(rows[0].suscriptor_id) === String(s.id)
    && rows[0].currency === "USD" && Number(rows[0].amount) === 3.99;
}
