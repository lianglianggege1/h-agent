import { test } from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { openLibrary, ownerFor } from "../../src/library.ts";
function database(t) {
  const sql = new DatabaseSync(":memory:");
  t.after(() => sql.close());
  sql.exec(`
 CREATE TABLE resources(id TEXT PRIMARY KEY,kind TEXT,title TEXT,body TEXT,enabled INTEGER);
 CREATE TABLE sessions(id TEXT PRIMARY KEY, mode TEXT);
 CREATE TABLE session_agents(sid TEXT PRIMARY KEY,promptId TEXT);
 CREATE TABLE messages(id TEXT PRIMARY KEY,sid TEXT,state TEXT,status TEXT,proposal TEXT);
 INSERT INTO sessions VALUES('a','chat'),('b','team'),('c','chat'),('d','chat');
 INSERT INTO session_agents VALUES('c','alpha'),('d','beta');`);
  return {
    execSync: (s) => sql.exec(s),
    runSync: (s, ...params) => sql.prepare(s).run(...params),
    getFirstSync: (s, ...params) => sql.prepare(s).get(...params),
    getAllSync: (s, ...params) => sql.prepare(s).all(...params),
    withTransactionSync: (fn) => {
      sql.exec("BEGIN");
      try {
        fn();
        sql.exec("COMMIT");
      } catch (e) {
        sql.exec("ROLLBACK");
        throw e;
      }
    },
  };
}
test("approval snapshots the originating agent, including personal prompts, and rejects stale edits", (t) => {
  const db = database(t),
    lib = openLibrary(db);
  const original = lib.memory("chat");
  for (const id of ["a", "b", "c", "d"]) {
    db.runSync(
      "INSERT INTO messages VALUES(?,?,'pending','done',?)",
      id,
      id,
      id,
    );
    lib.approve(id, true);
    lib.approve(id, true);
  }
  assert.equal(lib.visible("chat"), "- a");
  assert.equal(lib.visible("team"), "- b");
  assert.equal(lib.visible(ownerFor("chat", "alpha")), "- c");
  assert.equal(lib.visible(ownerFor("chat", "beta")), "- d");
  assert.equal(lib.visible("expert:technical"), "");
  assert.throws(
    () => lib.saveMemory({ ...original, body: "overwrite" }),
    /更新/,
  );
  lib.saveMemory({ ...lib.memory("chat"), enabled: 0 });
  assert.equal(openLibrary(db).visible("chat"), "");
  assert.equal(lib.memory("chat").body, "- a");
});
test("legacy notes only migrate with known provenance and unassigned notes never enter an agent automatically", (t) => {
  const db = database(t);
  db.execSync(`
 INSERT INTO messages VALUES('one','c','saved','done','saved');
 INSERT INTO resources VALUES('one','记忆','saved','saved',1),('two','记忆','other','other',1);
 `);
  const lib = openLibrary(db);
  assert.equal(lib.memory("prompt:alpha").body, "saved");
  assert.equal(lib.visible("prompt:alpha"), "");
  assert.equal(lib.memory("chat").body, "");
  lib.assign("two", "expert:legal");
  const reload = openLibrary(db);
  assert.equal(reload.memory("expert:legal").body, "other");
  assert.equal(reload.memory("expert:medical").body, "");
  assert.equal(reload.memory("prompt:alpha").body, "saved");
});
test("overflow leaves the proposal pending", (t) => {
  const db = database(t),
    lib = openLibrary(db);
  lib.saveMemory({ ...lib.memory("team"), body: "字".repeat(21845) });
  db.execSync("INSERT INTO messages VALUES('m','b','pending','done','more')");
  assert.throws(() => lib.approve("m", true), /64 KiB/);
  assert.equal(db.getFirstSync("SELECT state FROM messages").state, "pending");
});
test("drafts, publication, activation and rollback use separate persisted snapshots", (t) => {
  const db = database(t);
  db.runSync("INSERT INTO resources VALUES('s','技能','名称','v1',1)");
  const lib = openLibrary(db);
  const active = () =>
    db.getFirstSync("SELECT body FROM resources WHERE enabled=1")?.body;
  lib.draft({ id: "s", title: "名称", body: "v2" });
  lib.publish("s");
  assert.equal(active(), "v1");
  lib.activate("s", 2);
  assert.equal(active(), "v2");
  lib.draft({ id: "s", title: "名称", body: "---\nname: broken\n---\ntest" });
  assert.throws(() => lib.publish("s"), /description/);
  assert.equal(openLibrary(db).skills()[0].active, 2);
  lib.activate("s", 1);
  assert.equal(active(), "v1");
  lib.activate("s");
  assert.equal(active(), undefined);
  lib.remove("s");
  assert.equal(openLibrary(db).skills().length, 0);
});
