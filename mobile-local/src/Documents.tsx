import {BillPanel} from './BillPanel'
import {LibraryPanel} from './LibraryPanel'
import type {Mode} from '../shared/agents'
import {useState} from 'react'
import {Text, View, TextInput, Alert, Image} from 'react-native'
import {File, Paths} from 'expo-file-system'
import {randomUUID} from 'expo-crypto'
import * as Picker from 'expo-document-picker'
import * as Photos from 'expo-image-picker'
import * as Sharing from 'expo-sharing'
import {
    Check,
    FileUp,
    Camera,
    BookMarked,
    ScanText,
    Trash2,
    Plus,
    FolderOpen,
    FileText,
    SquareTerminal
} from 'lucide-react-native'
import {s, c, Button, Icon, Sheet, Row} from './ui'
import {db, putResource, resources, pages, putPage, type Resource, type Page} from './storage'
import {rpc, native, credentials, type Block} from './runtime'

const kinds = ['知识', '提示词']
const symbols = [BookMarked, SquareTerminal]
const localPage = (id: string) => new File(Paths.document, 'page-' + id + '.png')

export type Collection = '知识' | '提示词' | '文档'

export function Resources({mode, promptId, attach, refresh, kind, choose}: {
    mode: Mode; promptId?: string; attach: (r: Resource) => void; refresh: () => void
    kind?: Collection; choose: (kind?: Collection) => void
}) {
    const [edit, set] = useState<Resource>()
    const [filter, search] = useState('')
    const [page, select] = useState<Page>()
    const [status, show] = useState('')
    const entries = resources()
    const list = entries.filter(r => r.kind === kind && (r.title + r.body).toLowerCase().includes(filter.toLowerCase()))
    const create = (name: string, title = '', body = '') => set({id: randomUUID(), kind: name, title, body, enabled: 0})

    function save(p: Page) {
        putPage(p);
        select({...p});
        refresh()
    }

    async function pick(camera = false) {
        try {
            let uri: string, name: string
            if (camera) {
                if (!(await Photos.requestCameraPermissionsAsync()).granted) {
                    Alert.alert('需要相机权限');
                    return
                }
                const result = await Photos.launchCameraAsync({mediaTypes: ['images']})
                if (result.canceled) return
                uri = result.assets[0].uri;
                name = '文档扫描'
            } else {
                const result = await Picker.getDocumentAsync({
                    copyToCacheDirectory: true,
                    type: ['text/*', 'image/*', 'application/pdf']
                })
                if (result.canceled) return
                const asset = result.assets[0]
                uri = asset.uri;
                name = asset.name
                if ((asset.size ?? 0) > 52428800) throw Error('文件请控制在 50 MB 以内')
                if (asset.mimeType?.startsWith('text/') || /\.(md|txt|csv)$/i.test(name)) {
                    const file = new File(uri)
                    if (file.size > 500000) throw Error('文本过大，请先拆分')
                    create('知识', name, await file.text());
                    return
                }
            }

            async function load(index: number) {
                const {path, count} = await native.page(uri, index)
                const id = randomUUID()
                const file = localPage(id)
                new File('file://' + path).move(file)
                const record = {
                    id,
                    name: name + (count > 1 ? ' · 第 ' + (index + 1) + ' 页' : ''),
                    path: file.name,
                    blocks: [],
                    job: '',
                    status: '未识别'
                }
                putPage(record)
                return {record, count}
            }

            const {record, count} = await load(0)
            refresh()
            if (count === 1) {
                select(record);
                return
            }
            Alert.alert('共 ' + count + ' 页', '已导入首页，可继续导入前 ' + Math.min(count, 20) + ' 页。仅在逐页点击识别后才会上传。', [{
                text: '只看首页',
                onPress: () => select(record)
            }, {
                text: '继续导入', onPress: () => {
                    void (async () => {
                        try {
                            for (let i = 1; i < Math.min(count, 20); i++) {
                                show('导入第 ' + (i + 1) + ' 页');
                                await load(i);
                                refresh()
                            }
                        } catch {
                            Alert.alert('部分页面未导入')
                        } finally {
                            show('')
                        }
                    })()
                }
            }])
        } catch (e) {
            Alert.alert('导入失败', String(e))
        }
    }

    async function recognize(current: Page, index?: number) {
        const key = (await credentials()).ocr
        if (!key) {
            Alert.alert('请先在设置中配置 ModelBest');
            return
        }
        const local = {...current, status: '识别中'}
        const partial = index !== undefined
        const region = partial ? current.blocks[index].region : undefined
        const source = localPage(local.id)
        show('准备上传');
        save(local)
        try {
            const result = await rpc<{ blocks: Block[] }>('ocr', {
                key,
                path: decodeURIComponent(source.uri.replace(/^file:\/\//, '')),
                job: partial ? undefined : local.job || undefined,
                crop: region
            }, randomUUID(), e => {
                if (e.type === 'job' && !partial) {
                    local.job = e.job!;
                    putPage(local)
                }
                show(e.label || '等待识别结果')
            })
            if (partial) {
                local.blocks = [...local.blocks];
                local.blocks[index] = {
                    text: result.blocks.map(b => b.text).join('\n'),
                    region,
                    approved: false,
                    score: null
                }
            } else local.blocks = result.blocks
            local.job = '';
            local.status = '待核对'
        } catch (e) {
            local.status = '待恢复';
            Alert.alert('未完成', String(e))
        } finally {
            show('');
            save(local)
        }
    }

    function ask(p: Page, index?: number) {
        Alert.alert(index === undefined ? '识别此页？' : '重识别此区域？', '将发送所选内容至 ModelBest，调用 OCR 和质量复核，可能产生费用。最多自动复核前 30 个区块，其他区块请手动核对。', [{text: '取消'}, {
            text: '继续',
            onPress: () => void recognize(p, index)
        }])
    }

    function close() {
        if (status) return
        search('')
        choose()
    }

    return <>
        <View style={{gap: 8}}>
            <Text style={s.section}>助手资料</Text>
            <LibraryPanel mode={mode} attach={attach} refresh={refresh} promptId={promptId}/>
        </View>
        <View style={{gap: 8}}>
            <Text style={s.section}>内容</Text>
            <View style={[s.card, s.group]}>
                <Row icon={BookMarked} label="知识库" meta={entries.filter(r => r.kind === '知识').length + ' 篇'}
                     onPress={() => choose('知识')}/>
                <View style={s.divider}/>
                <Row icon={SquareTerminal} label="提示词" meta={entries.filter(r => r.kind === '提示词').length + ' 条'}
                     onPress={() => choose('提示词')}/>
                <View style={s.divider}/>
                <Row icon={ScanText} label="文档与 OCR" meta={pages().length + ' 页'}
                     onPress={() => choose('文档')}/>
                <View style={s.divider}/>
                <BillPanel/>
            </View>
        </View>
        {kind && <Sheet title={kind === '文档' ? '文档与 OCR' : kind === '知识' ? '知识库' : '提示词'} close={close}>
            {kind === '文档' ? <>
                <Text style={s.sub}>支持 TXT、Markdown、图片和 PDF。导入后可对照原图修订内容。</Text>
                <View style={s.row}>
                    <Button primary disabled={!!status} icon={FileUp} onPress={() => void pick()}>导入文件</Button>
                    <Button disabled={!!status} icon={Camera} onPress={() => void pick(true)}>拍摄</Button>
                </View>
                {!!status && <Text style={s.small}>{status}</Text>}
                {!!pages().length && <View style={[s.card, s.group]}>
                    {pages().map(p => <Row key={p.id} icon={FileText} label={p.name} detail={p.status}
                                           onPress={() => select(p)}/>)}
                </View>}
            </> : <>
                <View style={s.row}>
                    <TextInput value={filter} onChangeText={search} style={[s.field, s.grow]} placeholder={'搜索' + kind}
                               placeholderTextColor={c.muted} clearButtonMode="while-editing"/>
                    <Button icon={Plus} primary onPress={() => create(kind)}>新建</Button>
                </View>
                <Text style={s.sub}>{kind === '知识' ? '启用后助手可按需检索。也可以手动附到下一条消息。' : '启用后可从智能体目录选择个人助手。'}</Text>
                {list.length ? <View style={[s.card, s.group]}>
                    {list.map(item => <Row key={item.id} icon={symbols[kinds.indexOf(kind)]} label={item.title}
                                           detail={(item.enabled ? '已启用 · ' : '本地 · ') + item.body}
                                           onPress={() => set(item)}/>)}
                </View> : <Text style={s.sub}>{filter ? '未找到匹配的内容' : '暂无' + kind}</Text>}
            </>}
            {edit && <Sheet title={'编辑' + edit.kind} close={() => set(undefined)}>
                <TextInput style={s.field} value={edit.title} placeholder="标题"
                           onChangeText={title => set({...edit, title})}/>
                <TextInput style={[s.field, {minHeight: 220, textAlignVertical: 'top'}]} value={edit.body}
                           placeholder="内容" multiline onChangeText={body => set({...edit, body})}/>
                <Button icon={Check} primary={!!edit.enabled} onPress={() => set({
                    ...edit,
                    enabled: 1 - edit.enabled
                })}>{edit.enabled ? '已启用 · 可发给模型' : '仅保存到本机'}</Button>
                <View style={[s.row, {flexWrap: "wrap"}]}><Button primary disabled={!edit.body.trim()} onPress={() => {
                    putResource({...edit, title: edit.title.trim() || edit.body.slice(0, 24)});
                    refresh();
                    choose(edit.kind === '提示词' ? '提示词' : '知识');
                    search('');
                    set(undefined)
                }}>保存</Button>
                    <Button disabled={!edit.body.trim()} icon={FolderOpen} onPress={() => {
                        set(undefined);
                        attach(edit)
                    }}>附到对话</Button>
                    <Icon label="分享" icon={FileUp} onPress={() => {
                        const file = new File(Paths.cache, 'export-' + edit.id + '.md');
                        file.write(edit.body);
                        void Sharing.shareAsync(file.uri).catch(() => Alert.alert('分享失败'))
                    }}/>
                    <Icon label="删除" icon={Trash2}
                          onPress={() => Alert.alert('删除此条内容？', '此操作无法撤销。', [{text: '取消'}, {
                              text: '删除',
                              style: 'destructive',
                              onPress: () => {
                                  db.runSync('DELETE FROM resources WHERE id=?', edit.id);
                                  refresh();
                                  set(undefined)
                              }
                          }])}/></View>
            </Sheet>}
            {page && <Sheet title="核对文档" close={() => {
                if (!status) select(undefined)
            }}>
                <Text style={s.h}>{page.name}</Text>
                <Image source={{uri: localPage(page.id).uri}} resizeMode="contain"
                       style={{height: 305, width: '100%', borderRadius: 12}}/>
                <View style={s.spread}><Button primary disabled={!!status} icon={ScanText}
                                               onPress={() => ask(page)}>{status || (page.job ? '续查结果' : page.blocks.length ? '重新识别全页' : '识别此页')}</Button>
                    <Icon label="移除页面" icon={Trash2} onPress={() => {
                        if (!status) Alert.alert('移除页面？', '已导入知识库的内容会保留。', [{text: '取消'}, {
                            text: '移除',
                            style: 'destructive',
                            onPress: () => {
                                db.runSync('DELETE FROM pages WHERE id=?', page.id);
                                const file = localPage(page.id);
                                if (file.exists) file.delete();
                                select(undefined);
                                refresh()
                            }
                        }])
                    }}/></View>
                {page.blocks.map((b, i) => {
                    const update = (fields: Partial<Block>) => save({
                        ...page,
                        blocks: page.blocks.map((v, j) => j === i ? {...b, ...fields} : v)
                    })
                    return <View key={i} style={s.card}><Text
                        style={s.sub}>区块 {i + 1} · {b.score == null ? '请手动核对' : '复核分数 ' + Math.round(100 * b.score) + '%'}</Text>
                        <TextInput style={s.field} editable={!status} multiline value={b.text}
                                   onChangeText={text => update({text, approved: false, score: null})}/>
                        <View style={s.row}><Button primary={b.approved} disabled={!!status || !b.text.trim()}
                                                    onPress={() => update({approved: !b.approved})}>{b.approved ? '已通过' : '确认内容'}</Button>
                            {b.region && <Button disabled={!!status} onPress={() => ask(page, i)}>局部重识别</Button>}
                        </View></View>
                })}
                {!!page.blocks.length &&
                    <Button primary disabled={!!status || page.blocks.some(b => !b.approved)} onPress={() => {
                        putResource({
                            id: page.id,
                            kind: '知识',
                            title: page.name,
                            body: page.blocks.map(b => b.text).join('\n\n'),
                            enabled: 0
                        })
                        putPage({...page, status: '已加入知识库'});
                        refresh();
                        select(undefined)
                    }}>加入知识库</Button>}
            </Sheet>}
        </Sheet>}
    </>
}
