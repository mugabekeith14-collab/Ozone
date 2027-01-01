import React, { useState, useEffect, useRef } from "react";
import { View, Text, TextInput, TouchableOpacity, FlatList, ScrollView, Modal, Alert,
  KeyboardAvoidingView, Platform, StatusBar, ActivityIndicator, Clipboard, ToastAndroid } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import AsyncStorage from "@react-native-async-storage/async-storage";
import * as Speech from "expo-speech";
import * as DocumentPicker from "expo-document-picker";
import * as FileSystem from "expo-file-system";
import * as ImagePicker from "expo-image-picker";
import { fetch as expoFetch } from "expo/fetch";
import { ExpoSpeechRecognitionModule as Mic, useSpeechRecognitionEvent } from "expo-speech-recognition";

const API = "https://ozone.administratorchannel.workers.dev";
const DIM = "#8a8a8a", SOFT = "#161616";
const mono = { fontFamily: "monospace", color: "#fff" };
const row = { flexDirection: "row", alignItems: "center" };
const utf8 = (s) => { try { return decodeURIComponent(escape(s)); } catch { return s; } };
const clean = (s) => s.replace(/\*\*|__|`|^#+\s*/gm, "");

const Icon = ({ name, onPress, size = 24, color = "#fff" }) => (
  <TouchableOpacity onPress={onPress} style={{ padding: 8 }}>
    <Ionicons name={name} size={size} color={color} />
  </TouchableOpacity>
);

// Add new menu or settings lines with <Item />
const Item = ({ icon, label, value, onPress, onLongPress }) => (
  <TouchableOpacity onPress={onPress} onLongPress={onLongPress} style={[row, { paddingVertical: 14 }]}>
    <Ionicons name={icon} size={20} color="#fff" />
    <Text numberOfLines={1} style={{ flex: 1, color: "#fff", fontSize: 16, marginLeft: 14 }}>{label}</Text>
    {value && <Text style={[mono, { color: DIM }]}>{value}</Text>}
  </TouchableOpacity>
);

export default function App() {
  const [chats, setChats] = useState([]);
  const [current, setCurrent] = useState(() => String(Date.now()));
  const [cfg, setCfg] = useState({ mode: "high", voice: true });
  const [panel, setPanel] = useState("");
  const [text, setText] = useState("");
  const [loading, setLoading] = useState(false);
  const [attach, setAttach] = useState(null);
  const [call, setCall] = useState("");
  const [ready, setReady] = useState(false);
  const chatsRef = useRef([]);
  const idRef = useRef(current);
  const cfgRef = useRef(cfg);
  const onCall = useRef(false);
  const busy = useRef(false);
  const atEnd = useRef(true);
  const list = useRef(null);
  cfgRef.current = cfg;
  idRef.current = current;
  const messages = chats.find((c) => c.id === current)?.msgs || [];

  const store = (all) => { chatsRef.current = all; setChats(all); };
  const save = (id, msgs) => {
    const title = (msgs[0].display || msgs[0].content).slice(0, 40);
    const all = chatsRef.current;
    store(all.some((c) => c.id === id)
      ? all.map((c) => (c.id === id ? { ...c, msgs } : c))
      : [{ id, title, msgs }, ...all]);
  };

  useEffect(() => {
    (async () => {
      const [a, b, old] = await Promise.all(
        ["ozone_chats_v2", "ozone_cfg", "ozone_chat_v1"].map((k) => AsyncStorage.getItem(k)));
      if (a) store(JSON.parse(a));
      else if (old && JSON.parse(old).length) store([{ id: "1", title: "Earlier chat", msgs: JSON.parse(old) }]);
      if (b) setCfg(JSON.parse(b));
      setReady(true);
    })();
  }, []);
  useEffect(() => {
    if (!ready) return;
    const t = setTimeout(() => AsyncStorage.setItem("ozone_chats_v2", JSON.stringify(chats)), 500);
    return () => clearTimeout(t);
  }, [chats, ready]);
  useEffect(() => { if (ready) AsyncStorage.setItem("ozone_cfg", JSON.stringify(cfg)); }, [cfg, ready]);

  async function ask(content, display, image, stream = true) {
    const id = idRef.current;
    const old = chatsRef.current.find((c) => c.id === id)?.msgs || [];
    const next = [...old, { role: "user", content, display }];
    atEnd.current = true;
    save(id, next);
    setLoading(true);
    const api = next.map((m, i) => ({
      role: m.role,
      content: image && i === next.length - 1
        ? [{ type: "text", text: m.content }, { type: "image_url", image_url: { url: image } }]
        : m.content,
    }));
    const options = { method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ messages: api, mode: cfgRef.current.mode, stream }) };
    const answer = (c) => save(id, [...next, { role: "assistant", content: c }]);
    let reply = "";
    try {
      const res = await (stream ? expoFetch : fetch)(API, options);
      if (!stream || (res.headers.get("content-type") || "").includes("json")) {
        reply = (await res.json()).reply;
      } else {
        const reader = res.body.getReader();
        let raw = "";
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          for (const b of value) raw += String.fromCharCode(b);
          const lines = raw.split("\n");
          raw = lines.pop();
          for (const line of lines) {
            if (!line.startsWith("data:")) continue;
            try {
              const j = JSON.parse(utf8(line.slice(5).trim()));
              const piece = typeof j.response === "string" ? j.response : j.choices?.[0]?.delta?.content;
              if (piece) { reply += piece; setLoading(false); answer(reply); }
            } catch {}
          }
        }
      }
    } catch { reply = reply || "Connection problem. Try again."; }
    reply = reply || "No reply.";
    answer(reply);
    setLoading(false);
    return reply;
  }

  async function pickFile() {
    try {
      const r = await DocumentPicker.getDocumentAsync({ copyToCacheDirectory: true });
      if (r.canceled) return;
      const body = await FileSystem.readAsStringAsync(r.assets[0].uri);
      setAttach({ name: r.assets[0].name, body: body.slice(0, 12000) });
    } catch { Alert.alert("Can't read that file", "Choose a text file."); }
  }
  async function pickPhoto() {
    const r = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ["images"], base64: true, quality: 0.4 });
    if (!r.canceled) setAttach({ name: "Photo", image: "data:image/jpeg;base64," + r.assets[0].base64 });
  }
  function send() {
    const typed = text.trim();
    if ((!typed && !attach) || loading) return;
    const a = attach;
    setText("");
    setAttach(null);
    if (!a) return ask(typed);
    const q = typed || (a.image ? "Describe this photo." : "Summarize this file.");
    ask(a.image ? q : q + "\n\n[File: " + a.name + "]\n" + a.body, q + "\n\n📎 " + a.name, a.image);
  }

  const listen = () => {
    if (!onCall.current) return;
    setCall("Listening...");
    Mic.start({ lang: "en-US" });
  };
  const resume = () => { busy.current = false; listen(); };
  useSpeechRecognitionEvent("result", async (e) => {
    const t = e.results?.[0]?.transcript;
    if (!onCall.current || busy.current || !e.isFinal || !t) return;
    busy.current = true;
    setCall("Thinking...");
    const reply = await ask(t, undefined, undefined, false);
    if (!onCall.current) return;
    if (!cfgRef.current.voice) return resume();
    setCall("Speaking...");
    Speech.speak(clean(reply), { onDone: resume, onError: resume });
  });
  useSpeechRecognitionEvent("end", () => {
    if (onCall.current && !busy.current) setTimeout(listen, 400);
  });
  const endCall = () => { onCall.current = false; setCall(""); Speech.stop(); Mic.stop(); };
  async function toggleCall() {
    if (onCall.current) return endCall();
    if (!(await Mic.requestPermissionsAsync()).granted) return;
    onCall.current = true;
    busy.current = false;
    listen();
  }

  const open = (id) => { endCall(); atEnd.current = true; setCurrent(id); setPanel(""); };
  const confirm = (title, yes) => Alert.alert(title, "", [
    { text: "Cancel" }, { text: "Delete", style: "destructive", onPress: yes }]);
  const remove = (id) => confirm("Delete this chat?", () => {
    store(chatsRef.current.filter((c) => c.id !== id));
    if (id === idRef.current) setCurrent(String(Date.now()));
  });
  const flip = () => setCfg({ ...cfg, mode: cfg.mode === "high" ? "low" : "high" });

  return (
    <KeyboardAvoidingView style={{ flex: 1, backgroundColor: "#000", paddingTop: 40 }}
      behavior={Platform.OS === "ios" ? "padding" : undefined}>
      <StatusBar barStyle="light-content" backgroundColor="#000" />
      <View style={[row, { padding: 8 }]}>
        <Icon name="menu" size={28} onPress={() => setPanel("menu")} />
        <Text style={[mono, { flex: 1, fontSize: 24, fontWeight: "900", marginLeft: 8 }]}>OZONE_</Text>
        <Icon name="create-outline" onPress={() => open(String(Date.now()))} />
        <Icon name="settings-outline" onPress={() => setPanel("settings")} />
      </View>

      <FlatList ref={list} data={messages} keyExtractor={(_, i) => String(i)}
        contentContainerStyle={{ padding: 18 }} scrollEventThrottle={16}
        onScroll={({ nativeEvent: n }) => {
          atEnd.current = n.contentSize.height - n.contentOffset.y - n.layoutMeasurement.height < 80;
        }}
        onContentSizeChange={() => atEnd.current && list.current?.scrollToEnd({ animated: false })}
        ListEmptyComponent={<Text style={[mono, { color: DIM, marginTop: 60, textAlign: "center" }]}>
          C:\&gt; How can I help?</Text>}
        renderItem={({ item }) => {
          const mine = item.role === "user";
          return (
            <View style={{ marginBottom: 20 }}>
            <Text selectable style={[{ color: "#fff", fontSize: 17, lineHeight: 27 },
              mine && { alignSelf: "flex-end", maxWidth: "85%", backgroundColor: SOFT,
                borderRadius: 18, paddingHorizontal: 14, paddingVertical: 8 }]}>
              {mine ? item.display || item.content : clean(item.content)}
            </Text>
            {!mine && (
              <TouchableOpacity style={[row, { paddingTop: 6 }]} onPress={() => {
                Clipboard.setString(clean(item.content));
                ToastAndroid.show("Copied", ToastAndroid.SHORT);
              }}>
                <Ionicons name="copy-outline" size={16} color={DIM} />
                <Text style={{ color: DIM, marginLeft: 6 }}>Copy</Text>
              </TouchableOpacity>
            )}
            </View>
          );
        }} />
      {loading && <ActivityIndicator color="#fff" />}
      {!!call && <Text style={[mono, { textAlign: "center", padding: 6 }]}>● {call}</Text>}
      {attach && <Text onPress={() => setAttach(null)} style={{ color: DIM, paddingHorizontal: 20 }}>
        📎 {attach.name}   ✕</Text>}

      <View style={[row, { margin: 10, marginBottom: 18, paddingHorizontal: 6, borderRadius: 28,
        backgroundColor: SOFT }]}>
        <Icon name="add" onPress={pickFile} />
        <Icon name="image-outline" onPress={pickPhoto} />
        <TextInput value={text} onChangeText={setText} multiline placeholder="Message Ozone"
          placeholderTextColor={DIM}
          style={{ flex: 1, color: "#fff", fontSize: 16, maxHeight: 110, paddingVertical: 12 }} />
        <Icon name={call ? "stop-circle" : "mic-outline"} onPress={toggleCall} />
        <Icon name="arrow-up-circle" size={34} onPress={send} />
      </View>

      <Modal visible={!!panel} transparent animationType="fade" onRequestClose={() => setPanel("")}>
        <View style={{ flex: 1, flexDirection: "row", backgroundColor: "rgba(0,0,0,0.6)" }}>
          <View style={{ width: "82%", backgroundColor: "#0d0d0d", padding: 20, paddingTop: 48 }}>
            <Text style={[mono, { fontSize: 20, marginBottom: 10 }]}>
              {panel === "settings" ? "SETTINGS" : "OZONE_"}</Text>
            {panel === "settings" ? (
              <ScrollView>
                <Item icon="flash-outline" label="Model power" value={cfg.mode.toUpperCase()} onPress={flip} />
                <Item icon="volume-high-outline" label="Voice replies on calls" value={cfg.voice ? "ON" : "OFF"}
                  onPress={() => setCfg({ ...cfg, voice: !cfg.voice })} />
                <Item icon="trash-outline" label="Clear all chats"
                  onPress={() => confirm("Delete all chats?", () => { store([]); open(String(Date.now())); })} />
              </ScrollView>
            ) : (
              <>
                <Item icon="add-circle-outline" label="New chat" onPress={() => open(String(Date.now()))} />
                <Text style={[mono, { color: DIM, marginTop: 10 }]}>HISTORY (hold to delete)</Text>
                <ScrollView style={{ flex: 1 }}>
                  {chats.map((c) => (
                    <Item key={c.id} icon={c.id === current ? "chatbubble" : "chatbubble-outline"}
                      label={c.title} onPress={() => open(c.id)} onLongPress={() => remove(c.id)} />
                  ))}
                </ScrollView>
                <Item icon="settings-outline" label="Settings" onPress={() => setPanel("settings")} />
              </>
            )}
          </View>
          <TouchableOpacity style={{ flex: 1 }} onPress={() => setPanel("")} />
        </View>
      </Modal>
    </KeyboardAvoidingView>
  );
}
