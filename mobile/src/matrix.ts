import { fetch } from 'expo/fetch';
import { randomUUID } from 'expo-crypto';
import { File } from 'expo-file-system';
import type { TeamSession, Attachment } from './model';
import { matrixOrigin, type Sync } from './team';

export function matrix(session: TeamSession, api: string) {
  const origin = matrixOrigin(session.homeserverUrl, api, process.env.EXPO_PUBLIC_LAN === '1');
  const headers = { Authorization: 'Bearer ' + session.accessToken };
  const enc = encodeURIComponent;
  async function call<T>(
    path: string,
    method = 'GET',
    body?: unknown,
    signal?: AbortSignal,
  ): Promise<T> {
    const file = body instanceof File;
    const timeout = new AbortController();
    const timer = setTimeout(() => timeout.abort(), 40000);
    const abort = () => timeout.abort();
    signal?.addEventListener('abort', abort);
    try {
      const response = await fetch(origin + '/_matrix/' + path, {
        method,
        headers: {
          ...headers,
          'Content-Type': file ? body.type || 'application/octet-stream' : 'application/json',
        },
        credentials: 'omit',
        signal: timeout.signal,
        body: file ? body : JSON.stringify(body),
      });
      const data = await response.json();
      if (!response.ok) throw Error(data.error || '团队服务暂时不可用');
      return data;
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener('abort', abort);
    }
  }
  return {
    origin,
    headers,
    sync(since: string, signal: AbortSignal) {
      const filter = enc(
        JSON.stringify({
          room: {
            timeline: { limit: 100 },
            state: { types: ['m.room.member'] },
            ephemeral: { types: [] },
          },
          presence: { types: [] },
        }),
      );
      return call<Sync>(
        'client/v3/sync?filter=' + filter + (since ? '&timeout=20000&since=' + enc(since) : ''),
        'GET',
        undefined,
        signal,
      );
    },
    async create(user: string, direct: Record<string, string[]>) {
      const { room_id } = await call<{ room_id: string }>('client/v3/createRoom', 'POST', {
        invite: [user],
        preset: 'trusted_private_chat',
        is_direct: true,
      });
      await call('client/v3/user/' + enc(session.userId) + '/account_data/m.direct', 'PUT', {
        ...direct,
        [user]: [...(direct[user] ?? []), room_id],
      });
      return room_id;
    },
    async upload(attachment: Attachment) {
      const file = new File(attachment.uri);
      const mime = file.type || 'application/octet-stream';
      const { content_uri } = await call<{ content_uri: string }>(
        'media/v3/upload?filename=' + enc(attachment.name),
        'POST',
        file,
      );
      return {
        body: attachment.name,
        url: content_uri,
        msgtype: /^(image|video|audio)\//.test(mime) ? 'm.' + mime.split('/')[0] : 'm.file',
        info: { mimetype: mime, size: file.size },
      };
    },
    send: (room: string, body: unknown, txn = randomUUID()) =>
      call('client/v3/rooms/' + enc(room) + '/send/m.room.message/' + txn, 'PUT', body),
  };
}
