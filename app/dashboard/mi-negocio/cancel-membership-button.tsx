"use client";

import { useId, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { cancelMembership } from "./actions";

export function CancelMembershipButton({companyId,end,resume=false}:{
  companyId:string; end?:string|null; resume?:boolean
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const title = useId();
  const router = useRouter();
  const [busy,start] = useTransition();
  const [error,setError] = useState("");
  const date = end && Number.isFinite(Date.parse(end)) ? new Intl.DateTimeFormat("es-PA",{
    timeZone:"America/Panama",day:"numeric",month:"long",year:"numeric"
  }).format(new Date(end)) : null;
  const label = resume ? "Reactivar suscripción" : "Cancelar suscripción";
  function confirm() {
    if (busy) return;
    setError("");
    start(async()=>{
      try {
        const result = await cancelMembership(companyId,resume?"resume":"cancel",end ?? undefined);
        if (!result.success) { setError(result.error || "No pudimos confirmar el cambio."); return; }
        dialog.current?.close();
        router.push("/dashboard/billing");
        router.refresh();
      } catch { setError("No pudimos confirmar el cambio. Actualiza la página para consultar el estado."); }
    });
  }
  return <div className="mt-4">
    <button type="button" aria-haspopup="dialog" disabled={busy}
      onClick={()=>{setError("");dialog.current?.showModal();}}
      className={"rounded-xl border px-4 py-3 text-sm font-semibold "+(resume
        ? "border-cyan-500/50 bg-cyan-500/10 text-app" : "border-rose-500/40 text-rose-700 dark:text-rose-300")}>
      {label}
    </button>
    <dialog ref={dialog} aria-labelledby={title} onCancel={e=>{if(busy)e.preventDefault();}}
      className="fixed inset-0 m-auto w-[calc(100%-2rem)] max-w-md rounded-3xl border border-slate-200 bg-white p-6 text-slate-900 shadow-2xl backdrop:bg-slate-950/70 backdrop:backdrop-blur-sm dark:border-slate-700 dark:bg-[#10192c] dark:text-white">
      <p className="text-xs font-semibold uppercase tracking-widest text-cyan-700 dark:text-cyan-300">Monexity · Suscripción</p>
      <h2 id={title} className="mt-3 text-xl font-semibold">{resume?"¿Reactivar tu suscripción?":"¿Cancelar tu suscripción?"}</h2>
      <p className="mt-3 text-sm leading-6 text-slate-600 dark:text-slate-300">
        {resume ? <>El plan Emprende volverá a renovarse por <strong>$3.99 al mes</strong> a partir del {date} (Panamá).</>
          : <>Conservarás el acceso hasta {date ? <strong>el {date} (Panamá)</strong> : "el final del período actual"}. Tu plan dejará de renovarse automáticamente. Tu negocio y tu historial se conservarán.</>}
      </p>
      {error && <p role="alert" className="mt-3 text-sm text-rose-700 dark:text-rose-300">{error}</p>}
      <div className="mt-6 grid gap-2">
        <button type="button" disabled={busy} onClick={()=>dialog.current?.close()}
          className="rounded-xl border border-slate-400/40 px-3 py-3 text-sm font-semibold">{resume?"Volver":"Mantener suscripción"}</button>
        <button type="button" disabled={busy} onClick={confirm}
          className={"rounded-xl px-3 py-3 text-sm font-semibold disabled:opacity-60 "+(resume?"bg-cyan-400 text-slate-950":"bg-rose-700 text-white")}>
          {busy?"Confirmando…":label}
        </button>
      </div>
    </dialog>
  </div>;
}
