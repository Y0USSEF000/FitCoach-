import { useEffect, useRef } from "react";
import {
  View,
  Text,
  StyleSheet,
  Animated,
  Pressable,
  Image,
  ScrollView,
  useWindowDimensions,
} from "react-native";
import { useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";

import { useApp } from "@/lib/store";
import { t } from "@/lib/i18n";
import { Screen, DuoButton, IconName } from "@/lib/ui";
import {
  C,
  SPACING,
  FONT,
  RADIUS,
  shadow,
} from "@/lib/theme";

type FeatureProps = {
  icon: IconName;
  tint: string;
  title: string;
  delay: number;
};

function Feature({
  icon,
  tint,
  title,
  delay,
}: FeatureProps) {
  const animation = useRef(
    new Animated.Value(0),
  ).current;

  useEffect(() => {
    Animated.spring(animation, {
      toValue: 1,
      delay,
      useNativeDriver: true,
      tension: 80,
      friction: 11,
    }).start();
  }, [animation, delay]);

  const translateX = animation.interpolate({
    inputRange: [0, 1],
    outputRange: [24, 0],
  });

  return (
    <Animated.View
      style={[
        styles.feature,
        {
          opacity: animation,
          transform: [{ translateX }],
        },
      ]}
    >
      <View
        style={[
          styles.featureIcon,
          {
            backgroundColor: `${tint}18`,
            borderColor: `${tint}38`,
          },
        ]}
      >
        <Ionicons
          name={icon}
          size={21}
          color={tint}
        />
      </View>

      <Text style={styles.featureText}>
        {title}
      </Text>
    </Animated.View>
  );
}

export default function Welcome() {
  const router = useRouter();
  const { lang } = useApp();
  const { width, height } =
    useWindowDimensions();

  const fade = useRef(
    new Animated.Value(0),
  ).current;

  const rise = useRef(
    new Animated.Value(24),
  ).current;

  useEffect(() => {
    Animated.parallel([
      Animated.timing(fade, {
        toValue: 1,
        duration: 650,
        useNativeDriver: true,
      }),

      Animated.spring(rise, {
        toValue: 0,
        useNativeDriver: true,
        tension: 60,
        friction: 10,
      }),
    ]).start();
  }, [fade, rise]);

  const compactScreen = height < 760;

  /*
   * The hero uses a fixed responsive height instead
   * of an aspect ratio. This prevents portrait images
   * from being heavily cropped.
   */
  const heroHeight = Math.min(
    Math.max(width * 0.82, 300),
    410,
  );

  const heroRadius = Math.min(
    width * 0.11,
    46,
  );

  return (
    <Screen
      edges={["top", "bottom"]}
      bg={C.bg}
    >
      <ScrollView
        showsVerticalScrollIndicator={false}
        bounces={false}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={
          styles.scrollContent
        }
      >
        {/* Hero section */}
        <View
          style={[
            styles.hero,
            {
              height: heroHeight,
              borderBottomLeftRadius:
                heroRadius,
              borderBottomRightRadius:
                heroRadius,
            },
          ]}
        >
          {/* Decorative blue background shapes */}
          <View
            style={[
              styles.blueCircle,
              styles.blueCircleTop,
            ]}
          />

          <View
            style={[
              styles.blueCircle,
              styles.blueCircleBottom,
            ]}
          />

          {/* Wolf or gym image */}
          <View style={styles.heroImageContainer}>
            <Image
              source={require("../assets/wolf/wolf-hero.png")}
              style={styles.heroImage}
              resizeMode="contain"
            />
          </View>

          {/* Dark overlay at the top */}
          <View style={styles.topOverlay} />

          {/* MacroWolf label */}
          <View style={styles.heroTopRow}>
            <View style={styles.logoChip}>
              <Ionicons
                name="paw"
                size={15}
                color="#FFFFFF"
              />

              <Text style={styles.logoChipText}>
                MACROWOLF
              </Text>
            </View>
          </View>
        </View>

        {/* Main content */}
        <Animated.View
          style={[
            styles.content,
            compactScreen &&
              styles.contentCompact,
            {
              opacity: fade,
              transform: [
                {
                  translateY: rise,
                },
              ],
            },
          ]}
        >
          {/* Heading */}
          <View>
            <Text
              style={[
                styles.title,
                compactScreen &&
                  styles.titleCompact,
              ]}
            >
              {t(lang, "welcome_title_a")}
              {"\n"}

              <Text style={styles.titleAccent}>
                {t(
                  lang,
                  "welcome_title_b",
                )}
              </Text>
            </Text>

            <Text style={styles.subtitle}>
              {t(lang, "tagline")}
            </Text>
          </View>

          {/* Features */}
          <View style={styles.features}>
            <Feature
              icon="camera"
              tint={C.primary}
              title={t(lang, "feat_1")}
              delay={150}
            />

            <Feature
              icon="stats-chart"
              tint={C.green}
              title={t(lang, "feat_2")}
              delay={260}
            />

            <Feature
              icon="trophy"
              tint={C.orange}
              title={t(lang, "feat_3")}
              delay={370}
            />
          </View>

          {/* Buttons */}
          <View style={styles.actions}>
            <DuoButton
              label={t(
                lang,
                "get_started",
              )}
              icon="arrow-forward"
              onPress={() =>
                router.push("/auth")
              }
            />

            <Pressable
              onPress={() =>
                router.push("/login")
              }
              hitSlop={10}
              style={({ pressed }) => [
                styles.loginLink,
                pressed &&
                  styles.loginLinkPressed,
              ]}
            >
              <Text style={styles.loginText}>
                {t(
                  lang,
                  "have_account",
                )}{" "}
                <Text
                  style={
                    styles.loginStrong
                  }
                >
                  {t(lang, "log_in")}
                </Text>
              </Text>
            </Pressable>
          </View>
        </Animated.View>
      </ScrollView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  scrollContent: {
    flexGrow: 1,
    paddingBottom: SPACING.sm,
  },

  /*
   * HERO
   */
  hero: {
    width: "100%",
    position: "relative",
    overflow: "hidden",
    backgroundColor: "#030914",
    ...shadow(3),
  },

  heroImageContainer: {
    ...StyleSheet.absoluteFillObject,
    alignItems: "center",
    justifyContent: "center",
    zIndex: 2,
  },

  heroImage: {
    width: "100%",
    height: "100%",
  },

  blueCircle: {
    position: "absolute",
    borderRadius: 999,
    backgroundColor:
      "rgba(40, 104, 255, 0.22)",
  },

  blueCircleTop: {
    width: 210,
    height: 210,
    top: -85,
    right: -65,
  },

  blueCircleBottom: {
    width: 250,
    height: 250,
    bottom: -105,
    left: -90,
  },

  topOverlay: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    height: 130,
    zIndex: 3,
    backgroundColor:
      "rgba(0, 0, 0, 0.08)",
  },

  heroTopRow: {
    position: "absolute",
    top: SPACING.lg,
    left: SPACING.xl,
    right: SPACING.xl,
    zIndex: 5,
    flexDirection: "row",
    alignItems: "center",
  },

  logoChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: RADIUS.pill,
    backgroundColor:
      "rgba(27, 36, 57, 0.84)",
    borderWidth: 1,
    borderColor:
      "rgba(255, 255, 255, 0.30)",
  },

  logoChipText: {
    color: "#FFFFFF",
    fontSize: FONT.tiny,
    fontWeight: "900",
    letterSpacing: 1.8,
  },

  /*
   * CONTENT
   */
  content: {
    paddingHorizontal: SPACING.xl,
    paddingTop: SPACING.xl,
    paddingBottom: SPACING.lg,
  },

  contentCompact: {
    paddingTop: SPACING.lg,
  },

  title: {
    color: C.text,
    fontSize: 31,
    lineHeight: 38,
    fontWeight: "900",
    letterSpacing: -1,
  },

  titleCompact: {
    fontSize: 28,
    lineHeight: 34,
  },

  titleAccent: {
    color: C.primary,
  },

  subtitle: {
    color: C.sub,
    fontSize: FONT.body,
    lineHeight: 23,
    fontWeight: "600",
    marginTop: SPACING.sm,
    maxWidth: 390,
  },

  /*
   * FEATURES
   */
  features: {
    gap: SPACING.md,
    marginTop: SPACING.xl,
  },

  feature: {
    flexDirection: "row",
    alignItems: "center",
    gap: SPACING.md,
  },

  featureIcon: {
    width: 48,
    height: 48,
    borderRadius: 15,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },

  featureText: {
    flex: 1,
    color: C.text,
    fontSize: FONT.body,
    lineHeight: 22,
    fontWeight: "700",
  },

  /*
   * ACTIONS
   */
  actions: {
    gap: SPACING.xs,
    marginTop: SPACING.xl,
  },

  loginLink: {
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: SPACING.md,
    borderRadius: RADIUS.md,
  },

  loginLinkPressed: {
    opacity: 0.65,
  },

  loginText: {
    color: C.sub,
    fontSize: FONT.body,
    fontWeight: "600",
  },

  loginStrong: {
    color: C.primary,
    fontWeight: "900",
  },
});