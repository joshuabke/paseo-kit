import assert from "node:assert/strict";
import { test } from "node:test";
import { popoverFrame } from "../client/popover-frame";

// Paseo 0.20 neither scrolls nor pads a popover: a root bounded by the app's surface, a body that
// takes what the header leaves, and padding of its own on every side.
for (const compact of [false, true]) {
  test(`popover frame bounds, scrolls and pads itself (compact: ${compact})`, () => {
    const frame = popoverFrame(compact);
    assert.equal(frame.root.flex, 1);
    assert.equal(frame.root.minHeight, 0);
    assert.equal(frame.body.flex, 1);
    const padding = compact ? 16 : 12;
    assert.equal(frame.header.paddingHorizontal, padding);
    assert.equal(frame.header.paddingTop, padding);
    assert.equal(frame.content.paddingHorizontal, padding);
    assert.equal(frame.content.paddingBottom, padding);
    assert.equal(frame.loading.padding, padding);
  });
}
