type Row = Record<string, unknown>;
type History = () => Promise<[Row[], Row[]]>;

// La fecha de vencimiento remota puede cambiar tras un rechazo.
// La identidad se prueba con la referencia del período pagado en Monexity.
export async function confirmRepeatPause(email: string, transaction: string,
  history: History, pause: (id: string) => Promise<void>,
  resume?: {end:string; activate:(id:string,date:string)=>Promise<void>}) {
  if (!email || !/^[1-9]\d*$/.test(transaction)) return false;
  async function read() {
    const [people, payments] = await history();
    const person = people[0];
    if (people.length !== 1 || !person || String(person.email).trim().toLowerCase() !== email ||
        !/^[1-9]\d*$/.test(String(person.id)) || Number(person.amount) !== 3.99) return null;
    const matches = payments.filter(p => String(p.reference) === transaction);
    if (matches.length !== 1 || String(matches[0].suscriptor_id) !== String(person.id) ||
        Number(matches[0].amount) !== 3.99 || matches[0].currency !== "USD") return null;
    return {expire:String(person.expire).slice(0,10),id:String(person.id), status:String(person.status).trim().toLowerCase()};
  }
  const before = await read();
  if (!before) return false;
  if (resume) {
    const local = (ms:number) => new Date(ms-18000000).toISOString().slice(0,10);
    const end = Date.parse(resume.end);
    if (!Number.isFinite(end) || local(end) <= local(Date.now())) return false;
    const date = local(end);
    if (before.status === "active") return before.expire === date;
    if (before.status !== "pause by commerce") return false;
    try { await resume.activate(before.id,date); } catch { /* verificar antes de repetir */ }
    const result = await read();
    if (result?.id !== before.id || result.status !== "active") return false;
    if (result.expire === date) return true;
    await pause(before.id);
    return false;
  }
  if (before.status === "pause by commerce") return true;
  if (before.status !== "active") return false;
  // Incluso si la petición agota el tiempo, comprobar el estado antes de repetir.
  try { await pause(before.id); } catch { /* resultado incierto */ }
  const after = await read();
  return after?.id === before.id && after.status === "pause by commerce";
}
