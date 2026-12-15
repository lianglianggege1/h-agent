import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, Platform, Text, View, useWindowDimensions } from 'react-native';
import { requireOptionalNativeModule } from 'expo';
import { Directory, File, Paths } from 'expo-file-system';
import { randomUUID } from 'expo-crypto';
import { shareAsync } from 'expo-sharing';
import { Check, Download, Share2, X, FileText } from 'lucide-react-native';
import { s, c, Tap } from './ui';
import { useStore } from '../store';
import { MediaPreview } from './MediaPreview';
import { fileName, kindOf, resourcePath, bytes, type MediaInfo } from '../media';

type Props = MediaInfo & { url: string; headers: Record<string, string>; previewUrl?: string };
type Intent = 'save' | 'share' | 'folder';
type Progress = { bytesWritten: number; totalBytes: number };

function remove(dir?: Directory) {
  try {
    if (dir?.exists) dir.delete();
  } catch {
    /* Cache files can already have been evicted. */
  }
}

export function ShareFile(props: Props) {
  const { url, headers, size, previewUrl } = props;
  const name = fileName(props);
  const { width } = useWindowDimensions();
  const media = kindOf(props) !== 'file';
  const pending = useRef<AbortController | null>(null);
  const cached = useRef<{ file: File; directory: Directory } | null>(null);
  const [progress, setProgress] = useState<Progress>();
  const [busy, setBusy] = useState<Intent>();
  const [saved, setSaved] = useState(false);
  const [exported, setExported] = useState(false);
  const [failed, setFailed] = useState<{ intent: Intent; cached: boolean }>();
  useEffect(
    () => () => {
      pending.current?.abort();
      remove(cached.current?.directory);
      cached.current = null;
    },
    [],
  );
  async function deliver(intent: Intent) {
    if (pending.current) return;
    const controller = new AbortController();
    const { signal } = controller;
    pending.current = controller;
    setFailed(undefined);
    setBusy(intent);
    let folder: Directory | undefined;
    try {
      let file = cached.current?.file;
      if (!file?.exists) {
        folder = new Directory(Paths.cache, 'h-agent-' + randomUUID());
        folder.create();
        setProgress({ bytesWritten: 0, totalBytes: size ?? 0 });
        file = await File.downloadFileAsync(url, new File(folder, name), {
          headers,
          signal,
          onProgress: (p) => {
            if (!signal.aborted) setProgress(p);
          },
        });
        if (signal.aborted) return;
        if (!file.size || (size && file.size !== size)) throw Error('下载不完整');
        cached.current = { file, directory: folder };
        folder = undefined;
      }
      setProgress(undefined);
      if (intent === 'share') {
        await shareAsync(file.uri, { dialogTitle: name, mimeType: props.mime });
      } else if (media && intent === 'save') {
        if (!requireOptionalNativeModule('ExpoMediaLibraryNext')) {
          Alert.alert('请安装新版 App 以保存到相册', '也可以选择「另存文件」。');
          return;
        }
        const library = await import('expo-media-library');
        if (Platform.OS === 'ios' || Number(Platform.Version) < 29) {
          const permission = await library.requestPermissionsAsync(true, []);
          if (!permission.granted) {
            Alert.alert('没有相册写入权限', '请在系统设置中允许添加照片，或选择「另存文件」。');
            return;
          }
        }
        if (signal.aborted) return;
        await library.Asset.create(file.uri);
        setSaved(true);
      } else {
        const directory = await Directory.pickDirectoryAsync();
        if (signal.aborted) return;
        await file.copy(directory);
        if (media) setExported(true);
        else setSaved(true);
      }
    } catch (e) {
      if (signal.aborted || /cancel|取消/i.test(String(e))) return;
      setFailed({ intent, cached: !!cached.current?.file.exists });
    } finally {
      remove(folder);
      if (pending.current === controller) {
        pending.current = null;
        setBusy(undefined);
        setProgress(undefined);
      }
    }
  }
  const total = progress && progress.totalBytes > 0 ? progress.totalBytes : (size ?? 0);
  const percent =
    progress && total ? Math.min(100, Math.floor((progress.bytesWritten / total) * 100)) : undefined;
  const title = media ? '保存到相册' : '下载到文件夹';
  return (
    <View
      style={[
        { gap: 7 },
        media && previewUrl ? { width: Math.min(420, width - 76), maxWidth: '100%' } : undefined,
      ]}
    >
      {previewUrl && media && <MediaPreview {...props} uri={previewUrl} />}
      <View
        style={{
          borderRadius: 14,
          backgroundColor: c.base,
          paddingHorizontal: 12,
          paddingVertical: 9,
          gap: 6,
        }}
      >
        <View style={s.between}>
          {!media && <FileText size={18} color={c.muted} />}
          <Text numberOfLines={1} ellipsizeMode="middle" style={[s.note, s.grow, { color: c.ink }]}>
            {name}
          </Text>
          {!!size && <Text style={s.note}>{bytes(size)}</Text>}
        </View>
        {progress ? (
          <View style={{ gap: 6 }}>
            <View style={s.between}>
              <Text style={s.link}>
                下载中 · {percent === undefined ? bytes(progress.bytesWritten) : percent + '%'}
              </Text>
              <Tap
                label="取消下载"
                style={[s.row, { gap: 4, minHeight: 34 }]}
                onPress={() => pending.current?.abort()}
              >
                <X size={16} color={c.muted} />
                <Text style={s.note}>取消</Text>
              </Tap>
            </View>
            <View style={{ height: 4, backgroundColor: c.line, borderRadius: 5 }}>
              <View
                style={{
                  height: 4,
                  borderRadius: 5,
                  backgroundColor: c.purple,
                  width: `${percent ?? 5}%`,
                }}
              />
            </View>
          </View>
        ) : busy ? (
          <View style={[s.row, { minHeight: 36 }]}>
            <ActivityIndicator color={c.purple} />
            <Text style={s.note}>{busy === 'share' ? '正在打开分享…' : '正在保存…'}</Text>
          </View>
        ) : (
          <View style={[s.between, { flexWrap: 'wrap' }]}>
            <Tap
              disabled={saved}
              style={[s.row, { gap: 6, minHeight: 36 }]}
              onPress={() => void deliver('save')}
            >
              {saved ? <Check size={17} color={c.mint} /> : <Download size={17} color={c.purple} />}
              <Text style={[s.link, saved && { color: c.mint }]}>
                {saved ? (media ? '已保存到相册' : '已保存') : title}
              </Text>
            </Tap>
            {media && (
              <Tap
                label={'另存文件 ' + name}
                style={{ minHeight: 36, justifyContent: 'center' }}
                onPress={() => void deliver('folder')}
              >
                <Text style={[s.link, exported && { color: c.mint }]}>
                  {exported ? '已另存' : '另存文件'}
                </Text>
              </Tap>
            )}
            <Tap
              label={'分享 ' + name}
              style={[s.row, { gap: 6, minHeight: 36 }]}
              onPress={() => void deliver('share')}
            >
              <Share2 size={16} color={c.purple} />
              <Text style={s.link}>分享</Text>
            </Tap>
          </View>
        )}
        {failed && (
          <Tap onPress={() => void deliver(failed.intent)}>
            <Text style={[s.note, { color: c.red }]}>
              {failed.cached
                ? failed.intent !== 'share'
                  ? '保存失败，请检查同名文件、权限或存储空间'
                  : '无法打开分享'
                : '下载失败，请检查网络或同步会话'}{' '}
              · 点此重试
            </Text>
          </Tap>
        )}
      </View>
    </View>
  );
}

export function Resource({
  path,
  id,
  preview = false,
  ...info
}: MediaInfo & { path?: string; id?: string; preview?: boolean }) {
  const { account } = useStore();
  const routes = resourcePath(path, id);
  if (!account?.token || !routes) return <Text style={s.note}>{info.name}</Text>;
  return (
    <ShareFile
      key={account.origin + routes.download}
      {...info}
      url={account.origin + routes.download}
      headers={{ Authorization: 'Bearer ' + account.token }}
      previewUrl={preview ? account.origin + routes.preview : undefined}
    />
  );
}
