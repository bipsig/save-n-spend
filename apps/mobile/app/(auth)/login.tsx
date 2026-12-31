import { useState } from "react";
import { StyleSheet, View } from "react-native";
import Animated, { FadeIn, FadeOut } from "react-native-reanimated";
import { router } from "expo-router";
import { LinearGradient } from "expo-linear-gradient";
import { z } from "zod/v4";
import { Controller, useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { AppText } from "@/components/ui/AppText";
import ScreenScaffold from "@/components/shell/ScreenScaffold";
import Input from "@/components/ui/Input";
import Button from "@/components/ui/Button";
import Icon from "@/components/ui/Icon";
import PressableScale from "@/components/ui/PressableScale";
import { haptics } from "@/lib/haptics";
import { gradients, spacing, colors } from "@/theme";
import { useSession } from "@/store/session";
import { get, post } from "@/lib/api";
import type { IUser, LoginBody, LoginReply } from "@save-n-spend/types";
import FormError from "@/components/ui/FormError";

const schema = z.object({
  email: z.email("Enter a valid email"),
  password: z.string().min(8, "At least 8 characters"),
});

type FormValues = z.infer<typeof schema>;

const LoginForm = () => {
  const {
    control,
    handleSubmit,
    formState: { errors, isValid },
  } = useForm<FormValues>({
    resolver: zodResolver(schema),
    mode: "onChange",
    defaultValues: { email: "", password: "" },
  });

  const [showPassword, setShowPassword] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const signIn = useSession((s) => s.signIn);
  const setUser = useSession((s) => s.setUser);

  // login → persist token → fetch the full user → become authed.
  // No navigation here: setUser flips status and the root gate swaps to the tabs.
  const onSubmit = handleSubmit(async (values) => {
    setAuthError(null);
    setSubmitting(true);
    try {
      const body: LoginBody = { ...values, session: true };
      const { accessToken, refreshToken } = await post<LoginReply>("/auth/login", body);
      await signIn(accessToken, refreshToken);
      const me = await get<IUser>("/auth/me");
      setUser(me);
    } catch (e) {
      // Wrong credentials is the most-hit failure in the app and the least visible —
      // one line of small red text under a button the user is still looking at. The
      // buzz is what says the tap did something.
      haptics.error();
      setAuthError((e as Error).message);
    } finally {
      setSubmitting(false);
    }
  });

  return (
    <View style={styles.form}>
      <Controller
        control={control}
        name="email"
        render={({ field: { value, onChange, onBlur } }) => (
          <Input
            label="Email"
            placeholder="sagnik@email.com"
            value={value}
            onChangeText={onChange}
            onBlur={onBlur}
            error={errors.email?.message}
            keyboardType="email-address"
            autoCapitalize="none"
            autoComplete="email"
          />
        )}
      />

      <Controller
        control={control}
        name="password"
        render={({ field: { value, onChange, onBlur } }) => (
          <Input
            label="Password"
            placeholder="••••••••"
            value={value}
            onChangeText={onChange}
            onBlur={onBlur}
            error={errors.password?.message}
            autoCapitalize="none"
            secureTextEntry={!showPassword}
            rightSlot={
              // Deep, like every other bare glyph: a 20px icon has no surface to shrink.
              <PressableScale
                onPress={() => setShowPassword((s) => !s)}
                scaleTo={0.88}
                hitSlop={8}
                accessibilityLabel={showPassword ? "Hide password" : "Show password"}
              >
                <Icon name={showPassword ? "eyeOff" : "eye"} size={20} color="inkDim" />
              </PressableScale>
            }
          />
        )}
      />

      <Button
        label="Log in"
        onPress={onSubmit}
        loading={submitting}
        disabled={!isValid || submitting}
      />

      {authError && (
        <Animated.View entering={FadeIn.duration(160)} exiting={FadeOut.duration(120)}>
          <FormError message={authError} />
        </Animated.View>
      )}

      <View style={styles.divider}>
        <View style={styles.line} />
        <AppText size="xs" weight="bold" color="inkDim">OR</AppText>
        <View style={styles.line} />
      </View>

      <Button
        variant="ghost"
        label="Create an account"
        onPress={() => router.push("/(auth)/register")}
      />
    </View>
  );
};

// The brand block scrolls with the form rather than sitting in the pinned header: at the largest
// text it took most of an SE's height, and with the keyboard up the focused box had nowhere to
// go but under it (gaps row 316).
const Login = () => (
  <ScreenScaffold header={<></>}>
    <View style={styles.authhead}>
      <LinearGradient
        colors={[...gradients.brand]}
        start={{ x: 0, y: 0 }}
        end={{ x: 0.8, y: 1 }}
        style={styles.logomark}
      >
        {/* Inside a fixed 64 pt mark, so it grows only a little, as avatar initials do. */}
        <AppText size="2xl" weight="black" color="surface" maxFontSizeMultiplier={1.3}>₹</AppText>
      </LinearGradient>
      {/* Held at twice the size, as screen titles are, so "Spend" never breaks mid-word (SNS-291). */}
      <AppText size="2xl" weight="black" maxFontSizeMultiplier={2} style={styles.title}>Save n Spend</AppText>
      <AppText color="inkDim" maxFontSizeMultiplier={2} style={styles.title}>Know where every rupee goes</AppText>
    </View>
    <LoginForm />
  </ScreenScaffold>
);

export default Login;

const styles = StyleSheet.create({
  authhead: {
    alignItems: "center",
    gap: spacing.xs,
    paddingTop: spacing.xl,
    paddingBottom: spacing.lg,
  },
  title: {
    textAlign: "center",
  },
  logomark: {
    width: 64,
    height: 64,
    borderRadius: 20,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: spacing.sm,
    // Violet halo, same recipe as the primary Button glow.
    shadowColor: colors.glow,
    shadowOpacity: 0.5,
    shadowRadius: 14,
    shadowOffset: { width: 0, height: 6 },
    elevation: 10,
  },
  form: {
    gap: spacing.lg,
  },
  divider: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
  },
  line: {
    flex: 1,
    height: 1,
    backgroundColor: "rgba(255,255,255,0.09)",
  },
});
