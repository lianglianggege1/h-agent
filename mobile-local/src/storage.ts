import type { Step } from "./workspace";
import { openDatabaseSync } from "expo-sqlite";
import { randomUUID } from "expo-crypto";
import type { Block } from "./runtime";

export const agents = {
  chat: ["通用助手", "回答问题、整理资料，记住重要信息"],
  expert: ["专家路由", "Jev 为问题匹配合适的专家"],
  team: ["协作助手", "分配给多位专家，分别分析后汇总"],
  plan: ["计划助手", "拆解目标、梳理优先级和执行步骤"],
  story: ["故事创作", "构思情节，指定文风时由 Jev 复核"],
} as const;
export type Mode = keyof typeof agents;
export type Session = {
  id: string;
  title: string;
  mode: Mode;
  updated: number;
  readonly: number;
};
export type Message = {
  id: string;
  sid: string;
  role: "user" | "assistant";
  text: string;
  steps: Step[];
  proposal: string;
  state: string;
  status: string;
  error: string;
};
export type Resource = {
  id: string;
  kind: string;
  title: string;
  body: string;
  enabled: number;
};
export type Page = {
  id: string;
  name: string;
  path: string;
  job: string;
  blocks: Block[];
  status: string;
};
export const db = openDatabaseSync("local.db");
db.execSync(`
PRAGMA journal_mode=WAL;
PRAGMA foreign_keys=ON;
CREATE TABLE IF NOT EXISTS preferences(key TEXT PRIMARY KEY,value INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS sessions(id TEXT PRIMARY KEY,title TEXT NOT NULL,mode TEXT,updated INTEGER,readonly INTEGER);
CREATE TABLE IF NOT EXISTS messages(id TEXT PRIMARY KEY,sid TEXT REFERENCES sessions(id) ON DELETE CASCADE,role TEXT,text TEXT,steps TEXT,proposal TEXT,state TEXT,status TEXT,error TEXT);
CREATE INDEX IF NOT EXISTS history ON messages(sid);
CREATE TABLE IF NOT EXISTS resources(id TEXT PRIMARY KEY,kind TEXT,title TEXT,body TEXT,enabled INTEGER);
CREATE TABLE IF NOT EXISTS pages(id TEXT PRIMARY KEY,name TEXT,path TEXT,job TEXT,blocks TEXT,status TEXT);
UPDATE messages SET status='failed',error='运行中断，可重试' WHERE status='busy';
UPDATE pages SET status='待恢复' WHERE status='识别中';
`);
export const sessions = () =>
  db.getAllSync<Session>("SELECT * FROM sessions ORDER BY updated DESC");
export const resources = () =>
  db.getAllSync<Resource>("SELECT * FROM resources ORDER BY rowid DESC");
export const pages = () =>
  db
    .getAllSync<Page & { blocks: string }>(
      "SELECT * FROM pages ORDER BY rowid DESC",
    )
    .map((p) => ({ ...p, blocks: JSON.parse(p.blocks) as Block[] }));
export function messages(sid: string) {
  return db
    .getAllSync<Omit<Message, "steps"> & { steps: string }>(
      "SELECT * FROM messages WHERE sid=? ORDER BY rowid",
      sid,
    )
    .map((m) => ({ ...m, steps: JSON.parse(m.steps) as Step[] }));
}
export function createSession(
  mode: Mode,
  readonly: boolean,
  text: string,
): Session {
  const s = {
    id: randomUUID(),
    title: text.slice(0, 30),
    updated: Date.now(),
    mode,
    readonly: Number(readonly),
  };
  db.runSync(
    "INSERT INTO sessions VALUES(?,?,?,?,?)",
    s.id,
    s.title,
    s.mode,
    s.updated,
    s.readonly,
  );
  return s;
}
export function putMessage(m: Message) {
  db.runSync(
    `INSERT INTO messages VALUES(?,?,?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET
 text=excluded.text,steps=excluded.steps,proposal=excluded.proposal,state=excluded.state,status=excluded.status,error=excluded.error`,
    m.id,
    m.sid,
    m.role,
    m.text,
    JSON.stringify(m.steps),
    m.proposal,
    m.state,
    m.status,
    m.error,
  );
}
export function putResource(r: Resource) {
  db.runSync(
    "INSERT OR REPLACE INTO resources VALUES(?,?,?,?,?)",
    r.id,
    r.kind,
    r.title,
    r.body,
    r.enabled,
  );
}
export function putPage(p: Page) {
  db.runSync(
    "INSERT OR REPLACE INTO pages VALUES(?,?,?,?,?,?)",
    p.id,
    p.name,
    p.path,
    p.job,
    JSON.stringify(p.blocks),
    p.status,
  );
}
export function decide(id: string, accept: boolean) {
  db.withTransactionSync(() => {
    const row = db.getFirstSync<{ proposal: string }>(
      "SELECT proposal FROM messages WHERE id=? AND state='pending' AND status='done'",
      id,
    );
    if (!row) return;
    if (accept)
      putResource({
        id,
        kind: "记忆",
        title: row.proposal.slice(0, 24),
        body: row.proposal,
        enabled: 1,
      });
    db.runSync(
      "UPDATE messages SET state=? WHERE id=?",
      accept ? "saved" : "denied",
      id,
    );
  });
}
export function pending() {
  return db.getAllSync<{ sid: string; id: string; proposal: string }>(
    "SELECT sid,id,proposal FROM messages WHERE state='pending' AND status='done'",
  );
}
export function contextFor(text: string, attached?: Resource) {
  const rows = resources().filter((r) => r.enabled);
  const terms = Array.from(
    new Set(text.toLowerCase().match(/[a-z0-9]{2,}|[\u3400-\u9fff]/g) ?? []),
  ).slice(0, 100);
  const relevant = rows
    .filter((r) => r.kind === "知识" && r.id !== attached?.id)
    .map((r) => ({
      r,
      n: terms.filter((t) => (r.title + r.body).toLowerCase().includes(t))
        .length,
    }))
    .filter((x) => x.n > 0)
    .sort((a, b) => b.n - a.n)
    .slice(0, 3)
    .map((x) => x.r);
  const refs = [
    ...(attached ? [attached] : []),
    ...rows
      .filter((r) => r.kind === "记忆" && r.id !== attached?.id)
      .slice(0, 12),
    ...relevant,
  ];
  return {
    context: refs
      .map(
        (r) =>
          "【" +
          r.title +
          "】\n" +
          r.body.slice(0, r === attached ? 24000 : 2500),
      )
      .join("\n")
      .slice(0, 45000),
    prompt: rows
      .filter((r) => r.kind === "提示词" || r.kind === "技能")
      .map((r) => r.body)
      .join("\n")
      .slice(0, 5000),
  };
}

export function autoSearch() {
  return (
    db.getFirstSync<{ value: number }>(
      "SELECT value FROM preferences WHERE key='autoSearch'",
    )?.value !== 0
  );
}
export function setAutoSearch(value: boolean) {
  db.runSync(
    "INSERT OR REPLACE INTO preferences(key,value) VALUES('autoSearch',?)",
    Number(value),
  );
}
