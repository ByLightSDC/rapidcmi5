export interface SSOConfig {
  ssoEnabled: boolean;
  keycloakUrl: string;
  keycloakRealm: string;
  keycloakClientId: string;
  keycloakScope: string;
  rangeRestApiUrl: string;
  quizBankApiUrl: string;
  redirectUrl: string;
}

export interface Credentials {
  username: string;
  password: string;
}

/** A Git sign-in that belongs to one server, named by its origin. */
export interface GitAccount extends Credentials {
  origin: string;
}

/** The Git sign-ins that the app holds, as Settings shows them. */
export interface SavedGitAccounts {
  accounts: GitAccount[];
  /** Servers whose sign-in is stored but cannot be read now. */
  unreadable: string[];
  /** Whether a sign-in of an earlier version waits for its server to be named. */
  hasUnboundAccount: boolean;
  /** False when a new sign-in is kept only until the app closes. */
  keptAfterRestart: boolean;
}

export interface GitUserConfig {
  authorName: string;
  authorEmail: string;
}

/** Whether sign-in settings were saved, or why a field was refused. */
export type SaveSSOResult =
  | { saved: true }
  | { saved: false; problems: Partial<Record<keyof SSOConfig, string>> };

export interface TokenResponse {
  access_token: string;
  id_token?: string;
  refresh_token: string;
  expires_in: number;
  refresh_expires_in: number;
  token_type: string;
  scope: string;
}

/** What a certificate says about itself. The name of its file proves nothing. */
export interface CertIdentity {
  subject: string;
  issuer: string;
  validTo: string;
  /** The SHA-256 fingerprint. */
  fingerprint: string;
}

export interface CertInfo {
  id: string;
  filename: string;
  addedAt: string;
  /** One for each certificate in the file. Missing when they cannot be read. */
  identities?: CertIdentity[];
}
