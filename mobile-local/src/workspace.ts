// A session's visible files are a projection of its SQLite-backed, immutable steps.
// Model paths are virtual names and never become native filesystem paths.
export type LocalFile = { path: string; content: string; document?: boolean };
export type ChartType = "bar" | "line" | "area" | "pie";
export type Chart = {
  type?: ChartType;
  seriesName?: string;
  additionalSeries?: { name: string; values: number[] }[];
  title: string;
  unit?: string;
  rows: { label: string; value: number }[];
};
export type Media = { url?: string; taskId?: string; status?: string };
export type Step = {
  work?: import("../shared/agents").Work;
  plan?: import("../shared/agents").Plan;
  model?: "local" | "cloud" | "routing";
  photos?: string[];
  label: string;
  text?: string;
  file?: LocalFile;
  removed?: string;
  chart?: Chart;
  media?: Media;
};
export type ToolArgs = {
  command: string;
  path: string;
  destination: string;
  content: string;
  oldString: string;
  newString: string;
  title: string;
  format?: string;
  markdown: string;
  offset?: number;
  limit?: number;
  query?: string;
  id: string;
  text: string;
  taskId: string;
  url: string;
  status: string;
};
export function workspace(steps: Step[]) {
  const files = new Map<string, LocalFile>(),
    videos = new Map<string, Media>();
  let chart: Chart | undefined;
  for (const step of steps) {
    if (step.removed) files.delete(step.removed);
    if (step.file) {
      files.delete(step.file.path);
      files.set(step.file.path, step.file);
    }
    if (step.media?.taskId) videos.set(step.media.taskId, step.media);
    if (step.chart) chart = step.chart;
  }
  return { files, videos, chart };
}
export function excerpt(
  content: string,
  { offset = 0, limit = 6000 }: ToolArgs,
) {
  const end = offset + limit;
  return {
    text: content.slice(offset, end),
    length: content.length,
    next: end < content.length ? end : null,
  };
}
export async function fileAction(
  steps: Step[],
  action: string,
  a: ToolArgs,
  record: (s: Step) => void,
  confirm: (title: string, body: string) => Promise<boolean>,
) {
  const { files } = workspace(steps);
  const current = files.get(a.path);
  const all = Array.from(files.values());
  function write(file: LocalFile, removed?: string) {
    if (file.content.length > 60000) return "错误：单个文件最多 60000 字符";
    if (file.path !== removed && files.has(file.path))
      return "错误：文件已存在，请编辑或改名";
    record({ label: "会话文件 · " + file.path, file, removed });
    return { path: file.path, length: file.content.length, delivered: true };
  }
  switch (action) {
    case "list_files":
      return all.map((f) => ({ path: f.path, length: f.content.length }));
    case "grep_files":
      return all
        .flatMap((f) => {
          const i = f.content.toLowerCase().indexOf(a.query!.toLowerCase());
          return i < 0
            ? []
            : [
                {
                  path: f.path,
                  offset: i,
                  text: f.content.slice(Math.max(0, i - 80), i + 200),
                },
              ];
        })
        .slice(0, 20);
    case "generate_document": {
      const name = a.title
        .replace(/[\\/:*?"<>|\x00-\x1f]/g, "_")
        .replace(/\.(md|txt|docx)$/i, "");
      return write({
        path: (name || "文档") + "." + (a.format || "docx"),
        content: a.markdown,
        document: true,
      });
    }
    case "read_session_document": {
      const doc = all.reverse().find((f) => f.document);
      return doc
        ? { path: doc.path, ...excerpt(doc.content, a) }
        : "错误：当前会话还没有生成文档";
    }
    case "write_file":
      return write({ path: a.path, content: a.content });
  }
  if (!current) return "错误：会话内找不到文件";
  switch (action) {
    case "read_file":
      return excerpt(current.content, a);
    case "edit_file": {
      const i = current.content.indexOf(a.oldString);
      if (i < 0 || i !== current.content.lastIndexOf(a.oldString))
        return "错误：需要唯一匹配的原文";
      return write(
        {
          ...current,
          content: current.content.replace(a.oldString, () => a.newString),
        },
        current.path,
      );
    }
    case "move_file":
      return write({ ...current, path: a.destination }, current.path);
    case "delete_file":
      if (!(await confirm("从本会话移除文件？历史版本仍保留。", a.path)))
        return "错误：用户拒绝移除";
      record({ label: "已移除 · " + a.path, removed: a.path });
      return "已移除";
    case "send_file_to_chat":
      if (!steps.at(-1)?.file || steps.at(-1)?.file !== current)
        record({ label: "文件交付 · " + a.path, file: current });
      return "已在本会话展示附件";
    default:
      return "错误：不支持的操作";
  }
}
