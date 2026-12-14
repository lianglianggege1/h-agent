import type { Message } from './model.ts';

export type AgentEvent = {
  type: string;
  messages?: Message[];
  messageId?: string;
  delta?: string;
  message?: string;
};
// SSE frames may span byte chunks, including in the middle of a Chinese character.
export function frames(emit: (event: AgentEvent) => void) {
  let pending = '';
  const decoder = new TextDecoder();
  return (bytes?: Uint8Array) => {
    pending += decoder.decode(bytes, { stream: bytes !== undefined });
    if (bytes === undefined) pending += '\n\n';
    const parts = pending.split(/\r?\n\r?\n/);
    pending = parts.pop()!;
    for (const frame of parts) {
      const data = frame
        .split(/\r?\n/)
        .filter((line) => line.startsWith('data:'))
        .map((line) => line.slice(5).trimStart())
        .join('\n');
      if (data && data !== '[DONE]') emit(JSON.parse(data));
    }
  };
}
export function applyEvent(messages: Message[], event: AgentEvent) {
  if (event.type === 'MESSAGES_SNAPSHOT' && event.messages) {
    const resources = new Map(messages.map((m) => [m.id, m.resources]));
    return event.messages
      .filter((m) => ['user', 'assistant'].includes(m.role))
      .map((m) => (resources.get(m.id) ? { ...m, resources: resources.get(m.id) } : m));
  }
  if (event.type !== 'TEXT_MESSAGE_CONTENT' || !event.messageId || !event.delta) return messages;
  const id = event.messageId;
  if (!messages.some((m) => m.id === id))
    return [...messages, { id, role: 'assistant', content: event.delta }];
  return messages.map((m) => (m.id === id ? { ...m, content: m.content + event.delta } : m));
}
