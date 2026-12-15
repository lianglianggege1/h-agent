import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bytes, fileName, kindOf, resourcePath } from '../src/media.ts';

test('个人聊天和团队消息支持 MIME、消息类别和文件名三种媒体识别方式', () => {
  assert.equal(kindOf({ name: '结果', mime: 'VIDEO/MP4; codecs=avc1' }), 'video');
  assert.equal(kindOf({ name: '封面', type: 'IMAGE' }), 'image');
  assert.equal(kindOf({ name: '预览', type: 'm.video' }), 'video');
  assert.equal(kindOf({ name: '预览', type: 'm.image' }), 'image');
  assert.equal(kindOf({ name: '剪辑.MOV' }), 'video');
  assert.equal(kindOf({ name: '照片.WEBP' }), 'image');
  assert.equal(kindOf({ name: '文稿.pdf' }), 'file');
  assert.equal(kindOf({ name: '图.svg', mime: 'image/svg+xml' }), 'file');
});
test('带服务前缀的资源只取后端路径，拒绝越界地址，预览和下载各用其接口', () => {
  const routes = {
    preview: '/api/chat/resources/abc-1/content',
    download: '/api/chat/resources/abc-1/download',
  };
  for (const path of [routes.preview, routes.download, 'https://other.test' + routes.preview + '?x=1'])
    assert.deepEqual(resourcePath(path), routes);
  assert.deepEqual(resourcePath(undefined, 'abc-1'), routes);
  for (const path of [
    '/api/chat/resources/../content',
    '//evil.test/a',
    'data:text/plain,a',
    '/api/chat/resources/x/content/other',
    '/api/chat/resources/a%2fb/content',
  ])
    assert.equal(resourcePath(path), undefined);
  assert.equal(resourcePath(undefined, '../other'), undefined);
});
test('导出保留中文名称和扩展名，清理路径字符，补全无后缀媒体名称', () => {
  assert.equal(fileName({ name: '旅行短片 01.mp4', mime: 'video/mp4' }), '旅行短片 01.mp4');
  assert.equal(fileName({ name: '封面', mime: 'image/png' }), '封面.png');
  assert.equal(fileName({ name: '片段', mime: 'video/quicktime' }), '片段.mov');
  assert.doesNotMatch(fileName({ name: '../a/b.jpg' }), /[\\/]/);
  assert.equal(fileName({ name: '..' }), '附件');
  assert.ok(fileName({ name: '文'.repeat(200) + '.docx' }).endsWith('.docx'));
  assert.equal(bytes(1048576), '1.0 MB');
});
