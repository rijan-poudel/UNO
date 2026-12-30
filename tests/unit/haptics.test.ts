import { afterEach, describe, expect, it, vi } from "vitest";
import { triggerHaptic, type HapticKind } from "../../lib/haptics";

describe("haptics helper", () => {
  const originalNavigator = globalThis.navigator;

  afterEach(() => {
    Object.defineProperty(globalThis, "navigator", {
      value: originalNavigator,
      configurable: true,
    });
    vi.restoreAllMocks();
  });

  it("no-ops safely when vibrate is absent", () => {
    Object.defineProperty(globalThis, "navigator", {
      value: {},
      configurable: true,
    });
    expect(() => triggerHaptic("play")).not.toThrow();
    expect(() => triggerHaptic("win")).not.toThrow();
  });

  it("triggers subtle patterns on supported web devices", () => {
    const vibrate = vi.fn(() => true);
    Object.defineProperty(globalThis, "navigator", {
      value: { vibrate },
      configurable: true,
    });
    triggerHaptic("play");
    triggerHaptic("uno");
    triggerHaptic("heavy");
    triggerHaptic("lose");
    expect(vibrate).toHaveBeenCalledWith(10);
    expect(vibrate).toHaveBeenCalledWith([16, 40, 24]);
    expect(vibrate).toHaveBeenCalledWith(22);
    expect(vibrate).toHaveBeenCalledWith([30, 40, 30]);
  });

  it("covers every kind without throwing", () => {
    const vibrate = vi.fn(() => true);
    Object.defineProperty(globalThis, "navigator", {
      value: { vibrate },
      configurable: true,
    });
    const kinds: HapticKind[] = [
      "light",
      "play",
      "heavy",
      "uno",
      "win",
      "lose",
    ];
    for (const kind of kinds) expect(() => triggerHaptic(kind)).not.toThrow();
    expect(vibrate).toHaveBeenCalledTimes(kinds.length);
  });
});
