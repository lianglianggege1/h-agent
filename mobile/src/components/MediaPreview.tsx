import { lazy, Suspense, useCallback, useState } from 'react';
import {
  Image,
  Modal,
  View,
  Text,
  ScrollView,
  ActivityIndicator,
  useWindowDimensions,
  StyleSheet,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect } from 'expo-router';
import { requireOptionalNativeModule } from 'expo';
import { Play, X } from 'lucide-react-native';
import { s, c, Tap } from './ui';
import { kindOf, type MediaInfo } from '../media';

type Props = MediaInfo & { uri: string; headers: Record<string, string> };
// Keep a single decoder active even in long threads. Release it on navigation.
const Player = lazy(() => import('./InlineVideo'));
let stopPlaying: (() => void) | undefined;
function Movie({ uri, headers, name }: Props) {
  const [attempt, start] = useState(0);
  const stop = useCallback(() => start(0), []);
  useFocusEffect(
    useCallback(
      () => () => {
        if (stopPlaying === stop) {
          stopPlaying = undefined;
          stop();
        }
      },
      [stop],
    ),
  );
  if (!attempt)
    return (
      <Tap
        label={'播放 ' + name}
        style={[StyleSheet.absoluteFill, { justifyContent: 'center', alignItems: 'center', gap: 10 }]}
        onPress={() => {
          stopPlaying?.();
          stopPlaying = stop;
          start(1);
        }}
      >
        <View style={{ padding: 16, borderRadius: 44, backgroundColor: 'white' }}>
          <Play size={26} color={c.purple} fill={c.purple} />
        </View>
        <Text style={[s.note, { color: 'white' }]}>播放视频</Text>
      </Tap>
    );
  // Older development builds can still load a new Metro bundle.
  if (!requireOptionalNativeModule('ExpoVideo'))
    return <Text style={{ color: 'white' }}>请安装新版 App 以播放视频</Text>;
  return (
    <Suspense fallback={<ActivityIndicator color="white" />}>
      <Player key={attempt} uri={uri} headers={headers} retry={() => start((n) => n + 1)} />
    </Suspense>
  );
}
export function MediaPreview(props: Props) {
  const { uri, headers, name, width, height } = props;
  const { width: screen } = useWindowDimensions();
  const kind = kindOf(props);
  const [open, setOpen] = useState(false);
  const [failed, fail] = useState(false);
  const [loading, load] = useState(true);
  const [ratio, setRatio] = useState(width && height ? width / height : undefined);
  if (kind === 'file') return null;
  const source = { uri, headers };
  const aspectRatio = Math.min(2, Math.max(0.8, ratio ?? (kind === 'video' ? 16 / 9 : 4 / 3)));
  return (
    <View
      style={{
        alignItems: 'center',
        justifyContent: 'center',
        overflow: 'hidden',
        borderRadius: 16,
        width: Math.min(420, screen - 76),
        maxWidth: '100%',
        aspectRatio,
        backgroundColor: kind === 'video' ? c.ink : c.base,
      }}
    >
      {kind === 'video' ? (
        <Movie {...props} />
      ) : failed ? (
        <Tap
          onPress={() => {
            load(true);
            fail(false);
          }}
        >
          <Text style={s.link}>图片加载失败 · 点此重试</Text>
        </Tap>
      ) : (
        <Tap
          label={'预览 ' + name}
          style={[StyleSheet.absoluteFill, { justifyContent: 'center' }]}
          onPress={() => setOpen(true)}
        >
          <Image
            source={source}
            resizeMode="contain"
            style={StyleSheet.absoluteFill}
            onLoad={(e) => {
              const { width, height } = e.nativeEvent.source;
              if (width && height) setRatio(width / height);
              load(false);
            }}
            onError={() => fail(true)}
          />
          {loading && <ActivityIndicator color={c.purple} />}
        </Tap>
      )}
      {open && (
        <Modal animationType="fade" onRequestClose={() => setOpen(false)}>
          <SafeAreaView style={[s.grow, { backgroundColor: 'black' }]}>
            <View style={[s.between, { padding: 16 }]}>
              <Text style={[s.label, s.grow, { color: 'white' }]} numberOfLines={1}>
                {name}
              </Text>
              <Tap label="关闭预览" style={s.circle} onPress={() => setOpen(false)}>
                <X color={c.ink} size={20} />
              </Tap>
            </View>
            <ScrollView
              contentContainerStyle={{ flexGrow: 1 }}
              maximumZoomScale={5}
              minimumZoomScale={1}
            >
              <Image source={source} resizeMode="contain" style={s.grow} />
            </ScrollView>
          </SafeAreaView>
        </Modal>
      )}
    </View>
  );
}
