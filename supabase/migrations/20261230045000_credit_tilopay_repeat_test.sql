create or replace function public.credit_tilopay_repeat_test(p_event uuid,p_sub uuid,p_tx text,p_order text,p_start timestamptz,p_end timestamptz)
returns text language plpgsql security invoker set search_path=public,pg_temp as $$
declare e billing_provider_events%rowtype; s billing_subscriptions%rowtype; c companies%rowtype; i uuid; r text; t jsonb;
begin
 select * into e from billing_provider_events where id=p_event and provider='tilopay' and event_type='webhook_payment' for update;
 if not found or e.processing_status <> 'received' then return 'skipped'; end if;
 select * into s from billing_subscriptions where id=p_sub and provider='tilopay' and status in ('pending','active') for update;
 if not found then return 'inactive'; end if;
 select * into strict c from companies where id=s.company_id for update;
 t:=e.payload#>'{reconciliation,consult,response,0}';
 if (e.payload#>>'{reconciliation,result}'='succeeded' and t->>'environment'='Test'
 and t->>'id_tilopay'=p_tx and p_tx ~ '^[0-9]+$' and t->>'orderNumber'=p_order and p_order=e.payload#>>'{body,orderNumber}'
 and p_order ~ '^PFC031966-PRE[0-9]+$' and t->>'currency'='USD' and s.currency='USD' and (t->>'amount')::numeric=s.amount
 and s.external_subscription_id='plan:'||(e.payload#>>'{body,id_plan}')||':'||lower(e.payload#>>'{body,email}')
 and s.plan_id='emprende' and s.amount=3.99 and s.billing_cycle='monthly' and e.payload#>>'{body,id_plan}'='9868'
 and p_start between e.received_at-interval '1 day' and e.received_at+interval '5 minutes'
 and p_end=((p_start at time zone 'America/Panama')+interval '1 month') at time zone 'America/Panama'
 and p_end>now() and (c.current_period_ends_at is null or c.current_period_ends_at<=p_start)
 and (e.company_id is null or e.company_id=c.id)) is not true then return 'review'; end if;
 if exists(select 1 from payment_intents where provider='tilopay' and (provider_transaction_id=p_tx or provider_order_id=p_order)) then return 'duplicate'; end if;
 insert into payment_intents(company_id,user_id,plan_id,billing_cycle,exact_amount,currency,provider,provider_order_id,provider_subscription_id,billing_subscription_id,intent_type,status,expires_at,period_start,period_end)
 values(c.id,c.owner_user_id,s.plan_id,s.billing_cycle,s.amount,s.currency,'tilopay',p_order,s.external_subscription_id,s.id,'subscription_payment','pending',now()+interval '1 day',p_start,p_end) returning id into i;
 insert into payment_audit_logs(intent_id,action,to_status,actor_type,metadata) values(i,'created','pending','system',jsonb_build_object('source','repeat_test_reconciliation','event_id',e.id));
 r:=public.confirm_tilopay_payment(i,p_order,'succeeded',p_tx,s.amount,s.currency,e.payload->'reconciliation');
 if r<>'activated' then raise exception 'reconciliation failed %',r; end if;
 update billing_provider_events set processing_status='processed',processed_at=now(),processing_error=null,company_id=c.id,billing_subscription_id=s.id,payment_intent_id=i,attempts=attempts+1 where id=e.id;
 return r;
end $$;
revoke all on function public.credit_tilopay_repeat_test(uuid,uuid,text,text,timestamptz,timestamptz) from public,anon,authenticated;
grant execute on function public.credit_tilopay_repeat_test(uuid,uuid,text,text,timestamptz,timestamptz) to service_role;