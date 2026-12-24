import { useAtomValue } from "@effect/atom-react";
import {
  resetTimingDescription,
  resetBufferPresets,
  customMinutesLabel,
  parseResetBuffer,
  resetBufferLabel,
} from "@t3tools/client-runtime/reset-timing";
import { DEFAULT_RESET_BUFFER_MINS } from "@t3tools/contracts/settings";
import { useState } from "react";
import { Platform, View } from "react-native";
import { AppText, AppTextInput } from "../../components/ui/AppText";
import { SegmentedControl } from "../../components/ui/SegmentedControl";
import {
  resetTimingPreferencesAtom,
  saveMobilePreferences,
  usageLimitsShowUsedAtom,
} from "../../state/preferences";
import { useAtomCommand } from "../../state/use-atom-command";
import { SettingsSwitchRow } from "./components/SettingsSwitchRow";
import { useGT, useMessages } from "gt-react-native";
import { AndroidNavigationAppearanceSection } from "./appearance/sections/AndroidNavigationAppearanceSection";
import { ScreenScrollView as ScrollView } from "../../components/ui/ScreenScrollView";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { SettingsRow } from "./components/SettingsRow";
import { SettingsScreen } from "./components/SettingsScreen";
import { SettingsSection } from "./components/SettingsSection";
import { CodeAppearanceSection } from "./appearance/sections/CodeAppearanceSection";
import { TerminalAppearanceSection } from "./appearance/sections/TerminalAppearanceSection";
import { TextAppearanceSection } from "./appearance/sections/TextAppearanceSection";
import { ThemeAppearanceSection } from "./appearance/sections/ThemeAppearanceSection";
import { ToolCallsAppearanceSection } from "./appearance/sections/ToolCallsAppearanceSection";

export function SettingsAppearanceRouteScreen() {
  const gt = useGT();
  const m = useMessages();
  const preferences = useAtomValue(resetTimingPreferencesAtom);
  const minutes = preferences?.usageLimitsResetBufferMins ?? DEFAULT_RESET_BUFFER_MINS;
  const [custom, setCustom] = useState(false);
  const [draft, setDraft] = useState<string | null>(null);
  const preset = resetBufferPresets.find((item) => item.id === String(minutes));
  const selected = custom || !preset ? "custom" : preset.id;
  const insets = useSafeAreaInsets();
  const showUsed = useAtomValue(usageLimitsShowUsedAtom);
  const savePreferences = useAtomCommand(saveMobilePreferences);

  return (
    <SettingsScreen title={gt`Appearance`}>
      <ScrollView
        contentInsetAdjustmentBehavior="automatic"
        showsVerticalScrollIndicator={false}
        className="flex-1"
        contentContainerClassName="gap-6 px-5 pt-4"
        contentContainerStyle={{
          paddingBottom: Math.max(insets.bottom, 18) + 18,
        }}
      >
        <ThemeAppearanceSection />
        {Platform.OS === "android" ? <AndroidNavigationAppearanceSection /> : null}
        <TextAppearanceSection />
        <TerminalAppearanceSection />
        <CodeAppearanceSection />
        <ToolCallsAppearanceSection />
        <SettingsSection>
          <SettingsSwitchRow
            label={gt`Show usage consumed`}
            subtitle={gt`Fill usage limit bars from 0% to 100% used instead of draining the remaining allowance.`}
            disabled={showUsed === null}
            value={showUsed === true}
            onValueChange={(value) => void savePreferences({ usageLimitsShowUsed: value })}
          />
          <SettingsSwitchRow
            label={gt`Show optimal reset time`}
            subtitle={m(resetTimingDescription)}
            disabled={showUsed === null}
            value={preferences?.usageLimitsShowResetTiming === true}
            onValueChange={(usageLimitsShowResetTiming) =>
              void savePreferences({ usageLimitsShowResetTiming })
            }
          />
          {preferences?.usageLimitsShowResetTiming ? (
            <View className="gap-3 px-4 py-3">
              <AppText className="text-base text-foreground">{m(resetBufferLabel)}</AppText>
              <SegmentedControl
                options={resetBufferPresets.map(({ id, label }) => ({
                  value: id,
                  label: m(label),
                }))}
                selected={selected}
                onSelect={(id) => {
                  setCustom(id === "custom");
                  if (id !== "custom")
                    void savePreferences({ usageLimitsResetBufferMins: Number(id) });
                }}
              />
              {selected === "custom" ? (
                <View className="flex-row items-center gap-2">
                  <AppText className="flex-1 text-sm text-foreground-muted">
                    {m(customMinutesLabel)}
                  </AppText>
                  <AppTextInput
                    accessibilityLabel={m(customMinutesLabel)}
                    keyboardType="number-pad"
                    className="w-20 rounded-lg bg-background p-2 text-foreground"
                    value={draft ?? String(minutes)}
                    onChangeText={setDraft}
                    onEndEditing={({ nativeEvent }) => {
                      setDraft(null);
                      const value = parseResetBuffer(nativeEvent.text);
                      if (value !== null && value !== minutes)
                        void savePreferences({ usageLimitsResetBufferMins: value });
                    }}
                  />
                </View>
              ) : null}
            </View>
          ) : null}
          <SettingsRow icon="text.alignleft" label={gt`Thread rows`} target="SettingsThreadRows" />
        </SettingsSection>
      </ScrollView>
    </SettingsScreen>
  );
}
