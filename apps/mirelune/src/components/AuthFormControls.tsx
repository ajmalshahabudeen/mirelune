import { Ionicons } from '@expo/vector-icons';
import React, { useState } from 'react';
import {
  Controller,
  type Control,
  type FieldValues,
  type Path,
} from 'react-hook-form';
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
  type TextInputProps,
} from 'react-native';
import Animated, {
  FadeInUp,
  FadeOut,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  withTiming,
} from 'react-native-reanimated';

import { AdminAuthColors } from '@/constants/theme';

const AnimatedPressable = Animated.createAnimatedComponent(Pressable);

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
    <Animated.View
      entering={FadeInUp.duration(220)}
      exiting={FadeOut.duration(160)}
      style={[
        styles.alertBox,
        isError
          ? styles.alertDestructive
          : isWarning
            ? styles.alertWarning
            : styles.alertInfo,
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
        color={
          isError ? AdminAuthColors.destructive : AdminAuthColors.primaryBright
        }
        style={styles.alertIcon}
      />
      <View style={styles.alertTextWrap}>
        <Text
          style={[
            styles.alertTitle,
            isError && { color: AdminAuthColors.destructive },
          ]}
        >
          {title}
        </Text>
        <Text style={styles.alertDesc}>{message}</Text>
      </View>
    </Animated.View>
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
  const focused = useSharedValue(0);

  const inputWrapAnimStyle = useAnimatedStyle(() => ({
    borderColor:
      focused.get() > 0.5
        ? AdminAuthColors.inputFocusBorder
        : AdminAuthColors.inputBorder,
  }));

  return (
    <Controller
      control={control}
      name={name}
      render={({
        field: { onChange, onBlur, value },
        fieldState: { error },
      }) => (
        <View style={styles.field}>
          <View style={styles.labelRow}>
            <View style={styles.labelLeft}>
              <Text style={styles.fieldLabel}>{label}</Text>
              {hint ? <Text style={styles.fieldHint}>{hint}</Text> : null}
            </View>
            {labelRight}
          </View>

          <Animated.View
            style={[
              styles.inputWrap,
              inputWrapAnimStyle,
              error ? styles.inputWrapError : null,
            ]}
          >
            <TextInput
              value={typeof value === 'string' ? value : ''}
              onChangeText={onChange}
              onFocus={() => {
                focused.set(withTiming(1, { duration: 150 }));
              }}
              onBlur={() => {
                focused.set(withTiming(0, { duration: 150 }));
                onBlur();
              }}
              placeholder={placeholder}
              placeholderTextColor={AdminAuthColors.mutedForeground}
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
                hitSlop={8}
                onPress={() => setHidden((prev) => !prev)}
                style={styles.eyeBtn}
              >
                <Ionicons
                  name={hidden ? 'eye-outline' : 'eye-off-outline'}
                  size={18}
                  color={AdminAuthColors.mutedForeground}
                />
              </Pressable>
            ) : null}
          </Animated.View>

          {error?.message ? (
            <Animated.Text
              entering={FadeInUp.duration(160)}
              exiting={FadeOut.duration(120)}
              style={styles.errorMsg}
            >
              {error.message}
            </Animated.Text>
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
  const scale = useSharedValue(1);
  const animStyle = useAnimatedStyle(() => ({
    transform: [{ scale: scale.get() }],
  }));

  const isDisabled = disabled || loading;

  return (
    <AnimatedPressable
      disabled={isDisabled}
      onPress={onPress}
      onPressIn={() => {
        scale.set(withSpring(0.975, { damping: 18, stiffness: 320 }));
      }}
      onPressOut={() => {
        scale.set(withSpring(1, { damping: 18, stiffness: 320 }));
      }}
      style={[
        styles.buttonBase,
        variant === 'primary'
          ? styles.buttonPrimary
          : variant === 'secondary'
            ? styles.buttonSecondary
            : styles.buttonOutline,
        isDisabled && styles.buttonDisabled,
        animStyle,
      ]}
    >
      {loading ? (
        <ActivityIndicator
          size="small"
          color={
            variant === 'primary'
              ? AdminAuthColors.primaryForeground
              : AdminAuthColors.foreground
          }
        />
      ) : (
        icon
      )}
      <Text
        style={[
          styles.buttonText,
          variant === 'primary'
            ? styles.buttonTextPrimary
            : styles.buttonTextOutline,
        ]}
      >
        {title}
      </Text>
    </AnimatedPressable>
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
      title={loading ? 'Connecting with Google...' : 'Continue with Google'}
      variant="outline"
      onPress={onPress}
      loading={loading}
      disabled={disabled}
      icon={
        <Ionicons
          name="logo-google"
          size={16}
          color={AdminAuthColors.foreground}
        />
      }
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

const styles = StyleSheet.create({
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
    backgroundColor: AdminAuthColors.primarySoft,
    borderColor: AdminAuthColors.primaryBorder,
  },
  alertWarning: {
    backgroundColor: AdminAuthColors.cardInner,
    borderColor: AdminAuthColors.primaryBorder,
  },
  alertDestructive: {
    backgroundColor: AdminAuthColors.destructiveBg,
    borderColor: AdminAuthColors.destructiveBorder,
  },
  alertIcon: {
    marginTop: 1,
  },
  alertTextWrap: {
    flex: 1,
    gap: 2,
  },
  alertTitle: {
    color: AdminAuthColors.foreground,
    fontSize: 13,
    fontWeight: '700',
  },
  alertDesc: {
    color: AdminAuthColors.mutedForeground,
    fontSize: 12.5,
    lineHeight: 17.5,
  },
  field: {
    gap: 6,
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
    color: AdminAuthColors.foreground,
    fontSize: 13,
    fontWeight: '600',
  },
  fieldHint: {
    color: AdminAuthColors.mutedForeground,
    fontSize: 11.5,
  },
  inputWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: AdminAuthColors.cardInner,
    borderWidth: 1,
    borderColor: AdminAuthColors.inputBorder,
    borderRadius: 11,
    minHeight: 46,
    paddingHorizontal: 12,
  },
  inputWrapError: {
    borderColor: AdminAuthColors.destructive,
  },
  textInput: {
    flex: 1,
    color: AdminAuthColors.foreground,
    fontSize: 14,
    paddingVertical: 10,
  },
  eyeBtn: {
    paddingLeft: 8,
    paddingVertical: 6,
  },
  errorMsg: {
    color: AdminAuthColors.destructive,
    fontSize: 12,
    fontWeight: '500',
  },
  buttonBase: {
    minHeight: 46,
    borderRadius: 11,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingHorizontal: 16,
    paddingVertical: 11,
  },
  buttonPrimary: {
    backgroundColor: AdminAuthColors.primary,
  },
  buttonSecondary: {
    backgroundColor: AdminAuthColors.secondary,
  },
  buttonOutline: {
    backgroundColor: 'transparent',
    borderWidth: 1,
    borderColor: AdminAuthColors.inputBorder,
  },
  buttonDisabled: {
    opacity: 0.6,
  },
  buttonText: {
    fontSize: 14,
    fontWeight: '700',
  },
  buttonTextPrimary: {
    color: AdminAuthColors.primaryForeground,
  },
  buttonTextOutline: {
    color: AdminAuthColors.foreground,
  },
  separatorRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  separatorLine: {
    flex: 1,
    height: 1,
    backgroundColor: AdminAuthColors.border,
  },
  separatorLabel: {
    color: AdminAuthColors.mutedForeground,
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 1,
  },
});
