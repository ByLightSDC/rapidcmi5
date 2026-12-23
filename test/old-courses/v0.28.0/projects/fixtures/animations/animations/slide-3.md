---
animations:
  - id: anim_1
    order: 1
    targetNodeKey: "1"
    directiveId: anim_block_1
    entranceEffect: flyIn
    exitEffect: flyOut
    trigger: afterDelay
    duration: 0.5
    delay: 1.5
    direction: top
    enabled: true
  - id: anim_2
    order: 2
    targetNodeKey: "2"
    directiveId: anim_block_2
    entranceEffect: flyIn
    exitEffect: flyOut
    trigger: afterDelay
    duration: 0.5
    delay: 1.5
    direction: bottom
    enabled: true
  - id: anim_3
    order: 3
    targetNodeKey: "3"
    directiveId: anim_block_3
    entranceEffect: flyIn
    exitEffect: flyOut
    trigger: afterDelay
    duration: 0.5
    delay: 1.5
    direction: left
    enabled: true
  - id: anim_4
    order: 4
    targetNodeKey: "4"
    directiveId: anim_block_4
    entranceEffect: flyIn
    exitEffect: flyOut
    trigger: afterDelay
    duration: 0.5
    delay: 1.5
    direction: right
    enabled: true
---

# Directions

:::anim{#anim_block_1}
Block 1, top.
:::

:::anim{#anim_block_2}
Block 2, bottom.
:::

:::anim{#anim_block_3}
Block 3, left.
:::

:::anim{#anim_block_4}
Block 4, right.
:::