import { isPhone } from "../shared/phone";
import { inferLocal } from "./qwen";
import type { LocalRequest } from "../shared/qwen";
import { runPhone } from "./phone";
import { pipeline } from "./commands";
import { Alert } from "react-native";
import { randomUUID } from "expo-crypto";
import { File, Paths } from "expo-file-system";
import { native, rpc, credentials, type Event, type Block } from "./runtime";
import {
  availableResources,
  pages,
  putResource,
  putPage,
  type Resource,
  type Message,
} from "./storage";
import {
  fileAction,
  workspace,
  excerpt,
  type Step,
  type ToolArgs,
  type Chart,
} from "./workspace";

export function toolHost(
  mode: import("./library").Owner,
  message: Message,
  history: Message[],
  attached: Resource | undefined,
  readOnly: boolean,
  refresh: () => void,
  permission?: import("../shared/agents").Approval,
  ask?: (title: string, text: string) => Promise<boolean>,
) {
  const all = () => [...history.flatMap((m) => m.steps), ...message.steps];
  const record = (step: Step) => {
    message.steps.push(step);
    refresh();
  };
  const active = () => message.status === "busy";
  const confirm = (title: string, text: string) =>
    permission === "DONT_ASK"
      ? Promise.resolve(false)
      : ask
        ? ask(title, text)
        : new Promise<boolean>((resolve) => {
            if (!active()) return resolve(false);
            Alert.alert(
              title,
              text,
              [
                {
                  text: "拒绝",
                  style: "cancel",
                  onPress: () => resolve(false),
                },
                { text: "允许一次", onPress: () => resolve(active()) },
              ],
              { cancelable: false },
            );
          });
  async function execute(action: string, a: ToolArgs): Promise<unknown> {
    if (!active()) return "错误：任务已停止";
    if (
      readOnly &&
      [
        "knowledge_save",
        "ocr_document",
        "write_file",
        "edit_file",
        "move_file",
        "delete_file",
        "generate_document",
        "image",
      ].includes(action)
    )
      return "错误：只读模式";
    if (action === "qwen") {
      let last = 0;
      return inferLocal(message.id, a as unknown as LocalRequest, (token) => {
        if (!active()) return;
        message.text += token;
        if (Date.now() - last > 100) {
          last = Date.now();
          refresh();
        }
      });
    }
    if (
      permission &&
      ["write_file", "edit_file", "move_file", "generate_document"].includes(
        action,
      ) &&
      permission !== "ACCEPT_EDITS" &&
      permission !== "BYPASS"
    ) {
      if (
        !(await confirm(
          "允许修改会话文件？",
          [action, a.path, a.destination, a.title].filter(Boolean).join(" · "),
        )) ||
        !active()
      )
        return "错误：用户拒绝编辑";
    }
    if (permission === "DONT_ASK" && action === "qr_scan")
      return "错误：会话自动拒绝需审批操作";
    if (isPhone(action))
      return runPhone(
        action,
        a,
        readOnly,
        active,
        confirm,
        record,
        message.steps.some((s) => s.model === "local"),
      );
    switch (action) {
      case "execute_shell":
        return pipeline(workspace(all()).files, a.command);
      case "confirm":
        return permission === "BYPASS" && a.title.includes("搜索")
          ? true
          : confirm(a.title, a.text);
      case "knowledge_save": {
        if (
          !(await confirm(
            "保存并启用知识？后续提问可使用此资料",
            a.title + "\n" + a.content,
          ))
        )
          return "错误：用户拒绝保存";
        const id = randomUUID();
        putResource({
          id,
          title: a.title,
          kind: "知识",
          body: a.content,
          enabled: 1,
        });
        return { id, saved: true };
      }
      case "knowledge_list":
      case "knowledge_read":
      case "knowledge_search":
      case "read_skill":
      case "list_skills":
      case "memory_search": {
        const kind = action.includes("skill")
          ? "技能"
          : action === "memory_search"
            ? "记忆"
            : "知识";
        const items = availableResources(mode, kind);
        if (a.id) {
          const item = items.find((r) => r.id === a.id);
          return item
            ? { title: item.title, ...excerpt(item.body, a) }
            : "错误：条目不存在或尚未启用";
        }
        return items
          .flatMap(({ title, id, body }) => {
            const q = (a.query ?? "").toLowerCase(),
              i = body.toLowerCase().indexOf(q);
            if (i < 0 && !title.toLowerCase().includes(q)) return [];
            return [
              {
                title,
                id,
                ...(action.endsWith("search")
                  ? { snippet: body.slice(Math.max(0, i - 80), i + 500) }
                  : {}),
              },
            ];
          })
          .slice(0, 25);
      }
      case "list_document_inputs":
        return attached
          ? [
              {
                title: attached.title,
                kind: attached.kind,
                length: attached.body.length,
              },
            ]
          : [];
      case "parse_document":
        return attached?.body
          ? excerpt(attached.body, a)
          : "错误：请先通过 + 添加文本资料或识别页面";
      case "ocr_document":
      case "review_ocr": {
        const p =
          attached?.kind === "扫描页"
            ? pages().find((v) => v.id === attached.id)
            : undefined;
        if (!p) return "错误：请从 + 选择一张已导入的待识别页面";
        if (!p.blocks.length && action === "ocr_document") {
          const key = (await credentials()).ocr;
          if (!key) return "错误：请配置 ModelBest";
          if (
            !(await confirm(
              "上传此页给 ModelBest 并将识别文字发给 MiniMax？",
              p.name,
            ))
          )
            return "错误：用户拒绝识别";
          const source = new File(Paths.document, "page-" + p.id + ".png");
          const prev = { ...p };
          p.status = "识别中";
          putPage(p);
          try {
            const result = await rpc<{ blocks: Block[]; omission?: boolean }>(
              "ocr",
              {
                key,
                path: decodeURIComponent(source.uri.replace(/^file:\/\//, "")),
                job: p.job || undefined,
              },
              message.id + "-ocr",
              (e) => {
                if (e.job) {
                  p.job = e.job;
                  putPage(p);
                }
                if (e.label) record({ label: e.label });
              },
            );
            p.blocks = result.blocks;
            p.job = "";
            p.status = result.omission ? "疑似有漏识内容，请核对" : "待核对";
          } catch {
            p.status = "待恢复";
            return "错误：识别中断，在资源页可续查";
          } finally {
            if (pages().some((v) => v.id === prev.id)) putPage(p);
          }
        }
        return p.blocks.length
          ? {
              status: p.status,
              blocks: p.blocks.map((b) => ({
                text: b.text,
                score: b.score,
                needsReview: !b.approved,
              })),
            }
          : "错误：此页尚未识别";
      }
      case "show_chart":
        record({ label: "图表 · " + a.title, chart: a as unknown as Chart });
        return "已显示图表";
      case "read_chat_chart":
        return workspace(all()).chart ?? "本会话暂无图表";
      case "ownsVideo":
        return workspace(all()).videos.has(a.taskId);
      case "list_video_tasks":
        return Array.from(
          workspace(all()).videos.values(),
          ({ taskId, status }) => ({ taskId, status }),
        );
      case "image":
        record({ label: "生成图片", media: { url: a.url } });
        return "已显示图片";
      case "video":
        record({
          label: "视频 · " + a.status,
          media: { taskId: a.taskId, status: a.status, url: a.url },
        });
        return { taskId: a.taskId, status: a.status };
      default:
        return fileAction(
          all(),
          action,
          a,
          record,
          permission === "BYPASS" ? async () => true : confirm,
        );
    }
  }
  let queue = Promise.resolve();
  return (event: Event) => {
    queue = queue
      .then(async () => {
        let value;
        try {
          value = await execute(event.action!, event.payload!);
        } catch {
          value = "错误：手机操作失败";
        }
        if (active())
          await native.post(
            JSON.stringify({
              id: message.id,
              op: "hostResult",
              args: { token: event.token, value },
            }),
          );
      })
      .catch(() => {});
  };
}
