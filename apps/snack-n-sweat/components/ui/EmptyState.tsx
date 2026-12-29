import { StyleSheet, View } from "react-native";
import { AppText } from "./AppText";
import Button from "./Button";
import Icon from "./Icon";
import type { IconName } from "@/lib/icons";
import { spacing } from "@/theme";

type Props = {
  icon?: IconName;
  title: string;
  subtitle?: string;
  actionLabel?: string;
  onAction?: () => void;
};

// Save n Spend's EmptyState: an icon disc, one headline, one human sentence, one action.
const EmptyState = ({ icon = "inbox", title, subtitle, actionLabel, onAction }: Props) => (
  <View style={styles.container}>
    <Icon name={icon} size={22} container="circle" containerSize={52} containerColor="primarySoft" color="primary" />
    <AppText weight="black" size="md">{title}</AppText>
    {subtitle && <AppText size="sm" color="inkDim" style={styles.text}>{subtitle}</AppText>}
    {actionLabel && onAction && (
      <View style={styles.action}>
        <Button label={actionLabel} variant="primary" size="sm" pill onPress={onAction} />
      </View>
    )}
  </View>
);

const styles = StyleSheet.create({
  container: { alignItems: "center", justifyContent: "center", gap: spacing.sm, paddingVertical: 48 },
  text: { textAlign: "center", maxWidth: 260 },
  action: { marginTop: spacing.xs },
});

export default EmptyState;
