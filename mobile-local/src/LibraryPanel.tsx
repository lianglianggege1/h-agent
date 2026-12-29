import { useState } from "react";
import { Alert, Text, TextInput, View, Switch } from "react-native";
import {
  Brain,
  FileText,
  FileUp,
  FileDown,
  Plus,
  Zap,
  Trash2,
} from "lucide-react-native";
import { File, Paths, Directory } from "expo-file-system";
import * as Picker from "expo-document-picker";
import * as Sharing from "expo-sharing";
import { randomUUID } from "expo-crypto";
import { agents, modes, roles, experts, type Mode } from "../shared/agents";
import {
  ownerFor,
  type Owner,
  bytes,
  limit,
  validateSkill,
  type SkillFile,
  type Skill,
} from "./library";
import { library, resources, unassigned, type Resource } from "./storage";
import { systemSkills } from "./systemSkills";
import { Answer, Button, Icon, Row, Sheet, c, s } from "./ui";

type Props = {
  mode: Mode;
  refresh: () => void;
  attach: (r: Resource) => void;
  promptId?: string;
};
const wrap = [s.row, { flexWrap: "wrap" as const }];
const editor = [
  s.field,
  {
    minHeight: 245,
    textAlignVertical: "top" as const,
    fontSize: 15,
    lineHeight: 23,
  },
];
const stamp = (updated: number) =>
  updated ? new Date(updated).toLocaleString() : "旧版导入";
