// Only report selected response fields. Some services echo credentials in errors.
function message(value, token) {
  let text = String(value ?? '');
  for (const value of [
    token,
    process.env.MOODLE_WS_TOKEN,
    process.env.MOODLE_RESET_WS_TOKEN,
    process.env.MOODLE_BOT_PASS,
    process.env.KEYCLOAK_BOT_PASS,
    process.env.RANGEOS_API_JWT,
  ]) {
    const secret = value?.trim();
    if (!secret) continue;
    const formValue = new URLSearchParams({ v: secret }).toString().slice(2);
    for (const form of [secret, encodeURIComponent(secret), formValue])
      text = text.replaceAll(form, '[redacted]');
  }
  return text.replace(/[\r\n]/g, ' ');
}

async function post(url, body) {
  const response = await fetch(url, {
    method: 'POST',
    body,
    redirect: 'error',
  });
  const data = await response.json().catch(() => {
    throw new Error(
      `Moodle returned HTTP ${response.status} without valid JSON.`,
    );
  });
  if (!response.ok || data?.exception || data?.error || data?.errorcode) {
    const detail = message(data?.message || data?.error);
    const code = message(data?.errorcode || data?.exception || 'error');
    const error = new Error(`Moodle HTTP ${response.status} ${code} ${detail}`);
    if (response.ok) error.code = code;
    throw error;
  }
  return data;
}

function ws(endpoint, wstoken, wsfunction, fields) {
  return post(
    endpoint + '/webservice/rest/server.php',
    new URLSearchParams({
      wstoken,
      wsfunction,
      moodlewsrestformat: 'json',
      ...fields,
    }),
  );
}
module.exports = { message, post, ws };
