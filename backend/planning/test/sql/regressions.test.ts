import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import knex from "knex";
import type { Knex } from "knex";
import { readDatabaseConfig } from "../../../config.ts";
import { createApp } from "../../src/app.ts";
import { createDevelopmentApi } from "../../dev/recipe-api.ts";
import { createDemoFoodCatalog, demoFoodIds, demoUsers } from "../../dev/recipe-catalog.ts";
import { RecipeRepository } from "../../src/modules/recipes/recipe-repository.ts";
import { RecipeService } from "../../src/modules/recipes/recipe-service.ts";
import { validate, createInput, updateInput } from "../../src/modules/recipes/recipe-input.ts";
import { createMemberCModule } from "../../src/integration/member-c.ts";
import { demoGoals } from "../../dev/plan-fixtures.ts";

test("runtime regressions: transaction source, archived purchase, decimal payloads and D reader", async (t) => {
  const config = readDatabaseConfig(process.env);
  if (process.env.NODE_ENV !== "test" || !/^NutriMateTest(?:_[a-zA-Z0-9]+)*$/.test(config.connection.database)) throw new Error("Dedicated test DB required.");
  const db = knex(config);
  const migrations = { directory: fileURLToPath(new URL("../../../db/migrations/", import.meta.url)), loadExtensions: [".ts"], tableName: "knex_migrations_regression" };
  assert.equal(await db.schema.hasTable("Recipes"), false);
  await db.migrate.latest(migrations);
  const server = createApp(() => db.raw("SELECT 1"), createDevelopmentApi(db)).listen(0, "127.0.0.1");
  await once(server,"listening");
  const address = server.address(); assert.ok(address && typeof address !== "string");
  let cookie = "";
  const call = (path: string, method = "GET", data?: unknown) => fetch(`http://127.0.0.1:${address.port}/api/v1${path}`, {
    method, headers: { cookie, ...(data === undefined ? {} : {"content-type":"application/json"}) }, body: data === undefined ? undefined : JSON.stringify(data),
  });
  async function json(path: string, method = "GET", data?: unknown, status = 200) {
    const response = await call(path,method,data); const body = await response.json();
    assert.equal(response.status,status,JSON.stringify(body)); return body;
  }
  const input = { title:"Regression rice", servings:"1", mealTypes:[], ingredients:[{foodId:demoFoodIds.rice,amount:"100",unit:"g"}] };
  try {
    const login = await call("/dev/session","POST",{account:"demo1"}); cookie = login.headers.get("set-cookie")!.split(";")[0];
    await t.test("R02 source reads share the C write transaction and retain source locks until commit", async () => {
      await db.schema.createTable("CRegressionSourceLocks", table=>{table.uuid("id").primary();table.integer("revision").notNullable();});
      await db("CRegressionSourceLocks").insert({id:demoFoodIds.rice,revision:1});
      const base = createDemoFoodCatalog();
      let competing: Promise<unknown> | undefined;
      let finished = false;
      let probe = true;
      const service = new RecipeService(new RecipeRepository(db), {
        ...base,
        async get(userId: string, foodId: string, trx?: Knex.Transaction) {
          assert.ok(trx?.isTransaction,"FoodReader.get must receive the active C write transaction");
          const row = await trx("CRegressionSourceLocks").where({id:foodId}).forShare().first<{revision:number}>();
          if (probe) {
            competing = db("CRegressionSourceLocks").where({id:foodId}).update({revision:2}).then(()=>{finished=true;});
            await new Promise(resolve=>setTimeout(resolve,100));
            assert.equal(finished,false,"source writer must wait until recipe commit");
          }
          const food = await base.get(userId,foodId); return food && {...food,dataRevision:row!.revision};
        },
      });
      try {
        const saved = await service.create(demoUsers.demo1,validate(createInput,{...input,state:"ACTIVE",requestId:randomUUID()}));
        await competing; assert.equal(finished,true);
        assert.equal(saved.published!.ingredients[0].foodSnapshot.dataRevision,1);
        probe = false;
        const updated = await service.update(demoUsers.demo1,saved.id,validate(updateInput,{...input,state:"ACTIVE",expectedRevision:saved.revision}));
        assert.equal(updated.published!.ingredients[0].foodSnapshot.dataRevision,2);
      } finally {await competing; await db.schema.dropTable("CRegressionSourceLocks");}
    });
    await t.test("R03 archive retains purchase state, quantity and contributions; restoration still needs review", async () => {
      const recipe = await json("/recipes","POST",{...input,state:"ACTIVE",requestId:randomUUID()},201);
      const created = await json("/weekly-plans","POST",{weekStart:"2027-01-04",requestId:randomUUID(),items:[{date:"2027-01-04",mealType:"LUNCH",recipeVersionId:recipe.published.id,portions:"1"}]},201);
      const path = `/weekly-plans/${created.plan.id}/shopping-list`;
      let list = await json(path+"/refresh","POST",{expectedPlanRevision:1}); const id = list.items[0].id;
      await json(`/shopping-items/${id}`,"PATCH",{expectedListRevision:list.revision,status:"PURCHASED"});
      await json(`/plan-items/${created.items[0].id}?expectedPlanRevision=1`,"DELETE");
      list = await json(path+"/refresh","POST",{expectedPlanRevision:2});
      const archived = list.items[0]; assert.equal(archived.status,"ARCHIVED");
      assert.equal(archived.archivedSnapshot?.status,"PURCHASED");
      assert.equal(archived.archivedSnapshot.purchaseQty,"100.000000");
      assert.equal(archived.archivedSnapshot.contributions[0].planItemId,created.items[0].id);
      const unchanged = await json(path+"/refresh","POST",{expectedPlanRevision:2}); assert.deepEqual(unchanged,list);
      await json(`/weekly-plans/${created.plan.id}/items`,"POST",{date:"2027-01-04",mealType:"LUNCH",recipeVersionId:recipe.published.id,portions:"1",expectedPlanRevision:2,requestId:randomUUID()},201);
      const restored = await json(path+"/refresh","POST",{expectedPlanRevision:3}); assert.equal(restored.items[0].status,"NEEDS_REVIEW");
    });
    await t.test("R07 numeric decimals fail 422 and equivalent string decimals succeed", async () => {
      const recipe = await json("/recipes","POST",{...input,state:"ACTIVE",requestId:randomUUID()},201);
      const item = {date:"2027-01-11",mealType:"LUNCH",recipeVersionId:recipe.published.id,portions:"1"};
      const created = await json("/weekly-plans","POST",{weekStart:item.date,requestId:randomUUID(),items:[item]},201);
      await json(`/plan-items/${created.items[0].id}`,"PATCH",{expectedPlanRevision:1,recipeVersionId:item.recipeVersionId,portions:2},422);
      await json(`/plan-items/${created.items[0].id}`,"PATCH",{expectedPlanRevision:1,recipeVersionId:item.recipeVersionId,portions:"2.000000"});
      const list = await json(`/weekly-plans/${created.plan.id}/shopping-list/refresh`,"POST",{expectedPlanRevision:2});
      await json(`/shopping-items/${list.items[0].id}`,"PATCH",{expectedListRevision:list.revision,overrideQty:5},422);
      const result = await json(`/shopping-items/${list.items[0].id}`,"PATCH",{expectedListRevision:list.revision,overrideQty:"5.000000"});
      assert.equal(result.overrideQty,"5.000000"); assert.equal(typeof result.computedQty,"string");
    });
    await t.test("R06 internal readPlan has the documented nested plan and separate historical revision", async () => {
      const member = createMemberCModule(db,{authenticate:(_req,_res,next)=>next(),protectWrite:(_req,_res,next)=>next(),foods:createDemoFoodCatalog(),goals:demoGoals,
        meals:{async readConfirmed(){return[];}}, mealDrafts:{async createFromPlan(){throw new Error("unused");}}});
      const current = await member.readers.readPlan(demoUsers.demo1,"2027-01-11");
      assert.equal(current.plan?.revision,2); assert.equal(current.revision,2);
      const old = await member.readers.readPlan(demoUsers.demo1,"2027-01-11",1);
      assert.equal(old.plan?.revision,2); assert.equal(old.revision,1); assert.equal(old.historical,true);
      assert.equal(old.items[0].portions,"1.000000");
      assert.equal((current as unknown as {planId?:string}).planId,undefined);
      const empty = await member.readers.readPlan(demoUsers.demo1,"2027-02-01"); assert.equal(empty.plan,null); assert.equal(empty.revision,null);
    });
  } finally {
    await new Promise<void>((resolve,reject)=>server.close(error=>error?reject(error):resolve()));
    await db.migrate.rollback(migrations); await db.destroy();
  }
});
