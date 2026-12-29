import { resetBotRegistration } from '../scripts/reset-progress';

export default async function globalSetup() {
  await resetBotRegistration();
}
