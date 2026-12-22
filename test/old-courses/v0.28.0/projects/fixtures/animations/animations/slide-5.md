---
animations:
  - id: anim_1
    order: 1
    targetNodeKey: "1"
    directiveId: anim_block_1
    entranceEffect: fadeIn
    trigger: onSlideOpen
    duration: 0.5
    delay: 0
    enabled: true
  - id: anim_2
    order: 2
    targetNodeKey: "2"
    directiveId: anim_block_2
    entranceEffect: appear
    trigger: onPreviousComplete
    duration: 0.5
    delay: 0
    enabled: true
---

# Nested animation

::::anim{#anim_block_1}
:::note{title="Animated box"}
Text of the note box.
:::
::::

With :anim[words]{#anim_block_2} in a line.