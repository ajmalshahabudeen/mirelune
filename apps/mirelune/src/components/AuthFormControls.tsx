import { Ionicons } from '@expo/vector-icons';
import React, { useState } from 'react';
import { Controller, type Control, type FieldValues, type Path } from 'react-hook-form';
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
  type TextInputProps,
} from 'react-native';

import { Palette, Spacing } from '@/constants/theme';

export function AuthAlert({
  variant = 'info',
  title,
  message,
}: {
  variant?: 'destructive' | 'info' | 'warning';
  title: string;
  message: string;
}) {
  const isError = variant === 'destructive';
  const isWarning = variant === 'warning';

  return (
    <View
      accessibilityRole={isError ? 'alert' : undefined}
      accessibilityLiveRegion="polite"
      style={[
        styles.alertBox,
        isError ? styles.alertDestructive : isWarning ? styles.alertWarning : styles.alertInfo,
      ]}
    >
      <Ionicons
        name={
          isError
            ? 'close-circle-outline'
            : isWarning
              ? 'warning-outline'
              : 'information-circle-outline'
        }
        size={18}
        color={isError ? Palette.danger : Palette.primary}
        style={styles.alertIcon}
      />
      <View style={styles.alertTextWrap}>
        <Text style={[styles.alertTitle, isError && { color: Palette.danger }]}>{title}</Text>
        <Text selectable style={styles.alertDesc}>
          {message}
        </Text>
      </View>
    </View>
  );
}

interface AuthFormFieldProps<T extends FieldValues> {
  control: Control<T>;
  name: Path<T>;
  label: string;
  hint?: string;
  placeholder?: string;
  secureTextEntry?: boolean;
  keyboardType?: TextInputProps['keyboardType'];
  autoCapitalize?: TextInputProps['autoCapitalize'];
  autoComplete?: TextInputProps['autoComplete'];
  returnKeyType?: TextInputProps['returnKeyType'];
  maxLength?: number;
  onSubmitEditing?: () => void;
  labelRight?: React.ReactNode;
}

export function AuthFormField<T extends FieldValues>({
  control,
  name,
  label,
  hint,
  placeholder,
  secureTextEntry = false,
  keyboardType = 'default',
  autoCapitalize = 'none',
  autoComplete,
  returnKeyType = 'next',
  maxLength,
  onSubmitEditing,
  labelRight,
}: AuthFormFieldProps<T>) {
  const [hidden, setHidden] = useState(secureTextEntry);
  const [focused, setFocused] = useState(false);

  return (
    <Controller
      control={control}
      name={name}
      render={({ field: { onChange, onBlur, value, ref }, fieldState: { error } }) => (
        <View style={styles.field}>
          <View style={styles.labelRow}>
            <View style={styles.labelLeft}>
              <Text style={styles.fieldLabel}>{label}</Text>
              {hint ? <Text style={styles.fieldHint}>{hint}</Text> : null}
            </View>
            {labelRight}
          </View>

          <View
            style={[
              styles.inputWrap,
              focused && styles.inputWrapFocused,
              error ? styles.inputWrapError : null,
            ]}
          >
            <TextInput
              ref={ref}
              accessibilityLabel={label}
              selectionColor={Palette.primary}
              submitBehavior={returnKeyType === 'next' ? 'submit' : 'blurAndSubmit'}
              value={typeof value === 'string' ? value : ''}
              onChangeText={onChange}
              onFocus={() => setFocused(true)}
              onBlur={() => {
                setFocused(false);
                onBlur();
              }}
              placeholder={placeholder}
              placeholderTextColor={Palette.textSecondary}
              secureTextEntry={secureTextEntry ? hidden : false}
              keyboardType={keyboardType}
              autoCapitalize={autoCapitalize}
              autoCorrect={false}
              autoComplete={autoComplete}
              returnKeyType={returnKeyType}
              maxLength={maxLength}
              onSubmitEditing={onSubmitEditing}
              style={styles.textInput}
            />
            {secureTextEntry ? (
              <Pressable
                accessibilityLabel={hidden ? `Show ${label}` : `Hide ${label}`}
                accessibilityRole="button"
                hitSlop={8}
                onPress={() => setHidden((prev) => !prev)}
                style={({ pressed }) => [styles.eyeBtn, pressed && styles.buttonPressed]}
              >
                <Ionicons
                  name={hidden ? 'eye-outline' : 'eye-off-outline'}
                  size={18}
                  color={Palette.textSecondary}
                />
              </Pressable>
            ) : null}
          </View>

          {error?.message ? (
            <Text accessibilityRole="alert" style={styles.errorMsg}>
              {error.message}
            </Text>
          ) : null}
        </View>
      )}
    />
  );
}

