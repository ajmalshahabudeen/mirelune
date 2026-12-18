import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { useRouter } from 'expo-router';
import React, { useEffect, useState, type ReactNode } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Palette, Spacing } from '@/constants/theme';
import { useAuthStore } from '@/store/useAuthStore';
import { useSettingsStore } from '@/store/useSettingsStore';

interface AuthShellProps {
  title: string;
  subtitle: string;
  children: ReactNode;
}

export function AuthShell({ title, subtitle, children }: AuthShellProps) {
  const router = useRouter();
  const adminUrl = useAuthStore((s) => s.adminUrl);
  const discoveringAdmin = useAuthStore((s) => s.discoveringAdmin);
  const discoverAdminServer = useAuthStore((s) => s.discoverAdminServer);
  const adminPort = useSettingsStore((s) => s.adminPort);
  const savedAdminUrl = useSettingsStore((s) => s.adminServerUrl);

  const [showServerConfig, setShowServerConfig] = useState<boolean | null>(null);
  const [urlDraft, setUrlDraft] = useState(savedAdminUrl || adminUrl || '');
  const [serverFeedback, setServerFeedback] = useState<string | null>(null);

  useEffect(() => {
    const state = useAuthStore.getState();
    if (!state.adminUrl && !state.discoveringAdmin) void discoverAdminServer();
  }, [discoverAdminServer]);

  const serverExpanded = showServerConfig ?? !adminUrl;
  async function handleConnectServer() {
    if (discoveringAdmin) return;
    setServerFeedback(null);
    const trimmed = urlDraft.trim();
    const resolved = await discoverAdminServer(
      trimmed ? { customUrl: trimmed, saveUrl: true } : undefined,
    );
    if (resolved) {
      setShowServerConfig(false);
    } else {
      setShowServerConfig(true);
      setServerFeedback('Couldn’t connect. Check the server address and your connection.');
    }
  }

  return (
    <SafeAreaView style={styles.safe}>
      <KeyboardAvoidingView
        style={styles.flexOne}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <View style={styles.topBar}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Back"
            onPress={() => {
              if (router.canGoBack()) {
                router.back();
              } else {
                router.replace('/(tabs)/settings');
              }
            }}
            style={({ pressed }) => [styles.backBtn, pressed && styles.pressed]}
          >
            <Ionicons name="arrow-back" size={22} color={Palette.text} />
          </Pressable>

          <Pressable
            accessibilityRole="button"
            accessibilityState={{ expanded: serverExpanded, busy: discoveringAdmin }}
            onPress={() => {
              if (!serverExpanded && adminUrl) setUrlDraft(adminUrl);
              setServerFeedback(null);
              setShowServerConfig(!serverExpanded);
            }}
            style={({ pressed }) => [styles.statusChip, pressed && styles.pressed]}
          >
            {discoveringAdmin ? (
              <ActivityIndicator size="small" color={Palette.primary} />
            ) : (
              <View
                style={[
                  styles.statusDot,
                  { backgroundColor: adminUrl ? Palette.emerald : Palette.amber },
                ]}
              />
            )}
            <Text style={styles.statusChipText} numberOfLines={1}>
              {discoveringAdmin
                ? 'Finding server…'
                : adminUrl
                  ? 'Server connected'
                  : 'Server settings'}
            </Text>
            <Ionicons
              name={serverExpanded ? 'chevron-up' : 'chevron-down'}
              color={Palette.textSecondary}
              size={14}
            />
          </Pressable>
        </View>

        <ScrollView
          contentContainerStyle={styles.scrollContent}
          keyboardShouldPersistTaps="handled"
        >
          <View style={styles.content}>
            <View style={styles.headerBlock}>
              <Image
                source={require('@/assets/images/mirelune-logo.png')}
                style={styles.logoImage}
                contentFit="contain"
              />
              <Text accessibilityRole="header" style={styles.title}>
                {title}
              </Text>
              <Text style={styles.subtitle}>{subtitle}</Text>
            </View>

            {serverExpanded ? (
              <View style={styles.serverBox}>
                <Text style={styles.serverTitle}>Mirelune server</Text>
                <Text style={styles.serverHint}>
                  Detect a local server on port {adminPort} or enter its address.
                </Text>
                <View style={styles.serverInputRow}>
                  <TextInput
                    value={urlDraft}
                    accessibilityLabel="Server address"
                    onChangeText={(value) => {
                      setUrlDraft(value);
                      setServerFeedback(null);
                    }}
                    placeholder="Server URL"
                    placeholderTextColor={Palette.textSecondary}
                    keyboardType="url"
                    returnKeyType="go"
                    onSubmitEditing={() => void handleConnectServer()}
                    selectionColor={Palette.primary}
                    autoCapitalize="none"
                    autoCorrect={false}
                    style={styles.serverInput}
                  />
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={urlDraft.trim() ? 'Connect to server' : 'Detect server'}
                    accessibilityState={{ disabled: discoveringAdmin, busy: discoveringAdmin }}
                    disabled={discoveringAdmin}
                    onPress={() => void handleConnectServer()}
                    style={({ pressed }) => [styles.serverConnectBtn, pressed && styles.pressed]}
                  >
                    {discoveringAdmin ? (
                      <ActivityIndicator size="small" color={Palette.text} />
                    ) : (
                      <Text style={styles.serverConnectText}>
                        {urlDraft.trim() ? 'Connect' : 'Detect'}
                      </Text>
                    )}
                  </Pressable>
                </View>
                {serverFeedback ? (
                  <Text accessibilityRole="alert" style={styles.serverFeedback}>
                    {serverFeedback}
                  </Text>
                ) : null}
              </View>
            ) : null}

            <View style={styles.body}>{children}</View>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: Palette.bg },
  flexOne: { flex: 1 },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.two,
    gap: Spacing.three,
  },
  backBtn: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: Palette.glassSheetBorder,
  },
  statusChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
    minHeight: 40,
    paddingHorizontal: 14,
    borderRadius: 999,
    backgroundColor: Palette.glassControl,
    borderWidth: 1,
    borderColor: Palette.glassSheetBorder,
    flexShrink: 1,
  },
  statusDot: { width: 7, height: 7, borderRadius: 4 },
  statusChipText: { color: Palette.text, fontSize: 12, fontWeight: '600', flexShrink: 1 },
  scrollContent: {
    flexGrow: 1,
    justifyContent: 'center',
    paddingHorizontal: Spacing.four,
    paddingTop: Spacing.three,
    paddingBottom: Spacing.five,
  },
  content: {
    width: '100%',
    maxWidth: 448,
    alignSelf: 'center',
    gap: Spacing.four,
  },
  headerBlock: { alignItems: 'center', gap: Spacing.two },
  logoImage: { width: 64, height: 54, marginBottom: Spacing.two },
  title: {
    color: Palette.text,
    fontSize: 28,
    fontWeight: '800',
    letterSpacing: -0.6,
    textAlign: 'center',
  },
  subtitle: {
    color: Palette.textSecondary,
    fontSize: 14,
    lineHeight: 20,
    textAlign: 'center',
    maxWidth: 320,
  },
  serverBox: {
    gap: Spacing.two,
    borderRadius: 16,
    borderCurve: 'continuous',
    backgroundColor: Palette.surface,
    borderWidth: 1,
    borderColor: Palette.glassSheetBorder,
    padding: 14,
  },
  serverTitle: { color: Palette.text, fontSize: 15, fontWeight: '700' },
  serverHint: { color: Palette.textSecondary, fontSize: 13, lineHeight: 18 },
  serverInputRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two },
  serverInput: {
    flex: 1,
    minWidth: 0,
    minHeight: 48,
    backgroundColor: Palette.bg,
    borderWidth: 1,
    borderColor: Palette.borderStrong,
    borderRadius: 12,
    borderCurve: 'continuous',
    paddingHorizontal: 12,
    color: Palette.text,
    fontSize: 14,
  },
  serverConnectBtn: {
    minHeight: 48,
    minWidth: 80,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: Palette.cardPressed,
    borderRadius: 12,
    borderCurve: 'continuous',
    paddingHorizontal: 12,
  },
  serverConnectText: { color: Palette.text, fontSize: 13, fontWeight: '700' },
  serverFeedback: { color: Palette.danger, fontSize: 13 },
  body: { gap: Spacing.three },
  pressed: { opacity: 0.72 },
});
