import { target } from '../../scripts/target';

function required(name: string) {
  const value = process.env[name]?.trim();
  if (!value)
    throw new Error(`Missing ${name}. Check the Moodle suite settings.`);
  return value;
}

export const moodleEnv = {
  get baseUrl() {
    return target().endpoint;
  },
  get activityId() {
    return target().activityId;
  },
  get botUser() {
    return required('MOODLE_BOT_USER');
  },
  get botPass() {
    return required('MOODLE_BOT_PASS');
  },
  get devopsApiUrl() {
    return required('NX_PUBLIC_DEVOPS_API_URL');
  },
  get rangeosApiJwtOverride() {
    return process.env['RANGEOS_API_JWT']?.trim();
  },
  get keycloakUrl() {
    return required('NX_PUBLIC_KEYCLOAK_URL');
  },
  get keycloakRealm() {
    return required('NX_PUBLIC_KEYCLOAK_REALM');
  },
  get keycloakClientId() {
    return required('NX_PUBLIC_KEYCLOAK_CLIENT_ID');
  },
  get keycloakBotUser() {
    return required('KEYCLOAK_BOT_USER');
  },
  get keycloakBotPass() {
    return required('KEYCLOAK_BOT_PASS');
  },
  get classTemplate() {
    return required('E2E_CLASS_SCENARIO_UUID');
  },
  get teamTemplate() {
    return required('E2E_TEAM_SCENARIO_UUID');
  },
  get teamName() {
    return required('E2E_TEAM_SCENARIO_NAME');
  },
};
