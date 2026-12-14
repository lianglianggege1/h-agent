import { useRef, useState } from 'react';
import {
  Text,
  View,
  TextInput,
  ScrollView,
  Image,
  Keyboard,
  KeyboardAvoidingView,
  Platform,
  type GestureResponderEvent,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { ChevronRight } from 'lucide-react-native';
import { service, type Slider, type Track } from '../api';
import { originOf, problem } from '../model';
import { useStore } from '../store';
import { c, s, Tap, Logo } from '../components/ui';

function Puzzle({ data, submit }: { data: Slider; submit: (points: Track[], start: number) => void }) {
  const [width, setWidth] = useState(0);
  const [x, setX] = useState(0);
  const points = useRef<Track[]>([]);
  const start = useRef(0);
  const scale = width / data.backgroundImageWidth;
  const piece = data.templateImageWidth * scale;
  function point(e: GestureResponderEvent, type: Track['type']) {
    const now = Date.now();
    if (type === 'down') {
      start.current = now;
      points.current = [];
    }
    const p = {
      x: e.nativeEvent.pageX / scale,
      y: e.nativeEvent.pageY / scale,
      type,
      t: now - start.current,
    };
    if (points.current.length < 511 || type === 'up') points.current.push(p);
    setX(Math.min(width - piece, Math.max(0, (p.x - points.current[0].x) * scale)));
    if (type === 'up') submit([...points.current], start.current);
  }
  return (
    <View style={s.block} onLayout={(e) => setWidth(e.nativeEvent.layout.width)}>
      <Text style={s.label}>拖动滑块，完成拼图</Text>
      {width > 0 && (
        <>
          <View
            style={{ height: data.backgroundImageHeight * scale, borderRadius: 16, overflow: 'hidden' }}
          >
            <Image source={{ uri: data.backgroundImage }} style={{ height: '100%', width }} />
            <Image
              source={{ uri: data.templateImage }}
              style={{
                width: piece,
                height: data.templateImageHeight * scale,
                position: 'absolute',
                left: x,
              }}
            />
          </View>
          <View style={{ height: 48, backgroundColor: c.pale, borderRadius: 24 }}>
            <View
              style={[s.circle, { left: x, top: 2, backgroundColor: c.purple }]}
              onStartShouldSetResponder={() => true}
              onResponderTerminationRequest={() => false}
              onResponderGrant={(e) => point(e, 'down')}
              onResponderMove={(e) => point(e, 'move')}
              onResponderRelease={(e) => point(e, 'up')}
              onResponderTerminate={() => setX(0)}
            >
              <ChevronRight size={24} color="white" />
            </View>
          </View>
        </>
      )}
    </View>
  );
}
export default function Login() {
  const { change, error, lastOrigin, rememberOrigin } = useStore();
  const iosDefault = Platform.OS === 'ios' ? process.env.EXPO_PUBLIC_IOS_API_URL : undefined;
  const [origin, setOrigin] = useState(
    lastOrigin || iosDefault || process.env.EXPO_PUBLIC_API_URL || '',
  );
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [captcha, setCaptcha] = useState<Slider>();
  const [warning, setWarning] = useState('');
  const [busy, setBusy] = useState(false);
  const verifying = useRef(false);
  async function enter(points?: Track[], time?: number) {
    if (verifying.current) return;
    verifying.current = true;
    Keyboard.dismiss();
    setWarning('');
    setBusy(true);
    try {
      if (!origin.trim()) throw Error('请填写 H Agent 服务地址');
      const address = originOf(origin, process.env.EXPO_PUBLIC_LAN === '1');
      const api = service(address);
      if (!email.includes('@') || password.length < 8) throw Error('请检查邮箱和密码，密码至少 8 位');
      if (!captcha || !points) {
        const challenge = await api.challenge(email.trim());
        await rememberOrigin(address);
        setCaptcha(challenge);
      } else await change(await api.login(email.trim(), password, captcha, points, time!));
    } catch (e) {
      setCaptcha(undefined);
      setWarning(problem(e));
    } finally {
      verifying.current = false;
      setBusy(false);
    }
  }
  return (
    <SafeAreaView style={s.grow}>
      <KeyboardAvoidingView style={s.grow} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
        <ScrollView
          keyboardShouldPersistTaps="handled"
          scrollEnabled={!captcha}
          contentContainerStyle={[
            s.pad,
            { flexGrow: 1, justifyContent: 'center', paddingHorizontal: 28 },
          ]}
        >
          <Logo size={60} />
          <Text style={s.title}>欢迎使用 H Agent</Text>
          {captcha ? (
            <>
              <Puzzle data={captcha} submit={enter} />
              <Tap disabled={busy} onPress={() => setCaptcha(undefined)}>
                <Text style={s.link}>{busy ? '正在验证…' : '返回登录'}</Text>
              </Tap>
            </>
          ) : (
            <>
              <Text style={s.note}>连接你的个人服务，继续电脑上的对话和任务。</Text>
              <TextInput
                accessibilityLabel="服务地址"
                value={origin}
                onChangeText={setOrigin}
                keyboardType="url"
                autoCorrect={false}
                autoCapitalize="none"
                placeholder="https://你的服务地址"
                placeholderTextColor={c.muted}
                style={s.field}
              />
              <TextInput
                accessibilityLabel="邮箱"
                value={email}
                onChangeText={setEmail}
                autoCorrect={false}
                autoCapitalize="none"
                keyboardType="email-address"
                placeholder="邮箱"
                placeholderTextColor={c.muted}
                style={s.field}
              />
              <TextInput
                accessibilityLabel="密码"
                value={password}
                onChangeText={setPassword}
                secureTextEntry
                placeholder="密码"
                placeholderTextColor={c.muted}
                style={s.field}
              />
              {!!(warning || error) && (
                <Text style={[s.note, { color: c.red }]}>{warning || error}</Text>
              )}
              <Tap disabled={busy} style={s.btn} onPress={() => enter()}>
                <Text style={[s.label, { color: 'white' }]}>{busy ? '正在连接…' : '继续登录'}</Text>
              </Tap>
              <Tap
                disabled={busy}
                style={[s.btn, { backgroundColor: c.pale }]}
                onPress={() => change({ origin: 'demo', email: '体验账号', token: '' })}
              >
                <Text style={s.link}>先体验 App</Text>
              </Tap>
            </>
          )}
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}
