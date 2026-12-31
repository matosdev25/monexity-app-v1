import { CancelMembershipButton } from "../mi-negocio/cancel-membership-button";
import { repeatNotice } from "@/lib/billing/tilopay/repeat-notice";
import { RepeatPanel } from "./repeat-panel";
import { repeatPilot } from "@/lib/billing/tilopay/repeat-guard";
import { createAdminClient } from "@/lib/supabase/admin";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { PLAN_MAP } from "@/lib/plans/plans";
import { formatShortDate } from "@/lib/date-format";
import { hasValidPaidPeriod, hasValidTrialToday, isTrialEndingToday } from "@/lib/memberships/app-access";
import { PaymentFlow } from "./payment-flow";
import { TilopayReturnStatus } from "./tilopay-return-status";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const metadata = { title: "Plan y facturación — Monexity" };

const STATUS_LABELS: Record<string, string> = {
  trialing:  "Período de prueba",
  active:    "Activo",
  pending:   "Pendiente",
  pending_payment_method: "Pago pendiente",
  paid:      "Pagado",
  failed:    "Fallido",
  cancelled: "Cancelado",
  expired:   "Expirado",
  past_due:  "Vencido",
  inactive:  "Inactivo",
  canceled:  "Cancelado",
};

const PLAN_LABELS: Record<string, string> = {
  emprende: "Emprende",
  control:  "Control",
  equipo:   "Equipo",
};

