import { test } from "node:test";
import assert from "node:assert/strict";
import { registrationLink, repeatPilot } from "../../lib/billing/tilopay/repeat-guard";
test("Repeat solo para el negocio autorizado en TEST",()=>{
  process.env.TILOPAY_TEST_COMPANY_ID="test";
  process.env.TILOPAY_EXPECTED_ENV="TEST";
  process.env.TILOPAY_PLAN_ID_EMPRENDE_MONTHLY="9868";
  assert.ok(repeatPilot("test"));
  assert.ok(!repeatPilot("other"));
  process.env.TILOPAY_EXPECTED_ENV="PROD";
  assert.ok(!repeatPilot("test"));
});
test("El alta solo acepta enlaces de registro de Tilopay",()=>{
  const good="https://app.tilopay.com/admin/recurrent/register/test";
  assert.equal(registrationLink(good,null),good);
  assert.equal(registrationLink(good,good),null);
  for(const link of [null,"no-url","https://tilopay.com.invalid/","http://tp.cr/test","https://user@tp.cr/"])
    assert.equal(registrationLink(link,null),null);
});