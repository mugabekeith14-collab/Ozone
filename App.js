import React, { useState, useEffect, useRef } from "react";
import {
  View, Text, TextInput, TouchableOpacity, FlatList,
  KeyboardAvoidingView, Platform, StatusBar, ActivityIndicator, Animated,
} from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import * as Speech from "expo-speech";
import * as DocumentPicker from "expo-document-picker";
import * as FileSystem from "expo-file-system";
import * as ImagePicker from "expo-image-picker";
import { fetch as expoFetch } from "expo/fetch";
import {
  ExpoSpeechRecognitionModule,
  useSpeechRecognitionEvent,
} from "expo-speech-recognition";

const API_URL = "https://ozone.administratorchannel.workers.dev";
const KEY = "ozone_chat_v1";
const MAX_CHARS = 12000;

const C = {
  bg: "#07070d",
  card: "#14141f",
  card2: "#1d1d2e",
  violet: "#8b5cf6",
  pink: "#ec4899",
  cyan: "#22d3ee",
  green: "#34d399",
  red: "#f43f5e",
  text: "#f5f5ff",
  muted: "#8b8ba7",
};

function fixUtf8(s) {
  try {
    return decodeURIComponent(escape(s));
  } catch (e) {
    return s;
  }
}

export default function App() {
  const [messages, setMessages] = useState([]);
  const [text, setText] = useState("");
  const [loading, setLoading] = useState(false);
  const [mode, setMode] = useState("high");
  const [callOn, setCallOn] = useState(false);
  const [status, setStatus] = useState("");
  const [file, setFile] = useState(null);
  const [photo, setPhoto] = useState(null);
  const listRef = useRef(null);
  const messagesRef = useRef([]);
  const callRef = useRef(false);
  const busyRef = useRef(false);
  const saveTimer = useRef(null);
  const pulse = useRef(new Animated.Value(1)).current;

  useEffect(() => {
    if (!callOn) {
      pulse.setValue(1);
      return;
    }
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, { toValue: 1.3, duration: 700, useNativeDriver: true }),
        Animated.timing(pulse, { toValue: 1, duration: 700, useNativeDriver: true }),
      ])
    );
    loop.start();
    return () => loop.stop();
  }, [callOn]);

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
    clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(
      () => AsyncStorage.setItem(KEY, JSON.stringify(messages)),
      500
    );
    setTimeout(() => listRef.current?.scrollToEnd({ animated: false }), 50);
  }, [messages]);

  async function ask(content, display, image, stream = true) {
    const userMsg = { role: "user", content };
    if (display) userMsg.display = display;
    const next = [...messagesRef.current, userMsg];
    messagesRef.current = next;
    setMessages(next);
    setLoading(true);

    const apiMessages = next.map((m, i) => {
      if (image && i === next.length - 1) {
        return {
          role: m.role,
          content: [
            { type: "text", text: m.content },
            { type: "image_url", image_url: { url: image } },
          ],
        };
      }
      return { role: m.role, content: m.content };
    });
    const body = JSON.stringify({ messages: apiMessages, mode, stream });
    const headers = { "Content-Type": "application/json" };

    let reply = "";
    try {
      if (stream) {
        const res = await expoFetch(API_URL, { method: "POST", headers, body });
        const ct = res.headers.get("content-type") || "";
        if (ct.includes("json")) {
          const d = await res.json();
          reply = d.reply || "No reply.";
        } else {
          const reader = res.body.getReader();
          let raw = "";
          while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            for (let i = 0; i < value.length; i++) raw += String.fromCharCode(value[i]);
            let idx;
            while ((idx = raw.indexOf("\n")) >= 0) {
              const line = raw.slice(0, idx).trim();
              raw = raw.slice(idx + 1);
              if (!line.startsWith("data:")) continue;
              const d = line.slice(5).trim();
              if (d === "[DONE]") continue;
              try {
                const j = JSON.parse(fixUtf8(d));
                const piece =
                  (typeof j.response === "string" ? j.response : "") ||
                  j.choices?.[0]?.delta?.content ||
                  "";
                if (piece) {
                  reply += piece;
                  setLoading(false);
                  const live = [...next, { role: "assistant", content: reply }];
                  messagesRef.current = live;
                  setMessages(live);
                }
              } catch (e) {}
            }
          }
          if (!reply) reply = "No reply.";
        }
      } else {
        const res = await fetch(API_URL, { method: "POST", headers, body });
        const d = await res.json();
        reply = d.reply || "No reply.";
      }
    } catch (e) {
      reply = reply || "Connection problem. Try again.";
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

  async function pickPhoto() {
    try {
      const r = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ["images"],
        base64: true,
        quality: 0.4,
      });
      if (r.canceled || !r.assets?.length) return;
      const a = r.assets[0];
      setPhoto({ data: "data:image/jpeg;base64," + a.base64 });
    } catch (e) {
      setPhoto(null);
    }
  }

  async function send() {
    const typed = text.trim();
    if ((!typed && !file && !photo) || loading) return;
    setText("");
    if (photo) {
      const p = photo;
      setPhoto(null);
      const q = typed || "Describe this photo.";
      await ask(q, q + "\n\n🖼 photo", p.data);
    } else if (file) {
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

  // ---------- voice call (lives inside the chat) ----------
  function listen() {
    if (!callRef.current) return;
    setStatus("Listening...");
    ExpoSpeechRecognitionModule.start({ lang: "en-US", interimResults: false });
  }

  async function handleHeard(t) {
    busyRef.current = true;
    setStatus("Thinking...");
    const reply = await ask(t, undefined, undefined, false);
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
        backgroundColor: mine ? C.violet : C.card,
        borderLeftWidth: mine ? 0 : 3,
        borderLeftColor: C.cyan,
        paddingVertical: 12, paddingHorizontal: 14,
        borderRadius: 18,
        borderBottomRightRadius: mine ? 4 : 18,
        borderBottomLeftRadius: mine ? 18 : 4,
        marginVertical: 5, maxWidth: "86%",
      }}>
        <Text selectable style={{ color: C.text, fontSize: 16, lineHeight: 23 }}>
          {item.display || item.content}
        </Text>
      </View>
    );
  };

  const chip = (label, color, onClear) => (
    <View style={{
      flexDirection: "row", alignItems: "center", backgroundColor: C.card2,
      borderWidth: 1, borderColor: color,
      marginHorizontal: 12, marginBottom: 6, padding: 10, borderRadius: 14,
    }}>
      <Text style={{ flex: 1, color: C.text }} numberOfLines={1}>{label}</Text>
      <TouchableOpacity onPress={onClear}>
        <Text style={{ color: C.red, fontWeight: "800", paddingLeft: 12 }}>X</Text>
      </TouchableOpacity>
    </View>
  );

  const roundBtn = {
    backgroundColor: C.card2, borderRadius: 22, marginRight: 8,
    width: 44, height: 44, alignItems: "center", justifyContent: "center",
  };

  return (
    <KeyboardAvoidingView
      style={{ flex: 1, backgroundColor: C.bg }}
      behavior={Platform.OS === "ios" ? "padding" : undefined}
    >
      <StatusBar barStyle="light-content" />

      {/* header */}
      <View style={{
        paddingTop: 48, paddingBottom: 12, paddingHorizontal: 16,
        flexDirection: "row", alignItems: "center",
        borderBottomWidth: 2, borderBottomColor: C.violet,
      }}>
        <View style={{
          width: 38, height: 38, borderRadius: 19, backgroundColor: C.violet,
          borderWidth: 2, borderColor: C.cyan,
          alignItems: "center", justifyContent: "center", marginRight: 10,
        }}>
          <Text style={{ color: "#fff", fontWeight: "900", fontSize: 14 }}>O3</Text>
        </View>
        <Text style={{ flex: 1, color: C.text, fontSize: 24, fontWeight: "900", letterSpacing: 0.5 }}>
          Ozone
        </Text>
        <TouchableOpacity
          onPress={() => setMode(mode === "high" ? "low" : "high")}
          style={{
            backgroundColor: mode === "high" ? C.pink : C.card2,
            paddingHorizontal: 12, paddingVertical: 6, borderRadius: 14, marginRight: 10,
          }}
        >
          <Text style={{ color: "#fff", fontWeight: "800", fontSize: 12 }}>
            {mode === "high" ? "HIGH" : "LOW"}
          </Text>
        </TouchableOpacity>
        <TouchableOpacity onPress={() => setMessages([])}>
          <Text style={{ color: C.muted, fontWeight: "600" }}>New</Text>
        </TouchableOpacity>
      </View>

      {/* chat */}
      <FlatList
        ref={listRef}
        data={messages}
        renderItem={renderItem}
        keyExtractor={(_, i) => String(i)}
        contentContainerStyle={{ padding: 12 }}
        ListEmptyComponent={
          <View style={{ alignItems: "center", marginTop: 70 }}>
            <View style={{
              width: 90, height: 90, borderRadius: 45, backgroundColor: C.violet,
              borderWidth: 3, borderColor: C.cyan,
              alignItems: "center", justifyContent: "center",
            }}>
              <Text style={{ color: "#fff", fontSize: 30, fontWeight: "900" }}>O3</Text>
            </View>
            <Text style={{ color: C.text, fontSize: 22, fontWeight: "800", marginTop: 18 }}>
              Hi, I'm Ozone.
            </Text>
            <Text style={{ color: C.muted, fontSize: 16, marginTop: 6 }}>
              Ask me anything.
            </Text>
          </View>
        }
      />

      {loading && <ActivityIndicator color={C.cyan} style={{ marginBottom: 6 }} />}

      {file && chip("📎 " + file.name, C.cyan, () => setFile(null))}
      {photo && chip("🖼 Photo ready", C.pink, () => setPhoto(null))}

      {/* call bar, inside the chat */}
      {callOn && (
        <View style={{
          flexDirection: "row", alignItems: "center", backgroundColor: C.card2,
          marginHorizontal: 12, marginBottom: 8, padding: 10, borderRadius: 22,
          borderWidth: 1, borderColor: C.green,
        }}>
          <Animated.View style={{
            width: 36, height: 36, borderRadius: 18, backgroundColor: C.green,
            transform: [{ scale: pulse }], marginRight: 14, marginLeft: 4,
          }} />
          <Text style={{ flex: 1, color: C.text, fontWeight: "700", fontSize: 16 }}>
            {status || "On call"}
          </Text>
          <TouchableOpacity
            onPress={endCall}
            style={{
              backgroundColor: C.red, borderRadius: 18,
              paddingHorizontal: 18, paddingVertical: 10,
            }}
          >
            <Text style={{ color: "#fff", fontWeight: "800" }}>End</Text>
          </TouchableOpacity>
        </View>
      )}

      {/* input row */}
      <View style={{ flexDirection: "row", padding: 10, paddingBottom: 22, alignItems: "flex-end" }}>
        <TouchableOpacity onPress={pickFile} style={roundBtn}>
          <Text style={{ color: C.cyan, fontSize: 24, fontWeight: "700" }}>+</Text>
        </TouchableOpacity>
        <TouchableOpacity onPress={pickPhoto} style={roundBtn}>
          <Text style={{ fontSize: 19 }}>🖼</Text>
        </TouchableOpacity>
        {!callOn && (
          <TouchableOpacity onPress={startCall} style={[roundBtn, { backgroundColor: C.green }]}>
            <Text style={{ fontSize: 19 }}>🎙</Text>
          </TouchableOpacity>
        )}
        <TextInput
          value={text}
          onChangeText={setText}
          placeholder="Message Ozone"
          placeholderTextColor={C.muted}
          multiline
          style={{
            flex: 1, backgroundColor: C.card, color: C.text, borderRadius: 22,
            borderWidth: 1, borderColor: C.card2,
            paddingHorizontal: 16, paddingVertical: 10, maxHeight: 120, fontSize: 16,
            marginLeft: callOn ? 0 : 0,
          }}
        />
        <TouchableOpacity
          onPress={send}
          style={{
            backgroundColor: C.pink, borderRadius: 22, marginLeft: 8,
            paddingHorizontal: 18, height: 44, alignItems: "center", justifyContent: "center",
          }}
        >
          <Text style={{ color: "#fff", fontWeight: "800" }}>Send</Text>
        </TouchableOpacity>
      </View>
    </KeyboardAvoidingView>
  );
}
