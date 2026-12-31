/** What a hold-to-confirm button says while the finger is down, from its own label's verb:
 *  "Restore" gives "Keep holding to restore…", "Delete my account" gives "Keep holding to delete…". */
export const holdingLabelFor = (confirmLabel: string): string => {
  const verb = confirmLabel.trim().split(/\s+/)[0]?.toLowerCase();
  return verb ? `Keep holding to ${verb}…` : "Keep holding…";
};
