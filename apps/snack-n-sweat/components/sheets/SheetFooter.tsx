import { StyleSheet, View } from "react-native";
import FormError from "@/components/ui/FormError";
import { spacing } from "@/theme";

/** What `AppSheet footer` holds in a form sheet: the form error, then the primary CTA, then any
 *  secondary action, so they never scroll out of view. */
const SheetFooter = ({ error, children }: { error?: string | null; children: React.ReactNode }) => (
  <View style={styles.footer}>
    <FormError message={error} />
    {children}
  </View>
);

const styles = StyleSheet.create({
  footer: { gap: spacing.sm },
});

export default SheetFooter;
