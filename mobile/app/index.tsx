import { useEffect, useRef, useState } from "react";
import { View, Animated, StyleSheet } from "react-native";
import { Redirect } from "expo-router";
import { useApp } from "@/lib/store";
import { C } from "@/lib/theme";

// Branded intro: the splash artwork fades in with a slow zoom, holds a moment,
// then fades out into Get Started (or the dashboard if already signed in).
const INTRO_MS = 2400;

export default function Index() {
  const { loading, authed, hasProfile } = useApp();
  const [introDone, setIntroDone] = useState(false);
  const fade = useRef(new Animated.Value(0)).current;
  const scale = useRef(new Animated.Value(1.08)).current;

  useEffect(() => {
    Animated.parallel([
      Animated.timing(fade, { toValue: 1, duration: 500, useNativeDriver: true }),
      Animated.timing(scale, { toValue: 1, duration: INTRO_MS, useNativeDriver: true }),
    ]).start();
    const timer = setTimeout(() => {
      Animated.timing(fade, { toValue: 0, duration: 350, useNativeDriver: true })
        .start(() => setIntroDone(true));
    }, INTRO_MS);
    return () => clearTimeout(timer);
  }, []);

  // The intro doubles as the loading screen — by the time it finishes,
  // the session check is usually done too.
  if (!introDone || loading) {
    return (
      <View style={s.wrap}>
        <Animated.Image
          source={require("../assets/wolf/splash.png")}
          style={[s.img, { opacity: fade, transform: [{ scale }] }]}
          resizeMode="cover"
        />
      </View>
    );
  }

  if (!authed) return <Redirect href="/welcome" />;
  // On cold start, only a fully set-up account goes straight to the app;
  // anything else starts at Get Started. (Login/signup route to onboarding
  // explicitly, so no one gets stuck.)
  return <Redirect href={hasProfile ? "/(tabs)" : "/welcome"} />;
}

const s = StyleSheet.create({
  wrap: { flex: 1, backgroundColor: C.bg },
  img: { ...StyleSheet.absoluteFillObject, width: undefined, height: undefined },
});
