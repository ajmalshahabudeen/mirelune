import { createRequire } from 'node:module';
import path from 'node:path';
import { beforeEach, expect, mock, test } from 'bun:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

const require = createRequire(import.meta.url);
const appRoot = path.resolve(import.meta.dirname, '..');

const { prepareRelations } = await import(
  '../node_modules/react-native-gesture-handler/src/v3/hooks/utils/relationUtils.ts'
);

const ghScrollViews = [];
const panGestures = [];
const animatedViews = [];
const navigation = [];
let nextHandlerTag = 100;
let reduced = false;
let blurPlayer;

function makeSharedValue(initial) {
  return {
    value: initial,
    get() {
      return this.value;
    },
    set(next) {
      this.value = typeof next === 'function' ? next(this.value) : next;
    },
  };
}

function freezeObjectDeep(value, seen = new Set()) {
  if (!value || (typeof value !== 'object' && typeof value !== 'function')) return;
  if (seen.has(value)) return;
  seen.add(value);
  if (Array.isArray(value)) {
    value.forEach((item) => freezeObjectDeep(item, seen));
    Object.preventExtensions(value);
    return;
  }
  for (const key of Object.keys(value)) {
    freezeObjectDeep(value[key], seen);
  }
  Object.preventExtensions(value);
}

const Passthrough = ({ children }) => React.createElement('div', null, children ?? null);

mock.module('react-native', () => ({
  Platform: {
    OS: 'android',
    select: (obj) => obj.android ?? obj.default,
  },
  BackHandler: { addEventListener: () => ({ remove: () => {} }) },
  StyleSheet: {
    create: (styles) => styles,
    absoluteFill: { position: 'absolute', left: 0, right: 0, top: 0, bottom: 0 },
  },
  Dimensions: { get: () => ({ width: 390, height: 844 }) },
  useWindowDimensions: () => ({ width: 390, height: 844 }),
  View: Passthrough,
  Modal: Passthrough,
  Pressable: Passthrough,
  KeyboardAvoidingView: Passthrough,
  FlatList: ({ renderScrollComponent, data = [], renderItem }) => {
    const scrollEl = renderScrollComponent ? renderScrollComponent({ children: null }) : null;
    return React.createElement(
      'div',
      null,
      scrollEl,
      data.map((item, index) => (renderItem ? renderItem({ item, index }) : null)),
    );
  },
}));

mock.module('react-native-reanimated', () => ({
  default: {
    View: (props) => {
      animatedViews.push(props);
      return React.createElement('div', null, props.children ?? null);
    },
  },
  LinearTransition: {
    duration: (duration) => ({ easing: (easing) => ({ duration, easing }) }),
  },
  Easing: {
    cubic: (t) => t,
    quad: (t) => t,
    bezier: () => (t) => t,
    out: (fn) => fn,
    in: (fn) => fn,
  },
  useSharedValue: (initial) => {
    const ref = React.useRef(null);
    if (ref.current === null) ref.current = makeSharedValue(initial);
    return ref.current;
  },
  useAnimatedStyle: (updater) => updater,
  ReduceMotion: { Never: 'never' },
  useReducedMotion: () => reduced,
  cancelAnimation: () => {},
  withSpring: (toValue, _config, callback) => {
    callback?.(true);
    return toValue;
  },
  withTiming: (toValue, _config, callback) => {
    callback?.(true);
    return toValue;
  },
}));

mock.module('expo-router', () => ({
  useFocusEffect: (effect) => { blurPlayer = effect(); },
  useNavigation: () => ({ isFocused: () => true }),
  useRouter: () => ({ canGoBack: () => true, back: () => navigation.push('back') }),
}));
mock.module('../src/services/haptics', () => ({ triggerHaptic: () => {} }));

mock.module('react-native-worklets', () => ({
  scheduleOnRN: (fn, ...args) => fn(...args),
  scheduleOnUI: (fn, ...args) => fn(...args),
}));

mock.module('expo-blur', () => ({
  BlurTargetView: Passthrough,
  BlurView: Passthrough,
}));

mock.module('react-native-gesture-handler', () => ({
  GestureDetector: Passthrough,
  usePanGesture: (config) => {
    const ref = React.useRef(null);
    if (ref.current === null) {
      const handlerTag = nextHandlerTag++;
      ref.current = {
        handlerTag,
        type: 'Pan',
        config,
        detectorCallbacks: {
          reanimatedEventHandler: {
            workletEventHandler: { __nonCopyableWorkletEventHandler: true },
          },
        },
        gestureRelations: prepareRelations({}, handlerTag),
      };
    } else {
      ref.current.config = config;
    }
    panGestures.push(ref.current);
    return ref.current;
  },
  ScrollView: (props) => {
    const handlerTag = nextHandlerTag++;
    const relations = prepareRelations(
      { simultaneousWith: props.simultaneousWith },
      handlerTag,
    );
    ghScrollViews.push({ handlerTag, props, relations });
    return React.createElement('div', null, props.children ?? null);
  },
}));

