import React, {useEffect, useState} from 'react';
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
const DEFAULT_SETTINGS: InferenceSettings = {contextSize: 4096, gpuLayers: 0, temperature: 0.7, maxTokens: 1024};
const FORMATS: ExportFormat[] = ['pdf', 'docx', 'pptx', 'xlsx'];
type SearchProvider = SearchResponse['provider'];
const SEARCH_PROVIDERS: {id: SearchProvider; label: string}[] = [
  {id: 'you', label: 'You.com'}, {id: 'duckduckgo', label: 'DuckDuckGo'},
  {id: 'searxng', label: 'SearXNG'}, {id: 'brave', label: 'Brave (API key)'},
];

export default function App() {
  const [messages, setMessages] = useState<Message[]>([
    {role: 'assistant', text: 'Welcome to Go AI. Import a GGUF model to chat privately on-device. Enable automatic web research to add current sources when a question needs them.'},
  ]);
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [searchEnabled, setSearchEnabled] = useState(true);
  const [apiKey, setApiKey] = useState('');
  const [searchProvider, setSearchProvider] = useState<SearchProvider>('you');
  const [showSettings, setShowSettings] = useState(false);
  const [modelPath, setModelPath] = useState('');
  const [modelName, setModelName] = useState('');
  const [modelLoaded, setModelLoaded] = useState(false);
  const [settings, setSettings] = useState<InferenceSettings>(DEFAULT_SETTINGS);

  useEffect(() => {
    (async () => {
      try {
        const [key, path, name, savedSettings, autoSearch, savedProvider] = await Promise.all([
          AsyncStorage.getItem('brave_search_key'), AsyncStorage.getItem('gguf_model_path'),
          AsyncStorage.getItem('gguf_model_name'), AsyncStorage.getItem('inference_settings'),
          AsyncStorage.getItem('auto_web_search'), AsyncStorage.getItem('web_search_provider'),
        ]);
        setApiKey(key ?? '');
        setModelPath(path ?? '');
        setModelName(name ?? '');
        if (savedSettings) setSettings({...DEFAULT_SETTINGS, ...JSON.parse(savedSettings)});
        setSearchEnabled(autoSearch !== 'false');
        if (savedProvider === 'you' || savedProvider === 'duckduckgo' || savedProvider === 'searxng' || savedProvider === 'brave') setSearchProvider(savedProvider);
      } catch {}
    })();
  }, []);

  useEffect(() => {
    if (!modelPath) return;
    loadLocalModel(modelPath, settings).then(() => setModelLoaded(true)).catch(() => setModelLoaded(false));
    // Load a saved model once at startup; settings changes are applied on next reload.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [modelPath]);

  async function importModel() {
    try {
      const [file] = await pick({allowMultiSelection: false, type: ['*/*']});
      if (!file?.name || !file.name.toLowerCase().endsWith('.gguf')) {
        Alert.alert('Unsupported file', 'Please select a GGUF model file.');
        return;
      }
      setBusy(true);
      const [copy] = await keepLocalCopy({
        files: [{uri: file.uri, fileName: file.name}],
        destination: 'documentDirectory',
      });
      if (copy.status !== 'success' || !copy.localUri) throw new Error('Could not copy the model into Go AI storage.');
      const path = copy.localUri.startsWith('file://') ? copy.localUri : 'file://' + copy.localUri;
      await AsyncStorage.multiSet([['gguf_model_path', path], ['gguf_model_name', file.name]]);
      setModelPath(path);
      setModelName(file.name);
      await loadLocalModel(path, settings);
      setModelLoaded(true);
      Alert.alert('Model ready', file.name + ' is imported and loaded.');
    } catch (error) {
      if ((error as any)?.code !== 'DOCUMENT_PICKER_CANCELED') {
        Alert.alert('Model import failed', error instanceof Error ? error.message : 'Unknown error');
      }
    } finally { setBusy(false); }
  }

  async function reloadModel() {
    if (!modelPath) return importModel();
    setBusy(true);
    try {
      await unloadLocalModel();
      await loadLocalModel(modelPath, settings);
      setModelLoaded(true);
      await AsyncStorage.setItem('inference_settings', JSON.stringify(settings));
      Alert.alert('Model settings applied', 'The model has been reloaded with the selected inference settings.');
    } catch (error) {
      setModelLoaded(false);
      Alert.alert('Could not load model', error instanceof Error ? error.message : 'Unknown error');
    } finally { setBusy(false); }
  }

  async function saveKey() {
    await AsyncStorage.setItem('brave_search_key', apiKey.trim());
    await AsyncStorage.setItem('web_search_provider', searchProvider);
    await AsyncStorage.setItem('auto_web_search', String(searchEnabled));
    await AsyncStorage.setItem('inference_settings', JSON.stringify(settings));
    setShowSettings(false);
  }

  async function send() {
    const query = input.trim();
    if (!query || busy) return;
    setInput('');
    const prior = messages.slice(-12);
    setMessages(old => [...old, {role: 'user', text: query}]);
    setBusy(true);
    let sources: SearchResult[] = [];
    let webContext = '';
    try {
      if (searchEnabled && (searchProvider !== 'brave' || apiKey.trim()) && queryNeedsResearch(query)) {
        const research = await researchWeb(query, searchProvider, apiKey.trim());
        sources = research.results;
        webContext = researchPrompt(research);
      }
      if (!isModelLoaded()) {
        const fallback = sources.length
          ? 'Web research results are available below, but local chat requires a loaded GGUF model. Import and load a model in Settings.'
          : 'Import and load a GGUF model in Settings to start local AI chat.';
        setMessages(old => [...old, {role: 'assistant', text: fallback, sources}]);
        return;
      }
      const system = 'You are Go AI, a careful research and productivity assistant. Answer in the language used by the user (including Bengali). Structure academic answers with clear headings, evidence, methods and references when useful. Never invent citations. ' + webContext;
      const promptMessages = [
        {role: 'system' as const, content: system},
        ...prior.map(item => ({role: item.role, content: item.text})),
        {role: 'user' as const, content: query},
      ];
      let streamed = '';
      setMessages(old => [...old, {role: 'assistant', text: '', sources}]);
      const completedText = await generateLocalReply(promptMessages, settings, token => {
        streamed += token;
        setMessages(old => {
          const next = [...old];
          const last = next[next.length - 1];
          if (last?.role === 'assistant') next[next.length - 1] = {...last, text: streamed};
          return next;
        });
      });
      if (!streamed) streamed = completedText;
      setMessages(old => {
        const next = [...old];
        const last = next[next.length - 1];
        if (last?.role === 'assistant') next[next.length - 1] = {...last, text: streamed || 'The model returned an empty response.', sources};
        return next;
      });
    } catch (error) {
      setMessages(old => [...old, {role: 'assistant', text: error instanceof Error ? error.message : 'The request failed.', sources}]);
    } finally { setBusy(false); }
  }

  async function exportMessage(text: string, format: ExportFormat) {
    try {
      await exportAcademicDocument('Go AI Academic Document', text, format);
    } catch (error) {
      Alert.alert('Export failed', error instanceof Error ? error.message : 'Could not generate the document.');
    }
  }

  function setNumeric(key: keyof InferenceSettings, value: string) {
    const number = Number(value);
    if (!Number.isNaN(number)) setSettings(old => ({...old, [key]: number}));
  }

  return (
    <View style={styles.root}>
      <StatusBar barStyle="light-content" />
      <View style={styles.header}>
        <View><Text style={styles.brand}>GO AI</Text><Text style={styles.sub}>ON-DEVICE AI · RESEARCH · DOCUMENTS</Text></View>
        <Pressable onPress={() => setShowSettings(v => !v)} style={styles.settings}><Text style={styles.settingsText}>Settings</Text></Pressable>
      </View>
      {showSettings ? (
        <ScrollView style={styles.settingsScroll} contentContainerStyle={styles.panel}>
          <Text style={styles.panelTitle}>Local GGUF model</Text>
          <Text style={styles.muted}>{modelName ? modelName + (modelLoaded ? ' · Loaded' : ' · Not loaded') : 'No model imported'}</Text>
          <View style={styles.actions}>
            <Pressable onPress={importModel} style={styles.primary}><Text style={styles.primaryText}>Import GGUF</Text></Pressable>
            {modelPath ? <Pressable onPress={reloadModel} style={styles.secondary}><Text style={styles.secondaryText}>Reload model</Text></Pressable> : null}
            {modelLoaded ? <Pressable onPress={async () => {await unloadLocalModel(); setModelLoaded(false);}} style={styles.secondary}><Text style={styles.secondaryText}>Unload</Text></Pressable> : null}
          </View>
          <Text style={styles.panelTitle}>Inference settings · apply by reloading</Text>
          <Text style={styles.fieldLabel}>Context length (tokens)</Text>
          <TextInput value={String(settings.contextSize)} onChangeText={v => setNumeric('contextSize', v)} keyboardType="numeric" style={styles.field} />
          <Text style={styles.fieldLabel}>GPU layers (0 = CPU only)</Text>
          <TextInput value={String(settings.gpuLayers)} onChangeText={v => setNumeric('gpuLayers', v)} keyboardType="numeric" style={styles.field} />
          <Text style={styles.fieldLabel}>Temperature (0–2)</Text>
          <TextInput value={String(settings.temperature)} onChangeText={v => setNumeric('temperature', v)} keyboardType="decimal-pad" style={styles.field} />
          <Text style={styles.fieldLabel}>Maximum output tokens</Text>
          <TextInput value={String(settings.maxTokens)} onChangeText={v => setNumeric('maxTokens', v)} keyboardType="numeric" style={styles.field} />
          <View style={styles.rule} />
          <Text style={styles.panelTitle}>Automatic web research</Text>
          <Text style={styles.fieldLabel}>Search provider</Text>
          <View style={styles.providerRow}>
            {SEARCH_PROVIDERS.map(item => (
              <Pressable key={item.id} onPress={() => setSearchProvider(item.id)} style={[styles.chip, searchProvider === item.id && styles.chipActive]}>
                <Text style={[styles.chipText, searchProvider === item.id && styles.chipTextActive]}>{item.label}</Text>
              </Pressable>
            ))}
          </View>
          <Pressable onPress={() => setSearchEnabled(v => !v)} style={[styles.chip, searchEnabled && styles.chipActive]}>
            <Text style={[styles.chipText, searchEnabled && styles.chipTextActive]}>{searchEnabled ? 'Automatic search ON' : 'Automatic search OFF'}</Text>
          </Pressable>
          <Text style={styles.muted}>Search runs for current, recent, news, price, statistics and explicit lookup questions. You.com is the default (keyless, up to 100 requests/day); DuckDuckGo and SearXNG are keyless alternatives. You.com automatically falls back to SearXNG if its MCP service is unavailable. Public instances may occasionally be unavailable.</Text>
          {searchProvider === 'brave' ? <TextInput value={apiKey} onChangeText={setApiKey} placeholder="Brave Search API key" placeholderTextColor="#758195" secureTextEntry style={styles.field} /> : null}
          <Text style={styles.notice}>{WEB_SEARCH_NOTICE}</Text>
          <Pressable onPress={saveKey} style={styles.primary}><Text style={styles.primaryText}>Save settings</Text></Pressable>
        </ScrollView>
      ) : null}
      <View style={styles.toolbar}>
        <View style={styles.statusRow}>
          <View style={[styles.dot, modelLoaded && styles.dotOn]} />
          <Text style={styles.muted}>{modelLoaded ? 'Local model ready' : 'No model loaded'}</Text>
        </View>
        <Text style={styles.muted}>{searchEnabled ? 'Auto research enabled' : 'Research disabled'}</Text>
      </View>
      <ScrollView style={styles.messages} contentContainerStyle={styles.messageList}>
        {messages.map((message, index) => (
          <View key={index} style={[styles.bubble, message.role === 'user' ? styles.userBubble : styles.assistantBubble]}>
            <Text style={styles.role}>{message.role === 'user' ? 'YOU' : 'GO AI'}</Text>
            <Text style={styles.messageText}>{message.text || (busy ? 'Thinking…' : '')}</Text>
            {message.sources?.length ? (
              <View style={styles.sources}>
                <Text style={styles.sourceHeading}>SOURCES</Text>
                {message.sources.map((source, i) => (
                  <Text key={source.url} style={styles.sourceText}>[{i + 1}] {source.title}{'\n'}{source.url}</Text>
                ))}
              </View>
            ) : null}
            {message.role === 'assistant' && message.text.length > 80 ? (
              <View style={styles.exportRow}>
                {FORMATS.map(format => (
                  <Pressable key={format} onPress={() => exportMessage(message.text, format)} style={styles.exportButton}>
                    <Text style={styles.exportText}>{format.toUpperCase()}</Text>
                  </Pressable>
                ))}
              </View>
            ) : null}
          </View>
        ))}
        {busy ? <ActivityIndicator color="#9ab7ff" style={{margin: 12}} /> : null}
      </ScrollView>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <View style={styles.composer}>
          <TextInput value={input} onChangeText={setInput} placeholder="Ask in English or বাংলা…" placeholderTextColor="#7c8797" multiline style={styles.input} />
          <Pressable onPress={send} disabled={busy} style={styles.send}><Text style={styles.sendText}>↑</Text></Pressable>
        </View>
      </KeyboardAvoidingView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {flex: 1, backgroundColor: '#10151d'},
  header: {paddingHorizontal: 20, paddingTop: 16, paddingBottom: 14, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', borderBottomWidth: 1, borderBottomColor: '#27313e'},
  brand: {color: '#f3f6fb', fontSize: 21, fontWeight: '800', letterSpacing: 2},
  sub: {color: '#8290a3', fontSize: 9, letterSpacing: 1.2, marginTop: 3},
  settings: {paddingVertical: 8, paddingHorizontal: 12, borderRadius: 9, backgroundColor: '#202b39'},
  settingsText: {color: '#dce6f5', fontSize: 12, fontWeight: '600'},
  toolbar: {paddingHorizontal: 16, paddingVertical: 10, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between'},
  statusRow: {flexDirection: 'row', alignItems: 'center', gap: 7},
  dot: {width: 7, height: 7, borderRadius: 5, backgroundColor: '#d39a5d'},
  dotOn: {backgroundColor: '#5fc69b'},
  providerRow: {flexDirection: 'row', flexWrap: 'wrap', gap: 7},
  chip: {borderWidth: 1, borderColor: '#3a4655', borderRadius: 20, paddingHorizontal: 12, paddingVertical: 7, alignSelf: 'flex-start'},
  chipActive: {backgroundColor: '#233e69', borderColor: '#527fc2'},
  chipText: {color: '#aab6c5', fontSize: 11, fontWeight: '700'},
  chipTextActive: {color: '#dceaff'},
  muted: {color: '#8491a2', fontSize: 11, lineHeight: 16},
  messages: {flex: 1},
  messageList: {padding: 16, gap: 12},
  bubble: {padding: 14, borderRadius: 14, maxWidth: '96%'},
  userBubble: {alignSelf: 'flex-end', backgroundColor: '#263a55'},
  assistantBubble: {alignSelf: 'flex-start', backgroundColor: '#1b2531'},
  role: {color: '#8fa8ca', fontSize: 9, fontWeight: '800', letterSpacing: 1, marginBottom: 7},
  messageText: {color: '#e5ebf3', fontSize: 14, lineHeight: 22, includeFontPadding: true},
  sources: {marginTop: 12, paddingTop: 10, borderTopWidth: 1, borderTopColor: '#354151', gap: 8},
  sourceHeading: {color: '#8fa8ca', fontSize: 9, fontWeight: '800', letterSpacing: 1},
  sourceText: {color: '#9fc3fa', fontSize: 11, lineHeight: 16},
  exportRow: {flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 12},
  exportButton: {paddingHorizontal: 10, paddingVertical: 6, borderRadius: 7, backgroundColor: '#2b3b50'},
  exportText: {color: '#cbdcf4', fontSize: 10, fontWeight: '800'},
  composer: {margin: 12, padding: 8, borderWidth: 1, borderColor: '#354151', borderRadius: 16, backgroundColor: '#1a232e', flexDirection: 'row', alignItems: 'flex-end'},
  input: {flex: 1, color: '#f3f6fb', maxHeight: 120, paddingHorizontal: 10, paddingVertical: 8, fontSize: 14},
  send: {width: 38, height: 38, borderRadius: 12, backgroundColor: '#7da7ec', alignItems: 'center', justifyContent: 'center'},
  sendText: {color: '#10151d', fontSize: 22, fontWeight: '800'},
  settingsScroll: {maxHeight: '66%', marginHorizontal: 12, marginTop: 10, borderRadius: 14, backgroundColor: '#1b2531'},
  panel: {padding: 16, gap: 9},
  panelTitle: {color: '#f3f6fb', fontWeight: '700', fontSize: 14, marginTop: 5},
  fieldLabel: {color: '#aab6c5', fontSize: 11, marginTop: 4},
  field: {backgroundColor: '#111923', color: '#f3f6fb', borderRadius: 9, paddingHorizontal: 12, paddingVertical: 9, fontSize: 13},
  actions: {flexDirection: 'row', flexWrap: 'wrap', gap: 8},
  primary: {alignSelf: 'flex-start', paddingVertical: 9, paddingHorizontal: 14, backgroundColor: '#7da7ec', borderRadius: 9},
  primaryText: {color: '#10151d', fontWeight: '700', fontSize: 12},
  secondary: {alignSelf: 'flex-start', paddingVertical: 9, paddingHorizontal: 14, backgroundColor: '#2b3b50', borderRadius: 9},
  secondaryText: {color: '#dce6f5', fontWeight: '700', fontSize: 12},
  notice: {color: '#9ba8b9', fontSize: 10, lineHeight: 15},
  rule: {height: 1, backgroundColor: '#354151', marginVertical: 8},
});
