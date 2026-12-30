import React, {useEffect, useMemo, useState} from 'react';
import {
  ActivityIndicator, Alert, KeyboardAvoidingView, Platform, Pressable, ScrollView,
  StatusBar, StyleSheet, Text, TextInput, View,
} from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import {pick, keepLocalCopy} from '@react-native-documents/picker';
import {queryNeedsResearch, researchWeb, researchPrompt} from './src/services/search/WebResearch';
import type {SearchResult, SearchResponse} from './src/services/search/types';
import {generateLocalReply, isModelLoaded, loadLocalModel, unloadLocalModel, type InferenceSettings} from './src/services/models/LocalModel';
import {exportAcademicDocument, type ExportFormat} from './src/services/documents/DocumentGenerator';
import {WEB_SEARCH_NOTICE} from './src/services/search/SearchConsent';

type Message = {role: 'user' | 'assistant'; text: string; sources?: SearchResult[]};
type Chat = {id: string; title: string; updatedAt: number; messages: Message[]; pinned?: boolean};
type LocalFile = {name: string; uri: string; addedAt: number; kind: string};
type Tab = 'Chat' | 'Chats' | 'Files' | 'Settings';
type Page = Tab | 'Menu' | 'Model manager' | 'Import model' | 'Search settings' | 'About';
const DEFAULT_SETTINGS: InferenceSettings = {contextSize: 4096, gpuLayers: 0, temperature: 0.7, maxTokens: 1024};
const FORMATS: ExportFormat[] = ['pdf', 'docx', 'pptx', 'xlsx'];
type SearchProvider = SearchResponse['provider'];
const SEARCH_PROVIDERS: {id: SearchProvider; label: string}[] = [
  {id: 'you', label: 'You.com'}, {id: 'duckduckgo', label: 'DuckDuckGo'},
  {id: 'searxng', label: 'SearXNG'}, {id: 'brave', label: 'Brave'},
];
const INITIAL_CHAT: Chat = {
  id: 'welcome', title: 'Welcome to Jan', updatedAt: Date.now(),
  messages: [{role: 'assistant', text: "Hi! I'm Jan.\nHow can I help you today?\n\nI can explain concepts, research topics, analyze files, write code and create documents."}],
};

