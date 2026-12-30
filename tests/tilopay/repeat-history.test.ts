import { test } from "node:test";
import assert from "node:assert/strict";
import { subscriberHistory } from "../../lib/billing/tilopay/repeat-history";
import { repeatProof } from "../../lib/billing/tilopay/repeat-proof";

const subscriber = {id:12345,email:"Demo@example.org",status:"Active",expire:"2027-01-29",amount:"3.99"};
test("Repeat selects the subscriber before querying and validating the payment", async () => {
  const calls: string[] = [];
  const [people, payments] = await subscriberHistory("9868","demo@example.org",async (path,field,id)=>{
    calls.push([path,field,id].join("/"));
    if (path==="getSuscriptorRepeat") return [{...subscriber,email:"other@example.org",id:44},subscriber];
    return [{suscriptor_id:"12345",reference:"7654321",currency:"USD",amount:"3.99",status:1}];
  });
  assert.deepEqual(calls,["getSuscriptorRepeat/suscriptor/9868","getSuscriptorPayments/data/12345"]);
  const verify = () => repeatProof(people,payments,"demo@example.org","PFC031966-PRE123","7654321","2027-01-29");
  assert.ok(verify());
  payments[0].suscriptor_id=44;
  assert.ok(!verify());
});
test("Repeat never requests payments for missing, ambiguous or invalid subscriber IDs",async()=>{
  for (const rows of [[],[subscriber,subscriber],[{...subscriber,id:"invalid"}],[{...subscriber,email:"other@example.org"}]]) {
    const result=await subscriberHistory("9868","demo@example.org",async path=>{
      assert.equal(path,"getSuscriptorRepeat");
      return rows;
    });
    assert.deepEqual(result,[[],[]]);
  }
});
