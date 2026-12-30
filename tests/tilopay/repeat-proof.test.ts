import assert from "node:assert/strict";
import { test } from "node:test";
import { repeatProof } from "../../lib/billing/tilopay/repeat-proof";
const person={id:123,email:"test@example.org",status:"Active",expire:"2027-01-29",amount:"3.99"};
const row={reference:"PRE123",suscriptor_id:123,currency:"USD",amount:3.99};
const check=(s:typeof person[],p:typeof row[])=>repeatProof(s,p,person.email,"PFC031966-PRE123","456",person.expire);
test("Repeat TEST requires one active subscriber and one matching payment",()=>{
  assert.ok(check([person],[row]));
  assert.ok(!check([person,person],[row]));
  assert.ok(!check([person],[row,row]));
  for(const patch of [{email:"other@example.org"},{expire:"2026-12-29"},{status:"Delete"},{amount:"0"}])
    assert.ok(!check([{...person,...patch}],[row]));
  for(const patch of [{reference:"PRE999"},{currency:"CRC"},{suscriptor_id:1},{amount:0}])
    assert.ok(!check([person],[{...row,...patch}]));
});