export default async function BillingPage({
  searchParams,
}: {
  searchParams?: Promise<{ pf?: string; reason?: string; trialPlanUpdated?: string; tilopay?: string; intent?: string }>;
}) {
  const params = searchParams ? await searchParams : {};
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) redirect("/auth/login");

  const cookieStore = await cookies();
  const cookieCompanyId = cookieStore.get("active_company_id")?.value ?? null;
  const membershipQuery = supabase
    .from("memberships")
    .select("company_id, role")
    .eq("user_id", user.id);

  const { data: membership } = await (
    cookieCompanyId
      ? membershipQuery.eq("company_id", cookieCompanyId)
      : membershipQuery.limit(1)
  ).maybeSingle();

  const activeCompanyId = membership?.company_id ?? null;

  if (!activeCompanyId) {
    return (
      <div className="flex h-full items-center justify-center">
        <p className="text-sm text-app-muted">No se encontró empresa activa.</p>
      </div>
    );
  }

  const { data: company } = await supabase
    .from("companies")
    .select(
      "id, name, subscription_status, subscription_plan, subscription_billing_cycle, trial_ends_at, current_period_ends_at"
    )
    .eq("id", activeCompanyId)
    .maybeSingle();

  if (!company) {
    return (
      <div className="flex h-full items-center justify-center">
        <p className="text-sm text-app-muted">Error al cargar datos de facturación.</p>
      </div>
    );
  }

  // Metadata nueva: opcional mientras se aplica la migración de cambios de plan.
  const { data: subscriptionMetadata } = await supabase
    .from("companies")
    .select("scheduled_subscription_plan, scheduled_subscription_billing_cycle, scheduled_subscription_change_at, subscription_cancel_at_period_end")
    .eq("id", activeCompanyId)
    .maybeSingle();

  // Buscar intento activo existente. Si falla, la pantalla sigue cargando sin CTA pendiente.
  const { data: activeIntent } = await supabase
    .from("payment_intents")
    .select("id, status, exact_amount, expires_at, plan_id, billing_cycle, checkout_url")
    .eq("company_id", activeCompanyId)
    .eq("provider", "tilopay")
    .in("status", ["pending", "claimed", "awaiting_verification"])
    // Un pago en verificación sigue visible aunque haya vencido: nunca se abandona.
    .or(`expires_at.gt.${new Date().toISOString()},status.eq.awaiting_verification`)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  const { data: activeIntentMetadata } = activeIntent
    ? await supabase
        .from("payment_intents")
        .select("intent_type")
        .eq("id", activeIntent.id)
        .maybeSingle()
    : { data: null };

  const { data: yappyIntent } = await supabase
    .from("payment_intents")
    .select("id, status, exact_amount, expires_at, plan_id, billing_cycle")
    .eq("company_id", activeCompanyId)
    .eq("provider", "yappy_manual")
    .eq("status", "manual_review")
    .gt("expires_at", new Date().toISOString())
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  const status = company.subscription_status ?? "inactive";
  const planId = company.subscription_plan ?? null;
  const periodEnd = company.current_period_ends_at;
  const trialEnd = company.trial_ends_at;
  const nowTime = new Date().getTime();

  const isActive = status === "active";
  const isPaid = status === "paid";
  const hasPaidAccess = hasValidPaidPeriod(company);
  const paidPeriodExpired = (isActive || isPaid) && !hasPaidAccess;
  const isTrialing = status === "trialing";
  const hasValidTrial = isTrialing && hasValidTrialToday(trialEnd);
  const trialEnded = isTrialing && !hasValidTrial;
  const trialEndsToday = isTrialing && isTrialEndingToday(trialEnd);
  const statusLabel = yappyIntent
    ? "Pago pendiente de confirmación"
    : trialEnded
    ? "Prueba vencida"
    : paidPeriodExpired
    ? STATUS_LABELS.expired
    : STATUS_LABELS[status] ?? status;
  let notice: string | null = null;
  let repeatState = "";
  if (repeatPilot(activeCompanyId) && membership?.role === "owner" && user.email_confirmed_at && user.email) {
    const {data: linked,error} = await createAdminClient().from("billing_subscriptions")
      .select("id,status,external_subscription_id,current_period_end").eq("company_id",activeCompanyId)
      .in("status",["active","past_due","pending","cancel_requested"]).maybeSingle();
    if (!error && linked?.external_subscription_id === "plan:9868:"+user.email.trim().toLowerCase()) {
      if (!subscriptionMetadata?.subscription_cancel_at_period_end && hasPaidAccess && linked.current_period_end && linked.status === "active") {
        notice = await repeatNotice(activeCompanyId,user.email.trim().toLowerCase(),linked.id,linked.current_period_end);
      }
      repeatState = linked.status === "pending" ? "pending" : "active";
    } else if (!error && !linked && !hasPaidAccess && !activeIntent && !yappyIntent) {
      repeatState = "new";
    }
  }
  const needsPayment = !hasPaidAccess && !hasValidTrial;
  const currentPlanName = PLAN_LABELS[planId ?? ""] ?? "seleccionado";
  const updatedTrialPlanName = params.trialPlanUpdated
    ? PLAN_MAP[params.trialPlanUpdated]?.name ?? null
    : null;

  // Verificación Tilopay: al volver del checkout o si hay un pago en verificación.
  const tilopayVerifyIntentId =
    params.tilopay === "return" && UUID_RE.test(params.intent ?? "")
      ? params.intent!
      : activeIntent?.status === "awaiting_verification"
      ? activeIntent.id
      : null;

  const daysLeft = periodEnd
    ? Math.ceil((new Date(periodEnd).getTime() - nowTime) / 86_400_000)
    : null;

  const trialDaysLeft = trialEnd
    ? Math.ceil((new Date(trialEnd).getTime() - nowTime) / 86_400_000)
    : null;

  return (
    <div className="mx-auto w-full max-w-5xl space-y-4 px-1 py-4">
      {/* Header */}
      <div>
        <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-app-soft">
          Facturación
        </p>
        <h1 className="mt-1 text-2xl font-semibold tracking-tight text-app">
          Plan y suscripción
        </h1>
      </div>

      {params.pf === "success" && (
        <div className="rounded-[22px] border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm font-medium text-emerald-700 dark:border-emerald-500/20 dark:bg-emerald-500/10 dark:text-emerald-300">
          Pago confirmado. Tu membresía fue actualizada.
        </div>
      )}

      {params.pf === "error" && params.reason === "payment_in_review" && (
        <div className="rounded-[22px] border border-amber-200 bg-amber-50 px-4 py-3 text-sm font-medium text-amber-700 dark:border-amber-500/20 dark:bg-amber-500/10 dark:text-amber-300">
          Recibimos tu pago, pero tu período ya estaba cubierto. Lo estamos revisando; no vuelvas a pagar, te contactaremos.
        </div>
      )}

      {params.pf === "error" && params.reason !== "payment_in_review" && (
        <div className="rounded-[22px] border border-rose-200 bg-rose-50 px-4 py-3 text-sm font-medium text-rose-700 dark:border-rose-500/20 dark:bg-rose-500/10 dark:text-rose-300">
          No pudimos confirmar el pago automáticamente. Intenta nuevamente o contáctanos.
        </div>
      )}

      {tilopayVerifyIntentId && <TilopayReturnStatus key={tilopayVerifyIntentId} intentId={tilopayVerifyIntentId} />}

      {params.tilopay === "error" && (
        <div className="rounded-[22px] border border-rose-200 bg-rose-50 px-4 py-3 text-sm font-medium text-rose-700 dark:border-rose-500/20 dark:bg-rose-500/10 dark:text-rose-300">
          No pudimos identificar el pago al volver de Tilopay. Si se realizó un cargo, no vuelvas a pagar y contáctanos.
        </div>
      )}

      {updatedTrialPlanName && (
        <div className="rounded-[22px] border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm font-medium leading-6 text-emerald-700 dark:border-emerald-500/20 dark:bg-emerald-500/10 dark:text-emerald-300">
          Tu plan se cambió a {updatedTrialPlanName}. No pagarás nada durante la prueba gratis. Al finalizar el período de prueba, se te facturará el plan {updatedTrialPlanName} si decides continuar.
        </div>
      )}

      {isTrialing && hasValidTrial && trialEnd && (
        <div className="rounded-[22px] border border-sky-200 bg-sky-50 px-4 py-3 text-sm font-medium leading-6 text-sky-700 dark:border-cyan-500/25 dark:bg-cyan-500/10 dark:text-cyan-300">
          {trialEndsToday ? (
            <>
              <p className="font-semibold">Tu prueba gratis termina hoy</p>
              <p className="mt-1 font-normal">
                Hoy finaliza tu periodo de prueba de Monexity. Realiza el pago de tu plan para seguir disfrutando tus beneficios sin interrupciones.
              </p>
            </>
          ) : (
            <>Estás en tu prueba gratis. Al finalizar el {formatShortDate(trialEnd)}, deberás pagar el plan {currentPlanName} para continuar usando Monexity.</>
          )}
        </div>
      )}

      {subscriptionMetadata?.subscription_cancel_at_period_end && (
        <div className="rounded-[22px] border border-rose-200 bg-rose-50 px-4 py-3 text-sm font-medium text-rose-700 dark:border-rose-500/20 dark:bg-rose-500/10 dark:text-rose-300">
          {repeatState === "active" && hasPaidAccess && periodEnd ? <>
            Renovación desactivada. Tienes acceso hasta el {new Date(periodEnd).toLocaleDateString("es-PA",{timeZone:"America/Panama",day:"numeric",month:"long",year:"numeric"})}.
            <CancelMembershipButton companyId={activeCompanyId} end={periodEnd} resume />
          </> : "Tu cancelación está programada para el final del período actual."}
        </div>
      )}

      {yappyIntent && (
        <div className="rounded-[22px] border border-amber-200 bg-amber-50 px-4 py-3 text-sm font-medium leading-6 text-amber-800 dark:border-amber-500/25 dark:bg-amber-500/10 dark:text-amber-200">
          <p>Pago pendiente de confirmación</p>
          <p className="font-normal">Estamos revisando tu pago por Yappy. Te avisaremos cuando sea aprobado.</p>
        </div>
      )}

      {/* Estado actual */}
      <div className="app-card rounded-[24px] border border-app p-5">
        <div className="flex items-start justify-between gap-4">
          <div>
            <p className="text-sm text-app-muted">Estado del plan</p>
            <p className="mt-1 text-lg font-semibold tracking-tight text-app">
              {hasPaidAccess || hasValidTrial
                ? `Plan ${PLAN_LABELS[planId ?? ""] ?? "sin plan"}`
                : "Sin plan activo"}
            </p>
          </div>
          <span
            className={[
              "rounded-full px-3 py-1 text-xs font-semibold",
              hasPaidAccess
                ? "bg-emerald-100 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300"
                : hasValidTrial
                ? "bg-sky-100 text-sky-700 dark:bg-sky-500/15 dark:text-sky-300"
                : "bg-rose-100 text-rose-700 dark:bg-rose-500/15 dark:text-rose-300",
            ].join(" ")}
          >
            {statusLabel}
          </span>
        </div>

        {!subscriptionMetadata?.subscription_cancel_at_period_end && hasPaidAccess && daysLeft !== null && (
          <p className="mt-3 text-sm text-app-muted">
            {daysLeft > 0
              ? `Acceso garantizado por ${daysLeft} día${daysLeft !== 1 ? "s" : ""} más.`
              : "Tu plan venció hoy."}
          </p>
        )}

        {isTrialing && hasValidTrial && trialDaysLeft !== null && (
          <p className="mt-3 text-sm text-app-muted">
            {trialDaysLeft > 0
              ? `Tu período de prueba termina en ${trialDaysLeft} día${trialDaysLeft !== 1 ? "s" : ""}.`
              : "Tu período de prueba termina hoy."}
          </p>
        )}

        {needsPayment && (
          <p className="mt-3 text-sm text-rose-500 dark:text-rose-400">
            Tu acceso está bloqueado. Realiza el pago de tu plan para continuar.
          </p>
        )}
      </div>

      {notice && <p role="status" className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-4">{notice}</p>}
      {repeatState && !subscriptionMetadata?.subscription_cancel_at_period_end && <RepeatPanel companyId={activeCompanyId} state={repeatState} />}
      {repeatState === "active" && !subscriptionMetadata?.subscription_cancel_at_period_end && hasPaidAccess && <CancelMembershipButton companyId={activeCompanyId} end={periodEnd} />}
      {/* Flujo de pago */}
      <PaymentFlow
        companyId={activeCompanyId}
        canManage={String(membership?.role ?? "").toLowerCase() === "owner"}
        currentPlanId={planId}
        currentBillingCycle={company.subscription_billing_cycle as "monthly" | "annual" | null}
        currentStatus={status}
        renewalDate={isTrialing ? trialEnd : periodEnd}
        scheduledChange={
          subscriptionMetadata?.scheduled_subscription_plan && subscriptionMetadata.scheduled_subscription_billing_cycle
            ? {
                planId: subscriptionMetadata.scheduled_subscription_plan,
                billingCycle: subscriptionMetadata.scheduled_subscription_billing_cycle as "monthly" | "annual",
                changeAt: subscriptionMetadata.scheduled_subscription_change_at,
              }
            : null
        }
        existingIntent={
          activeIntent
            ? {
                id:           activeIntent.id,
                status:       activeIntent.status,
                exactAmount:  Number(activeIntent.exact_amount),
                expiresAt:    activeIntent.expires_at,
                planId:       activeIntent.plan_id,
                billingCycle: activeIntent.billing_cycle as "monthly" | "annual",
                intentType:   activeIntentMetadata?.intent_type as "subscription_payment" | "plan_upgrade" | undefined,
                checkoutUrl:  activeIntent.checkout_url,
              }
            : null
        }
        pendingYappyIntent={
          yappyIntent
            ? {
                id: yappyIntent.id,
                status: yappyIntent.status,
                exactAmount: Number(yappyIntent.exact_amount),
                expiresAt: yappyIntent.expires_at,
                planId: yappyIntent.plan_id,
                billingCycle: yappyIntent.billing_cycle as "monthly" | "annual",
              }
            : null
        }
      />
    </div>
  );
}
