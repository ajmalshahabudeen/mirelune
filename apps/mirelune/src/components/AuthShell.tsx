import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { useRouter } from 'expo-router';
import React, { useState, type ReactNode } from 'react';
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
import Animated, { FadeInDown, FadeInUp } from 'react-native-reanimated';
import { SafeAreaView } from 'react-native-safe-area-context';

import { AdminAuthColors } from '@/constants/theme';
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
  const savedAdminUrl = useSettingsStore((s) => s.adminServerUrl);

  const [showServerConfig, setShowServerConfig] = useState(false);
  const [urlDraft, setUrlDraft] = useState(savedAdminUrl || adminUrl || '');
  const [serverFeedback, setServerFeedback] = useState<string | null>(null);

  async function handleConnectAdmin() {
    setServerFeedback(null);
    const trimmed = urlDraft.trim();
    const resolved = trimmed
      ? await discoverAdminServer({ customUrl: trimmed, saveUrl: true })
      : await discoverAdminServer();
    if (resolved) {
      setServerFeedback(`Connected to ${resolved}`);
      setShowServerConfig(false);
    } else {
      setServerFeedback('Admin backend did not respond on /api/health.');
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
            <Ionicons name="arrow-back" size={18} color={AdminAuthColors.foreground} />
            <Text style={styles.backText}>Back</Text>
          </Pressable>

          <Pressable
            onPress={() => {
              setUrlDraft(savedAdminUrl || adminUrl || '');
              setShowServerConfig((v) => !v);
            }}
            style={({ pressed }) => [styles.statusChip, pressed && styles.pressed]}
          >
            {discoveringAdmin ? (
              <ActivityIndicator size="small" color={AdminAuthColors.primaryBright} />
            ) : (
              <View
                style={[
                  styles.statusDot,
                  {
                    backgroundColor: adminUrl
                      ? '#1ED760'
                      : AdminAuthColors.destructive,
                  },
                ]}
              />
            )}
            <Text style={styles.statusChipText} numberOfLines={1}>
              {discoveringAdmin
                ? 'Finding Admin...'
                : adminUrl
                  ? 'Admin Connected'
                  : 'Set Admin URL'}
            </Text>
          </Pressable>
        </View>

        <ScrollView
          contentContainerStyle={styles.scrollContent}
          keyboardShouldPersistTaps="handled"
        >
          <Animated.View
            entering={FadeInDown.withInitialValues({ translateY: 16 })
              .springify()
              .damping(20)
              .stiffness(190)}
            style={styles.card}
          >
            <View style={styles.brandRow}>
              <View style={styles.logoTile}>
                <Image
                  source={require('@/assets/images/mirelune-logo.png')}
                  style={styles.logoImage}
                  contentFit="contain"
                />
              </View>
              <View>
                <Text style={styles.eyebrow}>MIRELUNE</Text>
                <Text style={styles.tagline}>A reflection of sound</Text>
              </View>
            </View>

            <View style={styles.headerBlock}>
              <Text style={styles.cardTitle}>{title}</Text>
              <Text style={styles.cardSubtitle}>{subtitle}</Text>
            </View>

            {showServerConfig || !adminUrl ? (
              <Animated.View entering={FadeInUp.duration(200)} style={styles.serverBox}>
                <View style={styles.serverTopRow}>
                  <Text style={styles.serverTitle}>
                    {adminUrl ? 'Admin Auth Backend' : 'Connect to Mirelune Admin Backend'}
                  </Text>
                  {adminUrl ? (
                    <Pressable onPress={() => setShowServerConfig(false)}>
                      <Text style={styles.serverHide}>Hide</Text>
                    </Pressable>
                  ) : null}
                </View>
                <Text style={styles.serverHint}>
                  Uses port 38466 on LAN (auto-detected with server) or your Admin HTTPS URL.
                </Text>
                <View style={styles.serverInputRow}>
                  <TextInput
                    value={urlDraft}
                    onChangeText={setUrlDraft}
                    placeholder="http://192.168.1.50:38466 or https://..."
                    placeholderTextColor={AdminAuthColors.mutedForeground}
                    autoCapitalize="none"
                    autoCorrect={false}
                    style={styles.serverInput}
                  />
                  <Pressable
                    disabled={discoveringAdmin}
                    onPress={() => void handleConnectAdmin()}
                    style={({ pressed }) => [
                      styles.serverConnectBtn,
                      pressed && styles.pressed,
                    ]}
                  >
                    <Text style={styles.serverConnectText}>
                      {discoveringAdmin ? '...' : urlDraft.trim() ? 'Connect' : 'Detect'}
                    </Text>
                  </Pressable>
                </View>
                {serverFeedback ? (
                  <Text style={styles.serverFeedback}>{serverFeedback}</Text>
                ) : null}
              </Animated.View>
            ) : null}

            <View style={styles.body}>{children}</View>
          </Animated.View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: {
    flex: 1,
    backgroundColor: AdminAuthColors.background,
  },
  flexOne: {
    flex: 1,
  },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 10,
    gap: 10,
  },
  backBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: 999,
    backgroundColor: AdminAuthColors.card,
    borderWidth: 1,
    borderColor: AdminAuthColors.border,
  },
  backText: {
    color: AdminAuthColors.foreground,
    fontSize: 13,
    fontWeight: '600',
  },
  statusChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: 999,
    backgroundColor: AdminAuthColors.card,
    borderWidth: 1,
    borderColor: AdminAuthColors.border,
    maxWidth: '58%',
  },
  statusDot: {
    width: 7,
    height: 7,
    borderRadius: 4,
  },
  statusChipText: {
    color: AdminAuthColors.mutedForeground,
    fontSize: 12,
    fontWeight: '600',
  },
  scrollContent: {
    flexGrow: 1,
    justifyContent: 'center',
    paddingHorizontal: 16,
    paddingVertical: 16,
  },
  card: {
    width: '100%',
    maxWidth: 448,
    alignSelf: 'center',
    backgroundColor: AdminAuthColors.card,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: AdminAuthColors.border,
    padding: 22,
    gap: 18,
  },
  brandRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  logoTile: {
    width: 42,
    height: 42,
    borderRadius: 12,
    backgroundColor: AdminAuthColors.cardInner,
    borderWidth: 1,
    borderColor: AdminAuthColors.border,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 6,
  },
  logoImage: {
    width: '100%',
    height: '100%',
  },
  eyebrow: {
    color: AdminAuthColors.primaryBright,
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 2.2,
  },
  tagline: {
    color: AdminAuthColors.mutedForeground,
    fontSize: 12,
    marginTop: 1,
  },
  headerBlock: {
    gap: 4,
  },
  cardTitle: {
    color: AdminAuthColors.foreground,
    fontSize: 23,
    fontWeight: '700',
    letterSpacing: -0.4,
  },
  cardSubtitle: {
    color: AdminAuthColors.mutedForeground,
    fontSize: 13.5,
    lineHeight: 19,
  },
  serverBox: {
    backgroundColor: AdminAuthColors.cardInner,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: AdminAuthColors.border,
    padding: 12,
    gap: 8,
  },
  serverTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  serverTitle: {
    color: AdminAuthColors.foreground,
    fontSize: 12.5,
    fontWeight: '700',
  },
  serverHide: {
    color: AdminAuthColors.primaryBright,
    fontSize: 12,
    fontWeight: '600',
  },
  serverHint: {
    color: AdminAuthColors.mutedForeground,
    fontSize: 11.5,
    lineHeight: 16,
  },
  serverInputRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  serverInput: {
    flex: 1,
    backgroundColor: AdminAuthColors.background,
    borderWidth: 1,
    borderColor: AdminAuthColors.inputBorder,
    borderRadius: 9,
    paddingHorizontal: 10,
    paddingVertical: 8,
    color: AdminAuthColors.foreground,
    fontSize: 12.5,
  },
  serverConnectBtn: {
    backgroundColor: AdminAuthColors.secondary,
    borderRadius: 9,
    paddingHorizontal: 12,
    paddingVertical: 9,
  },
  serverConnectText: {
    color: AdminAuthColors.foreground,
    fontSize: 12.5,
    fontWeight: '700',
  },
  serverFeedback: {
    color: AdminAuthColors.mutedForeground,
    fontSize: 11.5,
  },
  body: {
    gap: 16,
  },
  pressed: {
    opacity: 0.78,
  },
});
