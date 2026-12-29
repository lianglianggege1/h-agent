import { openLibrary, ownerFor, type Owner } from "./library";
import { systemSkills } from "./systemSkills";
import type { Backend } from "../shared/qwen";
import type { Step } from "./workspace";
import { openDatabaseSync } from "expo-sqlite";
import { randomUUID } from "expo-crypto";
import type { Block } from "./runtime";

import { experts, roles, type Mode, type Approval } from "../shared/agents";
export { agents, type Mode } from "../shared/agents";
export type Session = {
  id: string;
  title: string;
  mode: Mode;
  updated: number;
  readonly: number;
  approval?: Approval;
  promptId?: string;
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
CREATE TABLE IF NOT EXISTS tool_access(name TEXT PRIMARY KEY,policy TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS shortcuts(name TEXT PRIMARY KEY,link TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS device_runs(name TEXT,created INTEGER,status TEXT);
CREATE TABLE IF NOT EXISTS reminders(id TEXT PRIMARY KEY,title TEXT,due INTEGER,kind TEXT);
CREATE TABLE IF NOT EXISTS preferences(key TEXT PRIMARY KEY,value INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS sessions(id TEXT PRIMARY KEY,title TEXT NOT NULL,mode TEXT,updated INTEGER,readonly INTEGER);
CREATE TABLE IF NOT EXISTS session_agents(sid TEXT PRIMARY KEY REFERENCES sessions(id) ON DELETE CASCADE,approval TEXT NOT NULL,promptId TEXT);
CREATE TABLE IF NOT EXISTS session_models(
  sid TEXT PRIMARY KEY REFERENCES sessions(id) ON DELETE CASCADE,
  backend TEXT NOT NULL CHECK(backend IN ('local','cloud','auto'))
);
CREATE TABLE IF NOT EXISTS messages(id TEXT PRIMARY KEY,sid TEXT REFERENCES sessions(id) ON DELETE CASCADE,role TEXT,text TEXT,steps TEXT,proposal TEXT,state TEXT,status TEXT,error TEXT);
CREATE INDEX IF NOT EXISTS history ON messages(sid);
CREATE TABLE IF NOT EXISTS resources(id TEXT PRIMARY KEY,kind TEXT,title TEXT,body TEXT,enabled INTEGER);
CREATE TABLE IF NOT EXISTS pages(id TEXT PRIMARY KEY,name TEXT,path TEXT,job TEXT,blocks TEXT,status TEXT);
UPDATE messages SET status='failed',error='运行中断，可重试' WHERE status='busy';
UPDATE pages SET status='待恢复' WHERE status='识别中';
`);
export const library = openLibrary(db);
export const sessions = () =>
  db.getAllSync<Session>(
    "SELECT s.*,a.approval,a.promptId FROM sessions s LEFT JOIN session_agents a ON a.sid=s.id ORDER BY s.updated DESC",
  );
export const resources = () =>
  db.getAllSync<Resource>(
    "SELECT * FROM resources WHERE kind!='记忆' ORDER BY rowid DESC",
  );
export const pages = () =>
  db
    .getAllSync<Page & { blocks: string }>(
      "SELECT * FROM pages ORDER BY rowid DESC",
    )
    .map((p) => ({ ...p, blocks: JSON.parse(p.blocks) as Block[] }));
export function sessionModel(sid?: string) {
  return sid
    ? db.getFirstSync<{ backend: Backend }>(
        "SELECT backend FROM session_models WHERE sid=?",
        sid,
      )?.backend
    : undefined;
}
export function saveSessionModel(sid: string, backend: Backend) {
  db.runSync(
    "INSERT OR REPLACE INTO session_models(sid,backend) VALUES(?,?)",
    sid,
    backend,
  );
}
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
  approval: Approval,
  promptId?: string,
): Session {
  const s = {
    id: randomUUID(),
    title: text.slice(0, 30),
    updated: Date.now(),
    mode,
    approval,
    promptId,
    readonly: Number(readonly),
  };
  db.withTransactionSync(() => {
    db.runSync(
      "INSERT INTO sessions VALUES(?,?,?,?,?)",
      s.id,
      s.title,
      s.mode,
      s.updated,
      s.readonly,
    );
    db.runSync(
      "INSERT INTO session_agents VALUES(?,?,?)",
      s.id,
      approval,
      promptId ?? null,
    );
  });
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
export const decide = library.approve;
export function unassigned() {
  return db.getAllSync<Resource>(
    "SELECT * FROM resources WHERE kind='记忆' ORDER BY rowid DESC",
  );
}
export function availableResources(mode: Owner, kind: string) {
  const rows = resources().filter((r) => r.enabled && r.kind === kind);
  if (kind === "技能")
    return [...rows, ...systemSkills.filter((r) => r.enabled)];
  if (kind === "记忆") {
    const file = library.memory(mode);
    if (file.enabled && file.body.trim())
      rows.unshift({
        id: "memory-" + mode,
        title: "MEMORY.md",
        kind,
        body: file.body,
        enabled: 1,
      });
  }
  return rows;
}
export function pending() {
  return db.getAllSync<{ sid: string; id: string; proposal: string }>(
    "SELECT sid,id,proposal FROM messages WHERE state='pending' AND status='done'",
  );
}
// Only the current assistant’s enabled file is included across sessions.
export function contextFor(mode: Mode, promptId?: string, attached?: Resource) {
  const rows = resources().filter((r) => r.enabled);
  const prompt =
    mode === "chat"
      ? rows.find((r) => r.kind === "提示词" && r.id === promptId)?.body
      : "";
  const memory = library.visible(ownerFor(mode, promptId));
  const childKeys =
    mode === "team"
      ? Object.keys(roles)
      : mode === "expert"
        ? Object.keys(experts)
        : [];
  const branches = Object.fromEntries(
    childKeys.map((k) => [
      k,
      library.visible((mode + ":" + k) as Owner).slice(0, 4000),
    ]),
  );
  const skills =
    mode === "chat" || mode === "team"
      ? availableResources(mode, "技能").map((r) => r.title)
      : [];
  return {
    memory: memory.slice(0, 4000),
    branches,
    context: attached
      ? "【" + attached.title + "】\n" + attached.body.slice(0, 24000)
      : "",
    prompt: [
      prompt,
      skills.length
        ? "可用技能（需要时先 list_skills 再 read_skill）：" + skills.join("、")
        : "",
    ]
      .filter(Boolean)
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

export type Policy = "ask" | "allow" | "deny";
export const policyFor = (tool: string) =>
  db.getFirstSync<{ policy: Policy }>(
    "SELECT policy FROM tool_access WHERE name=?",
    tool,
  )?.policy ?? "ask";
export function savePolicy(tool: string, value: Policy) {
  db.runSync("INSERT OR REPLACE INTO tool_access VALUES(?,?)", tool, value);
}
export const disabledTools = () =>
  db
    .getAllSync<{ name: string }>(
      "SELECT name FROM tool_access WHERE policy='deny'",
    )
    .map((t) => t.name);
export const shortcuts = () =>
  db.getAllSync<{ name: string; link: string }>(
    "SELECT * FROM shortcuts ORDER BY name",
  );
export const reminders = () =>
  db.getAllSync<{ id: string; title: string; due: number; kind: string }>(
    "SELECT * FROM reminders ORDER BY rowid DESC LIMIT 12",
  );
export const runs = () =>
  db.getAllSync<{ name: string; created: number; status: string }>(
    "SELECT * FROM device_runs ORDER BY rowid DESC LIMIT 12",
  );
export function logDevice(name: string, status: string) {
  db.runSync("INSERT INTO device_runs VALUES(?,?,?)", name, Date.now(), status);
  db.runSync(
    "DELETE FROM device_runs WHERE rowid <= (SELECT MAX(rowid)-100 FROM device_runs)",
  );
}
