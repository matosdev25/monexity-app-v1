// Solo códigos locales y metadatos de formato. Nunca registrar el cuerpo ni mensajes externos.
export class RepeatFailure extends Error {
  constructor(stage: string, reason: string, details: Record<string,string|number> = {}) {
    super("REPEAT_FAILURE");
    this.stage = stage;
    this.reason = reason;
    this.details = details;
  }
  readonly stage: string;
  readonly reason: string;
  readonly details: Record<string,string|number>;
}

export function dbFailure(stage: string, error: {code?: string}) {
  const code = error.code ?? "";
  return new RepeatFailure(stage,"DB",{code:/^(?:[A-Z0-9]{5}|PGRST\d{3})$/.test(code)?code:"unknown"});
}

export function historyRows(stage: string, field: string, status: number,
  data: Record<string,unknown> | null) {
  const rows = data?.[field];
  const type = String(data?.type ?? "");
  const shape = ["suscriptor","suscriptores","subscribers","data","response","payments"]
    .filter(key=>Array.isArray(data?.[key])).join(",") || "none";
  const details = {http:status, type:/^\d{1,4}$/.test(type)?type:"unknown", arrays:shape};
  if (status!==200) throw new RepeatFailure(stage,"HTTP",details);
  if (!data || typeof data!=="object") throw new RepeatFailure(stage,"BODY",details);
  if (type!=="200") throw new RepeatFailure(stage,"TYPE",details);
  if (!Array.isArray(rows) || rows.some(r=>!r || typeof r!=="object" || Array.isArray(r)))
    throw new RepeatFailure(stage,"SHAPE",details);
  return rows as Record<string,unknown>[];
}

export function describeFailure(e: unknown) {
  if (e instanceof RepeatFailure) return e;
  if (e instanceof Error) {
    const match = /^TILOPAY_(TIMEOUT|REQUEST_FAILED):(login|consult|recurrentUrl|getSuscriptorRepeat|getSuscriptorPayments)(?::(\d{3}|-):.*)?$/.exec(e.message);
    if (match) return new RepeatFailure(match[2],match[1],{http:match[3] ?? "-"});
  }
  return new RepeatFailure("repeat","UNKNOWN");
}
