import React, {useEffect, useState} from 'react';
import {
  ActivityIndicator, KeyboardAvoidingView, Platform, Pressable, ScrollView,
  StatusBar, StyleSheet, Text, TextInput, View,
} from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import {BraveSearch} from './src/services/search/BraveSearch';
import {WEB_SEARCH_NOTICE} from './src/services/search/SearchConsent';
import type {SearchResult} from './src/services/search/types';

type Message = {role: 'user' | 'assistant'; text: string; sources?: SearchResult[]};

export default function App() {
  const [messages, setMessages] = useState<Message[]>([
    {role: 'assistant', text: 'Welcome to Go AI. Load a local GGUF model to begin, or configure web search in Settings.'},
  ]);
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [searchEnabled, setSearchEnabled] = useState(false);
  const [apiKey, setApiKey] = useState('');
  const [showSettings, setShowSettings] = useState(false);

  useEffect(() => {
    AsyncStorage.getItem('brave_search_key').then(value => setApiKey(value ?? '')).catch(() => {});
  }, []);

  async function send() {
    const query = input.trim();
    if (!query || busy) return;
    setInput('');
    setMessages(old => [...old, {role: 'user', text: query}]);
    if (!searchEnabled) {
      setMessages(old => [...old, {role: 'assistant', text: 'Local model integration is being wired into this build. Enable web search to search the web now.'}]);
      return;
    }
    setBusy(true);
    try {
      const result = await new BraveSearch(apiKey).search(query);
      const summary = result.results.length
        ? result.results.map((item, i) => (i + 1) + '. ' + item.title + '\\n' + item.description + '\\n' + item.url).join('\\n\\n')
        : 'No results were returned.';
      setMessages(old => [...old, {role: 'assistant', text: summary, sources: result.results}]);
    } catch (error) {
      setMessages(old => [...old, {role: 'assistant', text: error instanceof Error ? error.message : 'Search failed.'}]);
    } finally {
      setBusy(false);
    }
  }

  async function saveKey() {
    await AsyncStorage.setItem('brave_search_key', apiKey.trim());
    setShowSettings(false);
  }

  return (
    <View style={styles.root}>
      <StatusBar barStyle="light-content" backgroundColor="#10151d" />
      <View style={styles.header}>
        <View><Text style={styles.brand}>GO AI</Text><Text style={styles.sub}>LOCAL INTELLIGENCE · WEB SEARCH</Text></View>
        <Pressable onPress={() => setShowSettings(v => !v)} style={styles.settings}><Text style={styles.settingsText}>Settings</Text></Pressable>
      </View>
      {showSettings ? (
        <View style={styles.panel}>
          <Text style={styles.panelTitle}>Web search provider</Text>
          <Text style={styles.muted}>Brave Search API key (stored locally on this device)</Text>
          <TextInput value={apiKey} onChangeText={setApiKey} placeholder="Paste API key" placeholderTextColor="#758195" secureTextEntry style={styles.keyInput} />
          <Pressable onPress={saveKey} style={styles.save}><Text style={styles.saveText}>Save key</Text></Pressable>
          <Text style={styles.notice}>{WEB_SEARCH_NOTICE}</Text>
        </View>
      ) : null}
      <View style={styles.toolbar}>
        <Pressable onPress={() => setSearchEnabled(v => !v)} style={[styles.chip, searchEnabled && styles.chipActive]}>
          <Text style={[styles.chipText, searchEnabled && styles.chipTextActive]}>{searchEnabled ? 'Web search ON' : 'Web search OFF'}</Text>
        </Pressable>
        <Text style={styles.muted}>Local model · Documents</Text>
      </View>
      <ScrollView style={styles.messages} contentContainerStyle={styles.messageList}>
        {messages.map((message, index) => (
          <View key={index} style={[styles.bubble, message.role === 'user' ? styles.userBubble : styles.assistantBubble]}>
            <Text style={styles.role}>{message.role === 'user' ? 'YOU' : 'GO AI'}</Text>
            <Text style={styles.messageText}>{message.text}</Text>
          </View>
        ))}
        {busy ? <ActivityIndicator color="#9ab7ff" style={{margin: 12}} /> : null}
      </ScrollView>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <View style={styles.composer}>
          <TextInput value={input} onChangeText={setInput} placeholder="Ask anything..." placeholderTextColor="#7c8797" multiline style={styles.input} />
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
  chip: {borderWidth: 1, borderColor: '#3a4655', borderRadius: 20, paddingHorizontal: 12, paddingVertical: 7},
  chipActive: {backgroundColor: '#233e69', borderColor: '#527fc2'},
  chipText: {color: '#aab6c5', fontSize: 11, fontWeight: '700'},
  chipTextActive: {color: '#dceaff'},
  muted: {color: '#8491a2', fontSize: 11},
  messages: {flex: 1},
  messageList: {padding: 16, gap: 12},
  bubble: {padding: 14, borderRadius: 14, maxWidth: '94%'},
  userBubble: {alignSelf: 'flex-end', backgroundColor: '#263a55'},
  assistantBubble: {alignSelf: 'flex-start', backgroundColor: '#1b2531'},
  role: {color: '#8fa8ca', fontSize: 9, fontWeight: '800', letterSpacing: 1, marginBottom: 7},
  messageText: {color: '#e5ebf3', fontSize: 14, lineHeight: 21},
  composer: {margin: 12, padding: 8, borderWidth: 1, borderColor: '#354151', borderRadius: 16, backgroundColor: '#1a232e', flexDirection: 'row', alignItems: 'flex-end'},
  input: {flex: 1, color: '#f3f6fb', maxHeight: 120, paddingHorizontal: 10, paddingVertical: 8, fontSize: 14},
  send: {width: 38, height: 38, borderRadius: 12, backgroundColor: '#7da7ec', alignItems: 'center', justifyContent: 'center'},
  sendText: {color: '#10151d', fontSize: 22, fontWeight: '800'},
  panel: {padding: 16, margin: 12, borderRadius: 14, backgroundColor: '#1b2531', gap: 9},
  panelTitle: {color: '#f3f6fb', fontWeight: '700', fontSize: 15},
  keyInput: {backgroundColor: '#111923', color: '#f3f6fb', borderRadius: 9, paddingHorizontal: 12, paddingVertical: 10},
  save: {alignSelf: 'flex-start', paddingVertical: 9, paddingHorizontal: 16, backgroundColor: '#7da7ec', borderRadius: 9},
  saveText: {color: '#10151d', fontWeight: '700'},
  notice: {color: '#9ba8b9', fontSize: 11, lineHeight: 16},
});
