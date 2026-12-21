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
---

# Animation in a container

:::::gridContainer{style="margin: 4px;"}
::::grid
:::anim{#anim_block_1}
Animated text in the left column.
:::
::::

::::grid
Still text in the right column.
::::
:::::
