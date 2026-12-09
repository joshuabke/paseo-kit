// Between the rows of the popover.
const ROW_GAP = 10;

/**
 * The host popover's frame. Paseo 0.20 hands a popover a bounded canvas (at most 440 high on wide
 * layouts) with no scroll view or padding around it, and cuts off what does not fit: the header
 * stays, the figures below it scroll in a padded ScrollView of their own. Apps before 0.20 put
 * their own scroll view and padding around the popover; there the root takes its content's
 * height, their scroll view scrolls and the padding doubles.
 */
export function popoverFrame(compact: boolean) {
  const padding = compact ? 16 : 12;
  return {
    root: { flex: 1, minHeight: 0, minWidth: 240 },
    header: { gap: 2, paddingHorizontal: padding, paddingTop: padding },
    body: { flex: 1 },
    content: {
      gap: ROW_GAP,
      paddingHorizontal: padding,
      paddingTop: ROW_GAP,
      paddingBottom: padding,
    },
    loading: { padding },
  };
}
