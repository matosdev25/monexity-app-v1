import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { repeatPilot } from "./repeat-guard";

// Solo informativo. El aviso sin firma nunca modifica la membresía.
export function renewalNotice(end: string, start: string, received: string, now = Date.now()) {
  const until = Date.parse(end);
  const attempt = Date.parse(received);
  if (!(attempt > Date.parse(start) && attempt <= now && until > now)) return null;
  const date = new Intl.DateTimeFormat("es-PA", {
    timeZone:"America/Panama", day:"numeric", month:"long", year:"numeric"
  }).format(until);
  return "Recibimos un aviso de rechazo pendiente de confirmar. Tu acceso sigue vigente hasta el "
    + date + " (Panamá). No repitas el pago.";
}

export async function repeatNotice(companyId: string, email: string, subId: string, end: string) {
  if (!repeatPilot(companyId) || !email || !subId || !(Date.parse(end)>Date.now())) return null;
  const db = createAdminClient();
  const {data: paid,error} = await db.from("payment_intents").select("period_start")
    .eq("company_id",companyId).eq("billing_subscription_id",subId)
    .eq("provider","tilopay").eq("status","paid").eq("period_end",end).maybeSingle();
  if (error || !paid?.period_start) return null;
  const {data: company} = await db.from("companies").select("tilopay_notice_cutoff")
    .eq("id",companyId).maybeSingle();
  const cutoff = company?.tilopay_notice_cutoff;
  let events = db.from("billing_provider_events").select("received_at")
    .eq("provider","tilopay").eq("event_type","webhook_rejected")
    .eq("processing_status","received").eq("processing_error","signature_verification_pending")
    .eq("payload->body->>id_plan","9868").eq("payload->body->>email",email)
    .eq("payload->body->>amount","3.99").gt("received_at",paid.period_start);
  if (cutoff) events = events.gt("received_at",cutoff);
  const result = await events.order("received_at",{ascending:false}).limit(1).maybeSingle();
  if (result.error || !result.data) return null;
  return renewalNotice(end,paid.period_start,result.data.received_at);
}
