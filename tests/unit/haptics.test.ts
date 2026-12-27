import { describe, expect, it, vi, afterEach } from "vitest";
import { triggerHaptic } from "../../lib/haptics";

describe("haptics helper", () => {
  const originalNavigator = globalThis.navigator;

  afterEach(() => {
    Object.defineProperty(globalThis, "navigator", {
      value: originalNavigator,
      configurable: true,
    });
  });

  it("no-ops safely when vibrate is absent", () => {
    Object.defineProperty(globalThis, "navigator", {
      value: {},
      configurable: true,
    });
    expect(() => triggerHaptic("play")).not.toThrow();
    expect(() => triggerHaptic("win")).not.toThrow();
  });

  it("triggers subtle patterns on supported devices", () => {
    const vibrate = vi.fn(() => true);
    Object.defineProperty(globalThis, "navigator", {
      value: { vibrate },
      configurable: true,
    });
    triggerHaptic("play");
    triggerHaptic("uno");
    expect(vibrate).toHaveBeenCalledWith(10);
    expect(vibrate).toHaveBeenCalledWith([16, 40, 24]);
  });
});
