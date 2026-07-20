import { Tabs } from "expo-router";
import type { BottomTabBarProps } from "@react-navigation/bottom-tabs";
import { View, Text, StyleSheet, Pressable, Platform, Animated } from "react-native";
import { useRef, useEffect } from "react";
import { Ionicons } from "@expo/vector-icons";
import { BlurView } from "expo-blur";
import { useApp } from "@/lib/store";
import { t } from "@/lib/i18n";
import { C, RADIUS, shadow } from "@/lib/theme";

type IconName = keyof typeof Ionicons.glyphMap;

// Tab metadata in display order (must match the <Tabs.Screen> order below).
const TABS: { name: string; icon: IconName; labelKey: string }[] = [
  { name: "index", icon: "home", labelKey: "dashboard" },
  { name: "meals", icon: "restaurant", labelKey: "meals" },
  { name: "program", icon: "clipboard", labelKey: "program" },
  { name: "support", icon: "heart", labelKey: "support" },
  { name: "settings", icon: "settings", labelKey: "settings" },
];

// One tab: inactive = just an icon; active = a white pill with icon + label
// that springs open (like the reference dock).
function TabButton({ meta, focused, onPress }: { meta: typeof TABS[number]; focused: boolean; onPress: () => void }) {
  const { lang } = useApp();
  const anim = useRef(new Animated.Value(focused ? 1 : 0)).current;

  useEffect(() => {
    Animated.spring(anim, { toValue: focused ? 1 : 0, useNativeDriver: false, tension: 120, friction: 13 }).start();
  }, [focused]);

  const icon = (focused ? meta.icon : `${meta.icon}-outline`) as IconName;

  return (
    <Pressable onPress={onPress} style={focused ? s.tabActiveWrap : s.tabWrap} hitSlop={4}>
      {focused ? (
        <Animated.View style={[s.pill, { opacity: anim, transform: [{ scale: anim.interpolate({ inputRange: [0, 1], outputRange: [0.8, 1] }) }] }]}>
          <Ionicons name={icon} size={19} color="#0E1B33" />
          <Text style={s.pillLabel} numberOfLines={1}>{t(lang, meta.labelKey)}</Text>
        </Animated.View>
      ) : (
        <Ionicons name={icon} size={22} color="rgba(255,255,255,0.55)" />
      )}
    </Pressable>
  );
}

// Custom frosted-glass dock with the expanding active pill.
function GlassTabBar({ state, navigation }: BottomTabBarProps) {
  return (
    <View style={s.dockWrap} pointerEvents="box-none">
      <View style={[s.bar, shadow(3)]}>
        <BlurView intensity={30} tint="dark" style={StyleSheet.absoluteFill} />
        <View style={s.barTint} />
        <View style={s.barRow}>
          {state.routes.map((route, index) => {
            const meta = TABS.find((x) => x.name === route.name);
            if (!meta) return null;
            const focused = state.index === index;
            const onPress = () => {
              const event = navigation.emit({ type: "tabPress", target: route.key, canPreventDefault: true });
              if (!focused && !event.defaultPrevented) navigation.navigate(route.name as never);
            };
            return <TabButton key={route.key} meta={meta} focused={focused} onPress={onPress} />;
          })}
        </View>
      </View>
    </View>
  );
}

export default function TabsLayout() {
  const { lang } = useApp();
  return (
    <Tabs
      screenOptions={{ headerShown: false }}
      tabBar={(props) => <GlassTabBar {...props} />}
    >
      <Tabs.Screen name="index" options={{ title: t(lang, "dashboard") }} />
      <Tabs.Screen name="meals" options={{ title: t(lang, "meals") }} />
      <Tabs.Screen name="program" options={{ title: t(lang, "program") }} />
      <Tabs.Screen name="support" options={{ title: t(lang, "support") }} />
      <Tabs.Screen name="settings" options={{ title: t(lang, "settings") }} />
    </Tabs>
  );
}

const BAR_HEIGHT = 62;

const s = StyleSheet.create({
  dockWrap: {
    position: "absolute", left: 14, right: 14,
    bottom: Platform.OS === "ios" ? 26 : 16,
  },
  bar: {
    height: BAR_HEIGHT,
    borderRadius: BAR_HEIGHT / 2,
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.10)",
    backgroundColor: "rgba(14,27,51,0.82)", // navy fallback if blur is weak
    overflow: "hidden",
  },
  barTint: { ...StyleSheet.absoluteFillObject, backgroundColor: "rgba(14,27,51,0.55)" },
  barRow: {
    flex: 1, flexDirection: "row", alignItems: "center", justifyContent: "space-around",
    paddingHorizontal: 8,
  },
  tabWrap: {
    width: 44, height: BAR_HEIGHT, alignItems: "center", justifyContent: "center",
  },
  tabActiveWrap: {
    height: BAR_HEIGHT, alignItems: "center", justifyContent: "center",
  },
  pill: {
    flexDirection: "row", alignItems: "center", gap: 7,
    backgroundColor: "#fff", borderRadius: RADIUS.pill,
    paddingHorizontal: 16, paddingVertical: 9,
  },
  pillLabel: { color: "#0E1B33", fontSize: 14, fontWeight: "800", letterSpacing: -0.2 },
});
