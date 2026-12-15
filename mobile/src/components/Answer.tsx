import { memo, useState, type ReactNode } from 'react';
import { ScrollView, Text, View, Platform } from 'react-native';
import { Lexer, type Token } from 'marked';
import { c, s, Tap } from './ui';
import { Resource, ShareFile } from './Resource';
import { resourcePath } from '../media';
import { useStore } from '../store';

const mono = Platform.OS === 'ios' ? 'Menlo' : 'monospace';

function inline(tokens: Token[]): ReactNode {
  return tokens.map((t, i) => {
    const text = 'text' in t ? t.text : t.raw;
    const content = 'tokens' in t && t.tokens ? inline(t.tokens) : text;
    switch (t.type) {
      case 'strong':
        return (
          <Text key={i} style={{ fontWeight: '700' }}>
            {content}
          </Text>
        );
      case 'em':
        return (
          <Text key={i} style={{ fontStyle: 'italic' }}>
            {content}
          </Text>
        );
      case 'del':
        return (
          <Text key={i} style={{ textDecorationLine: 'line-through' }}>
            {content}
          </Text>
        );
      case 'codespan':
        return (
          <Text key={i} style={{ fontFamily: mono, backgroundColor: c.pale, fontSize: 14 }}>
            {text}
          </Text>
        );
      case 'link':
      case 'image':
        return (
          <Text key={i} style={s.link}>
            {content}
            {text !== t.href ? ' (' + t.href + ')' : ''}
          </Text>
        );
      case 'br':
        return '\n';
      default:
        return content;
    }
  });
}

function MarkdownImage({ href, alt }: { href: string; alt: string }) {
  const { account } = useStore();
  const [show, setShow] = useState(false);
  let url: URL;
  try {
    url = new URL(href, account?.origin);
  } catch {
    return <Text style={s.note}>{alt || '图片地址不可用'}</Text>;
  }
  const name = alt || url.pathname.split('/').pop() || '图片';
  if (url.origin === account?.origin && resourcePath(url.pathname))
    return <Resource preview name={alt || '图片'} type="IMAGE" path={url.pathname} />;
  // Explicit loading prevents tracking requests from generated text. Never attach app credentials here.
  if (url.protocol !== 'https:' || url.username || url.password)
    return (
      <Text selectable style={s.note}>
        {alt || href}
      </Text>
    );
  if (!show)
    return (
      <Tap onPress={() => setShow(true)}>
        <Text style={s.link}>加载外部图片 · {url.hostname}</Text>
      </Tap>
    );
  return <ShareFile name={name} type="IMAGE" url={url.href} previewUrl={url.href} headers={{}} />;
}

function paragraph(tokens: Token[]) {
  const parts: ReactNode[] = [];
  let group: Token[] = [];
  function flush() {
    if (group.length)
      parts.push(
        <Text key={parts.length} selectable style={s.text}>
          {inline(group)}
        </Text>,
      );
    group = [];
  }
  for (const token of tokens) {
    const image = token.type === 'link' && token.tokens?.length === 1 ? token.tokens[0] : token;
    if (image.type !== 'image') {
      group.push(token);
      continue;
    }
    flush();
    parts.push(
      <MarkdownImage key={parts.length + '-' + image.href} href={image.href} alt={image.text} />,
    );
  }
  flush();
  return parts;
}

function blocks(tokens: Token[]): ReactNode {
  return tokens.map((token, i) => {
    switch (token.type) {
      case 'paragraph':
        return (
          <View key={i} style={{ gap: 8 }}>
            {token.tokens ? (
              paragraph(token.tokens)
            ) : (
              <Text selectable style={s.text}>
                {token.raw}
              </Text>
            )}
          </View>
        );
      case 'space':
        return null;
      case 'hr':
        return <View key={i} style={{ backgroundColor: c.line, height: 1 }} />;
      case 'list':
        return (
          <View key={i} style={{ gap: 6 }}>
            {token.items.map((item: { tokens: Token[] }, index: number) => (
              <View key={index} style={[s.row, { alignItems: 'flex-start', gap: 7 }]}>
                <Text style={[s.text, { color: c.purple }]}>
                  {token.ordered ? Number(token.start) + index + '.' : '•'}
                </Text>
                <View style={s.grow}>{blocks(item.tokens)}</View>
              </View>
            ))}
          </View>
        );
      case 'blockquote':
        return (
          <View key={i} style={{ borderLeftColor: c.purple, borderLeftWidth: 2, paddingLeft: 10 }}>
            {blocks(token.tokens ?? [])}
          </View>
        );
      case 'table':
        return (
          <ScrollView horizontal key={i}>
            <View>
              {[token.header, ...token.rows].map((row, j) => (
                <View key={j} style={[s.row, { backgroundColor: j % 2 ? 'white' : c.base }]}>
                  {row.map((cell: { tokens: Token[] }, k: number) => (
                    <Text
                      selectable
                      key={k}
                      style={[s.note, { width: 140, padding: 6, color: j ? c.ink : c.purple }]}
                    >
                      {inline(cell.tokens)}
                    </Text>
                  ))}
                </View>
              ))}
            </View>
          </ScrollView>
        );
      case 'code':
        return (
          <ScrollView key={i} horizontal style={{ backgroundColor: c.ink, borderRadius: 12 }}>
            <Text
              selectable
              style={{ color: 'white', fontFamily: mono, fontSize: 13, lineHeight: 20, padding: 14 }}
            >
              {token.text}
            </Text>
          </ScrollView>
        );
      default:
        return (
          <Text key={i} selectable style={[s.text, token.type === 'heading' && s.h2]}>
            {'tokens' in token && token.tokens ? inline(token.tokens) : token.raw}
          </Text>
        );
    }
  });
}

// Render Markdown as native views only.
export const Answer = memo(function Answer({ text }: { text: string }) {
  let nodes: ReactNode;
  try {
    nodes = blocks(Lexer.lex(text));
  } catch {
    return (
      <Text selectable style={s.text}>
        {text}
      </Text>
    );
  }
  return <View style={{ gap: 10 }}>{nodes}</View>;
});