function protect(dirty: boolean, leave: () => void) {
  if (!dirty) return leave();
  Alert.alert("放弃未保存的修改？", "已保存的内容会保留。", [
    { text: "继续编辑", style: "cancel" },
    { text: "放弃修改", style: "destructive", onPress: leave },
  ]);
}
async function share(name: string, body: string) {
  const dir = new Directory(Paths.cache, randomUUID());
  try {
    dir.create();
    const file = new File(dir, name);
    file.write(body);
    await Sharing.shareAsync(file.uri, { mimeType: "text/markdown" });
  } catch {
    Alert.alert("无法导出文件");
  } finally {
    if (dir.exists) dir.delete();
  }
}
async function pickMarkdown(onFile: (body: string, name: string) => void) {
  try {
    const result = await Picker.getDocumentAsync({
      copyToCacheDirectory: true,
    });
    if (result.canceled) return;
    const { uri, name } = result.assets[0];
    const file = new File(uri);
    if (!/\.(md|markdown|txt)$/i.test(name) || file.size > limit)
      throw Error("请选取不超过 64 KiB 的 Markdown 或 TXT 文件。");
    onFile((await file.text()).replace(/^\uFEFF/, ""), name);
  } catch (e) {
    Alert.alert("导入失败", String(e));
  }
}
function Preview({ body }: { body: string }) {
  const [raw, toggle] = useState(false);
  return (
    <View style={{ gap: 10 }}>
      <View style={s.spread}>
        <Text style={s.sub}>{bytes(body).toLocaleString()} 字节</Text>
        <Button onPress={() => toggle(!raw)}>
          {raw ? "预览" : "查看原文"}
        </Button>
      </View>
      {raw ? (
        <Text selectable style={s.body}>
          {body}
        </Text>
      ) : (
        <Answer text={body.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n/, "")} />
      )}
    </View>
  );
}
function Memory({
  mode,
  refresh,
  promptId,
  close,
}: Props & { close: () => void }) {
  const [file, set] = useState(() => library.memory(ownerFor(mode, promptId)));
  const [selecting, select] = useState(false);
  const [lookup, search] = useState("");
  const [review, inspect] = useState<Resource>();
  const owners = new Map<Owner, string>(modes.map((k) => [k, agents[k][0]]));
  for (const [k, r] of Object.entries(experts))
    owners.set(("expert:" + k) as Owner, r[0]);
  for (const [k, r] of Object.entries(roles))
    owners.set(("team:" + k) as Owner, r[0]);
  for (const r of resources().filter((r) => r.kind === "提示词"))
    owners.set(ownerFor("chat", r.id), "个人 · " + r.title);
  const saved = new Set(library.owners());
  for (const id of saved)
    if (!owners.has(id)) owners.set(id, "已移除的助手 · " + id.slice(-6));
  const title = owners.get(file.mode) ?? "已移除的助手";
  const [showOld, listOld] = useState(false);
  const [draft, edit] = useState<string>();
  const dirty = draft !== undefined && draft !== file.body;
  const old = unassigned();
  function save(body: string, enabled: number) {
    try {
      library.saveMemory({ ...file, body, enabled });
      set(library.memory(file.mode));
      edit(undefined);
      refresh();
    } catch (e) {
      Alert.alert("未保存", String(e));
    }
  }
  if (selecting)
    return (
      <Sheet title="选择记忆所属的助手" close={() => select(false)}>
        <TextInput
          value={lookup}
          onChangeText={search}
          style={s.field}
          placeholder="搜索助手名称"
          placeholderTextColor={c.muted}
        />
        <View style={s.card}>
          {Array.from(owners)
            .filter(([, name]) =>
              name.toLowerCase().includes(lookup.trim().toLowerCase()),
            )
            .map(([id, name]) => (
              <Row
                key={id}
                icon={Brain}
                label={name}
                detail={
                  (id === file.mode ? "当前 · " : "") +
                  (saved.has(id) ? "已记录" : "暂无内容") +
                  (id.startsWith("prompt:") ? " · " + id.slice(-6) : "")
                }
                onPress={() => {
                  set(library.memory(id));
                  edit(undefined);
                  select(false);
                  search("");
                }}
              />
            ))}
        </View>
      </Sheet>
    );
  if (showOld)
    return (
      <Sheet
        title="待归属记忆"
        close={() => {
          inspect(undefined);
          listOld(false);
        }}
      >
        <Text style={s.sub}>
          没有可确认的原会话，助手无法读取这些内容。选中一条后可以加入「{title}
          」的文件。
        </Text>
        {review ? (
          <View style={s.card}>
            <Text style={s.h}>{review.title}</Text>
            <Preview body={review.body} />
            <Button
              primary
              onPress={() => {
                try {
                  library.assign(review.id, file.mode);
                  set(library.memory(file.mode));
                  inspect(undefined);
                  listOld(false);
                  refresh();
                } catch (e) {
                  Alert.alert("归档失败", String(e));
                }
              }}
            >
              {"加入" + title}
            </Button>
            <Button onPress={() => inspect(undefined)}>返回</Button>
          </View>
        ) : (
          old.map((r) => (
            <Row
              key={r.id}
              icon={FileText}
              label={r.title}
              detail={r.body}
              onPress={() => inspect(r)}
            />
          ))
        )}
      </Sheet>
    );
  return (
    <Sheet title="长期记忆" close={() => protect(dirty, close)}>
      <View style={s.card}>
        <Row
          icon={Brain}
          label={title}
          detail="切换助手 · 每位助手独立保存"
          onPress={() =>
            protect(dirty, () => {
              edit(undefined);
              select(true);
            })
          }
        />
      </View>
      <View style={s.card}>
        <View style={s.spread}>
          <View style={s.grow}>
            <Text style={s.h}>MEMORY.md</Text>
            <Text style={s.sub}>
              {title} ·{" "}
              {file.revision
                ? "修订 " + file.revision + " · " + stamp(file.updated)
                : "尚未保存"}
            </Text>
          </View>
          <Switch
            accessibilityLabel="在后续对话中使用"
            disabled={draft !== undefined || !file.body.trim()}
            value={!!file.enabled}
            trackColor={{ true: c.accent }}
            onValueChange={(v) => save(file.body, Number(v))}
          />
        </View>
        <Text style={s.sub}>
          启用后仅供此助手跨会话使用。本机模型读取前 500 字，云端处理时发送前
          4,000 字。通用和协作助手还可按需检索全文。
        </Text>
        {draft === undefined ? (
          <>
            <View style={wrap}>
              <Button primary onPress={() => edit(file.body)}>
                {file.body ? "编辑" : "开始记录"}
              </Button>
              <Button
                icon={FileDown}
                onPress={() =>
                  void pickMarkdown((body) =>
                    edit([file.body, body].filter(Boolean).join("\n\n")),
                  )
                }
              >
                导入
              </Button>
              {!!file.body && (
                <Button
                  icon={FileUp}
                  onPress={() => void share("MEMORY.md", file.body)}
                >
                  导出
                </Button>
              )}
            </View>
            {file.body ? (
              <Preview body={file.body} />
            ) : (
              <Text style={s.sub}>
                还没有内容。可以记录你的偏好，或在聊天中确认保存记忆。
              </Text>
            )}
          </>
        ) : (
          <>
            <TextInput
              style={editor}
              multiline
              value={draft}
              onChangeText={edit}
              placeholder="用 Markdown 记录希望助手记住的内容"
              placeholderTextColor={c.muted}
            />
            <Text style={[s.sub, bytes(draft) > limit && { color: c.red }]}>
              {bytes(draft).toLocaleString()} / 65,536 字节
            </Text>
            <View style={wrap}>
              <Button
                primary
                disabled={!dirty || bytes(draft) > limit}
                onPress={() => save(draft, draft.trim() ? file.enabled : 0)}
              >
                {file.enabled ? "保存并应用" : "保存到本机"}
              </Button>
              <Button onPress={() => protect(dirty, () => edit(undefined))}>
                取消
              </Button>
            </View>
          </>
        )}
      </View>
      {!!old.length && (
        <Row
          icon={Brain}
          label={"待归属记忆 · " + old.length}
          detail="这些条目暂不提供给任何助手"
          onPress={() =>
            protect(dirty, () => {
              edit(undefined);
              listOld(true);
            })
          }
        />
      )}
    </Sheet>
  );
}
type Selection = { id: string; version?: number };
function Skills({ close, refresh, attach }: Props & { close: () => void }) {
  const [selection, select] = useState<Selection>();
  const [draft, edit] = useState<SkillFile>();
  const [query, search] = useState("");
  const items = library.skills();
  const skill = items.find((i) => i.id === selection?.id);
  const system = systemSkills.find((i) => i.id === selection?.id);
  const version = skill?.versions.find((v) => v.version === selection?.version);
  const current = system ?? version ?? skill?.draft;
  function newDraft(body = "", title = "") {
    const id = randomUUID();
    select({ id });
    edit({ id, title, body, updated: 0 });
  }
  function open(item: Skill) {
    select({
      id: item.id,
      version: item.draft
        ? undefined
        : (item.active ?? item.versions[0]?.version),
    });
  }
  function change(action: () => void) {
    try {
      action();
      refresh();
    } catch (e) {
      Alert.alert("操作未完成", String(e));
    }
  }
  const match = (r: { title: string; body: string }) =>
    (r.title + " " + r.body).toLowerCase().includes(query.trim().toLowerCase());
  if (!selection)
    return (
      <Sheet title="技能" close={close}>
        <TextInput
          value={query}
          onChangeText={search}
          style={s.field}
          placeholder="搜索名称或文件内容"
          placeholderTextColor={c.muted}
        />
        <View style={wrap}>
          <Button primary icon={Plus} onPress={() => newDraft()}>
            新建 Skill
          </Button>
          <Button
            icon={FileDown}
            onPress={() =>
              void pickMarkdown((body, name) =>
                newDraft(
                  body,
                  body.match(/^name:[ \t]*(.+)$/m)?.[1]?.trim() ??
                    name.replace(/\.[^.]+$/, ""),
                ),
              )
            }
          >
            导入 SKILL.md
          </Button>
        </View>
        <Text style={s.h}>我的 Skill · {items.length}</Text>
        <View style={s.card}>
          <Text style={s.sub}>
            云端通用与协作助手可按需读取生效版本。草稿和历史版本仅保存在本机，也可手动附到对话。
          </Text>
          {items
            .filter(
              (i) => (i.draft && match(i.draft)) || i.versions.some(match),
            )
            .map((i) => (
              <Row
                key={i.id}
                icon={FileText}
                label={(i.draft ?? i.versions[0]).title}
                detail={[
                  i.active ? "生效 v" + i.active : "未启用",
                  i.draft ? "有草稿" : "",
                  i.versions.length + " 个版本",
                ]
                  .filter(Boolean)
                  .join(" · ")}
                onPress={() => open(i)}
              />
            ))}
          {!items.length && (
            <Text style={s.sub}>还没有个人 Skill，可以导入或新建一份。</Text>
          )}
        </View>
        <Text style={s.h}>系统内置 Skill</Text>
        <View style={s.card}>
          {systemSkills.filter(match).map((r) => (
            <Row
              key={r.id}
              icon={Zap}
              label={r.title}
              detail={
                r.enabled
                  ? "手机适配版 · 已启用"
                  : "依赖 PC 业务服务 · 仅供查看"
              }
              onPress={() => select({ id: r.id })}
            />
          ))}
        </View>
      </Sheet>
    );
  const back = () => {
    select(undefined);
    edit(undefined);
  };
  const leave = () =>
    protect(
      !!draft &&
        (draft.body !== current?.body || draft.title !== current?.title),
      back,
    );
  const error = draft ? validateSkill(draft.title, draft.body) : "";
  return (
    <Sheet title="SKILL.md" close={leave}>
      <View style={s.spread}>
        <Button onPress={leave}>返回列表</Button>
        {!system && skill && !draft && (
          <Icon
            icon={Trash2}
            label="删除个人 Skill"
            onPress={() =>
              Alert.alert("删除此 Skill？", "将删除草稿和所有本机版本。", [
                { text: "取消" },
                {
                  text: "删除",
                  style: "destructive",
                  onPress: () =>
                    change(() => {
                      library.remove(skill.id);
                      back();
                    }),
                },
              ])
            }
          />
        )}
      </View>
      {draft ? (
        <View style={s.card}>
          <Text style={s.h}>编辑草稿</Text>
          <TextInput
            style={s.field}
            placeholder="Skill 名称"
            value={draft.title}
            onChangeText={(title) => edit({ ...draft, title })}
          />
          <TextInput
            style={editor}
            multiline
            placeholder="说明何时使用、执行步骤和交付要求"
            value={draft.body}
            onChangeText={(body) => edit({ ...draft, body })}
          />
          <Text style={s.sub}>
            {error || "可发布 · " + bytes(draft.body) + " 字节"}
          </Text>
          <Button
            primary
            disabled={!draft.title.trim() || bytes(draft.body) > limit}
            onPress={() =>
              change(() => {
                library.draft(draft);
                edit(undefined);
                select({ id: draft.id });
              })
            }
          >
            保存草稿
          </Button>
        </View>
      ) : (
        current && (
          <>
            <View style={s.card}>
              <Text style={s.h}>{current.title}</Text>
              <Text style={s.sub}>
                {system
                  ? system.id + " · " + (system.enabled ? "已启用" : "仅供查看")
                  : version
                    ? "版本 " +
                      version.version +
                      " · " +
                      stamp(version.updated) +
                      (skill?.active === version.version ? " · 生效中" : "")
                    : "草稿 · 未发布"}
              </Text>
              <View style={wrap}>
                {!system && (!version || !skill?.draft) && (
                  <Button onPress={() => edit({ ...current, updated: 0 })}>
                    {version ? "基于此版编辑" : "编辑草稿"}
                  </Button>
                )}
                {skill && !version && (
                  <Button
                    primary
                    onPress={() =>
                      change(() => {
                        library.publish(skill.id);
                        select({
                          id: skill.id,
                          version: (skill.versions[0]?.version ?? 0) + 1,
                        });
                      })
                    }
                  >
                    校验并发布
                  </Button>
                )}
                {version && skill && (
                  <Button
                    primary={skill.active !== version.version}
                    onPress={() =>
                      change(() =>
                        library.activate(
                          skill.id,
                          skill.active === version.version
                            ? undefined
                            : version.version,
                        ),
                      )
                    }
                  >
                    {skill.active === version.version ? "停用" : "设为生效"}
                  </Button>
                )}
                <Button
                  icon={FileUp}
                  onPress={() => void share("SKILL.md", current.body)}
                >
                  导出
                </Button>
                {!system && (
                  <Button
                    disabled={!current.body.trim()}
                    onPress={() => {
                      close();
                      attach({ ...current, kind: "技能", enabled: 0 });
                    }}
                  >
                    附到对话
                  </Button>
                )}
              </View>
              {skill && (
                <View style={wrap}>
                  {skill.draft && (
                    <Button
                      primary={!version}
                      onPress={() => select({ id: skill.id })}
                    >
                      草稿
                    </Button>
                  )}
                  {skill.versions.map((v) => (
                    <Button
                      key={v.version}
                      primary={version?.version === v.version}
                      onPress={() =>
                        select({ id: skill.id, version: v.version })
                      }
                    >
                      {"v" +
                        v.version +
                        (v.version === skill.active ? " · 生效" : "")}
                    </Button>
                  ))}
                </View>
              )}
              <Preview key={String(selection.version)} body={current.body} />
            </View>
          </>
        )
      )}
    </Sheet>
  );
}
export function LibraryPanel(props: Props) {
  const [panel, open] = useState<"memory" | "skills">();
  const files = library.owners().length;
  const legacy = unassigned().length;
  const count = library.skills().length;
  const close = () => open(undefined);
  return (
    <View style={[s.card, s.group]}>
      <Row
        icon={Brain}
        label="长期记忆"
        detail={
          "MEMORY.md · 按助手保存" +
          (legacy ? " · " + legacy + " 条待归属" : "")
        }
        meta={files + " 份"}
        onPress={() => open("memory")}
      />
      <View style={s.divider} />
      <Row
        icon={Zap}
        label="技能"
        detail={"SKILL.md · 个人 " + count + " · 内置 " + systemSkills.length}
        onPress={() => open("skills")}
      />
      {panel === "memory" && <Memory {...props} close={close} />}
      {panel === "skills" && <Skills {...props} close={close} />}
    </View>
  );
}
