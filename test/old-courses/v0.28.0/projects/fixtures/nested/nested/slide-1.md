# Tabs with blocks

:::::tabs{style="margin: 4px;"}
::::tabContent{title="List"}
:::tip{title="Inside" collapse="open"}
* one
* two
  1. inner
:::
::::

:::tabContent{title="Code"}
```python
print("nested")
```
:::

:::tabContent{title="Image"}
<img alt="A check pattern" id="nested-image" src="./Assets/Images/pattern.png" />
:::
:::::