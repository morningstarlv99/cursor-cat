// Cursor Cat — the strip's geometry and the click-through contract. Shared by main.js (which applies it
// to the real window every poll tick) and harness.html / test-rig (which run the
// exact same function), so the rule that decides whether the overlay may catch a
// click is tested, not just described.
//
// The strip is click-through except while the user is deliberately pointing at
// the cat:
//   - it turns SOLID only on a tick where the pointer MOVED and is inside the
//     cat's box — i.e. you moved onto the cat;
//   - it turns CLICK-THROUGH on any tick the pointer is outside the box, whatever
//     moved — so a cat walking out from under a resting pointer, a display change,
//     or a hung renderer can never leave an invisible click-eating strip behind.
// A cat that wanders under a resting pointer therefore does NOT become clickable:
// the click you were about to make on whatever is behind it still lands there.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.ccHitTest = factory();
}(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // r: { x, y, w, h } in window-local DIP; px/py: pointer in the same space
  function inside(px, py, r) {
    return !!r && px >= r.x && px < r.x + r.w && py >= r.y && py < r.y + r.h;
  }

  // prev    — what the window is doing now (true = catching the mouse)
  // moved   — the pointer moved since the previous tick
  // enabled — the renderer is alive, has published a box, and we're not quitting
  function nextSolid(prev, px, py, rect, moved, enabled) {
    if (!enabled || !inside(px, py, rect)) return false;
    return prev || moved;
  }

  // The strip for a cat drawn at `scale`: the feet sit footFromTop below its top
  // edge, and it reaches only 10 px (scaled) into the taskbar for paws + shadow.
  function strip(scale) {
    const footFromTop = Math.round(165 * scale);
    return { footFromTop, height: footFromTop + Math.round(10 * scale) };
  }

  return { inside, nextSolid, strip };
}));
