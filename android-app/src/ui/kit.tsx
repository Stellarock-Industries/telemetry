import React from 'react';
import { View, Text, Pressable, TextInput, StyleSheet, TextInputProps } from 'react-native';
import { C } from './theme';

export const Btn = ({ title, onPress, kind = 'plain', disabled }: { title: string; onPress: () => void; kind?: 'plain' | 'primary' | 'danger'; disabled?: boolean }) => (
  <Pressable onPress={onPress} disabled={disabled} style={({ pressed }) => [k.btn, kind === 'primary' && { backgroundColor: C.gold, borderColor: C.gold }, kind === 'danger' && { borderColor: C.warn }, pressed && { opacity: 0.7 }, disabled && { opacity: 0.4 }]}>
    <Text style={[k.btnText, kind === 'primary' && { color: '#000' }, kind === 'danger' && { color: C.warn }]}>{title}</Text>
  </Pressable>
);
export const Chip = ({ title, on, onPress }: { title: string; on: boolean; onPress: () => void }) => (
  <Pressable onPress={onPress} style={[k.chip, on && { backgroundColor: C.gold, borderColor: C.gold }]}><Text style={[k.chipText, on && { color: '#000' }]}>{title}</Text></Pressable>
);
export const Field = ({ label, ...p }: { label: string } & TextInputProps) => (
  <View style={{ marginBottom: 10 }}><Text style={k.label}>{label}</Text><TextInput placeholderTextColor={C.dim} autoCapitalize="none" autoCorrect={false} {...p} style={[k.input, p.style]} /></View>
);
export const Section = ({ title, children }: { title: string; children: React.ReactNode }) => <View style={k.section}><Text style={k.h}>{title}</Text>{children}</View>;
export const Row = ({ children }: { children: React.ReactNode }) => <View style={k.row}>{children}</View>;
export const Dim = ({ children }: { children: React.ReactNode }) => <Text style={k.dim}>{children}</Text>;
export const k = StyleSheet.create({
  btn: { borderWidth: 1, borderColor: C.line, borderRadius: 8, paddingVertical: 9, paddingHorizontal: 14, backgroundColor: C.panel2 }, btnText: { color: C.text, fontWeight: '600' },
  chip: { borderWidth: 1, borderColor: C.line, borderRadius: 16, paddingVertical: 5, paddingHorizontal: 11, backgroundColor: C.panel2 }, chipText: { color: C.text, fontSize: 13 },
  label: { color: C.dim, fontSize: 12, marginBottom: 4 }, input: { backgroundColor: C.panel2, color: C.text, borderWidth: 1, borderColor: C.line, borderRadius: 8, paddingHorizontal: 10, paddingVertical: 8 },
  section: { backgroundColor: C.panel, borderRadius: 10, borderWidth: 1, borderColor: C.line, padding: 12, marginBottom: 12 }, h: { color: C.gold, fontWeight: '700', marginBottom: 8, fontSize: 15 },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginVertical: 4, alignItems: 'center' }, dim: { color: C.dim, fontSize: 12, marginVertical: 4 },
});

/** Floating message. Modals are separate windows, so each one renders its own copy to stay on top. */
export const Toast = ({ text }: { text: string }) => text ? (
  <View pointerEvents="none" style={{ position: 'absolute', left: 16, right: 16, bottom: 24, alignItems: 'center', zIndex: 999, elevation: 999 }}>
    <View style={{ backgroundColor: '#000f', borderWidth: 1, borderColor: C.gold, borderRadius: 8, paddingHorizontal: 14, paddingVertical: 10, maxWidth: 520 }}><Text style={{ color: C.text, textAlign: 'center' }}>{text}</Text></View>
  </View>) : null;
