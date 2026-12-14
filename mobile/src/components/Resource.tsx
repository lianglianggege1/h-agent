import { useState } from 'react';
import { Alert, Text } from 'react-native';
import { File, Paths } from 'expo-file-system';
import { randomUUID } from 'expo-crypto';
import { shareAsync } from 'expo-sharing';
import { problem } from '../model';
import { s, Tap } from './ui';
import { useStore } from '../store';

export function ShareFile({
  name,
  url,
  headers,
}: {
  name: string;
  url: string;
  headers: Record<string, string>;
}) {
  const [busy, setBusy] = useState(false);
  async function share() {
    setBusy(true);
    try {
      const filename = randomUUID() + '-' + name.replace(/[^\p{L}0-9_.-]/gu, '_').slice(-100);
      const file = await File.downloadFileAsync(url, new File(Paths.cache, filename), { headers });
      await shareAsync(file.uri, { dialogTitle: name });
    } catch (e) {
      Alert.alert('无法打开文件', problem(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <Tap onPress={share} disabled={busy}>
      <Text style={s.link}>{busy ? '正在下载…' : '打开或分享 · ' + name}</Text>
    </Tap>
  );
}

export function Resource({ name, path }: { name: string; path?: string }) {
  const { account } = useStore();
  if (
    !account?.token ||
    !path ||
    !/^\/api\/chat\/resources\/[\w-]+\/(download|content)(\?.*)?$/.test(path)
  )
    return <Text style={s.note}>{name}</Text>;
  return (
    <ShareFile
      name={name}
      headers={{ Authorization: 'Bearer ' + account.token }}
      url={account.origin + path}
    />
  );
}
