import React, { useState, useEffect, useRef } from "react";
import {
  View, Text, TextInput, TouchableOpacity, FlatList,
  KeyboardAvoidingView, Platform, StatusBar, ActivityIndicator,
} from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import * as Speech from "expo-speech";
import * as DocumentPicker from "expo-document-picker";
import * as FileSystem from "expo-file-system";
import {
  ExpoSpeechRecognitionModule,
  useSpeechRecognitionEvent,
} from "expo-speech-recognition";

const API_URL = "https://ozone.administratorchannel.workers.dev";
const KEY = "ozone_chat_v1";
const MAX_CHARS = 12000;

export default function App() {
  const [messages, setMessages] = useState([]);
  const [text, setText] = useState("");
  const [loading, setLoading] = useState(false);
  const [mode, setMode] = useState("high");
  const [callOn, setCallOn] = useState(false);
  const [status, setStatus] = useState("");
  const [file, setFile] = useState(null);
  const listRef = useRef(null);
  const messagesRef = useRef([]);
  const callRef = useRef(false);
  const busyRef = useRef(false);

  useEffect(() => {
    AsyncStorage.getItem(KEY).then((v) => {
      if (v) {
        const m = JSON.parse(v);
        messagesRef.current = m;
        setMessages(m);
      }
    });
  }, []);

  useEffect(() => {
    messagesRef.current = messages;
    AsyncStorage.setItem(KEY, JSON.stringify(messages));
    setTimeout(() => listRef.current?.scrollToEnd({ animated: true }), 100);
  }, [messages]);

  async function ask(content, display) {
    const userMsg = { role: "user", content };
    if (display) userMsg.display = display;
    const next = [...messagesRef.current, userMsg];
    messagesRef.current = next;
    setMessages(next);
    setLoading(true);
    let reply;
    try {
      const res = await fetch(API_URL, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          messages: next.map((m) => ({ role: m.role, content: m.content })),
          mode,
        }),
      });
      const data = await res.json();
      reply = data.reply || "No reply.";
    } catch (e) {
      reply = "Connection problem. Try again.";
    }
    const done = [...next, { role: "assistant", content: reply }];
    messagesRef.current = done;
    setMessages(done);
    setLoading(false);
    return reply;
  }

  async function pickFile() {
    try {
      const r = await DocumentPicker.getDocumentAsync({
        type: "*/*",
        copyToCacheDirectory: true,
      });
      if (r.canceled || !r.assets?.length) return;
      const a = r.assets[0];
      let content = await FileSystem.readAsStringAsync(a.uri);
      if (content.length > MAX_CHARS) content = content.slice(0, MAX_CHARS) + "\n...[cut]";
      setFile({ name: a.name, content });
    } catch (e) {
      setFile(null);
    }
  }

  async function send() {
    const typed = text.trim();
    if ((!typed && !file) || loading) return;
    setText("");
    if (file) {
      const f = file;
      setFile(null);
      const q = typed || "Please read this file and summarize it.";
      await ask(
        q + "\n\n[Attached file: " + f.name + "]\n" + f.content,
        q + "\n\n📎 " + f.name
      );
    } else {
      await ask(typed);
    }
  }

  // ---------- voice call ----------
  function listen() {
    if (!callRef.current) return;
    setStatus("Listening...");
    ExpoSpeechRecognitionModule.start({ lang: "en-US", interimResults: false });
  }

  async function handleHeard(t) {
    busyRef.current = true;
    setStatus("Thinking...");
    const reply = await ask(t);
    if (!callRef.current) return;
    setStatus("Speaking...");
    const clean = reply.replace(/[*#`_>]/g, "");
    const resume = () => {
      busyRef.current = false;
      listen();
    };
    Speech.speak(clean, { onDone: resume, onStopped: () => {}, onError: resume });
  }

  useSpeechRecognitionEvent("result", (e) => {
    if (!callRef.current || busyRef.current) return;
    const t = e.results?.[0]?.transcript;
    if (e.isFinal && t) handleHeard(t);
  });

  useSpeechRecognitionEvent("end", () => {
    if (callRef.current && !busyRef.current) setTimeout(listen, 300);
  });

  useSpeechRecognitionEvent("error", (e) => {
    if (e.error === "not-allowed") {
      endCall();
      return;
    }
    if (callRef.current && !busyRef.current) setTimeout(listen, 500);
  });

  async function startCall() {
    const p = await ExpoSpeechRecognitionModule.requestPermissionsAsync();
    if (!p.granted) return;
    callRef.current = true;
    busyRef.current = false;
    setCallOn(true);
    listen();
  }

  function endCall() {
    callRef.current = false;
    busyRef.current = false;
    setCallOn(false);
    setStatus("");
    Speech.stop();
    ExpoSpeechRecognitionModule.stop();
  }

  const renderItem = ({ item }) => {
    const mine = item.role === "user";
    return (
      <View style={{
        alignSelf: mine ? "flex-end" : "flex-start",
        backgroundColor: mine ? "#2f6fed" : "#1e2230",
        padding: 12, borderRadius: 16, marginVertical: 4, maxWidth: "85%",
      }}>
        <Text selectable style={{ color: "#fff", fontSize: 16, lineHeight: 22 }}>
          {item.display || item.content}
        </Text>
      </View>
    );
  };

  return (
    <KeyboardAvoidingView
      style={{ flex: 1, backgroundColor: "#0e1117" }}
      behavior={Platform.OS === "ios" ? "padding" : undefined}
    >
      <StatusBar barStyle="light-content" />
      <View style={{
        paddingTop: 48, paddingBottom: 12, paddingHorizontal: 16,
        flexDirection: "row", alignItems: "center",
        borderBottomWidth: 1, borderBottomColor: "#1e2230",
      }}>
        <Text style={{ flex: 1, color: "#fff", fontSize: 22, fontWeight: "700" }}>Ozone</Text>
        <TouchableOpacity onPress={startCall} style={{ marginRight: 20 }}>
          <Text style={{ color: "#3ddc84", fontWeight: "700" }}>Call</Text>
        </TouchableOpacity>
        <TouchableOpacity
          onPress={() => setMode(mode === "high" ? "low" : "high")}
          style={{ marginRight: 20 }}
        >
          <Text style={{ color: "#2f6fed", fontWeight: "700" }}>
            {mode === "high" ? "High" : "Low"}
          </Text>
        </TouchableOpacity>
        <TouchableOpacity onPress={() => setMessages([])}>
          <Text style={{ color: "#8a93a6" }}>New chat</Text>
        </TouchableOpacity>
      </View>

      <FlatList
        ref={listRef}
        data={messages}
        renderItem={renderItem}
        keyExtractor={(_, i) => String(i)}
        contentContainerStyle={{ padding: 12 }}
        ListEmptyComponent={
          <Text style={{ color: "#8a93a6", textAlign: "center", marginTop: 80, fontSize: 16 }}>
            Hi, I'm Ozone. Ask me anything.
          </Text>
        }
      />

      {loading && <ActivityIndicator color="#2f6fed" style={{ marginBottom: 6 }} />}

      {file && (
        <View style={{
          flexDirection: "row", alignItems: "center", backgroundColor: "#1e2230",
          marginHorizontal: 10, padding: 10, borderRadius: 12,
        }}>
          <Text style={{ flex: 1, color: "#fff" }} numberOfLines={1}>📎 {file.name}</Text>
          <TouchableOpacity onPress={() => setFile(null)}>
            <Text style={{ color: "#e5484d", fontWeight: "700", paddingLeft: 12 }}>X</Text>
          </TouchableOpacity>
        </View>
      )}

      <View style={{ flexDirection: "row", padding: 10, paddingBottom: 24, alignItems: "flex-end" }}>
        <TouchableOpacity
          onPress={pickFile}
          style={{
            backgroundColor: "#1e2230", borderRadius: 20, marginRight: 8,
            paddingHorizontal: 16, paddingVertical: 10,
          }}
        >
          <Text style={{ color: "#fff", fontSize: 22 }}>+</Text>
        </TouchableOpacity>
        <TextInput
          value={text}
          onChangeText={setText}
          placeholder="Message Ozone"
          placeholderTextColor="#6b7385"
          multiline
          style={{
            flex: 1, backgroundColor: "#1e2230", color: "#fff", borderRadius: 20,
            paddingHorizontal: 16, paddingVertical: 10, maxHeight: 120, fontSize: 16,
          }}
        />
        <TouchableOpacity
          onPress={send}
          style={{
            backgroundColor: "#2f6fed", borderRadius: 20, marginLeft: 8,
            paddingHorizontal: 18, paddingVertical: 12,
          }}
        >
          <Text style={{ color: "#fff", fontWeight: "700" }}>Send</Text>
        </TouchableOpacity>
      </View>

      {callOn && (
        <View style={{
          position: "absolute", top: 0, left: 0, right: 0, bottom: 0,
          backgroundColor: "#0e1117", alignItems: "center", justifyContent: "center",
        }}>
          <View style={{
            width: 160, height: 160, borderRadius: 80, backgroundColor: "#2f6fed",
            alignItems: "center", justifyContent: "center",
          }}>
            <Text style={{ color: "#fff", fontSize: 40, fontWeight: "700" }}>O3</Text>
          </View>
          <Text style={{ color: "#fff", fontSize: 20, marginTop: 28 }}>{status}</Text>
          <TouchableOpacity
            onPress={endCall}
            style={{
              backgroundColor: "#e5484d", borderRadius: 40, marginTop: 60,
              paddingHorizontal: 40, paddingVertical: 16,
            }}
          >
            <Text style={{ color: "#fff", fontWeight: "700", fontSize: 18 }}>End call</Text>
          </TouchableOpacity>
        </View>
      )}
    </KeyboardAvoidingView>
  );
}
