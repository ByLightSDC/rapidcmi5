export function buildSplashHtml(message: string): string {
  return `<!DOCTYPE html>
<html>
<head>
<style>
  .shield {
    padding: 28px;
    color: #fff;
  }
</style>
</head>
<body>${message}</body>
</html>`;
}
