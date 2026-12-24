import type {
  ServerProviderUsageWindow,
  ServerProviderResetCredits,
} from "@t3tools/contracts/providerUsageLimits";
import { DEFAULT_RESET_BUFFER_MINS, MAX_RESET_BUFFER_MINS } from "@t3tools/contracts/settings";
import { elapsedShare, type LimitAccount, remainingPercent } from "@t3tools/shared/usageLimits";
import { formatDuration } from "@t3tools/shared/usageLimitsCopy";
import { msg, type M } from "gt-i18n";

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

export const resetBufferPresets = [
  { id: "15", label: msg("15 min") },
  { id: "30", label: msg("30 min") },
  { id: "60", label: msg("1 hr") },
  { id: "120", label: msg("2 hr") },
  { id: "custom", label: msg("Custom") },
] as const;

export function parseResetBuffer(value: string) {
  const minutes = Number(value);
  return /^\d+$/.test(value.trim()) && Number.isInteger(minutes) && minutes <= MAX_RESET_BUFFER_MINS
    ? minutes
    : null;
}

export const resetTimingDescription = msg(
  "Suggest when to use a banked reset based on weekly usage and expiry. Resets stay manual.",
);
export const resetBufferLabel = msg("Reset expiry buffer");
export const customMinutesLabel = msg("Custom minutes (0–1440)");

function weeklyCredit(driver: string, credits: ServerProviderResetCredits, now: number) {
  if (driver === "codex") {
    const expiry = credits.nextExpiresAt ? Date.parse(credits.nextExpiresAt) : Infinity;
    return expiry > now ? { kind: "codex" as const, expiry } : null;
  }
  if (driver !== "claudeAgent") return null;
  let first: { kind: "weekly" | "full"; expiry: number } | null = null;
  for (const option of credits.options ?? []) {
    const { kind, availableCount, expiresAt } = option;
    if (!availableCount || (kind !== "weekly" && kind !== "full")) continue;
    const expiry = expiresAt ? Date.parse(expiresAt) : Infinity;
    if (expiry > now && (!first || expiry < first.expiry)) first = { kind, expiry };
  }
  return first;
}

export function resetTiming(
  account: Pick<LimitAccount, "driver" | "limits">,
  window: ServerProviderUsageWindow,
  now: number,
  bufferMins = DEFAULT_RESET_BUFFER_MINS,
) {
  const { driver, limits } = account;
  const credits = limits.resetCredits;
  if (
    !credits?.availableCount ||
    limits.unavailable ||
    window.kind !== "weekly" ||
    window.modelIds?.length ||
    (driver === "claudeAgent" && window.id !== "seven_day")
  )
    return null;
  const credit = weeklyCredit(driver, credits, now);
  const refresh = Date.parse(window.resetsAt ?? "");
  if (!credit || !(refresh > now)) return null;

  const { expiry, kind } = credit;
  const deadline = expiry - bufferMins * MINUTE;
  const used = window.usedPercent;
  const elapsed = elapsedShare(window, now);
  // A burst at the start of the week isn't enough to extrapolate from.
  const empty =
    elapsed !== null && elapsed >= 0.05 && window.windowDurationMins && used > 0
      ? now + elapsed * window.windowDurationMins * MINUTE * ((100 - used) / used)
      : Infinity;
  const threshold = expiry - now <= 48 * HOUR ? 0 : 20;
  const locked =
    kind === "codex" &&
    used <= threshold &&
    !limits.windows.some(
      (other) =>
        other.kind === "session" &&
        !other.modelIds?.length &&
        other.usedPercent > threshold &&
        (!other.resetsAt || Date.parse(other.resetsAt) > now),
    );

  const details = { kind, expiry, locked, remaining: remainingPercent(window) };
  if (used >= 100) return { ...details, action: "now" as const };
  if (empty < Math.min(deadline, refresh))
    return { ...details, action: "empty" as const, at: empty };
  if (!Number.isFinite(expiry)) return { ...details, action: "undated" as const };
  if (refresh < expiry && empty >= refresh) {
    return { ...details, action: "save" as const, shortGap: deadline <= refresh };
  }
  if (deadline <= now) return { ...details, action: "review" as const };
  return { ...details, action: "deadline" as const, at: deadline };
}

export function resetTimingCopy(
  timing: NonNullable<ReturnType<typeof resetTiming>>,
  now: number,
  m: M,
  timestamp = (at: number) =>
    new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" }).format(at),
) {
  const { kind, remaining, locked, expiry } = timing;
  const title =
    kind === "weekly"
      ? m(msg("Weekly reset"))
      : kind === "full"
        ? m(msg("Full reset"))
        : m(msg("Banked reset"));
  const when = (at: number) =>
    m(msg`${{ time: timestamp(at) }} · in ${{ duration: formatDuration(at - now, m) }}`);
  const advice = () => {
    switch (timing.action) {
      case "now":
        return m(msg("Use now if you need more usage."));
      case "undated":
        return m(msg("Keep until you run out. No expiry reported."));
      case "save":
        return timing.shortGap
          ? m(
              msg`Weekly refresh first. Credit expires in ${{ duration: formatDuration(expiry - now, m) }}.`,
            )
          : m(msg("Save for next week unless you run out sooner."));
      case "review":
        return m(msg`Expires in ${{ duration: formatDuration(expiry - now, m) }}. Review now.`);
      case "empty":
        return m(msg`When empty · estimated ${{ time: when(timing.at) }}`);
      case "deadline":
        return m(msg`Review by ${{ time: when(timing.at) }}`);
    }
  };
  const note =
    kind === "codex"
      ? m(msg("Refilling weekly usage can restart the 7-day clock."))
      : m(msg("Your weekly refresh stays on schedule."));
  const warning = locked
    ? m(msg("Codex requires over 20% used on a covered limit, or any usage in the final 48 hours."))
    : timing.action !== "save" && remaining > 0 && remaining < 100
      ? m(msg`Using now leaves ${{ remaining }}% of your weekly allowance unused.`)
      : null;
  return { title, advice: advice(), note, warning };
}
