---
animations:
  - id: anim_1
    order: 1
    targetNodeKey: "1"
    directiveId: anim_block_1
    entranceEffect: none
    trigger: onSlideOpen
    duration: 0.5
    delay: 0
    enabled: true
  - id: anim_2
    order: 2
    targetNodeKey: "2"
    directiveId: anim_block_2
    entranceEffect: fadeIn
    trigger: onSlideOpen
    duration: 0.5
    delay: 0
    enabled: true
  - id: anim_3
    order: 3
    targetNodeKey: "3"
    directiveId: anim_block_3
    entranceEffect: appear
    trigger: onSlideOpen
    duration: 0.5
    delay: 0
    enabled: true
  - id: anim_4
    order: 4
    targetNodeKey: "4"
    directiveId: anim_block_4
    entranceEffect: flyIn
    trigger: onSlideOpen
    duration: 0.5
    delay: 0
    enabled: true
---

# Entrances

:::anim{#anim_block_1}
Block 1, none.
:::

:::anim{#anim_block_2}
Block 2, fadeIn.
:::

:::anim{#anim_block_3}
Block 3, appear.
:::

:::anim{#anim_block_4}
Block 4, flyIn.
:::