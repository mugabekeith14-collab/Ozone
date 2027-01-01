import React, { useState, useEffect, useRef } from "react";
import {
  View, Text, TextInput, TouchableOpacity, FlatList, ImageBackground, Alert,
  KeyboardAvoidingView, Platform, StatusBar, ActivityIndicator,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import AsyncStorage from "@react-native-async-storage/async-storage";
import * as Speech from "expo-speech";
import * as DocumentPicker from "expo-document-picker";
import * as FileSystem from "expo-file-system";
import * as ImagePicker from "expo-image-picker";
import { fetch as expoFetch } from "expo/fetch";
import { ExpoSpeechRecognitionModule as Mic, useSpeechRecognitionEvent } from "expo-speech-recognition";

const API = "https://ozone.administratorchannel.workers.dev";
const KEY = "ozone_chat_v1";
const BLUE = "#0a84ff", CYAN = "#29b6ff", PANEL = "rgba(3,6,14,0.93)";
const glow = { borderWidth: 1.5, borderColor: BLUE, backgroundColor: PANEL, elevation: 6, shadowColor: BLUE };
const center = { alignItems: "center", justifyContent: "center" };
const row = { flexDirection: "row", alignItems: "center" };
const now = () => new Date().toTimeString().slice(0, 5);
const utf8 = (s) => { try { return decodeURIComponent(escape(s)); } catch { return s; } };

const Logo = ({ size }) => (
  <View style={[glow, center, { width: size, height: size, borderRadius: size / 2, borderWidth: 2 }]}>
    <View style={{ position: "absolute", width: size * 0.82, height: size * 0.34, borderRadius: size,
      borderTopWidth: 3, borderBottomWidth: 3, borderColor: CYAN, transform: [{ rotate: "-35deg" }] }} />
    <Text style={{ color: "#fff", fontSize: size * 0.56, fontWeight: "900", fontStyle: "italic" }}>O</Text>
  </View>
);

const Round = ({ icon, onPress, color, fill }) => (
  <TouchableOpacity onPress={onPress} style={[glow, center,
    { width: 42, height: 42, borderRadius: 21, marginRight: 6 }, fill && { backgroundColor: fill }]}>
    <Ionicons name={icon} size={22} color={color || "#fff"} />
  </TouchableOpacity>
);

export default function App() {
  const [messages, setMessages] = useState([]);
  const [text, setText] = useState("");
  const [loading, setLoading] = useState(false);
  const [mode, setMode] = useState("high");
  const [call, setCall] = useState("");
  const [attach, setAttach] = useState(null);
  const list = useRef(null);
  const msgs = useRef([]);
  const onCall = useRef(false);
  const busy = useRef(false);

  const update = (m) => { msgs.current = m; setMessages(m); };

  useEffect(() => {
    AsyncStorage.getItem(KEY).then((v) => v && update(JSON.parse(v)));
  }, []);

  useEffect(() => {
    const t = setTimeout(() => AsyncStorage.setItem(KEY, JSON.stringify(messages)), 500);
    return () => clearTimeout(t);
  }, [messages]);

  async function ask(content, display, image, stream = true) {
    const next = [...msgs.current, { role: "user", content, display, t: now() }];
    update(next);
    setLoading(true);
    const api = next.map((m, i) => ({
      role: m.role,
      content: image && i === next.length - 1
        ? [{ type: "text", text: m.content }, { type: "image_url", image_url: { url: image } }]
        : m.content,
    }));
    const options = {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ messages: api, mode, stream }),
    };
    const answer = (c) => update([...next, { role: "assistant", content: c, t: now() }]);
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
    } catch {
      reply = reply || "Connection problem. Try again.";
    }
    reply = reply || "No reply.";
    answer(reply);
    setLoading(false);
    return reply;
  }

  async function pickFile() {
    try {
      const r = await DocumentPicker.getDocumentAsync({ copyToCacheDirectory: true });
      if (r.canceled) return;
      const a = r.assets[0];
      const body = await FileSystem.readAsStringAsync(a.uri);
      setAttach({ name: a.name, body: body.slice(0, 12000) });
    } catch {
      Alert.alert("Can't read that file", "Choose a text file.");
    }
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
    const content = a.image ? q : q + "\n\n[File: " + a.name + "]\n" + a.body;
    ask(content, q + "\n\n📎 " + a.name, a.image);
  }

  // voice call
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
    setCall("Speaking...");
    Speech.speak(reply.replace(/[*#`_>]/g, ""), { onDone: resume, onError: resume });
  });
  useSpeechRecognitionEvent("end", () => {
    if (onCall.current && !busy.current) setTimeout(listen, 400);
  });

  async function toggleCall() {
    if (onCall.current) {
      onCall.current = false;
      setCall("");
      Speech.stop();
      Mic.stop();
      return;
    }
    if (!(await Mic.requestPermissionsAsync()).granted) return;
    onCall.current = true;
    busy.current = false;
    listen();
  }

  const flip = () => setMode(mode === "high" ? "low" : "high");
  const menu = () => Alert.alert("Ozone", "What do you want to do?", [
    { text: "Cancel" },
    { text: "New chat", onPress: () => update([]) },
    { text: mode === "high" ? "Use Low mode" : "Use High mode", onPress: flip },
  ]);

  const cards = [
    ["code-slash", "Code\nHelp", () => setText("Help me with this code: ")],
    ["globe-outline", "Browse\nthe Web", () => Alert.alert("Coming next", "Web search isn't added yet.")],
    ["bulb-outline", "Get\nIdeas", () => setText("Give me ideas for ")],
    ["rocket-outline", "Explore\nMore", () => ask("What are some things you can help me with?")],
  ];

  const renderItem = ({ item }) => {
    const mine = item.role === "user";
    return (
      <View style={{ flexDirection: mine ? "row-reverse" : "row", marginVertical: 7 }}>
        {mine ? (
          <View style={[glow, center, { width: 36, height: 36, borderRadius: 18, marginLeft: 8 }]}>
            <Ionicons name="person" size={18} color="#fff" />
          </View>
        ) : (
          <View style={{ marginRight: 8 }}><Logo size={42} /></View>
        )}
        <View style={[glow, { maxWidth: "78%", padding: 12, borderRadius: 18 },
          mine && { backgroundColor: "rgba(4,30,70,0.95)", borderBottomRightRadius: 3 }]}>
          <Text selectable style={{ color: "#fff", fontSize: 16, lineHeight: 23 }}>
            {item.display || item.content}
          </Text>
          <Text style={{ color: "#b8c4d6", fontSize: 11, alignSelf: "flex-end", marginTop: 4 }}>
            {item.t} {mine && <Ionicons name="checkmark-done" size={13} color={CYAN} />}
          </Text>
        </View>
      </View>
    );
  };

  return (
    <KeyboardAvoidingView style={{ flex: 1, backgroundColor: "#000" }}
      behavior={Platform.OS === "ios" ? "padding" : undefined}>
      <StatusBar barStyle="light-content" />
      <View style={[row, { paddingTop: 44, paddingBottom: 10, paddingHorizontal: 12,
        borderBottomWidth: 3, borderColor: BLUE, borderBottomLeftRadius: 24, borderBottomRightRadius: 24 }]}>
        <TouchableOpacity onPress={menu}><Ionicons name="menu" size={30} color="#fff" /></TouchableOpacity>
        <View style={{ marginHorizontal: 8 }}><Logo size={46} /></View>
        <Text style={{ flex: 1, color: "#fff", fontSize: 27, fontWeight: "900", fontStyle: "italic" }}>
          Oz<Text style={{ color: BLUE }}>one</Text>
        </Text>
        <TouchableOpacity onPress={flip} style={[glow, row,
          { borderRadius: 18, paddingHorizontal: 10, paddingVertical: 6, marginRight: 10 }]}>
          <Ionicons name="flash" size={14} color={CYAN} />
          <Text style={{ color: "#fff", fontWeight: "800", fontSize: 12 }}> {mode.toUpperCase()}</Text>
        </TouchableOpacity>
        <TouchableOpacity onPress={menu}><Ionicons name="settings-sharp" size={25} color="#fff" /></TouchableOpacity>
      </View>

      <ImageBackground source={require("./bg.jpg")} style={{ flex: 1 }} resizeMode="cover">
        <FlatList ref={list} data={messages} renderItem={renderItem}
          keyExtractor={(_, i) => String(i)} contentContainerStyle={{ padding: 10 }}
          onContentSizeChange={() => list.current?.scrollToEnd({ animated: false })} />
        {loading && <ActivityIndicator color={CYAN} />}
        <View style={{ flexDirection: "row", padding: 8 }}>
          {cards.map(([icon, label, onPress]) => (
            <TouchableOpacity key={icon} onPress={onPress}
              style={[glow, center, { flex: 1, marginHorizontal: 4, paddingVertical: 10, borderRadius: 18 }]}>
              <Ionicons name={icon} size={26} color={CYAN} />
              <Text style={{ color: "#fff", fontSize: 12, fontWeight: "700", textAlign: "center" }}>{label}</Text>
            </TouchableOpacity>
          ))}
        </View>
      </ImageBackground>

      {!!call && (
        <Text style={{ color: "#3dff7a", textAlign: "center", padding: 6, fontWeight: "700" }}>
          ● {call} (tap the red button to end)
        </Text>
      )}
      {attach && (
        <TouchableOpacity onPress={() => setAttach(null)} style={{ paddingHorizontal: 16, paddingTop: 6 }}>
          <Text style={{ color: CYAN }}>📎 {attach.name}   ✕</Text>
        </TouchableOpacity>
      )}

      <View style={[glow, row, { margin: 8, padding: 6, borderRadius: 32, borderColor: "#5c6678" }]}>
        <Round icon="add" onPress={pickFile} />
        <Round icon="image-outline" onPress={pickPhoto} />
        <Round icon={call ? "call" : "mic"} fill={call ? "#e5233d" : undefined} onPress={toggleCall} />
        <TextInput value={text} onChangeText={setText} multiline
          placeholder="Message Ozone..." placeholderTextColor="#8a93a6" selectionColor={CYAN}
          style={[glow, { flex: 1, color: "#fff", borderRadius: 22, paddingHorizontal: 12,
            paddingVertical: 8, maxHeight: 100, fontSize: 15, marginRight: 6 }]} />
        <Round icon="send" fill={BLUE} onPress={send} />
      </View>
      <Text style={{ color: "#aeb8ca", textAlign: "center", letterSpacing: 4, fontSize: 10, paddingBottom: 18 }}>
        DREAM • BUILD • INNOVATE
      </Text>
    </KeyboardAvoidingView>
  );
}
