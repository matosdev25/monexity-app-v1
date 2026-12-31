import { repeatNotice } from "@/lib/billing/tilopay/repeat-notice";
import { dbFailure, describeFailure, RepeatFailure } from "@/lib/billing/tilopay/repeat-diagnostics";
import { repeatPilot } from "@/lib/billing/tilopay/repeat-guard";
import { createAdminClient } from "@/lib/supabase/admin";
import { syncRepeatTest } from "@/lib/billing/tilopay/repeat-sync";
import { repeatHistory } from "@/lib/billing/tilopay/client";
import { repeatMismatch } from "@/lib/billing/tilopay/repeat-proof";
import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { resolveTilopayCharge, TilopayConfigError } from "@/lib/billing/tilopay/core";
import { getTilopayConfig, getTilopayRemotePlanId } from "@/lib/billing/tilopay/config";
import {
  getTilopayRecurrentRegistration,

  TilopayExistingSubscriptionError,
} from "@/lib/billing/tilopay/service";

// URL de registro/renovación de cobro recurrente (POST /api/v1/recurrentUrl).
export async function POST(req: NextRequest) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return NextResponse.json({ error: "No autenticado" }, { status: 401 });
  }

  const body = await req.json().catch(() => null);
  const companyId = String(body?.companyId ?? "").trim();
  const charge = resolveTilopayCharge(String(body?.planId ?? ""), String(body?.billingCycle ?? ""));
  if (!companyId || !charge) {
    return NextResponse.json({ error: "Faltan parámetros válidos" }, { status: 400 });
  }

  const { data: membership } = await supabase
    .from("memberships")
    .select("role")
    .eq("company_id", companyId)
    .eq("user_id", user.id)
    .maybeSingle();

  if (String(membership?.role ?? "").toLowerCase() !== "owner") {
    return NextResponse.json({ error: "Sin acceso" }, { status: 403 });
  }

  try {
    getTilopayConfig();
    getTilopayRemotePlanId(charge.plan.id, charge.billingCycle);
  } catch (error) {
    if (error instanceof TilopayConfigError) {
      console.error("Tilopay recurring configuration missing", { message: error.message });
      return NextResponse.json({ error: "El cobro recurrente aún no está disponible." }, { status: 503 });
    }
    throw error;
  }

  if (!repeatPilot(companyId) || !user.email || !user.email_confirmed_at ||
      charge.plan.id !== "emprende" || charge.billingCycle !== "monthly" || charge.amount !== 3.99) {
    return NextResponse.json({error:"Registro de prueba no disponible."},{status:403});
  }

  try {
    const db = createAdminClient();
    const {data: company,error} = await db.from("companies").select("current_period_ends_at,is_blocked")
      .eq("id",companyId).eq("owner_user_id",user.id).single();
    if (error) throw dbFailure("company",error);
    if (!company || company.is_blocked) return NextResponse.json({error:"Sin acceso."},{status:403});
    const email = user.email.trim().toLowerCase();
    if (body.action === "verify") {
      await syncRepeatTest();
      const {data: sub,error: subError} = await db.from("billing_subscriptions").select("id,current_period_end")
        .eq("company_id",companyId).eq("provider","tilopay").eq("status","active")
        .eq("external_subscription_id","plan:9868:"+email).maybeSingle();
      if (subError) throw dbFailure("subscription",subError);
      if (!sub?.current_period_end) throw new RepeatFailure("subscription","PENDING");
      const {data: payment,error: paymentError} = await db.from("payment_intents").select("provider_order_id,provider_transaction_id")
        .eq("billing_subscription_id",sub.id).eq("provider","tilopay").eq("status","paid")
        .eq("period_end",sub.current_period_end).maybeSingle();
      if (paymentError) throw dbFailure("payment",paymentError);
      if (!payment) throw new RepeatFailure("payment","PENDING");
      const [people, payments] = await repeatHistory("9868", email);
      const end = new Date(Date.parse(sub.current_period_end)-18000000).toISOString().slice(0,10);
      const mismatch = repeatMismatch(people,payments,email,payment.provider_order_id,
        payment.provider_transaction_id,end);
      if (mismatch === "SUBSCRIBER_DETAILS") {
        const notice = await repeatNotice(companyId,email,sub.id,sub.current_period_end);
        if (notice) return NextResponse.json({verified:false,pendingReview:true});
      }
      if (mismatch) throw new RepeatFailure("match",mismatch);
      return NextResponse.json({verified:true});
    }
    if (body.action !== "register" || Date.parse(company.current_period_ends_at ?? "") > Date.now()) {
      return NextResponse.json({error:"Revisa tu membresía actual antes de suscribirte."},{status:409});
    }
    const pending = await db.from("payment_intents").select("id").eq("company_id",companyId)
      .in("status",["pending","claimed","awaiting_verification","manual_review"]).limit(1);
    if (pending.error) throw dbFailure("pending",pending.error);
    if (pending.data?.length) return NextResponse.json({error:"Hay un pago pendiente de revisión."},{status:409});
    const registration = await getTilopayRecurrentRegistration({
      companyId,
      planId: charge.plan.id,
      billingCycle: charge.billingCycle,
      amount: charge.amount,
      email: user.email,
    });
    return NextResponse.json({ url: registration.url });
  } catch (error) {
    if (error instanceof TilopayExistingSubscriptionError) {
      return NextResponse.json(
        { error: "No se abrió otro cobro. Verifica tu suscripción en Tilopay." },
        { status: 409 }
      );
    }
    const {stage,reason,details} = describeFailure(error);
    const reference = crypto.randomUUID().slice(0,8);
    console.error("Tilopay Repeat", {reference, action:body.action==="verify"?"verify":"register", stage, reason, ...details});
    const labels: Record<string,string> = {
      getSuscriptorRepeat:"No pudimos consultar los suscriptores de Tilopay.",
      getSuscriptorPayments:"No pudimos consultar los pagos de Tilopay.",
      login:"No pudimos autenticar la conexión con Tilopay.",
      consult:"No pudimos confirmar la transacción con Tilopay.",
      match:"El historial de Tilopay y la membresía no coinciden.",
      subscription:"No pudimos confirmar la suscripción en Monexity.",
      payment:"No pudimos confirmar el pago en Monexity.",
      recurrentUrl:"No pudimos obtener el enlace de registro."
    };
    const message = reason==="DB" ? "No pudimos consultar los registros de Monexity." :
      labels[stage] ?? "No se pudo completar la verificación.";
    return NextResponse.json({error: message+" No repitas el pago. Ref. "+reference},
      {status:reason==="DB"?500:reason==="PENDING"||stage==="match"?409:502});
  }
}
