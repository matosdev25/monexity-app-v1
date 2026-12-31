"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

export function RepeatPanel({companyId, state}:{companyId:string;state:string}) {
  const router = useRouter();
  const [busy,setBusy] = useState(false);
  const [message,setMessage] = useState("");
  async function run(action:"register"|"verify") {
    if (busy) return;
    setBusy(true);
    setMessage("");
    try {
      const res = await fetch("/api/payments/tilopay/recurrent",{
        method:"POST",headers:{"Content-Type":"application/json"},
        body:JSON.stringify({companyId,action,planId:"emprende",billingCycle:"monthly"})
      });
      const data = await res.json();
      if (!res.ok) { setMessage(data.error || "No se pudo consultar Tilopay."); return; }
      if (action === "register" && data.url) { window.location.assign(data.url); return; }
      setMessage(data.pendingReview ? "La renovación sigue sin confirmar. No repitas el pago." : data.verified ? "Tilopay confirmó la suscripción y el pago del período actual." :
        "No pudimos verificar el pago y la suscripción juntos. Si ya pagaste, evita repetir el cobro.");
      router.refresh();
    } catch { setMessage("No se pudo consultar Tilopay. Si ya pagaste, vuelve a verificar."); }
    finally { setBusy(false); }
  }
  return <section className="rounded-2xl border border-cyan-500/30 bg-cyan-500/5 p-5">
    <p className="text-sm font-semibold text-cyan-500">Tilopay · Modo de prueba</p>
    <h2 className="mt-2 font-semibold">Emprende · $3.99 al mes</h2>
    <p className="mt-2 text-sm text-app-muted">{state==="active" ? "Suscripción vinculada en Monexity. Puedes comprobar el pago sin volver a pagar." :
      state==="pending" ? "Registro iniciado. Si ya pagaste, verifica primero la suscripción." :
      "El primer pago y las renovaciones mensuales se simulan con una tarjeta de prueba."}</p>
    <div className="mt-4 flex flex-wrap gap-3">
      {state!=="active" && <button type="button" disabled={busy} onClick={()=>run("register")}
        className="rounded-xl bg-cyan-400 px-4 py-2 text-sm font-semibold text-slate-950 disabled:opacity-50">
        {state==="pending" ? "Continuar registro" : "Suscribirme con tarjeta"}</button>}
      <button type="button" disabled={busy} onClick={()=>run("verify")}
        className="rounded-xl border border-cyan-500/50 px-4 py-2 text-sm font-semibold disabled:opacity-50">
        {busy ? "Consultando…" : "Verificar con Tilopay"}</button>
    </div>
    <p role="status" className="mt-2 text-sm">{message}</p>
  </section>;
}