const { GlassSheet, SheetFlatList, SheetScrollView } = await import(
  '../src/components/GlassSheet.tsx'
);
const { PlayerExpansionContext, usePlayerDismiss } = await import('../src/hooks/use-player-dismiss.ts');

beforeEach(() => {
  ghScrollViews.length = 0;
  panGestures.length = 0;
  animatedViews.length = 0;
  navigation.length = 0;
  nextHandlerTag = 100;
  reduced = false;
});

test('sheet keeps the previous top edge during panel changes without scaling content', () => {
  const renderSheet = (animateContentChanges) => {
    animatedViews.length = 0;
    renderToStaticMarkup(React.createElement(GlassSheet, {
      visible: true,
      animateContentChanges,
      onClose: () => {},
    }, 'Options'));
    return animatedViews.find((view) => view.layout)?.layout;
  };
  expect(renderSheet(false)).toBeUndefined();
  const layout = renderSheet(true);
  for (const [from, to] of [[180, 530], [530, 180], [180, 180]]) {
    const { initialValues, animations } = layout({ currentOriginY: from, targetOriginY: to });
    expect(initialValues.transform).toEqual([{ translateY: from - to }]);
    expect(animations.transform).toEqual([{ translateY: 0 }]);
  }
  reduced = true;
  expect(renderSheet(true)).toBeUndefined();
});

test('player reveals the mini player on drag and on Back, and restores it after a cancelled swipe', () => {
  const expansion = makeSharedValue(0);
  let handler;
  function Player() {
    handler = usePlayerDismiss(true);
    return null;
  }
  for (reduced of [false, true]) {
    renderToStaticMarkup(React.createElement(
      PlayerExpansionContext, { value: expansion }, React.createElement(Player),
    ));
    expect(expansion.get()).toBe(1);
    const pan = handler.gesture.config;
    pan.onActivate();
    pan.onUpdate({ translationY: 422 });
    expect(expansion.get()).toBe(0.5);
    expect(handler.style().transform[0].translateY).toBe(reduced ? 0 : 422);
    pan.onDeactivate({ velocityY: 0, canceled: true });
    expect(expansion.get()).toBe(1);
    blurPlayer();
    expect(expansion.get()).toBe(0);
  }
});

test('player rejects accidental pulls, reversed and cancelled swipes, and closes only once', () => {
  let handler;
  function Player({ enabled }) {
    handler = usePlayerDismiss(enabled);
    return null;
  }
  renderToStaticMarkup(React.createElement(Player, { enabled: false }));
  expect(handler.gesture.config.enabled).toBe(false);
  for (const [distance, velocity] of [[50, 1000], [220, 0]]) {
    renderToStaticMarkup(React.createElement(Player, { enabled: true }));
    const pan = handler.gesture.config;
    const drag = (translationY, velocityY, canceled = false) => {
      pan.onActivate();
      pan.onUpdate({ translationY });
      expect(handler.style().transform[0].translateY).toBe(translationY);
      pan.onDeactivate({ velocityY, canceled });
    };
    drag(80, 20);
    drag(320, -400);
    drag(280, 1100, true);
    expect(handler.style().transform[0].translateY).toBe(0);
    expect(navigation).toEqual([]);
    drag(distance, velocity);
    handler.close();
    expect(navigation).toEqual(['back']);
    navigation.length = 0;
  }
});

test('Worklets Babel transform never captures gesture or context objects in player or sheet closures', () => {
  const babel = require('@babel/core');
  const preset = require.resolve('babel-preset-expo', {
    paths: [appRoot, path.dirname(require.resolve('expo/package.json', { paths: [appRoot] }))],
  });
  const workletsPlugin = require.resolve('react-native-worklets/plugin', { paths: [appRoot] });

  for (const relPath of ['src/components/GlassSheet.tsx', 'src/components/MiniPlayer.tsx', 'src/hooks/use-player-dismiss.ts']) {
    const filePath = path.resolve(appRoot, relPath);
    const transformed = babel.transformFileSync(filePath, {
      presets: [preset],
      plugins: [workletsPlugin],
      caller: { name: 'metro', bundler: 'metro', platform: 'android' },
    });

    const closures = [...(transformed?.code.matchAll(/__closure\s*=\s*\[([^\]]*)\]/g) ?? [])].map(
      (match) => match[1],
    );
    expect(closures.length).toBeGreaterThan(0);

    for (const closureVars of closures) {
      expect(closureVars).not.toMatch(/\bpanGesture\b/);
      expect(closureVars).not.toMatch(/\b(router|navigation)\b/);
      expect(closureVars).not.toMatch(/\bdragCtx\b/);
      expect(closureVars).not.toMatch(/\bscrollCtx\b/);
      expect(closureVars).not.toMatch(/\breportScrollOffset\b/);
      expect(closureVars).not.toMatch(/\bclearScrollOffset\b/);
    }
  }
}, 20000);