export function AuthButton({
  title,
  onPress,
  variant = 'primary',
  loading = false,
  disabled = false,
  icon,
}: {
  title: string;
  onPress: () => void;
  variant?: 'primary' | 'outline' | 'secondary';
  loading?: boolean;
  disabled?: boolean;
  icon?: React.ReactNode;
}) {
  const isDisabled = disabled || loading;

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={title}
      accessibilityState={{ busy: loading, disabled: isDisabled }}
      disabled={isDisabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.buttonBase,
        variant === 'primary'
          ? styles.buttonPrimary
          : variant === 'secondary'
            ? styles.buttonSecondary
            : styles.buttonOutline,
        isDisabled && styles.buttonDisabled,
        pressed && !isDisabled && styles.buttonPressed,
      ]}
    >
      {loading ? (
        <ActivityIndicator size="small" color={variant === 'primary' ? Palette.bg : Palette.text} />
      ) : (
        icon
      )}
      <Text
        style={[
          styles.buttonText,
          variant === 'primary' ? styles.buttonTextPrimary : styles.buttonTextOutline,
        ]}
      >
        {title}
      </Text>
    </Pressable>
  );
}

export function GoogleAuthButton({
  onPress,
  loading = false,
  disabled = false,
}: {
  onPress: () => void;
  loading?: boolean;
  disabled?: boolean;
}) {
  return (
    <AuthButton
      title={loading ? 'Connecting…' : 'Continue with Google'}
      variant="outline"
      onPress={onPress}
      loading={loading}
      disabled={disabled}
      icon={<Ionicons name="logo-google" size={18} color={Palette.text} />}
    />
  );
}

export function AuthSeparator({ label }: { label?: string }) {
  return (
    <View style={styles.separatorRow}>
      <View style={styles.separatorLine} />
      {label ? <Text style={styles.separatorLabel}>{label}</Text> : null}
      <View style={styles.separatorLine} />
    </View>
  );
}

export function AuthSwitchLink({
  prompt,
  action,
  onPress,
  disabled,
}: {
  prompt: string;
  action: string;
  onPress: () => void;
  disabled: boolean;
}) {
  return (
    <Pressable
      accessibilityRole="link"
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [styles.switchLink, pressed && styles.buttonPressed]}
    >
      <Text style={styles.switchPrompt}>
        {prompt} <Text style={styles.switchAction}>{action}</Text>
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  switchLink: { minHeight: 48, justifyContent: 'center', alignSelf: 'center' },
  switchPrompt: { textAlign: 'center', color: Palette.textSecondary, fontSize: 14 },
  switchAction: { color: Palette.primary, fontWeight: '700' },
  alertBox: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    borderRadius: 12,
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 11,
  },
  alertInfo: {
    backgroundColor: Palette.primarySoft,
    borderColor: Palette.primaryBorder,
  },
  alertWarning: {
    backgroundColor: Palette.glassInput,
    borderColor: Palette.primaryBorder,
  },
  alertDestructive: {
    backgroundColor: Palette.dangerSoft,
    borderColor: Palette.danger,
  },
  alertIcon: {
    marginTop: 1,
  },
  alertTextWrap: {
    flex: 1,
    gap: 2,
  },
  alertTitle: {
    color: Palette.text,
    fontSize: 13,
    fontWeight: '700',
  },
  alertDesc: {
    color: Palette.textSecondary,
    fontSize: 12.5,
    lineHeight: 17.5,
  },
  field: {
    gap: Spacing.two,
  },
  labelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  labelLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flexShrink: 1,
  },
  fieldLabel: {
    color: Palette.text,
    fontSize: 14,
    fontWeight: '700',
  },
  fieldHint: {
    color: Palette.textSecondary,
    fontSize: 11.5,
  },
  inputWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: Palette.glassInput,
    borderWidth: 1,
    borderColor: Palette.borderStrong,
    borderRadius: 14,
    borderCurve: 'continuous',
    minHeight: 52,
    paddingHorizontal: Spacing.three,
  },
  inputWrapFocused: {
    borderColor: Palette.primary,
  },
  inputWrapError: {
    borderColor: Palette.danger,
  },
  textInput: {
    flex: 1,
    color: Palette.text,
    outlineWidth: 0,
    minWidth: 0,
    fontSize: 16,
    minHeight: 50,
    paddingVertical: 12,
  },
  eyeBtn: {
    paddingLeft: 12,
    minHeight: 44,
    justifyContent: 'center',
  },
  errorMsg: {
    color: Palette.danger,
    fontSize: 12,
    fontWeight: '500',
  },
  buttonBase: {
    minHeight: 52,
    borderRadius: 999,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingHorizontal: 16,
    paddingVertical: 11,
  },
  buttonPrimary: {
    backgroundColor: Palette.primary,
  },
  buttonSecondary: {
    backgroundColor: Palette.glassControl,
  },
  buttonOutline: {
    backgroundColor: 'transparent',
    borderWidth: 1,
    borderColor: Palette.borderStrong,
  },
  buttonDisabled: {
    opacity: 0.68,
  },
  buttonPressed: {
    opacity: 0.82,
  },
  buttonText: {
    flexShrink: 1,
    textAlign: 'center',
    fontSize: 15,
    fontWeight: '800',
  },
  buttonTextPrimary: {
    color: Palette.bg,
  },
  buttonTextOutline: {
    color: Palette.text,
  },
  separatorRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  separatorLine: {
    flex: 1,
    height: 1,
    backgroundColor: Palette.border,
  },
  separatorLabel: {
    color: Palette.textSecondary,
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 1,
  },
});
