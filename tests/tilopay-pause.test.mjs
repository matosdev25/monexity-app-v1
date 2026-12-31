import { test } from "node:test";
import assert from "node:assert/strict";
import { confirmRepeatPause } from "../lib/billing/tilopay/repeat-pause.ts";

const email="owner@example.org";
function run(statuses, ref="123", owner=1, timeout=false) {
  let calls=0;
  return confirmRepeatPause(email,ref, async () => [
    [{email,id:1,status:statuses.shift(),amount:"3.99"}],
    [{reference:"123",suscriptor_id:owner,amount:"3.99",currency:"USD"}]
  ],async id => {
    assert.equal(id,"1");
    calls++;
    if(timeout) throw Error("timeout");
  }).then(ok=>[ok,calls]);
}
test("confirma tras releer y permite reintentar sin repetir una pausa",async()=>{
  assert.deepEqual(await run(["Active","Pause By Commerce"]),[true,1]);
  assert.deepEqual(await run(["Pause By Commerce"]),[true,0]);
  assert.deepEqual(await run(["Active","Pause By Commerce"],"123",1,true),[true,1]);
});
test("sin evidencia no confirma ni pausa otra cuenta",async()=>{
  assert.deepEqual(await run(["Active","Active"]),[false,1]);
  assert.deepEqual(await run(["Active"],"0"),[false,0]);
  assert.deepEqual(await run(["Active"],"123",2),[false,0]);
  assert.deepEqual(await run(["Inactive"]),[false,0]);
});

test("reactivación conserva fecha de Panamá y pausa ante una fecha incorrecta",async()=>{
  for(const expire of ["2099-01-29","2098-12-30"]){
    let active=false, paused=false, sent;
    const result=await confirmRepeatPause(email,"123",async()=>[
      [{email,id:1,status:active?"Active":"Pause By Commerce",expire,amount:3.99}],
      [{suscriptor_id:1,reference:"123",amount:3.99,currency:"USD"}]
    ],async()=>{paused=true},{end:"2099-01-30T04:20:49Z",activate:async(id,date)=>{sent=[id,date];active=true}});
    assert.deepEqual(sent,["1","2099-01-29"]);
    assert.equal(result,expire==="2099-01-29");
    assert.equal(paused,!result);
  }
});
