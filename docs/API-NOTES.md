# Library notes

Version-specific behavior we verified in the installed source, so nobody has to
relearn it.

## react-native-reanimated 4.2.3

- **`withSpring` defaults changed from Reanimated 3.** The default is now
  stiffness 900, mass 4 (`GentleSpringConfig` in `animation/spring/springConfigs.ts`).
  Reanimated 3 used stiffness 100, mass 1.
  - A bare `.damping(n)` tuned for v3 is far bouncier on v4. For example,
    `damping(14)` gave a damping ratio of 0.7 on v3 and gives about 0.12 on v4,
    which overshoots by about 69%.
  - Prefer duration springs, which don't depend on those defaults:
    `ZoomIn.springify(600).dampingRatio(0.6)`.
- **Entering animations can finish out of sight.** An `entering` animation starts
  when the view mounts. If its screen is still covered or still being presented,
  it plays unseen. On iOS, both the deep link to `/paywall-welcome` and the dev
  Test Store purchase hid the welcome badge's entrance this way. A real StoreKit
  purchase in TestFlight didn't. To judge an entrance animation, remount it on a
  visible screen (for example, a temporary replay button that changes a `key`).
