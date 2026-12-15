import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { ActivityIndicator } from 'react-native';
import { Provider, useStore } from '../store';
import { c, s } from '../components/ui';

function Root() {
  const { ready, account } = useStore();
  if (!ready) return <ActivityIndicator style={s.grow} color={c.purple} />;
  return (
    <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: c.base } }}>
      <Stack.Protected guard={!!account}>
        <Stack.Screen name="(tabs)" />
        <Stack.Screen name="chat" />
        <Stack.Screen name="canvases" />
        <Stack.Screen name="team" />
      </Stack.Protected>
      <Stack.Protected guard={!account}>
        <Stack.Screen name="login" />
      </Stack.Protected>
    </Stack>
  );
}
export default function Layout() {
  return (
    <Provider>
      <StatusBar style="dark" />
      <Root />
    </Provider>
  );
}
