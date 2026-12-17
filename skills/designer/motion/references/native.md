---
house_style: true
read_when:
  - "Motion runs on a phone: haptics, or a build in React Native or Expo"
---

# Motion on a phone

The `motion` skill's rules for haptics, and for React Native and Expo. The tags work as they do in the skill: a `[bar]` rule is correctness, and a `[style]` rule is the default's taste call.

## Haptics on mobile

- **Haptics confirm, the way motion does, and never decorate.** Selection for picks and toggles, a light impact for a press that commits, and the success, warning and error notifications for outcomes. [style]
- **Never on scroll, on every row, or on anything that fires repeatedly.** [style]
- **Haptics work on both mobile platforms,** and a device with no vibration motor never throws. [bar]
- **Use `expo-haptics` in an Expo app.** It covers both platforms. [style]

## React Native and Expo

- **Reanimated for the tokens,** with `withTiming` and `Easing.bezier(...)`, and `withSpring` only with damping high enough for zero overshoot, except on a hero. Gesture Handler for anything under a finger, with the shared value following the gesture directly. [style]
- **Reanimated's `sharedTransitionTag` is the shared layout ID.** Where it is unreliable on Android, Android falls back to a crossfade rather than shipping a broken move. [style]
- **Read Reduce Motion with `useReducedMotion()`,** and branch at the token level, not per screen. [style]
- **Every motion runs on iOS and Android.** Where the blur in an icon crossfade is expensive on Android, Android drops the blur and keeps scale and opacity. [bar]
- **Entering rows use presets such as `entering={FadeInDown.delay(i * 30)}`,** on the first render only, guarded with a ref, never on refetch. [style]
- **The ambient glow draws with Skia,** `@shopify/react-native-skia` with Reanimated values on the UI thread, so the blend and the blur are real on both platforms. [style]