test('GlassSheet coordinates nested SheetScrollViews and SheetFlatList without freezing panGesture relations', () => {
  let closeCount = 0;

  renderToStaticMarkup(
    React.createElement(
      GlassSheet,
      {
        visible: true,
        onClose: () => {
          closeCount += 1;
        },
      },
      React.createElement(
        SheetScrollView,
        { keyboardShouldPersistTaps: 'handled' },
        React.createElement(SheetScrollView, { nestedScrollEnabled: true }),
        React.createElement(SheetFlatList, {
          data: [{ id: '1' }],
          renderItem: () => null,
        }),
      ),
    ),
  );

  expect(panGestures.length).toBeGreaterThan(0);
  const sheetPan = panGestures[0];
  expect(ghScrollViews).toHaveLength(3);

  const sheetView = animatedViews.find((props) => typeof props.onLayout === 'function');
  expect(sheetView).toBeDefined();
  sheetView.onLayout({ nativeEvent: { layout: { height: 400 } } });
  const getTranslateY = () => sheetView.style[2]().transform[0].translateY;
  expect(getTranslateY()).toBe(0);

  // Every SheetScrollView / SheetFlatList registers simultaneously with the sheet's panGesture.
  for (const view of ghScrollViews) {
    expect(view.props.simultaneousWith).toBe(sheetPan);
    expect(view.props.disableReanimated).toBe(false);
    expect(view.relations.simultaneousHandlers).toContain(sheetPan.handlerTag);
    expect(sheetPan.gestureRelations.simultaneousHandlers).toContain(view.handlerTag);
  }

  // Even if a Worklet freezes what is captured in SheetScrollView worklets, panGesture remains extensible.
  freezeObjectDeep({
    onBegin: ghScrollViews[0].props.onBegin,
    onFinalize: ghScrollViews[0].props.onFinalize,
  });
  expect(Object.isExtensible(sheetPan.gestureRelations.simultaneousHandlers)).toBe(true);

  // Mounting another SheetScrollView dynamically (like switching panels in TrackOptionsSheet) succeeds.
  const extraTag = nextHandlerTag++;
  expect(() => prepareRelations({ simultaneousWith: sheetPan }, extraTag)).not.toThrow();
  expect(sheetPan.gestureRelations.simultaneousHandlers).toContain(extraTag);

  // Verify nested scroll tracking + top handoff to sheet drag.
  const [outerScroll, innerScroll] = ghScrollViews;
  outerScroll.props.onBegin();
  innerScroll.props.onBegin();

  // Spurious extra onBegin on same scrollable must not double-count, and scrolled inner blocks drag.
  innerScroll.props.onBegin();
  outerScroll.props.onScroll({ nativeEvent: { contentOffset: { y: 24 } } });
  innerScroll.props.onScroll({ nativeEvent: { contentOffset: { y: 48 } } });

  sheetPan.config.onBegin();
  sheetPan.config.onUpdate({ translationY: 60, changeY: 60, velocityY: 120 });
  expect(getTranslateY()).toBe(0);

  // Inner reaching 0 still yields while outer remains scrolled (> 2).
  innerScroll.props.onScroll({ nativeEvent: { contentOffset: { y: 0 } } });
  sheetPan.config.onUpdate({ translationY: 80, changeY: 20, velocityY: 120 });
  expect(getTranslateY()).toBe(0);

  // Once both are at top and user pulls down, sheet drag engages cleanly and dismisses on release.
  outerScroll.props.onScroll({ nativeEvent: { contentOffset: { y: 0 } } });
  sheetPan.config.onUpdate({ translationY: 96, changeY: 16, velocityY: 240 });
  sheetPan.config.onUpdate({ translationY: 216, changeY: 120, velocityY: 820 });
  expect(getTranslateY()).toBe(120);

  innerScroll.props.onFinalize();
  outerScroll.props.onFinalize();
  outerScroll.props.onFinalize();
  sheetPan.config.onFinalize();
  expect(closeCount).toBe(1);
});
