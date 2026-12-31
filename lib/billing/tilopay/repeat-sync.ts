import { dbFailure } from "./repeat-diagnostics";
import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { getTilopayConfig, getTilopayRemotePlanId } from "./config";
import { repeatHistory, tilopayConsult } from "./client";
import { evaluateTilopayConsult } from "./core";
import { repeatProof } from "./repeat-proof";

// Solo piloto TEST. No crear relaciones con datos de webhooks sin firma.
export async function syncRepeatTest(eventId?: string) {
  if (getTilopayConfig().expectedEnvironment !== "TEST" ||
      getTilopayRemotePlanId("emprende","monthly") !== "9868") return;
  const db = createAdminClient();
  let query = db.from("billing_provider_events").select("id,payload,received_at")
    .eq("provider","tilopay").eq("event_type","webhook_payment")
    .eq("processing_status","received").eq("processing_error","signature_verification_pending")
    .eq("payload->body->>id_plan","9868").eq("payload->reconciliation->>result","succeeded")
    .order("received_at",{ascending:false}).limit(10);
  if (eventId) query = query.eq("id",eventId);
  const {data,error} = await query;
  if (error) throw dbFailure("events",error);
  for (const event of data ?? []) {
    const body = event.payload?.body;
    const email = String(body?.email ?? "").trim().toLowerCase();
    const order = String(body?.orderNumber ?? "");
    if (!email || !/^PFC031966-PRE\d+$/.test(order)) continue;
    const {data: sub,error: subError} = await db.from("billing_subscriptions")
      .select("id,current_period_end,created_at").eq("provider","tilopay")
      .eq("external_subscription_id","plan:9868:" + email).in("status",["active","pending"]).maybeSingle();
    if (subError) throw dbFailure("link",subError);
    if (!sub || Date.parse(sub.created_at)>Date.parse(event.received_at)) continue;
    const start = sub.current_period_end ?? event.received_at;
    if (Math.abs(Date.parse(start)-Date.parse(event.received_at))>86400000) continue;
    // Panamá UTC-5, limitar al último día del mes siguiente.
    const local = new Date(Date.parse(start)-18000000);
    const day = local.getUTCDate();
    local.setUTCDate(1);
    local.setUTCMonth(local.getUTCMonth()+2,0);
    local.setUTCDate(Math.min(day,local.getUTCDate()));
    const end = new Date(local.getTime()+18000000).toISOString();
    const proof = evaluateTilopayConsult({orderNumber:order,amount:3.99,currency:"USD",environment:"TEST"},await tilopayConsult(order));
    if (proof.result !== "succeeded" || !proof.transactionId) continue;
    const [people,payments] = await repeatHistory("9868", email);
    if (!repeatProof(people,payments,email,order,proof.transactionId,local.toISOString().slice(0,10))) continue;
    const result = await db.rpc("credit_tilopay_repeat_test",{p_event:event.id,p_sub:sub.id,
      p_tx:proof.transactionId,p_order:order,p_start:start,p_end:end});
    if (result.error) throw dbFailure("credit",result.error);
  }
}
