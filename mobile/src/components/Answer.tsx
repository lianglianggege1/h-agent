import { memo, type ReactNode } from 'react';
import { ScrollView, Text, View, Platform } from 'react-native';
import { Lexer, type Token } from 'marked';
import { c, s } from './ui';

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

function blocks(tokens: Token[]): ReactNode {
  return tokens.map((token, i) => {
    switch (token.type) {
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

// Never mount HTML or load remote images embedded in model text.
export const Answer = memo(function Answer({ text }: { text: string }) {
  try {
    return <View style={{ gap: 10 }}>{blocks(Lexer.lex(text))}</View>;
  } catch {
    return (
      <Text selectable style={s.text}>
        {text}
      </Text>
    );
  }
});
