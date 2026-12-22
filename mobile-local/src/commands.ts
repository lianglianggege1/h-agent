import type { LocalFile } from "./workspace";
// Deliberately interpret a small, read-only text pipeline. Never spawn a shell
// or expose host paths, process state, credentials, environment or network.
export function pipeline(files: Map<string, LocalFile>, command: string) {
  if (/[;&<>$`\n\r\\]/.test(command) || command.split("|").length > 6)
    return "错误：不支持此命令或管道";
  let input: string | undefined;
  for (const part of command.split("|")) {
    const [op, ...args] = part.trim().split(/\s+/);
    if (op === "pwd" && !args.length) {
      input = "/";
      continue;
    }
    if (op === "ls" && (!args.length || args.join(" ") === ".")) {
      input = Array.from(files.keys()).join("\n");
      continue;
    }
    if (!["cat", "head", "tail", "wc", "sort", "uniq", "grep"].includes(op))
      return "错误：仅支持会话内只读文本命令";
    const pattern = op === "grep" ? args.shift() : undefined;
    const flag = op === "wc" ? args.shift() : undefined;
    const count =
      (op === "head" || op === "tail") && args[0] === "-n"
        ? (args.shift(), Number(args.shift()))
        : 10;
    if (!Number.isInteger(count) || count < 1 || count > 500 || args.length > 1)
      return "错误：命令参数不受支持";
    const content: string | undefined = args.length
      ? files.get(args[0].replace(/^\.\//, ""))?.content
      : input;
    if (content === undefined) return "错误：请指定当前会话文件或输入管道";
    const lines: string[] = content.split(/\r?\n/);
    if (lines.at(-1) === "") lines.pop();
    switch (op) {
      case "cat":
        input = content;
        break;
      case "head":
        input = lines.slice(0, count).join("\n");
        break;
      case "tail":
        input = lines.slice(-count).join("\n");
        break;
      case "sort":
        input = lines.sort().join("\n");
        break;
      case "uniq":
        input = lines
          .filter((v, i) => i === 0 || v !== lines[i - 1])
          .join("\n");
        break;
      case "grep":
        if (!pattern) return "错误：缺少关键词";
        input = lines.filter((v) => v.includes(pattern)).join("\n");
        break;
      case "wc":
        if (flag === "-l") input = String((content.match(/\n/g) || []).length);
        else if (flag === "-w")
          input = String((content.match(/\S+/g) || []).length);
        else if (flag === "-m") input = String(Array.from(content).length);
        else return "错误：wc 需要 -l、-w 或 -m";
    }
  }
  return input?.slice(0, 12000) || "（无输出）";
}
