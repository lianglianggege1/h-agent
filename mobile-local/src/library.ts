import type { SQLiteDatabase } from "expo-sqlite";
import type { Mode, experts, roles } from "../shared/agents";

export type Owner =
  | Mode
  | `prompt:${string}`
  | `team:${keyof typeof roles}`
  | `expert:${keyof typeof experts}`;
export function ownerFor(mode: Mode, promptId?: string | null): Owner {
  return mode === "chat" && promptId ? (("prompt:" + promptId) as Owner) : mode;
}
export const limit = 65536;
export const bytes = (text: string) => new TextEncoder().encode(text).length;
export type MemoryFile = {
  mode: Owner;
  body: string;
  revision: number;
  updated: number;
  enabled: number;
};
export type SkillFile = {
  id: string;
  title: string;
  body: string;
  updated: number;
};
export type Release = SkillFile & { version: number };
export type Skill = {
  id: string;
  draft?: SkillFile;
  versions: Release[];
  active?: number;
};
type Database = Pick<
  SQLiteDatabase,
  "execSync" | "getFirstSync" | "getAllSync" | "runSync" | "withTransactionSync"
>;
export const schema = `
CREATE TABLE IF NOT EXISTS memory_files(mode TEXT PRIMARY KEY,body TEXT NOT NULL,revision INTEGER NOT NULL,updated INTEGER NOT NULL,enabled INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS skill_drafts(id TEXT PRIMARY KEY,title TEXT NOT NULL,body TEXT NOT NULL,updated INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS skill_versions(id TEXT NOT NULL,version INTEGER NOT NULL,title TEXT NOT NULL,body TEXT NOT NULL,updated INTEGER NOT NULL,PRIMARY KEY(id,version));
CREATE TABLE IF NOT EXISTS skill_active(id TEXT PRIMARY KEY,version INTEGER NOT NULL);
INSERT OR IGNORE INTO skill_versions(id,version,title,body,updated)
 SELECT id,1,title,body,0 FROM resources WHERE kind='技能';
INSERT OR IGNORE INTO skill_active SELECT id,1 FROM resources WHERE kind='技能' AND enabled=1;
`;
export function validateSkill(title: string, body: string) {
  if (!title.trim() || !body.trim()) return "请填写名称和正文";
  if (bytes(body) > limit) return "正文超过 64 KiB，请精简后发布";
  if (/^---\s*$/m.test(body.split("\n")[0])) {
    const front = body.match(
      /^---[ \t]*\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/,
    );
    if (
      !front ||
      !/^name:[ \t]*\S/m.test(front[1]) ||
      !/^description:[ \t]*\S/m.test(front[1])
    )
      return "请在文件头填写 name 和 description，并用 --- 闭合";
    if (!body.slice(front[0].length).trim())
      return "请在文件头下方填写执行说明";
  }
  return "";
}
export function openLibrary(db: Database) {
  db.execSync(schema);
  function memory(mode: Owner): MemoryFile {
    return (
      db.getFirstSync<MemoryFile>(
        "SELECT * FROM memory_files WHERE mode=?",
        mode,
      ) ?? { mode, body: "", revision: 0, updated: 0, enabled: 0 }
    );
  }
  function saveMemory(file: MemoryFile) {
    if (bytes(file.body) > limit)
      throw Error("MEMORY.md 超过 64 KiB，请先精简对应助手的记忆文件。");
    const result =
      file.revision === 0
        ? db.runSync(
            "INSERT OR IGNORE INTO memory_files VALUES(?,?,1,?,?)",
            file.mode,
            file.body,
            Date.now(),
            file.enabled,
          )
        : db.runSync(
            "UPDATE memory_files SET body=?,revision=revision+1,updated=?,enabled=? WHERE mode=? AND revision=?",
            file.body,
            Date.now(),
            file.enabled,
            file.mode,
            file.revision,
          );
    if (result.changes !== 1)
      throw Error("文件已更新，请先复制草稿并重新打开，避免覆盖新记忆。");
  }
  function approve(id: string, accept: boolean) {
    db.withTransactionSync(() => {
      const row = db.getFirstSync<{
        proposal: string;
        mode: Mode;
        promptId?: string;
      }>(
        `SELECT m.proposal,s.mode,a.promptId FROM messages m JOIN sessions s ON m.sid=s.id LEFT JOIN session_agents a ON a.sid=s.id WHERE m.id=? AND m.state='pending' AND m.status='done'`,
        id,
      );
      if (!row) return;
      if (accept) {
        const file = memory(ownerFor(row.mode, row.promptId));
        saveMemory({
          ...file,
          enabled: file.revision ? file.enabled : 1,
          body: [file.body, "- " + row.proposal].filter(Boolean).join("\n"),
        });
      }
      db.runSync(
        "UPDATE messages SET state=? WHERE id=?",
        accept ? "saved" : "denied",
        id,
      );
    });
  }
  // Old approved notes used the originating message ID. Unlinked notes
  // stay out of model input until their owner is explicitly selected.
  function transfer(id: string, owner: Owner) {
    const note = db.getFirstSync<{ title: string; body: string }>(
      "SELECT title,body FROM resources WHERE id=? AND kind='记忆'",
      id,
    );
    if (!note) throw Error("条目已归档，请重新打开。");
    const file = memory(owner);
    const title =
      note.title && !note.body.startsWith(note.title)
        ? "### " + note.title + "\n"
        : "";
    saveMemory({
      ...file,
      body: [file.body, title + note.body].filter(Boolean).join("\n\n"),
    });
    db.runSync("DELETE FROM resources WHERE id=? AND kind='记忆'", id);
  }
  function assign(id: string, owner: Owner) {
    db.withTransactionSync(() => transfer(id, owner));
  }
  db.withTransactionSync(() => {
    const old = db.getAllSync<{
      id: string;
      mode: Mode;
      promptId: string | null;
    }>(
      `SELECT r.id,s.mode,a.promptId FROM resources r JOIN messages m ON m.id=r.id JOIN sessions s ON s.id=m.sid LEFT JOIN session_agents a ON a.sid=s.id WHERE r.kind='记忆' AND r.enabled=1 AND m.state='saved' ORDER BY r.rowid`,
    );
    for (const row of old) {
      const owner = ownerFor(row.mode, row.promptId);
      if (memory(owner).enabled) continue;
      try {
        transfer(row.id, owner);
      } catch (error) {
        if (!(error instanceof Error && error.message.includes("64 KiB")))
          throw error;
      }
    }
  });
  function visible(owner: Owner) {
    const file = memory(owner);
    return file.enabled ? file.body : "";
  }
  function owners() {
    return db
      .getAllSync<{ mode: Owner }>(
        "SELECT mode FROM memory_files WHERE length(body)>0",
      )
      .map((r) => r.mode);
  }
  function skills() {
    const all = new Map<string, Skill>();
    function get(id: string) {
      const item: Skill = all.get(id) ?? { id, versions: [] };
      all.set(id, item);
      return item;
    }
    for (const d of db.getAllSync<SkillFile>(
      "SELECT * FROM skill_drafts ORDER BY updated DESC",
    ))
      get(d.id).draft = d;
    for (const v of db.getAllSync<Release & { live: number }>(
      `SELECT v.*, a.version AS live FROM skill_versions v LEFT JOIN skill_active a ON a.id=v.id AND a.version=v.version ORDER BY v.version DESC`,
    )) {
      const item = get(v.id);
      item.versions.push(v);
      if (v.live && !item.active) item.active = v.version;
    }
    return Array.from(all.values());
  }
  function draft(file: SkillFile) {
    db.runSync(
      "INSERT OR REPLACE INTO skill_drafts VALUES(?,?,?,?)",
      file.id,
      file.title.trim(),
      file.body,
      Date.now(),
    );
  }
  function publish(id: string) {
    db.withTransactionSync(() => {
      const d = db.getFirstSync<SkillFile>(
        "SELECT * FROM skill_drafts WHERE id=?",
        id,
      );
      if (!d) throw Error("请先保存草稿");
      const error = validateSkill(d.title, d.body);
      if (error) throw Error(error);
      db.runSync(
        "INSERT INTO skill_versions SELECT ?,COALESCE(MAX(version),0)+1,?,?,? FROM skill_versions WHERE id=?",
        id,
        d.title,
        d.body,
        Date.now(),
        id,
      );
      db.runSync("DELETE FROM skill_drafts WHERE id=?", id);
    });
  }
  function activate(id: string, version?: number) {
    db.withTransactionSync(() => {
      if (!version) {
        db.runSync("DELETE FROM skill_active WHERE id=?", id);
        db.runSync(
          "UPDATE resources SET enabled=0 WHERE id=? AND kind='技能'",
          id,
        );
        return;
      }
      const result = db.runSync(
        `INSERT INTO resources SELECT id,'技能',title,body,1 FROM skill_versions WHERE id=? AND version=?
   ON CONFLICT(id) DO UPDATE SET title=excluded.title,body=excluded.body,enabled=1 WHERE resources.kind='技能'`,
        id,
        version,
      );
      if (!result.changes) throw Error("无法启用此版本");
      db.runSync(
        "INSERT OR REPLACE INTO skill_active VALUES(?,?)",
        id,
        version,
      );
    });
  }
  function remove(id: string) {
    db.withTransactionSync(() => {
      db.runSync("DELETE FROM resources WHERE id=? AND kind='技能'", id);
      db.runSync("DELETE FROM skill_active WHERE id=?", id);
      db.runSync("DELETE FROM skill_versions WHERE id=?", id);
      db.runSync("DELETE FROM skill_drafts WHERE id=?", id);
    });
  }
  return {
    memory,
    visible,
    owners,
    assign,
    saveMemory,
    approve,
    skills,
    draft,
    publish,
    activate,
    remove,
  };
}
