import { Ionicons } from '@expo/vector-icons';
import type { Expression } from 'blobatar/expression';
import React from 'react';
import { ActivityIndicator, Modal, Pressable, StyleSheet, Text, View } from 'react-native';

import { UserBlobatar } from '@/components/UserBlobatar';
import { AdminAuthColors, Palette } from '@/constants/theme';

export interface MireluneDialogSummary {
  seed: string;
  avatarTitle: string;
  title: string;
  subtitle: string;
  animate?: boolean;
  expression?: Expression;
}

interface MireluneDialogProps {
  visible: boolean;
  onClose: () => void;
  closeLabel: string;
  closeDisabled?: boolean;
  icon: keyof typeof Ionicons.glyphMap;
  tone?: 'primary' | 'destructive';
  title: string;
  subtitle: string;
  body: string;
  summary?: MireluneDialogSummary;
  cancelLabel: string;
  confirmLabel: string;
  confirmIcon: keyof typeof Ionicons.glyphMap;
  confirmLoading?: boolean;
  onConfirm: () => void;
}

/**
 * Shared Mirelune dark modal dialog matching AdminAuthColors for auth,
 * sync, and account confirmation flows.
 */
export function MireluneDialog({
  visible,
  onClose,
  closeLabel,
  closeDisabled = false,
  icon,
  tone = 'primary',
  title,
  subtitle,
  body,
  summary,
  cancelLabel,
  confirmLabel,
  confirmIcon,
  confirmLoading = false,
  onConfirm,
}: MireluneDialogProps) {
  const isDestructive = tone === 'destructive';
  const busy = closeDisabled || confirmLoading;

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      onRequestClose={() => {
        if (!busy) onClose();
      }}
    >
      <View style={styles.backdrop}>
        <Pressable
          accessibilityLabel={closeLabel}
          disabled={busy}
          style={StyleSheet.absoluteFill}
          onPress={onClose}
        />
        <View style={styles.card}>
          <View style={styles.headerRow}>
            <View
              style={[
                styles.iconCircle,
                isDestructive ? styles.iconCircleDestructive : styles.iconCirclePrimary,
              ]}
            >
              <Ionicons
                name={icon}
                size={20}
                color={
                  isDestructive ? AdminAuthColors.destructive : AdminAuthColors.primaryBright
                }
              />
            </View>
            <View style={styles.headerTextWrap}>
              <Text style={styles.title}>{title}</Text>
              <Text
                style={[
                  styles.subtitle,
                  isDestructive ? styles.subtitleDestructive : styles.subtitlePrimary,
                ]}
              >
                {subtitle}
              </Text>
            </View>
            <Pressable
              accessibilityLabel="Dismiss"
              disabled={busy}
              onPress={onClose}
              style={({ pressed }) => [styles.closeBtn, pressed && !busy && styles.pressed]}
            >
              <Ionicons name="close" size={18} color={AdminAuthColors.mutedForeground} />
            </Pressable>
          </View>

          <Text style={styles.bodyText}>{body}</Text>

          {summary ? (
            <View style={styles.summaryBox}>
              <UserBlobatar
                seed={summary.seed}
                size={34}
                animate={Boolean(summary.animate)}
                expression={summary.expression}
                title={summary.avatarTitle}
              />
              <View style={styles.summaryTextWrap}>
                <Text style={styles.summaryTitle} numberOfLines={1}>
                  {summary.title}
                </Text>
                <Text style={styles.summarySub} numberOfLines={2}>
                  {summary.subtitle}
                </Text>
              </View>
            </View>
          ) : null}

          <View style={styles.actionsRow}>
            <Pressable
              accessibilityRole="button"
              disabled={busy}
              onPress={onClose}
              style={({ pressed }) => [
                styles.secondaryBtn,
                styles.flexOne,
                busy && styles.disabledBtn,
                pressed && !busy && styles.pressed,
              ]}
            >
              <Text style={styles.secondaryBtnText}>{cancelLabel}</Text>
            </Pressable>

            <Pressable
              accessibilityRole="button"
              accessibilityState={{ busy: confirmLoading }}
              disabled={busy}
              onPress={onConfirm}
              style={({ pressed }) => [
                styles.confirmBtn,
                isDestructive ? styles.confirmBtnDestructive : styles.confirmBtnPrimary,
                styles.flexOne,
                busy && styles.disabledBtn,
                pressed && !busy && styles.pressed,
              ]}
            >
              {confirmLoading ? (
                <ActivityIndicator size="small" color="#FFFFFF" />
              ) : (
                <>
                  <Ionicons
                    name={confirmIcon}
                    size={16}
                    color={isDestructive ? '#FFFFFF' : AdminAuthColors.primaryForeground}
                  />
                  <Text
                    style={[
                      styles.confirmBtnText,
                      isDestructive
                        ? styles.confirmBtnTextDestructive
                        : styles.confirmBtnTextPrimary,
                    ]}
                  >
                    {confirmLabel}
                  </Text>
                </>
              )}
            </Pressable>
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.74)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 20,
  },
  card: {
    width: '100%',
    maxWidth: 420,
    backgroundColor: AdminAuthColors.card,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: AdminAuthColors.border,
    padding: 18,
    gap: 14,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  iconCircle: {
    width: 42,
    height: 42,
    borderRadius: 12,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  iconCirclePrimary: {
    backgroundColor: AdminAuthColors.primarySoft,
    borderColor: AdminAuthColors.primaryBorder,
  },
  iconCircleDestructive: {
    backgroundColor: AdminAuthColors.destructiveBg,
    borderColor: AdminAuthColors.destructiveBorder,
  },
  headerTextWrap: {
    flex: 1,
    gap: 2,
  },
  title: {
    color: AdminAuthColors.foreground,
    fontSize: 17,
    fontWeight: '800',
  },
  subtitle: {
    fontSize: 12,
    fontWeight: '700',
  },
  subtitlePrimary: {
    color: AdminAuthColors.primaryBright,
  },
  subtitleDestructive: {
    color: AdminAuthColors.destructive,
  },
  closeBtn: {
    padding: 6,
    borderRadius: 10,
  },
  bodyText: {
    color: AdminAuthColors.mutedForeground,
    fontSize: 13.5,
    lineHeight: 20,
  },
  summaryBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 11,
    backgroundColor: AdminAuthColors.cardInner,
    borderWidth: 1,
    borderColor: AdminAuthColors.border,
    borderRadius: 14,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  summaryTextWrap: {
    flex: 1,
    gap: 2,
  },
  summaryTitle: {
    color: AdminAuthColors.foreground,
    fontSize: 13,
    fontWeight: '700',
  },
  summarySub: {
    color: AdminAuthColors.mutedForeground,
    fontSize: 12,
    lineHeight: 16,
  },
  actionsRow: {
    flexDirection: 'row',
    gap: 10,
    paddingTop: 2,
  },
  flexOne: {
    flex: 1,
  },
  secondaryBtn: {
    backgroundColor: AdminAuthColors.secondary,
    borderWidth: 1,
    borderColor: AdminAuthColors.inputBorder,
    borderRadius: 12,
    minHeight: 44,
    paddingHorizontal: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  secondaryBtnText: {
    color: AdminAuthColors.secondaryForeground,
    fontSize: 13.5,
    fontWeight: '700',
  },
  confirmBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    borderRadius: 12,
    minHeight: 44,
    paddingHorizontal: 14,
  },
  confirmBtnPrimary: {
    backgroundColor: AdminAuthColors.primary,
  },
  confirmBtnDestructive: {
    backgroundColor: Palette.primaryDeep,
  },
  confirmBtnText: {
    fontSize: 13.5,
    fontWeight: '800',
  },
  confirmBtnTextPrimary: {
    color: AdminAuthColors.primaryForeground,
  },
  confirmBtnTextDestructive: {
    color: '#FFFFFF',
  },
  disabledBtn: {
    opacity: 0.65,
  },
  pressed: {
    opacity: 0.78,
  },
});
