import type { ReactNode } from 'react';

/** Where the lab window stands. */
export type LabView = 'docked' | 'floating' | 'full' | 'tab';

/** A place in the browser window, in CSS pixels. */
export type LabRect = { x: number; y: number; width: number; height: number };

export type LabConnection =
  | { kind: 'connecting'; slow?: boolean }
  | { kind: 'connected' }
  /**
   * The console is gone, also when the server ended the session. Without `retry`
   * nothing happens until the learner reconnects.
   */
  | {
      kind: 'lost';
      reason?: string;
      retry?: { attempt: number; of: number; seconds: number };
    }
  /** The lab is over, so there is nothing to connect to any more. */
  | { kind: 'ended' };

export type LabMachine = {
  id: string;
  name: string;
  kind: 'machine' | 'container';
  protocol?: string;
  connection: LabConnection;
};

export type LabTasks = { done: number; total: number; list: ReactNode };

/** The state in words. It leaves the countdown out, because it is read aloud. */
export function connectionText(connection: LabConnection): string {
  switch (connection.kind) {
    case 'connecting':
      return connection.slow ? 'Still connecting' : 'Connecting';
    case 'connected':
      return 'Connected';
    case 'lost':
      return connection.retry ? 'Disconnected, trying again' : 'Disconnected';
    case 'ended':
      return 'Ended';
  }
}
