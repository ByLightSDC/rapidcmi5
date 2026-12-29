const readline = require('node:readline/promises');

async function ask(question) {
  const input = readline.createInterface({
    input: process.stdin,
    output: process.stdout,
  });
  const controller = new AbortController();
  input.once('close', () => controller.abort());
  try {
    return (
      await input.question(question, { signal: controller.signal })
    ).trim();
  } finally {
    input.close();
  }
}

module.exports = { ask };
