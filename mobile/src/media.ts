export type MediaKind = 'image' | 'video' | 'file';
export type MediaInfo = {
  name: string;
  type?: string;
  mime?: string;
  size?: number;
  width?: number;
  height?: number;
};

const extensions: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/gif': 'gif',
  'image/webp': 'webp',
  'image/heic': 'heic',
  'video/mp4': 'mp4',
  'video/quicktime': 'mov',
  'video/webm': 'webm',
  'application/pdf': 'pdf',
};
export function kindOf({ type, mime, name }: MediaInfo): MediaKind {
  const hint = type?.toLowerCase().replace(/^m\./, '');
  const content = mime?.toLowerCase().split(';')[0];
  if (content === 'image/svg+xml' || /\.svg$/i.test(name)) return 'file';
  if (content?.startsWith('image/')) return 'image';
  if (content?.startsWith('video/')) return 'video';
  if (hint === 'image' || hint === 'video') return hint;
  if (/\.(png|jpe?g|webp|gif|heic|avif)$/i.test(name)) return 'image';
  if (/\.(mp4|mov|m4v|webm)$/i.test(name)) return 'video';
  return 'file';
}

// Public resource URLs may be absolute. Use only the resource path on the signed-in server.
export function resourcePath(path?: string, id?: string) {
  const match =
    /^(?:https?:\/\/[^/?#]+)?(\/api\/chat\/resources\/[\w-]+\/)\b(?:content|download)(?:\?[^#]*)?$/.exec(
      path ?? '',
    );
  const root = match?.[1] ?? (id && /^[\w-]+$/.test(id) ? '/api/chat/resources/' + id + '/' : undefined);
  return root ? { preview: root + 'content', download: root + 'download' } : undefined;
}

export function fileName(info: MediaInfo) {
  const clean = info.name.replace(/[^\p{L}\p{N}_.() -]/gu, '_').replace(/^[. ]+|[. ]+$/g, '') || '附件';
  const kind = kindOf(info);
  const ext =
    extensions[info.mime?.toLowerCase().split(';')[0] ?? ''] ??
    (kind === 'video' ? 'mp4' : kind === 'image' ? 'jpg' : '');
  const name =
    Array.from(clean)
      .slice(-60)
      .join('')
      .replace(/^[. ]+/, '') || '附件';
  return ext && !/\.[a-z0-9]{1,10}$/i.test(name) ? name + '.' + ext : name;
}
export function bytes(size: number) {
  if (size < 1024) return size + ' B';
  if (size < 1048576) return (size / 1024).toFixed(1) + ' KB';
  return (size / 1048576).toFixed(1) + ' MB';
}
