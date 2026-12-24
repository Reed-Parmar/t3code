import * as DateTime from "effect/DateTime";
import { ProviderDriverKind } from "@t3tools/contracts/providerInstance";
import type {
  ServerProviderResetCreditOption,
  ServerProviderUsageWindow,
} from "@t3tools/contracts/providerUsageLimits";
import { describe, expect, it } from "vite-plus/test";
import { resetTiming } from "./resetTiming.ts";

const now = Date.UTC(2026, 11, 24);
const hour = 3_600_000;
const after = (hours: number) => DateTime.formatIso(DateTime.makeUnsafe(now + hours * hour));
const weekly: ServerProviderUsageWindow = {
  id: "seven_day",
  kind: "weekly",
  label: "Weekly",
  usedPercent: 40,
  resetsAt: after(88),
  windowDurationMins: 168 * 60,
};

function codex(expiresIn?: number, windows: ServerProviderUsageWindow[] = []) {
  return {
    driver: ProviderDriverKind.make("codex"),
    limits: {
      checkedAt: after(0),
      windows,
      resetCredits: {
        availableCount: 1,
        nextExpiresAt: expiresIn === undefined ? undefined : after(expiresIn),
      },
    },
  };
}

describe("weekly reset timing", () => {
  it("uses the configured buffer if expiry comes before exhaustion", () => {
    expect(resetTiming(codex(41), weekly, now)).toMatchObject({
      action: "deadline",
      at: now + 40 * hour,
      remaining: 60,
    });
    expect(resetTiming(codex(41), weekly, now, 45)).toMatchObject({ at: now + 40.25 * hour });
    expect(resetTiming(codex(0.5), weekly, now, 0)).toMatchObject({
      action: "deadline",
      at: now + hour / 2,
    });
    expect(resetTiming(codex(0.5), weekly, now)).toMatchObject({ action: "review" });
    expect(resetTiming(codex(0), weekly, now)).toBeNull();
    expect(resetTiming(codex(), weekly, now)).toMatchObject({ action: "undated" });
  });

  it("does not recommend waiting for the weekly refresh if already blocked or running out first", () => {
    expect(resetTiming(codex(96), weekly, now)).toMatchObject({ action: "save" });
    expect(resetTiming(codex(96), { ...weekly, usedPercent: 100 }, now)).toMatchObject({
      action: "now",
    });
    const depletedSoon = { ...weekly, usedPercent: 80 };
    for (const credit of [codex(96), codex(41), codex()]) {
      expect(resetTiming(credit, depletedSoon, now)).toMatchObject({
        action: "empty",
        at: now + 20 * hour,
      });
    }
    expect(resetTiming(codex(41), { ...depletedSoon, resetsAt: after(167) }, now)).toMatchObject({
      action: "deadline",
    });
  });

  it("uses unrounded spending across live covered allowances at the 48-hour boundary", () => {
    const light = { ...weekly, usedPercent: 20 };
    const session = { ...weekly, kind: "session" as const, usedPercent: 20.1, resetsAt: after(1) };
    expect(resetTiming(codex(49), light, now)?.locked).toBe(true);
    expect(resetTiming(codex(48), light, now)?.locked).toBe(false);
    expect(resetTiming(codex(48), { ...light, usedPercent: 0 }, now)?.locked).toBe(true);
    expect(resetTiming(codex(49, [session]), { ...light, usedPercent: 0 }, now)?.locked).toBe(
      false,
    );
    expect(resetTiming(codex(49, [{ ...session, resetsAt: after(-1) }]), light, now)?.locked).toBe(
      true,
    );
    expect(resetTiming(codex(49), session, now)).toBeNull();
    expect(resetTiming(codex(49), { ...weekly, resetsAt: after(-1) }, now)).toBeNull();
  });

  it("chooses the first expiring whole-week Claude credit independently of its label and account expiry", () => {
    const option = (
      kind: ServerProviderResetCreditOption["kind"],
      hours: number,
    ): ServerProviderResetCreditOption => ({
      kind,
      creditId: String(kind),
      label: "Weekly reset",
      description: "test",
      availableCount: 1,
      expiresAt: after(hours),
    });
    const ignored = [
      option("fable", 1),
      option("session", 2),
      option(undefined, 3),
      option("weekly", -1),
    ];
    const claude = (options: ServerProviderResetCreditOption[]) => ({
      driver: ProviderDriverKind.make("claudeAgent"),
      limits: {
        checkedAt: after(0),
        windows: [weekly],
        resetCredits: { availableCount: options.length, nextExpiresAt: after(1), options },
      },
    });
    expect(resetTiming(claude(ignored), weekly, now)).toBeNull();
    const account = claude([...ignored, option("weekly", 40), option("full", 12)]);
    expect(resetTiming(account, weekly, now)).toMatchObject({
      action: "deadline",
      kind: "full",
      at: now + 11 * hour,
    });
    expect(resetTiming(account, { ...weekly, id: "seven_day_fable" }, now)).toBeNull();
  });
});