export default function App() {
  const [tab, setTab] = useState<Tab>('Chat');
  const [page, setPage] = useState<Page>('Chat');
  const [drawer, setDrawer] = useState(false);
  const [historyQuery, setHistoryQuery] = useState('');
  const [renameTarget, setRenameTarget] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState('');
  const [chats, setChats] = useState<Chat[]>([INITIAL_CHAT]);
  const [activeChatId, setActiveChatId] = useState('welcome');
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [searchEnabled, setSearchEnabled] = useState(true);
  const [apiKey, setApiKey] = useState('');
  const [searchProvider, setSearchProvider] = useState<SearchProvider>('you');
  const [modelPath, setModelPath] = useState('');
  const [modelName, setModelName] = useState('');
  const [modelLoaded, setModelLoaded] = useState(false);
  const [settings, setSettings] = useState<InferenceSettings>(DEFAULT_SETTINGS);
  const [files, setFiles] = useState<LocalFile[]>([]);
  const [fontScale, setFontScale] = useState<'Small' | 'Default' | 'Large'>('Default');
  const [appearance, setAppearance] = useState<'System' | 'Light' | 'Dark'>('Light');
  const [language, setLanguage] = useState<'System' | 'English' | 'বাংলা'>('System');

  const activeChat = chats.find(c => c.id === activeChatId) ?? chats[0] ?? INITIAL_CHAT;
  const messages = activeChat.messages;
  const dark = appearance === 'Dark';
  const colors = dark ? darkColors : lightColors;

  useEffect(() => {
    (async () => {
      try {
        const [key, path, name, savedSettings, autoSearch, provider, savedChats, savedFiles, savedAppearance, savedLanguage, savedFont] = await Promise.all([
          AsyncStorage.getItem('brave_search_key'), AsyncStorage.getItem('gguf_model_path'),
          AsyncStorage.getItem('gguf_model_name'), AsyncStorage.getItem('inference_settings'),
          AsyncStorage.getItem('auto_web_search'), AsyncStorage.getItem('web_search_provider'),
          AsyncStorage.getItem('jan_chats'), AsyncStorage.getItem('jan_files'),
          AsyncStorage.getItem('jan_appearance'), AsyncStorage.getItem('jan_language'), AsyncStorage.getItem('jan_font_size'),
        ]);
        setApiKey(key ?? ''); setModelPath(path ?? ''); setModelName(name ?? '');
        if (savedSettings) setSettings({...DEFAULT_SETTINGS, ...JSON.parse(savedSettings)});
        setSearchEnabled(autoSearch !== 'false');
        if (provider === 'you' || provider === 'duckduckgo' || provider === 'searxng' || provider === 'brave') setSearchProvider(provider);
        if (savedChats) { const parsed = JSON.parse(savedChats) as Chat[]; if (parsed.length) { setChats(parsed); setActiveChatId(parsed[0].id); } }
        if (savedFiles) setFiles(JSON.parse(savedFiles));
        if (savedAppearance === 'Light' || savedAppearance === 'Dark' || savedAppearance === 'System') setAppearance(savedAppearance);
        if (savedLanguage === 'English' || savedLanguage === 'বাংলা' || savedLanguage === 'System') setLanguage(savedLanguage);
        if (savedFont === 'Small' || savedFont === 'Default' || savedFont === 'Large') setFontScale(savedFont);
      } catch {}
    })();
  }, []);

  useEffect(() => {
    if (!modelPath) return;
    loadLocalModel(modelPath, settings).then(() => setModelLoaded(true)).catch(() => setModelLoaded(false));
    // Load the saved local model once when the app starts.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [modelPath]);

  useEffect(() => { AsyncStorage.setItem('jan_chats', JSON.stringify(chats)).catch(() => {}); }, [chats]);
  useEffect(() => { AsyncStorage.setItem('jan_files', JSON.stringify(files)).catch(() => {}); }, [files]);

  function updateActiveMessages(next: Message[] | ((old: Message[]) => Message[])) {
    setChats(old => old.map(chat => chat.id === activeChatId ? {...chat, messages: typeof next === 'function' ? next(chat.messages) : next, updatedAt: Date.now()} : chat));
  }
  function go(next: Page) { setPage(next); setDrawer(false); if (next === 'Chat' || next === 'Chats' || next === 'Files' || next === 'Settings') setTab(next); }
  function newChat() {
    const chat: Chat = {id: String(Date.now()), title: 'New conversation', updatedAt: Date.now(), messages: []};
    setChats(old => [chat, ...old]); setActiveChatId(chat.id); go('Chat');
  }
  function openChat(chat: Chat) { setActiveChatId(chat.id); go('Chat'); }
  function renameChat(chat: Chat) {
    setRenameTarget(chat.id); setRenameDraft(chat.title);
  }
  function confirmRename() {
    if (renameTarget && renameDraft.trim()) setChats(old => old.map(c => c.id === renameTarget ? {...c, title: renameDraft.trim()} : c));
    setRenameTarget(null); setRenameDraft('');
  }
  function removeChat(chat: Chat) {
    Alert.alert('Delete conversation?', 'This conversation will be removed from chat history.', [
      {text: 'Cancel', style: 'cancel'}, {text: 'Delete', style: 'destructive', onPress: () => {
        setChats(old => { const next = old.filter(c => c.id !== chat.id); if (!next.length) next.push({...INITIAL_CHAT, id: String(Date.now())}); if (activeChatId === chat.id) setActiveChatId(next[0].id); return next; });
      }},
    ]);
  }
  async function importModel() {
    try {
      const [file] = await pick({allowMultiSelection: false, type: ['*/*']});
      if (!file?.name || !file.name.toLowerCase().endsWith('.gguf')) { Alert.alert('Unsupported file', 'Please select a GGUF model file.'); return; }
      setBusy(true);
      const [copy] = await keepLocalCopy({files: [{uri: file.uri, fileName: file.name}], destination: 'documentDirectory'});
      if (copy.status !== 'success' || !copy.localUri) throw new Error('Could not copy the model into app storage.');
      const path = copy.localUri.startsWith('file://') ? copy.localUri : 'file://' + copy.localUri;
      await AsyncStorage.multiSet([['gguf_model_path', path], ['gguf_model_name', file.name]]);
      setModelPath(path); setModelName(file.name);
      await loadLocalModel(path, settings); setModelLoaded(true);
      Alert.alert('Model ready', file.name + ' is imported and loaded.'); go('Model manager');
    } catch (error) {
      if ((error as any)?.code !== 'DOCUMENT_PICKER_CANCELED') Alert.alert('Model import failed', error instanceof Error ? error.message : 'Unknown error');
    } finally { setBusy(false); }
  }
  async function reloadModel() {
    if (!modelPath) return importModel();
    setBusy(true);
    try { await unloadLocalModel(); await loadLocalModel(modelPath, settings); setModelLoaded(true); await AsyncStorage.setItem('inference_settings', JSON.stringify(settings)); Alert.alert('Model settings applied', 'The model has been reloaded.'); }
    catch (error) { setModelLoaded(false); Alert.alert('Could not load model', error instanceof Error ? error.message : 'Unknown error'); }
    finally { setBusy(false); }
  }
  async function saveSettings() {
    await AsyncStorage.multiSet([
      ['brave_search_key', apiKey.trim()], ['web_search_provider', searchProvider],
      ['auto_web_search', String(searchEnabled)], ['inference_settings', JSON.stringify(settings)],
      ['jan_appearance', appearance], ['jan_language', language], ['jan_font_size', fontScale],
    ]);
    Alert.alert('Settings saved', 'Your preferences have been saved.');
  }
  async function attachFile() {
    try {
      const [file] = await pick({allowMultiSelection: false, type: ['*/*']});
      if (!file?.name) return;
      const [copy] = await keepLocalCopy({files: [{uri: file.uri, fileName: file.name}], destination: 'documentDirectory'});
      if (copy.status !== 'success' || !copy.localUri) throw new Error('Could not copy the selected file.');
      const item = {name: file.name, uri: copy.localUri, addedAt: Date.now(), kind: file.name.split('.').pop()?.toUpperCase() ?? 'FILE'};
      setFiles(old => [item, ...old]);
      updateActiveMessages(old => [...old, {role: 'user', text: 'Attached file: ' + file.name}]);
    } catch (error) { if ((error as any)?.code !== 'DOCUMENT_PICKER_CANCELED') Alert.alert('Attachment failed', error instanceof Error ? error.message : 'Unknown error'); }
  }
  async function send() {
    const query = input.trim(); if (!query || busy) return;
    setInput('');
    const prior = messages.slice(-12);
    if (!chats.some(c => c.id === activeChatId)) setChats(old => [{...INITIAL_CHAT, id: activeChatId, messages: []}, ...old]);
    updateActiveMessages(old => [...old, {role: 'user', text: query}]);
    setChats(old => old.map(c => c.id === activeChatId && (c.title === 'New conversation' || c.title === 'Welcome to Jan') ? {...c, title: query.slice(0, 38)} : c));
    setBusy(true); let sources: SearchResult[] = []; let webContext = '';
    try {
      if (searchEnabled && (searchProvider !== 'brave' || apiKey.trim()) && queryNeedsResearch(query)) {
        const research = await researchWeb(query, searchProvider, apiKey.trim()); sources = research.results; webContext = researchPrompt(research);
      }
      if (!isModelLoaded()) {
        updateActiveMessages(old => [...old, {role: 'assistant', text: sources.length ? 'Web research results are available below, but local chat requires a loaded GGUF model. Import a model from Model manager.' : 'Import and load a GGUF model from Model manager to start local AI chat.', sources}]);
        return;
      }
      const system = 'You are Jan, a careful multilingual research and productivity assistant. Understand Bangla, Banglish and English. Answer in the language used by the user. Structure academic answers clearly. Never invent citations. ' + webContext;
      const promptMessages = [{role: 'system' as const, content: system}, ...prior.map(item => ({role: item.role, content: item.text})), {role: 'user' as const, content: query}];
      let streamed = '';
      updateActiveMessages(old => [...old, {role: 'assistant', text: '', sources}]);
      const completedText = await generateLocalReply(promptMessages, settings, token => {
        streamed += token;
        updateActiveMessages(old => { const next = [...old]; const last = next[next.length - 1]; if (last?.role === 'assistant') next[next.length - 1] = {...last, text: streamed}; return next; });
      });
      if (!streamed) streamed = completedText;
      updateActiveMessages(old => { const next = [...old]; const last = next[next.length - 1]; if (last?.role === 'assistant') next[next.length - 1] = {...last, text: streamed || 'The model returned an empty response.', sources}; return next; });
    } catch (error) { updateActiveMessages(old => [...old, {role: 'assistant', text: error instanceof Error ? error.message : 'The request failed.', sources}]); }
    finally { setBusy(false); }
  }
  async function exportMessage(text: string, format: ExportFormat) {
    try { await exportAcademicDocument('Jan Document', text, format); }
    catch (error) { Alert.alert('Export failed', error instanceof Error ? error.message : 'Could not generate the document.'); }
  }
  function setNumeric(key: keyof InferenceSettings, value: string) { const n = Number(value); if (!Number.isNaN(n)) setSettings(old => ({...old, [key]: n})); }

  const orderedChats = useMemo(() => [...chats].sort((a,b) => Number(!!b.pinned)-Number(!!a.pinned) || b.updatedAt-a.updatedAt), [chats]);
  const textSize = fontScale === 'Small' ? 13 : fontScale === 'Large' ? 17 : 15;
  const s = makeStyles(colors, textSize);

  const header = (title: string, right?: React.ReactNode) => (
    <View style={s.pageHeader}>
      <Pressable onPress={() => page === 'Menu' ? go('Chat') : setDrawer(true)} style={s.headerBack}><Text style={s.headerBackText}>{page === 'Menu' ? '‹' : '☰'}</Text></Pressable>
      <Text style={s.pageTitle}>{title}</Text><View style={{marginLeft: 'auto'}}>{right}</View>
    </View>
  );
  const row = (symbol: string, title: string, subtitle: string, onPress: () => void) => (
    <Pressable onPress={onPress} style={s.settingRow}><View style={s.rowIcon}><Text style={s.rowIconText}>{symbol}</Text></View><View style={{flex: 1}}><Text style={s.rowTitle}>{title}</Text><Text style={s.rowSubtitle}>{subtitle}</Text></View><Text style={s.chevron}>›</Text></Pressable>
  );
  const section = (title: string) => <Text style={s.sectionLabel}>{title.toUpperCase()}</Text>;

  function renderChat() {
    return <>
      <View style={s.chatTop}><View><Text style={s.brand}>Jan</Text><Text style={s.chatSubtitle}>{modelLoaded ? modelName : 'Your local AI assistant'}</Text></View><Pressable onPress={() => go('Model manager')} style={s.modelPill}><View style={[s.statusDot, modelLoaded && s.statusReady]}/><Text style={s.modelPillText}>{modelLoaded ? 'Model ready' : 'Add model'}</Text></Pressable></View>
      <ScrollView style={{flex: 1}} contentContainerStyle={s.chatList}>
        {messages.length === 0 ? <View style={s.welcome}><View style={s.welcomeMark}><Text style={s.welcomeMarkText}>✦</Text></View><Text style={s.welcomeTitle}>Hi! I'm Jan.</Text><Text style={s.welcomeSub}>How can I help you today?</Text></View> : null}
        {messages.map((m, i) => <View key={i} style={m.role === 'user' ? s.userMessage : s.assistantMessage}>
          {m.role === 'assistant' ? <Text style={s.assistantLabel}>Jan · Assistant</Text> : null}
          <Text style={m.role === 'user' ? s.userMessageText : s.assistantMessageText}>{m.text || (busy ? 'Thinking…' : '')}</Text>
          {!!m.sources?.length && <View style={s.sourceBox}><Text style={s.assistantLabel}>SOURCES</Text>{m.sources.map((src, j) => <Text key={src.url} style={s.sourceLink}>[{j+1}] {src.title}{'\n'}{src.url}</Text>)}</View>}
          {m.role === 'assistant' && m.text.length > 80 ? <View style={s.exportRow}>{FORMATS.map(f => <Pressable key={f} onPress={() => exportMessage(m.text, f)} style={s.smallAction}><Text style={s.smallActionText}>{f.toUpperCase()}</Text></Pressable>)}</View> : null}
        </View>)}
        {busy ? <ActivityIndicator color={colors.primary} style={{margin: 12}}/> : null}
      </ScrollView>
      <View style={s.quickActions}>
        <View style={s.quickRow}><Pressable onPress={() => {setInput('Search the web for ');}} style={s.quickChip}><Text style={s.quickChipText}>⌕  Search the web</Text></Pressable><Pressable onPress={attachFile} style={s.quickChip}><Text style={s.quickChipText}>＋  Attach file</Text></Pressable></View>
        <View style={s.quickRow}><Pressable onPress={() => {setInput('Summarize this file: ');}} style={s.quickChip}><Text style={s.quickChipText}>▤  Summarize a file</Text></Pressable><Pressable onPress={() => go('Files')} style={s.quickChip}><Text style={s.quickChipText}>▧  Create document</Text></Pressable></View>
      </View>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <View style={s.composer}><Pressable onPress={attachFile} style={s.attachButton}><Text style={s.attachText}>＋</Text></Pressable><TextInput value={input} onChangeText={setInput} placeholder="Message Jan…" placeholderTextColor={colors.placeholder} multiline style={s.input}/><Pressable onPress={send} disabled={busy} style={[s.sendButton, busy && {opacity: 0.5}]}><Text style={s.sendText}>➤</Text></Pressable></View>
      </KeyboardAvoidingView>
    </>;
  }
  function renderChats() {
    return <>{header('Chat history', <Pressable onPress={newChat} style={s.headerAction}><Text style={s.headerActionText}>＋ New</Text></Pressable>)}
      <View style={s.searchField}><Text style={s.searchGlyph}>⌕</Text><TextInput value={historyQuery} onChangeText={setHistoryQuery} placeholder="Search conversations…" placeholderTextColor={colors.placeholder} style={s.searchInput}/></View>
      <ScrollView contentContainerStyle={s.contentPad}>
        {section('Pinned')}
        {orderedChats.filter(c=>c.pinned && (c.title.toLowerCase().includes(historyQuery.toLowerCase()) || c.messages.some(m=>m.text.toLowerCase().includes(historyQuery.toLowerCase())))).map(c=>chatRow(c))}
        {section('Recent')}
        {orderedChats.filter(c=>!c.pinned && (c.title.toLowerCase().includes(historyQuery.toLowerCase()) || c.messages.some(m=>m.text.toLowerCase().includes(historyQuery.toLowerCase())))).map(c=>chatRow(c))}
        {!chats.length ? <Text style={s.emptyText}>Your conversations will appear here.</Text> : null}
      </ScrollView>
    </>;
  }
  function chatRow(c: Chat) {
    return <View key={c.id} style={s.historyRow}><Pressable onPress={() => openChat(c)} style={{flex: 1}}><Text style={s.historyTitle}>{c.title}</Text><Text style={s.historyMeta}>{new Date(c.updatedAt).toLocaleDateString()} · {c.messages.length} messages</Text></Pressable><Pressable onPress={() => setChats(old=>old.map(x=>x.id===c.id?{...x,pinned:!x.pinned}:x))} style={s.iconAction}><Text style={s.iconActionText}>{c.pinned ? '★' : '☆'}</Text></Pressable><Pressable onPress={() => Alert.alert(c.title, 'Conversation actions', [{text:'Cancel',style:'cancel'},{text:'Rename',onPress:()=>renameChat(c)},{text:'Delete',style:'destructive',onPress:()=>removeChat(c)}])} style={s.iconAction}><Text style={s.iconActionText}>•••</Text></Pressable></View>;
  }
  function renderFiles() {
    return <>{header('Documents', <Pressable onPress={attachFile} style={s.headerAction}><Text style={s.headerActionText}>＋ Add file</Text></Pressable>)}
      <ScrollView contentContainerStyle={s.contentPad}>
        {section('Create a document')}
        {row('P','Generate PDF','Reports and printable documents',()=>exportMessage(messages.filter(m=>m.role==='assistant').slice(-1)[0]?.text || 'Write your document content here.', 'pdf'))}
        {row('D','Create DOCX','Editable text documents',()=>exportMessage(messages.filter(m=>m.role==='assistant').slice(-1)[0]?.text || 'Write your document content here.', 'docx'))}
        {row('X','Build XLSX','Tables and spreadsheets',()=>exportMessage(messages.filter(m=>m.role==='assistant').slice(-1)[0]?.text || 'Write your document content here.', 'xlsx'))}
        {row('S','Create PPTX','Presentation slides',()=>exportMessage(messages.filter(m=>m.role==='assistant').slice(-1)[0]?.text || 'Write your presentation content here.', 'pptx'))}
        {section('Recent files')}
        {files.length ? files.map((f,i)=><View key={f.uri+i} style={s.fileRow}><View style={s.fileIcon}><Text style={s.fileIconText}>{f.kind.slice(0,3)}</Text></View><View style={{flex:1}}><Text style={s.historyTitle}>{f.name}</Text><Text style={s.historyMeta}>{f.kind} · {new Date(f.addedAt).toLocaleDateString()}</Text></View><Pressable onPress={()=>Alert.alert(f.name,'File is stored in app-managed storage. Preview is not available for this file type yet.')}><Text style={s.chevron}>›</Text></Pressable></View>) : <Text style={s.emptyText}>No files yet. Add a file or create your first document.</Text>}
      </ScrollView>
    </>;
  }
  function renderSettings() {
    return <>{header('Settings')}
      <ScrollView contentContainerStyle={s.contentPad}>
        {section('Model & AI')}
        {row('A','Active model',modelName ? modelName+(modelLoaded?' · Loaded':' · Not loaded') : 'No model selected',()=>go('Model manager'))}
        {row('I','Import model','Add a GGUF file',()=>go('Import model'))}
        {row('G','Generation','Temperature, top-p, max tokens',()=>Alert.alert('Generation settings','Configure the controls below in Model manager.'))}
        {row('C','Context & memory','Context length and GPU layers',()=>go('Model manager'))}
        {section('Web search')}
        {row('S','Search provider',SEARCH_PROVIDERS.find(x=>x.id===searchProvider)?.label+' · Choose provider',()=>go('Search settings'))}
        {row('A','Automatic search',searchEnabled?'Search when current information is needed':'Disabled',()=>setSearchEnabled(v=>!v))}
        {row('C','Citations','Show sources in answers',()=>Alert.alert('Citations','Sources are displayed below researched answers.'))}
        {section('App preferences')}
        <View style={s.preferenceBlock}><Text style={s.rowTitle}>Appearance</Text><View style={s.segmentRow}>{(['System','Light','Dark'] as const).map(x=><Pressable key={x} onPress={()=>setAppearance(x)} style={[s.segment,appearance===x&&s.segmentActive]}><Text style={[s.segmentText,appearance===x&&s.segmentTextActive]}>{x}</Text></Pressable>)}</View></View>
        <View style={s.preferenceBlock}><Text style={s.rowTitle}>Language</Text><View style={s.segmentRow}>{(['System','English','বাংলা'] as const).map(x=><Pressable key={x} onPress={()=>setLanguage(x)} style={[s.segment,language===x&&s.segmentActive]}><Text style={[s.segmentText,language===x&&s.segmentTextActive]}>{x}</Text></Pressable>)}</View></View>
        <View style={s.preferenceBlock}><Text style={s.rowTitle}>Font size</Text><View style={s.segmentRow}>{(['Small','Default','Large'] as const).map(x=><Pressable key={x} onPress={()=>setFontScale(x)} style={[s.segment,fontScale===x&&s.segmentActive]}><Text style={[s.segmentText,fontScale===x&&s.segmentTextActive]}>{x}</Text></Pressable>)}</View></View>
        {section('About')}
        {row('i','About Jan','Version, licenses and diagnostics',()=>go('About'))}
        <Pressable onPress={saveSettings} style={s.saveButton}><Text style={s.saveButtonText}>Save preferences</Text></Pressable>
      </ScrollView>
    </>;
  }
  function renderModelManager() {
    return <>{header('Model manager', <Pressable onPress={()=>go('Import model')} style={s.headerAction}><Text style={s.headerActionText}>＋ Import</Text></Pressable>)}
      <ScrollView contentContainerStyle={s.contentPad}>
        <View style={s.segmentRow}><View style={[s.segment,s.segmentActive]}><Text style={s.segmentTextActive}>Installed</Text></View><View style={s.segment}><Text style={s.segmentText}>Available</Text></View></View>
        <View style={s.modelCard}><View style={s.modelCardTop}><View style={s.modelIcon}><Text style={s.modelIconText}>GGUF</Text></View><View style={{flex:1}}><Text style={s.modelName}>{modelName || 'No model imported'}</Text><Text style={s.historyMeta}>{modelName ? (modelLoaded?'Active · Loaded':'Installed · Not loaded') : 'Import a local model to begin'}</Text></View><Text style={s.activeMark}>{modelLoaded?'✓':'○'}</Text></View>
          {modelName ? <><Text style={s.modelDetails}>File: {modelName}</Text><Text style={s.modelDetails}>Runtime: llama.rn · Local inference</Text><Text style={s.modelDetails}>Context: {settings.contextSize.toLocaleString()} tokens</Text><View style={s.actionsRow}><Pressable onPress={reloadModel} style={s.saveButton}><Text style={s.saveButtonText}>{modelLoaded?'Reload':'Activate'}</Text></Pressable>{modelLoaded?<Pressable onPress={async()=>{await unloadLocalModel();setModelLoaded(false);}} style={s.outlineButton}><Text style={s.outlineButtonText}>Unload</Text></Pressable>:null}<Pressable onPress={()=>Alert.alert('Remove model?','Remove this model from the app?', [{text:'Cancel',style:'cancel'},{text:'Remove',style:'destructive',onPress:async()=>{await unloadLocalModel();await AsyncStorage.multiRemove(['gguf_model_path','gguf_model_name']);setModelPath('');setModelName('');setModelLoaded(false);}}])} style={s.outlineButton}><Text style={s.outlineButtonText}>Remove</Text></Pressable></View></> : <Pressable onPress={importModel} style={s.saveButton}><Text style={s.saveButtonText}>Import GGUF model</Text></Pressable>}
        </View>
        {section('Generation')}
        {field('Context length (tokens)',String(settings.contextSize),v=>setNumeric('contextSize',v),s)}
        {field('GPU layers (0 = CPU)',String(settings.gpuLayers),v=>setNumeric('gpuLayers',v),s)}
        {field('Temperature',String(settings.temperature),v=>setNumeric('temperature',v),s)}
        {field('Maximum output tokens',String(settings.maxTokens),v=>setNumeric('maxTokens',v),s)}
        <Pressable onPress={reloadModel} style={s.saveButton}><Text style={s.saveButtonText}>Apply model settings</Text></Pressable>
        <Text style={s.helpText}>Model architecture, quantization and RAM estimates are not yet read from GGUF metadata in this build.</Text>
      </ScrollView>
    </>;
  }
  function renderImport() {
    return <>{header('Import model')}<View style={s.importBody}><Pressable onPress={importModel} style={s.dropZone}><Text style={s.dropGlyph}>⇧</Text><Text style={s.dropTitle}>Choose a GGUF file</Text><Text style={s.rowSubtitle}>From internal storage</Text><View style={s.saveButton}><Text style={s.saveButtonText}>Browse files</Text></View></Pressable><Text style={s.helpText}>Import steps</Text>{['Choose a .gguf file from device storage.','Read model metadata and quantization.','Estimate RAM needs and validate compatibility.','Copy into app-managed model storage.','Choose whether to activate the imported model.'].map((x,i)=><View key={i} style={s.stepRow}><Text style={s.stepNumber}>{i+1}</Text><Text style={s.rowSubtitle}>{x}</Text></View>)}<Text style={s.helpText}>This build currently imports GGUF files from internal storage. Remote model catalogues are not connected yet.</Text></View></>;
  }
  function renderSearchSettings() {
    return <>{header('Search settings')}<ScrollView contentContainerStyle={s.contentPad}>{section('Search provider')}<Text style={s.helpText}>Choose which provider Jan uses for automatic web research.</Text>{SEARCH_PROVIDERS.map(p=><Pressable key={p.id} onPress={()=>setSearchProvider(p.id)} style={s.settingRow}><View style={{flex:1}}><Text style={s.rowTitle}>{p.label}</Text><Text style={s.rowSubtitle}>{p.id==='you'?'Keyless MCP endpoint':p.id==='duckduckgo'?'Keyless HTML search':p.id==='searxng'?'Public SearXNG instances':'Requires an API key'}</Text></View><Text style={s.activeMark}>{searchProvider===p.id?'✓':'○'}</Text></Pressable>)}{searchProvider==='brave'?<TextInput value={apiKey} onChangeText={setApiKey} placeholder="Brave Search API key" placeholderTextColor={colors.placeholder} secureTextEntry style={s.field}/>:null}<Pressable onPress={()=>setSearchEnabled(v=>!v)} style={s.settingRow}><View style={{flex:1}}><Text style={s.rowTitle}>Automatic search</Text><Text style={s.rowSubtitle}>Search when current information is needed</Text></View><Text style={s.activeMark}>{searchEnabled?'ON':'OFF'}</Text></Pressable><Text style={s.notice}>{WEB_SEARCH_NOTICE}</Text><Pressable onPress={saveSettings} style={s.saveButton}><Text style={s.saveButtonText}>Save search settings</Text></Pressable></ScrollView></>;
  }
  function renderMenu() {
    return <>{header('Menu')}<View style={s.drawerBrand}><Text style={s.brand}>Jan</Text><Text style={s.chatSubtitle}>Your local AI assistant</Text></View>{[['＋','New chat','Start a fresh conversation.',newChat],['▤','Chat history','Search, rename, pin, export or delete chats.',()=>go('Chats')],['▧','Documents','Create and manage generated files.',()=>go('Files')],['◈','Model manager','Import and switch local GGUF models.',()=>go('Model manager')],['⌕','Search settings','Choose web search provider.',()=>go('Search settings')],['⚙','Settings','Configure model, search, appearance and privacy.',()=>go('Settings')],['i','About','App version, licenses and diagnostics.',()=>go('About')]].map(([icon,title,desc,action])=>row(String(icon),String(title),String(desc),action as ()=>void))}</>;
  }
  function renderAbout() { return <>{header('About')}<View style={s.aboutBody}><Text style={s.brand}>Jan</Text><Text style={s.rowSubtitle}>Mobile AI assistant</Text><Text style={s.helpText}>Local GGUF inference · Web research · Document tools</Text><Text style={s.helpText}>Version 0.1.0</Text></View></>; }

  return <View style={[s.root,{backgroundColor:colors.background}]}>
    <StatusBar barStyle={dark?'light-content':'dark-content'}/>
    {page==='Chat'?<>{header('Jan',<Pressable onPress={()=>go('Menu')} style={s.headerAction}><Text style={s.headerActionText}>Menu</Text></Pressable>)}{renderChat()}</>
      :page==='Chats'?renderChats()
      :page==='Files'?renderFiles()
      :page==='Settings'?renderSettings()
      :page==='Menu'?renderMenu()
      :page==='Model manager'?renderModelManager()
      :page==='Import model'?renderImport()
      :page==='Search settings'?renderSearchSettings()
      :renderAbout()}
    {(['Chat','Chats','Files','Settings'] as Page[]).includes(page) ? <View style={s.bottomNav}>{(['Chat','Chats','Files','Settings'] as Tab[]).map(t=><Pressable key={t} onPress={()=>go(t)} style={s.navItem}><Text style={[s.navIcon,page===t&&s.navActive]}>{t==='Chat'?'●':t==='Chats'?'▤':t==='Files'?'▧':'⚙'}</Text><Text style={[s.navLabel,page===t&&s.navActive]}>{t}</Text></Pressable>)}</View> : null}
    {busy && page!=='Chat' ? <View style={s.busyOverlay}><ActivityIndicator color={colors.primary}/><Text style={s.helpText}>Working…</Text></View> : null}
    {renameTarget ? <View style={s.modalBackdrop}><View style={s.renameModal}><Text style={s.rowTitle}>Rename conversation</Text><TextInput autoFocus value={renameDraft} onChangeText={setRenameDraft} placeholder="Conversation name" placeholderTextColor={colors.placeholder} style={s.field}/><View style={s.actionsRow}><Pressable onPress={()=>{setRenameTarget(null);setRenameDraft('');}} style={s.outlineButton}><Text style={s.outlineButtonText}>Cancel</Text></Pressable><Pressable onPress={confirmRename} style={s.saveButton}><Text style={s.saveButtonText}>Save</Text></Pressable></View></View></View> : null}
  </View>;
}

function field(label:string,value:string,onChange:(v:string)=>void,s:ReturnType<typeof makeStyles>) {
  return <View style={{gap:5}}><Text style={s.fieldLabel}>{label}</Text><TextInput value={value} onChangeText={onChange} keyboardType="decimal-pad" style={s.field}/></View>;
}
const lightColors = {background:'#F7F9FC',surface:'#FFFFFF',surfaceAlt:'#F0F4FA',text:'#182235',muted:'#78859A',line:'#E1E7F0',primary:'#3979E6',primarySoft:'#EAF1FF',placeholder:'#9AA6B7',success:'#23976B'};
const darkColors = {background:'#10151D',surface:'#1B2531',surfaceAlt:'#202B39',text:'#F3F6FB',muted:'#9BA8B9',line:'#354151',primary:'#7DA7EC',primarySoft:'#233E69',placeholder:'#758195',success:'#5FC69B'};
function makeStyles(c:typeof lightColors|typeof darkColors,fontSize:number) {
  return StyleSheet.create({
    root:{flex:1}, pageHeader:{height:58,paddingHorizontal:18,flexDirection:'row',alignItems:'center',borderBottomWidth:1,borderBottomColor:c.line,gap:12},
    headerBack:{width:30,height:34,alignItems:'flex-start',justifyContent:'center'},headerBackText:{fontSize:22,color:c.text},pageTitle:{fontSize:18,fontWeight:'700',color:c.text},
    headerAction:{paddingHorizontal:12,paddingVertical:8,borderRadius:10,backgroundColor:c.primarySoft},headerActionText:{fontSize:12,fontWeight:'700',color:c.primary},
    chatTop:{paddingHorizontal:20,paddingTop:14,paddingBottom:10,flexDirection:'row',justifyContent:'space-between',alignItems:'center'},
    brand:{fontSize:24,fontWeight:'800',color:c.text,letterSpacing:-0.5},chatSubtitle:{fontSize:11,color:c.muted,marginTop:3},
    modelPill:{flexDirection:'row',alignItems:'center',gap:7,paddingHorizontal:10,paddingVertical:7,borderRadius:18,backgroundColor:c.surfaceAlt},
    statusDot:{width:7,height:7,borderRadius:5,backgroundColor:'#D69A52'},statusReady:{backgroundColor:c.success},modelPillText:{fontSize:10,color:c.muted,fontWeight:'600'},
    chatList:{flexGrow:1,paddingHorizontal:18,paddingTop:12,paddingBottom:12,gap:16},welcome:{flex:1,justifyContent:'center',alignItems:'center',paddingBottom:24},
    welcomeMark:{width:48,height:48,borderRadius:16,backgroundColor:c.primarySoft,alignItems:'center',justifyContent:'center',marginBottom:16},welcomeMarkText:{fontSize:25,color:c.primary},
    welcomeTitle:{fontSize:22,fontWeight:'700',color:c.text},welcomeSub:{fontSize:14,color:c.muted,marginTop:5},
    assistantMessage:{alignSelf:'flex-start',maxWidth:'96%',paddingVertical:4},userMessage:{alignSelf:'flex-end',maxWidth:'90%',padding:13,borderRadius:17,backgroundColor:c.primarySoft},
    assistantLabel:{fontSize:10,color:c.primary,fontWeight:'700',marginBottom:7},assistantMessageText:{fontSize,lineHeight:fontSize*1.55,color:c.text},userMessageText:{fontSize,lineHeight:fontSize*1.5,color:c.text},
    sourceBox:{marginTop:12,paddingTop:10,borderTopWidth:1,borderTopColor:c.line,gap:8},sourceLink:{fontSize:11,lineHeight:16,color:c.primary},
    exportRow:{flexDirection:'row',gap:6,marginTop:10},smallAction:{paddingHorizontal:9,paddingVertical:6,borderRadius:7,backgroundColor:c.surfaceAlt},smallActionText:{fontSize:9,color:c.primary,fontWeight:'800'},
    quickActions:{paddingHorizontal:14,paddingTop:6,paddingBottom:4,gap:7},quickRow:{flexDirection:'row',gap:7},quickChip:{borderWidth:1,borderColor:c.line,borderRadius:18,paddingHorizontal:12,paddingVertical:8,backgroundColor:c.surface},quickChipText:{fontSize:11,color:c.muted,fontWeight:'600'},
    composer:{marginHorizontal:12,marginTop:7,marginBottom:9,minHeight:52,padding:6,borderWidth:1,borderColor:c.line,borderRadius:17,backgroundColor:c.surface,flexDirection:'row',alignItems:'flex-end',gap:5},
    attachButton:{width:34,height:36,alignItems:'center',justifyContent:'center'},attachText:{fontSize:22,color:c.muted},input:{flex:1,color:c.text,maxHeight:110,minHeight:36,paddingHorizontal:7,paddingVertical:8,fontSize:14},sendButton:{width:36,height:36,borderRadius:12,backgroundColor:c.primary,alignItems:'center',justifyContent:'center'},sendText:{color:'#FFFFFF',fontSize:17,fontWeight:'800'},
    bottomNav:{height:62,borderTopWidth:1,borderTopColor:c.line,backgroundColor:c.surface,flexDirection:'row',justifyContent:'space-around',alignItems:'center',paddingBottom:Platform.OS==='ios'?8:0},
    navItem:{flex:1,alignItems:'center',justifyContent:'center',gap:3},navIcon:{fontSize:17,color:c.muted},navLabel:{fontSize:10,color:c.muted,fontWeight:'500'},navActive:{color:c.primary,fontWeight:'800'},
    contentPad:{padding:16,paddingBottom:28,gap:9},sectionLabel:{fontSize:10,color:c.primary,fontWeight:'800',letterSpacing:0.6,marginTop:17,marginBottom:4},
    settingRow:{minHeight:58,paddingHorizontal:11,paddingVertical:9,borderWidth:1,borderColor:c.line,borderRadius:12,backgroundColor:c.surface,flexDirection:'row',alignItems:'center',gap:11},
    rowIcon:{width:29,height:29,borderRadius:9,backgroundColor:c.primarySoft,alignItems:'center',justifyContent:'center'},rowIconText:{fontSize:12,fontWeight:'800',color:c.primary},
    rowTitle:{fontSize:13,fontWeight:'700',color:c.text},rowSubtitle:{fontSize:10,color:c.muted,marginTop:3,lineHeight:15},chevron:{fontSize:22,color:c.muted,paddingHorizontal:5},
    searchField:{height:43,marginHorizontal:16,marginTop:13,marginBottom:6,paddingHorizontal:12,borderRadius:11,backgroundColor:c.surfaceAlt,flexDirection:'row',alignItems:'center',gap:8},
    searchGlyph:{fontSize:19,color:c.muted},searchInput:{flex:1,color:c.text,fontSize:13},historyRow:{flexDirection:'row',alignItems:'center',paddingVertical:12,borderBottomWidth:1,borderBottomColor:c.line,gap:9},
    historyTitle:{fontSize:13,fontWeight:'600',color:c.text},historyMeta:{fontSize:10,color:c.muted,marginTop:4},iconAction:{padding:8},iconActionText:{fontSize:15,color:c.muted},emptyText:{fontSize:12,color:c.muted,paddingVertical:22,textAlign:'center'},
    fileRow:{flexDirection:'row',alignItems:'center',gap:12,paddingVertical:12,borderBottomWidth:1,borderBottomColor:c.line},fileIcon:{width:39,height:43,borderRadius:9,backgroundColor:c.primarySoft,alignItems:'center',justifyContent:'center'},fileIconText:{fontSize:10,fontWeight:'800',color:c.primary},
    preferenceBlock:{padding:12,borderWidth:1,borderColor:c.line,borderRadius:12,backgroundColor:c.surface,gap:10},segmentRow:{flexDirection:'row',gap:6,marginTop:8},segment:{flex:1,paddingVertical:9,alignItems:'center',borderRadius:9,borderWidth:1,borderColor:c.line,backgroundColor:c.surface},segmentActive:{backgroundColor:c.primarySoft,borderColor:c.primary},segmentText:{fontSize:11,color:c.muted,fontWeight:'600'},segmentTextActive:{fontSize:11,color:c.primary,fontWeight:'800'},
    saveButton:{alignSelf:'flex-start',paddingHorizontal:15,paddingVertical:10,borderRadius:10,backgroundColor:c.primary,marginTop:10},saveButtonText:{fontSize:12,fontWeight:'800',color:'#FFFFFF'},fieldLabel:{fontSize:11,color:c.muted,marginTop:5},field:{minHeight:42,paddingHorizontal:12,borderWidth:1,borderColor:c.line,borderRadius:10,backgroundColor:c.surface,color:c.text,fontSize:13},
    modelCard:{padding:14,borderRadius:14,borderWidth:1,borderColor:c.line,backgroundColor:c.surface,gap:10,marginTop:10},modelCardTop:{flexDirection:'row',alignItems:'center',gap:10},modelIcon:{width:44,height:44,borderRadius:12,backgroundColor:c.primarySoft,alignItems:'center',justifyContent:'center'},modelIconText:{fontSize:10,fontWeight:'900',color:c.primary},modelName:{fontSize:14,fontWeight:'800',color:c.text},activeMark:{fontSize:17,color:c.success,fontWeight:'800'},modelDetails:{fontSize:11,color:c.muted},actionsRow:{flexDirection:'row',flexWrap:'wrap',gap:8},outlineButton:{paddingHorizontal:12,paddingVertical:9,borderWidth:1,borderColor:c.line,borderRadius:9,marginTop:10},outlineButtonText:{fontSize:11,color:c.text,fontWeight:'700'},
    helpText:{fontSize:11,color:c.muted,lineHeight:17,marginVertical:6},importBody:{padding:18,gap:12},dropZone:{minHeight:190,borderWidth:1,borderStyle:'dashed',borderColor:c.primary,borderRadius:16,backgroundColor:c.surface,alignItems:'center',justifyContent:'center',gap:8},dropGlyph:{fontSize:30,color:c.primary},dropTitle:{fontSize:16,fontWeight:'800',color:c.text},stepRow:{flexDirection:'row',alignItems:'center',gap:12,paddingVertical:7},stepNumber:{width:25,height:25,borderRadius:13,backgroundColor:c.primarySoft,color:c.primary,textAlign:'center',textAlignVertical:'center',fontWeight:'800',overflow:'hidden'},
    drawerBrand:{padding:20,backgroundColor:c.surfaceAlt,marginBottom:12},notice:{fontSize:10,color:c.muted,lineHeight:15,marginVertical:10},aboutBody:{flex:1,alignItems:'center',justifyContent:'center',gap:9},modalBackdrop:{position:'absolute',top:0,left:0,right:0,bottom:0,backgroundColor:'rgba(0,0,0,0.35)',alignItems:'center',justifyContent:'center',padding:24},renameModal:{width:'100%',padding:18,borderRadius:16,backgroundColor:c.surface,borderWidth:1,borderColor:c.line,gap:12},busyOverlay:{position:'absolute',top:70,left:0,right:0,alignItems:'center',gap:8},
  });
}
