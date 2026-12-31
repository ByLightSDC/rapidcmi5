export function mergeStyleAttributes(style1: string, style2: string): string {
  const style = document.createElement('span').style;
  style.cssText = style1.replace(/;?\s*$/, ';') + style2;
  return style.cssText.replace(/;$/, '');
}
