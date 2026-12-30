import {test} from "node:test";
import assert from "node:assert/strict";
import {historyRows,describeFailure,dbFailure} from "../../lib/billing/tilopay/repeat-diagnostics";
import {repeatProof,repeatMismatch} from "../../lib/billing/tilopay/repeat-proof";
test("Repeat distinguishes malformed history without exposing payloads",()=>{
  for(const [status,body,reason] of [
    [403,null,"HTTP"],[200,null,"BODY"],[200,{type:400},"TYPE"],
    [200,{type:200,response:[{email:"secret"}]},"SHAPE"],
    [200,{type:200,data:[null]},"SHAPE"]
  ] as const) {
    assert.throws(()=>historyRows("getSuscriptorPayments","data",status,body),e=>{
      const d=describeFailure(e);
      assert.equal(d.reason,reason);
      assert.equal(d.stage,"getSuscriptorPayments");
      assert.ok(!JSON.stringify(d).includes("secret"));
      return true;
    });
  }
  assert.deepEqual(historyRows("getSuscriptorRepeat","suscriptor",200,{type:"200",suscriptor:[]}),[]);
});
test("Repeat classifies network, timeout and database failures",()=>{
  assert.equal(describeFailure(new Error("TILOPAY_TIMEOUT:login")).reason,"TIMEOUT");
  assert.equal(describeFailure(new Error("TILOPAY_REQUEST_FAILED:consult:-:network_error")).stage,"consult");
  assert.equal(dbFailure("credit",{code:"23505"}).details.code,"23505");
  assert.ok(!JSON.stringify(describeFailure(new Error("secret"))).includes("secret"));
});
test("Repeat keeps the same payment checks",()=>{
  const args = [[{email:"test",id:2,status:"Active",expire:"2027-01-29",amount:3.99}],
    [{reference:"PRE123",suscriptor_id:2,currency:"USD",amount:3.99}],"test","PFC031966-PRE123","123","2027-01-29"] as const;
  const check = () => repeatMismatch([...args[0]],[...args[1]],args[2],args[3],args[4],args[5]);
  assert.equal(check(),null);
  assert.equal(repeatProof([...args[0]],[],args[2],args[3],args[4],args[5]),false);
});
