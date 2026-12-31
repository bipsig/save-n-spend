import { useState } from "react";
import { Modal, Platform, Pressable, StyleSheet, View } from "react-native";
import DateTimePicker from "@react-native-community/datetimepicker";
import type { DateTimePickerEvent } from "@react-native-community/datetimepicker";
import Caps from "./Caps";
import Button from "./Button";
import { colors, withAlpha } from "@/theme";
import { formatCalendar, formatClock, localCalendar } from "@/lib/format/date";
import FieldRow from "./FieldRow";
import { instantToPicker, pickedToInstant } from "@/lib/date";
import { calendarDate, zonedParts } from "@/lib/zone";

type Mode = "date" | "datetime";

type Props = {
  /** Sentence case; the capitals come from `Caps`. */
  label: string;
  value: Date;
  onChange: (date: Date) => void;
  minimumDate?: Date;
  maximumDate?: Date;
  /** "datetime" adds a time step, so the row shows and sets both date and time. */
  mode?: Mode;
  error?: string | null;
  /** Given, `value`, `onChange` and the limits are real instants, shown and edited on this
   *  zone's clock (the account's): a transaction's "When" (gaps row 58). Absent, they are the
   *  picker's own Dates, a day picked with `dayToPicker` / `pickerToDay` (lib/date). */
  zone?: string;
  /** Shown but not changeable: no chevron, not a button (a closed trip's dates). */
  readOnly?: boolean;
};

// Zone-less: the picker's Date means its local fields, what the user spun the wheels to. With
// `zone`, instants cross into and out of that form here, so the row and the wheels read the
// account's clock.
const formatDate = (d: Date): string => formatCalendar(localCalendar(d), "dayYear");

const formatTime = (d: Date): string => formatClock(d.getHours(), d.getMinutes());

// Merge a picked time (hours/minutes) onto a picked date, so the datetime flow
// keeps both halves instead of one clobbering the other.
const withTime = (date: Date, time: Date): Date => {
  const merged = new Date(date);
  merged.setHours(time.getHours(), time.getMinutes(), 0, 0);
  return merged;
};

const DateField = ({ label, value: valueIn, onChange: onChangeIn, minimumDate: minIn, maximumDate: maxIn, mode = "date", error, zone, readOnly = false }: Props) => {
  const toPicker = (d: Date) => (zone ? instantToPicker(d, zone) : d);
  const value = toPicker(valueIn);
  const minimumDate = minIn && toPicker(minIn);
  const maximumDate = maxIn && toPicker(maxIn);
  const onChange = (picked: Date) => onChangeIn(zone ? pickedToInstant(picked, valueIn, zone) : picked);
  const [show, setShow] = useState(false);
  // Android has no combined datetime dialog — we chain date → time ourselves.
  const [androidStep, setAndroidStep] = useState<"date" | "time">("date");
  const [androidDate, setAndroidDate] = useState<Date | null>(null);

  const open = () => {
    setAndroidStep("date");
    setAndroidDate(null);
    setShow(true);
  };

  const onAndroidChange = (event: DateTimePickerEvent, selected?: Date) => {
    if (event.type !== "set" || !selected) {
      setShow(false);
      setAndroidStep("date");
      return;
    }
    // Datetime: after the date, roll straight into the time dialog.
    if (mode === "datetime" && androidStep === "date") {
      setAndroidDate(selected);
      setAndroidStep("time");
      return;
    }
    const result =
      mode === "datetime" && androidDate ? withTime(androidDate, selected) : selected;
    onChange(result);
    setShow(false);
    setAndroidStep("date");
  };

  const onIosChange = (_event: DateTimePickerEvent, selected?: Date) => {
    if (selected) onChange(selected);
  };

  // With a zone, the row reads the instant itself: the wheels can't show a time in the phone's
  // spring-forward gap (gaps row 241).
  const clock = zone ? zonedParts(valueIn, zone) : null;
  const shownDate = zone ? formatCalendar(calendarDate(valueIn, zone), "dayYear") : formatDate(value);
  const shownTime = clock ? formatClock(clock.hour, clock.minute) : formatTime(value);
  const display = mode === "datetime" ? `${shownDate} · ${shownTime}` : shownDate;

  return (
    <>
      <FieldRow label={label} value={display} icon="date" onPress={readOnly ? undefined : open} error={error} />

      {Platform.OS === "android" && show && (
        <DateTimePicker
          key={androidStep} // remount so the second (time) dialog opens
          value={androidStep === "time" && androidDate ? androidDate : value}
          mode={mode === "datetime" ? androidStep : "date"}
          onChange={onAndroidChange}
          minimumDate={androidStep === "date" ? minimumDate : undefined}
          maximumDate={androidStep === "date" ? maximumDate : undefined}
        />
      )}

      {Platform.OS === "ios" && (
        <Modal visible={show} transparent animationType="slide" onRequestClose={() => setShow(false)}>
          {/* Tap-outside-to-close. Stays a plain Pressable: it's an invisible
              dismiss area, so there's nothing to squeeze and nothing to confirm. */}
          <Pressable style={styles.backdrop} onPress={() => setShow(false)} />
          <View style={styles.picker}>
            <DateTimePicker
              value={value}
              mode={mode}
              display="spinner"
              onChange={onIosChange}
              minimumDate={minimumDate}
              maximumDate={maximumDate}
              themeVariant="dark"
              textColor={colors.ink}
            />
            <Button label="Done" onPress={() => setShow(false)} />
          </View>
        </Modal>
      )}
    </>
  );
};

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: withAlpha(colors.scrim, 0.55),
  },
  picker: {
    backgroundColor: colors.sheetBg,
    paddingHorizontal: 20,
    paddingTop: 8,
    paddingBottom: 28,
    borderTopLeftRadius: 26,
    borderTopRightRadius: 26,
    gap: 12,
  },
});

export default DateField;
