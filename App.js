import React, { useState, useEffect, useRef } from "react";
import {
  View, Text, TextInput, TouchableOpacity, FlatList,
  KeyboardAvoidingView, Platform, StatusBar, ActivityIndicator,
} from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";

// PUT YOUR WORKER ADDRESS HERE
const API_URL = "https://ozone.administratorchannel.workers.dev/";
const KEY = "ozone_chat_v1";

export default function App() {
  const [messages, setMessages] = useState([]);
  const [text, setText] = useState("");
  const [loading, setLoading] = useState(false);
  const [mode, setMode] = useState("high");
  const listRef = useRef(null);

  useEffect(() => {
    AsyncStorage.getItem(KEY).then((v) => v && setMessages(JSON.parse(v)));
  }, []);

  useEffect(() => {
    AsyncStorage.setItem(KEY, JSON.stringify(messages));
    setTimeout(() => listRef.current?.scrollToEnd({ animated: true }), 100);
  }, [messages]);

  async function send() {
    const content = text.trim();
    if (!content || loading) return;
    const next = [...messages, { role: "user", content }];
    setMessages(next);
    setText("");
    setLoading(true);
    try {
      const res = await fetch(API_URL, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ messages: next, mode }),
      });
      const data = await res.json();
      setMessages([...next, { role: "assistant", content: data.reply || "No reply." }]);
    } catch (e) {
      setMessages([...next, { role: "assistant", content: "Connection problem. Try again." }]);
    }
    setLoading(false);
  }

  const renderItem = ({ item }) => {
    const mine = item.role === "user";
    return (
      <View style={{
        alignSelf: mine ? "flex-end" : "flex-start",
        backgroundColor: mine ? "#2f6fed" : "#1e2230",
        padding: 12, borderRadius: 16, marginVertical: 4, maxWidth: "85%",
      }}>
        <Text selectable style={{ color: "#fff", fontSize: 16, lineHeight: 22 }}>{item.content}</Text>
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

      <View style={{ flexDirection: "row", padding: 10, paddingBottom: 24, alignItems: "flex-end" }}>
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
    </KeyboardAvoidingView>
  );
}
