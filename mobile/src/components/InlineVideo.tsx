import { ActivityIndicator, StyleSheet, Text } from 'react-native';
import { useEvent } from 'expo';
import { VideoView, useVideoPlayer } from 'expo-video';
import { s, Tap } from './ui';

export default function InlineVideo({
  uri,
  headers,
  retry,
}: {
  uri: string;
  headers: Record<string, string>;
  retry: () => void;
}) {
  const player = useVideoPlayer({ uri, headers, contentType: 'progressive' }, (p) => p.play());
  const { status } = useEvent(player, 'statusChange', { status: player.status });
  if (status === 'error')
    return (
      <Tap style={{ padding: 16 }} onPress={retry}>
        <Text style={[s.label, { color: 'white', textAlign: 'center' }]}>播放失败 · 点此重试</Text>
        <Text style={[s.note, { color: 'white' }]}>也可以先下载，再用系统播放器打开</Text>
      </Tap>
    );
  return (
    <>
      <VideoView
        player={player}
        style={StyleSheet.absoluteFill}
        nativeControls
        contentFit="contain"
        fullscreenOptions={{ enable: true }}
      />
      {status === 'loading' && <ActivityIndicator color="white" pointerEvents="none" />}
    </>
  );
}
