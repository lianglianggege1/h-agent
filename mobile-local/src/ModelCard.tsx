import { Alert, Text, View } from "react-native";
import { Cpu, Download, Play, Square, Pause } from "lucide-react-native";
import { modelFile } from "../shared/qwen";
import {
  checkModel,
  pauseDownload,
  startModel,
  stopModel,
  useQwen,
} from "./qwen";
import { Button, c, s } from "./ui";
export function ModelCard() {
  const { phase, bytes, error, enabled, busy } = useQwen();
  const percent = Math.min(bytes / modelFile.bytes, 1);
  const status = {
    checking: "检查本机文件",
    missing: bytes ? "已暂停" : "未下载",
    downloading: "下载中",
    checkingFile: "校验文件中",
    stopped: "已停止",
    standby: "下次提问时启动",
    starting: "加载中",
    running: "运行中",
    stopping: "释放内存中",
    failed: "无法读取",
  }[phase];
  return (
    <View style={s.card}>
      <View style={s.spread}>
        <View style={s.row}>
          <Cpu size={22} color={c.accent} />
          <Text style={s.h}>Qwen3-4B</Text>
        </View>
        <Text style={s.small}>{status}</Text>
      </View>
      <Text style={s.sub}>
        Q4_K_M · 2.50 GB · {enabled ? "智能混合" : "云端模式"}
      </Text>
      <Text style={s.sub}>
        启动后，点输入框里的模型名称，选择智能判断、仅本机或云端。智能判断可能将问题自动发送给
        MiniMax。停止后释放内存，保留模型文件。
      </Text>
      {["missing", "downloading", "checkingFile"].includes(phase) && (
        <>
          <View
            style={{
              backgroundColor: c.edge,
              height: 6,
              borderRadius: 3,
              overflow: "hidden",
            }}
          >
            <View
              style={{
                width: (percent * 100 + "%") as `${number}%`,
                backgroundColor: c.accent,
                height: 6,
              }}
            />
          </View>
          <Text style={s.small}>
            {(bytes / 1e9).toFixed(2)} / 2.50 GB · {Math.floor(percent * 100)}%
          </Text>
          <Text style={s.sub}>
            从 ModelScope 下载一次。建议连接 Wi-Fi
            并保持前台，下载中断后可继续。
          </Text>
        </>
      )}
      {!!error && <Text style={{ color: c.red }}>{error}</Text>}
      {phase === "missing" && (
        <Button
          primary
          disabled={busy}
          icon={Download}
          onPress={() => void checkModel(true)}
        >
          {bytes ? "继续下载" : "下载模型"}
        </Button>
      )}
      {phase === "failed" && (
        <Button onPress={() => void checkModel()}>重新检查</Button>
      )}
      {phase === "downloading" && (
        <Button icon={Pause} onPress={pauseDownload}>
          暂停下载
        </Button>
      )}
      {(phase === "stopped" || phase === "standby") && (
        <Button
          primary
          icon={Play}
          disabled={busy}
          onPress={() => void startModel().catch(() => {})}
        >
          启动本地模型
        </Button>
      )}
      {enabled &&
        ["running", "standby", "failed", "missing"].includes(phase) && (
          <Button
            icon={Square}
            disabled={busy}
            onPress={() =>
              Alert.alert(
                "停止本地模型？",
                "保留已下载文件。已指定本机或智能判断的对话需要重新启动模型，或手动切换到云端。",
                [
                  { text: "取消" },
                  { text: "停止", onPress: () => void stopModel() },
                ],
              )
            }
          >
            停止本地模型
          </Button>
        )}
      {busy && <Text style={s.sub}>当前回答结束后即可切换模型。</Text>}
    </View>
  );
}
